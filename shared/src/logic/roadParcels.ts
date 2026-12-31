import { BuildingType, ZoneDensity, isRoad, isZone, type PlacedBuilding } from '../types/building.js';
import type { CityState } from '../types/city.js';
import type { Grid, Position } from '../types/grid.js';
import { getEffectiveSize } from './placement.js';
import { clipTransportPolygon, freeformHalfWidth, transportBand } from './freeformTransport.js';
import { polygonArea, polygonBounds, polygonCentroid, polygonsOverlap, rectanglePolygon, simplePolygon, pointInPolygon } from './parcelGeometry.js';
import { ZONE_DENSITY_COSTS } from '../constants/buildings.js';
import { getBuildingTotalInvestedCost } from '../constants/upgrades.js';

export const PARCEL_SAMPLES = 17;
export interface RoadParcel {
  version: 1;
  boundary: Position[];
  /** Ordered across the building's frontage, with matching samples at the back. */
  front: Position[];
  back: Position[];
  width: number;
  depth: number;
  area: number;
  centre: Position;
  /** Street centreline attachment. Ownership persists if the street is removed. */
  access: Position;
}
export interface ParcelStroke { start: Position; end: Position; width: number; depth: number }
export interface ParcelEntry { parcel: RoadParcel; existingId?: string; cost: number }
export interface ParcelQuote { entries: ParcelEntry[]; blocked: RoadParcel[]; replaceIds: string[]; cost: number; valid: boolean; reason?: string }
export const isParcelZone = (type: BuildingType) => isZone(type) && type !== BuildingType.ZONE_AGRICULTURE;
export const zoneLandArea = (b: Pick<PlacedBuilding, 'parcel'>): number => b.parcel?.area ?? 1;
const mix = (a: Position, b: Position, t: number): Position => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.z - b.z);
const pointKey = (p: Position) => `${Math.round(p.x * 1e6)},${Math.round(p.z * 1e6)}`;

export function validParcelStroke(value: unknown, size: number): value is ParcelStroke {
  const s = value as ParcelStroke;
  return !!s && [s.start, s.end].every(p => p && Number.isFinite(p.x) && Number.isFinite(p.z) && p.x >= 0 && p.z >= 0 && p.x < size && p.z < size)
    && Number.isFinite(s.width) && s.width >= .75 && s.width <= 4 && Number.isFinite(s.depth) && s.depth >= .75 && s.depth <= 5;
}

/** Only a spatial index: these cells may contain several disjoint lots, including beside a road. */
export function parcelCells(boundary: readonly Position[], size: number): Position[] {
  const bounds = polygonBounds(boundary), out: Position[] = [];
  for (let x = Math.max(0, Math.floor(bounds.x)); x < Math.min(size, Math.ceil(bounds.x + bounds.w)); x++) {
    for (let z = Math.max(0, Math.floor(bounds.z)); z < Math.min(size, Math.ceil(bounds.z + bounds.d)); z++) {
      if (polygonArea(clipTransportPolygon(boundary, x, z, 1, 1)) > 1e-7) out.push({ x, z });
    }
  }
  return out;
}
export function parcelAt(buildings: readonly PlacedBuilding[], point: Position): PlacedBuilding | undefined {
  return buildings.find(b => b.parcel && pointInPolygon(point, b.parcel.boundary));
}

export function surfacePolygons(b: PlacedBuilding): Position[][] {
  if (b.parcel) return [b.parcel.boundary];
  const { w, d } = getEffectiveSize(b.type, b.orientation, b.farm);
  if (b.freeformSegments) return b.freeformSegments.map(s => clipTransportPolygon(transportBand(s, -freeformHalfWidth(b.type), freeformHalfWidth(b.type)), b.position.x, b.position.z, w, d)).filter(p => polygonArea(p) > 1e-8);
  return [rectanglePolygon(b.position.x, b.position.z, w, d)];
}

function clipLine(a: Position, b: Position, x: number, z: number, w: number, d: number): [Position, Position] | null {
  let lo = 0, hi = 1;
  for (const [v, dv, min, max] of [[a.x, b.x - a.x, x, x + w], [a.z, b.z - a.z, z, z + d]]) {
    if (Math.abs(dv) < 1e-9) { if (v < min - 1e-8 || v > max + 1e-8) return null; continue; }
    const t0 = (min - v) / dv, t1 = (max - v) / dv;
    lo = Math.max(lo, Math.min(t0, t1)); hi = Math.min(hi, Math.max(t0, t1));
  }
  return hi - lo > 1e-7 ? [mix(a, b, lo), mix(a, b, hi)] : null;
}
interface Chain { points: Position[]; widths: number[]; ss: number[]; closed: boolean }
function roadChains(buildings: readonly PlacedBuilding[]): Chain[] {
  const nodes = new Map<string, { p: Position; edges: number[] }>();
  const edges: Array<{ a: string; b: string; half: number }> = [], keys = new Set<string>();
  for (const b of buildings) {
    if (!isRoad(b.type) || !b.freeformSegments || b.elevation) continue;
    const { w, d } = getEffectiveSize(b.type, b.orientation);
    for (const segment of b.freeformSegments) {
      const clipped = clipLine(segment.a, segment.b, b.position.x, b.position.z, w, d); if (!clipped) continue;
      const a = pointKey(clipped[0]), c = pointKey(clipped[1]), key = a < c ? a + ':' + c : c + ':' + a;
      if (keys.has(key)) continue; keys.add(key);
      const id = edges.length; edges.push({ a, b: c, half: freeformHalfWidth(b.type) });
      for (const [k, p] of [[a, clipped[0]], [c, clipped[1]]] as const) {
        let n = nodes.get(k); if (!n) nodes.set(k, n = { p, edges: [] }); n.edges.push(id);
      }
    }
  }
  const used = new Set<number>(), chains: Chain[] = [];
  const walk = (start: string, first: number) => {
    const points = [nodes.get(start)!.p], widths: number[] = [], ss = [0]; let at = start, edge = first;
    while (!used.has(edge)) {
      used.add(edge); const e = edges[edge], next = e.a === at ? e.b : e.a, n = nodes.get(next)!;
      widths.push(e.half); points.push(n.p); ss.push(ss.at(-1)! + distance(points.at(-2)!, n.p));
      if (next === start || n.edges.length !== 2) break;
      const following = n.edges.find(id => !used.has(id)); if (following === undefined) break;
      at = next; edge = following;
    }
    if (points.length > 1 && ss.at(-1)! >= .75) chains.push({ points, widths, ss, closed: pointKey(points[0]) === pointKey(points.at(-1)!) });
  };
  const ordered = [...nodes.keys()].sort();
  for (const key of ordered) if (nodes.get(key)!.edges.length !== 2) for (const edge of nodes.get(key)!.edges) if (!used.has(edge)) walk(key, edge);
  for (const key of ordered) for (const edge of nodes.get(key)!.edges) if (!used.has(edge)) walk(key, edge);
  return chains;
}
function sample(chain: Chain, at: number): { point: Position; normal: Position; half: number } {
  const length = chain.ss.at(-1)!;
  at = chain.closed ? ((at % length) + length) % length : Math.max(0, Math.min(length, at));
  let k = 0; while (k + 1 < chain.ss.length - 1 && chain.ss[k + 1] < at) k++;
  const t = (at - chain.ss[k]) / (chain.ss[k + 1] - chain.ss[k] || 1), point = mix(chain.points[k], chain.points[k + 1], t);
  const tangent = (i: number) => {
    const n = chain.points.length - 1;
    const a = chain.points[chain.closed ? (i - 1 + n) % n : Math.max(0, i - 1)], b = chain.points[chain.closed ? (i + 1) % n : Math.min(n, i + 1)];
    const l = distance(a, b) || 1; return { x: (b.x - a.x) / l, z: (b.z - a.z) / l };
  };
  const a = tangent(k), b = tangent(k + 1), v = mix(a, b, t), l = Math.hypot(v.x, v.z) || 1;
  return { point, normal: { x: -v.z / l, z: v.x / l }, half: chain.widths[Math.min(k, chain.widths.length - 1)] };
}
function nearest(chain: Chain, p: Position) {
  let best = { s: 0, distance: Infinity, side: 1 };
  for (let i = 1; i < chain.points.length; i++) {
    const a = chain.points[i - 1], b = chain.points[i], dx = b.x - a.x, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1))), q = mix(a, b, t), d = distance(p, q);
    if (d >= best.distance) continue;
    best = { s: chain.ss[i - 1] + distance(a, q), distance: d, side: dx * (p.z - q.z) - dz * (p.x - q.x) >= 0 ? 1 : -1 };
  }
  return best;
}

/** Lots are cut by distances along the actual road, with shared cross-boundaries and no grid rounding. */
export function planRoadParcels(buildings: readonly PlacedBuilding[], stroke: ParcelStroke, size: number): RoadParcel[] {
  if (!validParcelStroke(stroke, size)) return [];
  let best: { chain: Chain; at: ReturnType<typeof nearest> } | undefined;
  for (const chain of roadChains(buildings)) { const at = nearest(chain, stroke.start); if (!best || at.distance < best.at.distance) best = { chain, at }; }
  if (!best || best.at.distance > stroke.depth + 2) return [];
  const { chain, at } = best, end = nearest(chain, stroke.end), length = chain.ss.at(-1)!;
  let lo = Math.min(at.s, end.s), hi = Math.max(at.s, end.s);
  if (chain.closed && hi - lo > length / 2) [lo, hi] = [hi, lo + length];
  const width = stroke.width, count = Math.max(1, Math.floor(length / width)), step = chain.closed ? length / count : width;
  const first = Math.floor(lo / step), last = Math.floor(Math.max(lo, hi - 1e-7) / step), out: RoadParcel[] = [];
  for (let slot = first; slot <= last && out.length < 256; slot++) {
    const a = slot * step, b = Math.min(chain.closed ? a + step : length, a + step);
    if (b - a < .55) continue;
    let front: Position[] = [], back: Position[] = [];
    for (let i = 0; i < PARCEL_SAMPLES; i++) {
      const s = sample(chain, a + (b - a) * i / (PARCEL_SAMPLES - 1)), near = s.half + .035, far = near + stroke.depth;
      front.push({ x: s.point.x + s.normal.x * at.side * near, z: s.point.z + s.normal.z * at.side * near });
      back.push({ x: s.point.x + s.normal.x * at.side * far, z: s.point.z + s.normal.z * at.side * far });
    }
    // Preserve the authored building's handedness on both sides of the street.
    if (at.side > 0) { front = front.reverse(); back = back.reverse(); }
    const boundary = [...front, ...[...back].reverse()], area = polygonArea(boundary), centre = polygonCentroid(boundary);
    out.push({ version: 1, boundary, front, back, width: b - a, depth: stroke.depth, area, centre, access: sample(chain, (a + b) / 2).point });
  }
  return out;
}

export function quoteRoadParcels(state: Pick<CityState, 'grid' | 'buildings' | 'resources'>, stroke: ParcelStroke, type: BuildingType, density = ZoneDensity.MEDIUM, unlimited = false): ParcelQuote {
  const result: ParcelQuote = { entries: [], blocked: [], replaceIds: [], cost: 0, valid: false };
  if (!isParcelZone(type) || !Object.values(ZoneDensity).includes(density)) return { ...result, reason: 'Choose an urban zone type' };
  const candidates = planRoadParcels(state.buildings, stroke, state.grid.length), byId = new Map(state.buildings.map(b => [b.id, b]));
  const rezone = new Set<string>(), replace = new Set<string>();
  for (const parcel of candidates) {
    let reason: string | undefined;
    if (!simplePolygon(parcel.boundary)) reason = 'Bend is too tight for this lot depth';
    if (parcel.boundary.some(p => p.x < 0 || p.z < 0 || p.x >= state.grid.length || p.z >= state.grid.length)) reason = 'Lot extends beyond the map';
    const cells = parcelCells(parcel.boundary, state.grid.length), occupants = new Set<string>();
    for (const p of cells) {
      const cell = state.grid[p.x]?.[p.z];
      if (cell?.terrain) reason ??= cell.terrain === 'water' ? 'Lot crosses water' : 'Slope too steep';
      for (const id of [cell?.buildingId, cell?.railId, ...(cell?.parcelIds ?? [])]) if (id) occupants.add(id);
    }
    const existing: PlacedBuilding[] = [], replaceThis: string[] = [];
    for (const id of occupants) {
      const b = byId.get(id); if (!b || !surfacePolygons(b).some(p => polygonsOverlap(parcel.boundary, p))) continue;
      if (b.parcel) { existing.push(b); continue; }
      if (isParcelZone(b.type) && !b.developmentLevel) { replaceThis.push(id); continue; }
      reason ??= isRoad(b.type) ? 'Lot intersects another road' : 'Lot overlaps an occupied site';
    }
    if (reason) { result.blocked.push(parcel); result.reason ??= reason; continue; }
    if (existing.length) {
      for (const b of existing) {
        if (rezone.has(b.id)) continue; rezone.add(b.id);
        const same = b.type === type && (b.density ?? ZoneDensity.MEDIUM) === density;
        const cost = same ? 0 : Math.max(0, Math.ceil((b.parcel!.area - 1e-8) * ZONE_DENSITY_COSTS[density]) - Math.floor(getBuildingTotalInvestedCost(b) / 2));
        result.entries.push({ parcel: b.parcel!, existingId: b.id, cost }); result.cost += cost;
      }
      continue;
    }
    if (result.entries.some(e => polygonsOverlap(e.parcel.boundary, parcel.boundary))) { result.blocked.push(parcel); result.reason ??= 'Lots overlap on this bend'; continue; }
    const cost = Math.ceil((parcel.area - 1e-8) * ZONE_DENSITY_COSTS[density]);
    for (const id of replaceThis) replace.add(id);
    result.entries.push({ parcel, cost }); result.cost += cost;
  }
  result.replaceIds = [...replace]; result.valid = result.entries.length > 0 && (unlimited || result.cost <= state.resources.money);
  if (!unlimited && result.cost > state.resources.money) result.reason = 'Not enough money';
  else if (!result.entries.length && !result.reason) result.reason = 'Start beside a freeform road';
  return result;
}

/** Attachment uses live road geometry, independent of a lot's coarse index cell. */
export function parcelRoadAccess(state: Pick<CityState, 'buildings'> & Partial<Pick<CityState, 'clock'>>, parcel: RoadParcel): PlacedBuilding | undefined {
  return state.buildings.find(b => {
    if (!isRoad(b.type) || b.elevation || (b.construction && (b.construction.crewPending || (state.clock?.gameTimeMs ?? 0) < b.construction.end))) return false;
    const { w, d } = getEffectiveSize(b.type, b.orientation);
    if (!b.freeformSegments) return pointInPolygon(parcel.access, rectanglePolygon(b.position.x, b.position.z, w, d));
    return b.freeformSegments.some(s => {
      const clipped = clipLine(s.a, s.b, b.position.x, b.position.z, w, d); if (!clipped) return false;
      const [a, c] = clipped, dx = c.x - a.x, dz = c.z - a.z, t = Math.max(0, Math.min(1, ((parcel.access.x - a.x) * dx + (parcel.access.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      return distance(parcel.access, mix(a, c, t)) < .12;
    });
  });
}

/** Canonical normalized rectangular building coordinates -> the authoritative curving lot. */
export function sampleParcel(parcel: RoadParcel, u: number, v: number): Position {
  const at = Math.max(0, Math.min(1, u)) * (parcel.front.length - 1), k = Math.min(parcel.front.length - 2, Math.floor(at)), t = at - k;
  return mix(mix(parcel.front[k], parcel.front[k + 1], t), mix(parcel.back[k], parcel.back[k + 1], t), Math.max(0, Math.min(1, v)));
}

export interface ExistingRoadLot { buildingId: string; parcel: RoadParcel }

/**
 * Rehouse legacy grid ownership in equal-area street strips. IDs and all development state
 * stay on their original entities. Planning is pure so blocked conversions can be discarded
 * together before any grid slot or property is changed.
 */
export function planExistingRoadLots(
  state: Pick<CityState, 'grid' | 'buildings'>, changedRoads?: readonly PlacedBuilding[],
): ExistingRoadLot[] {
  const chains = roadChains(state.buildings);
  if (!chains.length) return [];
  const byId = new Map(state.buildings.map(b => [b.id, b]));
  const legacy = state.buildings.filter(b => !b.parcel && !b.farm && isParcelZone(b.type)
    && (!changedRoads || changedRoads.some(r => Math.abs(r.position.x - b.position.x) <= 5 && Math.abs(r.position.z - b.position.z) <= 5)));
  const eligible = new Set(legacy.map(b => b.id));
  const assignments = new Map<string, { parcel: RoadParcel; dependencies: Set<string> }>();
  const occupied = new Map<string, RoadParcel[]>();
  const cache = new Map<string, RoadParcel | null>();
  const strip = (chain: Chain, a: number, b: number, side: number, near: number, far: number): RoadParcel => {
    let front: Position[] = [], back: Position[] = [];
    for (let i = 0; i < PARCEL_SAMPLES; i++) {
      const s = sample(chain, a + (b - a) * i / (PARCEL_SAMPLES - 1));
      front.push({x:s.point.x+s.normal.x*side*near,z:s.point.z+s.normal.z*side*near});
      back.push({x:s.point.x+s.normal.x*side*far,z:s.point.z+s.normal.z*side*far});
    }
    if (side > 0) { front.reverse(); back.reverse(); }
    const boundary = [...front,...[...back].reverse()];
    return {version:1,front,back,boundary,width:b-a,depth:far-near,area:polygonArea(boundary),centre:polygonCentroid(boundary),access:sample(chain,(a+b)/2).point};
  };
  const candidate = (ci: number, side: number, slot: number, row: number): RoadParcel | null => {
    const key = `${ci}:${side}:${slot}:${row}`;
    if (cache.has(key)) return cache.get(key)!;
    const chain = chains[ci], length = chain.ss.at(-1)!, count = Math.max(1,Math.round(length / 2)), step = length/count;
    if (slot < 0 || slot >= count) return null;
    const a = slot*step, b = (slot+1)*step;
    // Each row inherits its predecessor's rear boundary. Solve depth by area, rather than
    // scaling population down on the inside of a bend or inflating it on the outside.
    let near = Math.max(sample(chain,a).half,sample(chain,b).half,sample(chain,(a+b)/2).half)+.035;
    for (let r=0;r<=row;r++) {
      let lo=near, hi=near+3;
      let limit = strip(chain,a,b,side,near,hi);
      while (!simplePolygon(limit.boundary) && hi-near > .15) { hi=(near+hi)/2; limit=strip(chain,a,b,side,near,hi); }
      if (!simplePolygon(limit.boundary) || limit.area < 1) { cache.set(key,null); return null; }
      for(let i=0;i<36;i++) {const mid=(lo+hi)/2;if(strip(chain,a,b,side,near,mid).area<1)lo=mid;else hi=mid;}
      if(r===row) {
        const p=strip(chain,a,b,side,near,(lo+hi)/2);
        // The solve is within 1e-10 cell²; avoid losing one resident to floating-point flooring.
        p.area=1;cache.set(key,p);return p;
      }
      near=(lo+hi)/2;
    }
    return null;
  };
  const addresses = legacy.flatMap(building => {
    const centre={x:building.position.x+.5,z:building.position.z+.5};
    let best: {ci:number; at:ReturnType<typeof nearest>} | undefined;
    chains.forEach((chain,ci)=>{const at=nearest(chain,centre);if(!best || at.distance<best.at.distance)best={ci,at};});
    if (!best || best.at.distance > 5.2) return [];
    return [{building,centre,...best}];
  }).sort((a,b)=>a.at.distance-b.at.distance || a.building.position.x-b.building.position.x || a.building.position.z-b.building.position.z || a.building.id.localeCompare(b.building.id));
  type Option = {key:string;parcel:RoadParcel;score:number;dependencies:Set<string>};
  const choices = new Map<string,Option[]>();
  for(const {building,centre,ci,at} of addresses) {
    const chain=chains[ci], length=chain.ss.at(-1)!, count=Math.max(1,Math.round(length / 2)), step=length/count;
    const options: Option[]=[], base=Math.floor(at.s/step);
    for(let offset=-2;offset<=2;offset++)for(let row=0;row<10;row++) {
      const slot=chain.closed?((base+offset)%count+count)%count:base+offset;
      const key=`${ci}:${at.side}:${slot}:${row}`;
      const parcel=candidate(ci,at.side,slot,row);if(!parcel)continue;
      const score=distance(centre,parcel.centre);if(score>2)continue;
      if(!simplePolygon(parcel.boundary) || parcel.boundary.some(p=>p.x<0||p.z<0||p.x>=state.grid.length||p.z>=state.grid.length))continue;
      const cells=parcelCells(parcel.boundary,state.grid.length), ids=new Set<string>();
      let blocked=false;
      for(const p of cells) {
        const cell=state.grid[p.x][p.z];if(cell.terrain){blocked=true;break;}
        for(const id of [cell.buildingId,cell.railId,...cell.parcelIds??[]])if(id&&id!==building.id)ids.add(id);
      }
      const dependencies=new Set<string>();
      for(const id of ids) {
        const other=byId.get(id);if(!other || !surfacePolygons(other).some(p=>polygonsOverlap(parcel.boundary,p)))continue;
        if(eligible.has(id))dependencies.add(id);else {blocked=true;break;}
      }
      if(!blocked)options.push({key,parcel,score,dependencies});
    }
    options.sort((a,b)=>a.score-b.score || a.key.localeCompare(b.key));
    choices.set(building.id,options);
  }
  // Find room for each address before changing ownership. An augmenting path can move
  // an earlier assignment to its next-best frontage instead of stranding its neighbour.
  const owners=new Map<string,string>(), selected=new Map<string,Option>();
  const assign=(id:string,visited:Set<string>):boolean=>{
    if(visited.has(id))return false;visited.add(id);
    const options=choices.get(id)??[];
    for(const option of options)if(!owners.has(option.key)) {
      owners.set(option.key,id);selected.set(id,option);return true;
    }
    for(const option of options) {
      const owner=owners.get(option.key)!;
      if(assign(owner,visited)) {owners.set(option.key,id);selected.set(id,option);return true;}
    }
    return false;
  };
  for(const {building} of addresses)assign(building.id,new Set());
  for(const {building} of addresses) {
    const option=selected.get(building.id);if(!option)continue;
    const cells=parcelCells(option.parcel.boundary,state.grid.length),neighbours=new Set<RoadParcel>();
    for(const p of cells)for(const shape of occupied.get(`${p.x},${p.z}`)??[])neighbours.add(shape);
    if([...neighbours].some(p=>polygonsOverlap(option.parcel.boundary,p.boundary)))continue;
    assignments.set(building.id,option);
    for(const p of cells) {const k=`${p.x},${p.z}`,list=occupied.get(k)??[];list.push(option.parcel);occupied.set(k,list);}
  }
  // A candidate may use a neighbour's old square only when that neighbour also moves.
  // Prune to a fixed point so partial migration never steals land from an unchanged lot.
  let pruned=true;
  while(pruned) {pruned=false;for(const [id,a] of assignments)if([...a.dependencies].some(dependency=>!assignments.has(dependency))){assignments.delete(id);pruned=true;}}
  return [...assignments].map(([buildingId,{parcel}])=>({buildingId,parcel}));
}
