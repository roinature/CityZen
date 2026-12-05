import * as THREE from 'three';
import { CELL_SIZE, getEffectiveSize, isRoad } from '@cityzen/shared';
import { createContactShadow, disposeCarMesh } from '../CarManager.js';
import type { CarManager, Rideable } from '../CarManager.js';
import { createCivic, loadCivic } from '../Civic.js';
import { CAR_SCALE } from '../CarScale.js';
import { advanceVehicleWheels } from '../VehicleWheels.js';
import { CarDynamics, DRIVING_METRES_PER_CELL } from './CarDynamics.js';
import type { DriveModel } from './CarDynamics.js';
import type { ExploreWorld } from './ExploreWorld.js';
import { angleDelta, type CameraShot, type ExploreInput, type Handoff, type Traveller } from './types.js';

// All distances in cells, speeds in cells per second, angles in radians.
const PLAYER_COLOR = 0xf2f4f8;
const CAR_Y = 0.03;
const ROAD_Y = 0.02;
// Keep the collision envelope around the imported Civic and its mirrors.
const HALF_LEN = 0.315 * CAR_SCALE;
const HALF_WIDTH = 0.162 * CAR_SCALE;
/** Body half extents assumed until a model is measured: a passenger car. */
const BODY_HALF_LEN = 0.26 * CAR_SCALE;
const BODY_HALF_WIDTH = 0.1 * CAR_SCALE;
/** Sample points, in half extents, on a car's outline for overlap tests. */
const OUTLINE = [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1], [0.5, 1], [0.5, -1], [-0.5, 1], [-0.5, -1], [0, 0]] as const;

interface Extents { halfLength: number; halfWidth: number }
const extentsCache = new WeakMap<THREE.Object3D, Extents>();

/** Half length and width of a vehicle's body in cells, ignoring its contact shadow. */
function bodyExtents(mesh: THREE.Object3D): Extents {
  const cached = extentsCache.get(mesh);
  if (cached) return cached;
  mesh.updateMatrixWorld(true);
  const inverse = mesh.matrixWorld.clone().invert();
  const box = new THREE.Box3();
  const part = new THREE.Box3();
  const relative = new THREE.Matrix4();
  mesh.traverse(o => {
    if (!(o instanceof THREE.Mesh) || o.name === 'contact-shadow') return;
    o.geometry.boundingBox ?? o.geometry.computeBoundingBox();
    box.union(part.copy(o.geometry.boundingBox!).applyMatrix4(relative.multiplyMatrices(inverse, o.matrixWorld)));
  });
  const extents = box.isEmpty()
    ? { halfLength: BODY_HALF_LEN, halfWidth: BODY_HALF_WIDTH }
    : {
      halfLength: Math.max(-box.min.x, box.max.x) * mesh.scale.x / CELL_SIZE,
      halfWidth: Math.max(-box.min.z, box.max.z) * mesh.scale.z / CELL_SIZE,
    };
  extentsCache.set(mesh, extents);
  return extents;
}

/**
 * How deep a point lies inside a car's footprint, and the outward direction
 * to push it along; null when the point is outside.
 */
function penetration(px: number, pz: number, x: number, z: number, yaw: number, e: Extents): { depth: number; nx: number; nz: number } | null {
  const ax = Math.cos(yaw), az = -Math.sin(yaw);
  const rx = px - x, rz = pz - z;
  const along = rx * ax + rz * az;
  const across = rz * ax - rx * az;
  const da = e.halfLength - Math.abs(along);
  const db = e.halfWidth - Math.abs(across);
  if (da <= 0 || db <= 0) return null;
  return da < db
    ? { depth: da, nx: Math.sign(along) * ax, nz: Math.sign(along) * az }
    : { depth: db, nx: -Math.sign(across) * az, nz: Math.sign(across) * ax };
}

/** Largest distance moved per collision substep. */
const SUBSTEP = 0.08;
/** How far from a clicked spot, in cells, the car may be placed on a road. */
const MAX_PICK_DISTANCE = 6;
/** Body lean: radians of pitch per cell/s² and of roll per cell/s² of cornering. */
const PITCH_PER_ACCEL = 0.09;
const ROLL_PER_LATERAL = 0.1;

/** Grounded passenger-car handling; buildings and water are solid, grass is slow. */
export class CarTraveller implements Traveller {
  readonly kind = 'drive';
  readonly views = ['Chase', 'Hood', 'High'] as const;
  readonly object = new THREE.Group();
  handoff: Handoff | null = null;
  private body = new THREE.Group();
  private disposed = false;
  x = 0;
  z = 0;
  yaw = 0;
  v = 0;
  private dynamics = new CarDynamics();
  private pitch = 0;
  private roll = 0;
  private camYaw = 0;
  private target: Rideable | null = null;
  private owner: CarManager | null = null;
  private halfLength = HALF_LEN;
  private halfWidth = HALF_WIDTH;
  private top = 0.21 * CAR_SCALE;
  private rideY = CAR_Y;

  getOut(): Handoff {
    const side = this.halfWidth + .16;
    return { kind: 'walk', x: this.x + Math.sin(this.yaw) * side, z: this.z + Math.cos(this.yaw) * side, yaw: this.yaw };
  }

  constructor(loadDefault = true) {
    this.object.add(this.body);
    if (!loadDefault) return;
    void loadCivic().then(() => {
      if (this.disposed || this.target) return;
      const model = createCivic(PLAYER_COLOR, createContactShadow)!;
      this.body.add(model);
    }).catch(error => {
      if (!this.disposed) console.warn('Driving Civic unavailable.', error);
    });
  }

  /** Drive the selected traffic vehicle itself, with no clone or model swap. */
  board(world: ExploreWorld, target: Rideable): boolean {
    if (!world.traffic.takeControl(target)) return false;
    for (const model of this.body.children) disposeCarMesh(model as THREE.Group);
    this.body.clear();
    this.target = target;
    this.owner = world.traffic;
    const model = target.mesh.userData.vehicleModel as DriveModel | undefined;
    this.dynamics = new CarDynamics(model ?? 'default');
    ({ x: this.x, z: this.z, yaw: this.yaw, v: this.v } = target);
    this.dynamics.synchronize(this.v);
    this.camYaw = this.yaw;
    const mesh = target.mesh;
    this.body.add(mesh);
    mesh.position.set(0, 0, 0);
    mesh.rotation.set(0, 0, 0);
    this.object.updateMatrixWorld(true);
    const size = new THREE.Box3().setFromObject(mesh).getSize(new THREE.Vector3());
    this.halfLength = Math.max(.04, size.x / (2 * CELL_SIZE));
    this.halfWidth = Math.max(.025, size.z / (2 * CELL_SIZE));
    this.top = Math.max(.08, size.y);
    this.rideY = CAR_Y + (world.groundY?.(this.x, this.z) ?? ROAD_Y) - ROAD_Y;
    this.pose();
    world.traffic.setPlayer(null);
    return true;
  }

  place(world: ExploreWorld, tx: number, tz: number, strict: boolean): boolean {
    const nearby = world.traffic.nearestRideable?.(tx, tz, strict ? 0.8 : MAX_PICK_DISTANCE);
    if (nearby && this.board(world, nearby)) return true;
    let best: { x: number; z: number; yaw: number } | null = null;
    let bestDist = strict ? MAX_PICK_DISTANCE ** 2 : Infinity;
    for (const b of world.state.buildings) {
      if (!isRoad(b.type)) continue;
      const { w, d } = getEffectiveSize(b.type, b.orientation);
      const x = b.position.x + w / 2;
      const z = b.position.z + d / 2;
      const dist = (x - tx) ** 2 + (z - tz) ** 2;
      if (dist >= bestDist) continue;
      // Pointing along the road: an NS road runs along z.
      const yaw = b.orientation === 'NS' ? -Math.PI / 2 : 0;
      if (this.blocked(world, x, z, yaw)) continue;
      best = { x, z, yaw };
      bestDist = dist;
    }
    if (!best) return false;
    ({ x: this.x, z: this.z, yaw: this.yaw } = best);
    this.camYaw = this.yaw;
    this.v = this.pitch = this.roll = 0;
    this.dynamics.reset();
    this.rideY = CAR_Y + (world.groundY?.(this.x, this.z) ?? ROAD_Y) - ROAD_Y;
    this.pose();
    return true;
  }

  private solid(world: ExploreWorld, x: number, z: number): boolean {
    const s = world.surfaceAt(x, z);
    if (s === 'water' || s === 'steep' || s === 'outside') return true;
    // Curbs and sidewalks are driveable; actual buildings and tall props are not.
    return world.obstacles ? world.obstacles.hits(x, z, 0, 0.08) : s === 'lot';
  }

  /** Whether the car's footprint at this pose touches anything solid. */
  private blocked(world: ExploreWorld, x: number, z: number, yaw: number): boolean {
    const fx = Math.cos(yaw), fz = -Math.sin(yaw);
    const rx = -fz, rz = fx;
    for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1], [0, 0]]) {
      if (this.solid(world, x + fx * this.halfLength * a + rx * this.halfWidth * b, z + fz * this.halfLength * a + rz * this.halfWidth * b)) return true;
    }
    return false;
  }

  update(dt: number, input: ExploreInput, world: ExploreWorld): void {
    if (input.use || (this.target && !this.owner?.isControlled(this.target))) {
      this.handoff = this.getOut();
      return;
    }
    // Time and distance substeps keep steering, grip and collisions consistent
    // at low frame rates, including when crossing from asphalt onto grass.
    dt = Math.max(0, Math.min(dt, 0.25));
    const oldSpeed = this.v;
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)), Math.ceil(Math.abs(this.v * dt) / SUBSTEP));
    const h = dt / steps;
    let wheelTravel = 0;
    for (let i = 0; i < steps; i++) {
      const onRoad = world.surfaceAt(this.x, this.z) === 'road';
      this.v = this.dynamics.step(h, this.v, input, onRoad, world.roadSpeedAt(this.x, this.z));
      const x = this.x, z = this.z, sign = Math.sign(this.v);
      this.step(world, h, this.dynamics.yawRate);
      wheelTravel += Math.hypot(this.x - x, this.z - z) * sign;
    }
    advanceVehicleWheels(this.body, wheelTravel * CELL_SIZE, this.dynamics.steer);
    const accel = (this.v - oldSpeed) / Math.max(dt, 1e-4);
    const yawRate = this.dynamics.yawRate;
    this.bumpTraffic(world);

    // The body squats under power, dives under braking and leans out of turns.
    const ease = 1 - Math.exp(-dt * 8);
    this.pitch += (THREE.MathUtils.clamp(accel * PITCH_PER_ACCEL, -0.06, 0.04) - this.pitch) * ease;
    this.roll += (THREE.MathUtils.clamp(yawRate * this.v * ROLL_PER_LATERAL, -0.07, 0.07) - this.roll) * ease;
    this.camYaw += angleDelta(this.camYaw, this.yaw) * (1 - Math.exp(-dt * 5));
    const ground = world.groundY?.(this.x, this.z) ?? ROAD_Y;
    this.rideY += (CAR_Y + ground - ROAD_Y - this.rideY) * (1 - Math.exp(-dt * 10));
    this.pose();
    const pose = { x: this.x, z: this.z, yaw: this.yaw, v: this.v };
    if (this.target) this.owner!.syncControlled(this.target, pose);
    else world.traffic.setPlayer(pose);
  }

  private step(world: ExploreWorld, h: number, yawRate: number): void {
    const yaw = this.yaw + yawRate * h;
    if (!this.blocked(world, this.x, this.z, yaw)) this.yaw = yaw;

    const dx = Math.cos(this.yaw + this.dynamics.slip) * this.v * h;
    const dz = -Math.sin(this.yaw + this.dynamics.slip) * this.v * h;
    if (!this.blocked(world, this.x + dx, this.z + dz, this.yaw)) {
      this.x += dx;
      this.z += dz;
      return;
    }
    // Scrape along the wall on whichever axis is free.
    const slideX = Math.abs(dx) > 1e-5 && !this.blocked(world, this.x + dx, this.z, this.yaw);
    const slideZ = !slideX && Math.abs(dz) > 1e-5 && !this.blocked(world, this.x, this.z + dz, this.yaw);
    if (slideX) this.x += dx;
    else if (slideZ) this.z += dz;
    // A head-on impact stops the car instead of producing a rubbery bounce.
    this.v *= slideX || slideZ ? 0.96 : 0;
    if (!slideX && !slideZ) this.dynamics.reset();
  }

  /**
   * Shove apart from traffic and parked cars rather than driving through them.
   * Footprints are oriented boxes, so a car can pull out of a tight parking bay.
   */
  private bumpTraffic(world: ExploreWorld): void {
    const model = this.body.children[0];
    const own = model ? bodyExtents(model) : { halfLength: BODY_HALF_LEN, halfWidth: BODY_HALF_WIDTH };
    const fx = Math.cos(this.yaw), fz = -Math.sin(this.yaw);
    for (const car of world.traffic.getCars()) {
      if (car === this.target || car.leaving >= 0) continue;
      if ((this.x - car.x) ** 2 + (this.z - car.z) ** 2 > 1) continue;
      const other = bodyExtents(car.mesh);
      const ox = Math.cos(car.yaw), oz = -Math.sin(car.yaw);
      let hit: { depth: number; nx: number; nz: number } | null = null;
      for (const [a, b] of OUTLINE) {
        // Our outline inside the other car pushes us out of it...
        const mine = penetration(this.x + fx * own.halfLength * a - fz * own.halfWidth * b,
          this.z + fz * own.halfLength * a + fx * own.halfWidth * b, car.x, car.z, car.yaw, other);
        if (mine && (!hit || mine.depth > hit.depth)) hit = mine;
        // ...and its outline inside us pushes us the other way.
        const theirs = penetration(car.x + ox * other.halfLength * a - oz * other.halfWidth * b,
          car.z + oz * other.halfLength * a + ox * other.halfWidth * b, this.x, this.z, this.yaw, own);
        if (theirs && (!hit || theirs.depth > hit.depth)) hit = { depth: theirs.depth, nx: -theirs.nx, nz: -theirs.nz };
      }
      if (!hit) continue;
      const push = hit.depth + 1e-3;
      if (!this.blocked(world, this.x + hit.nx * push, this.z + hit.nz * push, this.yaw)) {
        this.x += hit.nx * push;
        this.z += hit.nz * push;
      }
      // Moving into the other car: lose the speed.
      if ((fx * hit.nx + fz * hit.nz) * this.v < 0) {
        this.v = 0;
        this.dynamics.reset();
      }
    }
  }

  private pose(): void {
    this.object.position.set(this.x * CELL_SIZE, this.rideY, this.z * CELL_SIZE);
    this.object.rotation.y = this.yaw;
    this.body.rotation.set(this.roll, 0, this.pitch);
  }

  gauge(): [string, string] {
    return [String(Math.round(Math.abs(this.v) * DRIVING_METRES_PER_CELL * 3.6)), 'km/h'];
  }

  gearLabel(): string {
    return this.v < -0.01 ? 'R' : `${this.dynamics.gear} · ${this.dynamics.rpm} rpm`;
  }

  shot(view: number, out: CameraShot): void {
    const cx = this.x * CELL_SIZE, cz = this.z * CELL_SIZE;
    if (view === 1) {
      const hx = Math.cos(this.yaw), hz = -Math.sin(this.yaw);
      out.position.set(cx + hx * this.halfLength * .35, this.rideY + this.top * .85, cz + hz * this.halfLength * .35);
      out.look.set(cx + hx * 3, this.rideY + this.top * .75, cz + hz * 3);
      out.rigid = true;
      return;
    }
    const fx = Math.cos(this.camYaw), fz = -Math.sin(this.camYaw);
    // Pull back a touch at speed.
    const [back, height, ahead] = view === 0 ? [0.95 + this.halfLength + Math.abs(this.v) * 0.16, Math.max(.4, this.top * 1.5), 1.2] : [3.2, 3.2, 0.6];
    out.position.set(cx - fx * back * CELL_SIZE, height * CELL_SIZE, cz - fz * back * CELL_SIZE);
    out.look.set(cx + fx * ahead * CELL_SIZE, Math.max(.12, this.top * .5), cz + fz * ahead * CELL_SIZE);
    out.rigid = false;
  }

  dispose(): void {
    this.disposed = true;
    if (this.target) {
      this.owner?.parkControlled(this.target, { x: this.x, z: this.z, yaw: this.yaw, v: 0 });
    } else for (const model of this.body.children) disposeCarMesh(model as THREE.Group);
    this.body.clear();
  }
}
