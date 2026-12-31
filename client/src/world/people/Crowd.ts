import {
  BuildingType,
  ZoneDensity,
  resolveWorshipSite,
  type CultureConfig,
  type PlacedBuilding,
  type ResolvedWorshipSite,
  type WorshipStyle,
} from '@cityzen/shared';
import type { SidewalkGraph, WalkDoor } from './SidewalkGraph.js';
import type { Obstacles } from '../explore/ObstacleMap.js';
import type { ActKind } from './PeopleFigures.js';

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
/** Share of trips that take the bus, where a line serves both ends. */
const BUS_SHARE = 0.6;
/** Farthest people walk to or from a bus stop, in cells as the crow flies. */
const STOP_WALK = 9;
/** Nearer than this, people walk instead of riding. */
const MIN_BUS_TRIP = 9;
/** Riders a bus carries at once. */
export const BUS_CAPACITY = 40;
/** Seconds people wait for a bus before giving up and walking back. */
const GIVE_UP = 120;
/** People hurry to catch a bus that is in. */
const BOARDING_PACE = 2.2;
/** Where people wait at a stop, and where they board: insets from the kerb into the sidewalk. */
const WAIT_INSET = 0.07;
const KERB_INSET = 0.03;
/** Share of longer trips taken by cab, where the town has a taxi stand. */
const CAB_SHARE = 0.12;
/** Nearer than this (in cells as the crow flies), nobody takes a cab. */
const MIN_CAB_TRIP = 8;
const MAX_CAB_TRIP = 60;
/** Seconds someone stands hailing before giving up on the cab and going back in. */
const CAB_GIVE_UP = 60;

/** Government buildings that draw the odd demonstration out front. */
const PROTEST_TYPES: ReadonlySet<string> = new Set([BuildingType.GOV_CITY_HALL, BuildingType.GOV_COURTHOUSE, BuildingType.GOV_PARLIAMENT]);

/** Whether a building of this type draws demonstrations. */
export function drawsProtests(type: BuildingType): boolean {
  return PROTEST_TYPES.has(type);
}
/** Seconds between demonstrations in a town with one government building, on average; more buildings, a little more often. */
const PROTEST_EVERY = 900;
/** How long a demonstration lasts, in seconds, from the first to set off until the last leave. */
const PROTEST_MIN_SECONDS = 240;
const PROTEST_MAX_SECONDS = 420;
/** People set off to join it over this many seconds from its start. */
const PROTEST_GATHER = 45;
/** Fewest and most people at one, and residents per protester in between. */
const PROTEST_MIN = 6;
const PROTEST_MAX = 22;
const RESIDENTS_PER_PROTESTER = 300;
/** Protesters come from homes this near, in cells as the crow flies, so they arrive while it lasts. */
const PROTEST_WALK = 9;
/** Where they stand: along the frontage either side of the door, and from the kerb side of the sidewalk into the forecourt. */
const RALLY_ALONG = 0.4;
const RALLY_NEAR = -0.07;
const RALLY_FAR = 0.13;
/** Share of the people out walking by day who are children; after dark they stay in. */
export const CHILD_SHARE = 0.14;
/** A child's height and pace against a grown-up's. */
export const CHILD_SCALE = 0.79;
/** Shoulder room between protesters. */
const RALLY_SPACING = 0.05;

/** Worship gatherings & ambient believers at temples, shrines, churches, mosques, and sacred sites. */
const WORSHIP_EVERY = 360;
const WORSHIP_MIN_SECONDS = 140;
const WORSHIP_MAX_SECONDS = 260;
const WORSHIP_GATHER = 35;
const WORSHIP_MIN = 5;
const WORSHIP_MAX = 18;
const RESIDENTS_PER_BELIEVER = 180;
/** Believers walk further than protesters to reach a temple. */
const WORSHIP_WALK = 14;
/** Forecourt & sidewalk zone in front of a temple door. */
const WORSHIP_ALONG = 0.44;
const WORSHIP_NEAR = -0.05;
const WORSHIP_FAR = 0.14;
const WORSHIP_SPACING = 0.06;
/** Ambient believers visit temples steadily even between major services. */
const AMBIENT_WORSHIP_CHECK = 3.5;
const AMBIENT_STAY_MIN = 28;
const AMBIENT_STAY_MAX = 65;

/** How far off, in cells, someone notices a wave or a threat, and how wide of straight ahead (as a cosine). */
const ACT_REACH = 0.7;
const ACT_AHEAD = 0.4;
/** How far a gun waved about, and a shot, scare people. */
export const GUN_SCARE = 0.7;
export const SHOT_SCARE = 1.6;
/** Seconds each reaction lasts. */
const ACT_SECONDS: Record<ActKind, number> = { greet: 3.6, angry: 4.6, flee: 7 };
/** Seconds to turn to the player before reacting, and, for someone waiting, to turn back at the end. */
const ACT_TURN = 0.35;
const ACT_RETURN = 0.6;
/** People run this many times faster than they walk: about 3 m/s. */
const FLEE_PACE = 2.6;
/** Share of grown-ups who stand up to a threat, the first time. */
const HOTHEADS = 0.4;

export interface CrowdCar {
  readonly x: number;
  readonly z: number;
  readonly yaw?: number;
  readonly halfLength?: number;
  readonly halfWidth?: number;
  readonly y?: number;
  readonly mesh?: { readonly position: { readonly y: number } };
}

/** A vehicle on the move, as a box over the ground that can knock people down. Cells and cells/s. */
export interface CrowdStriker {
  readonly x: number;
  readonly z: number;
  /** Vertical height of the vehicle in cells; when set, only hits people on the same level. */
  readonly y?: number;
  readonly yaw: number;
  readonly vx: number;
  readonly vz: number;
  readonly halfLength: number;
  readonly halfWidth: number;
  /** The car the player drives. */
  readonly player?: boolean;
  /** AI-driven traffic: only strikes pedestrians on the carriageway, never sidewalk crowds. */
  readonly ai?: boolean;
}

/** Slower than this (cells/s, about 4 km/h), a car only nudges past people. */
export const MIN_STRIKE_SPEED = 0.11;
/** Faster than this (about 18 km/h), a car throws whoever it hits through the air. */
const THROW_SPEED = 0.5;
/** A person's half width, for being hit: the shoulders. */
const BODY_RADIUS = 0.022;
/** Gravity, in cells/s², at the 10 m a cell that cars drive by. */
const GRAVITY = 0.981;
/** How hard a body skids to a stop on the ground, in cells/s². */
const SKID = 1.4;
/** A thrown body comes down this hard, or harder, to bounce once. */
const BOUNCE_SPEED = 0.35;
/** The fall clip: staggering ends, the body is down, and it lies still; seconds into it. */
export const FALL_CLIP = 'Death01';
const FALL_STAGGER = 0.5;
const FALL_DOWN = 1.2;
/** How long someone knocked down lies there before they are taken away, in seconds. */
export const FALLEN_SECONDS = 90;
/** Longest someone lies there while an ambulance is on its way, in case it never makes it. */
export const AWAITED_FALLEN_SECONDS = 300;

/** Someone knocked down by a car: thrown, tumbling, skidding, then lying still. */
export interface Fallen {
  /** Who it is, for the ambulance sent to take them away. */
  id: number;
  /** An ambulance is on its way: they lie there until it takes them. */
  awaited: boolean;
  /** Where their feet would be, in cells, and how high off the ground they fly. */
  x: number;
  z: number;
  y: number;
  vx: number;
  vz: number;
  vy: number;
  /** Facing, as a unit vector: back towards the car, so the fall clip drops them the way they were thrown. */
  fx: number;
  fz: number;
  look: number;
  scale: number;
  /** Seconds since the hit. */
  age: number;
  /** Seconds into the fall clip. */
  fall: number;
  /** Clip seconds per second while airborne, so the body goes down as it lands. */
  rate: number;
  /** Seconds in the air, as thrown, and whole somersaults made in that time. */
  flight: number;
  turns: number;
  /** Somersault angle about the body's side axis, in radians; 0 upright. */
  tumble: number;
  /** Seconds lying still, or -1 while still moving. */
  still: number;
  /** On the carriageway (not the sidewalk). */
  onRoad: boolean;
}

/** A hit, for the effects: where, which way the person was thrown, and how hard (0 to 1). */
export interface CrowdHit {
  /** The one knocked down, as in `fallen`. */
  fallenId: number;
  x: number;
  z: number;
  dx: number;
  dz: number;
  speed: number;
  strength: number;
  /** Shot, not run down. */
  shot?: boolean;
}

/** Traffic lights for people: whether they may cross road cell (x, z) walking along x (or z); null where no lights stand. */
export type PedestrianSignal = (x: number, z: number, walkAlongX: boolean) => 'walk' | 'wait' | null;

/** A bus on its line, as the people at the stops see it. */
export interface CrowdBus {
  readonly id: number;
  readonly lineId: string;
  readonly x: number;
  readonly z: number;
  /** Index on its line of the stop it is calling at; null while driving. */
  readonly stop: number | null;
}

/** The buses out on the lines, and a way to keep one at a stop while people get on or off. */
export interface BusControl {
  buses(): readonly CrowdBus[];
  hold(id: number, seconds: number): void;
}

/** A cab on a fare, as its passenger sees it. */
export interface CrowdCab {
  readonly x: number;
  readonly z: number;
  /** coming to the kerb; waiting there; carrying its passenger; arrived at their kerb. */
  readonly stage: 'coming' | 'waiting' | 'carrying' | 'arrived';
}

/** A kerb: the road cell and the side of it (0 east, 1 south, 2 west, 3 north) to stand on. */
export interface CrowdKerb { x: number; z: number; side: number }

/** The town's cabs: hail one, follow it, and get in and out. */
export interface CabControl {
  /** Whether there are cabs to hail at all. */
  available(): boolean;
  /** Sends a cab from kerb `from` to kerb `to`; its id, or null when none can come. */
  request(from: CrowdKerb, to: CrowdKerb): number | null;
  cab(id: number): CrowdCab | null;
  boarded(id: number): void;
  released(id: number): void;
  cancel(id: number): void;
}

export interface CrowdBusLine {
  id: string;
  /** Where the buses pull up for each stop, and the side whose kerb they stop at (0 east, 1 south, 2 west, 3 north), when known. */
  stops: readonly { x: number; z: number; side?: number }[];
}

const SIDE_DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;

/** A stop of a line, and the sidewalk beside it where people wait. */
interface Stop {
  key: string;
  line: string;
  index: number;
  /** Middle of the stop's road cell. */
  cx: number;
  cz: number;
  /** The waiting sidewalk lies this way from the road; along it runs (ex, ez). */
  dx: number;
  dz: number;
  ex: number;
  ez: number;
  node: number;
}

interface Ride {
  line: string;
  board: string;
  alight: string;
  /** Building the trip ends at, and the one it started from (to walk back to on giving up). */
  dest: string;
  home: string;
  stage: 'to-stop' | 'waiting' | 'boarding' | 'riding' | 'alighting';
  /** The spot by the shelter where this person waits. */
  wx: number;
  wz: number;
  bus?: number;
  waited: number;
  /** Seconds before stepping off, so riders leave one by one. */
  delay: number;
}

interface CabTrip {
  id: number;
  stage: 'to-kerb' | 'hailing' | 'boarding' | 'riding' | 'alighting';
  /** Building the trip ends at, and the one it started from. */
  dest: string;
  home: string;
  /** Where they get in and out. */
  from: CrowdKerb;
  to: CrowdKerb;
  waited: number;
  delay: number;
}

interface Leg {
  ax: number; az: number; bx: number; bz: number;
  length: number;
  /** Road cells a crossing covers. */
  crossing?: string[];
  door?: 'out' | 'in';
  /** Walked to an exact spot, not kept right of the way. */
  exact?: boolean;
}

export interface Walker {
  /** Where the person stands, in cells. */
  x: number;
  z: number;
  /** Facing, as a unit vector. */
  fx: number;
  fz: number;
  /** What the person looks like, in [0, 1): the renderer draws their figure, clothes and gait from it. */
  look: number;
  /** Distance walked so far, in cells at full scale: keeps each person's feet in step with the ground. */
  stride: number;
  scale: number;
  /** Standing still, e.g. waiting at a kerb. */
  idle: boolean;
  /** Out on the road, on a crossing. */
  onRoad: boolean;
  /** 0 inside a door, 1 out on the street. */
  presence: number;
  /** Set on someone out demonstrating: which placard they carry, in [0, 1). */
  placard?: number;
  /** A child: smaller and slower, and nothing can hurt them. */
  child?: boolean;
  /** Reacting to the player: how, and the seconds into it (below 0 while still turning round). */
  act?: { readonly kind: ActKind; readonly age: number };
  /** Set while a believer is actively worshipping outside a temple or sacred site. */
  worship?: { readonly style: WorshipStyle; readonly phase: number };
}

/** A congregational worship gathering outside a temple or sacred site. */
interface WorshipGathering {
  id: number;
  building: string;
  style: WorshipStyle;
  label: string;
  road: { x: number; z: number };
  side: number;
  elapsed: number;
  duration: number;
  toCome: number;
  spots: Array<{ x: number; z: number }>;
}

interface Worshipper {
  /** Gathering id, or 0 for an ambient believer visiting on their own. */
  gathering: number;
  stage: 'approaching' | 'praying' | 'leaving';
  home: string;
  style: WorshipStyle;
  /** Facing while worshipping: toward the sanctuary door. */
  fx: number;
  fz: number;
  /** Personal animation phase offset in [0, 1). */
  phase: number;
  /** Seconds spent worshipping so far, and total stay duration. */
  elapsed: number;
  stay: number;
  road: { x: number; z: number };
  side: number;
}

/** A demonstration outside a government building. */
interface Protest {
  id: number;
  building: string;
  /** The door they gather at: the road cell it fronts and its side. */
  road: { x: number; z: number };
  side: number;
  elapsed: number;
  duration: number;
  /** Protesters still to set off, and the spots taken so far. */
  toCome: number;
  spots: Array<{ x: number; z: number }>;
}

interface Protester {
  protest: number;
  stage: 'marching' | 'rallying' | 'leaving';
  /** Building they came from and go back to. */
  home: string;
  /** Facing while they stand there: at the building, give or take. */
  fx: number;
  fz: number;
  /** Seconds into the demonstration they head home. */
  stay: number;
}

interface Agent extends Walker {
  /** `x`, `z`: where the player stood. `fx`, `fz`: the way they faced before. */
  act?: { kind: ActKind; age: number; x: number; z: number; fx: number; fz: number };
  /** Threatened once already: next time they run, and they do not wave. */
  wary?: boolean;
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
  /** Set on a trip that takes the bus. */
  ride?: Ride;
  /** Set on a trip by cab. */
  cab?: CabTrip;
  /** Set on someone out demonstrating. */
  protester?: Protester;
  /** Set on a believer heading to, worshipping at, or leaving a temple/sacred site. */
  worshipper?: Worshipper;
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

/** Walking along, rather than waiting, riding, demonstrating, or worshipping. */
function onTheWalk(a: Agent): boolean {
  return (!a.ride || a.ride.stage === 'to-stop')
    && (!a.cab || a.cab.stage === 'to-kerb')
    && a.protester?.stage !== 'rallying'
    && a.worshipper?.stage !== 'praying';
}

/** Whether someone can stand a moment for the player: not out on a crossing, nor getting into a bus or a cab. */
function canStop(a: Agent): boolean {
  if (a.legs[a.leg]?.crossing && a.t > 0) return false;
  return onTheWalk(a)
    || a.ride?.stage === 'waiting'
    || a.cab?.stage === 'hailing'
    || a.protester?.stage === 'rallying'
    || a.worshipper?.stage === 'praying';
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
  private obstaclesLookup: (() => Obstacles | null) | null = null;
  private waterLookup: ((x: number, z: number) => boolean) | null = null;
  private groundLookup: ((x: number, z: number) => number) | null = null;
  private hashBuckets = new Map<number, number[]>();

  /** Connects the town's obstacle map so pedestrians steer around street furniture and fallen bodies stop at walls. */
  setObstacles(lookup: (() => Obstacles | null) | null): void {
    this.obstaclesLookup = lookup;
  }

  /** Connects water terrain checks so pedestrians and fallen bodies stay out of water. */
  setWaterChecker(lookup: ((x: number, z: number) => boolean) | null): void {
    this.waterLookup = lookup;
  }

  /** Connects ground height lookup for vertical Y-level separation on strikes and obstacles. */
  setGroundLookup(lookup: ((x: number, z: number) => number) | null): void {
    this.groundLookup = lookup;
  }

  /** Soft radial separation between the walking player and nearby crowd pedestrians. */
  separateFrom(px: number, pz: number, playerRadius: number): { dx: number; dz: number } {
    let pdx = 0, pdz = 0;
    for (const a of this.agents) {
      if (a.presence < 0.5) continue;
      const dx = px - a.x, dz = pz - a.z;
      const minDist = playerRadius + BODY_RADIUS * a.scale;
      if (Math.abs(dx) >= minDist || Math.abs(dz) >= minDist) continue;
      const dist = Math.hypot(dx, dz);
      if (dist >= minDist) continue;
      const overlap = minDist - dist;
      const ux = dist > 1e-6 ? dx / dist : 1;
      const uz = dist > 1e-6 ? dz / dist : 0;
      const pedShift = overlap * 0.7;
      a.ox -= ux * pedShift;
      a.oz -= uz * pedShift;
      a.x -= ux * pedShift;
      a.z -= uz * pedShift;
      pdx += ux * overlap * 0.3;
      pdz += uz * overlap * 0.3;
    }
    const len = Math.hypot(pdx, pdz);
    const maxPush = 0.015;
    if (len > maxPush) {
      pdx = (pdx / len) * maxPush;
      pdz = (pdz / len) * maxPush;
    }
    return { dx: pdx, dz: pdz };
  }
  private seeded = false;
  /** Road cells with someone on the crossing, and how many. */
  private onCrossings = new Map<string, number>();
  /** Doors by building id, and the walking weight of each door. */
  private doorWeights: Array<{ door: WalkDoor; purpose: Purpose; weight: number }> = [];

  private signal: PedestrianSignal = () => null;
  private lines: readonly CrowdBusLine[] = [];
  private stops = new Map<string, Stop>();
  /** Doors within walking distance of each stop. */
  private stopDoors = new Map<string, Array<{ door: WalkDoor; purpose: Purpose; weight: number; dist: number }>>();
  private busControl: BusControl | null = null;
  /** Riders aboard each bus. */
  private loads = new Map<number, number>();
  private cabControl: CabControl | null = null;
  private fallenList: Fallen[] = [];
  private fallenIds = 0;
  private hitsSince: CrowdHit[] = [];
  private carriageway: (x: number, z: number) => boolean = () => false;
  private protestNow: Protest | null = null;
  private protestIds = 0;
  /** Seconds until the next demonstration may start; drawn once there is a government building. */
  private protestIn = -1;
  private culture: Pick<CultureConfig, 'id' | 'worship' | 'buildingOverrides'> | null = null;
  private worshipNow: WorshipGathering | null = null;
  private worshipIds = 0;
  private worshipIn = -1;
  private ambientWorshipIn = 1;

  constructor(private random: () => number = Math.random) {}

  /** Sets the active town culture so temples and sacred sites draw believers with matching worship rituals. */
  setCulture(culture: Pick<CultureConfig, 'id' | 'worship' | 'buildingOverrides'> | null): void {
    this.culture = culture;
    if (this.worshipNow) {
      const door = this.worshipDoor(this.worshipNow.building, this.worshipNow.road, this.worshipNow.side);
      const site = door ? resolveWorshipSite(door.building.type, this.culture) : null;
      if (!site) {
        this.worshipNow = null;
      } else {
        this.worshipNow.style = site.style;
        this.worshipNow.label = site.gatheringLabel;
      }
    }
    // Update any active believers' worship style if the culture changed underneath them.
    if (this.graph) {
      for (const a of this.agents) {
        if (!a.worshipper) continue;
        const door = this.worshipDoor(a.to, a.worshipper.road, a.worshipper.side);
        const site = door ? resolveWorshipSite(door.building.type, this.culture) : null;
        if (!site) {
          a.worship = undefined;
          a.worshipper.stay = 0;
        } else {
          a.worshipper.style = site.style;
          if (a.worship) a.worship = { style: site.style, phase: a.worshipper.phase };
        }
      }
    }
    this.reweigh();
  }

  /** Active congregational worship gathering, if any. */
  worship(): { building: string; style: WorshipStyle; label: string; believers: number; praying: number } | null {
    const w = this.worshipNow;
    if (!w) return null;
    let believers = 0, praying = 0;
    for (const a of this.agents) {
      if (a.worshipper?.gathering !== w.id || a.worshipper.stage === 'leaving') continue;
      believers++;
      if (a.worshipper.stage === 'praying') praying++;
    }
    return { building: w.building, style: w.style, label: w.label, believers, praying };
  }

  /** Counts all believers (both ambient and congregational) heading to or praying at a specific building. */
  worshippersAt(buildingId: string): { believers: number; praying: number; style: WorshipStyle; label: string } | null {
    const door = this.graph?.doors.find(d => d.building.id === buildingId);
    const site = door ? resolveWorshipSite(door.building.type, this.culture) : null;
    if (!site) return null;
    let believers = 0, praying = 0;
    for (const a of this.agents) {
      if (!a.worshipper || a.worshipper.stage === 'leaving' || a.to !== buildingId) continue;
      believers++;
      if (a.worshipper.stage === 'praying') praying++;
    }
    return { believers, praying, style: site.style, label: site.gatheringLabel };
  }

  /** The demonstration going on, if any: the building it stands outside, and how many are there or on their way. */
  protest(): { building: string; protesters: number; rallying: number } | null {
    const p = this.protestNow;
    if (!p) return null;
    let protesters = 0, rallying = 0;
    for (const a of this.agents) {
      if (a.protester?.protest !== p.id || a.protester.stage === 'leaving') continue;
      protesters++;
      if (a.protester.stage === 'rallying') rallying++;
    }
    return { building: p.building, protesters, rallying };
  }

  setSignals(signal: PedestrianSignal): void {
    this.signal = signal;
  }

  get walkers(): readonly Walker[] {
    return this.agents;
  }

  /** People knocked down by cars, until they are taken away. */
  get fallen(): readonly Fallen[] {
    return this.fallenList;
  }

  /** An ambulance is on its way to them: they lie where they are until it takes them away. */
  awaitHelp(fallenId: number): void {
    const f = this.fallenList.find(f => f.id === fallenId);
    if (f) f.awaited = true;
  }

  /** The ambulance took them, or gave up: the body is gone from the road. */
  takeAway(fallenId: number): boolean {
    const i = this.fallenList.findIndex(f => f.id === fallenId);
    if (i < 0) return false;
    this.fallenList.splice(i, 1);
    return true;
  }

  /** The hits since the last call, for their sound and blood. */
  takeHits(): CrowdHit[] {
    const hits = this.hitsSince;
    this.hitsSince = [];
    return hits;
  }

  /** Whether a point (in cells) is on a road's carriageway rather than its sidewalk: bodies lie a kerb lower there. */
  setCarriageway(test: (x: number, z: number) => boolean): void {
    this.carriageway = test;
  }

  setBusControl(control: BusControl | null): void {
    this.busControl = control;
  }

  setCabControl(control: CabControl | null): void {
    this.cabControl = control;
  }

  /** People hailing a cab, and riding in one. */
  cabRidership(): { riding: number; hailing: number } {
    let riding = 0, hailing = 0;
    for (const a of this.agents) {
      if (!a.cab) continue;
      if (a.cab.stage === 'riding' || a.cab.stage === 'alighting') riding++;
      else hailing++;
    }
    return { riding, hailing };
  }

  /** The bus lines that run (with their stops in calling order). */
  setBusLines(lines: readonly CrowdBusLine[]): void {
    const sig = (l: CrowdBusLine) => `${l.id}:${l.stops.map(s => `${s.x},${s.z},${s.side ?? -1}`).join(';')}`;
    const before = new Set(this.lines.map(sig));
    const after = new Set(lines.map(sig));
    this.lines = lines;
    if (before.size === after.size && [...after].every(k => before.has(k))) return;
    this.indexStops();
    // People bound for a line that changed or went: those aboard get off out of
    // sight, the rest give up on the bus.
    this.agents = this.agents.filter(a => !a.ride || (this.stops.has(a.ride.board) && this.stops.has(a.ride.alight)) || a.ride.stage === 'alighting');
  }

  /** People aboard the buses of a line, and waiting at its stops. */
  lineRidership(lineId: string): { riding: number; waiting: number } {
    let riding = 0, waiting = 0;
    for (const a of this.agents) {
      if (a.ride?.line !== lineId) continue;
      if (a.ride.stage === 'riding' || a.ride.stage === 'alighting') riding++;
      else if (a.ride.stage === 'waiting' || a.ride.stage === 'boarding') waiting++;
    }
    return { riding, waiting };
  }

  setGraph(graph: SidewalkGraph): void {
    this.graph = graph;
    // Keep the trips the new sidewalks still carry; the rest end at once.
    const buildings = new Set(graph.doors.map(d => d.building.id));
    this.agents = this.agents.filter(a => buildings.has(a.from) && buildings.has(a.to) && a.keys.every(k => graph.hasNode(k)));
    this.reweigh();
    this.agents = this.agents.filter(a => !a.ride || (this.stops.has(a.ride.board) && this.stops.has(a.ride.alight)));
    if (this.protestNow && !this.rallyDoor(this.protestNow)) this.protestNow = null;
    if (this.worshipNow && !this.worshipDoor(this.worshipNow.building, this.worshipNow.road, this.worshipNow.side)) {
      this.worshipNow = null;
    }
    this.seeded = this.agents.length > 0;
  }

  setDemand(demand: CrowdDemand): void {
    this.demand = demand;
    this.reweigh();
  }

  /** 0 by day, 1 at night. */
  setNight(amount: number): void {
    // It fades in over many frames: weigh the town again only now and then.
    const settled = amount === 0 || amount === 1;
    if (Math.abs(amount - this.night) < 0.1 && !(settled && amount !== this.night)) return;
    this.night = amount;
    this.reweigh();
  }

  clear(): void {
    this.agents = [];
    this.graph = null;
    this.doorWeights = [];
    this.onCrossings.clear();
    this.stops.clear();
    this.stopDoors.clear();
    this.loads.clear();
    this.fallenList = [];
    this.hitsSince = [];
    this.seeded = false;
    this.protestNow = null;
    this.worshipNow = null;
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
    if ((this.onCrossings.get(`${x},${z}`) ?? 0) > 0) return true;
    // Nor do they drive over someone lying in the road.
    for (const f of this.fallenList) if (f.onRoad && Math.floor(f.x) === x && Math.floor(f.z) === z) return true;
    return false;
  }

  update(dt: number, cars: readonly CrowdCar[] = [], strikers: readonly CrowdStriker[] = []): void {
    this.moveFallen(dt);
    if (!this.graph) return;
    const target = this.target();
    if (!this.seeded && target > 0) {
      // A town comes into view already busy: people part-way through their trips.
      this.seeded = true;
      for (let i = 0; i < target; i++) this.spawn(true);
    }
    this.spawnBudget = Math.min(MAX_SPAWNS_PER_SECOND, this.spawnBudget + dt * MAX_SPAWNS_PER_SECOND);
    // Demonstrators and believers come on top of the everyday crowd.
    let regular = 0;
    for (const a of this.agents) if (!a.protester && !a.worshipper) regular++;
    while (regular < target && this.spawnBudget >= 1) {
      this.spawnBudget--;
      if (!this.spawn(false)) break;
      regular++;
    }
    this.runProtest(dt);
    this.runWorship(dt);

    const buses = this.busControl?.buses() ?? [];
    this.loads.clear();
    for (const a of this.agents) {
      if (a.ride?.bus !== undefined && a.ride.stage !== 'alighting') this.loads.set(a.ride.bus, (this.loads.get(a.ride.bus) ?? 0) + 1);
    }
    this.onCrossings.clear();
    for (let i = this.agents.length - 1; i >= 0; i--) {
      const a = this.agents[i];
      if (!this.reacting(a, dt) && !this.step(a, dt, cars, buses)) {
        this.agents.splice(i, 1);
        continue;
      }
      if (strikers.length && this.struck(a, strikers)) {
        this.agents.splice(i, 1);
        continue;
      }
      this.avoidObstacles(a, cars);
      const leg = a.legs[a.leg];
      if (leg?.crossing && a.t > 0) for (const cell of leg.crossing) this.onCrossings.set(cell, (this.onCrossings.get(cell) ?? 0) + 1);
    }
    this.separateAgents();
  }

  /** Fast O(N) spatial-hash separation so pedestrians do not overlap or stack at crosswalks, stops, or protests. */
  private separateAgents(): void {
    const n = this.agents.length;
    if (n < 2) return;
    const cell = 0.1;
    this.hashBuckets.clear();
    const keyOf = (bx: number, bz: number) => ((bx + 10000) << 15) ^ (bz + 10000);
    for (let i = 0; i < n; i++) {
      const a = this.agents[i];
      if (a.presence < 0.5) continue;
      const k = keyOf(Math.floor(a.x / cell), Math.floor(a.z / cell));
      let list = this.hashBuckets.get(k);
      if (!list) { list = []; this.hashBuckets.set(k, list); }
      list.push(i);
    }
    for (let i = 0; i < n; i++) {
      const a = this.agents[i];
      if (a.presence < 0.5) continue;
      const bx = Math.floor(a.x / cell), bz = Math.floor(a.z / cell);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const list = this.hashBuckets.get(keyOf(bx + ox, bz + oz));
          if (!list) continue;
          for (const j of list) {
            if (j <= i) continue;
            const b = this.agents[j];
            const dx = a.x - b.x, dz = a.z - b.z;
            const minDist = (a.scale + b.scale) * BODY_RADIUS;
            if (Math.abs(dx) >= minDist || Math.abs(dz) >= minDist) continue;
            const dist = Math.hypot(dx, dz);
            if (dist >= minDist) continue;
            const overlap = (minDist - dist) * 0.5;
            const ux = dist > 1e-6 ? dx / dist : Math.cos(i * 2.39996);
            const uz = dist > 1e-6 ? dz / dist : Math.sin(i * 2.39996);
            this.nudgeAgent(a, ux * overlap, uz * overlap);
            this.nudgeAgent(b, -ux * overlap, -uz * overlap);
          }
        }
      }
    }
  }

  private nudgeAgent(a: Agent, dx: number, dz: number): void {
    const nox = a.ox + dx, noz = a.oz + dz;
    const len = Math.hypot(nox, noz);
    const maxOff = 0.14;
    const clampedX = len > maxOff ? (nox / len) * maxOff : nox;
    const clampedZ = len > maxOff ? (noz / len) * maxOff : noz;
    a.x += clampedX - a.ox;
    a.z += clampedZ - a.oz;
    a.ox = clampedX;
    a.oz = clampedZ;
  }

  /** Steers a pedestrian clear of street furniture, trees, and parked/slow vehicles. */
  private avoidObstacles(a: Agent, cars: readonly CrowdCar[]): void {
    if (a.presence < 0.5) return;
    const footY = this.groundLookup ? this.groundLookup(a.x, a.z) : 0;
    const r = BODY_RADIUS * a.scale;
    const obs = this.obstaclesLookup?.() ?? null;
    if (obs && obs.hits(a.x, a.z, r, footY + 0.08, footY + 0.18)) {
      const px = -a.fz, pz = a.fx;
      for (const shift of [0.04, -0.04, 0.08, -0.08, 0.12, -0.12]) {
        const tx = a.x + px * shift, tz = a.z + pz * shift;
        if (!obs.hits(tx, tz, r, footY + 0.08, footY + 0.18) && !this.waterLookup?.(tx, tz)) {
          this.nudgeAgent(a, px * shift, pz * shift);
          break;
        }
      }
    }
    for (const car of cars) {
      if (Math.abs(a.x - car.x) > 0.5 || Math.abs(a.z - car.z) > 0.5) continue;
      const carY = car.y ?? car.mesh?.position.y;
      if (carY !== undefined && Math.abs(carY - footY) >= 0.25) continue;
      const yaw = car.yaw ?? 0;
      const hl = car.halfLength ?? 0.15;
      const hw = car.halfWidth ?? 0.075;
      const ax = Math.cos(yaw), az = -Math.sin(yaw);
      const rx = a.x - car.x, rz = a.z - car.z;
      const along = rx * ax + rz * az;
      const across = rz * ax - rx * az;
      const penA = hl + r - Math.abs(along);
      const penB = hw + r - Math.abs(across);
      if (penA <= 0 || penB <= 0) continue;
      if (penB <= penA) {
        const s = across >= 0 ? 1 : -1;
        this.nudgeAgent(a, -az * s * (penB + 0.005), ax * s * (penB + 0.005));
      } else {
        const s = along >= 0 ? 1 : -1;
        this.nudgeAgent(a, ax * s * (penA + 0.005), az * s * (penA + 0.005));
      }
    }
  }

  /** Whether a vehicle hits this person; if so they are knocked down, and their trip ends there. Never a child. */
  private struck(a: Agent, strikers: readonly CrowdStriker[]): boolean {
    if (a.child || a.presence < 0.5) return false;
    const footY = this.groundLookup ? this.groundLookup(a.x, a.z) : 0;
    for (const s of strikers) {
      if (s.ai && !a.onRoad) continue;
      if (s.y !== undefined && Math.abs(s.y - footY) >= 0.25) continue;
      if (Math.hypot(s.vx, s.vz) < MIN_STRIKE_SPEED) continue;
      const rx = a.x - s.x, rz = a.z - s.z;
      const reach = s.halfLength + BODY_RADIUS;
      if (Math.abs(rx) > reach || Math.abs(rz) > reach) continue;
      const ax = Math.cos(s.yaw), az = -Math.sin(s.yaw);
      const along = rx * ax + rz * az;
      const across = rz * ax - rx * az;
      if (Math.abs(along) > reach || Math.abs(across) > s.halfWidth + BODY_RADIUS) continue;
      // Only what the car runs into: not someone it is pulling away from.
      if (rx * s.vx + rz * s.vz <= 0) continue;
      this.knockDown(a, s);
      return true;
    }
    return false;
  }

  /**
   * Someone out walking is shot: they go down where they stand, falling the
   * way the bullet went (a unit vector). `power` is 0 to 1. False if they are
   * no longer out on the street, or a child: they cannot be hurt.
   */
  shoot(walker: Walker, dx: number, dz: number, power: number): boolean {
    const i = this.agents.indexOf(walker as Agent);
    if (i < 0 || walker.child || walker.presence < 0.5) return false;
    // Staggered and dropped, never thrown as by a car.
    const speed = Math.min(THROW_SPEED * 0.9, MIN_STRIKE_SPEED + 0.3 * power);
    this.knockDown(this.agents[i], {
      x: walker.x - dx * 0.01, z: walker.z - dz * 0.01, yaw: Math.atan2(-dz, dx),
      vx: dx * speed, vz: dz * speed, halfLength: 0.01, halfWidth: 1,
    });
    this.hitsSince[this.hitsSince.length - 1].shot = true;
    this.agents.splice(i, 1);
    return true;
  }

  /**
   * The player at (x, z), facing along the unit vector (dx, dz), waves:
   * whoever is nearest ahead stops and waves back. Returns them, or null.
   */
  greet(x: number, z: number, dx: number, dz: number): Walker | null {
    const a = this.ahead(x, z, dx, dz, a => canStop(a) && a.act?.kind !== 'flee');
    if (a) this.react(a, a.wary ? 'angry' : 'greet', x, z);
    return a;
  }

  /**
   * The player threatens whoever is nearest ahead: some give as good as they
   * get, once; the rest run. Never a child. Returns them, or null.
   */
  threaten(x: number, z: number, dx: number, dz: number): Walker | null {
    const a = this.ahead(x, z, dx, dz, a => !a.child);
    if (!a) return null;
    const bold = !a.wary && canStop(a) && this.random() < HOTHEADS;
    a.wary = true;
    if (bold || !this.flee(a, x, z)) this.react(a, 'angry', x, z);
    return a;
  }

  /** Something frightening at (x, z), such as a shot: everyone within `radius` cells runs. Returns how many. */
  startle(x: number, z: number, radius: number): number {
    let scared = 0;
    for (const a of this.agents) {
      if (a.presence < 0.5 || Math.hypot(a.x - x, a.z - z) > radius) continue;
      if (!a.child) a.wary = true;
      if (this.flee(a, x, z)) scared++;
    }
    return scared;
  }

  private ahead(x: number, z: number, dx: number, dz: number, fits: (a: Agent) => boolean): Agent | null {
    let best: Agent | null = null, nearest = Infinity;
    for (const a of this.agents) {
      if (a.presence < 0.5) continue;
      const rx = a.x - x, rz = a.z - z, dist = Math.hypot(rx, rz);
      if (dist > ACT_REACH || (rx * dx + rz * dz) < dist * ACT_AHEAD || !fits(a)) continue;
      // Someone straight ahead before someone as near off to the side.
      const score = dist * (2 - (rx * dx + rz * dz) / (dist || 1));
      if (score < nearest) {
        nearest = score;
        best = a;
      }
    }
    return best;
  }

  private react(a: Agent, kind: ActKind, x: number, z: number): void {
    const { fx, fz } = a.act ?? a;
    a.act = { kind, age: -ACT_TURN, x, z, fx, fz };
  }

  /** Sends someone running, back the way they came if they were heading for the danger. False if they must stay put. */
  private flee(a: Agent, x: number, z: number): boolean {
    if (a.act?.kind === 'flee') {
      a.act.age = 0;
      return true;
    }
    // Those waiting for a bus give it up; those hailing a cab or demonstrating stand their ground.
    if (a.ride?.stage === 'waiting' && !this.giveUp(a, a.ride)) return false;
    if (!onTheWalk(a)) return false;
    a.act = { kind: 'flee', age: 0, x, z, fx: a.fx, fz: a.fz };
    const leg = a.legs[a.leg];
    const towards = leg && (leg.bx - leg.ax) * (x - a.x) + (leg.bz - leg.az) * (z - a.z) > 0;
    // Only a plain walk that began at a door can be walked back.
    if (!towards || a.ride || a.cab || a.protester || a.worshipper || a.legs[0].door !== 'out') return true;
    a.legs = a.legs.slice(0, a.leg + 1).reverse().map(l => ({
      ...l, ax: l.bx, az: l.bz, bx: l.ax, bz: l.az,
      crossing: l.crossing && [...l.crossing].reverse(),
      door: l.door && (l.door === 'out' ? 'in' : 'out'),
    }));
    a.leg = 0;
    a.t = leg.length - a.t;
    [a.from, a.to] = [a.to, a.from];
    return true;
  }

  /** Steps a reaction to the player; true while it keeps someone from walking on. */
  private reacting(a: Agent, dt: number): boolean {
    const act = a.act;
    if (!act) return false;
    act.age += dt;
    const left = ACT_SECONDS[act.kind] - act.age;
    if (left <= 0 || (act.kind !== 'flee' && !canStop(a))) {
      a.act = undefined;
      return false;
    }
    if (act.kind === 'flee') return false;
    const walking = onTheWalk(a);
    // Someone waiting turns back to the road when done; a walker turns as they walk on.
    const back = !walking && left < ACT_RETURN;
    const dx = back ? act.fx : act.x - a.x, dz = back ? act.fz : act.z - a.z;
    const now = Math.atan2(a.fz, a.fx);
    let turn = Math.atan2(dz, dx) - now;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    const to = now + turn * Math.min(1, dt * 9);
    a.fx = Math.cos(to);
    a.fz = Math.sin(to);
    a.idle = true;
    return walking;
  }

  private knockDown(a: Agent, s: CrowdStriker): void {
    if (a.cab) this.cabControl?.cancel(a.cab.id);
    const speed = Math.hypot(s.vx, s.vz);
    const ux = s.vx / speed, uz = s.vz / speed;
    // Thrown on along the car's way and out to the side they stood on, more so off a corner.
    const ax = Math.cos(s.yaw), az = -Math.sin(s.yaw);
    const across = (a.z - s.z) * ax - (a.x - s.x) * az;
    const out = Math.max(-1, Math.min(1, across / (s.halfWidth + BODY_RADIUS))) * 0.45 + (this.random() - 0.5) * 0.3;
    let dx = ux + -az * out, dz = uz + ax * out;
    const dl = Math.hypot(dx, dz) || 1;
    dx /= dl;
    dz /= dl;
    const thrown = speed >= THROW_SPEED;
    const v = speed * (thrown ? 0.85 + this.random() * 0.2 : 0.7);
    const vy = thrown ? Math.min(1.1, speed * (0.3 + this.random() * 0.15)) : 0;
    const flight = 2 * vy / GRAVITY;
    const id = ++this.fallenIds;
    this.fallenList.push({
      id,
      awaited: false,
      x: a.x, z: a.z, y: 0,
      vx: dx * v, vz: dz * v, vy,
      fx: -dx, fz: -dz,
      look: a.look, scale: a.scale,
      age: 0,
      // A gentle knock staggers first; a hard one skips straight to the fall.
      fall: thrown ? FALL_STAGGER + 0.15 : FALL_STAGGER * 0.6,
      rate: thrown ? Math.max(0.7, Math.min(2.5, (FALL_DOWN - FALL_STAGGER - 0.15) / Math.max(0.2, flight))) : 1.4,
      flight,
      turns: thrown ? Math.min(2, Math.floor(speed / 0.9 + this.random() * 0.6)) : 0,
      tumble: 0,
      still: -1,
      onRoad: this.carriageway(a.x, a.z),
    });
    this.hitsSince.push({ fallenId: id, x: a.x, z: a.z, dx, dz, speed, strength: Math.min(1, speed / 2) });
  }

  /** Flies, tumbles and skids the knocked down to a stop; takes them away in time. */
  private moveFallen(dt: number): void {
    for (let i = this.fallenList.length - 1; i >= 0; i--) {
      const f = this.fallenList[i];
      f.age += dt;
      if (f.age > (f.awaited ? AWAITED_FALLEN_SECONDS : FALLEN_SECONDS)) {
        this.fallenList.splice(i, 1);
        continue;
      }
      const airborne = f.y > 0 || f.vy > 0;
      f.fall += dt * (airborne ? f.rate : 1.4);
      if (airborne) {
        f.vy -= GRAVITY * dt;
        f.y += f.vy * dt;
        if (f.y <= 0) {
          f.y = 0;
          // A hard landing bounces once, low; a soft one stays down.
          f.vy = -f.vy > BOUNCE_SPEED ? -f.vy * 0.25 : 0;
          f.flight = f.vy > 0 ? 0 : f.flight;
          f.vx *= 0.75;
          f.vz *= 0.75;
        }
      }
      // Somersaults finish as they land, upright again, so the fall clip lays them flat.
      const u = f.flight > 0 ? Math.min(1, f.age / f.flight) : 1;
      f.tumble = f.turns * Math.PI * 2 * u * u * (3 - 2 * u)
        + (f.flight > 0 ? Math.sin(Math.PI * u) * 0.5 : 0);
      let dx = 0, dz = 0;
      let nextVx = f.vx, nextVz = f.vz;
      if (f.y > 0) {
        dx = f.vx * dt;
        dz = f.vz * dt;
      } else {
        const v = Math.hypot(f.vx, f.vz);
        const after = Math.max(0, v - SKID * dt);
        dx = f.vx * dt * (v + after) / (2 * (v || 1));
        dz = f.vz * dt * (v + after) / (2 * (v || 1));
        nextVx = f.vx * (v ? after / v : 0);
        nextVz = f.vz * (v ? after / v : 0);
      }
      const nx = f.x + dx, nz = f.z + dz;
      const obs = this.obstaclesLookup?.() ?? null;
      const footY = this.groundLookup ? this.groundLookup(nx, nz) : 0;
      const hitWater = Boolean(this.waterLookup?.(nx, nz)) && (!obs || obs.walkableTopAt(nx, nz, footY + f.y + 0.08) === -Infinity);
      const hitWall = Boolean(obs && obs.hits(nx, nz, BODY_RADIUS, footY + f.y + 0.04, footY + f.y + 0.16));
      if (hitWater) {
        f.vx = 0;
        f.vz = 0;
      } else if (hitWall) {
        f.vx = Math.abs(nextVx) < 0.05 ? 0 : -nextVx * 0.25;
        f.vz = Math.abs(nextVz) < 0.05 ? 0 : -nextVz * 0.25;
      } else {
        f.x = nx;
        f.z = nz;
        f.vx = nextVx;
        f.vz = nextVz;
      }
      f.onRoad = this.carriageway(f.x, f.z);
      if (f.still < 0 && f.y <= 0 && f.vy <= 0 && !f.vx && !f.vz && f.fall >= FALL_DOWN) f.still = 0;
      else if (f.still >= 0) f.still += dt;
    }
  }

  /** Moves one person on; false once they have gone in. */
  private step(a: Agent, dt: number, cars: readonly CrowdCar[], buses: readonly CrowdBus[]): boolean {
    if (a.protester?.stage === 'rallying') return this.rally(a, a.protester, dt);
    if (a.worshipper?.stage === 'praying') return this.pray(a, a.worshipper, dt);
    const cab = a.cab;
    if (cab && cab.stage !== 'to-kerb' && cab.stage !== 'boarding') return this.stepCab(a, cab, dt);
    if (cab?.stage === 'boarding' && this.cabControl?.cab(cab.id)?.stage !== 'waiting') {
      // It left without them: back to hailing where they stand.
      this.hail(a, cab);
      return true;
    }
    const ride = a.ride;
    if (ride && ride.stage !== 'to-stop' && ride.stage !== 'boarding') return this.stepRide(a, ride, dt, buses);
    if (ride?.stage === 'boarding') {
      const bus = buses.find(b => b.id === ride.bus);
      if (!bus || bus.stop !== this.stops.get(ride.board)?.index) {
        // Missed it: back to the shelter to wait for the next one.
        ride.stage = 'to-stop';
        ride.bus = undefined;
        a.legs = [{ ax: a.x, az: a.z, bx: ride.wx, bz: ride.wz, length: Math.hypot(ride.wx - a.x, ride.wz - a.z) }];
        a.leg = 0;
        a.t = 0;
        if (a.legs[0].length < 1e-6) this.wait(a, ride);
        return true;
      }
      this.busControl?.hold(bus.id, 1.2);
    }
    let move = dt;
    a.idle = false;
    while (move > 0 && a.leg < a.legs.length) {
      const leg = a.legs[a.leg];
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
      const hurry = ride?.stage === 'boarding' || cab?.stage === 'boarding';
      const speed = a.speed * (a.act?.kind === 'flee' ? FLEE_PACE : 1) * (leg.crossing ? CROSSING_PACE : hurry ? BOARDING_PACE : 1);
      const left = leg.length - a.t;
      const go = speed * move;
      a.stride += Math.min(go, left) / a.scale;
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
    if (a.leg < a.legs.length) return true;
    if (ride?.stage === 'to-stop') {
      this.wait(a, ride);
      return true;
    }
    if (ride?.stage === 'boarding') {
      ride.stage = 'riding';
      ride.waited = 0;
      a.presence = 0;
      return true;
    }
    if (cab?.stage === 'to-kerb') {
      this.hail(a, cab);
      return true;
    }
    if (cab?.stage === 'boarding') {
      cab.stage = 'riding';
      a.presence = 0;
      this.cabControl?.boarded(cab.id);
      return true;
    }
    if (a.protester?.stage === 'marching') {
      // On their spot (the walk ends at the start of its last leg).
      const last = a.legs[a.legs.length - 1];
      if (last) {
        a.x = last.bx;
        a.z = last.bz;
      }
      a.ox = a.oz = 0;
      a.protester.stage = 'rallying';
      a.idle = true;
      return true;
    }
    if (a.worshipper?.stage === 'approaching') {
      const last = a.legs[a.legs.length - 1];
      if (last) {
        a.x = last.bx;
        a.z = last.bz;
      }
      a.ox = a.oz = 0;
      a.worshipper.stage = 'praying';
      a.idle = true;
      a.worship = { style: a.worshipper.style, phase: a.worshipper.phase };
      return true;
    }
    return false;
  }

  /** Hailing at the kerb, riding in the cab, or getting out of it. */
  private stepCab(a: Agent, cab: CabTrip, dt: number): boolean {
    const control = this.cabControl;
    const state = control?.cab(cab.id) ?? null;
    if (cab.stage === 'hailing') {
      cab.waited += dt;
      a.idle = true;
      if (!state) {
        // The cab went off elsewhere: hail another, or give up.
        const id = cab.waited < CAB_GIVE_UP ? control?.request(cab.from, cab.to) ?? null : null;
        if (id === null) return this.goBackIn(a, cab);
        cab.id = id;
        return true;
      }
      if (cab.waited > CAB_GIVE_UP) {
        control?.cancel(cab.id);
        return this.goBackIn(a, cab);
      }
      if (state.stage !== 'waiting') return true;
      // It is in: step over to its door.
      const kerb = kerbAt(cab.from, state, KERB_INSET);
      cab.stage = 'boarding';
      a.legs = [{ ax: a.x, az: a.z, bx: kerb.x, bz: kerb.z, length: Math.hypot(kerb.x - a.x, kerb.z - a.z) }];
      a.leg = 0;
      a.t = 0;
      return true;
    }
    // The cab left town with them in it: they are taken on out of sight.
    if (!state) return false;
    a.x = state.x;
    a.z = state.z;
    a.presence = 0;
    if (cab.stage === 'riding') {
      if (state.stage !== 'arrived') return true;
      cab.stage = 'alighting';
      cab.delay = 0.4 + this.random() * 0.8;
    }
    cab.delay -= dt;
    if (cab.delay > 0) return true;
    const kerb = kerbAt(cab.to, state, KERB_INSET);
    const dest = this.doorOf(cab.dest);
    control?.released(cab.id);
    if (!dest) return false;
    const node = this.graph!.nodes[dest.node];
    a.cab = undefined;
    a.legs = [
      { ax: kerb.x, az: kerb.z, bx: node.x, bz: node.z, length: Math.hypot(node.x - kerb.x, node.z - kerb.z) },
      { ax: node.x, az: node.z, bx: dest.x, bz: dest.z, length: Math.hypot(dest.x - node.x, dest.z - node.z), door: 'in' as const },
    ].filter(l => l.length > 1e-6);
    a.leg = 0;
    a.t = 0;
    a.ox = a.oz = 0;
    a.x = kerb.x;
    a.z = kerb.z;
    this.place(a, 0);
    return true;
  }

  /** Stands at the kerb facing the road, waving for the cab. */
  private hail(a: Agent, cab: CabTrip): void {
    cab.stage = 'hailing';
    a.legs = [{ ax: a.x, az: a.z, bx: a.x, bz: a.z, length: 0 }];
    a.leg = 0;
    a.t = 0;
    a.ox = a.oz = 0;
    const [dx, dz] = SIDE_DIRS[cab.from.side];
    a.fx = -dx;
    a.fz = -dz;
    a.idle = true;
    a.onRoad = false;
    a.presence = 1;
  }

  /** No cab: back in at the door they came out of. */
  private goBackIn(a: Agent, cab: CabTrip): boolean {
    const home = this.doorOf(cab.home);
    if (!home) return false;
    const node = this.graph!.nodes[home.node];
    a.cab = undefined;
    a.to = home.building.id;
    a.legs = [
      { ax: a.x, az: a.z, bx: node.x, bz: node.z, length: Math.hypot(node.x - a.x, node.z - a.z) },
      { ax: node.x, az: node.z, bx: home.x, bz: home.z, length: Math.hypot(home.x - node.x, home.z - node.z), door: 'in' as const },
    ].filter(l => l.length > 1e-6);
    a.leg = 0;
    a.t = 0;
    return a.legs.length > 0;
  }

  /**
   * A trip by cab from `origin` to somewhere a fair way off: a cab is sent at
   * once, and the person steps out to the kerb to wait for it. False when no
   * cab can come.
   */
  private spawnCabRider(origin: { door: WalkDoor; purpose: Purpose }): boolean {
    const control = this.cabControl;
    if (!control) return false;
    const ox = origin.door.x, oz = origin.door.z;
    const options: Array<{ door: WalkDoor; weight: number }> = [];
    for (const d of this.doorWeights) {
      if (d.door.building.id === origin.door.building.id) continue;
      const dist = Math.hypot(d.door.x - ox, d.door.z - oz);
      if (dist < MIN_CAB_TRIP || dist > MAX_CAB_TRIP) continue;
      const bias = origin.purpose === 'home' ? (d.purpose === 'home' ? 0.3 : 1) : d.purpose === 'home' ? 2.5 : 0.6;
      options.push({ door: d.door, weight: d.weight * bias });
    }
    if (!options.length) return false;
    const dest = options[this.pick(options)].door;
    const from: CrowdKerb = { x: origin.door.road.x, z: origin.door.road.z, side: origin.door.side };
    const to: CrowdKerb = { x: dest.road.x, z: dest.road.z, side: dest.side };
    const id = control.request(from, to);
    if (id === null) return false;
    const graph = this.graph!;
    const node = graph.nodes[origin.door.node];
    // Out of the door and over to the kerb, somewhere along it.
    const kerb = kerbAt(from, null, WAIT_INSET * (0.6 + this.random()), (this.random() - 0.5) * 0.6);
    const legs: Leg[] = [
      { ax: ox, az: oz, bx: node.x, bz: node.z, length: Math.hypot(node.x - ox, node.z - oz), door: 'out' },
      { ax: node.x, az: node.z, bx: kerb.x, bz: kerb.z, length: Math.hypot(kerb.x - node.x, kerb.z - node.z) },
    ];
    const roll = this.random();
    const scale = 0.9 + this.random() * 0.22;
    const agent: Agent = {
      x: ox, z: oz, fx: node.x - ox, fz: node.z - oz,
      look: roll,
      stride: this.random(),
      scale,
      idle: false, onRoad: false, presence: 0,
      legs: legs.filter(l => l.length > 1e-6), leg: 0, t: 0,
      speed: WALK_SPEED * scale * (0.92 + this.random() * 0.16),
      wait: 0,
      keys: [node.key, graph.nodes[dest.node].key],
      from: origin.door.building.id,
      to: dest.building.id,
      ox: 0, oz: 0,
      cab: { id, stage: 'to-kerb', dest: dest.building.id, home: origin.door.building.id, from, to, waited: 0, delay: 0 },
    };
    const len = Math.hypot(agent.fx, agent.fz) || 1;
    agent.fx /= len;
    agent.fz /= len;
    this.place(agent, 0);
    this.agents.push(agent);
    return true;
  }

  /** Waiting at a stop, aboard a bus, or stepping off it. */
  private stepRide(a: Agent, ride: Ride, dt: number, buses: readonly CrowdBus[]): boolean {
    const board = this.stops.get(ride.board), alight = this.stops.get(ride.alight);
    if (!board || !alight) return ride.stage === 'waiting' ? this.giveUp(a, ride) : false;
    if (ride.stage === 'waiting') {
      ride.waited += dt;
      a.idle = true;
      const bus = buses.find(b => b.lineId === ride.line && b.stop === board.index && (this.loads.get(b.id) ?? 0) < BUS_CAPACITY);
      if (bus) {
        // A bus is in: hurry to the kerb beside it.
        ride.stage = 'boarding';
        ride.bus = bus.id;
        this.loads.set(bus.id, (this.loads.get(bus.id) ?? 0) + 1);
        const kerb = kerbBeside(board, bus);
        a.legs = [{ ax: a.x, az: a.z, bx: kerb.x, bz: kerb.z, length: Math.hypot(kerb.x - a.x, kerb.z - a.z) }];
        a.leg = 0;
        a.t = 0;
        this.busControl?.hold(bus.id, 1.5);
        return true;
      }
      return ride.waited < GIVE_UP || this.giveUp(a, ride);
    }
    const bus = buses.find(b => b.id === ride.bus);
    // The bus went out of service with them aboard: they are taken on out of sight.
    if (!bus) return false;
    if (ride.stage === 'riding') {
      a.x = bus.x;
      a.z = bus.z;
      a.presence = 0;
      if (bus.stop === null || bus.stop < alight.index) return true;
      ride.stage = 'alighting';
      ride.delay = 0.3 + this.random() * 2.2;
    }
    // Stepping off, one by one, while the bus waits.
    this.busControl?.hold(bus.id, 1);
    ride.delay -= dt;
    if (ride.delay > 0) return true;
    const kerb = kerbBeside(alight, bus);
    const dest = this.doorOf(ride.dest);
    const graph = this.graph!;
    const nodes = dest && graph.route(alight.node, dest.node, STOP_WALK * 3);
    if (!dest || !nodes) return false;
    const node = graph.nodes[alight.node];
    a.legs = [
      { ax: kerb.x, az: kerb.z, bx: node.x, bz: node.z, length: Math.hypot(node.x - kerb.x, node.z - kerb.z) },
      ...this.legsFor(null, nodes, dest),
    ].filter(l => l.length > 1e-6);
    a.leg = 0;
    a.t = 0;
    a.ox = a.oz = 0;
    a.ride = undefined;
    a.x = kerb.x;
    a.z = kerb.z;
    a.fx = node.x - kerb.x;
    a.fz = node.z - kerb.z;
    const len = Math.hypot(a.fx, a.fz) || 1;
    a.fx /= len;
    a.fz /= len;
    this.place(a, 0);
    return true;
  }

  /** Stands at the stop, facing the road, somewhere along the shelter. */
  private wait(a: Agent, ride: Ride): void {
    const stop = this.stops.get(ride.board);
    ride.stage = 'waiting';
    ride.bus = undefined;
    if (!stop) return;
    const x = ride.wx, z = ride.wz;
    a.legs = [{ ax: x, az: z, bx: x, bz: z, length: 0 }];
    a.leg = 0;
    a.t = 0;
    a.x = x;
    a.z = z;
    a.ox = a.oz = 0;
    a.fx = -stop.dx;
    a.fz = -stop.dz;
    a.idle = true;
    a.onRoad = false;
    a.presence = 1;
  }

  /** No bus came: walk back to where the trip began. */
  private giveUp(a: Agent, ride: Ride): boolean {
    const stop = this.stops.get(ride.board);
    const home = this.doorOf(ride.home);
    const graph = this.graph!;
    const nodes = stop && home && graph.route(stop.node, home.node, STOP_WALK * 3);
    if (!stop || !home || !nodes) return false;
    a.ride = undefined;
    a.legs = this.legsFor({ x: a.x, z: a.z }, nodes, home);
    a.leg = 0;
    a.t = 0;
    a.to = home.building.id;
    return a.legs.length > 0;
  }

  private doorOf(buildingId: string): WalkDoor | undefined {
    return this.graph?.doors.find(d => d.building.id === buildingId);
  }

  /** Where each line stops, and the doors in walking distance of each stop. */
  private indexStops(): void {
    this.stops.clear();
    this.stopDoors.clear();
    const graph = this.graph;
    if (!graph) return;
    for (const line of this.lines) {
      line.stops.forEach((s, index) => {
        // The sidewalk the buses pull up beside; any, if that one is missing.
        const kerbs = graph.kerbs.get(`${s.x},${s.z}`) ?? [];
        const want = s.side === undefined ? undefined : SIDE_DIRS[s.side];
        const kerb = (want && kerbs.find(k => k.dx === want[0] && k.dz === want[1])) || kerbs[0];
        if (!kerb) return;
        const key = `${line.id}#${index}`;
        const stop: Stop = {
          key, line: line.id, index, cx: s.x + 0.5, cz: s.z + 0.5,
          dx: kerb.dx, dz: kerb.dz, ex: -kerb.dz, ez: kerb.dx, node: kerb.node,
        };
        this.stops.set(key, stop);
        const near: Array<{ door: WalkDoor; purpose: Purpose; weight: number; dist: number }> = [];
        for (const d of this.doorWeights) {
          const dist = Math.hypot(d.door.x - stop.cx, d.door.z - stop.cz);
          if (dist <= STOP_WALK) near.push({ ...d, dist });
        }
        this.stopDoors.set(key, near);
      });
    }
  }

  /**
   * A trip by bus from `origin`: walk to a stop near it, ride the line to a
   * stop near somewhere worth going, and walk on. Null where no line serves it.
   */
  private planBusTrip(origin: { door: WalkDoor; purpose: Purpose }): { board: Stop; alight: Stop; dest: WalkDoor; toStop: number[]; } | null {
    const graph = this.graph!;
    const ox = origin.door.x, oz = origin.door.z;
    const boards: Array<{ stop: Stop; weight: number }> = [];
    for (const stop of this.stops.values()) {
      const line = this.lines.find(l => l.id === stop.line);
      if (!line || stop.index >= line.stops.length - 1) continue;
      const d = Math.hypot(stop.cx - ox, stop.cz - oz);
      if (d <= STOP_WALK) boards.push({ stop, weight: 1 / (1 + d) });
    }
    if (!boards.length) return null;
    const board = boards[this.pick(boards)].stop;
    const options: Array<{ door: WalkDoor; stop: Stop; weight: number }> = [];
    for (const stop of this.stops.values()) {
      if (stop.line !== board.line || stop.index <= board.index) continue;
      for (const d of this.stopDoors.get(stop.key) ?? []) {
        if (d.door.building.id === origin.door.building.id || Math.hypot(d.door.x - ox, d.door.z - oz) < MIN_BUS_TRIP) continue;
        const bias = origin.purpose === 'home' ? (d.purpose === 'home' ? 0.3 : 1) : d.purpose === 'home' ? 2.5 : 0.6;
        options.push({ door: d.door, stop, weight: d.weight * bias / (1 + d.dist) });
      }
    }
    if (!options.length) return null;
    const { door: dest, stop: alight } = options[this.pick(options)];
    const toStop = graph.route(origin.door.node, board.node, STOP_WALK * 3);
    if (!toStop || !graph.route(alight.node, dest.node, STOP_WALK * 3)) return null;
    return { board, alight, dest, toStop };
  }

  private place(a: Agent, dt: number): void {
    const leg = a.legs[Math.min(a.leg, a.legs.length - 1)];
    if (!leg) return;
    const u = leg.length > 0 ? Math.min(1, a.t / leg.length) : 1;
    const dx = leg.bx - leg.ax, dz = leg.bz - leg.az;
    const len = Math.hypot(dx, dz) || 1;
    const fx = dx / len, fz = dz / len;
    // Keep right of the way they walk (right of +x is +z), easing between legs.
    const side = leg.door || leg.exact ? 0 : KEEP_RIGHT;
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

  /**
   * Starts a demonstration outside a government building now (one of
   * `buildingId`'s doors, or any such building's); false where there is none
   * or one is already on.
   */
  startProtest(buildingId?: string): boolean {
    const graph = this.graph;
    if (!graph || this.protestNow) return false;
    const doors = graph.doors.filter(d => PROTEST_TYPES.has(d.building.type) && (!buildingId || d.building.id === buildingId));
    if (!doors.length) return false;
    const door = doors[Math.floor(this.random() * doors.length)];
    const size = Math.round(Math.max(PROTEST_MIN, Math.min(PROTEST_MAX, this.demand.population / RESIDENTS_PER_PROTESTER)) * (0.75 + this.random() * 0.5));
    this.protestNow = {
      id: ++this.protestIds,
      building: door.building.id,
      road: { ...door.road },
      side: door.side,
      elapsed: 0,
      duration: PROTEST_MIN_SECONDS + this.random() * (PROTEST_MAX_SECONDS - PROTEST_MIN_SECONDS),
      toCome: Math.max(PROTEST_MIN, Math.min(PROTEST_MAX, size)),
      spots: [],
    };
    return true;
  }

  /** Now and then a demonstration gathers; people set off to join it, stand outside a while, and go home. */
  private runProtest(dt: number): void {
    const p = this.protestNow;
    if (!p) {
      // By day only, and only where there is a government to protest to.
      if (this.night > 0.5 || !this.graph) return;
      const buildings = new Set(this.graph.doors.filter(d => PROTEST_TYPES.has(d.building.type)).map(d => d.building.id));
      if (!buildings.size) return;
      // Not straight away: the first comes some time after a town has a government.
      if (this.protestIn < 0) this.protestIn = PROTEST_EVERY * (0.3 + this.random() * 0.7);
      this.protestIn -= dt * Math.sqrt(buildings.size);
      if (this.protestIn > 0) return;
      this.protestIn = PROTEST_EVERY * (0.5 + this.random());
      this.startProtest();
      return;
    }
    p.elapsed += dt;
    // They set off a few at a time over the first minute or so.
    const due = Math.ceil((p.spots.length + p.toCome) * Math.min(1, p.elapsed / PROTEST_GATHER));
    while (p.toCome > 0 && p.spots.length < due && this.agents.length < MAX_CROWD) {
      p.toCome--;
      this.spawnProtester(p);
    }
    if (p.elapsed < p.duration) return;
    // Over: once the last have gone home, or given up on getting there.
    if (!this.agents.some(a => a.protester?.protest === p.id && a.protester.stage !== 'leaving')) this.protestNow = null;
  }

  /** The door a demonstration gathers at, as the sidewalks stand now. */
  private rallyDoor(p: Protest): WalkDoor | undefined {
    return this.graph?.doors.find(d => d.building.id === p.building && d.road.x === p.road.x && d.road.z === p.road.z && d.side === p.side);
  }

  /** Someone sets off from a home nearby to stand outside with the rest. */
  private spawnProtester(p: Protest): boolean {
    const graph = this.graph!;
    const door = this.rallyDoor(p);
    if (!door) return false;
    const near = (d: { door: WalkDoor; purpose: Purpose }) => d.door.building.id !== p.building
      && Math.hypot(d.door.x - door.x, d.door.z - door.z) <= PROTEST_WALK;
    let origins = this.doorWeights.filter(d => d.purpose === 'home' && near(d));
    if (!origins.length) origins = this.doorWeights.filter(d => !PROTEST_TYPES.has(d.door.building.type) && near(d));
    for (let attempt = 0; attempt < 4 && origins.length; attempt++) {
      const origin = origins[this.pick(origins)];
      const nodes = graph.route(origin.door.node, door.node, PROTEST_WALK * 2);
      if (!nodes) continue;
      const spot = this.rallySpot(p, door);
      const legs = this.legsFor(origin.door, nodes, null);
      const last = graph.nodes[door.node];
      const length = Math.hypot(spot.x - last.x, spot.z - last.z);
      if (length > 1e-6) legs.push({ ax: last.x, az: last.z, bx: spot.x, bz: spot.z, length, exact: true });
      if (!legs.length) continue;
      // Mostly facing the building, some turned to their neighbours.
      const [ux, uz] = SIDE_DIRS[door.side];
      const turn = (this.random() - 0.5) * 1.1;
      const scale = 0.9 + this.random() * 0.22;
      const first = legs[0];
      const len = Math.hypot(first.bx - first.ax, first.bz - first.az) || 1;
      const agent: Agent = {
        x: origin.door.x, z: origin.door.z,
        fx: (first.bx - first.ax) / len, fz: (first.bz - first.az) / len,
        look: this.random(),
        stride: this.random(),
        scale,
        idle: false, onRoad: false, presence: 0,
        placard: this.random(),
        legs, leg: 0, t: 0,
        speed: WALK_SPEED * scale * (0.95 + this.random() * 0.2),
        wait: 0,
        keys: nodes.map(n => graph.nodes[n].key),
        from: origin.door.building.id,
        to: p.building,
        ox: 0, oz: 0,
        protester: {
          protest: p.id,
          stage: 'marching',
          home: origin.door.building.id,
          fx: ux * Math.cos(turn) - uz * Math.sin(turn),
          fz: uz * Math.cos(turn) + ux * Math.sin(turn),
          stay: p.duration * (0.8 + this.random() * 0.2),
        },
      };
      p.spots.push(spot);
      this.place(agent, 0);
      this.agents.push(agent);
      return true;
    }
    return false;
  }

  /** A free spot on the sidewalk and forecourt in front of the door, clear of the others there. */
  private rallySpot(p: Protest, door: WalkDoor): { x: number; z: number } {
    const node = this.graph!.nodes[door.node];
    const [ux, uz] = SIDE_DIRS[door.side];
    const ex = -uz, ez = ux;
    let best = { x: node.x, z: node.z }, room = -1;
    for (let i = 0; i < 16; i++) {
      // Thicker in the middle, by the door.
      const along = (this.random() + this.random() - 1) * RALLY_ALONG;
      const depth = RALLY_NEAR + this.random() * (RALLY_FAR - RALLY_NEAR);
      const x = node.x + ux * depth + ex * along, z = node.z + uz * depth + ez * along;
      let nearest = Infinity;
      for (const s of p.spots) nearest = Math.min(nearest, Math.hypot(s.x - x, s.z - z));
      if (nearest >= RALLY_SPACING) return { x, z };
      if (nearest > room) {
        room = nearest;
        best = { x, z };
      }
    }
    return best;
  }

  /** Standing outside with the rest, turned to the building; home when their time is up. */
  private rally(a: Agent, me: Protester, dt: number): boolean {
    a.idle = true;
    a.onRoad = false;
    a.presence = 1;
    const turn = Math.min(1, dt * 3);
    const hx = a.fx + (me.fx - a.fx) * turn, hz = a.fz + (me.fz - a.fz) * turn;
    const h = Math.hypot(hx, hz) || 1;
    a.fx = hx / h;
    a.fz = hz / h;
    const p = this.protestNow;
    if (p?.id === me.protest && p.elapsed < me.stay) return true;
    return this.goHome(a, me);
  }

  /** From the demonstration back to where they came from; false if there is no way (they are dropped). */
  private goHome(a: Agent, me: Protester): boolean {
    const graph = this.graph!;
    const home = this.doorOf(me.home);
    const p = this.protestNow?.id === me.protest ? this.protestNow : null;
    const at = (p && this.rallyDoor(p)) || this.graph!.doors.find(d => d.building.id === a.to);
    const nodes = home && at && graph.route(at.node, home.node, PROTEST_WALK * 3);
    if (!home || !at || !nodes) return false;
    me.stage = 'leaving';
    a.idle = false;
    a.legs = this.legsFor({ x: a.x, z: a.z }, nodes, home);
    a.leg = 0;
    a.t = 0;
    a.ox = a.oz = 0;
    a.keys = nodes.map(n => graph.nodes[n].key);
    a.from = a.to;
    a.to = home.building.id;
    return a.legs.length > 0;
  }

  /**
   * Starts a congregational worship gathering outside a temple or sacred site
   * (`buildingId`'s doors, or any worship site in town); false if none exists
   * or a gathering is already underway.
   */
  startWorship(buildingId?: string): boolean {
    const graph = this.graph;
    if (!graph || this.worshipNow) return false;
    const candidates: Array<{ door: WalkDoor; site: ResolvedWorshipSite }> = [];
    for (const d of graph.doors) {
      if (buildingId && d.building.id !== buildingId) continue;
      const site = resolveWorshipSite(d.building.type, this.culture);
      if (site) candidates.push({ door: d, site });
    }
    if (!candidates.length) return false;
    const chosen = candidates[Math.floor(this.random() * candidates.length)];
    const base = Math.max(WORSHIP_MIN, Math.min(WORSHIP_MAX, (this.demand.population / RESIDENTS_PER_BELIEVER) * chosen.site.draw));
    const size = Math.round(base * (0.8 + this.random() * 0.4));
    this.worshipNow = {
      id: ++this.worshipIds,
      building: chosen.door.building.id,
      style: chosen.site.style,
      label: chosen.site.gatheringLabel,
      road: { ...chosen.door.road },
      side: chosen.door.side,
      elapsed: 0,
      duration: WORSHIP_MIN_SECONDS + this.random() * (WORSHIP_MAX_SECONDS - WORSHIP_MIN_SECONDS),
      toCome: Math.max(WORSHIP_MIN, Math.min(WORSHIP_MAX, size)),
      spots: [],
    };
    return true;
  }

  /**
   * Draws both steady ambient believers to temples/sacred sites and periodic
   * larger congregations based on the town's culture.
   */
  private runWorship(dt: number): void {
    const graph = this.graph;
    if (!graph) return;

    // 1. Periodic congregational services
    const w = this.worshipNow;
    if (!w) {
      const worshipBuildings = new Set<string>();
      for (const d of graph.doors) {
        if (resolveWorshipSite(d.building.type, this.culture)) worshipBuildings.add(d.building.id);
      }
      if (worshipBuildings.size > 0 && this.night <= 0.6) {
        if (this.worshipIn < 0) this.worshipIn = WORSHIP_EVERY * (0.25 + this.random() * 0.55);
        this.worshipIn -= dt * Math.sqrt(worshipBuildings.size);
        if (this.worshipIn <= 0) {
          this.worshipIn = WORSHIP_EVERY * (0.6 + this.random() * 0.8);
          this.startWorship();
        }
      }
    } else {
      w.elapsed += dt;
      const due = Math.ceil((w.spots.length + w.toCome) * Math.min(1, w.elapsed / WORSHIP_GATHER));
      while (w.toCome > 0 && w.spots.length < due && this.agents.length < MAX_CROWD) {
        w.toCome--;
        const door = this.worshipDoor(w.building, w.road, w.side);
        if (!door) break;
        this.spawnWorshipper(door, w.style, w.id, w.duration * (0.75 + this.random() * 0.25), w.spots);
      }
      if (w.elapsed >= w.duration) {
        if (!this.agents.some(a => a.worshipper?.gathering === w.id && a.worshipper.stage !== 'leaving')) {
          this.worshipNow = null;
        }
      }
    }

    // 2. Steady ambient believers visiting temples & shrines
    const siteDoors = new Map<string, { doors: WalkDoor[]; site: ResolvedWorshipSite }>();
    for (const d of graph.doors) {
      const site = resolveWorshipSite(d.building.type, this.culture);
      if (!site) continue;
      let entry = siteDoors.get(d.building.id);
      if (!entry) {
        entry = { doors: [], site };
        siteDoors.set(d.building.id, entry);
      }
      entry.doors.push(d);
    }
    if (!siteDoors.size) return;

    this.ambientWorshipIn -= dt;
    if (this.ambientWorshipIn > 0) return;
    this.ambientWorshipIn = AMBIENT_WORSHIP_CHECK * (0.7 + this.random() * 0.6);

    const nightFactor = 1 - 0.6 * this.night;
    const popScale = Math.max(0.5, Math.min(2.0, this.demand.population / 250));
    for (const [buildingId, { doors, site }] of siteDoors) {
      if (this.agents.length >= MAX_CROWD) break;
      const activeSpots: Array<{ x: number; z: number }> = [];
      let activeCount = 0;
      for (const a of this.agents) {
        if (a.worshipper && a.worshipper.stage !== 'leaving' && a.to === buildingId) {
          activeCount++;
          const last = a.legs[a.legs.length - 1];
          activeSpots.push(last ? { x: last.bx, z: last.bz } : { x: a.x, z: a.z });
        }
      }
      const desired = Math.max(1, Math.round(3 * site.draw * popScale * nightFactor));
      if (activeCount < desired) {
        const door = doors[Math.floor(this.random() * doors.length)];
        const stay = AMBIENT_STAY_MIN + this.random() * (AMBIENT_STAY_MAX - AMBIENT_STAY_MIN);
        this.spawnWorshipper(door, site.style, 0, stay, activeSpots);
      }
    }
  }

  private worshipDoor(buildingId: string, road: { x: number; z: number }, side: number): WalkDoor | undefined {
    return this.graph?.doors.find(d => d.building.id === buildingId && d.road.x === road.x && d.road.z === road.z && d.side === side)
      ?? this.graph?.doors.find(d => d.building.id === buildingId);
  }

  private spawnWorshipper(
    door: WalkDoor,
    style: WorshipStyle,
    gatheringId: number,
    stay: number,
    takenSpots: Array<{ x: number; z: number }>,
  ): boolean {
    const graph = this.graph!;
    const near = (d: { door: WalkDoor; purpose: Purpose }) => d.door.building.id !== door.building.id
      && Math.hypot(d.door.x - door.x, d.door.z - door.z) <= WORSHIP_WALK;
    let origins = this.doorWeights.filter(d => d.purpose === 'home' && near(d));
    if (!origins.length) origins = this.doorWeights.filter(d => !resolveWorshipSite(d.door.building.type, this.culture) && near(d));
    for (let attempt = 0; attempt < 4 && origins.length; attempt++) {
      const origin = origins[this.pick(origins)];
      const nodes = graph.route(origin.door.node, door.node, WORSHIP_WALK * 2);
      if (!nodes) continue;
      const spot = this.worshipSpot(door, takenSpots);
      const legs = this.legsFor(origin.door, nodes, null);
      const last = graph.nodes[door.node];
      const length = Math.hypot(spot.x - last.x, spot.z - last.z);
      if (length > 1e-6) legs.push({ ax: last.x, az: last.z, bx: spot.x, bz: spot.z, length, exact: true });
      if (!legs.length) continue;
      // Believers face reverently toward the sanctuary door with subtle natural variation.
      const [ux, uz] = SIDE_DIRS[door.side];
      const turn = (this.random() - 0.5) * 0.28;
      const scale = 0.9 + this.random() * 0.2;
      const first = legs[0];
      const len = Math.hypot(first.bx - first.ax, first.bz - first.az) || 1;
      const agent: Agent = {
        x: origin.door.x, z: origin.door.z,
        fx: (first.bx - first.ax) / len, fz: (first.bz - first.az) / len,
        look: this.random(),
        stride: this.random(),
        scale,
        idle: false, onRoad: false, presence: 0,
        legs, leg: 0, t: 0,
        speed: WALK_SPEED * scale * (0.9 + this.random() * 0.16),
        wait: 0,
        keys: nodes.map(n => graph.nodes[n].key),
        from: origin.door.building.id,
        to: door.building.id,
        ox: 0, oz: 0,
        worshipper: {
          gathering: gatheringId,
          stage: 'approaching',
          home: origin.door.building.id,
          style,
          fx: ux * Math.cos(turn) - uz * Math.sin(turn),
          fz: uz * Math.cos(turn) + ux * Math.sin(turn),
          phase: this.random(),
          elapsed: 0,
          stay,
          road: { ...door.road },
          side: door.side,
        },
      };
      takenSpots.push(spot);
      this.place(agent, 0);
      this.agents.push(agent);
      return true;
    }
    return false;
  }

  private worshipSpot(door: WalkDoor, takenSpots: readonly { x: number; z: number }[]): { x: number; z: number } {
    const node = this.graph!.nodes[door.node];
    const [ux, uz] = SIDE_DIRS[door.side];
    const ex = -uz, ez = ux;
    let best = { x: node.x + ux * 0.04, z: node.z + uz * 0.04 }, room = -1;
    for (let i = 0; i < 18; i++) {
      const along = (this.random() + this.random() - 1) * WORSHIP_ALONG;
      const depth = WORSHIP_NEAR + this.random() * (WORSHIP_FAR - WORSHIP_NEAR);
      const x = node.x + ux * depth + ex * along, z = node.z + uz * depth + ez * along;
      let nearest = Infinity;
      for (const s of takenSpots) nearest = Math.min(nearest, Math.hypot(s.x - x, s.z - z));
      if (nearest >= WORSHIP_SPACING) return { x, z };
      if (nearest > room) {
        room = nearest;
        best = { x, z };
      }
    }
    return best;
  }

  private pray(a: Agent, me: Worshipper, dt: number): boolean {
    a.idle = true;
    a.onRoad = false;
    a.presence = 1;
    a.worship = { style: me.style, phase: me.phase };
    me.elapsed += dt;
    const turn = Math.min(1, dt * 3.5);
    const hx = a.fx + (me.fx - a.fx) * turn, hz = a.fz + (me.fz - a.fz) * turn;
    const h = Math.hypot(hx, hz) || 1;
    a.fx = hx / h;
    a.fz = hz / h;
    if (me.gathering > 0) {
      const w = this.worshipNow;
      if (w?.id === me.gathering && w.elapsed < me.stay) return true;
    } else if (me.elapsed < me.stay) {
      return true;
    }
    return this.leaveWorship(a, me);
  }

  private leaveWorship(a: Agent, me: Worshipper): boolean {
    const graph = this.graph!;
    a.worship = undefined;
    const home = this.doorOf(me.home);
    const at = this.worshipDoor(a.to, me.road, me.side);
    const nodes = home && at && graph.route(at.node, home.node, WORSHIP_WALK * 3);
    if (!home || !at || !nodes) return false;
    me.stage = 'leaving';
    a.idle = false;
    a.legs = this.legsFor({ x: a.x, z: a.z }, nodes, home);
    a.leg = 0;
    a.t = 0;
    a.ox = a.oz = 0;
    a.keys = nodes.map(n => graph.nodes[n].key);
    a.from = a.to;
    a.to = home.building.id;
    return a.legs.length > 0;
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
    this.indexStops();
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
      if (!midway && this.cabControl?.available() && this.random() < CAB_SHARE && this.spawnCabRider(origin)) return true;
      if (this.stops.size && this.random() < BUS_SHARE) {
        const trip = this.planBusTrip(origin);
        if (trip) {
          this.spawnRider(origin.door, trip, midway);
          return true;
        }
      }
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
      const legs = this.legsFor(origin.door, nodes, dest);
      const total = legs.reduce((n, l) => n + l.length, 0);
      if (total < MIN_TRIP) continue;
      const roll = this.random();
      const scale = 0.9 + this.random() * 0.22;
      const child = roll < CHILD_SHARE && this.night < 0.5;
      const agent: Agent = {
        x: ox, z: oz, fx: 1, fz: 0,
        look: roll,
        stride: this.random(),
        scale,
        ...(child && { child }),
        idle: false, onRoad: false, presence: 0,
        legs, leg: 0, t: 0,
        speed: WALK_SPEED * scale * (child ? CHILD_SCALE : 1) * (0.92 + this.random() * 0.16),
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

  private spawnRider(origin: WalkDoor, trip: NonNullable<ReturnType<Crowd['planBusTrip']>>, midway: boolean): void {
    const graph = this.graph!;
    const legs = this.legsFor(origin, trip.toStop, null);
    // On along the sidewalk to a spot by the shelter.
    const { board } = trip;
    // Spread over the sidewalk by the shelter, not in one queue.
    const along = (this.random() - 0.5) * 0.84;
    const inset = WAIT_INSET * (0.5 + this.random() * 1.4);
    const wx = board.cx + board.dx * (0.5 + inset) + board.ex * along;
    const wz = board.cz + board.dz * (0.5 + inset) + board.ez * along;
    const stopNode = graph.nodes[board.node];
    legs.push({ ax: stopNode.x, az: stopNode.z, bx: wx, bz: wz, length: Math.hypot(wx - stopNode.x, wz - stopNode.z) });
    const roll = this.random();
    const scale = 0.9 + this.random() * 0.22;
    const agent: Agent = {
      x: origin.x, z: origin.z, fx: 1, fz: 0,
      look: roll,
      stride: this.random(),
      scale,
      idle: false, onRoad: false, presence: 0,
      legs, leg: 0, t: 0,
      speed: WALK_SPEED * scale * (0.92 + this.random() * 0.16),
      wait: 0,
      keys: [...trip.toStop.map(n => graph.nodes[n].key), graph.nodes[trip.alight.node].key],
      from: origin.building.id,
      to: trip.dest.building.id,
      ox: 0, oz: 0,
      ride: {
        line: trip.board.line, board: trip.board.key, alight: trip.alight.key,
        dest: trip.dest.building.id, home: origin.building.id,
        stage: 'to-stop', waited: 0, delay: 0, wx, wz,
      },
    };
    if (midway) {
      // A town comes into view with people already waiting at its stops.
      this.wait(agent, agent.ride!);
      agent.ride!.waited = this.random() * GIVE_UP * 0.3;
    } else {
      const first = legs[0];
      const len = first ? Math.hypot(first.bx - first.ax, first.bz - first.az) || 1 : 1;
      if (first) {
        agent.fx = (first.bx - first.ax) / len;
        agent.fz = (first.bz - first.az) / len;
      }
      this.place(agent, 0);
    }
    this.agents.push(agent);
  }

  /** Legs along `nodes`, from a door (or a point) to a door (or, with null, ending at the last node). */
  private legsFor(from: WalkDoor | { x: number; z: number } | null, nodes: readonly number[], to: WalkDoor | null): Leg[] {
    const graph = this.graph!;
    const legs: Leg[] = [];
    const add = (ax: number, az: number, bx: number, bz: number, extra?: Partial<Leg>) => {
      const length = Math.hypot(bx - ax, bz - az);
      if (length > 1e-6) legs.push({ ax, az, bx, bz, length, ...extra });
    };
    const first = graph.nodes[nodes[0]];
    if (from) add(from.x, from.z, first.x, first.z, 'building' in from ? { door: 'out' } : undefined);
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
    if (to) add(last.x, last.z, to.x, to.z, { door: 'in' });
    return legs;
  }
}

/** The kerb beside a bus calling at a stop, on the stop's waiting side. */
function kerbBeside(stop: Stop, bus: { x: number; z: number }): { x: number; z: number } {
  const along = Math.max(-0.45, Math.min(0.45, (bus.x - stop.cx) * stop.ex + (bus.z - stop.cz) * stop.ez));
  return {
    x: stop.cx + stop.dx * (0.5 + KERB_INSET) + stop.ex * along,
    z: stop.cz + stop.dz * (0.5 + KERB_INSET) + stop.ez * along,
  };
}

/**
 * A spot on the kerb of road cell `kerb`, `inset` in from the road edge:
 * level with `beside` (a cab pulled up there) where given, else `along` the
 * kerb from the cell's middle.
 */
function kerbAt(kerb: CrowdKerb, beside: { x: number; z: number } | null, inset: number, along = 0): { x: number; z: number } {
  const [dx, dz] = SIDE_DIRS[kerb.side];
  const ex = -dz, ez = dx;
  const cx = kerb.x + 0.5, cz = kerb.z + 0.5;
  const at = beside ? Math.max(-0.45, Math.min(0.45, (beside.x - cx) * ex + (beside.z - cz) * ez)) : along;
  return { x: cx + dx * (0.5 + inset) + ex * at, z: cz + dz * (0.5 + inset) + ez * at };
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
