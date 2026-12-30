import { BuildingType, isRoad, isZone } from '@cityzen/shared';

const STORAGE_KEY = 'cityzen_first_city_guide_v1';
const WAR_STORAGE_KEY = 'cityzen_war_campaign_guide_v1';
const MODAL_SELECTOR = '.menu-overlay, .finance-overlay, .maslow-overlay, .share-overlay, .shop-overlay';

type Step =
  | 'welcome' | 'roads' | 'roadTool' | 'placeRoad' | 'zones' | 'zoneTool' | 'placeZone' | 'planner' | 'plannerTune' | 'done'
  | 'war_welcome' | 'war_panel' | 'war_train' | 'war_rts' | 'war_battle' | 'war_done';

const CITY_STEPS: readonly Step[] = [
  'welcome', 'roads', 'roadTool', 'placeRoad', 'zones', 'zoneTool', 'placeZone', 'planner', 'plannerTune', 'done',
];

const WAR_STEPS: readonly Step[] = [
  'war_welcome', 'war_panel', 'war_train', 'war_rts', 'war_battle', 'war_done',
];

const COPY: Record<Step, { eyebrow: string; title: string; body: string; cue: string }> = {
  welcome: { eyebrow: 'A CITY BEGINS', title: 'Your first little world', body: 'Every great town starts with a street and a place to call home. Let’s build both, then try the Town Planner together.', cue: 'You can explore freely, skip, or replay this guide from the Menu.' },
  roads: { eyebrow: '01 / THE FOUNDATION', title: 'Open the Roads catalog', body: 'Roads connect your neighbourhoods and bring your town to life. Choose Roads in the left build dock.', cue: 'Tap the highlighted Roads button.' },
  roadTool: { eyebrow: '01 / THE FOUNDATION', title: 'Choose a road', body: 'Pick a street style from the catalog. Dirt roads are a gentle way to start; streets work too.', cue: 'Select any road tile.' },
  placeRoad: { eyebrow: '01 / THE FOUNDATION', title: 'Draw your first street', body: 'Place a road on the map. You can drag to lay a longer stretch, or tap for a single tile.', cue: 'Your step completes when a road is built.' },
  zones: { eyebrow: '02 / A PLACE TO GROW', title: 'Open the Zones catalog', body: 'Zones tell the city where people can live, shop, and work. Open Zones in the left dock.', cue: 'Tap the highlighted Zones button.' },
  zoneTool: { eyebrow: '02 / A PLACE TO GROW', title: 'Choose a neighbourhood', body: 'Select a zone, then choose its density. Low density homes make a lovely first neighbourhood.', cue: 'Choose any zone and density.' },
  placeZone: { eyebrow: '02 / A PLACE TO GROW', title: 'Make room for people', body: 'Paint a zone near your street. Road access helps lots develop as your city grows.', cue: 'Your step completes when a zone is built.' },
  planner: { eyebrow: '03 / THINK BIGGER', title: 'Meet the Town Planner', body: 'The Town Planner sketches whole neighbourhoods for you. Open it from the right dock to see a live preview.', cue: 'Tap the highlighted Town Planner button.' },
  plannerTune: { eyebrow: '03 / THINK BIGGER', title: 'Shape your town', body: 'Try a town character or move a slider. Watch the preview change. “Build town” replaces the current layout, so you can simply cancel when you’re done looking.', cue: 'Try a preset or adjust a setting.' },
  done: { eyebrow: 'YOUR CITY, YOUR WAY', title: 'You’re the mayor now', body: 'You’ve built a street, made room for a neighbourhood, and seen how to sketch an entire town. Keep growing from here!', cue: 'Need a refresher? Replay this guide from the Menu.' },

  // Warfare Campaign Guided Tour
  war_welcome: { eyebrow: 'WAR CAMPAIGN · THE BORDER KEEP', title: 'Your fortified base is deployed', body: 'We’ve raised your starter Keep, Barracks, Granary, Iron & Stone Mine, Fields, Walls, Watchtower, and a small starting garrison. Let’s take command in 4 quick steps.', cue: 'You can skip anytime or open the Chronicle for story missions.' },
  war_panel: { eyebrow: '01 / ARMY & WAR RESOURCES', title: 'Open the War Command panel', body: 'Track Food, Iron, Stone, Manpower, training queues, Blacksmith upgrades, and wall defenses from the highlighted crossed-swords button.', cue: 'Tap the highlighted Army & War Resources button.' },
  war_train: { eyebrow: '02 / MUSTER YOUR FORCES', title: 'Train soldiers or build facilities', body: 'Click Train on Town Militia in the Train tab — or click any underlined “Requires …” link to jump straight to that building in the toolbar.', cue: 'Queue a soldier (or click Next to continue).' },
  war_rts: { eyebrow: '03 / COMMAND YOUR TROOPS', title: 'Direct your army (Overhead or Explore)', body: 'Toggle “⚔ RTS” to box-select troops and right-click to move, attack, or garrison walls. You can also enter Explore mode to lead nearby soldiers up close (G Follow, H Hold, J Charge, K Man Wall).', cue: 'Try RTS mode or continue to battle.' },
  war_battle: { eyebrow: '04 / VICTORY OR DEFEAT', title: 'Defend the Keep & raze enemy camps', body: 'Open the 🔥 Battle tab to Declare War (or follow Chronicle missions). Destroy all enemy camps & raiders for Victory & war spoils — don’t let raiders destroy your Keep!', cue: 'Ready to lead the shire?' },
  war_done: { eyebrow: 'COMMANDER READY', title: 'To arms, Lord Protector!', body: 'Expand your farms, mines, Archery Range, Stables, and Blacksmith to unlock Knights, Longbowmen, and Battering Rams.', cue: 'Good luck defending the shire!' },
};

/** A lightweight coach that observes real game actions without blocking the map. */
export class FirstCityGuide {
  private root: HTMLDivElement;
  private step: Step = 'welcome';
  private mode: 'city' | 'war' = 'city';
  private active = false;
  private highlighted: HTMLElement | null = null;
  private layoutQueued = false;
  private readonly modalObserver = new MutationObserver(() => this.queueLayout());

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'first-city-guide';
    this.root.hidden = true;
    parent.appendChild(this.root);
    const watchModals = () => {
      parent.querySelectorAll<HTMLElement>(MODAL_SELECTOR).forEach(overlay => {
        this.modalObserver.observe(overlay, { attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
      });
      this.queueLayout();
    };
    new MutationObserver(watchModals).observe(parent, { childList: true });
    watchModals();
    window.addEventListener('resize', () => this.queueLayout());
    document.addEventListener('click', (event) => {
      if (!this.active) return;
      const button = (event.target as Element | null)?.closest<HTMLButtonElement>('.build-categories button');
      if (this.step === 'roads' && button?.getAttribute('aria-label') === 'Roads') this.advance();
      else if (this.step === 'zones' && button?.getAttribute('aria-label') === 'Zones') this.advance();
    });
  }

  static hasCompleted(): boolean {
    try { return localStorage.getItem(STORAGE_KEY) === 'done'; } catch { return false; }
  }

  static hasCompletedWarGuide(): boolean {
    try { return localStorage.getItem(WAR_STORAGE_KEY) === 'done'; } catch { return false; }
  }

  start(): void {
    this.mode = 'city';
    this.step = 'welcome';
    this.active = true;
    this.render();
  }

  startWarfareCampaign(): void {
    this.mode = 'war';
    this.step = 'war_welcome';
    this.active = true;
    this.render();
  }

  warfarePanelOpened(): void {
    if (this.active && this.step === 'war_panel') this.advance();
  }

  warfareUnitTrained(): void {
    if (this.active && this.step === 'war_train') this.advance();
  }

  warfareRtsToggled(): void {
    if (this.active && this.step === 'war_rts') this.advance();
  }

  stop(): void {
    this.active = false;
    this.root.hidden = true;
    this.highlighted?.classList.remove('guide-highlight');
    this.highlighted = null;
    this.root.classList.remove('guide-beside-modal', 'guide-compact');
  }

  selected(type: BuildingType): void {
    if (!this.active) return;
    if (this.step === 'roadTool' && isRoad(type)) this.advance();
    else if (this.step === 'zoneTool' && isZone(type)) this.advance();
  }

  placed(type: BuildingType): void {
    if (!this.active) return;
    if (this.step === 'placeRoad' && isRoad(type)) this.advance();
    else if (this.step === 'placeZone' && isZone(type)) this.advance();
  }

  plannerOpened(): void {
    if (this.active && this.step === 'planner') this.advance();
  }

  plannerChanged(): void {
    if (this.active && this.step === 'plannerTune') this.advance();
  }

  private currentSteps(): readonly Step[] {
    return this.mode === 'war' ? WAR_STEPS : CITY_STEPS;
  }

  private advance(): void {
    const steps = this.currentSteps();
    this.step = steps[steps.indexOf(this.step) + 1] ?? steps[steps.length - 1];
    this.render();
  }

  private finish(): void {
    try { localStorage.setItem(this.mode === 'war' ? WAR_STORAGE_KEY : STORAGE_KEY, 'done'); } catch { /* Still works for this visit. */ }
    this.stop();
  }

  private render(): void {
    this.root.hidden = false;
    const { eyebrow, title, body, cue } = COPY[this.step];
    const steps = this.currentSteps();
    const index = steps.indexOf(this.step);
    const isHero = this.step === 'welcome' || this.step === 'done' || this.step === 'war_welcome' || this.step === 'war_done';
    const isDone = this.step === 'done' || this.step === 'war_done';
    const showNextBtn =
      this.step === 'welcome' || this.step === 'done'
      || this.step === 'war_welcome' || this.step === 'war_train' || this.step === 'war_rts' || this.step === 'war_battle' || this.step === 'war_done';
    const primaryLabel =
      this.step === 'welcome' ? 'Let’s build'
      : this.step === 'done' ? 'Start creating'
      : this.step === 'war_welcome' ? 'Begin briefing'
      : this.step === 'war_done' ? 'Take command'
      : 'Next step';

    this.root.innerHTML = `
      <div class="guide-card ${isHero ? 'guide-card-hero' : ''}" role="status" aria-live="polite">
        <div class="guide-top"><span class="guide-mark" aria-hidden="true">✦</span><span class="guide-eyebrow">${eyebrow}</span><button type="button" class="guide-skip">Skip guide</button></div>
        <div class="guide-progress" aria-label="Guide progress">${steps.slice(1, -1).map((_, i) => `<span class="${i < index ? 'complete' : ''} ${i === index - 1 ? 'current' : ''}"></span>`).join('')}</div>
        <h2>${title}</h2><p class="guide-body">${body}</p><p class="guide-cue">${cue}</p>
        ${showNextBtn ? `<button type="button" class="guide-primary">${primaryLabel} <span aria-hidden="true">→</span></button>` : ''}
      </div>`;
    this.root.querySelector('.guide-skip')?.addEventListener('click', () => this.finish());
    this.root.querySelector('.guide-primary')?.addEventListener('click', () => isDone ? this.finish() : this.advance());
    this.highlighted?.classList.remove('guide-highlight');
    const selector = this.step === 'roads' ? '.build-categories button[aria-label="Roads"]'
      : this.step === 'zones' ? '.build-categories button[aria-label="Zones"]'
        : this.step === 'planner' ? '.secondary-dock button[aria-label="Town Planner"]'
          : this.step === 'war_panel' ? '.utility-layer-bar button[data-layer="warfare"]' : null;
    this.highlighted = selector ? document.querySelector<HTMLElement>(selector) : null;
    this.highlighted?.classList.add('guide-highlight');
    this.queueLayout();
  }

  private queueLayout(): void {
    if (!this.active || this.layoutQueued) return;
    this.layoutQueued = true;
    requestAnimationFrame(() => {
      this.layoutQueued = false;
      if (this.active) this.layoutAroundModal();
    });
  }

  private layoutAroundModal(): void {
    const card = this.root.querySelector<HTMLElement>('.guide-card');
    if (!card) return;
    const visible = [...document.querySelectorAll<HTMLElement>(MODAL_SELECTOR)].filter(overlay =>
      getComputedStyle(overlay).display !== 'none' && overlay.getBoundingClientRect().width > 0,
    );
    const overlay = visible.at(-1);
    const panel = overlay && [...overlay.children].find(child => {
      const element = child as HTMLElement;
      return getComputedStyle(element).display !== 'none' && element.getBoundingClientRect().width > 0;
    }) as HTMLElement | undefined;
    if (!panel) {
      this.root.classList.remove('guide-beside-modal', 'guide-compact');
      card.style.left = card.style.top = card.style.width = card.style.maxHeight = '';
      return;
    }

    this.root.classList.add('guide-beside-modal');
    const rect = panel.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const leftSpace = rect.left;
    const rightSpace = viewportWidth - rect.right;
    const side = Math.max(leftSpace, rightSpace);
    const hasSide = side >= 280;
    this.root.classList.toggle('guide-compact', !hasSide);
    const width = hasSide ? Math.min(420, side - 32) : Math.min(360, viewportWidth - 32);
    card.style.width = `${width}px`;
    card.style.maxHeight = `${Math.max(100, viewportHeight - 32)}px`;
    const height = card.getBoundingClientRect().height;
    let x: number;
    let y: number;
    if (hasSide) {
      x = rightSpace >= leftSpace ? rect.right + (rightSpace - width) / 2 : (leftSpace - width) / 2;
      y = (viewportHeight - height) / 2;
    } else {
      const above = rect.top;
      const below = viewportHeight - rect.bottom;
      x = (viewportWidth - width) / 2;
      if (Math.max(above, below) >= height + 16) y = above >= below ? (above - height) / 2 : rect.bottom + (below - height) / 2;
      else {
        // Full-screen dialogs have no empty side. Keep the tip small and away from footer actions.
        card.style.width = `${Math.min(230, viewportWidth - 24)}px`;
        x = viewportWidth - Math.min(230, viewportWidth - 24) - 12;
        y = 12;
      }
    }
    card.style.left = `${Math.max(12, x)}px`;
    card.style.top = `${Math.max(12, y)}px`;
  }
}
