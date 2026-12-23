/**
 * One description of a building, driving both its exterior massing and its
 * walkable floors. Shapes are unions of axis-aligned rectangles.
 *
 * Coordinates are in city cells, relative to the centre of the lot, with the
 * street on +z (the side a garage bay or main door faces).
 */

export interface PlanRect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/** A block of the exterior. */
export interface PlanWing extends PlanRect {
  id: string;
  /** Wall height as a multiple of the building's base height. */
  height: number;
  style: 'tower' | 'shop' | 'works';
  /** Replaces the building's wall colour. */
  wall?: number;
  /** Shifts the facade's window pattern so neighbouring wings differ. */
  seedOffset?: number;
  /** Leaves the roof free of plant, under a dome or spire. */
  bareRoof?: boolean;
}

/**
 * Exterior ornament without windows: columns, steps, domes, clock faces.
 * Centred on `x, z`; its foot is `y` cells above the plot.
 */
export interface PlanDetail {
  x: number;
  z: number;
  w: number;
  d: number;
  y: number;
  h: number;
  color: number;
  /** A box unless said otherwise. */
  shape?: 'drum' | 'cone';
}

export type RoomKind =
  | 'vehicle-bay' | 'gear' | 'mess' | 'office' | 'lobby' | 'workshop'
  | 'dorm' | 'washroom' | 'dayroom' | 'tower' | 'briefing' | 'control'
  | 'library' | 'lecture' | 'courtroom' | 'chamber' | 'gallery' | 'auditorium' | 'stage'
  | 'exam' | 'ward' | 'emergency' | 'theatre' | 'pharmacy' | 'lab'
  | 'interview' | 'evidence' | 'corridor' | 'cellblock' | 'cell' | 'yard' | 'gym' | 'classroom' | 'shop';

export interface PlanRoom extends PlanRect {
  kind: RoomKind;
  name: string;
}

/** An opening centred on a point of a room's wall. */
export interface PlanDoor {
  x: number;
  z: number;
  width: number;
}

export interface PlanProp {
  /** Kenney furniture model; without one the prop stays a coloured box. */
  model?: string;
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  y?: number;
  yaw?: number;
  color?: number;
  solid?: boolean;
}

export interface PlanFloor {
  id: string;
  name: string;
  rooms: PlanRoom[];
  doors: PlanDoor[];
  props: PlanProp[];
}

/** Interior colours that tell one service from another. */
export interface PlanAccent {
  /** Painted lower wall, in the light and shaded tone. */
  dado: number;
  dadoShade: number;
  /** Exit door. */
  door: number;
}

export interface FloorPlan {
  accent: PlanAccent;
  wings: PlanWing[];
  details?: PlanDetail[];
  /** Covered ground that is not a wing, such as a garage bay built separately. */
  annexes: PlanRect[];
  /** Ground that wings must leave open, such as a vehicle corridor. */
  keepClear: PlanRect[];
  /** Storeys from the ground up. */
  floors: PlanFloor[];
  /** Public door on a +z wall of the ground floor. */
  streetDoor: PlanDoor;
  /** Lift panel, in the same place on every floor. You stand on its -z side. */
  lift: { x: number; z: number };
}

const EPS = 1e-6;
const MIN_ROOM = 0.18;
/** Narrowest doorway the walking figure fits through. */
export const MIN_DOOR = 0.12;
/** Half the width of the lift panel, and how far in front of it you stand. */
export const LIFT_HALF = 0.1225;
export const LIFT_STANDOFF = 0.1;

export const overlaps = (a: PlanRect, b: PlanRect): boolean =>
  Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > EPS && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > EPS;

const contains = (r: PlanRect, x: number, z: number): boolean =>
  x >= r.x0 - EPS && x <= r.x1 + EPS && z >= r.z0 - EPS && z <= r.z1 + EPS;

/** Whether `area` lies wholly within the union of `cover`. */
export function isCovered(area: PlanRect, cover: readonly PlanRect[]): boolean {
  const cuts = (lo: number, hi: number, values: number[]) =>
    [lo, ...values.filter(v => v > lo && v < hi), hi].sort((a, b) => a - b);
  const xs = cuts(area.x0, area.x1, cover.flatMap(r => [r.x0, r.x1]));
  const zs = cuts(area.z0, area.z1, cover.flatMap(r => [r.z0, r.z1]));
  for (let i = 1; i < xs.length; i++) {
    for (let k = 1; k < zs.length; k++) {
      if (xs[i] - xs[i - 1] < EPS || zs[k] - zs[k - 1] < EPS) continue;
      if (!cover.some(r => contains(r, (xs[i] + xs[i - 1]) / 2, (zs[k] + zs[k - 1]) / 2))) return false;
    }
  }
  return true;
}

/** Indices of the rooms whose walls the whole doorway sits on. */
export function roomsAtDoor(rooms: readonly PlanRoom[], door: PlanDoor): number[] {
  const half = door.width / 2;
  return rooms.flatMap((r, i) => {
    const onX = (Math.abs(door.x - r.x0) < EPS || Math.abs(door.x - r.x1) < EPS)
      && door.z - half >= r.z0 - EPS && door.z + half <= r.z1 + EPS;
    const onZ = (Math.abs(door.z - r.z0) < EPS || Math.abs(door.z - r.z1) < EPS)
      && door.x - half >= r.x0 - EPS && door.x + half <= r.x1 + EPS;
    return onX || onZ ? [i] : [];
  });
}

export interface PlanWall {
  /** The axis the wall runs along. */
  axis: 'x' | 'z';
  /** Its fixed coordinate on the other axis. */
  at: number;
  from: number;
  to: number;
  /** True for a wall with a room on only one side. */
  exterior: boolean;
  /** For exterior walls, the direction from the wall into the room. */
  inward: 1 | -1;
}

type Span = [number, number];

/** Wall runs of a floor: every room edge, shared edges once, with doorways cut out. */
export function floorWalls(rooms: readonly PlanRoom[], doors: readonly PlanDoor[]): PlanWall[] {
  const lines = new Map<string, { axis: 'x' | 'z'; at: number; edges: Array<{ span: Span; inward: 1 | -1 }> }>();
  const edge = (axis: 'x' | 'z', at: number, span: Span, inward: 1 | -1) => {
    const key = `${axis}:${at.toFixed(4)}`;
    let line = lines.get(key);
    if (!line) lines.set(key, line = { axis, at, edges: [] });
    line.edges.push({ span, inward });
  };
  for (const r of rooms) {
    edge('x', r.z0, [r.x0, r.x1], 1);
    edge('x', r.z1, [r.x0, r.x1], -1);
    edge('z', r.x0, [r.z0, r.z1], 1);
    edge('z', r.x1, [r.z0, r.z1], -1);
  }
  const walls: PlanWall[] = [];
  for (const { axis, at, edges } of lines.values()) {
    const gaps = doors
      .filter(door => Math.abs((axis === 'x' ? door.z : door.x) - at) < EPS)
      .map((door): Span => {
        const c = axis === 'x' ? door.x : door.z;
        return [c - door.width / 2, c + door.width / 2];
      });
    const points = [...new Set([...edges.flatMap(e => e.span), ...gaps.flat()])].sort((a, b) => a - b);
    let last: PlanWall | undefined;
    for (let i = 1; i < points.length; i++) {
      const from = points[i - 1], to = points[i];
      const middle = (from + to) / 2;
      const here = edges.filter(e => middle > e.span[0] && middle < e.span[1]);
      if (to - from < EPS || !here.length || gaps.some(([a, b]) => middle > a && middle < b)) {
        last = undefined;
        continue;
      }
      const exterior = here.length === 1;
      const inward = here[0].inward;
      if (last && last.exterior === exterior && (!exterior || last.inward === inward)) {
        last.to = to;
      } else {
        walls.push(last = { axis, at, from, to, exterior, inward });
      }
    }
  }
  return walls;
}

/** Problems that would make a plan look wrong or trap the walker; empty when sound. */
export function validateFloorPlan(plan: FloorPlan, lot: { w: number; d: number }): string[] {
  const problems: string[] = [];
  const bounds = { x0: -lot.w / 2, z0: -lot.d / 2, x1: lot.w / 2, z1: lot.d / 2 };
  const valid = (r: PlanRect) => [r.x0, r.z0, r.x1, r.z1].every(Number.isFinite) && r.x1 > r.x0 && r.z1 > r.z0;
  for (const wing of plan.wings) {
    if (!valid(wing) || !isCovered(wing, [bounds])) problems.push(`wing ${wing.id} does not fit the lot`);
    if (plan.keepClear.some(clear => overlaps(wing, clear))) problems.push(`wing ${wing.id} blocks a clear area`);
  }
  for (const part of plan.details ?? []) {
    const edges = { x0: part.x - part.w / 2, x1: part.x + part.w / 2, z0: part.z - part.d / 2, z1: part.z + part.d / 2 };
    if (!valid(edges) || !isCovered(edges, [bounds]) || !(part.h > 0)) problems.push(`detail at ${part.x},${part.z} does not fit the lot`);
  }
  if (!plan.floors.length) return [...problems, 'plan has no floors'];

  const street = roomsAtDoor(plan.floors[0].rooms, plan.streetDoor);
  if (street.length !== 1 || Math.abs(plan.floors[0].rooms[street[0]].z1 - plan.streetDoor.z) > EPS
    || plan.streetDoor.width < MIN_DOOR) {
    problems.push('street door must be on an outside +z wall of the ground floor');
  }

  plan.floors.forEach((floor, level) => {
    const where = floor.name;
    const cover = level === 0 ? [...plan.wings, ...plan.annexes] : plan.wings;
    floor.rooms.forEach((room, i) => {
      if (!valid(room) || room.x1 - room.x0 < MIN_ROOM - EPS || room.z1 - room.z0 < MIN_ROOM - EPS) {
        problems.push(`${where}: ${room.name} is too small`);
      }
      if (!isCovered(room, cover)) problems.push(`${where}: ${room.name} reaches outside the building`);
      for (const other of floor.rooms.slice(i + 1)) {
        if (overlaps(room, other)) problems.push(`${where}: ${room.name} overlaps ${other.name}`);
      }
    });

    const links = floor.rooms.map(() => new Set<number>());
    for (const door of floor.doors) {
      const joined = roomsAtDoor(floor.rooms, door);
      if (joined.length !== 2 || door.width < MIN_DOOR) {
        problems.push(`${where}: door at ${door.x},${door.z} must join two rooms`);
        continue;
      }
      links[joined[0]].add(joined[1]);
      links[joined[1]].add(joined[0]);
    }

    const { x, z } = plan.lift;
    const landing = z - LIFT_STANDOFF;
    const liftRoom = floor.rooms.findIndex(r => x - LIFT_HALF >= r.x0 && x + LIFT_HALF <= r.x1
      && z <= r.z1 && landing >= r.z0);
    if (plan.floors.length > 1 && liftRoom < 0) problems.push(`${where}: lift is not inside a room`);

    const start = liftRoom >= 0 ? liftRoom : 0;
    const seen = new Set([start]);
    for (const i of seen) for (const next of links[i]) seen.add(next);
    floor.rooms.forEach((room, i) => {
      if (!seen.has(i)) problems.push(`${where}: ${room.name} cannot be reached`);
    });
  });
  return problems;
}
