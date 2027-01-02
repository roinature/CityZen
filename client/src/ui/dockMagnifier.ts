/** How large the icon right under the pointer gets. */
export const MAX_SCALE = 1.5;
/** How far from the pointer icons still swell, in pixels. */
const REACH = 110;
/** The least room kept between swollen neighbours, in pixels; none where the ends are fixed. */
const MIN_GAP = 2;

export interface DockItem {
  /** Resting centre and height along the rail, in pixels. */
  center: number;
  size: number;
  /** Separators and meters are pushed aside, but never swell. */
  grows: boolean;
}

export interface DockPlacement {
  scale: number;
  shift: number;
}

/**
 * Sizes and places the items of a rail around the pointer. Items only move as far as their
 * neighbours need, and glide without a jump as the pointer passes from one to the next.
 * With `bounds`, everything stays inside them; otherwise the ends may move outwards.
 */
export function magnifyDock(
  items: readonly DockItem[],
  pointer: number,
  strength: number,
  bounds?: { start: number; end: number },
): DockPlacement[] {
  const n = items.length;
  if (!n) return [];
  const scales = items.map(({ center, grows }) => {
    const distance = Math.abs(center - pointer);
    if (!grows || distance >= REACH) return 1;
    return 1 + (MAX_SCALE - 1) * strength * Math.cos((Math.PI * distance) / (2 * REACH)) ** 2;
  });
  const minGap = bounds ? 0 : MIN_GAP;
  const half = items.map((item, i) => (item.size * scales[i]) / 2);
  const pos = items.map(item => item.center);
  /** The closest the centres of items i and i + 1 may be; never more than at rest when neither swells. */
  const spacing = (i: number): number => {
    const restGap = items[i + 1].center - items[i].center - (items[i].size + items[i + 1].size) / 2;
    return half[i] + half[i + 1] + Math.min(minGap, restGap);
  };

  // The two items around the pointer share the push between them by how near each one is.
  let before = 0;
  while (before < n - 1 && items[before + 1].center <= pointer) before++;
  if (before < n - 1 && pointer > items[before].center) {
    const rest = items[before + 1].center - items[before].center;
    const push = Math.max(0, spacing(before) - rest);
    const t = (pointer - items[before].center) / rest;
    pos[before] -= push * t;
    pos[before + 1] += push * (1 - t);
  }

  const pushUp = (from: number): void => {
    for (let i = from; i > 0; i--) pos[i - 1] = Math.min(pos[i - 1], pos[i] - spacing(i - 1));
  };
  const pushDown = (from: number): void => {
    for (let i = from; i < n - 1; i++) pos[i + 1] = Math.max(pos[i + 1], pos[i] + spacing(i));
  };
  pushUp(before);
  pushDown(before);
  if (bounds) {
    pos[0] = Math.max(pos[0], bounds.start + half[0]);
    pushDown(0);
    pos[n - 1] = Math.min(pos[n - 1], bounds.end - half[n - 1]);
    pushUp(n - 1);
  }
  return items.map((item, i) => ({ scale: scales[i], shift: pos[i] - item.center }));
}

/** Whether a dock lies along the bottom of a phone, its rails running across, instead of standing at the side. */
export const isStrip = (dock: Element): boolean => getComputedStyle(dock).flexDirection.startsWith('column');

/** Wrappers inside a rail whose children are items of the rail themselves. */
const GROUPS = '.build-controls, .build-categories';
const BUTTON = '.tool-round-btn';

function railBlocks(list: HTMLElement): HTMLElement[] {
  return ([...list.children] as HTMLElement[])
    .flatMap(el => (el.matches(GROUPS) ? ([...el.children] as HTMLElement[]) : [el]))
    .filter(el => el.offsetHeight > 0);
}

/**
 * Swells the icons of a vertical rail under a mouse or pen, like the macOS Dock.
 * `list` holds the items: the rail itself, or the scrolling box inside it.
 */
export function attachDockMagnifier(rail: HTMLElement, list: HTMLElement, onFrame: () => void): void {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let clientY = 0, shownY = 0;
  let target = 0, strength = 0;
  let frame = 0, last = 0;
  let touched: HTMLElement[] = [];

  const clear = (): void => {
    for (const el of touched) {
      el.style.removeProperty('translate');
      el.style.removeProperty('scale');
    }
    touched = [];
    rail.style.removeProperty('--grow-top');
    rail.style.removeProperty('--grow-bottom');
  };

  const draw = (): void => {
    // Read everything first, so that a frame lays the page out only once.
    const blocks = railBlocks(list);
    if (!blocks.length) {
      clear();
      return;
    }
    const origin = blocks[0].offsetTop;
    const buttons = blocks.map(el => (el.matches(BUTTON) ? el : el.querySelector<HTMLElement>(`:scope > ${BUTTON}`)));
    const items = blocks.map((el, i): DockItem => ({
      center: el.offsetTop - origin + el.offsetHeight / 2,
      size: el.offsetHeight,
      grows: buttons[i] !== null,
    }));
    const end = items[items.length - 1].center + items[items.length - 1].size / 2;
    const scrolls = list !== rail && origin * 2 + end > list.clientHeight + 1;
    const pointer = shownY - list.getBoundingClientRect().top - list.clientTop + list.scrollTop - origin;

    const placed = magnifyDock(items, pointer, strength, scrolls ? { start: -2, end: end + 2 } : undefined);

    clear();
    blocks.forEach((el, i) => {
      const { scale, shift } = placed[i];
      if (Math.abs(shift) > 0.01) {
        el.style.setProperty('translate', `0 ${shift.toFixed(2)}px`);
        touched.push(el);
      }
      const btn = buttons[i];
      if (btn && scale > 1.001) {
        btn.style.setProperty('scale', scale.toFixed(4));
        touched.push(btn);
      }
    });
    list.classList.toggle('is-fitting', list !== rail && !scrolls);
    if (!scrolls) {
      // The rail grows with its icons; margins cancel the padding, so nothing else moves.
      const lastIndex = items.length - 1;
      const top = (items[0].size * (placed[0].scale - 1)) / 2 - placed[0].shift;
      const bottom = (items[lastIndex].size * (placed[lastIndex].scale - 1)) / 2 + placed[lastIndex].shift;
      rail.style.setProperty('--grow-top', `${Math.max(0, top).toFixed(2)}px`);
      rail.style.setProperty('--grow-bottom', `${Math.max(0, bottom).toFixed(2)}px`);
    }
  };

  const tick = (now: number): void => {
    frame = 0;
    const dt = Math.min(50, now - last);
    last = now;
    strength += (target - strength) * (1 - Math.exp(-dt / 55));
    shownY += (clientY - shownY) * (1 - Math.exp(-dt / 30));
    const settled = Math.abs(target - strength) < 0.004 && Math.abs(clientY - shownY) < 0.1;
    if (settled) {
      strength = target;
      shownY = clientY;
    }
    if (strength === 0) clear();
    else draw();
    onFrame();
    if (!settled) frame = requestAnimationFrame(tick);
  };

  const wake = (): void => {
    if (frame) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };

  rail.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch' || reducedMotion.matches || (rail.parentElement && isStrip(rail.parentElement))) return;
    clientY = event.clientY;
    if (strength === 0) shownY = clientY;
    target = 1;
    wake();
  });
  const release = (): void => {
    if (target === 0) return;
    target = 0;
    wake();
  };
  rail.addEventListener('pointerleave', release);
  rail.addEventListener('pointercancel', release);

  if (list === rail) return;
  list.addEventListener('scroll', () => { if (target) wake(); }, { passive: true });
  // The list lets the pointer through between its icons, so the rail passes the wheel on.
  rail.addEventListener('wheel', (event) => {
    if (event.target === rail) list.scrollTop += event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
  }, { passive: true });
}
