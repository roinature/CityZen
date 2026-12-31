import type { TransportDrawMode } from '@cityzen/shared';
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
  private modeButtons: HTMLButtonElement[] = [];
  private drawHint: HTMLSpanElement;
  private editLabel: HTMLLabelElement;

  constructor(
    parent: HTMLElement,
    private onChange: (level: number) => void,
    onDrawModeChange?: (mode: TransportDrawMode) => void,
    onEditModeChange?: (enabled: boolean) => void,
  ) {
    this.root = document.createElement('div');
    this.root.className = 'road-elevation-bar';
    this.root.setAttribute('role', 'group');
    this.root.setAttribute('aria-label', 'Road and rail construction');
    this.root.hidden = true;

    const drawing = document.createElement('div');
    drawing.className = 'transport-draw-controls';
    drawing.setAttribute('role', 'group');
    drawing.setAttribute('aria-label', 'Road and rail drawing mode');
    for (const mode of ['tile', 'freeform'] as const) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'road-elev-level-btn transport-draw-mode';
      button.dataset.mode = mode;
      button.textContent = mode === 'tile' ? 'Tile' : 'Freeform';
      button.title = mode === 'tile' ? 'Build straight rows on the grid' : 'Draw continuous roads and rails (experimental, ground level)';
      button.setAttribute('aria-pressed', String(mode === 'tile'));
      button.addEventListener('click', () => onDrawModeChange?.(mode));
      drawing.append(button);
      this.modeButtons.push(button);
    }
    const edit = this.editLabel = document.createElement('label'); edit.className='freeform-road-edit';
    const checkbox=document.createElement('input'); checkbox.type='checkbox';checkbox.setAttribute('aria-label','Reshape existing freeform road');
    checkbox.onchange=()=>onEditModeChange?.(checkbox.checked);
    edit.append(checkbox,document.createTextNode('Reshape road'));drawing.append(edit);
    edit.title='Start at an end of a freeform road, then redraw its full route. Neighbouring lots adapt when applied.';
    this.drawHint = document.createElement('span');
    this.drawHint.className = 'transport-draw-hint';
    this.drawHint.title = 'Vehicles follow the curves and buildings face nearby roads. Choose Road lots in the zoning tool to create curved properties.';
    drawing.append(this.drawHint);
    this.root.append(drawing);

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

  setRouteKind(rails: boolean): void {
    const input=this.editLabel.querySelector('input')!;
    input.setAttribute('aria-label',rails?'Reshape existing freeform rails':'Reshape existing freeform road');
    this.editLabel.lastChild!.textContent=rails?'Reshape rails':'Reshape road';
    this.editLabel.title='Start at a route end, then redraw its full path. Vehicles keep their positions while rerouting.';
  }

  setState(level: number, visible: boolean, canEditRoad = true): void {
    this.editLabel.style.display = canEditRoad ? '' : 'none';
    this.level = Math.max(0, Math.min(MAX_ROAD_ELEVATION, Math.round(level)));
    this.root.hidden = !visible;
    this.sync();
  }

  setDrawMode(mode: TransportDrawMode): void {
    this.root.dataset.drawMode = mode;
    for (const button of this.modeButtons) button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
    this.drawHint.textContent = mode === 'freeform' ? 'Draw a curve · lots adapt live' : '';
  }

  private sync(): void {
    this.downBtn.disabled = this.level <= 0;
    this.upBtn.disabled = this.level >= MAX_ROAD_ELEVATION;
    for (let i = 0; i < this.levelButtons.length; i++) {
      this.levelButtons[i].setAttribute('aria-pressed', String(i === this.level));
    }
  }
}
