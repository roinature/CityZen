/**
 * The building design assistant's side of a conversation with a language model: what it is
 * told about the building open in the editor, the format it answers in, and how that answer
 * is read into steps for Pascal's agent tools. Pure, so it can be tested without a model.
 */
import { extractJson } from '@cityzen/shared';
import {
  DESIGN_TOOLS,
  type DesignBriefing, type DesignLevel, type DesignPoint, type DesignStep, type DesignStepResult, type DesignTool,
} from '../desktop/pascalAgentProtocol.js';
import type { ChatMessage } from './llm.js';

export const MAX_DESIGN_STEPS = 8;

const ROOM_TYPES = ['bedroom', 'kitchen', 'bathroom', 'living', 'dining', 'hallway', 'entry', 'laundry', 'storage'];
const ROOF_TYPES = ['gable', 'hip', 'shed', 'flat'];

/** The fields each tool is given; anything else in a step is dropped. */
const FIELDS: Record<DesignTool, readonly string[]> = {
  create_room: ['name', 'polygon', 'level', 'doors', 'windows'],
  add_wall: ['start', 'end', 'level'],
  furnish_room: ['zoneId', 'roomType'],
  place_in_room: ['zoneId', 'assetId', 'allowDuplicate'],
  place_items: ['items', 'level'],
  move_node: ['id', 'to', 'by', 'y', 'rotation'],
  paint: ['targets', 'color'],
  delete_node: ['id'],
  delete_zone: ['zoneId', 'contents'],
  add_level: ['position', 'name', 'count'],
  duplicate_level: ['levelId', 'position', 'name', 'count'],
  create_roof: ['roofType', 'level'],
};

const point = { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 };
const opening = {
  type: 'array',
  items: { type: 'object', properties: { wallIndex: { type: 'integer' }, t: { type: 'number' } }, required: ['wallIndex'] },
};

/** The answer's shape, for engines that can be held to one. */
export const DESIGN_PLAN_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    steps: {
      type: 'array',
      maxItems: MAX_DESIGN_STEPS,
      items: {
        type: 'object',
        properties: {
          tool: { type: 'string', enum: [...DESIGN_TOOLS] },
          name: { type: 'string' },
          polygon: { type: 'array', items: point },
          doors: opening,
          windows: opening,
          start: point,
          end: point,
          level: { type: 'string' },
          levelId: { type: 'string' },
          zoneId: { type: 'string' },
          roomType: { type: 'string', enum: ROOM_TYPES },
          assetId: { type: 'string' },
          targetNodeId: { type: 'string' },
          x: { type: 'number' },
          z: { type: 'number' },
          allowDuplicate: { type: 'boolean' },
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                assetId: { type: 'string' },
                x: { type: 'number' },
                z: { type: 'number' },
                y: { type: 'number' },
                targetNodeId: { type: 'string' },
                rotation: { type: 'number' },
              },
              required: ['assetId'],
            },
          },
          to: point,
          by: point,
          y: { type: 'number' },
          rotation: { type: 'number' },
          targets: { type: 'array', items: { type: 'string' } },
          color: { type: 'string' },
          id: { type: 'string' },
          contents: { type: 'string', enum: ['delete', 'keep'] },
          position: { type: 'string', enum: ['above', 'below'] },
          count: { type: 'integer', minimum: 1, maximum: 20 },
          roofType: { type: 'string', enum: ROOF_TYPES },
        },
        required: ['tool'],
      },
    },
  },
  required: ['summary', 'steps'],
} as const;

export function designSystemPrompt(): string {
  return `You edit one building in a 3D building editor for the player of a city game. You get a report of the building and a request. Answer with ONE JSON object and nothing else:
{"summary": "one sentence on what you do", "steps": [{"tool": "...", ...fields}]}

Positions are [x, z] in metres on the floor plan. The street side is the wall with the largest z.

TOOLS
- create_room: name, polygon (the corners in order, [[x,z],...]), doors? and windows? ([{"wallIndex": 0, "t": 0.5}]: wallIndex 0 is the edge from corner 0 to corner 1, t from 0 to 1 is the place along it), level? (exact level id from LEVELS; omit to use the floor being viewed). Builds a wall on each edge; an edge along an existing wall reuses it.
- add_wall: start, end, level? (exact level id from LEVELS; omit for the viewed floor). One straight wall.
- furnish_room: zoneId (existing room id, or the name of a room created earlier in this plan), roomType (${ROOM_TYPES.join(', ')}). Places that room's usual furniture.
- place_in_room: zoneId (existing room id, or the name of a room created earlier in this plan), assetId (a plain word: sofa, bed, desk, plant, table, wardrobe, barbell, stool...), allowDuplicate? (true to add another when the room already has one). Places one floor-standing piece where it fits.
- place_items: assetId (plain word like "cactus"), targetNodeId? (host item id to place ON TOP OF, e.g. a table id; x and z default to the host's center), x?, z?, y?, rotation?, level?. Or pass items: [{assetId, targetNodeId?, x?, z?}]. To put an existing floor item on top of a table, delete_node the floor item and place_items with assetId and targetNodeId set to the table's id.
- move_node: id (item, door, window, or wall id), to? ([x, z] absolute), by? ([dx, dz] delta), rotation? (degrees), y? (wall item/window height). Moves or rotates an existing node.
- paint: targets (ids of walls or roofs), color ("#rrggbb").
- delete_node: id. Deletes a wall (with its doors and windows) or an item.
- delete_zone: zoneId, contents ("delete" or "keep" its furniture). Deletes a room with the walls only it uses.
- duplicate_level: levelId (exact level id from LEVELS), position? ("above" or "below"), count? (integer 1..20, default 1). Copies a storey with all its walls and rooms, count times. PREFERRED when adding floors/storeys to an existing building — use ONE duplicate_level step and nothing else.
- add_level: position? ("above" or "below"), name?, count? (integer 1..20, default 1). Adds empty storeys with NO walls (only use if explicitly asked for an empty floor).
- create_roof: roofType (${ROOF_TYPES.join(', ')}).

RULES
- Copy exact ids verbatim from the report (e.g. the exact id before the quoted name in LEVELS). Never invent ids like "ground_floor".
- Keep every room inside the outline, with corners on whole or half metres and walls parallel to the x or z axis.
- Never delete or change the outer walls, and keep a door in the street wall of the ground floor: the game needs a closed outline and a way in.
- Put paint steps before create_room and add_wall: building can replace wall ids.
- To add N floors/storeys on top of an existing building, return ONLY ONE duplicate_level step copying the top floor with "position": "above" and "count": N (up to 24 above-ground storeys total). Do NOT follow it with create_room steps.
- Use at most ${MAX_DESIGN_STEPS} steps. If the request is already met or cannot be done with these tools, return "steps": [] and say why in the summary.`;
}

const show = ([x, z]: DesignPoint) => `[${x},${z}]`;

function area(polygon: readonly DesignPoint[]): number {
  let twice = 0;
  polygon.forEach(([x, z], i) => {
    const [nx, nz] = polygon[(i + 1) % polygon.length];
    twice += x * nz - nx * z;
  });
  return Math.abs(twice) / 2;
}

/** The floor described in full: the one being viewed, else the lowest storey. */
function focusLevel(briefing: DesignBriefing): DesignLevel | undefined {
  const storeys = briefing.levels.filter(level => !level.roof);
  return storeys.find(level => level.id === briefing.viewingLevelId) ?? storeys[0];
}

/** The building as the model reads it: every level in a line, and one floor wall by wall. */
export function designBriefing(briefing: DesignBriefing): string {
  const focus = focusLevel(briefing);
  if (!focus) return 'The building has no storeys yet.';
  const lines = ['LEVELS (bottom to top)'];
  for (const level of briefing.levels) {
    const what = level.roof ? 'the roof' : `${level.rooms.length} rooms, ${level.walls.length} walls, ${level.items} items`;
    lines.push(`- ${level.id} "${level.name}": ${what}${level === focus ? ' (the floor being viewed)' : ''}`);
  }
  const xs = focus.walls.flatMap(wall => [wall.start[0], wall.end[0]]);
  const zs = focus.walls.flatMap(wall => [wall.start[1], wall.end[1]]);
  if (xs.length) {
    lines.push('', `OUTLINE of "${focus.name}": x from ${Math.min(...xs)} to ${Math.max(...xs)}, z from ${Math.min(...zs)} to ${Math.max(...zs)}. The street wall is at z = ${Math.max(...zs)}.`);
  }
  lines.push('', `ROOMS on "${focus.name}"`);
  for (const room of focus.rooms) {
    lines.push(`- ${room.id} "${room.name}" ${Math.round(area(room.polygon))} m2, corners ${room.polygon.map(show).join(' ')}`);
  }
  if (!focus.rooms.length) lines.push('- none');
  lines.push('', `WALLS on "${focus.name}"`);
  for (const wall of focus.walls) {
    const openings = [wall.doors && `${wall.doors} door${wall.doors > 1 ? 's' : ''}`, wall.windows && `${wall.windows} window${wall.windows > 1 ? 's' : ''}`].filter(Boolean);
    lines.push(`- ${wall.id} ${show(wall.start)} to ${show(wall.end)}${openings.length ? `, ${openings.join(', ')}` : ''}`);
  }
  if (!focus.walls.length) lines.push('- none');
  if (focus.itemList?.length) {
    lines.push('', `ITEMS on "${focus.name}"`);
    for (const item of focus.itemList) {
      lines.push(`- ${item.id} "${item.name}" at ${show(item.position)}${item.on ? ` (on "${item.on}")` : ''}`);
    }
  }
  const others = briefing.levels.filter(level => level !== focus && level.rooms.length);
  if (others.length) {
    lines.push('', 'ROOMS on other floors');
    for (const level of others) lines.push(`- "${level.name}": ${level.rooms.map(room => `${room.id} "${room.name}"`).join(', ')}`);
  }
  return lines.join('\n');
}

export function designMessages(briefing: DesignBriefing, request: string): ChatMessage[] {
  return [
    { role: 'system', content: designSystemPrompt() },
    { role: 'user', content: `${designBriefing(briefing)}\n\nREQUEST\n${request.trim()}` },
  ];
}

/** A second turn after some steps were refused: what happened, and the building as it now stands. */
export function designFollowUp(
  first: ChatMessage[], answer: string, results: readonly DesignStepResult[], briefing: DesignBriefing,
  parseProblems: readonly string[] = [],
): ChatMessage[] {
  const outcomeLines = [
    ...parseProblems.map(problem => `INVALID: ${problem}`),
    ...results.map((result, i) => {
      const head = `${i + 1}. ${result.tool}: ${result.ok ? 'done' : 'REFUSED'}. ${result.detail}`;
      if (!result.ok && result.input && Object.keys(result.input).length) {
        return `${head}\n   sent: ${JSON.stringify(result.input)}`;
      }
      return head;
    }),
  ];
  const outcome = outcomeLines.join('\n');
  return [
    ...first,
    { role: 'assistant', content: answer },
    {
      role: 'user',
      content: `RESULTS\n${outcome}\n\nThe building now:\n${designBriefing(briefing)}\n\nAnswer in the same JSON format with only the steps still needed to finish the request, corrected. Do not repeat steps that are done. If nothing more can be done, return "steps": [].`,
    },
  ];
}

export interface DesignPlan {
  summary: string;
  steps: DesignStep[];
}

export interface ParsedDesignPlan {
  plan: DesignPlan | null;
  /** Steps left out, and why. */
  problems: string[];
}

const isPoint = (value: unknown): value is DesignPoint =>
  Array.isArray(value) && value.length === 2 && value.every(n => typeof n === 'number' && Number.isFinite(n));

/** Doors or windows by polygon edge, leaving out any the model did not place on one. */
function readOpenings(value: unknown): Array<{ wallIndex: number; t?: number }> | undefined {
  if (!Array.isArray(value)) return undefined;
  const openings = value.flatMap(entry => {
    const { wallIndex, t } = (entry ?? {}) as Record<string, unknown>;
    if (!Number.isInteger(wallIndex)) return [];
    return [typeof t === 'number' && t >= 0 && t <= 1 ? { wallIndex: wallIndex as number, t } : { wallIndex: wallIndex as number }];
  });
  return openings.length ? openings : undefined;
}

/** A checked step, or why it was refused. */
function readStep(value: unknown): DesignStep | string {
  if (!value || typeof value !== 'object') return 'not a step';
  const raw = { ...(value as Record<string, unknown>) };
  // Some models nest the fields; either way is read.
  if (raw.input && typeof raw.input === 'object') Object.assign(raw, raw.input);
  const tool = raw.tool as DesignTool;
  if (!DESIGN_TOOLS.includes(tool)) return `unknown tool "${String(raw.tool)}"`;
  // The names models reach for, mapped to the ones the tools read.
  raw.level ??= raw.levelId;
  raw.levelId ??= raw.level;
  raw.assetId ??= raw.item ?? raw.asset;
  if (tool === 'delete_zone') raw.contents ??= 'delete';
  if (tool === 'add_level' || tool === 'duplicate_level') {
    const rawCount = raw.count ?? raw.times ?? raw.copies ?? raw.repeat;
    if (typeof rawCount === 'number' && Number.isFinite(rawCount) && rawCount > 1) {
      raw.count = Math.min(20, Math.round(rawCount));
    } else {
      delete raw.count;
    }
  }
  if (tool === 'create_room') {
    raw.doors = readOpenings(raw.doors);
    raw.windows = readOpenings(raw.windows);
  }
  if (tool === 'place_items') {
    // Accept items as an array, a single object, or flat fields directly on the step.
    if (raw.items && !Array.isArray(raw.items) && typeof raw.items === 'object') {
      raw.items = [raw.items];
    } else if (!Array.isArray(raw.items)) {
      const flatAsset = raw.assetId ?? raw.item ?? raw.asset ?? raw.name;
      if (typeof flatAsset === 'string' && flatAsset) {
        raw.items = [{
          assetId: flatAsset,
          x: raw.x,
          z: raw.z,
          y: raw.y,
          targetNodeId: raw.targetNodeId ?? raw.hostId ?? raw.target ?? raw.on,
          rotation: raw.rotation,
        }];
      }
    }
    if (Array.isArray(raw.items)) {
      raw.items = raw.items
        .filter(entry => entry && typeof entry === 'object')
        .map(entry => {
          const e = entry as Record<string, unknown>;
          const assetId = e.assetId ?? e.item ?? e.asset ?? e.name;
          const targetNodeId = e.targetNodeId ?? e.hostId ?? e.target ?? e.on;
          const out: Record<string, unknown> = {};
          if (typeof assetId === 'string' && assetId) out.assetId = assetId;
          if (typeof e.x === 'number' && Number.isFinite(e.x)) out.x = e.x;
          if (typeof e.z === 'number' && Number.isFinite(e.z)) out.z = e.z;
          if (typeof e.y === 'number' && Number.isFinite(e.y)) out.y = e.y;
          if (typeof targetNodeId === 'string' && targetNodeId) out.targetNodeId = targetNodeId;
          if (typeof e.rotation === 'number' && Number.isFinite(e.rotation)) out.rotation = e.rotation;
          return out;
        });
    }
  }
  const input: Record<string, unknown> = {};
  for (const field of FIELDS[tool]) {
    if (raw[field] !== undefined && raw[field] !== null && raw[field] !== '') input[field] = raw[field];
  }
  const text = (field: string) => typeof input[field] === 'string';
  switch (tool) {
    case 'create_room':
      if (!text('name')) return 'create_room needs a name';
      if (!Array.isArray(input.polygon) || input.polygon.length < 3 || !input.polygon.every(isPoint)) return 'create_room needs a polygon of at least three [x, z] corners';
      break;
    case 'add_wall':
      if (!isPoint(input.start) || !isPoint(input.end)) return 'add_wall needs a start and an end as [x, z]';
      break;
    case 'furnish_room':
      if (!text('zoneId')) return 'furnish_room needs a zoneId';
      if (!ROOM_TYPES.includes(input.roomType as string)) return `furnish_room needs a roomType: ${ROOM_TYPES.join(', ')}`;
      break;
    case 'place_in_room':
      if (!text('zoneId') || !text('assetId')) return 'place_in_room needs a zoneId and an assetId';
      if (input.allowDuplicate !== undefined && typeof input.allowDuplicate !== 'boolean') delete input.allowDuplicate;
      break;
    case 'place_items': {
      const list = input.items as Array<Record<string, unknown>> | undefined;
      if (!Array.isArray(list) || !list.length) return 'place_items needs a non-empty items array';
      for (const entry of list) {
        if (typeof entry.assetId !== 'string') return 'place_items: each item needs an assetId';
        const hasCoords = typeof entry.x === 'number' && typeof entry.z === 'number';
        const hasTarget = typeof entry.targetNodeId === 'string';
        if (!hasCoords && !hasTarget) return 'place_items: each item needs x and z, or a targetNodeId';
      }
      break;
    }
    case 'move_node':
      if (!text('id')) return 'move_node needs an id';
      if (input.to !== undefined && !isPoint(input.to)) return 'move_node: to must be [x, z]';
      if (input.by !== undefined && !isPoint(input.by)) return 'move_node: by must be [dx, dz]';
      if (input.to === undefined && input.by === undefined && typeof input.rotation !== 'number' && typeof input.y !== 'number') {
        return 'move_node needs to, by, rotation, or y';
      }
      break;
    case 'paint':
      if (!Array.isArray(input.targets) || !input.targets.length || !input.targets.every(id => typeof id === 'string')) return 'paint needs a list of target ids';
      if (!/^#[0-9a-f]{6}$/i.test(String(input.color))) return 'paint needs a color as #rrggbb';
      break;
    case 'delete_node':
      if (!text('id')) return 'delete_node needs an id';
      break;
    case 'delete_zone':
      if (!text('zoneId')) return 'delete_zone needs a zoneId';
      break;
    case 'duplicate_level':
      if (!text('levelId')) return 'duplicate_level needs a levelId';
      break;
    case 'create_roof':
      if (input.roofType !== undefined && !ROOF_TYPES.includes(input.roofType as string)) return `create_roof takes a roofType of ${ROOF_TYPES.join(', ')}`;
      break;
  }
  return { tool, input };
}

/**
 * Reads a plan out of a model's answer, as tolerantly as the AI mayor's: thinking before the
 * answer, code fences, prose around the JSON, a bare list of steps. Steps that don't check out
 * are left out, each with the reason.
 */
export function parseDesignPlan(raw: string): ParsedDesignPlan {
  const problems: string[] = [];
  const text = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/```(?:json)?/gi, '');
  let data: unknown;
  try {
    data = JSON.parse(extractJson(text) ?? '');
  } catch {
    return { plan: null, problems: ['The answer had no readable JSON plan'] };
  }
  const root = Array.isArray(data) ? { summary: '', steps: data } : data as Record<string, unknown>;
  if (!Array.isArray(root?.steps)) return { plan: null, problems: ['The answer had no list of steps'] };
  const steps: DesignStep[] = [];
  root.steps.forEach((value, i) => {
    if (steps.length >= MAX_DESIGN_STEPS) {
      if (i === MAX_DESIGN_STEPS) problems.push(`Only the first ${MAX_DESIGN_STEPS} steps are used`);
      return;
    }
    const step = readStep(value);
    if (typeof step === 'string') problems.push(`Step ${i + 1}: ${step}`);
    else steps.push(step);
  });
  const summary = typeof root.summary === 'string' ? root.summary.trim().slice(0, 300) : '';
  return { plan: { summary, steps }, problems };
}
