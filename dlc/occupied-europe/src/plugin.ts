/** The DLC's entry: puts the campaign's button over the game while the pack is mounted. */
import type { DLCPluginContext } from '../../../client/src/cart/dlcManager.js';

let button: HTMLButtonElement | null = null;
let closeMission: (() => void) | null = null;

export function activate(ctx: DLCPluginContext): void {
  const { dlc } = ctx;
  const asset = (file: string) => dlc.fileUrls?.[file] ?? `${dlc.base.replace(/\/?$/, '/')}${file}`;
  button = document.createElement('button');
  button.id = 'occupied-europe-open';
  button.textContent = 'Campaign: Resistance';
  button.style.cssText = 'position:fixed;left:50%;bottom:10px;transform:translateX(-50%);z-index:90;padding:10px 18px;border:1px solid #e8b04f;'
    + 'border-radius:8px;background:#1a222bee;color:#ece4d3;font:600 14px system-ui,sans-serif;cursor:pointer';
  button.onclick = async () => {
    if (!button) return;
    button.hidden = true;
    button.blur();
    const back = () => { closeMission = null; if (button) button.hidden = false; };
    try {
      const { openMission } = await import('./main.js');
      closeMission = await openMission(asset, back);
    } catch (error) {
      console.warn('The Resistance campaign could not start:', error);
      ctx.notify('The Resistance campaign could not start.');
      back();
    }
  };
  document.body.append(button);
}

export function deactivate(): void {
  closeMission?.();
  button?.remove();
  button = null;
}
