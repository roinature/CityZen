import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { groundAt } from '../ground.js';
import { HUMAN_HEIGHT } from '../HumanScale.js';
import { ROAD_Y, WALK_Y } from '../RoadSurface.js';
import { createGurney, loadGurney, poseAmbulanceRearDoors, poseGurneyLegs } from '../Ambulance.js';
import type { EmergencyCrewVehicle } from './EmergencyCrewControl.js';
import type { WorkerAssignment } from './WorkerAssignments.js';
import { WORKER_WALK_SPEED, type WorkerPhase } from './WorkerMotion.js';

export type GurneyStage =
  | 'cab-exit'
  | 'walk-to-rear'
  | 'pull-out'
  | 'roll-to-patient'
  | 'loading-patient'
  | 'roll-to-ambulance'
  | 'slide-in'
  | 'close-doors'
  | 'return-to-cab'
  | 'boarding';

export interface GurneyWorkerPose {
  x: number;
  z: number;
  yaw: number;
  lift: number;
  phase: WorkerPhase;
  distanceDelta: number;
}

interface Pt { x: number; z: number; lift: number }

const PULL_OUT_SECONDS = 1.35;
const SLIDE_IN_SECONDS = 1.35;
const DOOR_SECONDS = 0.7;
const LOAD_START = 1.1;
const LOAD_END = 2.4;
const GURNEY_SPEED = WORKER_WALK_SPEED * 1.15;

const SKIN_PALETTE = [0xf6d3b8, 0xeac2a0, 0xd9a47c, 0xc68a5e, 0xa66c44, 0x6b3e26];
const TOP_PALETTE = [0x3b6ea5, 0xc84b31, 0x4e8c68, 0xd99b26, 0x7b5ea7, 0x5c6b73];
const PANTS_PALETTE = [0x2b3442, 0x3b4859, 0x52483f, 0x26292e];
const HAIR_PALETTE = [0x1c1410, 0x4a3020, 0x8c5a2e, 0xc9a165, 0x7a7570];

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function pathLength(pts: Pt[]): number {
  let sum = 0;
  for (let i = 1; i < pts.length; i++) sum += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  return sum;
}

function samplePath(pts: Pt[], dist: number): { x: number; z: number; lift: number; dx: number; dz: number } {
  let rem = Math.max(0, dist);
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const seg = Math.hypot(b.x - a.x, b.z - a.z);
    if (rem <= seg || i === pts.length - 2) {
      const t = seg > 1e-6 ? Math.max(0, Math.min(1, rem / seg)) : 1;
      return {
        x: lerp(a.x, b.x, t),
        z: lerp(a.z, b.z, t),
        lift: lerp(a.lift, b.lift, t),
        dx: b.x - a.x,
        dz: b.z - a.z,
      };
    }
    rem -= seg;
  }
  const last = pts[pts.length - 1];
  return { x: last.x, z: last.z, lift: last.lift, dx: 1, dz: 0 };
}

/** Build a stylized supine wounded civilian matching CityZen's HUMAN_HEIGHT scale. */
function createWoundedPatient(seed: number): { group: THREE.Group; blanket: THREE.Mesh; dispose: () => void } {
  const group = new THREE.Group();
  group.name = 'wounded-patient';

  const skin = new THREE.MeshStandardMaterial({ color: SKIN_PALETTE[seed % SKIN_PALETTE.length], roughness: 0.75 });
  const top = new THREE.MeshStandardMaterial({ color: TOP_PALETTE[(seed >>> 3) % TOP_PALETTE.length], roughness: 0.8 });
  const pants = new THREE.MeshStandardMaterial({ color: PANTS_PALETTE[(seed >>> 6) % PANTS_PALETTE.length], roughness: 0.82 });
  const hair = new THREE.MeshStandardMaterial({ color: HAIR_PALETTE[(seed >>> 9) % HAIR_PALETTE.length], roughness: 0.85 });
  const shoe = new THREE.MeshStandardMaterial({ color: 0x22252a, roughness: 0.8 });
  const blanketMat = new THREE.MeshStandardMaterial({ color: 0xe3f2fd, roughness: 0.85 });
  const mats = [skin, top, pants, hair, shoe, blanketMat];
  const geos: THREE.BufferGeometry[] = [];

  // Oriented lying on back along +X (head at +X, feet at -X), resting on y = 0.
  const s = HUMAN_HEIGHT / 0.142;
  const part = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
    geos.push(geo);
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x * s, y * s, z * s);
    mesh.rotation.set(rx, ry, rz);
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  part(new THREE.SphereGeometry(0.0135, 10, 8), skin, 0.056, 0.014, 0);
  part(new THREE.SphereGeometry(0.0142, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), hair, 0.058, 0.014, 0, 0, 0, -Math.PI / 2);
  part(new THREE.BoxGeometry(0.044, 0.019, 0.032), top, 0.020, 0.011, 0);
  for (const side of [-1, 1]) {
    part(new THREE.BoxGeometry(0.040, 0.010, 0.009), top, 0.016, 0.008, side * 0.021, 0, side * 0.08, 0);
    part(new THREE.SphereGeometry(0.005, 6, 6), skin, -0.006, 0.007, side * 0.023);
  }
  part(new THREE.BoxGeometry(0.018, 0.018, 0.028), pants, -0.008, 0.010, 0);
  for (const side of [-1, 1]) {
    part(new THREE.BoxGeometry(0.052, 0.012, 0.012), pants, -0.040, 0.008, side * 0.009);
    part(new THREE.BoxGeometry(0.012, 0.015, 0.011), shoe, -0.068, 0.009, side * 0.009);
  }

  const blanketGeo = new THREE.BoxGeometry(0.095 * s, 0.018 * s, 0.040 * s);
  geos.push(blanketGeo);
  const blanket = new THREE.Mesh(blanketGeo, blanketMat);
  blanket.position.set(-0.012 * s, 0.014 * s, 0);
  blanket.visible = false;
  blanket.receiveShadow = true;
  group.add(blanket);

  return {
    group,
    blanket,
    dispose: () => {
      group.removeFromParent();
      geos.forEach(g => g.dispose());
      mats.forEach(m => m.dispose());
    },
  };
}

/**
 * Coordinates the ambulance's rear double doors, articulated wheeled gurney,
 * wounded patient, and paramedic crew through the full medical rescue sequence.
 */
export class AmbulanceGurneySequence {
  readonly group = new THREE.Group();
  stage: GurneyStage = 'cab-exit';

  private gurney: { group: THREE.Group; dispose: () => void };
  private patient: { group: THREE.Group; blanket: THREE.Mesh; dispose: () => void };
  private disposed = false;
  private rearDoorAmount = 0;
  private stageTime = 0;
  private walkDist = 0;
  private rollDist = 0;
  private patientOnGurney = false;
  private patientLoadProgress = 0;
  private recalling = false;

  private readonly cos: number;
  private readonly sin: number;
  private readonly side: -1 | 1;
  private readonly bayPos: Pt;
  private readonly rearExitPos: Pt;
  private readonly patientPos: Pt;
  private readonly gurneyParkPos: Pt;
  private readonly cabExitPos: Pt;
  private readonly toRearPath: Pt[];
  private readonly toRearLen: number;
  private readonly rollPath: Pt[];
  private readonly rollLen: number;
  private readonly vehicleForwardYaw: number;

  constructor(
    private readonly vehicle: EmergencyCrewVehicle,
    assignments: WorkerAssignment[],
    parent: THREE.Group,
  ) {
    this.group.name = 'ambulance-gurney-seq-' + vehicle.incidentId;
    this.cos = Math.cos(vehicle.yaw);
    this.sin = Math.sin(vehicle.yaw);
    this.side = assignments[0]?.vehicle?.side ?? 1;
    this.vehicleForwardYaw = vehicle.yaw;

    const local = (along: number, across: number, lift = ROAD_Y): Pt => ({
      x: vehicle.x + along * this.cos + across * this.sin,
      z: vehicle.z - along * this.sin + across * this.cos,
      lift,
    });

    const primary = assignments[0];
    this.cabExitPos = { x: primary.startX, z: primary.startZ, lift: ROAD_Y };
    this.bayPos = local(-0.075, 0, ROAD_Y);
    this.rearExitPos = local(-(vehicle.halfLength + 0.135), 0, ROAD_Y);

    const patientLift = primary.sidewalk ? WALK_Y : 0;
    this.patientPos = { x: primary.x, z: primary.z, lift: patientLift };
    const toRoadX = this.rearExitPos.x - this.patientPos.x;
    const toRoadZ = this.rearExitPos.z - this.patientPos.z;
    const toRoadLen = Math.hypot(toRoadX, toRoadZ) || 1;
    const nx = toRoadX / toRoadLen, nz = toRoadZ / toRoadLen;
    this.gurneyParkPos = {
      x: this.patientPos.x + nx * 0.085,
      z: this.patientPos.z + nz * 0.085,
      lift: patientLift,
    };

    const rearCorner = local(-(vehicle.halfLength + 0.06), this.side * (vehicle.halfWidth + 0.075), ROAD_Y);
    this.toRearPath = [this.cabExitPos, rearCorner, this.rearExitPos];
    this.toRearLen = Math.max(0.01, pathLength(this.toRearPath));

    const curb = primary.route?.[2] ?? {
      x: (this.rearExitPos.x + this.gurneyParkPos.x) * 0.5,
      z: (this.rearExitPos.z + this.gurneyParkPos.z) * 0.5,
      lift: patientLift,
    };
    this.rollPath = [
      this.rearExitPos,
      { x: curb.x, z: curb.z, lift: curb.lift ?? patientLift },
      this.gurneyParkPos,
    ];
    this.rollLen = Math.max(0.01, pathLength(this.rollPath));

    this.gurney = createGurney();
    this.group.add(this.gurney.group);
    if (typeof window !== 'undefined') {
      void loadGurney().then(template => {
        if (this.disposed) return;
        const next = createGurney(template);
        next.group.position.copy(this.gurney.group.position);
        next.group.rotation.copy(this.gurney.group.rotation);
        next.group.visible = this.gurney.group.visible;
        this.gurney.dispose();
        this.gurney = next;
        this.group.add(this.gurney.group);
      }).catch(() => { /* keep procedural gurney */ });
    }

    this.patient = createWoundedPatient(hashString(vehicle.incidentId));
    this.group.add(this.patient.group);
    parent.add(this.group);

    this.placeGurney(this.bayPos.x, this.bayPos.z, this.bayPos.lift, this.vehicleForwardYaw, 1, 0.002);
    this.placePatientOnGround();
  }

  isWorking(): boolean {
    return this.stage === 'loading-patient';
  }

  isPatientLoaded(): boolean {
    return this.patientOnGurney;
  }

  recall(): void {
    if (this.recalling) return;
    this.recalling = true;
    if (this.stage === 'cab-exit' || this.stage === 'walk-to-rear') {
      this.stage = 'close-doors';
      this.stageTime = 0;
    } else if (this.stage === 'pull-out') {
      this.stage = 'slide-in';
      this.stageTime = Math.max(0, SLIDE_IN_SECONDS * (1 - this.stageTime / PULL_OUT_SECONDS));
    } else if (this.stage === 'roll-to-patient') {
      this.stage = 'roll-to-ambulance';
      this.stageTime = 0;
    } else if (this.stage === 'loading-patient') {
      this.patientOnGurney = true;
      this.patientLoadProgress = 1;
      this.patient.blanket.visible = true;
      this.rollDist = this.rollLen;
      this.stage = 'roll-to-ambulance';
      this.stageTime = 0;
    }
  }

  /**
   * Advance the gurney & rear-door choreography and compute paramedic poses.
   * Returns null during cab-exit and boarding so standard cab-door motion runs.
   */
  update(
    dt: number,
    allDisembarked: boolean,
    anyDisembarking: boolean,
    workerCount: number,
  ): GurneyWorkerPose[] | null {
    if (this.disposed) return null;

    if (this.stage === 'cab-exit') {
      if (anyDisembarking || allDisembarked) {
        this.rearDoorAmount = Math.min(1, this.rearDoorAmount + dt / DOOR_SECONDS);
        poseAmbulanceRearDoors(this.vehicle.mesh, smoothstep(this.rearDoorAmount));
      }
      if (allDisembarked) {
        this.stage = this.recalling ? 'close-doors' : 'walk-to-rear';
        this.stageTime = 0;
        this.walkDist = 0;
      }
      return null;
    }

    if (this.stage === 'boarding') {
      return null;
    }

    this.stageTime += dt;

    if (this.stage === 'walk-to-rear') {
      this.rearDoorAmount = Math.min(1, this.rearDoorAmount + dt / DOOR_SECONDS);
      poseAmbulanceRearDoors(this.vehicle.mesh, smoothstep(this.rearDoorAmount));
      const prev = this.walkDist;
      this.walkDist = Math.min(this.toRearLen, this.walkDist + WORKER_WALK_SPEED * dt);
      const delta = this.walkDist - prev;
      const poses = this.posesAlongPath(this.toRearPath, this.walkDist, 1, delta, workerCount, 'approaching');
      if (this.walkDist >= this.toRearLen && this.rearDoorAmount >= 0.95) {
        this.stage = 'pull-out';
        this.stageTime = 0;
      }
      return poses;
    }

    if (this.stage === 'pull-out') {
      poseAmbulanceRearDoors(this.vehicle.mesh, 1);
      const t = Math.min(1, this.stageTime / PULL_OUT_SECONDS);
      const s = smoothstep(t);
      const gx = lerp(this.bayPos.x, this.rearExitPos.x, s);
      const gz = lerp(this.bayPos.z, this.rearExitPos.z, s);
      const fold = 1 - smoothstep((t - 0.25) / 0.60);
      const extraY = fold * 0.002;
      this.placeGurney(gx, gz, ROAD_Y, this.vehicleForwardYaw, fold, extraY);

      const poses = this.posesAroundGurney(gx, gz, ROAD_Y, this.vehicleForwardYaw, workerCount, 'approaching', dt * WORKER_WALK_SPEED * 0.55);
      if (t >= 1) {
        this.stage = 'roll-to-patient';
        this.stageTime = 0;
        this.rollDist = 0;
      }
      return poses;
    }

    if (this.stage === 'roll-to-patient') {
      poseAmbulanceRearDoors(this.vehicle.mesh, 1);
      const prev = this.rollDist;
      this.rollDist = Math.min(this.rollLen, this.rollDist + GURNEY_SPEED * dt);
      const delta = this.rollDist - prev;
      const sample = samplePath(this.rollPath, this.rollDist);
      const yaw = Math.atan2(-sample.dz, sample.dx);
      this.placeGurney(sample.x, sample.z, sample.lift, yaw, 0, 0);
      const poses = this.posesAroundGurney(sample.x, sample.z, sample.lift, yaw, workerCount, 'approaching', delta);
      if (this.rollDist >= this.rollLen) {
        this.stage = 'loading-patient';
        this.stageTime = 0;
      }
      return poses;
    }

    if (this.stage === 'loading-patient') {
      poseAmbulanceRearDoors(this.vehicle.mesh, 1);
      const endSample = samplePath(this.rollPath, this.rollLen);
      const gYaw = Math.atan2(-endSample.dz, endSample.dx);
      this.placeGurney(this.gurneyParkPos.x, this.gurneyParkPos.z, this.gurneyParkPos.lift, gYaw, 0, 0);

      if (this.stageTime >= LOAD_START) {
        this.patientLoadProgress = Math.min(1, (this.stageTime - LOAD_START) / (LOAD_END - LOAD_START));
        const p = smoothstep(this.patientLoadProgress);
        const arcY = Math.sin(p * Math.PI) * 0.045;
        const px = lerp(this.patientPos.x, this.gurneyParkPos.x, p);
        const pz = lerp(this.patientPos.z, this.gurneyParkPos.z, p);
        const baseGround = groundAt(px, pz) + this.patientPos.lift;
        const deckHeight = 0.072;
        this.patient.group.position.set(px * CELL_SIZE, baseGround + deckHeight * p + arcY, pz * CELL_SIZE);
        this.patient.group.rotation.set(0, gYaw, 0);
        this.patient.blanket.visible = p > 0.7;
        if (this.patientLoadProgress >= 1) this.patientOnGurney = true;
      }

      const poses: GurneyWorkerPose[] = [];
      const midX = (this.patientPos.x + this.gurneyParkPos.x) * 0.5;
      const midZ = (this.patientPos.z + this.gurneyParkPos.z) * 0.5;
      const perpX = -Math.sin(gYaw), perpZ = -Math.cos(gYaw);
      for (let i = 0; i < workerCount; i++) {
        const s = i === 0 ? 1 : -1;
        const wx = midX + perpX * s * 0.075;
        const wz = midZ + perpZ * s * 0.075;
        const faceYaw = Math.atan2(midX - wx, midZ - wz);
        poses.push({ x: wx, z: wz, yaw: faceYaw, lift: this.patientPos.lift, phase: 'working', distanceDelta: 0 });
      }
      return poses;
    }

    if (this.stage === 'roll-to-ambulance') {
      poseAmbulanceRearDoors(this.vehicle.mesh, 1);
      const prev = this.rollDist;
      this.rollDist = Math.max(0, this.rollDist - GURNEY_SPEED * dt);
      const delta = prev - this.rollDist;
      const sample = samplePath(this.rollPath, this.rollDist);
      const travelYaw = Math.atan2(sample.dz, -sample.dx);
      const align = 1 - Math.min(1, this.rollDist / 0.16);
      const diff = THREE.MathUtils.euclideanModulo(this.vehicleForwardYaw - travelYaw + Math.PI, Math.PI * 2) - Math.PI;
      const yaw = travelYaw + diff * smoothstep(align);
      this.placeGurney(sample.x, sample.z, sample.lift, yaw, 0, 0);
      if (this.patientOnGurney) this.attachPatientToGurney(sample.x, sample.z, sample.lift, yaw, 0);

      const poses = this.posesAroundGurney(sample.x, sample.z, sample.lift, yaw, workerCount, 'leaving', delta);
      if (this.rollDist <= 0) {
        this.stage = 'slide-in';
        this.stageTime = 0;
      }
      return poses;
    }

    if (this.stage === 'slide-in') {
      poseAmbulanceRearDoors(this.vehicle.mesh, 1);
      const t = Math.min(1, this.stageTime / SLIDE_IN_SECONDS);
      const s = smoothstep(t);
      const gx = lerp(this.rearExitPos.x, this.bayPos.x, s);
      const gz = lerp(this.rearExitPos.z, this.bayPos.z, s);
      const fold = smoothstep((t - 0.15) / 0.60);
      const extraY = fold * 0.002;
      this.placeGurney(gx, gz, ROAD_Y, this.vehicleForwardYaw, fold, extraY);
      if (this.patientOnGurney) this.attachPatientToGurney(gx, gz, ROAD_Y, this.vehicleForwardYaw, extraY);

      const poses = this.posesAroundGurney(
        lerp(this.rearExitPos.x, this.rearExitPos.x + this.cos * 0.05, s),
        lerp(this.rearExitPos.z, this.rearExitPos.z - this.sin * 0.05, s),
        ROAD_Y,
        this.vehicleForwardYaw,
        workerCount,
        'leaving',
        dt * WORKER_WALK_SPEED * 0.45,
      );
      if (t >= 1) {
        this.stage = 'close-doors';
        this.stageTime = 0;
      }
      return poses;
    }

    if (this.stage === 'close-doors') {
      this.rearDoorAmount = Math.max(0, this.rearDoorAmount - dt / DOOR_SECONDS);
      poseAmbulanceRearDoors(this.vehicle.mesh, smoothstep(this.rearDoorAmount));
      const poses = this.posesAroundGurney(this.rearExitPos.x, this.rearExitPos.z, ROAD_Y, this.vehicleForwardYaw, workerCount, 'working', 0);
      if (this.rearDoorAmount <= 0) {
        this.stage = 'return-to-cab';
        this.stageTime = 0;
        this.walkDist = this.toRearLen;
      }
      return poses;
    }

    if (this.stage === 'return-to-cab') {
      poseAmbulanceRearDoors(this.vehicle.mesh, 0);
      const prev = this.walkDist;
      this.walkDist = Math.max(0, this.walkDist - WORKER_WALK_SPEED * dt);
      const delta = prev - this.walkDist;
      const poses = this.posesAlongPath(this.toRearPath, this.walkDist, -1, delta, workerCount, 'leaving');
      if (this.walkDist <= 0) {
        this.stage = 'boarding';
        this.stageTime = 0;
      }
      return poses;
    }

    return null;
  }

  private placeGurney(x: number, z: number, lift: number, yaw: number, fold: number, extraY: number): void {
    this.gurney.group.position.set(x * CELL_SIZE, groundAt(x, z) + lift + extraY, z * CELL_SIZE);
    this.gurney.group.rotation.set(0, yaw, 0);
    poseGurneyLegs(this.gurney.group, fold);
  }

  private placePatientOnGround(): void {
    const yaw = Math.atan2(this.rearExitPos.z - this.patientPos.z, this.rearExitPos.x - this.patientPos.x);
    this.patient.group.position.set(
      this.patientPos.x * CELL_SIZE,
      groundAt(this.patientPos.x, this.patientPos.z) + this.patientPos.lift,
      this.patientPos.z * CELL_SIZE,
    );
    this.patient.group.rotation.set(0, yaw, 0);
  }

  private attachPatientToGurney(gx: number, gz: number, lift: number, yaw: number, extraY: number): void {
    this.patient.group.position.set(
      gx * CELL_SIZE,
      groundAt(gx, gz) + lift + extraY + 0.072,
      gz * CELL_SIZE,
    );
    this.patient.group.rotation.set(0, yaw, 0);
  }

  private posesAlongPath(
    path: Pt[],
    dist: number,
    dir: 1 | -1,
    delta: number,
    count: number,
    phase: WorkerPhase,
  ): GurneyWorkerPose[] {
    const out: GurneyWorkerPose[] = [];
    for (let i = 0; i < count; i++) {
      const d = Math.max(0, Math.min(pathLength(path), dist - i * 0.065 * dir));
      const s = samplePath(path, d);
      const yaw = Math.atan2(s.dx * dir, s.dz * dir);
      out.push({ x: s.x, z: s.z, yaw, lift: s.lift, phase, distanceDelta: delta });
    }
    return out;
  }

  /** Position two paramedics pushing/guiding the gurney (one at foot handle, one alongside head). */
  private posesAroundGurney(
    gx: number,
    gz: number,
    lift: number,
    gurneyYaw: number,
    count: number,
    phase: WorkerPhase,
    delta: number,
  ): GurneyWorkerPose[] {
    const fx = Math.cos(gurneyYaw), fz = -Math.sin(gurneyYaw);
    const rx = -fz, rz = fx;
    const faceYaw = Math.atan2(fx, fz);
    const offsets: [number, number][] = [
      [-0.12, 0.0],
      [0.03, 0.068],
    ];
    const out: GurneyWorkerPose[] = [];
    for (let i = 0; i < count; i++) {
      const [along, across] = offsets[i % offsets.length];
      out.push({
        x: gx + fx * along + rx * across,
        z: gz + fz * along + rz * across,
        yaw: faceYaw,
        lift,
        phase,
        distanceDelta: delta,
      });
    }
    return out;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    poseAmbulanceRearDoors(this.vehicle.mesh, 0);
    this.gurney.dispose();
    this.patient.dispose();
    this.group.removeFromParent();
  }
}
