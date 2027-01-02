/**
 * The optional real-world map view of the World Map, drawn with MapLibre GL JS.
 * Loaded only through realMapGate.loadRealMapModule() (dynamic import), so neither this file,
 * MapLibre nor its CSS is fetched while "Real-world maps" is off.
 */
import { Map as MLMap, Popup, NavigationControl, AttributionControl, setWorkerUrl, type GeoJSONSource, type MapMouseEvent } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import './realmap.css';
// MapLibre 6 loads its worker from a separate file next to its own module, which a bundle moves.
// Letting Vite emit the worker as an asset keeps it working on GitHub Pages and in the desktop build.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { CityState } from '@cityzen/shared';
import { createRealCityImportPlugin } from './realCityImport.js';
import { rotatedBoundsRing } from './osmToCity.js';
import {
  NOMINATIM_MIN_INTERVAL_MS,
  REAL_MAP_STYLE_URL,
  SEARCH_DEBOUNCE_MS,
  comingSoonImportPlugin,
  nominatimUrl,
  parseNominatimResults,
  type CityFeatureCollection,
  type GeoBounds,
  type PlaceSearchResult,
  type RealMapCity,
  type RealMapHost,
  type RealMapPlugin,
} from './realMapModel.js';

export interface RealWorldMapData {
  features: CityFeatureCollection;
  unplaced: RealMapCity[];
  placed: RealMapCity[];
}

export interface RealWorldMapCallbacks {
  /** Same as clicking a claimed site on the usual World Map: enter that town. */
  onEnterCity(cityId: string): void;
  /** Anchor one of the player's towns at a lat/lon (null clears it). */
  onPlaceCity(cityId: string, geo: { lat: number; lon: number } | null): { success: boolean; error?: string };
  /** Leave the real map and show the usual World Map. */
  onBack(): void;
  /** The map broke after loading (tiles blocked, WebGL lost): fall back to the usual World Map. */
  onFailure(message: string): void;
  /** Optional Step 2 callback: save and open a town imported from OpenStreetMap. */
  onImportCity?(city: CityState): Promise<{ success: boolean; error?: string }>;
  /** Current player id, used as ownerId on imported towns. */
  ownerId?: string;
}

export interface RealWorldMapOptions {
  styleUrl?: string;
  plugins?: RealMapPlugin[];
}

const SOURCE = 'cityzen-cities';
const FRAME_SOURCE = 'cityzen-import-frame';
const LOAD_TIMEOUT_MS = 15000;

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export class RealWorldMapView {
  readonly element = document.createElement('div');
  private mapHost: HTMLElement;
  private side: HTMLElement;
  private notice: HTMLElement;
  private searchForm: HTMLFormElement;
  private searchInput: HTMLInputElement;
  private results: HTMLElement;
  private lists: HTMLElement;
  private pluginHost: HTMLElement;
  private map?: MLMap;
  private dataKey = '';
  private data: RealWorldMapData = { features: { type: 'FeatureCollection', features: [] }, unplaced: [], placed: [] };
  /** Town chosen in the side list, waiting for a click on the map. */
  private placingId?: string;
  private selectedId?: string;
  private popup?: Popup;
  private debounceTimer?: ReturnType<typeof setTimeout>;
  private lastSearchAt = 0;
  private searchSeq = 0;
  private loaded = false;
  private loadTimer?: ReturnType<typeof setTimeout>;
  private cleanups: Array<() => void> = [];
  private fitted = false;
  private suggestedPlaceName = '';
  private pendingFrame: { bounds: GeoBounds | null; valid: boolean; rotationDeg?: number } | null = null;

  constructor(private callbacks: RealWorldMapCallbacks, private options: RealWorldMapOptions = {}) {
    this.element.className = 'realmap-view';
    this.element.innerHTML = `
      <div class="realmap-layout">
        <div class="realmap-canvas"></div>
        <aside class="realmap-side">
          <form class="realmap-search" role="search">
            <input type="search" class="realmap-search-input" placeholder="Find a real place…" aria-label="Find a real place" autocomplete="off" />
            <button type="submit" class="realmap-btn">Search</button>
          </form>
          <div class="realmap-results" hidden></div>
          <p class="realmap-notice" role="status" hidden></p>
          <div class="realmap-lists"></div>
          <div class="realmap-plugins"></div>
          <p class="realmap-credit">Places: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors (Nominatim)</p>
        </aside>
      </div>`;
    this.mapHost = this.element.querySelector('.realmap-canvas')!;
    this.side = this.element.querySelector('.realmap-side')!;
    this.notice = this.element.querySelector('.realmap-notice')!;
    this.searchForm = this.element.querySelector('.realmap-search')!;
    this.searchInput = this.element.querySelector('.realmap-search-input')!;
    this.results = this.element.querySelector('.realmap-results')!;
    this.lists = this.element.querySelector('.realmap-lists')!;
    this.pluginHost = this.element.querySelector('.realmap-plugins')!;

    this.searchForm.onsubmit = event => {
      event.preventDefault();
      this.cancelDebounce();
      void this.search(this.searchInput.value);
    };
    // Debounced search while typing; never more than one Nominatim request per second.
    this.searchInput.oninput = () => {
      this.cancelDebounce();
      const q = this.searchInput.value.trim();
      if (q.length < 3) { this.results.hidden = true; return; }
      this.debounceTimer = setTimeout(() => void this.search(q), SEARCH_DEBOUNCE_MS);
    };
  }

  /** Creates the MapLibre map. Throws if WebGL is unavailable. */
  mount(parent: HTMLElement) {
    parent.append(this.element);
    setWorkerUrl(workerUrl);
    const map = new MLMap({
      container: this.mapHost,
      style: this.options.styleUrl ?? REAL_MAP_STYLE_URL,
      center: [20, 25],
      zoom: 1.3,
      attributionControl: false,
    });
    this.map = map;
    map.addControl(new NavigationControl({ visualizePitch: false }), 'top-right');
    map.addControl(new AttributionControl({ compact: false }), 'bottom-right');
    map.on('load', () => {
      this.loaded = true;
      clearTimeout(this.loadTimer);
      try { map.setProjection({ type: 'globe' }); } catch { /* mercator is fine */ }
      this.installCityLayers();
      this.syncData();
    });
    map.on('error', event => {
      const message = String((event as { error?: { message?: string } }).error?.message ?? '');
      if (message) console.warn('Real-world map tile error', message, (event as { error?: { stack?: string } }).error?.stack ?? '');
      // Only abort on network/HTTP/style load failures before the map loads; transient worker
      // race messages during initial style setup resolve on their own (or hit loadTimer if fatal).
      const isNetworkOrStyleFail = !this.loaded && /failed to fetch|network|status|404|403|500|502|503|cors|style/i.test(message);
      if (isNetworkOrStyleFail) {
        this.fail('Real-world map unavailable (tiles failed to load). Showing the usual World Map.');
      }
    });
    map.on('click', event => this.onMapClick(event));
    this.loadTimer = setTimeout(() => {
      if (!this.loaded) this.fail('Real-world map unavailable (timed out loading tiles). Showing the usual World Map.');
    }, LOAD_TIMEOUT_MS);

    const host: RealMapHost = {
      getSelectedBounds: () => this.getSelectedBounds(),
      flyTo: (lat, lon, zoom) => map.flyTo({ center: [lon, lat], zoom: zoom ?? Math.max(map.getZoom(), 10) }),
      onViewportChange: listener => {
        map.on('move', listener);
        map.on('zoom', listener);
        map.on('load', listener);
        return () => {
          map.off('move', listener);
          map.off('zoom', listener);
          map.off('load', listener);
        };
      },
      setImportFrame: (bounds, valid, rotationDeg) => this.setImportFrame(bounds, valid, rotationDeg),
      getSuggestedPlaceName: () => this.suggestedPlaceName,
    };
    const defaultPlugins = this.callbacks.onImportCity
      ? [createRealCityImportPlugin({ ownerId: this.callbacks.ownerId ?? 'local', onImportCity: this.callbacks.onImportCity })]
      : [comingSoonImportPlugin];
    for (const plugin of this.options.plugins ?? defaultPlugins) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'realmap-btn realmap-plugin-btn';
      button.textContent = plugin.label;
      button.disabled = !plugin.enabled;
      button.dataset.plugin = plugin.id;
      if (plugin.enabled && plugin.onImportArea) {
        button.onclick = () => {
          const bounds = host.getSelectedBounds();
          if (bounds) void plugin.onImportArea!(bounds);
        };
      }
      this.pluginHost.append(button);
      const cleanup = plugin.mount?.(this.pluginHost, host);
      if (cleanup) this.cleanups.push(cleanup);
    }
  }

  private fail(message: string) {
    if (!this.map) return;
    clearTimeout(this.loadTimer);
    this.callbacks.onFailure(message);
  }

  private installCityLayers() {
    const map = this.map!;
    if (map.getSource(SOURCE)) return;
    map.addSource(SOURCE, { type: 'geojson', data: this.data.features as never });
    map.addLayer({
      id: 'cityzen-cities-halo',
      type: 'circle',
      source: SOURCE,
      paint: { 'circle-radius': 13, 'circle-color': '#0f1420', 'circle-opacity': 0.75 },
    });
    map.addLayer({
      id: 'cityzen-cities-dot',
      type: 'circle',
      source: SOURCE,
      paint: {
        'circle-radius': 8,
        'circle-color': ['get', 'eraAccent'],
        'circle-stroke-width': ['case', ['boolean', ['feature-state', 'selected'], false], 4, 2],
        'circle-stroke-color': ['case', ['get', 'yours'], '#ffffff', '#c9d1dc'],
      },
    });
    map.addLayer({
      id: 'cityzen-cities-label',
      type: 'symbol',
      source: SOURCE,
      layout: {
        'text-field': ['case', ['==', ['get', 'populationLabel'], ''],
          ['concat', ['get', 'name'], '\n', ['get', 'eraLabel']],
          ['concat', ['get', 'name'], '\n', ['get', 'eraLabel'], ' · ', ['get', 'populationLabel']]],
        'text-size': 12,
        'text-offset': [0, 1.3],
        'text-anchor': 'top',
        'text-allow-overlap': true,
      },
      paint: { 'text-color': '#ffffff', 'text-halo-color': '#0f1420', 'text-halo-width': 2 },
    });
    map.on('click', 'cityzen-cities-dot', event => {
      const id = event.features?.[0]?.properties?.cityId as string | undefined;
      if (!id) return;
      event.preventDefault?.();
      (event.originalEvent as Event | undefined)?.stopPropagation?.();
      this.selectCity(id);
    });
    map.on('mouseenter', 'cityzen-cities-dot', () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', 'cityzen-cities-dot', () => { map.getCanvas().style.cursor = this.placingId ? 'crosshair' : ''; });

    if (!map.getSource(FRAME_SOURCE)) {
      map.addSource(FRAME_SOURCE, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } as never });
      map.addLayer({
        id: 'cityzen-import-frame-fill',
        type: 'fill',
        source: FRAME_SOURCE,
        paint: {
          'fill-color': ['case', ['get', 'valid'], '#f2d38a', '#e57373'],
          'fill-opacity': ['case', ['get', 'valid'], 0.14, 0.08],
        },
      });
      map.addLayer({
        id: 'cityzen-import-frame-line',
        type: 'line',
        source: FRAME_SOURCE,
        paint: {
          'line-color': ['case', ['get', 'valid'], '#f2d38a', '#e57373'],
          'line-width': 2.5,
          'line-dasharray': [4, 3],
        },
      });
      if (this.pendingFrame) {
        this.setImportFrame(this.pendingFrame.bounds, this.pendingFrame.valid, this.pendingFrame.rotationDeg);
      }
    }
  }

  private setImportFrame(bounds: GeoBounds | null, valid: boolean, rotationDeg = 0) {
    this.pendingFrame = { bounds, valid, rotationDeg };
    const map = this.map;
    if (!map || !this.loaded) return;
    const src = map.getSource(FRAME_SOURCE) as GeoJSONSource | undefined;
    if (!src) return;
    if (!bounds) {
      src.setData({ type: 'FeatureCollection', features: [] } as never);
      return;
    }
    const ring = rotationDeg
      ? rotatedBoundsRing(bounds, rotationDeg)
      : [
          [bounds.west, bounds.south],
          [bounds.east, bounds.south],
          [bounds.east, bounds.north],
          [bounds.west, bounds.north],
          [bounds.west, bounds.south],
        ];
    src.setData({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: { valid }, geometry: { type: 'Polygon', coordinates: [ring] } }],
    } as never);
  }

  setData(data: RealWorldMapData) {
    // World updates arrive every tick; only redraw the lists when something shown changed,
    // so buttons are not replaced under the player's pointer.
    const key = JSON.stringify(data);
    const unchanged = key === this.dataKey;
    this.dataKey = key;
    this.data = data;
    if (unchanged) return;
    if (this.placingId && !data.unplaced.some(c => c.cityId === this.placingId) && !data.placed.some(c => c.cityId === this.placingId)) {
      this.placingId = undefined;
    }
    this.syncData();
  }

  private syncData() {
    const map = this.map;
    if (map && this.loaded) {
      (map.getSource(SOURCE) as GeoJSONSource | undefined)?.setData(this.data.features as never);
      if (!this.fitted && this.data.features.features.length) {
        this.fitted = true;
        const coords = this.data.features.features.map(f => f.geometry.coordinates);
        const lons = coords.map(c => c[0]), lats = coords.map(c => c[1]);
        if (coords.length === 1) map.jumpTo({ center: coords[0], zoom: 6 });
        else map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: 90, maxZoom: 9, duration: 0 });
      }
    }
    this.renderLists();
  }

  private renderLists() {
    this.lists.replaceChildren();
    const placedTitle = document.createElement('h3');
    placedTitle.textContent = `On the real map (${this.data.placed.length})`;
    this.lists.append(placedTitle);
    for (const city of this.data.placed) this.lists.append(this.cityRow(city, true));
    if (!this.data.placed.length) this.lists.append(this.hint('No towns placed yet.'));

    const unplacedTitle = document.createElement('h3');
    unplacedTitle.textContent = `Not placed (${this.data.unplaced.length})`;
    this.lists.append(unplacedTitle);
    for (const city of this.data.unplaced) this.lists.append(this.cityRow(city, false));
    if (!this.data.unplaced.length) this.lists.append(this.hint('Every town has a place on the real map.'));
  }

  private hint(text: string) {
    const p = document.createElement('p');
    p.className = 'realmap-hint';
    p.textContent = text;
    return p;
  }

  private cityRow(city: RealMapCity, placed: boolean) {
    const row = document.createElement('div');
    row.className = 'realmap-city';
    row.dataset.cityId = city.cityId;
    const name = document.createElement('button');
    name.type = 'button';
    name.className = 'realmap-city-name';
    name.textContent = city.name;
    name.title = placed ? `Show ${city.name} on the map` : `Enter ${city.name}`;
    name.onclick = () => {
      if (placed && city.geo && this.map) {
        this.selectedId = city.cityId;
        this.map.flyTo({ center: [city.geo.lon, city.geo.lat], zoom: Math.max(this.map.getZoom(), 8) });
        this.renderLists();
      } else {
        this.callbacks.onEnterCity(city.cityId);
      }
    };
    row.append(name);
    if (city.owned) {
      const place = document.createElement('button');
      place.type = 'button';
      place.className = 'realmap-btn realmap-place-btn';
      const active = this.placingId === city.cityId;
      place.textContent = active ? 'Cancel' : placed ? 'Move' : 'Place city here…';
      place.setAttribute('aria-pressed', String(active));
      place.onclick = () => {
        this.placingId = active ? undefined : city.cityId;
        this.setNotice(this.placingId ? `Click the map where ${city.name} should be.` : '');
        if (this.map) this.map.getCanvas().style.cursor = this.placingId ? 'crosshair' : '';
        this.renderLists();
      };
      row.append(place);
      if (placed) {
        const clear = document.createElement('button');
        clear.type = 'button';
        clear.className = 'realmap-btn realmap-clear-btn';
        clear.textContent = 'Unplace';
        clear.title = 'Remove the real-world anchor (the town itself is unchanged)';
        clear.onclick = () => {
          const res = this.callbacks.onPlaceCity(city.cityId, null);
          if (!res.success) this.setNotice(res.error ?? 'Could not update the town');
        };
        row.append(clear);
      }
    }
    return row;
  }

  private onMapClick(event: MapMouseEvent) {
    if (!this.placingId) return;
    // Clicking a marker while placing still places at that spot.
    const { lat, lng } = event.lngLat.wrap();
    const id = this.placingId;
    const res = this.callbacks.onPlaceCity(id, { lat, lon: lng });
    if (!res.success) {
      this.setNotice(res.error ?? 'Could not place the town');
      return;
    }
    this.placingId = undefined;
    this.selectedId = id;
    if (this.map) this.map.getCanvas().style.cursor = '';
    this.setNotice('Town placed. It is saved with the town.');
    this.renderLists();
  }

  /** Marker click: focus the town, the same way picking a claimed site focuses it; Enter opens it. */
  private selectCity(cityId: string) {
    if (this.placingId) return;
    this.selectedId = cityId;
    const feature = this.data.features.features.find(f => f.properties.cityId === cityId);
    if (!feature) return;
    this.renderLists();
    this.lists.querySelector(`[data-city-id="${CSS.escape(cityId)}"]`)?.scrollIntoView({ block: 'nearest' });
    const [lon, lat] = feature.geometry.coordinates;
    const p = feature.properties;
    const el = document.createElement('div');
    el.className = 'realmap-popup';
    el.innerHTML = `<strong>${escapeHtml(p.name)}</strong><span><i style="background:${escapeHtml(p.eraAccent)}"></i>${escapeHtml(p.eraLabel)}</span>${p.populationLabel ? `<span>${escapeHtml(p.populationLabel)}</span>` : ''}<button type="button" class="realmap-btn">Enter ${escapeHtml(p.name)}</button>`;
    (el.querySelector('button') as HTMLButtonElement).onclick = () => this.callbacks.onEnterCity(cityId);
    this.popup?.remove();
    this.popup = new Popup({ offset: 14, closeButton: true, className: 'realmap-popup-wrap' })
      .setLngLat([lon, lat]).setDOMContent(el).addTo(this.map!);
  }

  private setNotice(text: string) {
    this.notice.textContent = text;
    this.notice.hidden = !text;
  }

  private cancelDebounce() {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = undefined;
  }

  private async search(raw: string) {
    const query = raw.trim();
    if (!query) return;
    const seq = ++this.searchSeq;
    const wait = this.lastSearchAt + NOMINATIM_MIN_INTERVAL_MS - Date.now();
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
    if (seq !== this.searchSeq) return;
    this.lastSearchAt = Date.now();
    this.setNotice('Searching…');
    try {
      // Browsers set the User-Agent and Referer themselves; the Referer identifies CityZen to Nominatim.
      const response = await fetch(nominatimUrl(query), { headers: { Accept: 'application/json' }, referrerPolicy: 'strict-origin-when-cross-origin' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const results = parseNominatimResults(await response.json());
      if (seq !== this.searchSeq) return;
      this.showResults(results);
      this.setNotice(results.length ? '' : 'No places found.');
    } catch (error) {
      console.warn('Place search failed', error);
      if (seq === this.searchSeq) this.setNotice('Place search unavailable (offline or blocked).');
    }
  }

  private showResults(results: PlaceSearchResult[]) {
    this.results.replaceChildren();
    this.results.hidden = !results.length;
    for (const result of results) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'realmap-result';
      button.textContent = result.name;
      button.onclick = () => {
        this.suggestedPlaceName = result.name.split(',')[0].trim().slice(0, 40);
        this.map?.flyTo({ center: [result.lon, result.lat], zoom: this.placingId ? 11 : 15 });
        this.results.hidden = true;
        if (this.placingId) this.setNotice('Now click the exact spot on the map.');
      };
      this.results.append(button);
    }
  }

  /** Step 2 hook: the visible area, which an area import would use as its bounding box. */
  getSelectedBounds(): GeoBounds | null {
    const b = this.map?.getBounds();
    if (!b) return null;
    return { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() };
  }

  resize() { this.map?.resize(); }

  destroy() {
    clearTimeout(this.loadTimer);
    this.cancelDebounce();
    for (const cleanup of this.cleanups) cleanup();
    this.popup?.remove();
    this.map?.remove();
    this.map = undefined;
    this.element.remove();
  }
}
