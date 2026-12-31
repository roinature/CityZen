import { clamp } from '@cityzen/shared';
import type { CameraController } from '../scene/CameraController.js';

const ARC_SWEEP_DEG = 270;
const ARC_START_DEG = -135;
const ARC_SWEEP_RAD = (ARC_SWEEP_DEG * Math.PI) / 180;
const KNURL_COUNT = 36;

function buildKnurlTicks(): string {
  const lines: string[] = [];
  for (let i = 0; i < KNURL_COUNT; i++) {
    const angle = (i / KNURL_COUNT) * Math.PI * 2;
    const major = i % 3 === 0;
    const rOuter = 46.2;
    const rInner = major ? 42.2 : 43.6;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const x1 = (50 + cos * rInner).toFixed(2);
    const y1 = (50 + sin * rInner).toFixed(2);
    const x2 = (50 + cos * rOuter).toFixed(2);
    const y2 = (50 + sin * rOuter).toFixed(2);
    lines.push(`<line class="zoom-wheel-tick${major ? ' major' : ''}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" />`);
  }
  return lines.join('');
}

export class ZoomControl {
  private wheel: HTMLDivElement;
  private fillArc: SVGCircleElement;
  private rotor: SVGGElement;
  private pointerGroup: SVGGElement;
  private valueEl: HTMLSpanElement;
  private lastRendered = -1;
  private dragging = false;
  private dragPercent = 0;

  constructor(parent: HTMLElement, private camera: CameraController) {
    const controls = document.createElement('div');
    controls.className = 'zoom-control';
    controls.setAttribute('role', 'group');
    controls.setAttribute('aria-label', 'Map camera');
    controls.innerHTML = `
      <button type="button" class="hud-button rotate-map" aria-label="Rotate map left">↶</button>
      <div class="zoom-wheel" role="slider" tabindex="0" aria-label="Zoom" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
        <svg class="zoom-wheel-svg" viewBox="0 0 100 100" aria-hidden="true">
          <defs>
            <radialGradient id="zoom-wheel-face" cx="50%" cy="32%" r="68%">
              <stop offset="0%" stop-color="#2b4236" />
              <stop offset="100%" stop-color="#131f19" />
            </radialGradient>
          </defs>
          <circle class="zoom-wheel-bezel" cx="50" cy="50" r="47.5" />
          <g class="zoom-wheel-rotor">${buildKnurlTicks()}</g>
          <circle class="zoom-wheel-face" cx="50" cy="50" r="33" fill="url(#zoom-wheel-face)" />
          <circle class="zoom-wheel-track" cx="50" cy="50" r="38" pathLength="360" stroke-dasharray="${ARC_SWEEP_DEG} ${360 - ARC_SWEEP_DEG}" transform="rotate(135 50 50)" />
          <circle class="zoom-wheel-fill" cx="50" cy="50" r="38" pathLength="360" stroke-dasharray="0 360" transform="rotate(135 50 50)" />
          <g class="zoom-wheel-pointer">
            <circle class="zoom-wheel-pip" cx="50" cy="12" r="3.4" />
          </g>
        </svg>
        <div class="zoom-wheel-readout" aria-hidden="true">
          <span class="zoom-wheel-value">0%</span>
          <span class="zoom-wheel-label">ZOOM</span>
        </div>
        <div class="zoom-wheel-actions">
          <button type="button" class="zoom-step-btn" data-step="-10" aria-label="Zoom out">−</button>
          <button type="button" class="zoom-step-btn" data-step="10" aria-label="Zoom in">+</button>
        </div>
      </div>
      <button type="button" class="hud-button rotate-map" aria-label="Rotate map right">↷</button>
    `;

    this.wheel = controls.querySelector('.zoom-wheel')!;
    this.fillArc = controls.querySelector('.zoom-wheel-fill')!;
    this.rotor = controls.querySelector('.zoom-wheel-rotor')!;
    this.pointerGroup = controls.querySelector('.zoom-wheel-pointer')!;
    this.valueEl = controls.querySelector('.zoom-wheel-value')!;

    const [rotateLeft, rotateRight] = controls.querySelectorAll<HTMLButtonElement>('.rotate-map');
    rotateLeft.addEventListener('click', () => this.camera.rotate(-1));
    rotateRight.addEventListener('click', () => this.camera.rotate(1));

    for (const btn of controls.querySelectorAll<HTMLButtonElement>('.zoom-step-btn')) {
      const amount = Number(btn.dataset.step);
      btn.addEventListener('pointerdown', (e) => e.stopPropagation());
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.step(amount);
      });
    }

    this.bindWheelDrag();
    this.bindWheelScrollAndKeys();

    parent.appendChild(controls);
    this.update();
  }

  private bindWheelDrag(): void {
    let lastAngle = 0;
    let lastX = 0;
    let lastY = 0;
    let cx = 0;
    let cy = 0;

    this.wheel.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      const rect = this.wheel.getBoundingClientRect();
      cx = rect.left + rect.width / 2;
      cy = rect.top + rect.height / 2;
      lastX = e.clientX;
      lastY = e.clientY;
      lastAngle = Math.atan2(e.clientY - cy, e.clientX - cx);
      this.dragPercent = this.camera.getZoomPercent();
      this.dragging = true;
      this.wheel.classList.add('dragging');
      this.wheel.setPointerCapture(e.pointerId);
    });

    this.wheel.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      const dist = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);
      let deltaPercent: number;

      if (dist >= 14) {
        let dAngle = angle - lastAngle;
        if (dAngle > Math.PI) dAngle -= Math.PI * 2;
        if (dAngle < -Math.PI) dAngle += Math.PI * 2;
        deltaPercent = (dAngle / ARC_SWEEP_RAD) * 100;
      } else {
        deltaPercent = ((lastY - e.clientY) + (e.clientX - lastX)) * 0.65;
      }

      lastAngle = angle;
      lastX = e.clientX;
      lastY = e.clientY;

      this.dragPercent = clamp(this.dragPercent + deltaPercent, 0, 100);
      this.camera.setZoomPercent(this.dragPercent);
      this.render(this.dragPercent);
    });

    const endDrag = (e: PointerEvent) => {
      if (!this.dragging) return;
      this.dragging = false;
      this.wheel.classList.remove('dragging');
      if (this.wheel.hasPointerCapture(e.pointerId)) {
        this.wheel.releasePointerCapture(e.pointerId);
      }
      this.update();
    };
    this.wheel.addEventListener('pointerup', endDrag);
    this.wheel.addEventListener('pointercancel', endDrag);
  }

  private bindWheelScrollAndKeys(): void {
    this.wheel.addEventListener('wheel', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.camera.zoomByWheel(e.deltaY);
      this.update();
    }, { passive: false });

    this.wheel.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight' || e.key === '+' || e.key === '=') {
        e.preventDefault();
        this.step(6);
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === '-' || e.key === '_') {
        e.preventDefault();
        this.step(-6);
      } else if (e.key === 'PageUp') {
        e.preventDefault();
        this.step(15);
      } else if (e.key === 'PageDown') {
        e.preventDefault();
        this.step(-15);
      } else if (e.key === 'Home') {
        e.preventDefault();
        this.camera.setZoomPercent(0);
        this.update();
      } else if (e.key === 'End') {
        e.preventDefault();
        this.camera.setZoomPercent(100);
        this.update();
      }
    });
  }

  private step(amount: number): void {
    this.camera.setZoomPercent(this.camera.getZoomPercent() + amount);
    this.update();
  }

  private render(percent: number): void {
    const clamped = clamp(percent, 0, 100);
    const key = Math.round(clamped * 4);
    if (key === this.lastRendered) return;
    this.lastRendered = key;

    const arcLen = (clamped / 100) * ARC_SWEEP_DEG;
    const angle = ARC_START_DEG + arcLen;
    const rounded = Math.round(clamped);

    this.fillArc.setAttribute('stroke-dasharray', `${arcLen.toFixed(2)} 360`);
    this.rotor.setAttribute('transform', `rotate(${angle.toFixed(2)} 50 50)`);
    this.pointerGroup.setAttribute('transform', `rotate(${angle.toFixed(2)} 50 50)`);
    this.valueEl.textContent = `${rounded}%`;
    this.wheel.setAttribute('aria-valuenow', String(rounded));
  }

  update(): void {
    if (this.dragging) return;
    this.render(this.camera.getZoomPercent());
  }
}
