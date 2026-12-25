import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { CAR_SCALE } from './CarScale.js';
import { rigVehicleWheels } from './VehicleWheels.js';
import {
  MAX_ARTICULATION_ANGLE,
  syncArticulatedRig,
  type ArticulatedRig,
} from './ArticulatedTrailer.js';

interface Part { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[] }
interface SplitParts { tractor: Part[]; trailer: Part[] }

let splitParts: SplitParts | undefined;
let pending: Promise<void> | undefined;

/** Full tractor/trailer: about 3.85 MINI lengths, with a full-height freight cab. */
export const DAF_TRUCK_SCALE = CAR_SCALE * 2;

/**
 * Raw GLB geometry coordinates (normalized length 1.0, facing +X):
 * - Tractor cab + chassis: X in [0.146 .. 0.500], centred at X = 0.323
 * - Tractor front steer axle: X = 0.4175
 * - Tractor rear drive axle & fifth-wheel kingpin: X = 0.2043, Y = 0.071
 * - Trailer main box + reefer: X in [-0.496 .. 0.345], tri-axle centred at X = -0.2375
 *
 * We centre the tractor at X = 0 so the tractor steers around its own compact wheelbase,
 * and mount the trailer on a fifth-wheel pivot at X = DAF_HITCH_LOCAL_X with a realistic
 * catwalk clearance so the trailer nose clears the back of the cab through ±64° turns.
 */
export const DAF_TRACTOR_CENTER_X = 0.323;
export const DAF_RAW_HITCH_X = 0.2043;
export const DAF_HITCH_Y = 0.071;
/** Realistic catwalk gap (~0.35 m) so the trailer front corners clear the cab at full articulation. */
export const DAF_TRAILER_CLEARANCE = 0.022;
export const DAF_HITCH_LOCAL_X = DAF_RAW_HITCH_X - DAF_TRACTOR_CENTER_X; // -0.1187
/** Distance from fifth-wheel kingpin to the centre of the trailer's rear tri-axle, in raw model units. */
export const DAF_TRAILER_WHEELBASE_RAW = DAF_RAW_HITCH_X + DAF_TRAILER_CLEARANCE - (-0.2375); // 0.4638
/** Distance from fifth-wheel kingpin to the trailer box's geometric centre, in raw model units. */
export const DAF_TRAILER_CENTER_RAW = DAF_RAW_HITCH_X + DAF_TRAILER_CLEARANCE - (-0.076); // 0.3023

/**
 * Classify a triangle from daf-xf-2013.glb as tractor (true) or semi-trailer (false).
 * Verified against all 9 material primitives with zero cross-boundary triangles.
 */
export function isTractorTriangle(materialName: string, cx: number, cy: number): boolean {
  if (materialName === 'daf-cab' || materialName === 'daf-light') return true;
  if (materialName === 'daf-trailer') return false;
  if (materialName === 'daf-rubber' || materialName === 'daf-glass') return cx > 0.12;
  // daf-metal, daf-trim, daf-red, daf-amber:
  if (cx < 0.135) return false;
  if (cx >= 0.345) return true;
  // Overlap zone above the tractor's rear drive axle: low Y is tractor chassis/fenders/fifth-wheel,
  // high Y is the trailer's front bulkhead, reefer trim, and marker lamps.
  return cy < 0.075;
}

/** Extract a subset of triangles from a BufferGeometry, optionally translating all vertices. */
function extractSubset(
  source: THREE.BufferGeometry,
  indices: number[],
  tx: number,
  ty: number,
  tz: number,
): THREE.BufferGeometry {
  const remap = new Map<number, number>();
  const vertices: number[] = [];
  const mapped: number[] = [];
  for (const idx of indices) {
    let next = remap.get(idx);
    if (next === undefined) {
      next = vertices.length;
      vertices.push(idx);
      remap.set(idx, next);
    }
    mapped.push(next);
  }
  const out = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(source.attributes)) {
    const array = new (attr.array.constructor as typeof Float32Array)(vertices.length * attr.itemSize);
    const copy = new THREE.BufferAttribute(array, attr.itemSize, attr.normalized);
    for (let i = 0; i < vertices.length; i++) {
      for (let k = 0; k < attr.itemSize; k++) {
        copy.setComponent(i, k, attr.getComponent(vertices[i], k));
      }
    }
    out.setAttribute(name, copy);
  }
  out.setIndex(mapped);
  if (tx || ty || tz) out.translate(tx, ty, tz);
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

/** Split one baked GLB mesh into tractor-local and trailer-pivot-local BufferGeometries. */
export function splitDafGeometry(
  geometry: THREE.BufferGeometry,
  material: THREE.Material | THREE.Material[],
): { tractor?: Part; trailer?: Part } {
  const matName = Array.isArray(material) ? (material[0]?.name ?? '') : material.name;
  const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
  const index = geometry.getIndex();
  const count = index ? index.count : pos.count;

  const tractorIdx: number[] = [];
  const trailerIdx: number[] = [];

  for (let i = 0; i < count; i += 3) {
    const a = index ? index.getX(i) : i;
    const b = index ? index.getX(i + 1) : i + 1;
    const c = index ? index.getX(i + 2) : i + 2;
    const cx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
    const cy = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3;
    const bucket = isTractorTriangle(matName, cx, cy) ? tractorIdx : trailerIdx;
    bucket.push(a, b, c);
  }

  const out: { tractor?: Part; trailer?: Part } = {};
  if (tractorIdx.length) {
    out.tractor = {
      geometry: extractSubset(geometry, tractorIdx, -DAF_TRACTOR_CENTER_X, 0, 0),
      material,
    };
  }
  if (trailerIdx.length) {
    out.trailer = {
      geometry: extractSubset(
        geometry,
        trailerIdx,
        -(DAF_RAW_HITCH_X + DAF_TRAILER_CLEARANCE),
        -DAF_HITCH_Y,
        0,
      ),
      material,
    };
  }
  return out;
}

/** Shared procedural fifth-wheel coupling hardware (dark gunmetal steel). */
let hitchHardware: {
  saddleGeo: THREE.BufferGeometry;
  catwalkGeo: THREE.BufferGeometry;
  bolsterGeo: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
} | undefined;

function getHitchHardware() {
  if (hitchHardware) return hitchHardware;
  const saddleGeo = new THREE.CylinderGeometry(0.036, 0.040, 0.008, 16);
  saddleGeo.translate(DAF_HITCH_LOCAL_X, DAF_HITCH_Y - 0.003, 0);

  const catwalkGeo = new THREE.BoxGeometry(0.075, 0.006, 0.064);
  catwalkGeo.translate(DAF_HITCH_LOCAL_X + 0.055, DAF_HITCH_Y - 0.011, 0);

  const bolsterGeo = new THREE.BoxGeometry(0.095, 0.007, 0.088);
  bolsterGeo.translate(0.005, 0.004, 0);

  const material = new THREE.MeshStandardMaterial({
    color: 0x25282d,
    roughness: 0.72,
    metalness: 0.45,
    name: 'daf-fifth-wheel',
  });
  hitchHardware = { saddleGeo, catwalkGeo, bolsterGeo, material };
  return hitchHardware;
}

/** Load the DAF tractor/trailer once; all traffic and player instances share its split mesh buffers. */
export function loadDafTruck(): Promise<void> {
  if (splitParts) return Promise.resolve();
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const gltf = await new GLTFLoader().loadAsync(import.meta.env.BASE_URL + 'models/daf-xf/daf-xf-2013.glb');
    const tractor: Part[] = [];
    const trailer: Part[] = [];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld);
      child.geometry.dispose();
      const split = splitDafGeometry(geometry, child.material);
      geometry.dispose();
      if (split.tractor) tractor.push(split.tractor);
      if (split.trailer) trailer.push(split.trailer);
    });
    if (!tractor.length || !trailer.length) throw new Error('DAF XF GLB split produced empty tractor or trailer');
    splitParts = { tractor, trailer };
  }).catch(error => { pending = undefined; throw error; });
}

export function createDafTruck(createShadow: () => THREE.Mesh): THREE.Group | null {
  if (!splitParts) return null;
  const hw = getHitchHardware();

  const group = new THREE.Group();
  group.name = 'daf-xf-2013';

  // Tractor cab + chassis + fifth-wheel saddle
  for (const part of splitParts.tractor) {
    const mesh = new THREE.Mesh(part.geometry, part.material);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  const saddle = new THREE.Mesh(hw.saddleGeo, hw.material);
  saddle.receiveShadow = true;
  const catwalk = new THREE.Mesh(hw.catwalkGeo, hw.material);
  catwalk.receiveShadow = true;
  group.add(saddle, catwalk);

  const tractorShadow = createShadow();
  tractorShadow.scale.set(0.72, 1, 0.72);
  group.add(tractorShadow);

  // Articulated semi-trailer pivoted at the fifth-wheel hitch
  const trailerPivot = new THREE.Group();
  trailerPivot.name = 'daf-trailer-pivot';
  trailerPivot.position.set(DAF_HITCH_LOCAL_X, DAF_HITCH_Y, 0);

  for (const part of splitParts.trailer) {
    const mesh = new THREE.Mesh(part.geometry, part.material);
    mesh.receiveShadow = true;
    trailerPivot.add(mesh);
  }
  const bolster = new THREE.Mesh(hw.bolsterGeo, hw.material);
  bolster.receiveShadow = true;
  trailerPivot.add(bolster);

  const trailerShadow = createShadow();
  trailerShadow.position.set(-DAF_TRAILER_CENTER_RAW, -DAF_HITCH_Y + 0.002, 0);
  trailerShadow.scale.set(1.65, 1, 0.72);
  trailerPivot.add(trailerShadow);

  group.add(trailerPivot);

  group.scale.setScalar(DAF_TRUCK_SCALE);
  group.userData.trafficScale = DAF_TRUCK_SCALE;

  // Rig tractor wheels (front steer + rear drive dualies) and trailer tri-axle wheels separately
  // so trailer wheels pivot with the trailer while still spinning via advanceVehicleWheels.
  rigVehicleWheels(group, 'daf');
  rigVehicleWheels(trailerPivot, 'daf-trailer');

  const unitToCells = DAF_TRUCK_SCALE / CELL_SIZE;
  const rig: ArticulatedRig = {
    pivot: trailerPivot,
    hitchOffsetX: DAF_HITCH_LOCAL_X * unitToCells,
    trailerWheelbase: DAF_TRAILER_WHEELBASE_RAW * unitToCells,
    trailerCenterOffset: DAF_TRAILER_CENTER_RAW * unitToCells,
    tractorExtents: {
      halfLength: 0.178 * unitToCells,
      halfWidth: 0.088 * unitToCells,
    },
    trailerExtents: {
      halfLength: 0.415 * unitToCells,
      halfWidth: 0.074 * unitToCells,
    },
    maxAngle: MAX_ARTICULATION_ANGLE,
    deltaYaw: 0,
    deltaPitch: 0,
  };
  syncArticulatedRig(rig);

  group.userData.articulated = rig;
  group.userData.trailerPivot = trailerPivot;
  group.userData.disposeVehicle = () => {
    tractorShadow.geometry.dispose();
    (tractorShadow.material as THREE.Material).dispose();
    trailerShadow.geometry.dispose();
    (trailerShadow.material as THREE.Material).dispose();
  };
  return group;
}
