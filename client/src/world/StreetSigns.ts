import * as THREE from 'three';
import { CELL_SIZE, type HeightField } from '@cityzen/shared';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WALK_Y } from './RoadSurface.js';
import type { PropPlacement } from './NvidiaProps.js';
import { getGround, groundAt, withGround } from './ground.js';

export interface StreetSignPlacement extends PropPlacement { upperName?: string; lowerName?: string }

type Part = { geometry: THREE.BufferGeometry; material: THREE.Material };
let pending: Promise<Part[]> | undefined;

function loadParts(): Promise<Part[]> {
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/street-sign/street-sign.glb`);
    const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
    scene.updateMatrixWorld(true);
    scene.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      if (Array.isArray(child.material)) throw new Error('Street sign expects one material per mesh');
      const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld);
      const geometries = byMaterial.get(child.material) ?? [];
      geometries.push(geometry);
      byMaterial.set(child.material, geometries);
      child.geometry.dispose();
    });
    if (!byMaterial.size) throw new Error('Street sign contains no geometry');
    return [...byMaterial].map(([material, geometries]) => {
      const geometry = mergeGeometries(geometries);
      geometries.forEach(part => part.dispose());
      if (!geometry) throw new Error('Could not merge street sign geometry');
      return { geometry, material };
    });
  }).catch(error => { pending = undefined; throw error; });
}

/** Real-metre source asset, instanced at the existing 0.30-cell sign height. */
export class StreetSigns {
  readonly group = new THREE.Group();
  private parts: Part[] | undefined;
  private loading = false;
  private labelResources: Array<{ geometry: THREE.BufferGeometry; material: THREE.Material; texture: THREE.Texture }> = [];
  private placements: readonly StreetSignPlacement[] = [];

  /** The ground of the town these stand in, kept for a build that finishes after the download. */
  private ground: HeightField | null = null;

  constructor(private onReady: () => void) { this.group.name = 'forma-street-signs'; }

  rebuild(placements: readonly StreetSignPlacement[]): boolean {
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
      }).catch(error => console.warn('Street sign unavailable; keeping procedural signs.', error))
        .finally(() => { this.loading = false; });
    }
    return Boolean(this.parts);
  }

  private build(): void {
    if (!this.placements.length) return;
    const transform = new THREE.Object3D();
    for (const { geometry, material } of this.parts!) {
      const mesh = new THREE.InstancedMesh(geometry, material, this.placements.length);
      mesh.name = `street-sign-${material.name}`;
      mesh.castShadow = mesh.receiveShadow = true;
      this.placements.forEach((p, i) => {
        transform.position.set(p.x * CELL_SIZE, WALK_Y + groundAt(p.x, p.z), p.z * CELL_SIZE);
        transform.rotation.set(0, Math.atan2(p.fx, p.fz), 0);
        transform.scale.setScalar(0.30 * CELL_SIZE / 3.0);
        transform.updateMatrix();
        mesh.setMatrixAt(i, transform.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.group.add(mesh);
    }
    this.buildLabels();
  }

  /** Gallery previews use the same live lettering, at the original asset scale. */
  static previewLabels(upperName: string, lowerName: string): { group: THREE.Group; dispose: () => void } {
    const labels = new StreetSigns(() => {});
    labels.placements = [{ x: 0, z: 0, fx: 0, fz: 1, upperName, lowerName }];
    labels.buildLabels(1, 0);
    return { group: labels.group, dispose: () => labels.clear() };
  }

  private buildLabels(scale = 0.30 * CELL_SIZE / 3.0, groundY = WALK_Y): void {
    const names = [...new Set(this.placements.flatMap(p => [p.upperName, p.lowerName]).filter((n): n is string => Boolean(n)))];
    // One atlas/mesh per 256 distinct street names, rather than a material per sign.
    for (let start = 0; start < names.length; start += 256) {
      const page = names.slice(start, start + 256);
      const columns = Math.min(8, page.length), rows = Math.ceil(page.length / columns);
      const canvas = document.createElement('canvas');
      canvas.width = columns * 512; canvas.height = rows * 64;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#f0e0b0'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const slots = new Map(page.map((name, i) => [name, i]));
      page.forEach((name, i) => {
        ctx.font = '600 46px "Segoe UI", sans-serif';
        const width = ctx.measureText(name).width;
        if (width > 478) ctx.font = `600 ${Math.max(12, Math.floor(46 * 478 / width))}px "Segoe UI", sans-serif`;
        ctx.fillText(name, (i % columns) * 512 + 256, Math.floor(i / columns) * 64 + 32, 478);
      });
      const geometries: THREE.BufferGeometry[] = [];
      const transform = new THREE.Object3D();
      for (const p of this.placements) {
        transform.position.set(p.x * CELL_SIZE, groundY + groundAt(p.x, p.z), p.z * CELL_SIZE);
        transform.rotation.set(0, Math.atan2(p.fx, p.fz), 0); transform.scale.setScalar(scale); transform.updateMatrix();
        const faces = [
          [p.upperName, 0, 2.80, 0.044, 0], [p.upperName, 0, 2.80, -0.044, Math.PI],
          [p.lowerName, 0.044, 2.53, 0, Math.PI / 2], [p.lowerName, -0.044, 2.53, 0, -Math.PI / 2],
        ] as const;
        for (const [name, x, y, z, rotation] of faces) {
          if (!name || !slots.has(name)) continue;
          const slot = slots.get(name)!;
          const geometry = new THREE.PlaneGeometry(1.02, 0.148);
          const uv = geometry.getAttribute('uv');
          for (let i = 0; i < uv.count; i++) uv.setXY(i, ((slot % columns) + uv.getX(i)) / columns, (rows - 1 - Math.floor(slot / columns) + uv.getY(i)) / rows);
          geometry.rotateY(rotation).translate(x, y, z).applyMatrix4(transform.matrix); geometries.push(geometry);
        }
      }
      if (!geometries.length) continue;
      const geometry = mergeGeometries(geometries)!; geometries.forEach(g => g.dispose());
      const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, alphaTest: 0.1, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      const mesh = new THREE.Mesh(geometry, material); mesh.name = 'street-sign-live-labels';
      this.labelResources.push({ geometry, material, texture }); this.group.add(mesh);
    }
  }

  clear(): void {
    for (const child of [...this.group.children]) {
      this.group.remove(child);
      if (child instanceof THREE.InstancedMesh) child.dispose(); // Geometry and materials belong to the shared cache.
    }
    for (const { geometry, material, texture } of this.labelResources) { geometry.dispose(); material.dispose(); texture.dispose(); }
    this.labelResources = [];
    this.placements = [];
  }
}
