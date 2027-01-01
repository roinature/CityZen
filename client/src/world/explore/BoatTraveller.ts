import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { createBoatMesh } from '../BoatManager.js';
import type { VesselHull } from '../BoatManager.js';
import type { Ocean } from '../Ocean.js';
import { BoatSpray } from './BoatSpray.js';
import type { ExploreWorld } from './ExploreWorld.js';
import { METRES_PER_CELL, angleDelta, approach, type CameraShot, type EngineState, type ExploreInput, type Traveller, type ExplorePose } from './types.js';

const WATER_Y = 0.012;
/** Our hull's id in the wake field; the traffic's count up from 1. */
const PLAYER_HULL = 0;
const HALF_LEN = 0.34;
const HALF_BEAM = 0.11;
const THRUST = 1.3;
const REVERSE = 0.7;
const DRAG = 0.35;
const MAX_SPEED = 3.4;
const MAX_REVERSE = 0.9;
/** Turn rate per unit speed, and the least the rudder can do while barely moving. */
const RUDDER = 0.7;
const RUDDER_MIN = 0.35;
const MAX_TURN = 1.3;
/** Fraction of sideways slip kept each second: boats skid through turns. */
const SLIP_DECAY = 1.8;
/** Our hull's relative mass: its footprint, as for the vessels in BoatManager. */
const OWN_MASS = HALF_LEN * 2 * HALF_BEAM * 2;
/** Hulls barely rebound: most of a strike goes into crumpling and the water. */
const RESTITUTION = 0.25;
/** Closing speed (cells/s, about 2.4 knots) below which hulls only nudge. */
const ACCIDENT_MIN = 0.25;
/** Closing speed of the worst accident (about 24 knots). */
const ACCIDENT_FULL = 2.5;
/** Hull damage from one full-strength strike; at 1 she is holed and sinks. */
const DAMAGE_PER_STRIKE = 0.55;
/** A wrecked hull keeps this share of its power and top speed. */
const WRECKED_POWER = 0.35;
/** Seconds the accident notice stays up. */
const NOTICE_SECONDS = 4;
/** Points round our hull outline, as (along, across) fractions of the half extents. */
const OUTLINE: ReadonlyArray<readonly [number, number]> = [
  [1, 0], [0.7, 0.8], [0.7, -0.8], [0.25, 1], [0.25, -1], [-0.3, 1], [-0.3, -1], [-1, 1], [-1, -1], [-1, 0],
];
const MAX_PICK_DISTANCE = 6;
const SUBSTEP = 0.06;

/** A motor yacht on the city's lakes, rivers and harbours. */
export class BoatTraveller implements Traveller {
  readonly kind = 'boat';
  /** Forward or reverse thrust was held last frame (for the engine note). */
  private throttle = false;
  readonly views = ['Chase', 'Helm', 'High'] as const;
  readonly object = new THREE.Group();
  private hull: THREE.Group;
  private wake: THREE.Mesh;
  x = 0;
  z = 0;
  yaw = 0;
  v = 0;
  private slip = 0;
  private turn = 0;
  private time = 0;
  private camYaw = 0;
  private ocean: Ocean | null;
  private spray = new BoatSpray();
  /** Droplet emission carried between frames, per emitter. */
  private sprayDebt = [0, 0];
  private propellers: THREE.Object3D[] = [];
  /** Hull damage, 0..1: costs power and speed, and makes her sit low and list. */
  private damage = 0;
  /** Sunk to the deck: engines dead, waiting for the player to abandon ship. */
  private sinking = 0;
  private notice = 0;
  private noticeText = '';
  /** Extra heel from the last strike, rolling out. */
  private lurch = 0;
  private lurchVel = 0;
  /** Heel from turning, swell and damage, eased; the lurch sits on top of it. */
  private roll = 0;
  /** A spot of the world the environment gets added to (spray lives in world space). */
  readonly environment: THREE.Object3D;

  constructor(ocean: Ocean | null = null) {
    this.ocean = ocean;
    const { group, wake } = createBoatMesh('yacht');
    this.hull = group;
    this.wake = wake;
    this.object.add(group);
    group.traverse(child => { if (child.name === 'propeller') this.propellers.push(child); });
    this.environment = this.spray.points;
  }

  place(world: ExploreWorld, tx: number, tz: number, strict: boolean, resume?: ExplorePose, facing?: number): boolean {
    let best: { x: number; z: number; yaw: number } | null = null;
    let bestScore = strict ? MAX_PICK_DISTANCE : Infinity;
    if (resume && !this.blocked(world, tx, tz, resume.yaw)) {
      best = { x: tx, z: tz, yaw: resume.yaw };
      bestScore = -Infinity;
    }
    // A picked spot looks round it, anywhere in the region; otherwise the whole town is searched.
    const reach = MAX_PICK_DISTANCE + 1;
    const [x0, x1, z0, z1] = strict
      ? [Math.floor(tx - reach), Math.floor(tx + reach), Math.floor(tz - reach), Math.floor(tz + reach)]
      : [0, world.size - 1, 0, world.size - 1];
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const x = cx + 0.5, z = cz + 0.5;
        if (world.surfaceAt(x, z) !== 'water') continue;
        // Keep off the shore: every bit of land round the cell counts against it.
        let shore = 0;
        for (let dx = -1; dx <= 1; dx++) {
          for (let dz = -1; dz <= 1; dz++) if (world.surfaceAt(x + dx, z + dz) !== 'water') shore++;
        }
        const dist = Math.hypot(x - tx, z - tz) + shore * 0.6;
        if (dist >= bestScore + 3) continue;
        // Point down the longest run of open water, and prefer a spot with room to get going.
        for (let i = 0; i < 8; i++) {
          const yaw = (i * Math.PI) / 4;
          if (this.blocked(world, x, z, yaw)) continue;
          // Turning away from the way the overview looked costs up to a cell.
          const away = facing === undefined ? 0 : (1 - Math.cos(angleDelta(facing, yaw))) / 2;
          const score = dist + Math.max(0, 3 - this.openWater(world, x, z, yaw)) + away;
          if (score >= bestScore) continue;
          best = { x, z, yaw };
          bestScore = score;
        }
      }
    }
    if (!best) return false;
    ({ x: this.x, z: this.z, yaw: this.yaw } = best);
    this.camYaw = this.yaw;
    this.v = this.slip = this.turn = 0;
    this.pose(0);
    return true;
  }

  /** Clear water straight ahead, in cells (up to 6). */
  private openWater(world: ExploreWorld, x: number, z: number, yaw: number): number {
    const fx = Math.cos(yaw), fz = -Math.sin(yaw);
    for (let d = 0.25; d <= 6; d += 0.25) {
      if (this.blocked(world, x + fx * d, z + fz * d, yaw)) return d;
    }
    return 6;
  }

  private blocked(world: ExploreWorld, x: number, z: number, yaw: number): boolean {
    const fx = Math.cos(yaw), fz = -Math.sin(yaw);
    const rx = -fz, rz = fx;
    for (const [a, b] of [[1, 0], [0.6, 1], [0.6, -1], [-1, 1], [-1, -1], [0, 1], [0, -1]]) {
      const px = x + fx * HALF_LEN * a + rx * HALF_BEAM * b;
      const pz = z + fz * HALF_LEN * a + rz * HALF_BEAM * b;
      if (world.surfaceAt(px, pz) !== 'water' || world.obstacles.heightAt(px, pz) > 0.05) return true;
    }
    return false;
  }

  /**
   * The outboard's note: it revs with the throttle and with speed through the
   * water, and settles to idle when the throttle is off.
   */
  engineState(): EngineState {
    const speed = Math.min(1, Math.abs(this.v) / MAX_SPEED);
    const rpm = this.throttle ? 1600 + 4400 * speed : 900 + 1800 * speed;
    return { kind: 'boat', rpm, throttle: this.throttle && this.damage < 1, running: this.damage < 1 };
  }

  update(dt: number, input: ExploreInput, world: ExploreWorld): void {
    this.time += dt;
    this.notice = Math.max(0, this.notice - dt);
    const holed = this.damage >= 1;
    if (holed) this.sinking = Math.min(1, this.sinking + dt / 8);
    this.throttle = !holed && (input.forward || input.back);
    // Damage takes power and top speed; a holed hull has no engines at all.
    const power = holed ? 0 : 1 - (1 - WRECKED_POWER) * this.damage;
    let thrust = 0;
    if (input.action && !holed) thrust = -Math.sign(this.v) * THRUST * 1.4;
    else if (input.forward) thrust = THRUST * power;
    else if (input.back) thrust = -REVERSE * power;
    this.v += (thrust - this.v * DRAG * (holed ? 3 : 1)) * dt;
    if (input.action && Math.abs(this.v) < 0.05) this.v = 0;
    this.v = THREE.MathUtils.clamp(this.v, -MAX_REVERSE * Math.max(power, 0.2), MAX_SPEED * Math.max(power, 0.2));

    // The rudder needs water flowing past it; a little prop wash turns her at rest.
    const steer = holed ? 0 : Number(input.left) - Number(input.right);
    const authority = Math.min(MAX_TURN, RUDDER_MIN + Math.abs(this.v) * RUDDER) * Math.sign(this.v || 1);
    this.turn = approach(this.turn, steer * authority, 2.2 * dt);
    // Turning throws the stern out: a slide that the water slowly takes away.
    this.slip += (this.turn * this.v * 0.12 - this.slip * SLIP_DECAY) * dt;

    const steps = Math.max(1, Math.ceil((Math.abs(this.v) + Math.abs(this.slip)) * dt / SUBSTEP));
    for (let i = 0; i < steps; i++) this.step(world, dt / steps);
    this.strikeVessels(world);
    this.camYaw += angleDelta(this.camYaw, this.yaw) * (1 - Math.exp(-dt * 3));
    // The strike's heel rolls out like a pendulum, damped by the water.
    this.lurchVel += (-this.lurch * 14 - this.lurchVel * 2.2) * dt;
    this.lurch += this.lurchVel * dt;
    this.pose(dt);
    this.throwSpray(dt);
  }

  private step(world: ExploreWorld, h: number): void {
    const yaw = this.yaw + this.turn * h;
    if (!this.blocked(world, this.x, this.z, yaw)) this.yaw = yaw;
    else this.turn *= 0.5;
    const fx = Math.cos(this.yaw), fz = -Math.sin(this.yaw);
    const dx = (fx * this.v - fz * this.slip) * h;
    const dz = (fz * this.v + fx * this.slip) * h;
    if (!this.blocked(world, this.x + dx, this.z + dz, this.yaw)) {
      this.x += dx;
      this.z += dz;
    } else if (!this.blocked(world, this.x + dx, this.z, this.yaw)) {
      this.x += dx;
      this.v *= 0.97;
    } else if (!this.blocked(world, this.x, this.z + dz, this.yaw)) {
      this.z += dz;
      this.v *= 0.97;
    } else {
      // Ran aground or into the quay: a soft bump back.
      this.v *= -0.2;
      this.slip = 0;
    }
  }

  /**
   * Hulls are oriented boxes: our outline inside another vessel pushes us out,
   * and its corners inside us push the other way. The impulse is shared by mass,
   * so a yacht glances off a container ship while a dinghy-sized hull gets shoved.
   */
  private strikeVessels(world: ExploreWorld): void {
    const fx = Math.cos(this.yaw), fz = -Math.sin(this.yaw);
    const own: Box = { x: this.x, z: this.z, yaw: this.yaw, halfLength: HALF_LEN, halfBeam: HALF_BEAM };
    for (const hull of world.boats.getHulls()) {
      const reach = hull.halfLength + HALF_LEN + 0.2;
      if ((hull.x - this.x) ** 2 + (hull.z - this.z) ** 2 > reach * reach) continue;
      const ox = Math.cos(hull.yaw), oz = -Math.sin(hull.yaw);
      let hit: Contact | null = null;
      for (const [a, b] of OUTLINE) {
        const mine = penetration(this.x + fx * HALF_LEN * a - fz * HALF_BEAM * b,
          this.z + fz * HALF_LEN * a + fx * HALF_BEAM * b, hull);
        if (mine && (!hit || mine.depth > hit.depth)) hit = mine;
      }
      // Their outline, sampled finely enough along a long hull to find our small one.
      const steps = Math.max(2, Math.ceil(hull.halfLength / 0.12));
      for (let i = -steps; i <= steps; i++) {
        for (const b of [-1, 1]) {
          const a = i / steps;
          const theirs = penetration(hull.x + ox * hull.halfLength * a - oz * hull.halfBeam * b,
            hull.z + oz * hull.halfLength * a + ox * hull.halfBeam * b, own);
          if (theirs && (!hit || theirs.depth > hit.depth)) hit = { ...theirs, nx: -theirs.nx, nz: -theirs.nz };
        }
      }
      if (hit) this.collide(world, hull, hit);
    }
  }

  /** Resolves one contact; the normal points from the other vessel towards us. */
  private collide(world: ExploreWorld, hull: VesselHull, hit: Contact): void {
    const { nx, nz, px, pz } = hit;
    const fx = Math.cos(this.yaw), fz = -Math.sin(this.yaw);
    const rx = -fz, rz = fx;
    const ux = fx * this.v + rx * this.slip, uz = fz * this.v + rz * this.slip;
    const closing = (ux - hull.vx) * nx + (uz - hull.vz) * nz;
    const share = hull.mass / (hull.mass + OWN_MASS);
    // Separate the hulls by mass: we take most of it against a big ship.
    const push = hit.depth * share + 1e-3;
    if (!this.blocked(world, this.x + nx * push, this.z + nz * push, this.yaw)) {
      this.x += nx * push;
      this.z += nz * push;
    }
    const theirShove = -hit.depth * (1 - share);
    if (closing >= 0) {
      if (theirShove) world.boats.strike(hull.id, 0, 0, nx * theirShove, nz * theirShove, 0);
      return;
    }
    const impulse = -(1 + RESTITUTION) * closing / (1 / OWN_MASS + 1 / hull.mass);
    const dvx = impulse / OWN_MASS * nx, dvz = impulse / OWN_MASS * nz;
    this.v += dvx * fx + dvz * fz;
    this.slip += dvx * rx + dvz * rz;
    // A blow off the centreline slews the bow round.
    const cx = px - this.x, cz = pz - this.z;
    this.turn += THREE.MathUtils.clamp((cz * dvx - cx * dvz) * 6, -1.5, 1.5);
    const strength = -closing;
    const severity = Math.min(1, strength / ACCIDENT_FULL);
    world.boats.strike(hull.id, -impulse / hull.mass * nx, -impulse / hull.mass * nz,
      nx * theirShove, nz * theirShove, strength > ACCIDENT_MIN ? severity : 0);
    if (strength <= ACCIDENT_MIN) return;
    this.accident(world, hull, px, pz, nx, nz, severity);
  }

  /** A marine accident: a crunch, a sheet of water, a lurch, and hull damage. */
  private accident(world: ExploreWorld, hull: VesselHull, px: number, pz: number, nx: number, nz: number, severity: number): void {
    // Being run down by something far heavier hurts more.
    const weight = Math.min(2, 0.6 + hull.mass / (hull.mass + OWN_MASS));
    const before = this.damage;
    this.damage = Math.min(1, this.damage + DAMAGE_PER_STRIKE * severity * weight);
    world.onCrash?.(severity);
    const wx = px * CELL_SIZE, wz = pz * CELL_SIZE;
    this.spray.burst(wx, this.waterAt(wx, wz), wz, -nx, -nz, severity);
    // Heel away from the blow.
    const side = Math.sign(nx * -Math.sin(this.yaw) + nz * Math.cos(this.yaw)) || 1;
    this.lurchVel += side * (0.8 + 2.2 * severity);
    const what = hull.name ?? (hull.kind === 'cargo' ? 'container ship' : hull.kind === 'fishing' ? 'trawler' : hull.kind);
    if (this.damage >= 1 && before < 1) {
      this.noticeText = `Collision with a ${what} · hull breached, she's sinking · Esc to abandon ship`;
    } else {
      this.noticeText = `Marine accident: collision with a ${what} · hull damage ${Math.round(this.damage * 100)}%`;
    }
    this.notice = NOTICE_SECONDS;
  }

  prompt(): string | null {
    if (this.notice > 0) return this.noticeText;
    if (this.damage >= 1) return 'Hull breached · engines dead · Esc to abandon ship';
    if (this.damage > 0.3) return `Hull damage ${Math.round(this.damage * 100)}% · she's slow and listing`;
    return null;
  }

  private waterAt(x: number, z: number): number {
    const ocean = this.ocean?.isVisible() ? this.ocean : null;
    return ocean ? ocean.heightAt(x, z) : WATER_Y;
  }

  /**
   * The outboards dig a rooster tail out behind the transom and churn white
   * water at the props; at speed the bow throws spray out to either side.
   */
  private throwSpray(dt: number): void {
    const speed = Math.abs(this.v) / MAX_SPEED;
    const ahead = this.v >= 0;
    const fx = Math.cos(this.yaw), fz = -Math.sin(this.yaw);
    const rx = -fz, rz = fx;
    const bvx = fx * this.v * CELL_SIZE, bvz = fz * this.v * CELL_SIZE;
    const tmp = new THREE.Vector3();
    this.object.updateMatrixWorld(true);
    // Engine wash: churn when the throttle is open, a tall plume at speed.
    const engineRate = this.throttle ? 90 + 260 * speed : speed > 0.08 ? 50 * speed : 0;
    this.sprayDebt[0] += engineRate * dt;
    while (this.sprayDebt[0] >= 1) {
      this.sprayDebt[0] -= 1;
      const prop = this.propellers[Math.floor(Math.random() * this.propellers.length)];
      if (!prop) break;
      prop.getWorldPosition(tmp);
      const y = this.waterAt(tmp.x, tmp.z) + 0.005;
      const back = ahead ? -1 : 1;
      const kick = 0.25 + 1.2 * speed;
      const up = 0.35 + (ahead ? 1.15 : 0.4) * speed + Math.random() * 0.35;
      const spread = (Math.random() - 0.5) * (0.12 + 0.35 * speed);
      this.spray.emit(
        tmp.x, y, tmp.z,
        bvx * 0.35 + fx * back * kick * (0.7 + Math.random() * 0.6) + rx * spread,
        up,
        bvz * 0.35 + fz * back * kick * (0.7 + Math.random() * 0.6) + rz * spread,
        0.009 + Math.random() * 0.013 + 0.014 * speed, 0.5 + Math.random() * 0.5,
      );
    }
    // Bow spray: sheets peeling off both sides of the stem once she's planing.
    const bowRate = ahead && speed > 0.3 ? 140 * (speed - 0.3) : 0;
    this.sprayDebt[1] += bowRate * dt;
    while (this.sprayDebt[1] >= 1) {
      this.sprayDebt[1] -= 1;
      const side = Math.random() < 0.5 ? -1 : 1;
      const along = HALF_LEN * (0.35 + Math.random() * 0.3);
      const bx = (this.x + fx * along + rx * side * HALF_BEAM * 0.9) * CELL_SIZE;
      const bz = (this.z + fz * along + rz * side * HALF_BEAM * 0.9) * CELL_SIZE;
      const out = 0.3 + speed * 0.7 * Math.random();
      this.spray.emit(
        bx, this.waterAt(bx, bz) + 0.01, bz,
        bvx * 0.5 + rx * side * out, 0.25 + speed * 0.5 * Math.random(), bvz * 0.5 + rz * side * out,
        0.008 + Math.random() * 0.01, 0.35 + Math.random() * 0.3,
      );
    }
    // Spin the props with the engine.
    for (const prop of this.propellers) prop.rotation.x += dt * (this.throttle ? 60 : 8) * (ahead ? 1 : -1);
    this.spray.update(dt, (x, z) => this.waterAt(x, z));
  }

  private pose(dt: number): void {
    const t = this.time;
    const speed = Math.abs(this.v) / MAX_SPEED;
    const cx = this.x * CELL_SIZE, cz = this.z * CELL_SIZE;
    const ocean = this.ocean?.isVisible() ? this.ocean : null;
    // A damaged hull sits low in the water; a holed one settles to her deck.
    const settle = this.damage * 0.012 + this.sinking * 0.07;
    this.object.position.set(cx, (ocean ? ocean.heightAt(cx, cz) : WATER_Y + Math.sin(t * 2.1) * 0.008 + Math.sin(t * 3.7) * 0.004) - settle, cz);
    this.object.rotation.y = this.yaw;
    // Bow lifts as she gets on the plane; she heels outward in turns and rocks on the swell.
    const fx = Math.cos(this.yaw), fz = -Math.sin(this.yaw);
    const bow = ocean?.heightAt(cx + fx * HALF_LEN * CELL_SIZE, cz + fz * HALF_LEN * CELL_SIZE);
    const stern = ocean?.heightAt(cx - fx * HALF_LEN * CELL_SIZE, cz - fz * HALF_LEN * CELL_SIZE);
    const pitch = speed * 0.06 + (bow !== undefined && stern !== undefined ? Math.atan2(bow - stern, 2 * HALF_LEN * CELL_SIZE) : Math.sin(t * 1.7) * 0.012);
    const list = this.damage * 0.07 + this.sinking * 0.12;
    const roll = THREE.MathUtils.clamp(this.turn * this.v * 0.05, -0.12, 0.12) + Math.sin(t * 1.3 + 1) * 0.02 + list;
    const ease = dt ? 1 - Math.exp(-dt * 4) : 1;
    this.hull.rotation.z += (pitch - this.hull.rotation.z) * ease;
    this.roll += (roll - this.roll) * ease;
    this.hull.rotation.x = this.roll + this.lurch;
    if (dt) ocean?.stir({ id: PLAYER_HULL, x: cx, z: cz, yaw: this.yaw, halfLength: HALF_LEN, halfBeam: HALF_BEAM, v: this.v });
    this.wake.visible = speed > 0.05 && this.v > 0 && !ocean?.drawsWakeAt(cx, cz);
    this.wake.scale.set(0.45 + speed * 1.1, 1, 0.7 + speed * 0.5);
    (this.wake.material as THREE.MeshBasicMaterial).opacity = 0.2 + speed * 0.3;
  }

  gauge(): [string, string] {
    return [String(Math.round(Math.abs(this.v) * METRES_PER_CELL * 1.944)), 'knots'];
  }

  shot(view: number, out: CameraShot): void {
    const cx = this.x * CELL_SIZE, cz = this.z * CELL_SIZE;
    if (view === 1) {
      const fx = Math.cos(this.yaw), fz = -Math.sin(this.yaw);
      out.position.set(cx - fx * 0.1, 0.26, cz - fz * 0.1);
      out.look.set(cx + fx * 3, 0.1, cz + fz * 3);
      out.rigid = true;
      return;
    }
    const fx = Math.cos(this.camYaw), fz = -Math.sin(this.camYaw);
    const [back, up, ahead] = view === 0 ? [1.6 + Math.abs(this.v) * 0.08, 0.62, 1.2] : [3.6, 3.6, 0.8];
    out.position.set(cx - fx * back, up, cz - fz * back);
    out.look.set(cx + fx * ahead, 0.08, cz + fz * ahead);
    out.rigid = false;
  }

  dispose(): void {
    this.spray.dispose();
    this.object.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      child.geometry.dispose();
      (child.material as THREE.Material).dispose();
    });
  }
}

interface Box {
  x: number;
  z: number;
  yaw: number;
  halfLength: number;
  halfBeam: number;
}

interface Contact {
  /** Unit normal out of the box the point is inside, towards the point. */
  nx: number;
  nz: number;
  depth: number;
  /** The contact point, in cells. */
  px: number;
  pz: number;
}

/** How far (px, pz) is inside the box, and the shortest way out; null when it is outside. */
function penetration(px: number, pz: number, box: Box): Contact | null {
  const fx = Math.cos(box.yaw), fz = -Math.sin(box.yaw);
  const dx = px - box.x, dz = pz - box.z;
  const a = dx * fx + dz * fz;
  const b = dx * -fz + dz * fx;
  const da = box.halfLength - Math.abs(a), db = box.halfBeam - Math.abs(b);
  if (da <= 0 || db <= 0) return null;
  if (da < db) {
    const s = Math.sign(a) || 1;
    return { nx: fx * s, nz: fz * s, depth: da, px, pz };
  }
  const s = Math.sign(b) || 1;
  return { nx: -fz * s, nz: fx * s, depth: db, px, pz };
}
