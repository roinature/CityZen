import * as THREE from 'three';
import { CELL_SIZE, type HeightField } from '@cityzen/shared';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WALK_Y } from './RoadSurface.js';
import type { PropPlacement } from './NvidiaProps.js';
import { getGround, groundAt, withGround } from './ground.js';
import { trackFurnitureLoad } from './furnitureLoads.js';

type Part = { geometry: THREE.BufferGeometry; material: THREE.Material };

/**
 * The shelters a stop may have, and the length in metres of those whose model is one unit long. The first
 * stands in for the others until they load, or if they cannot.
 */
export const SHELTERS: readonly { file: string; metres?: number }[] = [
  { file: 'bus-stop/bus-stop' },
  { file: 'tripo-bus-stops/glass-shelter', metres: 3.8 },
  { file: 'tripo-bus-stops/japanese-shelter', metres: 3.7 },
  { file: 'tripo-bus-stops/retro-shelter', metres: 2.4 },
];
const pending = new Map<number, Promise<Part[]>>();

/** Which shelter stands at a place: always the same one there. */
export function shelterAt(x: number, z: number): number {
  let h = Math.imul(Math.floor(x) * 73856093 ^ Math.floor(z) * 19349663, 0x9e3779b1);
  h = Math.imul(h ^ h >>> 15, 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) % SHELTERS.length;
}

function loadParts(shelter: number): Promise<Part[]> {
  const active = pending.get(shelter);
  if (active) return active;
  const { file, metres = 1 } = SHELTERS[shelter];
  const task = trackFurnitureLoad(Promise.all([
    import('three/addons/loaders/GLTFLoader.js'),
    import('three/addons/libs/meshopt_decoder.module.js'),
  ]).then(async ([{ GLTFLoader }, { MeshoptDecoder }]) => {
    const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(`${import.meta.env.BASE_URL}models/${file}.glb`);
    const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
    scene.updateMatrixWorld(true);
    scene.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      if (Array.isArray(child.material)) throw new Error('Bus stop expects one material per mesh');
      const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld).scale(metres, metres, metres);
      const geometries = byMaterial.get(child.material) ?? [];
      geometries.push(geometry);
      byMaterial.set(child.material, geometries);
      child.geometry.dispose();
    });
    if (!byMaterial.size) throw new Error('Bus stop contains no geometry');
    return [...byMaterial].map(([material, geometries]) => {
      const geometry = mergeGeometries(geometries);
      geometries.forEach(part => part.dispose());
      if (!geometry) throw new Error('Could not merge bus stop geometry');
      return { geometry, material };
    });
  }).catch(error => { pending.delete(shelter); throw error; }));
  pending.set(shelter, task);
  return task;
}

/** Cells per metre: the same scale as the park bench (1.8 m = 0.12 cells), so a shelter reads at bench size. */
export const BUS_STOP_CELLS_PER_METRE = 0.12 / 1.8;

/**
 * Real-metre shelter (open side toward +Z), instanced. There is no procedural fallback: if the GLB fails to load
 * the sidewalk keeps its bench, because StreetFurniture only drops the bench for a stop when `rebuild` returns true.
 */
export class BusStops {
  readonly group = new THREE.Group();
  /** By shelter, once loaded. */
  private parts: (Part[] | undefined)[] = [];
  private loadingOthers = new Set<number>();
  private loading = false;
  private placements: readonly PropPlacement[] = [];

  /** The ground of the town these stand in, kept for a build that finishes after the download. */
  private ground: HeightField | null = null;

  constructor(private onReady: () => void) { this.group.name = 'bus-stops'; }

  /** Returns true when the shelters are built, so a caller can hide the benches they replace. */
  rebuild(placements: readonly PropPlacement[]): boolean {
    this.ground = getGround();
    this.clear();
    this.placements = placements;
    if (this.parts[0]) {
      this.build();
      this.loadOthers();
    }
    else if (!this.loading && placements.length) {
      this.loading = true;
      void loadParts(0).then(parts => {
        this.parts[0] = parts;
        withGround(this.ground, () => this.build()); // The city may have changed while the shared GLB was loading.
        this.onReady();
        this.loadOthers();
      }).catch(error => console.warn('Bus stop unavailable; keeping sidewalk benches.', error))
        .finally(() => { this.loading = false; });
    }
    return Boolean(this.parts[0]);
  }

  /** Fetches the other shelters this town's stops call for, and puts each up in place of the stand-in. */
  private loadOthers(): void {
    for (const shelter of new Set(this.placements.map(p => shelterAt(p.x, p.z)))) {
      if (this.parts[shelter] || this.loadingOthers.has(shelter)) continue;
      this.loadingOthers.add(shelter);
      void loadParts(shelter).then(parts => {
        this.parts[shelter] = parts;
        withGround(this.ground, () => { this.removeMeshes(); this.build(); });
      }).catch(error => console.warn(`${SHELTERS[shelter].file} unavailable; using the ordinary bus stop.`, error))
        .finally(() => { this.loadingOthers.delete(shelter); });
    }
  }

  private build(): void {
    const byShelter = new Map<number, PropPlacement[]>();
    for (const p of this.placements) {
      const wanted = shelterAt(p.x, p.z), shelter = this.parts[wanted] ? wanted : 0;
      byShelter.set(shelter, [...byShelter.get(shelter) ?? [], p]);
    }
    for (const [shelter, placements] of byShelter) this.buildShelter(this.parts[shelter]!, placements);
  }

  private buildShelter(parts: readonly Part[], placements: readonly PropPlacement[]): void {
    const transform = new THREE.Object3D();
    for (const { geometry, material } of parts) {
      const mesh = new THREE.InstancedMesh(geometry, material, placements.length);
      mesh.name = `bus-stop-${material.name}`;
      mesh.castShadow = !material.transparent;
      mesh.receiveShadow = true;
      if (material.transparent) mesh.renderOrder = 1; // glass draws after the opaque frame behind it
      placements.forEach((p, i) => {
        transform.position.set(p.x * CELL_SIZE, WALK_Y + groundAt(p.x, p.z), p.z * CELL_SIZE);
        transform.rotation.set(0, Math.atan2(p.fx, p.fz), 0);
        transform.scale.setScalar(BUS_STOP_CELLS_PER_METRE * CELL_SIZE);
        transform.updateMatrix();
        mesh.setMatrixAt(i, transform.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.group.add(mesh);
    }
  }

  clear(): void {
    this.removeMeshes();
    this.placements = [];
  }

  private removeMeshes(): void {
    for (const child of [...this.group.children]) {
      this.group.remove(child);
      (child as THREE.InstancedMesh).dispose(); // Geometry and materials belong to the shared cache.
    }
  }
}
