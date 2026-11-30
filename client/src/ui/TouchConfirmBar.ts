/** ✓ / ✗ (and ⟳ when the piece can turn) for a touch placement waiting on the map. */
export class TouchConfirmBar {
  private el: HTMLDivElement;
  private rotateBtn: HTMLButtonElement;

  constructor(
    parent: HTMLElement,
    handlers: { onConfirm: () => void; onCancel: () => void; onRotate: () => void },
  ) {
    this.el = document.createElement('div');
    this.el.className = 'touch-confirm-bar';
    this.el.setAttribute('role', 'group');
    this.el.setAttribute('aria-label', 'Confirm placement');
    this.el.hidden = true;
    this.el.innerHTML = `
      <button type="button" class="touch-confirm-btn cancel" aria-label="Cancel">✕</button>
      <button type="button" class="touch-confirm-btn rotate" aria-label="Rotate">⟳</button>
      <button type="button" class="touch-confirm-btn confirm" aria-label="Build here">✓</button>
    `;
    const [cancel, rotate, confirm] = this.el.querySelectorAll('button');
    this.rotateBtn = rotate;
    cancel.addEventListener('click', handlers.onCancel);
    rotate.addEventListener('click', handlers.onRotate);
    confirm.addEventListener('click', handlers.onConfirm);
    parent.appendChild(this.el);
  }

  show(rotatable: boolean): void {
    this.rotateBtn.hidden = !rotatable;
    this.el.hidden = false;
  }

  hide(): void {
    this.el.hidden = true;
  }
}
