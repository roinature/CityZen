import {
  evaluateAllMissions,
  formatCalendarYear,
  formatMoney,
  getActiveScenario,
  getFactsForMission,
  normalizeHistoryProgress,
  type CityHistoryProgress,
  type CityState,
  type CultureConfig,
  type HistoricalFact,
  type HistoricalScenario,
  type HistoricalStoryEvent,
  type MissionEvaluation,
  type StoryEventChoice,
} from '@cityzen/shared';

export type HistoryPanelTab = 'missions' | 'facts' | 'scenarios';

export interface HistoryPanelCallbacks {
  onFocusBuildingType?: (buildingType: string) => void;
  onStartScenario?: (scenario: HistoricalScenario) => void;
  onStoryChoice?: (event: HistoricalStoryEvent, choice: StoryEventChoice) => void;
  onClose?: () => void;
}

const STYLE_ID = 'cityzen-history-panel-styles';

function ensureStyles(): void {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
.history-panel {
  position: fixed;
  top: 72px;
  right: 76px;
  width: 390px;
  max-width: calc(100vw - 96px);
  max-height: calc(100vh - 110px);
  display: flex;
  flex-direction: column;
  background: rgba(20, 22, 28, 0.94);
  backdrop-filter: blur(14px);
  border: 1px solid rgba(255, 224, 160, 0.22);
  border-radius: 14px;
  color: #f3ede0;
  box-shadow: 0 18px 46px rgba(0, 0, 0, 0.5);
  z-index: 60;
  font-family: system-ui, -apple-system, sans-serif;
  overflow: hidden;
}
.history-panel[hidden] { display: none; }
.history-panel-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  padding: 14px 16px 10px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  background: linear-gradient(135deg, rgba(180, 128, 56, 0.16), rgba(20, 22, 28, 0));
}
.history-panel-title {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
  color: #f7dfb0;
}
.history-panel-sub {
  font-size: 12px;
  color: rgba(243, 237, 224, 0.72);
  margin-top: 2px;
}
.history-panel-close {
  background: transparent;
  border: 0;
  color: rgba(243, 237, 224, 0.7);
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
  padding: 2px 6px;
  border-radius: 6px;
}
.history-panel-close:hover { background: rgba(255, 255, 255, 0.1); color: #fff; }
.history-panel-tabs {
  display: flex;
  gap: 6px;
  padding: 10px 14px 8px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}
.history-tab-btn {
  flex: 1;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.09);
  color: rgba(243, 237, 224, 0.8);
  border-radius: 8px;
  padding: 7px 8px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.history-tab-btn.active {
  background: rgba(212, 162, 76, 0.24);
  border-color: rgba(247, 223, 176, 0.55);
  color: #fff3d6;
}
.history-panel-body {
  padding: 12px 14px 16px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.history-card {
  background: rgba(255, 255, 255, 0.045);
  border: 1px solid rgba(255, 255, 255, 0.09);
  border-radius: 10px;
  padding: 11px 12px;
}
.history-card.completed {
  border-color: rgba(112, 206, 134, 0.4);
  background: rgba(68, 152, 92, 0.1);
}
.history-card.locked {
  opacity: 0.62;
}
.history-card.active-scenario {
  border-color: rgba(247, 223, 176, 0.55);
  background: rgba(212, 162, 76, 0.13);
}
.history-card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.history-card-title {
  font-size: 13.5px;
  font-weight: 700;
  color: #f8ecd2;
}
.history-pill {
  font-size: 10.5px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.1);
  color: #e9dec7;
  white-space: nowrap;
}
.history-pill.done { background: rgba(94, 198, 120, 0.24); color: #a7f3bc; }
.history-pill.active { background: rgba(236, 180, 74, 0.24); color: #ffe09c; }
.history-card-text {
  font-size: 12.5px;
  line-height: 1.45;
  color: rgba(243, 237, 224, 0.85);
  margin: 6px 0 0;
}
.history-card a {
  display: inline-block;
  margin-top: 8px;
  color: #f8d994;
  font-size: 12px;
}
.history-obj-list {
  list-style: none;
  margin: 8px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.history-obj-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  padding: 5px 8px;
  border-radius: 7px;
  background: rgba(0, 0, 0, 0.22);
}
.history-obj-item.met { color: #a7f3bc; }
.history-obj-progress {
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  white-space: nowrap;
}
.history-fact-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}
.history-fact-chip {
  background: rgba(212, 162, 76, 0.16);
  border: 1px solid rgba(247, 223, 176, 0.32);
  color: #f7dfb0;
  border-radius: 999px;
  padding: 3px 9px;
  font-size: 11px;
  cursor: pointer;
}
.history-fact-chip:hover { background: rgba(212, 162, 76, 0.28); }
.history-reward-line {
  margin-top: 7px;
  font-size: 11.5px;
  color: #f3ce80;
  font-weight: 600;
}
.history-action-btn {
  margin-top: 9px;
  background: linear-gradient(180deg, #d7a348, #b57e27);
  border: 0;
  color: #1a140a;
  font-weight: 700;
  font-size: 12px;
  padding: 7px 12px;
  border-radius: 8px;
  cursor: pointer;
}
.history-action-btn:hover { filter: brightness(1.08); }
.history-empty {
  font-size: 13px;
  color: rgba(243, 237, 224, 0.68);
  text-align: center;
  padding: 20px 10px;
}
.story-event-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(8, 10, 14, 0.68);
  backdrop-filter: blur(5px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 140;
  padding: 18px;
}
.story-event-backdrop[hidden] { display: none; }
body:not(.in-city) .story-event-backdrop { display: none !important; }
.story-event-modal {
  width: 480px;
  max-width: 100%;
  background: #191b22;
  border: 1px solid rgba(247, 223, 176, 0.4);
  border-radius: 16px;
  padding: 20px 22px;
  color: #f5efe2;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.65);
  font-family: system-ui, -apple-system, sans-serif;
}
.story-event-kicker {
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.09em;
  color: #e6bd70;
  font-weight: 700;
}
.story-event-title {
  margin: 4px 0 10px;
  font-size: 20px;
  font-weight: 800;
  color: #fff3d6;
}
.story-event-narrative {
  font-size: 14px;
  line-height: 1.55;
  color: rgba(245, 239, 226, 0.9);
  margin: 0 0 14px;
}
.story-event-choices {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 12px;
}
.story-choice-btn {
  text-align: left;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(247, 223, 176, 0.28);
  border-radius: 10px;
  padding: 10px 12px;
  color: #f7efe0;
  cursor: pointer;
}
.story-choice-btn:hover {
  background: rgba(212, 162, 76, 0.2);
  border-color: rgba(247, 223, 176, 0.6);
}
.story-choice-label { display: block; font-weight: 700; font-size: 13px; color: #ffe7b8; }
.story-choice-desc { display: block; font-size: 12px; color: rgba(245, 239, 226, 0.78); margin-top: 2px; }
.story-event-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 14px;
}
.building-history-note {
  margin-top: 10px;
  padding: 9px 11px;
  border-radius: 9px;
  background: rgba(212, 162, 76, 0.12);
  border: 1px solid rgba(247, 223, 176, 0.28);
  font-size: 12px;
  line-height: 1.45;
  color: #f3e7ce;
}
.building-history-note-title {
  font-weight: 700;
  color: #f8d994;
  margin-bottom: 3px;
  font-size: 12px;
}
`;
  document.head.appendChild(style);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class HistoryPanel {
  private readonly root: HTMLElement;
  private readonly titleEl: HTMLHeadingElement;
  private readonly subEl: HTMLDivElement;
  private readonly tabsEl: HTMLDivElement;
  private readonly bodyEl: HTMLDivElement;

  private readonly eventBackdrop: HTMLDivElement;
  private readonly eventModal: HTMLDivElement;

  private tab: HistoryPanelTab = 'missions';
  private highlightedFactId: string | null = null;
  private city: CityState | null = null;
  private culture: CultureConfig | null = null;
  private activeEvent: HistoricalStoryEvent | null = null;
  private eventQueue: HistoricalStoryEvent[] = [];

  constructor(
    parent: HTMLElement,
    private readonly callbacks: HistoryPanelCallbacks = {},
  ) {
    ensureStyles();

    this.root = document.createElement('aside');
    this.root.className = 'history-panel';
    this.root.hidden = true;
    this.root.setAttribute('aria-label', 'Historical Missions and Chronicle');

    const header = document.createElement('div');
    header.className = 'history-panel-header';
    const titleWrap = document.createElement('div');
    this.titleEl = document.createElement('h2');
    this.titleEl.className = 'history-panel-title';
    this.subEl = document.createElement('div');
    this.subEl.className = 'history-panel-sub';
    titleWrap.append(this.titleEl, this.subEl);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'history-panel-close';
    closeBtn.setAttribute('aria-label', 'Close chronicle');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => {
      this.hide();
      this.callbacks.onClose?.();
    });
    header.append(titleWrap, closeBtn);

    this.tabsEl = document.createElement('div');
    this.tabsEl.className = 'history-panel-tabs';
    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'history-panel-body';

    this.root.append(header, this.tabsEl, this.bodyEl);
    parent.appendChild(this.root);

    this.eventBackdrop = document.createElement('div');
    this.eventBackdrop.className = 'story-event-backdrop';
    this.eventBackdrop.hidden = true;
    this.eventModal = document.createElement('div');
    this.eventModal.className = 'story-event-modal';
    this.eventModal.setAttribute('role', 'dialog');
    this.eventModal.setAttribute('aria-modal', 'true');
    this.eventBackdrop.appendChild(this.eventModal);
    parent.appendChild(this.eventBackdrop);
  }

  isVisible(): boolean {
    return !this.root.hidden;
  }

  show(tab?: HistoryPanelTab): void {
    if (tab) this.tab = tab;
    this.root.hidden = false;
    this.render();
  }

  hide(): void {
    this.root.hidden = true;
  }

  /** Closes both the Chronicle panel and any active/queued story event modals (e.g. when leaving a city). */
  reset(): void {
    this.root.hidden = true;
    this.activeEvent = null;
    this.eventQueue = [];
    this.eventBackdrop.hidden = true;
  }

  toggle(): boolean {
    if (this.isVisible()) {
      this.hide();
      return false;
    }
    this.show();
    return true;
  }

  focusFact(factId: string): void {
    this.highlightedFactId = factId;
    this.show('facts');
  }

  update(city: CityState | null, culture: CultureConfig | null): void {
    this.city = city;
    this.culture = culture;
    if (this.isVisible()) this.render();
  }

  enqueueStoryEvents(events: readonly HistoricalStoryEvent[]): void {
    if (!events.length) return;
    for (const ev of events) {
      if (this.activeEvent?.id === ev.id || this.eventQueue.some(q => q.id === ev.id)) continue;
      this.eventQueue.push(ev);
    }
    if (!this.activeEvent) this.showNextEvent();
  }

  private showNextEvent(): void {
    const next = this.eventQueue.shift() ?? null;
    this.activeEvent = next;
    if (!next) {
      this.eventBackdrop.hidden = true;
      return;
    }
    this.renderEventModal(next);
    this.eventBackdrop.hidden = false;
  }

  private renderEventModal(ev: HistoricalStoryEvent): void {
    const facts = (ev.factIds ?? [])
      .map(id => this.culture?.facts?.find(f => f.id === id))
      .filter((f): f is HistoricalFact => Boolean(f));

    this.eventModal.innerHTML = `
      <div class="story-event-kicker">${escapeHtml(ev.yearLabel || this.culture?.eraLabel || this.culture?.name || 'Historical Dispatch')}</div>
      <h3 class="story-event-title">${escapeHtml(ev.title)}</h3>
      <p class="story-event-narrative">${escapeHtml(ev.narrative)}</p>
    `;

    if (facts.length) {
      const chips = document.createElement('div');
      chips.className = 'history-fact-chips';
      for (const fact of facts) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'history-fact-chip';
        chip.textContent = `📜 ${fact.title}`;
        chip.addEventListener('click', () => this.focusFact(fact.id));
        chips.appendChild(chip);
      }
      this.eventModal.appendChild(chips);
    }

    if (ev.choices?.length) {
      const list = document.createElement('div');
      list.className = 'story-event-choices';
      for (const choice of ev.choices) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'story-choice-btn';
        const deltaNote = choice.moneyDelta
          ? ` (${choice.moneyDelta > 0 ? '+' : ''}${formatMoney(choice.moneyDelta)})`
          : '';
        btn.innerHTML = `
          <span class="story-choice-label">${escapeHtml(choice.label)}${escapeHtml(deltaNote)}</span>
          ${choice.description ? `<span class="story-choice-desc">${escapeHtml(choice.description)}</span>` : ''}
        `;
        btn.addEventListener('click', () => {
          this.callbacks.onStoryChoice?.(ev, choice);
          this.showNextEvent();
        });
        list.appendChild(btn);
      }
      this.eventModal.appendChild(list);
    } else {
      const footer = document.createElement('div');
      footer.className = 'story-event-footer';
      if (ev.cue?.focusBuildingType && this.callbacks.onFocusBuildingType) {
        const focusBtn = document.createElement('button');
        focusBtn.type = 'button';
        focusBtn.className = 'history-tab-btn';
        focusBtn.textContent = 'View in City';
        focusBtn.addEventListener('click', () => {
          this.callbacks.onFocusBuildingType?.(ev.cue!.focusBuildingType!);
          this.showNextEvent();
        });
        footer.appendChild(focusBtn);
      }
      const okBtn = document.createElement('button');
      okBtn.type = 'button';
      okBtn.className = 'history-action-btn';
      okBtn.textContent = 'Continue';
      okBtn.addEventListener('click', () => this.showNextEvent());
      footer.appendChild(okBtn);
      this.eventModal.appendChild(footer);
    }
  }

  private render(): void {
    const culture = this.culture;
    const city = this.city;
    const progress = normalizeHistoryProgress(city?.historyProgress, culture);
    const activeScenario = getActiveScenario(culture, progress.scenarioId);
    const yearStr = city ? formatCalendarYear(city.clock?.gameYear ?? 1, city.startYear ?? culture?.startYear) : '';

    this.titleEl.textContent = culture ? `${culture.name} Chronicle` : 'Chronicle & Missions';
    this.subEl.textContent = activeScenario
      ? `${activeScenario.title} · ${yearStr}`
      : [culture?.eraLabel, yearStr].filter(Boolean).join(' · ') || 'Historical missions & lessons';

    const missionEvals = city && culture ? evaluateAllMissions(city, culture, progress) : [];
    const doneMissions = missionEvals.filter(m => m.status === 'completed').length;
    const totalFacts = culture?.facts?.length ?? 0;
    const unlockedFacts = progress.unlockedFactIds.length;
    const totalScenarios = culture?.scenarios?.length ?? 0;

    this.tabsEl.replaceChildren();
    const tabs: Array<{ id: HistoryPanelTab; label: string }> = [
      { id: 'missions', label: `Missions (${doneMissions}/${missionEvals.length})` },
      { id: 'facts', label: `History (${unlockedFacts}/${totalFacts})` },
      { id: 'scenarios', label: `Scenarios (${totalScenarios})` },
    ];
    for (const t of tabs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `history-tab-btn${this.tab === t.id ? ' active' : ''}`;
      btn.textContent = t.label;
      btn.addEventListener('click', () => {
        this.tab = t.id;
        this.render();
      });
      this.tabsEl.appendChild(btn);
    }

    this.bodyEl.replaceChildren();
    if (!culture || !city) {
      this.bodyEl.innerHTML = '<div class="history-empty">Load a city in a historical DLC era to view its missions and chronicle.</div>';
      return;
    }

    if (this.tab === 'missions') {
      this.renderMissions(missionEvals, culture, activeScenario);
    } else if (this.tab === 'facts') {
      this.renderFacts(culture, progress);
    } else {
      this.renderScenarios(culture, progress);
    }
  }

  private renderMissions(evals: MissionEvaluation[], culture: CultureConfig, activeScenario?: HistoricalScenario): void {
    if (!evals.length) {
      this.bodyEl.innerHTML = '<div class="history-empty">No missions are bundled with this era yet.</div>';
      return;
    }

    const allDone = evals.length > 0 && evals.every(e => e.status === 'completed');
    if (allDone && activeScenario?.nextScenarioId && this.callbacks.onStartScenario) {
      const nextSc = culture.scenarios?.find(s => s.id === activeScenario.nextScenarioId);
      if (nextSc) {
        const banner = document.createElement('div');
        banner.className = 'history-card active-scenario';
        banner.innerHTML = `
          <div class="history-card-top">
            <span class="history-card-title">Continue: ${escapeHtml(nextSc.title)}</span>
            <span class="history-pill active">${escapeHtml(nextSc.yearLabel)}</span>
          </div>
          <p class="history-card-text">${escapeHtml(nextSc.description)}</p>
        `;
        const nextBtn = document.createElement('button');
        nextBtn.type = 'button';
        nextBtn.className = 'history-action-btn';
        nextBtn.textContent = `Continue to ${nextSc.title} →`;
        nextBtn.addEventListener('click', () => this.callbacks.onStartScenario?.(nextSc));
        banner.appendChild(nextBtn);
        this.bodyEl.appendChild(banner);
      }
    }

    // Active first, then locked, then completed.
    const order = { active: 0, locked: 1, completed: 2 } as const;
    const sorted = [...evals].sort((a, b) => order[a.status] - order[b.status]);

    for (const ev of sorted) {
      const { mission, status, objectives } = ev;
      const card = document.createElement('div');
      card.className = `history-card ${status}`;

      const badgeLabel = status === 'completed' ? 'Completed' : status === 'active' ? 'Active' : 'Locked';
      const pillClass = status === 'completed' ? 'done' : status === 'active' ? 'active' : '';
      const narrative = status === 'completed' ? mission.completionText : mission.briefing;

      card.innerHTML = `
        <div class="history-card-top">
          <span class="history-card-title">${escapeHtml(mission.title)}</span>
          <span class="history-pill ${pillClass}">${badgeLabel}</span>
        </div>
        <p class="history-card-text">${escapeHtml(narrative)}</p>
      `;

      const list = document.createElement('ul');
      list.className = 'history-obj-list';
      for (const o of objectives) {
        const li = document.createElement('li');
        li.className = `history-obj-item${o.met || status === 'completed' ? ' met' : ''}`;
        const mark = o.met || status === 'completed' ? '✓' : '○';
        li.innerHTML = `
          <span>${mark} ${escapeHtml(o.objective.description)}</span>
          <span class="history-obj-progress">${escapeHtml(o.progressText)}</span>
        `;
        list.appendChild(li);
      }
      card.appendChild(list);

      if (mission.reward?.money || mission.reward?.badge) {
        const rewardEl = document.createElement('div');
        rewardEl.className = 'history-reward-line';
        const parts: string[] = [];
        if (mission.reward.money) parts.push(`Reward: +${formatMoney(mission.reward.money)}`);
        if (mission.reward.badge) parts.push(`Title: ${mission.reward.badge}`);
        rewardEl.textContent = parts.join(' · ');
        card.appendChild(rewardEl);
      }

      const linkedFacts = getFactsForMission(culture, mission);
      if (linkedFacts.length) {
        const chips = document.createElement('div');
        chips.className = 'history-fact-chips';
        for (const fact of linkedFacts) {
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className = 'history-fact-chip';
          chip.textContent = `📜 ${fact.title}`;
          chip.addEventListener('click', () => this.focusFact(fact.id));
          chips.appendChild(chip);
        }
        card.appendChild(chips);
      }

      this.bodyEl.appendChild(card);
    }
  }

  private renderFacts(culture: CultureConfig, progress: CityHistoryProgress): void {
    const facts = culture.facts ?? [];
    if (!facts.length) {
      this.bodyEl.innerHTML = '<div class="history-empty">No historical facts are bundled with this era yet.</div>';
      return;
    }

    const unlocked = new Set(progress.unlockedFactIds);
    for (const fact of facts) {
      const isUnlocked = unlocked.has(fact.id);
      const card = document.createElement('div');
      card.className = `history-card${isUnlocked ? '' : ' locked'}`;
      if (this.highlightedFactId === fact.id) {
        card.classList.add('active-scenario');
      }

      const meta = [fact.yearLabel, fact.category].filter(Boolean).join(' · ');
      if (isUnlocked) {
        card.innerHTML = `
          <div class="history-card-top">
            <span class="history-card-title">${escapeHtml(fact.title)}</span>
            ${meta ? `<span class="history-pill">${escapeHtml(meta)}</span>` : ''}
          </div>
          <p class="history-card-text"><strong>${escapeHtml(fact.summary)}</strong></p>
          <p class="history-card-text">${escapeHtml(fact.body)}</p>
        `;
        if (fact.sourceUrl) {
          try {
            const source = new URL(fact.sourceUrl);
            if (source.protocol === 'https:' || source.protocol === 'http:') {
              const link = document.createElement('a');
              link.href = source.href;
              link.target = '_blank';
              link.rel = 'noopener noreferrer';
              link.textContent = 'Read source';
              card.appendChild(link);
            }
          } catch {
            // Ignore malformed links in community carts.
          }
        }
      } else {
        card.innerHTML = `
          <div class="history-card-top">
            <span class="history-card-title">🔒 ${escapeHtml(fact.title)}</span>
            ${meta ? `<span class="history-pill">${escapeHtml(meta)}</span>` : ''}
          </div>
          <p class="history-card-text">Build related civic structures or complete era missions to unlock this historical lesson.</p>
        `;
      }
      this.bodyEl.appendChild(card);
    }
  }

  private renderScenarios(culture: CultureConfig, progress: CityHistoryProgress): void {
    const scenarios = culture.scenarios ?? [];
    if (!scenarios.length) {
      this.bodyEl.innerHTML = '<div class="history-empty">No historical scenarios are bundled with this era yet.</div>';
      return;
    }

    for (const sc of scenarios) {
      const isActive = progress.scenarioId === sc.id;
      const card = document.createElement('div');
      card.className = `history-card${isActive ? ' active-scenario' : ''}`;
      const badge = isActive ? 'Active Scenario' : (sc.difficulty ?? 'standard');
      card.innerHTML = `
        <div class="history-card-top">
          <span class="history-card-title">${escapeHtml(sc.title)}</span>
          <span class="history-pill ${isActive ? 'active' : ''}">${escapeHtml(badge)}</span>
        </div>
        <p class="history-card-text">${sc.yearLabel ? `<strong>${escapeHtml(sc.yearLabel)}</strong> — ` : ''}${escapeHtml(sc.description)}</p>
        <p class="history-card-text">${escapeHtml(sc.historicalContext)}</p>
        <div class="history-reward-line">${sc.missionIds.length} linked missions${sc.startingMoney ? ` · Starting treasury: ${formatMoney(sc.startingMoney)}` : ''}</div>
      `;

      if (!isActive && this.callbacks.onStartScenario) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'history-action-btn';
        btn.textContent = 'Activate Scenario Missions';
        btn.addEventListener('click', () => this.callbacks.onStartScenario?.(sc));
        card.appendChild(btn);
      }

      this.bodyEl.appendChild(card);
    }
  }
}
