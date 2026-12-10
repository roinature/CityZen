import * as THREE from 'three';

const GROUND_Y = -0.06;
const smooth = (distance: number, width: number) => {
  const t = THREE.MathUtils.clamp(distance / width, 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * The landscape is SCALE plots across, centred on the town; the town and the
 * eight tiles around it (where neighbouring towns stand) stay level.
 */
const SCALE = 8;
const LEVEL_TILES = 1;

/** Keep the town, its neighbouring tiles and its entrance level, blending into the original hills. */
export function countrysideHeight(x: number, z: number, originalY: number, size: number, entranceX: number): number {
  const reach = size * LEVEL_TILES;
  const plotDistance = Math.max(-x - reach, x - size - reach, -z - reach, z - size - reach) - 4;
  const roadDistance = z >= size - 8 ? Math.abs(x - entranceX) - 4 : Infinity;
  const relief = smooth(Math.min(plotDistance, roadDistance), 20);
  const half = size * SCALE / 2;
  const edgeDistance = Math.min(x - size / 2 + half, size / 2 + half - x, z - size / 2 + half, size / 2 + half - z);
  return GROUND_Y + (originalY - GROUND_Y) * relief * smooth(edgeDistance, 12);
}

/** Load the supplied landscape without changing the simulation's flat build grid. */
export async function loadCountryside(size: number, entranceX: number): Promise<{ group: THREE.Group; grass: THREE.Texture }> {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/terrapoly-plains/plains.glb`);
  const sourceTerrain = scene.getObjectByName('Plain_1_Terrain') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> | undefined;
  if (!sourceTerrain?.isMesh || !sourceTerrain.material.map) throw new Error('Countryside terrain or texture is missing');
  scene.updateMatrixWorld(true);
  const group = new THREE.Group();
  group.name = 'terrapoly-countryside';
  // A 512-unit landscape surrounds the 64-unit city and its neighbouring tiles.
  // Keep vertical relief modest so the hills remain scenery instead of obscuring
  // the city overview.
  const transform = new THREE.Matrix4().compose(
    new THREE.Vector3(size / 2, GROUND_Y - new THREE.Box3().setFromObject(sourceTerrain).min.y * 0.85, size / 2),
    new THREE.Quaternion(), new THREE.Vector3(size * SCALE / 100, 0.85, size * SCALE / 100),
  );
  const geometry = sourceTerrain.geometry.clone().applyMatrix4(sourceTerrain.matrixWorld).applyMatrix4(transform);
  // Sample the unmodified terrain when moving trees/rocks onto the graded land.
  const original = new THREE.Mesh(geometry.clone(), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const ray = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  const sample = (x: number, z: number) => {
    ray.set(new THREE.Vector3(x, 1000, z), down);
    return ray.intersectObject(original, false)[0]?.point.y ?? GROUND_Y;
  };
  const positions = geometry.getAttribute('position');
  for (let i = 0; i < positions.count; i++) {
    positions.setY(i, countrysideHeight(positions.getX(i), positions.getZ(i), positions.getY(i), size, entranceX));
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const ground = new THREE.Mesh(geometry, sourceTerrain.material);
  ground.name = 'countryside-hills';
  ground.receiveShadow = true;
  ground.castShadow = true;
  group.add(ground);

  for (const name of ['Plain_1_Trees', 'Plain_1_Rocks']) {
    const source = scene.getObjectByName(name) as THREE.Mesh | undefined;
    if (!source?.isMesh) continue;
    const props = source.geometry.clone().applyMatrix4(source.matrixWorld).applyMatrix4(transform);
    const position = props.getAttribute('position');
    const indices = props.getIndex()!;
    // Connected components let us move each solid prop rigidly, rather than
    // stretching trunks and rocks when the terrain beneath them is flattened.
    const parent = Array.from({ length: position.count }, (_, i) => i);
    const root = (i: number): number => {
      while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; }
      return i;
    };
    for (let i = 0; i < indices.count; i += 3) {
      const a = root(indices.getX(i));
      parent[root(indices.getX(i + 1))] = a;
      parent[root(indices.getX(i + 2))] = a;
    }
    const parts = new Map<number, number[]>();
    for (let i = 0; i < position.count; i++) {
      const id = root(i);
      if (!parts.has(id)) parts.set(id, []);
      parts.get(id)!.push(i);
    }
    const removed = new Set<number>();
    const point = new THREE.Vector3();
    for (const [id, vertices] of parts) {
      const bounds = new THREE.Box3();
      for (const i of vertices) bounds.expandByPoint(point.fromBufferAttribute(position, i));
      const { x, z } = bounds.getCenter(new THREE.Vector3());
      const reach = size * LEVEL_TILES + 4;
      const touchesCity = bounds.max.x > -reach && bounds.min.x < size + reach && bounds.max.z > -reach && bounds.min.z < size + reach;
      const touchesRoad = bounds.max.z > size && bounds.max.x > entranceX - 4 && bounds.min.x < entranceX + 4;
      if (touchesCity || touchesRoad) { removed.add(id); continue; }
      const oldY = sample(x, z);
      const shift = countrysideHeight(x, z, oldY, size, entranceX) - oldY;
      const propScale = 0.85 / (size * SCALE / 100);
      for (const i of vertices) {
        position.setXYZ(i, x + (position.getX(i) - x) * propScale, position.getY(i) + shift, z + (position.getZ(i) - z) * propScale);
      }
    }
    const kept: number[] = [];
    for (let i = 0; i < indices.count; i += 3) {
      if (!removed.has(root(indices.getX(i)))) kept.push(indices.getX(i), indices.getX(i + 1), indices.getX(i + 2));
    }
    props.setIndex(kept);
    props.computeVertexNormals();
    props.computeBoundingBox();
    props.computeBoundingSphere();
    const mesh = new THREE.Mesh(props, source.material);
    mesh.name = name === 'Plain_1_Trees' ? 'countryside-model-trees' : 'countryside-model-rocks';
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  original.geometry.dispose();
  (original.material as THREE.Material).dispose();
  // The supplied water plane is entirely below its land mesh; omit it so its
  // square edges cannot show through the graded city or entrance corridor.
  const grass = sourceTerrain.material.map.clone();
  // PlaneGeometry's V axis runs opposite to the source terrain's Z axis.
  grass.repeat.set(1 / SCALE, -1 / SCALE);
  grass.offset.set(0.5 - 0.5 / SCALE, 0.5 + 0.5 / SCALE);
  scene.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    object.geometry.dispose();
    if (object.name === 'Plain_1_Water') {
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) material.dispose();
    }
  });
  return { group, grass };
}
