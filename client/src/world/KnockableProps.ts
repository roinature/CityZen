import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import type { CrowdStriker } from './people/Crowd.js';
import { WaterBursts } from './WaterBurst.js';

/**
 * Street furniture a car can knock over: bins and benches are thrown and
 * tumble, lamp posts and sign poles topple from their base, and a fire
 * hydrant snaps off and leaves a jet of water gushing until it is put back. The prop's
 * instance is hidden and a loose copy of its model takes the fall; once it
 * has lain a while and nobody is looking, it stands back up where it was.
 */

export type PropKind = 'bin' | 'bench' | 'sign' | 'lamp' | 'hydrant' | 'bike' | 'bikeRack';

interface PropSpec {
  /** Half extents of the footprint a car hits, along the prop's own x (across its facing) and z, in cells. */
  halfLength: number;
  halfDepth: number;
  /** Height, in cells. */
  height: number;
  /** Tall and fixed at the foot: it falls over rather than flying. */
  topple: boolean;
  /** Share of the car's speed it takes to knock it over: how hard the car feels it. */
  mass: number;
}

export const PROP_SPECS: Record<PropKind, PropSpec> = {
  bin: { halfLength: 0.02, halfDepth: 0.02, height: 0.065, topple: false, mass: 0.04 },
  bench: { halfLength: 0.06, halfDepth: 0.024, height: 0.055, topple: false, mass: 0.12 },
  sign: { halfLength: 0.01, halfDepth: 0.01, height: 0.3, topple: true, mass: 0.1 },
  lamp: { halfLength: 0.014, halfDepth: 0.014, height: 0.82, topple: true, mass: 0.3 },
  hydrant: { halfLength: 0.013, halfDepth: 0.013, height: 0.057, topple: false, mass: 0.25 },
  // A bike is long along its facing and narrow across it; a grill is long across its facing and low.
  bike: { halfLength: 0.022, halfDepth: 0.06, height: 0.075, topple: false, mass: 0.03 },
  bikeRack: { halfLength: 0.1, halfDepth: 0.018, height: 0.02, topple: false, mass: 0.15 },
};

/** Slower than this (cells/s, about 7 km/h), a car only nudges a prop. */
export const MIN_KNOCK_SPEED = 0.2;
/** Gravity, cells/s², at the 10 m a cell cars drive by. */
const GRAVITY = 0.981;
/** How hard a thrown prop skids to a stop on the ground, cells/s². */
const SKID = 1.6;
/** Seconds a knocked prop lies there at least, before it is put back up out of sight. */
export const PROP_RESPAWN_SECONDS = 150;
/** Put back up only this far (in cells) from the camera, so nobody sees it happen. */
const RESPAWN_UNSEEN = 3;

export interface PropItem { x: number; z: number; fx: number; fz: number }

/** A kind of prop that can be knocked over: its standing items, by index. */
export interface KnockableSet {
  readonly kind: PropKind;
  /** The items as built; empty until the model has loaded. */
  items(): readonly PropItem[];
  /** Hides item `i` and hands back a loose copy of it, or null if there is none to knock. */
  knockOut(i: number): THREE.Object3D | null;
  /** Stands item `i` back up. */
  standUp(i: number): void;
  isDown(i: number): boolean;
}

/** A knock, for its sound and for the car that did it. */
export interface PropHit {
  kind: PropKind;
  x: number;
  z: number;
  /** The car's speed, cells/s, and how hard it was hit, 0 to 1. */
  speed: number;
  strength: number;
  /** Share of the car's speed lost knocking it over. */
  loss: number;
  /** Knocked by the car the player drives. */
  player: boolean;
}

const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

/**
 * Knocks single instances out of a prop's instanced meshes: one instance per
 * item, the same index in every mesh of the group.
 */
export class InstancedKnock {
  private saved = new Map<number, THREE.Matrix4>();

  constructor(private group: THREE.Group) {}

  private meshes(): THREE.InstancedMesh[] {
    return this.group.children.filter((c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh);
  }

  /** `material` may swap a part's material on the loose copy (a lamp's lit glass for unlit). */
  knockOut(i: number, material: (m: THREE.Material) => THREE.Material = m => m): THREE.Group | null {
    const meshes = this.meshes();
    if (!meshes.length || this.saved.has(i) || i >= meshes[0].count) return null;
    const matrix = new THREE.Matrix4();
    meshes[0].getMatrixAt(i, matrix);
    this.saved.set(i, matrix);
    const copy = new THREE.Group();
    for (const mesh of meshes) {
      const part = new THREE.Mesh(mesh.geometry, material(mesh.material as THREE.Material));
      part.castShadow = mesh.castShadow;
      part.receiveShadow = mesh.receiveShadow;
      copy.add(part);
      mesh.setMatrixAt(i, HIDDEN);
      mesh.instanceMatrix.needsUpdate = true;
    }
    matrix.decompose(copy.position, copy.quaternion, copy.scale);
    return copy;
  }

  standUp(i: number): void {
    const matrix = this.saved.get(i);
    if (!matrix) return;
    this.saved.delete(i);
    for (const mesh of this.meshes()) {
      if (i >= mesh.count) continue;
      mesh.setMatrixAt(i, matrix);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  isDown(i: number): boolean {
    return this.saved.has(i);
  }

  /** The meshes were rebuilt: everything stands again. */
  reset(): void {
    this.saved.clear();
  }
}

interface Wreck {
  kind: PropKind;
  set: KnockableSet;
  /** Where it stood, to find it again after a rebuild. */
  key: string;
  copy: THREE.Object3D;
  /** How far its middle sits off the ground lying down: its half size the way it fell. */
  lying: number;
  /** Its foot, in cells, and its height above where it rests. */
  x: number;
  z: number;
  y: number;
  vx: number;
  vz: number;
  vy: number;
  /** Height of its foot as it stood, in world units. */
  base: number;
  /** The way its top goes over (unit), its angle that way from upright, and how fast that turns. */
  dx: number;
  dz: number;
  angle: number;
  spin: number;
  /** Turn and size of the model as it stood. */
  stood: THREE.Quaternion;
  scale: THREE.Vector3;
  age: number;
  settled: boolean;
}

const keyOf = (kind: PropKind, x: number, z: number) => `${kind}:${x.toFixed(3)},${z.toFixed(3)}`;

/** The street furniture knocked over in a town, from the hit to standing back up. */
export class KnockedProps {
  readonly group = new THREE.Group();
  private sets: KnockableSet[] = [];
  private wrecks: Wreck[] = [];
  private downKeys = new Set<string>();
  private hits: PropHit[] = [];
  private spin = new THREE.Matrix4();
  private turn = new THREE.Quaternion();
  private axis = new THREE.Vector3();
  /** Water gushing from broken hydrants. */
  readonly water: WaterBursts;

  /** `ground` is the height (world units) of the ground at a point (in cells). */
  constructor(private ground: (x: number, z: number) => number) {
    this.group.name = 'knocked-props';
    // Its own group, to add to the scene beside this one.
    this.water = new WaterBursts(ground);
  }

  add(set: KnockableSet): void {
    this.sets.push(set);
  }

  /** The knocks since the last call. */
  takeHits(): PropHit[] {
    const hits = this.hits;
    this.hits = [];
    return hits;
  }

  /** Whether the prop of this kind standing at (x, z) is down. */
  isDown(kind: PropKind, x: number, z: number): boolean {
    return this.downKeys.size > 0 && this.downKeys.has(keyOf(kind, x, z));
  }

  update(dt: number, strikers: readonly CrowdStriker[], camera: THREE.Vector3 | null): void {
    for (const s of strikers) this.strike(s);
    for (let i = this.wrecks.length - 1; i >= 0; i--) {
      const w = this.wrecks[i];
      w.age += dt;
      if (w.age > PROP_RESPAWN_SECONDS && (!camera || Math.hypot(camera.x / CELL_SIZE - w.x, camera.z / CELL_SIZE - w.z) > RESPAWN_UNSEEN)) {
        this.raise(w);
        this.wrecks.splice(i, 1);
        continue;
      }
      this.keepDown(w);
      if (!w.settled) {
        if (PROP_SPECS[w.kind].topple) this.topple(w, dt);
        else this.tumble(w, dt);
      }
      this.pose(w);
    }
    this.water.update(dt);
  }

  /** A town rebuild stood every prop back up: knock down again those still lying here. */
  private keepDown(w: Wreck): void {
    const items = w.set.items();
    for (let i = 0; i < items.length; i++) {
      if (keyOf(w.kind, items[i].x, items[i].z) !== w.key) continue;
      // Its loose copy is already lying here: the new one is not needed.
      if (!w.set.isDown(i)) w.set.knockOut(i);
      return;
    }
  }

  private raise(w: Wreck): void {
    this.downKeys.delete(w.key);
    this.group.remove(w.copy);
    this.water.stop(w.key);
    const items = w.set.items();
    for (let i = 0; i < items.length; i++) {
      if (keyOf(w.kind, items[i].x, items[i].z) === w.key) w.set.standUp(i);
    }
  }

  /** Whether this vehicle runs into any standing prop; each one it does is knocked over. */
  private strike(s: CrowdStriker): void {
    if (s.ai) return;
    const speed = Math.hypot(s.vx, s.vz);
    if (speed < MIN_KNOCK_SPEED) return;
    const ax = Math.cos(s.yaw), az = -Math.sin(s.yaw);
    for (const set of this.sets) {
      const spec = PROP_SPECS[set.kind];
      const reach = s.halfLength + spec.halfLength + spec.halfDepth;
      const items = set.items();
      for (let i = 0; i < items.length; i++) {
        const p = items[i];
        const rx = p.x - s.x, rz = p.z - s.z;
        if (Math.abs(rx) > reach || Math.abs(rz) > reach || set.isDown(i)) continue;
        if (!this.overlaps(s, ax, az, p, spec)) continue;
        // Only what the car runs into, not what it pulls away from.
        if (rx * s.vx + rz * s.vz <= 0) continue;
        this.knock(set, i, p, s, speed);
      }
    }
  }

  /** The car's box against the prop's footprint: its middle and the ends of its length. */
  private overlaps(s: CrowdStriker, ax: number, az: number, p: PropItem, spec: PropSpec): boolean {
    // The prop's own x runs across its facing.
    const ex = p.fz, ez = -p.fx;
    for (const k of [0, -1, 1]) {
      const px = p.x + ex * spec.halfLength * k - s.x, pz = p.z + ez * spec.halfLength * k - s.z;
      const along = px * ax + pz * az, across = pz * ax - px * az;
      if (Math.abs(along) <= s.halfLength + spec.halfDepth && Math.abs(across) <= s.halfWidth + spec.halfDepth) return true;
    }
    return false;
  }

  private knock(set: KnockableSet, i: number, p: PropItem, s: CrowdStriker, speed: number): void {
    const copy = set.knockOut(i);
    if (!copy) return;
    const spec = PROP_SPECS[set.kind];
    this.group.add(copy);
    const ux = s.vx / speed, uz = s.vz / speed;
    // Knocked on along the car's way, and out to the side it was struck on.
    const ax = Math.cos(s.yaw), az = -Math.sin(s.yaw);
    const across = (p.z - s.z) * ax - (p.x - s.x) * az;
    const out = Math.max(-1, Math.min(1, across / (s.halfWidth + spec.halfDepth))) * 0.5 + (Math.random() - 0.5) * 0.3;
    let dx = ux - az * out, dz = uz + ax * out;
    const dl = Math.hypot(dx, dz) || 1;
    dx /= dl;
    dz /= dl;
    // A bench goes over its back or onto its front, never up on an end; a bike or grill goes over onto its side.
    const facing = Math.sign(dx * p.fx + dz * p.fz) || 1;
    const sideways = Math.sign(dx * p.fz - dz * p.fx) || 1;
    const [tx, tz] = set.kind === 'bench' ? [p.fx * facing, p.fz * facing]
      : set.kind === 'bike' || set.kind === 'bikeRack' ? [p.fz * sideways, -p.fx * sideways] : [dx, dz];
    const w: Wreck = {
      kind: set.kind, set, key: keyOf(set.kind, p.x, p.z), copy,
      lying: Math.abs(tx * p.fx + tz * p.fz) > 0.7 ? spec.halfDepth : spec.halfLength,
      x: p.x, z: p.z, y: 0, vx: 0, vz: 0, vy: 0,
      base: copy.position.y,
      dx: tx, dz: tz, angle: 0, spin: 0,
      stood: copy.quaternion.clone(), scale: copy.scale.clone(),
      age: 0, settled: false,
    };
    if (spec.topple) {
      // Snapped at the foot and shoved over: it slides a little and falls.
      const shove = speed * (0.15 + 0.1 * Math.random());
      w.vx = dx * shove;
      w.vz = dz * shove;
      w.spin = Math.max(0.5, speed / spec.height * 0.5);
    } else {
      const light = set.kind === 'bin' || set.kind === 'bike';
      // A hydrant is squat cast iron: sheared off its pipe, it does not go far.
      const iron = set.kind === 'hydrant';
      const push = speed * (light ? 0.95 + 0.25 * Math.random() : iron ? 0.35 + 0.15 * Math.random() : 0.6 + 0.2 * Math.random());
      w.vx = dx * push;
      w.vz = dz * push;
      w.vy = Math.min(1, speed * (light ? 0.35 : iron ? 0.12 : 0.2));
      w.spin = speed * (light ? 9 : iron ? 5 : 4) * (0.7 + 0.6 * Math.random());
    }
    // The broken pipe left behind gushes where the hydrant stood.
    if (set.kind === 'hydrant') this.water.start(w.key, p.x, p.z, w.base, dx, dz);
    this.downKeys.add(w.key);
    this.wrecks.push(w);
    this.hits.push({
      kind: set.kind, x: p.x, z: p.z, speed, strength: Math.min(1, speed / 2), loss: spec.mass, player: Boolean(s.player),
    });
  }

  /** A tall prop falls from its foot, faster as it goes over, and lies flat. */
  private topple(w: Wreck, dt: number): void {
    const height = PROP_SPECS[w.kind].height;
    w.spin += 1.5 * GRAVITY / height * Math.sin(Math.max(0.05, w.angle)) * dt;
    w.angle += w.spin * dt;
    this.skid(w, dt);
    if (w.angle >= Math.PI / 2) {
      w.angle = Math.PI / 2;
      // A little bounce off the ground, then it lies.
      w.spin = w.spin > 0.6 ? -w.spin * 0.15 : 0;
      if (!w.spin && !w.vx && !w.vz) w.settled = true;
    }
  }

  /** A short prop flies, tumbling, comes down, skids and rolls onto a side. */
  private tumble(w: Wreck, dt: number): void {
    const airborne = w.y > 0 || w.vy > 0;
    w.angle += w.spin * dt;
    if (airborne) {
      w.vy -= GRAVITY * dt;
      w.y += w.vy * dt;
      w.x += w.vx * dt;
      w.z += w.vz * dt;
      if (w.y <= 0) {
        w.y = 0;
        w.vy = -w.vy > 0.3 ? -w.vy * 0.3 : 0;
        w.vx *= 0.6;
        w.vz *= 0.6;
        w.spin *= 0.5;
      }
      return;
    }
    this.skid(w, dt);
    // Rolls to rest on whichever face is nearest down.
    // A hydrant sheared off its pipe has no flat foot left, and a bike will not stand on its wheels or saddle: each lies on its side.
    const quarter = Math.PI / 2;
    const rest = w.kind === 'hydrant' || w.kind === 'bike'
      ? (Math.round((w.angle - quarter) / Math.PI) * Math.PI + quarter)
      : Math.round(w.angle / quarter) * quarter;
    w.spin += ((rest - w.angle) * 40 - w.spin * 8) * dt;
    if (!w.vx && !w.vz && Math.abs(rest - w.angle) < 0.01 && Math.abs(w.spin) < 0.05) {
      w.angle = rest;
      w.spin = 0;
      w.settled = true;
    }
  }

  private skid(w: Wreck, dt: number): void {
    const v = Math.hypot(w.vx, w.vz);
    if (!v) return;
    const after = Math.max(0, v - SKID * dt);
    w.x += w.vx * dt * (v + after) / (2 * v);
    w.z += w.vz * dt * (v + after) / (2 * v);
    w.vx *= after / v;
    w.vz *= after / v;
  }

  /** Over the way it falls, about its foot (toppling) or its middle (tumbling), at its height off the ground. */
  private pose(w: Wreck): void {
    const spec = PROP_SPECS[w.kind];
    const c = w.copy;
    // Its middle sits as high as the face it lies on is deep.
    const mid = spec.height / 2;
    const lift = spec.topple ? 0 : mid * Math.abs(Math.cos(w.angle)) + w.lying * Math.abs(Math.sin(w.angle));
    const pivot = spec.topple ? 0 : mid;
    // A toppled prop keeps its foot; a thrown one lies on whatever ground it reached.
    const floor = spec.topple ? w.base : this.ground(w.x, w.z);
    c.position.set(w.x * CELL_SIZE, floor + (w.y + lift - pivot) * CELL_SIZE, w.z * CELL_SIZE);
    c.quaternion.copy(w.stood);
    c.scale.copy(w.scale);
    c.updateMatrix();
    // About up × the fall: the top goes over the way it was knocked.
    this.axis.set(w.dz, 0, -w.dx);
    const px = c.position.x, py = c.position.y + pivot * CELL_SIZE, pz = c.position.z;
    c.matrix
      .premultiply(this.spin.makeTranslation(-px, -py, -pz))
      .premultiply(this.spin.makeRotationAxis(this.axis, w.angle))
      .premultiply(this.spin.makeTranslation(px, py, pz));
    c.matrix.decompose(c.position, this.turn, c.scale);
    c.quaternion.copy(this.turn);
  }

  /** Stands everything back up and forgets the wrecks (the town was cleared). */
  clear(): void {
    for (const w of this.wrecks) this.raise(w);
    this.downKeys.clear();
    this.wrecks = [];
    this.hits = [];
    this.water.clear();
  }
}
