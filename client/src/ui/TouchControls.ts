import { svg } from './ToolbarIcons.js';
import { readStick, type StickState, type TouchAction, type TouchIcon, type TouchLayout } from '../world/explore/TouchActions.js';

const STICK_SIZE = 112;
const CENTRED: StickState = { left: 0, ahead: 0, far: false };

const ICONS: Record<TouchIcon, string> = {
  fire: svg('<circle cx="12" cy="12" r="7"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/>'),
  punch: svg('<path d="M6 11V8a2 2 0 0 1 4 0V6.5a2 2 0 0 1 4 0V8a2 2 0 0 1 4 0v5a6 6 0 0 1-6 7h-1a6 6 0 0 1-6-6v-2a2 2 0 0 1 2-2h4"/>'),
  jump: svg('<path d="M12 16V4M6.5 9.5 12 4l5.5 5.5M5 20h14"/>'),
  enter: svg('<path d="M13 4h6v16h-6M4 12h10M10.5 8l4 4-4 4"/>'),
  exit: svg('<path d="M11 4H5v16h6M10 12h10M16 8l4 4-4 4"/>'),
  run: svg('<path d="M5 6l6 6-6 6M12 6l6 6-6 6"/>'),
  aim: svg('<path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4"/><circle cx="12" cy="12" r="2"/>'),
  wheel: svg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/><path d="M12 3v6M12 15v6M3 12h6M15 12h6"/>'),
  reload: svg('<path d="M20 12a8 8 0 1 1-2.5-5.800M20 3v4.5h-4.5"/>'),
  crouch: svg('<path d="M12 4v9M7 9l5 5 5-5M5 19h14"/>'),
  wave: svg('<path d="M8 12V6a1.5 1.5 0 0 1 3 0v5V4.5a1.5 1.5 0 0 1 3 0V11V6.5a1.5 1.5 0 0 1 3 0V14a6 6 0 0 1-6 6c-3 0-4.5-1.5-7-5.5a1.5 1.5 0 0 1 2.5-1.5L8 14"/>'),
  door: svg('<path d="M6 21V3h12v18M3 21h18"/><circle cx="14.5" cy="12" r="1" fill="currentColor"/>'),
  laser: svg('<path d="M3 12h11"/><circle cx="18" cy="12" r="2.5"/><path d="M18 5v2M18 17v2M22 8l-1 1M22 16l-1-1"/>'),
  lock: svg('<circle cx="12" cy="12" r="4"/><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>'),
  gas: svg('<path d="M12 20V5M6 11l6-6 6 6"/>'),
  brake: svg('<path d="M12 4v15M6 13l6 6 6-6"/>'),
  handbrake: svg('<circle cx="12" cy="12" r="8"/><path d="M12 8v5M12 16v.1"/>'),
  up: svg('<path d="M6 12l6-6 6 6M6 18l6-6 6 6"/>'),
  down: svg('<path d="M6 6l6 6 6-6M6 12l6 6 6-6"/>'),
  stroke: svg('<path d="M3 9c3-3 6 3 9 0s6 3 9 0M3 16c3-3 6 3 9 0s6 3 9 0"/>'),
  chute: svg('<path d="M3 11a9 8 0 0 1 18 0ZM3 11l9 10 9-10M9 11l3 10 3-10"/>'),
  stop: svg('<rect x="6" y="6" width="12" height="12" rx="2"/>'),
  hop: svg('<path d="M4 17c2-9 12-9 15-1M19 9v7h-7"/>'),
  wheelie: svg('<circle cx="6" cy="17" r="3"/><circle cx="17" cy="8" r="3"/><path d="M8.5 15l6-5"/>'),
  stoppie: svg('<circle cx="18" cy="17" r="3"/><circle cx="7" cy="8" r="3"/><path d="M15.5 15l-6-5"/>'),
};

/** Where the buttons sit round the large one: their distance from it, and angles up from due left. */
const INNER = { radius: 84, angles: [0, 45, 90] };
const OUTER = { radius: 144, angles: [0, 22.5, 45, 67.5, 90] };

export interface TouchControlHandlers {
  /** A button went down or came up. */
  onPress(control: TouchAction['control'], down: boolean): void;
  /** The thumb on the trigger slid: turns the view, in pixels. */
  onLook(dx: number, dy: number): void;
}

/** The thumbs' controls on a touch screen: a stick under the left one and buttons round the right. */
export class TouchControls {
  readonly element: HTMLDivElement;
  stick: StickState = CENTRED;
  private zone: HTMLDivElement;
  private actions: HTMLDivElement;
  private buttons = new Map<TouchAction['control'], HTMLButtonElement>();
  private shown = '';

  constructor(private handlers: TouchControlHandlers) {
    this.element = document.createElement('div');
    this.element.className = 'touch-controls';
    this.zone = document.createElement('div');
    this.zone.className = 'touch-stick-zone';
    this.zone.setAttribute('aria-label', 'Movement stick');
    const rest = document.createElement('div');
    rest.className = 'touch-stick-rest';
    this.zone.append(rest);
    this.actions = document.createElement('div');
    this.actions.className = 'touch-actions';
    this.element.append(this.zone, this.actions);
    this.element.addEventListener('contextmenu', e => e.preventDefault());
    void this.mountStick();
  }

  /** nipplejs needs a browser as soon as it loads, and only touch screens need nipplejs. */
  private async mountStick(): Promise<void> {
    const { create } = await import('nipplejs');
    const sticks = create({
      zone: this.zone, mode: 'dynamic', size: STICK_SIZE, maxNumberOfJoysticks: 1, fadeTime: 120, dynamicPage: true,
      color: { front: 'rgba(231, 249, 236, 0.85)', back: 'rgba(20, 33, 26, 0.9)' },
    });
    sticks.on('start', () => this.zone.classList.add('held'));
    sticks.on('move', ({ data }) => {
      const pull = data.raw.distance / (STICK_SIZE / 2);
      this.stick = readStick(Math.cos(data.angle.radian) * pull, Math.sin(data.angle.radian) * pull);
      this.zone.classList.toggle('far', this.stick.far);
    });
    sticks.on('end', () => {
      this.stick = CENTRED;
      this.zone.classList.remove('held', 'far');
    });
  }

  /** Shows the buttons for what can be done now; a button that stays keeps the thumb on it. */
  setLayout({ primary, inner, outer }: TouchLayout, stick: boolean): void {
    const key = JSON.stringify([primary, inner, outer, stick]);
    if (key === this.shown) return;
    this.shown = key;
    this.zone.hidden = !stick;
    if (!stick) this.stick = CENTRED;
    const kept = new Set<TouchAction['control']>();
    const put = (action: TouchAction, ring: string, x: number, y: number): void => {
      kept.add(action.control);
      let button = this.buttons.get(action.control);
      if (!button) {
        button = this.createButton(action.control);
        this.buttons.set(action.control, button);
        this.actions.append(button);
      }
      button.dataset.ring = ring;
      button.style.right = `${x}px`;
      button.style.bottom = `${y}px`;
      button.setAttribute('aria-label', action.label);
      button.innerHTML = ICONS[action.icon];
      const label = document.createElement('span');
      label.textContent = action.label;
      button.append(label);
    };
    if (primary) put(primary, 'primary', 0, 0);
    for (const [ring, list, { radius, angles }] of [['inner', inner, INNER], ['outer', outer, OUTER]] as const) {
      list.forEach((action, i) => {
        const angle = angles[i] * Math.PI / 180;
        put(action, ring, Math.round(Math.cos(angle) * radius), Math.round(Math.sin(angle) * radius));
      });
    }
    for (const [control, button] of this.buttons) {
      if (kept.has(control)) continue;
      // Gone from under a thumb: that is letting go.
      if (button.classList.contains('down')) this.handlers.onPress(control, false);
      button.remove();
      this.buttons.delete(control);
    }
  }

  /** Lights the buttons that are switched on, or that the prompt asks for. */
  setLit(lit: ReadonlySet<TouchAction['control']>): void {
    for (const [control, button] of this.buttons) button.classList.toggle('lit', lit.has(control));
  }

  /** Lets go of everything: the trip has stopped listening. */
  release(): void {
    this.stick = CENTRED;
    for (const button of this.buttons.values()) button.classList.remove('down');
  }

  private createButton(control: TouchAction['control']): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'touch-action';
    let held: { id: number; x: number; y: number } | null = null;
    button.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (held) return;
      held = { id: e.pointerId, x: e.clientX, y: e.clientY };
      button.setPointerCapture(e.pointerId);
      button.classList.add('down');
      this.handlers.onPress(control, true);
    });
    button.addEventListener('pointermove', (e) => {
      if (control !== 'fire' || held?.id !== e.pointerId) return;
      this.handlers.onLook(e.clientX - held.x, e.clientY - held.y);
      held.x = e.clientX;
      held.y = e.clientY;
    });
    const up = (e: PointerEvent): void => {
      if (held?.id !== e.pointerId) return;
      held = null;
      button.classList.remove('down');
      this.handlers.onPress(control, false);
    };
    button.addEventListener('pointerup', up);
    button.addEventListener('pointercancel', up);
    return button;
  }
}
