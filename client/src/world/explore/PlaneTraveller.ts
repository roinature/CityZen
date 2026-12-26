import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import {
  METRES_TO_TILES,
  type AircraftKind,
  createAircraftModel,
} from '../Airport.js';
import type { BoardablePlane } from '../AirTraffic.js';
import { createContactShadow } from '../CarManager.js';
import { groundAt } from '../ground.js';
import type { ExploreWorld } from './ExploreWorld.js';
import { PARACHUTE_MIN_BAILOUT_ALTITUDE } from './Parachute.js';
import {
  METRES_PER_CELL,
  angleDelta,
  approach,
  type CameraShot,
  type EngineState,
  type ExploreInput,
  type ExplorePose,
  type Handoff,
  type Traveller,
} from './types.js';

/** Flight & taxi tuning constants (in city cells and seconds). */
export const PLANE_MAX_AIRSPEED = 5.4;
export const PLANE_MIN_AIRSPEED = 1.05;
export const PLANE_LIFTOFF_SPEED = 0.85;
export const PLANE_AUTO_LIFTOFF_SPEED = 1.45;
export const PLANE_GROUND_ACCEL = 1.25;
export const PLANE_GROUND_BRAKE = 1.85;
export const PLANE_REVERSE_SPEED = 0.32;
export const PLANE_EXIT_MAX_SPEED = 0.42;
export const PLANE_GEAR_HEIGHT = 0.55;
export const PLANE_CEILING = 42;
export const PLANE_BOARD_DISTANCE = 1.25;

const MAX_BANK = 0.66;
const MAX_PITCH_UP = 0.38;
const MAX_PITCH_DOWN = -0.34;
const BANK_TURN_RATE = 1.55;
const GROUND_TURN_RATE = 1.25;
const LOOK_RATE = 0.0055;
const DEFAULT_LIVERY = 0x0f7a5c;

interface LampSpec {
  at: [number, number, number];
  color: number;
  flash?: number;
}

const PLANE_LIGHTS: Record<AircraftKind, LampSpec[]> = {
  airliner: [
    { at: [-7.42, 1.73, 1.3], color: 0xff2818 },
    { at: [7.42, 1.73, 1.3], color: 0x18ff50 },
    { at: [0, 2.6, 6.15], color: 0xfff4e0 },
    { at: [0, 3.02, 0.2], color: 0xff2010, flash: 0 },
    { at: [0, 0.87, 0.2], color: 0xff2010, flash: 0.55 },
  ],
  jetliner: [
    { at: [-7.2, 2.7, 2.45], color: 0xff2818 },
    { at: [7.2, 2.7, 2.45], color: 0x18ff50 },
    { at: [0, 1.78, 7.5], color: 0xfff4e0 },
    { at: [0, 1.9, 0.2], color: 0xff2010, flash: 0 },
    { at: [0, 0.4, 0.2], color: 0xff2010, flash: 0.55 },
  ],
};

const lampGeometry = new THREE.SphereGeometry(0.11, 8, 6);

function makePlaneShadow(): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
  if (typeof document !== 'undefined') return createContactShadow() as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  return new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0 }));
}

/** Lightweight fallback twin-jet mesh used only when airport GLBs are not yet loaded (e.g. unit tests). */
function createFallbackAircraft(livery: number): THREE.Group {
  const group = new THREE.Group();
  const white = new THREE.MeshStandardMaterial({ color: 0xf0f2f5, roughness: 0.45 });
  const accent = new THREE.MeshStandardMaterial({ color: livery, roughness: 0.5 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x22262c, roughness: 0.8 });

  const body = new THREE.Group();
  body.name = 'body';
  const fuse = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 13, 12).rotateX(Math.PI / 2), white);
  fuse.position.set(0, 2.1, 0);
  const wings = new THREE.Mesh(new THREE.BoxGeometry(14.5, 0.25, 2.4), white);
  wings.position.set(0, 1.7, 0.4);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.25, 3.2, 2.2), accent);
  tail.position.set(0, 3.7, 5.6);
  body.add(fuse, wings, tail);

  const gear = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.0, 5.5), dark);
  gear.name = 'gear';
  gear.position.set(0, 0.5, 0);
  group.add(body, gear);
  return group;
}

function buildPlaneVisual(kind: AircraftKind, livery: number): {
  root: THREE.Group;
  gear: THREE.Object3D | null;
  lights: { mesh: THREE.Mesh; flash?: number }[];
  exhausts: THREE.Mesh[];
  dispose: () => void;
} {
  const root = new THREE.Group();
  const model = createAircraftModel(kind, livery) ?? createFallbackAircraft(livery);
  // Airport aircraft models have nose along -Z; rotate -90° around Y so nose points along +X (yaw = 0).
  model.rotation.y = -Math.PI / 2;
  model.scale.setScalar(METRES_TO_TILES * CELL_SIZE);
  const gear = model.getObjectByName('gear') ?? null;

  const ownMaterials: THREE.Material[] = [];
  const ownGeometries: THREE.BufferGeometry[] = [];
  model.traverse(child => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
      if (Array.isArray(child.material)) ownMaterials.push(...child.material);
      else ownMaterials.push(child.material);
    }
  });

  const lights: { mesh: THREE.Mesh; flash?: number }[] = [];
  for (const spec of PLANE_LIGHTS[kind]) {
    const mat = new THREE.MeshBasicMaterial({ color: spec.color });
    ownMaterials.push(mat);
    const mesh = new THREE.Mesh(lampGeometry, mat);
    mesh.position.set(...spec.at);
    model.add(mesh);
    lights.push({ mesh, flash: spec.flash });
  }

  // Subtle jet exhaust glow behind each underwing/tail engine.
  const exhaustGeom = new THREE.ConeGeometry(0.28, 1.35, 8).rotateX(Math.PI / 2);
  ownGeometries.push(exhaustGeom);
  const exhausts: THREE.Mesh[] = [];
  const engineXs = kind === 'airliner' ? [-2.6, 2.6] : [-2.2, 2.2];
  for (const ex of engineXs) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffaa44, transparent: true, opacity: 0 });
    ownMaterials.push(mat);
    const cone = new THREE.Mesh(exhaustGeom, mat);
    cone.position.set(ex, 1.25, 2.0);
    model.add(cone);
    exhausts.push(cone);
  }

  root.add(model);
  return {
    root,
    gear,
    lights,
    exhausts,
    dispose: () => {
      for (const g of ownGeometries) g.dispose();
      for (const m of ownMaterials) m.dispose();
    },
  };
}

interface ParkedPlaneEntry {
  id: number;
  kind: AircraftKind;
  livery: number;
  x: number;
  z: number;
  y: number;
  yaw: number;
  airportId?: string;
  standIndex?: number;
  group: THREE.Group;
  dispose: () => void;
}

interface GlidingPlaneEntry {
  group: THREE.Group;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  duration: number;
  onDone?: () => void;
  dispose: () => void;
}

/**
 * Keeps track of planes the player landed somewhere in the city (so they stay
 * parked and re-boardable), plus abandoned planes gliding away after a parachute jump.
 */
export class LandedPlaneStore {
  readonly group = new THREE.Group();
  private parked = new Map<number, ParkedPlaneEntry>();
  private gliding: GlidingPlaneEntry[] = [];
  private nextId = 1;

  constructor() {
    this.group.name = 'landed-planes';
  }

  park(spec: {
    kind: AircraftKind;
    livery: number;
    x: number;
    z: number;
    y: number;
    yaw: number;
    airportId?: string;
    standIndex?: number;
  }): number {
    const id = this.nextId++;
    const visual = buildPlaneVisual(spec.kind, spec.livery);
    const shadow = makePlaneShadow();
    shadow.scale.set(1.5, 1, 1.7);
    shadow.position.y = 0.015;
    const holder = new THREE.Group();
    holder.add(visual.root, shadow);
    holder.position.set(spec.x * CELL_SIZE, spec.y, spec.z * CELL_SIZE);
    holder.rotation.y = spec.yaw;
    this.group.add(holder);

    this.parked.set(id, {
      id,
      ...spec,
      group: holder,
      dispose: () => {
        holder.removeFromParent();
        visual.dispose();
        shadow.geometry.dispose();
        (shadow.material as THREE.Material).dispose();
      },
    });
    return id;
  }

  nearest(x: number, z: number, maxDist: number): BoardablePlane | null {
    let best: BoardablePlane | null = null;
    let bestDist = maxDist;
    for (const p of this.parked.values()) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d > bestDist) continue;
      bestDist = d;
      best = {
        kind: p.kind,
        livery: p.livery,
        x: p.x,
        z: p.z,
        y: p.y,
        yaw: p.yaw,
        airportId: p.airportId,
        standIndex: p.standIndex,
        landedId: p.id,
      };
    }
    return best;
  }

  take(id: number): boolean {
    const entry = this.parked.get(id);
    if (!entry) return false;
    entry.dispose();
    this.parked.delete(id);
    return true;
  }

  count(): number {
    return this.parked.size;
  }

  /** Spawns an unmanned plane gliding onward after the player bails out with a parachute. */
  addGliding(spec: {
    kind: AircraftKind;
    livery: number;
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    roll: number;
    speed: number;
    onDone?: () => void;
  }): void {
    const visual = buildPlaneVisual(spec.kind, spec.livery);
    if (visual.gear) visual.gear.visible = false;
    const holder = new THREE.Group();
    const pitchGroup = new THREE.Group();
    pitchGroup.rotation.z = spec.pitch;
    const rollGroup = new THREE.Group();
    rollGroup.rotation.x = spec.roll;
    rollGroup.add(visual.root);
    pitchGroup.add(rollGroup);
    holder.add(pitchGroup);
    holder.position.set(spec.x * CELL_SIZE, spec.y, spec.z * CELL_SIZE);
    holder.rotation.y = spec.yaw;
    this.group.add(holder);

    const speed = Math.max(PLANE_MIN_AIRSPEED, spec.speed);
    this.gliding.push({
      group: holder,
      x: spec.x,
      y: spec.y,
      z: spec.z,
      vx: Math.cos(spec.yaw) * speed,
      vy: Math.sin(spec.pitch) * speed * 0.4 - 0.12,
      vz: -Math.sin(spec.yaw) * speed,
      age: 0,
      duration: 6.5,
      onDone: spec.onDone,
      dispose: () => {
        holder.removeFromParent();
        visual.dispose();
      },
    });
  }

  update(dt: number): void {
    for (let i = this.gliding.length - 1; i >= 0; i--) {
      const g = this.gliding[i];
      g.age += dt;
      g.x += g.vx * dt;
      g.y = Math.max(0.5, g.y + g.vy * dt);
      g.z += g.vz * dt;
      g.group.position.set(g.x * CELL_SIZE, g.y, g.z * CELL_SIZE);
      if (g.age >= g.duration) {
        g.dispose();
        g.onDone?.();
        this.gliding.splice(i, 1);
      }
    }
  }

  shift(dx: number, dz: number): void {
    const wx = dx * CELL_SIZE;
    const wz = dz * CELL_SIZE;
    for (const p of this.parked.values()) {
      p.x -= dx;
      p.z -= dz;
      p.group.position.x -= wx;
      p.group.position.z -= wz;
    }
    for (const g of this.gliding) {
      g.x -= dx;
      g.z -= dz;
      g.group.position.x -= wx;
      g.group.position.z -= wz;
    }
  }

  clear(): void {
    for (const p of this.parked.values()) p.dispose();
    this.parked.clear();
    for (const g of this.gliding) {
      g.dispose();
      g.onDone?.();
    }
    this.gliding.length = 0;
  }
}

/**
 * Flyable fixed-wing airplane: board a parked plane at the airport (or any plane
 * you previously landed), taxi and take off down the runway, fly over the city,
 * and either land anywhere to step out or bail out mid-flight with a parachute.
 */
export class PlaneTraveller implements Traveller {
  readonly kind = 'plane';
  readonly views = ['Chase', 'Far', 'Cockpit'] as const;
  readonly object = new THREE.Group();
  private craft = new THREE.Group();
  private pitchGroup = new THREE.Group();
  private rollGroup = new THREE.Group();
  private shadow = makePlaneShadow();
  private visual: ReturnType<typeof buildPlaneVisual>;

  readonly planeKind: AircraftKind;
  readonly livery: number;
  readonly airportId?: string;
  readonly standIndex?: number;

  x = 0;
  z = 0;
  y = 0;
  yaw = 0;
  v = 0;
  airborne = false;
  pitch = 0;
  roll = 0;
  throttle = 0;
  private floor = 0;
  private gearDeploy = 1;
  private camYaw = 0;
  private camPitch = 0.24;
  private time = 0;
  private cockpit = false;
  handoff: Handoff | null = null;

  constructor(spec?: Partial<BoardablePlane>) {
    this.planeKind = spec?.kind ?? 'airliner';
    this.livery = spec?.livery ?? DEFAULT_LIVERY;
    this.airportId = spec?.airportId;
    this.standIndex = spec?.standIndex;

    this.visual = buildPlaneVisual(this.planeKind, this.livery);
    this.rollGroup.add(this.visual.root);
    this.pitchGroup.add(this.rollGroup);
    this.craft.add(this.pitchGroup);
    this.shadow.scale.set(1.5, 1, 1.7);
    this.object.add(this.craft, this.shadow);
  }

  get altitude(): number {
    return Math.max(0, this.y - this.floor);
  }

  get canBailout(): boolean {
    return this.airborne && this.altitude >= PARACHUTE_MIN_BAILOUT_ALTITUDE;
  }

  get canStepOut(): boolean {
    return !this.airborne && Math.abs(this.v) <= PLANE_EXIT_MAX_SPEED;
  }

  place(world: ExploreWorld, x: number, z: number, _strict: boolean, resume?: ExplorePose, facing?: number): boolean {
    const surface = world.surfaceAt(x, z);
    if (surface === 'outside') return false;
    this.x = x;
    this.z = z;
    this.floor = this.groundAt(world, x, z);
    this.y = resume?.y !== undefined ? Math.max(this.floor, resume.y) : this.floor;
    this.yaw = resume?.yaw ?? facing ?? 0;
    this.airborne = this.y - this.floor > 0.25;
    this.v = this.airborne ? Math.max(PLANE_MIN_AIRSPEED * 1.4, 2.0) : 0;
    this.throttle = this.airborne ? 0.55 : 0;
    this.pitch = 0;
    this.roll = 0;
    this.gearDeploy = this.airborne && this.altitude > PLANE_GEAR_HEIGHT ? 0 : 1;
    this.camYaw = this.yaw;
    this.pose();
    return true;
  }

  board(world: ExploreWorld, plane: BoardablePlane): boolean {
    this.x = plane.x;
    this.z = plane.z;
    this.floor = this.groundAt(world, plane.x, plane.z);
    this.y = Math.max(this.floor, plane.y);
    this.yaw = plane.yaw;
    this.airborne = false;
    this.v = 0;
    this.throttle = 0;
    this.pitch = 0;
    this.roll = 0;
    this.gearDeploy = 1;
    this.camYaw = this.yaw;
    this.pose();
    return true;
  }

  setView(view: number): void {
    this.cockpit = view === 2;
    this.visual.root.visible = !this.cockpit;
  }

  prompt(): string | null {
    if (this.canBailout) {
      return 'E: Parachute jump · ↓/S pull up · ↑/W nose down · Shift/R + Z/F throttle · Ctrl controls';
    }
    if (this.airborne) {
      return 'Landing approach · Z/F throttle down · ↓/S flare nose up · ↑/W nose down · Ctrl controls';
    }
    if (this.canStepOut) {
      return 'E: step out · Shift/R throttle up · Z/F brake/reverse · ↓/S lift off · Ctrl controls';
    }
    return this.v >= PLANE_LIFTOFF_SPEED
      ? '↓ / S: pull back to lift off! · Shift/R + Z/F throttle · A/D steer'
      : 'Taxiing · Shift/R throttle up · Z/F brake · A/D steer · ↓/S lift off at speed';
  }

  engineState(): EngineState | null {
    const power = this.airborne
      ? THREE.MathUtils.clamp(0.32 + this.throttle * 0.68, 0.25, 1)
      : THREE.MathUtils.clamp(0.18 + Math.abs(this.v) / PLANE_LIFTOFF_SPEED * 0.55 + this.throttle * 0.25, 0.15, 0.9);
    return { kind: 'jet', power };
  }

  gauge(): [string, string] {
    const kmh = Math.round(Math.abs(this.v) * METRES_PER_CELL * 3.6);
    const thr = Math.round(this.throttle * 100);
    if (this.airborne) {
      const altM = Math.round(this.altitude * METRES_PER_CELL);
      return [String(kmh), 'km/h · THR ' + thr + '% · ' + altM + ' m'];
    }
    return [String(kmh), 'km/h · THR ' + thr + '%'];
  }

  /** Computes a safe spot right beside the plane's left door for stepping out on foot. */
  exitPosition(): { x: number; z: number; yaw: number } {
    const lx = -Math.sin(this.yaw);
    const lz = -Math.cos(this.yaw);
    const fx = Math.cos(this.yaw);
    const fz = -Math.sin(this.yaw);
    return {
      x: this.x + lx * 0.55 + fx * 0.2,
      z: this.z + lz * 0.55 + fz * 0.2,
      yaw: this.yaw,
    };
  }

  private groundAt(world: ExploreWorld, x: number, z: number): number {
    const surfaceY = world.surfaceAt(x, z) !== 'outside' ? world.groundY(x, z) : groundAt(x, z);
    const deck = world.obstacles.walkableTopAt(x, z, this.y + 0.12, true);
    return Math.max(surfaceY, deck);
  }

  update(dt: number, input: ExploreInput, world: ExploreWorld): void {
    const step = Math.min(dt, 0.08);
    this.time += step;

    this.camYaw -= input.lookX * LOOK_RATE;
    this.camPitch = THREE.MathUtils.clamp(this.camPitch - input.lookY * LOOK_RATE, -0.1, 0.95);

    if (input.use) {
      if (this.canBailout) {
        const fx = Math.cos(this.yaw);
        const fz = -Math.sin(this.yaw);
        this.handoff = {
          kind: 'walk',
          x: this.x,
          z: this.z,
          yaw: this.yaw,
          exact: true,
          parachute: {
            y: this.y,
            vx: fx * Math.min(this.v, 1.4),
            vz: fz * Math.min(this.v, 1.4),
            yaw: this.yaw,
          },
        };
        return;
      }
      if (this.canStepOut) {
        const out = this.exitPosition();
        this.handoff = {
          kind: 'walk',
          x: out.x,
          z: out.z,
          yaw: out.yaw,
          exact: true,
        };
        return;
      }
    }

    const steer = Number(input.left) - Number(input.right);
    // Flight-simulator inverted Y pitch: Down (S / ArrowDown) pulls nose UP; Up (W / ArrowUp) pushes nose DOWN.
    const pitchCmd = Number(input.back) - Number(input.forward);
    // Dedicated thruster / throttle lever (Shift / R / + increases thrust; Z / F / - decreases thrust / brakes).
    const thrUp = Boolean(input.throttleUp || input.shift);
    const thrDown = Boolean(input.throttleDown);
    if (thrUp && !thrDown) this.throttle = approach(this.throttle, 1, 0.55 * step);
    else if (thrDown && !thrUp) this.throttle = approach(this.throttle, 0, 0.65 * step);

    if (!this.airborne) {
      if (this.throttle > 0.01) {
        const groundTarget = PLANE_MAX_AIRSPEED * 0.62 * this.throttle;
        this.v = approach(this.v, groundTarget, PLANE_GROUND_ACCEL * (0.45 + 0.85 * this.throttle) * step);
      } else if (thrDown) {
        if (this.v > 0.02) {
          this.v = approach(this.v, 0, PLANE_GROUND_BRAKE * step);
        } else {
          this.v = approach(this.v, -PLANE_REVERSE_SPEED, 0.7 * step);
        }
      } else {
        this.v = approach(this.v, 0, 0.35 * step);
      }

      const steerFactor = Math.abs(this.v) > 0.03 ? Math.sign(this.v) * Math.min(1, Math.abs(this.v) / 0.35) : 0.35;
      this.yaw += steer * GROUND_TURN_RATE * steerFactor * step;
      this.roll = approach(this.roll, 0, 3.5 * step);

      const nx = this.x + Math.cos(this.yaw) * this.v * step;
      const nz = this.z - Math.sin(this.yaw) * this.v * step;
      if (world.surfaceAt(nx, nz) !== 'outside') {
        const nextFloor = this.groundAt(world, nx, nz);
        const hitsSolid = world.obstacles.hits(nx, nz, 0.42, nextFloor + 0.1, nextFloor + 0.45);
        if (!hitsSolid && world.surfaceAt(nx, nz) !== 'water') {
          this.x = nx;
          this.z = nz;
          this.floor = nextFloor;
        } else {
          this.v *= -0.15;
        }
      } else {
        this.v = 0;
      }
      this.y = this.floor;

      // Pulling back (S / ArrowDown) at liftoff speed rotates the nose up and takes off.
      const pullBack = pitchCmd > 0;
      const wantLiftoff = (pullBack && this.v >= PLANE_LIFTOFF_SPEED) || this.v >= PLANE_AUTO_LIFTOFF_SPEED;
      if (wantLiftoff) {
        this.airborne = true;
        this.pitch = 0.22;
        this.v = Math.max(this.v, PLANE_MIN_AIRSPEED * 1.15);
        this.y = this.floor + 0.08;
      } else {
        this.pitch = approach(this.pitch, pullBack && this.v > 0.4 ? 0.1 : 0, 2.2 * step);
      }
    } else {
      // Airspeed follows the dedicated throttle lever plus slight gravity acceleration in dives / bleed in climbs.
      const baseTarget = THREE.MathUtils.lerp(PLANE_MIN_AIRSPEED, PLANE_MAX_AIRSPEED, this.throttle);
      const slopeBias = -Math.sin(this.pitch) * 0.85;
      const targetSpeed = THREE.MathUtils.clamp(baseTarget + slopeBias, PLANE_MIN_AIRSPEED * 0.9, PLANE_MAX_AIRSPEED * 1.12);
      this.v = approach(this.v, targetSpeed, 2.1 * step);

      const targetRoll = -steer * MAX_BANK;
      this.roll = approach(this.roll, targetRoll, 2.6 * step);
      this.yaw -= Math.sin(this.roll) * BANK_TURN_RATE * step;

      const targetPitch = pitchCmd > 0 ? MAX_PITCH_UP : pitchCmd < 0 ? MAX_PITCH_DOWN : 0;
      this.pitch = approach(this.pitch, targetPitch, 1.65 * step);

      const horiz = this.v * Math.cos(this.pitch);
      const vy = this.v * Math.sin(this.pitch);
      const nx = this.x + Math.cos(this.yaw) * horiz * step;
      const nz = this.z - Math.sin(this.yaw) * horiz * step;

      if (world.surfaceAt(nx, nz) !== 'outside') {
        this.x = nx;
        this.z = nz;
      } else {
        this.yaw += Math.PI * 0.65 * step;
      }

      this.floor = this.groundAt(world, this.x, this.z);
      this.y = Math.min(this.floor + PLANE_CEILING, this.y + vy * step);

      const obstacleTop = world.obstacles.heightNear(this.x, this.z, 0.55);
      if (obstacleTop > this.floor + 0.15 && this.y < obstacleTop + 0.12) {
        this.y = obstacleTop + 0.12;
        this.pitch = Math.max(this.pitch, 0.16);
      }

      const surf = world.surfaceAt(this.x, this.z);
      const canLandHere = surf !== 'water' && surf !== 'steep' && obstacleTop <= this.floor + 0.12;
      if (this.y <= this.floor + 0.03) {
        if (canLandHere) {
          this.y = this.floor;
          this.airborne = false;
          this.pitch = 0;
          this.roll = 0;
          this.v = Math.min(this.v, PLANE_LIFTOFF_SPEED * 0.85);
          this.throttle = 0;
        } else {
          this.y = this.floor + 0.12;
          this.pitch = Math.max(this.pitch, 0.12);
        }
      }
    }

    const wantGear = !this.airborne || this.altitude < PLANE_GEAR_HEIGHT ? 1 : 0;
    this.gearDeploy = approach(this.gearDeploy, wantGear, 1.8 * step);
    if (this.visual.gear) {
      this.visual.gear.visible = this.gearDeploy > 0.05;
      this.visual.gear.scale.y = Math.max(0.05, this.gearDeploy);
    }

    for (const light of this.visual.lights) {
      if (light.flash !== undefined) {
        light.mesh.visible = ((this.time + light.flash) % 1.1) < 0.12;
      }
    }
    const glowOpacity = this.airborne ? 0.14 + this.throttle * 0.32 : this.throttle * 0.2;
    for (const cone of this.visual.exhausts) {
      const mat = cone.material as THREE.MeshBasicMaterial;
      mat.opacity = glowOpacity;
      cone.visible = glowOpacity > 0.05;
      cone.scale.z = 0.6 + this.throttle * 0.9;
    }

    if (Math.abs(input.lookX) < 1e-4) {
      this.camYaw += angleDelta(this.camYaw, this.yaw) * (1 - Math.exp(-step * 4.5));
    }

    this.pose();
  }

  private pose(): void {
    const wx = this.x * CELL_SIZE;
    const wz = this.z * CELL_SIZE;
    this.object.position.set(wx, this.y, wz);
    this.craft.position.set(0, 0, 0);
    this.craft.rotation.y = this.yaw;
    this.pitchGroup.rotation.z = this.pitch;
    this.rollGroup.rotation.x = this.roll;

    this.shadow.position.set(0, this.floor + 0.015 - this.y, 0);
    this.shadow.rotation.y = this.yaw;
    const fade = Math.max(0, 1 - this.altitude / 4.5);
    this.shadow.visible = fade > 0.02;
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = 0.42 * fade;
  }

  shot(view: number, out: CameraShot): void {
    const wx = this.x * CELL_SIZE;
    const wz = this.z * CELL_SIZE;
    const zoom = out.zoom ?? 1;
    if (view === 2) {
      const fx = Math.cos(this.yaw);
      const fz = -Math.sin(this.yaw);
      out.position.set(wx + fx * 0.48, this.y + 0.24, wz + fz * 0.48);
      out.look.set(wx + fx * 4.5, this.y + 0.24 + Math.sin(this.pitch) * 4.5, wz + fz * 4.5);
      out.rigid = true;
      return;
    }
    const dist = (view === 1 ? 3.8 : 2.35) * zoom;
    const height = (view === 1 ? 1.45 : 0.78) * zoom;
    const bx = Math.cos(this.camYaw);
    const bz = -Math.sin(this.camYaw);
    out.position.set(
      wx - bx * dist * Math.cos(this.camPitch),
      Math.max(this.floor + 0.2, this.y + height + Math.sin(this.camPitch) * dist * 0.55),
      wz - bz * dist * Math.cos(this.camPitch),
    );
    out.look.set(wx + bx * 0.6, this.y + 0.2, wz + bz * 0.6);
    out.rigid = false;
    out.follow = 12;
  }

  dispose(): void {
    this.visual.dispose();
    this.shadow.geometry.dispose();
    (this.shadow.material as THREE.Material).dispose();
  }
}
