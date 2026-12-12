import * as THREE from 'three';
import { CELL_SIZE, type HeightField } from '@cityzen/shared';
import type { CityStyle } from './CityStyle.js';
import { getGround, groundAt, withGround } from './ground.js';
import { disposeTreeMeshes, treeMeshes, type CountryTree } from './countryTrees.js';

/** A simple tree's size for an imported tree of scale 1: about as tall and wide. */
const SIMPLE_TREE_SCALE = 0.4;

export interface TreePlacement {
  x: number;
  z: number;
  scale: number;
  roll: number;
}

interface TreePart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  foliage: boolean;
}

interface TreeTemplate {
  parts: TreePart[];
  proceduralTrunk: boolean;
}

const MODEL_VARIANTS = [
  'melaleuca-1.glb', 'melaleuca-2.glb', 'melaleuca-3.glb',
  'melaleuca-4.glb', 'melaleuca-5.glb', 'melaleuca-6.glb',
];

let templateRequest: Promise<TreeTemplate[]> | undefined;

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

function extractTemplate(root: THREE.Object3D, clearExternalMaps: boolean, proceduralTrunk: boolean, keepNormals = false): TreeTemplate {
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
      if (clearExternalMaps) {
        const untextured = material as THREE.MeshStandardMaterial;
        // The FBX references image files that were not supplied with the model.
        untextured.map = null;
        untextured.alphaMap = null;
        untextured.normalMap = null;
        untextured.bumpMap = null;
      }
      if (foliage && 'color' in material) (material as THREE.MeshStandardMaterial).color.set(0xffffff);
      parts.push({ geometry, material, foliage });
    }
  });

  if (!parts.length) throw new Error('Tree model contains no mesh geometry');
  return { parts, proceduralTrunk };
}

async function loadTreeTemplates(): Promise<TreeTemplate[]> {
  const [{ FBXLoader }, { GLTFLoader }] = await Promise.all([
    import('three/addons/loaders/FBXLoader.js'),
    import('three/addons/loaders/GLTFLoader.js'),
  ]);
  const base = import.meta.env.BASE_URL;
  const loads = [
    new FBXLoader().loadAsync(`${base}models/tree/tree.fbx`).then(root => extractTemplate(root, true, false)),
    ...MODEL_VARIANTS.map(file => new GLTFLoader().loadAsync(`${base}models/tree/${file}`)
      .then(gltf => extractTemplate(gltf.scene, false, true))),
    // The simplified English Oak keeps its own bark; its smooth normals are kept.
    new GLTFLoader().loadAsync(`${base}models/tree/english-oak.glb`).then(gltf => extractTemplate(gltf.scene, false, false, true)),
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
  private templates: TreeTemplate[] | undefined;
  private loading = false;
  private placements: readonly TreePlacement[] = [];
  private style: CityStyle | undefined;
  private readonly trunkGeometry = new THREE.CylinderGeometry(0.026, 0.042, 0.44, 6).translate(0, 0.22, 0);
  private readonly trunkMaterial = new THREE.MeshStandardMaterial({ color: 0x5c4028, roughness: 0.96 });

  /** The ground of the town these stand in, kept for a build that finishes after the download. */
  private ground: HeightField | null = null;

  /** Far from the camera, the same trees drawn as simple low-poly ones instead. */
  private distant = false;
  private simple: THREE.Group | null = null;

  constructor(private onReady: () => void) { this.group.name = 'imported-trees'; }

  setDistant(distant: boolean): void {
    if (distant === this.distant) return;
    this.distant = distant;
    this.showDetail();
  }

  /** Shows the imported trees near, or the simple ones (built the first time) far. */
  private showDetail(): void {
    for (const child of this.group.children) child.visible = child === this.simple ? this.distant : !this.distant;
    if (!this.distant || this.simple || !this.placements.length || !this.style) return;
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
    if (!placements.length) return Boolean(this.templates);
    if (this.templates) this.build();
    else if (!this.loading) {
      this.loading = true;
      void loadTreeTemplates().then(templates => {
        this.templates = templates;
        withGround(this.ground, () => this.build());
        this.showDetail();
        this.onReady();
      }).catch(error => console.warn('Imported trees unavailable; keeping procedural trees.', error))
        .finally(() => { this.loading = false; });
    }
    this.showDetail();
    return Boolean(this.templates);
  }

  private build(): void {
    if (!this.templates || !this.style || !this.placements.length) return;
    const transform = new THREE.Object3D();
    const color = new THREE.Color();
    const chosen = this.placements.map(tree => Math.min(this.templates!.length - 1, Math.floor(tree.roll * this.templates!.length)));

    this.templates.forEach((template, modelIndex) => {
      const trees = this.placements.filter((_, index) => chosen[index] === modelIndex);
      if (!trees.length) return;
      for (const part of template.parts) {
        const material = part.material.clone();
        const mesh = new THREE.InstancedMesh(part.geometry, material, trees.length);
        mesh.name = part.foliage ? 'imported-tree-foliage' : 'imported-tree-detail';
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        trees.forEach((tree, i) => {
          transform.position.set(tree.x * CELL_SIZE, 0.03 + groundAt(tree.x, tree.z), tree.z * CELL_SIZE);
          transform.rotation.set(0, tree.roll * 40, 0);
          transform.scale.setScalar(tree.scale * CELL_SIZE);
          transform.updateMatrix();
          mesh.setMatrixAt(i, transform.matrix);
          if (part.foliage) {
            const palette = this.style!.leaves;
            const shade = 0.88 + ((tree.roll * 31) % 1) * 0.24;
            mesh.setColorAt(i, color.setHex(palette[Math.floor(tree.roll * 97) % palette.length]).multiplyScalar(shade));
          }
        });
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        this.group.add(mesh);
      }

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
        this.group.add(trunks);
      }
    });
  }

  clear(): void {
    if (this.simple) {
      this.group.remove(this.simple);
      disposeTreeMeshes(this.simple);
      this.simple = null;
    }
    for (const child of [...this.group.children]) {
      this.group.remove(child);
      if (child instanceof THREE.InstancedMesh) {
        if (child.material !== this.trunkMaterial) (child.material as THREE.Material).dispose();
        child.dispose();
      }
    }
    this.placements = [];
  }
}
