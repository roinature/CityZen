import * as THREE from 'three';
import { CELL_SIZE, type HeightField } from '@cityzen/shared';
import { WALK_Y } from './RoadSurface.js';
import { getGround, groundAt, withGround } from './ground.js';
import { InstanceDetail } from './DetailLevels.js';
import { simplifyBlocks } from './SimpleMesh.js';
import { trackFurnitureLoad } from './furnitureLoads.js';

export interface PropPlacement { x: number; z: number; fx: number; fz: number }
export type NvidiaPropKind = 'litter-bin' | 'storage-crate' | 'wood-pallet';
type Template = { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[] };
const KINDS: NvidiaPropKind[] = ['litter-bin', 'storage-crate', 'wood-pallet'];
// Grounded, unit-size GLBs. Dimensions here follow CityZen's miniature streets.
const SIZES: Record<NvidiaPropKind, number> = { 'litter-bin': 0.065, 'storage-crate': 0.095, 'wood-pallet': 0.11 };
let templates: Promise<Map<NvidiaPropKind, Template>> | undefined;

/**
 * Finest detail kept at levels 1 and 2, as a share of a prop's size: about a
 * pixel and a half where each level begins (DetailLevels: the prop 5% and 2%
 * of the view's height). The scanned models are far finer than that.
 */
const LEVEL_STEPS = [0.03, 0.08];
const simpler = new Map<NvidiaPropKind, Array<THREE.BufferGeometry | null>>();

/** A prop's model at levels 1 and 2, made once. A model of several materials is kept whole. */
function simplerModels(kind: NvidiaPropKind, { geometry, material }: Template): Array<THREE.BufferGeometry | null> {
  let levels = simpler.get(kind);
  if (!levels) {
    if (Array.isArray(material) || geometry.groups.length > 1) levels = [geometry, geometry];
    else {
      geometry.computeBoundingBox();
      const size = geometry.boundingBox!.getSize(new THREE.Vector3());
      const across = Math.max(size.x, size.y, size.z);
      levels = LEVEL_STEPS.map(step => simplifyBlocks(geometry, new THREE.Vector3().setScalar(step * across)));
    }
    simpler.set(kind, levels);
  }
  return levels;
}

function loadTemplates(): Promise<Map<NvidiaPropKind, Template>> {
  return templates ??= trackFurnitureLoad(import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const loader = new GLTFLoader();
    return new Map(await Promise.all(KINDS.map(async kind => {
      const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}models/nvidia/${kind}.glb`);
      let template: Template | undefined;
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse(child => {
        if (!(child instanceof THREE.Mesh)) return;
        const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld);
        template = { geometry, material: child.material };
        child.geometry.dispose();
      });
      if (!template) throw new Error(`NVIDIA asset contains no mesh: ${kind}`);
      return [kind, template] as const;
    })));
  }).catch(error => {
    templates = undefined; // A later city/rebuild can retry after a transient failure.
    throw error;
  }));
}

/** Shared GLB resources, one instanced draw per prop type and level of detail. */
export class NvidiaProps {
  readonly group = new THREE.Group();
  /** Draws each prop as detailed as it looks: one for each kind, as each is its own size. */
  private details = new Map(KINDS.map(kind => [kind, new InstanceDetail(SIZES[kind] * CELL_SIZE)] as const));
  /** Each kind's mesh of every prop where it stands, which the details draw from. */
  private sources: Array<[NvidiaPropKind, THREE.InstancedMesh]> = [];
  private loaded: Map<NvidiaPropKind, Template> | undefined;
  private loading = false;
  private placements: Record<NvidiaPropKind, readonly PropPlacement[]> = { 'litter-bin': [], 'storage-crate': [], 'wood-pallet': [] };

  /** The ground of the town these stand in, kept for a build that finishes after the download. */
  private ground: HeightField | null = null;

  constructor(private onReady: () => void) { this.group.name = 'nvidia-simready-props'; }

  rebuild(bins: readonly PropPlacement[], crates: readonly PropPlacement[], pallets: readonly PropPlacement[]): boolean {
    this.ground = getGround();
    this.clear();
    this.placements = { 'litter-bin': bins, 'storage-crate': crates, 'wood-pallet': pallets };
    if (this.loaded) this.build();
    else if (!this.loading && (bins.length || crates.length || pallets.length)) {
      this.loading = true;
      void loadTemplates().then(loaded => {
        this.loaded = loaded;
        withGround(this.ground, () => this.build()); // Uses the latest layout, even if a city changed while loading.
        this.onReady();
      }).catch(error => console.warn('NVIDIA props unavailable; keeping procedural furniture.', error))
        .finally(() => { this.loading = false; });
    }
    return Boolean(this.loaded);
  }

  private build(): void {
    const transform = new THREE.Object3D();
    for (const kind of KINDS) {
      const points = this.placements[kind];
      if (!points.length) continue;
      const { geometry, material } = this.loaded!.get(kind)!;
      const mesh = new THREE.InstancedMesh(geometry, material, points.length);
      mesh.name = `nvidia-${kind}`;
      mesh.castShadow = mesh.receiveShadow = true;
      points.forEach((p, i) => {
        transform.position.set(p.x * CELL_SIZE, WALK_Y + groundAt(p.x, p.z), p.z * CELL_SIZE);
        transform.rotation.set(0, Math.atan2(p.fx, p.fz), 0);
        transform.scale.setScalar(SIZES[kind] * CELL_SIZE);
        transform.updateMatrix(); mesh.setMatrixAt(i, transform.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.group.add(mesh);
      this.details.get(kind)!.add(mesh, simplerModels(kind, this.loaded!.get(kind)!));
      this.sources.push([kind, mesh]);
    }
  }

  /** Call before drawing each frame. */
  prepareDraw(camera: THREE.Camera): void {
    for (const detail of this.details.values()) detail.update(camera);
  }

  clear(): void {
    // The simpler models are kept for the next build; only their meshes go.
    for (const [kind, mesh] of this.sources) this.details.get(kind)!.forget(mesh);
    this.sources = [];
    for (const child of [...this.group.children]) {
      this.group.remove(child);
      (child as THREE.InstancedMesh).dispose(); // Geometry/material belong to the shared cache.
    }
    this.placements = { 'litter-bin': [], 'storage-crate': [], 'wood-pallet': [] };
  }
}
