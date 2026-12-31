import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import type { ExploreWorld } from './ExploreWorld.js';
import { DRIVING_METRES_PER_CELL } from './CarDynamics.js';
import { bikePlant, sampleBikeEntry, type BikeEntryFrame } from './BikeEntryMotion.js';
import { DEFAULT_COAT, HORSE, HorseFigure, standing, type Breed } from './HorseFigure.js';
import { HORSE_SPEED, gaitAt, gaitIndex, gaitName, hoofLandings, hoofbeats, LEGS, strideAt } from './HorseGait.js';
import { HORSE_HALF_LENGTH, HORSE_HALF_WIDTH, LOOSE, type SaddledHorse, type StreetHorse } from './HorseKeeper.js';
import { riderRig } from '../KawasakiNinja.js';
import { EXPLORE_HUMAN_HEIGHT } from '../HumanScale.js';
import { createContactShadow } from '../CarManager.js';
import { PlayerFigure } from './PlayerFigure.js';
import { overlap, pushOut, vehicleBoxesNear } from './VehicleApproach.js';
import { angleDelta, approach, type CameraShot, type EngineState, type ExploreInput, type ExplorePose, type Handoff, type Traveller } from './types.js';

/** Seconds to get up into the saddle, and down again. */
export const MOUNT_SECONDS = 1.9;
/** How far beside the horse's middle its rider lands, in cells. */
const DISMOUNT_SIDE = 0.13;
const MAX_PICK_DISTANCE = 4;
/** Cells per second, per second: setting off, gathering speed at a gallop, easing off, and pulled up. */
const ACCEL = 0.34, SPUR = 0.42, EASE = 0.3, PULL_UP = 0.8;
/** Radians a second it turns standing, and at a gallop. */
const TURN_SLOW = 1.9, TURN_FAST = 0.85;
/** Seconds for it to get its breath back. */
const RECOVER = 11;
/** Upward spring of a jump and its fall, in world units: about 0.13 high, clear of a pasture fence. */
const JUMP = 0.74, GRAVITY = 2.05;
/** The slowest it will jump from, and how far ahead of its middle it looks for a fence, plus so many seconds. */
const JUMP_FROM = 0.3, FENCE_LOOK = 0.15, FENCE_SECONDS = 0.16;
/** How high a kerb it steps up, and the room a point of its body takes. */
const STEP_UP = 0.07, GIRTH = 0.03;
/** Points along its body, in cells from the middle, that must be clear. */
const BODY = [HORSE_HALF_LENGTH * 0.8, 0, -HORSE_HALF_LENGTH * 0.75];
/** It wades a ford this many cells from dry land, and no further. */
const WADES = 0.35;
/** Vehicles this far above or below, on a bridge overhead, are out of the way. */
const CAR_LEVEL = 0.16;
/** At a canter, people this far ahead (cells) get out of the way. */
const WARNS = 0.45;

const idle: ExploreInput = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };

/** On horseback: through streets, over fields and fences. */
export class HorseTraveller implements Traveller {
  readonly kind = 'horse';
  readonly views = ['Behind', 'Rider', 'High'] as const;
  readonly object = new THREE.Group();
  handoff: Handoff | null = null;
  x = 0; z = 0; yaw = 0; v = 0;
  private world: ExploreWorld | null = null;
  private horse: SaddledHorse | null = null;
  private rider: PlayerFigure | null = null;
  private readonly body = new THREE.Group();
  private readonly pose = standing();
  /** Getting on (up to 1 seated) or off (from 1 down): seconds so far, from which spot, turned how. */
  private mounting: { elapsed: number; off: boolean; start: THREE.Vector3; yaw: number; side: number;
    /** In the saddle; a camel still has to get up. */ up?: boolean } | null = null;
  private readonly frame: BikeEntryFrame = { position: new THREE.Vector3(), yaw: 0, seated: 1, duck: 0, swing: 0 };
  private y = 0; private vy = 0;
  private airborne = false;
  private turning = 0;
  private slope = 0;
  private wind = 1;
  private blown = false;
  private beats = 0;
  private warned = 0;
  private stepped = 0;
  private view = 0;

  constructor() {
    const shadow = createContactShadow();
    shadow.scale.set(HORSE_HALF_LENGTH * 2.3 * CELL_SIZE, 1, HORSE_HALF_WIDTH * 3.4 * CELL_SIZE);
    this.object.add(shadow, this.body);
  }

  /** Sets off on a horse of its own, already in the saddle. */
  place(world: ExploreWorld, tx: number, tz: number, strict: boolean, resume?: ExplorePose, facing?: number): boolean {
    this.world = world;
    const limit = strict ? MAX_PICK_DISTANCE : world.size;
    const street = (x: number, z: number) => world.surfaceAt(x + 1, z) === 'road' || world.surfaceAt(x - 1, z) === 'road' ? 0 : Math.PI / 2;
    const spots: Array<[number, number]> = resume ? [[tx, tz]] : [];
    for (let r = 0; r <= limit; r++) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) === r) spots.push([Math.floor(tx) + dx + 0.5, Math.floor(tz) + dz + 0.5]);
    }
    for (const [x, z] of spots) {
      const along = street(x, z);
      // Along the street, whichever way is nearer the way the view looked.
      const yaw = resume?.yaw ?? (facing !== undefined && Math.abs(angleDelta(along, facing)) > Math.PI / 2 ? along + Math.PI : along);
      this.y = this.footing(world, x, z, Infinity);
      if (this.blocked(world, x, z, yaw)) continue;
      this.saddle({ figure: new HorseFigure(DEFAULT_COAT), home: null }, x, z, yaw);
      this.seatRider(new PlayerFigure(true));
      this.mounting = null;
      this.show(0);
      return true;
    }
    return false;
  }

  /** Takes a horse that is standing there; its rider follows by `enterCharacter`. */
  mount(world: ExploreWorld, horse: StreetHorse): boolean {
    const taken = world.horses?.take(horse);
    if (!taken) return false;
    this.world = world;
    this.y = this.footing(world, taken.x, taken.z, Infinity);
    this.saddle(taken, taken.x, taken.z, taken.yaw);
    this.pose.couch = horse.id === LOOSE && this.breed.kneel ? 1 : 0;
    return true;
  }

  private saddle(horse: SaddledHorse, x: number, z: number, yaw: number): void {
    this.horse = horse;
    horse.figure.setSaddle(this.world?.wallet?.saddle() ?? 'farm');
    horse.figure.group.position.set(0, 0, 0);
    horse.figure.group.rotation.set(0, 0, 0);
    this.body.add(horse.figure.group);
    [this.x, this.z, this.yaw, this.v] = [x, z, yaw, 0];
  }

  private seatRider(rider: PlayerFigure): void {
    this.rider?.dispose();
    this.rider = rider;
    rider.reset();
    rider.group.visible = this.view !== 1;
    this.body.add(rider.group);
  }

  /** The person who walked up gets on, from where they stand. */
  enterCharacter(entry: { character: PlayerFigure; position: THREE.Vector3; yaw: number }): void {
    this.seatRider(entry.character);
    const dx = entry.position.x - this.x * CELL_SIZE, dz = entry.position.z - this.z * CELL_SIZE;
    const cos = Math.cos(this.yaw), sin = Math.sin(this.yaw);
    const start = new THREE.Vector3(dx * cos - dz * sin, entry.position.y - this.y, dx * sin + dz * cos);
    this.mounting = { elapsed: 0, off: false, start, yaw: angleDelta(this.yaw, entry.yaw), side: start.z < 0 ? -1 : 1 };
    this.show(0);
  }

  takeCharacter(): PlayerFigure | null {
    const rider = this.rider;
    this.rider = null;
    rider?.group.removeFromParent();
    return rider;
  }

  /** In another town now: the pasture it came from is behind it. */
  leaveTown(): void {
    if (this.horse) this.horse.home = null;
  }

  /** Lets go of the horse where it stands, for whoever keeps it. */
  release(): void {
    if (!this.horse || !this.world) return;
    const { world } = this;
    const grass = world.surfaceAt(this.x, this.z) !== 'road' && !world.onSidewalk(this.x, this.z);
    if (world.horses) world.horses.leave(this.horse, this.x, this.z, this.yaw, this.footing(world, this.x, this.z, this.y + STEP_UP), grass);
    else this.horse.figure.dispose();
    this.horse = null;
  }

  private get breed(): Breed { return this.horse?.figure.breed ?? HORSE; }
  get busy(): boolean { return !!this.mounting; }
  get jumping(): boolean { return this.airborne; }

  /** Height of what the horse stands on at a point: the ground, or a deck within a step of `reach`. */
  private footing(world: ExploreWorld, x: number, z: number, reach: number): number {
    return Math.max(world.groundY(x, z), world.obstacles.walkableTopAt(x, z, reach, reach === Infinity));
  }

  private blocked(world: ExploreWorld, x: number, z: number, yaw: number): boolean {
    const fx = Math.cos(yaw), fz = -Math.sin(yaw);
    return BODY.some(d => {
      const px = x + fx * d, pz = z + fz * d;
      const surface = world.surfaceAt(px, pz);
      if (surface === 'outside') return true;
      if (surface === 'water' && !this.airborne && world.obstacles.walkableTopAt(px, pz, this.y + STEP_UP) === -Infinity
        && (world.shoreDistance?.(px, pz, 1) ?? 1) > WADES) return true;
      return world.obstacles.hits(px, pz, GIRTH, this.y + STEP_UP, this.y + EXPLORE_HUMAN_HEIGHT * 1.6);
    });
  }

  update(dt: number, input: ExploreInput, world: ExploreWorld): void {
    this.world = world;
    dt = Math.max(0, Math.min(dt, 0.1));
    if (this.mounting) {
      const { mounting, pose, breed: { kneel } } = this;
      this.v = 0;
      // A camel kneels before its rider gets on or off, and rises once they are up.
      if (kneel) pose.couch = approach(pose.couch, mounting.up ? 0 : 1, dt / kneel);
      if (!mounting.up && (!kneel || pose.couch === 1)) mounting.elapsed += dt;
      if (mounting.elapsed >= MOUNT_SECONDS) {
        if (mounting.off) this.handoff = this.beside(world, mounting.side);
        else mounting.up = true;
      }
      if (mounting.up && !pose.couch) this.mounting = null;
      this.show(dt);
      this.tellTraffic(world);
      return;
    }
    if (input.use && !this.airborne) {
      // Pulled up first, however fast it was going.
      if (Math.abs(this.v) < 0.08) {
        const side = this.landingSide(world);
        const spot = this.beside(world, side);
        const start = new THREE.Vector3(0, world.groundY(spot.x, spot.z) - this.y, side * DISMOUNT_SIDE * CELL_SIZE);
        this.mounting = { elapsed: 0, off: true, start, yaw: 0, side };
        this.v = this.turning = 0;
        this.show(0);
        return;
      }
      this.stopping = true;
    }
    if (this.stopping && (input.forward || Math.abs(this.v) < 0.02)) this.stopping = false;
    if (this.stopping) input = { ...idle, back: true };
    this.ride(dt, input, world);
    this.show(dt);
    this.tellTraffic(world);
  }

  /** Being pulled up to get off. */
  private stopping = false;

  private ride(dt: number, input: ExploreInput, world: ExploreWorld): void {
    const { gallop, wind, nimble } = this.breed;
    const fast = this.v > HORSE_SPEED.canter * 1.05;
    this.wind = THREE.MathUtils.clamp(this.wind + (fast ? -dt / wind : dt / RECOVER), 0, 1);
    if (this.wind <= 0) this.blown = true;
    else if (this.wind > 0.35) this.blown = false;
    if (!this.airborne) {
      const reins = Number(input.forward) - Number(input.back);
      const rough = world.surfaceAt(this.x, this.z) === 'water' ? 0.35 : 1;
      const top = (input.shift ? (this.blown ? HORSE_SPEED.canter : gallop) : HORSE_SPEED.trot) * rough;
      if (reins > 0) this.v = this.v < 0 ? approach(this.v, 0, PULL_UP * dt)
        : approach(this.v, top, (this.v > top ? EASE : (input.shift ? SPUR : ACCEL) * nimble) * dt);
      else if (reins < 0) this.v = this.v > 0.01 ? approach(this.v, 0, PULL_UP * dt) : this.stopping ? 0 : approach(this.v, -HORSE_SPEED.back, 0.2 * dt);
      else this.v = approach(this.v, 0, EASE * dt);
    }
    const pace = Math.min(1, Math.abs(this.v) / HORSE_SPEED.gallop);
    const rein = (Number(input.left) - Number(input.right)) * (this.airborne ? 0.25 : 1);
    this.turning += (rein * THREE.MathUtils.lerp(TURN_SLOW, TURN_FAST, pace) * nimble - this.turning) * (1 - Math.exp(-dt * 6));

    if (!this.airborne && (input.action || this.fenceAhead(world, FENCE_LOOK + this.v * FENCE_SECONDS)) && this.v >= JUMP_FROM) this.leap();
    const steps = Math.max(1, Math.ceil(Math.abs(this.v * dt) / 0.02));
    for (let i = 0; i < steps; i++) this.step(world, dt / steps);

    const ground = this.footing(world, this.x, this.z, this.y + STEP_UP);
    if (!this.airborne && ground < this.y - STEP_UP) { this.airborne = true; this.vy = 0; }
    if (this.airborne) {
      this.y += this.vy * dt - GRAVITY * dt * dt / 2;
      this.vy -= GRAVITY * dt;
      if (this.y <= ground && this.vy < 0) {
        this.airborne = false;
        this.y = ground;
        this.beats += 2;
        LEGS.forEach((_, leg) => this.print(world, leg, 0, 1));
      }
    } else this.y = ground;
    this.avoidTraffic(world);

    this.warned = Math.max(0, this.warned - dt);
    if (this.v > HORSE_SPEED.trot * 1.2 && !this.warned) {
      this.warned = 0.4;
      world.crowd?.startle(this.x + Math.cos(this.yaw) * WARNS, this.z - Math.sin(this.yaw) * WARNS, WARNS);
    }
  }

  /** Marks the ground where a hoof lands `ahead` of where its leg hangs, in model units. */
  private print(world: ExploreWorld, leg: number, ahead: number, strength: number): void {
    const { joints, scale, kind } = this.breed;
    const [jx, , jz] = joints[`${LEGS[leg]}3`];
    // The toe is a little in front of the fetlock.
    const along = (jx + 0.03 + ahead) * scale / CELL_SIZE, across = jz * scale / CELL_SIZE;
    const cos = Math.cos(this.yaw), sin = Math.sin(this.yaw);
    const x = this.x + cos * along + sin * across, z = this.z - sin * along + cos * across;
    // Not through a deck it is standing on.
    if (world.obstacles.walkableTopAt(x, z, this.y + STEP_UP) > world.groundY(x, z)) return;
    world.onHoofprint?.(x, z, this.yaw, kind === 'camel' ? 'cloven' : 'hoof', kind === 'camel' ? 0.2 : 0.15, strength);
  }

  private leap(): void {
    this.airborne = true;
    this.vy = JUMP;
    this.beats += 2;
  }

  private step(world: ExploreWorld, dt: number): void {
    const yaw = this.yaw + this.turning * dt;
    const stuck = this.blocked(world, this.x, this.z, this.yaw);
    if (stuck || !this.blocked(world, this.x, this.z, yaw)) this.yaw = yaw;
    const dx = Math.cos(this.yaw) * this.v * dt, dz = -Math.sin(this.yaw) * this.v * dt;
    if (!dx && !dz) return;
    const clear = (x: number, z: number) => stuck || !this.blocked(world, x, z, this.yaw);
    if (!this.airborne && this.fenceBetween(world, this.v > 0 ? HORSE_HALF_LENGTH : -HORSE_HALF_LENGTH, dx, dz)) { this.v = 0; return; }
    if (clear(this.x + dx, this.z + dz)) { this.x += dx; this.z += dz; return; }
    // Along the wall at a walk, or it stops short.
    this.v = approach(this.v, 0, (Math.abs(this.v) > HORSE_SPEED.walk ? 4 : 0) * dt);
    if (Math.abs(dx) > Math.abs(dz) * 0.4 && clear(this.x + dx, this.z)) this.x += dx;
    else if (Math.abs(dz) > Math.abs(dx) * 0.4 && clear(this.x, this.z + dz)) this.z += dz;
    else this.v = 0;
  }

  private fenceAhead(world: ExploreWorld, ahead: number): boolean {
    return !!world.horses?.pastures?.crossesFence(this.x, this.z, this.x + Math.cos(this.yaw) * ahead, this.z - Math.sin(this.yaw) * ahead);
  }

  /** Whether the end of its body `d` along would cross a fence by moving on. */
  private fenceBetween(world: ExploreWorld, d: number, dx: number, dz: number): boolean {
    const x = this.x + Math.cos(this.yaw) * d, z = this.z - Math.sin(this.yaw) * d;
    return !!world.horses?.pastures?.crossesFence(x, z, x + dx, z + dz);
  }

  private avoidTraffic(world: ExploreWorld): void {
    const cars = world.traffic.getCars().filter(car => Math.abs(car.mesh.position.y - this.y) < CAR_LEVEL);
    const boxes = vehicleBoxesNear(cars, this.x, this.z);
    if (!boxes.length) return;
    for (const d of BODY) {
      const px = this.x + Math.cos(this.yaw) * d, pz = this.z - Math.sin(this.yaw) * d;
      if (overlap(boxes, px, pz, GIRTH) <= 0) continue;
      const out = pushOut(boxes, px, pz, GIRTH);
      const x = this.x + out.x - px, z = this.z + out.z - pz;
      if (!this.blocked(world, x, z, this.yaw)) { this.x = x; this.z = z; }
      this.v *= 0.8;
    }
  }

  private tellTraffic(world: ExploreWorld): void {
    world.traffic.setPlayer({ x: this.x, z: this.z, y: this.y, yaw: this.yaw, v: this.v, halfLength: HORSE_HALF_LENGTH, halfWidth: HORSE_HALF_WIDTH });
  }

  /** The left, as riders do, unless something is in the way there. */
  private landingSide(world: ExploreWorld): number {
    return [-1, 1].find(side => {
      const { x, z } = this.beside(world, side);
      const surface = world.surfaceAt(x, z);
      return surface !== 'outside' && surface !== 'water' && !world.obstacles.hits(x, z, 0.03, this.y + STEP_UP, this.y + EXPLORE_HUMAN_HEIGHT);
    }) ?? -1;
  }

  private beside(world: ExploreWorld, side: number): Handoff {
    const x = this.x + Math.sin(this.yaw) * DISMOUNT_SIDE * side, z = this.z + Math.cos(this.yaw) * DISMOUNT_SIDE * side;
    return { kind: 'walk', x, z, yaw: this.yaw, exact: true, y: this.footing(world, x, z, this.y + STEP_UP) };
  }

  /** Poses the horse, and its rider to go with it. */
  private show(dt: number): void {
    const { pose, horse, rider, breed } = this;
    pose.time += dt;
    const turnedOnTheSpot = Math.abs(this.turning) * 0.07;
    const pace = Math.max(Math.abs(this.v), turnedOnTheSpot);
    const moving = pace > 0.012;
    pose.moving += ((moving ? 1 : 0) - pose.moving) * (1 - Math.exp(-dt * 9));
    pose.speed = this.v || (moving ? 0.001 : 0);
    if (!this.airborne && moving) {
      const from = pose.phase;
      pose.phase += Math.sign(this.v || 1) * pace * dt * CELL_SIZE / (strideAt(Math.max(pace, 0.08)) * breed.scale);
      const gait = gaitAt(this.v, breed.shapes);
      this.beats += hoofbeats(gait, from, pose.phase);
      if (this.world?.onHoofprint) {
        for (const { leg, ahead } of hoofLandings(gait, from, pose.phase, strideAt(this.v) * pose.moving)) {
          this.print(this.world, leg, ahead, 0.75 + 0.25 * Math.min(1, pace));
        }
      }
    }
    pose.bend += (THREE.MathUtils.clamp(this.turning / 1.4, -1, 1) - pose.bend) * (1 - Math.exp(-dt * 5));
    pose.air += ((this.airborne ? 1 : 0) - pose.air) * (1 - Math.exp(-dt * 13));
    pose.climb = THREE.MathUtils.clamp(this.vy / JUMP, -1, 1);
    pose.graze = 0;
    if (this.world && !this.airborne) {
      const d = HORSE_HALF_LENGTH * 0.7, fx = Math.cos(this.yaw) * d, fz = -Math.sin(this.yaw) * d;
      const rise = this.footing(this.world, this.x + fx, this.z + fz, this.y + STEP_UP) - this.footing(this.world, this.x - fx, this.z - fz, this.y + STEP_UP);
      const slope = THREE.MathUtils.clamp(Math.atan2(rise, 2 * d * CELL_SIZE), -0.45, 0.45);
      this.slope += (slope - this.slope) * (dt ? 1 - Math.exp(-dt * 7) : 1);
    }
    this.object.position.set(this.x * CELL_SIZE, this.y, this.z * CELL_SIZE);
    this.object.rotation.set(0, this.yaw, 0);
    this.body.rotation.set(-THREE.MathUtils.clamp(this.turning * this.v * 0.16, -0.16, 0.16), 0, this.slope);
    if (!horse) return;
    horse.figure.pose(pose);
    if (rider) this.poseRider(dt, horse.figure, rider);
  }

  private poseRider(dt: number, horse: HorseFigure, rider: PlayerFigure): void {
    const { frame, mounting, pose } = this;
    const seat = horse.seat(new THREE.Vector3());
    const index = gaitIndex(this.v), trotting = pose.moving * Math.max(0, 1 - Math.abs(index - 1));
    // Out of the saddle on every other beat of the trot, and off its back altogether at a gallop or a jump.
    const post = trotting * Math.max(0, Math.sin(pose.phase * Math.PI * 2)) * 0.013;
    const forward = Math.max(THREE.MathUtils.smoothstep(index, 2, 3) * pose.moving, pose.air * 0.9);
    seat.y += post + forward * 0.006 - rider.hipHeight;
    seat.x += forward * 0.004;
    if (mounting) {
      const t = Math.min(1, mounting.elapsed / MOUNT_SECONDS);
      sampleBikeEntry(mounting.off ? 1 - t : t, mounting.start, seat, mounting.side, mounting.yaw, frame);
    } else {
      frame.position.copy(seat);
      frame.yaw = frame.swing = 0;
      frame.seated = 1;
    }
    this.stepped = Math.hypot(frame.position.x - rider.group.position.x, frame.position.z - rider.group.position.z);
    rider.group.position.copy(frame.position);
    rider.group.rotation.set(0, frame.yaw, 0);
    if (mounting && frame.seated === 0) {
      horse.hold(null, null);
      if (dt > 0) rider.walk(dt, this.stepped, null, Math.sin(mounting.elapsed * 12) * 0.35);
      return;
    }
    const feet: [THREE.Vector3, THREE.Vector3] = [horse.stirrup(-1, new THREE.Vector3()), horse.stirrup(1, new THREE.Vector3())];
    const hands: [THREE.Vector3, THREE.Vector3] = [horse.grip(-1, new THREE.Vector3()), horse.grip(1, new THREE.Vector3())];
    const rig = riderRig({ feet, hands }, frame.position, frame.yaw);
    rider.bikePose(frame.seated, frame.swing, mounting?.side ?? -1, 0, { ...rig, saddle: true },
      { stand: forward, wheelie: 0, stoppie: 0, airborne: 0, compress: 0 }, mounting ? bikePlant(frame) : undefined);
    if (frame.seated > 0.5) horse.hold(hands[0], hands[1]);
    else horse.hold(null, null);
  }

  engineState(): EngineState {
    const rough = !!this.world && this.world.surfaceAt(this.x, this.z) !== 'road' && !this.world.onSidewalk(this.x, this.z);
    return { kind: 'hooves', kmh: Math.abs(this.v) * DRIVING_METRES_PER_CELL * 3.6, ox: false, rough, beats: this.beats };
  }

  gauge(): [string, string] {
    const gait = gaitName(this.v);
    return [String(Math.round(Math.abs(this.v) * DRIVING_METRES_PER_CELL * 3.6)), `km/h · ${this.airborne ? 'jump' : gait === 'trot' ? this.breed.trot : gait}`];
  }

  prompt(): string | null {
    if (this.mounting) return this.mounting.off ? 'Getting down…' : 'Getting on…';
    if (this.blown) return `Your ${this.breed.kind} is blown · let it ${this.breed.trot}`;
    return null;
  }

  bump(loss: number): void { this.v *= 1 - THREE.MathUtils.clamp(loss, 0, 1); }

  setView(view: number): void {
    this.view = view;
    if (this.rider) this.rider.group.visible = view !== 1;
  }

  shot(view: number, out: CameraShot): void {
    const cx = this.x * CELL_SIZE, cz = this.z * CELL_SIZE, fx = Math.cos(this.yaw), fz = -Math.sin(this.yaw);
    // The ground's height, without the jolts of the gait.
    const { scale, seat } = this.breed;
    const y = this.y + seat.y * scale - HORSE.seat.y * HORSE.scale;
    if (view === 1) {
      const eye = y + 0.27;
      out.position.set(cx - fx * 0.005, eye, cz - fz * 0.005);
      out.look.set(cx + fx * 2, eye - 0.25, cz + fz * 2);
      out.rigid = true;
      return;
    }
    const back = view === 2 ? 1.15 : 0.62 + 0.16 * Math.max(0, this.v), up = view === 2 ? 0.95 : 0.34;
    let clear = back;
    for (let i = 1; i <= 12; i++) {
      const d = back * i / 12, h = y + 0.2 + (up - 0.2) * i / 12;
      if (this.world?.obstacles.hits(this.x - fx * d / CELL_SIZE, this.z - fz * d / CELL_SIZE, 0.03, h, h)) break;
      clear = d;
    }
    clear = Math.max(clear, 0.28);
    out.position.set(cx - fx * clear, y + up, cz - fz * clear);
    out.look.set(cx + fx * 0.22, y + 0.2, cz + fz * 0.22);
    out.rigid = false;
    out.follow = 9;
  }

  dispose(): void {
    if (this.horse) {
      if (this.world?.horses) this.world.horses.giveBack(this.horse);
      else this.horse.figure.dispose();
    }
    this.horse = null;
    this.rider?.dispose();
    this.rider = null;
    this.world?.traffic.setPlayer(null);
    this.object.removeFromParent();
  }
}
