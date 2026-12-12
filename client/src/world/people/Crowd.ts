import { BuildingType, ZoneDensity, type PlacedBuilding } from '@cityzen/shared';
import type { SidewalkGraph, WalkDoor } from './SidewalkGraph.js';

/** Walking pace at full scale, in cells per second: Nathan's walk cycle covers 1.24 m/s at 12 m a cell. */
export const WALK_SPEED = 0.098;
/** People hurry a little over a crossing. */
const CROSSING_PACE = 1.3;
/** Most people out at once, however big the town. */
export const MAX_CROWD = 320;
/** Residents per person out walking, by day. */
const RESIDENTS_PER_WALKER = 10;
/** Share of the daytime crowd still out at night. */
const NIGHT_SHARE = 0.3;
/** Trips start and end this far apart at most, in cells along the sidewalks. */
const MAX_TRIP = 36;
const MIN_TRIP = 2.5;
/** People spread over the sidewalk: keep right, by this much. */
const KEEP_RIGHT = 0.035;
/** A car this close to a crossing (in cells) makes people wait at the kerb. */
const CAR_CLEARANCE = 1.3;
/** Nobody waits at a kerb longer than this; after it, cars stop for them. */
const MAX_KERB_WAIT = 14;
/** Seconds to step out of or into a building. */
const DOOR_FADE = 0.8;
const MAX_SPAWNS_PER_SECOND = 4;

export interface CrowdCar { readonly x: number; readonly z: number }

/** Traffic lights for people: whether they may cross road cell (x, z) walking along x (or z); null where no lights stand. */
export type PedestrianSignal = (x: number, z: number, walkAlongX: boolean) => 'walk' | 'wait' | null;

interface Leg {
  ax: number; az: number; bx: number; bz: number;
  length: number;
  /** Road cells a crossing covers. */
  crossing?: string[];
  door?: 'out' | 'in';
}

export interface Walker {
  /** Where the person stands, in cells. */
  x: number;
  z: number;
  /** Facing, as a unit vector. */
  fx: number;
  fz: number;
  /** 0, 1 or 2: which of the three people. */
  variant: number;
  /** Which of the four phases of the walk cycle. */
  phase: number;
  scale: number;
  /** Standing still, e.g. waiting at a kerb. */
  idle: boolean;
  /** Out on the road, on a crossing. */
  onRoad: boolean;
  /** 0 inside a door, 1 out on the street. */
  presence: number;
}

interface Agent extends Walker {
  legs: Leg[];
  leg: number;
  t: number;
  speed: number;
  wait: number;
  /** Node keys the trip uses, to keep it across a rebuild of the graph. */
  keys: string[];
  from: string;
  to: string;
  /** Smoothed sideways offset. */
  ox: number;
  oz: number;
}

export interface CrowdDemand {
  population: number;
  /** Residents of each residential zone, by building id. */
  homes: ReadonlyMap<string, number>;
}

/** Deterministic 0..1 random numbers, so tests can repeat a crowd. */
export function makeRandom(seed = 1): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

type Purpose = 'home' | 'work' | 'shop' | 'leisure' | 'civic';

function purposeOf(b: PlacedBuilding): Purpose | null {
  switch (b.type) {
    case BuildingType.ZONE_RESIDENTIAL: return 'home';
    case BuildingType.ZONE_COMMERCIAL: return 'shop';
    case BuildingType.ZONE_INDUSTRIAL: return 'work';
    case BuildingType.PARK: return 'leisure';
    default:
      if (b.type.startsWith('tour_') || b.type.startsWith('art_')) return 'leisure';
      if (b.type.startsWith('edu_') || b.type.startsWith('health_') || b.type.startsWith('gov_')
        || b.type.startsWith('trans_') || b.type.startsWith('waterfront_') || b.type.startsWith('police_')) return 'civic';
      // Plants, pumps and depots: a few staff come and go.
      return 'work';
  }
}

const DENSITY_WEIGHT: Partial<Record<ZoneDensity, number>> = { [ZoneDensity.LOW]: 1, [ZoneDensity.MEDIUM]: 2.2, [ZoneDensity.HIGH]: 4 };

/**
 * People out on the sidewalks: each walks from one building's door to
 * another's (home to shops, work, parks and back) along the sidewalk graph,
 * waits at the kerb for a gap in the traffic, and goes in at the far door.
 * How many are out follows the population, and thins out at night.
 */
export class Crowd {
  private agents: Agent[] = [];
  private graph: SidewalkGraph | null = null;
  private demand: CrowdDemand = { population: 0, homes: new Map() };
  private night = 0;
  private spawnBudget = 0;
  private seeded = false;
  /** Road cells with someone on the crossing, and how many. */
  private onCrossings = new Map<string, number>();
  /** Doors by building id, and the walking weight of each door. */
  private doorWeights: Array<{ door: WalkDoor; purpose: Purpose; weight: number }> = [];

  private signal: PedestrianSignal = () => null;

  constructor(private random: () => number = Math.random) {}

  setSignals(signal: PedestrianSignal): void {
    this.signal = signal;
  }

  get walkers(): readonly Walker[] {
    return this.agents;
  }

  setGraph(graph: SidewalkGraph): void {
    this.graph = graph;
    // Keep the trips the new sidewalks still carry; the rest end at once.
    const buildings = new Set(graph.doors.map(d => d.building.id));
    this.agents = this.agents.filter(a => buildings.has(a.from) && buildings.has(a.to) && a.keys.every(k => graph.hasNode(k)));
    this.reweigh();
    this.seeded = this.agents.length > 0;
  }

  setDemand(demand: CrowdDemand): void {
    this.demand = demand;
    this.reweigh();
  }

  /** 0 by day, 1 at night. */
  setNight(amount: number): void {
    this.night = amount;
    this.reweigh();
  }

  clear(): void {
    this.agents = [];
    this.graph = null;
    this.doorWeights = [];
    this.onCrossings.clear();
    this.seeded = false;
  }

  /** How many should be out now. */
  target(): number {
    if (!this.graph || !this.doorWeights.length) return 0;
    const daylight = 1 - (1 - NIGHT_SHARE) * this.night;
    const wanted = Math.round(this.demand.population / RESIDENTS_PER_WALKER * daylight);
    return Math.max(0, Math.min(MAX_CROWD, wanted, this.graph.doors.length * 3));
  }

  /** Whether someone is out on a crossing over this road cell: cars should stop short of it. */
  isCrossing(x: number, z: number): boolean {
    return (this.onCrossings.get(`${x},${z}`) ?? 0) > 0;
  }

  update(dt: number, cars: readonly CrowdCar[] = []): void {
    if (!this.graph) return;
    const target = this.target();
    if (!this.seeded && target > 0) {
      // A town comes into view already busy: people part-way through their trips.
      this.seeded = true;
      for (let i = 0; i < target; i++) this.spawn(true);
    }
    this.spawnBudget = Math.min(MAX_SPAWNS_PER_SECOND, this.spawnBudget + dt * MAX_SPAWNS_PER_SECOND);
    while (this.agents.length < target && this.spawnBudget >= 1) {
      this.spawnBudget--;
      if (!this.spawn(false)) break;
    }

    this.onCrossings.clear();
    for (let i = this.agents.length - 1; i >= 0; i--) {
      const a = this.agents[i];
      if (!this.step(a, dt, cars)) {
        this.agents.splice(i, 1);
        continue;
      }
      const leg = a.legs[a.leg];
      if (leg?.crossing && a.t > 0) for (const cell of leg.crossing) this.onCrossings.set(cell, (this.onCrossings.get(cell) ?? 0) + 1);
    }
  }

  /** Moves one person on; false once they have gone in. */
  private step(a: Agent, dt: number, cars: readonly CrowdCar[]): boolean {
    let move = dt;
    a.idle = false;
    while (move > 0) {
      const leg = a.legs[a.leg];
      if (!leg) return false;
      if (leg.crossing && a.t === 0) {
        // Cross with the lights where they stand; elsewhere look both ways and
        // wait at the kerb while a car is near (but not forever).
        const [cx, cz] = leg.crossing[0].split(',').map(Number);
        const light = this.signal(cx, cz, Math.abs(leg.bx - leg.ax) > Math.abs(leg.bz - leg.az));
        const hold = light ? light === 'wait' : a.wait < MAX_KERB_WAIT && carNear(leg, cars);
        if (hold) {
          a.wait += move;
          a.idle = true;
          break;
        }
        a.wait = 0;
      }
      const speed = a.speed * (leg.crossing ? CROSSING_PACE : 1);
      const left = leg.length - a.t;
      const go = speed * move;
      if (go < left) {
        a.t += go;
        move = 0;
      } else {
        move -= left / speed;
        a.leg++;
        a.t = 0;
      }
    }
    this.place(a, dt);
    return a.leg < a.legs.length;
  }

  private place(a: Agent, dt: number): void {
    const leg = a.legs[Math.min(a.leg, a.legs.length - 1)];
    const u = leg.length > 0 ? Math.min(1, a.t / leg.length) : 1;
    const dx = leg.bx - leg.ax, dz = leg.bz - leg.az;
    const len = Math.hypot(dx, dz) || 1;
    const fx = dx / len, fz = dz / len;
    // Keep right of the way they walk (right of +x is +z), easing between legs.
    const side = leg.door ? 0 : KEEP_RIGHT;
    const k = Math.min(1, dt * 4);
    a.ox += (-fz * side - a.ox) * k;
    a.oz += (fx * side - a.oz) * k;
    a.x = leg.ax + dx * u + a.ox;
    a.z = leg.az + dz * u + a.oz;
    if (!a.idle) {
      const turn = Math.min(1, dt * 6);
      const hx = a.fx + (fx - a.fx) * turn, hz = a.fz + (fz - a.fz) * turn;
      const h = Math.hypot(hx, hz) || 1;
      a.fx = hx / h;
      a.fz = hz / h;
    }
    a.onRoad = Boolean(leg.crossing);
    const fade = DOOR_FADE * a.speed;
    a.presence = leg.door === 'out' ? Math.min(1, a.t / fade) : leg.door === 'in' ? Math.min(1, (leg.length - a.t) / fade) : 1;
  }

  private reweigh(): void {
    const graph = this.graph;
    if (!graph) return;
    const night = this.night;
    this.doorWeights = [];
    // Doors per building, so a big building is not weighed once per frontage.
    const perBuilding = new Map<string, number>();
    for (const d of graph.doors) perBuilding.set(d.building.id, (perBuilding.get(d.building.id) ?? 0) + 1);
    for (const door of graph.doors) {
      const b = door.building;
      const purpose = purposeOf(b);
      if (!purpose) continue;
      const level = Math.max(1, b.developmentLevel ?? 1);
      let weight: number;
      switch (purpose) {
        case 'home': weight = Math.max(1, this.demand.homes.get(b.id) ?? 0) * 0.25; break;
        case 'shop': weight = 6 * level * (DENSITY_WEIGHT[b.density ?? ZoneDensity.LOW] ?? 1) * (1 - 0.3 * night); break;
        case 'work': weight = 3 * level * (1 - 0.85 * night); break;
        case 'leisure': weight = 5 * (1 - 0.5 * night); break;
        case 'civic': weight = 4 * (1 - 0.8 * night); break;
      }
      weight /= perBuilding.get(b.id) ?? 1;
      if (weight > 0) this.doorWeights.push({ door, purpose, weight });
    }
  }

  private pick(choices: ReadonlyArray<{ weight: number }>): number {
    let total = 0;
    for (const c of choices) total += c.weight;
    let r = this.random() * total;
    for (let i = 0; i < choices.length; i++) {
      r -= choices[i].weight;
      if (r <= 0) return i;
    }
    return choices.length - 1;
  }

  /** Starts a trip; `midway` drops the person somewhere along it. */
  private spawn(midway: boolean): boolean {
    const graph = this.graph!;
    if (!this.doorWeights.length) return false;
    for (let attempt = 0; attempt < 4; attempt++) {
      const origin = this.doorWeights[this.pick(this.doorWeights)];
      const ox = origin.door.x, oz = origin.door.z;
      // Somewhere else worth going, nearer ones likelier; people leave home for
      // anywhere, and mostly head home from elsewhere.
      const options: Array<{ door: WalkDoor; weight: number }> = [];
      for (const d of this.doorWeights) {
        if (d.door.building.id === origin.door.building.id) continue;
        const dist = Math.hypot(d.door.x - ox, d.door.z - oz);
        if (dist < MIN_TRIP || dist > MAX_TRIP * 0.8) continue;
        const bias = origin.purpose === 'home' ? (d.purpose === 'home' ? 0.3 : 1) : d.purpose === 'home' ? 2.5 : 0.6;
        options.push({ door: d.door, weight: d.weight * bias * Math.exp(-dist / 10) });
      }
      if (!options.length) continue;
      const dest = options[this.pick(options)].door;
      const nodes = graph.route(origin.door.node, dest.node, MAX_TRIP);
      if (!nodes) continue;
      const legs = this.legsFor(origin.door, dest, nodes);
      const total = legs.reduce((n, l) => n + l.length, 0);
      if (total < MIN_TRIP) continue;
      const roll = this.random();
      const scale = 0.9 + this.random() * 0.22;
      const agent: Agent = {
        x: ox, z: oz, fx: 1, fz: 0,
        variant: Math.min(2, Math.floor(roll * 3)),
        phase: Math.floor(this.random() * 4),
        scale,
        idle: false, onRoad: false, presence: 0,
        legs, leg: 0, t: 0,
        speed: WALK_SPEED * scale * (0.92 + this.random() * 0.16),
        wait: 0,
        keys: nodes.map(n => graph.nodes[n].key),
        from: origin.door.building.id,
        to: dest.building.id,
        ox: 0, oz: 0,
      };
      if (midway) {
        // Anywhere along the sidewalks of the trip, never in a doorway.
        let at = this.random() * total;
        for (let i = 0; i < legs.length; i++) {
          if (at <= legs[i].length || i === legs.length - 1) {
            agent.leg = legs[i].door === 'out' ? 1 : legs[i].door === 'in' ? Math.max(0, i - 1) : i;
            agent.t = legs[i].door ? 0 : Math.min(at, legs[i].length);
            break;
          }
          at -= legs[i].length;
        }
        if (agent.leg >= legs.length) agent.leg = legs.length - 1;
        const leg = legs[agent.leg];
        const len = Math.hypot(leg.bx - leg.ax, leg.bz - leg.az) || 1;
        agent.fx = (leg.bx - leg.ax) / len;
        agent.fz = (leg.bz - leg.az) / len;
      } else {
        const first = legs[0];
        const len = Math.hypot(first.bx - first.ax, first.bz - first.az) || 1;
        agent.fx = (first.bx - first.ax) / len;
        agent.fz = (first.bz - first.az) / len;
      }
      this.place(agent, 0);
      this.agents.push(agent);
      return true;
    }
    return false;
  }

  private legsFor(from: WalkDoor, to: WalkDoor, nodes: readonly number[]): Leg[] {
    const graph = this.graph!;
    const legs: Leg[] = [];
    const add = (ax: number, az: number, bx: number, bz: number, extra?: Partial<Leg>) => {
      const length = Math.hypot(bx - ax, bz - az);
      if (length > 1e-6) legs.push({ ax, az, bx, bz, length, ...extra });
    };
    const first = graph.nodes[nodes[0]];
    add(from.x, from.z, first.x, first.z, { door: 'out' });
    for (let i = 1; i < nodes.length; i++) {
      const a = graph.nodes[nodes[i - 1]], b = graph.nodes[nodes[i]];
      const edge = graph.edge(nodes[i - 1], nodes[i])!;
      let px = a.x, pz = a.z;
      for (const p of edge.via ?? []) {
        add(px, pz, p.x, p.z);
        px = p.x;
        pz = p.z;
      }
      add(px, pz, b.x, b.z, edge.crossing ? { crossing: edge.crossing } : undefined);
    }
    const last = graph.nodes[nodes[nodes.length - 1]];
    add(last.x, last.z, to.x, to.z, { door: 'in' });
    return legs;
  }
}

/** Whether a car is close to a crossing: within the clearance of any point along it. */
function carNear(leg: Leg, cars: readonly CrowdCar[]): boolean {
  const dx = leg.bx - leg.ax, dz = leg.bz - leg.az;
  const l2 = dx * dx + dz * dz || 1;
  for (const c of cars) {
    const px = c.x - leg.ax, pz = c.z - leg.az;
    const t = Math.max(0, Math.min(1, (px * dx + pz * dz) / l2));
    if (Math.hypot(px - dx * t, pz - dz * t) < CAR_CLEARANCE) return true;
  }
  return false;
}
