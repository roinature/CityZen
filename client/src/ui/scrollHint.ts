/** Less than this left to scroll is a rounding error, not another button. */
const SLACK = 4;
/** How much of the strip one tap on an arrow moves by, so that the last button seen stays in view. */
const PAGE = 0.7;

/** Whether there is more of a strip before and after the part in view. */
export function scrollRoom(position: number, view: number, full: number): { before: boolean; after: boolean } {
  return { before: position > SLACK, after: full - view - position > SLACK };
}

const scrolls = (overflow: string): boolean => overflow === 'auto' || overflow === 'scroll';

/**
 * Shows an arrow over each end of a toolbar that has more to scroll to, and takes it away once
 * that end is reached. A tap on the arrow moves along. Works for strips and for standing rails,
 * also when one turns into the other. The toolbar's parent has to be positioned.
 */
export function attachScrollHint(list: HTMLElement | null): void {
  const host = list?.parentElement;
  if (!list || !host) return;

  const arrow = (direction: 1 | -1): HTMLButtonElement => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'scroll-hint';
    // The toolbar's own buttons are all in reach of the keyboard and of a screen reader.
    button.tabIndex = -1;
    button.setAttribute('aria-hidden', 'true');
    button.hidden = true;
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>';
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
      list.scrollBy({
        left: direction * list.clientWidth * PAGE,
        top: direction * list.clientHeight * PAGE,
        behavior,
      });
    });
    host.appendChild(button);
    return button;
  };
  const before = arrow(-1);
  const after = arrow(1);

  const refresh = (): void => {
    const style = getComputedStyle(list);
    const across = scrolls(style.overflowX) && list.scrollWidth - list.clientWidth > SLACK;
    const down = !across && scrolls(style.overflowY);
    const room = across
      ? scrollRoom(list.scrollLeft, list.clientWidth, list.scrollWidth)
      : scrollRoom(list.scrollTop, list.clientHeight, list.scrollHeight);
    const shown = list.offsetWidth > 0 && (across || down);
    // A rail's list reaches past its rail, to give swollen icons room.
    const width = list.offsetWidth + Math.min(0, parseFloat(style.marginRight) || 0);
    for (const [button, side] of [[before, 'before'], [after, 'after']] as const) {
      button.hidden = !(shown && room[side]);
      if (button.hidden) continue;
      button.dataset.side = `${across ? 'x' : 'y'}-${side}`;
      button.style.left = `${list.offsetLeft}px`;
      button.style.top = `${list.offsetTop}px`;
      button.style.setProperty('--strip-width', `${width}px`);
      button.style.setProperty('--strip-height', `${list.offsetHeight}px`);
      button.style.setProperty('--strip-radius', style.borderRadius);
    }
  };

  let frame = 0;
  const schedule = (): void => {
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      refresh();
    });
  };
  list.addEventListener('scroll', schedule, { passive: true });
  const sizes = new ResizeObserver(schedule);
  sizes.observe(list);
  sizes.observe(host);
  // New buttons change what there is to scroll to, not the size of the strip.
  new MutationObserver(schedule).observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
}
