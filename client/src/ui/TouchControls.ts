import { TOUCH_ICONS, touchIcon, type TouchIcon } from './touchIcons.js';
import { readStick, type StickState, type TouchAction, type TouchLayout } from '../world/explore/TouchActions.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const CENTRED: StickState = { left: 0, ahead: 0, far: false };

/** The stick's ring, and how far its knob slides in it, in pixels. */
const STICK_R = 56;
const KNOB_R = 27;

/** The dial, in pixels from the middle of its large button. */
const PRIMARY_R = 41;
const BANDS = {
  inner: { from: 48, to: 102, widest: 42, icon: 24 },
  outer: { from: 107, to: 149, widest: 36, icon: 20 },
};
/** Degrees up from due left that the bands reach over: a little past level and upright. */
const ARC = { from: -11, to: 101 };
/** The middle of the large button from the corner of the dial's box. */
const CORNER = 62;
const BOX = 216;
const ORIGIN = BOX - CORNER;

const point = (r: number, degrees: number): [number, number] => {
  const a = degrees * Math.PI / 180;
  return [-Math.cos(a) * r, -Math.sin(a) * r];
};

/** A piece of a ring with rounded corners and a gap of `gap` pixels to its neighbours. */
function wedge(from: number, to: number, a0: number, a1: number, gap = 3, corner = 8): string {
  const deg = (pixels: number, r: number): number => pixels / r * 180 / Math.PI;
  const at = (r: number, a: number): string => point(r, a).map(v => v.toFixed(2)).join(' ');
  const i0 = a0 + deg(gap / 2, from), i1 = a1 - deg(gap / 2, from), o0 = a0 + deg(gap / 2, to), o1 = a1 - deg(gap / 2, to);
  const ci = deg(corner, from), co = deg(corner, to);
  return `M${at(to, o0 + co)}A${to} ${to} 0 0 1 ${at(to, o1 - co)}Q${at(to, o1)} ${at(to - corner, o1)}`
    + `L${at(from + corner, i1)}Q${at(from, i1)} ${at(from, i1 - ci)}A${from} ${from} 0 0 0 ${at(from, i0 + ci)}`
    + `Q${at(from, i0)} ${at(from + corner, i0)}L${at(to - corner, o0)}Q${at(to, o0)} ${at(to, o0 + co)}Z`;
}

const glyph = (icon: TouchIcon, x: number, y: number, size: number): string =>
  `<g class="glyph"><g transform="translate(${(x - size / 2).toFixed(2)} ${(y - size / 2).toFixed(2)}) scale(${size / 256})">${TOUCH_ICONS[icon]}</g></g>`;

const STICK_SVG = `<svg class="touch-stick" viewBox="-80 -80 160 160" aria-hidden="true">
  <defs><radialGradient id="touch-knob" cx="50%" cy="30%" r="75%"><stop offset="0" stop-color="#3d6650"/><stop offset="1" stop-color="#16261e"/></radialGradient></defs>
  <circle class="touch-stick-plate" r="${STICK_R + 8}"/>
  <circle class="touch-stick-ticks" r="${STICK_R + 1}"/>
  <path class="touch-stick-points" d="M0-49l6 7H-6ZM0 49l6-7H-6ZM-49 0l7-6V6ZM49 0l-7-6V6Z"/>
  <path class="touch-stick-run" d="M-45.3-45.3A64 64 0 0 1 45.3-45.3"/>
  <g class="touch-stick-knob"><circle r="${KNOB_R}"/><circle r="17"/></g>
</svg>`;

export interface TouchControlHandlers {
  /** A button went down or came up. */
  onPress(control: TouchAction['control'], down: boolean): void;
  /** The thumb on the trigger slid: turns the view, in pixels. */
  onLook(dx: number, dy: number): void;
}

/** The thumbs' controls on a touch screen: a stick under the left one, a dial of actions under the right. */
export class TouchControls {
  readonly element: HTMLDivElement;
  stick: StickState = CENTRED;
  private zone: HTMLDivElement;
  private base: SVGSVGElement;
  private knob: SVGGElement;
  private runMark: SVGPathElement;
  private dial: SVGSVGElement;
  private offers: HTMLDivElement;
  private buttons = new Map<TouchAction['control'], SVGElement | HTMLElement>();
  private shown = '';
  private runs = false;
  private disposed = false;
  private sticks: { destroy(): void } | null = null;

  constructor(private handlers: TouchControlHandlers) {
    this.element = document.createElement('div');
    this.element.className = 'touch-controls';
    this.zone = document.createElement('div');
    this.zone.className = 'touch-stick-zone';
    this.zone.setAttribute('aria-label', 'Movement stick');
    this.zone.innerHTML = STICK_SVG;
    this.base = this.zone.querySelector<SVGSVGElement>('.touch-stick')!;
    this.knob = this.zone.querySelector<SVGGElement>('.touch-stick-knob')!;
    this.runMark = this.zone.querySelector<SVGPathElement>('.touch-stick-run')!;
    this.dial = document.createElementNS(SVG_NS, 'svg');
    this.dial.setAttribute('class', 'touch-dial');
    this.dial.setAttribute('viewBox', `${-ORIGIN} ${-ORIGIN} ${BOX} ${BOX}`);
    this.offers = document.createElement('div');
    this.offers.className = 'touch-offers';
    this.element.append(this.zone, this.dial, this.offers);
    this.element.addEventListener('contextmenu', e => e.preventDefault());
    void this.mountStick();
  }

  /** nipplejs reads the thumb. It needs a browser as soon as it loads, and only touch screens need it. */
  private async mountStick(): Promise<void> {
    const { create } = await import('nipplejs');
    if (this.disposed) return;
    const sticks = create({
      zone: this.zone, mode: 'dynamic', size: STICK_R * 2, maxNumberOfJoysticks: 1, fadeTime: 0, dynamicPage: true, dataOnly: true,
    });
    this.sticks = sticks;
    let held = false;
    // Before nipplejs hears of it, so the stick is under the thumb by the first move.
    this.zone.addEventListener('pointerdown', (e) => {
      if (held) return;
      const box = this.base.getBoundingClientRect();
      const dx = e.clientX - box.left - box.width / 2, dy = e.clientY - box.top - box.height / 2;
      this.base.style.transform = `translate(${dx}px, ${dy}px)`;
    }, { capture: true });
    sticks.on('start', () => {
      held = true;
      this.zone.classList.add('held');
    });
    sticks.on('move', ({ data }) => {
      const pull = data.raw.distance / STICK_R;
      const x = Math.cos(data.angle.radian), y = Math.sin(data.angle.radian);
      this.stick = readStick(x * pull, y * pull);
      const slide = Math.min(1, pull) * (STICK_R - 10);
      this.knob.setAttribute('transform', `translate(${(x * slide).toFixed(1)} ${(-y * slide).toFixed(1)})`);
      // The rim lights on the side the thumb has run past.
      this.runMark.setAttribute('transform', `rotate(${(90 - data.angle.degree).toFixed(1)})`);
      this.zone.classList.toggle('far', this.runs && this.stick.far);
    });
    sticks.on('end', () => {
      held = false;
      this.stick = CENTRED;
      this.base.style.transform = '';
      this.knob.removeAttribute('transform');
      this.zone.classList.remove('held', 'far');
    });
  }

  /** Shows what can be done now; a button that stays keeps the thumb on it. */
  setLayout(layout: TouchLayout, offers: readonly TouchAction[], stick: boolean, runs: boolean): void {
    const key = JSON.stringify([layout, offers, stick]);
    this.runs = runs;
    if (key === this.shown) return;
    this.shown = key;
    this.zone.hidden = !stick;
    if (!stick) this.stick = CENTRED;
    const kept = new Set<TouchAction['control']>();

    const { primary } = layout;
    if (primary) {
      kept.add(primary.control);
      this.draw(primary, 'primary', `<circle class="face" r="${PRIMARY_R}"/>`, 0, 0, 32);
    }
    for (const ring of ['inner', 'outer'] as const) {
      const band = BANDS[ring], list = layout[ring];
      const each = Math.min(band.widest, (ARC.to - ARC.from) / Math.max(1, list.length));
      // Fewer parts gather about the diagonal, where the thumb lies.
      const first = (ARC.from + ARC.to - each * list.length) / 2;
      list.forEach((action, i) => {
        kept.add(action.control);
        const a0 = first + each * i;
        const [x, y] = point((band.from + band.to) / 2, a0 + each / 2);
        this.draw(action, ring, `<path class="face" d="${wedge(band.from, band.to, a0, a0 + each)}"/>`, x, y, band.icon);
      });
    }
    const reach = layout.outer.length ? BANDS.outer.to : layout.inner.length ? BANDS.inner.to : primary ? PRIMARY_R : -CORNER;
    this.offers.style.setProperty('--dial-top', `${CORNER + reach}px`);

    for (const offer of offers) {
      kept.add(offer.control);
      let button = this.buttons.get(offer.control);
      if (button && !(button instanceof HTMLElement)) button = this.drop(offer.control, button);
      if (!button) {
        button = document.createElement('button');
        button.className = 'touch-offer';
        button.dataset.control = offer.control;
        this.listen(button, offer.control);
      }
      button.innerHTML = touchIcon(offer.icon);
      const label = document.createElement('span');
      label.textContent = offer.label;
      button.append(label);
      if (button.parentElement !== this.offers) this.offers.append(button);
    }
    for (const [control, button] of this.buttons) if (!kept.has(control)) this.drop(control, button);
  }

  /** Lights the parts of the dial that are switched on, or that the prompt asks for. */
  setLit(lit: ReadonlySet<TouchAction['control']>): void {
    for (const [control, button] of this.buttons) button.classList.toggle('lit', lit.has(control));
  }

  /** Lets go of everything: the trip has stopped listening. */
  release(): void {
    this.stick = CENTRED;
    for (const button of this.buttons.values()) button.classList.remove('down');
  }

  dispose(): void {
    this.disposed = true;
    this.sticks?.destroy();
    this.element.remove();
  }

  private draw(action: TouchAction, ring: string, face: string, x: number, y: number, icon: number): void {
    let button = this.buttons.get(action.control);
    if (button instanceof HTMLElement) button = this.drop(action.control, button);
    const look = JSON.stringify([action, ring, face]);
    if (button?.dataset.look === look) return;
    if (!button) {
      button = document.createElementNS(SVG_NS, 'g');
      button.setAttribute('class', 'touch-action');
      button.setAttribute('role', 'button');
      this.listen(button, action.control);
      this.dial.append(button);
    }
    button.dataset.look = look;
    button.dataset.ring = ring;
    button.setAttribute('aria-label', action.label);
    button.innerHTML = `${face}${glyph(action.icon, x, y, icon)}<text x="${x.toFixed(1)}" y="${(y + icon / 2 + 5).toFixed(1)}">${action.label}</text>`;
  }

  /** Takes a button away; gone from under a thumb, that is letting go. */
  private drop(control: TouchAction['control'], button: SVGElement | HTMLElement): undefined {
    if (button.classList.contains('down')) this.handlers.onPress(control, false);
    button.remove();
    this.buttons.delete(control);
  }

  private listen(target: SVGElement | HTMLElement, control: TouchAction['control']): void {
    this.buttons.set(control, target);
    // Both kinds of element hear pointers alike; only their type declarations differ.
    const button = target as HTMLElement;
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
  }
}
