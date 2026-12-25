import { getSceneDocument, useScene } from '@pascal-app/core';
import {
  AGENT_OPERATIONS, type AgentOperations, applyAgentOutcome, readCatalog, searchAssetList,
} from '@pascal-app/core/agent-operations';
import { AGENT_TOOL_CONTRACTS } from '@pascal-app/core/agent-tools';
import { createAgentHost, liveSceneRuntime, runAsSettledSceneStep } from '@pascal-app/core/runtime';
import { CATALOG_ITEMS } from '@pascal-app/editor/catalog';
import { useViewer } from '@pascal-app/viewer';
import {
  DESIGN_TOOLS, PASCAL_AGENT_REPLY, PASCAL_AGENT_REQUEST,
  type DesignBriefing, type DesignItem, type DesignLevel, type DesignPoint, type DesignRun, type DesignStep, type DesignStepResult,
  type PascalAgentReplyMessage, type PascalAgentRequest, type PascalAgentRequestMessage,
} from '../../client/src/desktop/pascalAgentProtocol';
import { resolveItemId, resolveLevelId, resolveZoneId, sanitizePascalMessage } from '../../client/src/desktop/pascalAgentHelpers';

/** A scene node, as far as the briefing reads it. */
interface Node {
  id: string;
  type: string;
  name?: string;
  parentId?: string | null;
  level?: number;
  children?: string[];
  polygon?: DesignPoint[];
  start?: DesignPoint;
  end?: DesignPoint;
  position?: [number, number, number];
}

const operations: AgentOperations = AGENT_OPERATIONS;
const contracts = new Map(AGENT_TOOL_CONTRACTS.map(contract => [contract.name, contract]));
const catalogIds = new Set(CATALOG_ITEMS.map(item => item.id));
const round = (point: DesignPoint): DesignPoint => [Math.round(point[0] * 100) / 100, Math.round(point[1] * 100) / 100];

const sceneNodes = () => useScene.getState().nodes as unknown as Record<string, Node>;

function itemPosition(node: Node, nodes: Record<string, Node>): DesignPoint {
  let x = node.position?.[0] ?? 0;
  let z = node.position?.[2] ?? 0;
  let parent = node.parentId ? nodes[node.parentId] : undefined;
  const seen = new Set<string>([node.id]);
  while (parent && parent.type === 'item' && !seen.has(parent.id)) {
    seen.add(parent.id);
    x += parent.position?.[0] ?? 0;
    z += parent.position?.[2] ?? 0;
    parent = parent.parentId ? nodes[parent.parentId] : undefined;
  }
  return round([x, z]);
}

function itemLevelId(node: Node, nodes: Record<string, Node>): string | null {
  let parentId = node.parentId;
  const seen = new Set<string>([node.id]);
  while (parentId && !seen.has(parentId)) {
    seen.add(parentId);
    const parent = nodes[parentId];
    if (!parent) return null;
    if (parent.type === 'level') return parent.id;
    parentId = parent.parentId;
  }
  return null;
}

function describe(): DesignBriefing {
  const nodes = sceneNodes();
  const all = Object.values(nodes);
  const allItems = all.filter(node => node.type === 'item');
  const levels: DesignLevel[] = all.filter(node => node.type === 'level').map(level => {
    const children = all.filter(node => node.parentId === level.id);
    const walls = children.filter(node => node.type === 'wall' && node.start && node.end);
    const count = (wall: Node, type: string) => (wall.children ?? []).filter(id => nodes[id]?.type === type).length;
    const levelItems: DesignItem[] = allItems
      .filter(item => itemLevelId(item, nodes) === level.id)
      .map(item => {
        const host = item.parentId ? nodes[item.parentId] : undefined;
        return {
          id: item.id,
          name: item.name ?? 'Item',
          position: itemPosition(item, nodes),
          ...(host?.type === 'item' ? { on: host.name ?? host.id } : {}),
        };
      });
    return {
      id: level.id,
      name: level.name ?? (level.level ? `Floor ${level.level}` : 'Ground floor'),
      floor: level.level ?? 0,
      roof: !walls.length && children.some(node => node.type === 'roof'),
      rooms: children.filter(node => node.type === 'zone' && node.polygon)
        .map(zone => ({ id: zone.id, name: zone.name ?? 'Room', polygon: zone.polygon!.map(round) })),
      walls: walls.map(wall => ({
        id: wall.id, start: round(wall.start!), end: round(wall.end!),
        doors: count(wall, 'door'), windows: count(wall, 'window'),
      })),
      items: levelItems.length,
      itemList: levelItems,
    };
  }).sort((a, b) => a.floor - b.floor);
  return { viewingLevelId: useViewer.getState().selection.levelId, levels };
}

/** The first thing wrong with a step's fields, by the tool's own contract, or the fields as it reads them. */
function readInput(tool: string, raw: Record<string, unknown>): Record<string, unknown> | string {
  const input: Record<string, unknown> = {};
  for (const [key, schema] of Object.entries(contracts.get(tool)!.input)) {
    const parsed = schema.safeParse(raw[key]);
    if (!parsed.success) return `${key}: ${parsed.error.issues[0]?.message ?? 'not valid'}`;
    if (parsed.data !== undefined) input[key] = parsed.data;
  }
  return input;
}

/** What a step did, in a line the model and the player can both read. */
function summarize(result: Record<string, unknown>): string {
  const joined = [result.message, result.note].filter(value => typeof value === 'string').join(' ');
  const text = (joined ? sanitizePascalMessage(joined) : '') || 'Done';
  const ids = ['zoneId', 'levelId', 'roofId', 'id'].flatMap(key => typeof result[key] === 'string' ? [`${key} ${result[key]}`] : []);
  return ids.length && !ids.some(id => text.includes(id.split(' ')[1]!)) ? `${text} (${ids.join(', ')})` : text;
}

const host = createAgentHost(liveSceneRuntime);

async function runStep(step: DesignStep): Promise<DesignStepResult> {
  const started = performance.now();
  const tool = String(step?.tool);
  const rawInput = step?.input && typeof step.input === 'object' ? { ...step.input } : {};
  const notes: string[] = [];
  let resolved: Record<string, unknown> | undefined;
  const finish = (ok: boolean, detail: string): DesignStepResult => ({
    tool,
    ok,
    detail,
    input: rawInput,
    ...(resolved ? { resolvedInput: resolved } : {}),
    ...(notes.length ? { notes } : {}),
    durationMs: Math.round(performance.now() - started),
  });
  const fail = (detail: string): DesignStepResult => finish(false, detail);

  const operation = operations[tool];
  if (!(DESIGN_TOOLS as readonly string[]).includes(tool) || !operation || !contracts.has(tool)) {
    return fail('Not a tool the assistant may use');
  }

  const raw = { ...rawInput };
  const nodes = sceneNodes();
  const activeLevelId = useViewer.getState().selection.levelId;

  // Resolve level names/aliases (e.g. "ground_floor", "Floor 1") to actual level node ids.
  const levelKey = typeof raw.level === 'string' ? 'level' : typeof raw.levelId === 'string' ? 'levelId' : null;
  if (levelKey) {
    const res = resolveLevelId(nodes, raw[levelKey] as string);
    if ('error' in res) return fail(res.error);
    if (res.note) {
      raw[levelKey] = res.id;
      notes.push(res.note);
    }
  }

  // Resolve room names (including rooms created earlier in the same plan) to actual zone ids.
  if (typeof raw.zoneId === 'string') {
    const res = resolveZoneId(nodes, raw.zoneId, activeLevelId);
    if ('error' in res) return fail(res.error);
    if (res.note) {
      raw.zoneId = res.id;
      notes.push(res.note);
    }
  }

  // Resolve item names for move_node / delete_node when the model names an item instead of its id.
  if ((tool === 'move_node' || tool === 'delete_node') && typeof raw.id === 'string' && !nodes[raw.id]) {
    const res = resolveItemId(nodes, raw.id, activeLevelId);
    if (res?.note) {
      raw.id = res.id;
      notes.push(res.note);
    }
  }

  // Models name furniture in plain words; the library's best match stands in for an id it does not hold.
  if (tool === 'place_in_room' && typeof raw.assetId === 'string' && !catalogIds.has(raw.assetId)) {
    const original = raw.assetId;
    const match = searchAssetList(CATALOG_ITEMS, { text: original.replace(/[-_]/g, ' '), limit: 1 }).items[0];
    if (!match) return fail(`The furniture library has nothing called "${original}"`);
    raw.assetId = match.id;
    notes.push(`asset "${original}" → ${match.id}`);
  }

  // Resolve asset names, host item names, and default [x, z] for place_items.
  if (tool === 'place_items' && Array.isArray(raw.items)) {
    const resolvedItems: Record<string, unknown>[] = [];
    for (const entry of raw.items) {
      if (!entry || typeof entry !== 'object') {
        resolvedItems.push(entry as Record<string, unknown>);
        continue;
      }
      const item = { ...(entry as Record<string, unknown>) };
      if (typeof item.assetId === 'string' && !catalogIds.has(item.assetId)) {
        const original = item.assetId;
        const match = searchAssetList(CATALOG_ITEMS, { text: original.replace(/[-_]/g, ' '), limit: 1 }).items[0];
        if (!match) return fail(`The furniture library has nothing called "${original}"`);
        item.assetId = match.id;
        notes.push(`asset "${original}" → ${match.id}`);
      }
      if (typeof item.targetNodeId === 'string' && !nodes[item.targetNodeId]) {
        const hostMatch = resolveItemId(nodes, item.targetNodeId, activeLevelId);
        if (hostMatch?.note) {
          item.targetNodeId = hostMatch.id;
          notes.push(`host ${hostMatch.note}`);
        }
      }
      if (typeof item.targetNodeId === 'string') {
        const host = nodes[item.targetNodeId];
        if (host?.type === 'item' && (typeof item.x !== 'number' || typeof item.z !== 'number')) {
          const [hx, hz] = itemPosition(host, nodes);
          if (typeof item.x !== 'number') item.x = hx;
          if (typeof item.z !== 'number') item.z = hz;
          notes.push(`position defaulted to host [${hx}, ${hz}]`);
        }
      }
      resolvedItems.push(item);
    }
    raw.items = resolvedItems;
  }

  // Repeat count for add_level / duplicate_level (handled here so Pascal's Zod schema doesn't reject `count`).
  let repeat = 1;
  if ((tool === 'add_level' || tool === 'duplicate_level') && typeof raw.count === 'number' && Number.isFinite(raw.count)) {
    repeat = Math.max(1, Math.min(20, Math.round(raw.count)));
    delete raw.count;
  }

  const input = readInput(tool, raw);
  if (typeof input === 'string') return fail(input);
  if (notes.length) resolved = repeat > 1 ? { ...input, count: repeat } : input;

  try {
    let lastResult: Record<string, unknown> = {};
    for (let i = 0; i < repeat; i++) {
      const library = await readCatalog(host.getNodes(), tool, input, CATALOG_ITEMS);
      const context = { activeLevelId, ...library };
      lastResult = runAsSettledSceneStep(useScene, () =>
        applyAgentOutcome(operation(host.getNodes(), input as never, context), host));
      if (lastResult.ok === false) {
        const reasons = Array.isArray(lastResult.items)
          ? (lastResult.items as Array<{ ok?: boolean; message?: string }>)
            .filter(entry => entry && entry.ok === false && typeof entry.message === 'string')
            .map(entry => sanitizePascalMessage(entry.message!))
          : [];
        return fail(reasons.length ? reasons.join(' ') : summarize(lastResult));
      }
    }
    if (repeat > 1) {
      return finish(true, tool === 'duplicate_level'
        ? `Duplicated level ${repeat} times.`
        : `Added ${repeat} storeys.`);
    }
    return finish(true, summarize(lastResult));
  } catch (error) {
    const message = error instanceof Error ? sanitizePascalMessage(error.message) : 'The editor refused this step';
    return fail(message);
  }
}

/** The assistant's edits that one `undo` takes back: the scene they left, and how many undo steps made it. */
let pending: { nodes: unknown; steps: number } | null = null;

async function run(steps: DesignStep[]): Promise<DesignRun> {
  const history = () => useScene.temporal.getState().pastStates.length;
  // Edits made by hand since the last run are the player's: undo no longer reaches behind them.
  let undoSteps = pending?.nodes === useScene.getState().nodes ? pending.steps : 0;
  const results: DesignStepResult[] = [];
  for (const step of Array.isArray(steps) ? steps.slice(0, 12) : []) {
    const before = { nodes: useScene.getState().nodes, history: history() };
    results.push(await runStep(step));
    if (useScene.getState().nodes !== before.nodes) undoSteps += Math.max(1, history() - before.history);
  }
  pending = undoSteps ? { nodes: useScene.getState().nodes, steps: undoSteps } : null;
  const { nodes, rootNodeIds } = getSceneDocument();
  return { results, graph: { nodes, rootNodeIds }, undoable: !!pending };
}

function undo(): void {
  if (!pending || pending.nodes !== useScene.getState().nodes) {
    pending = null;
    throw new Error('The design has changed since. Use the editor’s own undo instead.');
  }
  useScene.temporal.getState().undo(pending.steps);
  pending = null;
}

async function answer(request: PascalAgentRequest): Promise<unknown> {
  if (!Object.keys(useScene.getState().nodes).length) throw new Error('The building is still loading.');
  switch (request?.kind) {
    case 'describe': return describe();
    case 'run': return run(request.steps);
    case 'undo': return undo();
    default: throw new Error('Unknown request');
  }
}

/** Lets the CityZen page this editor is framed in read and edit the open scene with Pascal's agent tools. */
export function installAgentBridge(): void {
  const game = window.parent;
  if (game === window) return;
  window.addEventListener('message', event => {
    if (event.source !== game || event.origin !== location.origin) return;
    const message = event.data as PascalAgentRequestMessage | undefined;
    if (message?.type !== PASCAL_AGENT_REQUEST || typeof message.id !== 'number') return;
    const reply = (body: { ok: true; value: unknown } | { ok: false; error: string }) =>
      game.postMessage({ type: PASCAL_AGENT_REPLY, id: message.id, ...body } satisfies PascalAgentReplyMessage, location.origin);
    answer(message.request).then(
      value => reply({ ok: true, value }),
      error => reply({ ok: false, error: error instanceof Error ? error.message : 'The editor could not do that' }),
    );
  });
}
