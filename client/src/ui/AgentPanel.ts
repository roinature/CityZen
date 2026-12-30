import {
  AGENT_DEPARTMENTS, BUILDING_DEFS, BuildingType, DEFAULT_AGENT_LIMITS, agentSystemPrompt, formatMoney, personaSeat,
  type AgentLimits, type AgentMode, type AgentStep, type AgentStepResult,
} from '@cityzen/shared';
import { AgentController, type AgentLogEntry, type AgentProposal, type AgentTowns } from '../agent/AgentController.js';
import type { TownHalls } from '../agent/townHall.js';
import { WEBGPU_MODELS, loadWebGpuModel, openAiCompatibleModel, webGpuAvailable, webGpuModelCached, type LlmEngine } from '../agent/llm.js';

import { SECONDARY_ART_ICONS } from './secondaryToolbarIcons.js';
import { MODERN_BUILDING_ICONS, MODERN_CATEGORY_ICONS, MODERN_SERVICE_ICONS } from './modernToolbarIcons.js';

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
const SCENARIOS: ReadonlyArray<{ label: string; icon: string; text: string }> = [
  { label: 'Balanced growth', icon: MODERN_CATEGORY_ICONS.Zones, text: 'Grow the town steadily. Keep every building powered, watered and drained, cover all zones with police and fire, and keep net income positive.' },
  { label: 'Green city', icon: MODERN_CATEGORY_ICONS.Parks, text: 'Run on clean power only: never build coal, replace coal plants when it pays, and add parks as the town grows. Growth can be slower.' },
  { label: 'Fix the budget', icon: SECONDARY_ART_ICONS.finance, text: 'The town is losing money. Get net income positive first: adjust taxes carefully (stay at 12 or below), avoid new upkeep, repay loans when cash allows.' },
  { label: 'Boom town', icon: MODERN_BUILDING_ICONS[BuildingType.ZONE_COMMERCIAL]!, text: 'Grow as fast as possible. Zone new land whenever there is demand, upgrade grown zones, and keep utilities ahead of growth. Borrowing is fine if income can repay it.' },
  { label: 'Services first', icon: MODERN_SERVICE_ICONS.health, text: 'Make residents happy: full coverage of police, fire, clinics, schools and arts before zoning more land.' },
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
  private applying = false;
  private disposed = false;
  private apiTimer: ReturnType<typeof setTimeout> | null = null;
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
      <div class="town-planner town-planner-game ai-mayor ai-mayor-game" role="dialog" aria-modal="true" aria-labelledby="ai-mayor-title">
        <header class="town-planner-header">
          <img src="${SECONDARY_ART_ICONS.aiMayor}" alt="" />
          <div><span class="town-planner-eyebrow">Big ideas. Tiny robot hat.</span>
            <h2 id="ai-mayor-title">AI Mayor</h2>
            <p>A second opinion. A first-class sense of civic importance.</p>
          </div>
          <button type="button" class="hud-button town-planner-close" id="ai-dismiss" aria-label="Close AI mayor">×</button>
        </header>
        <div class="town-planner-preview ai-mayor-column">
          <section class="ai-desk" aria-labelledby="ai-desk-title">
            <div class="ai-desk-heading"><h3 id="ai-desk-title">From the mayor’s desk</h3><span id="ai-plan-state">Awaiting a brief</span></div>
            <div id="ai-plan" class="ai-plan" tabindex="0" role="region" aria-label="Mayor’s plan"></div>
            <p class="ai-desk-caption">Ambition, with a paper trail.</p>
          </section>
          <div class="ai-mode" role="radiogroup" aria-label="What the AI mayor does">
            <label class="ai-mode-card">
              <input type="radio" name="ai-mode" value="advisor" checked />
              <img src="${SECONDARY_ART_ICONS.townChat}" alt="" />
              <strong>Advisor</strong><small>Big ideas. You give the go-ahead.</small>
            </label>
            <label class="ai-mode-card">
              <input type="radio" name="ai-mode" value="autopilot" />
              <img src="${SECONDARY_ART_ICONS.aiMayor}" alt="" />
              <strong>Autopilot</strong><small>Takes turns running your towns, within your limits.</small>
            </label>
          </div>
          <section class="ai-activity" aria-labelledby="ai-activity-title">
            <div class="ai-activity-heading"><h3 id="ai-activity-title">Around the town hall</h3><span id="ai-log-count">No activity yet</span></div>
            <div class="ai-activity-body"><p id="ai-log-empty">Quiet for now. Suspiciously well organised.</p>
              <ol class="ai-log" id="ai-log" aria-live="polite" aria-relevant="additions" tabindex="0" aria-label="Mayor activity"></ol>
            </div>
          </section>
        </div>

        <div class="town-planner-settings">
          <section class="town-planner-section ai-connection">
            <h3><span>01</span> Meet your mayor</h3>
            <div class="option-row">
              <label for="ai-provider">Model runs</label>
              <select id="ai-provider" class="ai-input">
                <option value="webgpu">In this browser (WebGPU)</option>
                <option value="server">On a local server (Ollama, LM Studio…)</option>
              </select>
            </div>
            <div class="ai-provider-fields">
              <div class="option-row" data-for="webgpu">
                <label for="ai-model">Model</label>
                <select id="ai-model" class="ai-input">${WEBGPU_MODELS.map(m => `<option value="${m.id}">${m.label}</option>`).join('')}</select>
              </div>
              <p class="ai-model-note" data-for="webgpu">First visit downloads the model. Later visits use the browser cache.</p>
              <div class="option-row" data-for="server">
                <label for="ai-server-url">Server</label>
                <input id="ai-server-url" class="ai-input" type="url" spellcheck="false" />
              </div>
              <div class="option-row" data-for="server">
                <label for="ai-server-model">Model name</label>
                <input id="ai-server-model" class="ai-input" type="text" spellcheck="false" />
              </div>
            </div>
            <div class="ai-load-row">
              <button type="button" class="menu-btn" id="ai-load">Load model</button>
              <progress id="ai-progress" aria-label="Model download progress" max="1" value="0" hidden></progress>
              <label class="ai-auto-load"><input type="checkbox" id="ai-auto-load" /> Auto-load on start</label>
            </div>
            <p class="town-planner-connection-hint" id="ai-status" role="status" aria-live="polite"></p>
          </section>
          <section class="town-planner-section ai-agenda">
            <h3><span>02</span> Set the agenda</h3>
            <div class="ai-scenarios" role="group" aria-label="Suggested agendas">
              ${SCENARIOS.map((s, i) => `<button type="button" class="menu-btn ai-chip" data-scenario="${i}" aria-pressed="false"><img src="${s.icon}" alt="" /><strong>${s.label}</strong></button>`).join('')}
            </div>
            <label class="ai-instructions-label" for="ai-instructions">Your instructions. Their problem.</label>
            <textarea id="ai-instructions" class="ai-input" rows="3" placeholder="Keep taxes at 9, never build coal, reach 5,000 people…"></textarea>
          </section>
          <section class="town-planner-section ai-limits">
            <h3><span>03</span> You still hold the keys</h3>
            <div class="option-row">
              <label for="ai-spend">Spend per step</label>
              <input type="range" id="ai-spend" min="5" max="100" step="5" />
              <span class="option-value" id="ai-spend-val"></span>
            </div>
            <div class="ai-limit-grid">
              <label class="ai-limit"><input type="checkbox" data-limit="keepSolvent" /><span><strong>Stay solvent</strong><small>Decline maintenance that would leave the town losing money.</small></span></label>
              <label class="ai-limit"><input type="checkbox" data-limit="connectBuilt" /><span><strong>Connect new builds</strong><small>Follow building with utilities, police and fire coverage.</small></span></label>
              <label class="ai-limit"><input type="checkbox" data-limit="allowBuild" /><span><strong>Build &amp; zone</strong><small>Buildings, new lots and streets.</small></span></label>
              <label class="ai-limit"><input type="checkbox" data-limit="allowTaxes" /><span><strong>Change taxes</strong><small>A little fiscal elbow room.</small></span></label>
              <label class="ai-limit"><input type="checkbox" data-limit="allowLoans" /><span><strong>Take loans</strong><small>May borrow for the town.</small></span></label>
              <label class="ai-limit"><input type="checkbox" id="ai-keep-auto" /><span><strong>Keep the crew on call</strong><small>Auto Maintain continues under autopilot, using saved settings or defaults.</small></span></label>
            </div>
            <div class="option-row">
              <label for="ai-rest">Rest between towns</label>
              <input type="range" id="ai-rest" min="5" max="120" step="5" />
              <span class="option-value" id="ai-rest-val"></span>
            </div>
          </section>
          <details class="ai-details town-planner-details" id="ai-rules">
            <summary>The fine print <span>Model API &amp; rules</span></summary>
            <pre id="ai-api" tabindex="0"></pre>
          </details>
        </div>
        <footer class="town-planner-footer ai-footer">
          <p id="ai-mode-hint">Advisor proposes. You approve. Nothing is built until you apply the plan.</p>
          <div class="options-buttons">
            <button type="button" class="menu-btn" id="ai-close">Close</button>
            <button type="button" class="menu-btn" id="ai-ask">Ask for a plan</button>
            <button type="button" class="menu-btn town-planner-build" id="ai-apply" disabled>Apply plan</button>
          </div>
        </footer>
      </div>`;
    parent.appendChild(this.overlay);
    for (const node of this.overlay.querySelectorAll<HTMLElement>('[id]')) this.el[node.id] = node;
    this.bind();
    this.renderPlan();
    this.render();
    void this.autoLoad();
  }

  show(): void {
    this.overlay.style.display = 'flex';
    this.render();
    if (!this.controller.getEngine() && !this.loading) void this.checkWebGpu();
  }

  hide(): void {
    this.cancelApiRender();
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
    this.disposed = true;
    this.cancelApiRender();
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
    el['ai-dismiss'].addEventListener('click', () => this.hide());
    el['ai-rules'].addEventListener('toggle', () => this.scheduleApiRender());

    const provider = el['ai-provider'] as HTMLSelectElement;
    provider.value = this.saved.provider;
    provider.addEventListener('change', () => { this.saved.provider = provider.value as Provider; this.save(); this.render(); void this.checkWebGpu(); });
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
    instructions.addEventListener('input', () => { this.saved.instructions = instructions.value; this.save(); this.renderScenarios(); this.refreshAutopilot(); });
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
    el['ai-apply'].addEventListener('click', () => void this.applyProposal());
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
    const available = await webGpuAvailable();
    if (this.disposed || this.saved.provider !== 'webgpu' || this.loading || this.controller.getEngine()) return;
    if (!available) {
      this.setStatus('This browser has no WebGPU. Use a recent Chrome or Edge, or run the model on a local server.', false, true);
    }
  }

  /** Loads again the model the player loaded last time, if it needs no download (a local server is just reconnected). */
  private async autoLoad(): Promise<void> {
    if (this.disposed || !this.saved.autoLoad || !this.saved.loadedOnce) return;
    if (this.saved.provider === 'webgpu') {
      if (!await webGpuAvailable() || !await webGpuModelCached(this.saved.modelId)) return;
    }
    if (!this.disposed) await this.loadModel();
  }

  private async loadModel(): Promise<void> {
    if (this.loading || this.disposed) return;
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
          if (this.disposed) return;
          progress.value = p.progress;
          this.setStatus(p.text, true);
        });
        if (this.disposed) { engine.dispose(); return; }
        this.controller.setEngine(engine);
      } else {
        if (!this.saved.serverUrl || !this.saved.serverModel) throw new Error('Enter the server address and model name');
        this.setStatus(`Checking ${this.saved.serverUrl}…`, true);
        const engine = openAiCompatibleModel(this.saved.serverUrl, this.saved.serverModel);
        await engine.complete([{ role: 'user', content: 'Answer with the word ready.' }], { maxTokens: 5 });
        if (this.disposed) { engine.dispose(); return; }
        this.controller.setEngine(engine);
      }
      this.saved.loadedOnce = true;
      this.save();
      this.setStatus(this.readyText(), false);
    } catch (error) {
      if (this.disposed) return;
      const text = (error as Error).message || String(error);
      const hint = this.saved.provider === 'server' && /fetch/i.test(text)
        ? ' Is the server running, and does it allow this page (for Ollama, set OLLAMA_ORIGINS)?' : '';
      this.setStatus(`Could not load the model: ${text}.${hint}`, false, true);
    } finally {
      this.loading = false;
      progress.hidden = true;
      if (!this.disposed) this.render();
      // The chat shows whether anybody is in.
      this.host.onThinking?.(null);
    }
  }

  private readyText(): string {
    const engine = this.controller.getEngine();
    if (!engine) return this.saved.provider === 'server'
      ? 'No model connected. Connect your local server to put the mayor on duty.'
      : 'No model loaded. Pick a model and load it to put the mayor on duty.';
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
    // New plans update the desk without moving either column or the page.
  }

  private async applyProposal(): Promise<void> {
    const proposal = this.proposal;
    if (!proposal?.plan || (this.el['ai-apply'] as HTMLButtonElement).disabled) return;
    this.applying = true;
    this.setStatus('Putting the plan to work…', true);
    // Let the pressed button and busy state paint before commands change the live town.
    await new Promise(resolve => setTimeout(resolve, 30));
    try {
      if (this.disposed) return;
      const results = this.controller.apply(proposal.cityId, proposal.plan, this.saved.limits, proposal);
      this.proposal = null;
      this.renderPlan(proposal, results);
      const done = results.filter(r => r.ok && r.step.op !== 'wait').length;
      this.host.toast(`AI mayor: ${done} of ${results.length} steps carried out in ${proposal.cityName}`);
      this.setStatus(this.readyText(), false);
    } catch (error) {
      this.setStatus(`The plan could not be applied: ${(error as Error).message}`, false, true);
    } finally {
      this.applying = false;
      if (!this.disposed) this.render();
    }
  }

  // ── Drawing ──

  private render(): void {
    const { el } = this;
    const server = this.saved.provider === 'server';
    this.overlay.querySelectorAll<HTMLElement>('[data-for]').forEach(row => { row.hidden = row.dataset.for !== this.saved.provider; });
    el['ai-load'].textContent = this.loading ? 'Loading…' : this.controller.getEngine() ? 'Reload model' : server ? 'Connect' : 'Load model';
    (el['ai-load'] as HTMLButtonElement).disabled = this.loading || this.applying || this.controller.isBusy();
    this.renderScenarios();
    el['ai-spend-val'].textContent = `${Math.round(this.saved.limits.maxSpendShare * 100)}%`;
    el['ai-rest-val'].textContent = `${this.saved.restSeconds}s`;
    for (const id of ['ai-spend', 'ai-rest']) {
      const range = el[id] as HTMLInputElement;
      range.style.setProperty('--range-fill', `${(range.valueAsNumber - Number(range.min)) / (Number(range.max) - Number(range.min)) * 100}%`);
    }
    for (const id of ['ai-provider', 'ai-model', 'ai-server-url', 'ai-server-model']) {
      (el[id] as HTMLInputElement | HTMLSelectElement).disabled = this.loading;
    }
    el['ai-mode-hint'].textContent = this.mode === 'autopilot'
      ? 'Autopilot carries out plans across your towns, within your limits. Choose Advisor to take back control.'
      : 'Advisor proposes. You approve. Nothing is built until you apply the plan.';
    this.renderActions();
    this.scheduleApiRender();
    if (!el['ai-status'].textContent) this.setStatus(this.readyText(), false);
  }

  /** Cheap updates for progress events; no prompt building or plan replacement. */
  private renderActions(): void {
    const busy = this.controller.isBusy();
    (this.el['ai-load'] as HTMLButtonElement).disabled = this.loading || this.applying || busy;
    this.overlay.querySelectorAll<HTMLInputElement>('input[name="ai-mode"]').forEach(radio => { radio.disabled = this.applying; });
    const emptyHeading = this.el['ai-plan'].querySelector('h4');
    if (emptyHeading) {
      emptyHeading.textContent = busy ? 'Consulting the paperwork…' : 'Good intentions. Pending paperwork.';
      this.el['ai-plan-state'].textContent = busy ? 'Thinking…' : 'Awaiting a brief';
      const note = emptyHeading.parentElement!.querySelector('p')!;
      note.textContent = busy
        ? 'The mayor is weighing things up. You can keep setting the agenda.'
        : this.controller.getEngine() ? 'Set the agenda, then ask for a plan. The mayor will take it from here.'
          : 'Connect a model, set the agenda, and give your mayor something to think about.';
    }
    const ask = this.el['ai-ask'] as HTMLButtonElement;
    ask.disabled = this.loading || this.applying || !this.controller.getEngine() || busy || this.mode === 'autopilot';
    ask.textContent = busy ? 'Thinking…' : 'Ask for a plan';
    const apply = this.el['ai-apply'] as HTMLButtonElement;
    apply.disabled = this.loading || this.applying || busy || !this.proposal?.plan?.steps.length || this.mode === 'autopilot';
    apply.textContent = this.applying ? 'Applying…' : 'Apply plan';
    this.el['ai-plan'].setAttribute('aria-busy', String(busy || this.applying));
  }

  private renderScenarios(): void {
    this.overlay.querySelectorAll<HTMLButtonElement>('[data-scenario]').forEach(button => {
      button.setAttribute('aria-pressed', String(SCENARIOS[Number(button.dataset.scenario)].text === this.saved.instructions));
    });
  }

  private cancelApiRender(): void {
    if (this.apiTimer !== null) clearTimeout(this.apiTimer);
    this.apiTimer = null;
  }

  /** The long developer reference is generated only on request, after a burst of edits. */
  private scheduleApiRender(): void {
    this.cancelApiRender();
    if (this.disposed || !this.isVisible() || !(this.el['ai-rules'] as HTMLDetailsElement).open) return;
    this.apiTimer = setTimeout(() => {
      this.apiTimer = null;
      const cityId = this.host.currentCityId();
      const city = cityId ? this.towns.state(cityId) : null;
      const admin = cityId ? this.halls.administration(cityId) : null;
      const seat = admin ? personaSeat(admin, admin.mayor, city?.name ?? 'the town') : undefined;
      const text = agentSystemPrompt(this.mode, { ...this.controller.context(this.saved.limits, cityId), seat, era: city ?? undefined });
      if (this.el['ai-api'].textContent !== text) this.el['ai-api'].textContent = text;
    }, 100);
  }

  private setStatus(text: string, busy: boolean, warning = false): void {
    if (this.disposed) return;
    const status = this.el['ai-status'];
    status.textContent = text;
    status.classList.toggle('maintenance-warning', warning);
    status.classList.toggle('ai-busy', busy);
    this.renderActions();
  }

  private renderPlan(proposal?: AgentProposal, results?: AgentStepResult[]): void {
    const box = this.el['ai-plan'];
    const scrollTop = box.scrollTop;
    box.replaceChildren();
    this.el['ai-plan-state'].textContent = results ? 'Filed & actioned' : proposal ? 'Plan on your desk' : this.controller.isBusy() ? 'Thinking…' : 'Awaiting a brief';
    const para = (text: string, className = 'town-planner-connection-hint') => {
      const p = document.createElement('p');
      p.className = className;
      p.textContent = text;
      box.append(p);
      return p;
    };
    if (!proposal) {
      const empty = document.createElement('div');
      empty.className = 'ai-plan-empty';
      const image = document.createElement('img');
      image.src = SECONDARY_ART_ICONS.aiMayor;
      image.alt = '';
      const heading = document.createElement('h4');
      heading.textContent = this.controller.isBusy() ? 'Consulting the paperwork…' : 'Good intentions. Pending paperwork.';
      const note = document.createElement('p');
      note.textContent = this.controller.getEngine() ? 'Set the agenda, then ask for a plan. The mayor will take it from here.' : 'Connect a model, set the agenda, and give your mayor something to think about.';
      empty.append(image, heading, note);
      box.append(empty);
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
    box.scrollTop = scrollTop;
  }

  private addLog(entry: AgentLogEntry): void {
    this.log.unshift(entry);
    this.log.length = Math.min(this.log.length, LOG_LIMIT);
    const list = this.el['ai-log'];
    const item = document.createElement('li');
    item.className = entry.ok ? 'ai-ok' : 'ai-failed';
    const time = new Date(entry.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    item.textContent = `${time} ${entry.cityName}: ${entry.text}`;
    const scrollTop = list.scrollTop;
    list.prepend(item);
    const addedHeight = item.getBoundingClientRect().height;
    while (list.children.length > LOG_LIMIT) list.lastElementChild?.remove();
    if (scrollTop > 0) list.scrollTop = scrollTop + addedHeight;
    this.el['ai-log-empty'].hidden = true;
    this.el['ai-log-count'].textContent = `${this.log.length} recent ${this.log.length === 1 ? 'update' : 'updates'}`;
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

