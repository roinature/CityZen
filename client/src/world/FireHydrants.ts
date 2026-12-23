import * as THREE from 'three';
import { CELL_SIZE, type HeightField } from '@cityzen/shared';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WALK_Y } from './RoadSurface.js';
import type { PropPlacement } from './NvidiaProps.js';
import { getGround, groundAt, withGround } from './ground.js';
import { InstancedKnock, type KnockableSet, type PropItem } from './KnockableProps.js';
import { trackFurnitureLoad } from './furnitureLoads.js';

type Part = { geometry: THREE.BufferGeometry; material: THREE.Material };
let pending: Promise<Part[]> | undefined;

function loadParts(): Promise<Part[]> {
  return pending ??= trackFurnitureLoad(import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/fire-hydrant/fire-hydrant.glb`);
    const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
    scene.updateMatrixWorld(true);
    scene.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      if (Array.isArray(child.material)) throw new Error('Fire hydrant expects one material per mesh');
      const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld);
      const geometries = byMaterial.get(child.material) ?? [];
      geometries.push(geometry);
      byMaterial.set(child.material, geometries);
      child.geometry.dispose();
    });
    if (!byMaterial.size) throw new Error('Fire hydrant contains no geometry');
    return [...byMaterial].map(([material, geometries]) => {
      const geometry = mergeGeometries(geometries);
      geometries.forEach(part => part.dispose());
      if (!geometry) throw new Error('Could not merge fire hydrant geometry');
      return { geometry, material };
    });
  }).catch(error => { pending = undefined; throw error; }));
}

/** Real-metre source asset, instanced at the existing 0.057-cell hydrant height. */
export class FireHydrants implements KnockableSet {
  readonly group = new THREE.Group();
  readonly kind = 'hydrant' as const;
  private knocks = new InstancedKnock(this.group);
  private parts: Part[] | undefined;
  private loading = false;
  private placements: readonly PropPlacement[] = [];

  /** The ground of the town these stand in, kept for a build that finishes after the download. */
  private ground: HeightField | null = null;

  constructor(private onReady: () => void) { this.group.name = 'forma-fire-hydrants'; }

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
      }).catch(error => console.warn('Fire hydrant unavailable; keeping procedural hydrants.', error))
        .finally(() => { this.loading = false; });
    }
    return Boolean(this.parts);
  }

  private build(): void {
    if (!this.placements.length) return;
    const transform = new THREE.Object3D();
    for (const { geometry, material } of this.parts!) {
      const mesh = new THREE.InstancedMesh(geometry, material, this.placements.length);
      mesh.name = `fire-hydrant-${material.name}`;
      mesh.castShadow = mesh.receiveShadow = true;
      this.placements.forEach((p, i) => {
        transform.position.set(p.x * CELL_SIZE, WALK_Y + groundAt(p.x, p.z), p.z * CELL_SIZE);
        transform.rotation.set(0, Math.atan2(p.fx, p.fz), 0);
        transform.scale.setScalar(0.057 * CELL_SIZE / 0.82);
        transform.updateMatrix();
        mesh.setMatrixAt(i, transform.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.group.add(mesh);
    }
  }

  /** The standing items, once the model is built; for cars to knock over. */
  items(): readonly PropItem[] {
    return this.group.children.length ? this.placements : [];
  }

  knockOut(i: number): THREE.Object3D | null {
    return this.knocks.knockOut(i);
  }

  standUp(i: number): void {
    this.knocks.standUp(i);
  }

  isDown(i: number): boolean {
    return this.knocks.isDown(i);
  }

  clear(): void {
    this.knocks.reset();
    for (const child of [...this.group.children]) {
      this.group.remove(child);
      (child as THREE.InstancedMesh).dispose(); // Geometry and materials belong to the shared cache.
    }
    this.placements = [];
  }
}
