import { MAX_ROAD_ELEVATION, ROAD_ELEVATION_STEP, CELL_METRES } from '@cityzen/shared';

/**
 * Compact floating road/rail elevation picker shown while a linear road or rail tool is active.
 * Lets the player pick roads up onto viaduct piers or drop them back to graded ground.
 */
export class RoadElevationBar {
  private root: HTMLDivElement;
  private downBtn: HTMLButtonElement;
  private upBtn: HTMLButtonElement;
  private levelButtons: HTMLButtonElement[] = [];
  private level = 0;

  constructor(
    parent: HTMLElement,
    private onChange: (level: number) => void,
  ) {
    this.root = document.createElement('div');
    this.root.className = 'road-elevation-bar';
    this.root.setAttribute('role', 'group');
    this.root.setAttribute('aria-label', 'Road elevation');
    this.root.hidden = true;

    const label = document.createElement('span');
    label.className = 'road-elevation-label';
    label.textContent = 'Height';

    this.downBtn = document.createElement('button');
    this.downBtn.type = 'button';
    this.downBtn.className = 'road-elev-step-btn';
    this.downBtn.textContent = '−';
    this.downBtn.title = 'Lower road (PgDn or [)';
    this.downBtn.setAttribute('aria-label', 'Lower road elevation');
    this.downBtn.addEventListener('click', () => this.onChange(Math.max(0, this.level - 1)));

    const levels = document.createElement('div');
    levels.className = 'road-elev-levels';
    for (let i = 0; i <= MAX_ROAD_ELEVATION; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'road-elev-level-btn';
      btn.textContent = i === 0 ? 'Ground' : `+${i}`;
      const metres = Math.round(i * ROAD_ELEVATION_STEP * CELL_METRES);
      btn.title = i === 0
        ? 'Follow graded terrain (0)'
        : `Elevated tier +${i} (~${metres} m above ground)`;
      btn.setAttribute('aria-pressed', String(i === 0));
      btn.addEventListener('click', () => this.onChange(i));
      levels.appendChild(btn);
      this.levelButtons.push(btn);
    }

    this.upBtn = document.createElement('button');
    this.upBtn.type = 'button';
    this.upBtn.className = 'road-elev-step-btn';
    this.upBtn.textContent = '+';
    this.upBtn.title = 'Lift road onto piers (PgUp or ])';
    this.upBtn.setAttribute('aria-label', 'Raise road elevation');
    this.upBtn.addEventListener('click', () => this.onChange(Math.min(MAX_ROAD_ELEVATION, this.level + 1)));

    const hint = document.createElement('span');
    hint.className = 'road-elevation-hint';
    hint.textContent = 'PgUp / PgDn';

    this.root.append(label, this.downBtn, levels, this.upBtn, hint);
    parent.appendChild(this.root);
    this.sync();
  }

  setState(level: number, visible: boolean): void {
    this.level = Math.max(0, Math.min(MAX_ROAD_ELEVATION, Math.round(level)));
    this.root.hidden = !visible;
    this.sync();
  }

  private sync(): void {
    this.downBtn.disabled = this.level <= 0;
    this.upBtn.disabled = this.level >= MAX_ROAD_ELEVATION;
    for (let i = 0; i < this.levelButtons.length; i++) {
      this.levelButtons[i].setAttribute('aria-pressed', String(i === this.level));
    }
  }
}
