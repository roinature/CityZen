import { formatMoney } from '@cityzen/shared';

export interface WorksNews {
  /** The town's id: more work there before its news has run is added to it. */
  key: string;
  place: string;
  cost: number;
}

/** How fast the news runs, in pixels a second. */
const SPEED = 70;
/** How long news stands still for players who asked for less motion. */
const STILL_MS = 4000;

/** Adds news to what is still waiting, one item per town. */
export function queueNews(waiting: readonly WorksNews[], news: WorksNews): WorksNews[] {
  const earlier = waiting.find(item => item.key === news.key);
  if (!earlier) return [...waiting, news];
  return waiting.map(item => item === earlier ? { ...news, cost: earlier.cost + news.cost } : item);
}

/** A slim news strip along the bottom of the screen, for routine work that needs no answer. Gone when there is no news. */
export class NewsTicker {
  private readonly root = document.createElement('div');
  private readonly track = document.createElement('div');
  private waiting: WorksNews[] = [];
  private running: Animation | null = null;

  constructor(parent: HTMLElement) {
    this.root.className = 'news-ticker';
    this.root.setAttribute('role', 'log');
    this.root.setAttribute('aria-label', 'City works');
    this.track.className = 'news-ticker-track';
    this.root.append(this.track);
    parent.append(this.root);
  }

  add(news: WorksNews): void {
    this.waiting = queueNews(this.waiting, news);
    if (!this.running) this.next();
  }

  /** Drops all news, such as when the player leaves the map it was about. */
  clear(): void {
    this.waiting = [];
    this.running?.cancel();
    this.running = null;
    this.root.classList.remove('visible');
  }

  private next(): void {
    const news = this.waiting.shift();
    if (!news) {
      this.running = null;
      this.root.classList.remove('visible');
      return;
    }
    const item = document.createElement('span');
    item.className = 'news-ticker-item';
    const place = document.createElement('strong');
    place.textContent = news.place;
    const cost = document.createElement('em');
    cost.textContent = formatMoney(news.cost);
    item.append(place, ' maintenance under way ', cost);
    this.track.replaceChildren(item);
    this.root.classList.add('visible');

    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const from = this.track.clientWidth;
    const to = -item.offsetWidth;
    const run = still
      ? item.animate([{ opacity: 1 }, { opacity: 1 }], { duration: STILL_MS })
      : item.animate(
        [{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }],
        { duration: (from - to) / SPEED * 1000, fill: 'forwards' },
      );
    this.running = run;
    run.onfinish = () => { if (this.running === run) this.next(); };
  }
}
