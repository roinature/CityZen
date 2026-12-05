import { collectStreets, generatedStreetName, STREET_THEMES, streetHash, type CityState, type NamedStreet, type StreetNaming, type StreetTheme } from '@cityzen/shared';
import './styles/street-atelier.css';

/** A draft stays local until the player chooses Apply names. */
export class StreetAtelier {
  private dialog: HTMLDialogElement;
  private city: CityState | null = null;
  private streets: NamedStreet[] = [];
  private theme: StreetTheme = 'garden';
  private seed = 1;
  private locked = new Set<string>();
  private selected = '';
  private busy = false;
  private returnFocus: HTMLElement | null = null;

  constructor(parent: HTMLElement, private onApply: (naming: StreetNaming, cityId: string) => Promise<{ success: boolean; error?: string }>) {
    this.dialog = document.createElement('dialog'); this.dialog.className = 'street-atelier';
    this.dialog.setAttribute('aria-labelledby', 'atelier-title');
    this.dialog.innerHTML = `
      <header class="atelier-header"><div><span class="atelier-kicker">THE CITY, IN YOUR WORDS</span><h2 id="atelier-title">Street Atelier</h2><p>Give every corner a little character.</p></div><button type="button" data-action="close" class="atelier-close" aria-label="Close street naming">×</button></header>
      <div class="atelier-body"><section class="atelier-visual" aria-label="Street map preview"><div class="atelier-sign-preview"><span class="atelier-preview-upper"></span><span class="atelier-preview-lower"></span><i></i></div><canvas width="480" height="360" aria-label="Map of your city streets"></canvas><p class="atelier-map-caption"></p></section>
      <section class="atelier-workspace"><span class="atelier-kicker">CHOOSE A MOOD</span><div class="atelier-themes">${Object.entries(STREET_THEMES).map(([id, theme]) => `<button type="button" data-theme="${id}" aria-pressed="false"><strong>${theme.title}</strong><small>${theme.hint}</small></button>`).join('')}</div>
      <div class="atelier-list-heading"><div><h3>Your street collection</h3><p>Type a name, or pin a favorite before reshuffling.</p></div><button type="button" data-action="shuffle">↻ Reshuffle</button></div><div class="atelier-streets"></div></section></div>
      <footer class="atelier-footer"><p class="atelier-status" role="status" aria-live="polite"></p><div><button type="button" data-action="close">Cancel</button><button type="button" data-action="apply" class="atelier-apply">Apply names to city</button></div></footer>`;
    parent.appendChild(this.dialog);
    this.dialog.addEventListener('click', e => {
      const button = (e.target as Element).closest<HTMLButtonElement>('button');
      if (!button || this.busy) return;
      if (button.dataset.theme) { this.theme = button.dataset.theme as StreetTheme; this.generate(); }
      if (button.dataset.action === 'shuffle') { this.seed++; this.generate(); }
      if (button.dataset.action === 'close') this.hide();
      if (button.dataset.action === 'apply') void this.apply();
      if (button.dataset.pin) {
        const id = button.dataset.pin;
        if (this.locked.has(id)) this.locked.delete(id); else this.locked.add(id);
        button.setAttribute('aria-pressed', String(this.locked.has(id)));
        button.textContent = this.locked.has(id) ? 'Pinned' : 'Pin';
      }
    });
    this.dialog.addEventListener('input', e => {
      const input = e.target as HTMLInputElement;
      const street = this.streets.find(s => s.id === input.dataset.street);
      if (!street) return;
      street.name = input.value; this.selected = street.id; this.draw();
    });
    this.dialog.addEventListener('focusin', e => {
      const id = (e.target as HTMLElement).dataset.street;
      if (id) { this.selected = id; this.draw(); }
    });
    this.dialog.addEventListener('cancel', e => { e.preventDefault(); if (!this.busy) this.hide(); });
    this.dialog.addEventListener('keydown', e => e.stopPropagation());
  }

  show(city: CityState): void {
    if (this.busy) return;
    this.city = city; this.theme = city.streetNaming?.theme ?? 'garden';
    this.seed = city.streetNaming?.seed ?? streetHash(city.id);
    this.streets = collectStreets(city.buildings, { theme: this.theme, seed: this.seed, names: city.streetNaming?.names ?? {} });
    this.locked.clear(); this.selected = this.streets[0]?.id ?? '';
    this.returnFocus = document.activeElement as HTMLElement;
    this.status('Names are saved with your city and appear on junction signs.');
    if (!city.streetNaming) this.generate(); else this.render(); if (!this.dialog.open) this.dialog.showModal();
  }
  hide(): void { if (this.busy) return; this.dialog.close(); this.returnFocus?.focus(); }
  isVisible(): boolean { return this.dialog.open; }

  private generate(): void {
    const used = new Set(this.streets.filter(s => this.locked.has(s.id)).map(s => s.name.toLocaleLowerCase()));
    for (const street of this.streets) {
      if (this.locked.has(street.id)) continue;
      const base = generatedStreetName(street.id, this.theme, this.seed);
      let name = base, index = 2;
      while (used.has(name.toLocaleLowerCase())) name = `${base} ${index++}`;
      street.name = name; used.add(name.toLocaleLowerCase());
    }
    this.render(); this.status('A fresh collection. Nothing changes in the city until you apply it.');
  }

  private render(): void {
    for (const button of this.dialog.querySelectorAll<HTMLButtonElement>('[data-theme]')) button.setAttribute('aria-pressed', String(button.dataset.theme === this.theme));
    const list = this.dialog.querySelector('.atelier-streets')!; list.replaceChildren();
    for (const [index, street] of this.streets.entries()) {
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
      row.append(number, label, pin); list.append(row);
    }
    if (!this.streets.length) { const empty = document.createElement('p'); empty.className = 'atelier-empty'; empty.textContent = 'Build a street at least two cells long, then come back to name it.'; list.append(empty); }
    this.dialog.querySelector<HTMLButtonElement>('[data-action="apply"]')!.disabled = !this.streets.length;
    this.draw();
  }

  private draw(): void {
    const selected = this.streets.find(s => s.id === this.selected) ?? this.streets[0];
    this.dialog.querySelector('.atelier-preview-upper')!.textContent = selected?.name || 'Your next chapter';
    this.dialog.querySelector('.atelier-preview-lower')!.textContent = this.streets.find(s => s.axis !== selected?.axis && selected && s.fixed >= selected.start && s.fixed <= selected.end && selected.fixed >= s.start && selected.fixed <= s.end)?.name || 'Starts here';
    this.dialog.querySelector('.atelier-map-caption')!.textContent = `${this.streets.length} streets · ${this.city?.name ?? 'Your city'}`;
    const canvas = this.dialog.querySelector('canvas')!; const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#101f25'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    const size = this.city?.grid.length || 64, scale = Math.min(440, 320) / size, ox = (480 - size * scale) / 2, oy = 20;
    ctx.strokeStyle = '#ffffff08'; ctx.lineWidth = 1;
    for (let i = 0; i <= size; i += 4) { ctx.beginPath(); ctx.moveTo(ox + i * scale, oy); ctx.lineTo(ox + i * scale, oy + size * scale); ctx.moveTo(ox, oy + i * scale); ctx.lineTo(ox + size * scale, oy + i * scale); ctx.stroke(); }
    for (const street of [...this.streets.filter(s => s !== selected), ...(selected ? [selected] : [])]) {
      ctx.strokeStyle = street === selected ? '#efc783' : '#71988e'; ctx.lineWidth = Math.max(2, scale * 0.65); ctx.lineCap = 'round';
      const start = street.axis === 'x' ? [street.start, street.fixed] : [street.fixed, street.start];
      const end = street.axis === 'x' ? [street.end, street.fixed] : [street.fixed, street.end];
      ctx.beginPath(); ctx.moveTo(ox + (start[0] + .5) * scale, oy + (start[1] + .5) * scale); ctx.lineTo(ox + (end[0] + .5) * scale, oy + (end[1] + .5) * scale); ctx.stroke();
    }
  }

  private status(message: string): void { this.dialog.querySelector('.atelier-status')!.textContent = message; }
  private async apply(): Promise<void> {
    if (!this.city || this.busy) return;
    if (this.streets.some(s => !s.name.trim() || s.name.trim().length > 32)) { this.status('Give each street a name of 1–32 characters.'); return; }
    const names: Record<string, string> = {};
    for (const street of this.streets) for (const key of street.cells) names[key] = street.name.trim();
    const cityId = this.city.id;
    this.busy = true; this.dialog.setAttribute('aria-busy', 'true');
    for (const el of this.dialog.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input')) el.disabled = true;
    this.status('Lettering your city…');
    let result: { success: boolean; error?: string };
    try { result = await this.onApply({ theme: this.theme, seed: this.seed, names }, cityId); }
    catch { result = { success: false, error: 'Could not save names. Your draft is still here; try again.' }; }
    this.busy = false; this.dialog.removeAttribute('aria-busy');
    for (const el of this.dialog.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input')) el.disabled = false;
    if (result.success) this.hide(); else this.status(result.error ?? 'Could not save names. Please try again.');
  }
}
