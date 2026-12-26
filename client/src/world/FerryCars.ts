import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import type { CarManager, Rideable } from './CarManager.js';
import { FERRY_YARD } from './MaritimeLayout.js';
import { FERRY_CAR_DECK, FERRY_LANES, FERRY_RAMP_HINGE, FERRY_ROWS, ferryLocal, ferryRoadHeight } from './FerryDecks.js';
import { bodyExtents } from './VehicleExtents.js';
import { advanceVehicleWheels } from './VehicleWheels.js';

/** What the ferries ask of the town's traffic, which owns and draws every car. */
export type FerryTraffic = Pick<CarManager, 'spawnFerryCar' | 'isFerryCar' | 'setFerryDriving' | 'removeFerryCar' | 'looseCars' | 'poseStanding'>;

/** A place in the frame of a ferry, or of its berth: along it (bow, and shore, ahead), across to starboard, and a turn to the left. */
interface Spot { along: number; across: number; turn: number }
interface Frame { x: number; z: number; yaw: number }
interface Carried extends Spot { car: Rideable; /** Left aboard by the player, not one of the ferry's own. */ guest: boolean }

export interface FerryBerth extends Frame {
  id: string;
  /** Height of the quay in the world. */
  quay: number;
}
export interface FerryShip {
  id: number;
  mesh: THREE.Object3D;
  /** The berth it is moored at with its ramp down; null under way. */
  berth: string | null;
  /** Height of its base while moored. */
  base: number;
  /** Sailing, and not vanishing: it may set out with cars. */
  afloat: boolean;
  /** Its passenger is aboard: no more cars are called on. */
  hurry: boolean;
}

/** The player: on foot, or at the wheel. */
export interface FerryPerson { x: number; z: number; y: number; driving?: boolean }

const SPEED = .72;
const ACCEL = .9;
const HEADWAY = 1.05;
/** Clear distance a driver keeps from whoever is in the way, from the nose. */
const CLEARANCE = .1;
/** Seconds cars wait for the way ashore to clear before those left are carried on. */
const PATIENCE = 45;
const LANE_HALF = .2;
/** Cars draw in towards the middle of the ramp, leaving its edges to people on foot. */
const ON_RAMP = .6;
const FEWEST = 6;
/** Wheels sit this far above the surface, as in the street. */
const WHEELS = .01;

interface Path { points: Array<[number, number]>; at: number[]; length: number }
interface Drive {
  car: Rideable;
  path: Path;
  s: number;
  v: number;
  /** Order of setting off: later drivers give way to earlier ones. */
  order: number;
  kind: 'ashore' | 'aboard' | 'queue';
  /** Its place once parked; absent for a car that drives out of sight. */
  slot?: { lane: number; place: number };
  row?: { lane: number; row: number };
}
interface Yard {
  frame: Frame;
  /** Cars waiting, by lane then place in it; a place is kept for a car on its way. */
  waiting: (Rideable | 'coming' | null)[][];
  drives: Drive[];
  nextCall: number;
  nextArrival: number;
  /** The ferry being served, and how that is going. */
  visit: { ship: number; stage: 'unload' | 'load' | 'done'; wanted: number; loaded: number; idle: number } | null;
}

function path(...points: Array<[number, number]>): Path {
  const at = [0];
  for (let i = 1; i < points.length; i++) at.push(at[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  return { points, at, length: at[at.length - 1] };
}
/** An easy change of lane between two places along the ship's axis. */
function weave(a0: number, c0: number, a1: number, c1: number): Array<[number, number]> {
  return Array.from({ length: 13 }, (_, i) => {
    const t = i / 12;
    return [a0 + (a1 - a0) * t, c0 + (c1 - c0) * t * t * (3 - 2 * t)];
  });
}
/** A quarter turn between two square headings, starting along the ship if `alongFirst`. */
function corner(a0: number, c0: number, a1: number, c1: number, alongFirst: boolean): Array<[number, number]> {
  return Array.from({ length: 9 }, (_, i) => {
    const t = i / 8 * Math.PI / 2;
    const first = Math.sin(t), second = 1 - Math.cos(t);
    return alongFirst ? [a0 + (a1 - a0) * first, c0 + (c1 - c0) * second] : [a0 + (a1 - a0) * second, c0 + (c1 - c0) * first];
  });
}
function pointOn({ points, at }: Path, s: number): [number, number] {
  let i = 1;
  while (i < at.length - 1 && at[i] < s) i++;
  const t = (s - at[i - 1]) / Math.max(1e-6, at[i] - at[i - 1]);
  const [a, b] = [points[i - 1], points[i]];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

const { lanes: YARD_LANES, waits: YARD_WAITS, exitLane, hall, portalIn, portalOut } = FERRY_YARD;
const INSIDE = (hall.across0 + hall.across1) / 2;
const PORTAL_TURN = .3, LANE_TURN = .2;

/** Off the ferry, over the ramp, up the road and into the hall. */
function wayAshore(along: number, across: number): Path {
  const turnIn = portalIn - PORTAL_TURN;
  return path([along, across], ...weave(Math.max(along + .01, 1.3), across, 1.9, across * ON_RAMP), ...weave(2.1, across * ON_RAMP, turnIn, exitLane),
    ...corner(turnIn, exitLane, portalIn, exitLane + PORTAL_TURN, true).slice(1), [portalIn, INSIDE]);
}
/** From the front of a waiting lane down to the ramp, and up a deck lane to its place. */
function wayAboard(yardLane: number, deckLane: number, row: number): Path {
  const across = FERRY_LANES[deckLane];
  return path(...weave(YARD_WAITS[0], YARD_LANES[yardLane], 2.15, across * ON_RAMP), ...weave(1.9, across * ON_RAMP, 1.3, across), [FERRY_ROWS[row], across]);
}
/** Out of the hall and round to a place in a waiting lane. */
function wayToLane(lane: number, place: number): Path {
  const across = YARD_LANES[lane];
  return path([portalOut, INSIDE], ...corner(portalOut, across + LANE_TURN, portalOut - LANE_TURN, across, false), [YARD_WAITS[place], across]);
}

/**
 * The cars that cross by ferry. At each call the ones aboard drive off into the terminal's hall,
 * and the ones waiting in its lanes drive on. Cars the player leaves on the car deck cross too.
 */
export class FerryCars {
  private yards = new Map<string, Yard>();
  private aboard = new Map<number, Carried[]>();
  /** Ships still to be given the cars they arrive with. */
  private laden = new Set<number>();
  private order = 0;
  private position = new THREE.Vector3();
  private quaternion = new THREE.Quaternion();
  private turn = new THREE.Quaternion();
  private euler = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(private traffic: FerryTraffic) {}

  /** Whether cars are driving on or off this ferry, or are still to. */
  busy(ship: number): boolean {
    for (const yard of this.yards.values()) {
      if (yard.visit?.ship === ship) return yard.visit.stage !== 'done' || yard.drives.some(drive => drive.kind !== 'queue');
    }
    return false;
  }

  /** Whether a car of the player's is aboard. */
  hasGuest(ship: number): boolean {
    return !!this.aboard.get(ship)?.some(carried => carried.guest);
  }

  /** The ferry is casting off: whatever stands on the car deck goes with it. */
  castOff(ship: number, frame: Frame): void {
    const carried = this.aboardOf(ship);
    for (const car of this.traffic.looseCars()) {
      const [along, across] = ferryLocal(car.x, car.z, frame);
      if (Math.abs(along) > FERRY_RAMP_HINGE || Math.abs(across) > .55) continue;
      carried.push({ car, along, across, turn: car.yaw - frame.yaw, guest: true });
    }
    for (const yard of this.yards.values()) if (yard.visit?.ship === ship) yard.visit = null;
  }

  /** The ferry sails off the other way: its bow is now its stern. */
  turnAbout(ship: number): void {
    for (const carried of this.aboardOf(ship)) {
      carried.along *= -1;
      carried.across *= -1;
      carried.turn += Math.PI;
    }
  }

  update(dt: number, berths: readonly FerryBerth[], ships: readonly FerryShip[], people: readonly FerryPerson[]): void {
    const loose = this.traffic.looseCars();
    for (const [id, yard] of this.yards) {
      if (berths.some(b => b.id === id && b.x === yard.frame.x && b.z === yard.frame.z && b.yaw === yard.frame.yaw)) continue;
      for (const car of [...yard.waiting.flat(), ...yard.drives.map(drive => drive.car)]) if (car && car !== 'coming') this.remove(car);
      this.yards.delete(id);
    }
    for (const [id, carried] of this.aboard) {
      if (ships.some(ship => ship.id === id && ship.afloat)) continue;
      for (const { car, guest } of carried) if (!guest) this.remove(car);
      this.aboard.delete(id);
      this.laden.delete(id);
    }

    for (const ship of ships) {
      if (!ship.afloat) continue;
      if (!this.aboard.has(ship.id)) {
        this.aboard.set(ship.id, []);
        if (!ship.berth) this.laden.add(ship.id);
      }
      if (this.laden.has(ship.id)) this.lade(ship);
      const carried = this.aboardOf(ship.id).filter(({ car, guest }) => guest ? loose.includes(car) : this.traffic.isFerryCar(car));
      // Once moored, a guest is simply a car standing there, which the player may take.
      this.aboard.set(ship.id, ship.berth ? carried.filter(c => !c.guest) : carried);
      for (const c of carried) this.poseAboard(c, ship.mesh);
    }

    for (const berth of berths) {
      const ship = ships.find(s => s.berth === berth.id && s.afloat);
      this.serve(this.yardOf(berth), berth, ship, dt, loose, people);
    }
  }

  clear(): void {
    for (const yard of this.yards.values()) {
      for (const car of [...yard.waiting.flat(), ...yard.drives.map(drive => drive.car)]) if (car && car !== 'coming') this.remove(car);
    }
    for (const carried of this.aboard.values()) for (const { car, guest } of carried) if (!guest) this.remove(car);
    this.yards.clear();
    this.aboard.clear();
    this.laden.clear();
  }

  private remove(car: Rideable): void {
    if (this.traffic.isFerryCar(car)) this.traffic.removeFerryCar(car);
  }

  private aboardOf(ship: number): Carried[] {
    let carried = this.aboard.get(ship);
    if (!carried) this.aboard.set(ship, carried = []);
    return carried;
  }

  private yardOf(berth: FerryBerth): Yard {
    let yard = this.yards.get(berth.id);
    if (!yard) {
      yard = {
        frame: { x: berth.x, z: berth.z, yaw: berth.yaw }, waiting: YARD_LANES.map(() => YARD_WAITS.map(() => null)), drives: [],
        nextCall: 0, nextArrival: 0, visit: null,
      };
      this.yards.set(berth.id, yard);
    }
    return yard;
  }

  /** A ferry comes in from elsewhere with cars aboard, once their models have loaded. */
  private lade(ship: FerryShip): void {
    if (ship.berth) {
      this.laden.delete(ship.id);
      return;
    }
    const carried = this.aboardOf(ship.id);
    const count = FEWEST + ship.id % 6;
    for (let i = carried.length; i < count; i++) {
      const car = this.traffic.spawnFerryCar(Math.random());
      if (!car) return;
      carried.push({ car, along: FERRY_ROWS[FERRY_ROWS.length - 1 - Math.floor(i / 3)], across: FERRY_LANES[i % 3], turn: 0, guest: false });
    }
    this.laden.delete(ship.id);
  }

  private serve(yard: Yard, berth: FerryBerth, ship: FerryShip | undefined, dt: number, loose: readonly Rideable[], people: readonly FerryPerson[]): void {
    const { frame } = yard;
    yard.drives = yard.drives.filter(drive => this.traffic.isFerryCar(drive.car) || (this.forget(yard, drive), false));
    for (const lane of yard.waiting) lane.forEach((car, i) => {
      if (car && car !== 'coming' && !this.traffic.isFerryCar(car)) lane[i] = null;
    });
    if (!ship) yard.visit = null;
    else if (yard.visit?.ship !== ship.id) yard.visit = { ship: ship.id, stage: 'unload', wanted: FEWEST + Math.floor(Math.random() * 5), loaded: 0, idle: 0 };

    // Cars left standing here by the player rest on what is under them, not on the sea bed.
    const base = ship?.base ?? berth.quay - .05;
    const quay = berth.quay - base;
    const standing: Spot[] = [];
    for (const car of loose) {
      const [along, across] = ferryLocal(car.x, car.z, frame);
      if (along < (ship ? -FERRY_RAMP_HINGE : 2.14) || along > 4.14 || Math.abs(across) > (along < 2.14 ? .55 : 1.47)) continue;
      const spot = { along, across, turn: car.yaw - frame.yaw };
      standing.push(spot);
      this.pose(car, frame, spot, base, quay);
    }
    const inWay = [...standing.map(s => [s.along, s.across]), ...people
      .filter(p => p.y < base + FERRY_CAR_DECK + .2 && p.y > base - .1).map(p => ferryLocal(p.x, p.z, frame))] as Array<[number, number]>;

    yard.nextCall -= dt;
    yard.nextArrival -= dt;
    this.fillLanes(yard);
    // Nobody is sent on against the player driving on or off.
    const driven = people.some(p => {
      if (!p.driving) return false;
      const [along, across] = ferryLocal(p.x, p.z, frame);
      return Math.abs(across) < .55 && along > -FERRY_RAMP_HINGE && along < 2.6;
    });
    if (ship) this.workShip(yard, ship, dt, standing, driven);

    for (const drive of [...yard.drives]) this.drive(yard, drive, dt, inWay, base, quay, ship);
    yard.waiting.forEach((lane, l) => lane.forEach((car, place) => {
      if (car && car !== 'coming') this.pose(car, frame, { along: YARD_WAITS[place], across: YARD_LANES[l], turn: Math.PI }, base, quay);
    }));
  }

  /** Forgets a car on its way that the player has taken, and the place kept for it. */
  private forget(yard: Yard, drive: Drive): void {
    if (drive.slot && yard.waiting[drive.slot.lane][drive.slot.place] === 'coming') yard.waiting[drive.slot.lane][drive.slot.place] = null;
  }

  private start(yard: Yard, drive: Omit<Drive, 's' | 'v' | 'order'>): void {
    this.traffic.setFerryDriving(drive.car, true);
    if (drive.slot) yard.waiting[drive.slot.lane][drive.slot.place] = 'coming';
    yard.drives.push({ ...drive, s: 0, v: 0, order: this.order++ });
  }

  /** Moves cars up in the waiting lanes, and has more come out of the hall. */
  private fillLanes(yard: Yard): void {
    yard.waiting.forEach((lane, l) => {
      const second = lane[1];
      if (lane[0] || !second || second === 'coming') return;
      lane[1] = null;
      this.start(yard, { car: second, kind: 'queue', slot: { lane: l, place: 0 }, path: path([YARD_WAITS[1], YARD_LANES[l]], [YARD_WAITS[0], YARD_LANES[l]]) });
    });
    if (yard.nextArrival > 0) return;
    // The furthest lane first, so that nobody waiting stands in the way.
    for (let l = yard.waiting.length - 1; l >= 0; l--) {
      const place = yard.waiting[l].findIndex((car, i) => !car && yard.waiting[l].slice(i).every(c => !c));
      if (place < 0) continue;
      const car = this.traffic.spawnFerryCar(Math.random());
      yard.nextArrival = car ? 1.6 : 1;
      if (car) this.start(yard, { car, kind: 'queue', slot: { lane: l, place }, path: wayToLane(l, place) });
      return;
    }
  }

  private workShip(yard: Yard, ship: FerryShip, dt: number, standing: readonly Spot[], driven: boolean): void {
    const visit = yard.visit!;
    const carried = this.aboardOf(ship.id);
    if (visit.stage === 'unload') {
      // Those that came in facing the bow; any others were driven on during this call.
      const leaving = carried.filter(c => Math.cos(c.turn) > 0).sort((a, b) => b.along - a.along);
      const next = leaving.find(c => ![...standing, ...carried].some(o => o !== c && o.along > c.along && Math.abs(o.across - c.across) < LANE_HALF));
      visit.idle = next ? 0 : visit.idle + dt;
      if (next && yard.nextCall <= 0) {
        carried.splice(carried.indexOf(next), 1);
        this.start(yard, { car: next.car, kind: 'ashore', path: wayAshore(next.along, next.across) });
        yard.nextCall = HEADWAY;
      }
      const clear = !yard.drives.some(d => d.kind === 'ashore' && pointOn(d.path, d.s)[0] < 2.7);
      if ((!leaving.length || visit.idle > PATIENCE) && clear) visit.stage = 'load';
      return;
    }
    if (visit.stage !== 'load') return;
    if (ship.hurry || visit.loaded >= visit.wanted) {
      visit.stage = 'done';
      return;
    }
    visit.idle += dt;
    if (visit.idle > PATIENCE) visit.stage = 'done';
    if (yard.nextCall > 0 || driven) return;
    // A car of the player's that came in on this ferry keeps its lane clear to drive off.
    const kept = standing.filter(s => s.along < FERRY_RAMP_HINGE && Math.cos(s.turn) > 0);
    const taken = [...standing, ...carried, ...yard.drives.flatMap(d => d.row ? [{ along: FERRY_ROWS[d.row.row], across: FERRY_LANES[d.row.lane] }] : [])];
    // Furthest from the ramp first, in a lane with nobody in the way to it.
    let row = -1, lane = -1;
    search: for (let r = 0; r < FERRY_ROWS.length; r++) for (let l = 0; l < FERRY_LANES.length; l++) {
      if (kept.some(s => Math.abs(s.across - FERRY_LANES[l]) < LANE_HALF)
        || taken.some(t => Math.abs(t.across - FERRY_LANES[l]) < LANE_HALF && t.along > FERRY_ROWS[r] - .45)) continue;
      row = r;
      lane = l;
      break search;
    }
    if (row < 0) {
      visit.stage = 'done';
      return;
    }
    const from = yard.waiting.findIndex(l => l[0] && l[0] !== 'coming');
    if (from < 0) return;
    const car = yard.waiting[from][0] as Rideable;
    yard.waiting[from][0] = null;
    this.start(yard, { car, kind: 'aboard', row: { lane, row }, path: wayAboard(from, lane, row) });
    yard.nextCall = HEADWAY;
    visit.loaded++;
    visit.idle = 0;
  }

  private drive(yard: Yard, drive: Drive, dt: number, inWay: ReadonlyArray<[number, number]>, base: number, quay: number, ship: FerryShip | undefined): void {
    const { path: way, car } = drive;
    const { halfLength } = bodyExtents(car.mesh);
    const at = pointOn(way, drive.s);
    // Look ahead along the way for anyone in it: people, standing cars, and drivers who set off before.
    let room = Infinity;
    for (const ahead of [.04, .12, .22, .34, .48]) {
      const [a, c] = pointOn(way, Math.min(way.length, drive.s + halfLength + ahead));
      const met = inWay.some(([x, z]) => Math.hypot(x - a, z - c) < .15 && Math.hypot(x - at[0], z - at[1]) > .05)
        || yard.drives.some(other => {
          if (other.order >= drive.order) return false;
          const [x, z] = pointOn(other.path, other.s);
          return Math.hypot(x - a, z - c) < .23;
        });
      if (met) {
        room = Math.max(0, ahead - CLEARANCE);
        break;
      }
    }
    const rest = way.length - drive.s;
    const wanted = Math.min(SPEED, Math.sqrt(2 * ACCEL * Math.min(room, drive.kind === 'ashore' ? Infinity : rest)) + (room > .02 ? .03 : 0));
    drive.v = wanted > drive.v ? Math.min(wanted, drive.v + ACCEL * dt) : wanted;
    const step = Math.min(rest, drive.v * dt);
    drive.s += step;

    // Front and back axles follow the way, so the car turns as one does.
    const reach = halfLength * .6;
    const front = pointOn(way, Math.min(way.length, drive.s + reach)), rear = pointOn(way, Math.max(0, drive.s - reach));
    const [along, across] = pointOn(way, drive.s);
    const turn = -Math.atan2(front[1] - rear[1], front[0] - rear[0]);
    advanceVehicleWheels(car.mesh, step * CELL_SIZE, 0, dt);
    this.pose(car, yard.frame, { along, across, turn }, base, quay);
    if (drive.s < way.length - 1e-4) return;

    yard.drives.splice(yard.drives.indexOf(drive), 1);
    this.traffic.setFerryDriving(car, false);
    if (drive.slot) yard.waiting[drive.slot.lane][drive.slot.place] = car;
    else if (drive.row && ship) this.aboardOf(ship.id).push({ car, along, across, turn: Math.PI, guest: false });
    else this.traffic.removeFerryCar(car);
  }

  /** Stands a car on the car deck, the ramp or the quay, tilted to it. */
  private pose(car: Rideable, frame: Frame, { along, across, turn }: Spot, base: number, quay: number): void {
    const fx = Math.cos(frame.yaw), fz = -Math.sin(frame.yaw);
    const x = frame.x + fx * along - fz * across, z = frame.z + fz * along + fx * across;
    const yaw = frame.yaw + turn;
    const reach = .13 * Math.cos(turn);
    const ahead = ferryRoadHeight(along + reach, quay), behind = ferryRoadHeight(along - reach, quay);
    this.position.set(x, base + (ahead + behind) / 2 + WHEELS, z).multiplyScalar(CELL_SIZE);
    this.quaternion.setFromEuler(this.euler.set(0, yaw, Math.atan2(ahead - behind, .26)));
    this.traffic.poseStanding(car, x, z, yaw, this.position, this.quaternion);
  }

  /** Carries a car along with the deck as the ferry pitches and rolls. */
  private poseAboard({ car, along, across, turn }: Carried, mesh: THREE.Object3D): void {
    this.position.set(along, FERRY_CAR_DECK + WHEELS, across).multiplyScalar(CELL_SIZE).applyQuaternion(mesh.quaternion).add(mesh.position);
    this.quaternion.copy(mesh.quaternion).multiply(this.turn.setFromEuler(this.euler.set(0, turn, 0)));
    this.traffic.poseStanding(car, this.position.x / CELL_SIZE, this.position.z / CELL_SIZE, mesh.rotation.y + turn, this.position, this.quaternion);
  }
}
