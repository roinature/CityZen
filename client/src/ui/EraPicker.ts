import { previewArtHtml } from './DlcCatalogPage.js';
import type { EraOption } from './eraOptions.js';
import './styles/era-picker.css';

const MODERN_ART = `<svg viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <defs><linearGradient id="era-modern-sky" x2="0" y2="1"><stop stop-color="#5fb0dc"/><stop offset="1" stop-color="#d9eef2"/></linearGradient></defs>
  <rect width="160" height="90" fill="url(#era-modern-sky)"/>
  <path d="M0 48h16V34h16v18h14V40h18v14h18V36h16v16h16V42h18v10h12V38h16v52H0z" fill="#8fbccd"/>
  <path d="M22 80V44h18v36zM68 80V18l10-7v69zM116 80V36h20v44z" fill="#3e708a"/>
  <path d="M44 80V28h20v52zM82 80V32h22v48z" fill="#f0ede1"/>
  <path d="M48 34h12M48 42h12M48 50h12M48 58h12M86 39h14M86 47h14M86 55h14M86 63h14" stroke="#5e9cb6" stroke-width="3"/>
  <path d="M0 76h160v14H0z" fill="#6da35b"/><path d="M0 82h160v5H0z" fill="#4b565c"/>
  <g fill="#4a8a48"><circle cx="12" cy="72" r="8"/><circle cx="110" cy="73" r="7"/><circle cx="147" cy="71" r="9"/></g>
</svg>`;

const PANEL_MAX_HEIGHT = 460;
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

  constructor(private root: HTMLElement, private trigger: HTMLButtonElement) {
    this.panel.className = 'era-picker-panel';
    this.panel.id = `${trigger.id}-list`;
    this.panel.setAttribute('role', 'listbox');
    this.panel.setAttribute('aria-label', 'Era / DLC');
    this.panel.hidden = true;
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

  get isOpen(): boolean { return !this.panel.hidden; }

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
    const box = this.trigger.getBoundingClientRect();
    const below = window.innerHeight - box.bottom - 18;
    const above = box.top - 18;
    const up = below < 300 && above > below;
    this.panel.classList.toggle('opens-up', up);
    this.panel.style.maxHeight = `${Math.min(PANEL_MAX_HEIGHT, up ? above : below)}px`;
    this.panel.hidden = false;
    this.trigger.setAttribute('aria-expanded', 'true');
    this.typed = '';
    this.setActive(this.selectedId, 'center');
    document.addEventListener('click', this.onOutsideClick, true);
  }

  close() {
    if (!this.isOpen) return;
    this.panel.hidden = true;
    this.trigger.setAttribute('aria-expanded', 'false');
    this.trigger.removeAttribute('aria-activedescendant');
    document.removeEventListener('click', this.onOutsideClick, true);
  }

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
    if (!option || option.lockedReason) return;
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
    const open = this.options.filter(o => !o.lockedReason);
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
      if (option.lockedReason && !lockedHeading) {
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
      if (option.lockedReason) row.setAttribute('aria-disabled', 'true');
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
  el.innerHTML = option.art ? previewArtHtml(option.art, true) : MODERN_ART;
  // Offline, the pack's accent colour stands in for its picture.
  const img = el.querySelector('img');
  if (img) img.onerror = () => img.remove();
  return el;
}

function text(option: EraOption, full: boolean): HTMLElement {
  const el = span('era-picker-text', '');
  el.append(span('era-picker-name', option.name));
  if (option.era) el.append(span('era-picker-era', option.era));
  if (full && option.lockedReason) el.append(span('era-picker-lock', option.lockedReason));
  if (full && option.description) el.append(span('era-picker-desc', option.description));
  return el;
}
