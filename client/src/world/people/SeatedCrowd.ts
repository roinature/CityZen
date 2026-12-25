import * as THREE from 'three';
import { HUMAN_HEIGHT } from '../HumanScale.js';
import { loadPeople, type People } from './PeopleFigures.js';
import type { SeatedPart } from './SeatedWorkers.js';

/** One of the crowd's people, sitting in a car as a driver or a passenger. */
export type SeatedPerson = Record<'driver' | 'passenger', SeatedPart>;
export interface SeatedCrowd { adults: SeatedPerson[]; children: SeatedPerson[] }

let crowd: SeatedCrowd | 'failed' | undefined;
let loading = false;

/**
 * The people in ordinary traffic: the sidewalk crowd's Rocketbox adults and
 * children, each posed once in the seated frames their bake carries and turned
 * into static meshes the fleet shares and batches. `height` is the standing
 * height of the crowd's reference adult, in the caller's units. Undefined while
 * the pack loads; 'failed' if it never will.
 */
export function seatedCrowd(height: number): SeatedCrowd | 'failed' | undefined {
  if (crowd || loading) return crowd;
  loading = true;
  // The crowd loads the pack at this height: the loader keeps whichever height asks first.
  loadPeople(HUMAN_HEIGHT, 'rocketbox-crowd')
    .then(people => { crowd = bakeSeatedCrowd(people, height); })
    .catch(error => {
      console.warn('Seated crowd unavailable', error);
      crowd = 'failed';
    })
    .finally(() => { loading = false; });
  return undefined;
}

export function bakeSeatedCrowd(people: People, height: number): SeatedCrowd {
  const out: SeatedCrowd = { adults: [], children: [] };
  people.data.figures.forEach((figure, index) => {
    const seats = people.data.bodies[figure.body].seated;
    if (!seats) return;
    const material = new THREE.MeshStandardMaterial({
      name: `occupant-${figure.name}`,
      map: people.textures[figure.texture ?? figure.body] ?? null, roughness: .82, metalness: 0, side: THREE.DoubleSide,
      // Hair is cut out of cards.
      alphaTest: .4,
    });
    const person = Object.fromEntries((['driver', 'passenger'] as const).map(seat =>
      [seat, { geometry: bakeSeatedFigure(people, index, seats[seat], height), material }])) as SeatedPerson;
    (figure.child ? out.children : out.adults).push(person);
  });
  return out;
}

/** A crowd figure skinned on the CPU by one row of its body's bone matrices, scaled so the reference adult is `height` tall. */
export function bakeSeatedFigure(people: People, index: number, row: number, height: number): THREE.BufferGeometry {
  const { data, bin } = people;
  const figure = data.figures[index];
  const n = figure.vertices, bones = data.bones;
  const matrices = new Uint16Array(bin, data.bodies[figure.body].bones + row * bones * 12 * 2, bones * 12);
  const m = Float32Array.from(matrices, THREE.DataUtils.fromHalfFloat);
  const positionIn = new Float32Array(bin, figure.position, n * 3);
  const normalIn = new Int8Array(bin, figure.normal, n * 4);
  const joints = new Uint8Array(bin, figure.joints, n * 4), weights = new Uint8Array(bin, figure.weights, n * 4);
  const scale = height / data.height;
  const positions = new Float32Array(n * 3), normals = new Float32Array(n * 3);
  for (let v = 0; v < n; v++) {
    const px = positionIn[v * 3], py = positionIn[v * 3 + 1], pz = positionIn[v * 3 + 2];
    const nx = normalIn[v * 4] / 127, ny = normalIn[v * 4 + 1] / 127, nz = normalIn[v * 4 + 2] / 127;
    let x = 0, y = 0, z = 0, a = 0, b = 0, c = 0;
    for (let k = 0; k < 4; k++) {
      const w = weights[v * 4 + k] / 255;
      if (!w) continue;
      const e = joints[v * 4 + k] * 12;
      x += w * (m[e] * px + m[e + 1] * py + m[e + 2] * pz + m[e + 3]);
      y += w * (m[e + 4] * px + m[e + 5] * py + m[e + 6] * pz + m[e + 7]);
      z += w * (m[e + 8] * px + m[e + 9] * py + m[e + 10] * pz + m[e + 11]);
      a += w * (m[e] * nx + m[e + 1] * ny + m[e + 2] * nz);
      b += w * (m[e + 4] * nx + m[e + 5] * ny + m[e + 6] * nz);
      c += w * (m[e + 8] * nx + m[e + 9] * ny + m[e + 10] * nz);
    }
    // The crowd faces +Z; cars face +X: a quarter turn about Y takes (x, z) to (z, -x).
    positions[v * 3] = z * scale; positions[v * 3 + 1] = y * scale; positions[v * 3 + 2] = -x * scale;
    const length = Math.hypot(a, b, c) || 1;
    normals[v * 3] = c / length; normals[v * 3 + 1] = b / length; normals[v * 3 + 2] = -a / length;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(bin, figure.uv, n * 2).slice(), 2));
  geometry.setIndex(new THREE.BufferAttribute(figure.indexType === 'u16'
    ? new Uint16Array(bin, figure.index, figure.indexCount).slice()
    : new Uint32Array(bin, figure.index, figure.indexCount).slice(), 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}
