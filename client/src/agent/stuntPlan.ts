/**
 * The Auto Stunt assistant's side of a conversation with the local language model:
 * surveys the city's empty buildable lots and road-adjacent entry points, formats a
 * compact map and briefing for the model, parses the model's stunt-course plan, and
 * compiles it into a continuous, drivable sequence of stunt pieces that strictly
 * respects empty lots and the city's budget. Pure, so it can be tested without a model.
 */
import {
  BUILDING_DEFS, BuildingType, HEADING_STEP, HEADINGS, MAX_STUNT_LEVEL, STUNT_PIECES,
  canPlaceBuilding, extractJson, getCurrencySymbol, isRoadDrivable, stuntExitHeading,
  type CityState, type Heading, type Position, type StuntType,
} from '@cityzen/shared';
import type { ChatMessage } from './llm.js';

export const MIN_STUNT_PIECES = 6;
export const MAX_STUNT_PIECES = 36;
export const MAX_SURVEY_SITES = 6;

export const STUNT_TOKENS = [
  'straight',
  'climb',
  'landing',
  'turn_left',
  'turn_right',
  'loop',
  'corkscrew',
  'wall_ride',
  'ramp',
] as const;

export type StuntToken = typeof STUNT_TOKENS[number];

const TOKEN_TO_TYPE: Record<StuntToken, StuntType> = {
  straight: BuildingType.STUNT_STRAIGHT,
  climb: BuildingType.STUNT_CLIMB,
  landing: BuildingType.STUNT_LANDING,
  turn_left: BuildingType.STUNT_TURN_LEFT,
  turn_right: BuildingType.STUNT_TURN_RIGHT,
  loop: BuildingType.STUNT_LOOP,
  corkscrew: BuildingType.STUNT_CORKSCREW,
  wall_ride: BuildingType.STUNT_WALL_RIDE,
  ramp: BuildingType.STUNT_RAMP,
};

const TYPE_TO_TOKEN: Record<StuntType, StuntToken> = {
  [BuildingType.STUNT_STRAIGHT]: 'straight',
  [BuildingType.STUNT_CLIMB]: 'climb',
  [BuildingType.STUNT_LANDING]: 'landing',
  [BuildingType.STUNT_TURN_LEFT]: 'turn_left',
  [BuildingType.STUNT_TURN_RIGHT]: 'turn_right',
  [BuildingType.STUNT_LOOP]: 'loop',
  [BuildingType.STUNT_CORKSCREW]: 'corkscrew',
  [BuildingType.STUNT_WALL_RIDE]: 'wall_ride',
  [BuildingType.STUNT_RAMP]: 'ramp',
};

const HIGH_SPEED_TOKENS = new Set<StuntToken>(['loop', 'corkscrew', 'wall_ride']);

const TOKEN_ALIASES: Record<string, StuntToken> = {
  straight: 'straight',
  stunt_straight: 'straight',
  flat: 'straight',
  deck: 'straight',
  climb: 'climb',
  stunt_climb: 'climb',
  up: 'climb',
  rise: 'climb',
  landing: 'landing',
  stunt_landing: 'landing',
  down: 'landing',
  descend: 'landing',
  drop: 'landing',
  turn_left: 'turn_left',
  stunt_turn_left: 'turn_left',
  left: 'turn_left',
  bank_left: 'turn_left',
  turn_right: 'turn_right',
  stunt_turn_right: 'turn_right',
  right: 'turn_right',
  bank_right: 'turn_right',
  loop: 'loop',
  stunt_loop: 'loop',
  corkscrew: 'corkscrew',
  stunt_corkscrew: 'corkscrew',
  wall_ride: 'wall_ride',
  stunt_wall_ride: 'wall_ride',
  wallride: 'wall_ride',
  wall: 'wall_ride',
  ramp: 'ramp',
  stunt_ramp: 'ramp',
  kicker: 'ramp',
  jump: 'ramp',
};

const cellKey = (x: number, z: number) => `${x},${z}`;

export interface StuntSite {
  id: string;
  start: Position;
  heading: Heading;
  /** True when a drivable road sits directly behind `start`, so cars can drive straight on. */
  fromRoad: boolean;
  /** Straight empty cells available immediately ahead (including `start`). */
  runway: number;
  /** Total empty lots in this connected empty-lot region. */
  regionSize: number;
  /** Bounding box of this connected region (inclusive). */
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  score: number;
}

export interface StuntArea {
  x: number;
  z: number;
  w: number;
  d: number;
}

export interface StuntSurvey {
  cityName: string;
  gridWidth: number;
  gridHeight: number;
  /** Optional player-drawn rectangle; when set, only empty lots inside it are eligible. */
  area?: StuntArea;
  emptyKeys: Set<string>;
  roadKeys: Set<string>;
  sites: StuntSite[];
  totalEmptyLots: number;
  budget: number;
  unlimitedMoney: boolean;
  /** Rough upper bound on pieces affordable at average stunt cost. */
  maxAffordablePieces: number;
}

export interface StuntPlan {
  name: string;
  summary: string;
  siteId: string;
  start?: { x: number; z: number; heading: Heading };
  segments: StuntToken[];
}

export interface ParsedStuntPlan {
  plan: StuntPlan | null;
  problems: string[];
}

export interface PlannedStuntPiece {
  position: Position;
  type: StuntType;
  token: StuntToken;
  heading: Heading;
  level: number;
  exitLevel: number;
  cost: number;
}

export interface CompiledStuntTrack {
  name: string;
  summary: string;
  site: StuntSite | null;
  pieces: PlannedStuntPiece[];
  totalCost: number;
  problems: string[];
  /** Where the track stopped if a step was blocked, and which moves remain open there. */
  stoppedAt?: { position: Position; heading: Heading; level: number; openMoves: string[] };
}

/** JSON schema for engines that support constrained decoding. */
export const STUNT_PLAN_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    summary: { type: 'string' },
    site: { type: 'string' },
    segments: {
      type: 'array',
      minItems: MIN_STUNT_PIECES,
      maxItems: MAX_STUNT_PIECES,
      items: { type: 'string', enum: [...STUNT_TOKENS] },
    },
  },
  required: ['name', 'summary', 'site', 'segments'],
} as const;

/**
 * Surveys the city's empty buildable lots and finds the best candidate start sites
 * for a stunt course. When `area` is given, only 1x1 empty lots inside that drawn
 * rectangle are eligible — roads, buildings, zones, water, and steep slopes are excluded,
 * while roads bordering `area` still count as drivable entry points.
 */
export function surveyStuntSites(city: CityState, unlimitedMoney: boolean, area?: StuntArea): StuntSurvey {
  const gridWidth = city.grid.length;
  const gridHeight = city.grid[0]?.length ?? 0;
  const emptyKeys = new Set<string>();
  const roadKeys = new Set<string>();

  for (const b of city.buildings) {
    if (isRoadDrivable(b.type)) {
      const def = BUILDING_DEFS[b.type];
      const w = b.orientation === 'NS' ? def.size.d : def.size.w;
      const d = b.orientation === 'NS' ? def.size.w : def.size.d;
      for (let dx = 0; dx < w; dx++) {
        for (let dz = 0; dz < d; dz++) {
          roadKeys.add(cellKey(b.position.x + dx, b.position.z + dz));
        }
      }
    }
  }

  const startX = area ? Math.max(0, area.x) : 0;
  const endX = area ? Math.min(gridWidth - 1, area.x + area.w - 1) : gridWidth - 1;
  const startZ = area ? Math.max(0, area.z) : 0;
  const endZ = area ? Math.min(gridHeight - 1, area.z + area.d - 1) : gridHeight - 1;

  for (let x = startX; x <= endX; x++) {
    for (let z = startZ; z <= endZ; z++) {
      const cell = city.grid[x][z];
      if (cell.buildingId !== null || cell.railId) continue;
      if (cell.terrain === 'water' || cell.terrain === 'steep') continue;
      if (canPlaceBuilding(city.grid, { x, z }, BuildingType.STUNT_STRAIGHT, city.resources, true, city.buildings).valid) {
        emptyKeys.add(cellKey(x, z));
      }
    }
  }

  // Group empty lots into 4-connected regions so we prefer large open areas.
  const regionOf = new Map<string, number>();
  const regions: Array<{ size: number; bounds: { minX: number; maxX: number; minZ: number; maxZ: number } }> = [];
  for (const key of emptyKeys) {
    if (regionOf.has(key)) continue;
    const id = regions.length;
    const [sx, sz] = key.split(',').map(Number);
    const queue: Array<[number, number]> = [[sx, sz]];
    regionOf.set(key, id);
    let minX = sx, maxX = sx, minZ = sz, maxZ = sz;
    let head = 0;
    while (head < queue.length) {
      const [cx, cz] = queue[head++];
      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cz < minZ) minZ = cz;
      if (cz > maxZ) maxZ = cz;
      for (const h of HEADINGS) {
        const [dx, dz] = HEADING_STEP[h];
        const nk = cellKey(cx + dx, cz + dz);
        if (emptyKeys.has(nk) && !regionOf.has(nk)) {
          regionOf.set(nk, id);
          queue.push([cx + dx, cz + dz]);
        }
      }
    }
    regions.push({ size: queue.length, bounds: { minX, maxX, minZ, maxZ } });
  }

  const measureRunway = (x: number, z: number, heading: Heading, max = 14): number => {
    const [dx, dz] = HEADING_STEP[heading];
    let len = 0;
    while (len < max && emptyKeys.has(cellKey(x + dx * len, z + dz * len))) len++;
    return len;
  };

  const countEmptyBox = (cx: number, cz: number, radius: number): number => {
    let count = 0;
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dz = -radius; dz <= radius; dz++) {
        if (emptyKeys.has(cellKey(cx + dx, cz + dz))) count++;
      }
    }
    return count;
  };

  const minRunway = area ? 2 : 3;
  const candidates: Array<Omit<StuntSite, 'id'>> = [];

  for (const key of emptyKeys) {
    const [x, z] = key.split(',').map(Number);
    const reg = regions[regionOf.get(key)!];
    if (reg.size < MIN_STUNT_PIECES) continue;

    for (const heading of HEADINGS) {
      const [dx, dz] = HEADING_STEP[heading];
      const behindKey = cellKey(x - dx, z - dz);
      const fromRoad = roadKeys.has(behindKey);
      if (!fromRoad && roadKeys.size > 0) continue;

      const runway = measureRunway(x, z, heading);
      if (runway < minRunway) continue;
      // Measure open room around the middle of the runway so turns/loops have space.
      const midX = x + dx * Math.min(runway - 1, 4);
      const midZ = z + dz * Math.min(runway - 1, 4);
      const localRoom = countEmptyBox(midX, midZ, 4);
      const score = (fromRoad ? 100 : 0) + Math.min(reg.size, 180) + runway * 12 + localRoom * 3;
      candidates.push({
        start: { x, z },
        heading,
        fromRoad,
        runway,
        regionSize: reg.size,
        bounds: reg.bounds,
        score,
      });
    }
  }

  // If roads exist but none had a runway beside them inside the zone, fall back to open empty lots.
  if (candidates.length === 0 && emptyKeys.size >= MIN_STUNT_PIECES) {
    for (const key of emptyKeys) {
      const [x, z] = key.split(',').map(Number);
      const reg = regions[regionOf.get(key)!];
      if (reg.size < MIN_STUNT_PIECES) continue;
      for (const heading of HEADINGS) {
        const runway = measureRunway(x, z, heading);
        if (runway < minRunway) continue;
        const [dx, dz] = HEADING_STEP[heading];
        const localRoom = countEmptyBox(x + dx * Math.min(runway - 1, 3), z + dz * Math.min(runway - 1, 3), 4);
        candidates.push({
          start: { x, z },
          heading,
          fromRoad: false,
          runway,
          regionSize: reg.size,
          bounds: reg.bounds,
          score: Math.min(reg.size, 180) + runway * 12 + localRoom * 3,
        });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);

  // Pick diverse top sites (at least 3 cells apart in a drawn zone, 4 otherwise).
  const minSiteSpacing = area ? 3 : 4;
  const sites: StuntSite[] = [];
  for (const cand of candidates) {
    if (sites.length >= MAX_SURVEY_SITES) break;
    const tooClose = sites.some(
      s => Math.abs(s.start.x - cand.start.x) + Math.abs(s.start.z - cand.start.z) < minSiteSpacing,
    );
    if (tooClose) continue;
    sites.push({ id: `S${sites.length + 1}`, ...cand });
  }

  const budget = unlimitedMoney ? Infinity : Math.max(0, city.resources.money);
  const avgCost = Math.max(1, BUILDING_DEFS[BuildingType.STUNT_CLIMB].cost);
  const maxAffordablePieces = unlimitedMoney
    ? MAX_STUNT_PIECES
    : Math.min(MAX_STUNT_PIECES, Math.floor(budget / avgCost));

  return {
    cityName: city.name,
    gridWidth,
    gridHeight,
    ...(area ? { area } : {}),
    emptyKeys,
    roadKeys,
    sites,
    totalEmptyLots: emptyKeys.size,
    budget,
    unlimitedMoney,
    maxAffordablePieces,
  };
}

/**
 * Renders a compact ASCII map around the top candidate site so the model can see
 * where the empty lots (`.`), roads (`R`), and obstacles (`#`) lie.
 */
function renderSiteMap(survey: StuntSurvey, site: StuntSite, radius = 8): string {
  let minX: number;
  let maxX: number;
  let minZ: number;
  let maxZ: number;
  if (survey.area) {
    // Show the player's drawn zone plus a 1-cell border so adjacent roads ("R") are visible.
    minX = Math.max(0, survey.area.x - 1);
    maxX = Math.min(survey.gridWidth - 1, survey.area.x + survey.area.w);
    minZ = Math.max(0, survey.area.z - 1);
    maxZ = Math.min(survey.gridHeight - 1, survey.area.z + survey.area.d);
    // Keep the ASCII map compact if the player drew a very large area.
    if (maxX - minX > 22) {
      const cx = Math.round(survey.area.x + survey.area.w / 2);
      minX = Math.max(minX, cx - 11);
      maxX = Math.min(maxX, cx + 11);
    }
    if (maxZ - minZ > 22) {
      const cz = Math.round(survey.area.z + survey.area.d / 2);
      minZ = Math.max(minZ, cz - 11);
      maxZ = Math.min(maxZ, cz + 11);
    }
  } else {
    const [dx, dz] = HEADING_STEP[site.heading];
    const centerX = Math.max(0, Math.min(survey.gridWidth - 1, site.start.x + dx * 4));
    const centerZ = Math.max(0, Math.min(survey.gridHeight - 1, site.start.z + dz * 4));
    minX = Math.max(0, centerX - radius);
    maxX = Math.min(survey.gridWidth - 1, centerX + radius);
    minZ = Math.max(0, centerZ - radius);
    maxZ = Math.min(survey.gridHeight - 1, centerZ + radius);
  }

  const siteByKey = new Map<string, string>();
  for (const s of survey.sites) siteByKey.set(cellKey(s.start.x, s.start.z), s.id.slice(1));

  const lines: string[] = [
    `MAP around ${site.id} (x=${minX}..${maxX}, z=${minZ}..${maxZ}; N=up/-z, E=right/+x, S=down/+z, W=left/-x):`,
    'Legend: . = empty lot inside stunt zone, R = road, # = blocked/outside zone, 1..6 = site start',
  ];
  for (let z = minZ; z <= maxZ; z++) {
    let row = '';
    for (let x = minX; x <= maxX; x++) {
      const k = cellKey(x, z);
      const marker = siteByKey.get(k);
      if (marker) row += marker;
      else if (survey.emptyKeys.has(k)) row += '.';
      else if (survey.roadKeys.has(k)) row += 'R';
      else row += '#';
    }
    lines.push(`z=${String(z).padStart(2, ' ')} ${row}`);
  }
  return lines.join('\n');
}

export function stuntSystemPrompt(): string {
  return `You are a stunt track architect for a 3D city driving game. Design ONE complex, drivable, exciting stunt course built ONLY on empty lots.
Answer with ONE JSON object and nothing else:
{"name": "Course Name", "summary": "One exciting sentence.", "site": "S1", "segments": ["straight", "straight", "climb", ...]}

HOW THE TRACK WORKS
- The track starts at the chosen site's (x, z) cell and initial heading (N, E, S, or W), right beside a road so the player can drive straight onto it.
- Each item in "segments" places ONE 1x1 piece at the current cell and advances 1 cell in the piece's exit heading.
- Available segment tokens:
  - "straight": flat deck, keeps heading and level. Great for speed run-ups and linking stunts.
  - "climb": rises +1 level (up to ${MAX_STUNT_LEVEL}), keeps heading.
  - "landing": descends -1 level (only use when level > 0), keeps heading.
  - "turn_left": banked 90-degree left turn, keeps level.
  - "turn_right": banked 90-degree right turn, keeps level.
  - "loop": vertical 360-degree loop, keeps heading and level. Needs speed!
  - "corkscrew": 360-degree barrel-roll tube, keeps heading and level. Needs speed!
  - "wall_ride": high banked wall ride, keeps heading and level. Needs speed!
  - "ramp": launch kicker lip. Nothing connects after a ramp, so ONLY use "ramp" as the very last segment for a grand finale jump!

RULES FOR A DRIVABLE, EXCITING COURSE
- EMPTY LOTS ONLY: every piece must stay on "." empty lots and never collide with "#" obstacles, "R" roads, or its own earlier pieces.
- SPEED RUN-UP: start with at least 2 "straight" (or "straight", "climb") pieces before the first "loop", "corkscrew", or "wall_ride" so a car entering from the road builds speed.
- COMPLEXITY & VARIETY: aim for 14 to 28 segments (within the budget and empty-lot area). Combine elevation ("climb" and "landing"), banked corners ("turn_left", "turn_right"), and signature stunts ("loop", "corkscrew", "wall_ride").
- KEEP MOMENTUM: put a "straight" or "climb" between consecutive signature stunts or sharp turns.
- SAFE FINISH: either descend back toward ground with "landing" pieces, or finish with a thrilling "ramp" launch into open space.`;
}

export function stuntBriefing(survey: StuntSurvey): string {
  const idealMax = Math.min(MAX_STUNT_PIECES, survey.maxAffordablePieces, Math.max(MIN_STUNT_PIECES, Math.round(survey.totalEmptyLots * 0.65)));
  const idealMin = Math.min(idealMax, Math.max(MIN_STUNT_PIECES, Math.round(idealMax * 0.6)));
  const areaLine = survey.area
    ? `PLAYER-DRAWN STUNT ZONE: ${survey.area.w}x${survey.area.d} (x=${survey.area.x}..${survey.area.x + survey.area.w - 1}, z=${survey.area.z}..${survey.area.z + survey.area.d - 1}) — stay strictly inside this zone!`
    : null;
  const lines: string[] = [
    `CITY: ${survey.cityName} (${survey.gridWidth}x${survey.gridHeight} grid)`,
    ...(areaLine ? [areaLine] : []),
    `EMPTY LOTS AVAILABLE: ${survey.totalEmptyLots} (aim for ${idealMin}–${idealMax} segments to fit this space well)`,
    survey.unlimitedMoney
      ? `BUDGET: unlimited`
      : `BUDGET: ${getCurrencySymbol()}${Math.floor(survey.budget).toLocaleString()} (up to ~${survey.maxAffordablePieces} segments)`,
    '',
    'CANDIDATE START SITES (choose one "site" id):',
  ];
  for (const s of survey.sites) {
    const roadNote = s.fromRoad ? 'adjacent to road' : 'open land';
    lines.push(
      `- ${s.id}: start (${s.start.x}, ${s.start.z}) heading ${s.heading} (${roadNote}), ` +
      `straight runway ${s.runway} cells, connected empty area ${s.regionSize} lots ` +
      `(box x=${s.bounds.minX}..${s.bounds.maxX}, z=${s.bounds.minZ}..${s.bounds.maxZ})`,
    );
  }
  if (survey.sites.length > 0) {
    lines.push('', renderSiteMap(survey, survey.sites[0]));
  }
  return lines.join('\n');
}

export function stuntMessages(survey: StuntSurvey): ChatMessage[] {
  return [
    { role: 'system', content: stuntSystemPrompt() },
    { role: 'user', content: `${stuntBriefing(survey)}\n\nDesign an exciting, drivable stunt course on these empty lots.` },
  ];
}

export function stuntFollowUp(
  first: ChatMessage[],
  rawAnswer: string,
  compiled: CompiledStuntTrack,
  parseProblems: readonly string[] = [],
): ChatMessage[] {
  const issues = [...parseProblems, ...compiled.problems];
  const where = compiled.stoppedAt
    ? `Track reached (${compiled.stoppedAt.position.x}, ${compiled.stoppedAt.position.z}) heading ${compiled.stoppedAt.heading} at level ${compiled.stoppedAt.level}. Open next moves from there: ${compiled.stoppedAt.openMoves.join(', ') || 'none'}.`
    : '';
  return [
    ...first,
    { role: 'assistant', content: rawAnswer },
    {
      role: 'user',
      content:
        `Your first layout placed ${compiled.pieces.length} valid pieces before hitting issues:\n` +
        `${issues.map(i => `- ${i}`).join('\n')}\n${where}\n\n` +
        `Please return a revised JSON plan in the same format that steers cleanly inside the empty lots "." and builds a complete, exciting, drivable course.`,
    },
  ];
}

function normalizeToken(raw: unknown): StuntToken | null {
  if (typeof raw !== 'string') return null;
  const key = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  return TOKEN_ALIASES[key] ?? null;
}

/**
 * Tolerantly parses a stunt plan from the model's response (handles `<think>` tags,
 * markdown code fences, prose around JSON, and friendly token aliases).
 */
export function parseStuntPlan(raw: string): ParsedStuntPlan {
  const problems: string[] = [];
  const cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/```(?:json)?/gi, '');
  let data: unknown;
  try {
    data = JSON.parse(extractJson(cleaned) ?? '');
  } catch {
    return { plan: null, problems: ['The answer had no readable JSON stunt plan'] };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { plan: null, problems: ['Expected a JSON object with site and segments'] };
  }
  const root = data as Record<string, unknown>;
  const rawSegments = Array.isArray(root.segments)
    ? root.segments
    : Array.isArray(root.pieces)
      ? root.pieces
      : Array.isArray(root.track)
        ? root.track
        : null;
  if (!rawSegments) {
    return { plan: null, problems: ['The answer had no segments array'] };
  }

  const segments: StuntToken[] = [];
  for (let i = 0; i < rawSegments.length && segments.length < MAX_STUNT_PIECES; i++) {
    const entry = rawSegments[i];
    if (typeof entry === 'string') {
      const token = normalizeToken(entry);
      if (token) segments.push(token);
      else problems.push(`Segment ${i + 1}: unknown piece "${entry}"`);
    } else if (entry && typeof entry === 'object') {
      const obj = entry as Record<string, unknown>;
      const token = normalizeToken(obj.piece ?? obj.type ?? obj.token ?? obj.kind);
      const count = typeof obj.count === 'number' && Number.isFinite(obj.count)
        ? Math.max(1, Math.min(8, Math.round(obj.count)))
        : 1;
      if (token) {
        for (let k = 0; k < count && segments.length < MAX_STUNT_PIECES; k++) segments.push(token);
      } else {
        problems.push(`Segment ${i + 1}: unknown piece object`);
      }
    }
  }

  if (segments.length === 0) {
    return { plan: null, problems: [...problems, 'No valid stunt segments were found'] };
  }

  const name = typeof root.name === 'string' && root.name.trim()
    ? root.name.trim().slice(0, 60)
    : 'AI Stunt Course';
  const summary = typeof root.summary === 'string'
    ? root.summary.trim().slice(0, 220)
    : '';
  const siteId = typeof root.site === 'string'
    ? root.site.trim().toUpperCase()
    : typeof root.siteId === 'string'
      ? root.siteId.trim().toUpperCase()
      : 'S1';

  let start: { x: number; z: number; heading: Heading } | undefined;
  if (root.start && typeof root.start === 'object') {
    const s = root.start as Record<string, unknown>;
    const h = typeof s.heading === 'string' ? s.heading.trim().toUpperCase() : '';
    if (
      typeof s.x === 'number' && Number.isInteger(s.x) &&
      typeof s.z === 'number' && Number.isInteger(s.z) &&
      (HEADINGS as readonly string[]).includes(h)
    ) {
      start = { x: s.x, z: s.z, heading: h as Heading };
    }
  }

  return { plan: { name, summary, siteId, ...(start ? { start } : {}), segments }, problems };
}

function listOpenMoves(
  x: number,
  z: number,
  heading: Heading,
  emptyKeys: ReadonlySet<string>,
  usedKeys: ReadonlySet<string>,
): string[] {
  const moves: Array<[string, Heading]> = [
    ['straight/climb/stunt', heading],
    ['turn_left', stuntExitHeading(BuildingType.STUNT_TURN_LEFT, heading)],
    ['turn_right', stuntExitHeading(BuildingType.STUNT_TURN_RIGHT, heading)],
  ];
  const open: string[] = [];
  for (const [label, exitH] of moves) {
    const [dx, dz] = HEADING_STEP[exitH];
    const nk = cellKey(x + dx, z + dz);
    if (emptyKeys.has(nk) && !usedKeys.has(nk)) open.push(`${label} (${exitH})`);
  }
  return open;
}

/**
 * Compiles a parsed stunt plan into exact placed pieces on the city grid, strictly
 * enforcing empty lots, non-self-intersection, budget, and drivability rules.
 */
export function compileStuntPlan(
  plan: StuntPlan,
  survey: StuntSurvey,
  city: CityState,
  unlimitedMoney: boolean,
): CompiledStuntTrack {
  const problems: string[] = [];
  let site = survey.sites.find(s => s.id === plan.siteId) ?? survey.sites[0] ?? null;

  let x: number;
  let z: number;
  let heading: Heading;

  if (plan.start && survey.emptyKeys.has(cellKey(plan.start.x, plan.start.z))) {
    x = plan.start.x;
    z = plan.start.z;
    heading = plan.start.heading;
  } else if (site) {
    x = site.start.x;
    z = site.start.z;
    heading = site.heading;
  } else {
    return {
      name: plan.name,
      summary: plan.summary,
      site: null,
      pieces: [],
      totalCost: 0,
      problems: ['No empty lots with room for a stunt course'],
    };
  }

  const pieces: PlannedStuntPiece[] = [];
  const usedKeys = new Set<string>();
  let level = 0;
  let totalCost = 0;
  const maxMoney = unlimitedMoney ? Infinity : Math.max(0, city.resources.money);
  let stoppedAt: CompiledStuntTrack['stoppedAt'];

  for (let i = 0; i < plan.segments.length && pieces.length < MAX_STUNT_PIECES; i++) {
    let token = plan.segments[i];
    const key = cellKey(x, z);

    if (!survey.emptyKeys.has(key)) {
      problems.push(`Segment ${i + 1} (${token}) at (${x}, ${z}) is not an empty lot`);
      if (pieces.length > 0) {
        const last = pieces[pieces.length - 1];
        const lastExit = stuntExitHeading(last.type, last.heading);
        stoppedAt = {
          position: last.position,
          heading: lastExit,
          level,
          openMoves: listOpenMoves(last.position.x, last.position.z, lastExit, survey.emptyKeys, usedKeys),
        };
      }
      break;
    }

    if (usedKeys.has(key)) {
      problems.push(`Segment ${i + 1} (${token}) at (${x}, ${z}) collides with an earlier piece`);
      if (pieces.length > 0) {
        const last = pieces[pieces.length - 1];
        const lastExit = stuntExitHeading(last.type, last.heading);
        stoppedAt = {
          position: last.position,
          heading: lastExit,
          level,
          openMoves: listOpenMoves(last.position.x, last.position.z, lastExit, survey.emptyKeys, usedKeys),
        };
      }
      break;
    }

    // Drivability guards so the track is always fun and passable.
    if (token === 'landing' && level <= 0) {
      token = 'straight';
    } else if (token === 'climb' && level >= MAX_STUNT_LEVEL) {
      token = 'straight';
    } else if (HIGH_SPEED_TOKENS.has(token) && pieces.length < 2) {
      // Cars need a 2-cell run-up from the road before loops, corkscrews, or wall rides.
      token = 'straight';
    }

    const type = TOKEN_TO_TYPE[token];
    const cost = BUILDING_DEFS[type].cost;
    if (!unlimitedMoney && totalCost + cost > maxMoney) {
      problems.push(`Stopped at segment ${i + 1}: reached city budget`);
      break;
    }

    const check = canPlaceBuilding(city.grid, { x, z }, type, city.resources, true, city.buildings);
    if (!check.valid) {
      problems.push(`Segment ${i + 1} (${token}) at (${x}, ${z}) cannot be placed: ${check.reason ?? 'invalid'}`);
      break;
    }

    const shape = STUNT_PIECES[type];
    const exitLevel = Math.max(0, Math.min(MAX_STUNT_LEVEL, level + shape.rise));
    pieces.push({
      position: { x, z },
      type,
      token,
      heading,
      level,
      exitLevel,
      cost,
    });
    usedKeys.add(key);
    totalCost += cost;
    level = exitLevel;

    // Nothing chains after a launch ramp's lip.
    if (shape.launch) break;

    const exitHeading = stuntExitHeading(type, heading);
    const [dx, dz] = HEADING_STEP[exitHeading];
    x += dx;
    z += dz;
    heading = exitHeading;
  }

  return {
    name: plan.name,
    summary: plan.summary,
    site,
    pieces,
    totalCost,
    problems,
    ...(stoppedAt ? { stoppedAt } : {}),
  };
}

/**
 * Safety net for small local models: if a compiled track got blocked early on a
 * cramped map, steers the remaining desired stunt motifs cleanly along open empty lots
 * so the player still gets a complete, drivable, exciting course strictly on empty lots.
 */
export function extendStuntTrackOnEmptyLots(
  compiled: CompiledStuntTrack,
  desiredSegments: readonly StuntToken[],
  survey: StuntSurvey,
  city: CityState,
  unlimitedMoney: boolean,
  targetLength = 16,
): CompiledStuntTrack {
  const pieces = [...compiled.pieces];
  if (pieces.length === 0 || pieces.length >= targetLength) return compiled;
  if (STUNT_PIECES[pieces[pieces.length - 1].type].launch) return compiled;

  const usedKeys = new Set(pieces.map(p => cellKey(p.position.x, p.position.z)));
  let totalCost = compiled.totalCost;
  const maxMoney = unlimitedMoney ? Infinity : Math.max(0, city.resources.money);

  // Pull any signature stunts the model wanted that didn't get placed yet.
  const remainingMotifs = desiredSegments
    .slice(pieces.length)
    .filter(t => t !== 'turn_left' && t !== 'turn_right');
  const fallbackMotifs: StuntToken[] = ['climb', 'loop', 'straight', 'corkscrew', 'straight', 'wall_ride', 'landing', 'ramp'];
  let motifIdx = 0;

  const canUse = (px: number, pz: number) => survey.emptyKeys.has(cellKey(px, pz)) && !usedKeys.has(cellKey(px, pz));

  const lookAheadSpace = (px: number, pz: number, h: Heading, max = 5): number => {
    const [dx, dz] = HEADING_STEP[h];
    let n = 0;
    while (n < max && canUse(px + dx * (n + 1), pz + dz * (n + 1))) n++;
    return n;
  };

  while (pieces.length < targetLength && pieces.length < MAX_STUNT_PIECES) {
    let prev = pieces[pieces.length - 1];
    let heading = stuntExitHeading(prev.type, prev.heading);
    let [dx, dz] = HEADING_STEP[heading];
    let x = prev.position.x + dx;
    let z = prev.position.z + dz;
    if (!canUse(x, z)) {
      // If the previous piece ran straight into a wall, try curving that piece around it.
      if (prev.token === 'straight' && pieces.length >= 2) {
        const leftH = stuntExitHeading(BuildingType.STUNT_TURN_LEFT, prev.heading);
        const rightH = stuntExitHeading(BuildingType.STUNT_TURN_RIGHT, prev.heading);
        const leftS = lookAheadSpace(prev.position.x, prev.position.z, leftH);
        const rightS = lookAheadSpace(prev.position.x, prev.position.z, rightH);
        const turnToken: StuntToken | null = leftS > 0 || rightS > 0
          ? (leftS >= rightS ? 'turn_left' : 'turn_right')
          : null;
        if (turnToken) {
          const turnType = TOKEN_TO_TYPE[turnToken];
          const deltaCost = BUILDING_DEFS[turnType].cost - prev.cost;
          if (unlimitedMoney || totalCost + deltaCost <= maxMoney) {
            prev = { ...prev, type: turnType, token: turnToken, cost: BUILDING_DEFS[turnType].cost };
            pieces[pieces.length - 1] = prev;
            totalCost += deltaCost;
            heading = stuntExitHeading(prev.type, prev.heading);
            [dx, dz] = HEADING_STEP[heading];
            x = prev.position.x + dx;
            z = prev.position.z + dz;
          }
        }
      }
      if (!canUse(x, z)) break;
    }

    const level = prev.exitLevel;
    const straightSpace = lookAheadSpace(x, z, heading);
    const leftHeading = stuntExitHeading(BuildingType.STUNT_TURN_LEFT, heading);
    const rightHeading = stuntExitHeading(BuildingType.STUNT_TURN_RIGHT, heading);
    const leftSpace = lookAheadSpace(x, z, leftHeading);
    const rightSpace = lookAheadSpace(x, z, rightHeading);

    let token: StuntToken;
    const isLast = pieces.length === targetLength - 1;
    if (isLast && straightSpace >= 2) {
      token = 'ramp';
    } else if (straightSpace === 0) {
      if (leftSpace === 0 && rightSpace === 0) {
        token = level > 0 ? 'landing' : 'straight';
      } else {
        token = leftSpace >= rightSpace ? 'turn_left' : 'turn_right';
      }
    } else {
      const nextMotif = remainingMotifs[motifIdx] ?? fallbackMotifs[motifIdx % fallbackMotifs.length];
      motifIdx++;
      token = nextMotif;
      if (token === 'ramp' && pieces.length < Math.min(targetLength - 1, 10)) token = 'straight';
      if (token === 'landing' && level <= 0) token = 'straight';
      if (token === 'climb' && level >= Math.min(MAX_STUNT_LEVEL, 4)) token = 'straight';
      if (HIGH_SPEED_TOKENS.has(token) && (pieces.length < 2 || HIGH_SPEED_TOKENS.has(prev.token))) {
        token = 'straight';
      }
    }

    const type = TOKEN_TO_TYPE[token];
    const cost = BUILDING_DEFS[type].cost;
    if (!unlimitedMoney && totalCost + cost > maxMoney) break;
    if (!canPlaceBuilding(city.grid, { x, z }, type, city.resources, true, city.buildings).valid) break;

    const shape = STUNT_PIECES[type];
    const exitLevel = Math.max(0, Math.min(MAX_STUNT_LEVEL, level + shape.rise));
    pieces.push({
      position: { x, z },
      type,
      token: TYPE_TO_TOKEN[type],
      heading,
      level,
      exitLevel,
      cost,
    });
    usedKeys.add(cellKey(x, z));
    totalCost += cost;
    if (shape.launch) break;
  }

  return {
    ...compiled,
    pieces,
    totalCost,
  };
}
