import * as THREE from 'three';
import { CELL_SIZE, type HeightField } from '@cityzen/shared';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WALK_Y } from './RoadSurface.js';
import type { PropPlacement } from './NvidiaProps.js';
import { getGround, groundAt, withGround } from './ground.js';
import { InstancedKnock, type KnockableSet, type PropItem } from './KnockableProps.js';
import { trackFurnitureLoad } from './furnitureLoads.js';

export interface StreetSignPlacement extends PropPlacement { upperName?: string; lowerName?: string }

export interface SignLabelFace {
  slot: 'upper' | 'lower';
  x: number;
  y: number;
  z: number;
  rotation: number;
  width: number;
  height: number;
}

type Part = { geometry: THREE.BufferGeometry; material: THREE.Material };
interface SignModel {
  parts: Part[];
  faces: readonly SignLabelFace[];
}

const DEFAULT_LABEL_COLOR = '#f0e0b0';
const DEFAULT_SIGN_SCALE = 0.30 * CELL_SIZE / 3.0;
const LABEL_SURFACE_OFFSET = 0.0045;
const UPPER_PANEL_RE = /^(label_upper|upper_panels?)$/i;
const LOWER_PANEL_RE = /^(label_lower|lower_panels?)$/i;

const DEFAULT_FACES: readonly SignLabelFace[] = [
  { slot: 'upper', x: 0, y: 2.80, z: 0.044, rotation: 0, width: 1.02, height: 0.148 },
  { slot: 'upper', x: 0, y: 2.80, z: -0.044, rotation: Math.PI, width: 1.02, height: 0.148 },
  { slot: 'lower', x: 0.044, y: 2.53, z: 0, rotation: Math.PI / 2, width: 1.02, height: 0.148 },
  { slot: 'lower', x: -0.044, y: 2.53, z: 0, rotation: -Math.PI / 2, width: 1.02, height: 0.148 },
];

/** Sign models by address: '' is the built-in one, others come from eras' packs. */
const loaded = new Map<string, SignModel>();
const pending = new Map<string, Promise<SignModel>>();

function facesFromPanelBox(slot: 'upper' | 'lower', box: THREE.Box3): SignLabelFace[] {
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  if (size.y <= 0 || (size.x <= 0 && size.z <= 0)) return [];
  if (size.x >= size.z) {
    return [
      { slot, x: center.x, y: center.y, z: box.max.z + LABEL_SURFACE_OFFSET, rotation: 0, width: size.x, height: size.y },
      { slot, x: center.x, y: center.y, z: box.min.z - LABEL_SURFACE_OFFSET, rotation: Math.PI, width: size.x, height: size.y },
    ];
  }
  return [
    { slot, x: box.max.x + LABEL_SURFACE_OFFSET, y: center.y, z: center.z, rotation: Math.PI / 2, width: size.z, height: size.y },
    { slot, x: box.min.x - LABEL_SURFACE_OFFSET, y: center.y, z: center.z, rotation: -Math.PI / 2, width: size.z, height: size.y },
  ];
}

function loadSign(url: string): Promise<SignModel> {
  let request = pending.get(url);
  if (!request) {
    const started = trackFurnitureLoad(import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
      const { scene } = await new GLTFLoader().loadAsync(url || `${import.meta.env.BASE_URL}models/street-sign/street-sign.glb`);
      const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
      const upperBox = new THREE.Box3();
      const lowerBox = new THREE.Box3();
      scene.updateMatrixWorld(true);
      scene.traverse(child => {
        if (!(child instanceof THREE.Mesh)) return;
        if (Array.isArray(child.material)) throw new Error('Street sign expects one material per mesh');
        const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld);
        if (url) {
          if (UPPER_PANEL_RE.test(child.name)) {
            geometry.computeBoundingBox();
            if (geometry.boundingBox) upperBox.union(geometry.boundingBox);
          } else if (LOWER_PANEL_RE.test(child.name)) {
            geometry.computeBoundingBox();
            if (geometry.boundingBox) lowerBox.union(geometry.boundingBox);
          }
        }
        const geometries = byMaterial.get(child.material) ?? [];
        geometries.push(geometry);
        byMaterial.set(child.material, geometries);
        child.geometry.dispose();
      });
      if (!byMaterial.size) throw new Error('Street sign contains no geometry');
      const parts = [...byMaterial].map(([material, geometries]) => {
        const geometry = mergeGeometries(geometries);
        geometries.forEach(part => part.dispose());
        if (!geometry) throw new Error('Could not merge street sign geometry');
        return { geometry, material };
      });
      const detected = url
        ? [
            ...(upperBox.isEmpty() ? [] : facesFromPanelBox('upper', upperBox)),
            ...(lowerBox.isEmpty() ? [] : facesFromPanelBox('lower', lowerBox)),
          ]
        : [];
      const model: SignModel = { parts, faces: detected.length ? detected : DEFAULT_FACES };
      if (pending.get(url) === started) loaded.set(url, model);
      return model;
    }).catch(error => {
      if (pending.get(url) === started) pending.delete(url);
      throw error;
    }));
    pending.set(url, request = started);
  }
  return request;
}

/** Drops a cached DLC street sign model when its cart is unmounted or hot-reloaded. */
export function forgetStreetSignModel(url: string): void {
  pending.delete(url);
  const model = loaded.get(url);
  if (!model) return;
  loaded.delete(url);
  for (const { geometry, material } of model.parts) {
    geometry.dispose();
    material.dispose();
  }
}

/** Real-metre source asset, instanced at the existing 0.30-cell sign height (or a DLC's own sign model). */
export class StreetSigns implements KnockableSet {
  readonly group = new THREE.Group();
  readonly kind = 'sign' as const;
  private knocks = new InstancedKnock(this.group);
  /** Where each sign's name plates sit in the merged label meshes: its vertices, and how they were. */
  private labelRanges = new Map<number, Array<{ mesh: THREE.Mesh; start: number; count: number }>>();
  private hiddenLabels = new Map<number, Array<{ mesh: THREE.Mesh; start: number; was: Float32Array }>>();
  /** Plates made for fallen signs, freed when they stand again. */
  private looseLabels = new Map<number, THREE.BufferGeometry[]>();
  /** The era's own sign model, or '' for the built-in one. */
  private url = '';
  private labelColor = DEFAULT_LABEL_COLOR;
  private loading = new Set<string>();
  private labelResources: Array<{ geometry: THREE.BufferGeometry; material: THREE.Material; texture: THREE.Texture }> = [];
  private placements: readonly StreetSignPlacement[] = [];

  /** The ground of the town these stand in, kept for a build that finishes after the download. */
  private ground: HeightField | null = null;

  constructor(private onReady: () => void) { this.group.name = 'forma-street-signs'; }

  rebuild(placements: readonly StreetSignPlacement[], url = '', labelColor = DEFAULT_LABEL_COLOR): boolean {
    this.ground = getGround();
    this.clear();
    this.placements = placements;
    this.url = url;
    this.labelColor = labelColor || DEFAULT_LABEL_COLOR;
    if (loaded.has(url)) this.build();
    else if (!this.loading.has(url) && placements.length) {
      this.loading.add(url);
      void loadSign(url).then(() => {
        // The city, or its era, may have changed while the model was loading; a rebuild since may have drawn it.
        if (this.url !== url || this.group.children.length || !this.placements.length) return;
        withGround(this.ground, () => this.build());
        this.onReady();
      }).catch(error => console.warn('Street sign unavailable; keeping procedural signs.', error))
        .finally(() => { this.loading.delete(url); });
    }
    return loaded.has(url);
  }

  private build(): void {
    if (!this.placements.length) return;
    const model = loaded.get(this.url);
    if (!model) return;
    const transform = new THREE.Object3D();
    for (const { geometry, material } of model.parts) {
      const mesh = new THREE.InstancedMesh(geometry, material, this.placements.length);
      mesh.name = `street-sign-${material.name}`;
      mesh.castShadow = mesh.receiveShadow = true;
      this.placements.forEach((p, i) => {
        transform.position.set(p.x * CELL_SIZE, WALK_Y + groundAt(p.x, p.z), p.z * CELL_SIZE);
        transform.rotation.set(0, Math.atan2(p.fx, p.fz), 0);
        transform.scale.setScalar(DEFAULT_SIGN_SCALE);
        transform.updateMatrix();
        mesh.setMatrixAt(i, transform.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.group.add(mesh);
    }
    this.buildLabels(DEFAULT_SIGN_SCALE, WALK_Y, model.faces);
  }

  /** Gallery previews use the same live lettering, at the original asset scale. */
  static previewLabels(
    upperName: string,
    lowerName: string,
    options?: { labelColor?: string; faces?: readonly SignLabelFace[] },
  ): { group: THREE.Group; dispose: () => void } {
    const labels = new StreetSigns(() => {});
    labels.placements = [{ x: 0, z: 0, fx: 0, fz: 1, upperName, lowerName }];
    labels.labelColor = options?.labelColor || DEFAULT_LABEL_COLOR;
    labels.buildLabels(1, 0, options?.faces ?? DEFAULT_FACES);
    return { group: labels.group, dispose: () => labels.clear() };
  }

  private buildLabels(
    scale = DEFAULT_SIGN_SCALE,
    groundY = WALK_Y,
    faces: readonly SignLabelFace[] = DEFAULT_FACES,
  ): void {
    const names = [...new Set(this.placements.flatMap(p => [p.upperName, p.lowerName]).filter((n): n is string => Boolean(n)))];
    // One atlas/mesh per 256 distinct street names, rather than a material per sign.
    for (let start = 0; start < names.length; start += 256) {
      const page = names.slice(start, start + 256);
      const columns = Math.min(8, page.length), rows = Math.ceil(page.length / columns);
      const canvas = document.createElement('canvas');
      canvas.width = columns * 512; canvas.height = rows * 64;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = this.labelColor; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const slots = new Map(page.map((name, i) => [name, i]));
      page.forEach((name, i) => {
        ctx.font = '600 46px "Segoe UI", sans-serif';
        const width = ctx.measureText(name).width;
        if (width > 478) ctx.font = `600 ${Math.max(12, Math.floor(46 * 478 / width))}px "Segoe UI", sans-serif`;
        ctx.fillText(name, (i % columns) * 512 + 256, Math.floor(i / columns) * 64 + 32, 478);
      });
      const geometries: THREE.BufferGeometry[] = [];
      const owners: Array<{ sign: number; start: number; count: number }> = [];
      let vertices = 0;
      const transform = new THREE.Object3D();
      for (const [sign, p] of this.placements.entries()) {
        transform.position.set(p.x * CELL_SIZE, groundY + groundAt(p.x, p.z), p.z * CELL_SIZE);
        transform.rotation.set(0, Math.atan2(p.fx, p.fz), 0); transform.scale.setScalar(scale); transform.updateMatrix();
        for (const face of faces) {
          const name = face.slot === 'upper' ? p.upperName : p.lowerName;
          if (!name || !slots.has(name)) continue;
          const slot = slots.get(name)!;
          const geometry = new THREE.PlaneGeometry(face.width, face.height);
          const uv = geometry.getAttribute('uv');
          for (let i = 0; i < uv.count; i++) uv.setXY(i, ((slot % columns) + uv.getX(i)) / columns, (rows - 1 - Math.floor(slot / columns) + uv.getY(i)) / rows);
          geometry.rotateY(face.rotation).translate(face.x, face.y, face.z).applyMatrix4(transform.matrix); geometries.push(geometry);
          const count = geometry.getAttribute('position').count;
          owners.push({ sign, start: vertices, count });
          vertices += count;
        }
      }
      if (!geometries.length) continue;
      const geometry = mergeGeometries(geometries)!; geometries.forEach(g => g.dispose());
      const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, alphaTest: 0.1, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      const mesh = new THREE.Mesh(geometry, material); mesh.name = 'street-sign-live-labels';
      for (const { sign, start, count } of owners) {
        const ranges = this.labelRanges.get(sign) ?? [];
        // Plates of one sign are merged one after another: extend the last range when it runs on.
        const last = ranges[ranges.length - 1];
        if (last && last.mesh === mesh && last.start + last.count === start) last.count += count;
        else ranges.push({ mesh, start, count });
        this.labelRanges.set(sign, ranges);
      }
      this.labelResources.push({ geometry, material, texture }); this.group.add(mesh);
    }
  }

  /** The standing signs, once the model is built; for cars to knock over. */
  items(): readonly PropItem[] {
    return this.group.children.some(c => c instanceof THREE.InstancedMesh) ? this.placements : [];
  }

  /** The pole and its blades go over together, names and all. */
  knockOut(i: number): THREE.Object3D | null {
    const copy = this.knocks.knockOut(i);
    if (!copy) return null;
    const inverse = new THREE.Matrix4().compose(copy.position, copy.quaternion, copy.scale).invert();
    const hidden: Array<{ mesh: THREE.Mesh; start: number; was: Float32Array }> = [];
    const loose: THREE.BufferGeometry[] = [];
    for (const { mesh, start, count } of this.labelRanges.get(i) ?? []) {
      const position = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      const uv = mesh.geometry.getAttribute('uv') as THREE.BufferAttribute;
      const index = mesh.geometry.getIndex();
      const was = (position.array as Float32Array).slice(start * 3, (start + count) * 3);
      // The plates, moved into the loose sign's own space.
      const plates = new THREE.BufferGeometry();
      plates.setAttribute('position', new THREE.BufferAttribute(was.slice(), 3));
      plates.setAttribute('uv', new THREE.BufferAttribute((uv.array as Float32Array).slice(start * 2, (start + count) * 2), 2));
      if (index) {
        const own: number[] = [];
        for (let k = 0; k < index.count; k += 3) {
          const a = index.getX(k);
          if (a >= start && a < start + count) own.push(a - start, index.getX(k + 1) - start, index.getX(k + 2) - start);
        }
        plates.setIndex(own);
      }
      plates.applyMatrix4(inverse);
      loose.push(plates);
      copy.add(new THREE.Mesh(plates, mesh.material));
      // And gone from the standing ones: folded to a point.
      hidden.push({ mesh, start, was });
      (position.array as Float32Array).fill(0, start * 3, (start + count) * 3);
      position.needsUpdate = true;
    }
    this.hiddenLabels.set(i, hidden);
    this.looseLabels.set(i, loose);
    return copy;
  }

  standUp(i: number): void {
    this.knocks.standUp(i);
    for (const { mesh, start, was } of this.hiddenLabels.get(i) ?? []) {
      const position = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      (position.array as Float32Array).set(was, start * 3);
      position.needsUpdate = true;
    }
    this.hiddenLabels.delete(i);
    for (const plates of this.looseLabels.get(i) ?? []) plates.dispose();
    this.looseLabels.delete(i);
  }

  isDown(i: number): boolean {
    return this.knocks.isDown(i);
  }

  clear(): void {
    this.knocks.reset();
    this.labelRanges.clear();
    this.hiddenLabels.clear();
    for (const plates of this.looseLabels.values()) plates.forEach(p => p.dispose());
    this.looseLabels.clear();
    for (const child of [...this.group.children]) {
      this.group.remove(child);
      if (child instanceof THREE.InstancedMesh) child.dispose(); // Geometry and materials belong to the shared cache.
    }
    for (const { geometry, material, texture } of this.labelResources) { geometry.dispose(); material.dispose(); texture.dispose(); }
    this.labelResources = [];
    this.placements = [];
  }
}
