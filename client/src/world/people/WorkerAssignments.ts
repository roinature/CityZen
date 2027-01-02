import { buildingFootprint, isRoad, isRailTrack, type CityState, type Footprint } from '@cityzen/shared';
import { isTransportType } from '../transportView.js';
import type { EmergencyCrewVehicle } from './EmergencyCrewControl.js';
import { ROAD_Y, WALK_Y } from '../RoadSurface.js';
import { farmWorkRounds } from '../FarmYard.js';

export type WorkerRole = 'construction' | 'fire' | 'police' | 'medical' | 'farm';
export interface WorkerAssignment {
  id: string;
  role: WorkerRole;
  /** Ground coordinates in cells. */
  x: number;
  z: number;
  yaw: number;
  sidewalk: boolean;
  transportWork?: boolean;
  /** Start of a short approach along the same frontage/verge, in cells. */
  startX: number;
  startZ: number;
  route?: { x: number; z: number; lift?: number }[];
  /**
   * A farmhand's round: after a spell of work at one spot they walk on to the next, and from the last to the first.
   * `x`, `z` and `yaw` are the first spot; `startX` and `startZ` the last, which they set out from.
   */
  rounds?: { x: number; z: number; yaw: number }[];
  /** Seconds worked at each spot of a round, give or take. */
  shift?: number;
  /** Height of what they stand on above the terrain, where it is neither the bare ground nor a sidewalk. */
  lift?: number;
  vehicle?: { id: number; incidentId: string; cabinX: number; cabinZ: number; side: -1 | 1; delay: number };
}

/** Bound CPU skinning and draw calls independently of the city's population. */
export const MAX_WORKERS = 48;
/** Farmhands are scenery: a town draws at most this many, and only once every crew with a job has its place. */
export const MAX_FARMHANDS = 12;
/** Farm soil is laid just above the terrain. */
const FARM_LIFT = 0.006;

/** The hands of every working farm, each on a round of its own. */
function farmhands(state: CityState): WorkerAssignment[] {
  const result: WorkerAssignment[] = [];
  for (const b of state.buildings) {
    for (const [i, rounds] of farmWorkRounds(b).entries()) {
      if (result.length >= MAX_FARMHANDS) return result;
      const start = rounds[rounds.length - 1];
      result.push({
        id: `farm:${b.id}:${i}`, role: 'farm', ...rounds[0], sidewalk: false,
        startX: start.x, startZ: start.z, rounds, shift: 11 + 4 * i, lift: FARM_LIFT,
      });
    }
  }
  return result;
}

/** Two staff on the edge nearest a road, facing their job rather than inside its building. */
function crew(id: string, role: WorkerRole, rect: Footprint, roads: ReadonlySet<string>, segment = false,
  origin?: { x: number; z: number }): WorkerAssignment[] {
  const { x, z, w, d } = rect;
  const sides = [
    { x: x + w / 2, z: z - 0.07, yaw: 0, alongX: true, road: `${Math.floor(x + w / 2)},${z - 1}` },
    { x: x + w + 0.07, z: z + d / 2, yaw: -Math.PI / 2, alongX: false, road: `${x + w},${Math.floor(z + d / 2)}` },
    { x: x + w / 2, z: z + d + 0.07, yaw: Math.PI, alongX: true, road: `${Math.floor(x + w / 2)},${z + d}` },
    { x: x - 0.07, z: z + d / 2, yaw: Math.PI / 2, alongX: false, road: `${x - 1},${Math.floor(z + d / 2)}` },
  ];
  // Road/rail crews stand on their own verge, rather than in the next lane.
  if (origin && !segment) sides.sort((a, b) => Math.hypot(a.x - origin.x, a.z - origin.z) - Math.hypot(b.x - origin.x, b.z - origin.z));
  const at = segment ? { ...sides[0], z: z + 0.08 } : origin ? sides[0] : sides.find(side => roads.has(side.road)) ?? sides[0];
  const sidewalk = !segment && roads.has(at.road);
  // Stay within the road cell that actually fronts the site, even on wide lots.
  const centerX = sidewalk && at.alongX ? Math.floor(at.x) + .5 : at.x;
  const centerZ = sidewalk && !at.alongX ? Math.floor(at.z) + .5 : at.z;
  return [-0.10, 0.10].map((offset, index) => {
    // A road segment can finish in one real second at 1×. Leave time for actual work.
    const approach = Math.sign(offset) * (role === 'construction' ? (segment ? .04 : .10) : .28);
    const x = centerX + (at.alongX ? offset : 0), z = centerZ + (at.alongX ? 0 : offset);
    return {
      id: `${id}:${index}`, role, yaw: at.yaw, sidewalk, x, z,
      startX: x + (at.alongX ? approach : 0), startZ: z + (at.alongX ? 0 : approach),
    };
  });
}

/**
 * Visual assignments follow authoritative jobs; they never advance construction or resolve incidents.
 * Where crews arrive in their own vehicles (see vehicleCrewAssignments), leave out the crews standing at
 * incidents and at construction sites: they would only take places from the farmhands.
 */
export function workerAssignments(state: CityState, transportOnly = false, includeEmergency = true, includeConstruction = true): WorkerAssignment[] {
  const buildings = new Map(state.buildings.map(b => [b.id, b]));
  const roads = new Set<string>();
  for (const b of state.buildings) if (isRoad(b.type)) roads.add(`${b.position.x},${b.position.z}`);
  const result: WorkerAssignment[] = [];
  // Responders only disembark after their vehicle has actually arrived. Tick zero is valid.
  if (includeEmergency && !transportOnly) for (const incident of state.emergencies ?? []) {
    if (incident.respondingAtTick === undefined || incident.kind === 'sewage_overflow') continue;
    const building = buildings.get(incident.buildingId);
    if (!building) continue;
    const role = incident.kind === 'robbery' ? 'police' : incident.kind;
    result.push(...crew(`incident:${incident.id}`, role, buildingFootprint(building), roads));
    if (result.length >= MAX_WORKERS) return result;
  }
  const now = state.clock?.gameTimeMs ?? 0;
  const lots = new Set<string>();
  for (const b of includeConstruction ? state.buildings : []) {
    if (!b.construction || b.construction.queued || now < b.construction.start || (!b.construction.crewPending && now >= b.construction.end)) continue;
    const segment = isRoad(b.type) || isRailTrack(b.type);
    if (b.construction.crewPending || segment && b.construction.crewStarted) continue;
    if (transportOnly && !isTransportType(b.type)) continue;
    const rect = buildingFootprint(b);
    const key = `${rect.x},${rect.z},${rect.w},${rect.d}`;
    if (lots.has(key)) continue;
    lots.add(key);
    result.push(...crew(`construction:${b.id}`, 'construction', rect, roads, segment));
    if (result.length >= MAX_WORKERS) break;
  }
  if (!transportOnly && result.length < MAX_WORKERS) result.push(...farmhands(state).slice(0, MAX_WORKERS - result.length));
  return result;
}

/** Exit on the incident-facing side, clear the body, then follow the frontage to the work point. */
export function vehicleCrewAssignments(state: CityState, vehicle: EmergencyCrewVehicle): WorkerAssignment[] {
  const incident = state.emergencies?.find(e => e.id === vehicle.incidentId);
  let building = state.buildings.find(b => b.id === (vehicle.siteId ?? incident?.buildingId));
  if (!building && vehicle.kind === 'garbage') {
    let bestDist = 2.6;
    for (const b of state.buildings) {
      if (isRoad(b.type) || isRailTrack(b.type)) continue;
      const r = buildingFootprint(b);
      const d = Math.hypot(r.x + r.w / 2 - vehicle.x, r.z + r.d / 2 - vehicle.z);
      if (d < bestDist) { bestDist = d; building = b; }
    }
  }
  const sin = Math.sin(vehicle.yaw), cos = Math.cos(vehicle.yaw);
  const local = (along: number, across: number) => ({ x: vehicle.x + along * cos + across * sin,
    z: vehicle.z - along * sin + across * cos });
  if (!building) {
    if (vehicle.kind !== 'garbage') return [];
    // Routine curbside trash collection stop with no adjacent building footprint
    const side: -1 | 1 = 1;
    const along = vehicle.halfLength * .62;
    const cabin = local(along, side * vehicle.halfWidth * .5);
    const exit = local(along, side * (vehicle.halfWidth + .045));
    const clear = local(along, side * (vehicle.halfWidth + .085));
    const curbPt = local(-0.08, side * (vehicle.halfWidth + .24));
    return [0, 1].map(i => ({
      id: `incident:${vehicle.incidentId}:vehicle:${vehicle.id}:${i}`,
      role: 'construction' as WorkerRole,
      x: curbPt.x, z: curbPt.z, yaw: Math.atan2(sin * side, cos * side), sidewalk: true,
      startX: exit.x, startZ: exit.z,
      route: [{ ...exit, lift: ROAD_Y }, { ...clear, lift: ROAD_Y }, { ...curbPt, lift: WALK_Y }],
      vehicle: { id: vehicle.id, incidentId: vehicle.incidentId, cabinX: cabin.x, cabinZ: cabin.z, side, delay: i * .55 },
    }));
  }
  if (!incident && vehicle.kind !== 'construction' && vehicle.kind !== 'garbage') return [];
  const rect = buildingFootprint(building);
  const roads = new Set(state.buildings.filter(b => isRoad(b.type)).map(b => `${b.position.x},${b.position.z}`));
  const role: WorkerRole = vehicle.kind === 'construction' || vehicle.kind === 'garbage' ? 'construction' : incident!.kind === 'robbery' ? 'police' : incident!.kind as WorkerRole;
  const assignments = crew(`incident:${vehicle.incidentId}:vehicle:${vehicle.id}`, role, rect, roads,
    vehicle.kind === 'construction' && (isRoad(building.type) || isRailTrack(building.type)), vehicle);
  const side: -1 | 1 = (rect.x + rect.w / 2 - vehicle.x) * sin + (rect.z + rect.d / 2 - vehicle.z) * cos < 0 ? -1 : 1;
  return assignments.map((a, i) => {
    const along = vehicle.halfLength * (vehicle.kind === 'ambulance' ? .70 : vehicle.kind === 'garbage' ? .62 : vehicle.kind === 'police' ? .05 : vehicle.kind === 'construction' ? .28 : .45);
    const cabin = local(along, side * vehicle.halfWidth * .5);
    const exit = local(along, side * (vehicle.halfWidth + .045));
    const clear = local(along - i * .07, side * (vehicle.halfWidth + .08));
    const tangent = { x: Math.cos(a.yaw), z: -Math.sin(a.yaw) };
    const alongFront = (clear.x - a.x) * tangent.x + (clear.z - a.z) * tangent.z;
    const curb = { x: a.x + tangent.x * alongFront, z: a.z + tangent.z * alongFront };
    const lift = a.sidewalk ? WALK_Y : 0;
    return { ...a, transportWork: isTransportType(building.type), startX: exit.x, startZ: exit.z,
      route: [{ ...exit, lift: ROAD_Y }, { ...clear, lift: ROAD_Y }, { ...curb, lift }, { x: a.x, z: a.z, lift }],
      vehicle: { id: vehicle.id, incidentId: vehicle.incidentId, cabinX: cabin.x, cabinZ: cabin.z, side, delay: i * .55 } };
  });
}
