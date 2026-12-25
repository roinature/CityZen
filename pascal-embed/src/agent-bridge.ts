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
  type DesignBriefing, type DesignLevel, type DesignPoint, type DesignRun, type DesignStep, type DesignStepResult,
  type PascalAgentReplyMessage, type PascalAgentRequest, type PascalAgentRequestMessage,
} from '../../client/src/desktop/pascalAgentProtocol';
import { resolveLevelId, resolveZoneId, sanitizePascalMessage } from '../../client/src/desktop/pascalAgentHelpers';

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
}

const operations: AgentOperations = AGENT_OPERATIONS;
const contracts = new Map(AGENT_TOOL_CONTRACTS.map(contract => [contract.name, contract]));
const catalogIds = new Set(CATALOG_ITEMS.map(item => item.id));
const round = (point: DesignPoint): DesignPoint => [Math.round(point[0] * 100) / 100, Math.round(point[1] * 100) / 100];

const sceneNodes = () => useScene.getState().nodes as unknown as Record<string, Node>;

function describe(): DesignBriefing {
  const nodes = sceneNodes();
  const all = Object.values(nodes);
  const levels: DesignLevel[] = all.filter(node => node.type === 'level').map(level => {
    const children = all.filter(node => node.parentId === level.id);
    const walls = children.filter(node => node.type === 'wall' && node.start && node.end);
    const count = (wall: Node, type: string) => (wall.children ?? []).filter(id => nodes[id]?.type === type).length;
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
      items: children.filter(node => node.type === 'item').length,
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

  // Models name furniture in plain words; the library's best match stands in for an id it does not hold.
  if (tool === 'place_in_room' && typeof raw.assetId === 'string' && !catalogIds.has(raw.assetId)) {
    const original = raw.assetId;
    const match = searchAssetList(CATALOG_ITEMS, { text: original.replace(/[-_]/g, ' '), limit: 1 }).items[0];
    if (!match) return fail(`The furniture library has nothing called "${original}"`);
    raw.assetId = match.id;
    notes.push(`asset "${original}" → ${match.id}`);
  }

  const input = readInput(tool, raw);
  if (typeof input === 'string') return fail(input);
  if (notes.length) resolved = input;

  try {
    const library = await readCatalog(host.getNodes(), tool, input, CATALOG_ITEMS);
    const context = { activeLevelId, ...library };
    const result = runAsSettledSceneStep(useScene, () =>
      applyAgentOutcome(operation(host.getNodes(), input as never, context), host));
    return finish(true, summarize(result));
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
