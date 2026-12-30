import * as THREE from 'three';
import { CELL_SIZE, type HeightField } from '@cityzen/shared';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WALK_Y } from './RoadSurface.js';
import { getGround, kerbsideGroundAt, withGround } from './ground.js';
import { InstancedKnock, type KnockableSet, type PropItem } from './KnockableProps.js';
import { HUMAN_HEIGHT } from './HumanScale.js';
import { trackFurnitureLoad } from './furnitureLoads.js';

export interface LampPlacement { x: number; z: number; dx: number; dz: number }
export const STREETLIGHT_HEIGHT = 0.82;
export const STREETLIGHT_SCALE = STREETLIGHT_HEIGHT / 4.1;
export const STREETLIGHT_HEAD_OFFSET = 0.71 * STREETLIGHT_SCALE;

/**
 * Cells to a metre of an era pack's lamp: a quarter over people's scale, as for hedges, so it still reads from above.
 * Larger, the foot of a stone lantern would hang over the kerb.
 */
const PACK_LAMP_SCALE = HUMAN_HEIGHT / 1.75 * 1.25;
/** Width of a pack lamp's plinth, in cells, for people to walk around. */
export const PACK_LAMP_FOOT = 0.08;

/** How a part that gives light looks: knocked over, by day and in the dark. */
interface Glow { unlit: THREE.Material; color: THREE.Color; day: number; night: number }
type Part = { geometry: THREE.BufferGeometry; material: THREE.Material; glow?: Glow };
interface LampModel {
  parts: Part[];
  /** Which way the model's arm reaches, as a turn from +z. */
  turn: number;
  /** Cells to one unit of the model. */
  scale: number;
  /** The colour of the light it casts, when that is the model's to say. */
  light?: THREE.Color;
}

/** Lamp models by address: '' is the built-in one, others come from eras' packs. */
const loaded = new Map<string, LampModel>();
const pending = new Map<string, Promise<LampModel>>();

function loadLamp(url: string): Promise<LampModel> {
  let request = pending.get(url);
  if (!request) {
    request = trackFurnitureLoad(import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
      const { scene } = await new GLTFLoader().loadAsync(url || `${import.meta.env.BASE_URL}models/streetlight/streetlight.glb`);
      const model = url ? packLamp(scene) : { parts: lampParts(scene, formaGlow), turn: 0, scale: STREETLIGHT_SCALE };
      loaded.set(url, model);
      return model;
    }).catch(error => { pending.delete(url); throw error; }));
    pending.set(url, request);
  }
  return request;
}

/** One part for each material of the model. */
function lampParts(scene: THREE.Object3D, glowOf: (material: THREE.Material) => Glow | undefined): Part[] {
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
    return { geometry, material, glow: glowOf(material) };
  });
}

function formaGlow(material: THREE.Material): Glow | undefined {
  return material.name === 'warm_diffuser' ? { unlit: material, color: new THREE.Color(0xffc77a), day: 0, night: 1.5 } : undefined;
}

/**
 * An era pack's lamp: in metres, its foot at the origin and any arm along +x. Whatever its author made emissive is what
 * gives light: a flame or paper that still shows by day, and brightens at night.
 */
function packLamp(scene: THREE.Object3D): LampModel {
  const parts = lampParts(scene, material => {
    if (!(material instanceof THREE.MeshStandardMaterial) || !material.emissive.getHex() || !material.emissiveIntensity) return undefined;
    const unlit = material.clone();
    unlit.emissive.setHex(0);
    return { unlit, color: material.emissive, day: material.emissiveIntensity * 0.4, night: material.emissiveIntensity * 1.3 };
  });
  // The highest light is the one that falls on the street; others are trim.
  let light: THREE.Color | undefined, top = -Infinity;
  for (const { geometry, glow } of parts) {
    if (!glow) continue;
    geometry.computeBoundingBox();
    const y = geometry.boundingBox!.max.y;
    if (y > top) { top = y; light = glow.color.clone().lerp(new THREE.Color(0xffffff), 0.2); }
  }
  return { parts, turn: -Math.PI / 2, scale: PACK_LAMP_SCALE, light };
}

/** The town's street lamps, instanced: the built-in Forma one or its era's own. */
export class Streetlights implements KnockableSet {
  readonly group = new THREE.Group();
  readonly kind = 'lamp' as const;
  private knocks = new InstancedKnock(this.group);
  private standing: PropItem[] = [];
  /** Each lit glass material, and the unlit one it was cloned from: a fallen lamp is dark. */
  private unlit = new Map<THREE.Material, THREE.Material>();
  /** Told when lamp `i` is knocked out (false) or stood back up (true), to put its light out or on. */
  onLit: ((i: number, lit: boolean) => void) | null = null;
  /** The era's own model, or '' for the built-in one. */
  private url = '';
  private loading = new Set<string>();
  private nightAmount = 0;
  private diffusers: Array<{ material: THREE.MeshStandardMaterial; glow: Glow }> = [];
  private placements: readonly LampPlacement[] = [];

  /** The ground of the town these stand in, kept for a build that finishes after the download. */
  private ground: HeightField | null = null;

  constructor(private onReady: () => void) { this.group.name = 'forma-streetlights'; }

  /** The colour of light the drawn lamps cast, or undefined to keep the street's usual one. */
  get light(): THREE.Color | undefined { return this.standing.length ? loaded.get(this.url)?.light : undefined; }

  /** Draws lamps at `placements`, from the era's model at `url` if given. Whether that model is here already. */
  rebuild(placements: readonly LampPlacement[], url = ''): boolean {
    this.ground = getGround();
    this.clear();
    this.placements = placements;
    this.url = url;
    if (loaded.has(url)) this.build();
    else if (!this.loading.has(url) && placements.length) {
      this.loading.add(url);
      void loadLamp(url).then(() => {
        // The city, or its era, may have changed while the model was loading; a rebuild since may have drawn it.
        if (this.url !== url || this.standing.length || !this.placements.length) return;
        withGround(this.ground, () => this.build());
        this.onReady();
      }).catch(error => console.warn('Streetlight unavailable; keeping procedural streetlights.', error))
        .finally(() => { this.loading.delete(url); });
    }
    return loaded.has(url);
  }

  setNight(amount: number): void {
    this.nightAmount = THREE.MathUtils.clamp(amount, 0, 1);
    for (const { material, glow } of this.diffusers) material.emissiveIntensity = this.brightness(glow);
  }

  private brightness({ day, night }: Glow): number {
    return THREE.MathUtils.lerp(day, night, this.nightAmount);
  }

  private build(): void {
    if (!this.placements.length) return;
    this.standing = this.placements.map(p => ({ x: p.x, z: p.z, fx: p.dx, fz: p.dz }));
    const transform = new THREE.Object3D();
    const { parts, turn, scale } = loaded.get(this.url)!;
    for (const { geometry, material, glow } of parts) {
      // Each city owns its night state; never mutate the shared GLB material.
      let instanceMaterial = material;
      if (glow) {
        const diffuser = (material as THREE.MeshStandardMaterial).clone();
        diffuser.emissive.copy(glow.color);
        diffuser.emissiveIntensity = this.brightness(glow);
        this.diffusers.push({ material: diffuser, glow });
        this.unlit.set(diffuser, glow.unlit);
        instanceMaterial = diffuser;
      }
      const mesh = new THREE.InstancedMesh(geometry, instanceMaterial, this.placements.length);
      mesh.name = `streetlight-${material.name}`;
      mesh.castShadow = mesh.receiveShadow = true;
      this.placements.forEach((p, i) => {
        transform.position.set(p.x * CELL_SIZE, WALK_Y + kerbsideGroundAt(p.x, p.z), p.z * CELL_SIZE);
        transform.rotation.set(0, Math.atan2(p.dx, p.dz) + turn, 0);
        transform.scale.setScalar(scale * CELL_SIZE);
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
    this.diffusers.forEach(({ material }) => material.dispose());
    this.diffusers = [];
  }
}
