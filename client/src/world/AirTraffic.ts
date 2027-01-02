import * as THREE from 'three';
import { createTripoVehicle, loadTripoVehicle } from './TripoVehicles.js';
import { hasExtraModel } from './ExtraModels.js';
import { CELL_SIZE } from '@cityzen/shared';
import { AIRPORT_LIFT, METRES_TO_TILES, type AircraftKind, createAircraft, createTruck, hasAirport, setAirportNight, showParkedAircraft, standCount } from './Airport.js';
import { createContactShadow } from './CarManager.js';

/**
 * Planes at work at a town's airports: each pushes back from its gate, taxis
 * out, takes off, flies away, and some time later lands and taxis back in.
 * With another airport about, it flies there instead (see AirRoutes).
 *
 * Everything is worked out in the airport model's own metres, where the
 * terminal is at -z, the runway runs along x and the gates lie between them.
 */

const RUNWAY_Z = 30;
/** From this upgrade level on there are two runways, narrower and closer together. */
const TWIN_LEVEL = 2;
const TAKEOFF_Z = 26;
const LANDING_Z = 34.3;
const TAXIWAY_Z = 18.5;
/** The taxiways joining the runway are this far either side of the middle. */
const LINK_X = 45;
/** Wheels meet the runway this far before its middle, and leave it this far after. */
const TOUCHDOWN = 30;
const LIFTOFF = 20;
/** How far past the runway a plane is drawn, and over how much of that it fades. */
const FLIGHT = 520;
const FADE = 90;
/** Distance over which a plane rounds out between level and its climb or descent. */
const FLARE = 24;
const TURN_RADIUS = 5;

export const FLY_SPEED = 40;
const TAXI_SPEED = 9;
const PUSH_SPEED = 3.5;
const STOPPING = 5;

const MIN_SLOPE = 0.24;
const MAX_SLOPE = 0.5;
/** Room kept over the rooftops on the way in and out. */
const CLEARANCE = 8;
const WINGSPAN = 15;
/** The gear folds away between these heights. */
const GEAR_DOWN = 6, GEAR_UP = 16;

interface Lamp { at: [number, number, number]; color: number; flash?: number }
/** Lights on each type of aircraft: red to port, green to starboard, white at the tail, and the two that flash. */
const LIGHTS: Record<AircraftKind, Lamp[]> = {
  airliner: [
    { at: [-7.42, 1.73, 1.3], color: 0xff2818 },
    { at: [7.42, 1.73, 1.3], color: 0x18ff50 },
    { at: [0, 2.6, 6.15], color: 0xfff4e0 },
    { at: [0, 3.02, 0.2], color: 0xff2010, flash: 0 },
    { at: [0, 0.87, 0.2], color: 0xff2010, flash: 0.55 },
  ],
  // From client/public/models/jetliner/manifest.json: the winglets' roots, the tail cone and the fuselage's top and belly.
  jetliner: [
    { at: [-7.2, 2.7, 2.45], color: 0xff2818 },
    { at: [7.2, 2.7, 2.45], color: 0x18ff50 },
    { at: [0, 1.78, 7.5], color: 0xfff4e0 },
    { at: [0, 1.9, 0.2], color: 0xff2010, flash: 0 },
    { at: [0, 0.4, 0.2], color: 0xff2010, flash: 0.55 },
  ],
};
/** A truck at a plane's forward right door, from the gate: it must be clear of the engine behind it. */
const TRUCK_SIDE = 2.1, TRUCK_AT_DOOR = -6, TRUCK_HOME = -13.6;
const TRUCK_SPEED = 3.5;
const TRUCK_Y = 0.2;
const lamp = new THREE.SphereGeometry(0.1, 8, 6);

/** Seconds at the gate and out of town, before upgrades shorten them. */
const GATE_WAIT: [number, number] = [10, 24];
const AWAY_WAIT: [number, number] = [5, 14];
/** Seconds more that an empty gate waits for a plane from another of the player's airports, before one comes from elsewhere. */
const ROUTE_WAIT = 25;
/** Seconds a plane ready to leave waits for a gate at another airport, before it flies elsewhere; it looks again every few. */
const PATIENCE = 20, LOOK_AGAIN = 2;

type Point = readonly [x: number, z: number];
/** `cruise`: on its way here from another airport, drawn by AirRoutes. */
type Phase = 'parked' | 'pushback' | 'taxi' | 'takeoff' | 'away' | 'cruise' | 'landing';

interface Route {
  points: Point[];
  /** Distance along the route at each point. */
  at: number[];
  length: number;
}

/** The catering truck of one gate, backing out to the plane and driving home nose first. */
interface Truck {
  model: THREE.Group;
  shadow: Plane['shadow'];
  materials: THREE.Material[];
  opacity: number;
  /** How far out it is: 0 at home, 1 at the plane's door. */
  out: number;
  run: number;
}

/** The aircraft itself, which changes gates when it flies to another airport. */
export interface Aircraft {
  model: THREE.Group;
  lights: THREE.Mesh[];
  lamps: Lamp[];
  gear: THREE.Object3D;
  materials: THREE.Material[];
  opacity: number;
}

/** A parked or landed plane that the player can walk up to and fly. */
export interface BoardablePlane {
  kind: AircraftKind;
  livery: number;
  /** Position in city cells. */
  x: number;
  z: number;
  /** Ground elevation in world units / cells. */
  y: number;
  /** Heading in Explore convention: forward = (cos(yaw), -sin(yaw)). */
  yaw: number;
  /** Set when claimed from an airport stand (so AirTraffic hides that stand's AI plane). */
  airportId?: string;
  standIndex?: number;
  /** Set when boarding a previously landed player plane. */
  landedId?: number;
}

/** A gate and the aircraft that stands at it, is leaving it or is on its way to it. */
interface Plane {
  kind: AircraftKind;
  livery: number;
  /** True while the player is flying this gate's aircraft. */
  claimed?: boolean;
  craft: Aircraft;
  shadow: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  truck: Truck | null;
  gate: { x: number; z: number };
  phase: Phase;
  route: Route | null;
  s: number;
  v: number;
  slope: number;
  /** The runway this flight uses. */
  runway: number;
  /** Which way along the runway this flight goes: 1 for +x. */
  dir: number;
  /** Seconds left standing still: at the gate, out of town, or between two parts of a departure. */
  wait: number;
  /** Seconds it will still wait for a gate at another airport. */
  patience: number;
  /** The flight to another airport it is leaving on. */
  trip: Trip | null;
  /** Kept free for a plane from another airport. */
  expected: boolean;
  /** Landing from another airport, so already in sight. */
  routed: boolean;
}

/** A booked flight to another airport. */
export interface Trip {
  /** The plane has climbed out. */
  depart(): void;
}

/** What sends planes on to other airports. */
export interface Dispatcher {
  /** Null when no other airport has a gate free. */
  book(from: Stand): Trip | null;
  /** Whether there is another airport to fly to. */
  linked(): boolean;
}

export interface Stand {
  traffic: AirTraffic;
  airport: Airport;
  plane: Plane;
}

/** A point on a plane's way, in world space; `heading` is a unit vector, climbing or descending with the plane. */
export interface Waypoint {
  at: THREE.Vector3;
  heading: THREE.Vector3;
}

export interface Airport {
  group: THREE.Group;
  model: THREE.Group;
  planes: Plane[];
  level: number;
  /** The plane using the runway and taxiways: one at a time. */
  moving: Plane | null;
  /** A plane from another airport that is about to land: nothing else may start until it has. */
  holding: Plane | null;
  closed: boolean;
  /** Has another airport to fly to. */
  linked: boolean;
}

export interface AirportSite {
  id: string;
  model: THREE.Group;
  level: number;
}

const between = ([low, high]: [number, number]): number => low + Math.random() * (high - low);

/** A route through these corners, with the turns rounded. */
function makeRoute(corners: readonly Point[]): Route {
  const points: Point[] = [corners[0]];
  for (let i = 1; i < corners.length - 1; i++) {
    const [a, b, c] = [corners[i - 1], corners[i], corners[i + 1]];
    const before = Math.hypot(b[0] - a[0], b[1] - a[1]), after = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const r = Math.min(TURN_RADIUS, before / 2, after / 2);
    const from = [b[0] + (a[0] - b[0]) * r / before, b[1] + (a[1] - b[1]) * r / before];
    const to = [b[0] + (c[0] - b[0]) * r / after, b[1] + (c[1] - b[1]) * r / after];
    for (let k = 0; k <= 8; k++) {
      const t = k / 8, u = 1 - t;
      points.push([u * u * from[0] + 2 * u * t * b[0] + t * t * to[0], u * u * from[1] + 2 * u * t * b[1] + t * t * to[1]]);
    }
  }
  points.push(corners[corners.length - 1]);
  const at = [0];
  for (let i = 1; i < points.length; i++) {
    at.push(at[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  }
  return { points, at, length: at[at.length - 1] };
}

function pointAt({ points, at, length }: Route, s: number): Point {
  const d = THREE.MathUtils.clamp(s, 0, length);
  let i = 1;
  while (i < at.length - 1 && at[i] < d) i++;
  const t = (d - at[i - 1]) / (at[i] - at[i - 1] || 1);
  return [
    THREE.MathUtils.lerp(points[i - 1][0], points[i][0], t),
    THREE.MathUtils.lerp(points[i - 1][1], points[i][1], t),
  ];
}

/** Height and steepness `d` metres from where the wheels touch the runway, rounded out near it. */
function flightHeight(d: number, slope: number): { y: number; grade: number } {
  if (d <= 0) return { y: 0, grade: 0 };
  if (d < FLARE) return { y: slope * d * d / (2 * FLARE), grade: slope * d / FLARE };
  return { y: slope * (d - FLARE / 2), grade: slope };
}

/** The end of a plane's way in or out, `x` metres along its runway; `climb` is 1 going out and -1 coming in. */
function waypoint(airport: Airport, x: number, { runway, slope, dir }: Plane, climb: number): Waypoint {
  airport.group.updateWorldMatrix(true, false);
  const { y, grade } = flightHeight(FLIGHT, slope);
  return {
    at: new THREE.Vector3(x, y, runway).applyMatrix4(airport.group.matrixWorld),
    heading: new THREE.Vector3(dir, grade * climb, 0).transformDirection(airport.group.matrixWorld),
  };
}

/** Fade a plane or truck, all its materials together. */
function fade(thing: { materials: THREE.Material[]; opacity: number }, opacity: number): void {
  if (opacity === thing.opacity) return;
  thing.opacity = opacity;
  const transparent = opacity < 0.99;
  for (const material of thing.materials) {
    if (material.transparent !== transparent) {
      material.transparent = transparent;
      material.depthWrite = !transparent;
      material.needsUpdate = true;
    }
    material.opacity = opacity;
  }
}

export class AirTraffic {
  readonly group = new THREE.Group();
  /** Set while planes can fly on to other airports. */
  routes: Dispatcher | null = null;
  private airports = new Map<string, Airport>();
  private opacity = 1;
  private time = 0;
  private night = 0;
  private airship: THREE.Group | null = null;
  private airshipLoad: Promise<void> | null = null;

  /** `topNear` gives the highest thing, ground included, within a radius of a point in the town's cells. */
  constructor(private topNear: (x: number, z: number, radius: number) => number) {
    this.group.name = 'air-traffic';
  }

  /** Fly from these airports. Flights under way carry on unless their airport was moved or removed. */
  sync(sites: readonly AirportSite[]): void {
    const hasAirship = sites.length > 0 && hasExtraModel('steampunk-airship');
    if (hasAirship && !this.airship && !this.airshipLoad) {
      this.airshipLoad = loadTripoVehicle('steampunk-airship').then(() => {
        // The airport may have disappeared while the asset was loading.
        if (!this.airports.size) return;
        this.airship = createTripoVehicle('steampunk-airship');
        if (this.airship) this.group.add(this.airship);
      }).catch(error => console.warn('Could not load steampunk airship', error))
        .finally(() => { this.airshipLoad = null; });
    }
    if (!hasAirship && this.airship) {
      this.group.remove(this.airship);
      this.airship = null;
    }
    const current = new Set(sites.map(site => site.id));
    for (const [id, airport] of this.airports) if (!current.has(id)) this.remove(id, airport);
    for (const { id, model, level } of sites) {
      let airport = this.airports.get(id);
      if (airport && airport.model !== model) {
        // An upgrade builds a new model on the same spot.
        if (airport.model.position.equals(model.position) && airport.model.quaternion.equals(model.quaternion)) {
          airport.model = model;
        } else {
          this.remove(id, airport);
          airport = undefined;
        }
      }
      airport ??= this.open(id, model, level);
      if (!airport) continue;
      airport.level = level;
      // An upgrade opened more gates: their planes fly in.
      if (airport.planes.length < standCount(level)) this.addPlanes(airport, true);
      showParkedAircraft(model, false);
    }
  }

  /** Fades the planes with the town's buildings when a utility layer is open. */
  setOpacity(opacity: number): void {
    this.opacity = opacity;
  }

  /** 0 by day, 1 by night: cabins light up and the planes' lamps show from further off. */
  setNight(amount: number): void {
    this.night = amount;
    setAirportNight(amount);
  }

  update(deltaTime: number): void {
    const dt = Math.min(deltaTime, 0.1);
    this.time += dt;
    if (this.airship) {
      const airport = this.airports.values().next().value;
      this.airship.visible = !!airport && this.opacity > .5;
      if (airport) {
        const centre = airport.model.position;
        const angle = this.time * .025;
        const x = centre.x + Math.cos(angle) * 9;
        const z = centre.z + Math.sin(angle) * 9;
        this.airship.position.set(x, this.topNear(x, z, 2) + 4 + Math.sin(this.time * .3) * .08, z);
        this.airship.rotation.y = -angle - Math.PI / 2;
      }
    }
    const linked = !!this.routes?.linked();
    for (const airport of this.airports.values()) {
      if (linked && !airport.linked) {
        for (const plane of airport.planes) if (plane.phase === 'away') plane.wait += ROUTE_WAIT;
      }
      airport.linked = linked;
      for (const plane of airport.planes) {
        this.advance(airport, plane, dt);
        this.serve(plane, dt);
        this.draw(airport, plane);
      }
    }
  }

  private open(id: string, model: THREE.Group, level: number): Airport | undefined {
    // The airport's own model has not loaded yet.
    if (!hasAirport()) return undefined;
    const group = new THREE.Group();
    group.position.copy(model.position);
    group.position.y += AIRPORT_LIFT * CELL_SIZE;
    group.quaternion.copy(model.quaternion);
    group.scale.setScalar(METRES_TO_TILES * CELL_SIZE);
    group.updateMatrix();
    const airport: Airport = { group, model, planes: [], level, moving: null, holding: null, closed: false, linked: false };
    this.airports.set(id, airport);
    this.group.add(group);
    this.addPlanes(airport, false);
    return airport;
  }

  /** Bring an airport's fleet up to its level: standing at the gates, or, when it has just been upgraded, on their way. */
  private addPlanes(airport: Airport, arriving: boolean): void {
    const { group, planes } = airport;
    createAircraft(airport.level).forEach(({ model: aircraft, kind, livery, gate }, i) => {
      if (i < planes.length) return;
      aircraft.name = 'plane';
      aircraft.rotation.order = 'YXZ';
      const gear = aircraft.getObjectByName('gear')!;
      const materials = new Set<THREE.Material>();
      aircraft.traverse(child => { if (child instanceof THREE.Mesh) materials.add(child.material as THREE.Material); });
      const lamps = LIGHTS[kind];
      const lights = lamps.map(({ at, color }) => {
        const light = new THREE.Mesh(lamp, new THREE.MeshBasicMaterial({ color }));
        light.position.set(...at);
        materials.add(light.material);
        return light;
      });
      aircraft.add(...lights);
      const shadow = createContactShadow() as Plane['shadow'];
      shadow.scale.set(WINGSPAN / 0.72, 1, 16 / 0.4);
      group.add(aircraft, shadow);
      const truck = this.createTruck(group, gate);
      // One plane starts on its way in, so a new airport has traffic at once.
      const away = arriving || i === 1;
      const plane: Plane = {
        kind, livery,
        craft: { model: aircraft, lights, lamps, gear, materials: [...materials], opacity: 1 }, shadow, truck, gate, route: null, s: 0, v: 0, slope: MIN_SLOPE, runway: RUNWAY_Z, dir: 1,
        phase: away ? 'away' : 'parked', wait: away ? 1 : 6 + i * 8,
        patience: PATIENCE, trip: null, expected: false, routed: false,
      };
      planes.push(plane);
      this.draw(airport, plane);
    });
  }

  private remove(id: string, airport: Airport): void {
    showParkedAircraft(airport.model, true);
    this.group.remove(airport.group);
    airport.closed = true;
    for (const { shadow, craft, truck } of airport.planes) {
      craft.model.removeFromParent();
      truck?.shadow.geometry.dispose();
      truck?.shadow.material.dispose();
      for (const material of truck?.materials ?? []) material.dispose();
      shadow.geometry.dispose();
      shadow.material.dispose();
      for (const material of craft.materials) material.dispose();
    }
    this.airports.delete(id);
  }

  private createTruck(group: THREE.Group, gate: Plane['gate']): Truck | null {
    const model = createTruck();
    if (!model) return null;
    model.name = 'truck';
    const shadow = createContactShadow() as Plane['shadow'];
    shadow.scale.set(6 / 0.72, 1, 2.6 / 0.4);
    shadow.rotation.y = Math.PI / 2;
    // Cab towards the terminal. The hall stands nearer to the middle gate than the wings do to the others.
    model.rotation.y = Math.PI / 2;
    const home = Math.max(TRUCK_HOME, gate.x === 0 ? -10.2 : TRUCK_HOME);
    const run = gate.z + TRUCK_AT_DOOR - home;
    model.position.set(gate.x + TRUCK_SIDE, TRUCK_Y, home);
    shadow.position.set(gate.x + TRUCK_SIDE, 0.3, home);
    const materials = (model.children as THREE.Mesh[]).map(mesh => mesh.material as THREE.Material);
    group.add(model, shadow);
    return { model, shadow, materials, opacity: 1, out: 0, run };
  }

  /** Send the truck out to a plane that is staying a while, and home before it leaves. */
  private serve({ truck, phase, wait, gate, claimed }: Plane, dt: number): void {
    if (!truck) return;
    const trip = truck.run / TRUCK_SPEED;
    const called = !claimed && phase === 'parked' && wait > trip + 1;
    truck.out = THREE.MathUtils.clamp(truck.out + (called ? dt : -dt) / trip, 0, 1);
    const z = gate.z + TRUCK_AT_DOOR - truck.run * (1 - THREE.MathUtils.smootherstep(truck.out, 0, 1));
    truck.model.position.z = truck.shadow.position.z = z;
    truck.shadow.material.opacity = 0.45 * this.opacity;
    fade(truck, this.opacity);
  }

  private advance(airport: Airport, plane: Plane, dt: number): void {
    if (plane.claimed || plane.phase === 'cruise' || (plane.expected && plane.phase === 'away')) return;
    if (plane.wait > 0) {
      plane.wait -= dt;
      return;
    }
    const { gate } = plane;
    if (plane.phase === 'parked' || plane.phase === 'away') {
      if (airport.holding) return;
      if (airport.moving && !(plane.phase === 'away' && this.canFollow(airport, airport.moving))) return;
      if (plane.phase === 'parked') {
        plane.trip = this.routes?.book({ traffic: this, airport, plane }) ?? null;
        if (!plane.trip && airport.linked && plane.patience > 0) {
          plane.patience -= LOOK_AGAIN;
          plane.wait = LOOK_AGAIN;
          return;
        }
        airport.moving = plane;
        const ways = this.chooseWay(airport, plane, TAKEOFF_Z);
        plane.s = plane.v = 0;
        plane.phase = 'pushback';
        plane.slope = ways.out;
        // Tail first, swinging round to face the taxiway it leaves by.
        plane.route = makeRoute([[gate.x, gate.z], [gate.x, TAXIWAY_Z], [gate.x + 8 * plane.dir, TAXIWAY_Z]]);
      } else {
        airport.moving = plane;
        plane.slope = this.chooseWay(airport, plane, LANDING_Z).in;
        this.approach(plane);
      }
      return;
    }

    const route = plane.route!;
    const left = route.length - plane.s;
    const stopping = Math.sqrt(2 * STOPPING * left) + 0.3;
    if (plane.phase === 'takeoff') {
      const roll = LINK_X - 8 + LIFTOFF;
      plane.v = Math.min(FLY_SPEED, plane.v + FLY_SPEED ** 2 / (2 * roll) * dt);
    } else if (plane.phase === 'landing') {
      // Brakes from the touchdown to taxiing pace at the turn off the runway.
      const roll = TOUCHDOWN + LINK_X - TURN_RADIUS;
      const toTurn = THREE.MathUtils.clamp(FLIGHT + roll - plane.s, 0, roll);
      plane.v = Math.min(stopping, Math.sqrt(TAXI_SPEED ** 2 + (FLY_SPEED ** 2 - TAXI_SPEED ** 2) * toTurn / roll));
    } else {
      plane.v = Math.min(plane.phase === 'pushback' ? PUSH_SPEED : TAXI_SPEED, plane.v + 5 * dt, stopping);
    }
    plane.s = Math.min(route.length, plane.s + plane.v * dt);

    // Well clear of the runway: the next plane may move.
    if (plane.phase === 'takeoff' && airport.moving === plane && plane.s > LINK_X + 60) airport.moving = null;
    if (plane.s < route.length) return;
    const pace = 1 + airport.level * 0.4;
    const lineUp = -(LINK_X - 8) * plane.dir;
    switch (plane.phase) {
      case 'pushback':
        this.follow(plane, 'taxi', [
          [gate.x + 8 * plane.dir, TAXIWAY_Z], [-LINK_X * plane.dir, TAXIWAY_Z], [-LINK_X * plane.dir, plane.runway], [lineUp, plane.runway],
        ]);
        break;
      case 'taxi':
        this.follow(plane, 'takeoff', [[lineUp, plane.runway], [(LIFTOFF + FLIGHT) * plane.dir, plane.runway]]);
        break;
      case 'takeoff':
        plane.phase = 'away';
        plane.wait = between(AWAY_WAIT) / pace + (airport.linked ? ROUTE_WAIT : 0);
        plane.trip?.depart();
        plane.trip = null;
        break;
      case 'landing':
        plane.phase = 'parked';
        plane.routed = false;
        plane.patience = PATIENCE;
        plane.wait = between(GATE_WAIT) / pace;
        airport.moving = null;
        break;
    }
  }

  private chooseWay(airport: Airport, plane: Plane, twinRunway: number): { in: number; out: number } {
    plane.runway = airport.level < TWIN_LEVEL ? RUNWAY_Z : twinRunway;
    const ways = this.clearWays(airport, plane.runway);
    plane.dir = ways.dir;
    return ways;
  }

  private approach(plane: Plane): void {
    const { gate } = plane;
    plane.phase = 'landing';
    plane.s = 0;
    plane.v = FLY_SPEED;
    plane.route = makeRoute([
      [-(TOUCHDOWN + FLIGHT) * plane.dir, plane.runway], [LINK_X * plane.dir, plane.runway],
      [LINK_X * plane.dir, TAXIWAY_Z], [gate.x, TAXIWAY_Z], [gate.x, gate.z],
    ]);
  }

  /**
   * Airports here with a gate standing empty, or that will be long before a plane setting off now gets there; none that already expects a plane from another airport.
   */
  freeStands(): Stand[] {
    return [...this.airports.values()].flatMap(airport => {
      const plane = !airport.planes.some(p => p.expected) && airport.planes.find(p => !p.claimed && (p.phase === 'away' || p.phase === 'taxi' || p.phase === 'takeoff'));
      return plane ? [{ traffic: this, airport, plane }] : [];
    });
  }

  airportCount(): number {
    return this.airports.size;
  }

  /** Where a plane that has just taken off from this gate leaves the airport's own airspace. */
  exitPoint({ airport, plane }: Stand): Waypoint {
    return waypoint(airport, (LIFTOFF + FLIGHT) * plane.dir, plane, 1);
  }

  /** Settles which way a plane from another airport will land at this gate, and gives where its approach starts. */
  entryPoint({ airport, plane }: Stand): Waypoint {
    plane.slope = this.chooseWay(airport, plane, LANDING_Z).in;
    return waypoint(airport, -(TOUCHDOWN + FLIGHT) * plane.dir, plane, -1);
  }

  /** Lands a plane that has reached its entry point. False while the runway is in use: it must fly round and ask again. */
  land({ airport, plane }: Stand): boolean {
    if (airport.moving && !this.canFollow(airport, airport.moving)) return false;
    airport.moving = plane;
    airport.holding = null;
    plane.expected = false;
    plane.routed = true;
    airport.group.add(plane.craft.model);
    this.approach(plane);
    this.draw(airport, plane);
    return true;
  }

  /** Whether the plane that was at this gate has gone. */
  isEmpty({ plane }: Stand): boolean {
    return plane.phase === 'away';
  }

  /** The plane this gate was kept for is not coming: one from elsewhere may. */
  release({ airport, plane }: Stand): void {
    if (airport.holding === plane) airport.holding = null;
    plane.expected = false;
    if (plane.phase !== 'cruise') return;
    plane.phase = 'away';
    airport.group.add(plane.craft.model);
    plane.craft.model.visible = false;
  }

  /** Lamps, landing gear and fading of an aircraft at a height in metres above the runway. */
  dress(craft: Aircraft, height: number, lit: boolean, opacity = this.opacity): void {
    const gear = 1 - THREE.MathUtils.smoothstep(height, GEAR_DOWN, GEAR_UP);
    craft.gear.visible = gear > 0.02;
    craft.gear.scale.y = Math.max(0.02, gear);
    craft.lights.forEach((light, i) => {
      const { flash } = craft.lamps[i];
      light.visible = lit && (flash === undefined || (this.time + flash) % 1.1 < 0.16);
      light.scale.setScalar(1 + this.night);
    });
    fade(craft, opacity);
  }

  /**
   * With two runways a plane may start its approach while another is lining up on the other one: the one leaving is
   * off the ground well before the one landing has slowed down and crosses to the taxiway.
   */
  private canFollow(airport: Airport, { phase, route, s, runway }: Plane): boolean {
    if (airport.level < TWIN_LEVEL || runway !== TAKEOFF_Z) return false;
    return phase === 'takeoff' || (phase === 'taxi' && route!.length - s < 45);
  }

  private follow(plane: Plane, phase: Phase, corners: readonly Point[]): void {
    plane.phase = phase;
    plane.route = makeRoute(corners);
    plane.s = plane.v = 0;
    plane.wait = 1.2;
  }

  /** How steeply planes must come in and go out to clear the rooftops, flying whichever way along the runway needs least. */
  private clearWays(airport: Airport, runway: number): { dir: number; in: number; out: number } {
    const at = new THREE.Vector3();
    /** The slope that clears everything past the runway's end on `side`, for wheels that meet it at `wheels`. */
    const slope = (side: number, wheels: number): number => {
      let steepest = MIN_SLOPE;
      // From beyond the airport's own lot, whose model is one tall box.
      for (let x = 78; x < FLIGHT; x += 12) {
        at.set(side * x, 0, runway).applyMatrix4(airport.group.matrix);
        const top = (this.topNear(at.x / CELL_SIZE, at.z / CELL_SIZE, 1) - airport.group.position.y) / airport.group.scale.y;
        if (top > 0) steepest = Math.max(steepest, (top + CLEARANCE) / (x - wheels - FLARE / 2));
      }
      return Math.min(MAX_SLOPE, steepest);
    };
    const ways = [1, -1].map(dir => ({ dir, in: slope(-dir, TOUCHDOWN), out: slope(dir, LIFTOFF) }));
    const worst = ways.map(way => Math.max(way.in, way.out));
    return worst[1] < worst[0] ? ways[1] : ways[0];
  }

  private draw(airport: Airport, plane: Plane): void {
    const { craft, shadow, gate, phase, route } = plane;
    const { model } = craft;
    shadow.visible = false;
    if (plane.claimed) { model.visible = false; return; }
    if (phase === 'cruise') return;
    model.visible = phase !== 'away';
    if (phase === 'away') return;

    let x = gate.x, z = gate.z, y = 0, yaw = 0, pitch = 0;
    let opacity = this.opacity;
    if (phase !== 'parked' && route) {
      [x, z] = pointAt(route, plane.s);
      const behind = pointAt(route, plane.s - 1), ahead = pointAt(route, plane.s + 1);
      const sign = phase === 'pushback' ? -1 : 1;
      yaw = Math.atan2(-(ahead[0] - behind[0]) * sign, -(ahead[1] - behind[1]) * sign);
      if (phase === 'takeoff') {
        const past = x * plane.dir - LIFTOFF;
        const { y: height, grade } = flightHeight(past, plane.slope);
        y = height;
        // The nose comes up just before the wheels do.
        pitch = Math.atan(grade) + 0.12 * THREE.MathUtils.smoothstep(past, -14, 0) * (1 - grade / plane.slope);
        if (!plane.trip) opacity *= Math.min(1, (route.length - plane.s) / FADE);
      } else if (phase === 'landing') {
        const before = FLIGHT - plane.s;
        const { y: height, grade } = flightHeight(before, plane.slope);
        y = height;
        // Nose down on the glide, up in the flare, and lowered once the wheels are on.
        pitch = -0.5 * Math.atan(grade) + 0.1 * (1 - grade / plane.slope) * THREE.MathUtils.smoothstep(before, -25, 0);
        if (!plane.routed) opacity *= Math.min(1, plane.s / FADE);
      }
    }
    model.position.set(x, y, z);
    model.rotation.set(pitch, yaw, 0);
    this.dress(craft, y, phase !== 'parked', opacity);

    // Fainter the higher the plane, and only over the airport itself, which is flat.
    const strength = Math.abs(x) < 58 ? 0.45 * Math.max(0, 1 - y / 25) * opacity : 0;
    shadow.visible = strength > 0.01;
    shadow.position.set(x, 0.3, z);
    shadow.rotation.y = yaw;
    shadow.material.opacity = strength;
  }

  /** Nearest parked airport plane within `maxDist` cells of (worldX, worldZ) that the player can board. */
  nearestBoardable(worldX: number, worldZ: number, maxDist: number): BoardablePlane | null {
    let best: BoardablePlane | null = null;
    let bestDist = maxDist;
    const pos = new THREE.Vector3();
    const nose = new THREE.Vector3();
    for (const [airportId, airport] of this.airports) {
      airport.group.updateWorldMatrix(true, false);
      for (let i = 0; i < airport.planes.length; i++) {
        const plane = airport.planes[i];
        if (plane.claimed) continue;
        if (plane.phase !== 'parked' && !(plane.phase === 'pushback' && plane.v < 1)) continue;
        pos.copy(plane.craft.model.position).applyMatrix4(airport.group.matrixWorld);
        const cx = pos.x / CELL_SIZE;
        const cz = pos.z / CELL_SIZE;
        const d = Math.hypot(cx - worldX, cz - worldZ);
        if (d > bestDist) continue;
        // Hold the plane at the gate while the player walks up to board it.
        if (plane.phase === 'parked') plane.wait = Math.max(plane.wait, 6);
        // Aircraft nose points along local -Z.
        nose.set(0, 0, -1).applyQuaternion(plane.craft.model.quaternion).applyQuaternion(airport.group.quaternion);
        const yaw = Math.atan2(-nose.z, nose.x);
        bestDist = d;
        best = {
          kind: plane.kind,
          livery: plane.livery,
          x: cx,
          z: cz,
          y: pos.y / CELL_SIZE,
          yaw,
          airportId,
          standIndex: i,
        };
      }
    }
    return best;
  }

  /** Hide an airport gate's AI plane because the player just boarded it. */
  claimPlane(airportId: string, standIndex: number): boolean {
    const airport = this.airports.get(airportId);
    const plane = airport?.planes[standIndex];
    if (!plane || plane.claimed) return false;
    plane.claimed = true;
    plane.craft.model.visible = false;
    plane.shadow.visible = false;
    if (airport!.moving === plane) airport!.moving = null;
    return true;
  }

  /** Return a replacement plane to a previously claimed airport gate. */
  releasePlane(airportId: string, standIndex: number): void {
    const airport = this.airports.get(airportId);
    const plane = airport?.planes[standIndex];
    if (!plane || !plane.claimed) return;
    plane.claimed = false;
    plane.phase = 'away';
    plane.wait = 4;
    plane.route = null;
    plane.s = plane.v = 0;
  }
}
