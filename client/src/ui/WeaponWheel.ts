import type { PlayerWallet } from '../world/explore/PlayerWallet.js';
import {
  buildWheelSlots, slotIndexFromVector, stepWheelIndex, type WheelSlot,
} from '../world/explore/WeaponWheelModel.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const SIZE = 420;
const CX = SIZE / 2;
const CY = SIZE / 2;
const OUTER_R = 194;
const INNER_R = 78;
const LABEL_R = (OUTER_R + INNER_R) / 2 + 2;

function polar(cx: number, cy: number, r: number, angleRad: number): [number, number] {
  return [cx + Math.cos(angleRad) * r, cy + Math.sin(angleRad) * r];
}

function wedgePath(cx: number, cy: number, rIn: number, rOut: number, a0: number, a1: number): string {
  const gap = 0.022;
  const start = a0 + gap;
  const end = a1 - gap;
  if (end <= start) {
    // Full circle fallback for single-slot wheel
    const [ox0, oy0] = polar(cx, cy, rOut, -Math.PI / 2);
    const [ox1, oy1] = polar(cx, cy, rOut, Math.PI / 2);
    const [ix0, iy0] = polar(cx, cy, rIn, -Math.PI / 2);
    const [ix1, iy1] = polar(cx, cy, rIn, Math.PI / 2);
    return `M ${ox0} ${oy0} A ${rOut} ${rOut} 0 1 1 ${ox1} ${oy1} A ${rOut} ${rOut} 0 1 1 ${ox0} ${oy0} M ${ix0} ${iy0} A ${rIn} ${rIn} 0 1 0 ${ix1} ${iy1} A ${rIn} ${rIn} 0 1 0 ${ix0} ${iy0} Z`;
  }
  const large = end - start > Math.PI ? 1 : 0;
  const [x1, y1] = polar(cx, cy, rOut, start);
  const [x2, y2] = polar(cx, cy, rOut, end);
  const [x3, y3] = polar(cx, cy, rIn, end);
  const [x4, y4] = polar(cx, cy, rIn, start);
  return [
    `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
    `A ${rOut} ${rOut} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
    `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
    `A ${rIn} ${rIn} 0 ${large} 0 ${x4.toFixed(2)} ${y4.toFixed(2)}`,
    'Z',
  ].join(' ');
}

/**
 * Radial Weapon & Item Wheel overlay for Explore mode.
 * Shows Unarmed, all owned weapons with live ammo counts, and owned usable items.
 */
export class WeaponWheel {
  readonly element: HTMLDivElement;
  private wheelBox: HTMLDivElement;
  private svg: SVGSVGElement;
  private labelsLayer: HTMLDivElement;
  private centerTag: HTMLSpanElement;
  private centerTitle: HTMLDivElement;
  private centerDetail: HTMLDivElement;
  private slots: WheelSlot[] = [];
  private wedgeEls: SVGPathElement[] = [];
  private labelEls: HTMLDivElement[] = [];
  private hovered = -1;
  private openState = false;
  private openedAt = 0;

  onSelect: ((slot: WheelSlot) => void) | null = null;
  onClose: (() => void) | null = null;

  constructor(parent: HTMLElement) {
    this.element = document.createElement('div');
    this.element.className = 'weapon-wheel-overlay';
    this.element.hidden = true;
    this.element.setAttribute('role', 'dialog');
    this.element.setAttribute('aria-label', 'Weapon and item wheel');

    this.wheelBox = document.createElement('div');
    this.wheelBox.className = 'weapon-wheel-box';

    this.svg = document.createElementNS(SVG_NS, 'svg');
    this.svg.setAttribute('viewBox', `0 0 ${SIZE} ${SIZE}`);
    this.svg.classList.add('weapon-wheel-svg');

    this.labelsLayer = document.createElement('div');
    this.labelsLayer.className = 'weapon-wheel-labels';

    const center = document.createElement('div');
    center.className = 'weapon-wheel-center';
    this.centerTag = document.createElement('span');
    this.centerTag.className = 'weapon-wheel-center-tag';
    this.centerTitle = document.createElement('div');
    this.centerTitle.className = 'weapon-wheel-center-title';
    this.centerDetail = document.createElement('div');
    this.centerDetail.className = 'weapon-wheel-center-detail';
    center.append(this.centerTag, this.centerTitle, this.centerDetail);

    const footer = document.createElement('div');
    footer.className = 'weapon-wheel-hint';
    footer.textContent = window.matchMedia?.('(pointer: coarse)').matches ? 'Tap to equip or use · tap outside to close' : 'Move cursor or 1–9 · Click or release Tab to equip/use · Esc cancel';

    this.wheelBox.append(this.svg, this.labelsLayer, center);
    this.element.append(this.wheelBox, footer);
    parent.appendChild(this.element);

    this.element.addEventListener('pointermove', (e) => {
      if (!this.openState) return;
      const rect = this.wheelBox.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const idx = slotIndexFromVector(e.clientX - cx, e.clientY - cy, this.slots.length, 38);
      if (idx >= 0) this.setHovered(idx);
    });

    this.element.addEventListener('pointerdown', (e) => {
      if (!this.openState) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = this.wheelBox.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const idx = slotIndexFromVector(e.clientX - cx, e.clientY - cy, this.slots.length, 34);
      if (idx >= 0) {
        this.setHovered(idx);
        this.confirm();
      } else if (e.target === this.element) {
        this.close();
      }
    });

    this.element.addEventListener('wheel', (e) => {
      if (!this.openState) return;
      e.preventDefault();
      this.step(e.deltaY > 0 ? 1 : -1);
    }, { passive: false });
  }

  isOpen(): boolean {
    return this.openState;
  }

  /** Milliseconds since the wheel was opened (used to distinguish tap vs hold on Tab). */
  openDurationMs(): number {
    return this.openState ? performance.now() - this.openedAt : 0;
  }

  open(wallet: PlayerWallet): void {
    this.slots = buildWheelSlots(wallet);
    this.openState = true;
    this.openedAt = performance.now();
    this.render();
    // Default hover to currently active weapon (or Unarmed).
    const activeIdx = this.slots.findIndex(s => s.active);
    this.setHovered(activeIdx >= 0 ? activeIdx : 0);
    this.element.hidden = false;
  }

  /** Rebuilds slots while open if ammo/items changed. */
  refresh(wallet: PlayerWallet): void {
    if (!this.openState) return;
    const prevId = this.slots[this.hovered]?.id;
    this.slots = buildWheelSlots(wallet);
    this.render();
    const nextIdx = prevId ? this.slots.findIndex(s => s.id === prevId) : 0;
    this.setHovered(nextIdx >= 0 ? nextIdx : 0);
  }

  close(): void {
    if (!this.openState) return;
    this.openState = false;
    this.element.hidden = true;
    this.onClose?.();
  }

  step(delta: number): void {
    if (!this.openState || !this.slots.length) return;
    this.setHovered(stepWheelIndex(this.hovered, delta, this.slots.length));
  }

  selectByNumber(num: number): boolean {
    if (!this.openState) return false;
    // 0 = Unarmed (slot 0), 1..9 = slots 0..8 (1-based)
    const idx = num === 0 ? 0 : num - 1;
    if (idx < 0 || idx >= this.slots.length) return false;
    this.setHovered(idx);
    this.confirm();
    return true;
  }

  confirm(): void {
    if (!this.openState) return;
    const slot = this.slots[this.hovered];
    this.openState = false;
    this.element.hidden = true;
    if (slot) this.onSelect?.(slot);
    this.onClose?.();
  }

  private setHovered(index: number): void {
    if (index < 0 || index >= this.slots.length) return;
    this.hovered = index;
    this.wedgeEls.forEach((el, i) => el.classList.toggle('hovered', i === index));
    this.labelEls.forEach((el, i) => el.classList.toggle('hovered', i === index));
    const slot = this.slots[index];
    this.centerTag.textContent = slot.kind === 'weapon' ? 'WEAPON' : slot.kind === 'item' ? 'ITEM' : 'UNARMED';
    this.centerTag.dataset.kind = slot.kind;
    this.centerTitle.textContent = slot.label;
    this.centerDetail.textContent = slot.detail;
  }

  private render(): void {
    this.svg.replaceChildren();
    this.labelsLayer.replaceChildren();
    this.wedgeEls = [];
    this.labelEls = [];

    const count = this.slots.length;
    if (!count) return;
    const wedgeAngle = (Math.PI * 2) / count;

    this.slots.forEach((slot, i) => {
      // Slot 0 centered at 12 o'clock (-PI/2), running clockwise.
      const mid = -Math.PI / 2 + i * wedgeAngle;
      const a0 = mid - wedgeAngle / 2;
      const a1 = mid + wedgeAngle / 2;

      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', wedgePath(CX, CY, INNER_R, OUTER_R, a0, a1));
      path.classList.add('weapon-wheel-wedge', `kind-${slot.kind}`);
      if (slot.active) path.classList.add('active');
      if (slot.kind === 'weapon' && slot.mag === 0 && slot.reserve === 0) path.classList.add('empty');
      this.svg.appendChild(path);
      this.wedgeEls.push(path);

      const [lx, ly] = polar(CX, CY, LABEL_R, mid);
      const label = document.createElement('div');
      label.className = `weapon-wheel-slot kind-${slot.kind}${slot.active ? ' active' : ''}`;
      label.style.left = `${(lx / SIZE) * 100}%`;
      label.style.top = `${(ly / SIZE) * 100}%`;

      const keyNum = i < 9 ? String(i + 1) : '';
      label.innerHTML = `
        ${keyNum ? `<span class="weapon-wheel-key">${keyNum}</span>` : ''}
        <span class="weapon-wheel-icon">${slot.icon}</span>
        <span class="weapon-wheel-name">${slot.shortLabel}</span>
        <span class="weapon-wheel-badge${slot.kind === 'weapon' && slot.mag === 0 ? ' low' : ''}">${slot.badge}</span>
      `;
      this.labelsLayer.appendChild(label);
      this.labelEls.push(label);
    });
  }
}
