/**
 * How CityZen asks the in-browser building editor (pascal-embed) to read and edit the scene
 * it has open, for the AI design assistant. The game page posts a request to the editor frame
 * and the frame posts the answer back; both are on one origin.
 *
 * This file is also compiled into the editor page, so it must stay free of other CityZen imports.
 */

export const PASCAL_AGENT_REQUEST = 'cityzen-pascal-agent';
export const PASCAL_AGENT_REPLY = 'cityzen-pascal-agent:reply';

/** The Pascal agent tools the assistant may call. The editor refuses any other. */
export const DESIGN_TOOLS = [
  'create_room', 'add_wall', 'furnish_room', 'place_in_room', 'place_items', 'move_node', 'paint',
  'delete_node', 'delete_zone', 'add_level', 'duplicate_level', 'create_roof',
] as const;

export type DesignTool = typeof DESIGN_TOOLS[number];

export interface DesignStep {
  tool: DesignTool;
  /** The tool's fields, as Pascal's contract for it reads them. */
  input: Record<string, unknown>;
}

export interface DesignStepResult {
  tool: string;
  ok: boolean;
  detail: string;
  /** The fields the plan passed for this step, for debugging and follow-up turns. */
  input?: Record<string, unknown>;
  /** The fields actually executed after auto-resolving level/zone/asset names, when changed. */
  resolvedInput?: Record<string, unknown>;
  /** Human-readable notes for any automatic resolutions applied before running the tool. */
  notes?: string[];
  /** How long the editor took to run this step. */
  durationMs?: number;
}

export type DesignPoint = [x: number, z: number];

export interface DesignItem {
  id: string;
  name: string;
  position: DesignPoint;
  /** Name of the host item when resting on another item (e.g. a table). */
  on?: string;
}

export interface DesignLevel {
  id: string;
  name: string;
  floor: number;
  /** A level that only carries the roof is not a storey. */
  roof: boolean;
  rooms: Array<{ id: string; name: string; polygon: DesignPoint[] }>;
  walls: Array<{ id: string; start: DesignPoint; end: DesignPoint; doors: number; windows: number }>;
  items: number;
  itemList?: DesignItem[];
}

export interface DesignBriefing {
  /** The floor the player is looking at, which tools use when a step names none. */
  viewingLevelId: string | null;
  levels: DesignLevel[];
}

export interface DesignRun {
  results: DesignStepResult[];
  /** The scene after the steps, for CityZen's own importer to check. */
  graph: { nodes: Record<string, unknown>; rootNodeIds: readonly string[] };
  /** Whether `undo` can take the assistant's edits back. */
  undoable: boolean;
}

export type PascalAgentRequest =
  | { kind: 'describe' }
  | { kind: 'run'; steps: DesignStep[] }
  /** Takes back the assistant's edits, unless the scene has changed since. */
  | { kind: 'undo' };

export interface PascalAgentRequestMessage {
  type: typeof PASCAL_AGENT_REQUEST;
  id: number;
  request: PascalAgentRequest;
}

export type PascalAgentReplyMessage =
  | { type: typeof PASCAL_AGENT_REPLY; id: number; ok: true; value: unknown }
  | { type: typeof PASCAL_AGENT_REPLY; id: number; ok: false; error: string };
