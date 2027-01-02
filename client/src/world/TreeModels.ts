import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { CELL_SIZE, type HeightField } from '@cityzen/shared';
import type { CityStyle } from './CityStyle.js';
import { getGround, groundAt, withGround } from './ground.js';
import { disposeTreeMeshes, treeMeshes, type CountryTree } from './countryTrees.js';
import { PlantDetail } from './DetailLevels.js';
import type { CityStyleId } from './CityStyle.js';
import { floraFor, loadFlora, styleIdOf, type FloraPlant } from './Flora.js';

/** A simple tree's size for an imported tree of scale 1: about as tall and wide. */
const SIMPLE_TREE_SCALE = 0.4;

export interface TreePlacement {
  x: number;
  z: number;
  scale: number;
  roll: number;
}

export interface TreePart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  foliage: boolean;
}

export interface TreeTemplate {
  parts: TreePart[];
  proceduralTrunk: boolean;
  /** Foliage takes the city style's leaf colours; Flora trees keep their own (blossom, autumn leaves). */
  tint: boolean;
  /** Relative height: Flora trees keep a little of the difference between a maple and a plane. */
  height: number;
}

const MODEL_VARIANTS = [
  'melaleuca-1.glb', 'melaleuca-2.glb', 'melaleuca-3.glb',
  'melaleuca-4.glb', 'melaleuca-5.glb', 'melaleuca-6.glb',
];

let templateRequest: Promise<TreeTemplate[]> | undefined;
const floraRequests = new Map<string, Promise<TreeTemplate>>();

function geometryForGroup(source: THREE.BufferGeometry, start: number, count: number): THREE.BufferGeometry {
  const expanded = source.index ? source.toNonIndexed() : source;
  const geometry = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(expanded.attributes)) {
    const attr = attribute as THREE.BufferAttribute;
    const begin = start * attr.itemSize;
    const end = (start + count) * attr.itemSize;
    geometry.setAttribute(name, new THREE.BufferAttribute(attr.array.slice(begin, end), attr.itemSize, attr.normalized));
  }
  if (expanded !== source) expanded.dispose();
  return geometry;
}

function extractTemplate(root: THREE.Object3D, proceduralTrunk: boolean, keepNormals = false, flora = false): TreeTemplate {
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(root);
  const size = bounds.getSize(new THREE.Vector3());
  if (!Number.isFinite(size.y) || size.y <= 0) throw new Error('Tree model has no measurable height');
  const scale = 1.1 / size.y;
  const center = bounds.getCenter(new THREE.Vector3());
  const offset = new THREE.Vector3(-center.x, -bounds.min.y, -center.z);
  const parts: TreePart[] = [];

  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    const groups = object.geometry.groups.length
      ? object.geometry.groups
      : [{ start: 0, count: object.geometry.index?.count ?? object.geometry.attributes.position.count, materialIndex: 0 }];

    for (const group of groups) {
      const original = materials[group.materialIndex] ?? materials[0];
      if (!original) continue;
      const geometry = geometryForGroup(object.geometry, group.start, group.count);
      geometry.applyMatrix4(object.matrixWorld);
      const positions = geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < positions.count; i++) {
        positions.setXYZ(i, (positions.getX(i) + offset.x) * scale, (positions.getY(i) + offset.y) * scale, (positions.getZ(i) + offset.z) * scale);
      }
      positions.needsUpdate = true;
      if (!keepNormals || !geometry.attributes.normal) geometry.computeVertexNormals();
      const material = original.clone();
      const foliage = /leaf|leaves|foliage/i.test(original.name);
      if (flora) {
        parts.push({ geometry, material, foliage });
        continue;
      }
      if (foliage && 'color' in material) (material as THREE.MeshStandardMaterial).color.set(0xffffff);
      parts.push({ geometry, material, foliage });
    }
  });

  if (!parts.length) throw new Error('Tree model contains no mesh geometry');
  // Taking the parts out gave every triangle corners of its own; alike ones are worked out once when shared.
  for (const part of parts) {
    const separate = part.geometry;
    part.geometry = mergeVertices(separate, 1e-5);
    separate.dispose();
  }
  return { parts, proceduralTrunk, tint: !flora, height: 1 };
}

/** A Flora tree as a template; the GLB is shared with the gallery and FloraModels' loader cache. */
function floraTemplate(plant: FloraPlant): Promise<TreeTemplate> {
  let pending = floraRequests.get(plant.id);
  if (!pending) {
    pending = loadFlora(plant).then(model => {
      const root = new THREE.Group();
      for (const part of model.parts) root.add(new THREE.Mesh(part.geometry, part.material));
      const template = extractTemplate(root, false, true, true);
      // About 0.75 (a 5 m maple) to 1.2 (a 25 m plane) of the 1.1-cell street tree.
      template.height = THREE.MathUtils.clamp((plant.height / 12) ** 0.4, 0.75, 1.2);
      return template;
    });
    pending.catch(() => floraRequests.delete(plant.id));
    floraRequests.set(plant.id, pending);
  }
  return pending;
}

/** The trunk under a template with `proceduralTrunk`, for a tree of scale 1. */
export const treeTrunkGeometry = () => new THREE.CylinderGeometry(0.026, 0.042, 0.44, 6).translate(0, 0.22, 0);
export const treeTrunkMaterial = () => new THREE.MeshStandardMaterial({ color: 0x5c4028, roughness: 0.96 });

/** The imported trees plus the Flora trees that suit the city style; a Flora tree that fails is left out. */
export async function templatesFor(style: CityStyleId): Promise<TreeTemplate[]> {
  const [base, ...flora] = await Promise.allSettled([
    templateRequest ??= loadTreeTemplates().catch(error => { templateRequest = undefined; throw error; }),
    ...floraFor('tree', style).map(floraTemplate),
  ]);
  const templates = base.status === 'fulfilled' ? [...base.value] : [];
  if (base.status === 'rejected') console.warn('Imported tree models unavailable.', base.reason);
  for (const result of flora) {
    if (result.status === 'fulfilled') templates.push(result.value);
    else console.warn('A Flora tree could not be loaded.', result.reason);
  }
  if (!templates.length) throw new Error('No tree models could be loaded');
  return templates;
}

/** The tree converted from FBX keeps the Phong materials it came with, which glTF can only carry as extras. */
function withPhong(root: THREE.Object3D): THREE.Object3D {
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const { name, userData: { phong } } = object.material as THREE.Material;
    if (phong) object.material = new THREE.MeshPhongMaterial({ name, ...phong });
  });
  return root;
}

async function loadTreeTemplates(): Promise<TreeTemplate[]> {
  const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
    import('three/addons/loaders/GLTFLoader.js'),
    import('three/addons/libs/meshopt_decoder.module.js'),
  ]);
  const base = import.meta.env.BASE_URL;
  const load = async (file: string) => (await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(`${base}models/tree/${file}`)).scene;
  const loads = [
    load('tree.glb').then(root => extractTemplate(withPhong(root), false, true)),
    ...MODEL_VARIANTS.map(file => load(file).then(root => extractTemplate(root, true, true))),
    // The simplified English Oak keeps its own bark.
    load('english-oak.glb').then(root => extractTemplate(root, false, true)),
  ];
  const results = await Promise.allSettled(loads);
  const templates = results.flatMap(result => {
    if (result.status === 'fulfilled') return [result.value];
    console.warn('A seasonal tree model could not be loaded.', result.reason);
    return [];
  });
  if (!templates.length) throw new Error('No tree models could be loaded');
  return templates;
}

/** Instanced imported tree geometry with per-style foliage colors. */
export class TreeModels {
  readonly group = new THREE.Group();
  /** Templates per city style, once that style's Flora trees have loaded. */
  private ready = new Map<CityStyleId, TreeTemplate[]>();
  private templates: TreeTemplate[] | undefined;
  private loading = new Set<CityStyleId>();
  /** The download of the current style's trees, while it lasts. */
  private request: Promise<void> | null = null;
  private placements: readonly TreePlacement[] = [];
  private style: CityStyle | undefined;
  private readonly trunkGeometry = treeTrunkGeometry();
  private readonly trunkMaterial = treeTrunkMaterial();

  /** The ground of the town these stand in, kept for a build that finishes after the download. */
  private ground: HeightField | null = null;

  /** Far from the camera, the same trees drawn as simple low-poly ones instead. */
  private distant = false;
  /** Zoomed out in overview of the active city: also use the low-poly tree canopies. */
  private overviewSimple = false;
  private simple: THREE.Group | null = null;
  /** Near, each tree is drawn as detailed as it looks from the camera. */
  private detail = new PlantDetail('detailed-trees');

  constructor(private onReady: () => void) {
    this.group.name = 'imported-trees';
    this.group.add(this.detail.group);
  }

  /** Call before drawing each frame. */
  prepareDraw(camera: THREE.Camera): void {
    if (!this.distant && !this.overviewSimple) this.detail.update(camera);
  }

  setDistant(distant: boolean): void {
    if (distant === this.distant) return;
    this.distant = distant;
    this.showDetail();
  }

  /** Switch to simple low-poly trees when zoomed far out in the active city overview. */
  setOverviewSimple(simple: boolean): void {
    if (simple === this.overviewSimple) return;
    this.overviewSimple = simple;
    this.showDetail();
  }

  /** Shows the imported trees near, or the simple ones (built the first time) far. */
  private showDetail(): void {
    const useSimple = this.distant || this.overviewSimple;
    this.detail.group.visible = !useSimple;
    if (this.simple) this.simple.visible = useSimple;
    if (!useSimple || this.simple || !this.placements.length || !this.style) return;
    const leaves = this.style.leaves;
    const trees: CountryTree[] = withGround(this.ground, () => this.placements.map(tree => ({
      x: tree.x * CELL_SIZE, y: 0.03 + groundAt(tree.x, tree.z), z: tree.z * CELL_SIZE,
      pine: false, angle: tree.roll * 40, scale: tree.scale * SIMPLE_TREE_SCALE * CELL_SIZE,
      color: leaves[Math.floor(tree.roll * 97) % leaves.length],
    })));
    this.simple = treeMeshes(trees, 'distant-trees', false);
    this.group.add(this.simple);
  }

  rebuild(placements: readonly TreePlacement[], style: CityStyle): boolean {
    this.ground = getGround();
    this.clear();
    this.placements = placements;
    this.style = style;
    const id = styleIdOf(style);
    this.templates = this.ready.get(id);
    if (!placements.length) return Boolean(this.templates);
    if (this.templates) this.build();
    else if (!this.loading.has(id)) {
      this.loading.add(id);
      const request = templatesFor(id).then(templates => {
        this.ready.set(id, templates);
        // The city may have changed style while this one was loading.
        if (!this.style || styleIdOf(this.style) !== id) return;
        this.templates = templates;
        withGround(this.ground, () => this.build());
        this.showDetail();
        this.onReady();
      }).catch(error => console.warn('Imported trees unavailable; keeping procedural trees.', error))
        .finally(() => {
          this.loading.delete(id);
          if (this.request === request) this.request = null;
        });
      this.request = request;
    }
    this.showDetail();
    return Boolean(this.templates);
  }

  /** Resolves once the trees being fetched are drawn (or have failed). */
  whenReady(): Promise<void> {
    return this.request ?? Promise.resolve();
  }

  private build(): void {
    if (!this.templates || !this.style || !this.placements.length) return;
    const transform = new THREE.Object3D();
    const color = new THREE.Color();
    const chosen = this.placements.map(tree => Math.min(this.templates!.length - 1, Math.floor(tree.roll * this.templates!.length)));

    this.templates.forEach((template, modelIndex) => {
      const trees = this.placements.filter((_, index) => chosen[index] === modelIndex);
      if (!trees.length) return;
      const meshes = template.parts.map(part => {
        const material = part.material.clone();
        const mesh = new THREE.InstancedMesh(part.geometry, material, trees.length);
        mesh.name = part.foliage ? 'imported-tree-foliage' : 'imported-tree-detail';
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        trees.forEach((tree, i) => {
          transform.position.set(tree.x * CELL_SIZE, 0.03 + groundAt(tree.x, tree.z), tree.z * CELL_SIZE);
          transform.rotation.set(0, tree.roll * 40, 0);
          transform.scale.setScalar(tree.scale * template.height * CELL_SIZE);
          transform.updateMatrix();
          mesh.setMatrixAt(i, transform.matrix);
          if (part.foliage && !template.tint) {
            // Natural colours, with a little light-and-shade variation between trees.
            mesh.setColorAt(i, color.setScalar(0.9 + ((tree.roll * 31) % 1) * 0.16));
          } else if (part.foliage) {
            const palette = this.style!.leaves;
            const shade = 0.88 + ((tree.roll * 31) % 1) * 0.24;
            mesh.setColorAt(i, color.setHex(palette[Math.floor(tree.roll * 97) % palette.length]).multiplyScalar(shade));
          }
        });
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        return { mesh, foliage: part.foliage };
      });

      if (template.proceduralTrunk) {
        const trunks = new THREE.InstancedMesh(this.trunkGeometry, this.trunkMaterial, trees.length);
        trunks.name = 'imported-tree-wood';
        trunks.castShadow = trunks.receiveShadow = true;
        trees.forEach((tree, i) => {
          transform.position.set(tree.x * CELL_SIZE, 0.03 + groundAt(tree.x, tree.z), tree.z * CELL_SIZE);
          transform.rotation.set(0, tree.roll * 40, 0);
          transform.scale.setScalar(tree.scale * CELL_SIZE);
          transform.updateMatrix();
          trunks.setMatrixAt(i, transform.matrix);
        });
        trunks.instanceMatrix.needsUpdate = true;
        meshes.push({ mesh: trunks, foliage: false });
      }
      this.detail.add(meshes);
    });
  }

  clear(): void {
    if (this.simple) {
      this.group.remove(this.simple);
      disposeTreeMeshes(this.simple);
      this.simple = null;
    }
    for (const child of this.detail.group.children) {
      const { material } = child as THREE.InstancedMesh;
      if (material !== this.trunkMaterial) (material as THREE.Material).dispose();
    }
    this.detail.clear();
    this.placements = [];
  }
}
