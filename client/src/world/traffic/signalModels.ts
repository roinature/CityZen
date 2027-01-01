import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { StreetModelId } from '../StreetModels.js';
import type { Light } from './TrafficLights.js';

export type SignalId = Extract<StreetModelId, `signal-${string}`>;

interface Lens { x: number; y: number; z: number; radius: number; color: Light }
interface Figure { x: number; y: number; z: number; w: number; h: number; walking: boolean }
/** A box of the plain copy drawn far off: its middle, its size, and a spot on the model to take its color from. */
type FarBox = [middle: [number, number, number], size: [number, number, number], color: [number, number, number]];

interface SignalSpec {
  height: number;
  /** Where the pole stands, as the models are centred on all they hold. */
  pole: [x: number, z: number];
  lenses: readonly Lens[];
  figures: readonly Figure[];
  far: readonly FarBox[];
}

const lenses = (x: number, z: number, radius: number, heights: [red: number, yellow: number, green: number]): Lens[] =>
  heights.map((y, i) => ({ x, y, z, radius, color: (['red', 'yellow', 'green'] as const)[i] }));

/** Measured on the prepared models, in metres: the lamps are only painted on, so the working ones go over them. */
export const SIGNALS: Record<SignalId, SignalSpec> = {
  'signal-arm': {
    height: 5.6, pole: [1.37, -0.3],
    lenses: [...lenses(-1.425, 0.375, 0.1, [5.36, 5.07, 4.8]), ...lenses(0.79, -0.22, 0.1, [3.05, 2.77, 2.5])],
    figures: [{ x: 1.1, y: 2.5, z: -0.125, w: 0.2, h: 0.23, walking: false }, { x: 1.1, y: 2.23, z: -0.12, w: 0.2, h: 0.2, walking: true }],
    far: [
      [[1.37, 2.7, -0.3], [0.17, 5.4, 0.17], [1.37, 1.5, -0.2]],
      [[-0.05, 4.9, -0.05], [2.7, 0.1, 0.1], [1.37, 1.5, -0.2]],
      [[-1.43, 4.96, 0.27], [0.27, 1.25, 0.16], [-1.6, 4.5, 0.36]],
      [[0.79, 2.65, -0.32], [0.27, 1.05, 0.16], [0.79, 2.9, -0.24]],
    ],
  },
  'signal-post': {
    height: 4.4, pole: [-0.04, -0.24],
    lenses: lenses(-0.035, 0.13, 0.112, [3, 2.71, 2.44]),
    figures: [],
    far: [
      [[-0.04, 2.2, -0.24], [0.14, 4.4, 0.14], [-0.04, 1.3, -0.14]],
      [[-0.03, 2.72, 0], [0.28, 0.82, 0.24], [-0.15, 2.86, 0.12]],
      [[-0.04, 3.6, -0.13], [0.44, 0.75, 0.03], [-0.2, 3.3, -0.1]],
    ],
  },
  'signal-walk': {
    height: 3.4, pole: [0.18, -0.02],
    lenses: [],
    figures: [{ x: -0.25, y: 2.56, z: 0.04, w: 0.28, h: 0.28, walking: false }, { x: -0.25, y: 2.175, z: 0.035, w: 0.28, h: 0.27, walking: true }],
    far: [
      [[0.18, 1.7, -0.02], [0.14, 3.4, 0.14], [0.2, 1.5, 0.05]],
      [[-0.25, 2.37, -0.06], [0.4, 0.75, 0.16], [-0.42, 2.37, 0.03]],
    ],
  },
};

/** A lens of radius 1, bulging 1 towards +Z. */
export const lampGeometry = (): THREE.BufferGeometry =>
  new THREE.SphereGeometry(1, 12, 3, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2);

/** A person standing or walking on a dark panel of 1 by 1, facing +Z. The figure takes the instance's color. */
export function figureGeometry(walking: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (geometry: THREE.BufferGeometry, shade: number) => {
    const color = new Float32Array(geometry.getAttribute('position').count * 3).fill(shade);
    parts.push(geometry.setAttribute('color', new THREE.BufferAttribute(color, 3)));
  };
  const limb = (x: number, y: number, length: number, lean: number, width = 0.1) =>
    add(new THREE.PlaneGeometry(width, length).translate(0, -length / 2, 0).rotateZ(lean).translate(x, y, 0.01), 1);
  add(new THREE.PlaneGeometry(1, 1), 0.06);
  add(new THREE.CircleGeometry(0.085, 10).translate(0, 0.34, 0.01), 1);
  limb(0, 0.23, 0.32, 0, 0.18);
  const stride = walking ? 0.42 : 0;
  limb(walking ? 0 : -0.055, -0.07, 0.36, -stride);
  limb(walking ? 0 : 0.055, -0.07, 0.36, stride);
  limb(-0.11, 0.22, 0.3, walking ? -0.6 : -0.08, 0.07);
  limb(0.11, 0.22, 0.3, walking ? 0.6 : 0.08, 0.07);
  const out = mergeGeometries(parts)!;
  for (const part of parts) part.dispose();
  return out;
}

const plain = new Map<SignalId, THREE.BufferGeometry>();

/** A few boxes in the model's own colors, for where it is only some pixels wide. Made once. */
export function farSignal(id: SignalId, model: THREE.BufferGeometry): THREE.BufferGeometry {
  let out = plain.get(id);
  if (out) return out;
  const position = model.getAttribute('position'), uv = model.getAttribute('uv');
  const at = new THREE.Vector3(), spot = new THREE.Vector3();
  const boxes = SIGNALS[id].far.map(([middle, size, color]) => {
    spot.set(...color);
    let nearest = 0, best = Infinity;
    for (let i = 0; i < position.count; i++) {
      const d = at.fromBufferAttribute(position, i).distanceToSquared(spot);
      if (d < best) { best = d; nearest = i; }
    }
    const box = new THREE.BoxGeometry(...size).translate(...middle), to = box.getAttribute('uv');
    for (let i = 0; i < to.count; i++) to.setXY(i, uv.getX(nearest), uv.getY(nearest));
    return box;
  });
  out = mergeGeometries(boxes)!;
  for (const box of boxes) box.dispose();
  plain.set(id, out);
  return out;
}
