import * as THREE from 'three';
import { CELL_SIZE, type HeightField } from '@cityzen/shared';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WALK_Y } from './RoadSurface.js';
import type { PropPlacement } from './NvidiaProps.js';
import { getGround, groundAt, withGround } from './ground.js';
import { trackFurnitureLoad } from './furnitureLoads.js';

type Part = { geometry: THREE.BufferGeometry; material: THREE.Material };
let pending: Promise<Part[]> | undefined;

function loadParts(): Promise<Part[]> {
  return pending ??= trackFurnitureLoad(import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/bus-stop/bus-stop.glb`);
    const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
    scene.updateMatrixWorld(true);
    scene.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      if (Array.isArray(child.material)) throw new Error('Bus stop expects one material per mesh');
      const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld);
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
  }).catch(error => { pending = undefined; throw error; }));
}

/** Cells per metre: the same scale as the park bench (1.8 m = 0.12 cells), so a shelter reads at bench size. */
export const BUS_STOP_CELLS_PER_METRE = 0.12 / 1.8;

/**
 * Real-metre shelter (open side toward +Z), instanced. There is no procedural fallback: if the GLB fails to load
 * the sidewalk keeps its bench, because StreetFurniture only drops the bench for a stop when `rebuild` returns true.
 */
export class BusStops {
  readonly group = new THREE.Group();
  private parts: Part[] | undefined;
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
    if (this.parts) this.build();
    else if (!this.loading && placements.length) {
      this.loading = true;
      void loadParts().then(parts => {
        this.parts = parts;
        withGround(this.ground, () => this.build()); // The city may have changed while the shared GLB was loading.
        this.onReady();
      }).catch(error => console.warn('Bus stop unavailable; keeping sidewalk benches.', error))
        .finally(() => { this.loading = false; });
    }
    return Boolean(this.parts);
  }

  private build(): void {
    if (!this.placements.length) return;
    const transform = new THREE.Object3D();
    for (const { geometry, material } of this.parts!) {
      const mesh = new THREE.InstancedMesh(geometry, material, this.placements.length);
      mesh.name = `bus-stop-${material.name}`;
      mesh.castShadow = !material.transparent;
      mesh.receiveShadow = true;
      if (material.transparent) mesh.renderOrder = 1; // glass draws after the opaque frame behind it
      this.placements.forEach((p, i) => {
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
    for (const child of [...this.group.children]) {
      this.group.remove(child);
      (child as THREE.InstancedMesh).dispose(); // Geometry and materials belong to the shared cache.
    }
    this.placements = [];
  }
}
