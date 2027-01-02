import { EXPLORE_MODES, type ExploreKind } from '../world/explore/ExploreMode.js';
import { EXPLORE_ICONS } from './ToolbarIcons.js';
import { applyToolbarIcon } from './cultureToolbar.js';
import { attachScrollHint } from './scrollHint.js';
import { EXPLORE_ART_ICONS, SECONDARY_ART_ICONS } from './secondaryToolbarIcons.js';

export interface SecondaryToolbarCallbacks {
  onFinance: () => void;
  onHistory?: () => void;
  onPlanTown: () => void;
  onAutoMaintain: () => void;
  onAiMayor: () => void;
  onTownChat: () => void;
  onExploreToggle: () => boolean;
  onExploreSelect: (kind: ExploreKind) => void;
  onPerspective: () => void;
  onToggleNight: () => void;
  onMenu: () => void;
}

export class SecondaryToolbar {
  private dock: HTMLDivElement;
  private exploreRail: HTMLDivElement;
  private exploreBtn: HTMLButtonElement;
  private historyBtn: HTMLButtonElement;
  private planTownBtn: HTMLButtonElement;
  private townChatBtn: HTMLButtonElement;
  private nightBtn: HTMLButtonElement;
  private tooltip: HTMLDivElement;
  private exploreItemButtons = new Map<ExploreKind, HTMLButtonElement>();
  private exploreOpen = false;

  constructor(
    parent: HTMLElement,
    private callbacks: SecondaryToolbarCallbacks,
  ) {
    this.dock = document.createElement('div');
    this.dock.className = 'secondary-dock';

    // Level 2: Explore sub-options rail (opens to the left of the right-side main rail)
    this.exploreRail = document.createElement('div');
    this.exploreRail.className = 'build-rail secondary-rail-sub';
    this.exploreRail.id = 'secondary-explore-rail';
    this.exploreRail.setAttribute('role', 'menu');
    this.exploreRail.setAttribute('aria-label', 'Explore modes');
    this.exploreRail.hidden = true;

    for (const kind of Object.keys(EXPLORE_MODES) as ExploreKind[]) {
      const { label, key, internal } = EXPLORE_MODES[kind];
      if (internal) continue;
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'tool-round-btn';
      applyToolbarIcon(item, EXPLORE_ART_ICONS[kind] ?? EXPLORE_ICONS[kind] ?? '');
      item.setAttribute('role', 'menuitem');
      item.setAttribute('aria-label', `${label} (${key})`);
      item.setAttribute('aria-pressed', 'false');
      item.dataset.tooltipTitle = label;
      item.dataset.tooltipSub = `Shortcut: ${key}`;
      item.addEventListener('click', () => {
        this.setExploreOpen(false);
        this.callbacks.onExploreSelect(kind);
      });
      this.exploreRail.appendChild(item);
      this.exploreItemButtons.set(kind, item);
    }

    // Level 1: Secondary vertical main rail on the right
    const mainRail = document.createElement('div');
    mainRail.className = 'build-rail secondary-rail-main';
    mainRail.setAttribute('role', 'toolbar');
    mainRail.setAttribute('aria-label', 'City controls');

    const financeBtn = this.createButton(
      'Finance',
      'City Finances & Loans',
      SECONDARY_ART_ICONS.finance,
      () => {
        this.setExploreOpen(false);
        this.callbacks.onFinance();
      },
    );

    this.historyBtn = this.createButton(
      'Chronicle & Missions',
      'Era missions, historical facts, and scenarios',
      SECONDARY_ART_ICONS.history,
      () => {
        this.setExploreOpen(false);
        this.callbacks.onHistory?.();
      },
    );
    this.historyBtn.hidden = true;

    this.planTownBtn = this.createButton(
      'Town Planner',
      'Plan streets and neighbourhoods for the whole city',
      SECONDARY_ART_ICONS.planTown,
      () => {
        this.setExploreOpen(false);
        this.callbacks.onPlanTown();
      },
    );

    const autoMaintainBtn = this.createButton(
      'Auto maintain',
      'Find and fix missing power, water, sewage and services',
      SECONDARY_ART_ICONS.autoMaintain,
      () => {
        this.setExploreOpen(false);
        this.callbacks.onAutoMaintain();
      },
    );

    const aiMayorBtn = this.createButton(
      'AI mayor',
      'A local AI model advises or runs your towns',
      SECONDARY_ART_ICONS.aiMayor,
      () => {
        this.setExploreOpen(false);
        this.callbacks.onAiMayor();
      },
    );

    this.townChatBtn = this.createButton(
      'Town hall chat',
      'The mayor and staff think out loud; tell them what you want',
      SECONDARY_ART_ICONS.townChat,
      () => this.callbacks.onTownChat(),
    );

    this.exploreBtn = this.createButton(
      'Explore',
      'Drive, walk, fly or sail',
      SECONDARY_ART_ICONS.explore,
      () => {
        if (this.callbacks.onExploreToggle()) {
          this.setExploreOpen(false);
          return;
        }
        this.setExploreOpen(!this.exploreOpen);
      },
    );
    this.exploreBtn.setAttribute('aria-pressed', 'false');
    this.exploreBtn.setAttribute('aria-haspopup', 'menu');
    this.exploreBtn.setAttribute('aria-controls', this.exploreRail.id);
    this.exploreBtn.setAttribute('aria-expanded', 'false');

    const sep1 = document.createElement('div');
    sep1.className = 'build-rail-sep';

    const perspectiveBtn = this.createButton(
      'Perspective',
      'Switch camera view (V)',
      SECONDARY_ART_ICONS.perspective,
      () => this.callbacks.onPerspective(),
    );

    this.nightBtn = this.createButton(
      'Skip to Dusk',
      'Jump ahead to nightfall',
      SECONDARY_ART_ICONS.night,
      () => this.callbacks.onToggleNight(),
    );
    this.nightBtn.setAttribute('aria-pressed', 'false');

    const sep2 = document.createElement('div');
    sep2.className = 'build-rail-sep';

    const menuBtn = this.createButton(
      'Menu',
      'Game Menu (Esc)',
      SECONDARY_ART_ICONS.menu,
      () => {
        this.setExploreOpen(false);
        this.callbacks.onMenu();
      },
    );

    mainRail.append(
      financeBtn,
      this.historyBtn,
      this.planTownBtn,
      autoMaintainBtn,
      aiMayorBtn,
      this.townChatBtn,
      this.exploreBtn,
      sep1,
      perspectiveBtn,
      this.nightBtn,
      sep2,
      menuBtn,
    );

    this.tooltip = document.createElement('div');
    this.tooltip.className = 'build-tooltip';
    this.tooltip.setAttribute('role', 'tooltip');
    this.tooltip.hidden = true;

    this.dock.append(this.exploreRail, mainRail, this.tooltip);
    attachScrollHint(this.exploreRail);
    attachScrollHint(mainRail);
    parent.appendChild(this.dock);

    this.bindTooltips();
    document.addEventListener('pointerdown', (event) => {
      if (this.exploreOpen && !this.dock.contains(event.target as Node)) {
        this.setExploreOpen(false);
      }
    });
  }

  /** Marks the chat button while the town hall has said things the player has not read. */
  setChatUnread(count: number): void {
    if (count) this.townChatBtn.dataset.badge = count > 9 ? '9+' : String(count);
    else delete this.townChatBtn.dataset.badge;
  }

  setChatOpen(open: boolean): void {
    this.townChatBtn.setAttribute('aria-pressed', String(open));
  }

  setHistoryVisible(visible: boolean): void {
    this.historyBtn.hidden = !visible;
  }

  setHistoryBadge(count: number): void {
    if (count > 0) this.historyBtn.dataset.badge = count > 9 ? '9+' : String(count);
    else delete this.historyBtn.dataset.badge;
  }

  setHistoryOpen(open: boolean): void {
    this.historyBtn.setAttribute('aria-pressed', String(open));
  }

  private createButton(
    label: string,
    sub: string,
    icon: string,
    onClick: () => void,
  ): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tool-round-btn';
    applyToolbarIcon(btn, icon);
    btn.setAttribute('aria-label', label);
    btn.dataset.tooltipTitle = label;
    btn.dataset.tooltipSub = sub;
    btn.addEventListener('click', onClick);
    return btn;
  }

  private bindTooltips(): void {
    let activeTarget: HTMLElement | null = null;

    const show = (target: HTMLElement): void => {
      const title = target.dataset.tooltipTitle;
      if (!title) return;
      activeTarget = target;
      const sub = target.dataset.tooltipSub;
      this.tooltip.replaceChildren();
      const titleEl = document.createElement('span');
      titleEl.className = 'build-tooltip-title';
      titleEl.textContent = title;
      this.tooltip.appendChild(titleEl);
      if (sub) {
        const subEl = document.createElement('span');
        subEl.className = 'build-tooltip-sub';
        subEl.textContent = sub;
        this.tooltip.appendChild(subEl);
      }
      this.tooltip.hidden = false;

      const rect = target.getBoundingClientRect();
      const tipWidth = this.tooltip.offsetWidth;
      const tipHeight = this.tooltip.offsetHeight;
      const top = Math.max(8, Math.min(rect.top + rect.height / 2 - tipHeight / 2, window.innerHeight - tipHeight - 8));
      const left = Math.max(8, rect.left - tipWidth - 10);
      this.tooltip.style.left = `${left}px`;
      this.tooltip.style.top = `${top}px`;
    };

    const hide = (): void => {
      activeTarget = null;
      this.tooltip.hidden = true;
    };

    this.dock.addEventListener('pointerover', (event) => {
      if ((event as PointerEvent).pointerType === 'touch') return;
      const btn = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-tooltip-title]');
      if (btn) show(btn);
    });

    this.dock.addEventListener('pointerout', (event) => {
      if (!activeTarget) return;
      const next = (event.relatedTarget as HTMLElement | null)?.closest<HTMLElement>('[data-tooltip-title]');
      if (next !== activeTarget) hide();
    });

    this.dock.addEventListener('focusin', (event) => {
      const btn = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-tooltip-title]');
      if (btn && btn.matches(':focus-visible')) show(btn);
    });

    this.dock.addEventListener('focusout', () => hide());
  }

  /** The day/night button skips to whichever comes next: dawn at night, dusk by day. */
  setNight(isNight: boolean): void {
    applyToolbarIcon(this.nightBtn, isNight ? SECONDARY_ART_ICONS.day : SECONDARY_ART_ICONS.night);
    this.nightBtn.setAttribute('aria-pressed', String(isNight));
    this.nightBtn.setAttribute('aria-label', isNight ? 'Skip to Dawn' : 'Skip to Dusk');
    this.nightBtn.dataset.tooltipTitle = isNight ? 'Skip to Dawn' : 'Skip to Dusk';
    this.setTimeOfDay(this.timeOfDay);
  }

  private timeOfDay = '';

  /** Shows the time of day, e.g. "14:05", under the day/night button's name. */
  setTimeOfDay(time: string): void {
    this.timeOfDay = time;
    const ahead = this.nightBtn.getAttribute('aria-pressed') === 'true' ? 'daybreak' : 'nightfall';
    this.nightBtn.dataset.tooltipSub = time ? `It's ${time} · jump ahead to ${ahead}` : `Jump ahead to ${ahead}`;
  }

  setExploreActive(kind: ExploreKind | null): void {
    this.exploreBtn.setAttribute('aria-pressed', String(!!kind));
    for (const [k, btn] of this.exploreItemButtons) {
      btn.setAttribute('aria-pressed', String(k === kind));
    }
  }

  setExploreOpen(open: boolean): void {
    this.exploreOpen = open;
    this.exploreRail.hidden = !open;
    this.exploreBtn.setAttribute('aria-expanded', String(open));
    if (!open) this.tooltip.hidden = true;
  }

  isExploreOpen(): boolean {
    return this.exploreOpen;
  }

  setPlanTownVisible(visible: boolean): void {
    this.planTownBtn.hidden = !visible;
  }

  close(): boolean {
    if (!this.exploreOpen) return false;
    this.setExploreOpen(false);
    return true;
  }
}
