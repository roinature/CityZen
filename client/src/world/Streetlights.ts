import * as THREE from 'three';
import { CELL_SIZE, type HeightField } from '@cityzen/shared';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WALK_Y } from './RoadSurface.js';
import { getGround, kerbsideGroundAt, withGround } from './ground.js';
import { InstancedKnock, type KnockableSet, type PropItem } from './KnockableProps.js';
import { trackFurnitureLoad } from './furnitureLoads.js';

export interface LampPlacement { x: number; z: number; dx: number; dz: number }
export const STREETLIGHT_HEIGHT = 0.82;
export const STREETLIGHT_SCALE = STREETLIGHT_HEIGHT / 4.1;
export const STREETLIGHT_HEAD_OFFSET = 0.71 * STREETLIGHT_SCALE;

type Part = { geometry: THREE.BufferGeometry; material: THREE.Material };
let pending: Promise<Part[]> | undefined;

function loadParts(): Promise<Part[]> {
  return pending ??= trackFurnitureLoad(import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/streetlight/streetlight.glb`);
    const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
    scene.updateMatrixWorld(true);
    scene.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      if (Array.isArray(child.material)) throw new Error('Streetlight expects one material per mesh');
      const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld);
      const geometries = byMaterial.get(child.material) ?? [];
      geometries.push(geometry);
      byMaterial.set(child.material, geometries);
      child.geometry.dispose();
    });
    if (!byMaterial.size) throw new Error('Streetlight contains no geometry');
    return [...byMaterial].map(([material, geometries]) => {
      const geometry = mergeGeometries(geometries);
      geometries.forEach(part => part.dispose());
      if (!geometry) throw new Error('Could not merge streetlight geometry');
      return { geometry, material };
    });
  }).catch(error => { pending = undefined; throw error; }));
}

/** Real-metre Forma asset, instanced at the existing streetlight height. */
export class Streetlights implements KnockableSet {
  readonly group = new THREE.Group();
  readonly kind = 'lamp' as const;
  private knocks = new InstancedKnock(this.group);
  private standing: PropItem[] = [];
  /** Each lit glass material, and the unlit one it was cloned from: a fallen lamp is dark. */
  private unlit = new Map<THREE.Material, THREE.Material>();
  /** Told when lamp `i` is knocked out (false) or stood back up (true), to put its light out or on. */
  onLit: ((i: number, lit: boolean) => void) | null = null;
  private parts: Part[] | undefined;
  private loading = false;
  private nightAmount = 0;
  private diffusers: THREE.MeshStandardMaterial[] = [];
  private placements: readonly LampPlacement[] = [];

  /** The ground of the town these stand in, kept for a build that finishes after the download. */
  private ground: HeightField | null = null;

  constructor(private onReady: () => void) { this.group.name = 'forma-streetlights'; }

  rebuild(placements: readonly LampPlacement[]): boolean {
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
      }).catch(error => console.warn('Streetlight unavailable; keeping procedural streetlights.', error))
        .finally(() => { this.loading = false; });
    }
    return Boolean(this.parts);
  }

  setNight(amount: number): void {
    this.nightAmount = THREE.MathUtils.clamp(amount, 0, 1);
    for (const material of this.diffusers) material.emissiveIntensity = this.nightAmount * 1.5;
  }

  private build(): void {
    if (!this.placements.length) return;
    this.standing = this.placements.map(p => ({ x: p.x, z: p.z, fx: p.dx, fz: p.dz }));
    const transform = new THREE.Object3D();
    for (const { geometry, material } of this.parts!) {
      // Each city owns its night state; never mutate the shared GLB material.
      let instanceMaterial = material;
      if (material.name === 'warm_diffuser') {
        const diffuser = (material as THREE.MeshStandardMaterial).clone();
        diffuser.emissive.setHex(0xffc77a);
        diffuser.emissiveIntensity = this.nightAmount * 1.5;
        this.diffusers.push(diffuser);
        this.unlit.set(diffuser, material);
        instanceMaterial = diffuser;
      }
      const mesh = new THREE.InstancedMesh(geometry, instanceMaterial, this.placements.length);
      mesh.name = `streetlight-${material.name}`;
      mesh.castShadow = mesh.receiveShadow = true;
      this.placements.forEach((p, i) => {
        transform.position.set(p.x * CELL_SIZE, WALK_Y + kerbsideGroundAt(p.x, p.z), p.z * CELL_SIZE);
        transform.rotation.set(0, Math.atan2(p.dx, p.dz), 0);
        transform.scale.setScalar(STREETLIGHT_SCALE * CELL_SIZE);
        transform.updateMatrix();
        mesh.setMatrixAt(i, transform.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.group.add(mesh);
    }
  }

  /** The standing lamps, once the model is built; for cars to knock over. */
  items(): readonly PropItem[] {
    return this.standing;
  }

  knockOut(i: number): THREE.Object3D | null {
    const copy = this.knocks.knockOut(i, m => this.unlit.get(m) ?? m);
    if (copy) this.onLit?.(i, false);
    return copy;
  }

  standUp(i: number): void {
    if (!this.knocks.isDown(i)) return;
    this.knocks.standUp(i);
    this.onLit?.(i, true);
  }

  isDown(i: number): boolean {
    return this.knocks.isDown(i);
  }

  clear(): void {
    this.knocks.reset();
    this.standing = [];
    this.unlit.clear();
    for (const child of [...this.group.children]) {
      this.group.remove(child);
      (child as THREE.InstancedMesh).dispose(); // Geometry and materials belong to the shared cache.
    }
    this.placements = [];
    this.diffusers.forEach(material => material.dispose());
    this.diffusers = [];
  }
}
