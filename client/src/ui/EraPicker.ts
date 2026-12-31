import { previewArtHtml } from './dlcPreviewArt.js';
import type { EraOption } from './eraOptions.js';

const GLOBE_ART = `<svg viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <path d="M0 0h160v90H0z" fill="#0d1a2b"/>
  <circle cx="80" cy="45" r="34" fill="#2c6f9e"/>
  <path d="M55 26q14-14 27-12l4 9-12 6 3 9-12 5-3 12-12-8q-2-12 5-21zM88 40l14-7 11 5q3 14-7 27l-9 4-4-14-8-5zM68 58l9 4 1 15q-9-2-15-8z" fill="#6da35b"/>
  <circle cx="80" cy="45" r="34" fill="none" stroke="#9fd3ec" stroke-width="1.5"/>
</svg>`;

const PANEL_MAX_HEIGHT = 460;
const PANEL_MIN_WIDTH = 340;
const EDGE = 10;
const GAP = 6;
const TYPEAHEAD_MS = 700;

/** A drop-down of eras with artwork and a short description. Focus stays on the button (ARIA select-only combobox). */
export class EraPicker {
  onChange?: () => void;
  private options: EraOption[] = [];
  private optionsKey = '';
  private selectedId = '';
  private activeId = '';
  private rows = new Map<string, HTMLElement>();
  private panel = document.createElement('div');
  private typed = '';
  private typedAt = 0;
  private opened = false;

  constructor(private root: HTMLElement, private trigger: HTMLButtonElement) {
    this.panel.className = 'era-picker-panel';
    this.panel.id = `${trigger.id}-list`;
    this.panel.setAttribute('role', 'listbox');
    this.panel.setAttribute('aria-label', 'Era / DLC');
    // Shown in the browser's top layer, so scrolling dialogs cannot clip it.
    this.panel.setAttribute('popover', 'manual');
    root.append(this.panel);
    trigger.setAttribute('role', 'combobox');
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', this.panel.id);

    trigger.onclick = () => (this.isOpen ? this.close() : this.open());
    trigger.onkeydown = event => this.onKey(event);
    // Firefox clicks a button on Space's keyup, which would toggle the list a second time.
    trigger.onkeyup = event => { if (event.key === ' ') event.preventDefault(); };
    // Keep focus on the button while the list is clicked or scrolled.
    this.panel.onmousedown = event => event.preventDefault();
    this.panel.onclick = event => {
      const row = (event.target as Element).closest<HTMLElement>('[data-era-id]');
      if (row) this.choose(row.dataset.eraId!);
    };
    root.addEventListener('focusout', event => {
      if (event.relatedTarget && !root.contains(event.relatedTarget as Node)) this.close();
    });
  }

  get value(): string { return this.selectedId; }

  get isOpen(): boolean { return this.opened; }

  /** Safe to call on every world update: an open list is only redrawn when its contents changed. */
  update(options: EraOption[], selectedId: string) {
    const key = JSON.stringify(options);
    const changed = key !== this.optionsKey;
    if (!changed && selectedId === this.selectedId) return;
    this.options = options;
    this.optionsKey = key;
    this.selectedId = selectedId;
    this.renderTrigger();
    if (this.isOpen) {
      if (changed) this.renderPanel();
      this.markRows();
    }
  }

  open() {
    if (this.isOpen) return;
    this.trigger.focus({ preventScroll: true });
    this.renderPanel();
    this.opened = true;
    this.panel.showPopover();
    this.place();
    this.trigger.setAttribute('aria-expanded', 'true');
    this.typed = '';
    this.setActive(this.selectedId, 'center');
    document.addEventListener('click', this.onOutsideClick, true);
    window.addEventListener('resize', this.place);
    window.addEventListener('scroll', this.place, true);
    // A dialog still growing into view gives the button a moving box.
    document.addEventListener('animationend', this.place, true);
  }

  close() {
    if (!this.isOpen) return;
    this.opened = false;
    this.panel.hidePopover();
    this.trigger.setAttribute('aria-expanded', 'false');
    this.trigger.removeAttribute('aria-activedescendant');
    document.removeEventListener('click', this.onOutsideClick, true);
    window.removeEventListener('resize', this.place);
    window.removeEventListener('scroll', this.place, true);
    document.removeEventListener('animationend', this.place, true);
  }

  /** Keeps the list against its button, on whichever side has room. */
  private place = (event?: Event) => {
    if (event?.target === this.panel) return;
    const box = this.trigger.getBoundingClientRect();
    const below = window.innerHeight - box.bottom - GAP - EDGE;
    const above = box.top - GAP - EDGE;
    const up = below < 300 && above > below;
    const width = Math.min(Math.max(box.width, PANEL_MIN_WIDTH), window.innerWidth - EDGE * 2);
    const { style } = this.panel;
    style.width = `${width}px`;
    style.left = `${Math.max(EDGE, Math.min(box.left, window.innerWidth - EDGE - width))}px`;
    style.top = up ? 'auto' : `${box.bottom + GAP}px`;
    style.bottom = up ? `${window.innerHeight - box.top + GAP}px` : 'auto';
    style.maxHeight = `${Math.max(0, Math.min(PANEL_MAX_HEIGHT, up ? above : below))}px`;
  };

  /** Like a native select, the click that dismisses the list does nothing else (such as closing the dialog). */
  private onOutsideClick = (event: MouseEvent) => {
    if (this.root.contains(event.target as Node)) return;
    event.preventDefault();
    event.stopPropagation();
    this.close();
    // Pressing on the backdrop dropped focus; hand it back so the keyboard still works.
    if (document.activeElement === document.body) this.trigger.focus({ preventScroll: true });
  };

  private choose(id: string) {
    const option = this.options.find(o => o.id === id);
    if (!option || option.locked) return;
    const changed = id !== this.selectedId;
    this.selectedId = id;
    this.renderTrigger();
    this.close();
    if (changed) this.onChange?.();
  }

  private onKey(event: KeyboardEvent) {
    const { key } = event;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (!this.isOpen) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(key)) {
        event.preventDefault();
        event.stopPropagation();
        this.open();
      }
      return;
    }
    if (key === 'Tab') return this.close();
    // The dialog closes on Escape and the game has letter shortcuts; neither should see these.
    event.stopPropagation();
    const open = this.options.filter(o => !o.locked);
    const at = open.findIndex(o => o.id === this.activeId);
    const move = (index: number) => this.setActive(open[Math.max(0, Math.min(open.length - 1, index))]?.id ?? '');
    if (key === 'Escape') this.close();
    else if (key === 'ArrowDown') move(at + 1);
    else if (key === 'ArrowUp') move(at - 1);
    else if (key === 'PageDown') move(at + 4);
    else if (key === 'PageUp') move(at - 4);
    else if (key === 'Home') move(0);
    else if (key === 'End') move(open.length - 1);
    else if (key === 'Enter' || (key === ' ' && !this.isTyping())) this.choose(this.activeId);
    else if (key.length === 1) {
      this.typed = (this.isTyping() ? this.typed : '') + key.toLowerCase();
      this.typedAt = Date.now();
      const match = open.find(o => o.name.toLowerCase().startsWith(this.typed));
      if (match) this.setActive(match.id);
    } else return;
    event.preventDefault();
  }

  private isTyping() { return this.typed !== '' && Date.now() - this.typedAt < TYPEAHEAD_MS; }

  private setActive(id: string, block: ScrollLogicalPosition = 'nearest') {
    this.activeId = id;
    this.markRows();
    this.rows.get(id)?.scrollIntoView({ block });
  }

  private markRows() {
    for (const [id, row] of this.rows) {
      row.classList.toggle('is-active', id === this.activeId);
      row.setAttribute('aria-selected', String(id === this.selectedId));
    }
    const active = this.rows.get(this.activeId);
    if (active) this.trigger.setAttribute('aria-activedescendant', active.id);
    else this.trigger.removeAttribute('aria-activedescendant');
  }

  private renderTrigger() {
    const option = this.options.find(o => o.id === this.selectedId);
    this.trigger.replaceChildren();
    if (!option) return;
    const chevron = span('era-picker-chevron', '');
    chevron.setAttribute('aria-hidden', 'true');
    this.trigger.append(art(option), text(option, false), chevron);
  }

  private renderPanel() {
    const { scrollTop } = this.panel;
    this.rows.clear();
    this.panel.replaceChildren();
    let lockedHeading = false;
    this.options.forEach((option, index) => {
      if (option.locked && !lockedHeading) {
        lockedHeading = true;
        const heading = span('era-picker-heading', 'Not available at this site');
        heading.setAttribute('role', 'presentation');
        this.panel.append(heading);
      }
      const row = document.createElement('div');
      row.className = 'era-picker-row';
      row.id = `${this.panel.id}-${index}`;
      row.dataset.eraId = option.id;
      row.setAttribute('role', 'option');
      if (option.locked) row.setAttribute('aria-disabled', 'true');
      row.append(art(option), text(option, true));
      this.rows.set(option.id, row);
      this.panel.append(row);
    });
    this.panel.scrollTop = scrollTop;
  }
}

function span(className: string, content: string): HTMLSpanElement {
  const el = document.createElement('span');
  el.className = className;
  el.textContent = content;
  return el;
}

function art(option: EraOption): HTMLElement {
  const el = span('era-picker-art', '');
  el.setAttribute('aria-hidden', 'true');
  if (option.art) el.style.background = option.art.accent;
  el.innerHTML = option.art ? previewArtHtml(option.art, true) : GLOBE_ART;
  // Offline, the pack's accent colour stands in for its picture.
  const img = el.querySelector('img');
  if (img) img.onerror = () => img.remove();
  return el;
}

function text(option: EraOption, full: boolean): HTMLElement {
  const el = span('era-picker-text', '');
  el.append(span('era-picker-name', option.name));
  if (option.era) el.append(span('era-picker-era', option.era));
  if (full && option.note) el.append(span('era-picker-note', option.note));
  if (full && option.description) el.append(span('era-picker-desc', option.description));
  return el;
}
