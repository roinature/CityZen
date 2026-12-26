import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CityStyle } from './CityStyle.js';
import { PACKED_UNIT, PARK_PARTS } from './SculptureParkModules.js';

type Part = keyof typeof PARK_PARTS;

/** One draw call each. */
const MATERIALS = {
  matte: { roughness: 0.9, metalness: 0 },
  polished: { roughness: 0.38, metalness: 0.05 },
  metal: { roughness: 0.25, metalness: 0.25 },
};

const box = (x: number, z: number, w: number, d: number, top: number, walkable?: boolean) => ({ x, z, w, d, top, walkable });
/** The same box on each of the four paths, given for the one toward +z. */
const onEachPath = (x: number, z: number, w: number, d: number, top: number, walkable?: boolean) => [
  box(x, z, w, d, top, walkable), box(-x, -z, w, d, top, walkable),
  box(z, -x, d, w, top, walkable), box(-z, x, d, w, top, walkable),
];

/** What stands in a walker's way, in cells. People pass between the works and under the trees. */
const COLLISION = [
  box(0, 0, 0.7, 0.7, 0.045, true),
  ...onEachPath(0, 0.68, 0.2, 0.64, 0.044, true),
  box(0, 0, 0.42, 0.42, 0.72),
  box(-0.4, 0.4, 0.2, 0.2, 0.36), box(0.4, 0.4, 0.2, 0.2, 0.31),
  box(-0.4, -0.4, 0.2, 0.13, 0.27), box(0.4, -0.4, 0.15, 0.1, 0.33),
  ...onEachPath(0.205, 0.74, 0.045, 0.34, 0.085),
  ...onEachPath(0.152, 0.74, 0.036, 0.15, 0.105),
  ...[-0.72, 0.72].flatMap(x => [-0.72, 0.72].map(z => box(x, z, 0.07, 0.07, 0.55))),
];

const cache = new Map<Part, THREE.BufferGeometry>();

/** Unpacks a part modelled in sculpture-park.pipe. */
function partGeometry(part: Part): THREE.BufferGeometry {
  let geometry = cache.get(part);
  if (!geometry) {
    const { data, crease } = PARK_PARTS[part];
    const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
    const view = new DataView(bytes.buffer);
    const positions = new Float32Array(bytes.length / 2);
    for (let i = 0; i < positions.length; i++) positions[i] = view.getInt16(i * 2, true) / PACKED_UNIT;
    geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(positions, 3));
    // Unshared corners, so faces stay flat unless creased normals blend them.
    if (crease) geometry = toCreasedNormals(geometry, THREE.MathUtils.degToRad(crease));
    else geometry.computeVertexNormals();
    cache.set(part, geometry);
  }
  return geometry;
}

/** The park's works, paths and planting, on the lawn slab the service model lays. Fronts +z, one unit per cell. */
export function createSculpturePark(style: CityStyle, accent: number): THREE.Group {
  const tints: Partial<Record<Part, THREE.Color>> = {
    paths: new THREE.Color(style.walk),
    paving: new THREE.Color(style.walk).multiplyScalar(0.55),
    leaves_a: new THREE.Color(style.leaves[0]),
    leaves_b: new THREE.Color(style.leaves[1]),
    violet: new THREE.Color(accent),
  };
  const group = new THREE.Group();
  group.name = 'sculpture-park';
  group.userData.collisionBoxes = COLLISION;
  for (const [name, look] of Object.entries(MATERIALS)) {
    const geometries = (Object.keys(PARK_PARTS) as Part[]).filter(part => PARK_PARTS[part].material === name).map(part => {
      const geometry = partGeometry(part).clone();
      const color = tints[part]?.toArray() ?? PARK_PARTS[part].color!;
      const colors = new Float32Array(geometry.attributes.position.count * 3);
      for (let i = 0; i < colors.length; i++) colors[i] = color[i % 3];
      return geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    });
    const mesh = new THREE.Mesh(mergeGeometries(geometries), new THREE.MeshStandardMaterial({ vertexColors: true, ...look }));
    mesh.name = `sculpture-park-${name}`;
    mesh.castShadow = mesh.receiveShadow = true;
    // Spread over the lot: the group's collision boxes stand in for it.
    mesh.userData.passable = true;
    group.add(mesh);
  }
  return group;
}
