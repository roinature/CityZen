import type { FloorPlan, PlanAccent, PlanProp } from './FloorPlan.js';
import { getShopInfo, type ShopKind } from '../explore/PlayerWallet.js';
import { STEEL, WOOD, block, door, item, painting, room } from './kit.js';

/**
 * The shop floor behind a shopfront: one room, the street door on its +z wall,
 * a counter across the back with the shopkeeper behind it, and what the shop
 * sells along the side walls. The middle stays clear from the door to the counter.
 */
const W = -0.6, E = 0.6, N = -0.65, S = 0.35;
/** Middle of the counter, and where the shopkeeper stands behind it. */
export const SHOP_COUNTER = { x: 0, z: -0.35, w: 0.5, d: 0.07 };
export const SHOP_KEEPER = { x: 0, z: -0.47 };
/** Where a customer stands to be served: just in front of the counter. */
export const SHOP_SERVE = { x: 0, z: SHOP_COUNTER.z + SHOP_COUNTER.d / 2 + 0.09 };

const ACCENTS: Record<ShopKind, PlanAccent> = {
  clothes: { dado: 0x4f8fd9, dadoShade: 0x467fc2, door: 0x2c4f7a },
  barber: { dado: 0xd9534f, dadoShade: 0xc24a46, door: 0x7a2c2a },
  laundry: { dado: 0x3fb6a8, dadoShade: 0x37a194, door: 0x24675f },
  tattoo: { dado: 0x8a5fd0, dadoShade: 0x7a54b8, door: 0x3d2a5c },
  cars: { dado: 0xe0a23a, dadoShade: 0xc78f33, door: 0x5b4530 },
  guns: { dado: 0x70787f, dadoShade: 0x636a70, door: 0x2d3236 },
  saddles: { dado: 0xa9713d, dadoShade: 0x956435, door: 0x4a2f18 },
};

const BLACK = 0x1d1e21, WHITE = 0xeef0f0, GLASS = 0x9fc6d4, CHROME_DARK = 0x9aa3a8;

/** The counter, the low cabinets either side of it that close off the back, and the shelves on the back wall. */
function counter(accent: number, wares: readonly number[]): PlanProp[] {
  const { x, z, w, d } = SHOP_COUNTER;
  const side = (E - W - w) / 2;
  const props: PlanProp[] = [
    block(x, z, w, d, 0.085, WOOD),
    block(x, z, w + 0.01, d + 0.01, 0.008, 0xe9e2d2, 0.085, false),
    block(x, z + d / 2 + 0.002, w * 0.9, 0.004, 0.03, accent, 0.04, false),
    block(x + 0.14, z, 0.06, 0.04, 0.03, 0x2b2d31, 0.093, false),
    block(W + side / 2, z, side, d, 0.1, accent),
    block(E - side / 2, z, side, d, 0.1, accent),
    block(0, N + 0.03, E - W - 0.02, 0.05, 0.26, WOOD),
  ];
  // Rows of goods on the back shelves.
  for (const [row, y] of [0.07, 0.14, 0.21].entries()) {
    for (let i = 0; i < 9; i++) {
      const color = wares[(i + row * 2) % wares.length];
      props.push(block(W + 0.1 + i * 0.125, N + 0.07, 0.08, 0.03, 0.045, color, y, false));
    }
  }
  return props;
}

function clothes(): PlanProp[] {
  const colors = [0x24365e, 0x55613a, 0xb3312c, 0xc9b48d, 0x8fc0e0, 0x2e3136, 0xeeeae0, 0xc22f2f];
  const props: PlanProp[] = [];
  for (const s of [-1, 1]) {
    const x = s * 0.5;
    props.push(block(x, -0.03, 0.05, 0.42, 0.02, STEEL));
    props.push(block(x, -0.03, 0.01, 0.42, 0.008, STEEL, 0.19, false));
    for (const z of [-0.23, 0.17]) props.push(block(x, z, 0.008, 0.008, 0.19, STEEL, 0, false));
    for (let i = 0; i < 8; i++) {
      props.push(block(x, -0.2 + i * 0.05, 0.06, 0.018, 0.1, colors[(i + (s > 0 ? 3 : 0)) % colors.length], 0.085, false));
    }
  }
  // Two mannequins in the front window.
  for (const [x, color] of [[-0.42, 0x24365e], [0.42, 0xb3312c]] as const) {
    props.push(block(x, 0.27, 0.06, 0.06, 0.012, STEEL));
    props.push(block(x, 0.27, 0.05, 0.035, 0.07, 0x2b3340, 0.012, false));
    props.push(block(x, 0.27, 0.06, 0.04, 0.06, color, 0.082, false));
    props.push(block(x, 0.27, 0.025, 0.025, 0.03, 0xe8d9c4, 0.142, false));
  }
  props.push(item('pottedPlant', 0.27, 0.28, 0.06, 0.06, 0.13));
  return props;
}

function barber(): PlanProp[] {
  const props: PlanProp[] = [];
  // Two chairs facing a long mirror on the left wall, a basin between them.
  for (const z of [-0.18, 0.1]) {
    props.push(block(-0.44, z, 0.08, 0.08, 0.045, CHROME_DARK));
    props.push(block(-0.44, z, 0.09, 0.09, 0.025, 0x8f2a28, 0.045, false));
    props.push(block(-0.405, z, 0.02, 0.09, 0.07, 0x8f2a28, 0.07, false));
    props.push(block(-0.56, z, 0.06, 0.14, 0.07, WHITE));
  }
  props.push(block(-0.596, -0.04, 0.006, 0.52, 0.11, 0xcfe3ea, 0.11, false));
  props.push(block(-0.592, -0.04, 0.004, 0.55, 0.13, 0xb08d3f, 0.1, false));
  // A pole by the door and a bench of waiting chairs on the right.
  props.push(block(-0.5, 0.29, 0.025, 0.025, 0.2, 0xd9534f, 0.02, false));
  props.push(block(-0.5, 0.29, 0.035, 0.035, 0.02, STEEL));
  for (const z of [-0.15, -0.03, 0.09]) props.push(item('chair', 0.52, z, 0.08, 0.08, 0.15, -Math.PI / 2));
  props.push(item('tableCoffee', 0.5, 0.2, 0.09, 0.09, 0.05));
  props.push(...painting(0.598, -0.03, 'z', 0x3b4a5a, 0.2));
  return props;
}


function laundry(): PlanProp[] {
  const props: PlanProp[] = [];
  // A row of machines along each side wall, round doors facing the aisle.
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const z = -0.24 + i * 0.13;
      props.push(block(s * 0.53, z, 0.11, 0.115, 0.13, WHITE));
      props.push(block(s * 0.474, z, 0.004, 0.065, 0.065, 0x2c3e46, 0.035, false));
      props.push(block(s * 0.474, z, 0.003, 0.045, 0.045, GLASS, 0.045, false));
      props.push(block(s * 0.53, z, 0.1, 0.1, 0.008, 0x3fb6a8, 0.13, false));
    }
  }
  props.push(item('chair', -0.25, 0.27, 0.08, 0.08, 0.15, Math.PI));
  props.push(item('chair', 0.25, 0.27, 0.08, 0.08, 0.15, Math.PI));
  return props;
}

function tattoo(): PlanProp[] {
  const props: PlanProp[] = [
    // A padded bench with its lamp and the artist's stool.
    block(-0.45, -0.08, 0.11, 0.26, 0.07, BLACK),
    block(-0.45, -0.17, 0.1, 0.07, 0.04, 0x2a2a2e, 0.07, false),
    block(-0.33, -0.05, 0.05, 0.05, 0.06, STEEL),
    block(-0.55, 0.08, 0.012, 0.012, 0.25, STEEL, 0, false),
    block(-0.52, 0.08, 0.07, 0.04, 0.02, 0xfff2c4, 0.24, false),
    // Couch to wait on.
    item('loungeSofa', 0.5, 0.05, 0.12, 0.26, 0.12, -Math.PI / 2),
    item('pottedPlant', -0.5, 0.28, 0.06, 0.06, 0.13),
  ];
  // Flash sheets on the right wall.
  for (const [i, color] of [0x8a5fd0, 0xb3312c, 0x2f6fb0, 0x3c8d5a].entries()) {
    props.push(...painting(0.598, -0.27 + i * 0.12, 'z', color, 0.09));
  }
  return props;
}

function cars(): PlanProp[] {
  const props: PlanProp[] = [];
  // A car on show either side of the aisle, nose to the window, on a turntable.
  for (const [x, paint] of [[-0.39, 0xe0a23a], [0.39, 0x2f6fb0]] as const) {
    const z = -0.03;
    props.push(block(x, z, 0.23, 0.42, 0.012, 0xd8d8d8));
    props.push(block(x, z, 0.16, 0.34, 0.045, paint, 0.025, false));
    props.push(block(x, z + 0.02, 0.14, 0.17, 0.04, 0x1b2b36, 0.07, false));
    for (const dx of [-0.08, 0.08]) for (const dz of [-0.11, 0.11]) {
      props.push(block(x + dx, z + dz, 0.02, 0.06, 0.05, BLACK, 0.012, false));
    }
  }
  props.push(item('pottedPlant', -0.53, 0.28, 0.06, 0.06, 0.13));
  props.push(item('pottedPlant', 0.53, 0.28, 0.06, 0.06, 0.13));
  return props;
}

function guns(): PlanProp[] {
  const props: PlanProp[] = [];
  for (const s of [-1, 1]) {
    // Glass cases along the walls, and racks above them.
    props.push(block(s * 0.52, -0.02, 0.1, 0.42, 0.07, 0x3a3f44));
    props.push(block(s * 0.52, -0.02, 0.1, 0.42, 0.04, GLASS, 0.07, false));
    for (let i = 0; i < 4; i++) {
      props.push(block(s * 0.52, -0.17 + i * 0.1, 0.04, 0.06, 0.008, BLACK, 0.08, false));
      props.push(block(s * 0.596, -0.17 + i * 0.1, 0.006, 0.035, 0.16, 0x2a2c2f, 0.13, false));
    }
    props.push(block(s * 0.598, -0.02, 0.004, 0.46, 0.2, 0x6d5646, 0.11, false));
  }
  return props;
}

/** Saddles over wooden stands along both walls, and bridles hung above them. */
function saddles(): PlanProp[] {
  const props: PlanProp[] = [];
  for (const s of [-1, 1]) {
    for (const [i, leather] of [0x6b3d20, 0x211915, 0xb4763a].entries()) {
      const x = s * 0.5, z = -0.2 + i * 0.17;
      props.push(block(x, z, 0.05, 0.04, 0.07, WOOD));
      props.push(block(x, z, 0.1, 0.085, 0.012, (i + s) % 2 ? 0x8c3129 : 0x2f6f6a, 0.07, false));
      props.push(block(x, z, 0.085, 0.07, 0.025, leather, 0.082, false));
      for (const dx of [-0.033, 0.033]) props.push(block(x + dx, z, 0.016, 0.065, 0.018, leather, 0.107, false));
      props.push(block(s * 0.596, z, 0.006, 0.05, 0.09, leather, 0.17, false));
    }
  }
  return props;
}

const DRESSING: Record<ShopKind, () => PlanProp[]> = { clothes, barber, laundry, tattoo, cars, guns, saddles };
const WARES: Record<ShopKind, readonly number[]> = {
  clothes: [0x24365e, 0xc9b48d, 0xb3312c, 0x55613a, 0xeeeae0],
  barber: [0xeeeae0, 0x3b4a5a, 0xd9534f, 0x2f6fb0],
  laundry: [0xf0c63c, 0x3fb6a8, 0xeeeae0, 0x8fc0e0],
  tattoo: [0x1d1e21, 0x8a5fd0, 0xb3312c, 0x3c8d5a],
  cars: [0xe0a23a, 0x2d2f33, 0xc9d2d6, 0x2f6fb0],
  guns: [0x2a2c2f, 0x55613a, 0x6d5646, 0x3a3f44],
  saddles: [0x6b3d20, 0xb4763a, 0x8c3129, 0x3d200f],
};

const plans = new Map<string, FloorPlan>();

function shadeHex(hex: number, factor: number): number {
  const r = Math.min(255, Math.max(0, Math.round(((hex >> 16) & 0xff) * factor)));
  const g = Math.min(255, Math.max(0, Math.round(((hex >> 8) & 0xff) * factor)));
  const b = Math.min(255, Math.max(0, Math.round((hex & 0xff) * factor)));
  return (r << 16) | (g << 8) | b;
}

function accentFor(kind: ShopKind): { key: string; accent: PlanAccent } {
  const colorStr = getShopInfo(kind).color;
  const parsed = Number.parseInt(colorStr.replace(/^#/, ''), 16);
  if (!Number.isFinite(parsed)) return { key: kind, accent: ACCENTS[kind] };
  return {
    key: `${kind}:${parsed.toString(16)}`,
    accent: {
      dado: parsed,
      dadoShade: shadeHex(parsed, 0.88),
      door: shadeHex(parsed, 0.52),
    },
  };
}

/** The shop floor for a kind of shop; cached per kind and culture accent colour. */
export function shopFloorPlan(kind: ShopKind): FloorPlan {
  const { key, accent } = accentFor(kind);
  let plan = plans.get(key);
  if (plan) return plan;
  plan = {
    accent,
    wings: [{ id: 'shop', x0: W, z0: N, x1: E, z1: S, height: 1, style: 'shop' }],
    annexes: [],
    keepClear: [],
    streetDoor: door(0, S, 0.17),
    lift: { x: 0, z: N + 0.2 },
    floors: [{
      id: 'ground',
      name: 'Shop floor',
      rooms: [room('shop', 'Shop floor', W, N, E, S)],
      doors: [],
      props: [...counter(accent.dado, WARES[kind]), ...DRESSING[kind]()],
    }],
  };
  plans.set(key, plan);
  return plan;
}
