import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { groundAt } from '../ground.js';
import { HUMAN_HEIGHT } from '../HumanScale.js';
import { ROAD_Y, WALK_Y } from '../RoadSurface.js';
import {
  POLICE_BACKSEAT_LOCAL,
  createLootBag,
  loadLootBag,
  posePoliceRearDoor,
  type LootBagModel,
} from '../PoliceCar.js';
import type { EmergencyCrewVehicle } from './EmergencyCrewControl.js';
import type { WorkerAssignment } from './WorkerAssignments.js';

export type PoliceCrewStage =
  | 'cab-exit'
  | 'approach'
  | 'confront-cuff'
  | 'escort-to-car'
  | 'load-suspect'
  | 'return-to-cab'
  | 'boarding';

export interface PoliceWorkerPose {
  x: number;
  z: number;
  yaw: number;
  phase: 'approaching' | 'working' | 'leaving';
  distanceDelta: number;
  lift?: number;
}

export type SuspectPose = 'standing' | 'surrender' | 'cuffed' | 'walking' | 'seated';

export interface SuspectRig {
  group: THREE.Group;
  cuffs: THREE.Group;
  setPose: (pose: SuspectPose, time?: number) => void;
  dispose: () => void;
}

interface Pt { x: number; z: number; lift: number }

const WALK_SPEED = 0.62;
const ESCORT_SPEED = 0.44;
const SURRENDER_SECONDS = 0.75;
const CUFF_SECONDS = 1.05;
const LOAD_SECONDS = 1.35;

const SKIN_PALETTE = [0xf2c9a0, 0xd9a074, 0x8d5524, 0xe8be94, 0xc68642];
const HOODIE_PALETTE = [0x232730, 0x2c303a, 0x3a2428, 0x1e2b33];

let cachedLootModel: LootBagModel | undefined;

function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

function lerpPt(a: Pt, b: Pt, t: number): Pt {
  const c = Math.max(0, Math.min(1, t));
  return {
    x: a.x + (b.x - a.x) * c,
    z: a.z + (b.z - a.z) * c,
    lift: a.lift + (b.lift - a.lift) * c,
  };
}

function distPt(a: Pt, b: Pt): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

function headingBetween(from: Pt, to: Pt, fallback: number): number {
  const dx = to.x - from.x, dz = to.z - from.z;
  return dx * dx + dz * dz > 1e-8 ? Math.atan2(dx, dz) : fallback;
}

/**
 * Stylized articulated robbery suspect matching CityZen's HUMAN_HEIGHT scale.
 * Supports standing, hands-up surrender, handcuffed behind back, walking, and seated in the cruiser backseat.
 */
export function createRobberySuspect(seed: number): SuspectRig {
  const group = new THREE.Group();
  group.name = 'robbery-suspect';

  const skin = new THREE.MeshStandardMaterial({ color: SKIN_PALETTE[seed % SKIN_PALETTE.length], roughness: 0.74 });
  const hoodie = new THREE.MeshStandardMaterial({ color: HOODIE_PALETTE[(seed >>> 3) % HOODIE_PALETTE.length], roughness: 0.86 });
  const beanie = new THREE.MeshStandardMaterial({ color: 0x181a1f, roughness: 0.90 });
  const mask = new THREE.MeshStandardMaterial({ color: 0x20242c, roughness: 0.88 });
  const jeans = new THREE.MeshStandardMaterial({ color: 0x2c3d55, roughness: 0.84 });
  const shoe = new THREE.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.82 });
  const cuffMat = new THREE.MeshStandardMaterial({ color: 0xd5dce6, roughness: 0.22, metalness: 0.88 });
  const mats = [skin, hoodie, beanie, mask, jeans, shoe, cuffMat];
  const geos: THREE.BufferGeometry[] = [];

  const s = HUMAN_HEIGHT / 0.142;
  const makeMesh = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh => {
    geos.push(geo);
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x * s, y * s, z * s);
    mesh.receiveShadow = true;
    return mesh;
  };

  // Root body pivot (lowered when seated)
  const pelvis = new THREE.Group();
  pelvis.position.set(0, 0.068 * s, 0);
  group.add(pelvis);
  pelvis.add(makeMesh(new THREE.BoxGeometry(0.028 * s, 0.014 * s, 0.017 * s), jeans, 0, -0.002, 0));

  // Torso (hoodie + kangaroo pocket)
  const torso = new THREE.Group();
  pelvis.add(torso);
  const torsoMesh = makeMesh(new THREE.CapsuleGeometry(0.0135 * s, 0.024 * s, 6, 12), hoodie, 0, 0.024, 0);
  torsoMesh.scale.set(1.25, 1.0, 0.80);
  torso.add(torsoMesh);
  torso.add(makeMesh(new THREE.BoxGeometry(0.022 * s, 0.012 * s, 0.004 * s), mask, 0, 0.012, 0.010));
  // Hood collar around neck
  torso.add(makeMesh(new THREE.BoxGeometry(0.026 * s, 0.010 * s, 0.022 * s), hoodie, 0, 0.046, -0.003));

  // Head + bandit beanie
  const head = new THREE.Group();
  head.position.set(0, 0.056 * s, 0);
  torso.add(head);
  head.add(makeMesh(new THREE.SphereGeometry(0.013 * s, 10, 8), skin, 0, 0.004, 0));
  // Knit beanie cap
  const beanieMesh = makeMesh(new THREE.SphereGeometry(0.0138 * s, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58), beanie, 0, 0.006, 0);
  head.add(beanieMesh);
  head.add(makeMesh(new THREE.CylinderGeometry(0.0136 * s, 0.014 * s, 0.005 * s, 10), beanie, 0, 0.007, 0));
  // Dark domino bandit mask band across eyes
  head.add(makeMesh(new THREE.BoxGeometry(0.018 * s, 0.005 * s, 0.006 * s), mask, 0, 0.005, 0.011));

  // Articulated Arms (left = -X, right = +X in character facing +Z local frame)
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.020 * s, 0.042 * s, 0);
  torso.add(leftArm);
  leftArm.add(makeMesh(new THREE.CapsuleGeometry(0.0048 * s, 0.026 * s, 5, 10), hoodie, 0, -0.016, 0));
  leftArm.add(makeMesh(new THREE.SphereGeometry(0.0048 * s, 6, 6), skin, 0, -0.036, 0));

  const rightArm = new THREE.Group();
  rightArm.position.set(0.020 * s, 0.042 * s, 0);
  torso.add(rightArm);
  rightArm.add(makeMesh(new THREE.CapsuleGeometry(0.0048 * s, 0.026 * s, 5, 10), hoodie, 0, -0.016, 0));
  rightArm.add(makeMesh(new THREE.SphereGeometry(0.0048 * s, 6, 6), skin, 0, -0.036, 0));

  // Silver Handcuffs (visible behind back when cuffed / walking / seated)
  const cuffs = new THREE.Group();
  cuffs.name = 'handcuffs';
  cuffs.position.set(0, 0.008 * s, -0.017 * s);
  for (const sx of [-1, 1]) {
    const ring = makeMesh(new THREE.TorusGeometry(0.0045 * s, 0.0014 * s, 6, 10), cuffMat, sx * 0.0065, 0, 0);
    cuffs.add(ring);
  }
  cuffs.add(makeMesh(new THREE.BoxGeometry(0.007 * s, 0.0022 * s, 0.0022 * s), cuffMat, 0, 0, 0));
  cuffs.visible = false;
  torso.add(cuffs);

  // Articulated Legs
  const makeLeg = (sx: number) => {
    const hip = new THREE.Group();
    hip.position.set(sx * 0.009 * s, 0, 0);
    pelvis.add(hip);
    hip.add(makeMesh(new THREE.CapsuleGeometry(0.0062 * s, 0.026 * s, 5, 10), jeans, 0, -0.016, 0));
    const knee = new THREE.Group();
    knee.position.set(0, -0.034 * s, 0);
    hip.add(knee);
    knee.add(makeMesh(new THREE.CapsuleGeometry(0.0056 * s, 0.022 * s, 5, 10), jeans, 0, -0.014, 0));
    knee.add(makeMesh(new THREE.BoxGeometry(0.011 * s, 0.009 * s, 0.017 * s), shoe, 0, -0.029, 0.003));
    return { hip, knee };
  };
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  const setPose = (pose: SuspectPose, time = 0) => {
    pelvis.position.set(0, 0.068 * s, 0);
    torso.rotation.set(0, 0, 0);
    head.rotation.set(0, 0, 0);
    leftArm.rotation.set(0, 0, 0);
    rightArm.rotation.set(0, 0, 0);
    leftLeg.hip.rotation.set(0, 0, 0);
    rightLeg.hip.rotation.set(0, 0, 0);
    leftLeg.knee.rotation.set(0, 0, 0);
    rightLeg.knee.rotation.set(0, 0, 0);
    cuffs.visible = false;

    if (pose === 'standing') {
      leftArm.rotation.z = -0.10;
      rightArm.rotation.z = 0.10;
      head.rotation.y = Math.sin(time * 2.2) * 0.25;
    } else if (pose === 'surrender') {
      // Both arms raised high overhead in surrender!
      const tremble = Math.sin(time * 9) * 0.06;
      leftArm.rotation.set(-0.25, 0, -Math.PI * 0.86 + tremble);
      rightArm.rotation.set(-0.25, 0, Math.PI * 0.86 - tremble);
      head.rotation.x = 0.10;
    } else if (pose === 'cuffed') {
      // Arms pulled behind back, silver handcuffs glinting on wrists
      leftArm.rotation.set(0.45, 0, 0.34);
      rightArm.rotation.set(0.45, 0, -0.34);
      torso.rotation.x = 0.08;
      head.rotation.x = 0.18;
      cuffs.visible = true;
    } else if (pose === 'walking') {
      // Cuffed behind back while walking to the cruiser
      leftArm.rotation.set(0.45, 0, 0.34);
      rightArm.rotation.set(0.45, 0, -0.34);
      torso.rotation.x = 0.10;
      head.rotation.x = 0.16;
      cuffs.visible = true;
      const stride = Math.sin(time * 9.5) * 0.45;
      leftLeg.hip.rotation.x = stride;
      rightLeg.hip.rotation.x = -stride;
      leftLeg.knee.rotation.x = Math.max(0, -stride) * 0.6;
      rightLeg.knee.rotation.x = Math.max(0, stride) * 0.6;
    } else if (pose === 'seated') {
      // Seated on the cruiser's rear vinyl bench, cuffed behind back
      pelvis.position.set(0, 0.012 * s, 0);
      torso.rotation.x = -0.10;
      head.rotation.x = 0.14;
      leftArm.rotation.set(0.40, 0, 0.32);
      rightArm.rotation.set(0.40, 0, -0.32);
      leftLeg.hip.rotation.x = -Math.PI * 0.46;
      rightLeg.hip.rotation.x = -Math.PI * 0.46;
      leftLeg.knee.rotation.x = Math.PI * 0.42;
      rightLeg.knee.rotation.x = Math.PI * 0.42;
      cuffs.visible = true;
    }
  };

  setPose('standing', 0);

  return {
    group,
    cuffs,
    setPose,
    dispose: () => {
      group.removeFromParent();
      geos.forEach(g => g.dispose());
      mats.forEach(m => m.dispose());
    },
  };
}

/** Fallback procedural loot bag while GLB loads (or in Node unit tests). */
function createFallbackLootBag(): { group: THREE.Group; dispose: () => void } {
  const group = new THREE.Group();
  group.name = 'loot-bag-fallback';
  const canvasMat = new THREE.MeshStandardMaterial({ color: 0xd6c7a1, roughness: 0.88 });
  const cashMat = new THREE.MeshStandardMaterial({ color: 0x2e7d32, roughness: 0.72 });
  const geos: THREE.BufferGeometry[] = [];
  const sackGeo = new THREE.SphereGeometry(0.022, 10, 8);
  sackGeo.scale(1.1, 0.9, 0.95);
  geos.push(sackGeo);
  const sack = new THREE.Mesh(sackGeo, canvasMat);
  sack.position.y = 0.020;
  group.add(sack);
  const billGeo = new THREE.BoxGeometry(0.014, 0.008, 0.007);
  geos.push(billGeo);
  const bill = new THREE.Mesh(billGeo, cashMat);
  bill.position.y = 0.044;
  group.add(bill);
  return {
    group,
    dispose: () => {
      group.removeFromParent();
      geos.forEach(g => g.dispose());
      canvasMat.dispose();
      cashMat.dispose();
    },
  };
}

/**
 * Coordinates two police officers, a robbery suspect, a loot bag, and the cruiser's
 * articulated rear passenger door through the full arrest sequence:
 * cab-exit -> approach -> confront-cuff -> escort-to-car -> load-suspect -> return-to-cab -> boarding.
 */
export class PoliceCrewSequence {
  readonly group = new THREE.Group();
  stage: PoliceCrewStage = 'cab-exit';
  readonly rearDoorSide: -1 | 1;
  rearDoorOpen = 0;
  suspectLoaded = false;
  lootSecured = false;

  private suspect: SuspectRig;
  private suspectTransferredToCar = false;
  private lootBag: { group: THREE.Group; dispose: () => void };
  private disposed = false;
  private recalling = false;
  private stageTime = 0;
  private totalTime = 0;
  private progress = 0;
  private cuffed = false;

  private readonly cos: number;
  private readonly sin: number;
  private readonly suspectPos: Pt;
  private readonly lootPos: Pt;
  private readonly rearDoorOutsidePos: Pt;
  private readonly rearDoorEscortPos: Pt;
  private readonly rearDoorCoverPos: Pt;
  private readonly cabPositions: Pt[];
  private readonly confrontPositions: Pt[];
  private readonly cuffBehindPos: Pt;
  private readonly prevPos: Pt[];

  constructor(
    private readonly vehicle: EmergencyCrewVehicle,
    assignments: WorkerAssignment[],
    parent: THREE.Group,
  ) {
    this.group.name = 'police-crew-seq-' + vehicle.incidentId;
    this.cos = Math.cos(vehicle.yaw);
    this.sin = Math.sin(vehicle.yaw);

    const local = (along: number, across: number, lift = ROAD_Y): Pt => ({
      x: vehicle.x + along * this.cos + across * this.sin,
      z: vehicle.z - along * this.sin + across * this.cos,
      lift,
    });

    const primary = assignments[0];
    const secondary = assignments[1] ?? primary;
    const incidentLift = primary.sidewalk ? WALK_Y : 0;

    // Place suspect at the robbery incident spot.
    this.suspectPos = { x: primary.x, z: primary.z, lift: incidentLift };

    // Determine which side of the cruiser faces the incident (-1 = left, +1 = right).
    const dxInc = this.suspectPos.x - vehicle.x;
    const dzInc = this.suspectPos.z - vehicle.z;
    const lateral = dxInc * this.sin + dzInc * this.cos;
    this.rearDoorSide = lateral >= 0 ? 1 : -1;

    // Direction from suspect toward the cruiser so officers approach from the road side.
    const toCarX = vehicle.x - this.suspectPos.x;
    const toCarZ = vehicle.z - this.suspectPos.z;
    const toCarLen = Math.hypot(toCarX, toCarZ) || 1;
    const nx = toCarX / toCarLen, nz = toCarZ / toCarLen;
    const px = -nz, pz = nx; // perpendicular

    this.lootPos = {
      x: this.suspectPos.x + px * 0.048 + nx * 0.025,
      z: this.suspectPos.z + pz * 0.048 + nz * 0.025,
      lift: incidentLift,
    };

    this.confrontPositions = [
      { x: this.suspectPos.x + nx * 0.095 - px * 0.035, z: this.suspectPos.z + nz * 0.095 - pz * 0.035, lift: incidentLift },
      { x: this.suspectPos.x + nx * 0.090 + px * 0.065, z: this.suspectPos.z + nz * 0.090 + pz * 0.065, lift: incidentLift },
    ];
    this.cuffBehindPos = {
      x: this.suspectPos.x - nx * 0.055,
      z: this.suspectPos.z - nz * 0.055,
      lift: incidentLift,
    };

    // Cruiser door positions in cell coordinates
    const doorOffsetZ = this.rearDoorSide * (vehicle.halfWidth + 0.082);
    this.rearDoorOutsidePos = local(POLICE_BACKSEAT_LOCAL.x, doorOffsetZ, ROAD_Y);
    this.rearDoorEscortPos = local(-0.132, this.rearDoorSide * (vehicle.halfWidth + 0.115), ROAD_Y);
    this.rearDoorCoverPos = local(-0.015, this.rearDoorSide * (vehicle.halfWidth + 0.125), ROAD_Y);

    this.cabPositions = [
      { x: primary.startX, z: primary.startZ, lift: ROAD_Y },
      { x: secondary.startX, z: secondary.startZ, lift: ROAD_Y },
    ];
    this.prevPos = this.cabPositions.map(p => ({ ...p }));

    // Build suspect & loot bag
    this.suspect = createRobberySuspect(hashString(vehicle.incidentId));
    this.placeAt(this.suspect.group, this.suspectPos, headingBetween(this.suspectPos, { x: vehicle.x, z: vehicle.z, lift: ROAD_Y }, 0));
    this.group.add(this.suspect.group);

    this.lootBag = cachedLootModel
      ? { group: createLootBag(cachedLootModel), dispose: () => this.lootBag.group.removeFromParent() }
      : createFallbackLootBag();
    this.placeAt(this.lootBag.group, this.lootPos, 0.4);
    this.group.add(this.lootBag.group);

    if (!cachedLootModel && typeof window !== 'undefined') {
      void loadLootBag().then(model => {
        cachedLootModel = model;
        if (this.disposed) return;
        const pos = this.lootBag.group.position.clone();
        const rot = this.lootBag.group.rotation.clone();
        const vis = this.lootBag.group.visible;
        this.lootBag.dispose();
        const upgraded = createLootBag(model);
        upgraded.position.copy(pos);
        upgraded.rotation.copy(rot);
        upgraded.visible = vis;
        this.group.add(upgraded);
        this.lootBag = { group: upgraded, dispose: () => upgraded.removeFromParent() };
      }).catch(() => {});
    }

    parent.add(this.group);
  }

  private placeAt(obj: THREE.Object3D, pt: Pt, yaw: number, extraY = 0): void {
    obj.position.set(pt.x * CELL_SIZE, groundAt(pt.x, pt.z) + pt.lift + extraY, pt.z * CELL_SIZE);
    obj.rotation.set(0, yaw, 0);
  }

  private setRearDoor(amount: number): void {
    this.rearDoorOpen = Math.max(0, Math.min(1, amount));
    posePoliceRearDoor(this.vehicle.mesh, this.rearDoorSide, this.rearDoorOpen);
  }

  isWorking(): boolean {
    return this.stage === 'confront-cuff';
  }

  recall(): void {
    if (this.recalling) return;
    this.recalling = true;
    if (this.stage === 'confront-cuff') {
      this.cuffed = true;
      this.lootSecured = true;
      this.stage = 'escort-to-car';
      this.stageTime = 0;
      this.progress = 0;
    }
  }

  private transferSuspectToBackseat(): void {
    if (this.suspectTransferredToCar) return;
    this.suspectTransferredToCar = true;
    this.suspectLoaded = true;

    // Dispose any previous prisoner riding in this cruiser
    const prevDispose = this.vehicle.mesh.userData.disposePrisoner as (() => void) | undefined;
    prevDispose?.();

    // Attach seated cuffed suspect inside the cruiser's hollow rear prisoner compartment!
    this.suspect.setPose('seated', this.totalTime);
    this.suspect.group.removeFromParent();
    this.suspect.group.position.set(POLICE_BACKSEAT_LOCAL.x, POLICE_BACKSEAT_LOCAL.y, POLICE_BACKSEAT_LOCAL.z);
    // In cruiser local space (+X forward), character faces +Z by default, so +Math.PI/2 faces +X forward!
    this.suspect.group.rotation.set(0, Math.PI / 2, 0);
    this.vehicle.mesh.add(this.suspect.group);

    const rig = this.suspect;
    this.vehicle.mesh.userData.disposePrisoner = () => rig.dispose();
  }

  update(dt: number, allDisembarked: boolean, _anyDisembarking: boolean, workerCount: number): PoliceWorkerPose[] | null {
    if (this.disposed) return null;
    this.totalTime += dt;
    this.stageTime += dt;

    if (this.stage === 'cab-exit') {
      this.suspect.setPose('standing', this.totalTime);
      if (allDisembarked) {
        this.stage = 'approach';
        this.stageTime = 0;
        this.progress = 0;
      }
      return null;
    }

    const emit = (
      p0: Pt,
      p1: Pt,
      y0: number,
      y1: number,
      phase0: PoliceWorkerPose['phase'],
      phase1: PoliceWorkerPose['phase'],
    ): PoliceWorkerPose[] => {
      const d0 = distPt(this.prevPos[0], p0);
      const d1 = distPt(this.prevPos[1], p1);
      this.prevPos[0] = { ...p0 };
      this.prevPos[1] = { ...p1 };
      const all: PoliceWorkerPose[] = [
        { x: p0.x, z: p0.z, yaw: y0, phase: phase0, distanceDelta: d0, lift: p0.lift },
        { x: p1.x, z: p1.z, yaw: y1, phase: phase1, distanceDelta: d1, lift: p1.lift },
      ];
      return all.slice(0, Math.max(1, workerCount));
    };

    if (this.stage === 'approach') {
      const dMax = Math.max(
        0.05,
        distPt(this.cabPositions[0], this.confrontPositions[0]),
        distPt(this.cabPositions[1], this.confrontPositions[1]),
      );
      this.progress = Math.min(1, this.progress + (dt * WALK_SPEED) / dMax);
      const p0 = lerpPt(this.cabPositions[0], this.confrontPositions[0], this.progress);
      const p1 = lerpPt(this.cabPositions[1], this.confrontPositions[1], this.progress);
      const y0 = headingBetween(p0, this.suspectPos, 0);
      const y1 = headingBetween(p1, this.suspectPos, 0);

      // Suspect raises hands in surrender as cops close in!
      this.suspect.setPose(this.progress > 0.55 ? 'surrender' : 'standing', this.totalTime);
      this.placeAt(this.suspect.group, this.suspectPos, headingBetween(this.suspectPos, p0, 0));

      if (this.progress >= 1) {
        this.stage = 'confront-cuff';
        this.stageTime = 0;
        this.progress = 0;
      }
      return emit(p0, p1, y0, y1, 'approaching', 'approaching');
    }

    if (this.stage === 'confront-cuff') {
      if (this.stageTime < SURRENDER_SECONDS) {
        // Suspect holds hands high in surrender while officers confront
        this.suspect.setPose('surrender', this.totalTime);
        const p0 = this.confrontPositions[0];
        const p1 = this.confrontPositions[1];
        this.placeAt(this.suspect.group, this.suspectPos, headingBetween(this.suspectPos, p0, 0));
        return emit(p0, p1, headingBetween(p0, this.suspectPos, 0), headingBetween(p1, this.suspectPos, 0), 'working', 'working');
      }

      // Officer 0 steps behind suspect to apply handcuffs; Officer 1 picks up loot bag
      const cuffT = Math.min(1, (this.stageTime - SURRENDER_SECONDS) / CUFF_SECONDS);
      const p0 = lerpPt(this.confrontPositions[0], this.cuffBehindPos, cuffT);
      const p1 = lerpPt(this.confrontPositions[1], this.lootPos, Math.min(1, cuffT * 1.1));
      if (cuffT >= 0.65) {
        this.cuffed = true;
        this.lootSecured = true;
      }
      this.suspect.setPose(this.cuffed ? 'cuffed' : 'surrender', this.totalTime);
      this.placeAt(this.suspect.group, this.suspectPos, headingBetween(this.suspectPos, this.confrontPositions[0], 0));
      if (this.lootSecured) {
        this.placeAt(this.lootBag.group, p1, headingBetween(p1, this.suspectPos, 0), 0.048);
      }

      if (this.recalling && cuffT >= 1) {
        this.stage = 'escort-to-car';
        this.stageTime = 0;
        this.progress = 0;
      }
      return emit(
        p0,
        p1,
        headingBetween(p0, this.suspectPos, 0),
        headingBetween(p1, this.suspectPos, 0),
        cuffT < 1 ? 'approaching' : 'working',
        'working',
      );
    }

    if (this.stage === 'escort-to-car') {
      const escortDist = Math.max(0.05, distPt(this.suspectPos, this.rearDoorOutsidePos));
      this.progress = Math.min(1, this.progress + (dt * ESCORT_SPEED) / escortDist);
      const suspectPt = lerpPt(this.suspectPos, this.rearDoorOutsidePos, this.progress);
      const p0 = lerpPt(this.cuffBehindPos, this.rearDoorEscortPos, this.progress);
      const p1 = lerpPt(this.lootPos, this.rearDoorCoverPos, this.progress);

      const escortYaw = headingBetween(this.suspectPos, this.rearDoorOutsidePos, 0);
      this.suspect.setPose('walking', this.totalTime);
      this.placeAt(this.suspect.group, suspectPt, escortYaw);

      // Second officer carries the loot bag back to the cruiser
      this.lootSecured = true;
      this.placeAt(this.lootBag.group, p1, escortYaw, 0.048);

      // Swing the cruiser's rear passenger door smoothly open as they arrive!
      if (this.progress > 0.55) {
        const doorT = (this.progress - 0.55) / 0.45;
        this.setRearDoor(doorT);
      }

      if (this.progress >= 1) {
        this.setRearDoor(1);
        this.stage = 'load-suspect';
        this.stageTime = 0;
        this.progress = 0;
      }
      return emit(p0, p1, headingBetween(p0, suspectPt, escortYaw), headingBetween(p1, suspectPt, escortYaw), 'leaving', 'leaving');
    }

    if (this.stage === 'load-suspect') {
      const t = Math.min(1, this.stageTime / LOAD_SECONDS);
      const p0 = this.rearDoorEscortPos;
      const p1 = this.rearDoorCoverPos;

      if (t < 0.62) {
        // Suspect ducks and climbs into the backseat
        const climbT = t / 0.62;
        const backseatWorld = {
          x: this.vehicle.x + POLICE_BACKSEAT_LOCAL.x * this.cos + POLICE_BACKSEAT_LOCAL.z * this.sin,
          z: this.vehicle.z - POLICE_BACKSEAT_LOCAL.x * this.sin + POLICE_BACKSEAT_LOCAL.z * this.cos,
          lift: ROAD_Y,
        };
        const cur = lerpPt(this.rearDoorOutsidePos, backseatWorld, climbT);
        this.suspect.setPose(climbT > 0.55 ? 'seated' : 'cuffed', this.totalTime);
        this.placeAt(this.suspect.group, cur, headingBetween(this.rearDoorOutsidePos, backseatWorld, 0), climbT * 0.035);
        this.setRearDoor(1);
        // Stow loot bag into cruiser as suspect loads
        if (climbT > 0.5) this.lootBag.group.visible = false;
      } else {
        // Suspect is now seated in the cruiser's rear prisoner bench; shut the rear door!
        this.transferSuspectToBackseat();
        this.lootBag.group.visible = false;
        const closeT = (t - 0.62) / 0.38;
        this.setRearDoor(1 - closeT);
      }

      if (t >= 1) {
        this.transferSuspectToBackseat();
        this.setRearDoor(0);
        this.stage = 'return-to-cab';
        this.stageTime = 0;
        this.progress = 0;
      }
      const carCenter = { x: this.vehicle.x, z: this.vehicle.z, lift: ROAD_Y };
      return emit(p0, p1, headingBetween(p0, carCenter, 0), headingBetween(p1, carCenter, 0), 'working', 'working');
    }

    if (this.stage === 'return-to-cab') {
      const dMax = Math.max(
        0.05,
        distPt(this.rearDoorEscortPos, this.cabPositions[0]),
        distPt(this.rearDoorCoverPos, this.cabPositions[1]),
      );
      this.progress = Math.min(1, this.progress + (dt * WALK_SPEED) / dMax);
      const p0 = lerpPt(this.rearDoorEscortPos, this.cabPositions[0], this.progress);
      const p1 = lerpPt(this.rearDoorCoverPos, this.cabPositions[1], this.progress);
      const y0 = headingBetween(p0, this.cabPositions[0], this.vehicle.yaw);
      const y1 = headingBetween(p1, this.cabPositions[1], this.vehicle.yaw);

      if (this.progress >= 1) {
        this.stage = 'boarding';
        this.stageTime = 0;
      }
      return emit(p0, p1, y0, y1, 'leaving', 'leaving');
    }

    // stage === 'boarding': hand control back to WorkerFigures for front-door cab boarding
    return null;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.setRearDoor(0);
    this.lootBag.dispose();
    if (!this.suspectTransferredToCar) {
      this.suspect.dispose();
    }
    this.group.removeFromParent();
  }
}
