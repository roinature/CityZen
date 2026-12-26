import * as THREE from 'three';
import { EXPLORE_HUMAN_HEIGHT } from '../HumanScale.js';

const H = EXPLORE_HUMAN_HEIGHT;

export type ScubaMountSlot = 'tank' | 'mask' | 'flipperL' | 'flipperR';

export interface ScubaMountSpec {
  slot: ScubaMountSlot;
  bone: string;
  /** Offset from the bone's standing position in the avatar's frame (+X forward, +Y up, +Z right). */
  offset: THREE.Vector3;
}

/** Where each piece of the 3D scuba kit sits on the standing explorer skeleton. */
export const SCUBA_MOUNT_SPECS: readonly ScubaMountSpec[] = [
  { slot: 'tank', bone: 'Bip01_Spine2', offset: new THREE.Vector3(-0.098 * H, -0.025 * H, 0) },
  { slot: 'mask', bone: 'Bip01_Head', offset: new THREE.Vector3(0.056 * H, 0.048 * H, 0) },
  { slot: 'flipperL', bone: 'Bip01_L_Foot', offset: new THREE.Vector3(0.032 * H, -0.026 * H, 0) },
  { slot: 'flipperR', bone: 'Bip01_R_Foot', offset: new THREE.Vector3(0.032 * H, -0.026 * H, 0) },
];

export interface ScubaKit {
  tank: THREE.Group;
  mask: THREE.Group;
  flipperL: THREE.Group;
  flipperR: THREE.Group;
}

function makeMat(
  color: number,
  roughness: number,
  metalness = 0.08,
  extra: Partial<THREE.MeshStandardMaterialParameters> = {},
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
}

/** Pressurized yellow oxygen tank, black harness straps, top valve manifold, and regulator hose. */
export function createScubaTank(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'scuba-tank';

  const yellow = makeMat(0xeab308, 0.34, 0.22);
  const darkRubber = makeMat(0x181c22, 0.78, 0.05);
  const valveMetal = makeMat(0x94a3b8, 0.28, 0.82);
  const accentCyan = makeMat(0x06b6d4, 0.38, 0.12);

  const radius = 0.046 * H;
  const bodyLen = 0.23 * H;

  // Main aluminum cylinder barrel.
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, bodyLen, 16), yellow);
  root.add(barrel);

  // Rounded top dome and black rubber bottom boot.
  const topDome = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2),
    yellow,
  );
  topDome.position.y = bodyLen / 2;
  root.add(topDome);

  const boot = new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.04, radius * 1.02, 0.05 * H, 16), darkRubber);
  boot.position.y = -bodyLen / 2 - 0.015 * H;
  root.add(boot);

  // Decorative high-vis cyan/black band around upper cylinder.
  const band = new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.025, radius * 1.025, 0.028 * H, 16), accentCyan);
  band.position.y = bodyLen * 0.24;
  root.add(band);

  // Upper & lower tank cam-bands securing the cylinder to the backplate.
  for (const yOff of [0.065 * H, -0.065 * H]) {
    const cam = new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.05, radius * 1.05, 0.018 * H, 16), darkRubber);
    cam.position.y = yOff;
    root.add(cam);
  }

  // Backplate cushion between tank and diver's back.
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.022 * H, 0.21 * H, 0.105 * H), darkRubber);
  plate.position.set(radius + 0.008 * H, 0, 0);
  root.add(plate);

  // Top DIN valve neck, manifold block, and handwheel knob.
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.014 * H, 0.018 * H, 0.036 * H, 10), valveMetal);
  neck.position.y = bodyLen / 2 + radius + 0.01 * H;
  root.add(neck);

  const manifold = new THREE.Mesh(new THREE.BoxGeometry(0.036 * H, 0.026 * H, 0.044 * H), valveMetal);
  manifold.position.set(0.004 * H, bodyLen / 2 + radius + 0.03 * H, 0);
  root.add(manifold);

  const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.014 * H, 0.014 * H, 0.016 * H, 10), darkRubber);
  knob.rotation.x = Math.PI / 2;
  knob.position.set(0.004 * H, bodyLen / 2 + radius + 0.03 * H, -0.03 * H);
  root.add(knob);

  // Twin shoulder harness straps curving forward from the backplate over the shoulders.
  for (const side of [-1, 1]) {
    const strapCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(radius + 0.012 * H, 0.08 * H, side * 0.048 * H),
      new THREE.Vector3(radius + 0.045 * H, 0.125 * H, side * 0.068 * H),
      new THREE.Vector3(radius + 0.108 * H, 0.105 * H, side * 0.072 * H),
      new THREE.Vector3(radius + 0.125 * H, 0.01 * H, side * 0.065 * H),
    ]);
    const strap = new THREE.Mesh(new THREE.TubeGeometry(strapCurve, 12, 0.011 * H, 6, false), darkRubber);
    root.add(strap);
  }

  // Curved black rubber regulator hose arching from the top valve over the right (+Z) shoulder.
  const hoseCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.006 * H, bodyLen / 2 + radius + 0.03 * H, 0.022 * H),
    new THREE.Vector3(0.028 * H, bodyLen / 2 + radius + 0.055 * H, 0.078 * H),
    new THREE.Vector3(0.095 * H, bodyLen / 2 + 0.025 * H, 0.092 * H),
    new THREE.Vector3(0.142 * H, bodyLen / 2 - 0.015 * H, 0.052 * H),
  ]);
  const hose = new THREE.Mesh(new THREE.TubeGeometry(hoseCurve, 14, 0.0075 * H, 6, false), darkRubber);
  root.add(hose);

  return root;
}

/** Tinted diving mask, head strap, and compact second-stage regulator mouthpiece. */
export function createScubaMask(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'scuba-mask';

  const silicone = makeMat(0x14181f, 0.72, 0.06);
  const yellow = makeMat(0xfacc15, 0.35, 0.18);
  const visor = makeMat(0x38bdf8, 0.08, 0.18, {
    transparent: true,
    opacity: 0.62,
  });

  // Outer silicone skirt / frame around eyes.
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.026 * H, 0.046 * H, 0.094 * H), silicone);
  root.add(frame);

  // Translucent cyan-tinted tempered-glass dive visor sitting proud of the frame.
  const lens = new THREE.Mesh(new THREE.BoxGeometry(0.010 * H, 0.034 * H, 0.080 * H), visor);
  lens.position.x = 0.011 * H;
  root.add(lens);

  // Center bridge / molded nose pocket.
  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.020 * H, 0.022 * H, 0.022 * H), silicone);
  nose.position.set(0.008 * H, -0.022 * H, 0);
  root.add(nose);

  // Elastic head strap wrapping around the back of the head (-X).
  const strapCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.004 * H, 0.002 * H, -0.048 * H),
    new THREE.Vector3(-0.058 * H, 0.004 * H, -0.056 * H),
    new THREE.Vector3(-0.118 * H, 0.002 * H, 0),
    new THREE.Vector3(-0.058 * H, 0.004 * H, 0.056 * H),
    new THREE.Vector3(-0.004 * H, 0.002 * H, 0.048 * H),
  ]);
  const strap = new THREE.Mesh(new THREE.TubeGeometry(strapCurve, 16, 0.0065 * H, 6, false), silicone);
  root.add(strap);

  // Second-stage regulator mouthpiece sitting below the nose pocket at the mouth.
  const regBody = new THREE.Mesh(new THREE.CylinderGeometry(0.018 * H, 0.018 * H, 0.022 * H, 12), silicone);
  regBody.rotation.z = Math.PI / 2;
  regBody.position.set(0.016 * H, -0.044 * H, 0);
  root.add(regBody);

  const purgeBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.012 * H, 0.012 * H, 0.006 * H, 12), yellow);
  purgeBtn.rotation.z = Math.PI / 2;
  purgeBtn.position.set(0.026 * H, -0.044 * H, 0);
  root.add(purgeBtn);

  // Short exhaust tee / hose stub heading toward the right side (+Z).
  const stub = new THREE.Mesh(new THREE.CylinderGeometry(0.0065 * H, 0.0065 * H, 0.036 * H, 8), silicone);
  stub.rotation.x = Math.PI / 2;
  stub.position.set(0.010 * H, -0.044 * H, 0.024 * H);
  root.add(stub);

  return root;
}

/** Hydrodynamic diving flipper with black foot pocket and cyan-accented fin blade. */
export function createScubaFlipper(side: 'L' | 'R'): THREE.Group {
  const root = new THREE.Group();
  root.name = `scuba-flipper-${side}`;

  const rubber = makeMat(0x161b22, 0.72, 0.06);
  const bladeMat = makeMat(0x0e7490, 0.42, 0.14);
  const ribMat = makeMat(0x22d3ee, 0.35, 0.15);

  // Full-foot rubber pocket enclosing the boot/foot cleanly.
  const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.142 * H, 0.046 * H, 0.068 * H), rubber);
  pocket.position.set(-0.022 * H, 0.004 * H, 0);
  root.add(pocket);

  // Tapered fin blade extending forward along +X.
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.175 * H, 0.008 * H, 0.072 * H), bladeMat);
  blade.position.set(0.115 * H, -0.008 * H, 0);
  root.add(blade);

  // Side stiffener rails along left and right edges of the blade.
  for (const edge of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.185 * H, 0.014 * H, 0.010 * H), ribMat);
    rail.position.set(0.112 * H, -0.006 * H, edge * 0.034 * H);
    root.add(rail);
  }

  return root;
}

/** Builds a complete 3D scuba kit (tank, mask, left & right flippers). */
export function createScubaKit(): ScubaKit {
  return {
    tank: createScubaTank(),
    mask: createScubaMask(),
    flipperL: createScubaFlipper('L'),
    flipperR: createScubaFlipper('R'),
  };
}

/** Detaches and disposes all geometries and materials in a scuba kit. */
export function disposeScubaKit(kit: ScubaKit): void {
  const parts = [kit.tank, kit.mask, kit.flipperL, kit.flipperR];
  const materials = new Set<THREE.Material>();
  for (const part of parts) {
    part.removeFromParent();
    part.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return;
      node.geometry.dispose();
      if (Array.isArray(node.material)) node.material.forEach(m => materials.add(m));
      else materials.add(node.material);
    });
  }
  materials.forEach(m => m.dispose());
}
