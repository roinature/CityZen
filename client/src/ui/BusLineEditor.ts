import {
  formatMoney, formatYearly,
  BUS_LINE_COLORS,
  BUS_LINE_LIMITS,
  BUS_STOP_UPKEEP,
  BUS_STOP_WALK_RADIUS,
  BUS_UPKEEP_PER_BUS,
  BuildingType,
  canHaveBusStop,
  collectStreets,
  getBusLineCost,
  routeBusLine,
  shortestStopOrder,
  streetNamesAt,
  type BusLine,
  type BusLineDraft,
  type CityState,
  type PlacedBuilding,
} from '@cityzen/shared';

export interface BusLineEditorCallbacks {
  /** The line being drawn changed: redraw it on the map. Null when the editor closes. */
  onDraftChange: (draft: BusLine | null) => void;
  onSave: (draft: BusLineDraft) => Promise<{ success: boolean; error?: string }>;
  onClose: () => void;
}

const esc = (text: string) => text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/**
 * Draws a bus line on the map: it starts at a depot, the player clicks
 * streets to add stops in order, and clicks a depot to end the line there
 * (the starting one makes a loop). Clicking a stop again removes it.
 */
export class BusLineEditor {
  private readonly el: HTMLDivElement;
  private state: CityState | null = null;
  private draft: BusLine | null = null;
  private original: BusLine | undefined;
  private saving = false;
  private message = '';

  constructor(parent: HTMLElement, private readonly callbacks: BusLineEditorCallbacks) {
    this.el = document.createElement('div');
    this.el.className = 'bus-line-editor';
    this.el.hidden = true;
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-label', 'Bus line');
    parent.appendChild(this.el);

    // One set of listeners; the panel is re-rendered on every change.
    this.el.addEventListener('click', e => this.onClick(e));
    this.el.addEventListener('input', e => {
      const input = e.target as HTMLInputElement;
      if (input.name === 'name' && this.draft) {
        this.draft.name = input.value;
        this.renderSummary();
      }
    });
    this.el.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.stopPropagation(); this.close(); }
    });
  }

  isOpen(): boolean {
    return !this.el.hidden;
  }

  /** Opens on a new line from `depotId`, or on `line` to edit it. */
  open(state: CityState, depotId: string, line?: BusLine): void {
    this.state = state;
    this.original = line;
    const lines = state.busLines ?? [];
    const used = new Set(lines.map(l => l.color));
    this.draft = line
      ? { ...line, stops: line.stops.map(s => ({ ...s })) }
      : {
        id: '',
        name: `Line ${lines.length + 1}`,
        color: BUS_LINE_COLORS.find(c => !used.has(c)) ?? BUS_LINE_COLORS[lines.length % BUS_LINE_COLORS.length],
        startDepotId: depotId,
        endDepotId: depotId,
        stops: [],
        buses: 2,
      };
    this.message = '';
    this.el.hidden = false;
    this.render();
    this.changed();
  }

  close(): void {
    if (this.el.hidden) return;
    this.el.hidden = true;
    this.draft = null;
    this.callbacks.onDraftChange(null);
    this.callbacks.onClose();
  }

  /** The city changed under the editor (a road built or demolished): check the route again. */
  refresh(state: CityState): void {
    if (!this.draft) return;
    this.state = state;
    const ids = new Set(state.buildings.map(b => b.id));
    if (!ids.has(this.draft.startDepotId)) { this.close(); return; }
    if (!ids.has(this.draft.endDepotId)) this.draft.endDepotId = this.draft.startDepotId;
    this.render();
    this.callbacks.onDraftChange(this.draft);
  }

  /** A click on the map at cell (x, z), with the building there if any. */
  tapCell(x: number, z: number, building: PlacedBuilding | undefined): void {
    const draft = this.draft;
    if (!draft) return;
    this.message = '';
    if (building?.type === BuildingType.TRANS_BUS_DEPOT) {
      draft.endDepotId = building.id;
      this.message = building.id === draft.startDepotId ? 'The line loops back to its depot.' : 'The line now ends at that depot.';
    } else {
      const at = draft.stops.findIndex(s => s.x === x && s.z === z);
      if (at >= 0) {
        draft.stops.splice(at, 1);
      } else if (!building || !canHaveBusStop(building.type)) {
        this.message = 'Click a street, avenue or dirt road to add a stop.';
      } else if (draft.stops.length >= BUS_LINE_LIMITS.maxStops) {
        this.message = `A line has at most ${BUS_LINE_LIMITS.maxStops} stops.`;
      } else {
        draft.stops.push({ x, z });
      }
    }
    this.render();
    this.changed();
  }

  private changed(): void {
    this.callbacks.onDraftChange(this.draft);
  }

  private onClick(e: MouseEvent): void {
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
    const draft = this.draft;
    if (!target || !draft) return;
    const act = target.dataset.act!;
    if (act === 'close') return this.close();
    if (act === 'save') return void this.save();
    if (act === 'loop') draft.endDepotId = draft.startDepotId;
    if (act === 'color') draft.color = target.dataset.color!;
    if (act === 'remove') draft.stops.splice(Number(target.dataset.i), 1);
    if (act === 'up' || act === 'down') {
      const i = Number(target.dataset.i);
      const j = act === 'up' ? i - 1 : i + 1;
      if (j >= 0 && j < draft.stops.length) [draft.stops[i], draft.stops[j]] = [draft.stops[j], draft.stops[i]];
    }
    if (act === 'order') {
      const before = routeBusLine(this.state!, draft);
      draft.stops = shortestStopOrder(this.state!, draft);
      const after = routeBusLine(this.state!, draft);
      this.message = before.ok && after.ok && after.path.length < before.path.length
        ? `Reordered: the route is ${before.path.length - after.path.length} tiles shorter.`
        : 'This order is already the shortest.';
      this.render();
      this.changed();
      return;
    }
    if (act === 'buses-') draft.buses = Math.max(BUS_LINE_LIMITS.minBuses, draft.buses - 1);
    if (act === 'buses+') draft.buses = Math.min(BUS_LINE_LIMITS.maxBuses, draft.buses + 1);
    this.message = '';
    this.render();
    this.changed();
  }

  private async save(): Promise<void> {
    const draft = this.draft;
    if (!draft || this.saving) return;
    this.saving = true;
    this.render();
    const { id, ...rest } = draft;
    const result = await this.callbacks.onSave(id ? draft : rest);
    this.saving = false;
    if (result.success) {
      this.close();
      return;
    }
    this.message = result.error ?? 'The line could not be saved.';
    this.render();
  }

  private depotLabel(id: string): string {
    const depot = this.state?.buildings.find(b => b.id === id);
    return depot ? `Bus Depot (${depot.position.x}, ${depot.position.z})` : 'Bus Depot';
  }

  private render(): void {
    const draft = this.draft;
    const state = this.state;
    if (!draft || !state) return;
    const streets = collectStreets(state.buildings, state.streetNaming);
    const loop = draft.endDepotId === draft.startDepotId;
    const stops = draft.stops.map((s, i) => {
      const name = streetNamesAt(streets, s.x, s.z).filter(Boolean).join(' / ') || 'Street';
      return `<li>
        <span class="bus-stop-num" style="background:${draft.color}">${i + 1}</span>
        <span class="bus-stop-name">${esc(name)} <small>(${s.x}, ${s.z})</small></span>
        <button type="button" data-act="up" data-i="${i}" aria-label="Move stop ${i + 1} earlier" ${i === 0 ? 'disabled' : ''}>↑</button>
        <button type="button" data-act="down" data-i="${i}" aria-label="Move stop ${i + 1} later" ${i === draft.stops.length - 1 ? 'disabled' : ''}>↓</button>
        <button type="button" data-act="remove" data-i="${i}" aria-label="Remove stop ${i + 1}">×</button>
      </li>`;
    }).join('');

    this.el.innerHTML = `
      <div class="bus-line-head">
        <strong>${this.original ? 'Edit bus line' : 'New bus line'}</strong>
        <button type="button" class="hud-button menu-close-btn" data-act="close" aria-label="Close">×</button>
      </div>
      <div class="bus-line-body">
        <label class="bus-line-field">Name
          <input name="name" maxlength="${BUS_LINE_LIMITS.maxNameLength}" value="${esc(draft.name)}" />
        </label>
        <div class="bus-line-colors" role="group" aria-label="Colour">
          ${BUS_LINE_COLORS.map(c => `<button type="button" data-act="color" data-color="${c}" style="background:${c}" aria-label="Colour ${c}" aria-pressed="${c === draft.color}"></button>`).join('')}
        </div>
        <div class="bus-line-ends">
          <div><small>Starts at</small> ${this.depotLabel(draft.startDepotId)}</div>
          <div><small>Ends at</small> ${loop ? 'the same depot (loop)' : this.depotLabel(draft.endDepotId)}
            ${loop ? '' : '<button type="button" class="bus-line-link" data-act="loop">Loop back instead</button>'}
          </div>
        </div>
        <p class="bus-line-hint">Click streets on the map to add stops in order. Click a stop again to remove it, or another Bus Depot to end the line there.</p>
        ${draft.stops.length ? `<ol class="bus-line-stops">${stops}</ol>` : '<p class="bus-line-empty">No stops yet.</p>'}
        ${draft.stops.length >= 3 ? '<button type="button" class="bus-line-link" data-act="order">Put stops in the shortest order</button>' : ''}
        <div class="bus-line-buses">
          <span>Buses <small>${formatYearly(BUS_UPKEEP_PER_BUS)} each</small></span>
          <span class="fleet-stepper">
            <button type="button" class="hud-button fleet-step-btn" data-act="buses-" ${draft.buses <= BUS_LINE_LIMITS.minBuses ? 'disabled' : ''} aria-label="One bus fewer">−</button>
            <span class="fleet-step-value">${draft.buses}</span>
            <button type="button" class="hud-button fleet-step-btn" data-act="buses+" ${draft.buses >= BUS_LINE_LIMITS.maxBuses ? 'disabled' : ''} aria-label="One bus more">+</button>
          </span>
        </div>
        <div class="bus-line-summary"></div>
        <p class="bus-line-message" role="status">${esc(this.message)}</p>
      </div>
      <div class="bus-line-actions">
        <button type="button" class="hud-button" data-act="close">Cancel</button>
        <button type="button" class="hud-button bus-line-save" data-act="save">${this.saving ? 'Saving…' : 'Save line'}</button>
      </div>`;
    this.renderSummary();
  }

  /** Route check, cost and reach: kept apart so typing a name does not rebuild the form. */
  private renderSummary(): void {
    const draft = this.draft;
    const state = this.state;
    const summary = this.el.querySelector('.bus-line-summary');
    const save = this.el.querySelector<HTMLButtonElement>('.bus-line-save');
    if (!draft || !state || !summary || !save) return;

    let problem = '';
    let length = 0;
    if (draft.stops.length < BUS_LINE_LIMITS.minStops) problem = `Add at least ${BUS_LINE_LIMITS.minStops} stops.`;
    else if (!draft.name.trim()) problem = 'Give the line a name.';
    else {
      const route = routeBusLine(state, draft);
      if (!route.ok) problem = route.error ?? 'The buses cannot drive this route.';
      else length = route.path.length;
    }
    const cost = getBusLineCost(draft, this.original);
    const upkeep = draft.buses * BUS_UPKEEP_PER_BUS + draft.stops.length * BUS_STOP_UPKEEP;
    const homes = homesNearStops(state, draft);
    summary.innerHTML = `
      <div class="bus-line-status ${problem ? 'warn' : 'ok'}">${problem ? `⚠ ${esc(problem)}` : '✓ Buses can drive this route'}</div>
      <dl>
        ${length ? `<dt>Route length</dt><dd>${length} tiles</dd>` : ''}
        <dt>New stops</dt><dd>${formatMoney(cost)}</dd>
        <dt>Upkeep</dt><dd>${formatYearly(upkeep)}</dd>
        <dt>Homes within ${BUS_STOP_WALK_RADIUS} tiles</dt><dd>${homes}</dd>
      </dl>`;
    save.disabled = this.saving || !!problem;
  }
}

/** Developed homes within walking distance of any stop of the line. */
function homesNearStops(state: CityState, line: Pick<BusLine, 'stops'>): number {
  const r2 = BUS_STOP_WALK_RADIUS * BUS_STOP_WALK_RADIUS;
  let count = 0;
  for (const b of state.buildings) {
    if (b.type !== BuildingType.ZONE_RESIDENTIAL || !b.developmentLevel) continue;
    if (line.stops.some(s => (b.position.x - s.x) ** 2 + (b.position.z - s.z) ** 2 <= r2)) count++;
  }
  return count;
}
