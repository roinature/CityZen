import {
  AGENT_PLAN_SCHEMA, MAINTENANCE_CATEGORIES,
  agentMessages, executeAgentPlan, parseAgentPlan,
  type AgentContext, type AgentLimits, type AgentMode, type MaintenanceCategory, type AgentPlan, type AgentStepResult, type CityState, type MaintenancePlan,
} from '@cityzen/shared';
import { createMaintenancePlanner, type MaintenancePlanner } from '../network/p2p/maintenancePlanner.js';
import type { LlmEngine } from './llm.js';

/** The player's towns, as the AI mayor sees and acts on them. */
export interface AgentTowns {
  ids(): string[];
  state(cityId: string): CityState | null;
  command(cityId: string, op: string, args: Record<string, unknown>): { success: boolean; error?: string; cost?: number };
  unlimitedMoney(): boolean;
  /** Categories the built-in Auto maintain runs by itself meanwhile, if any. */
  autoMaintain?(): readonly MaintenanceCategory[] | null;
}

export interface AgentProposal {
  cityId: string;
  cityName: string;
  plan: AgentPlan | null;
  problems: string[];
  /** The model's answer as it came, for when the plan can't be read. */
  raw: string;
  ms: number;
}

export interface AgentLogEntry {
  at: number;
  cityName: string;
  ok: boolean;
  text: string;
}

export interface AutopilotSettings {
  instructions: string;
  limits: AgentLimits;
  /** Real time to rest between towns, so the GPU isn't busy all the time. */
  restMs: number;
}

export interface AgentEvents {
  onLog(entry: AgentLogEntry): void;
  onBusy(busy: boolean, what: string): void;
  /** Autopilot planned for a town; the panel shows it. */
  onAutopilotPlan?(proposal: AgentProposal, results: AgentStepResult[]): void;
}

/** Checks again this soon while the game is paused or no model is loaded. */
const IDLE_RECHECK_MS = 3000;

/**
 * Asks a language model for plans and carries them out. As an advisor it proposes a plan for
 * the player to apply; on autopilot it goes round the player's towns by itself, with the
 * built-in Auto maintain running underneath unless the player turns that off.
 */
export class AgentController {
  private engine: LlmEngine | null = null;
  private planner: MaintenancePlanner | null = null;
  private busy = false;
  private autopilot: AutopilotSettings | null = null;
  private autopilotTimer: ReturnType<typeof setTimeout> | null = null;
  private autopilotQueue: string[] = [];
  private abort: AbortController | null = null;

  constructor(private readonly towns: AgentTowns, private readonly events: AgentEvents) {}

  setEngine(engine: LlmEngine | null): void {
    this.abort?.abort();
    this.engine?.dispose();
    this.engine = engine;
  }

  getEngine(): LlmEngine | null {
    return this.engine;
  }

  isBusy(): boolean {
    return this.busy;
  }

  isAutopilot(): boolean {
    return this.autopilot !== null;
  }

  /** Asks the model what to do in a town. */
  async propose(cityId: string, mode: AgentMode, instructions: string, limits: AgentLimits): Promise<AgentProposal> {
    const engine = this.engine;
    const city = this.towns.state(cityId);
    if (!engine) throw new Error('Load a model first');
    if (!city) throw new Error('That town is not hosted in this browser');
    if (this.busy) throw new Error('The AI mayor is already thinking');
    this.busy = true;
    const abort = this.abort = new AbortController();
    const started = performance.now();
    try {
      this.events.onBusy(true, `Surveying ${city.name}…`);
      const survey = await this.survey(city);
      this.events.onBusy(true, `${engine.label} is planning for ${city.name}…`);
      // The survey took a moment: plan from the town as it is now.
      const now = this.towns.state(cityId) ?? city;
      const raw = await engine.complete(agentMessages(now, mode, instructions, survey, this.context(limits)), { schema: AGENT_PLAN_SCHEMA, signal: abort.signal });
      const { plan, problems } = parseAgentPlan(raw);
      return { cityId, cityName: now.name, plan, problems, raw, ms: performance.now() - started };
    } finally {
      this.busy = false;
      if (this.abort === abort) this.abort = null;
      this.events.onBusy(false, '');
    }
  }

  /**
   * Lends the loaded model to another feature (the building design assistant). The mayor does
   * not think meanwhile, and stopping the mayor stops the borrower too.
   */
  async borrow<T>(what: string, run: (engine: LlmEngine, signal: AbortSignal) => Promise<T>): Promise<T> {
    const engine = this.engine;
    if (!engine) throw new Error('Load a model first');
    if (this.busy) throw new Error('The AI mayor is already thinking');
    this.busy = true;
    const abort = this.abort = new AbortController();
    try {
      this.events.onBusy(true, what);
      return await run(engine, abort.signal);
    } finally {
      this.busy = false;
      if (this.abort === abort) this.abort = null;
      this.events.onBusy(false, '');
    }
  }

  /** What else looks after the towns, for the model's rules. */
  context(limits: AgentLimits): AgentContext {
    return { autoMaintain: this.towns.autoMaintain?.() ?? null, connectBuilt: limits.connectBuilt };
  }

  /** Carries out a plan in a town, within the player's limits, and logs each step. */
  apply(cityId: string, plan: AgentPlan, limits: AgentLimits): AgentStepResult[] {
    const name = this.towns.state(cityId)?.name ?? cityId;
    const results = executeAgentPlan(plan, {
      city: () => this.towns.state(cityId),
      command: (op, args) => this.towns.command(cityId, op, args),
      unlimitedMoney: this.towns.unlimitedMoney(),
    }, limits);
    for (const { ok, detail, step, automatic } of results) {
      if (step.op === 'wait' && ok) continue;
      this.events.onLog({ at: Date.now(), cityName: name, ok, text: automatic ? `Then ${detail}` : detail });
    }
    return results;
  }

  startAutopilot(settings: AutopilotSettings): void {
    const starting = !this.autopilot;
    this.autopilot = settings;
    if (starting) {
      this.autopilotQueue = [];
      this.schedule(0);
    }
  }

  stopAutopilot(): void {
    this.autopilot = null;
    if (this.autopilotTimer) clearTimeout(this.autopilotTimer);
    this.autopilotTimer = null;
    this.abort?.abort();
  }

  /** Stops thinking about the current request. */
  cancel(): void {
    this.abort?.abort();
  }

  dispose(): void {
    this.stopAutopilot();
    this.setEngine(null);
    this.planner?.dispose();
    this.planner = null;
  }

  private schedule(ms: number): void {
    if (this.autopilotTimer) clearTimeout(this.autopilotTimer);
    this.autopilotTimer = setTimeout(() => void this.autopilotTurn(), ms);
  }

  /** One town's turn: plan, carry out, rest. */
  private async autopilotTurn(): Promise<void> {
    this.autopilotTimer = null;
    const settings = this.autopilot;
    if (!settings) return;
    if (!this.engine || this.busy) return this.schedule(IDLE_RECHECK_MS);
    if (!this.autopilotQueue.length) this.autopilotQueue = this.towns.ids();
    const cityId = this.autopilotQueue.shift();
    const city = cityId ? this.towns.state(cityId) : null;
    if (!cityId || !city) return this.schedule(IDLE_RECHECK_MS);
    // A paused game is left alone, and so is this town, which will get its turn later.
    if (!(city.clock.speed > 0)) {
      this.autopilotQueue.unshift(cityId);
      return this.schedule(IDLE_RECHECK_MS);
    }
    try {
      const proposal = await this.propose(cityId, 'autopilot', settings.instructions, settings.limits);
      // Stopped or changed while the model was thinking.
      if (this.autopilot !== settings) return;
      if (!proposal.plan) {
        this.events.onLog({ at: Date.now(), cityName: proposal.cityName, ok: false, text: proposal.problems.join('; ') });
      } else {
        for (const problem of proposal.problems) this.events.onLog({ at: Date.now(), cityName: proposal.cityName, ok: false, text: problem });
        const results = this.apply(cityId, proposal.plan, settings.limits);
        this.events.onAutopilotPlan?.(proposal, results);
      }
    } catch (error) {
      if (this.autopilot !== settings) return;
      if ((error as Error).name !== 'AbortError') {
        this.events.onLog({ at: Date.now(), cityName: city.name, ok: false, text: `Planning failed: ${(error as Error).message}` });
      }
    }
    if (this.autopilot === settings) this.schedule(settings.restMs);
  }

  /** What Auto maintain would do in each category with no budget limit, made in a worker. */
  private survey(city: CityState): Promise<MaintenancePlan | null> {
    this.planner ??= createMaintenancePlanner();
    return new Promise(resolve =>
      this.planner!.plan(city, { categories: MAINTENANCE_CATEGORIES, budget: Number.MAX_SAFE_INTEGER, modernize: true }, resolve));
  }
}
