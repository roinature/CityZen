import {
  AGENT_PLAN_SCHEMA, MAINTENANCE_CATEGORIES,
  addressedPersona, administrationReport, agentLookupFollowUp, applyOfficeStep, endTurn, executeAgentPlan, findPersona, isLookupStep, nextSpeaker,
  parseAgentPlan, staffMessages,
  type AgentChatLine, type AgentCommandTarget, type AgentContext, type AgentFinding, type AgentLimits, type AgentMode, type AgentPersona,
  type MaintenanceCategory, type AgentPlan, type AgentStep, type AgentStepResult, type CityState, type MaintenancePlan,
} from '@cityzen/shared';
import { createMaintenancePlanner, type MaintenancePlanner } from '../network/p2p/maintenancePlanner.js';
import type { ChatMessage, LlmEngine } from './llm.js';
import type { TownHalls } from './townHall.js';

/** The player's towns, as the AI mayor sees and acts on them. */
export interface AgentTowns {
  ids(): string[];
  state(cityId: string): CityState | null;
  command(cityId: string, op: string, args: Record<string, unknown>): { success: boolean; error?: string; cost?: number };
  unlimitedMoney(): boolean;
  /** Categories the built-in Auto maintain runs by itself meanwhile, if any. */
  autoMaintain?(cityId: string): readonly MaintenanceCategory[] | null;
  /** Whether the towns are held still for now (the player is exploring): autopilot waits meanwhile. */
  suspended?(): boolean;
  /** Places in a town only the client knows of (what each shop sells), or null to search its buildings. */
  find?(cityId: string, what: string): AgentFinding | null;
}

export interface AgentProposal {
  cityId: string;
  cityName: string;
  /** The member of the town's administration who made it. */
  personaId: string;
  /** Their message in the town's chat, which the results are added to. */
  messageId?: number;
  /** What the plan was carried out with: the actions and office steps left once its lookups were answered. */
  plan: AgentPlan | null;
  /** The lookups (find, report) that were answered before the plan was made. */
  lookups: AgentStepResult[];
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

export interface AutopilotSettings extends AgentSettings {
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
/** Room for a thought, a note and the steps. */
const PLAN_TOKENS = 1100;
/** Places a search keeps with its chat message, for the Show buttons: the chat is saved in the browser. */
const SHOWN_PLACES = 24;
/** Times a member may look things up and be asked again before their answer stands. */
const LOOKUP_ROUNDS = 2;

/** The player's standing wishes, which a turn is planned and carried out under. */
export interface AgentSettings {
  instructions: string;
  limits: AgentLimits;
}

/** A chat message waiting for its answer. */
interface Ask extends AgentSettings {
  cityId: string;
  personaId: string;
}

/**
 * Asks a language model for plans and carries them out. Every turn is taken by one member of
 * a town's administration (its mayor, or staff the mayor hired), who thinks out loud in the
 * town's chat. As an advisor a member proposes a plan for the player to apply; on autopilot
 * they go round the player's towns by themselves, with the built-in Auto maintain running
 * underneath unless the player turns that off. A message from the player is answered by
 * whoever it names, ahead of the round.
 */
export class AgentController {
  private engine: LlmEngine | null = null;
  private planner: MaintenancePlanner | null = null;
  private busy = false;
  private autopilot: AutopilotSettings | null = null;
  private autopilotTimer: ReturnType<typeof setTimeout> | null = null;
  private autopilotQueue: string[] = [];
  /** The request an autopilot turn is waiting on, which `holdAutopilot` may call off. */
  private autopilotAbort: AbortController | null = null;
  private abort: AbortController | null = null;
  private asks: Ask[] = [];

  constructor(private readonly towns: AgentTowns, private readonly events: AgentEvents, private readonly halls: TownHalls) {}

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

  /** Asks a member of the town's administration (whoever's turn it is, unless `speakerId` names one) what to do there. */
  async propose(cityId: string, mode: AgentMode, instructions: string, limits: AgentLimits, speakerId?: string): Promise<AgentProposal> {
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
      const survey = await this.survey(city, abort.signal);
      abort.signal.throwIfAborted();
      const admin = this.halls.administration(cityId);
      const persona = (speakerId && findPersona(admin, speakerId)) || nextSpeaker(admin);
      this.events.onBusy(true, `${persona.name} is thinking about ${city.name}…`);
      // The survey took a moment: plan from the town as it is now.
      const now = this.towns.state(cityId) ?? city;
      let messages: ChatMessage[] = staffMessages(now, mode, instructions, survey, this.context(limits, cityId), admin, persona, this.chatLines(cityId));
      let raw = await engine.complete(messages, { schema: AGENT_PLAN_SCHEMA, maxTokens: PLAN_TOKENS, signal: abort.signal });
      abort.signal.throwIfAborted();
      let { plan, problems } = parseAgentPlan(raw);
      // Lookups are answered at once, and the member is asked again with what they found.
      const lookups: AgentStepResult[] = [];
      for (let round = 0; plan?.steps.some(isLookupStep); round++) {
        // Small models ask again for what they were just told: that is not asked twice.
        const seen = new Set(lookups.map(({ step }) => lookupKey(step)));
        const asked = plan.steps.filter(isLookupStep).filter(step => !seen.has(lookupKey(step)));
        plan = { ...plan, steps: plan.steps.filter(step => !isLookupStep(step)) };
        if (!asked.length) break;
        const found = executeAgentPlan({ summary: '', steps: asked }, this.target(cityId, persona), { ...limits, connectBuilt: false });
        lookups.push(...found);
        if (round >= LOOKUP_ROUNDS) break;
        this.events.onBusy(true, `${persona.name} is reading what they found…`);
        messages = [...messages, { role: 'assistant', content: raw }, { role: 'user', content: agentLookupFollowUp(found) }];
        raw = await engine.complete(messages, { schema: AGENT_PLAN_SCHEMA, maxTokens: PLAN_TOKENS, signal: abort.signal });
        abort.signal.throwIfAborted();
        const again = parseAgentPlan(raw);
        // An answer that can't be read keeps the first one, whose lookups are done.
        if (again.plan) ({ plan, problems } = again);
        else break;
      }
      const results = lookups.map(({ ok, detail, places }) => ({
        ok, text: detail, ...(places?.length ? { places: places.slice(0, SHOWN_PLACES).map(({ name, at }) => ({ name, at })) } : {}),
      }));
      const said = plan
        ? this.halls.post(cityId, {
          from: persona.id, name: persona.name, title: persona.title, text: plan.thought || plan.summary || 'Nothing to add.',
          ...(results.length ? { results } : {}),
          // An advisor's plan waits in the chat for the player's word.
          ...(mode === 'advisor' && plan.steps.some(step => step.op !== 'wait') ? { pending: plan } : {}),
        })
        : this.halls.post(cityId, { from: 'system', name: '', text: `${persona.name} could not put a plan into words (${problems.join('; ')}).` });
      return { cityId, cityName: now.name, personaId: persona.id, ...(plan ? { messageId: said.id } : {}), plan, lookups, problems, raw, ms: performance.now() - started };
    } finally {
      this.busy = false;
      if (this.abort === abort) this.abort = null;
      this.events.onBusy(false, '');
      // The model is free: chat messages that came in meanwhile get their answer.
      queueMicrotask(() => void this.answerAsks());
    }
  }

  /** The town's recent chat as a member reads it: who said what, and what they then did. */
  private chatLines(cityId: string): AgentChatLine[] {
    return this.halls.chat(cityId).filter(message => message.from !== 'system').slice(-8).map(message => {
      const did = message.results?.filter(result => result.ok).map(result => result.text).join('; ');
      return {
        from: message.from === 'player' ? 'Player' : `${message.name} (${message.title})`,
        text: did ? `${message.text} [did: ${did}]` : message.text,
      };
    });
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
      // The model is free: chat messages that came in meanwhile get their answer.
      queueMicrotask(() => void this.answerAsks());
    }
  }

  /** What else looks after the town, for the model's rules. */
  context(limits: AgentLimits, cityId: string | null): AgentContext {
    return { autoMaintain: (cityId && this.towns.autoMaintain?.(cityId)) || null, connectBuilt: limits.connectBuilt };
  }

  /**
   * Carries out a plan in a town for the member who made it: within the player's limits and,
   * for staff, their department. The results join their message in the chat and the log.
   */
  apply(cityId: string, plan: AgentPlan, limits: AgentLimits, by: { personaId?: string; messageId?: number } = {}): AgentStepResult[] {
    const name = this.towns.state(cityId)?.name ?? cityId;
    const admin = this.halls.administration(cityId);
    const persona = (by.personaId && findPersona(admin, by.personaId)) || admin.mayor;
    const staffBefore = [...admin.staff];
    const results = executeAgentPlan(plan, this.target(cityId, persona), { ...limits, department: persona.department ?? undefined });
    endTurn(admin, persona, plan.note);

    const lines: Array<{ ok: boolean; text: string }> = [];
    for (const { ok, detail, step, automatic } of results) {
      if (step.op === 'wait' && ok) continue;
      const text = automatic ? `Then ${detail}` : detail;
      lines.push({ ok, text });
      this.events.onLog({ at: Date.now(), cityName: name, ok, text: `${persona.name}: ${text}` });
    }
    const said = this.halls.chat(cityId).find(message => message.id === by.messageId);
    if (said) {
      delete said.pending;
      // After what the member looked up before saying it.
      if (lines.length) said.results = [...said.results ?? [], ...lines];
    } else if (lines.length) {
      this.halls.post(cityId, { from: persona.id, name: persona.name, title: persona.title, text: plan.summary || 'Done.', results: lines });
    }
    for (const hired of admin.staff) {
      if (!staffBefore.includes(hired)) this.halls.post(cityId, { from: 'system', name: '', text: `${hired.name} joined the town hall as ${hired.title}.` });
    }
    for (const gone of staffBefore) {
      if (!admin.staff.includes(gone)) this.halls.post(cityId, { from: 'system', name: '', text: `${gone.name}, ${gone.title}, left the town hall.` });
    }
    this.halls.changed(cityId);
    return results;
  }

  /** How `persona`'s steps reach the town: its commands, the town hall, and what the client knows of its places. */
  private target(cityId: string, persona: AgentPersona): AgentCommandTarget {
    const admin = this.halls.administration(cityId);
    return {
      city: () => this.towns.state(cityId),
      command: (op, args) => this.towns.command(cityId, op, args),
      unlimitedMoney: this.towns.unlimitedMoney(),
      office: step => applyOfficeStep(admin, persona, step),
      find: what => this.towns.find?.(cityId, what) ?? null,
      report: topic => topic === 'townhall' ? administrationReport(admin) : null,
    };
  }

  /** Carries out the plan a member proposed in a chat message, or (`accept` false) turns it down. */
  settle(cityId: string, messageId: number, accept: boolean, limits: AgentLimits): void {
    const said = this.halls.chat(cityId).find(message => message.id === messageId);
    if (!said?.pending) return;
    if (accept) {
      this.apply(cityId, said.pending, limits, { personaId: said.from, messageId });
    } else {
      delete said.pending;
      this.halls.changed(cityId);
    }
  }

  /**
   * The player says something in a town's chat. Whoever it names (the mayor, if nobody)
   * answers as soon as the model is free: with a plan to approve, or on autopilot by acting.
   */
  say(cityId: string, text: string, settings: AgentSettings): void {
    this.halls.post(cityId, { from: 'player', name: 'You', text });
    if (!this.engine) {
      const notice = 'Nobody is in: load a model in AI mayor and the town hall will answer.';
      if (this.halls.chat(cityId).at(-2)?.text !== notice) this.halls.post(cityId, { from: 'system', name: '', text: notice });
      return;
    }
    const personaId = addressedPersona(this.halls.administration(cityId), text).id;
    this.asks = [...this.asks.filter(ask => ask.cityId !== cityId || ask.personaId !== personaId), { ...settings, cityId, personaId }];
    void this.answerAsks();
  }

  /** Answers the chat messages that are waiting, one at a time, whenever the model is free. */
  private async answerAsks(): Promise<void> {
    if (this.busy || !this.engine) return;
    const ask = this.asks.shift();
    if (!ask) return;
    const { instructions, limits } = this.autopilot ?? ask;
    try {
      const proposal = await this.propose(ask.cityId, this.autopilot ? 'autopilot' : 'advisor', instructions, limits, ask.personaId);
      if (this.autopilot && proposal.plan) {
        const results = this.apply(ask.cityId, proposal.plan, limits, proposal);
        this.events.onAutopilotPlan?.(proposal, results);
      }
    } catch (error) {
      if ((error as Error).name !== 'AbortError') {
        this.halls.post(ask.cityId, { from: 'system', name: '', text: `The town hall could not answer: ${(error as Error).message}` });
      }
    }
    void this.answerAsks();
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
    this.asks = [];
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
    if (!this.engine || this.busy || this.towns.suspended?.()) return this.schedule(IDLE_RECHECK_MS);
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
      const pending = this.propose(cityId, 'autopilot', settings.instructions, settings.limits);
      this.autopilotAbort = this.abort;
      const proposal = await pending;
      // Stopped or changed while the model was thinking.
      if (this.autopilot !== settings) return;
      // The towns were held still meanwhile: this town gets its turn again later.
      if (this.towns.suspended?.()) {
        this.autopilotQueue.unshift(cityId);
        return this.schedule(IDLE_RECHECK_MS);
      }
      if (!proposal.plan) {
        this.events.onLog({ at: Date.now(), cityName: proposal.cityName, ok: false, text: proposal.problems.join('; ') });
      } else {
        for (const problem of proposal.problems) this.events.onLog({ at: Date.now(), cityName: proposal.cityName, ok: false, text: problem });
        const results = this.apply(cityId, proposal.plan, settings.limits, proposal);
        this.events.onAutopilotPlan?.(proposal, results);
      }
    } catch (error) {
      if (this.autopilot !== settings) return;
      if ((error as Error).name === 'AbortError' && this.towns.suspended?.()) {
        this.autopilotQueue.unshift(cityId);
        return this.schedule(IDLE_RECHECK_MS);
      }
      if ((error as Error).name !== 'AbortError') {
        this.events.onLog({ at: Date.now(), cityName: city.name, ok: false, text: `Planning failed: ${(error as Error).message}` });
      }
    } finally {
      this.autopilotAbort = null;
    }
    if (this.autopilot === settings) this.schedule(settings.restMs);
    void this.answerAsks();
  }

  /** Calls off the autopilot turn being thought about, if any; the town gets its turn again later. Questions from the player are left to finish. */
  holdAutopilot(): void {
    this.autopilotAbort?.abort();
  }

  /** What Auto maintain would do in each category with no budget limit, made in a worker. */
  private survey(city: CityState, signal: AbortSignal): Promise<MaintenancePlan | null> {
    signal.throwIfAborted();
    this.planner ??= createMaintenancePlanner();
    return new Promise((resolve, reject) => {
      let settled = false;
      const cancel = () => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', cancel);
        const planner = this.planner;
        this.planner = null;
        reject(new DOMException('Stopped', 'AbortError'));
        // Stop expensive obsolete work, and ignore the null reply disposal can send.
        planner?.dispose();
      };
      signal.addEventListener('abort', cancel, { once: true });
      try {
        this.planner!.plan(city, { categories: MAINTENANCE_CATEGORIES, budget: Number.MAX_SAFE_INTEGER, modernize: true }, plan => {
          if (settled) return;
          settled = true;
          signal.removeEventListener('abort', cancel);
          resolve(plan);
        });
      } catch (error) {
        settled = true;
        signal.removeEventListener('abort', cancel);
        reject(error);
      }
    });
  }
}

/** What a lookup asks, whatever the model gave as its reason. */
function lookupKey(step: AgentStep): string {
  return step.op === 'find' ? `find:${step.what.toLowerCase()}:${step.near?.x},${step.near?.z}` : step.op === 'report' ? `report:${step.topic}` : step.op;
}
