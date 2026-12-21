import * as THREE from 'three';
import { EXPLORE_HUMAN_HEIGHT } from '../HumanScale.js';
import { BuildingInterior } from './BuildingInterior.js';
import type { BuildingEntrance } from './ObstacleMap.js';
import { PlayerFigure } from './PlayerFigure.js';
import { BuildingType, CELL_SIZE } from '@cityzen/shared';
import { createContactShadow } from '../CarManager.js';
import { deckLiftAt } from '../ground.js';
import type { ExploreWorld, FootSurface } from './ExploreWorld.js';
import type { Rideable } from '../CarManager.js';
import { nearbyVehicleDoor, setVehicleDoor, toggleVehicleDoor, vehicleDoorIsOpen, vehicleDoorSide, hasVehicleDoors, type DoorSide, type DoorRow } from '../VehicleDoors.js';
import { METRES_PER_CELL, angleDelta, approach, type CameraShot, type ExploreInput, type Handoff, type Traveller, type ExplorePose } from './types.js';

/** Cells per second: a brisk walk and a fast run at the figure's size (about 2.2 and 6.4 m/s). */
const WALK = 0.19;
const RUN = 0.55;
const BACKWARD = 0.12;
const ACCEL = 1.5;
/** How fast the body turns to the way it is told to walk, in radians per second. */
const TURN_RATE = 9;
/** How quickly the camera swings round behind the walker, and its top speed in radians per second. */
const FOLLOW_RATE = 4;
const FOLLOW_MAX = 3;
/** Radians turned per pixel dragged. */
const LOOK_RATE = 0.005;
const BODY_SCALE = EXPLORE_HUMAN_HEIGHT / 0.21;
const RADIUS = 0.05 * BODY_SCALE;
/** How far in from the edge of a bridge deck its parapets and railings reach, in cells. */
const PARAPET = 0.12;
const EYE = 0.18 * BODY_SCALE;
/** A jump of about two thirds of a metre at the figure's size, half a second long. */
const JUMP_SPEED = 0.46;
const GRAVITY = 1.85;
/** How high a kerb the walker steps straight up. */
const STEP_UP = 0.06;
/** Gap the camera keeps from walls and the ceiling, in cells. */
const CAMERA_CLEARANCE = 0.03;
/** Closest an over-the-shoulder camera may come before switching to the eyes, in cells. */
const MIN_REACH = 0.12;
/** The camera behind circles a point just over the head, this far up and this far off, in world units. */
const PIVOT = 0.224 * BODY_SCALE;
const BOOM = 0.75 * BODY_SCALE;
/** Radians it tips down as it zooms all the way out, to look over trees and parked cars. */
const ZOOM_TILT = 0.6;
/** Lowest that camera goes above the feet. */
const CAMERA_FLOOR = 0.04 * BODY_SCALE;
/** Steepest looks down and up: from behind, and through the eyes. */
const PITCH_DOWN = -1.2;
const PITCH_UP = [0.6, 1.1];
const MAX_PICK_DISTANCE = 4;
/** How close a car (or a boat, from the quay) must be to climb in. */
const BOARD_CAR = 0.7;
const BOARD_BOAT = 1.6;

/** A pedestrian on foot: sidewalks, parks, plazas and crossings. Traffic stops for you. */
export class WalkTraveller implements Traveller {
  readonly kind = 'walk';
  readonly views = ['Behind', 'Eyes'] as const;
  readonly object = new THREE.Group();
  handoff: Handoff | null = null;
  private interior = new BuildingInterior();
  readonly environment = this.interior.group;
  private door: BuildingEntrance | null = null;
  private cameraCut = false;
  private outside: { x: number; z: number; yaw: number } | null = null;
  private reach: { target: Rideable; vessel: boolean } | null = null;
  x = 0;
  z = 0;
  /** Where the body faces. */
  yaw = 0;
  /** Where the camera looks; a newly pressed direction goes by it. */
  heading = 0;
  /** Where the held keys lead. Fixed when they change, so the camera can swing round without bending the path. */
  private way: number | null = null;
  private wayKeys = 0;
  /** The camera is swinging round behind the body. */
  private following = false;
  /** The way the last step went. */
  private course = 0;
  private world: ExploreWorld | null = null;
  v = 0;
  private y = 0;
  private vy = 0;
  private ground = 0;
  private airborne = false;
  private pitch = -0.08;
  private stride = 0;
  /** Footfalls so far, fractional: a step sounds each time it passes a whole number. */
  private footPhase = 0;
  private distance = 0;
  private view = 0;
  private character = new PlayerFigure();
  private ownsCharacter = true;
  private get figure(): THREE.Group { return this.character.group; }
  private get fallback(): THREE.Group { return this.character.fallback; }
  private get avatar() { return this.character.avatar; }
  private carDoor: { target: Rideable; side: DoorSide; row: DoorRow } | null = null;
  private boarding: { target: Rideable; elapsed: number } | null = null;

  constructor() {
    const shadow = createContactShadow();
    shadow.scale.set(0.3 * BODY_SCALE, 1, 0.5 * BODY_SCALE);
    this.object.add(shadow, this.figure);
  }

  /** Move the actual skeleton into the car, retaining its loaded mesh and materials. */
  takeCharacter(): { character: PlayerFigure; position: THREE.Vector3; yaw: number } {
    this.pose();
    this.ownsCharacter = false;
    this.figure.removeFromParent();
    return { character: this.character, position: new THREE.Vector3(this.x * CELL_SIZE, this.y, this.z * CELL_SIZE), yaw: this.yaw };
  }

  acceptCharacter(character: PlayerFigure): void {
    this.character.dispose();
    this.character = character;
    this.ownsCharacter = true;
    character.reset();
    this.object.add(character.group);
  }

  place(world: ExploreWorld, tx: number, tz: number, strict: boolean, resume?: ExplorePose): boolean {
    const limit = strict ? MAX_PICK_DISTANCE : world.size;
    // Spiral out from the spot to the nearest place a person can stand, preferring sidewalks.
    let best: [number, number] | null = null;
    let bestScore = Infinity;
    // Look one ring past the first standable spot, so a sidewalk beside the road wins over the road itself.
    const exact = resume && !this.blocked(world, tx, tz, world.groundY(tx, tz));
    if (exact) best = [tx, tz];
    let stopAt = exact ? -1 : limit;
    for (let r = 0; r <= stopAt; r++) {
      if (best) stopAt = Math.min(stopAt, r);
      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          for (const [ox, oz] of [[0.5, 0.5], [0.12, 0.5], [0.88, 0.5], [0.5, 0.12], [0.5, 0.88]]) {
            const x = Math.floor(tx) + dx + ox, z = Math.floor(tz) + dz + oz;
            if (this.blocked(world, x, z, 0)) continue;
            const score = Math.hypot(x - tx, z - tz) - (world.onSidewalk(x, z) ? 0.6 : 0)
              + (world.surfaceAt(x, z) === 'road' ? 0.5 : 0);
            if (score < bestScore) {
              bestScore = score;
              best = [x, z];
            }
          }
        }
      }
    }
    if (!best) return false;
    [this.x, this.z] = best;
    // Face along the street if there is one next to us.
    this.face(world.surfaceAt(this.x + 1, this.z) === 'road' || world.surfaceAt(this.x - 1, this.z) === 'road' ? -Math.PI / 2 : 0);
    if (resume) this.face(resume.yaw);
    this.y = this.ground = world.groundY(this.x, this.z);
    this.v = this.vy = 0;
    this.airborne = false;
    this.pose();
    return true;
  }

  /** Outdoor coordinates to use when the game reloads. */
  getResumePosition(): { x: number; z: number; yaw: number } {
    // Interiors use their own coordinates. Reload at the entrance in the outdoor world.
    return this.outside ?? { x: this.x, z: this.z, yaw: this.heading };
  }

  /** Turns the body and the camera behind it to `yaw`. */
  face(yaw: number): void {
    this.yaw = this.heading = this.course = yaw;
    this.way = null;
    this.following = false;
  }

  /**
   * Footfalls on what is underfoot, and a thud on landing from a jump or a
   * fall, at about the rate the figure's feet come down.
   */
  private footsteps(world: ExploreWorld, dt: number, speed: number, running: boolean, landedFrom: number | null): void {
    if (!world.onFootstep) return;
    if (landedFrom !== null && !this.airborne) {
      world.onFootstep(this.footSurface(world), Math.min(1.6, 0.9 + Math.abs(landedFrom) * 0.4));
      this.footPhase = Math.floor(this.footPhase) + 0.5;
      return;
    }
    if (this.airborne) return;
    if (speed < 0.02) {
      // The next step after standing still comes promptly.
      this.footPhase = Math.ceil(this.footPhase) - 0.15;
      return;
    }
    // In time with the figure's feet: 2.5 steps a second walking, 3.65 running.
    const cadence = speed <= WALK ? 1.3 + 1.2 * speed / WALK : 2.5 + 1.15 * Math.min(1, (speed - WALK) / (RUN - WALK));
    const before = Math.floor(this.footPhase);
    this.footPhase += cadence * dt;
    if (Math.floor(this.footPhase) === before) return;
    world.onFootstep(this.footSurface(world), running && speed > WALK ? 1.3 : 0.6 + 0.4 * Math.min(1, speed / WALK));
  }

  private footSurface(world: ExploreWorld): FootSurface {
    if (this.outside) return 'wood';
    switch (world.surfaceAt(this.x, this.z)) {
      case 'road': return 'concrete';
      case 'lot': return world.onSidewalk(this.x, this.z) || world.typeAt(this.x, this.z) !== BuildingType.PARK ? 'concrete' : 'grass';
      case 'ground': return world.onSidewalk(this.x, this.z) ? 'concrete' : 'grass';
      default: return 'grass';
    }
  }

  private blocked(world: ExploreWorld, x: number, z: number, y: number, parapet = PARAPET): boolean {
    if (this.outside) return this.interior.blocked(x, z, RADIUS);
    // Up on a bridge, the parapets stand inside the deck's edge: keep clear of them.
    const reach = deckLiftAt(x, z) > 0.05 ? RADIUS + parapet : RADIUS;
    for (const [ox, oz] of [[reach, 0], [-reach, 0], [0, reach], [0, -reach]]) {
      const s = world.surfaceAt(x + ox, z + oz);
      if (s === 'water' || s === 'outside') return true;
    }
    return world.obstacles.hits(x, z, RADIUS, y + STEP_UP, y + EXPLORE_HUMAN_HEIGHT);
  }

  /** A traffic car or boat close enough to climb into. */
  private inReach(world: ExploreWorld): { target: Rideable; vessel: boolean } | null {
    const car = world.traffic.nearestRideable(this.x, this.z, BOARD_CAR);
    if (car) return { target: car, vessel: false };
    const boat = world.boats.nearestRideable(this.x, this.z, BOARD_BOAT);
    return boat ? { target: boat, vessel: true } : null;
  }

  prompt(): string | null {
    if (this.boarding) return 'Opening door…';
    if (this.outside) {
      if (this.interior.atExit(this.x, this.z)) {
        const name = this.interior.entrance?.name;
        return name ? `E: leave ${name}` : 'E: leave home';
      }
      const destination = this.interior.liftDestination(this.x, this.z);
      if (destination) return `E: take lift to ${destination}`;
      return this.interior.storeyName ? `${this.interior.storeyName} · Use the lift to change floors`
        : `Inside ${this.interior.entrance?.floorPlan ? this.interior.entrance.name : 'home'} · W/A/S/D walk · drag to look · E at the door to leave`;
    }
    if (this.door) return this.door.name ? `E: enter ${this.door.name}` : `E: enter this ${this.door.label}`;
    if (this.carDoor) return `F: ${vehicleDoorIsOpen(this.carDoor.target.mesh, this.carDoor.side, this.carDoor.row) ? 'close' : 'open'} door · E: drive this car`;
    if (!this.reach) return null;
    return this.reach.vessel ? 'E: ride this boat' : 'E: drive this car';
  }

  setView(view: number): void {
    this.view = view;
    this.figure.visible = view !== 1;
  }

  update(dt: number, input: ExploreInput, world: ExploreWorld): void {
    this.world = world;
    if (this.outside && this.interior.entrance) {
      const previous = this.interior.entrance;
      const current = world.obstacles.entrance(previous.key);
      if (!current) {
        this.leaveHome(world);
      } else if (current.liveBuilding !== previous.liveBuilding) {
        this.interior.enter(current, this.interior.storeyId);
        this.x += current.x - previous.x;
        this.z += current.z - previous.z;
        if (this.interior.blocked(this.x, this.z, RADIUS)) {
          const entry = this.interior.landingPosition();
          this.x = entry.x;
          this.z = entry.z;
        }
        this.cameraCut = true;
      }
    }
    this.door = this.outside ? null : world.obstacles.entranceNear(this.x, this.z);
    this.reach = this.outside ? null : this.inReach(world);
    this.carDoor = this.outside ? null : nearbyVehicleDoor(world.traffic.getCars(), this.x, this.z);
    if (this.carDoor) this.reach = { target: this.carDoor.target, vessel: false };
    if (this.boarding) {
      const boarding = this.boarding;
      const moving = input.forward || input.back || input.left || input.right || input.action;
      if (moving || Math.abs(boarding.target.v) > .02 || !world.traffic.getCars().some(car => car.mesh === boarding.target.mesh)
        || Math.hypot(this.x - boarding.target.x, this.z - boarding.target.z) > BOARD_CAR) {
        this.boarding = null;
      } else {
        this.character.walk(dt, 0, null);
        boarding.elapsed += dt;
        if (boarding.elapsed >= .4) {
          this.handoff = { kind: 'drive', x: this.x, z: this.z, yaw: this.yaw, target: boarding.target };
          this.boarding = null;
        }
        return;
      }
    }
    if (input.door && this.carDoor) {
      toggleVehicleDoor(this.carDoor.target.mesh, this.carDoor.side, this.carDoor.row);
      return;
    }
    if (input.use && this.outside) {
      if (this.interior.atExit(this.x, this.z)) {
        this.leaveHome(world);
        return;
      }
      const landing = this.interior.takeLift(this.x, this.z);
      if (landing) {
        this.x = landing.x;
        this.z = landing.z;
        this.v = this.vy = 0;
        this.airborne = false;
        this.y = this.ground = this.interior.floor;
        this.cameraCut = true;
        return;
      }
    }
    if (input.use && this.door) {
      this.outside = { x: this.x, z: this.z, yaw: this.yaw };
      this.interior.enter(this.door);
      const entry = this.interior.entryPosition();
      this.x = entry.x;
      this.z = entry.z;
      this.face(Math.PI / 2);
      this.y = this.ground = this.interior.floor;
      this.v = this.vy = 0;
      this.airborne = false;
      this.pitch = -0.08;
      this.reach = null;
      this.cameraCut = true;
      world.traffic.setPlayer(null);
      this.pose();
      return;
    }
    if (input.use && this.reach) {
      if (!this.reach.vessel && hasVehicleDoors(this.reach.target.mesh) && Math.abs(this.reach.target.v) <= .02) {
        const target = this.reach.target;
        setVehicleDoor(target.mesh, vehicleDoorSide(target, this.x, this.z), true, 1.5);
        this.boarding = { target, elapsed: 0 };
        return;
      }
      this.handoff = { kind: this.reach.vessel ? 'ride' : 'drive', x: this.x, z: this.z, yaw: this.yaw, ...this.reach };
      return;
    }
    this.heading -= input.lookX * LOOK_RATE;
    this.pitch = THREE.MathUtils.clamp(this.pitch - input.lookY * LOOK_RATE, PITCH_DOWN, PITCH_UP[this.view]);

    // The keys set off relative to the camera. The body turns to go that way and
    // the camera comes round behind it; dragging steers, or circles a standing figure.
    const ahead = Number(input.forward) - Number(input.back), aside = Number(input.left) - Number(input.right);
    const eyes = this.view === 1;
    const keys = ahead * 3 + aside;
    if (eyes || !keys) {
      this.way = null;
    } else if (this.way === null || keys !== this.wayKeys) {
      this.way = this.heading + Math.atan2(aside, ahead);
    } else {
      this.way -= input.lookX * LOOK_RATE;
    }
    this.wayKeys = keys;
    if (eyes) this.yaw = this.heading;
    let target = 0;
    if (ahead || aside) {
      const way = this.way ?? this.heading + Math.atan2(aside, ahead);
      const steep = world.surfaceAt(this.x, this.z) === 'steep';
      target = (eyes && ahead < 0 ? BACKWARD : input.shift ? RUN : WALK) * (steep ? 0.6 : 1);
      if (eyes) {
        this.course = way;
      } else {
        this.yaw += THREE.MathUtils.clamp(angleDelta(this.yaw, way), -TURN_RATE * dt, TURN_RATE * dt);
        this.course = this.yaw;
        // Turn round on the spot rather than in an arc.
        target *= Math.max(0, Math.cos(angleDelta(this.yaw, way)));
      }
    }
    if (this.way !== null) this.following = true;
    else if (eyes || input.lookX) this.following = false;
    if (this.following) {
      const off = angleDelta(this.heading, this.way ?? this.yaw);
      const most = FOLLOW_MAX * dt;
      this.heading += THREE.MathUtils.clamp(off * (1 - Math.exp(-dt * FOLLOW_RATE)), -most, most);
    }
    this.v = approach(this.v, target, ACCEL * dt);

    const dx = Math.cos(this.course) * this.v * dt;
    const dz = -Math.sin(this.course) * this.v * dt;
    const x0 = this.x, z0 = this.z;
    // Already pressed against a parapet (as when put down there): free to walk away from it.
    const parapet = this.blocked(world, this.x, this.z, this.y) ? 0 : PARAPET;
    if (!this.blocked(world, this.x + dx, this.z + dz, this.y, parapet)) {
      this.x += dx;
      this.z += dz;
    } else if (!this.blocked(world, this.x + dx, this.z, this.y, parapet)) {
      this.x += dx;
    } else if (!this.blocked(world, this.x, this.z + dz, this.y, parapet)) {
      this.z += dz;
    } else {
      this.v = 0;
    }
    const moved = Math.hypot(this.x - x0, this.z - z0);
    if (!this.outside) this.avoidTraffic(world);
    this.distance += Math.hypot(this.x - x0, this.z - z0);

    // Kerbs are stepped onto; jumps arc under gravity.
    const ground = this.ground = this.outside ? this.interior.floor : Math.max(
      world.groundY(this.x, this.z),
      world.obstacles.walkableTopAt(this.x, this.z, this.y + STEP_UP),
    );
    const landedFrom = this.airborne ? this.vy : null;
    if (input.action && !this.airborne && !this.outside) {
      this.vy = JUMP_SPEED;
      this.airborne = true;
    }
    if (!this.airborne && ground < this.y - STEP_UP) {
      this.vy = 0;
      this.airborne = true;
    }
    if (this.airborne) {
      this.vy -= GRAVITY * dt;
      this.y += this.vy * dt;
      if (this.y <= ground) {
        this.y = ground;
        this.vy = 0;
        this.airborne = false;
      }
    } else {
      this.y += (ground - this.y) * (1 - Math.exp(-dt * 25));
    }

    const speed = this.v;
    this.stride += speed * dt * (input.shift ? 21 : 45);
    const swing = Math.sin(this.stride) * Math.min(1, speed / WALK) * (input.shift && speed > WALK ? 0.75 : 0.5);
    this.character.walk(dt, moved * CELL_SIZE, this.airborne ? this.vy / JUMP_SPEED : null, swing);
    this.pose();
    this.footsteps(world, dt, speed, input.shift, landedFrom);

    // Cars stop for a pedestrian in the road.
    const onRoad = !this.outside && world.surfaceAt(this.x, this.z) === 'road';
    world.traffic.setPlayer(onRoad ? { x: this.x, z: this.z, yaw: this.yaw, v: 0 } : null);
  }

  private leaveHome(world: ExploreWorld): void {
    const outside = this.outside!;
    this.outside = null;
    this.interior.leave();
    this.x = outside.x;
    this.z = outside.z;
    this.face(outside.yaw);
    this.y = this.ground = world.groundY(this.x, this.z);
    if (this.blocked(world, this.x, this.z, this.y)) this.place(world, this.x, this.z, false);
    this.v = this.vy = 0;
    this.airborne = false;
    this.door = null;
    this.cameraCut = true;
    this.setView(this.view);
    this.pose();
  }

  /** Step out of the way of a car rather than walking through it. */
  private avoidTraffic(world: ExploreWorld): void {
    for (const car of world.traffic.getCars()) {
      const nx = this.x - car.x, nz = this.z - car.z;
      const d = Math.hypot(nx, nz);
      if (d >= 0.26 || d < 1e-6) continue;
      const push = 0.26 - d;
      const px = this.x + (nx / d) * push, pz = this.z + (nz / d) * push;
      if (!this.blocked(world, px, pz, this.y)) {
        this.x = px;
        this.z = pz;
      }
    }
  }

  private pose(): void {
    this.object.position.set(this.x * CELL_SIZE, this.y, this.z * CELL_SIZE);
    this.object.rotation.y = this.yaw;
    // The shadow stays on the ground through a jump.
    this.object.children[0].position.y = this.ground - this.y + 0.006;
  }

  gauge(): [string, string] {
    const m = this.distance * METRES_PER_CELL;
    return m < 1000 ? [String(Math.round(m)), 'm walked'] : [(m / 1000).toFixed(2), 'km walked'];
  }

  shot(view: number, out: CameraShot): void {
    const cx = this.x * CELL_SIZE, cz = this.z * CELL_SIZE;
    const fx = Math.cos(this.heading), fz = -Math.sin(this.heading);
    const zoom = out.zoom ?? 1;
    const tilt = view === 1 || this.outside ? 0 : ZOOM_TILT * Math.max(0, 1 - 1 / zoom);
    const pitch = Math.max(PITCH_DOWN, this.pitch - tilt);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const bob = this.airborne ? 0 : Math.abs(Math.sin(this.stride)) * 0.004 * BODY_SCALE * Math.min(1, this.v / RUN);
    // Circle a point over the head, so that level the view runs down the street
    // with the horizon and sky in it and the whole figure below. Looking up,
    // the camera comes in along the ground instead of sinking into it.
    const pivot = this.y + PIVOT;
    const length = BOOM * zoom;
    const boom = sp > 0 ? Math.min(length, (PIVOT - CAMERA_FLOOR) / sp) : length;
    const wanted = boom * cp;
    let reach = wanted;
    if (view !== 1) reach = this.clearReach(fx, fz, wanted / CELL_SIZE, pivot - sp * boom) * CELL_SIZE;
    let y = pivot - sp * boom * reach / wanted;
    if (this.outside) y = Math.min(y, this.interior.ceiling - CAMERA_CLEARANCE * CELL_SIZE);
    // Far back on a slope, the ground there can be higher than here.
    else if (this.world) y = Math.max(y, this.world.groundY(this.x - fx * reach / CELL_SIZE, this.z - fz * reach / CELL_SIZE) + CAMERA_FLOOR);
    // With a wall right behind, the over-the-shoulder camera would sit inside
    // the head: look through the eyes until there is room again.
    const eyes = view === 1 || reach < MIN_REACH * CELL_SIZE;
    this.figure.visible = !eyes;
    if (eyes) {
      const eye = this.y + EYE + bob;
      out.position.set(cx + fx * 0.02 * BODY_SCALE, eye, cz + fz * 0.02 * BODY_SCALE);
      out.look.set(cx + fx * cp * 2, eye + sp * 2, cz + fz * cp * 2);
      out.rigid = true;
      return;
    }
    out.position.set(cx - fx * reach, y, cz - fz * reach);
    out.look.set(out.position.x + fx * cp * 3, out.position.y + sp * 3, out.position.z + fz * cp * 3);
    // Easing indoors would swing the camera through walls on a turn.
    out.rigid = this.cameraCut || !!this.outside;
    this.cameraCut = false;
  }

  /**
   * How far behind the walker the camera can sit, in cells, before a wall.
   * Outdoors never so near that the view has to jump to the eyes: walls are
   * see-through from inside, and the walker should stay in sight.
   */
  private clearReach(fx: number, fz: number, wanted: number, y: number): number {
    const steps = Math.max(12, Math.ceil(wanted / 0.04));
    let clear = 0;
    for (let i = 1; i <= steps; i++) {
      const d = (wanted * i) / steps;
      const x = this.x - fx * d, z = this.z - fz * d;
      if (this.outside ? !this.interior.inView(x, z, CAMERA_CLEARANCE) : this.world?.obstacles.hits(x, z, CAMERA_CLEARANCE, y)) break;
      clear = d;
    }
    return this.outside ? clear : Math.max(clear, Math.min(wanted, MIN_REACH));
  }

  dispose(): void {
    if (this.outside) {
      this.x = this.outside.x;
      this.z = this.outside.z;
    }
    this.interior.dispose();
    if (this.ownsCharacter) this.character.dispose();
    this.object.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      child.geometry.dispose();
      (child.material as THREE.Material).dispose();
    });
  }
}

