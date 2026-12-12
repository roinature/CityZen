import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BuildingType } from '@cityzen/shared';
import { maritimeSlots } from './MaritimeLayout.js';

interface MaritimeKit {
  group: THREE.Group;
  box(w: number, h: number, d: number, color: number, x?: number, y?: number, z?: number): THREE.Mesh;
  cylinder(top: number, bottom: number, h: number, color: number, x?: number, y?: number, z?: number): THREE.Mesh;
}
const CONCRETE = 0x92968f;
const EDGE = 0xc1beb0;
const STEEL = 0x465358;
const RUBBER = 0x252b2b;
const TIMBER = 0x8f8269;
const GLASS = 0x3e6570;
const SAFETY = 0xc8a347;

function beam(k: MaritimeKit, a: number[], b: number[], width: number, color: number): void {
  const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b);
  const mesh = k.box(width, start.distanceTo(end), width, color);
  // Kit.box places its origin at the base; a rotated beam needs its centre instead.
  mesh.position.copy(start.add(end).multiplyScalar(.5));
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), end.sub(new THREE.Vector3(...a)).normalize());
}
function bollard(k: MaritimeKit, x: number, z: number, y = .14): void {
  k.box(.09, .012, .09, STEEL, x, y, z);
  k.cylinder(.025, .035, .075, STEEL, x, y, z);
  k.box(.105, .025, .035, STEEL, x, y + .065, z);
}
function railing(k: MaritimeKit, x: number, z: number, length: number, axis: 'x' | 'z', y = .14): void {
  for (let i = 0; i <= Math.ceil(length / .3); i++) {
    const offset = -length / 2 + length * i / Math.ceil(length / .3);
    k.box(.014, .18, .014, STEEL, x + (axis === 'x' ? offset : 0), y, z + (axis === 'z' ? offset : 0));
  }
  for (const height of [.09, .18]) k.box(axis === 'x' ? length : .014, .014, axis === 'z' ? length : .014, STEEL, x, y + height, z);
}
function lamp(k: MaritimeKit, x: number, z: number): void {
  k.cylinder(.013, .025, .63, STEEL, x, .14, z);
  k.box(.14, .025, .07, STEEL, x + .04, .77, z);
  const light = k.box(.09, .008, .05, 0xe5d8ac, x + .04, .765, z);
  (light.material as THREE.MeshStandardMaterial).emissive.setHex(0x897549);
  (light.material as THREE.MeshStandardMaterial).emissiveIntensity = .25;
}
function cabin(k: MaritimeKit, x: number, z: number, w: number, d: number, h: number, siding: number): void {
  k.box(w, h, d, siding, x, .14, z);
  k.box(w + .1, .04, d + .12, STEEL, x, .14 + h, z);
  k.box(w + .04, .035, d + .04, EDGE, x, .14, z);
  // Recessed sea-facing glazing and closely spaced mullions.
  k.box(w * .82, h * .43, .018, GLASS, x, .14 + h * .39, z - d / 2 - .012);
  for (let i = -2; i <= 2; i++) k.box(.018, h * .46, .026, EDGE, x + i * w * .16, .14 + h * .37, z - d / 2 - .023);
  k.box(.14, h * .72, .024, STEEL, x + w * .28, .14, z + d / 2);
  // Rooftop HVAC, standing seams and exhaust.
  k.box(.16, .07, .18, 0x788180, x - w * .22, .18 + h, z + d * .15);
  for (let i = 0; i < 5; i++) k.box(.009, .008, d + .08, 0x667275, x + (i - 2) * w / 5, .18 + h, z);
}
function container(k: MaritimeKit, x: number, z: number, y: number, color: number): void {
  k.box(.56, .19, .24, color, x, y, z);
  for (let i = -4; i <= 4; i++) k.box(.009, .165, .009, color, x + i * .057, y + .012, z - .124);
  k.box(.012, .17, .245, STEEL, x + .282, y + .01, z);
  k.box(.016, .15, .008, EDGE, x + .23, y + .02, z - .13);
}
function crane(k: MaritimeKit, x: number, edgeZ: number): void {
  const color = 0x9d8050;
  const backZ = edgeZ + .78;
  for (const dx of [-.19, .19]) for (const z of [edgeZ + .16, backZ]) {
    k.box(.11, .06, .15, RUBBER, x + dx, .14, z);
    beam(k, [x + dx, .2, z], [x + dx * .7, 1.28, z], .045, color);
  }
  for (const dx of [-.14, .14]) {
    k.box(.045, .05, 1.58, color, x + dx, 1.28, edgeZ + .15);
    beam(k, [x + dx, 1.32, edgeZ - .6], [x + dx, 1.62, edgeZ + .4], .018, STEEL);
    beam(k, [x + dx, 1.62, edgeZ + .4], [x + dx, 1.32, backZ], .018, STEEL);
  }
  beam(k, [x - .19, .24, backZ], [x + .14, 1.28, backZ], .023, color);
  k.box(.36, .05, .15, STEEL, x, 1.3, edgeZ - .14);
  for (const dx of [-.1, .1]) k.cylinder(.006, .006, .57, STEEL, x + dx, .73, edgeZ - .14);
  k.box(.31, .025, .13, SAFETY, x, .71, edgeZ - .14);
  k.box(.13, .13, .17, GLASS, x + .2, 1.1, edgeZ + .24);
}

/** Working waterfront structures: the sea is local -Z, exactly as in maritimeSlots. */
export function buildMaritimeModel(type: BuildingType, k: MaritimeKit, w: number, d: number): void {
  k.group.name = `maritime-${type}`;
  const cargo = type === BuildingType.WATERFRONT_PORT || type === BuildingType.TRANS_HARBOR;
  const fishing = type === BuildingType.WATERFRONT_DOCK;
  const ferry = type === BuildingType.WATERFRONT_FERRY;
  const shore = -d / 2;
  k.box(w * .98, .18, d * .96, CONCRETE, 0, -.06, .02);
  // Expansion joints break up large uninterrupted slabs.
  for (let x = -w / 2 + .35; x < w / 2; x += .55) k.box(.008, .002, d * .94, 0x747b77, x, .121, .02);
  for (const slot of maritimeSlots(type)) {
    const bx = slot.alongOffset, bz = shore - slot.outDist;
    // Named markers also expose the rendered mooring positions for validation.
    const marker = new THREE.Object3D();
    marker.name = `berth-${slot.suffix}`; marker.position.set(bx, .012, bz); k.group.add(marker);
    if (!slot.bowIn) {
      // The quay face sits just clear of a moored container ship's side.
      const edgeZ = bz + (cargo ? .6 : .22);
      const reach = shore - edgeZ;
      k.box(w * .98, .16, reach + .08, cargo ? CONCRETE : TIMBER, 0, -.035, (shore + edgeZ) / 2);
      k.box(w * .98, .045, .065, EDGE, 0, .12, edgeZ + .025);
      for (let x = -w * .43; x <= w * .44; x += cargo ? .38 : .28) {
        // Vertical rubber fenders run down the actual quay face beside the hull.
        k.box(.065, .15, .045, RUBBER, x, -.02, edgeZ - .025);
        bollard(k, x, edgeZ + .12);
        k.box(.14, .006, .045, SAFETY, x, .168, edgeZ + .025);
      }
      for (const x of [-w * .43, w * .43]) {
        k.cylinder(.035, .044, .4, STEEL, x, -.21, edgeZ + .08);
        lamp(k, x, edgeZ + .3);
      }
      if (cargo) {
        for (const x of [-.7, .6]) crane(k, x, edgeZ);
        for (const z of [edgeZ + .16, edgeZ + .78]) k.box(w * .9, .012, .025, STEEL, 0, .126, z);
      } else {
        // Planked working pier, with ladder and fish handling equipment.
        for (let z = edgeZ + .07; z < shore; z += .09) k.box(w * .96, .005, .009, 0x665f51, 0, .128, z);
        for (const x of [-.12, .12]) k.box(.015, .32, .018, STEEL, x + .55, -.15, edgeZ - .04);
        for (let y = -.12; y < .14; y += .065) k.box(.26, .012, .018, STEEL, .55, y, edgeZ - .04);
      }
    } else {
      // Open water in the centre; walkable fingers either side of the real boat.
      const side = ferry ? .33 : .25;
      const tipZ = bz - (ferry ? .57 : .45);
      for (const dx of [-side, side]) {
        const x = bx + dx;
        k.box(.12, .075, shore - tipZ + .08, ferry ? EDGE : TIMBER, x, .025, (shore + tipZ) / 2);
        for (const z of [tipZ + .06, bz + .26]) {
          k.cylinder(.025, .03, .32, STEEL, x, -.14, z);
          bollard(k, x, z, .1);
          k.box(.025, .09, .12, RUBBER, x - Math.sign(dx) * .065, .005, z);
        }
        if (ferry) railing(k, x + Math.sign(dx) * .05, (shore + tipZ) / 2, shore - tipZ, 'z', .1);
      }
      // Gangway meets the bow, leaving the entire arrival channel open.
      const landingZ = bz + (ferry ? .53 : .38);
      k.box(side * 2 + .12, .06, .16, TIMBER, bx, .04, landingZ);
      if (ferry) {
        k.box(.43, .035, .64, STEEL, bx, .52, shore + .04);
        for (const dx of [-.2, .2]) k.box(.018, .39, .018, STEEL, bx + dx, .13, shore - .2);
      } else {
        k.box(.065, .17, .065, EDGE, bx + side, .1, bz + .05);
        k.box(.04, .025, .04, 0x6f9eaa, bx + side, .27, bz + .05);
      }
    }
  }
  if (cargo) {
    const colors = [0x84544b, 0x536975, 0x69735b, 0xa58c60, 0x527b7c];
    for (let row = 0; row < 2; row++) for (let col = 0; col < 4; col++) {
      const x = -w * .39 + col * .62, z = d * .08 + row * .32;
      container(k, x, z, .14, colors[(col + row) % colors.length]);
      if ((col + row) % 3 !== 1) container(k, x, z, .33, colors[(col + row + 2) % colors.length]);
    }
    cabin(k, w * .32, d * .21, w * .27, d * .42, .48, 0xa5a59a);
    // Warehouse roller doors, loading apron and roof vents.
    for (const x of [w * .25, w * .39]) k.box(.23, .27, .025, STEEL, x, .14, d * .21 - d * .21 - .02);
    for (let i = 0; i < 6; i++) k.box(.16, .004, .025, EDGE, -w * .34 + i * .36, .125, d * .44);
  } else if (fishing) {
    cabin(k, -w * .19, d * .2, w * .48, d * .4, .39, 0x777d72);
    k.box(w * .48, .028, .3, STEEL, -w * .19, .46, -d * .04);
    for (let i = 0; i < 4; i++) {
      k.box(.15, .09, .12, i % 2 ? 0x788b8a : 0xa09477, w * .2 + (i % 2) * .19, .14 + Math.floor(i / 2) * .09, .18);
    }
    railing(k, w * .47, .2, d * .7, 'z');
  } else {
    cabin(k, 0, d * .2, w * .73, d * .48, ferry ? .48 : .36, ferry ? 0xb1b6af : 0xb9b4a4);
    // A slim projecting canopy, columns and paving replace the chunky toy roof.
    k.box(w * .82, .025, .4, STEEL, 0, ferry ? .65 : .53, -d * .12);
    for (const x of [-w * .36, w * .36]) k.box(.024, ferry ? .5 : .38, .024, EDGE, x, .14, -d * .22);
    for (const x of [-w * .44, w * .44]) lamp(k, x, d * .12);
    railing(k, 0, d * .46, w * .92, 'x');
    for (const x of [-w * .34, w * .34]) {
      k.box(.25, .025, .09, TIMBER, x, .22, d * .4);
      for (const dx of [-.08, .08]) k.box(.018, .08, .06, STEEL, x + dx, .14, d * .4);
    }
  }
  // Batch repeated details by finish so a detailed port does not cost hundreds of draw calls.
  const finishes = new Map<string, THREE.Mesh[]>();
  for (const child of [...k.group.children]) {
    if (!(child instanceof THREE.Mesh)) continue;
    const material = child.material as THREE.MeshStandardMaterial;
    const key = `${material.color.getHex()}:${material.emissive.getHex()}:${material.emissiveIntensity}`;
    const batch = finishes.get(key) ?? [];
    batch.push(child); finishes.set(key, batch);
  }
  for (const batch of finishes.values()) {
    const pieces = batch.map(mesh => {
      mesh.updateMatrix();
      return mesh.geometry.clone().applyMatrix4(mesh.matrix);
    });
    const geometry = mergeGeometries(pieces);
    for (const piece of pieces) piece.dispose();
    if (!geometry) continue;
    const mesh = new THREE.Mesh(geometry, batch[0].material);
    mesh.castShadow = true; mesh.receiveShadow = true;
    for (const [index, old] of batch.entries()) {
      k.group.remove(old); old.geometry.dispose();
      if (index > 0) (old.material as THREE.Material).dispose();
    }
    k.group.add(mesh);
  }
}
