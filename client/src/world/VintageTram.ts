import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';

/** Cells per unit of the unit-length model: its cars come out as long and wide as the old tram. */
const SCALE = 1.25;
/** The model is one mesh. It is cut here, in the bellows between its two cars, so it can bend in curves. */
const JOINT = .022;
/** The space between the cars, just inside their ends, in the model's own units. */
const BELLOWS = { radius: .066, bottom: .05, top: .222 };
/** Middle of each car, front first, in the model's own units. */
const MIDDLES = [.261, -.235];
export const VINTAGE_TRAM_OFFSETS: readonly number[] = MIDDLES.map(x => (MIDDLES[0] - x) * SCALE);

interface Part { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial }
let sections: Part[][] | undefined;
let pending: Promise<void> | undefined;

export function loadVintageTram(): Promise<void> {
  if (sections) return Promise.resolve();
  return pending ??= Promise.all([
    import('three/addons/loaders/GLTFLoader.js'),
    import('three/addons/libs/meshopt_decoder.module.js'),
  ]).then(async ([{ GLTFLoader }, { MeshoptDecoder }]) => {
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(`${import.meta.env.BASE_URL}models/tripo-vehicles/vintage-tram.glb`);
    gltf.scene.updateMatrixWorld(true);
    const loaded: Part[][] = [[], []];
    gltf.scene.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      const whole = child.geometry.clone().applyMatrix4(child.matrixWorld);
      child.geometry.dispose();
      splitAt(whole, JOINT).forEach((geometry, i) => {
        geometry.translate(-MIDDLES[i], 0, 0).scale(SCALE, SCALE, SCALE).translate(0, 0.045, 0);
        loaded[i].push({ geometry, material: child.material as THREE.MeshStandardMaterial });
      });
    });
    if (loaded.some(parts => !parts.length)) throw new Error('Vintage tram contains no geometry');
    // A drum in the bellows at the cut end of each car closes the gap that opens between them in a curve.
    const bellows = new THREE.MeshStandardMaterial({ name: 'vintage-tram-bellows', color: 0x1d1c1b, roughness: .95 });
    loaded.forEach((parts, i) => {
      const drum = new THREE.CylinderGeometry(BELLOWS.radius, BELLOWS.radius, BELLOWS.top - BELLOWS.bottom, 20)
        .translate(JOINT - MIDDLES[i], (BELLOWS.top + BELLOWS.bottom) / 2, 0).scale(SCALE, SCALE, SCALE).translate(0, 0.045, 0);
      parts.push({ geometry: drum, material: bellows });
    });
    sections = loaded;
  }).catch(error => { pending = undefined; throw error; });
}

/** The triangles ahead of `x`, then those behind it, each with only its own vertices. */
export function splitAt(geometry: THREE.BufferGeometry, x: number): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const index = geometry.index!, position = geometry.attributes.position;
  const sides: [number[], number[]] = [[], []];
  for (let i = 0; i < index.count; i += 3) {
    const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    const middle = corners.reduce((sum, v) => sum + position.getX(v), 0) / 3;
    sides[middle >= x ? 0 : 1].push(...corners);
  }
  return sides.map(corners => {
    const used = [...new Set(corners)], place = new Map(used.map((v, i) => [v, i]));
    const part = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(geometry.attributes)) {
      const { itemSize } = attribute, array = new Float32Array(used.length * itemSize);
      used.forEach((v, i) => { for (let k = 0; k < itemSize; k++) array[i * itemSize + k] = attribute.getComponent(v, k); });
      part.setAttribute(name, new THREE.BufferAttribute(array, itemSize));
    }
    part.setIndex(corners.map(v => place.get(v)!));
    return part;
  }) as [THREE.BufferGeometry, THREE.BufferGeometry];
}

interface VintageTramCar {
  mesh: THREE.Group;
  windowMats: THREE.MeshStandardMaterial[];
  lampMat: null;
  reverse(): void;
  dispose(): void;
}

/** One of the two cars; its windows and lamps are painted on, so nothing on it lights up. */
export function createVintageTramCar(index: number): VintageTramCar | null {
  if (!sections) return null;
  const mesh = new THREE.Group(); mesh.name = 'vintage-tram-car';
  const body = new THREE.Group(); mesh.add(body);
  for (const { geometry, material } of sections[index]) {
    const part = new THREE.Mesh(geometry, material); part.receiveShadow = true;
    body.add(part);
  }
  mesh.scale.setScalar(CELL_SIZE);
  return { mesh, windowMats: [], lampMat: null,
    reverse: () => { body.rotation.y = body.rotation.y ? 0 : Math.PI; },
    dispose: () => {}, // The loader owns the shared geometry and materials.
  };
}
