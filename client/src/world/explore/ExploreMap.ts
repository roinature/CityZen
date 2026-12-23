import type { ExploreTown } from './ExploreWorld.js';
import { formatDistance, type Point } from './Gps.js';
import { MAP_COLORS, ROUTE_COLOR, drawPin, drawPlayerArrow } from './MapPaint.js';
import { POI_CATEGORIES, type Poi, type PoiCategory } from './PointsOfInterest.js';

/** What the full map shows, all in cells of the town on screen. */
export interface MapSource {
  /** Cells along one side of a tile. */
  size: number;
  /** Tiles from the town on screen to the edge of the region. */
  radius: number;
  /** The picture of the tile at this offset; null where the player can't go. */
  tileImage(dx: number, dz: number): HTMLCanvasElement | null;
  tileTown(dx: number, dz: number): ExploreTown | null;
  pois(): readonly Poi[];
  player(): { x: number; z: number; yaw: number } | null;
  /** The GPS route still to go, from the player on; null with none along roads. */
  route(): readonly Point[] | null;
  waypoint(): (Point & { name: string }) | null;
  metresPerCell(): number;
}

/** Most pixels per cell the map zooms in to. */
const MAX_ZOOM = 28;
/** Cells shown across the map's height when it opens. */
const OPEN_CELLS = 90;
/** How near (pixels) a click must fall to a place to pick it. */
const PICK_PX = 14;
const DRAG_PX = 5;
/** Places listed beside the map, nearest first. */
const LIST_MAX = 80;

/**
 * The full map of the region: every town, the places worth going to, and
 * the GPS route. A click sets the waypoint the GPS takes the player to.
 */
export class ExploreMap {
  private overlay: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private list: HTMLOListElement;
  private chips: HTMLDivElement;
  private routeEl: HTMLParagraphElement;
  private clearEl: HTMLButtonElement;
  private centre: Point = { x: 0, z: 0 };
  private zoom = 6;
  private hidden = new Set<PoiCategory>();
  private pointers = new Map<number, { x: number; y: number; moved: number }>();
  private hover: Poi | null = null;
  private listKey = '';

  /** The player picked somewhere to go. */
  onPick: ((at: Point, name: string) => void) | null = null;
  onClear: (() => void) | null = null;
  onClose: (() => void) | null = null;

  constructor(parent: HTMLElement, private source: MapSource) {
    this.overlay = document.createElement('div');
    this.overlay.className = 'explore-map-overlay';
    this.overlay.hidden = true;
    this.overlay.addEventListener('pointerdown', e => { if (e.target === this.overlay) this.close(); });

    const panel = document.createElement('section');
    panel.className = 'explore-map-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', 'Map');

    const header = document.createElement('header');
    header.className = 'explore-map-header';
    const heading = document.createElement('div');
    heading.className = 'explore-map-heading';
    const title = document.createElement('h2');
    title.textContent = 'Map';
    this.routeEl = document.createElement('p');
    this.routeEl.className = 'explore-map-route';
    heading.append(title, this.routeEl);
    const me = this.button('Centre on me', 'explore-map-me', () => this.centreOnPlayer());
    this.clearEl = this.button('Clear route', 'explore-map-clear', () => {
      this.onClear?.();
      this.refresh();
    });
    const close = this.button('✕', 'explore-map-close', () => this.close());
    close.title = 'Close the map (M)';
    close.setAttribute('aria-label', 'Close the map');
    header.append(heading, me, this.clearEl, close);

    const body = document.createElement('div');
    body.className = 'explore-map-body';
    const view = document.createElement('div');
    view.className = 'explore-map-view';
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'explore-map-canvas';
    const hint = document.createElement('p');
    hint.className = 'explore-map-hint';
    hint.textContent = 'Click a place or anywhere on the map to set a waypoint · drag to pan · scroll to zoom';
    view.append(this.canvas, hint);

    const side = document.createElement('aside');
    side.className = 'explore-map-side';
    this.chips = document.createElement('div');
    this.chips.className = 'explore-map-chips';
    for (const [category, info] of Object.entries(POI_CATEGORIES) as Array<[PoiCategory, typeof POI_CATEGORIES[PoiCategory]]>) {
      const chip = document.createElement('button');
      chip.className = 'explore-map-chip';
      chip.style.setProperty('--chip', info.color);
      chip.textContent = `${info.icon} ${info.label}`;
      chip.setAttribute('aria-pressed', 'true');
      chip.dataset.category = category;
      chip.addEventListener('click', () => {
        if (this.hidden.has(category)) this.hidden.delete(category);
        else this.hidden.add(category);
        chip.setAttribute('aria-pressed', String(!this.hidden.has(category)));
        this.listKey = '';
        this.refresh();
      });
      this.chips.append(chip);
    }
    this.list = document.createElement('ol');
    this.list.className = 'explore-map-list';
    side.append(this.chips, this.list);
    body.append(view, side);
    panel.append(header, body);
    this.overlay.append(panel);
    parent.append(this.overlay);
    this.listen();
  }

  private button(label: string, cls: string, click: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.className = `hud-button ${cls}`;
    b.textContent = label;
    b.addEventListener('click', () => {
      b.blur();
      click();
    });
    return b;
  }

  isOpen(): boolean {
    return !this.overlay.hidden;
  }

  open(): void {
    if (this.isOpen()) return;
    this.overlay.hidden = false;
    this.pointers.clear();
    this.hover = null;
    this.listKey = '';
    // Open on the player, near enough to read the streets, unless the waypoint is the more useful sight.
    this.zoom = Math.max(this.minZoom(), Math.min(MAX_ZOOM, (this.canvas.clientHeight || 600) / OPEN_CELLS));
    this.centreOnPlayer();
    this.refresh();
  }

  close(): void {
    if (!this.isOpen()) return;
    this.overlay.hidden = true;
    this.pointers.clear();
    this.onClose?.();
  }

  private centreOnPlayer(): void {
    const me = this.source.player();
    if (me) this.centre = { x: me.x, z: me.z };
  }

  /** Least zoom: the whole region fits. */
  private minZoom(): number {
    const across = this.source.size * (2 * this.source.radius + 1);
    const w = this.canvas.clientWidth || 800, h = this.canvas.clientHeight || 600;
    return Math.min(w, h) / across;
  }

  private toCells(px: number, py: number): Point {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    return { x: this.centre.x + (px - w / 2) / this.zoom, z: this.centre.z + (py - h / 2) / this.zoom };
  }

  private toScreen(x: number, z: number): [number, number] {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    return [w / 2 + (x - this.centre.x) * this.zoom, h / 2 + (z - this.centre.z) * this.zoom];
  }

  private zoomAt(factor: number, px: number, py: number): void {
    const before = this.toCells(px, py);
    this.zoom = Math.max(this.minZoom(), Math.min(MAX_ZOOM, this.zoom * factor));
    const after = this.toCells(px, py);
    this.centre.x += before.x - after.x;
    this.centre.z += before.z - after.z;
    this.keepInRegion();
  }

  /** Keeps the middle of the view over the region. */
  private keepInRegion(): void {
    const { size, radius } = this.source;
    const lo = -radius * size, hi = (radius + 1) * size;
    this.centre.x = Math.max(lo, Math.min(hi, this.centre.x));
    this.centre.z = Math.max(lo, Math.min(hi, this.centre.z));
  }

  private visiblePois(): Poi[] {
    return this.source.pois().filter(p => !this.hidden.has(p.category));
  }

  /** The place under a point of the canvas, if one is near enough. */
  private poiAt(px: number, py: number): Poi | null {
    let best: Poi | null = null, bestDistance = PICK_PX;
    for (const poi of this.visiblePois()) {
      const [sx, sy] = this.toScreen(poi.x, poi.z);
      const d = Math.hypot(sx - px, sy - py);
      if (d < bestDistance) {
        best = poi;
        bestDistance = d;
      }
    }
    return best;
  }

  private local(e: PointerEvent | WheelEvent): [number, number] {
    const rect = this.canvas.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  }

  private listen(): void {
    const canvas = this.canvas;
    canvas.addEventListener('pointerdown', e => {
      if (this.pointers.size >= 2) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, moved: 0 });
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', e => {
      const from = this.pointers.get(e.pointerId);
      if (!from) {
        const [px, py] = this.local(e);
        this.hover = this.poiAt(px, py);
        canvas.style.cursor = this.hover ? 'pointer' : 'crosshair';
        return;
      }
      const spread = this.spread();
      from.moved += Math.abs(e.clientX - from.x) + Math.abs(e.clientY - from.y);
      if (this.pointers.size === 1) {
        this.centre.x -= (e.clientX - from.x) / this.zoom;
        this.centre.z -= (e.clientY - from.y) / this.zoom;
        this.keepInRegion();
      }
      from.x = e.clientX;
      from.y = e.clientY;
      if (spread) {
        const [px, py] = this.local(e);
        this.zoomAt(this.spread() / spread, px, py);
      }
    });
    const release = (e: PointerEvent) => {
      const from = this.pointers.get(e.pointerId);
      const single = this.pointers.size === 1;
      this.pointers.delete(e.pointerId);
      if (from && single && e.type === 'pointerup' && e.button === 0 && from.moved < DRAG_PX) {
        const [px, py] = this.local(e);
        this.pick(px, py);
      }
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('pointerleave', () => { this.hover = null; });
    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      const delta = (e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY) * (e.ctrlKey ? 6 : 1);
      const [px, py] = this.local(e);
      this.zoomAt(Math.exp(-Math.max(-300, Math.min(300, delta)) * 0.002), px, py);
    }, { passive: false });
  }

  private spread(): number {
    if (this.pointers.size < 2) return 0;
    const [a, b] = [...this.pointers.values()];
    return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
  }

  /** A click on the map: a place there, or the spot itself, becomes the waypoint. */
  private pick(px: number, py: number): void {
    const poi = this.poiAt(px, py);
    if (poi) {
      this.choose(poi);
      return;
    }
    const at = this.toCells(px, py);
    const { size } = this.source;
    const dx = Math.floor(at.x / size), dz = Math.floor(at.z / size);
    if (!this.source.tileImage(dx, dz)) return;
    const town = this.source.tileTown(dx, dz);
    this.onPick?.(at, town ? `Pin in ${town.name}` : 'Dropped pin');
    this.refresh();
  }

  private choose(poi: Poi): void {
    this.onPick?.({ x: poi.x, z: poi.z }, poi.town ? `${poi.name} · ${poi.town}` : poi.name);
    this.refresh();
  }

  /** The waypoint line in the header, the clear button, and the list beside the map. */
  private refresh(): void {
    const waypoint = this.source.waypoint();
    const me = this.source.player();
    this.clearEl.disabled = !waypoint;
    this.routeEl.textContent = waypoint
      ? `Waypoint: ${waypoint.name}${me ? ` · ${formatDistance(Math.hypot(waypoint.x - me.x, waypoint.z - me.z), this.source.metresPerCell())} away` : ''}`
      : 'No waypoint set';
    this.fillList();
  }

  private fillList(): void {
    const me = this.source.player();
    const pois = this.visiblePois();
    // Rebuilt only when what it lists changes, or the player has moved a fair way.
    const key = `${pois.length}:${me ? `${Math.round(me.x / 4)},${Math.round(me.z / 4)}` : ''}:${[...this.hidden].join()}`;
    if (key === this.listKey) return;
    this.listKey = key;
    const distance = (p: Poi) => me ? Math.hypot(p.x - me.x, p.z - me.z) : 0;
    const sorted = pois.map(p => ({ p, d: distance(p) })).sort((a, b) => a.d - b.d).slice(0, LIST_MAX);
    const items = sorted.map(({ p, d }) => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.className = 'explore-map-item';
      const info = POI_CATEGORIES[p.category];
      const icon = document.createElement('span');
      icon.className = 'explore-map-item-icon';
      icon.style.background = info.color;
      icon.textContent = p.icon ?? info.icon;
      icon.setAttribute('aria-hidden', 'true');
      const text = document.createElement('span');
      text.className = 'explore-map-item-text';
      const name = document.createElement('strong');
      name.textContent = p.name;
      const where = document.createElement('small');
      where.textContent = `${p.town ?? 'Open country'} · ${formatDistance(d, this.source.metresPerCell())}`;
      text.append(name, where);
      b.append(icon, text);
      b.addEventListener('click', () => {
        this.centre = { x: p.x, z: p.z };
        this.choose(p);
      });
      li.append(b);
      return li;
    });
    if (!items.length) {
      const li = document.createElement('li');
      li.className = 'explore-map-empty';
      li.textContent = 'No places to show. Build some services, shops or parks!';
      items.push(li);
    }
    this.list.replaceChildren(...items);
  }

  /** Paints the map; called every frame while it is open. */
  draw(): void {
    if (!this.isOpen()) return;
    const canvas = this.canvas;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    this.zoom = Math.max(this.minZoom(), this.zoom);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = MAP_COLORS.outside;
    ctx.fillRect(0, 0, w, h);

    const { size, radius } = this.source;
    const s = this.zoom;
    ctx.imageSmoothingEnabled = false;
    const towns: Array<{ name: string; x: number; y: number }> = [];
    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const image = this.source.tileImage(dx, dz);
        if (!image) continue;
        const [x, y] = this.toScreen(dx * size, dz * size);
        if (x > w || y > h || x + size * s < 0 || y + size * s < 0) continue;
        ctx.drawImage(image, x, y, size * s, size * s);
        ctx.strokeStyle = '#ffffff30';
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, size * s - 1, size * s - 1);
        const town = this.source.tileTown(dx, dz);
        if (town) towns.push({ name: town.name, x: x + size * s / 2, y: y + size * s / 2 });
      }
    }

    // Town names, faint under everything else.
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${Math.max(14, Math.min(28, size * s / 10))}px system-ui, sans-serif`;
    for (const town of towns) {
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#0008';
      ctx.strokeText(town.name, town.x, town.y);
      ctx.fillStyle = '#ffffffcc';
      ctx.fillText(town.name, town.x, town.y);
    }

    const me = this.source.player();
    const waypoint = this.source.waypoint();
    const route = this.source.route();
    if (waypoint) {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const path = (from: Point | null, points: readonly Point[]) => {
        ctx.beginPath();
        if (from) ctx.moveTo(...this.toScreen(from.x, from.z));
        for (const p of points) ctx.lineTo(...this.toScreen(p.x, p.z));
      };
      if (route?.length) {
        path(me, route);
        ctx.setLineDash([]);
        ctx.strokeStyle = '#1b1b1b';
        ctx.lineWidth = 7;
        ctx.stroke();
        ctx.strokeStyle = ROUTE_COLOR;
        ctx.lineWidth = 4;
        ctx.stroke();
      } else if (me) {
        path(me, [waypoint]);
        ctx.setLineDash([8, 6]);
        ctx.strokeStyle = ROUTE_COLOR;
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // The places: icons up close, dots from afar.
    const iconSize = s >= 3 ? 10 : 0;
    ctx.font = '11px system-ui, sans-serif';
    for (const poi of this.visiblePois()) {
      const [x, y] = this.toScreen(poi.x, poi.z);
      if (x < -20 || y < -20 || x > w + 20 || y > h + 20) continue;
      const info = POI_CATEGORIES[poi.category];
      ctx.beginPath();
      ctx.arc(x, y, iconSize || 3.5, 0, Math.PI * 2);
      ctx.fillStyle = info.color;
      ctx.fill();
      ctx.lineWidth = iconSize ? 2 : 1;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      if (iconSize) {
        ctx.fillStyle = '#ffffff';
        ctx.fillText(poi.icon ?? info.icon, x, y + 0.5);
      }
    }

    if (this.hover && !this.hidden.has(this.hover.category)) this.label(ctx, this.hover, w);
    if (waypoint) {
      const [x, y] = this.toScreen(waypoint.x, waypoint.z);
      drawPin(ctx, x, y, 18);
    }
    if (me) {
      const [x, y] = this.toScreen(me.x, me.z);
      // A traveller heading `yaw` moves (cos, -sin): clockwise from up on the canvas, that is π/2 - yaw.
      drawPlayerArrow(ctx, x, y, Math.PI / 2 - me.yaw, 1.4);
    }

    // North is always up here.
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillStyle = '#192720';
    ctx.beginPath();
    ctx.arc(w - 26, 26, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ff8a80';
    ctx.fillText('N', w - 26, 26.5);
    this.refreshHeader();
  }

  /** Keeps the distance in the header current as the player moves, without rebuilding the list every frame. */
  private headerTick = 0;
  private refreshHeader(): void {
    if (++this.headerTick % 15) return;
    this.refresh();
  }

  /** A place's name beside it, for the one under the pointer. */
  private label(ctx: CanvasRenderingContext2D, poi: Poi, w: number): void {
    const [x, y] = this.toScreen(poi.x, poi.z);
    const text = poi.town ? `${poi.name} · ${poi.town}` : poi.name;
    ctx.font = '600 12px system-ui, sans-serif';
    const width = ctx.measureText(text).width + 14;
    const left = Math.min(w - width - 4, Math.max(4, x - width / 2));
    const top = y - 36;
    ctx.fillStyle = '#192720ee';
    ctx.beginPath();
    ctx.roundRect(left, top, width, 22, 6);
    ctx.fill();
    ctx.fillStyle = '#f1f3e9';
    ctx.textAlign = 'left';
    ctx.fillText(text, left + 7, top + 11.5);
    ctx.textAlign = 'center';
  }
}
