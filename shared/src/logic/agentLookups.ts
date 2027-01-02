import { BUILDING_DEFS } from '../constants/buildings.js';
import { BUDGET_YEAR_TICKS, formatMoney } from '../constants/money.js';
import { BuildingType, ZoneDensity, isRoadDrivable, isZone, type PlacedBuilding } from '../types/building.js';
import type { CityState } from '../types/city.js';
import type { Position } from '../types/grid.js';
import { isUnderConstruction } from './construction.js';
import { calculateLaborStats } from './labor.js';
import { calculateCreditRating, calculateLoanPayments, getAvailableCredit } from './loans.js';
import { calculateExpenseBreakdown, calculateTaxBreakdown, getEffectiveTaxRates } from './resources.js';
import { SERVICE_SERIES_ORDER, evaluateServiceCoverage } from './serviceCoverage.js';
import { evaluateCityUtilities } from './utilities.js';

/*
 * What an AI mayor can ask about a town rather than change in it: where things are ("find all
 * the barber shops") and how the town is doing ("the budget report"). And the land a shaped
 * zone covers ("a zone shaped like a bagel"), which `zone` paints in one stroke.
 */

// ── Shapes ───────────────────────────────────────────────────

export type AgentShape = 'circle' | 'ring' | 'square' | 'rectangle' | 'diamond' | 'cross' | 'triangle';
export const AGENT_SHAPES: readonly AgentShape[] = ['circle', 'ring', 'square', 'rectangle', 'diamond', 'cross', 'triangle'];

/** What players and models call the shapes. */
const SHAPE_NAMES: Readonly<Record<string, AgentShape>> = {
  bagel: 'ring', donut: 'ring', doughnut: 'ring', annulus: 'ring', torus: 'ring', hoop: 'ring', loop: 'ring',
  disc: 'circle', disk: 'circle', round: 'circle', oval: 'circle',
  rect: 'rectangle', box: 'rectangle', block: 'rectangle', strip: 'rectangle',
  rhombus: 'diamond', plus: 'cross',
};

/** Most cells across a shape's radius, and most cells one shaped zone may paint. */
export const MAX_AGENT_SHAPE_RADIUS = 20;
export const MAX_AGENT_SHAPE_CELLS = 900;
const DEFAULT_SHAPE_RADIUS = 6;

export interface AgentShapeSize {
  /** Half the width of the shape, in cells. */
  radius?: number;
  /** A ring's hole, in cells from its centre. */
  inner?: number;
  /** A rectangle's sides, in cells (x and z). */
  width?: number;
  height?: number;
}

export function readShape(value: unknown): AgentShape | null {
  const name = String(value ?? '').toLowerCase().trim().replace(/[^a-z]/g, '');
  if (!name) return null;
  return (AGENT_SHAPES as readonly string[]).includes(name) ? name as AgentShape : SHAPE_NAMES[name] ?? null;
}

/** The sizes a shape is drawn at, from what was asked, kept to what one step may paint. */
export function shapeSize(shape: AgentShape, asked: AgentShapeSize = {}): Required<AgentShapeSize> {
  const whole = (v: number | undefined, low: number, high: number, fallback: number) =>
    Number.isFinite(v) ? Math.round(Math.min(high, Math.max(low, v!))) : fallback;
  const radius = whole(asked.radius, 1, MAX_AGENT_SHAPE_RADIUS, DEFAULT_SHAPE_RADIUS);
  // A ring keeps a band at least two cells wide, so a street fits through it.
  const inner = shape === 'ring' ? whole(asked.inner, 1, Math.max(1, radius - 2), Math.max(1, Math.round(radius * 0.45))) : 0;
  const side = radius * 2 + 1;
  const width = whole(asked.width, 1, MAX_AGENT_SHAPE_RADIUS * 2 + 1, side);
  const height = whole(asked.height, 1, MAX_AGENT_SHAPE_RADIUS * 2 + 1, shape === 'rectangle' ? radius + 1 : side);
  return { radius, inner, width, height };
}

/** The grid cells a shape centred on `center` covers, inside the map, in rows from north to south. */
export function shapeCells(shape: AgentShape, center: Position, asked: AgentShapeSize = {}, gridSize = Infinity): Position[] {
  const { radius: r, inner, width, height } = shapeSize(shape, asked);
  const box = shape === 'rectangle' || shape === 'square'
    ? { w: shape === 'square' ? Math.max(width, height) : width, h: shape === 'square' ? Math.max(width, height) : height }
    : { w: r * 2 + 1, h: r * 2 + 1 };
  const x0 = center.x - Math.floor((box.w - 1) / 2), z0 = center.z - Math.floor((box.h - 1) / 2);
  const arm = Math.max(1, Math.round(r / 3));
  const inside = (dx: number, dz: number): boolean => {
    const d2 = dx * dx + dz * dz;
    switch (shape) {
      case 'circle': return d2 <= (r + 0.5) ** 2;
      case 'ring': return d2 <= (r + 0.5) ** 2 && d2 >= (inner + 0.5) ** 2;
      case 'square':
      case 'rectangle': return true;
      case 'diamond': return Math.abs(dx) + Math.abs(dz) <= r;
      case 'cross': return Math.abs(dx) <= arm || Math.abs(dz) <= arm;
      // Point to the north, base to the south.
      case 'triangle': return Math.abs(dx) <= (dz + r) / 2;
    }
  };
  const cells: Position[] = [];
  for (let z = z0; z < z0 + box.h; z++) {
    for (let x = x0; x < x0 + box.w; x++) {
      if (x < 0 || z < 0 || x >= gridSize || z >= gridSize) continue;
      if (inside(x - center.x, z - center.z)) cells.push({ x, z });
    }
  }
  return cells;
}

// ── Finding things ───────────────────────────────────────────

/** One thing found in a town. */
export interface AgentPlace {
  name: string;
  at: Position;
  /** A building id, for steps that need one (upgrade, setPumpLevel). */
  id?: string;
}

/** What a search turned up: a heading, and the places. */
export interface AgentFinding {
  label: string;
  places: AgentPlace[];
}

/** Most places one search lists by name; the count covers the rest. */
export const MAX_LISTED_PLACES = 12;

const FILLER = new Set([
  'a', 'all', 'an', 'and', 'any', 'are', 'every', 'find', 'for', 'get', 'how', 'in', 'is', 'list', 'locate', 'many', 'me', 'my', 'of',
  'our', 'show', 'that', 'the', 'there', 'town', 'city', 'where', 'which', 'building', 'place', 'location', 'please',
]);

/** "Barber shops!" → ["barber", "shop"]. */
export function searchWords(text: string): string[] {
  return text.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(word => word && !FILLER.has(word)).map(singular);
}

function singular(word: string): string {
  if (word.length <= 3 || word.endsWith('ss') || word.endsWith('us')) return word;
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (/(ch|sh|x)es$/.test(word)) return word.slice(0, -2);
  return word.endsWith('s') ? word.slice(0, -1) : word;
}

/** Whether every word asked for is among (or begins) the words that describe something. */
export function wordsMatch(asked: readonly string[], described: readonly string[]): boolean {
  return asked.length > 0 && asked.every(word => described.some(d => d === word || (word.length >= 3 && d.startsWith(word))));
}

/** More words a building answers to, by the first part of its type. */
const TYPE_WORDS: ReadonlyArray<[string, string]> = [
  ['energy_', 'power electricity energy plant'], ['water_', 'water utility'], ['sewage_', 'sewage sewer utility'],
  ['edu_', 'school education'], ['health_', 'health medical'], ['police_', 'police'], ['fire_', 'fire'],
  ['art_', 'art culture'], ['tour_', 'tourism tourist attraction'], ['trans_', 'transport transit'], ['gov_', 'government'],
  ['park', 'park green'],
];
const ZONE_WORDS: Partial<Record<BuildingType, string>> = {
  [BuildingType.ZONE_RESIDENTIAL]: 'residential home house housing apartment lot zone',
  [BuildingType.ZONE_COMMERCIAL]: 'commercial shop store business lot zone',
  [BuildingType.ZONE_INDUSTRIAL]: 'industrial industry factory warehouse lot zone',
  [BuildingType.ZONE_AGRICULTURE]: 'agriculture farm field lot zone',
};

function typeWords(type: BuildingType): string[] {
  const extra = ZONE_WORDS[type] ?? TYPE_WORDS.filter(([prefix]) => type.startsWith(prefix)).map(([, words]) => words).join(' ');
  return searchWords(`${BUILDING_DEFS[type].label} ${type.replace(/_/g, ' ')} ${extra}`);
}

/** Conditions a search can ask for instead of a kind of building. */
const CONDITIONS: ReadonlyArray<{ label: string; asks: (words: readonly string[]) => boolean; keep: (b: PlacedBuilding, city: CityState, utilities: () => ReturnType<typeof evaluateCityUtilities>) => boolean }> = [
  {
    label: 'buildings without power',
    asks: w => w.includes('unpowered') || (w.some(x => x === 'without' || x === 'no') && w.some(x => x === 'power' || x === 'electricity')) || w.includes('blackout'),
    keep: (b, _, u) => { const s = u().buildings.get(b.id); return !!s && s.powerDemandMW > 0 && !s.powered; },
  },
  {
    label: 'buildings without water',
    asks: w => w.includes('dry') || w.includes('unwatered') || (w.some(x => x === 'without' || x === 'no') && w.includes('water')),
    keep: (b, _, u) => { const s = u().buildings.get(b.id); return !!s && s.waterDemandM3 > 0 && !s.watered; },
  },
  {
    label: 'buildings with sewage backed up',
    asks: w => w.includes('sewage') && w.some(x => x === 'backed' || x === 'without' || x === 'no' || x === 'undrained'),
    keep: (b, _, u) => { const s = u().buildings.get(b.id); return !!s && s.sewageOutputM3 > 0 && !s.drained; },
  },
  {
    label: 'empty lots',
    asks: w => w.some(x => x === 'empty' || x === 'vacant' || x === 'undeveloped' || x === 'unbuilt'),
    keep: b => isZone(b.type) && !b.developmentLevel && !b.farm,
  },
  {
    label: 'buildings under construction',
    asks: w => w.includes('construction'),
    keep: (b, city) => isUnderConstruction(b, city.clock?.gameTimeMs ?? 0),
  },
];

function placeOf(b: PlacedBuilding): AgentPlace {
  const def = BUILDING_DEFS[b.type];
  if (isZone(b.type)) {
    const density = b.density && b.type !== BuildingType.ZONE_AGRICULTURE ? `${b.density === ZoneDensity.HIGH ? 'high' : b.density === ZoneDensity.LOW ? 'low' : 'medium'}-density ` : '';
    const grown = b.developmentLevel ? ` (level ${b.developmentLevel})` : ' (empty)';
    return { name: `${density}${def.label.replace(/ Zone$/, '').toLowerCase()} lot${grown}`, at: b.position };
  }
  return { name: def.label, at: b.position, id: b.id };
}

/**
 * The buildings of a town that answer to `what`: a kind of building ("police stations", "power
 * plants", "homes"), the developed lots of a zone, or a condition ("unpowered buildings", "empty
 * lots"). Null when nothing in the game answers to those words; an empty list when the town has none.
 */
export function findInTown(city: CityState, what: string): AgentFinding | null {
  const words = searchWords(what);
  if (!words.length) return null;
  let utilities: ReturnType<typeof evaluateCityUtilities> | undefined;
  const lazyUtilities = () => (utilities ??= evaluateCityUtilities(city));
  const condition = CONDITIONS.find(c => c.asks(words));
  if (condition) {
    return { label: condition.label, places: city.buildings.filter(b => condition.keep(b, city, lazyUtilities)).map(placeOf) };
  }
  const types = (Object.keys(BUILDING_DEFS) as BuildingType[]).filter(type => wordsMatch(words, typeWords(type)));
  if (!types.length) return null;
  // A zone asked for by name lists everything zoned; asked for as homes or shops, what has grown there.
  const grownOnly = !words.some(w => w === 'lot' || w === 'zone' || w === 'zoned' || w === 'residential' || w === 'commercial' || w === 'industrial');
  const wanted = new Set<string>(types);
  const places = city.buildings
    .filter(b => wanted.has(b.type) && (!grownOnly || !isZone(b.type) || (b.developmentLevel ?? 0) > 0 || !!b.farm))
    .filter(b => !isRoadDrivable(b.type) || words.some(w => w === 'road' || w === 'street' || w === 'avenue' || w === 'highway'))
    .map(placeOf);
  const label = types.length === 1 ? BUILDING_DEFS[types[0]].label.toLowerCase() : what.trim().toLowerCase();
  return { label, places };
}

/** The places a search found, nearest `near` first, else north to south and west to east. */
export function sortPlaces(places: readonly AgentPlace[], near?: Position): AgentPlace[] {
  return near
    ? [...places].sort((a, b) => Math.hypot(a.at.x - near.x, a.at.z - near.z) - Math.hypot(b.at.x - near.x, b.at.z - near.z))
    : [...places].sort((a, b) => a.at.z - b.at.z || a.at.x - b.at.x);
}

/** A search's result in a line for the chat (and the model): how many, and where, nearest `near` first. */
export function describeFinding(finding: AgentFinding, near?: Position): string {
  const { places } = finding;
  if (!places.length) return `No ${finding.label} in town`;
  const sorted = sortPlaces(places, near);
  const names = new Set(sorted.map(p => p.name));
  const listed = sorted.slice(0, MAX_LISTED_PLACES).map(p =>
    `${names.size > 1 ? `${p.name} ` : ''}at (${p.at.x},${p.at.z})${p.id ? ` [${p.id}]` : ''}`);
  const more = sorted.length > MAX_LISTED_PLACES ? `, and ${sorted.length - MAX_LISTED_PLACES} more` : '';
  return `${places.length} ${finding.label}: ${listed.join(', ')}${more}`;
}

// ── Reports ──────────────────────────────────────────────────

export type AgentReportTopic = 'overview' | 'budget' | 'people' | 'utilities' | 'services' | 'demand' | 'loans' | 'townhall';
export const AGENT_REPORT_TOPICS: readonly AgentReportTopic[] = ['overview', 'budget', 'people', 'utilities', 'services', 'demand', 'loans', 'townhall'];

const TOPIC_NAMES: Readonly<Record<string, AgentReportTopic>> = {
  summary: 'overview', general: 'overview', all: 'overview', status: 'overview', state: 'overview', report: 'overview',
  finance: 'budget', finances: 'budget', money: 'budget', income: 'budget', expenses: 'budget', spending: 'budget', taxes: 'budget', treasury: 'budget',
  population: 'people', residents: 'people', happiness: 'people', jobs: 'people', employment: 'people', labor: 'people', labour: 'people', citizens: 'people',
  power: 'utilities', electricity: 'utilities', water: 'utilities', sewage: 'utilities',
  coverage: 'services', police: 'services', fire: 'services', health: 'services', education: 'services', schools: 'services', safety: 'services',
  growth: 'demand', zoning: 'demand',
  debt: 'loans', credit: 'loans', borrowing: 'loans',
  cityhall: 'townhall', hall: 'townhall', staff: 'townhall', agenda: 'townhall', goals: 'townhall', administration: 'townhall', council: 'townhall', office: 'townhall',
};

export function readReportTopic(value: unknown): AgentReportTopic | null {
  const name = String(value ?? '').toLowerCase().replace(/[^a-z]/g, '');
  if (!name) return 'overview';
  return (AGENT_REPORT_TOPICS as readonly string[]).includes(name) ? name as AgentReportTopic : TOPIC_NAMES[name] ?? null;
}

/** A report on one side of the town, in one line of figures. `townhall` is the administration's own, made elsewhere: null here. */
export function townReport(city: CityState, topic: AgentReportTopic): string | null {
  const r = city.resources;
  const year = (perTick: number) => formatMoney(Math.round(perTick * BUDGET_YEAR_TICKS));
  const pct = (part: number, whole: number) => whole > 0 ? `${Math.round((part / whole) * 100)}%` : 'n/a';
  switch (topic) {
    case 'townhall':
      return null;
    case 'overview':
      return [townReport(city, 'people'), townReport(city, 'budget'), townReport(city, 'utilities')].join(' | ');
    case 'budget': {
      const tax = calculateTaxBreakdown(city);
      const spent = calculateExpenseBreakdown(city);
      const loans = calculateLoanPayments(r);
      const net = tax.total - spent.total - loans;
      return `Budget per year: treasury ${formatMoney(r.money)}; income ${year(tax.total)} (residents ${year(tax.residents)}, businesses ${year(tax.businesses)}, tourists ${year(tax.tourists)}, utility bills ${year(tax.utilityBills)}, aid ${year(tax.aid + tax.subsidy)}); `
        + `spending ${year(spent.total)} (utilities ${year(spent.utilities)}, safety ${year(spent.safety)}, civic ${year(spent.civic)}, roads ${year(spent.roads)}, residents' services ${year(spent.zones)})`
        + `${loans > 0 ? `; loan payments ${year(loans)}` : ''}; net ${net >= 0 ? '+' : ''}${year(net)}`;
    }
    case 'people': {
      const labor = calculateLaborStats(city);
      const jobless = Math.max(0, labor.workers - labor.employedLocally);
      return `People: ${r.population} residents, happiness ${Math.round(r.happiness)}/100; ${labor.jobs} jobs (${labor.commercialJobs} commercial, ${labor.industrialJobs} industrial), `
        + `${labor.workers} residents want work, ${labor.employedLocally} work in town, ${jobless} jobless, ${labor.commutersIn} commute in`;
    }
    case 'utilities': {
      const u = r.utilities;
      if (!u) return 'Utilities: no figures yet';
      return `Utilities: power ${Math.round(u.powerDemandMW)} of ${Math.round(u.powerGenerationMW)} MW used, ${u.unpoweredBuildings} buildings unpowered, ${u.brownoutBuildings} in brownout; `
        + `water ${Math.round(u.waterDemandM3)} of ${Math.round(u.waterSupplyM3)} m3, ${u.unwateredBuildings} without water; sewage ${Math.round(u.sewageDemandM3)} of ${Math.round(u.sewageCapacityM3)} m3, ${u.backedUpBuildings} backed up`;
    }
    case 'services': {
      const coverage = evaluateServiceCoverage(city);
      const total = coverage.totalResidents || coverage.totalZones;
      const covered = (s: typeof SERVICE_SERIES_ORDER[number]) => coverage.totalResidents ? coverage.series[s].coveredResidents : coverage.series[s].coveredZones;
      return `Services (share of ${coverage.totalResidents ? 'residents' : 'homes'} covered): ${SERVICE_SERIES_ORDER.map(s =>
        `${s} ${pct(covered(s), total)} from ${coverage.series[s].buildings} building${coverage.series[s].buildings === 1 ? '' : 's'}`).join(', ')}`
        + `${city.emergencies?.length ? `; ${city.emergencies.length} emergencies under way` : ''}`;
    }
    case 'demand': {
      const d = r.demand;
      const taxes = getEffectiveTaxRates(r);
      const lots = (type: BuildingType) => {
        const all = city.buildings.filter(b => b.type === type);
        return `${all.length} lots, ${all.filter(b => !b.developmentLevel).length} empty`;
      };
      const sign = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(2)}`;
      return `Demand (positive wants to grow): residential ${sign(d.residential)} at ${taxes.residential}% tax (${lots(BuildingType.ZONE_RESIDENTIAL)}), `
        + `commercial ${sign(d.commercial)} at ${taxes.commercial}% (${lots(BuildingType.ZONE_COMMERCIAL)}), industrial ${sign(d.industrial)} at ${taxes.industrial}% (${lots(BuildingType.ZONE_INDUSTRIAL)})`;
    }
    case 'loans': {
      const loans = r.loans ?? [];
      const credit = calculateCreditRating(city);
      return `Loans: ${loans.length ? loans.map(l => `${l.id} ${formatMoney(l.remaining)} left`).join(', ') : 'none'}; credit rating ${credit.rating}, can borrow ${formatMoney(getAvailableCredit(city))}`;
    }
  }
}
