import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { groundAt } from '../ground.js';
import { ROAD_Y, WALK_Y } from '../RoadSurface.js';
import type { EmergencyCrewVehicle, GarbageCrewMode } from './EmergencyCrewControl.js';
import type { WorkerAssignment } from './WorkerAssignments.js';
import type { WorkerPhase } from './WorkerMotion.js';
import {
  createTrashCart,
  createVacuumWand,
  loadTrashCart,
  loadVacuumWand,
  poseGarbageHopper,
  poseTrashCartLid,
  setTrashCartBagsVisible,
} from '../GarbageTruck.js';

export type GarbageCrewStage =
  | 'disembark'
  // Trash collection stages
  | 'walk-to-curb'
  | 'wheel-to-hopper'
  | 'dump-and-compact'
  | 'return-cart'
  // Sewage vacuum stages
  | 'grab-hose'
  | 'walk-to-sewage'
  | 'sucking-sewage'
  | 'reel-hose'
  // Shared exit stages
  | 'return-to-cab'
  | 'boarding';

export interface GarbageWorkerPose {
  x: number;
  z: number;
  yaw: number;
  lift: number;
  phase: WorkerPhase;
  distanceDelta: number;
}

interface Pt { x: number; z: number; lift: number }

const WALK_SPEED = 0.25; // cells/s
const PUSH_SPEED = 0.20; // cells/s
const HOSE_SEGMENTS = 18;
const HOSE_RADIAL = 6;
const HOSE_BASE_RADIUS = 0.0085;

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

/** Build a tied black garbage bag prop for the second sanitation worker to carry and toss. */
function createCarryBag(): { group: THREE.Group; dispose: () => void } {
  const group = new THREE.Group();
  group.name = 'sanitation-carry-bag';
  const bagMat = new THREE.MeshStandardMaterial({ color: 0x1a1e22, roughness: 0.65 });
  const tieMat = new THREE.MeshStandardMaterial({ color: 0xfbc02d, roughness: 0.45 });
  const bodyGeo = new THREE.DodecahedronGeometry(0.022, 1);
  const knotGeo = new THREE.CylinderGeometry(0.004, 0.007, 0.009, 6);
  const tieGeo = new THREE.CylinderGeometry(0.0055, 0.0055, 0.003, 6);
  const body = new THREE.Mesh(bodyGeo, bagMat);
  body.scale.set(1.0, 0.92, 0.92);
  const knot = new THREE.Mesh(knotGeo, bagMat);
  knot.position.y = 0.021;
  const tie = new THREE.Mesh(tieGeo, tieMat);
  tie.position.y = 0.017;
  group.add(body, knot, tie);
  return {
    group,
    dispose: () => {
      group.removeFromParent();
      bodyGeo.dispose(); knotGeo.dispose(); tieGeo.dispose();
      bagMat.dispose(); tieMat.dispose();
    },
  };
}

/** Build a glistening sewage overflow puddle with animated rising sludge bubbles & suction droplets. */
function createSewagePuddle(): {
  group: THREE.Group;
  puddle: THREE.Mesh;
  bubbles: THREE.Mesh[];
  droplets: THREE.Mesh[];
  dispose: () => void;
} {
  const group = new THREE.Group();
  group.name = 'sewage-suction-puddle';

  const puddleGeo = new THREE.CircleGeometry(0.115, 22);
  puddleGeo.rotateX(-Math.PI / 2);
  const puddleMat = new THREE.MeshStandardMaterial({
    color: 0x4b6327,
    emissive: 0x263810,
    emissiveIntensity: 0.35,
    roughness: 0.18,
    metalness: 0.12,
    transparent: true,
    opacity: 0.88,
  });
  const puddle = new THREE.Mesh(puddleGeo, puddleMat);
  puddle.position.y = 0.004;
  group.add(puddle);

  const ringGeo = new THREE.RingGeometry(0.08, 0.125, 20);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshStandardMaterial({
    color: 0x3b4d1d,
    roughness: 0.35,
    transparent: true,
    opacity: 0.55,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.y = 0.003;
  puddle.add(ring);

  const bubbleGeo = new THREE.SphereGeometry(0.010, 8, 6);
  const bubbleMat = new THREE.MeshStandardMaterial({
    color: 0x8bc34a,
    emissive: 0x558b2f,
    emissiveIntensity: 0.45,
    roughness: 0.2,
    transparent: true,
    opacity: 0.82,
  });
  const bubbles: THREE.Mesh[] = [];
  for (let i = 0; i < 6; i++) {
    const b = new THREE.Mesh(bubbleGeo, bubbleMat);
    const a = (i / 6) * Math.PI * 2;
    const r = 0.025 + (i % 3) * 0.024;
    b.position.set(Math.cos(a) * r, 0.008, Math.sin(a) * r);
    puddle.add(b);
    bubbles.push(b);
  }

  const dropletGeo = new THREE.SphereGeometry(0.0065, 6, 5);
  const dropletMat = new THREE.MeshStandardMaterial({
    color: 0x689f38,
    emissive: 0x33691e,
    emissiveIntensity: 0.4,
    roughness: 0.25,
    transparent: true,
    opacity: 0.85,
  });
  const droplets: THREE.Mesh[] = [];
  for (let i = 0; i < 5; i++) {
    const d = new THREE.Mesh(dropletGeo, dropletMat);
    d.visible = false;
    group.add(d);
    droplets.push(d);
  }

  return {
    group,
    puddle,
    bubbles,
    droplets,
    dispose: () => {
      group.removeFromParent();
      puddleGeo.dispose(); puddleMat.dispose();
      ringGeo.dispose(); ringMat.dispose();
      bubbleGeo.dispose(); bubbleMat.dispose();
      dropletGeo.dispose(); dropletMat.dispose();
    },
  };
}

/** Dynamic flexible ribbed suction hose connecting the truck's vacuum port to the worker's vacuum wand. */
class FlexibleSuctionHose {
  readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly curvePoints: THREE.Vector3[] = [
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
  ];
  private readonly curve = new THREE.CatmullRomCurve3(this.curvePoints);
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpTan = new THREE.Vector3();
  private readonly tmpNorm = new THREE.Vector3();
  private readonly tmpBinorm = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor() {
    const vertCount = (HOSE_SEGMENTS + 1) * (HOSE_RADIAL + 1);
    const positions = new Float32Array(vertCount * 3);
    const normals = new Float32Array(vertCount * 3);
    const indices: number[] = [];
    for (let i = 0; i < HOSE_SEGMENTS; i++) {
      for (let j = 0; j < HOSE_RADIAL; j++) {
        const a = i * (HOSE_RADIAL + 1) + j;
        const b = (i + 1) * (HOSE_RADIAL + 1) + j;
        const c = (i + 1) * (HOSE_RADIAL + 1) + (j + 1);
        const d = i * (HOSE_RADIAL + 1) + (j + 1);
        indices.push(a, b, d, b, c, d);
      }
    }
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    this.geometry.setIndex(indices);
    this.material = new THREE.MeshStandardMaterial({
      color: 0x20272c,
      roughness: 0.72,
      metalness: 0.14,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'sewage-suction-hose';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  update(start: THREE.Vector3, end: THREE.Vector3, groundY: number, pulsePhase: number, pulsing: boolean): void {
    this.mesh.visible = true;
    const dist = start.distanceTo(end);
    const sag = Math.min(0.08, dist * 0.28);
    this.curvePoints[0].copy(start);
    this.curvePoints[1].lerpVectors(start, end, 0.33);
    this.curvePoints[1].y = Math.max(groundY + 0.012, this.curvePoints[1].y - sag);
    this.curvePoints[2].lerpVectors(start, end, 0.68);
    this.curvePoints[2].y = Math.max(groundY + 0.012, this.curvePoints[2].y - sag * 0.85);
    this.curvePoints[3].copy(end);

    const posAttr = this.geometry.getAttribute('position') as THREE.BufferAttribute;
    const normAttr = this.geometry.getAttribute('normal') as THREE.BufferAttribute;
    let vi = 0;
    for (let i = 0; i <= HOSE_SEGMENTS; i++) {
      const u = i / HOSE_SEGMENTS;
      this.curve.getPoint(u, this.tmpPos);
      this.curve.getTangent(u, this.tmpTan).normalize();
      this.tmpNorm.crossVectors(this.tmpTan, this.up);
      if (this.tmpNorm.lengthSq() < 1e-5) this.tmpNorm.set(1, 0, 0);
      else this.tmpNorm.normalize();
      this.tmpBinorm.crossVectors(this.tmpTan, this.tmpNorm).normalize();

      // Ribbed profile + traveling suction pulse from nozzle (u=1) toward truck port (u=0)
      const rib = 1 + 0.08 * Math.sin(u * Math.PI * 22);
      const pulse = pulsing ? 1 + 0.24 * Math.max(0, Math.sin((1 - u) * Math.PI * 4 - pulsePhase * 8)) : 1;
      const r = HOSE_BASE_RADIUS * rib * pulse;
      for (let j = 0; j <= HOSE_RADIAL; j++) {
        const theta = (j / HOSE_RADIAL) * Math.PI * 2;
        const ct = Math.cos(theta), st = Math.sin(theta);
        const nx = this.tmpNorm.x * ct + this.tmpBinorm.x * st;
        const ny = this.tmpNorm.y * ct + this.tmpBinorm.y * st;
        const nz = this.tmpNorm.z * ct + this.tmpBinorm.z * st;
        posAttr.setXYZ(vi, this.tmpPos.x + nx * r, this.tmpPos.y + ny * r, this.tmpPos.z + nz * r);
        normAttr.setXYZ(vi, nx, ny, nz);
        vi++;
      }
    }
    posAttr.needsUpdate = true;
    normAttr.needsUpdate = true;
    this.geometry.computeBoundingSphere();
  }

  hide(): void {
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}

/**
 * Choreographs sanitation workers for both:
 * - 'trash' mode: wheeling curbside trash cart & bags to the rear hopper, tipping & cycling the compactor blade.
 * - 'sewage' mode: unreeling a flexible vacuum suction hose & wand from the truck to vacuum up a sewage overflow puddle.
 */
export class GarbageCrewSequence {
  readonly mode: GarbageCrewMode;
  stage: GarbageCrewStage = 'disembark';
  private stageTime = 0;
  private pathDist = 0;
  private recallRequested = false;
  private disposed = false;
  private workElapsed = 0;

  private readonly cos: number;
  private readonly sin: number;
  private readonly side: -1 | 1;

  // Key positions in cells
  private readonly cabExitPos: Pt;
  private readonly curbPos: Pt;
  private readonly hopperPos: Pt;
  private readonly portStandPos: Pt;
  private readonly valveStandPos: Pt;
  private readonly sewagePos: Pt;

  // Paths
  private readonly cabToCurbPath: Pt[];
  private readonly curbToHopperPath: Pt[];
  private readonly cabToPortPath: Pt[];
  private readonly portToSewagePath: Pt[];
  private readonly portToCabPath: Pt[];

  // Props (mode-specific)
  private readonly propGroup = new THREE.Group();
  private trashCart?: { group: THREE.Group; dispose: () => void };
  private carryBag?: { group: THREE.Group; dispose: () => void };
  private vacuumWand?: { group: THREE.Group; dispose: () => void };
  private suctionHose?: FlexibleSuctionHose;
  private sewagePuddle?: ReturnType<typeof createSewagePuddle>;

  // Live world positions for hose endpoints
  private readonly portWorld = new THREE.Vector3();
  private readonly wandCouplingWorld = new THREE.Vector3();

  constructor(
    private readonly vehicle: EmergencyCrewVehicle,
    assignments: WorkerAssignment[],
    parent: THREE.Group,
  ) {
    this.mode = vehicle.garbageMode ?? 'trash';
    this.cos = Math.cos(vehicle.yaw);
    this.sin = Math.sin(vehicle.yaw);
    this.side = assignments[0]?.vehicle?.side ?? 1;

    this.propGroup.name = 'garbage-crew-props-' + this.mode;
    parent.add(this.propGroup);

    const primary = assignments[0];
    const workLift = primary?.sidewalk ? WALK_Y : 0;

    // Cab exit point beside front cab door
    this.cabExitPos = primary
      ? { x: primary.startX, z: primary.startZ, lift: ROAD_Y }
      : this.localToCell(vehicle.halfLength * 0.60, this.side * (vehicle.halfWidth + 0.055), ROAD_Y);

    // Curb/work point (near building frontage or sidewalk beside truck)
    const fallbackCurb = this.localToCell(-0.08, this.side * (vehicle.halfWidth + 0.24), workLift);
    const targetX = primary ? primary.x : fallbackCurb.x;
    const targetZ = primary ? primary.z : fallbackCurb.z;
    this.curbPos = { x: targetX, z: targetZ, lift: workLift };
    this.sewagePos = { x: targetX, z: targetZ, lift: workLift };

    // Rear hopper loading stance (just behind the open rear trough)
    this.hopperPos = this.localToCell(-vehicle.halfLength - 0.12, 0, ROAD_Y);
    const rearCorner = this.localToCell(-vehicle.halfLength - 0.06, this.side * (vehicle.halfWidth + 0.09), ROAD_Y);
    const midSide = this.localToCell(0.01, this.side * (vehicle.halfWidth + 0.09), ROAD_Y);

    // Vacuum port stance (beside the truck's side suction manifold at x = +0.016)
    this.portStandPos = this.localToCell(0.02, this.side * (vehicle.halfWidth + 0.085), ROAD_Y);
    this.valveStandPos = this.localToCell(-0.08, this.side * (vehicle.halfWidth + 0.085), ROAD_Y);

    // Build clean body-clearing paths
    this.cabToCurbPath = [this.cabExitPos, midSide, this.curbPos];
    this.curbToHopperPath = [this.curbPos, rearCorner, this.hopperPos];
    this.cabToPortPath = [this.cabExitPos, this.portStandPos];
    this.portToSewagePath = [this.portStandPos, this.sewagePos];
    this.portToCabPath = [this.portStandPos, this.cabExitPos];

    // Initialize mode-specific props
    if (this.mode === 'trash') {
      this.trashCart = createTrashCart();
      this.propGroup.add(this.trashCart.group);
      this.placeCart(this.curbPos.x, this.curbPos.z, this.curbPos.lift, this.vehicle.yaw + Math.PI, 0, 0);

      this.carryBag = createCarryBag();
      this.propGroup.add(this.carryBag.group);
      this.placeBagAt(this.curbPos.x + this.cos * 0.06, this.curbPos.z - this.sin * 0.06, this.curbPos.lift, 0.02);

      if (typeof window !== 'undefined') {
        void loadTrashCart().then(template => {
          if (this.disposed || !this.trashCart) return;
          const prevPos = this.trashCart.group.position.clone();
          const prevRot = this.trashCart.group.rotation.clone();
          const bagsVis = this.trashCart.group.getObjectByName('cart-bags')?.visible ?? true;
          this.trashCart.dispose();
          this.trashCart = createTrashCart(template);
          this.trashCart.group.position.copy(prevPos);
          this.trashCart.group.rotation.copy(prevRot);
          setTrashCartBagsVisible(this.trashCart.group, bagsVis);
          this.propGroup.add(this.trashCart.group);
        }).catch(() => { /* keep procedural fallback */ });
      }
    } else {
      this.vacuumWand = createVacuumWand();
      this.vacuumWand.group.visible = false;
      this.propGroup.add(this.vacuumWand.group);

      this.suctionHose = new FlexibleSuctionHose();
      this.propGroup.add(this.suctionHose.mesh);

      this.sewagePuddle = createSewagePuddle();
      const px = this.sewagePos.x * CELL_SIZE;
      const pz = this.sewagePos.z * CELL_SIZE;
      const py = groundAt(this.sewagePos.x, this.sewagePos.z) + this.sewagePos.lift;
      this.sewagePuddle.group.position.set(px, py, pz);
      this.propGroup.add(this.sewagePuddle.group);

      if (typeof window !== 'undefined') {
        void loadVacuumWand().then(template => {
          if (this.disposed || !this.vacuumWand) return;
          const wasVisible = this.vacuumWand.group.visible;
          const prevPos = this.vacuumWand.group.position.clone();
          const prevRot = this.vacuumWand.group.rotation.clone();
          this.vacuumWand.dispose();
          this.vacuumWand = createVacuumWand(template);
          this.vacuumWand.group.visible = wasVisible;
          this.vacuumWand.group.position.copy(prevPos);
          this.vacuumWand.group.rotation.copy(prevRot);
          this.propGroup.add(this.vacuumWand.group);
        }).catch(() => { /* keep procedural fallback */ });
      }
    }
  }

  private localToCell(along: number, across: number, lift: number): Pt {
    return {
      x: this.vehicle.x + along * this.cos + across * this.sin,
      z: this.vehicle.z - along * this.sin + across * this.cos,
      lift,
    };
  }

  private updateTruckPortWorld(): void {
    const portCell = this.localToCell(0.016 / CELL_SIZE, (this.side * 0.149) / CELL_SIZE, ROAD_Y);
    this.portWorld.set(
      portCell.x * CELL_SIZE,
      groundAt(portCell.x, portCell.z) + ROAD_Y + 0.100,
      portCell.z * CELL_SIZE,
    );
  }

  private placeCart(x: number, z: number, lift: number, yaw: number, tiltZ: number, extraY: number): void {
    if (!this.trashCart) return;
    this.trashCart.group.position.set(x * CELL_SIZE, groundAt(x, z) + lift + extraY, z * CELL_SIZE);
    this.trashCart.group.rotation.set(0, yaw, tiltZ);
  }

  private placeBagAt(x: number, z: number, lift: number, extraY: number): void {
    if (!this.carryBag) return;
    this.carryBag.group.position.set(x * CELL_SIZE, groundAt(x, z) + lift + extraY, z * CELL_SIZE);
  }

  isWorking(): boolean {
    return this.stage === 'dump-and-compact' || this.stage === 'sucking-sewage';
  }

  recall(): void {
    this.recallRequested = true;
  }

  update(dt: number, allDisembarked: boolean, anyDisembarking: boolean, workerCount: number): GarbageWorkerPose[] | null {
    if (this.stage === 'boarding') return null;

    if (this.stage === 'disembark') {
      if (this.mode === 'trash' && (anyDisembarking || allDisembarked)) {
        this.stageTime += dt;
        poseGarbageHopper(this.vehicle.mesh, smoothstep(this.stageTime / 0.8), 0);
      }
      if (allDisembarked) {
        this.stage = this.mode === 'trash' ? 'walk-to-curb' : 'grab-hose';
        this.stageTime = 0;
        this.pathDist = 0;
      }
      return null;
    }

    if (this.mode === 'trash') {
      return this.updateTrash(dt, workerCount);
    }
    return this.updateSewage(dt, workerCount);
  }

  private updateTrash(dt: number, workerCount: number): GarbageWorkerPose[] | null {
    this.stageTime += dt;

    if (this.stage === 'walk-to-curb') {
      poseGarbageHopper(this.vehicle.mesh, 1, 0);
      const len = pathLength(this.cabToCurbPath);
      const delta = WALK_SPEED * dt;
      this.pathDist = Math.min(len, this.pathDist + delta);
      const s = samplePath(this.cabToCurbPath, this.pathDist);
      const yaw = Math.atan2(s.dx, s.dz);
      if (this.pathDist >= len - 1e-4) {
        this.stage = 'wheel-to-hopper';
        this.stageTime = 0;
        this.pathDist = 0;
      }
      return this.pairPoses(s.x, s.z, s.lift, yaw, 'approaching', delta, workerCount);
    }

    if (this.stage === 'wheel-to-hopper') {
      poseGarbageHopper(this.vehicle.mesh, 1, 0);
      const len = pathLength(this.curbToHopperPath);
      const delta = PUSH_SPEED * dt;
      this.pathDist = Math.min(len, this.pathDist + delta);
      const s = samplePath(this.curbToHopperPath, this.pathDist);
      const walkYaw = Math.atan2(s.dx, s.dz);
      const cartYaw = Math.atan2(-s.dz, s.dx);
      const dirLen = Math.hypot(s.dx, s.dz) || 1;
      const ux = s.dx / dirLen, uz = s.dz / dirLen;

      // Worker 0 pushes the wheeled trash cart slightly ahead of them
      const cartX = s.x + ux * 0.065;
      const cartZ = s.z + uz * 0.065;
      this.placeCart(cartX, cartZ, s.lift, cartYaw, -0.14, 0);
      poseTrashCartLid(this.trashCart!.group, 0.1);

      // Worker 1 carries the loose trash bag beside Worker 0
      const w1x = s.x - uz * 0.075;
      const w1z = s.z + ux * 0.075;
      if (this.carryBag) {
        this.carryBag.group.visible = true;
        this.placeBagAt(w1x + ux * 0.035, w1z + uz * 0.035, s.lift, 0.065 + Math.abs(Math.sin(this.stageTime * 7)) * 0.008);
      }

      if (this.pathDist >= len - 1e-4) {
        this.stage = 'dump-and-compact';
        this.stageTime = 0;
        this.workElapsed = 0;
      }
      const poses: GarbageWorkerPose[] = [
        { x: s.x, z: s.z, yaw: walkYaw, lift: s.lift, phase: 'approaching', distanceDelta: delta },
      ];
      if (workerCount > 1) {
        poses.push({ x: w1x, z: w1z, yaw: walkYaw, lift: s.lift, phase: 'approaching', distanceDelta: delta });
      }
      return poses;
    }

    if (this.stage === 'dump-and-compact') {
      this.workElapsed += dt;
      // Phase 1 (0..0.9s): Tip cart onto rear hopper lip, flip lid open, dump bags in
      const tipUp = smoothstep(this.workElapsed / 0.65);
      const tipBack = this.workElapsed > 1.35 ? smoothstep((this.workElapsed - 1.35) / 0.55) : 0;
      const tip = Math.max(0, tipUp - tipBack);

      // Cart sits right against rear hopper lip
      const lip = this.localToCell(-this.vehicle.halfLength - 0.02, -0.02, ROAD_Y);
      const cartYaw = this.vehicle.yaw;
      this.placeCart(lip.x, lip.z, ROAD_Y, cartYaw, -tip * 1.15, tip * 0.055);
      if (this.trashCart) {
        poseTrashCartLid(this.trashCart.group, tip);
        if (this.workElapsed > 0.65) setTrashCartBagsVisible(this.trashCart.group, false);
      }

      // Worker 1 tosses loose bag into hopper at t = 0.30..0.85s
      if (this.carryBag) {
        if (this.workElapsed < 0.85) {
          const toss = smoothstep((this.workElapsed - 0.30) / 0.55);
          const bagStart = this.localToCell(-this.vehicle.halfLength - 0.10, 0.07, ROAD_Y);
          const bagEnd = this.localToCell(-this.vehicle.halfLength + 0.04, 0.02, ROAD_Y);
          const bx = lerp(bagStart.x, bagEnd.x, toss);
          const bz = lerp(bagStart.z, bagEnd.z, toss);
          const arcY = 0.07 + Math.sin(toss * Math.PI) * 0.085;
          this.carryBag.group.visible = true;
          this.placeBagAt(bx, bz, ROAD_Y, arcY);
        } else {
          this.carryBag.group.visible = false;
        }
      }

      // Compactor blade cycles continuously after bags enter hopper (t > 0.7s)
      const cycleT = Math.max(0, this.workElapsed - 0.70);
      const bladeCycle = cycleT > 0 ? 0.5 - 0.5 * Math.cos(cycleT * Math.PI * 1.4) : 0;
      poseGarbageHopper(this.vehicle.mesh, 1, bladeCycle);

      if (this.recallRequested && this.workElapsed >= 1.6) {
        this.stage = 'return-cart';
        this.stageTime = 0;
        this.pathDist = 0;
        if (this.trashCart) poseTrashCartLid(this.trashCart.group, 0);
      }

      const faceTruckYaw = Math.atan2(this.cos, -this.sin);
      const w0 = this.localToCell(-this.vehicle.halfLength - 0.13, -0.045, ROAD_Y);
      const w1 = this.localToCell(-this.vehicle.halfLength - 0.13, 0.065, ROAD_Y);
      const poses: GarbageWorkerPose[] = [
        { x: w0.x, z: w0.z, yaw: faceTruckYaw, lift: ROAD_Y, phase: 'working', distanceDelta: 0 },
      ];
      if (workerCount > 1) {
        poses.push({ x: w1.x, z: w1.z, yaw: faceTruckYaw, lift: ROAD_Y, phase: 'working', distanceDelta: 0 });
      }
      return poses;
    }

    if (this.stage === 'return-cart') {
      const revPath = [...this.curbToHopperPath].reverse();
      const len = pathLength(revPath);
      const delta = PUSH_SPEED * dt;
      this.pathDist = Math.min(len, this.pathDist + delta);
      const frac = len > 1e-6 ? this.pathDist / len : 1;
      poseGarbageHopper(this.vehicle.mesh, 1 - smoothstep(frac), 0);

      const s = samplePath(revPath, this.pathDist);
      const walkYaw = Math.atan2(s.dx, s.dz);
      const cartYaw = Math.atan2(-s.dz, s.dx);
      const dirLen = Math.hypot(s.dx, s.dz) || 1;
      const ux = s.dx / dirLen, uz = s.dz / dirLen;
      this.placeCart(s.x + ux * 0.06, s.z + uz * 0.06, s.lift, cartYaw, -0.10, 0);

      if (this.pathDist >= len - 1e-4) {
        this.placeCart(this.curbPos.x, this.curbPos.z, this.curbPos.lift, this.vehicle.yaw + Math.PI, 0, 0);
        this.stage = 'return-to-cab';
        this.stageTime = 0;
        this.pathDist = 0;
      }
      return this.pairPoses(s.x, s.z, s.lift, walkYaw, 'leaving', delta, workerCount);
    }

    if (this.stage === 'return-to-cab') {
      poseGarbageHopper(this.vehicle.mesh, 0, 0);
      const revPath = [...this.cabToCurbPath].reverse();
      const len = pathLength(revPath);
      const delta = WALK_SPEED * dt;
      this.pathDist = Math.min(len, this.pathDist + delta);
      const s = samplePath(revPath, this.pathDist);
      const yaw = Math.atan2(s.dx, s.dz);
      if (this.pathDist >= len - 1e-4) {
        this.stage = 'boarding';
        this.stageTime = 0;
        return null;
      }
      return this.pairPoses(s.x, s.z, s.lift, yaw, 'leaving', delta, workerCount);
    }

    return null;
  }

  private updateSewage(dt: number, workerCount: number): GarbageWorkerPose[] | null {
    this.stageTime += dt;
    this.updateTruckPortWorld();
    this.animateSewageBubbles(this.stageTime);

    if (this.stage === 'grab-hose') {
      const len = pathLength(this.cabToPortPath);
      const delta = WALK_SPEED * dt;
      this.pathDist = Math.min(len, this.pathDist + delta);
      const s = samplePath(this.cabToPortPath, this.pathDist);
      const yaw = Math.atan2(s.dx, s.dz);
      if (this.pathDist >= len - 1e-4) {
        this.stage = 'walk-to-sewage';
        this.stageTime = 0;
        this.pathDist = 0;
        if (this.vacuumWand) this.vacuumWand.group.visible = true;
      }
      return this.pairPoses(s.x, s.z, s.lift, yaw, 'approaching', delta, workerCount);
    }

    if (this.stage === 'walk-to-sewage') {
      const len = pathLength(this.portToSewagePath);
      const delta = WALK_SPEED * dt;
      this.pathDist = Math.min(len, this.pathDist + delta);
      const s = samplePath(this.portToSewagePath, this.pathDist);
      const walkYaw = Math.atan2(s.dx, s.dz);
      const wandYaw = Math.atan2(-s.dz, s.dx);

      // Worker 0 carries the vacuum wand while the flexible hose unreels behind them
      this.placeWandAndHose(s.x, s.z, s.lift, wandYaw, 0.25, 0, false);

      // Worker 1 stands at the truck's side valve panel to start the vacuum pump
      const vYaw = Math.atan2(-this.side * this.sin, -this.side * this.cos);
      if (this.pathDist >= len - 1e-4) {
        this.stage = 'sucking-sewage';
        this.stageTime = 0;
        this.workElapsed = 0;
      }
      const poses: GarbageWorkerPose[] = [
        { x: s.x, z: s.z, yaw: walkYaw, lift: s.lift, phase: 'approaching', distanceDelta: delta },
      ];
      if (workerCount > 1) {
        poses.push({ x: this.valveStandPos.x, z: this.valveStandPos.z, yaw: vYaw, lift: ROAD_Y, phase: 'working', distanceDelta: 0 });
      }
      return poses;
    }

    if (this.stage === 'sucking-sewage') {
      this.workElapsed += dt;
      // Stand just beside the sewage puddle and sweep the vacuum wand back & forth across it
      const dx = this.sewagePos.x - this.portStandPos.x;
      const dz = this.sewagePos.z - this.portStandPos.z;
      const dist = Math.hypot(dx, dz) || 1;
      const ux = dx / dist, uz = dz / dist;
      const standX = this.sewagePos.x - ux * 0.085;
      const standZ = this.sewagePos.z - uz * 0.085;
      const baseWorkerYaw = Math.atan2(ux, uz);
      const sweep = Math.sin(this.workElapsed * 3.1) * 0.42;
      const workerYaw = baseWorkerYaw + sweep * 0.45;
      const wandYaw = Math.atan2(-uz, ux) + sweep;

      this.placeWandAndHose(standX, standZ, this.sewagePos.lift, wandYaw, 0.58, this.workElapsed, true);

      // Progressively shrink the sewage puddle as it gets sucked up
      const shrink = Math.min(0.82, this.workElapsed / 5.0);
      if (this.sewagePuddle) {
        const sc = Math.max(0.18, 1 - shrink);
        this.sewagePuddle.puddle.scale.set(sc, 1, sc);
        const nozzleX = (standX + Math.cos(wandYaw) * 0.105) * CELL_SIZE - this.sewagePuddle.group.position.x;
        const nozzleZ = (standZ - Math.sin(wandYaw) * 0.105) * CELL_SIZE - this.sewagePuddle.group.position.z;
        for (let i = 0; i < this.sewagePuddle.droplets.length; i++) {
          const drop = this.sewagePuddle.droplets[i];
          const phase = (this.workElapsed * 2.4 + i / this.sewagePuddle.droplets.length) % 1;
          drop.visible = true;
          const angle = phase * Math.PI * 3 + i * 1.4;
          const spread = (1 - phase) * 0.045 * sc;
          drop.position.set(
            nozzleX * phase + Math.cos(angle) * spread,
            0.008 + phase * 0.068,
            nozzleZ * phase + Math.sin(angle) * spread,
          );
          drop.scale.setScalar(1 - phase * 0.55);
        }
      }

      if (this.recallRequested) {
        this.stage = 'reel-hose';
        this.stageTime = 0;
        this.pathDist = 0;
        if (this.sewagePuddle) this.sewagePuddle.group.visible = false;
      }

      const vYaw = Math.atan2(-this.side * this.sin, -this.side * this.cos);
      const poses: GarbageWorkerPose[] = [
        { x: standX, z: standZ, yaw: workerYaw, lift: this.sewagePos.lift, phase: 'working', distanceDelta: 0 },
      ];
      if (workerCount > 1) {
        poses.push({ x: this.valveStandPos.x, z: this.valveStandPos.z, yaw: vYaw, lift: ROAD_Y, phase: 'working', distanceDelta: 0 });
      }
      return poses;
    }

    if (this.stage === 'reel-hose') {
      const revPath = [...this.portToSewagePath].reverse();
      const len = pathLength(revPath);
      const delta = WALK_SPEED * dt;
      this.pathDist = Math.min(len, this.pathDist + delta);
      const s = samplePath(revPath, this.pathDist);
      const walkYaw = Math.atan2(s.dx, s.dz);
      const wandYaw = Math.atan2(-s.dz, s.dx);
      this.placeWandAndHose(s.x, s.z, s.lift, wandYaw, 0.20, 0, false);

      if (this.pathDist >= len - 1e-4) {
        if (this.vacuumWand) this.vacuumWand.group.visible = false;
        this.suctionHose?.hide();
        this.stage = 'return-to-cab';
        this.stageTime = 0;
        this.pathDist = 0;
      }
      const vYaw = Math.atan2(-this.side * this.sin, -this.side * this.cos);
      const poses: GarbageWorkerPose[] = [
        { x: s.x, z: s.z, yaw: walkYaw, lift: s.lift, phase: 'leaving', distanceDelta: delta },
      ];
      if (workerCount > 1) {
        poses.push({ x: this.valveStandPos.x, z: this.valveStandPos.z, yaw: vYaw, lift: ROAD_Y, phase: 'working', distanceDelta: 0 });
      }
      return poses;
    }

    if (this.stage === 'return-to-cab') {
      const len = pathLength(this.portToCabPath);
      const delta = WALK_SPEED * dt;
      this.pathDist = Math.min(len, this.pathDist + delta);
      const s = samplePath(this.portToCabPath, this.pathDist);
      const yaw = Math.atan2(s.dx, s.dz);
      if (this.pathDist >= len - 1e-4) {
        this.stage = 'boarding';
        this.stageTime = 0;
        return null;
      }
      return this.pairPoses(s.x, s.z, s.lift, yaw, 'leaving', delta, workerCount);
    }

    return null;
  }

  private placeWandAndHose(
    workerX: number,
    workerZ: number,
    lift: number,
    wandYaw: number,
    pitchDown: number,
    pulseTime: number,
    pulsing: boolean,
  ): void {
    const gy = groundAt(workerX, workerZ) + lift;
    const wx = workerX * CELL_SIZE + Math.cos(wandYaw) * 0.045;
    const wz = workerZ * CELL_SIZE - Math.sin(wandYaw) * 0.045;
    const wy = gy + 0.088;
    if (this.vacuumWand) {
      this.vacuumWand.group.visible = true;
      this.vacuumWand.group.position.set(wx, wy, wz);
      this.vacuumWand.group.rotation.set(0, wandYaw, -pitchDown);
    }
    const cp = Math.cos(pitchDown), sp = Math.sin(pitchDown);
    const localBackX = -0.074 * cp;
    const localBackY = 0.074 * sp;
    this.wandCouplingWorld.set(
      wx + localBackX * Math.cos(wandYaw),
      wy + localBackY,
      wz - localBackX * Math.sin(wandYaw),
    );
    this.suctionHose?.update(this.portWorld, this.wandCouplingWorld, gy, pulseTime, pulsing);
  }

  private animateSewageBubbles(t: number): void {
    if (!this.sewagePuddle || !this.sewagePuddle.group.visible) return;
    for (let i = 0; i < this.sewagePuddle.bubbles.length; i++) {
      const b = this.sewagePuddle.bubbles[i];
      const p = (t * 1.6 + i * 0.21) % 1;
      b.position.y = 0.004 + p * 0.022;
      const s = Math.sin(p * Math.PI);
      b.scale.setScalar(0.35 + s * 0.85);
    }
  }

  private pairPoses(
    x: number,
    z: number,
    lift: number,
    yaw: number,
    phase: WorkerPhase,
    delta: number,
    workerCount: number,
  ): GarbageWorkerPose[] {
    const poses: GarbageWorkerPose[] = [{ x, z, yaw, lift, phase, distanceDelta: delta }];
    if (workerCount > 1) {
      const rightX = Math.cos(yaw), rightZ = -Math.sin(yaw);
      poses.push({
        x: x + rightX * 0.065,
        z: z + rightZ * 0.065,
        yaw,
        lift,
        phase,
        distanceDelta: delta,
      });
    }
    return poses;
  }

  dispose(): void {
    this.disposed = true;
    poseGarbageHopper(this.vehicle.mesh, 0, 0);
    this.trashCart?.dispose();
    this.carryBag?.dispose();
    this.vacuumWand?.dispose();
    this.suctionHose?.dispose();
    this.sewagePuddle?.dispose();
    this.propGroup.removeFromParent();
  }
}
