import {
  AGENT_DEPARTMENTS, BUILDING_DEFS, DEFAULT_AGENT_LIMITS, agentSystemPrompt, formatMoney, personaSeat,
  type AgentLimits, type AgentMode, type AgentStep, type AgentStepResult,
} from '@cityzen/shared';
import { AgentController, type AgentLogEntry, type AgentProposal, type AgentTowns } from '../agent/AgentController.js';
import type { TownHalls } from '../agent/townHall.js';
import { WEBGPU_MODELS, loadWebGpuModel, openAiCompatibleModel, webGpuAvailable, webGpuModelCached, type LlmEngine } from '../agent/llm.js';

const STORE_KEY = 'cityzen_ai_mayor';
const LOG_LIMIT = 60;

type Provider = 'webgpu' | 'server';

interface Saved {
  provider: Provider;
  modelId: string;
  serverUrl: string;
  serverModel: string;
  instructions: string;
  limits: AgentLimits;
  restSeconds: number;
  /** Under autopilot, keep the built-in Auto maintain running too. */
  keepAutoMaintain: boolean;
  /** Load the model again when the game opens, as if Reload model were pressed, once one has loaded. */
  autoLoad: boolean;
  /** A model has loaded successfully at least once. */
  loadedOnce: boolean;
}

const DEFAULTS: Saved = {
  provider: 'webgpu',
  modelId: WEBGPU_MODELS[0].id,
  serverUrl: 'http://localhost:11434/v1',
  serverModel: 'qwen2.5:7b',
  instructions: '',
  limits: DEFAULT_AGENT_LIMITS,
  restSeconds: 20,
  keepAutoMaintain: true,
  autoLoad: true,
  loadedOnce: false,
};

/** Ready-made goals to start a scenario from; the player can edit them freely. */
const SCENARIOS: ReadonlyArray<{ label: string; text: string }> = [
  { label: 'Balanced growth', text: 'Grow the town steadily. Keep every building powered, watered and drained, cover all zones with police and fire, and keep net income positive.' },
  { label: 'Green city', text: 'Run on clean power only: never build coal, replace coal plants when it pays, and add parks as the town grows. Growth can be slower.' },
  { label: 'Fix the budget', text: 'The town is losing money. Get net income positive first: adjust taxes carefully (stay at 12 or below), avoid new upkeep, repay loans when cash allows.' },
  { label: 'Boom town', text: 'Grow as fast as possible. Zone new land whenever there is demand, upgrade grown zones, and keep utilities ahead of growth. Borrowing is fine if income can repay it.' },
  { label: 'Services first', text: 'Make residents happy: full coverage of police, fire, clinics, schools and arts before zoning more land.' },
];

/** Talks to a local language model that advises on, or runs, the player's towns. */
export class AgentPanel {
  private overlay: HTMLDivElement;
  private controller: AgentController;
  private saved: Saved;
  private mode: AgentMode = 'advisor';
  private proposal: AgentProposal | null = null;
  private log: AgentLogEntry[] = [];
  private loading = false;
  private el: Record<string, HTMLElement> = {};

  constructor(
    parent: HTMLElement,
    private readonly towns: AgentTowns,
    private readonly host: {
      /** The town on screen, if the player owns it. */
      currentCityId(): string | null;
      /** Autopilot took over from, or handed back to, the built-in Auto maintain. */
      onAutopilotChange(on: boolean): void;
      toast(text: string): void;
      /** Someone in a town hall started or stopped thinking, for the chat's typing line. */
      onThinking?(what: string | null): void;
    },
    private readonly halls: TownHalls,
  ) {
    this.saved = this.load();
    this.controller = new AgentController(towns, {
      onLog: entry => this.addLog(entry),
      onBusy: (busy, what) => {
        this.setStatus(busy ? what : this.readyText(), busy);
        this.host.onThinking?.(busy ? what : null);
      },
      onAutopilotPlan: (proposal, results) => {
        if (this.isVisible()) this.showProposal(proposal, results);
      },
    }, halls);

    this.overlay = document.createElement('div');
    this.overlay.className = 'menu-overlay';
    this.overlay.style.display = 'none';
    this.overlay.innerHTML = `
      <div class="town-planner ai-mayor" role="dialog" aria-modal="true" aria-labelledby="ai-mayor-title">
        <div class="town-planner-preview ai-mayor-column">
          <h2 id="ai-mayor-title">AI mayor</h2>
          <div class="option-row">
            <label for="ai-provider">Model runs</label>
            <select id="ai-provider" class="ai-input">
              <option value="webgpu">In this browser (WebGPU)</option>
              <option value="server">On a local server (Ollama, LM Studio…)</option>
            </select>
          </div>
          <div class="option-row" data-for="webgpu">
            <label for="ai-model">Model</label>
            <select id="ai-model" class="ai-input">
              ${WEBGPU_MODELS.map(m => `<option value="${m.id}">${m.label}</option>`).join('')}
            </select>
          </div>
          <div class="option-row" data-for="server">
            <label for="ai-server-url">Server</label>
            <input id="ai-server-url" class="ai-input" type="url" spellcheck="false" />
          </div>
          <div class="option-row" data-for="server">
            <label for="ai-server-model">Model name</label>
            <input id="ai-server-model" class="ai-input" type="text" spellcheck="false" />
          </div>
          <div class="ai-load-row">
            <button type="button" class="menu-btn" id="ai-load">Load model</button>
            <progress id="ai-progress" max="1" value="0" hidden></progress>
          </div>
          <label class="maintenance-item"><input type="checkbox" id="ai-auto-load" /><strong class="maintenance-plain">Auto-load on start</strong>
            <small>Loads the last model again when the game opens, if it needs no download.</small></label>
          <p class="town-planner-connection-hint" id="ai-status" aria-live="polite"></p>

          <div class="ai-mode" role="radiogroup" aria-label="What the AI mayor does">
            <label class="maintenance-item">
              <input type="radio" name="ai-mode" value="advisor" checked />
              <strong class="maintenance-plain">Advisor</strong>
              <small>Proposes a plan for the town on screen. Nothing happens until you apply it.</small>
            </label>
            <label class="maintenance-item">
              <input type="radio" name="ai-mode" value="autopilot" />
              <strong class="maintenance-plain">Autopilot</strong>
              <small>Plans for each of your towns in turn and carries the plans out, within the limits on the right. Auto maintain keeps running underneath unless you turn that off.</small>
            </label>
          </div>
          <h3 class="ai-heading">Activity</h3>
          <ol class="ai-log" id="ai-log" aria-live="polite"></ol>
        </div>

        <div class="town-planner-settings">
          <label class="ai-heading" for="ai-instructions">Scenario and instructions</label>
          <div class="ai-scenarios">
            ${SCENARIOS.map((s, i) => `<button type="button" class="menu-btn ai-chip" data-scenario="${i}">${s.label}</button>`).join('')}
          </div>
          <textarea id="ai-instructions" class="ai-input" rows="5" placeholder="Tell the AI mayor what you want, e.g. &quot;Keep taxes at 9, never build coal, reach 5,000 people.&quot;"></textarea>

          <h3 class="ai-heading">Limits</h3>
          <div class="option-row">
            <label for="ai-spend">Each step spends up to</label>
            <input type="range" id="ai-spend" min="5" max="100" step="5" />
            <span class="option-value" id="ai-spend-val"></span>
          </div>
          <label class="maintenance-item"><input type="checkbox" data-limit="keepSolvent" /><strong class="maintenance-plain">Keep towns solvent</strong>
            <small>Turns down maintenance whose upkeep would leave a town losing money.</small></label>
          <label class="maintenance-item"><input type="checkbox" data-limit="connectBuilt" /><strong class="maintenance-plain">Connect what it builds</strong>
            <small>After a plan builds, zones or lays roads, Auto maintain brings power, water and sewage and covers it with police and fire.</small></label>
          <label class="maintenance-item"><input type="checkbox" data-limit="allowBuild" /><strong class="maintenance-plain">May build, zone and lay streets</strong></label>
          <label class="maintenance-item"><input type="checkbox" data-limit="allowTaxes" /><strong class="maintenance-plain">May change taxes</strong></label>
          <label class="maintenance-item"><input type="checkbox" data-limit="allowLoans" /><strong class="maintenance-plain">May take loans</strong></label>
          <label class="maintenance-item"><input type="checkbox" id="ai-keep-auto" /><strong class="maintenance-plain">Keep Auto maintain running under autopilot</strong>
            <small>Auto maintain goes on with its own settings (or its defaults, if it is off) while the AI steers. Turn off to let the AI run the towns alone.</small></label>
          <div class="option-row">
            <label for="ai-rest">Autopilot rests</label>
            <input type="range" id="ai-rest" min="5" max="120" step="5" />
            <span class="option-value" id="ai-rest-val"></span>
          </div>

          <h3 class="ai-heading">Plan</h3>
          <div id="ai-plan" class="ai-plan"><p class="town-planner-connection-hint">Ask for a plan to see what the AI mayor would do here.</p></div>
          <details class="ai-details">
            <summary>The API and rules the model is given</summary>
            <pre id="ai-api"></pre>
          </details>
        </div>

        <div class="options-buttons">
          <button type="button" class="menu-btn" id="ai-close">Close</button>
          <button type="button" class="menu-btn" id="ai-ask">Ask for a plan</button>
          <button type="button" class="menu-btn menu-btn-primary" id="ai-apply" disabled>Apply plan</button>
        </div>
      </div>`;
    parent.appendChild(this.overlay);
    for (const node of this.overlay.querySelectorAll<HTMLElement>('[id]')) this.el[node.id] = node;
    this.bind();
    this.render();
    void this.autoLoad();
  }

  show(): void {
    this.overlay.style.display = 'flex';
    this.render();
    if (!this.controller.getEngine() && !this.loading) void this.checkWebGpu();
  }

  hide(): void {
    this.overlay.style.display = 'none';
  }

  isVisible(): boolean {
    return this.overlay.style.display !== 'none';
  }

  /** Whether the built-in Auto maintain should keep running under autopilot. */
  keepsAutoMaintain(): boolean {
    return this.saved.keepAutoMaintain;
  }

  /** Calls off the autopilot turn being thought about; it is taken again once the towns go on. */
  holdAutopilot(): void {
    this.controller.holdAutopilot();
  }

  /** Whether Autopilot is running the player's towns. */
  isAutopilot(): boolean {
    return this.controller.isAutopilot();
  }

  /** Lends the loaded model to another feature; rejects when none is loaded or the mayor is thinking. */
  useModel<T>(what: string, run: (engine: LlmEngine, signal: AbortSignal) => Promise<T>): Promise<T> {
    return this.controller.borrow(what, run);
  }

  hasModel(): boolean {
    return !!this.controller.getEngine();
  }

  /** The player says something in a town's chat; whoever it names answers when the model is free. */
  say(cityId: string, text: string): void {
    this.controller.say(cityId, text, { instructions: this.saved.instructions, limits: this.saved.limits });
  }

  /** Carries out, or turns down, the plan proposed in a chat message. */
  settle(cityId: string, messageId: number, accept: boolean): void {
    this.controller.settle(cityId, messageId, accept, this.saved.limits);
    if (this.proposal?.messageId === messageId) {
      this.proposal = null;
      this.renderPlan();
      this.render();
    }
  }

  dispose(): void {
    this.controller.dispose();
    this.overlay.remove();
  }

  // ── Setup ──

  private bind(): void {
    const { el } = this;
    this.overlay.addEventListener('click', e => { if (e.target === this.overlay) this.hide(); });
    // Typing in the panel must not reach the game's keyboard shortcuts.
    this.overlay.addEventListener('keydown', e => {
      if (e.key === 'Escape') this.hide();
      e.stopPropagation();
    });
    el['ai-close'].addEventListener('click', () => this.hide());

    const provider = el['ai-provider'] as HTMLSelectElement;
    provider.value = this.saved.provider;
    provider.addEventListener('change', () => { this.saved.provider = provider.value as Provider; this.save(); this.render(); });
    const model = el['ai-model'] as HTMLSelectElement;
    model.value = this.saved.modelId;
    model.addEventListener('change', () => { this.saved.modelId = model.value; this.save(); });
    for (const [id, key] of [['ai-server-url', 'serverUrl'], ['ai-server-model', 'serverModel']] as const) {
      const input = el[id] as HTMLInputElement;
      input.value = this.saved[key];
      input.addEventListener('change', () => { this.saved[key] = input.value.trim(); this.save(); });
    }
    el['ai-load'].addEventListener('click', () => void this.loadModel());
    const autoLoad = el['ai-auto-load'] as HTMLInputElement;
    autoLoad.checked = this.saved.autoLoad;
    autoLoad.addEventListener('change', () => { this.saved.autoLoad = autoLoad.checked; this.save(); });

    const instructions = el['ai-instructions'] as HTMLTextAreaElement;
    instructions.value = this.saved.instructions;
    instructions.addEventListener('input', () => { this.saved.instructions = instructions.value; this.save(); this.refreshAutopilot(); });
    this.overlay.querySelectorAll<HTMLButtonElement>('[data-scenario]').forEach(button => button.addEventListener('click', () => {
      instructions.value = SCENARIOS[Number(button.dataset.scenario)].text;
      instructions.dispatchEvent(new Event('input'));
    }));

    const spend = el['ai-spend'] as HTMLInputElement;
    spend.value = String(Math.round(this.saved.limits.maxSpendShare * 100));
    spend.addEventListener('input', () => {
      this.saved.limits = { ...this.saved.limits, maxSpendShare: spend.valueAsNumber / 100 };
      this.save(); this.render(); this.refreshAutopilot();
    });
    const rest = el['ai-rest'] as HTMLInputElement;
    rest.value = String(this.saved.restSeconds);
    rest.addEventListener('input', () => { this.saved.restSeconds = rest.valueAsNumber; this.save(); this.render(); this.refreshAutopilot(); });
    this.overlay.querySelectorAll<HTMLInputElement>('[data-limit]').forEach(box => {
      const key = box.dataset.limit as 'keepSolvent' | 'allowBuild' | 'allowTaxes' | 'allowLoans' | 'connectBuilt';
      box.checked = this.saved.limits[key];
      box.addEventListener('change', () => { this.saved.limits = { ...this.saved.limits, [key]: box.checked }; this.save(); this.render(); this.refreshAutopilot(); });
    });
    const keepAuto = el['ai-keep-auto'] as HTMLInputElement;
    keepAuto.checked = this.saved.keepAutoMaintain;
    keepAuto.addEventListener('change', () => {
      this.saved.keepAutoMaintain = keepAuto.checked;
      this.save();
      if (this.controller.isAutopilot()) this.host.onAutopilotChange(true);
      this.render();
    });

    this.overlay.querySelectorAll<HTMLInputElement>('input[name="ai-mode"]').forEach(radio => radio.addEventListener('change', () => {
      if (radio.checked) this.setMode(radio.value as AgentMode);
    }));
    el['ai-ask'].addEventListener('click', () => void this.ask());
    el['ai-apply'].addEventListener('click', () => this.applyProposal());
  }

  private load(): Saved {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null') as Partial<Saved> | null;
      if (raw && typeof raw === 'object') return { ...DEFAULTS, ...raw, limits: { ...DEFAULTS.limits, ...raw.limits } };
    } catch { /* Fall through to the defaults. */ }
    return { ...DEFAULTS };
  }

  private save(): void {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(this.saved));
    } catch { /* Not remembered; nothing else depends on it. */ }
  }

  // ── Model ──

  private async checkWebGpu(): Promise<void> {
    if (this.saved.provider !== 'webgpu') return;
    if (!await webGpuAvailable()) {
      this.setStatus('This browser has no WebGPU. Use a recent Chrome or Edge, or run the model on a local server.', false, true);
    }
  }

  /** Loads again the model the player loaded last time, if it needs no download (a local server is just reconnected). */
  private async autoLoad(): Promise<void> {
    if (!this.saved.autoLoad || !this.saved.loadedOnce) return;
    if (this.saved.provider === 'webgpu') {
      if (!await webGpuAvailable() || !await webGpuModelCached(this.saved.modelId)) return;
    }
    await this.loadModel();
  }

  private async loadModel(): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    this.controller.setEngine(null);
    const progress = this.el['ai-progress'] as HTMLProgressElement;
    this.render();
    try {
      if (this.saved.provider === 'webgpu') {
        if (!await webGpuAvailable()) throw new Error('This browser has no WebGPU adapter');
        progress.hidden = false;
        progress.value = 0;
        this.setStatus('Starting…', true);
        const engine = await loadWebGpuModel(this.saved.modelId, p => {
          progress.value = p.progress;
          this.setStatus(p.text, true);
        });
        this.controller.setEngine(engine);
      } else {
        if (!this.saved.serverUrl || !this.saved.serverModel) throw new Error('Enter the server address and model name');
        this.setStatus(`Checking ${this.saved.serverUrl}…`, true);
        const engine = openAiCompatibleModel(this.saved.serverUrl, this.saved.serverModel);
        await engine.complete([{ role: 'user', content: 'Answer with the word ready.' }], { maxTokens: 5 });
        this.controller.setEngine(engine);
      }
      this.saved.loadedOnce = true;
      this.save();
      this.setStatus(this.readyText(), false);
    } catch (error) {
      const text = (error as Error).message || String(error);
      const hint = this.saved.provider === 'server' && /fetch/i.test(text)
        ? ' Is the server running, and does it allow this page (for Ollama, set OLLAMA_ORIGINS)?' : '';
      this.setStatus(`Could not load the model: ${text}.${hint}`, false, true);
    } finally {
      this.loading = false;
      progress.hidden = true;
      this.render();
      // The chat shows whether anybody is in.
      this.host.onThinking?.(null);
    }
  }

  private readyText(): string {
    const engine = this.controller.getEngine();
    if (!engine) return 'No model loaded. The first load downloads it; after that it comes from the browser cache.';
    return this.controller.isAutopilot() ? `${engine.label} is on autopilot.` : `${engine.label} is ready.`;
  }

  // ── Plans ──

  private setMode(mode: AgentMode): void {
    this.mode = mode;
    if (mode === 'autopilot') {
      this.controller.startAutopilot(this.autopilotSettings());
      this.host.onAutopilotChange(true);
      this.host.toast(this.saved.keepAutoMaintain
        ? 'AI mayor autopilot is on, with Auto maintain running underneath'
        : 'AI mayor autopilot is on: Auto maintain hands over to it');
    } else if (this.controller.isAutopilot()) {
      this.controller.stopAutopilot();
      this.host.onAutopilotChange(false);
      this.host.toast('AI mayor autopilot is off');
    }
    this.setStatus(this.readyText(), this.controller.isBusy());
    this.render();
  }

  private autopilotSettings() {
    return { instructions: this.saved.instructions, limits: this.saved.limits, restMs: this.saved.restSeconds * 1000 };
  }

  /** Settings changed: the next autopilot turn uses them. */
  private refreshAutopilot(): void {
    if (this.controller.isAutopilot()) this.controller.startAutopilot(this.autopilotSettings());
  }

  private async ask(): Promise<void> {
    const cityId = this.host.currentCityId();
    if (!cityId) {
      this.setStatus('Open one of your own towns to ask about it.', false, true);
      return;
    }
    this.proposal = null;
    this.renderPlan();
    try {
      const proposal = await this.controller.propose(cityId, 'advisor', this.saved.instructions, this.saved.limits);
      this.showProposal(proposal);
    } catch (error) {
      if ((error as Error).name !== 'AbortError') this.setStatus((error as Error).message, false, true);
    }
  }

  private showProposal(proposal: AgentProposal, results?: AgentStepResult[]): void {
    this.proposal = results ? null : proposal;
    this.renderPlan(proposal, results);
    this.render();
    this.el['ai-plan'].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  private applyProposal(): void {
    const proposal = this.proposal;
    if (!proposal?.plan) return;
    const results = this.controller.apply(proposal.cityId, proposal.plan, this.saved.limits, proposal);
    this.proposal = null;
    this.renderPlan(proposal, results);
    const done = results.filter(r => r.ok && r.step.op !== 'wait').length;
    this.host.toast(`AI mayor: ${done} of ${results.length} steps carried out in ${proposal.cityName}`);
    this.render();
  }

  // ── Drawing ──

  private render(): void {
    const { el } = this;
    const server = this.saved.provider === 'server';
    this.overlay.querySelectorAll<HTMLElement>('[data-for]').forEach(row => { row.hidden = row.dataset.for !== this.saved.provider; });
    el['ai-load'].textContent = this.loading ? 'Loading…' : this.controller.getEngine() ? 'Reload model' : server ? 'Connect' : 'Load model';
    (el['ai-load'] as HTMLButtonElement).disabled = this.loading;
    el['ai-spend-val'].textContent = `${Math.round(this.saved.limits.maxSpendShare * 100)}%`;
    el['ai-rest-val'].textContent = `${this.saved.restSeconds}s`;
    const busy = this.controller.isBusy();
    const ask = el['ai-ask'] as HTMLButtonElement;
    ask.disabled = !this.controller.getEngine() || busy || this.mode === 'autopilot';
    ask.textContent = busy ? 'Thinking…' : 'Ask for a plan';
    (el['ai-apply'] as HTMLButtonElement).disabled = !this.proposal?.plan?.steps.length || this.mode === 'autopilot';
    // The mayor of the town on screen, whose instructions these are; staff get their department's part of them.
    const cityId = this.host.currentCityId();
    const admin = cityId ? this.halls.administration(cityId) : null;
    const seat = admin ? personaSeat(admin, admin.mayor, this.towns.state(cityId!)?.name ?? 'the town') : undefined;
    el['ai-api'].textContent = agentSystemPrompt(this.mode, { ...this.controller.context(this.saved.limits, cityId), seat, era: (cityId && this.towns.state(cityId)) || undefined });
    if (!this.el['ai-status'].textContent) this.setStatus(this.readyText(), false);
  }

  private setStatus(text: string, busy: boolean, warning = false): void {
    const status = this.el['ai-status'];
    status.textContent = text;
    status.classList.toggle('maintenance-warning', warning);
    status.classList.toggle('ai-busy', busy);
    if (!busy) this.render();
  }

  private renderPlan(proposal?: AgentProposal, results?: AgentStepResult[]): void {
    const box = this.el['ai-plan'];
    box.replaceChildren();
    const para = (text: string, className = 'town-planner-connection-hint') => {
      const p = document.createElement('p');
      p.className = className;
      p.textContent = text;
      box.append(p);
      return p;
    };
    if (!proposal) {
      para(this.controller.isBusy() ? 'Thinking…' : 'Ask for a plan to see what the AI mayor would do here.');
      return;
    }
    para(`${proposal.cityName} · ${(proposal.ms / 1000).toFixed(1)}s`, 'ai-plan-meta');
    if (!proposal.plan) {
      para(proposal.problems.join('. '), 'town-planner-connection-hint maintenance-warning');
      const raw = document.createElement('pre');
      raw.className = 'ai-raw';
      raw.textContent = proposal.raw.slice(0, 2000);
      box.append(raw);
      return;
    }
    if (proposal.plan.summary) para(proposal.plan.summary, 'ai-plan-summary');
    // What the member looked up, and what they made of it.
    if (proposal.lookups.length) {
      const looked = document.createElement('ul');
      looked.className = 'ai-steps';
      for (const { step, ok, detail } of proposal.lookups) {
        const item = document.createElement('li');
        item.classList.add(ok ? 'ai-ok' : 'ai-failed');
        const title = document.createElement('strong');
        title.textContent = describeStep(step);
        const small = document.createElement('small');
        small.textContent = detail;
        item.append(title, small);
        looked.append(item);
      }
      box.append(looked);
      if (proposal.plan.thought) para(proposal.plan.thought);
    }
    const list = document.createElement('ol');
    list.className = 'ai-steps';
    // Steps the executor added itself (Auto maintain connecting what was built) come after the plan's own.
    const steps = [...proposal.plan.steps, ...(results ?? []).slice(proposal.plan.steps.length).map(r => r.step)];
    steps.forEach((step, i) => {
      const item = document.createElement('li');
      const result = results?.[i];
      if (result?.automatic) item.classList.add('ai-automatic');
      if (result) item.classList.add(result.ok ? 'ai-ok' : 'ai-failed');
      const title = document.createElement('strong');
      title.textContent = result?.automatic ? `Then: ${describeStep(step)}` : describeStep(step);
      item.append(title);
      const detail = result ? result.detail : step.why;
      if (detail) {
        const small = document.createElement('small');
        small.textContent = detail;
        item.append(small);
      }
      list.append(item);
    });
    box.append(list);
    if (proposal.problems.length) para(`Left out: ${proposal.problems.join('; ')}`, 'town-planner-connection-hint maintenance-warning');
  }

  private addLog(entry: AgentLogEntry): void {
    this.log.unshift(entry);
    this.log.length = Math.min(this.log.length, LOG_LIMIT);
    const list = this.el['ai-log'];
    const item = document.createElement('li');
    item.className = entry.ok ? 'ai-ok' : 'ai-failed';
    const time = new Date(entry.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    item.textContent = `${time} ${entry.cityName}: ${entry.text}`;
    list.prepend(item);
    while (list.children.length > LOG_LIMIT) list.lastElementChild?.remove();
  }
}

export function describeStep(step: AgentStep): string {
  switch (step.op) {
    case 'maintain': return `Auto maintain ${step.categories.join(', ')} with up to ${Math.round(step.budgetShare * 100)}% of the treasury`;
    case 'setTaxes': return `Set taxes: ${(['residential', 'commercial', 'industrial'] as const).filter(k => step[k] !== undefined).map(k => `${k} ${step[k]}`).join(', ')}`;
    case 'takeLoan': return `Borrow ${formatMoney(step.amount)} over ${step.termDays} days`;
    case 'repayLoan': return `Repay loan ${step.loanId}`;
    case 'upgrade': return `Upgrade building ${step.buildingId}`;
    case 'build': return `Build a ${BUILDING_DEFS[step.type].label}${step.near ? ` near (${step.near.x},${step.near.z})` : ''}`;
    case 'setPumpLevel': return `Set pump ${step.buildingId} to level ${step.level}`;
    case 'zone':
      if (step.shape) {
        const size = step.shape === 'ring' ? ` ${step.radius} cells out with a hole of ${step.inner}`
          : step.width ? ` ${step.width}×${step.height} cells` : step.radius ? ` ${step.radius} cells out` : '';
        return `Zone ${step.density} ${step.kind} land in ${/^[aeiou]/.test(step.shape) ? 'an' : 'a'} ${step.shape}${size} around (${step.near?.x},${step.near?.z}), streets included`;
      }
      return `Zone ${step.lots} ${step.density} ${step.kind} lot${step.lots === 1 ? '' : 's'}${step.near ? ` near (${step.near.x},${step.near.z})` : ''}`;
    case 'road': return `Lay ${step.kind === 'avenue' ? 'an avenue' : step.kind === 'highway' ? 'a highway' : 'a street'} ${step.from ? `from (${step.from.x},${step.from.z}) ` : ''}to (${step.to.x},${step.to.z})`;
    case 'streets': return `Lay out a ${step.size} block of streets near (${step.near.x},${step.near.z})`;
    case 'wait': return 'Wait: nothing needed';
    case 'find': return `Find ${step.what}${step.near ? ` near (${step.near.x},${step.near.z})` : ''}`;
    case 'report': return `Get the ${step.topic === 'townhall' ? 'town hall' : step.topic} report`;
    case 'goal': return `Set a goal: ${step.goal}`;
    case 'closeGoal': return `Close goal ${step.goalId} as ${step.outcome}`;
    case 'hire': return `Hire a ${step.title} for ${AGENT_DEPARTMENTS[step.department].label.toLowerCase()}`;
    case 'dismiss': return `Dismiss ${step.staffId}`;
  }
}

