import { CELL_METRES } from '@cityzen/shared';

/** Settings for the next zoning stroke; existing ownership never moves when these change. */
export class ZoneLayoutBar {
  private root = document.createElement('div');
  private stateKey = '';
  private modes: HTMLButtonElement[] = [];
  private width = document.createElement('select');
  private depth = document.createElement('select');
  private dimensions = document.createElement('div');
  constructor(parent: HTMLElement, private change: (mode: 'road' | 'grid', width: number, depth: number) => void) {
    this.root.className = 'road-elevation-bar zone-layout-bar'; this.root.hidden = true;
    this.root.setAttribute('aria-label', 'Zoning layout');
    for (const mode of ['road', 'grid'] as const) {
      const button = document.createElement('button'); button.type = 'button';
      button.className = 'road-elev-level-btn'; button.dataset.mode = mode;
      button.textContent = mode === 'road' ? 'Road lots' : 'Grid';
      button.onclick = () => this.change(mode, +this.width.value, +this.depth.value);
      this.modes.push(button); this.root.append(button);
    }
    this.dimensions.className = 'transport-draw-controls';
    for (const [name, select, values] of [['Frontage', this.width, [1, 1.5, 2, 3, 4]], ['Depth', this.depth, [1, 2, 3, 4, 5]]] as const) {
      const label = document.createElement('label'); label.textContent = name + ' ';
      select.setAttribute('aria-label', 'Lot ' + name.toLowerCase());
      for (const value of values) { const option = document.createElement('option'); option.value = String(value); option.textContent = `${value * CELL_METRES} m`; select.append(option); }
      select.onchange = () => this.change('road', +this.width.value, +this.depth.value);
      label.append(select); this.dimensions.append(label);
    }
    const hint = document.createElement('span'); hint.className = 'transport-draw-hint'; hint.textContent = 'Drag beside a freeform road';
    this.dimensions.append(hint); this.root.append(this.dimensions); parent.append(this.root);
  }
  setState(mode: 'road' | 'grid', width: number, depth: number, visible: boolean): void {
    const key = `${mode}:${width}:${depth}:${visible}`;
    if (key === this.stateKey) return; this.stateKey = key;
    this.root.hidden = !visible;
    this.width.value = String(width); this.depth.value = String(depth);
    this.dimensions.hidden = mode !== 'road';
    for (const button of this.modes) button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  }
}
