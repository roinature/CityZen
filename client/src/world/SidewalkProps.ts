import * as THREE from 'three';
import { CELL_SIZE, type HeightField } from '@cityzen/shared';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WALK_Y } from './RoadSurface.js';
import type { PropPlacement } from './NvidiaProps.js';
import { BUS_STOP_CELLS_PER_METRE } from './BusStops.js';
import { getGround, groundAt, withGround } from './ground.js';
import { trackFurnitureLoad } from './furnitureLoads.js';

/** Props from the PolyPixel street kit that dress a shopping street (see models/polypixel-street/README.md). */
export const SIDEWALK_PROPS = ['newspaper-box', 'sandwich-board'] as const;
export type SidewalkPropKind = typeof SIDEWALK_PROPS[number];

type Part = { geometry: THREE.BufferGeometry; material: THREE.Material };
const pending = new Map<SidewalkPropKind, Promise<Part[]>>();

function loadParts(kind: SidewalkPropKind): Promise<Part[]> {
  let request = pending.get(kind);
  if (!request) {
    request = trackFurnitureLoad(import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
      const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/polypixel-street/${kind}.glb`);
      const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
      scene.updateMatrixWorld(true);
      scene.traverse(child => {
        if (!(child instanceof THREE.Mesh)) return;
        if (Array.isArray(child.material)) throw new Error(`${kind} expects one material per mesh`);
        const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld);
        const geometries = byMaterial.get(child.material) ?? [];
        geometries.push(geometry);
        byMaterial.set(child.material, geometries);
        child.geometry.dispose();
      });
      if (!byMaterial.size) throw new Error(`${kind} contains no geometry`);
      return [...byMaterial].map(([material, geometries]) => {
        const geometry = mergeGeometries(geometries);
        geometries.forEach(part => part.dispose());
        if (!geometry) throw new Error(`Could not merge ${kind} geometry`);
        return { geometry, material };
      });
    }).catch(error => { pending.delete(kind); throw error; }));
    pending.set(kind, request);
  }
  return request;
}

/**
 * Real-metre props (glTF +Z toward the road), instanced at the bus shelter's scale. Nothing stands in for
 * one whose file does not arrive: the sidewalk is simply left clear there.
 */
export class SidewalkProps {
  readonly group = new THREE.Group();
  private parts = new Map<SidewalkPropKind, Part[]>();
  private loading = new Set<SidewalkPropKind>();
  private placements = new Map<SidewalkPropKind, readonly PropPlacement[]>();

  /** The ground of the town these stand in, kept for a build that finishes after the download. */
  private ground: HeightField | null = null;

  constructor() { this.group.name = 'sidewalk-props'; }

  rebuild(placements: Record<SidewalkPropKind, readonly PropPlacement[]>): void {
    this.ground = getGround();
    this.clear();
    for (const kind of SIDEWALK_PROPS) {
      const list = placements[kind];
      this.placements.set(kind, list);
      if (this.parts.has(kind)) this.build(kind);
      else if (!this.loading.has(kind) && list.length) {
        this.loading.add(kind);
        void loadParts(kind).then(parts => {
          this.parts.set(kind, parts);
          withGround(this.ground, () => this.build(kind)); // The city may have changed while the GLB was loading.
        }).catch(error => console.warn(`${kind} unavailable; leaving the sidewalk clear.`, error))
          .finally(() => { this.loading.delete(kind); });
      }
    }
  }

  private build(kind: SidewalkPropKind): void {
    const placements = this.placements.get(kind) ?? [];
    if (!placements.length) return;
    const transform = new THREE.Object3D();
    for (const { geometry, material } of this.parts.get(kind)!) {
      const mesh = new THREE.InstancedMesh(geometry, material, placements.length);
      mesh.name = `${kind}-${material.name}`;
      mesh.castShadow = mesh.receiveShadow = true;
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
    for (const child of [...this.group.children]) {
      this.group.remove(child);
      (child as THREE.InstancedMesh).dispose(); // Geometry and materials belong to the shared cache.
    }
    this.placements.clear();
  }
}
