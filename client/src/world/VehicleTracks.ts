import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Closed belt centreline in the GLB's coordinates; +X is the vehicle's nose. */
export interface TrackBeltSpec {
  path: Array<[number, number]>;
  zCenters: number[];
  width: number;
  thickness: number;
  links: number;
}
interface TrackBelt {
  phase: number;
  z: number;
  links: THREE.Mesh[];
}
interface TrackPrototype {
  curve: THREE.CatmullRomCurve3;
  length: number;
  geometry: THREE.BufferGeometry;
}
const prototypes = new WeakMap<TrackBeltSpec, TrackPrototype>();
const material = new THREE.MeshStandardMaterial({ name: 'moving-track-steel', color: 0xffffff, roughness: .83, metalness: .48, vertexColors: true });

function prototypeFor(spec: TrackBeltSpec): TrackPrototype {
  const cached = prototypes.get(spec);
  if (cached) return cached;
  const curve = new THREE.CatmullRomCurve3(spec.path.map(([x, y]) => new THREE.Vector3(x, y, 0)), true, 'centripetal');
  curve.arcLengthDivisions = 1024;
  const length = curve.getLength(), pitch = length / spec.links;
  const pieces: THREE.BufferGeometry[] = [];
  const add = (geometry: THREE.BufferGeometry, color: number) => {
    const rgb = new THREE.Color(color), colors = new Float32Array(geometry.getAttribute('position').count * 3);
    for (let i = 0; i < colors.length; i += 3) { colors[i] = rgb.r; colors[i + 1] = rgb.g; colors[i + 2] = rgb.b; }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    pieces.push(geometry);
  };
  add(new THREE.BoxGeometry(pitch * .94, spec.thickness, spec.width), 0x45473d);
  // Raised grouser across the shoe and bright hinge pins make the circulating links readable.
  add(new THREE.BoxGeometry(pitch * .22, spec.thickness * .65, spec.width * .96).translate(0, spec.thickness * .65, 0), 0x77796a);
  add(new THREE.BoxGeometry(pitch * .62, spec.thickness * .12, spec.width * .66).translate(0, spec.thickness * .53, 0), 0x30332c);
  for (const x of [-pitch * .46, pitch * .46]) {
    add(new THREE.CylinderGeometry(spec.thickness * .33, spec.thickness * .33, spec.width * 1.025, 8).rotateX(Math.PI / 2).translate(x, 0, 0), 0x92917d);
  }
  const geometry = mergeGeometries(pieces)!;
  for (const piece of pieces) piece.dispose();
  const proto = { curve, length, geometry };
  prototypes.set(spec, proto);
  return proto;
}

/** Add real articulated links over the source belt, preserving its closed backing mesh. */
export function installVehicleTracks(root: THREE.Group, specs: readonly TrackBeltSpec[], scale: number): void {
  if (!specs.length) return;
  const belts: TrackBelt[] = [];
  const point = new THREE.Vector3(), tangent = new THREE.Vector3();
  const rigs = specs.map(spec => {
    const proto = prototypeFor(spec);
    const own = spec.zCenters.map(z => {
      const belt: TrackBelt = { phase: 0, z, links: [] };
      for (let i = 0; i < spec.links; i++) {
        const link = new THREE.Mesh(proto.geometry, material);
        link.name = `track-link-${z < 0 ? 'left' : 'right'}-${i}`;
        link.castShadow = true;
        link.receiveShadow = true;
        link.userData.sharedGeometry = link.userData.sharedMaterial = true;
        root.add(link);
        belt.links.push(link);
      }
      belts.push(belt);
      return belt;
    });
    return { proto, own };
  });
  const pose = () => {
    for (const { proto, own } of rigs) for (const belt of own) {
      for (let i = 0; i < belt.links.length; i++) {
        const u = (i / belt.links.length + belt.phase) % 1;
        proto.curve.getPointAt(u, point);
        proto.curve.getTangentAt(u, tangent);
        const link = belt.links[i];
        link.position.set(point.x, point.y, belt.z);
        link.rotation.z = Math.atan2(tangent.y, tangent.x);
      }
    }
  };
  pose();
  root.userData.trackBelts = belts;
  const previous = root.userData.updateVehicleMotion;
  root.userData.updateVehicleMotion = (distance: number, steer: number, dt = 1 / 60) => {
    previous?.(distance, steer, dt);
    if (!distance || scale <= 0) return;
    // Positive travel follows the top run towards +X and the ground run towards -X.
    const curvature = Math.tan(steer) / .22;
    for (const { proto, own } of rigs) for (const belt of own) {
      const sideTravel = distance * THREE.MathUtils.clamp(1 - curvature * belt.z * scale, .25, 1.75);
      const next = belt.phase + sideTravel / (scale * proto.length);
      belt.phase = ((next % 1) + 1) % 1;
    }
    pose();
  };
}
