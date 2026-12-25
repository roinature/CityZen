import * as THREE from 'three';

let template: THREE.Group | undefined;
let pending: Promise<void> | undefined;

/** Keep the source cached; each vessel owns its geometry and materials. */
export function loadCargoShip(): Promise<void> {
  if (template) return Promise.resolve();
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/cargo-ship/cargo-ship.glb`);
    if (!gltf.scene.getObjectByProperty('isMesh', true)) throw new Error('Cargo ship contains no geometry');
    template = gltf.scene;
  }).catch(error => { pending = undefined; throw error; });
}

export const CARGO_BAY_NAMES = ['freight-bay-forward', 'freight-bay-aft'] as const;
export const FREIGHT_LOAD_HEIGHT = .098;

/** Detach two complete top-tier boxes from the supplied ship's baked geometry. */
const DECK_LOADS = [
  { material: 'acmat_13', minX: .23497, maxX: .26681, x: .25089 },
  { material: 'acmat_17', minX: -.21403, maxX: -.18219, x: -.198105 },
] as const;

function extractDeckLoad(geometry: THREE.BufferGeometry, minX: number, maxX: number): THREE.BufferGeometry | null {
  const { index } = geometry;
  if (!index) return null;
  const positions = geometry.getAttribute('position');
  const hull: number[] = [], load: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const face = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    const target = face.every(vertex => positions.getY(vertex) > .1065
      && positions.getX(vertex) >= minX && positions.getX(vertex) <= maxX) ? load : hull;
    target.push(...face);
  }
  if (!load.length) return null;
  const detached = geometry.clone().setIndex(load).toNonIndexed();
  // Bounds must describe the box rather than the shared vertices of the other stacks.
  geometry.setIndex(hull);
  return detached;
}

export function createCargoShip(length: number): THREE.Group | null {
  if (!template) return null;
  const group = new THREE.Group();
  group.name = 'cargo-ship-09-variant-b';
  template.updateMatrixWorld(true);
  template.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld);
    const material = Array.isArray(child.material)
      ? child.material.map(m => m.clone()) : child.material.clone();
    const number = DECK_LOADS.findIndex(load => !Array.isArray(material) && material.name === load.material);
    if (number >= 0 && !Array.isArray(material)) {
      const load = DECK_LOADS[number];
      const payload = extractDeckLoad(geometry, load.minX, load.maxX);
      if (payload) {
        const bay = new THREE.Group();
        bay.name = CARGO_BAY_NAMES[number];
        bay.position.set(load.x * length, .10657 * length, .002486 * length);
        bay.rotation.y = Math.PI / 2;
        const box = new THREE.Mesh(payload.translate(-load.x, -.10657, -.002486)
          .rotateY(-Math.PI / 2).scale(length, length, length), material.clone());
        box.name = 'freight-container';
        box.receiveShadow = true;
        bay.add(box);
        group.add(bay);
      }
    }
    const mesh = new THREE.Mesh(geometry.scale(length, length, length), material);
    mesh.receiveShadow = true;
    group.add(mesh);
  });
  return group;
}
