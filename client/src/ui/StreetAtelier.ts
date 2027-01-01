import {
  collectStreets,
  generatedStreetName,
  STREET_THEMES,
  streetHash,
  type CityState,
  type CultureConfig,
  type CultureStreetNamesConfig,
  type NamedStreet,
  type StreetNaming,
  type StreetTheme,
} from '@cityzen/shared';
import { resolveTownCulture } from '../cart/cultureRegistry.js';
import { MODERN_CATEGORY_ICONS, MODERN_SERVICE_ICONS } from './modernToolbarIcons';
import { SECONDARY_ART_ICONS } from './secondaryToolbarIcons';
import './styles/street-atelier.css';

const themeArt: Record<StreetTheme, string> = { garden: MODERN_CATEGORY_ICONS.Parks, coastal: MODERN_CATEGORY_ICONS.Waterfront, heritage: SECONDARY_ART_ICONS.history, cosmic: SECONDARY_ART_ICONS.night, roman: MODERN_CATEGORY_ICONS.Walls, egyptian: SECONDARY_ART_ICONS.day, ww2: MODERN_SERVICE_ICONS.government };

/** A draft stays local until the player chooses Apply names. */
export class StreetAtelier {
  private dialog: HTMLDialogElement;
  private city: CityState | null = null;
  private streets: NamedStreet[] = [];
  private theme: StreetTheme = 'garden';
  private cultureCustom: CultureStreetNamesConfig | undefined;
  private useCustom = false;
  private seed = 1;
  private locked = new Set<string>();
  private selected = '';
  private busy = false;
  private mapFrame = 0;
  private rows = new Map<string, HTMLInputElement>();
  private streetIndex = new Map<string, NamedStreet>();
  private returnFocus: HTMLElement | null = null;

  constructor(parent: HTMLElement, private onApply: (naming: StreetNaming, cityId: string) => Promise<{ success: boolean; error?: string }>) {
    this.dialog = document.createElement('dialog'); this.dialog.className = 'street-atelier';
    this.dialog.setAttribute('aria-labelledby', 'atelier-title');
    this.dialog.innerHTML = `
      <header class="atelier-header"><img src="${MODERN_CATEGORY_ICONS.Roads}" alt="" class="atelier-header-art"><div><span class="atelier-kicker">THE CITY, IN YOUR WORDS</span><h2 id="atelier-title">Street Atelier</h2><p>Good streets deserve better than “Road 12”.</p></div><button type="button" data-action="close" class="atelier-close" aria-label="Close street naming">×</button></header>
      <div class="atelier-body"><section class="atelier-visual" aria-label="Street map preview"><span class="atelier-kicker">A LITTLE LOCAL CHARACTER</span><div class="atelier-sign-preview"><span class="atelier-preview-upper"></span><span class="atelier-preview-lower"></span><i></i></div><canvas width="480" height="360" aria-label="Map of your city streets"></canvas><p class="atelier-map-caption"></p><p class="atelier-map-note">Pick a name to find its place.<br>Pin the keepers. Shuffle the rest.</p></section>
      <section class="atelier-workspace"><span class="atelier-kicker">CHOOSE A MOOD</span><div class="atelier-themes">${Object.entries(STREET_THEMES).map(([id, theme]) => `<button type="button" data-theme="${id}" aria-pressed="false"><img src="${themeArt[id as StreetTheme]}" alt=""><span><strong>${theme.title}</strong><small>${theme.hint}</small></span></button>`).join('')}</div>
      <div class="atelier-list-heading"><div><h3>Your street collection <span class="atelier-count"></span></h3><p>Type a name, or pin a favorite before reshuffling.</p></div><button type="button" data-action="shuffle">↻ Reshuffle</button></div><div class="atelier-streets"></div></section></div>
      <footer class="atelier-footer"><p class="atelier-status" role="status" aria-live="polite"></p><div><button type="button" data-action="close">Cancel</button><button type="button" data-action="apply" class="atelier-apply">Apply names to city</button></div></footer>`;
    parent.appendChild(this.dialog);
    this.dialog.addEventListener('click', e => {
      const button = (e.target as Element).closest<HTMLButtonElement>('button');
      if (!button || this.busy) return;
      if (button.dataset.theme === 'dlc') { this.useCustom = true; this.generate(); }
      else if (button.dataset.theme) { this.useCustom = false; this.theme = button.dataset.theme as StreetTheme; this.generate(); }
      if (button.dataset.action === 'shuffle') { this.seed++; this.generate(); }
      if (button.dataset.action === 'close') this.hide();
      if (button.dataset.action === 'apply') void this.apply();
      if (button.dataset.pin) {
        const id = button.dataset.pin;
        if (this.locked.has(id)) this.locked.delete(id); else this.locked.add(id);
        button.setAttribute('aria-pressed', String(this.locked.has(id)));
        button.textContent = this.locked.has(id) ? 'Pinned' : 'Pin';
        this.updateCount();
      }
    });
    this.dialog.addEventListener('input', e => {
      const input = e.target as HTMLInputElement;
      const street = this.streetIndex.get(input.dataset.street ?? '');
      if (!street) return;
      street.name = input.value; this.updatePreview();
    });
    this.dialog.addEventListener('focusin', e => {
      const id = (e.target as HTMLElement).dataset.street;
      if (id && id !== this.selected) { this.selected = id; this.updatePreview(); this.scheduleMap(); }
    });
    this.dialog.addEventListener('cancel', e => { e.preventDefault(); if (!this.busy) this.hide(); });
    this.dialog.addEventListener('keydown', e => e.stopPropagation());
  }

  show(city: CityState, culture?: CultureConfig): void {
    if (this.busy) return;
    const activeCulture = culture ?? resolveTownCulture(city.cultureId);
    this.city = city;
    this.cultureCustom = activeCulture.streetNames ?? city.streetNaming?.custom;
    this.useCustom = Boolean(city.streetNaming?.custom || (!city.streetNaming && this.cultureCustom));
    this.theme = city.streetNaming?.theme ?? activeCulture.streetTheme ?? (this.useCustom ? 'heritage' : 'garden');
    this.seed = city.streetNaming?.seed ?? streetHash(city.id);
    this.syncCultureThemeButton(activeCulture.name);
    this.streets = collectStreets(city.buildings, {
      theme: this.theme,
      seed: this.seed,
      names: city.streetNaming?.names ?? {},
      ...(this.useCustom && this.cultureCustom ? { custom: this.cultureCustom } : {}),
    });
    this.streetIndex = new Map(this.streets.map(street => [street.id, street]));
    this.rows.clear();
    this.dialog.querySelector('.atelier-streets')!.replaceChildren();
    this.locked.clear(); this.selected = this.streets[0]?.id ?? '';
    this.returnFocus = document.activeElement as HTMLElement;
    this.status('Names are saved with your city and appear on junction signs.');
    if (!city.streetNaming) this.generate(); else this.render(); if (!this.dialog.open) this.dialog.showModal();
    this.scheduleMap();
  }

  private syncCultureThemeButton(cultureName: string): void {
    const container = this.dialog.querySelector('.atelier-themes')!;
    const existing = container.querySelector<HTMLButtonElement>('[data-theme="dlc"]');
    if (!this.cultureCustom) {
      existing?.remove();
      return;
    }
    const button = existing ?? document.createElement('button');
    button.type = 'button';
    button.dataset.theme = 'dlc';
    button.setAttribute('aria-pressed', String(this.useCustom));
    button.replaceChildren();
    const img = document.createElement('img');
    img.src = SECONDARY_ART_ICONS.history;
    img.alt = '';
    const span = document.createElement('span');
    const strong = document.createElement('strong');
    strong.textContent = cultureName;
    const small = document.createElement('small');
    small.textContent = 'DLC era street names';
    span.append(strong, small);
    button.append(img, span);
    if (!existing) container.prepend(button);
  }
  hide(): void { if (this.busy) return; cancelAnimationFrame(this.mapFrame); this.mapFrame = 0; this.dialog.close(); this.returnFocus?.focus({ preventScroll: true }); }
  isVisible(): boolean { return this.dialog.open; }

  private generate(): void {
    const used = new Set(this.streets.filter(s => this.locked.has(s.id)).map(s => s.name.toLocaleLowerCase()));
    for (const street of this.streets) {
      if (this.locked.has(street.id)) continue;
      const base = generatedStreetName(street.id, this.theme, this.seed, this.useCustom ? this.cultureCustom : undefined);
      let name = base, index = 2;
      while (used.has(name.toLocaleLowerCase())) name = `${base} ${index++}`;
      street.name = name; used.add(name.toLocaleLowerCase());
    }
    this.render(); this.status('A fresh collection. Nothing changes in the city until you apply it.');
  }

  private render(): void {
    for (const button of this.dialog.querySelectorAll<HTMLButtonElement>('[data-theme]')) {
      const pressed = button.dataset.theme === 'dlc' ? this.useCustom : (!this.useCustom && button.dataset.theme === this.theme);
      button.setAttribute('aria-pressed', String(pressed));
    }
    const list = this.dialog.querySelector('.atelier-streets')!;
    for (const [index, street] of this.streets.entries()) {
      const existing = this.rows.get(street.id);
      if (existing) { if (existing.value !== street.name) existing.value = street.name; continue; }
      const row = document.createElement('div'); row.className = 'atelier-row';
      const number = document.createElement('span'); number.textContent = String(index + 1).padStart(2, '0');
      const label = document.createElement('label');
      const input = document.createElement('input'); input.value = street.name; input.maxLength = 32;
      input.dataset.street = street.id; input.setAttribute('aria-label', `Name for ${street.axis === 'x' ? 'east–west' : 'north–south'} street ${index + 1}`);
      const hint = document.createElement('small'); hint.textContent = `${street.axis === 'x' ? 'East–west' : 'North–south'} · ${street.end - street.start + 1} cells`;
      label.append(input, hint);
      const pin = document.createElement('button'); pin.type = 'button'; pin.dataset.pin = street.id;
      pin.setAttribute('aria-label', `Pin street ${index + 1}`); pin.setAttribute('aria-pressed', String(this.locked.has(street.id)));
      pin.textContent = this.locked.has(street.id) ? 'Pinned' : 'Pin';
      row.append(number, label, pin); list.append(row); this.rows.set(street.id, input);
    }
    if (!this.streets.length && !list.childElementCount) { const empty = document.createElement('p'); empty.className = 'atelier-empty'; empty.textContent = 'Build a street at least two cells long, then come back to name it.'; list.append(empty); }
    this.dialog.querySelector<HTMLButtonElement>('[data-action="apply"]')!.disabled = !this.streets.length;
    this.updateCount();
    this.updatePreview();
  }

  private updateCount(): void {
    this.dialog.querySelector('.atelier-count')!.textContent = `${this.streets.length} streets · ${this.locked.size} pinned`;
  }

  private updatePreview(): void {
    const selected = this.streetIndex.get(this.selected) ?? this.streets[0];
    this.dialog.querySelector('.atelier-preview-upper')!.textContent = selected?.name || 'Your next chapter';
    this.dialog.querySelector('.atelier-preview-lower')!.textContent = this.streets.find(s => s.axis !== selected?.axis && selected && s.fixed >= selected.start && s.fixed <= selected.end && selected.fixed >= s.start && selected.fixed <= s.end)?.name || 'Starts here';
    this.dialog.querySelector('.atelier-map-caption')!.textContent = `${this.streets.length} streets · ${this.city?.name ?? 'Your city'}`;
  }

  // Name edits only change sign lettering. Coalesce selection changes into one map paint.
  private scheduleMap(): void {
    if (this.mapFrame) return;
    this.mapFrame = requestAnimationFrame(() => {
      this.mapFrame = 0;
      if (this.dialog.open) this.draw();
    });
  }

  private draw(): void {
    const selected = this.streetIndex.get(this.selected);
    const canvas = this.dialog.querySelector('canvas')!; const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ddd9b7'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    const size = this.city?.grid.length || 64, scale = Math.min(440, 320) / size, ox = (480 - size * scale) / 2, oy = 20;
    ctx.strokeStyle = '#35472f15'; ctx.lineWidth = 1;
    for (let i = 0; i <= size; i += 4) { ctx.beginPath(); ctx.moveTo(ox + i * scale, oy); ctx.lineTo(ox + i * scale, oy + size * scale); ctx.moveTo(ox, oy + i * scale); ctx.lineTo(ox + size * scale, oy + i * scale); ctx.stroke(); }
    for (const street of [...this.streets.filter(s => s !== selected), ...(selected ? [selected] : [])]) {
      ctx.strokeStyle = street === selected ? '#a05c24' : '#68806a'; ctx.lineWidth = Math.max(2, scale * 0.65); ctx.lineCap = 'round';
      const start = street.axis === 'x' ? [street.start, street.fixed] : [street.fixed, street.start];
      const end = street.axis === 'x' ? [street.end, street.fixed] : [street.fixed, street.end];
      ctx.beginPath(); ctx.moveTo(ox + (start[0] + .5) * scale, oy + (start[1] + .5) * scale); ctx.lineTo(ox + (end[0] + .5) * scale, oy + (end[1] + .5) * scale); ctx.stroke();
    }
  }

  private status(message: string): void { this.dialog.querySelector('.atelier-status')!.textContent = message; }
  private async apply(): Promise<void> {
    if (!this.city || this.busy) return;
    if (this.streets.some(s => !s.name.trim() || s.name.trim().length > 32)) { this.status('Give each street a name of 1–32 characters.'); return; }
    const cityId = this.city.id;
    this.busy = true; this.dialog.setAttribute('aria-busy', 'true');
    for (const el of this.dialog.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input')) el.disabled = true;
    this.status('Lettering your city…');
    let result: { success: boolean; error?: string };
    try {
      // Let the busy state paint before assembling and submitting a large city.
      await new Promise<void>(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
      const names: Record<string, string> = {};
      for (const street of this.streets) for (const key of street.cells) names[key] = street.name.trim();
      result = await this.onApply({
        theme: this.theme,
        seed: this.seed,
        names,
        ...(this.useCustom && this.cultureCustom ? { custom: this.cultureCustom } : {}),
      }, cityId); }
    catch { result = { success: false, error: 'Could not save names. Your draft is still here; try again.' }; }
    this.busy = false; this.dialog.removeAttribute('aria-busy');
    for (const el of this.dialog.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input')) el.disabled = false;
    if (result.success) this.hide(); else this.status(result.error ?? 'Could not save names. Please try again.');
  }
}
