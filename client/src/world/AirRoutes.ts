import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { METRES_TO_TILES } from './Airport.js';
import { FLY_SPEED, type AirTraffic, type Aircraft, type Dispatcher, type Stand, type Trip, type Waypoint } from './AirTraffic.js';

/**
 * Planes on their way between the airports on screen, in one town or several.
 * AirTraffic flies them out and in around each airport; in between, the same
 * aircraft is drawn here, turning from where it left one to where it lines up
 * for the other.
 */

const METRE = METRES_TO_TILES * CELL_SIZE;
/** Cells from the middle of the circles a plane turns along on its way. */
const TURN_RADIUS = 10;
/** Cells kept clear above whatever lies under the way. */
const CLEARANCE = 4;
/** Most cells a plane climbs to get over something. */
const MAX_LIFT = 40;
/** How much faster than at the runway planes fly half way. */
const CRUISE_BOOST = 0.6;
/** Seconds before its approach from which a plane has the runway kept free for it. */
const CLAIM = 12;
/** Cells from the middle of the circle a plane flies while the runway is busy. */
const HOLDING_RADIUS = 9;
const MAX_BANK = 0.5;
const UP = new THREE.Vector3(0, 1, 0);

/** The way between two airports: a point for each share, 0 to 1, of its length in world units. */
interface Path {
  length: number;
  pointAt(u: number, target: THREE.Vector3): THREE.Vector3;
}

interface Flight extends Trip {
  from: Stand;
  to: Stand;
  path: Path | null;
  entry: Waypoint | null;
  circling: boolean;
  /** Share of the path flown. */
  u: number;
}

export class AirRoutes implements Dispatcher {
  readonly group = new THREE.Group();
  private towns: readonly AirTraffic[] = [];
  private flights: Flight[] = [];

  /** `topAt` gives the highest thing, ground included, near a point in world cells. */
  constructor(private topAt: (x: number, z: number) => number) {
    this.group.name = 'air-routes';
    this.group.scale.setScalar(METRE);
  }

  /** Call once per frame after the towns have moved their planes, with the towns that are drawn. */
  update(deltaTime: number, towns: readonly AirTraffic[]): void {
    for (const town of this.towns) if (!towns.includes(town)) town.routes = null;
    this.towns = towns;
    for (const town of towns) town.routes = this;
    this.drop(({ from, to, path }) => to.airport.closed || !towns.includes(to.traffic)
      || (!path && (from.airport.closed || !towns.includes(from.traffic))));
    const dt = Math.min(deltaTime, 0.1);
    for (const flight of [...this.flights]) if (flight.path) this.advance(flight, dt);
  }

  /** Forget every flight, as when the towns move about on screen. */
  reset(): void {
    this.drop(() => true);
  }

  linked(): boolean {
    return this.towns.reduce((sum, town) => sum + town.airportCount(), 0) > 1;
  }

  book(from: Stand): Trip | null {
    const free = this.towns.flatMap(town => town.freeStands()).filter(stand => stand.airport !== from.airport);
    const away = free.filter(stand => stand.traffic !== from.traffic);
    const choice = away.length ? away : free;
    if (!choice.length) return null;
    const to = choice[Math.floor(Math.random() * choice.length)];
    to.plane.expected = true;
    const flight: Flight = {
      from, to, path: null, entry: null, circling: false, u: 0,
      depart: () => this.depart(flight),
    };
    this.flights.push(flight);
    return flight;
  }

  /** The plane changes gates: it now belongs to the one it flies to, and leaves that one's unused aircraft behind. */
  private depart(flight: Flight): void {
    const { from, to } = flight;
    if (!to.traffic.isEmpty(to)) {
      this.drop(f => f === flight);
      return;
    }
    const exit = from.traffic.exitPoint(from), entry = to.traffic.entryPoint(to);
    const craft = from.plane.craft;
    from.plane.craft = to.plane.craft;
    to.plane.craft = craft;
    from.airport.group.add(from.plane.craft.model);
    from.plane.craft.model.visible = false;
    to.plane.phase = 'cruise';
    this.group.add(craft.model);
    flight.entry = entry;
    flight.path = this.between(exit, entry);
    this.draw(flight, craft);
  }

  private advance(flight: Flight, dt: number): void {
    const { to, path } = flight;
    const metres = path!.length / METRE;
    const speed = FLY_SPEED * (flight.circling ? 1 : 1 + CRUISE_BOOST * Math.sin(Math.PI * flight.u));
    flight.u = Math.min(1, flight.u + speed * dt / metres);
    if ((1 - flight.u) * metres < CLAIM * FLY_SPEED) to.airport.holding ??= to.plane;
    if (flight.u === 1) {
      if (to.traffic.land(to)) {
        this.flights.splice(this.flights.indexOf(flight), 1);
        return;
      }
      flight.path = this.clear(circle(flight.entry!));
      flight.circling = true;
      flight.u = 0;
    }
    this.draw(flight, to.plane.craft);
  }

  private draw({ path, to, u }: Flight, craft: Aircraft): void {
    const { length, pointAt } = path!;
    const { model } = craft;
    const step = Math.min(0.01, 0.5 / length);
    const here = pointAt(u, new THREE.Vector3());
    const heading = (at: number): THREE.Vector3 => {
      const a = THREE.MathUtils.clamp(at - step, 0, 1 - 2 * step);
      return pointAt(a + 2 * step, new THREE.Vector3()).sub(pointAt(a, new THREE.Vector3())).normalize();
    };
    const ahead = heading(u);
    const before = heading(u - 4 * step), after = heading(u + 4 * step);
    const turn = Math.atan2(before.z * after.x - before.x * after.z, before.x * after.x + before.z * after.z);
    // Wings level at either end, where the airports take over.
    const along = Math.min(u, 1 - u) * length;
    const bank = THREE.MathUtils.clamp(turn * 1.6, -MAX_BANK, MAX_BANK) * THREE.MathUtils.smoothstep(along, 0, 6);
    const pitch = Math.asin(THREE.MathUtils.clamp(ahead.y, -1, 1));
    model.visible = true;
    model.position.copy(here).divideScalar(METRE);
    // Coming down, the nose points less steeply than the plane sinks, as it does on the approach.
    model.rotation.set(pitch > 0 ? pitch : pitch / 2, Math.atan2(-ahead.x, -ahead.z), bank);
    to.traffic.dress(craft, Infinity, true);
  }

  /** The way from one airport's airspace into another's, high enough for whatever lies under it. */
  private between(exit: Waypoint, entry: Waypoint): Path {
    const way = turnStraightTurn(exit, entry, TURN_RADIUS * CELL_SIZE);
    const { length } = way;
    const steepness = ({ x, y, z }: THREE.Vector3): number => y / Math.hypot(x, z);
    const up = steepness(exit.heading) * length, down = steepness(entry.heading) * length;
    /** Leaves and arrives as steeply as the airports' own ways out and in. */
    const height = (u: number): number => {
      const v = 1 - u;
      return exit.at.y * v * v * (1 + 2 * u) + up * u * v * v + entry.at.y * u * u * (3 - 2 * u) - down * u * u * v;
    };
    return this.clear({ length, pointAt: (u, target) => way.pointAt(u, target).setY(height(u)) });
  }

  /** The same way, raised between its ends to clear whatever lies under it. */
  private clear({ length, pointAt }: Path): Path {
    const bump = (u: number): number => 16 * u * u * (1 - u) * (1 - u);
    let lift = 0;
    const at = new THREE.Vector3();
    for (let u = 0.1; u < 0.905; u += 0.01) {
      pointAt(u, at);
      const top = (this.topAt(at.x / CELL_SIZE, at.z / CELL_SIZE) + CLEARANCE * Math.min(1, bump(u) * 2)) * CELL_SIZE;
      lift = Math.max(lift, (top - at.y) / bump(u));
    }
    lift = Math.min(lift, MAX_LIFT * CELL_SIZE);
    return {
      length,
      pointAt: (u, target) => {
        pointAt(u, target);
        target.y += lift * bump(u);
        return target;
      },
    };
  }

  private drop(unwanted: (flight: Flight) => boolean): void {
    this.flights = this.flights.filter(flight => {
      if (!unwanted(flight)) return true;
      flight.to.traffic.release(flight.to);
      if (!flight.path) flight.from.plane.trip = null;
      return false;
    });
  }
}

/**
 * The shortest way that turns one way or the other, flies straight on and turns again to line up, at no height in
 * particular.
 */
function turnStraightTurn(exit: Waypoint, entry: Waypoint, radius: number): Path {
  const round = (angle: number): number => {
    const turn = THREE.MathUtils.euclideanModulo(angle, 2 * Math.PI);
    return turn > 2 * Math.PI - 1e-6 ? 0 : turn;
  };
  const start = Math.atan2(exit.heading.z, exit.heading.x), end = Math.atan2(entry.heading.z, entry.heading.x);
  let best: Path | null = null;
  for (const a of [1, -1]) for (const b of [1, -1]) {
    // The middles of the two turns, and the direction of the straight that just touches both.
    const x0 = exit.at.x - a * radius * Math.sin(start), z0 = exit.at.z + a * radius * Math.cos(start);
    const x1 = entry.at.x - b * radius * Math.sin(end), z1 = entry.at.z + b * radius * Math.cos(end);
    const apart = Math.hypot(x1 - x0, z1 - z0), across = (b - a) * radius;
    if (apart < Math.abs(across)) continue;
    const straight = Math.sqrt(apart * apart - across * across);
    const course = Math.atan2(z1 - z0, x1 - x0) - Math.atan2(across, straight);
    const first = round(a * (course - start)) * radius, last = round(b * (end - course)) * radius;
    const length = first + straight + last;
    if (best && best.length <= length) continue;
    const onTurn = (x: number, z: number, way: number, angle: number, target: THREE.Vector3): THREE.Vector3 =>
      target.set(x + way * radius * Math.sin(angle), 0, z - way * radius * Math.cos(angle));
    best = {
      length,
      pointAt: (u, target) => {
        const s = u * length;
        if (s < first) return onTurn(x0, z0, a, start + a * s / radius, target);
        if (s > first + straight) return onTurn(x1, z1, b, course + b * (s - first - straight) / radius, target);
        onTurn(x0, z0, a, course, target);
        target.x += Math.cos(course) * (s - first);
        target.z += Math.sin(course) * (s - first);
        return target;
      },
    };
  }
  return best!;
}

/** Once round, level, from a point and back to it. */
function circle({ at, heading }: Waypoint): Path {
  const radius = HOLDING_RADIUS * CELL_SIZE;
  const out = new THREE.Vector3(heading.x, 0, heading.z).normalize().cross(UP).negate();
  const middle = at.clone().addScaledVector(out, radius);
  return {
    length: 2 * Math.PI * radius,
    pointAt: (u, target) => target.copy(out).multiplyScalar(-radius).applyAxisAngle(UP, 2 * Math.PI * u).add(middle),
  };
}
