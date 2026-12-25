import type { PascalConnection } from '../desktop/pascalConnection.js';
import type { BuildingTarget, PascalBuilding, PascalScene } from '../world/explore/PascalInterior.js';
import { readPascalBuilding } from '../world/explore/PascalInterior.js';
import { getPascalTemplate, getStackedPascalTemplate, makeInteriorPlan } from '../world/explore/InteriorPlans.js';
import { JUNIPER_COURT_MODEL, JUNIPER_COURT_SCENE } from '../world/JuniperCourt.js';
import { downloadDLCCart, exportBuildingAsDLCCart } from '../cart/dlcCart.js';
import { PascalDesignAssistant, type UseModel } from './PascalDesignAssistant.js';
import './styles/pascal-editor.css';

interface Project {
  id: string;
  origin: string;
  graph?: PascalScene;
  version?: number;
}

interface Revision {
  version: number;
  graph: PascalScene;
}

const projectKey = (cityId: string) => `cityzen-pascal-projects:${cityId}`;

export class PascalBuildingEditor {
  private readonly dialog = document.createElement('dialog');
  private readonly frame: HTMLIFrameElement;
  private readonly status: HTMLElement;
  private readonly retry: HTMLButtonElement;
  private readonly exportDlcButton: HTMLButtonElement;
  private readonly closeButton: HTMLButtonElement;
  private readonly assistant: PascalDesignAssistant;
  private projects: Record<string, Project> = {};
  private cityId: string | null = null;
  private session: AbortController | null = null;
  private refreshTimer?: ReturnType<typeof setTimeout>;
  private previewUntil = 0;
  private nativeWindow = false;
  private target?: BuildingTarget;

  constructor(
    parent: HTMLElement,
    private readonly apply: (lotId: string, plan: PascalBuilding) => void,
    private readonly clear: () => void,
    private readonly openConnection: () => Promise<PascalConnection>,
    useModel: UseModel,
  ) {
    this.dialog.className = 'pascal-editor';
    this.dialog.setAttribute('aria-labelledby', 'pascal-editor-title');
    this.dialog.innerHTML = `
      <header>
        <h2 id="pascal-editor-title">Building Design</h2>
        <p role="status"></p>
        <div class="pascal-editor-actions">
          <button class="hud-button" type="button" data-action="export-dlc" disabled title="Export this building as a shareable pngcart DLC cart">Save as DLC Cart</button>
          <button class="hud-button" type="button" data-action="close">Back to CityZen</button>
        </div>
      </header>
      <div class="pascal-editor-retry" hidden>
        <button class="hud-button" type="button">Retry</button>
      </div>
      <iframe title="Pascal building editor" allow="fullscreen" hidden></iframe>`;
    this.frame = this.dialog.querySelector('iframe')!;
    this.status = this.dialog.querySelector('[role=status]')!;
    this.retry = this.dialog.querySelector('.pascal-editor-retry button')!;
    this.exportDlcButton = this.dialog.querySelector('[data-action="export-dlc"]')!;
    this.closeButton = this.dialog.querySelector('[data-action="close"]')!;
    this.exportDlcButton.addEventListener('click', () => void this.exportCurrentAsDLC());
    this.closeButton.addEventListener('click', () => this.dialog.close());
    this.assistant = new PascalDesignAssistant(this.frame, useModel);
    this.dialog.querySelector('header')!.after(this.assistant.element);
    this.dialog.addEventListener('close', () => {
      if (!this.dialog.open && !this.nativeWindow) {
        this.previewUntil = Date.now() + 6000;
        if (this.frame.hidden) this.disconnect();
      }
    });
    this.retry.addEventListener('click', () => {
      if (this.target) void this.connect(this.target);
    });
    parent.append(this.dialog);
  }

  isOpen(): boolean {
    return this.dialog.open;
  }

  setCity(cityId: string | null): void {
    if (cityId === this.cityId) return;
    this.disconnect();
    this.dialog.close();
    this.target = undefined;
    this.cityId = cityId;
    this.projects = {};
    this.clear();
    if (!cityId) return;
    try {
      this.projects = JSON.parse(localStorage.getItem(projectKey(cityId)) ?? '{}');
      for (const [id, project] of Object.entries(this.projects)) {
        if (!project.graph) continue;
        try { this.apply(id, readPascalBuilding(project.graph)); }
        catch (error) { console.warn(`Could not restore Pascal design for ${id}`, error); }
      }
    } catch (error) {
      this.projects = {};
      console.warn('Could not read saved Pascal designs', error);
    }
  }

  show(cityId: string, target: BuildingTarget): void {
    this.setCity(cityId);
    if (!this.dialog.open) this.dialog.showModal();
    this.target = target;
    void this.connect(target);
  }

  private disconnect(): void {
    this.session?.abort();
    this.nativeWindow = false;
    clearTimeout(this.refreshTimer);
    this.frame.removeAttribute('src');
    this.frame.hidden = true;
    this.assistant.setAvailable(false);
  }

  private persist(): boolean {
    try {
      if (this.cityId) localStorage.setItem(projectKey(this.cityId), JSON.stringify(this.projects));
      return true;
    } catch {
      return false;
    }
  }

  private async connect(target: BuildingTarget): Promise<void> {
    this.disconnect();
    const session = this.session = new AbortController();
    const signal = session.signal;
    this.retry.parentElement!.hidden = true;
    this.status.textContent = 'Preparing the building editor…';
    let connection: PascalConnection;
    let revision: Revision;
    let project = this.projects[target.id];
    try {
      connection = await this.openConnection();
      signal.throwIfAborted();
      let fresh = !project || project.origin !== connection.key;
      if (!fresh) {
        const response = await connection.request(project.id, undefined, signal);
        fresh = response.status === 404;
        if (!fresh) revision = await this.read(response);
      }
      if (fresh) {
        const id = crypto.randomUUID().replaceAll('-', '');
        const plan = makeInteriorPlan(target.key, 'house', target.cottage ? 'cottage' : undefined);
        const stacked = target.initialFloors && target.initialFloors > 1;
        const graph = project?.graph ?? (target.template === JUNIPER_COURT_MODEL ? JUNIPER_COURT_SCENE
          : stacked ? getStackedPascalTemplate(target.initialFloors!, !!target.office) : getPascalTemplate(plan.id));
        const name = stacked ? target.office ? 'office building' : 'apartment building' : plan.id.replaceAll('-', ' ');
        const body = JSON.stringify({ id, name: target.name ?? `CityZen ${name}`, graph });
        const response = await connection.request(undefined, body, signal);
        if (!response.ok) throw new Error(`Pascal returned ${response.status} when creating the project.`);
        project = { id, origin: connection.key, graph: project?.graph };
        revision = await this.read(await connection.request(id, undefined, signal));
        project.version = revision.version;
      }
      if (signal.aborted) return;
      this.projects[target.id] = project;
      const remembered = this.persist();
      if (connection.openProject) {
        this.nativeWindow = true;
        this.previewUntil = Infinity;
        const stop = connection.onWindowClosed?.(() => {
          this.previewUntil = Date.now() + 6000;
        });
        if (stop) signal.addEventListener('abort', stop, { once: true });
        await connection.openProject(project.id);
        signal.throwIfAborted();
        this.dialog.close();
      } else {
        this.frame.src = connection.editorUrl?.(project.id) ?? `${connection.origin}/project/${encodeURIComponent(project.id)}`;
        this.frame.hidden = false;
        this.assistant.setAvailable(!!connection.assistant);
      }
      this.status.textContent = remembered ? 'Pascal autosaves to CityZen' : 'Connected. CityZen could not store a local copy.';
      if (!project.graph && revision!.graph) project.graph = revision!.graph;
      this.exportDlcButton.disabled = !project.graph;
      if ((!fresh && project.version !== revision!.version) || (fresh && !target.template && (target.initialFloors ?? 1) > 1)) {
        this.applyRevision(target.id, project, revision!);
      }
    } catch (error) {
      if (signal.aborted) return;
      this.nativeWindow = false;
      console.error('Building editor could not open', error);
      this.status.textContent = error instanceof Error && error.message.includes('pascal:build')
        ? error.message : 'CityZen couldn’t open the building editor.';
      this.retry.parentElement!.hidden = false;
      if (this.dialog.open) this.retry.focus();
      return;
    }

    let version = revision!.version;
    const refresh = async () => {
      if (signal.aborted || (!this.dialog.open && Date.now() > this.previewUntil)) return;
      try {
        const next = await this.read(await connection.request(project.id, undefined, signal));
        if (signal.aborted) return;
        if (next.version !== version) {
          version = next.version;
          this.applyRevision(target.id, project, next);
        }
      } catch (error) {
        if (signal.aborted) return;
        console.error('Building editor stopped syncing', error);
        this.status.textContent = 'CityZen couldn’t sync building changes.';
        this.retry.parentElement!.hidden = false;
        return;
      }
      if (!signal.aborted) this.refreshTimer = setTimeout(refresh, 1500);
    };
    this.refreshTimer = setTimeout(refresh, 1500);
  }

  private async read(response: Response): Promise<Revision> {
    if (!response.ok) throw new Error(`Pascal returned ${response.status}.`);
    const value = await response.json() as Revision;
    if (!Number.isInteger(value.version) || !value.graph?.nodes) throw new Error('Pascal returned an invalid scene.');
    return value;
  }

  private applyRevision(lotId: string, project: Project, revision: Revision): void {
    try {
      this.apply(lotId, readPascalBuilding(revision.graph));
      project.graph = revision.graph;
      project.version = revision.version;
      this.exportDlcButton.disabled = false;
      this.status.textContent = this.persist() ? 'CityZen updated' : 'CityZen updated. Local preview could not be stored.';
    } catch (error) {
      this.status.textContent = error instanceof Error
        ? `Saved in Pascal. CityZen kept the last playable version. ${error.message}.`
        : 'Saved in Pascal. CityZen kept the last playable version.';
    }
  }

  private async exportCurrentAsDLC(): Promise<void> {
    const target = this.target;
    const project = target ? this.projects[target.id] : undefined;
    if (!target || !project?.graph) {
      this.status.textContent = 'Save or make a change in the building first.';
      return;
    }
    const suggested = target.name?.replace(/^CityZen\s+/i, '').trim() || 'Custom Building';
    const title = window.prompt('Name your DLC building cart:', suggested);
    if (!title || !title.trim()) return;

    this.exportDlcButton.disabled = true;
    this.status.textContent = 'Exporting DLC cart…';
    try {
      const building = readPascalBuilding(project.graph);
      const cart = await exportBuildingAsDLCCart(building, { title: title.trim() });
      downloadDLCCart(cart);
      this.status.textContent = `Saved ${cart.filename} — add it to Cart Launcher and plug it into CityZen's Extension slot!`;
    } catch (error) {
      console.error('Could not export DLC cart', error);
      this.status.textContent = error instanceof Error
        ? `Could not export DLC cart: ${error.message}`
        : 'Could not export DLC cart.';
    } finally {
      this.exportDlcButton.disabled = !project.graph;
    }
  }
}
