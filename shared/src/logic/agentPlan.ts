import { BUILDING_DEFS, ZONE_DENSITY_COSTS } from '../constants/buildings.js';
import { LOAN_AMOUNT_STEP, LOAN_MIN_AMOUNT, LOAN_TERMS } from '../constants/economy.js';
import { BUDGET_YEAR_TICKS, formatMoney, getCurrencySymbol } from '../constants/money.js';
import { MAX_TAX_RATE, MIN_TAX_RATE } from '../constants/simulation.js';
import { getNextUpgradeTier, getUpgradeTierCost } from '../constants/upgrades.js';
import { BuildingType, ZoneDensity, isRoadDrivable, isRoundabout, isZone, type PlacedBuilding } from '../types/building.js';
import type { CityState } from '../types/city.js';
import type { Position } from '../types/grid.js';
import {
  MAX_AGENT_ROAD_CELLS, ROAD_KINDS, ROAD_KIND_TYPE, STREET_BLOCK_SIZES, openLandForStreets, planRoadRoute, planStreetBlock, quoteStreetRuns,
  type RoadKind, type StreetBlockSize, type StreetRun,
} from './agentRoads.js';
import {
  AGENT_REPORT_TOPICS, AGENT_SHAPES, MAX_AGENT_SHAPE_CELLS, describeFinding, findInTown, readReportTopic, readShape, shapeCells, shapeSize, sortPlaces,
  townReport, type AgentFinding, type AgentPlace, type AgentReportTopic, type AgentShape,
} from './agentLookups.js';
import { isBuildingAllowedInEra, type CityEra } from '../types/culture.js';
import { MAINTENANCE_CATEGORIES, categoriesInEra, type MaintenanceCategory, type MaintenancePlan } from './autoMaintain.js';
import { calculateCreditRating, getAvailableCredit } from './loans.js';
import { canPlaceBuilding, getEffectiveSize } from './placement.js';
import { isGeneratorBuilding } from './utilities.js';
import { planZoneStreets } from './zoneStreets.js';
import { calculateNetIncome, getEffectiveTaxRates } from './resources.js';

/*
 * The game's side of an AI mayor: what a language model is told about a town, the plan it
 * answers with, and how that plan is checked and carried out. The model never touches the
 * grid cell by cell: the heavy lifting (power lines, pipes, siting services) stays with the
 * Auto maintain planner, which the model steers by category and budget.
 */

// ── Plan ─────────────────────────────────────────────────────

export type AgentStep =
  /** Runs Auto maintain for these categories, spending up to `budgetShare` of the treasury. */
  | { op: 'maintain'; categories: MaintenanceCategory[]; budgetShare: number; modernize?: boolean; why?: string }
  | { op: 'setTaxes'; residential?: number; commercial?: number; industrial?: number; why?: string }
  | { op: 'takeLoan'; amount: number; termDays: number; why?: string }
  | { op: 'repayLoan'; loanId: string; why?: string }
  | { op: 'upgrade'; buildingId: string; why?: string }
  /** Places one building on the open roadside site nearest `near` (or the middle of town). */
  | { op: 'build'; type: BuildingType; near?: Position; why?: string }
  | { op: 'setPumpLevel'; buildingId: string; level: number; why?: string }
  /**
   * Zones up to `lots` empty roadside cells of one kind, nearest `near` (the middle of town by default).
   * With a `shape`, zones the open land that shape covers around `near` instead, streets included.
   */
  | {
    op: 'zone'; kind: AgentZoneKind; lots: number; density: ZoneDensity; near?: Position;
    shape?: AgentShape; radius?: number; inner?: number; width?: number; height?: number; why?: string;
  }
  /** Lays a road (a street unless `kind` says otherwise) from `from` (the nearest paved road by default) to `to`. */
  | { op: 'road'; to: Position; from?: Position; kind?: RoadKind; why?: string }
  /** Lays out a new block of streets on the open land nearest `near`. */
  | { op: 'streets'; near: Position; size: StreetBlockSize; why?: string }
  | { op: 'wait'; why?: string }
  | AgentLookupStep
  | AgentOfficeStep;

/**
 * Steps that look rather than act: carried out at once, even for an advisor, and their answers
 * go back to the model so it can tell the player (see `agentLookupFollowUp`).
 */
export type AgentLookupStep =
  /** Lists the buildings answering to `what` ("barber shops", "police stations", "unpowered buildings"), nearest `near` first. */
  | { op: 'find'; what: string; near?: Position; why?: string }
  /** A report on one side of the town. */
  | { op: 'report'; topic: AgentReportTopic; why?: string };

/**
 * Steps that change the administration instead of the town: its long-term goals and its staff.
 * They are carried out by `AgentCommandTarget.office` (see agentStaff.ts), not by game commands.
 */
export type AgentOfficeStep =
  /** Adds a long-term goal to the agenda, owned by the mayor or a member of staff. */
  | { op: 'goal'; goal: string; owner?: string; why?: string }
  | { op: 'closeGoal'; goalId: string; outcome: 'done' | 'dropped'; why?: string }
  /** Creates a role under the mayor: another AI that takes turns within one department. */
  | { op: 'hire'; title: string; department: AgentDepartment; brief?: string; why?: string }
  | { op: 'dismiss'; staffId: string; why?: string };

const OFFICE_OPS = ['goal', 'closeGoal', 'hire', 'dismiss'] as const;
const LOOKUP_OPS = ['find', 'report'] as const;
const TOWN_OPS = ['maintain', 'setTaxes', 'takeLoan', 'repayLoan', 'upgrade', 'build', 'setPumpLevel', 'zone', 'road', 'streets', 'wait', ...LOOKUP_OPS] as const;

export function isLookupStep(step: AgentStep): step is AgentLookupStep {
  return (LOOKUP_OPS as readonly string[]).includes(step.op);
}

export type AgentOp = AgentStep['op'];

export type AgentZoneKind = 'residential' | 'commercial' | 'industrial';
const ZONE_KINDS: readonly AgentZoneKind[] = ['residential', 'commercial', 'industrial'];
const ZONE_TYPE_OF: Record<AgentZoneKind, BuildingType> = {
  residential: BuildingType.ZONE_RESIDENTIAL,
  commercial: BuildingType.ZONE_COMMERCIAL,
  industrial: BuildingType.ZONE_INDUSTRIAL,
};
/** Most lots one `zone` step may paint. */
export const MAX_AGENT_ZONE_LOTS = 40;
/** How far from a paved road a lot may be and still be reached (as with Auto maintain). */
const ZONE_ROAD_REACH = 2;

export interface AgentPlan {
  summary: string;
  steps: AgentStep[];
  /** What the model was thinking, in its character's voice: shown in the city chat. */
  thought?: string;
  /** A line the model asks to be reminded of on its next turn. */
  note?: string;
}

/** Most steps one plan may carry: small models ramble, and a town changes under a long plan. */
export const MAX_AGENT_STEPS = 8;

/** What the model may place directly with `build`. Streets go through `road` and `streets`, zones through `zone`, conduits through `maintain`. */
export const AGENT_BUILDABLE: readonly BuildingType[] = [
  BuildingType.ENERGY_WIND_TURBINE, BuildingType.ENERGY_SOLAR_FARM, BuildingType.ENERGY_DIESEL_GENERATOR, BuildingType.ENERGY_COAL_PLANT, BuildingType.ENERGY_NUCLEAR_PLANT,
  BuildingType.WATER_TOWER, BuildingType.WATER_PUMP_STATION, BuildingType.WATER_TREATMENT,
  BuildingType.SEWAGE_PUMP_STATION, BuildingType.WATER_SEWAGE_PLANT,
  BuildingType.POLICE_STATION, BuildingType.POLICE_HQ, BuildingType.FIRE_STATION, BuildingType.FIRE_HQ,
  BuildingType.HEALTH_CLINIC, BuildingType.HEALTH_HOSPITAL,
  BuildingType.EDU_ELEMENTARY, BuildingType.EDU_HIGH_SCHOOL, BuildingType.EDU_LIBRARY, BuildingType.EDU_UNIVERSITY,
  BuildingType.PARK, BuildingType.ART_SCULPTURE_PARK, BuildingType.ART_GALLERY, BuildingType.ART_THEATER,
  BuildingType.TRANS_BUS_DEPOT, BuildingType.GOV_CITY_HALL, BuildingType.TOUR_MUSEUM, BuildingType.TOUR_LANDMARK,
];
const BUILDABLE = new Set<string>(AGENT_BUILDABLE);
const ROAD_CELLS_WIDE: Record<RoadKind, number> = { street: 1, avenue: 2, highway: 3 };

/** The buildings of a list that a town's era has, and has a use for. */
function buildableInEra(types: readonly BuildingType[], era?: CityEra): BuildingType[] {
  const powered = era?.eraRules?.requiresPower !== false;
  return types.filter(type => isBuildingAllowedInEra(type, era) && (powered || !isGeneratorBuilding(type)));
}

/** What a member of the mayor's staff looks after: the commands, upkeep categories and buildings within their remit. */
export type AgentDepartment = 'finance' | 'utilities' | 'planning' | 'services';

export const AGENT_DEPARTMENTS: Readonly<Record<AgentDepartment, {
  label: string;
  does: string;
  ops: readonly AgentOp[];
  categories: readonly MaintenanceCategory[];
  builds: readonly BuildingType[];
}>> = {
  finance: {
    label: 'Finance', does: 'taxes and loans',
    ops: ['setTaxes', 'takeLoan', 'repayLoan'], categories: [], builds: [],
  },
  utilities: {
    label: 'Utilities', does: 'power, water and sewage',
    ops: ['maintain', 'build', 'upgrade', 'setPumpLevel'], categories: ['power', 'water', 'sewage'],
    builds: [
      BuildingType.ENERGY_WIND_TURBINE, BuildingType.ENERGY_SOLAR_FARM, BuildingType.ENERGY_DIESEL_GENERATOR, BuildingType.ENERGY_COAL_PLANT, BuildingType.ENERGY_NUCLEAR_PLANT,
      BuildingType.WATER_TOWER, BuildingType.WATER_PUMP_STATION, BuildingType.WATER_TREATMENT,
      BuildingType.SEWAGE_PUMP_STATION, BuildingType.WATER_SEWAGE_PLANT,
    ],
  },
  planning: {
    label: 'Planning', does: 'roads, streets, zoning and transport',
    ops: ['maintain', 'zone', 'road', 'streets', 'build', 'upgrade'], categories: ['zoning', 'zones'],
    builds: [BuildingType.TRANS_BUS_DEPOT],
  },
  services: {
    label: 'Services', does: 'police, fire, health, schools, culture and parks',
    ops: ['maintain', 'build', 'upgrade'], categories: ['police', 'fire', 'health', 'education', 'culture', 'parks'],
    builds: [
      BuildingType.POLICE_STATION, BuildingType.POLICE_HQ, BuildingType.FIRE_STATION, BuildingType.FIRE_HQ,
      BuildingType.HEALTH_CLINIC, BuildingType.HEALTH_HOSPITAL,
      BuildingType.EDU_ELEMENTARY, BuildingType.EDU_HIGH_SCHOOL, BuildingType.EDU_LIBRARY, BuildingType.EDU_UNIVERSITY,
      BuildingType.PARK, BuildingType.ART_SCULPTURE_PARK, BuildingType.ART_GALLERY, BuildingType.ART_THEATER,
      BuildingType.GOV_CITY_HALL, BuildingType.TOUR_MUSEUM, BuildingType.TOUR_LANDMARK,
    ],
  },
};
const DEPARTMENTS = Object.keys(AGENT_DEPARTMENTS) as AgentDepartment[];

/** Most staff a mayor may have, and most goals open at once: what a small model's context has room for. */
export const MAX_AGENT_STAFF = 4;
export const MAX_AGENT_GOALS = 5;

/** JSON schema of a plan, for engines that can hold their output to one. */
export const AGENT_PLAN_SCHEMA = {
  type: 'object',
  properties: {
    // First, so a model held to the schema thinks before it commits to steps.
    thought: { type: 'string' },
    summary: { type: 'string' },
    note: { type: 'string' },
    steps: {
      type: 'array',
      maxItems: MAX_AGENT_STEPS,
      items: {
        type: 'object',
        properties: {
          op: { type: 'string', enum: [...TOWN_OPS, ...OFFICE_OPS] },
          why: { type: 'string' },
          categories: { type: 'array', items: { type: 'string', enum: [...MAINTENANCE_CATEGORIES] } },
          budgetShare: { type: 'number' },
          modernize: { type: 'boolean' },
          residential: { type: 'integer' },
          commercial: { type: 'integer' },
          industrial: { type: 'integer' },
          amount: { type: 'number' },
          termDays: { type: 'integer' },
          loanId: { type: 'string' },
          buildingId: { type: 'string' },
          type: { type: 'string', enum: [...AGENT_BUILDABLE] },
          near: { type: 'object', properties: { x: { type: 'integer' }, z: { type: 'integer' } }, required: ['x', 'z'] },
          to: { type: 'object', properties: { x: { type: 'integer' }, z: { type: 'integer' } }, required: ['x', 'z'] },
          from: { type: 'object', properties: { x: { type: 'integer' }, z: { type: 'integer' } }, required: ['x', 'z'] },
          size: { type: 'string', enum: [...STREET_BLOCK_SIZES] },
          kind: { type: 'string', enum: [...new Set([...ZONE_KINDS, ...ROAD_KINDS])] },
          level: { type: 'integer' },
          lots: { type: 'integer' },
          density: { type: 'string', enum: Object.values(ZoneDensity) },
          shape: { type: 'string', enum: [...AGENT_SHAPES] },
          radius: { type: 'integer' },
          inner: { type: 'integer' },
          width: { type: 'integer' },
          height: { type: 'integer' },
          what: { type: 'string' },
          topic: { type: 'string', enum: [...AGENT_REPORT_TOPICS] },
          goal: { type: 'string' },
          owner: { type: 'string' },
          goalId: { type: 'string' },
          outcome: { type: 'string', enum: ['done', 'dropped'] },
          title: { type: 'string' },
          department: { type: 'string', enum: DEPARTMENTS },
          brief: { type: 'string' },
          staffId: { type: 'string' },
        },
        required: ['op'],
      },
    },
  },
  required: ['summary', 'steps'],
} as const;

// ── What the model is told ───────────────────────────────────

export type AgentMode = 'advisor' | 'autopilot';

/** What else looks after the town, so the model knows what it can leave alone. */
export interface AgentContext {
  /** Categories the built-in Auto maintain runs by itself meanwhile, if any. */
  autoMaintain?: readonly MaintenanceCategory[] | null;
  /** Whether a plan that builds is followed by Auto maintain connecting it (`AgentLimits.connectBuilt`). */
  connectBuilt?: boolean;
  /** Who the model is in the town's administration. Left out, it is a nameless planner with every town command. */
  seat?: AgentSeat;
  /** The town's era, whose missing buildings the model is not offered. */
  era?: CityEra;
}

/** A place in a town's administration: the mayor, or a member of staff with one department. */
export interface AgentSeat {
  /** Who the model is and how it behaves, in the second person: the opening of its instructions. */
  intro: string;
  /** Staff have their department's commands; the mayor has them all, and runs the office too. */
  department?: AgentDepartment;
}

/** The commands a seat may use: every town command for the mayor, a department's for its staff. */
export function seatOps(seat?: AgentSeat): readonly AgentOp[] {
  if (!seat) return TOWN_OPS;
  if (!seat.department) return [...TOWN_OPS, ...OFFICE_OPS];
  return [...AGENT_DEPARTMENTS[seat.department].ops, 'closeGoal', 'wait', ...LOOKUP_OPS];
}

/** The rules of the game for the model: its role, the ops it may use, and the shape of its answer. */
export function agentSystemPrompt(mode: AgentMode, context: AgentContext = {}): string {
  const powered = context.era?.eraRules?.requiresPower !== false;
  const utilities = powered ? 'power, water and sewage' : 'water and sewage';
  const roadCost = (kind: RoadKind) => `${kind} ${shortMoney(BUILDING_DEFS[ROAD_KIND_TYPE[kind]].cost)}`;
  const background = context.autoMaintain?.length
    ? `\n- Auto maintain also runs by itself every so often for: ${context.autoMaintain.join(', ')}. Leave routine upkeep to it; use "maintain" only to push a category harder now.`
    : '';
  const follow = context.connectBuilt !== false
    ? `\n- After a plan that builds, zones or lays roads, Auto maintain connects ${utilities} and covers police and fire there by itself, within the spending limit.`
    : `\n- Nothing connects what you build unless you add a "maintain" step for ${utilities} after it.`;
  const department = context.seat?.department ? AGENT_DEPARTMENTS[context.seat.department] : null;
  const ops = new Set(seatOps(context.seat));
  const builds = buildableInEra(department?.builds ?? AGENT_BUILDABLE, context.era);
  if (!builds.length) ops.delete('build');
  const roadKinds = ROAD_KINDS.filter(kind => isBuildingAllowedInEra(ROAD_KIND_TYPE[kind], context.era));
  const buildable = builds.map(t => `${t} (${shortMoney(BUILDING_DEFS[t].cost)})`).join(', ');
  const categories = categoriesInEra(department?.categories ?? MAINTENANCE_CATEGORIES, context.era);
  const commands: Array<[AgentOp, string]> = [
    ['maintain', `{"op":"maintain","categories":[...],"budgetShare":0.5,"modernize":true}
  Runs the built-in Auto maintain planner, which lays ${powered ? 'power lines and pipes' : 'pipes'}, sites services and zones land by itself, spending at most budgetShare (0.05-1) of the treasury. The best tool for infrastructure.
  categories: ${categories.map(c => c === 'zoning' ? 'zoning (zone new land for demand)' : c === 'zones' ? 'zones (upgrade fully grown lots to higher density)' : c).join(', ')}.`],
    ['setTaxes', `{"op":"setTaxes","residential":9,"commercial":9,"industrial":9}  Integers ${MIN_TAX_RATE}-${MAX_TAX_RATE}; any may be left out. Above 12 lowers growth and happiness.`],
    ['takeLoan', `{"op":"takeLoan","amount":5000000,"termDays":${LOAN_TERMS[0]?.days ?? 30}}  amount in ${getCurrencySymbol()}, at least ${LOAN_MIN_AMOUNT}, a multiple of ${LOAN_AMOUNT_STEP}. termDays from the report.`],
    ['repayLoan', '{"op":"repayLoan","loanId":"..."}  Repays a loan in full from the treasury.'],
    ['upgrade', '{"op":"upgrade","buildingId":"..."}  Upgrades a building from the Upgradable list.'],
    ['build', `{"op":"build","type":"${department ? builds[0] : 'police_station'}","near":{"x":32,"z":30}}  Places one building on open roadside land nearest "near". Follow it with a maintain step for ${powered ? 'power/water/sewage' : 'water/sewage'} so it gets connected. Types: ${buildable}.`],
    ['setPumpLevel', '{"op":"setPumpLevel","buildingId":"...","level":2}  Water and sewage works only.'],
    ['zone', `{"op":"zone","kind":"residential","lots":12,"density":"medium","near":{"x":32,"z":30}}  Zones up to ${MAX_AGENT_ZONE_LOTS} empty lots of one kind (residential, commercial or industrial) along paved roads nearest "near". density: low (${shortMoney(ZONE_DENSITY_COSTS.low)}/lot), medium (${shortMoney(ZONE_DENSITY_COSTS.medium)}), high (${shortMoney(ZONE_DENSITY_COSTS.high)}). Zone where demand is positive, keep industry away from homes, and follow it with a maintain step for ${powered ? 'power/water/sewage' : 'water/sewage'}.`],
    ['zone', `{"op":"zone","kind":"residential","shape":"ring","near":{"x":50,"z":30},"radius":7,"inner":3,"density":"low"}  Zones a SHAPE of open land centred on "near", with streets laid through it like the zone brush: ${AGENT_SHAPES.join(', ')} (a bagel or donut is a ring). radius is half its width in cells (1-20); inner is a ring's hole; a rectangle takes width and height. At most ${MAX_AGENT_SHAPE_CELLS} cells. Put it on open land a few cells from a road (see the report), or lay a "road" there first.`],
    ['road', `{"op":"road","to":{"x":50,"z":30},"kind":"street"}  Lays a road from the nearest paved road to "to", around buildings and water, at most ${MAX_AGENT_ROAD_CELLS} pieces. kind: ${roadKinds.map(kind => `${kind} (${ROAD_CELLS_WIDE[kind]})`).join(', ')}, by cells wide; cost per piece: ${roadKinds.map(roadCost).join(', ')}. Wider roads carry more traffic: use them for main roads between districts, streets for local access. Add "from":{"x":..,"z":..} to start somewhere else (it should be on a road, or the road is cut off).`],
    ['streets', `{"op":"streets","near":{"x":50,"z":30},"size":"medium"}  Lays out a new grid of streets (size small, medium or large: about 9, 13 or 17 cells square) on the open land nearest "near", joined to a paved road within a few cells. Follow it with "zone" there. If no road is near, run a "road" step there first.`],
    ['goal', `{"op":"goal","goal":"Reach 5,000 residents on clean power","owner":"mayor"}  Adds a long-term goal to the AGENDA, which you and your staff then work towards turn after turn. owner: "mayor" or a staff id. At most ${MAX_AGENT_GOALS} open goals.`],
    ['closeGoal', `{"op":"closeGoal","goalId":"g1","outcome":"done"}  Closes ${department ? 'one of your goals' : 'a goal'} from the AGENDA: "done" when the report shows it is met, "dropped" when it no longer makes sense.`],
    ['hire', `{"op":"hire","title":"Treasurer","department":"finance","brief":"Get income positive, then repay the loans"}  Creates a role under you: another AI with its own character, who takes turns after you and acts only within its department. You choose the title and the brief. Departments: ${DEPARTMENTS.map(d => `${d} (${AGENT_DEPARTMENTS[d].does})`).join(', ')}. At most ${MAX_AGENT_STAFF} staff. Hire when a goal needs steady attention.`],
    ['dismiss', '{"op":"dismiss","staffId":"s1"}  Lets a member of staff go.'],
    ['find', '{"op":"find","what":"barber shops"}  Lists where things are in town, with ids: any kind of building ("police stations", "power plants", "parks"), shops ("barber shops", "tattoo parlours", "car dealerships", "laundromats"), homes or businesses, or "unpowered buildings", "buildings without water", "empty lots". Add "near" to list the nearest first.'],
    ['report', `{"op":"report","topic":"budget"}  Fetches a report from the town hall: ${AGENT_REPORT_TOPICS.join(', ')}. Use it when the player asks for figures or reports.`],
    ['wait', '{"op":"wait"}  Do nothing this time.'],
  ];
  const intro = context.seat?.intro
    ?? 'You are the mayor\'s AI planner in CityZen, a city-building game. You read a report on one town and answer with a short plan of game commands.';
  const answer = context.seat
    ? '{"thought":"...","summary":"one sentence","note":"...","steps":[...]}. "thought" is your message to the town\'s group chat: what you make of the situation and what you are about to do, in your own voice, one to three sentences. "note" is optional: one line you want to be reminded of on your next turn.'
    : '{"summary":"one sentence","steps":[...]}.';
  const office = !context.seat ? ''
    : department
      ? `\n- You act only within ${department.label.toLowerCase()} (${department.does}). Work on the AGENDA goals that are yours, oldest first, and follow your brief.\n- What the player says in the GROUP CHAT is an order: follow the latest one that concerns you.`
      : '\n- Think long term: keep an AGENDA of goals that take many turns, and each turn take the steps that move the oldest open goal forward. Close goals that are met.\n- What the player says in the GROUP CHAT is an order: follow the latest one, and turn lasting wishes into goals.';
  return `${intro}
${mode === 'advisor'
    ? 'You are ADVISING: the player reads your plan and decides whether to carry it out, so explain each step in "why".'
    : 'You are on AUTOPILOT: your plan is carried out at once, unreviewed. Be careful with money and only act when the report shows a need. When nothing is needed, answer with a single "wait" step.'}

COMMANDS (each step is one JSON object with "op", its fields, and a short "why"):
${commands.filter(([op]) => ops.has(op)).map(([, text]) => `- ${text}`).join('\n')}

RULES:
- Answer with ONE JSON object and nothing else: ${answer} At most ${MAX_AGENT_STEPS} steps, in the order to run them.
- Use only building ids, loan ids and categories that appear in the report.
- When the player asks a question (where, how many, show me, how is…), answer it: use "find" or "report" steps and you will be shown their results before you answer. Do only what the player asked.
- Coordinates are grid cells (x east, z south). New lots need a paved street within 2 cells: when demand is positive but zoning has no room, lay streets first.
- Utilities come first: ${powered ? 'unpowered, ' : ''}unwatered or undrained buildings do not grow.
- Keep net income positive. Do not borrow unless the treasury is low and income can repay it.
- Roads, zones and buildings are not enough on their own: lots grow only with ${powered ? 'power, ' : ''}water, sewage and services.${powered ? '' : ' There is no electricity in this era: nothing needs power.'}${follow}${background}${office}
- The ${context.seat ? 'player\'s' : 'mayor\'s'} instructions below take priority over general advice, within these rules.`;
}

/** The report on a town the model plans from. `survey` is an Auto maintain plan made with no budget limit. */
export function agentBriefing(city: CityState, survey?: MaintenancePlan | null): string {
  const r = city.resources;
  const lines: string[] = [];
  const zones = city.buildings.filter(b => isZone(b.type));
  const middle = zones.length ? centroid(zones) : { x: city.grid.length >> 1, z: city.grid.length >> 1 };
  lines.push(`TOWN "${city.name}" · tick ${city.tick} · grid ${city.grid.length}x${city.grid.length} · centre of town (${middle.x},${middle.z})`);
  const income = calculateNetIncome(city) * BUDGET_YEAR_TICKS;
  lines.push(`Money ${shortMoney(r.money)} · net income ${income >= 0 ? '+' : ''}${shortMoney(income)}/yr · population ${r.population} · happiness ${Math.round(r.happiness)}/100`);
  const taxes = getEffectiveTaxRates(r);
  const d = r.demand;
  lines.push(`Taxes R${taxes.residential} C${taxes.commercial} I${taxes.industrial} · demand residential ${signed(d.residential)}, commercial ${signed(d.commercial)}, industrial ${signed(d.industrial)} (positive = wants to grow)`);

  const loans = r.loans ?? [];
  const credit = calculateCreditRating(city);
  lines.push(`Loans: ${loans.length ? loans.map(l => `${l.id} ${shortMoney(l.remaining)} left`).join(', ') : 'none'} · credit ${credit.rating}, can borrow ${shortMoney(getAvailableCredit(city))} · loan terms (days): ${LOAN_TERMS.map(t => t.days).join(', ')}`);

  const u = r.utilities;
  if (u) {
    if (city.eraRules?.requiresPower !== false) lines.push(`Power ${round(u.powerDemandMW)}/${round(u.powerGenerationMW)} MW (${Math.round(u.powerLoadPct)}%), ${u.unpoweredBuildings} unpowered, ${u.brownoutBuildings} in brownout`);
    lines.push(`Water ${round(u.waterDemandM3)}/${round(u.waterSupplyM3)} m3 (${Math.round(u.waterLoadPct)}%), ${u.unwateredBuildings} without water · Sewage ${round(u.sewageDemandM3)}/${round(u.sewageCapacityM3)} m3 (${Math.round(u.sewageLoadPct)}%), ${u.backedUpBuildings} backed up`);
  }

  const kinds: Array<[string, BuildingType]> = [
    ['residential', BuildingType.ZONE_RESIDENTIAL], ['commercial', BuildingType.ZONE_COMMERCIAL], ['industrial', BuildingType.ZONE_INDUSTRIAL],
  ];
  lines.push(`Zoned lots: ${kinds.map(([label, type]) => {
    const lots = zones.filter(b => b.type === type);
    return `${label} ${lots.length} (${lots.filter(b => b.developmentLevel).length} built)`;
  }).join(', ')}`);

  const roads = city.buildings.filter(b => isRoadDrivable(b.type));
  if (roads.length) {
    const xs = roads.map(b => b.position.x), zs = roads.map(b => b.position.z);
    const open = openLandForStreets(city, middle);
    lines.push(`Roads: ${roads.length} cells, spanning x ${Math.min(...xs)}-${Math.max(...xs)}, z ${Math.min(...zs)}-${Math.max(...zs)} · open land for new streets: ${open.length ? open.map(o => `${o.side} (${o.at.x},${o.at.z})`).join(', ') : 'none near the roads'}`);
  } else {
    lines.push('Roads: none');
  }

  const facilities = new Map<string, number>();
  for (const b of city.buildings) if (BUILDABLE.has(b.type)) facilities.set(BUILDING_DEFS[b.type].label, (facilities.get(BUILDING_DEFS[b.type].label) ?? 0) + 1);
  lines.push(`Facilities: ${facilities.size ? [...facilities].map(([label, n]) => `${n}x ${label}`).join(', ') : 'none'}`);
  const emergencies = city.emergencies?.length ?? 0;
  if (emergencies) lines.push(`Active emergencies: ${emergencies}`);

  const upgradable = city.buildings
    .filter(b => BUILDABLE.has(b.type) && !b.construction)
    .flatMap(b => {
      const tier = getNextUpgradeTier(b);
      return tier ? [{ b, cost: getUpgradeTierCost(b.type, tier.tier), tier: tier.tier }] : [];
    })
    .sort((a, b) => a.cost - b.cost)
    .slice(0, 12);
  if (upgradable.length) {
    lines.push('Upgradable:');
    for (const { b, cost, tier } of upgradable) lines.push(`  ${b.id} ${BUILDING_DEFS[b.type].label} at (${b.position.x},${b.position.z}) to tier ${tier} for ${shortMoney(cost)}`);
  }

  if (survey) {
    lines.push('Auto maintain survey (what each category would do now, with no budget limit):');
    for (const [category, { cost, work, note }] of Object.entries(summarizeSurvey(survey))) {
      lines.push(`  ${category}: ${work ? `${shortMoney(cost)}: ${work}` : 'nothing needed'}${note ? ` (${note})` : ''}`);
    }
  }
  return lines.join('\n');
}

/** An Auto maintain plan as cost, work and planner notes per category, for the report. */
export function summarizeSurvey(plan: MaintenancePlan): Partial<Record<MaintenanceCategory, { cost: number; work: string; note?: string }>> {
  const out: Partial<Record<MaintenanceCategory, { cost: number; work: string; note?: string }>> = {};
  for (const category of MAINTENANCE_CATEGORIES) {
    const actions = plan.actions.filter(a => a.category === category);
    const note = plan.notes[category];
    if (!actions.length && !note) continue;
    const counts = new Map<string, number>();
    for (const a of actions) {
      const text = a.kind === 'place' ? BUILDING_DEFS[a.type].label
        : a.kind === 'import' ? `water deal with ${a.cityName}`
          : `${BUILDING_DEFS[a.type].label} ${a.kind}`;
      counts.set(text, (counts.get(text) ?? 0) + 1);
    }
    out[category] = {
      cost: actions.reduce((sum, a) => sum + a.cost, 0),
      work: [...counts].map(([text, n]) => `${n}x ${text}`).join(', '),
      ...(note ? { note } : {}),
    };
  }
  return out;
}

/** The whole conversation for one request. `instructions` is the player's scenario or goal, in their words. */
export function agentMessages(
  city: CityState, mode: AgentMode, instructions: string, survey?: MaintenancePlan | null, context: AgentContext = {},
): Array<{ role: 'system' | 'user'; content: string }> {
  const goal = instructions.trim() || 'Keep the town growing, served and solvent.';
  return [
    { role: 'system', content: agentSystemPrompt(mode, { ...context, era: city }) },
    { role: 'user', content: `MAYOR'S INSTRUCTIONS:\n${goal}\n\nREPORT:\n${agentBriefing(city, survey)}\n\nAnswer with the JSON plan.` },
  ];
}

/** Most of one lookup's answer the model is shown, so that several fit a small model's context. */
const LOOKUP_ANSWER_LENGTH = 900;

/**
 * What the model is told after its lookups ran: their answers, and to answer the player with
 * them. It goes after the model's first answer in the same conversation.
 */
export function agentLookupFollowUp(results: ReadonlyArray<{ step: AgentStep; ok: boolean; detail: string }>): string {
  const asked = (step: AgentStep) => step.op === 'find' ? `find "${step.what}"` : step.op === 'report' ? `${step.topic} report` : step.op;
  const lines = results.map(({ step, ok, detail }) => `- ${asked(step)}: ${ok ? '' : 'FAILED: '}${detail.slice(0, LOOKUP_ANSWER_LENGTH)}`);
  return `RESULTS OF YOUR LOOKUPS:
${lines.join('\n')}

Now answer the player in "thought" from these results: quote the figures and places they asked about. Add steps only for what the player asked to be done, and do not repeat the lookups. Answer with the JSON plan.`;
}

// ── Reading the answer ───────────────────────────────────────

export interface ParsedAgentPlan {
  plan: AgentPlan | null;
  /** Why steps were left out, or why there is no plan. */
  problems: string[];
}

/**
 * Reads a plan out of a model's answer. Tolerant of what small models do: thinking before the
 * answer, code fences, prose around the JSON, a bare list of steps. Steps that don't check out
 * are left out, each with the reason, rather than failing the whole plan.
 */
export function parseAgentPlan(raw: string): ParsedAgentPlan {
  const problems: string[] = [];
  const text = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/```(?:json)?/gi, '');
  let data: unknown;
  try {
    data = JSON.parse(extractJson(text) ?? '');
  } catch {
    return { plan: null, problems: ['The answer had no readable JSON plan'] };
  }
  const root = Array.isArray(data) ? { summary: '', steps: data } : data as Record<string, unknown>;
  const rawSteps = Array.isArray(root?.steps) ? root.steps : Array.isArray(root?.plan) ? root.plan : null;
  if (!rawSteps) return { plan: null, problems: ['The answer had no list of steps'] };

  const steps: AgentStep[] = [];
  rawSteps.forEach((value, i) => {
    if (steps.length >= MAX_AGENT_STEPS) {
      if (i === MAX_AGENT_STEPS) problems.push(`Only the first ${MAX_AGENT_STEPS} steps are used`);
      return;
    }
    const step = readStep(value);
    if (typeof step === 'string') problems.push(`Step ${i + 1}: ${step}`);
    else steps.push(step);
  });
  const line = (value: unknown, most: number) => {
    const text = typeof value === 'string' ? chatText(value) : '';
    return text ? text.slice(0, most) : undefined;
  };
  const summary = line(root.summary, 300) ?? '';
  // A model that thinks out loud before its answer said there what "thought" would have.
  const thought = line(root.thought ?? root.thoughts, 600) ?? line(/<think>([\s\S]*?)<\/think>/i.exec(raw)?.[1], 600);
  const note = line(root.note, 200);
  return { plan: { summary, steps, ...(thought ? { thought } : {}), ...(note ? { note } : {}) }, problems };
}

/**
 * What a model wrote for the chat, as plain words: markup and code fences taken out, and
 * nothing at all when it is JSON (a plan, or a draft of one) rather than something said.
 */
export function chatText(value: string): string {
  const text = value
    .replace(/```[a-z]*\n?/gi, '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ')
    .trim();
  if (/^[{[]/.test(text)) {
    try {
      JSON.parse(extractJson(text) ?? '');
      return '';
    } catch { /* Words that happen to start with a bracket. */ }
  }
  return text;
}

/** The first balanced {...} or [...] in the text. */
export function extractJson(text: string): string | null {
  const start = text.search(/[{[]/);
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') {
      if (--depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

/** A checked step, or why it was refused. */
function readStep(value: unknown): AgentStep | string {
  if (!value || typeof value !== 'object') return 'not an object';
  const s = value as Record<string, unknown>;
  const op = String(s.op ?? s.action ?? s.command ?? '');
  const why = typeof s.why === 'string' ? s.why.slice(0, 200) : typeof s.reason === 'string' ? s.reason.slice(0, 200) : undefined;
  const extra = why ? { why } : {};
  const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN);
  const point = (v: unknown): Position | null => {
    const p = v as Record<string, unknown> | undefined;
    const x = num(p?.x), z = num(p?.z);
    return Number.isFinite(x) && Number.isFinite(z) ? { x: Math.round(x), z: Math.round(z) } : null;
  };
  const id = (v: unknown) => (typeof v === 'string' || typeof v === 'number') && String(v).trim() ? String(v).trim() : null;

  switch (op) {
    case 'maintain': {
      const given = Array.isArray(s.categories) ? s.categories : typeof s.categories === 'string' ? s.categories.split(/[\s,]+/) : [];
      const categories = MAINTENANCE_CATEGORIES.filter(c => given.map(g => String(g).toLowerCase()).includes(c));
      if (!categories.length) return 'maintain needs at least one known category';
      let share = num(s.budgetShare ?? s.budget_share ?? 0.5);
      if (share > 1 && share <= 100) share /= 100; // "50" meaning 50%.
      if (!(share > 0)) return 'maintain needs a budgetShare above 0';
      return { op, categories, budgetShare: Math.min(1, share), ...(s.modernize === false ? { modernize: false } : {}), ...extra };
    }
    case 'setTaxes': {
      const rates: Partial<Record<'residential' | 'commercial' | 'industrial', number>> = {};
      for (const sector of ['residential', 'commercial', 'industrial'] as const) {
        const rate = num(s[sector]);
        if (Number.isFinite(rate)) rates[sector] = Math.round(Math.min(MAX_TAX_RATE, Math.max(MIN_TAX_RATE, rate)));
      }
      if (!Object.keys(rates).length) return 'setTaxes needs at least one rate';
      return { op, ...rates, ...extra };
    }
    case 'takeLoan': {
      const amount = Math.round(num(s.amount) / LOAN_AMOUNT_STEP) * LOAN_AMOUNT_STEP;
      if (!(amount >= LOAN_MIN_AMOUNT)) return `takeLoan needs an amount of at least ${LOAN_MIN_AMOUNT}`;
      const asked = num(s.termDays ?? s.term_days ?? s.term);
      const term = LOAN_TERMS.reduce((best, t) => Math.abs(t.days - asked) < Math.abs(best.days - asked) ? t : best, LOAN_TERMS[0]);
      return { op, amount, termDays: term.days, ...extra };
    }
    case 'repayLoan': {
      const loanId = id(s.loanId ?? s.loan_id ?? s.id);
      return loanId ? { op, loanId, ...extra } : 'repayLoan needs a loanId';
    }
    case 'upgrade': {
      const buildingId = id(s.buildingId ?? s.building_id ?? s.id);
      return buildingId ? { op, buildingId, ...extra } : 'upgrade needs a buildingId';
    }
    case 'build': {
      const type = String(s.type ?? s.building ?? '').toLowerCase();
      if (!BUILDABLE.has(type)) return `build cannot place "${type || 'nothing'}"`;
      const near = s.near as Record<string, unknown> | undefined;
      const x = num(near?.x ?? s.x), z = num(near?.z ?? s.z);
      return { op, type: type as BuildingType, ...(Number.isFinite(x) && Number.isFinite(z) ? { near: { x: Math.round(x), z: Math.round(z) } } : {}), ...extra };
    }
    case 'setPumpLevel': {
      const buildingId = id(s.buildingId ?? s.building_id ?? s.id);
      const level = Math.round(num(s.level ?? s.pumpLevel));
      if (!buildingId || !(level >= 1)) return 'setPumpLevel needs a buildingId and a level of 1 or more';
      return { op, buildingId, level, ...extra };
    }
    case 'zone': {
      const kind = String(s.kind ?? s.zone ?? s.type ?? '').toLowerCase().replace(/^zone_/, '') as AgentZoneKind;
      if (!ZONE_KINDS.includes(kind)) return `zone needs a kind: ${ZONE_KINDS.join(', ')}`;
      if (s.shape !== undefined && s.shape !== null && s.shape !== '') {
        const shape = readShape(s.shape);
        if (!shape) return `zone cannot take the shape "${String(s.shape)}": ${AGENT_SHAPES.join(', ')}`;
        const near = point(s.near ?? s.center ?? s.centre ?? s.at);
        if (!near) return 'a shaped zone needs a "near" centre';
        const asked = String(s.density ?? ZoneDensity.MEDIUM).toLowerCase();
        const density = (Object.values(ZoneDensity) as string[]).includes(asked) ? asked as ZoneDensity : ZoneDensity.MEDIUM;
        const size = shapeSize(shape, { radius: num(s.radius ?? s.size), inner: num(s.inner ?? s.hole ?? s.innerRadius), width: num(s.width), height: num(s.height ?? s.depth) });
        const sizes = shape === 'ring' ? { radius: size.radius, inner: size.inner }
          : shape === 'rectangle' || shape === 'square' ? { width: size.width, height: size.height } : { radius: size.radius };
        return { op, kind, lots: 0, density, near, shape, ...sizes, ...extra };
      }
      const lots = Math.round(num(s.lots ?? s.count ?? s.amount ?? 8));
      if (!(lots >= 1)) return 'zone needs at least 1 lot';
      const asked = String(s.density ?? ZoneDensity.MEDIUM).toLowerCase();
      const density = (Object.values(ZoneDensity) as string[]).includes(asked) ? asked as ZoneDensity : ZoneDensity.MEDIUM;
      const near = s.near as Record<string, unknown> | undefined;
      const x = num(near?.x ?? s.x), z = num(near?.z ?? s.z);
      return {
        op, kind, lots: Math.min(MAX_AGENT_ZONE_LOTS, lots), density,
        ...(Number.isFinite(x) && Number.isFinite(z) ? { near: { x: Math.round(x), z: Math.round(z) } } : {}), ...extra,
      };
    }
    case 'road': {
      const to = point(s.to ?? s.target ?? s.near);
      if (!to) return 'road needs a "to" point';
      const from = point(s.from ?? s.start);
      const asked = String(s.kind ?? s.type ?? s.road ?? 'street').toLowerCase().replace(/^road_/, '');
      if (!(ROAD_KINDS as readonly string[]).includes(asked)) return `road cannot be a "${asked}": ${ROAD_KINDS.join(', ')}`;
      const kind = asked as RoadKind;
      return { op, to, ...(from ? { from } : {}), ...(kind !== 'street' ? { kind } : {}), ...extra };
    }
    case 'streets': {
      const near = point(s.near ?? s.at ?? s.to);
      if (!near) return 'streets needs a "near" point';
      const asked = String(s.size ?? 'medium').toLowerCase();
      const size = (STREET_BLOCK_SIZES as readonly string[]).includes(asked) ? asked as StreetBlockSize : 'medium';
      return { op, near, size, ...extra };
    }
    case 'wait':
      return { op, ...extra };
    case 'find': {
      const what = typeof (s.what ?? s.query ?? s.type ?? s.kind) === 'string' ? String(s.what ?? s.query ?? s.type ?? s.kind).trim().slice(0, 80) : '';
      if (!what) return 'find needs "what" to look for';
      const near = point(s.near);
      return { op, what, ...(near ? { near } : {}), ...extra };
    }
    case 'report': {
      const topic = readReportTopic(s.topic ?? s.about ?? s.subject);
      return topic ? { op, topic, ...extra } : `report has no topic "${String(s.topic)}": ${AGENT_REPORT_TOPICS.join(', ')}`;
    }
    case 'goal': {
      const goal = typeof (s.goal ?? s.text) === 'string' ? String(s.goal ?? s.text).trim().slice(0, 160) : '';
      if (!goal) return 'goal needs the goal in words';
      const owner = id(s.owner);
      return { op, goal, ...(owner ? { owner } : {}), ...extra };
    }
    case 'closeGoal': {
      const goalId = id(s.goalId ?? s.goal_id ?? s.id);
      if (!goalId) return 'closeGoal needs a goalId';
      return { op, goalId, outcome: s.outcome === 'dropped' ? 'dropped' : 'done', ...extra };
    }
    case 'hire': {
      const title = typeof (s.title ?? s.role) === 'string' ? String(s.title ?? s.role).trim().slice(0, 40) : '';
      const department = String(s.department ?? '').toLowerCase() as AgentDepartment;
      if (!title) return 'hire needs a title';
      if (!DEPARTMENTS.includes(department)) return `hire needs a department: ${DEPARTMENTS.join(', ')}`;
      const brief = typeof s.brief === 'string' && s.brief.trim() ? s.brief.trim().slice(0, 200) : undefined;
      return { op, title, department, ...(brief ? { brief } : {}), ...extra };
    }
    case 'dismiss': {
      const staffId = id(s.staffId ?? s.staff_id ?? s.id);
      return staffId ? { op, staffId, ...extra } : 'dismiss needs a staffId';
    }
    default:
      return `unknown op "${op}"`;
  }
}

// ── Carrying it out ──────────────────────────────────────────

/** What the player allows an AI plan to do, whoever made it. */
export interface AgentLimits {
  /** Most of the treasury (0..1) one step may spend. */
  maxSpendShare: number;
  allowLoans: boolean;
  /** Placing buildings and zoning land. */
  allowBuild: boolean;
  allowTaxes: boolean;
  /** Turn down maintenance whose upkeep would leave the town losing money. */
  keepSolvent: boolean;
  /**
   * After a plan that builds, zones or lays roads, run Auto maintain to bring power, water and
   * sewage to it and cover it with police and fire, as Auto maintain does for its own zoning.
   */
  connectBuilt: boolean;
  /** The plan is a member of staff's: steps outside this department are turned down. */
  department?: AgentDepartment;
}

export const DEFAULT_AGENT_LIMITS: AgentLimits = {
  maxSpendShare: 0.6, allowLoans: false, allowBuild: true, allowTaxes: true, keepSolvent: true, connectBuilt: true,
};

/** What `connectBuilt` runs: what new streets, lots and buildings need before anything grows. */
export const AGENT_CONNECT_CATEGORIES: readonly MaintenanceCategory[] = ['power', 'water', 'sewage', 'police', 'fire'];
const CONSTRUCTION_OPS = new Set<AgentOp>(['build', 'zone', 'road', 'streets']);

/** How a town's commands are run: the same ones the game's own buttons send. */
export interface AgentCommandTarget {
  city(): CityState | null;
  command(op: string, args: Record<string, unknown>): { success: boolean; error?: string; cost?: number };
  unlimitedMoney: boolean;
  /** Carries out a step on the administration (goals, staff). Without it such steps are turned down. */
  office?(step: AgentOfficeStep): { ok: boolean; detail: string };
  /** Places only the client knows (what trade a shop is in), or null to search the town's buildings. */
  find?(what: string): AgentFinding | null;
  /** Reports only the client can make (the town hall's), or null for the game's own. */
  report?(topic: AgentReportTopic): string | null;
}

export interface AgentStepResult {
  step: AgentStep;
  ok: boolean;
  detail: string;
  /** Added by the executor rather than asked for by the model (the `connectBuilt` follow-up). */
  automatic?: true;
  /** What a `find` step found, in the order its detail lists them: for showing on the map. */
  places?: AgentPlace[];
}

/** Runs a plan's steps in order against the live town, each checked against `limits`. One failing step doesn't stop the rest. */
export function executeAgentPlan(plan: AgentPlan, target: AgentCommandTarget, limits: AgentLimits = DEFAULT_AGENT_LIMITS): AgentStepResult[] {
  const results: AgentStepResult[] = plan.steps.map(step => {
    const city = target.city();
    if (!city) return { step, ok: false, detail: 'The town is not available' };
    const outcome = runStep(step, city, target, limits);
    return { step, ...outcome };
  });

  // Roads, lots and buildings on their own don't grow a town: Auto maintain connects them, as it
  // does what it zones itself. Categories the plan already maintained after its last build are left out.
  let lastBuilt = -1;
  results.forEach((r, i) => { if (r.ok && CONSTRUCTION_OPS.has(r.step.op)) lastBuilt = i; });
  const city = target.city();
  if (limits.connectBuilt && lastBuilt >= 0 && city) {
    const done = new Set(results.slice(lastBuilt + 1).flatMap(r => r.ok && r.step.op === 'maintain' ? r.step.categories : []));
    const categories = AGENT_CONNECT_CATEGORIES.filter(c => !done.has(c));
    if (categories.length) {
      const step: AgentStep = { op: 'maintain', categories, budgetShare: limits.maxSpendShare, why: 'Connect and cover what this plan built' };
      // The follow-up is the game's own, so it is not held to the department of whoever built.
      results.push({ step, ...runStep(step, city, target, { ...limits, department: undefined }), automatic: true });
    }
  }
  return results;
}

function runStep(step: AgentStep, city: CityState, target: AgentCommandTarget, limits: AgentLimits): { ok: boolean; detail: string; places?: AgentPlace[] } {
  const money = city.resources.money;
  const allowance = target.unlimitedMoney ? Infinity : Math.max(0, money * limits.maxSpendShare);
  const done = (res: { success: boolean; error?: string }, text: string) =>
    res.success ? { ok: true, detail: text } : { ok: false, detail: res.error ?? 'Refused by the game' };
  const outside = limits.department && outsideDepartment(step, city, limits.department);
  if (outside) return { ok: false, detail: outside };
  if (step.op === 'zone' && step.shape) return zoneShape(step, city, target, allowance);

  switch (step.op) {
    case 'maintain': {
      const share = Math.min(step.budgetShare, limits.maxSpendShare);
      const budget = target.unlimitedMoney ? Number.MAX_SAFE_INTEGER : Math.floor(money * share);
      const res = target.command('maintain', {
        categories: step.categories, budget, modernize: step.modernize !== false, keepSolvent: limits.keepSolvent,
      });
      // CityRoom.applyMaintenancePlan's answer when the town already has all it needs: not a failure.
      if (!res.success && res.error === 'Nothing needs doing') return { ok: true, detail: `Auto maintain (${step.categories.join(', ')}): nothing needed` };
      return done(res, `Auto maintain (${step.categories.join(', ')}) started work worth ${formatMoney(res.cost ?? 0)}`);
    }
    case 'setTaxes': {
      if (!limits.allowTaxes) return { ok: false, detail: 'Tax changes are not allowed' };
      const { residential, commercial, industrial } = step;
      const taxRates = Object.fromEntries(Object.entries({ residential, commercial, industrial }).filter(([, v]) => v !== undefined));
      return done(target.command('tax', { taxRates }), `Taxes set to ${Object.entries(taxRates).map(([k, v]) => `${k} ${v}`).join(', ')}`);
    }
    case 'takeLoan':
      if (!limits.allowLoans) return { ok: false, detail: 'Loans are not allowed' };
      return done(target.command('loanTake', { amount: step.amount, termDays: step.termDays }), `Borrowed ${formatMoney(step.amount)} over ${step.termDays} days`);
    case 'repayLoan':
      return done(target.command('loanRepay', { loanId: step.loanId }), `Repaid loan ${step.loanId}`);
    case 'upgrade': {
      const building = city.buildings.find(b => b.id === step.buildingId);
      const tier = building && getNextUpgradeTier(building);
      if (!building || !tier) return { ok: false, detail: `No upgradable building ${step.buildingId}` };
      const cost = getUpgradeTierCost(building.type, tier.tier);
      if (cost > allowance) return { ok: false, detail: `${formatMoney(cost)} is over the spending limit` };
      return done(target.command('buildingUpgrade', { buildingId: building.id }), `Upgraded ${BUILDING_DEFS[building.type].label} to tier ${tier.tier}`);
    }
    case 'build': {
      if (!limits.allowBuild) return { ok: false, detail: 'Placing buildings is not allowed' };
      const { cost, label } = BUILDING_DEFS[step.type];
      if (!buildableInEra([step.type], city).length) return { ok: false, detail: `There is no ${label} in this era` };
      if (cost > allowance) return { ok: false, detail: `${label} at ${formatMoney(cost)} is over the spending limit` };
      const position = findBuildSite(city, step.type, step.near);
      if (!position) return { ok: false, detail: `No open roadside land for a ${label}` };
      return done(target.command('place', { position, type: step.type }), `Placed a ${label} at (${position.x},${position.z})`);
    }
    case 'zone': {
      if (!limits.allowBuild) return { ok: false, detail: 'Zoning is not allowed' };
      const perLot = ZONE_DENSITY_COSTS[step.density];
      const affordable = perLot > 0 ? Math.floor(allowance / perLot) : step.lots;
      if (affordable < 1) return { ok: false, detail: `A ${step.density} lot at ${formatMoney(perLot)} is over the spending limit` };
      const positions = findZoneLots(city, ZONE_TYPE_OF[step.kind], step.density, Math.min(step.lots, affordable), step.near);
      if (!positions.length) return { ok: false, detail: `No empty land beside a paved road to zone ${step.kind}` };
      const res = target.command('placeBatch', { type: ZONE_TYPE_OF[step.kind], density: step.density, positions });
      const where = step.near ? ` near (${step.near.x},${step.near.z})` : '';
      const short = positions.length < step.lots ? ` (of ${step.lots} asked)` : '';
      return done(res, `Zoned ${positions.length} ${step.density} ${step.kind} lot${positions.length === 1 ? '' : 's'}${short}${where}`);
    }
    case 'road': {
      if (!limits.allowBuild) return { ok: false, detail: 'Building roads is not allowed' };
      const kind = step.kind ?? 'street';
      if (!isBuildingAllowedInEra(ROAD_KIND_TYPE[kind], city)) return { ok: false, detail: `There is no ${kind} in this era` };
      const runs = planRoadRoute(city, step.to, step.from, kind);
      if (!runs) return { ok: false, detail: `No way for ${article(kind)} ${kind} to (${step.to.x},${step.to.z})` };
      if (!runs.length) return { ok: true, detail: `A road already reaches (${step.to.x},${step.to.z})` };
      const pieces = runs.reduce((n, r) => n + r.positions.length, 0);
      if (pieces > MAX_AGENT_ROAD_CELLS) return { ok: false, detail: `The ${kind} would take ${pieces} pieces, more than ${MAX_AGENT_ROAD_CELLS}` };
      return layStreets(runs, city, target, allowance, `${article(kind)} ${kind} to (${step.to.x},${step.to.z})`);
    }
    case 'streets': {
      if (!limits.allowBuild) return { ok: false, detail: 'Building roads is not allowed' };
      const runs = planStreetBlock(city, step.near, step.size);
      if (!runs) return { ok: false, detail: `No open land near (${step.near.x},${step.near.z}) within reach of a paved road` };
      return layStreets(runs, city, target, allowance, `a ${step.size} block of streets near (${step.near.x},${step.near.z})`);
    }
    case 'setPumpLevel':
      return done(target.command('buildingPumpLevel', { buildingId: step.buildingId, pumpLevel: step.level }), `Pump set to level ${step.level}`);
    case 'wait':
      return { ok: true, detail: 'Nothing to do' };
    case 'find': {
      const finding = target.find?.(step.what) ?? findInTown(city, step.what);
      if (!finding) return { ok: false, detail: `Nothing in the game is called "${step.what}"` };
      const places = sortPlaces(finding.places, step.near);
      return { ok: true, detail: describeFinding(finding, step.near), ...(places.length ? { places } : {}) };
    }
    case 'report': {
      const report = target.report?.(step.topic) ?? townReport(city, step.topic);
      return report ? { ok: true, detail: report } : { ok: false, detail: `No ${step.topic} report to give` };
    }
    case 'goal':
    case 'closeGoal':
    case 'hire':
    case 'dismiss':
      return target.office?.(step) ?? { ok: false, detail: 'This town has no administration to change' };
  }
}

/** Why a step is not a department's to take, if it is not. */
function outsideDepartment(step: AgentStep, city: CityState, id: AgentDepartment): string | null {
  const department = AGENT_DEPARTMENTS[id];
  const not = (what: string) => `${what} is not ${department.label.toLowerCase()}'s to decide`;
  if (step.op === 'wait' || step.op === 'closeGoal' || isLookupStep(step)) return null;
  if (!department.ops.includes(step.op)) return not(`"${step.op}"`);
  if (step.op === 'maintain') {
    const stray = step.categories.filter(c => !department.categories.includes(c));
    if (stray.length) return not(`Upkeep of ${stray.join(', ')}`);
  }
  const type = step.op === 'build' ? step.type
    : step.op === 'upgrade' || step.op === 'setPumpLevel' ? city.buildings.find(b => b.id === step.buildingId)?.type
    : undefined;
  if (type && !department.builds.includes(type)) return not(`A ${BUILDING_DEFS[type].label}`);
  return null;
}

/**
 * The open site for `type` nearest `near` (the middle of town by default): vacant land, or
 * zoned lots nothing has grown on, beside a road. Null when there is none.
 */
export function findBuildSite(city: CityState, type: BuildingType, near?: Position): Position | null {
  const size = city.grid.length;
  const { w, d } = getEffectiveSize(type);
  const zones = city.buildings.filter(b => isZone(b.type));
  const target = near ?? (zones.length ? centroid(zones) : { x: size >> 1, z: size >> 1 });
  const byId = new Map(city.buildings.map(b => [b.id, b]));
  const open = (x: number, z: number) => {
    const cell = city.grid[x]?.[z];
    if (!cell || cell.terrain || cell.railId) return false;
    if (!cell.buildingId) return true;
    const b = byId.get(cell.buildingId);
    return b !== undefined && isZone(b.type) && !b.developmentLevel;
  };
  const road = (x: number, z: number) => {
    const b = byId.get(city.grid[x]?.[z]?.buildingId ?? '');
    return b !== undefined && isRoadDrivable(b.type) && !isRoundabout(b.type);
  };

  const candidates: Array<{ x: number; z: number; score: number }> = [];
  for (let x = 0; x + w <= size; x++) {
    for (let z = 0; z + d <= size; z++) {
      let fits = true;
      for (let cx = x; cx < x + w && fits; cx++) for (let cz = z; cz < z + d && fits; cz++) fits = open(cx, cz);
      if (!fits) continue;
      let beside = false;
      for (let i = 0; i < w && !beside; i++) beside = road(x + i, z - 1) || road(x + i, z + d);
      for (let i = 0; i < d && !beside; i++) beside = road(x - 1, z + i) || road(x + w, z + i);
      if (!beside) continue;
      candidates.push({ x, z, score: Math.hypot(x + w / 2 - target.x, z + d / 2 - target.z) });
    }
  }
  candidates.sort((a, b) => a.score - b.score);
  // The game's own check is the slow part, so only the nearest few get it.
  for (const { x, z } of candidates.slice(0, 200)) {
    if (canPlaceBuilding(city.grid, { x, z }, type, city.resources, true, city.buildings).valid) return { x, z };
  }
  return null;
}

/** Paints a shaped zone in one stroke, its streets planned through it as the zone brush plans them. */
function zoneShape(
  step: Extract<AgentStep, { op: 'zone' }>, city: CityState, target: AgentCommandTarget, allowance: number,
): { ok: boolean; detail: string } {
  const shape = step.shape!;
  const centre = step.near ?? { x: city.grid.length >> 1, z: city.grid.length >> 1 };
  const size = city.grid.length;
  const what = `${article(shape)} ${shape} of ${step.density} ${step.kind} land around (${centre.x},${centre.z})`;
  const covered = shapeCells(shape, centre, step, size);
  if (covered.length > MAX_AGENT_SHAPE_CELLS) return { ok: false, detail: `${what[0].toUpperCase()}${what.slice(1)} covers ${covered.length} cells, more than ${MAX_AGENT_SHAPE_CELLS}: make it smaller` };
  // Open land only: what is built, water, rail and the map edge are left as they are.
  const cells = covered.filter(({ x, z }) => {
    const cell = city.grid[x][z];
    return x > 0 && z > 0 && x < size - 1 && z < size - 1 && !cell.buildingId && !cell.railId && cell.terrain !== 'water';
  });
  if (!cells.length) return { ok: false, detail: `No open land for ${what}` };
  const streets = planZoneStreets(city.grid, cells, city.buildings);
  const streetCells = new Set(streets.flatMap(s => s.positions.map(p => `${p.x},${p.z}`)));
  const lots = cells.filter(p => !streetCells.has(`${p.x},${p.z}`)).length;
  const cost = lots * ZONE_DENSITY_COSTS[step.density] + streetCells.size * BUILDING_DEFS[BuildingType.ROAD_STREET].cost;
  if (cost > allowance) return { ok: false, detail: `${what[0].toUpperCase()}${what.slice(1)} at about ${formatMoney(cost)} is over the spending limit` };

  const res = target.command('placeBatch', { type: ZONE_TYPE_OF[step.kind], density: step.density, positions: cells, streets: true });
  const after = target.city() ?? city;
  const byId = new Map(after.buildings.map(b => [b.id, b.type]));
  let zoned = 0, paved = 0;
  for (const { x, z } of cells) {
    const type = byId.get(after.grid[x]?.[z]?.buildingId ?? '');
    if (type === ZONE_TYPE_OF[step.kind]) zoned++;
    else if (type && isRoadDrivable(type)) paved++;
  }
  if (!zoned) return { ok: false, detail: res.error ?? `Could not zone ${what}` };
  const blocked = covered.length - cells.length;
  return {
    ok: true,
    detail: `Zoned ${what}: ${zoned} lots${paved ? ` and ${paved} street pieces` : ''}${blocked ? ` (${blocked} cells were already taken)` : ''}${res.error ? ` (some refused: ${res.error})` : ''}`,
  };
}

/** Checks, prices and sends street runs, one stroke each, as the road tool does. */
function layStreets(runs: readonly StreetRun[], city: CityState, target: AgentCommandTarget, allowance: number, what: string): { ok: boolean; detail: string } {
  const quote = quoteStreetRuns(city, runs);
  if (quote.problem) return { ok: false, detail: `Cannot lay ${what}: ${quote.problem}` };
  if (quote.cost > allowance) return { ok: false, detail: `${what[0].toUpperCase()}${what.slice(1)} at ${formatMoney(quote.cost)} is over the spending limit` };
  let error: string | undefined;
  for (const { type, orientation, positions } of runs) {
    const res = target.command('placeBatch', { type: type ?? BuildingType.ROAD_STREET, orientation, positions });
    if (!res.success || res.error) error ??= res.error;
  }
  // A stroke can be partly refused, so count what the town has now.
  const after = target.city() ?? city;
  const ids = new Map(after.buildings.map(b => [b.id, b.type]));
  const laid = runs.reduce((n, r) => n + r.positions.filter(({ x, z }) => {
    const id = after.grid[x]?.[z]?.buildingId;
    return id !== null && id !== undefined && ids.get(id) !== undefined && isRoadDrivable(ids.get(id)!);
  }).length, 0);
  if (!laid) return { ok: false, detail: error ?? 'Refused by the game' };
  const partly = laid < quote.cells ? ` (${quote.cells - laid} pieces refused${error ? `: ${error}` : ''})` : '';
  return { ok: true, detail: `Laid ${what}: ${laid} road pieces for about ${formatMoney(quote.cost)}${partly}` };
}

/**
 * Up to `count` empty cells for a zone of `type`, nearest `near` (the middle of town by default):
 * vacant flat land within reach of a paved road, as Auto maintain zones it.
 */
export function findZoneLots(city: CityState, type: BuildingType, density: ZoneDensity, count: number, near?: Position): Position[] {
  const size = city.grid.length;
  const zones = city.buildings.filter(b => isZone(b.type));
  const target = near ?? (zones.length ? centroid(zones) : { x: size >> 1, z: size >> 1 });
  const byId = new Map(city.buildings.map(b => [b.id, b]));
  const paved = (x: number, z: number) => {
    const b = byId.get(city.grid[x]?.[z]?.buildingId ?? '');
    return b !== undefined && isRoadDrivable(b.type) && b.type !== BuildingType.ROAD_DIRT && b.type !== BuildingType.ROAD_ROUNDABOUT_DIRT;
  };
  const reached = (x: number, z: number) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => {
    for (let i = 1; i <= ZONE_ROAD_REACH; i++) if (paved(x + dx * i, z + dz * i)) return true;
    return false;
  });

  const candidates: Array<{ x: number; z: number; score: number }> = [];
  for (let x = 0; x < size; x++) {
    for (let z = 0; z < size; z++) {
      const cell = city.grid[x][z];
      if (cell.buildingId || cell.terrain || cell.railId || !reached(x, z)) continue;
      candidates.push({ x, z, score: Math.hypot(x - target.x, z - target.z) });
    }
  }
  candidates.sort((a, b) => a.score - b.score);
  const lots: Position[] = [];
  for (const { x, z } of candidates) {
    if (lots.length >= count) break;
    if (canPlaceBuilding(city.grid, { x, z }, type, city.resources, true, city.buildings, density).valid) lots.push({ x, z });
  }
  return lots;
}

// ── Helpers ──────────────────────────────────────────────────

function article(word: string): string {
  return /^[aeiou]/i.test(word) ? 'an' : 'a';
}

function centroid(buildings: readonly PlacedBuilding[]): Position {
  return {
    x: Math.round(buildings.reduce((s, b) => s + b.position.x, 0) / buildings.length),
    z: Math.round(buildings.reduce((s, b) => s + b.position.z, 0) / buildings.length),
  };
}

function shortMoney(amount: number): string {
  const abs = Math.abs(amount);
  const sign = `${amount < 0 ? '-' : ''}${getCurrencySymbol()}`;
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `${sign}${Math.round(abs / 1e3)}K`;
  return `${sign}${Math.round(abs)}`;
}

function signed(n: number): string {
  return `${n >= 0 ? '+' : ''}${n.toFixed(2)}`;
}

function round(n: number): number {
  return Math.round(n * 10) / 10;
}
