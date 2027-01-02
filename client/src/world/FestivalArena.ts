import * as THREE from 'three';
import { CELL_SIZE, UNITS_PER_METRE, type CultureConfig } from '@cityzen/shared';
import layout from './festivalArenaLayout.json' with { type: 'json' };
import { GrazingAnimals, loadAnimalModel, loadAnimalTack, type AnimalModel } from './GrazingAnimals.js';
import { createDLCVehicleMesh, getRegisteredDLCVehicleSpecs, loadDLCVehicleModel } from './DLCVehicleModels.js';
import { HUMAN_HEIGHT } from './HumanScale.js';
import {
  SKIN, createFigure, disposeFigure, dress, loadFestivalPeople, outfitOf, pick, setFrame, type ClipData, type Figure, type Outfit, type People,
} from './people/PeopleFigures.js';

/**
 * The Festival Arena of the Ancient India pack, live: people on the stands, wrestlers in the ring, a procession of
 * elephants round it and two racing chariots. The model is an empty ground (scripts/eras/ancient-india.mjs); it and
 * this file share festivalArenaLayout.json, measured in the model's own units with the front to +Z.
 * Finds that ground in a placed building.
 */
export function festivalGround(model: THREE.Object3D): THREE.Object3D | undefined {
  // By its mark, not its name: arenas of packs built before this had painted people and elephants of their own.
  let found: THREE.Object3D | undefined;
  model.traverse(node => { if (node.userData.festivalGround) found ??= node; });
  return found;
}

const { floor: FLOOR, ring: RING, tiers: TIERS, stands: STANDS, pavilion: PAVILION, gate: GATE, elephants: TRACK, chariots: RACE } = layout;
const STAND_DEPTH = TIERS.rows * TIERS.run;

// ── What can be walked on ──────────────────────────────────────────────────

export interface ArenaCollisionPart { min: [number, number, number]; max: [number, number, number]; walkable?: boolean }

/** The arena's floors, tiers, walls and posts, in the model's units. */
export function festivalArenaParts(): ArenaCollisionPart[] {
  const parts: ArenaCollisionPart[] = [];
  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, walkable?: boolean) => parts.push({
    min: [Math.min(x0, x1), y0, Math.min(z0, z1)], max: [Math.max(x0, x1), y1, Math.max(z0, z1)], ...(walkable && { walkable }),
  });
  box(-33.6, 0, -28, 33.6, 0.3, 28, true);
  box(-33.2, 0, -27.6, 33.2, FLOOR, 27.6, true);
  // The round ring, in strips.
  for (let i = -3; i <= 3; i++) {
    const w = RING.radius * 2 / 7, half = Math.sqrt(RING.radius ** 2 - (i * w) ** 2);
    box((i - 0.5) * w, 0, -half, (i + 0.5) * w, RING.top, half, true);
  }
  for (const { x, z, turn, half } of STANDS) {
    const c = Math.round(Math.cos(turn * Math.PI / 2)), s = Math.round(Math.sin(turn * Math.PI / 2));
    const slab = (from: number, to: number, side: number, top: number, walkable?: boolean) =>
      box(x - side * c + from * s, 0, z + side * s + from * c, x + side * c + to * s, top, z - side * s + to * c, walkable);
    const top = FLOOR + TIERS.rows * TIERS.rise;
    for (let i = 0; i < TIERS.rows; i++) slab(i * TIERS.run, STAND_DEPTH, half, FLOOR + (i + 1) * TIERS.rise, true);
    slab(STAND_DEPTH, STAND_DEPTH + TIERS.wall, half + 0.15, top + TIERS.parapet);
  }
  const { half, front, back, top, steps, stepHalf, columns } = PAVILION;
  box(-half, 0, back, half, top, front, true);
  for (let i = 1; i < steps; i++) box(-stepHalf, 0, front, stepHalf, top - i * TIERS.rise, front + i * TIERS.run, true);
  const w = half - 0.5, roof = top + columns + 0.3;
  box(-w, top, back + 0.35, w, roof, back + 0.65);
  for (const s of [-1, 1]) for (const z of [(front + back) / 2 - 0.9, (front + back) / 2 + 1]) box(s * (w - 0.3) - 0.2, top, z - 0.2, s * (w - 0.3) + 0.2, roof, z + 0.2);
  // The front row of six pillars, as `colonnade` spaces them.
  for (let i = 0; i < 6; i++) {
    const x = (i / 5 - 0.5) * (w * 2 - 0.45);
    box(x - 0.2, top, front - 0.8, x + 0.2, roof, front - 0.4);
  }
  for (const s of [-1, 1]) box(s * 0.75 - 0.5, top, back + 1.3, s * 0.75 + 0.5, top + 1.2, back + 1.5);
  box(-w - 0.5, roof, back, w + 0.5, roof + 2, front);
  const post = GATE.width * 0.065;
  for (const s of [-1, 1]) box(s * GATE.width * 0.34 - post, 0, GATE.z - post, s * GATE.width * 0.34 + post, GATE.height, GATE.z + post);
  return parts;
}

// ── Who is there ───────────────────────────────────────────────────────────

/** Whether a cloth could be taken for bare skin. */
export function skinLike(hex: number): boolean {
  const apart = (a: number, b: number) => Math.hypot((a >> 16) - (b >> 16), (a >> 8 & 255) - (b >> 8 & 255), (a & 255) - (b & 255));
  return SKIN.some(skin => apart(hex, skin) < 32);
}

/** Splits what an elephant wears into its cloth, white for a tint, and its gold and wood, which keep their colours. */
function clothAndTrim({ geometry }: AnimalModel): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const index = geometry.index!, paint = geometry.getAttribute('color'), cloth: number[] = [], trim: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    (corners.some(v => paint.getZ(v) > 0.9) ? cloth : trim).push(...corners);
  }
  return [cloth, trim].map(corners => {
    const part = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(geometry.attributes)) part.setAttribute(name, attribute);
    return part.setIndex(corners);
  }) as [THREE.BufferGeometry, THREE.BufferGeometry];
}

/** A repeatable roll in [0, 1). */
export function roll(n: number): number {
  let h = Math.imul(n + 1, 0x9e3779b1) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** A place on a stand; `yaw` faces the ground. All in the model's units. */
export interface ArenaSeat { x: number; y: number; z: number; yaw: number; standing: boolean }

export const MAX_SPECTATORS = 900;
const SEAT_PITCH = 0.72;
/** Metres someone sitting has their feet ahead of the edge they sit on. */
const SIT_FORWARD = 0.1;

/** Where the spectators are: the lower rows nearly full, the upper ones emptier, the aisles clear. */
export function festivalArenaSeats(): ArenaSeat[] {
  const seats: ArenaSeat[] = [];
  let n = 0;
  STANDS.forEach(({ x, z, turn, half, aisles }) => {
    const yaw = turn * Math.PI / 2, c = Math.cos(yaw), s = Math.sin(yaw);
    for (let row = 0; row < TIERS.rows; row++) {
      const fill = 0.95 * (1 - row / TIERS.rows) ** 0.9;
      for (let side = -half + 0.5; side <= half - 0.5; side += SEAT_PITCH) {
        n++;
        if (aisles.some(at => Math.abs(side - at) < TIERS.aisle / 2 + 0.3) || roll(n * 7) > fill) continue;
        const standing = roll(n * 7 + 1) < 0.16;
        // Sitting, their feet are on the row below.
        const deep = row * TIERS.run + (standing ? TIERS.run / 2 : -0.05), along = side + (roll(n * 7 + 2) - 0.5) * 0.2;
        seats.push({ x: x + along * c + deep * s, z: z - along * s + deep * c, y: FLOOR + (row + (standing ? 1 : 0)) * TIERS.rise, yaw: yaw + Math.PI + (roll(n * 7 + 3) - 0.5) * 0.5, standing });
      }
    }
  });
  if (seats.length <= MAX_SPECTATORS) return seats;
  return seats.filter((_, i) => Math.floor(i * MAX_SPECTATORS / seats.length) !== Math.floor((i - 1) * MAX_SPECTATORS / seats.length));
}

/** A lap round an ellipse, walked at an even pace. */
class Lap {
  readonly length: number;
  private readonly at: number[] = [0];
  constructor(private readonly a: number, private readonly b: number) {
    const steps = 360;
    for (let i = 1; i <= steps; i++) {
      const p = i / steps * 2 * Math.PI, q = (i - 1) / steps * 2 * Math.PI;
      this.at.push(this.at[i - 1] + Math.hypot(a * (Math.cos(p) - Math.cos(q)), b * (Math.sin(p) - Math.sin(q))));
    }
    this.length = this.at[steps];
  }

  /** The place `distance` along, `side` to the right of the line, the way it heads and how sharply it bends. */
  place(distance: number, side = 0): { x: number; z: number; dx: number; dz: number; bend: number } {
    const d = ((distance % this.length) + this.length) % this.length;
    let low = 0, high = this.at.length - 1;
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (this.at[middle] <= d) low = middle; else high = middle;
    }
    const t = (low + (d - this.at[low]) / (this.at[high] - this.at[low])) / (this.at.length - 1) * 2 * Math.PI;
    const tx = -this.a * Math.sin(t), tz = this.b * Math.cos(t), speed = Math.hypot(tx, tz);
    const dx = tx / speed, dz = tz / speed;
    return { x: this.a * Math.cos(t) - dz * side, z: this.b * Math.sin(t) + dx * side, dx, dz, bend: this.a * this.b / speed ** 3 };
  }
}

const walkLap = new Lap(TRACK.a, TRACK.b);
const raceLap = new Lap(RACE.a, RACE.b);

export const ELEPHANTS = 8;
/** Model units between one elephant and the next. */
const ELEPHANT_GAP = 5.6;
/** Metres per second: elephants in procession, and the chariots. */
const WALK_SPEED = 1.15;
const RACE_SPEEDS = [7.4, 6.9];
/** The procession walks this long, then stands this long while the elephants salute, in seconds. */
const MARCH = 34, HALT = 8;
/** A bout: the wrestlers circle, then grapple, in seconds. */
const CIRCLE = 7, GRAPPLE = 9;
/** Cloths of the caparisons. */
const CLOTHS = [0xb02c33, 0x2c4a86, 0x147a7e, 0xc8741a, 0x7a2f6d];
/** Places on an elephant, in its body lengths (printed by scripts/build-elephant.py), for a rider's hips. */
const MAHOUT = { x: 0.128, y: 0.495 }, HOWDAH = { x: -0.19, y: 0.575 };
/** A sitting person's hips from the point between their feet, in metres. */
const HIPS = { y: 0.5, z: -0.3 };
/** Within this many cells of the camera, a spectator is drawn in full detail. */
const NEAR = 1.3;
const MAX_NEAR = 48;

interface Person {
  /** Their figure, by its place in the pack, and their clothes. */
  figure: number;
  outfit: Outfit;
  clip: ClipData;
  /** Where they are in their clip, 0 to 1. */
  phase: number;
  /** Seconds their clip takes them; 0 when their phase is set by the ground they cover. */
  pace: number;
  matrix: THREE.Matrix4;
  /** Casts a soft shadow: those on their feet down on the ground. */
  shadow: boolean;
}

interface Arena {
  id: string;
  model: THREE.Group;
  /** The model's units to the town's cells. */
  place: THREE.Matrix4;
  yaw: number;
  size: number;
  seated: Person[];
  /** The procession's people: where they walk, ahead of the first elephant or beside one. */
  marchers: Array<{ person: Person; behind: number; side: number }>;
  riders: Array<{ person: Person; elephant: number; at: { x: number; y: number } }>;
  wrestlers: Person[];
  chariots: Array<{ holder: THREE.Group; body: THREE.Group; at: number; side: number }>;
  clock: number;
  marched: number;
  /** 0 standing to 1 in full walk. */
  stride: number;
}

interface Bodies { x: number; z: number; dx: number; dz: number; half: number; radius: number }

/** Soft round shadow, like the crowd's: moving things would redraw the cached sun shadows every frame. */
export function softShadows(count: number, name = 'festival-shadows'): THREE.InstancedMesh {
  const size = 32, pixels = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const r = Math.hypot(i % size - 15.5, Math.floor(i / size) - 15.5) / 15.5;
    pixels[i * 4 + 3] = 255 * Math.max(0, 1 - r) ** 0.8;
  }
  const map = new THREE.DataTexture(pixels, size, size);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
    map, color: 0x050814, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }), count);
  mesh.name = name;
  mesh.renderOrder = -1;
  mesh.count = 0;
  return mesh;
}

/** Everything alive in the town's festival arenas. Places are in the town's cells, like the crowd's. */
export class FestivalArenas {
  readonly group = new THREE.Group();
  private arenas: Arena[] = [];
  private people: People | null = null;
  private elephant: AnimalModel | null = null;
  private tack: AnimalModel | null = null;
  private loading = false;
  private colours?: CultureConfig['citizenColors'];
  private near: Figure[] = [];
  private far: Figure[] = [];
  private herd: GrazingAnimals | null = null;
  private cloths: THREE.InstancedMesh[] = [];
  private shadows: THREE.InstancedMesh | null = null;
  private bodies: Bodies[] = [];
  private bounds = new THREE.Sphere();
  private matrix = new THREE.Matrix4();
  private local = new THREE.Matrix4();
  private point = new THREE.Vector3();
  private eye = new THREE.Vector3();
  private turn = new THREE.Quaternion();
  private unit = new THREE.Vector3(1, 1, 1);
  private static readonly UP = new THREE.Vector3(0, 1, 0);

  constructor() {
    this.group.name = 'festival-arenas';
  }

  /** The open arenas and their models, whenever the town's buildings change. */
  sync(open: ReadonlyArray<{ id: string; model: THREE.Group }>, colours?: CultureConfig['citizenColors']): void {
    const recoloured = JSON.stringify(colours) !== JSON.stringify(this.colours);
    this.colours = colours;
    const same = open.length === this.arenas.length && open.every((o, i) => this.arenas[i].id === o.id && this.arenas[i].model === o.model);
    if (same && !recoloured) {
      // A building may be lifted onto regraded ground without being made again.
      for (const arena of this.arenas) if (this.locate(arena)) this.seat(arena);
      return;
    }
    const before = new Map(this.arenas.map(a => [a.id, a]));
    this.clearMeshes();
    this.arenas = open.map(({ id, model }) => {
      const last = before.get(id);
      const arena: Arena = { id, model, place: new THREE.Matrix4(), yaw: 0, size: 1, seated: [], marchers: [], riders: [], wrestlers: [], chariots: [],
        clock: last?.clock ?? 0, marched: last?.marched ?? 0, stride: last?.stride ?? 1 };
      this.locate(arena);
      return arena;
    });
    if (!this.arenas.length) return;
    if (this.people && this.elephant) this.build();
    else this.load();
  }

  private load(): void {
    if (this.loading) return;
    this.loading = true;
    void Promise.all([loadFestivalPeople(HUMAN_HEIGHT), loadAnimalModel('elephant'), loadAnimalTack('elephant', 'caparison')]).then(([people, elephant, tack]) => {
      this.people = people;
      this.elephant = elephant;
      this.tack = tack;
      if (this.arenas.length) this.build();
    }).catch(error => console.warn('The festival arena stays empty.', error)).finally(() => { this.loading = false; });
  }

  /** Reads where an arena's model stands; true if it moved. */
  private locate(arena: Arena): boolean {
    const shell = festivalGround(arena.model);
    if (!shell) return false;
    const place = new THREE.Matrix4();
    for (let node: THREE.Object3D | null = shell; node; node = node === arena.model ? null : node.parent) {
      node.updateMatrix();
      place.premultiply(node.matrix);
    }
    if (place.equals(arena.place)) return false;
    arena.place.copy(place);
    const e = place.elements;
    arena.yaw = Math.atan2(e[8], e[10]);
    arena.size = Math.hypot(e[0], e[1], e[2]);
    return true;
  }

  private build(): void {
    const people = this.people!;
    const clips = new Map(people.data.clips.map(c => [c.name, c]));
    const clip = (name: string) => clips.get(name) ?? people.data.clips[0];
    const colour = new THREE.Color();
    const palette = (list?: ReadonlyArray<number | string>) => list?.length ? list.map(c => typeof c === 'number' ? c : colour.set(c).getHex()) : undefined;
    const palettes = { tops: palette(this.colours?.tops), bottoms: palette(this.colours?.bottoms) };
    const men = people.data.figures.flatMap((f, i) => f.body === 'male' ? [i] : []), all = people.data.figures.map((_, i) => i);
    let born = 0;
    const person = (name: string, options: { men?: boolean; shadow?: boolean; outfit?: Partial<Outfit> } = {}): Person => {
      const r = (k: number) => roll(born * 11 + k + 50000), c = clip(name), figure = pick(options.men ? men : all, r(0));
      const made: Person = {
        figure, clip: c, phase: r(8), pace: c.walk ? 0 : c.duration * (0.9 + 0.2 * r(9)),
        // Browns for skin, dark hair and sandals; men may go bare-chested, and the pack dyes cloth that colour too.
        outfit: {
          ...outfitOf([0.26 + 0.6 * r(1), 0.2 * r(2), r(3), r(4), 0, r(6), r(7)], men.includes(figure) ? palettes : { ...palettes, tops: palettes.tops?.filter(top => !skinLike(top)) }),
          shoes: 0.05, ...options.outfit,
        },
        matrix: new THREE.Matrix4(), shadow: Boolean(options.shadow),
      };
      born++;
      return made;
    };
    const seats = festivalArenaSeats();
    for (const arena of this.arenas) {
      arena.seated = seats.map((seat, i) => person(seat.standing ? (roll(i * 3) < 0.6 ? 'Dance_Loop' : 'Idle_Loop') : roll(i * 3) < 0.6 ? 'Sitting_Idle_Loop' : 'Sitting_Talking_Loop'));
      // The royal couple, and attendants on the steps' two sides.
      arena.seated.push(person('Sitting_Idle_Loop', { men: true, outfit: { top: 0xe8b53c } }), person('Sitting_Talking_Loop', { outfit: { top: 0xb02c33 } }),
        ...Array.from({ length: 6 }, () => person('Idle_Loop', { men: true })));
      this.seat(arena);
      arena.marchers = [];
      const guard = { top: 0xe58a1f, bottom: 0xf4eee0, legs: 0.75 };
      for (let i = 0; i < 10; i++) arena.marchers.push({ person: person('Walk_Loop', { shadow: true, outfit: guard }), behind: -3.6 - Math.floor(i / 2) * 1.1, side: i % 2 ? 0.7 : -0.7 });
      for (let i = 0; i < ELEPHANTS; i++) for (const side of [-1.3, 1.3]) arena.marchers.push({ person: person('Walk_Loop', { shadow: true, men: true, outfit: guard }), behind: i * ELEPHANT_GAP - 0.9, side });
      arena.riders = Array.from({ length: ELEPHANTS }, (_, i) => [
        { person: person('Sitting_Idle_Loop', { men: true, outfit: { top: 0xf4eee0, bottom: 0xf4eee0 } }), elephant: i, at: MAHOUT },
        { person: person('Sitting_Talking_Loop'), elephant: i, at: HOWDAH },
      ]).flat();
      arena.wrestlers = [0xb02c33, 0x2c4a86].map(bottom => {
        const wrestler = person('Push_Loop', { men: true, shadow: true });
        // Bare but for a loincloth.
        wrestler.outfit = { ...wrestler.outfit, top: wrestler.outfit.skin, sleeve: 0, bottom, legs: 0.12, shoes: 0.16 };
        return wrestler;
      });
      this.harness(arena);
    }
    const counts = new Array<number>(people.data.figures.length).fill(0);
    for (const arena of this.arenas) for (const p of this.everyone(arena)) counts[p.figure]++;
    const figure = (index: number, count: number, low: boolean) => {
      const made = createFigure(people, index, Math.max(1, count), undefined, low);
      made.mesh.name = `festival-${low ? 'far' : 'near'}-${people.data.figures[index].name}`;
      made.mesh.receiveShadow = true;
      this.keep(made.mesh);
      return made;
    };
    this.far = counts.map((count, i) => figure(i, count, true));
    this.near = counts.map((count, i) => figure(i, Math.min(count, MAX_NEAR), false));
    if (this.elephant) {
      const count = ELEPHANTS * this.arenas.length;
      this.herd = new GrazingAnimals('elephant', this.elephant, count, 1);
      this.keep(this.herd.mesh);
      if (this.tack) {
        this.cloths = clothAndTrim(this.tack).map((geometry, part) => {
          const material = this.tack!.material.clone();
          material.side = THREE.DoubleSide;
          const mesh = new THREE.InstancedMesh(geometry, material, count);
          mesh.name = part ? 'festival-trimmings' : 'festival-caparisons';
          mesh.receiveShadow = true;
          if (!part) for (let i = 0; i < count; i++) mesh.setColorAt(i, colour.setHex(CLOTHS[i % CLOTHS.length]));
          this.keep(mesh);
          return mesh;
        });
      }
    }
    this.shadows = softShadows((ELEPHANTS + 30 + 2) * this.arenas.length);
    this.keep(this.shadows);
    this.surround();
    this.move(0);
  }

  /** Adds a mesh, culled by one ball round all the arenas instead of by where its instances happened to start. */
  private keep(mesh: THREE.InstancedMesh): void {
    mesh.frustumCulled = true;
    mesh.boundingSphere = this.bounds;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(mesh);
  }

  private surround(): void {
    const box = new THREE.Box3();
    for (const { place } of this.arenas) for (const x of [-34, 34]) for (const y of [0, 9]) for (const z of [-28, 28]) box.expandByPoint(this.point.set(x, y, z).applyMatrix4(place));
    box.getBoundingSphere(this.bounds);
  }

  private *everyone(arena: Arena): Generator<Person> {
    yield* arena.seated;
    for (const { person } of arena.marchers) yield person;
    for (const { person } of arena.riders) yield person;
    yield* arena.wrestlers;
  }

  /** The pack's own chariots, drawn life-size. */
  private harness(arena: Arena): void {
    const spec = getRegisteredDLCVehicleSpecs().find(s => /(^|[:/])horse-chariot$/.test(s.id));
    if (!spec) return;
    void loadDLCVehicleModel(spec).then(ok => {
      if (!ok || !this.arenas.includes(arena) || arena.chariots.length) return;
      RACE_SPEEDS.forEach((_, i) => {
        const body = createDLCVehicleMesh(spec, () => new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial()));
        if (!body) return;
        const holder = new THREE.Group();
        holder.name = 'festival-chariot';
        holder.add(body);
        this.group.add(holder);
        arena.chariots.push({ holder, body, at: i * 9, side: i ? 0.95 : -0.95 });
      });
    });
  }

  /** Writes where a person stands: a place in the model's units, the way they face, and metres to shift them by. */
  private stand(arena: Arena, out: THREE.Matrix4, x: number, y: number, z: number, yaw: number, forward = 0, up = 0): void {
    const facing = arena.yaw + yaw;
    this.point.set(x, y, z).applyMatrix4(arena.place);
    this.point.x += Math.sin(facing) * forward * UNITS_PER_METRE;
    this.point.z += Math.cos(facing) * forward * UNITS_PER_METRE;
    this.point.y += up * UNITS_PER_METRE;
    out.compose(this.point, this.turn.setFromAxisAngle(FestivalArenas.UP, facing), this.unit);
  }

  private seat(arena: Arena): void {
    if (!arena.seated.length) return;
    const seats = festivalArenaSeats();
    seats.forEach((s, i) => this.stand(arena, arena.seated[i].matrix, s.x, s.y, s.z, s.yaw, s.standing ? 0 : SIT_FORWARD));
    const rest = arena.seated.slice(seats.length), { back, front, half, top } = PAVILION;
    // The thrones are 0.25 high, half a metre; their seats' front edge is 0.23 ahead of their middle.
    for (const [i, s] of [-1, 1].entries()) this.stand(arena, rest[i].matrix, s * 0.75, top, back + 2.13, 0, SIT_FORWARD);
    for (let i = 0; i < 6; i++) this.stand(arena, rest[i + 2].matrix, (i % 2 ? 1 : -1) * (i < 4 ? half - 2.2 : 2.9), top, i < 2 ? front - 1.6 : i < 4 ? back + 2.6 : front - 1.2, 0);
    this.surround();
  }

  /** Moves everyone on by `dt` seconds. */
  update(dt: number): void {
    if (!this.group.visible || !this.arenas.length || !this.shadows) return;
    this.move(Math.min(dt, 0.1));
  }

  private move(dt: number): void {
    this.bodies = [];
    let shadow = 0;
    const shade = (x: number, y: number, z: number, yaw: number, long: number, wide: number) => {
      this.matrix.compose(this.point.set(x, y + 0.002, z), this.turn.setFromAxisAngle(FestivalArenas.UP, yaw), this.eye.set(long, 1, wide));
      if (shadow < this.shadows!.instanceMatrix.count) this.shadows!.setMatrixAt(shadow++, this.matrix);
    };
    this.arenas.forEach((arena, a) => {
      arena.clock += dt;
      const marching = arena.clock % (MARCH + HALT) < MARCH;
      arena.stride += Math.sign((marching ? 1 : 0) - arena.stride) * Math.min(dt / 1.6, Math.abs((marching ? 1 : 0) - arena.stride));
      const metre = UNITS_PER_METRE * CELL_SIZE / arena.size;
      const step = WALK_SPEED * arena.stride * dt;
      arena.marched += step * metre;
      for (const p of this.everyone(arena)) if (p.pace) p.phase = (p.phase + dt / p.pace) % 1;

      // Everyone in the procession goes one way round, the leaders ahead.
      for (const { person, behind, side } of arena.marchers) {
        const at = walkLap.place(arena.marched - behind, side);
        const clip = this.clipNamed(arena.stride > 0.25 ? 'Walk_Loop' : 'Idle_Loop');
        if (clip) {
          person.clip = clip;
          person.phase = (person.phase + (clip.walk ? step / (clip.stride ?? 1.3) : dt / clip.duration)) % 1;
        }
        person.pace = 0;
        this.stand(arena, person.matrix, at.x, FLOOR, at.z, Math.atan2(at.dx, at.dz));
        const e = person.matrix.elements;
        shade(e[12], e[13], e[14], 0, HUMAN_HEIGHT * 0.42, HUMAN_HEIGHT * 0.34);
      }
      if (this.herd) for (let i = 0; i < ELEPHANTS; i++) {
        const n = a * ELEPHANTS + i, at = walkLap.place(arena.marched - i * ELEPHANT_GAP);
        const yaw = arena.yaw + Math.atan2(-at.dz, at.dx);
        this.point.set(at.x, FLOOR, at.z).applyMatrix4(arena.place);
        const { x, y, z } = this.point;
        // Raised trunks go down the line one after another.
        const halted = arena.clock % (MARCH + HALT) - MARCH - 1.2 - i * 0.25;
        const salute = halted > 0 ? Math.sin(Math.min(1, halted / 4) * Math.PI) ** 0.6 : 0;
        this.herd.setPose(n, x / CELL_SIZE, y / CELL_SIZE, z / CELL_SIZE, yaw, arena.marched / metre * UNITS_PER_METRE + i * 0.17, arena.stride, salute);
        this.herd.mesh.getMatrixAt(n, this.local);
        for (const mesh of this.cloths) mesh.setMatrixAt(n, this.local);
        const length = Math.hypot(this.local.elements[0], this.local.elements[1], this.local.elements[2]);
        shade(x, y, z, yaw, length * 1.05, length * 0.5);
        this.bodies.push({ x: x / CELL_SIZE, z: z / CELL_SIZE, dx: Math.cos(yaw), dz: -Math.sin(yaw), half: length * 0.32 / CELL_SIZE, radius: length * 0.17 / CELL_SIZE });
      }
      if (this.herd) for (const { person, elephant, at } of arena.riders) {
        this.herd.mesh.getMatrixAt(a * ELEPHANTS + elephant, this.local);
        const e = this.local.elements, yaw = Math.atan2(-e[2], e[0]) + Math.PI / 2;
        this.point.set(at.x, at.y, 0).applyMatrix4(this.local);
        this.point.x -= Math.sin(yaw) * HIPS.z * UNITS_PER_METRE;
        this.point.z -= Math.cos(yaw) * HIPS.z * UNITS_PER_METRE;
        this.point.y -= HIPS.y * UNITS_PER_METRE;
        person.matrix.compose(this.point, this.turn.setFromAxisAngle(FestivalArenas.UP, yaw), this.unit);
      }

      // The bout: round each other at arm's length, then locked together.
      const bout = arena.clock % (CIRCLE + GRAPPLE), locked = Math.min(1, Math.max(0, Math.min((bout - CIRCLE + 0.6) / 0.6, (CIRCLE + GRAPPLE - bout) / 0.6)));
      const turning = arena.clock * 0.35, apart = (1.15 - 0.72 * locked) * metre;
      arena.wrestlers.forEach((person, i) => {
        const angle = turning + i * Math.PI, clip = this.clipNamed(locked > 0.5 ? 'Push_Loop' : 'Crouch_Fwd_Loop');
        if (clip) { person.clip = clip; person.pace = clip.duration; }
        const x = Math.sin(angle) * apart, z = Math.cos(angle) * apart;
        // Circling, each steps round sideways on; locked, they face each other square.
        this.stand(arena, person.matrix, x, RING.top, z, angle + Math.PI - (1 - locked) * 0.9);
        const e = person.matrix.elements;
        shade(e[12], e[13], e[14], 0, HUMAN_HEIGHT * 0.5, HUMAN_HEIGHT * 0.5);
        this.bodies.push({ x: e[12] / CELL_SIZE, z: e[14] / CELL_SIZE, dx: 1, dz: 0, half: 0, radius: 0.03 });
      });

      arena.chariots.forEach((chariot, i) => {
        const travel = RACE_SPEEDS[i] * (0.94 + 0.12 * Math.sin(arena.clock * 0.13 + i * 2.4)) * dt;
        chariot.at += travel * metre;
        const at = raceLap.place(chariot.at, chariot.side), yaw = arena.yaw + Math.atan2(-at.dz, at.dx);
        chariot.holder.position.copy(this.point.set(at.x, FLOOR, at.z).applyMatrix4(arena.place));
        chariot.holder.rotation.y = yaw;
        const { x, y, z } = chariot.holder.position;
        chariot.body.userData.updateVehicleMotion?.(travel * UNITS_PER_METRE, Math.atan(-0.22 * at.bend / arena.size), dt);
        shade(x, y, z, yaw, 0.32, 0.15);
        this.bodies.push({ x: x / CELL_SIZE, z: z / CELL_SIZE, dx: Math.cos(yaw), dz: -Math.sin(yaw), half: 0.1, radius: 0.07 });
      });
    });
    if (this.herd) {
      this.herd.finishUpdate();
      for (const mesh of this.cloths) mesh.instanceMatrix.needsUpdate = true;
    }
    this.shadows!.count = shadow;
    this.shadows!.instanceMatrix.needsUpdate = true;
  }

  private clipNamed(name: string): ClipData | undefined {
    return this.people?.data.clips.find(c => c.name === name);
  }

  /** Sorts everyone into full detail near the camera and light figures beyond; call before drawing. */
  prepareDraw(camera: THREE.Camera): void {
    if (!this.group.visible || !this.far.length) return;
    this.group.worldToLocal(camera.getWorldPosition(this.eye));
    const close = (camera as THREE.PerspectiveCamera).isPerspectiveCamera ? (NEAR * CELL_SIZE) ** 2 : 0;
    const near = new Array<number>(this.near.length).fill(0), far = new Array<number>(this.far.length).fill(0);
    for (const arena of this.arenas) for (const p of this.everyone(arena)) {
      const e = p.matrix.elements, f = p.figure;
      const detailed = near[f] < this.near[f].mesh.instanceMatrix.count
        && (e[12] - this.eye.x) ** 2 + (e[13] - this.eye.y) ** 2 + (e[14] - this.eye.z) ** 2 < close;
      const figure = detailed ? this.near[f] : this.far[f], n = detailed ? near[f]++ : far[f]++;
      figure.mesh.setMatrixAt(n, p.matrix);
      setFrame(figure.attributes.frame, n, p.clip, p.phase);
      dress(figure, n, p.outfit);
    }
    for (const [figures, counts] of [[this.near, near], [this.far, far]] as const) figures.forEach((figure, i) => {
      figure.mesh.count = counts[i];
      figure.mesh.visible = counts[i] > 0;
      if (!counts[i]) return;
      for (const attribute of [figure.mesh.instanceMatrix, ...Object.values(figure.attributes)]) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, counts[i] * attribute.itemSize);
        attribute.needsUpdate = true;
      }
    });
  }

  /** How far a walker at (x, z) is pushed clear of the elephants, chariots and wrestlers; all in cells. */
  separateFrom(x: number, z: number, radius: number): { dx: number; dz: number } {
    const push = { dx: 0, dz: 0 };
    if (!this.group.visible) return push;
    for (const b of this.bodies) {
      const along = Math.max(-b.half, Math.min(b.half, (x - b.x) * b.dx + (z - b.z) * b.dz));
      const ox = x - b.x - b.dx * along, oz = z - b.z - b.dz * along, distance = Math.hypot(ox, oz), overlap = b.radius + radius - distance;
      if (overlap <= 0) continue;
      const clear = Math.min(overlap, 0.05);
      push.dx += (distance > 1e-6 ? ox / distance : -b.dz) * clear;
      push.dz += (distance > 1e-6 ? oz / distance : b.dx) * clear;
    }
    return push;
  }

  private clearMeshes(): void {
    for (const figure of [...this.near, ...this.far]) disposeFigure(figure);
    this.near = [];
    this.far = [];
    this.herd?.dispose();
    this.herd = null;
    for (const mesh of this.cloths) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    }
    this.cloths = [];
    if (this.shadows) {
      const material = this.shadows.material as THREE.MeshBasicMaterial;
      this.shadows.removeFromParent();
      this.shadows.geometry.dispose();
      material.map?.dispose();
      material.dispose();
      this.shadows.dispose();
      this.shadows = null;
    }
    for (const arena of this.arenas) for (const { holder, body } of arena.chariots) {
      holder.removeFromParent();
      body.userData.disposeVehicle?.();
    }
    this.bodies = [];
  }

  clear(): void {
    this.sync([], this.colours);
  }
}
