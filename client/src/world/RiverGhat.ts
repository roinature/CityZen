import * as THREE from 'three';
import { CELL_SIZE, UNITS_PER_METRE, type CultureBoatCrew, type CultureConfig } from '@cityzen/shared';
import layout from './riverGhatLayout.json' with { type: 'json' };
import type { CrewedBoat } from './BoatManager.js';
import { roll, skinLike, softShadows, type ArenaCollisionPart } from './FestivalArena.js';
import { HUMAN_HEIGHT } from './HumanScale.js';
import { loadRiverPeople, outfitOf, pick, type ClipData, type Outfit, type People } from './people/PeopleFigures.js';
import { PlacedPeople, type PlacedPerson } from './people/PlacedPeople.js';

/**
 * Life on the river in the Ancient India pack: bathers, washers, pilgrims and water carriers on the steps of every River
 * Ghat, and the crews and passengers of the boats that call there. The model is empty steps
 * (scripts/eras/ancient-india.mjs); it and this file share riverGhatLayout.json, in the model's units with the water to +Z.
 * Finds those steps in a placed building.
 */
export function ghatSteps(model: THREE.Object3D): THREE.Object3D | undefined {
  // By its mark, not its name: ghats of packs built before this had a painted bather and boat of their own.
  let found: THREE.Object3D | undefined;
  model.traverse(node => { if (node.userData.riverGhat) found ??= node; });
  return found;
}

const { half: HALF, back: BACK, base: BASE, terrace: TERRACE, rise: RISE, street: STREET, steps: STEPS, wet: WET, shrine: SHRINE, pavilion: PAVILION } = layout;
const STAIRS = Math.round((TERRACE - BASE) / RISE);
/** Where the stairs up from the street end, and where the dry steps do. */
const LANDING = BACK + (STAIRS - 1) * STREET.run, SHORE = STEPS.z + STEPS.count * STEPS.run;

/** Height of what one stands on at (x, z), in the model's units: the riverbed steps too. */
export function ghatHeight(x: number, z: number): number {
  if (z < LANDING && Math.abs(x) < STREET.half) return BASE + RISE * Math.min(STAIRS, Math.max(0, Math.floor((z - BACK) / STREET.run + 1e-6) + 1));
  if (z < STEPS.z) return TERRACE;
  if (z < SHORE) return TERRACE - RISE * (Math.floor((z - STEPS.z) / STEPS.run + 1e-6) + 1);
  return BASE - WET.rise * Math.min(WET.count, Math.floor((z - SHORE) / WET.run + 1e-6) + 1);
}

/** The ghat's stairs, steps, walls and posts, in the model's units. The wet steps are left out: from the last dry one an explorer swims. */
export function riverGhatParts(): ArenaCollisionPart[] {
  const parts: ArenaCollisionPart[] = [];
  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, walkable?: boolean) =>
    parts.push({ min: [x0, y0, z0], max: [x1, y1, z1], ...(walkable && { walkable }) });
  box(-HALF, 0, LANDING, HALF, TERRACE, STEPS.z, true);
  for (const [x0, x1] of [[-HALF, -STREET.half], [STREET.half, HALF]]) box(x0, 0, BACK, x1, TERRACE, LANDING, true);
  for (let i = 1; i < STAIRS; i++) box(-STREET.half, 0, BACK + (i - 1) * STREET.run, STREET.half, BASE + i * RISE, LANDING, true);
  for (let i = 1; i <= STEPS.count; i++) box(-HALF, 0, STEPS.z + (i - 1) * STEPS.run, HALF, TERRACE - i * RISE, STEPS.z + i * STEPS.run, true);
  // Parapets over the street and beside its stairs.
  for (const s of [-1, 1]) {
    const inner = s * STREET.half, outer = s * HALF, rail = s * (STREET.half + 0.2);
    box(Math.min(inner, outer), TERRACE, BACK, Math.max(inner, outer), TERRACE + 0.34, BACK + 0.16);
    box(Math.min(inner, rail), TERRACE, BACK, Math.max(inner, rail), TERRACE + 0.3, LANDING);
  }
  const w = SHRINE.size / 2;
  box(SHRINE.x - w, TERRACE, SHRINE.z - w, SHRINE.x + w, TERRACE + 4.8, SHRINE.z + w);
  const p = PAVILION.half - 0.15;
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    const x = PAVILION.x + a * p, z = PAVILION.z + b * p;
    box(x - 0.1, TERRACE, z - 0.1, x + 0.1, TERRACE + PAVILION.height, z + 0.1);
  }
  box(PAVILION.x - PAVILION.half + 0.35, TERRACE, PAVILION.z - PAVILION.half + 0.15, PAVILION.x + PAVILION.half - 0.35, TERRACE + 0.22, PAVILION.z - PAVILION.half + 0.55, true);
  for (const [x, z] of layout.umbrellas) { const y = ghatHeight(x, z); box(x - 0.06, y, z - 0.06, x + 0.06, y + 1.3, z + 0.06); }
  return parts;
}

// ── Who is there ───────────────────────────────────────────────────────────

export type GhatRole = 'bather' | 'praying' | 'washer' | 'sitter' | 'talker' | 'priest';
/** Someone's place on the ghat, in the model's units; `yaw` 0 faces the water. */
export interface GhatPlace { role: GhatRole; x: number; z: number; yaw: number }

/** Everyone who stays in one place; the lanes that people walk in are kept clear. */
export const GHAT_PLACES: readonly GhatPlace[] = [
  // In the water, up to the knees, hips or chest.
  ...[[-2.7, 2, 0.5], [-1.9, 4, 0], [-1.3, 3, -2.3], [-0.3, 4, 0.2], [0.4, 3, 0], [1.2, 4, 2.6], [1.7, 3, -0.4], [2.6, 2, 0.2]].map(([x, row, yaw], i): GhatPlace =>
    ({ role: i % 3 === 1 ? 'praying' : 'bather', x, z: SHORE + (row - 0.5) * WET.run, yaw })),
  // At the edge, clothes before them.
  ...[-3, -2.2, 2.1, 2.9].map((x, i): GhatPlace => ({ role: 'washer', x, z: SHORE - 0.5, yaw: (i - 1.5) * 0.15 })),
  // Sitting on a step's edge, feet on the one below.
  ...[[-4.7, 1], [-4.1, 1], [-3.0, 1], [-2.4, 2], [-4.6, 3], [-3.4, 4], [-2.9, 3], [-2.5, 3], [2.3, 1], [2.9, 1], [4.0, 1], [4.7, 2], [3.3, 2], [2.0, 3], [3.0, 4], [4.3, 3], [4.8, 4]].map(([x, row], i): GhatPlace =>
    ({ role: 'sitter', x, z: STEPS.z + row * STEPS.run + 0.06, yaw: (roll(i * 5) - 0.5) * 0.7 })),
  // Talking in twos and threes on the terrace, and under the pavilion.
  ...[[-2.4, -0.5, 1.4], [-1.8, -0.4, -1.7], [3.1, -2.2, 0.9], [3.7, -1.9, -2.2], [2.6, -0.5, 1.5], [3.2, -0.5, -1.6], [-4.6, -4.3, 1.3], [-4.0, -4.2, -1.8]].map(([x, z, yaw]): GhatPlace => ({ role: 'talker', x, z, yaw })),
  // On the pavilion's bench.
  ...[-0.6, 0.15, 0.7].map((x): GhatPlace => ({ role: 'sitter', x: PAVILION.x + x, z: PAVILION.z - PAVILION.half + 0.6, yaw: 0 })),
  { role: 'priest', x: SHRINE.x, z: SHRINE.z + SHRINE.size / 2 + 0.35, yaw: 0 },
  { role: 'praying', x: SHRINE.x - 0.35, z: SHRINE.z + SHRINE.size / 2 + 1, yaw: Math.PI },
  { role: 'praying', x: SHRINE.x + 0.4, z: SHRINE.z + SHRINE.size / 2 + 1.05, yaw: Math.PI },
];

/** The way down from the street to the water and back up, walked by everyone who comes and goes. */
const ROUTE: ReadonlyArray<readonly [number, number]> = [[-0.6, BACK - 0.1], [-0.7, LANDING], [-1, STEPS.z], [-1.1, SHORE - 0.55], [-0.5, SHORE - 0.3], [0.5, SHORE - 0.3], [1.1, SHORE - 0.55], [1, STEPS.z], [0.7, LANDING], [0.6, BACK - 0.1]];
const LEGS = ROUTE.map(([x, z], i) => { const [nx, nz] = ROUTE[(i + 1) % ROUTE.length]; return Math.hypot(nx - x, nz - z); });
const ROUTE_LENGTH = LEGS.reduce((a, b) => a + b, 0);
export const WALKERS = 9;

/** The place `distance` along the route, and the way it heads. */
export function ghatRoute(distance: number): { x: number; z: number; yaw: number } {
  let d = ((distance % ROUTE_LENGTH) + ROUTE_LENGTH) % ROUTE_LENGTH, i = 0;
  while (i < LEGS.length - 1 && d > LEGS[i]) d -= LEGS[i++];
  const [x, z] = ROUTE[i], [nx, nz] = ROUTE[(i + 1) % ROUTE.length], t = Math.min(1, d / LEGS[i]);
  return { x: x + (nx - x) * t, z: z + (nz - z) * t, yaw: Math.atan2(nx - x, nz - z) };
}

const CLIPS: Record<GhatRole, readonly string[]> = {
  bather: ['Idle_Loop', 'Idle_Talking_Loop'], praying: ['Spell_Simple_Idle_Loop'], washer: ['Fixing_Kneeling'],
  sitter: ['Sitting_Idle_Loop', 'Sitting_Talking_Loop'], talker: ['Idle_Talking_Loop', 'Idle_Loop'], priest: ['Idle_Torch_Loop'],
};
const CREW_CLIPS: Record<CultureBoatCrew['pose'], string> = { sit: 'Sitting_Idle_Loop', talk: 'Sitting_Talking_Loop', stand: 'Idle_Loop', pole: 'Idle_Torch_Loop' };
/** Metres per second. */
const WALK_SPEED = 0.85;
/** Within this many world units of the camera, someone is drawn in full detail. */
const NEAR = 2.2 * CELL_SIZE;
/** Cells from the camera beyond which nobody aboard a boat is drawn. */
const CREW_RANGE = 45;
/** Units of the model per metre. */
const METRE = UNITS_PER_METRE * layout.cell / CELL_SIZE;

/** Where a water carrier's pot is from the point between their feet, in metres, and how large. */
const POT = { forward: 0.34, up: 0.86, radius: 0.17, height: 0.34 };

/** Clay pots of water, held before their carriers. */
function pots(count: number): THREE.InstancedMesh {
  const { radius: r, height: h } = POT, profile = [[0, 0], [0.55, 0.02], [1, 0.38], [0.9, 0.66], [0.45, 0.86], [0.6, 1], [0.42, 1], [0, 0.8]];
  const geometry = new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x * r * UNITS_PER_METRE, y * h * UNITS_PER_METRE)), 12);
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ color: 0xb5653f, roughness: 0.94, side: THREE.DoubleSide }), count);
  mesh.name = 'river-pots';
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.count = 0;
  return mesh;
}
const carries = (walker: number) => walker % 3 === 1;

interface Person extends PlacedPerson {
  /** Seconds their clip takes them. */
  pace: number;
}
interface Walker { person: Person; at: number; speed: number; height: number }
interface Ghat { id: string; model: THREE.Group; place: THREE.Matrix4; yaw: number; still: Person[]; walkers: Walker[] }

/** Everyone at the town's river ghats and aboard its boats. Places are in the town's cells, like the crowd's. */
export class RiverLife {
  readonly group = new THREE.Group();
  /** The boats that need people aboard, asked for every frame. */
  boats: () => readonly CrewedBoat[] = () => [];
  private ghats: Ghat[] = [];
  private crews = new Map<number, Person[]>();
  private people: People | null = null;
  private drawn: PlacedPeople | null = null;
  private shadows: THREE.InstancedMesh | null = null;
  private pots: THREE.InstancedMesh | null = null;
  private loading = false;
  private failed = false;
  private colours?: CultureConfig['citizenColors'];
  private point = new THREE.Vector3();
  private eye = new THREE.Vector3();
  private turn = new THREE.Quaternion();
  private matrix = new THREE.Matrix4();
  private unit = new THREE.Vector3(1, 1, 1);
  private static readonly UP = new THREE.Vector3(0, 1, 0);

  constructor() {
    this.group.name = 'river-life';
  }

  /** The open ghats and their models, whenever the town's buildings change. */
  sync(open: ReadonlyArray<{ id: string; model: THREE.Group }>, colours?: CultureConfig['citizenColors']): void {
    const recoloured = JSON.stringify(colours) !== JSON.stringify(this.colours);
    this.colours = colours;
    if (recoloured) this.crews.clear();
    const same = open.length === this.ghats.length && open.every((o, i) => this.ghats[i].id === o.id && this.ghats[i].model === o.model);
    if (same && !recoloured) {
      // A building may be lifted onto regraded ground without being made again.
      for (const ghat of this.ghats) if (this.locate(ghat)) this.settle(ghat);
      return;
    }
    this.ghats = open.map(({ id, model }) => {
      const ghat: Ghat = { id, model, place: new THREE.Matrix4(), yaw: 0, still: [], walkers: [] };
      this.locate(ghat);
      return ghat;
    });
    this.dropProps();
    if (!this.ghats.length) return;
    if (this.people) this.build();
    else this.load();
  }

  private load(): void {
    if (this.loading || this.failed) return;
    this.loading = true;
    void loadRiverPeople(HUMAN_HEIGHT).then(people => {
      this.people = people;
      this.drawn = new PlacedPeople(this.group, people, 'river', NEAR);
      this.build();
    }).catch(error => { this.failed = true; console.warn('The river ghat stays empty.', error); }).finally(() => { this.loading = false; });
  }

  /** Reads where a ghat's model stands; true if it moved. */
  private locate(ghat: Ghat): boolean {
    const steps = ghatSteps(ghat.model);
    if (!steps) return false;
    const place = new THREE.Matrix4();
    for (let node: THREE.Object3D | null = steps; node; node = node === ghat.model ? null : node.parent) {
      node.updateMatrix();
      place.premultiply(node.matrix);
    }
    if (place.equals(ghat.place)) return false;
    ghat.place.copy(place);
    ghat.yaw = Math.atan2(place.elements[8], place.elements[10]);
    return true;
  }

  /** Someone who always looks the same for the same `seed`. */
  private person(seed: number, name: string, options: { men?: boolean; bare?: boolean; outfit?: Partial<Outfit> } = {}): Person {
    const { figures, clips } = this.people!.data, r = (k: number) => roll(seed * 11 + k + 90000), colour = new THREE.Color();
    const palette = (list?: ReadonlyArray<number | string>) => list?.length ? list.map(c => typeof c === 'number' ? c : colour.set(c).getHex()) : undefined;
    const figure = pick(figures.flatMap((f, i) => !options.men || f.body === 'male' ? [i] : []), r(0)), man = figures[figure].body === 'male';
    const tops = palette(this.colours?.tops), clip: ClipData = clips.find(c => c.name === name) ?? clips[0];
    const outfit = outfitOf([0.26 + 0.6 * r(1), 0.2 * r(2), r(3), r(4), 0, r(6), r(7)],
      { tops: man ? tops : tops?.filter(top => !skinLike(top)), bottoms: palette(this.colours?.bottoms) });
    // Men bathe and wash in a loincloth.
    if (options.bare && man) Object.assign(outfit, { top: outfit.skin, sleeve: 0, legs: 0.35 });
    return { figure, clip, phase: r(8), pace: clip.duration * (0.9 + 0.2 * r(9)), outfit: { ...outfit, shoes: 0.05, ...options.outfit }, matrix: new THREE.Matrix4() };
  }

  private build(): void {
    this.ghats.forEach((ghat, g) => {
      const seed = g * 100;
      ghat.still = GHAT_PLACES.map(({ role }, i) => this.person(seed + i, pick(CLIPS[role], roll(seed + i * 3)), {
        men: role === 'priest', bare: role === 'bather' || role === 'washer' || role === 'priest' || (role === 'praying' && i < 8),
        ...(role === 'priest' && { outfit: { bottom: 0xe58a1f, legs: 0.9 } }),
      }));
      ghat.walkers = Array.from({ length: WALKERS }, (_, i) => {
        const at = (i + roll(seed + i) * 0.5) * ROUTE_LENGTH / WALKERS;
        const spot = ghatRoute(at);
        // All at one pace: nobody on the narrow stairs walks through whoever is ahead.
        return { person: this.person(seed + 60 + i, carries(i) ? 'Walk_Carry_Loop' : 'Walk_Loop'), at, speed: WALK_SPEED, height: ghatHeight(spot.x, spot.z) };
      });
      this.settle(ghat);
    });
    this.dropProps();
    if (!this.ghats.length) return;
    this.shadows = softShadows(this.ghats.length * (GHAT_PLACES.length + WALKERS), 'river-shadows');
    this.shadows.frustumCulled = false;
    this.pots = pots(this.ghats.length * WALKERS);
    this.group.add(this.shadows, this.pots);
    this.update(0);
  }

  private stand(ghat: Ghat, out: THREE.Matrix4, x: number, y: number, z: number, yaw: number): void {
    out.compose(this.point.set(x, y, z).applyMatrix4(ghat.place), this.turn.setFromAxisAngle(RiverLife.UP, ghat.yaw + yaw), this.unit);
  }

  private settle(ghat: Ghat): void {
    ghat.still.forEach((person, i) => {
      const { x, z, yaw } = GHAT_PLACES[i];
      this.stand(ghat, person.matrix, x, ghatHeight(x, z), z, yaw);
    });
  }

  /** Moves everyone on by `dt` seconds. */
  update(dt: number): void {
    if (!this.group.visible || !this.people) return;
    const step = Math.min(dt, 0.1);
    for (const crew of this.crews.values()) for (const person of crew) person.phase = (person.phase + step / person.pace) % 1;
    if (!this.shadows || !this.pots) return;
    let shadow = 0, pot = 0;
    const shade = (person: Person) => {
      const e = person.matrix.elements;
      this.matrix.makeScale(HUMAN_HEIGHT * 0.42, 1, HUMAN_HEIGHT * 0.36).setPosition(e[12], e[13] + 0.002, e[14]);
      this.shadows!.setMatrixAt(shadow++, this.matrix);
    };
    for (const ghat of this.ghats) {
      ghat.still.forEach((person, i) => {
        person.phase = (person.phase + step / person.pace) % 1;
        if (GHAT_PLACES[i].z < SHORE) shade(person);
      });
      ghat.walkers.forEach((walker, i) => {
        const { person } = walker, travel = walker.speed * step;
        walker.at += travel * METRE;
        const { x, z, yaw } = ghatRoute(walker.at);
        // Up and down the steps without a jolt.
        walker.height += (ghatHeight(x, z) - walker.height) * (1 - Math.exp(-step * 9));
        person.phase = (person.phase + (person.clip.walk ? travel / (person.clip.stride ?? 1.3) : step / person.pace)) % 1;
        this.stand(ghat, person.matrix, x, walker.height, z, yaw);
        shade(person);
        if (carries(i)) this.pots!.setMatrixAt(pot++, this.matrix.makeTranslation(0, POT.up * UNITS_PER_METRE, POT.forward * UNITS_PER_METRE).premultiply(person.matrix));
      });
    }
    this.pots.count = pot;
    this.pots.instanceMatrix.needsUpdate = true;
    this.shadows.count = shadow;
    this.shadows.instanceMatrix.needsUpdate = true;
  }

  /** Puts the crews where their boats are now and draws everyone; call before drawing, after the boats have moved. */
  prepareDraw(camera: THREE.Camera): void {
    if (!this.group.visible) return;
    const boats = this.boats();
    if (!this.people) {
      if (boats.length) this.load();
      return;
    }
    this.group.worldToLocal(camera.getWorldPosition(this.eye));
    const everyone: Person[] = this.ghats.flatMap(ghat => [...ghat.still, ...ghat.walkers.map(w => w.person)]), afloat = new Set<number>();
    for (const { id, mesh, crew } of boats) {
      afloat.add(id);
      if (mesh.position.distanceTo(this.eye) > CREW_RANGE * CELL_SIZE) continue;
      let aboard = this.crews.get(id);
      if (!aboard) {
        aboard = crew.map(({ pose }, i) => this.person(5000 + id * 7 + i, CREW_CLIPS[pose], { men: pose === 'pole', bare: pose === 'pole' }));
        this.crews.set(id, aboard);
      }
      // They ride with its pitch and roll.
      mesh.updateMatrix();
      crew.forEach((place, i) => aboard![i].matrix.compose(place.position, this.turn.setFromAxisAngle(RiverLife.UP, place.yaw), this.unit).premultiply(mesh.matrix));
      everyone.push(...aboard);
    }
    for (const id of this.crews.keys()) if (!afloat.has(id)) this.crews.delete(id);
    this.drawn!.draw(everyone, this.eye);
  }

  /** How far a walker at (x, z) is pushed clear of the people on the ghats; all in cells. */
  separateFrom(x: number, z: number, radius: number): { dx: number; dz: number } {
    const push = { dx: 0, dz: 0 };
    if (!this.group.visible) return push;
    for (const ghat of this.ghats) {
      const e = ghat.place.elements;
      if (Math.hypot(x - e[12] / CELL_SIZE, z - e[14] / CELL_SIZE) > 2.2) continue;
      for (const { matrix } of [...ghat.still, ...ghat.walkers.map(w => w.person)]) {
        const ox = x - matrix.elements[12] / CELL_SIZE, oz = z - matrix.elements[14] / CELL_SIZE, distance = Math.hypot(ox, oz), overlap = 0.02 + radius - distance;
        if (overlap <= 0 || distance < 1e-6) continue;
        push.dx += ox / distance * Math.min(overlap, 0.05);
        push.dz += oz / distance * Math.min(overlap, 0.05);
      }
    }
    return push;
  }

  private dropProps(): void {
    if (this.pots) {
      this.pots.removeFromParent();
      this.pots.geometry.dispose();
      (this.pots.material as THREE.Material).dispose();
      this.pots.dispose();
      this.pots = null;
    }
    if (!this.shadows) return;
    const material = this.shadows.material as THREE.MeshBasicMaterial;
    this.shadows.removeFromParent();
    this.shadows.geometry.dispose();
    material.map?.dispose();
    material.dispose();
    this.shadows.dispose();
    this.shadows = null;
  }

  clear(): void {
    this.sync([], this.colours);
    this.crews.clear();
    this.drawn?.dispose();
  }
}
