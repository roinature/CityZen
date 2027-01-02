import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BUILDING_DEFS, BuildingType, CELL_SIZE, type Grid, type HeightField } from '@cityzen/shared';
import { addFreightPortAsset, hasDockyardCrane, hasFreightPortAssets, type FreightPortAsset } from './FreightPortAssets.js';
import { FREIGHT_CONTAINER_20, FREIGHT_CONTAINER_40, FREIGHT_CONTAINER_45 } from './FreightContainers.js';
import { FREIGHT_HANDOFF_X, FreightPortOperations, type FreightCrane } from './FreightPortOperations.js';
import { rampGeometry } from './FoundationRamps.js';
import {
  CARGO_QUAY_LENGTH, CARGO_QUAY_WIDTH, FERRY_BERTH_OUT, FERRY_YARD, FREIGHT_BAY_OFFSETS, FREIGHT_CRANE_LIFT, FREIGHT_SHIP_LENGTH, MARINA_FINGER_REACH, MARINA_FIRST_SLIP,
  MARINA_OUTER_PIER_END, MARINA_OUTER_PIER_WIDTH, MARINA_PIER_LENGTH, MARINA_PITCH, MARINA_SPINE_WIDTH,
  MARITIME_DECK_TOP, maritimeDeckExtent, maritimeSlots,
} from './MaritimeLayout.js';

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
function lamp(k: MaritimeKit, x: number, z: number, y = .14): void {
  k.cylinder(.013, .025, .63, STEEL, x, y, z);
  k.box(.14, .025, .07, STEEL, x + .04, y + .63, z);
  const light = k.box(.09, .008, .05, 0xe5d8ac, x + .04, y + .625, z);
  (light.material as THREE.MeshStandardMaterial).emissive.setHex(0x897549);
  (light.material as THREE.MeshStandardMaterial).emissiveIntensity = .25;
}
function cabin(k: MaritimeKit, x: number, z: number, w: number, d: number, h: number, siding: number, y = .14): void {
  k.box(w, h, d, siding, x, y, z);
  k.box(w + .1, .04, d + .12, STEEL, x, y + h, z);
  k.box(w + .04, .035, d + .04, EDGE, x, y, z);
  // Recessed sea-facing glazing and closely spaced mullions.
  k.box(w * .82, h * .43, .018, GLASS, x, y + h * .39, z - d / 2 - .012);
  for (let i = -2; i <= 2; i++) k.box(.018, h * .46, .026, EDGE, x + i * w * .16, y + h * .37, z - d / 2 - .023);
  k.box(.14, h * .72, .024, STEEL, x + w * .28, y, z + d / 2);
  // Rooftop HVAC, standing seams and exhaust.
  k.box(.16, .07, .18, 0x788180, x - w * .22, y + .04 + h, z + d * .15);
  for (let i = 0; i < 5; i++) k.box(.009, .008, d + .08, 0x667275, x + (i - 2) * w / 5, y + .04 + h, z);
}
function container(k: MaritimeKit, x: number, z: number, y: number, color: number): void {
  const { w, h, d } = FREIGHT_CONTAINER_20;
  k.box(w, h, d, color, x, y, z);
  for (let i = -4; i <= 4; i++) {
    k.box(.007, h * .87, .006, color, x + i * w * .102, y + h * .06, z - d / 2 + .003);
  }
  k.box(.009, h * .86, d * .96, STEEL, x + w / 2 - .005, y + h * .08, z);
  k.box(.014, h * .83, .005, EDGE, x + w * .38, y + h * .09, z - d / 2 + .003);
}
const CRANE_BLUE = 0x1f4785;
/** The quay gantry is a unit tall from the foot of its frame, and is raised on legs to clear the ships. */
const GANTRY_SCALE = 1.25;
const GANTRY_LEGS = [[.18, .29], [-.33, 0], [-.09, -.28], [.31, -.16]] as const;
const GANTRY_LIFT = .8;
/** From the quay's edge back to the middle of the gantry, so that its front leg stands clear of the fenders. */
const GANTRY_BACK = .52;

function quayGantry(k: MaritimeKit): void {
  for (const [lx, lz] of GANTRY_LEGS) {
    const x = lx * GANTRY_SCALE, z = GANTRY_BACK + lz * GANTRY_SCALE;
    k.box(.17, .07, .1, RUBBER, x, .14, z);
    k.box(.06, GANTRY_LIFT - .04, .06, CRANE_BLUE, x, .2, z);
  }
  addFreightPortAsset(k.group, 'quay-gantry', [{ x: 0, y: .14 + GANTRY_LIFT, z: GANTRY_BACK, scale: [GANTRY_SCALE, GANTRY_SCALE, GANTRY_SCALE] }]);
}

/** Jib over the water, its front legs on the quay's outer rail. */
function dockyardCrane(k: MaritimeKit, x: number, edgeZ: number): void {
  const scale = 1.75;
  addFreightPortAsset(k.group, 'dockyard-crane', [{ x, y: .12, z: edgeZ + .18, scale: [scale, scale, scale] }]);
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

interface MaritimeCollisionBox {
  x: number;
  z: number;
  w: number;
  d: number;
  top: number;
  walkable?: boolean;
}

function dressFreightApron(k: MaritimeKit, boxes: MaritimeCollisionBox[], top: number): void {
  addFreightPortAsset(k.group, 'control-tower', [{ x: -1.02, y: top, z: .55 }]);
  boxes.push({ x: -1.02, z: .55, w: 1.78, d: .845, top: top + 1.36 });
}

const PORT_CONTAINERS = {
  'container-20': FREIGHT_CONTAINER_20,
  'container-40': FREIGHT_CONTAINER_40,
  'container-45': FREIGHT_CONTAINER_45,
} satisfies Partial<Record<FreightPortAsset, { w: number; h: number; d: number }>>;

// Baked exterior bounds include the 3DS door hardware.
const BAKED_CONTAINER_BOUNDS = {
  'container-20': [.5055, .2164, .2058],
  'container-40': [1.0267, .2414, .1948],
  'container-45': [1.1527, .2417, .1950],
} as const;

function dressContainerYard(k: MaritimeKit, boxes: MaritimeCollisionBox[], shore: number, top: number): void {
  type Container = keyof typeof PORT_CONTAINERS;
  const stacks: Record<Container, Array<{ x: number; y: number; z: number; yaw?: number }>> = {
    'container-20': [], 'container-40': [], 'container-45': [],
  };
  for (let row = 0; row < 7; row++) {
    const z = shore - 1.3 - row * .53;
    for (const side of [-1, 1]) {
      // The short stacks beneath the yard gantry sit inside its wheel tracks.
      const x = side * (row === 3 || row === 4 ? .57 : .67);
      const base: Container = row === 0 || row === 5 ? 'container-40'
        : row === 2 || row === 6 ? 'container-45' : 'container-20';
      stacks[base].push({ x, y: top, z, yaw: x < 0 ? Math.PI : 0 });
      const { w, h, d } = PORT_CONTAINERS[base];
      boxes.push({ x, z, w, d, top: top + h });
      if (row % 2 === 0) {
        const half = FREIGHT_CONTAINER_20.w / 2;
        for (const offset of base === 'container-20' ? [0] : [-half, half]) {
          stacks['container-20'].push({ x: x + offset, y: top + h, z, yaw: x < 0 ? Math.PI : 0 });
          boxes.push({ x: x + offset, z, w: FREIGHT_CONTAINER_20.w, d: FREIGHT_CONTAINER_20.d, top: top + h + FREIGHT_CONTAINER_20.h });
        }
      }
    }
  }
  for (const id of Object.keys(stacks) as Container[]) {
    const { w, h, d } = PORT_CONTAINERS[id];
    const [sourceW, sourceH, sourceD] = BAKED_CONTAINER_BOUNDS[id];
    addFreightPortAsset(k.group, id, stacks[id].map(stack => ({ ...stack, scale: [w / sourceW, h / sourceH, d / sourceD] })));
  }

  const z = shore - 3;
  addFreightPortAsset(k.group, 'yard-gantry', [{ x: 0, y: top, z }]);
  // Only the two ground rails obstruct walking underneath the gantry.
  for (const x of [-.895, 1.003]) boxes.push({ x, z, w: .105, d: 1.124, top: top + .18 });
}

function workingHoist(k: MaritimeKit, frame: THREE.Group, side: number, homeZ: number, top: number): FreightCrane {
  const rig = new THREE.Group();
  rig.name = 'working-quay-hoist';
  const trolley = k.box(.13, .05, .35, STEEL);
  const spreader = k.box(.44, .022, FREIGHT_CONTAINER_20.d * .9, SAFETY);
  const cables = [-.152, .152].map(() => k.cylinder(.004, .004, 1, STEEL));
  rig.add(trolley, spreader, ...cables);
  // No shadow: a moving caster redraws the whole shadow map every frame.
  for (const part of rig.children) part.castShadow = false;
  k.group.add(rig);
  const trolleyY = top + FREIGHT_CRANE_LIFT + .265;
  const positionHook = (x: number, z: number, height: number) => {
    frame.position.z = z;
    rig.position.set(x, 0, z);
    trolley.position.set(0, trolleyY, 0);
    spreader.position.set(0, height + .011, 0);
    for (const [i, cable] of cables.entries()) {
      cable.position.set(i === 0 ? -.152 : .152, (trolleyY + height) / 2, 0);
      cable.scale.y = Math.max(.01, trolleyY - height);
    }
  };
  positionHook(side * FREIGHT_HANDOFF_X, homeZ, top + FREIGHT_CRANE_LIFT - .18);
  for (const offset of [-.087, .087]) k.box(.55, .003, .013, SAFETY, side * FREIGHT_HANDOFF_X, top + .004, homeZ + offset);
  return { side, homeZ, positionHook };
}

/** Record each walking surface and solid before decorative meshes are batched. */
function buildExpandedWaterfront(type: BuildingType, k: MaritimeKit, w: number, d: number, superyachtAccess: boolean): void {
  const cargo = type === BuildingType.WATERFRONT_PORT;
  const shore = -d / 2;
  const top = MARITIME_DECK_TOP;
  const collisionBoxes: MaritimeCollisionBox[] = [];
  const importedYard = cargo && hasFreightPortAssets();
  k.group.userData.collisionBoxes = collisionBoxes;

  const deck = (width: number, depth: number, x: number, z: number, color: number, thickness: number) => {
    k.box(width, thickness, depth, color, x, top - thickness, z);
    collisionBoxes.push({ x, z, w: width, d: depth, top, walkable: true });
  };

  // A curb-height landward apron spans the lot and meets the pier with no step or gap.
  deck(w, d, 0, 0, CONCRETE, .12);
  if (importedYard) dressFreightApron(k, collisionBoxes, top);
  else {
    const cabinWidth = cargo ? 1.5 : .92;
    const cabinDepth = cargo ? .94 : .65;
    const cabinX = -w / 2 + cabinWidth / 2 + .18;
    cabin(k, cabinX, d * .24, cabinWidth, cabinDepth, cargo ? .48 : .35, 0xaeb5b0, top);
    collisionBoxes.push({ x: cabinX, z: d * .24, w: cabinWidth + .04, d: cabinDepth + .04, top: top + .52 });
  }

  for (const slot of maritimeSlots(type, superyachtAccess)) {
    const marker = new THREE.Object3D();
    marker.name = `berth-${slot.suffix}`;
    marker.position.set(slot.alongOffset, .012, shore - slot.outDist);
    k.group.add(marker);
  }

  if (cargo) {
    const width = CARGO_QUAY_WIDTH;
    const length = CARGO_QUAY_LENGTH;
    deck(width, length + .02, 0, shore - length / 2 + .01, CONCRETE, .28);
    if (importedYard) dressContainerYard(k, collisionBoxes, shore, top);
    else {
      const colors = [0x84544b, 0x536975, 0x69735b, 0xa58c60, 0x527b7c];
      for (let row = 0; row < 7; row++) {
        const z = shore - 1.3 - row * .53;
        for (const x of [-.64, .64]) {
          container(k, x, z, top, colors[(row + Number(x > 0)) % colors.length]);
          if (row % 2 === 0) container(k, x, z, top + FREIGHT_CONTAINER_20.h, colors[(row + 2) % colors.length]);
          collisionBoxes.push({ x, z, w: FREIGHT_CONTAINER_20.w, d: FREIGHT_CONTAINER_20.d, top: top + FREIGHT_CONTAINER_20.h * (row % 2 === 0 ? 2 : 1) });
        }
      }
    }
    const cranes: FreightCrane[] = [];
    for (const side of [-1, 1]) {
      const edge = side * width / 2;
      k.box(.05, .006, length, SAFETY, edge - side * .12, top, shore - length / 2);
      for (let out = .4; out < length; out += .68) {
        const z = shore - out;
        k.box(.065, .19, .14, RUBBER, edge, top - .19, z);
        bollard(k, edge - side * .19, z, top);
      }
      for (const out of FREIGHT_BAY_OFFSETS.map(offset => length / 2 - offset * FREIGHT_SHIP_LENGTH)) {
        // Turn the existing ship-to-shore gantry so its boom overhangs the hull.
        const first = k.group.children.length;
        if (importedYard) quayGantry(k);
        else crane(k, 0, 0);
        const parts = k.group.children.slice(first);
        const homeZ = shore - out;
        const frame = new THREE.Group();
        frame.position.z = homeZ;
        for (const part of parts) {
          const { x, z } = part.position;
          part.position.x = edge - side * z;
          part.position.z = shore - out + side * x;
          part.position.y += top - .14;
          part.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), -side * Math.PI / 2);
          // Only the legs at pedestrian height interrupt the apron.
          if (part instanceof THREE.Mesh && part.position.y < .7) {
            collisionBoxes.push({ x: part.position.x, z: part.position.z, w: .13, d: .13, top: 1.28 });
          }
          if (importedYard) {
            part.position.z -= homeZ;
            frame.add(part);
          }
        }
        if (importedYard) {
          batchWaterfront(frame);
          k.group.add(frame);
          cranes.push(workingHoist(k, frame, side, homeZ, top));
        }
      }
    }
    if (importedYard) new FreightPortOperations(k.group, cranes, top);
  } else {
    deck(MARINA_SPINE_WIDTH, MARINA_PIER_LENGTH + .02, 0, shore - MARINA_PIER_LENGTH / 2 + .01, TIMBER, .10);
    const inner = MARINA_SPINE_WIDTH / 2;
    const reach = MARINA_FINGER_REACH;
    for (let i = 0; i <= 10; i++) {
      const z = shore - MARINA_FIRST_SLIP - (i - .5) * MARINA_PITCH;
      for (const side of [-1, 1]) {
        deck(reach - inner + .02, .23, side * (reach + inner - .02) / 2, z, TIMBER, .085);
        k.cylinder(.025, .034, .36, STEEL, side * (reach - .06), top - .36, z);
        bollard(k, side * (reach - .09), z, top);
        k.box(.05, .045, .15, RUBBER, side * reach, top - .04, z);
      }
    }
    for (let out = .12; out < MARINA_PIER_LENGTH; out += .12) {
      k.box(MARINA_SPINE_WIDTH, .002, .009, 0x625b4c, 0, top, shore - out);
    }
    for (const out of [.36, 2.9, 5.62, 7.26]) lamp(k, -.35, shore - out, top);
    if (superyachtAccess) {
      const width = MARINA_OUTER_PIER_WIDTH;
      const length = MARINA_OUTER_PIER_END - MARINA_PIER_LENGTH;
      const z = shore - MARINA_PIER_LENGTH - length / 2;
      deck(width, length + .04, 0, z + .02, TIMBER, .12);
      k.box(.05, .005, length - .1, SAFETY, width / 2 - .1, top, z);
      for (const out of [8.06, 8.63, 9.2, 9.77, 10.34]) {
        const berthZ = shore - out;
        k.cylinder(.04, .05, .46, STEEL, -width / 2 + .13, top - .46, berthZ);
        bollard(k, width / 2 - .12, berthZ, top);
        k.box(.07, .11, .17, RUBBER, width / 2, top - .095, berthZ);
      }
      lamp(k, -.4, shore - 10.28, top);
    }
  }
}

/** Top of the fishing dock's slab and of the planked pier beyond it. */
const FISHING_DECK_TOP = .12;
const FISHING_PIER_TOP = .125;

/** Meet raised shoreline lots at their landward edge with a continuous ramp. */
export function connectWaterfrontToShore(model: THREE.Group, type: BuildingType, ground: HeightField, grid?: Grid): void {
  const fishing = type === BuildingType.WATERFRONT_DOCK;
  if (!maritimeDeckExtent(type) && type !== BuildingType.WATERFRONT_FERRY && !fishing) return;
  // A content pack's replacement model has no procedural deck to ramp up to.
  if (!model.userData.collisionBoxes) return;
  const deckTop = fishing ? FISHING_DECK_TOP : MARITIME_DECK_TOP;
  const { d } = BUILDING_DEFS[type].size;
  const shoreEdge = d / 2;
  const yaw = model.rotation.y;
  const outX = Math.round(Math.sin(yaw)), outZ = Math.round(Math.cos(yaw));
  const x = model.position.x / CELL_SIZE, z = model.position.z / CELL_SIZE;
  const at = (distance: number) => ({
    x: x + outX * (shoreEdge + distance),
    z: z + outZ * (shoreEdge + distance),
  });
  let length = 1;
  const end = at(length - .02);
  const adjacent = at(.05);
  const endCell = grid?.[Math.floor(end.x)]?.[Math.floor(end.z)];
  if (endCell?.buildingId || endCell?.terrain === 'water') length = .65;
  const entry = at(length);
  const low = (ground.heightAt(entry.x, entry.z) - model.position.y) / CELL_SIZE + .015;
  const nearGround = (ground.heightAt(adjacent.x, adjacent.z) - model.position.y) / CELL_SIZE + .01;
  if (deckTop - nearGround <= .055) return;
  const width = .76;
  const geometry = rampGeometry([{
    startX: -width / 2,
    startZ: shoreEdge + length,
    dirX: 0,
    dirZ: -1,
    outX: 1,
    outZ: 0,
    length,
    landing: 0,
    width,
    low,
    top: deckTop,
    bottom: Math.min(low, deckTop) - .055,
  }]).scale(1 / CELL_SIZE, 1, 1 / CELL_SIZE);
  const ramp = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: CONCRETE, roughness: .92 }));
  ramp.receiveShadow = true;
  model.add(ramp);
  model.userData.collisionBoxes.push({
    x: 0, z: shoreEdge + length / 2, w: width, d: length,
    top: deckTop, walkable: true, slopeLow: low,
  });
}

/** Working waterfront structures: the sea is local -Z, exactly as in maritimeSlots. */
export function buildMaritimeModel(type: BuildingType, k: MaritimeKit, w: number, d: number, superyachtAccess = true): void {
  k.group.name = `maritime-${type}`;
  if (type === BuildingType.WATERFRONT_PORT || type === BuildingType.WATERFRONT_MARINA) {
    buildExpandedWaterfront(type, k, w, d, superyachtAccess);
  } else if (type === BuildingType.WATERFRONT_FERRY) {
    buildFerryTerminal(k, w, d);
  } else {
    buildLegacyWaterfront(type, k, w, d);
  }
  batchWaterfront(k.group);
}

/**
 * Car ferry terminal: lanes for the cars waiting to board on one side, the vehicle hall on the
 * other, and a road down the middle to the quay the ferry lowers its ramp on.
 */
function buildFerryTerminal(k: MaritimeKit, w: number, d: number): void {
  const shore = -d / 2;
  const top = MARITIME_DECK_TOP;
  const boxes: MaritimeCollisionBox[] = [];
  k.group.userData.collisionBoxes = boxes;
  // Laid out in the moored ferry's frame, whose starboard side is this model's -X.
  const X = (across: number) => -across;
  const Z = (along: number) => shore + along - FERRY_BERTH_OUT;
  const block = (along: number, across: number, length: number, width: number, y: number, height: number, color: number) =>
    k.box(width, height, length, color, X(across), y, Z(along));
  const solid = (along: number, across: number, length: number, width: number, height: number) =>
    boxes.push({ x: X(across), z: Z(along), w: width, d: length, top: top + height });
  const deck = (along: number, across: number, length: number, width: number, color: number, thickness: number) => {
    block(along, across, length, width, top - thickness, thickness, color);
    boxes.push({ x: X(across), z: Z(along), w: width, d: length, top, walkable: true });
  };
  const paint = (along: number, across: number, length: number, width: number, color = 0xd9dbd2) =>
    block(along, across, length, width, top, .002, color);
  const quay = FERRY_BERTH_OUT, back = quay + d;

  for (const slot of maritimeSlots(BuildingType.WATERFRONT_FERRY)) {
    const marker = new THREE.Object3D();
    marker.name = `berth-${slot.suffix}`;
    marker.position.set(slot.alongOffset, .012, shore - slot.outDist);
    k.group.add(marker);
  }

  deck(quay + d / 2, 0, d, w * .98, CONCRETE, .18);
  block(quay + .03, 0, .06, w * .98, top - .05, .052, EDGE);
  // Asphalt: the road to the ramp, and the waiting lanes.
  const { lanes, waits, hall, portalIn, portalOut } = FERRY_YARD;
  paint(quay + d / 2 + .06, -.24, d - .14, 1.46, 0x4c5254);
  const laneFront = waits[0] - .28, laneBack = waits[1] + .24;
  for (const across of [lanes[0] + .105, ...lanes.map(lane => lane - .105)]) {
    block((laneFront + laneBack) / 2, across, laneBack - laneFront, .012, top + .002, .002, 0xe4e5dc);
  }
  for (const lane of lanes) block(laneFront - .01, lane, .022, .18, top + .002, .002, 0xe4e5dc);
  for (let along = quay + .2; along < back - .1; along += .24) block(along, 0, .12, .012, top + .002, .002, SAFETY);
  // Hatching where the ramp comes down.
  for (const across of [-.4, .4]) block(quay + .1, across, .2, .02, top + .002, .002, SAFETY);

  // Vehicle hall, with a glazed lounge for foot passengers over it.
  const length = hall.along1 - hall.along0, width = hall.across1 - hall.across0;
  const mid = (hall.along0 + hall.along1) / 2, side = (hall.across0 + hall.across1) / 2;
  block(mid, side, length, width, top, .34, 0xb1b6af);
  block(mid, side, length + .02, width + .02, top, .03, EDGE);
  block(mid, side, length + .06, width + .06, top + .34, .025, STEEL);
  block(mid - .05, side + .04, length - .3, width - .2, top + .365, .16, GLASS);
  for (let i = 0; i <= 6; i++) block(mid - .05 + (i / 6 - .5) * (length - .3), side + .04, .016, width - .185, top + .365, .16, EDGE);
  block(mid - .05, side + .02, length - .2, width - .1, top + .525, .025, STEEL);
  block(mid + .3, side + .1, .22, .2, top + .55, .07, 0x788180);
  solid(mid, side, length, width, .55);
  for (const portal of [portalIn, portalOut]) {
    const face = hall.across0 - .004;
    block(portal, face, .27, .012, top + .001, .25, 0x15191b);
    block(portal, face - .004, .31, .016, top + .25, .035, SAFETY);
    for (const edge of [-.148, .148]) block(portal + edge, face - .004, .026, .018, top, .25, EDGE);
  }
  // Windows along the hall front between the portals, and over the quay.
  block((portalIn + portalOut) / 2, hall.across0 - .004, .42, .012, top + .13, .12, GLASS);
  block(hall.along0 - .004, side, .012, .7, top + .12, .13, GLASS);

  // Sign gantry over the ramp.
  for (const across of [-.5, .5]) {
    block(quay + .08, across, .03, .03, top, .5, STEEL);
    solid(quay + .08, across, .03, .03, .5);
  }
  block(quay + .08, 0, .03, 1.03, top + .5, .03, STEEL);
  block(quay + .08, 0, .02, .56, top + .4, .1, 0x1f5f8b);
  for (const across of [-.42, .42]) block(quay + .08, across, .02, .06, top + .43, .05, SAFETY);

  // A pier along the ferry's starboard side, with a clear lane beside the hull.
  const pierEnd = .3, pierLength = quay - pierEnd;
  deck((pierEnd + quay) / 2 + .01, .83, pierLength + .02, .34, EDGE, .075);
  railing(k, X(.985), Z((pierEnd + quay) / 2), pierLength, 'z', top);
  solid((pierEnd + quay) / 2, .985, pierLength, .014, .18);
  railing(k, X(.83), Z(pierEnd + .01), .31, 'x', top);
  solid(pierEnd + .01, .83, .014, .31, .18);
  for (const along of [pierEnd + .15, 1.1, 1.8]) {
    k.cylinder(.03, .036, .34, STEEL, X(.9), top - .4, Z(along));
    block(along, .655, .14, .025, top - .11, .1, RUBBER);
    bollard(k, X(.9), Z(along), top);
    solid(along, .9, .09, .105, .09);
  }
  // Free-standing fender piles on the other.
  for (const along of [.3, 1.1, 1.85]) {
    k.cylinder(.045, .05, .5, STEEL, X(-.69), -.28, Z(along));
    k.cylinder(.052, .052, .02, SAFETY, X(-.69), .2, Z(along));
    block(along, -.63, .1, .025, -.03, .16, RUBBER);
  }
  // The quay's edge is railed either side of the ramp.
  const rail = (from: number, to: number) => {
    railing(k, X((from + to) / 2), Z(quay + .03), to - from, 'x', top);
    solid(quay + .03, (from + to) / 2, .014, to - from, .18);
  };
  rail(-w * .485, -.52);
  rail(1.01, w * .485);

  // Shelter for foot passengers beyond the lanes.
  const shelter = { along: 3.3, across: -1.27 };
  block(shelter.along, shelter.across - .02, .9, .3, top + .3, .02, STEEL);
  for (const at of [-.42, .42]) {
    block(shelter.along + at, shelter.across - .14, .02, .02, top, .3, EDGE);
    solid(shelter.along + at, shelter.across - .14, .02, .02, .3);
  }
  block(shelter.along, shelter.across - .155, .84, .008, top + .04, .24, GLASS);
  solid(shelter.along, shelter.across - .155, .84, .012, .28);
  block(shelter.along, shelter.across - .1, .7, .07, top + .045, .015, TIMBER);
  solid(shelter.along, shelter.across - .1, .7, .07, .065);
  for (const at of [-.28, 0, .28]) block(shelter.along + at, shelter.across - .1, .018, .05, top, .045, STEEL);
  for (const [along, across] of [[2.4, -1.35], [2.4, 1.3]]) {
    lamp(k, X(across), Z(along), top);
    solid(along, across, .05, .05, .63);
  }
}

function buildLegacyWaterfront(type: BuildingType, k: MaritimeKit, w: number, d: number): void {
  const cargo = type === BuildingType.TRANS_HARBOR;
  const fishing = type === BuildingType.WATERFRONT_DOCK;
  const shore = -d / 2;
  // The fishing dock is walked on, out to the end of its pier, so its surfaces are recorded.
  const boxes: MaritimeCollisionBox[] = [];
  if (fishing) k.group.userData.collisionBoxes = boxes;
  const solid = (width: number, depth: number, x: number, z: number, top: number) => boxes.push({ x, z, w: width, d: depth, top });
  k.box(w * .98, .18, d * .96, CONCRETE, 0, -.06, .02);
  boxes.push({ x: 0, z: 0, w: w * .98, d, top: FISHING_DECK_TOP, walkable: true });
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
      boxes.push({ x: 0, z: (shore + edgeZ) / 2, w: w * .98, d: reach + .02, top: FISHING_PIER_TOP, walkable: true });
      for (let x = -w * .43; x <= w * .44; x += cargo ? .38 : .28) {
        // Vertical rubber fenders run down the actual quay face beside the hull.
        k.box(.065, .15, .045, RUBBER, x, -.02, edgeZ - .025);
        bollard(k, x, edgeZ + .12);
        k.box(.14, .006, .045, SAFETY, x, .168, edgeZ + .025);
      }
      for (const x of [-w * .43, w * .43]) {
        k.cylinder(.035, .044, .4, STEEL, x, -.21, edgeZ + .08);
        lamp(k, x, edgeZ + .3);
        solid(.05, .05, x, edgeZ + .3, .77);
      }
      if (cargo) {
        for (const x of [-.7, .6]) (hasDockyardCrane() ? dockyardCrane : crane)(k, x, edgeZ);
        for (const z of [edgeZ + .16, edgeZ + .78]) k.box(w * .9, .012, .025, STEEL, 0, .126, z);
      } else {
        // Planked working pier, with ladder and fish handling equipment.
        for (let z = edgeZ + .07; z < shore; z += .09) k.box(w * .96, .005, .009, 0x665f51, 0, .128, z);
        for (const x of [-.12, .12]) k.box(.015, .32, .018, STEEL, x + .55, -.15, edgeZ - .04);
        for (let y = -.12; y < .14; y += .065) k.box(.26, .012, .018, STEEL, .55, y, edgeZ - .04);
      }
    } else {
      // Open water in the centre; walkable fingers either side of the real boat.
      const side = .25;
      const tipZ = bz - .45;
      for (const dx of [-side, side]) {
        const x = bx + dx;
        k.box(.12, .075, shore - tipZ + .08, TIMBER, x, .025, (shore + tipZ) / 2);
        for (const z of [tipZ + .06, bz + .26]) {
          k.cylinder(.025, .03, .32, STEEL, x, -.14, z);
          bollard(k, x, z, .1);
          k.box(.025, .09, .12, RUBBER, x - Math.sign(dx) * .065, .005, z);
        }
      }
      // Gangway meets the bow, leaving the entire arrival channel open.
      const landingZ = bz + .38;
      k.box(side * 2 + .12, .06, .16, TIMBER, bx, .04, landingZ);
      k.box(.065, .17, .065, EDGE, bx + side, .1, bz + .05);
      k.box(.04, .025, .04, 0x6f9eaa, bx + side, .27, bz + .05);
    }
  }
  if (cargo) {
    const colors = [0x84544b, 0x536975, 0x69735b, 0xa58c60, 0x527b7c];
    for (let row = 0; row < 2; row++) for (let col = 0; col < 4; col++) {
      const x = -w * .39 + col * .62, z = d * .08 + row * .32;
      container(k, x, z, .14, colors[(col + row) % colors.length]);
      if ((col + row) % 3 !== 1) container(k, x, z, .14 + FREIGHT_CONTAINER_20.h, colors[(col + row + 2) % colors.length]);
    }
    cabin(k, w * .32, d * .21, w * .27, d * .42, .48, 0xa5a59a);
    // Warehouse roller doors, loading apron and roof vents.
    for (const x of [w * .25, w * .39]) k.box(.23, .27, .025, STEEL, x, .14, d * .21 - d * .21 - .02);
    for (let i = 0; i < 6; i++) k.box(.16, .004, .025, EDGE, -w * .34 + i * .36, .125, d * .44);
  } else if (fishing) {
    cabin(k, -w * .19, d * .2, w * .48, d * .4, .39, 0x777d72);
    solid(w * .48 + .04, d * .4 + .04, -w * .19, d * .2, .57);
    k.box(w * .48, .028, .3, STEEL, -w * .19, .46, -d * .04);
    for (let i = 0; i < 4; i++) {
      k.box(.15, .09, .12, i % 2 ? 0x788b8a : 0xa09477, w * .2 + (i % 2) * .19, .14 + Math.floor(i / 2) * .09, .18);
    }
    solid(.34, .12, w * .2 + .095, .18, .32);
    railing(k, w * .47, .2, d * .7, 'z');
    solid(.014, d * .7, w * .47, .2, .32);
  } else {
    cabin(k, 0, d * .2, w * .73, d * .48, .36, 0xb9b4a4);
    // A slim projecting canopy, columns and paving replace the chunky toy roof.
    k.box(w * .82, .025, .4, STEEL, 0, .53, -d * .12);
    for (const x of [-w * .36, w * .36]) k.box(.024, .38, .024, EDGE, x, .14, -d * .22);
    for (const x of [-w * .44, w * .44]) lamp(k, x, d * .12);
    railing(k, 0, d * .46, w * .92, 'x');
    for (const x of [-w * .34, w * .34]) {
      k.box(.25, .025, .09, TIMBER, x, .22, d * .4);
      for (const dx of [-.08, .08]) k.box(.018, .08, .06, STEEL, x + dx, .14, d * .4);
    }
  }
}

function batchWaterfront(group: THREE.Group): void {
  // Batch repeated details by finish so a detailed port does not cost hundreds of draw calls.
  const finishes = new Map<string, THREE.Mesh[]>();
  for (const child of [...group.children]) {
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
      group.remove(old); old.geometry.dispose();
      if (index > 0) (old.material as THREE.Material).dispose();
    }
    group.add(mesh);
  }
}
