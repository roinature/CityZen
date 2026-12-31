// The tiling pictures of the Wild West buildings modelled with Bob: see build-false-front-house.mjs and
// build-wild-west-zones.mjs. All are near white, for the vertex colours to tint.
import { png, random } from './bob-building.mjs';

const SIZE = 256;

/** A picture near white, for the vertex colour to tint. `shade(x, y)` gives light and warmth. */
function picture(shade) {
  const pixels = new Uint8Array(SIZE * SIZE * 3);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const [light, warm] = shade(x, y);
    pixels.set([light + warm, light, light - warm].map(v => Math.max(0, Math.min(255, Math.round(v)))), (y * SIZE + x) * 3);
  }
  return png(SIZE, pixels);
}

/** Eight boards of 32 pixels, each its own tone with grain along it and one butt joint. */
function boards(seed, edge) {
  const rand = random(seed);
  const list = Array.from({ length: 8 }, () => ({
    joint: Math.floor(rand() * SIZE), tones: [196 + rand() * 44, 196 + rand() * 44], warm: rand() * 8,
    grain: Array.from({ length: 32 }, () => (rand() - 0.5) * 22),
  }));
  return (along, across) => {
    const { joint, tones, warm, grain } = list[Math.floor(across / 32)], at = across % 32;
    const gap = Math.min(Math.abs(along - joint), SIZE - Math.abs(along - joint)) < 1;
    const light = tones[along < joint ? 0 : 1] + grain[at];
    return [light * (gap ? 0.5 : edge(at)), warm];
  };
}

/** Lapped siding: the foot of each board throws a shadow on the next. */
export function drawSiding() {
  const board = boards(1875, at => at >= 29 ? 0.48 : at >= 27 ? 1.08 : at < 3 ? 0.86 : 1);
  return picture((x, y) => board(x, y));
}

/** Upright boards with open joints, for the plain walls and the boardwalk. */
export function drawBoards() {
  const board = boards(1876, at => at < 2 ? 0.45 : at === 2 || at === 31 ? 0.85 : 1);
  return picture((x, y) => board(y, x));
}

/** Split shingles in eight courses that break joint, of uneven width and length. */
export function drawShingle() {
  const rand = random(1877), rows = Array.from({ length: 8 }, () => {
    const cuts = [];
    for (let x = 0; x < SIZE - 12; x += 16 + Math.floor(rand() * 14)) cuts.push({ x, light: 160 + rand() * 80, warm: rand() * 10, foot: 27 + Math.floor(rand() * 4) });
    return cuts;
  });
  return picture((x, y) => {
    const course = Math.floor(y / 32), down = y % 32, along = (x + course * 11) % SIZE;
    const { x: left, light, warm, foot } = rows[course].findLast(cut => cut.x <= along);
    return [light * (down >= foot ? 0.45 : along - left < 2 ? 0.55 : down < 4 ? 0.84 : 1), warm];
  });
}

/** Sheet iron with a standing seam every 32 pixels, and a lap across each sheet. */
export function drawTin() {
  const rand = random(1878);
  const sheets = Array.from({ length: 8 }, () => ({ light: 206 + rand() * 32, lap: Math.floor(rand() * SIZE), warm: rand() * 12 }));
  const streaks = Array.from({ length: SIZE }, () => (rand() - 0.5) * 12);
  return picture((x, y) => {
    const { light, lap, warm } = sheets[x >> 5], at = x % 32;
    const rust = Math.max(0, 1 - ((y - lap + SIZE) % SIZE) / 60);
    const seam = at < 2 ? 1.1 : at < 5 ? 0.6 : 1;
    return [(light + streaks[x] - rust * 22) * (y === lap ? 0.6 : seam), warm + rust * 14];
  });
}

/** Rows of half-round clay tiles: light on the crown, dark in the valley, each lapping the one below. */
export function drawTile() {
  const rand = random(1879);
  const tones = Array.from({ length: 8 * 5 }, () => [206 + rand() * 48, rand() * 12]);
  return picture((x, y) => {
    const row = Math.min(4, Math.floor(y / 51.2)), down = (y / 51.2) % 1, across = (x % 32) / 32;
    const [light, warm] = tones[row * 8 + (x >> 5)];
    const round = 0.52 + 0.48 * Math.sin(across * Math.PI);
    return [light * round * (down > 0.92 ? 0.55 : down < 0.1 ? 0.86 : 1), warm];
  });
}

/** Mud plaster: soft blotches and a few hairline cracks, the same at opposite edges. */
export function drawAdobe() {
  const rand = random(1880), turn = 2 * Math.PI / SIZE;
  const waves = Array.from({ length: 9 }, () => [Math.ceil(rand() * 5), Math.ceil(rand() * 5), rand() * 6.28, 3 + rand() * 4]);
  const cracks = Array.from({ length: 7 }, () => [rand() * SIZE, rand() * SIZE, 20 + rand() * 40, rand() * 6.28]);
  return picture((x, y) => {
    const blotch = waves.reduce((sum, [u, v, phase, tall]) => sum + tall * Math.sin((x * u + y * v) * turn + phase), 0);
    const cracked = cracks.some(([cx, cy, long, phase]) => {
      const down = (y - cy + SIZE) % SIZE;
      return down < long && Math.abs(((x - cx + SIZE) % SIZE) - 8 - 5 * Math.sin(down * 0.16 + phase)) < 0.6;
    });
    return [Math.round((226 + blotch * 0.8) / 4) * 4 - (cracked ? 42 : 0), 4];
  });
}
