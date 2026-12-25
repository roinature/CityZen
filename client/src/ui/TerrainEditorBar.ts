import type { TerrainEditorMode } from '@cityzen/shared';
import {
  BRUSH_SIZE_PRESETS,
  MAX_BRUSH_RADIUS,
  MIN_BRUSH_RADIUS,
  type TerrainEditorController,
} from '../input/TerrainEditorController.js';

interface ModeDef {
  id: TerrainEditorMode;
  label: string;
  hint: string;
  icon: string;
}

function icon(body: string): string {
  return `<svg class="toolbar-svg" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

const MODES: readonly ModeDef[] = [
  {
    id: 'raise',
    label: 'Raise',
    hint: 'Raise terrain inside the circle',
    icon: icon('<path d="M3 18c3.5 0 5-9 9-9s5.5 9 9 9"/><path d="M12 4v5M9.5 6.5 12 4l2.5 2.5"/>'),
  },
  {
    id: 'lower',
    label: 'Lower',
    hint: 'Deepen terrain inside the circle',
    icon: icon('<path d="M3 9c3.5 0 5 9 9 9s5.5-9 9-9"/><path d="M12 13V8M9.5 10.5 12 13l2.5-2.5"/>'),
  },
  {
    id: 'smooth',
    label: 'Smooth',
    hint: 'Soften and blend slopes',
    icon: icon('<path d="M3 15c3-5 6 5 9 0s6-5 9 0"/><path d="M4 19h16" stroke-opacity="0.5"/>'),
  },
  {
    id: 'plant',
    label: 'Plant',
    hint: 'Scatter trees inside the circle',
    icon: icon('<path d="M12 3 6.5 11.5h3.5L6 17.5h12l-4-6h3.5L12 3Z" fill="currentColor" fill-opacity="0.18"/><path d="M12 17.5V21"/>'),
  },
  {
    id: 'clear',
    label: 'Clear',
    hint: 'Remove trees inside the circle',
    icon: icon('<path d="M10 4 6 10h3l-3 5h8"/><path d="M10 15v5"/><path d="M14.5 13.5 20 19M20 13.5 14.5 19"/>'),
  },
];

/**
 * Compact floating Terrain & Tree Editor control bar anchored at the bottom center.
 * Matches CityZen's dark translucent glass dock aesthetic.
 */
export class TerrainEditorBar {
  private root: HTMLDivElement;
  private modeButtons = new Map<TerrainEditorMode, HTMLButtonElement>();
  private sizeButtons = new Map<string, HTMLButtonElement>();
  private radiusSlider: HTMLInputElement;
  private radiusValue: HTMLSpanElement;
  private strengthSlider: HTMLInputElement;
  private undoBtn: HTMLButtonElement;

  constructor(
    parent: HTMLElement,
    private controller: TerrainEditorController,
    private onClose: () => void,
  ) {
    this.root = document.createElement('div');
    this.root.className = 'terrain-editor-bar';
    this.root.setAttribute('role', 'region');
    this.root.setAttribute('aria-label', 'Terrain & Tree Editor');
    this.root.hidden = true;

    // Row 1: Brush modes
    const modeRow = document.createElement('div');
    modeRow.className = 'terrain-editor-group';
    modeRow.setAttribute('role', 'group');
    modeRow.setAttribute('aria-label', 'Terrain brush modes');
    for (const def of MODES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `terrain-mode-btn terrain-mode-${def.id}`;
      btn.title = def.hint;
      btn.innerHTML = `${def.icon}<span>${def.label}</span>`;
      btn.addEventListener('click', () => this.controller.setMode(def.id));
      modeRow.appendChild(btn);
      this.modeButtons.set(def.id, btn);
    }

    const sep1 = document.createElement('div');
    sep1.className = 'terrain-editor-sep';

    // Size presets + fine slider
    const sizeGroup = document.createElement('div');
    sizeGroup.className = 'terrain-editor-group terrain-size-group';

    const sizeLabel = document.createElement('span');
    sizeLabel.className = 'terrain-editor-label';
    sizeLabel.textContent = 'Size';
    sizeGroup.appendChild(sizeLabel);

    for (const preset of BRUSH_SIZE_PRESETS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'terrain-size-btn';
      btn.textContent = preset.label;
      btn.title = `Brush radius ${preset.radius} ([ / ])`;
      btn.addEventListener('click', () => this.controller.setRadius(preset.radius));
      sizeGroup.appendChild(btn);
      this.sizeButtons.set(preset.id, btn);
    }

    this.radiusSlider = document.createElement('input');
    this.radiusSlider.type = 'range';
    this.radiusSlider.className = 'terrain-slider';
    this.radiusSlider.min = String(MIN_BRUSH_RADIUS);
    this.radiusSlider.max = String(MAX_BRUSH_RADIUS);
    this.radiusSlider.step = '0.1';
    this.radiusSlider.setAttribute('aria-label', 'Brush radius');
    this.radiusSlider.addEventListener('input', () => {
      this.controller.setRadius(Number(this.radiusSlider.value));
    });
    sizeGroup.appendChild(this.radiusSlider);

    this.radiusValue = document.createElement('span');
    this.radiusValue.className = 'terrain-editor-value';
    sizeGroup.appendChild(this.radiusValue);

    const sep2 = document.createElement('div');
    sep2.className = 'terrain-editor-sep';

    // Strength slider
    const strengthGroup = document.createElement('div');
    strengthGroup.className = 'terrain-editor-group terrain-strength-group';

    const strengthLabel = document.createElement('span');
    strengthLabel.className = 'terrain-editor-label';
    strengthLabel.textContent = 'Power';
    strengthGroup.appendChild(strengthLabel);

    this.strengthSlider = document.createElement('input');
    this.strengthSlider.type = 'range';
    this.strengthSlider.className = 'terrain-slider terrain-slider-sm';
    this.strengthSlider.min = '0.25';
    this.strengthSlider.max = '2';
    this.strengthSlider.step = '0.05';
    this.strengthSlider.setAttribute('aria-label', 'Brush strength');
    this.strengthSlider.addEventListener('input', () => {
      this.controller.setStrength(Number(this.strengthSlider.value));
    });
    strengthGroup.appendChild(this.strengthSlider);

    const sep3 = document.createElement('div');
    sep3.className = 'terrain-editor-sep';

    // Actions: Undo, Reset, Done
    const actionGroup = document.createElement('div');
    actionGroup.className = 'terrain-editor-group';

    this.undoBtn = document.createElement('button');
    this.undoBtn.type = 'button';
    this.undoBtn.className = 'terrain-action-btn';
    this.undoBtn.textContent = 'Undo';
    this.undoBtn.title = 'Undo last stroke (Ctrl+Z)';
    this.undoBtn.addEventListener('click', () => this.controller.undo());

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'terrain-action-btn';
    resetBtn.textContent = 'Reset';
    resetBtn.title = 'Reset sculpted terrain and editor trees';
    resetBtn.addEventListener('click', () => this.controller.resetAll());

    const doneBtn = document.createElement('button');
    doneBtn.type = 'button';
    doneBtn.className = 'terrain-action-btn terrain-done-btn';
    doneBtn.textContent = 'Done';
    doneBtn.title = 'Exit Terrain Editor (Esc)';
    doneBtn.addEventListener('click', () => this.onClose());

    actionGroup.append(this.undoBtn, resetBtn, doneBtn);

    this.root.append(modeRow, sep1, sizeGroup, sep2, strengthGroup, sep3, actionGroup);
    parent.appendChild(this.root);
    this.sync();
  }

  sync(): void {
    const active = this.controller.isActive();
    this.root.hidden = !active;
    if (!active) return;

    const mode = this.controller.getMode();
    for (const [id, btn] of this.modeButtons) {
      btn.setAttribute('aria-pressed', String(id === mode));
    }

    const r = this.controller.getRadius();
    this.radiusSlider.value = String(r);
    this.radiusValue.textContent = r.toFixed(1);
    for (const preset of BRUSH_SIZE_PRESETS) {
      const btn = this.sizeButtons.get(preset.id);
      if (btn) btn.setAttribute('aria-pressed', String(Math.abs(preset.radius - r) < 0.25));
    }

    this.strengthSlider.value = String(this.controller.getStrength());
    this.undoBtn.disabled = !this.controller.canUndo();
  }
}
