import {
  CELL_METRES,
  DEFAULT_CULTURE_ID,
  DEFAULT_GRID_SIZE,
  TOWN_GRID_SIZES,
  tileSpanForGridSize,
  EARTH_SITES,
  distanceKm,
  filterSitesForCulture,
  formatLocationRestriction,
  hasLocationRestriction,
  isSiteAllowedForCulture,
  type CultureConfig,
  type EarthSite,
  type SiteId,
  type WorldState,
} from '@cityzen/shared';
import { getActiveCulture, getCulture, listCultures, onCulturesChanged } from '../cart/cultureRegistry.js';
import { resolveEraBadge, type EraBadge } from '../world/eraWorld.js';
import { drawSiteMap } from '../world/SiteMap.js';
import { estimateUserLocation, hasGeolocationPermission, requestPreciseLocation, type UserLocation } from '../world/userLocation.js';
import { DICE_ICON } from './ToolbarIcons.js';
import { randomTownName } from './townNames.js';
import { EraPicker } from './EraPicker.js';
import { eraFilterOptions, eraOptions } from './eraOptions.js';
import { EarthGlobe, type PinState } from './EarthGlobe.js';
import { loadRealMapModule, openRealMap, readRealWorldMapsEnabled } from '../realmap/realMapGate.js';
import { citiesToGeoJSON, splitPlacedCities } from '../realmap/realMapModel.js';
import type { RealWorldMapView } from '../realmap/RealWorldMap.js';

interface WorldMapCallbacks {
  playerId?: string;
  onClaimPlot(siteId: string, cityName: string, cultureId?: string, scenarioId?: string, gridSize?: number): void;
  onEnterCity(cityId: string): void;
  /** Optional real-world map: anchor one of the player's towns at a lat/lon (null clears it). */
  onPlaceCity?(cityId: string, geo: { lat: number; lon: number } | null): { success: boolean; error?: string };
  onImportCity?(city: import('@cityzen/shared').CityState): Promise<{ success: boolean; error?: string }>;
  /** Optional real-world map: ids of the towns this device owns and may place. */
  ownedCityIds?(): string[];
  onInvite?: () => void;
  onImportCart?: () => void;
  onOpenDlcCatalog?: () => void;
}

type CityEntry = NonNullable<WorldState['cities'][number]>;

const ALL = '';
const terrainStats = new Map<SiteId, ReturnType<typeof drawSiteMap>>();
function siteStats(id: SiteId) {
  let stats = terrainStats.get(id);
  if (!stats) terrainStats.set(id, stats = drawSiteMap(id));
  return stats;
}

function centroid(sites: readonly EarthSite[]) {
  // Average unit vectors so groups straddling the antimeridian still centre correctly.
  let x = 0, y = 0, z = 0;
  for (const site of sites) {
    const lat = site.latitude * Math.PI / 180, lon = site.longitude * Math.PI / 180;
    x += Math.cos(lat) * Math.cos(lon); y += Math.cos(lat) * Math.sin(lon); z += Math.sin(lat);
  }
  const spread = Math.max(...sites.map(a => Math.max(...sites.map(b => distanceKm(a.latitude, a.longitude, b.latitude, b.longitude)))));
  return {
    lat: Math.atan2(z, Math.hypot(x, y)) * 180 / Math.PI,
    lon: Math.atan2(y, x) * 180 / Math.PI,
    dist: Math.min(4.2, 1.7 + spread / 3500),
  };
}

function formatDistance(km: number) {
  return km < 10 ? 'right by you' : `${Math.round(km).toLocaleString()} km away`;
}

export class WorldMap {
  private overlay = document.createElement('div');
  private world?: WorldState;
  private selected?: SiteId;
  private sites: HTMLElement;
  private suggestions: HTMLElement;
  private claimModal: HTMLElement;
  private claimPreview: HTMLCanvasElement;
  private claimSiteName: HTMLElement;
  private claimSiteMeta: HTMLElement;
  private form: HTMLFormElement;
  private cityName: HTMLInputElement;
  private eraPicker: EraPicker;
  private scenarioKey = '';
  private cultureDesc: HTMLElement;
  private scenarioWrap: HTMLElement;
  private scenarioSelect: HTMLSelectElement;
  private sizeSelect: HTMLSelectElement;
  private scenarioDesc: HTMLElement;
  private continent: HTMLSelectElement;
  private country: HTMLSelectElement;
  private eraFilter: EraPicker;
  private restrictionBanner: HTMLElement;
  private restrictionText: HTMLElement;
  private eraFilterId: string = ALL;
  private locateBtn: HTMLButtonElement;
  private locationNote: HTMLElement;
  private globeHost: HTMLElement;
  private globe?: EarthGlobe;
  private location: UserLocation = estimateUserLocation();
  /** Once the player spins the globe or picks a filter we stop re-framing on their location. */
  private userSteered = false;
  private introPlayed = false;
  private modeTabs: HTMLElement;
  private realMapNotice: HTMLElement;
  private earthLayout: HTMLElement;
  private realMapHost: HTMLElement;
  private realMapView?: RealWorldMapView;
  private realMapOpening = false;
  private mode: 'earth' | 'real' = 'earth';
  /** Test seam: how the lazy real-map module is fetched. */
  realMapLoader: () => Promise<typeof import('../realmap/RealWorldMap.js')> = loadRealMapModule;

  constructor(parent: HTMLElement, private callbacks: WorldMapCallbacks) {
    this.overlay.className = 'worldmap-overlay';
    this.overlay.style.display = 'none';
    this.overlay.innerHTML = `
      <section class="worldmap-panel earth-panel">
        <div class="worldmap-header-row">
          <h2>Earth</h2>
          <div class="worldmap-mode-tabs" role="tablist" aria-label="Map mode" hidden>
            <button type="button" role="tab" data-mode="earth" aria-selected="true">Earth</button>
            <button type="button" role="tab" data-mode="real" aria-selected="false">Real map</button>
          </div>
          <div class="worldmap-header-actions">
            <button type="button" class="worldmap-dlc-btn" hidden>Era DLCs <span class="worldmap-dlc-pill">NEW</span></button>
            <button type="button" class="worldmap-invite-btn worldmap-import-btn" hidden>Import Cart</button>
            <button type="button" class="worldmap-invite-btn worldmap-friends-btn" hidden>Invite Friends</button>
          </div>
        </div>
        <p class="worldmap-subtitle">Spin the globe and pick a site to found your city, or enter an existing one.</p>
        <p class="worldmap-realmap-notice" role="status" hidden></p>
        <div class="realmap-host" hidden></div>
        <div class="earth-layout">
          <div class="earth-globe">
            <button type="button" class="earth-locate-btn" title="Centre the globe on your location">◎ Near me</button>
            <div class="earth-legend"><i class="pin-available"></i>Open <i class="pin-claimed"></i>Claimed <i class="pin-yours"></i>Yours <i class="pin-you"></i>You</div>
          </div>
          <div class="earth-side">
            <h3>Suggested for you</h3>
            <p class="earth-location-note"></p>
            <div class="earth-suggestions"></div>
            <div class="earth-era-filter">
              <label for="earth-era-filter">Era / DLC</label>
              <div class="era-picker"><button type="button" id="earth-era-filter" class="era-picker-trigger"></button></div>
            </div>
            <div class="earth-restriction-banner" hidden>
              <span class="earth-restriction-text"></span>
              <button type="button" class="earth-restriction-clear">Show all sites</button>
            </div>
            <div class="earth-filters">
              <label>Continent<select class="continent"></select></label>
              <label>Country<select class="country"></select></label>
            </div>
            <div class="earth-sites"></div>
            <div class="earth-legacy"></div>
          </div>
        </div>
        <small>${EARTH_SITES.length} sites · 3.2 km per side · Green: buildable · Blue: sea · Ochre: steep slope<br>
        Elevation: USGS and NOAA via <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noreferrer">Mapzen Terrain Tiles</a></small>
      </section>
      <div class="worldmap-claim-modal" role="dialog" aria-modal="true" aria-labelledby="worldmap-claim-title" hidden>
        <form class="worldmap-claim-dialog">
          <button type="button" class="worldmap-claim-close" aria-label="Close">&times;</button>
          <div class="worldmap-claim-site">
            <canvas class="worldmap-claim-preview" width="78" height="78"></canvas>
            <div class="worldmap-claim-site-info">
              <span class="worldmap-claim-eyebrow">Selected Site</span>
              <h3 id="worldmap-claim-title" class="worldmap-claim-site-name"></h3>
              <p class="worldmap-claim-site-meta"></p>
            </div>
          </div>
          <div class="worldmap-claim-label">
            <label for="worldmap-city-name">Name your new city</label>
            <div class="worldmap-city-name-row">
              <input id="worldmap-city-name" class="worldmap-city-name" placeholder="e.g. New Horizon" maxlength="80" required />
              <button type="button" class="worldmap-shuffle-btn" title="Random name" aria-label="Random name">${DICE_ICON}</button>
            </div>
          </div>
          <div class="worldmap-claim-label">
            <div class="worldmap-culture-header">
              <label for="worldmap-city-culture">Era / DLC</label>
              <button type="button" class="worldmap-dlc-link" hidden>Explore Era DLCs →</button>
            </div>
            <div class="era-picker">
              <button type="button" id="worldmap-city-culture" class="era-picker-trigger"></button>
            </div>
            <span class="worldmap-culture-desc"></span>
          </div>
          <div class="worldmap-claim-label worldmap-scenario-wrap" hidden>
            <label for="worldmap-city-scenario">Historical Scenario</label>
            <select id="worldmap-city-scenario" class="worldmap-city-culture worldmap-city-scenario"></select>
            <span class="worldmap-culture-desc worldmap-scenario-desc"></span>
          </div>
          <div class="worldmap-claim-label">
            <label for="worldmap-city-size">Town Size</label>
            <select id="worldmap-city-size" class="worldmap-city-culture worldmap-city-size">
              ${TOWN_GRID_SIZES.map((s) => {
                const metres = s * CELL_METRES;
                const dist = metres >= 1000 ? `${(metres / 1000).toFixed(1)} km` : `${metres} m`;
                const span = tileSpanForGridSize(s);
                const extra = s === DEFAULT_GRID_SIZE ? ' · Classic' : span > 1 ? ` · ${span}×${span} tiles` : '';
                return `<option value="${s}"${s === DEFAULT_GRID_SIZE ? ' selected' : ''}>${s}×${s} (${dist}${extra})</option>`;
              }).join('')}
            </select>
          </div>
          <div class="worldmap-claim-buttons">
            <button type="button" class="worldmap-cancel-btn">Choose another site</button>
            <button type="submit" class="worldmap-claim-btn">Found City</button>
          </div>
        </form>
      </div>`;
    parent.append(this.overlay);
    const inviteBtn = this.overlay.querySelector('.worldmap-friends-btn') as HTMLButtonElement;
    if (callbacks.onInvite) {
      inviteBtn.hidden = false;
      inviteBtn.onclick = () => callbacks.onInvite?.();
    }
    if (callbacks.onImportCart) {
      const importBtn = this.overlay.querySelector('.worldmap-import-btn') as HTMLButtonElement;
      importBtn.hidden = false;
      importBtn.onclick = () => callbacks.onImportCart?.();
    }
    if (callbacks.onOpenDlcCatalog) {
      const dlcBtn = this.overlay.querySelector('.worldmap-dlc-btn') as HTMLButtonElement;
      dlcBtn.hidden = false;
      dlcBtn.onclick = () => callbacks.onOpenDlcCatalog?.();
      const dlcLink = this.overlay.querySelector('.worldmap-dlc-link') as HTMLButtonElement;
      dlcLink.hidden = false;
      dlcLink.onclick = () => callbacks.onOpenDlcCatalog?.();
    }
    this.globeHost = this.overlay.querySelector('.earth-globe')!;
    this.modeTabs = this.overlay.querySelector('.worldmap-mode-tabs')!;
    this.realMapNotice = this.overlay.querySelector('.worldmap-realmap-notice')!;
    this.earthLayout = this.overlay.querySelector('.earth-layout')!;
    this.realMapHost = this.overlay.querySelector('.realmap-host')!;
    for (const tab of this.modeTabs.querySelectorAll<HTMLButtonElement>('button')) {
      tab.onclick = () => { if (tab.dataset.mode === 'real') void this.openRealMap(); else this.showEarthMode(); };
    }
    this.sites = this.overlay.querySelector('.earth-sites')!;
    this.suggestions = this.overlay.querySelector('.earth-suggestions')!;
    this.locationNote = this.overlay.querySelector('.earth-location-note')!;
    this.locateBtn = this.overlay.querySelector('.earth-locate-btn')!;
    this.claimModal = this.overlay.querySelector('.worldmap-claim-modal')!;
    this.claimPreview = this.claimModal.querySelector('.worldmap-claim-preview')!;
    this.claimSiteName = this.claimModal.querySelector('.worldmap-claim-site-name')!;
    this.claimSiteMeta = this.claimModal.querySelector('.worldmap-claim-site-meta')!;
    this.form = this.claimModal.querySelector('form')!;
    this.cityName = this.form.querySelector('input')!;
    this.eraPicker = new EraPicker(this.form.querySelector('.era-picker')!, this.form.querySelector('.era-picker-trigger')!);
    this.cultureDesc = this.form.querySelector('.worldmap-culture-desc')!;
    this.scenarioWrap = this.form.querySelector('.worldmap-scenario-wrap')!;
    this.scenarioSelect = this.form.querySelector('.worldmap-city-scenario')!;
    this.sizeSelect = this.form.querySelector('.worldmap-city-size')!;
    this.scenarioDesc = this.form.querySelector('.worldmap-scenario-desc')!;
    this.continent = this.overlay.querySelector('.continent')!;
    this.country = this.overlay.querySelector('.country')!;
    this.eraFilter = new EraPicker(this.overlay.querySelector('.earth-era-filter .era-picker')!, this.overlay.querySelector('#earth-era-filter')!);
    this.restrictionBanner = this.overlay.querySelector('.earth-restriction-banner')!;
    this.restrictionText = this.overlay.querySelector('.earth-restriction-text')!;

    this.eraFilter.onChange = () => {
      this.applyEraFilter(this.eraFilter.value, { frame: true });
    };
    (this.restrictionBanner.querySelector('.earth-restriction-clear') as HTMLButtonElement).onclick = () => {
      this.applyEraFilter(ALL, { frame: true });
    };
    this.continent.onchange = () => {
      this.userSteered = true;
      this.loadCountries();
      this.frameFilter();
    };
    this.country.onchange = () => {
      this.userSteered = true;
      this.selected = undefined;
      this.render();
      this.frameFilter();
    };
    this.locateBtn.onclick = () => void this.locate(true);
    this.form.onsubmit = event => {
      event.preventDefault();
      const site = this.selected ? EARTH_SITES.find(s => s.id === this.selected) : undefined;
      const chosenId = this.eraPicker.value || DEFAULT_CULTURE_ID;
      if (site && this.cityName.value.trim() && isSiteAllowedForCulture(site, getCulture(chosenId))) {
        const chosenSize = Number(this.sizeSelect?.value) || DEFAULT_GRID_SIZE;
        this.callbacks.onClaimPlot(
          site.id,
          this.cityName.value.trim(),
          chosenId,
          this.scenarioSelect.value || undefined,
          chosenSize,
        );
      }
    };
    this.eraPicker.onChange = () => this.updateCultureDesc();
    this.scenarioSelect.onchange = () => this.updateScenarioDesc();
    onCulturesChanged(() => {
      this.refreshEraFilter();
      this.syncLocationFilters();
      this.refreshCultureSelect(undefined, this.selected ? EARTH_SITES.find(s => s.id === this.selected) : undefined);
      this.render();
    });
    this.refreshEraFilter();
    this.refreshCultureSelect();
    (this.form.querySelector('.worldmap-shuffle-btn') as HTMLButtonElement).onclick = () => {
      const taken = new Set([...(this.world?.cities ?? []).map(city => city.name), this.cityName.value]);
      const cultureNames = getCulture(this.eraPicker.value)?.townNames;
      if (cultureNames?.length) {
        const free = cultureNames.filter(n => !taken.has(n));
        const pool = free.length ? free : cultureNames;
        this.cityName.value = pool[Math.floor(Math.random() * pool.length)];
        return;
      }
      this.cityName.value = randomTownName([...taken]);
    };
    (this.claimModal.querySelector('.worldmap-claim-close') as HTMLButtonElement).onclick = () => this.closeClaimModal();
    (this.claimModal.querySelector('.worldmap-cancel-btn') as HTMLButtonElement).onclick = () => this.closeClaimModal();
    this.claimModal.onclick = event => {
      if (event.target === this.claimModal) this.closeClaimModal();
    };
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && this.isVisible() && !this.claimModal.hidden) {
        event.preventDefault();
        this.closeClaimModal();
      }
    });
    this.resetFiltersToLocation();
  }

  // ---- Location & Era Filter -----------------------------------------------

  private activeEraFilter(): CultureConfig | undefined {
    return this.eraFilterId ? getCulture(this.eraFilterId) : undefined;
  }

  private allowedSites(): readonly EarthSite[] {
    const culture = this.activeEraFilter();
    return hasLocationRestriction(culture) ? filterSitesForCulture(EARTH_SITES, culture) : EARTH_SITES;
  }

  private refreshEraFilter() {
    const cultures = listCultures();
    if (this.eraFilterId && !cultures.some(c => c.id === this.eraFilterId)) {
      this.eraFilterId = ALL;
    }
    this.eraFilter.update(eraFilterOptions(cultures, ALL), this.eraFilterId);
  }

  private applyEraFilter(cultureId: string, { frame = false } = {}) {
    this.eraFilterId = cultureId && getCulture(cultureId) ? cultureId : ALL;
    this.refreshEraFilter();
    const restricted = hasLocationRestriction(this.activeEraFilter());
    if (this.selected && !this.allowedSites().some(s => s.id === this.selected)) {
      this.selected = undefined;
    }
    if (restricted) {
      this.userSteered = true;
      this.syncLocationFilters(ALL, ALL);
    } else {
      this.syncLocationFilters();
    }
    this.render();
    if (frame) this.frameFilter();
  }

  private syncLocationFilters(preferredContinent = this.continent.value, preferredCountry = this.country.value) {
    const allowed = this.allowedSites();
    const continents = [...new Set(allowed.map(site => site.continent))];
    this.continent.replaceChildren(new Option('All continents', ALL));
    for (const name of continents) this.continent.add(new Option(name, name));
    this.continent.value = preferredContinent && continents.includes(preferredContinent) ? preferredContinent : ALL;
    this.loadCountries(preferredCountry, false);
  }

  private sitesByDistance(sites: readonly EarthSite[] = this.allowedSites()) {
    const { latitude, longitude } = this.location;
    return sites
      .map(site => ({ site, km: distanceKm(latitude, longitude, site.latitude, site.longitude) }))
      .sort((a, b) => a.km - b.km);
  }

  private resetFiltersToLocation() {
    const allowed = this.allowedSites();
    if (!allowed.length) {
      this.syncLocationFilters(ALL, ALL);
      return;
    }
    const nearest = this.sitesByDistance(allowed)[0].site;
    this.syncLocationFilters(nearest.continent, nearest.country);
  }

  private async locate(userAsked: boolean) {
    if (!userAsked && !(await hasGeolocationPermission())) return;
    this.locateBtn.disabled = true;
    this.locateBtn.textContent = '◎ Locating…';
    try {
      this.location = await requestPreciseLocation();
      if (userAsked) this.userSteered = false;
      if (!this.userSteered) {
        this.selected = undefined;
        this.resetFiltersToLocation();
        this.globe?.flyTo(this.location.latitude, this.location.longitude, 3.1);
      }
      this.globe?.setUserLocation(this.location.latitude, this.location.longitude);
      this.render();
    } catch (error) {
      if (userAsked) this.locationNote.textContent = `Couldn't get your location (${(error as Error).message}). Using your time zone instead.`;
      if (userAsked) this.globe?.flyTo(this.location.latitude, this.location.longitude, 3.1);
    } finally {
      this.locateBtn.disabled = false;
      this.locateBtn.textContent = '◎ Near me';
    }
  }

  // ---- Globe ---------------------------------------------------------------

  private ensureGlobe() {
    if (this.globe) return this.globe;
    try {
      this.globe = new EarthGlobe(this.globeHost);
    } catch (error) {
      console.warn('Globe unavailable, falling back to the site list', error);
      this.globeHost.hidden = true;
      return undefined;
    }
    this.globe.onPick = id => this.selectSite(id as SiteId, { fromGlobe: true });
    this.globe.onInteract = () => { this.userSteered = true; };
    this.globe.setUserLocation(this.location.latitude, this.location.longitude);
    this.syncGlobe();
    return this.globe;
  }

  private pinState(site: EarthSite): PinState {
    const city = this.cityAt(site.id);
    if (!city) return 'available';
    return this.callbacks.playerId && city.ownerId === this.callbacks.playerId ? 'yours' : 'claimed';
  }

  private syncGlobe() {
    if (!this.globe) return;
    this.globe.setPins(this.allowedSites().map(site => {
      const city = this.cityAt(site.id);
      const era = city ? this.eraBadge(city) : undefined;
      return {
        id: site.id,
        label: city ? `${city.name} · ${site.name} · ${era!.label}` : `${site.name}, ${site.country}`,
        ...(era ? { accent: Number.parseInt(era.accent.slice(1), 16) } : {}),
        latitude: site.latitude,
        longitude: site.longitude,
        state: this.pinState(site),
      };
    }));
    this.globe.setSelected(this.selected);
  }

  private frameFilter() {
    const sites = this.filteredSites();
    if (!this.globe || !sites.length) return;
    const restricted = hasLocationRestriction(this.activeEraFilter());
    const { lat, lon, dist } = !restricted && this.continent.value === ALL
      ? { ...centroid(EARTH_SITES), dist: 4.2 }
      : centroid(sites);
    this.globe.flyTo(lat, lon, dist);
  }

  // ---- Selection & lists ---------------------------------------------------

  private cityAt(siteId: string) {
    return this.world?.cities.find(city => city.siteId === siteId);
  }

  private selectSite(id: SiteId, { fromGlobe = false } = {}) {
    const site = this.allowedSites().find(s => s.id === id);
    if (!site) return;
    this.userSteered = true;
    if (this.continent.value !== ALL && this.continent.value !== site.continent) {
      this.continent.value = site.continent;
      this.loadCountries(site.country, false);
    } else if (this.country.value !== ALL && this.country.value !== site.country) {
      this.country.value = site.country;
    }
    this.selected = this.cityAt(id) ? undefined : id;
    this.globe?.setSelected(id);
    this.globe?.flyTo(site.latitude, site.longitude, fromGlobe ? undefined : 2.3);
    this.render(id);
    if (this.selected) this.cityName.focus({ preventScroll: true });
  }

  private filteredSites() {
    return this.allowedSites().filter(site =>
      (this.continent.value === ALL || site.continent === this.continent.value) &&
      (this.country.value === ALL || site.country === this.country.value));
  }

  private loadCountries(preferred?: string, rerender = true) {
    this.country.replaceChildren(new Option('All countries', ALL));
    const sites = this.allowedSites().filter(site => this.continent.value === ALL || site.continent === this.continent.value);
    const countries = [...new Set(sites.map(site => site.country))].sort();
    for (const name of countries) this.country.add(new Option(name, name));
    this.country.value = preferred && countries.includes(preferred) ? preferred : ALL;
    this.selected = undefined;
    if (rerender) this.render();
  }

  /** The town's own era, from the cultureId on its world summary. */
  private eraBadge(city: CityEntry): EraBadge {
    return resolveEraBadge(city.cultureId, id => getCulture(id));
  }

  private eraPill(city: CityEntry): HTMLElement {
    const era = this.eraBadge(city);
    const pill = document.createElement('span');
    pill.className = 'site-era-badge';
    pill.style.setProperty('--era-accent', era.accent);
    pill.title = era.mounted ? `Era: ${era.label}` : `Era: ${era.label} (DLC not mounted)`;
    const dot = document.createElement('i');
    dot.className = 'site-era-dot';
    dot.setAttribute('aria-hidden', 'true');
    pill.append(dot, document.createTextNode(era.label));
    return pill;
  }

  private formatCityBadge(city: CityEntry): { label: string; kind: string } | null {
    if (city.online === undefined) return null;
    if (this.callbacks.playerId && city.ownerId === this.callbacks.playerId) {
      return { label: 'Yours · Local', kind: 'yours' };
    }
    if (city.online) {
      return { label: `Online · ${city.ownerName}`, kind: 'online' };
    }
    if (city.hasCachedSnapshot) {
      return { label: `Offline · Cached (${city.ownerName})`, kind: 'cached' };
    }
    return { label: `Offline · ${city.ownerName}`, kind: 'offline' };
  }

  private siteCard(site: EarthSite, km: number, compact = false) {
    const city = this.cityAt(site.id);
    if (city && this.selected === site.id) this.selected = undefined;
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.siteId = site.id;
    button.disabled = !this.world;
    button.setAttribute('aria-pressed', String(this.selected === site.id));
    const { canvas: source, min, max, buildable } = siteStats(site.id);
    const canvas = document.createElement('canvas');
    canvas.width = source.width;
    canvas.height = source.height;
    canvas.getContext('2d')!.drawImage(source, 0, 0);
    const info = document.createElement('span');
    const title = document.createElement('strong');
    title.textContent = site.name;
    const place = document.createElement('span');
    place.textContent = `${site.country} · ${formatDistance(km)}`;
    const terrain = document.createElement('span');
    terrain.textContent = compact
      ? `${buildable}% buildable${site.coast ? ' · coastal' : ''}`
      : `${Math.abs(site.latitude).toFixed(3)}° ${site.latitude < 0 ? 'S' : 'N'} · ${Math.abs(site.longitude).toFixed(3)}° ${site.longitude < 0 ? 'W' : 'E'} · ${min}–${max} m · ${buildable}% buildable`;
    const action = document.createElement('b');
    if (city) {
      const isOfflineCached = city.online === false && city.hasCachedSnapshot;
      action.textContent = isOfflineCached ? `Tour ${city.name} (Read-only)` : `Enter ${city.name}`;
    } else {
      action.textContent = this.selected === site.id ? 'Selected' : 'Available';
    }
    info.append(title, place, terrain, action);
    if (city) info.append(this.eraPill(city));
    if (city) {
      const badge = this.formatCityBadge(city);
      if (badge) {
        const pill = document.createElement('span');
        pill.className = `site-status-badge site-status-${badge.kind}`;
        pill.textContent = badge.label;
        info.append(pill);
      }
    }
    button.append(canvas, info);
    button.onclick = () => {
      if (city) return this.callbacks.onEnterCity(city.cityId);
      this.selectSite(site.id);
    };
    return button;
  }

  private renderRestrictionBanner() {
    const culture = this.activeEraFilter();
    if (!hasLocationRestriction(culture)) {
      this.restrictionBanner.hidden = true;
      return;
    }
    const count = this.allowedSites().length;
    const region = formatLocationRestriction(culture!.allowedLocations);
    this.restrictionText.textContent = `${culture!.name} is limited to ${region} (${count} ${count === 1 ? 'site' : 'sites'}).`;
    this.restrictionBanner.hidden = false;
  }

  private renderSuggestions() {
    this.suggestions.replaceChildren();
    const culture = this.activeEraFilter();
    const restricted = hasLocationRestriction(culture);
    const open = this.sitesByDistance(this.allowedSites()).filter(({ site }) => !this.cityAt(site.id));
    const picks = open.slice(0, 3);
    // Fill the last slot with a roomy, flat site when the nearby picks are cramped, else the next closest.
    const roomy = picks.every(p => siteStats(p.site.id).buildable < 95)
      ? open.slice(3).find(({ site }) => siteStats(site.id).buildable >= 95)
      : undefined;
    const fourth = roomy ?? open[3];
    if (fourth) picks.push(fourth);
    for (const { site, km } of picks) this.suggestions.append(this.siteCard(site, km, true));
    if (!picks.length) {
      this.suggestions.textContent = restricted
        ? `Every site for ${culture!.name} is taken. Visit one below or show all sites.`
        : 'Every site is taken. Visit a neighbour below!';
    }
    if (restricted) {
      this.locationNote.textContent = `Open sites for ${culture!.name} (${formatLocationRestriction(culture!.allowedLocations)}).`;
    } else {
      this.locationNote.textContent = this.location.source === 'precise'
        ? 'Closest open sites to you.'
        : 'Closest open sites to your time zone. Tap ◎ Near me for a precise match.';
    }
  }

  private closeClaimModal() {
    this.selected = undefined;
    this.cityName.value = '';
    this.render();
  }

  private refreshCultureSelect(preferredId?: string, site?: EarthSite) {
    const prev = preferredId ?? this.eraPicker.value;
    const options = eraOptions(listCultures(), site);
    const open = options.filter(o => !o.locked);
    this.eraPicker.update(options, (open.find(o => o.id === prev) ?? open[0])?.id ?? DEFAULT_CULTURE_ID);
    this.updateCultureDesc();
  }

  private updateCultureDesc() {
    const culture = getCulture(this.eraPicker.value);
    const region = formatLocationRestriction(culture?.allowedLocations);
    const baseDesc = culture?.description ?? '';
    this.cultureDesc.textContent = region
      ? (baseDesc ? `${baseDesc} Region: ${region}.` : `Region: ${region}.`)
      : baseDesc;
    const scenarios = culture?.scenarios ?? [];
    // World updates land here too; leave the player's scenario choice alone unless the list changed.
    const key = JSON.stringify([culture?.id, scenarios.map(sc => sc.id)]);
    if (key === this.scenarioKey) return;
    this.scenarioKey = key;
    this.scenarioSelect.replaceChildren();
    if (!scenarios.length) {
      this.scenarioWrap.hidden = true;
      this.scenarioDesc.textContent = '';
      return;
    }
    this.scenarioSelect.add(new Option('Free Play (Sandbox + Era Missions)', ''));
    for (const sc of scenarios) {
      this.scenarioSelect.add(new Option(sc.yearLabel ? `${sc.title} (${sc.yearLabel})` : sc.title, sc.id));
    }
    this.scenarioWrap.hidden = false;
    this.updateScenarioDesc();
  }

  private updateScenarioDesc() {
    const culture = getCulture(this.eraPicker.value);
    const sc = culture?.scenarios?.find(s => s.id === this.scenarioSelect.value);
    if (!sc) {
      this.scenarioDesc.textContent = 'Build freely while completing era missions and unlocking historical facts.';
      return;
    }
    this.scenarioDesc.textContent = `${sc.description} (${sc.missionIds.length} missions)`;
    if (sc.cityName && !this.cityName.value.trim()) {
      this.cityName.value = sc.cityName;
    }
  }

  /** Pre-selects an Era DLC on the map and in the Found City dialog (e.g. after picking one from the DLC showcase). */
  setPreferredCulture(cultureId: string) {
    this.refreshEraFilter();
    this.applyEraFilter(cultureId === DEFAULT_CULTURE_ID ? ALL : cultureId, { frame: true });
    this.refreshCultureSelect(cultureId, this.selected ? EARTH_SITES.find(s => s.id === this.selected) : undefined);
  }

  private renderClaimModal() {
    const site = this.selected ? EARTH_SITES.find(s => s.id === this.selected) : undefined;
    if (!site) {
      this.eraPicker.close();
      this.claimModal.hidden = true;
      return;
    }
    if (this.claimModal.hidden) this.scenarioKey = '';
    const preferred = this.claimModal.hidden
      ? (this.eraFilterId || getActiveCulture().id)
      : this.eraPicker.value;
    this.refreshCultureSelect(preferred, site);
    const { canvas: source, min, max, buildable } = siteStats(site.id);
    this.claimPreview.width = source.width;
    this.claimPreview.height = source.height;
    this.claimPreview.getContext('2d')!.drawImage(source, 0, 0);
    this.claimSiteName.textContent = site.name;
    this.claimSiteMeta.textContent = `${site.country} · ${buildable}% buildable · ${min}–${max} m${site.coast ? ' · Coastal' : ''}`;
    this.claimModal.hidden = false;
  }

  private render(scrollTo?: string) {
    this.renderRestrictionBanner();
    this.renderSuggestions();
    this.sites.replaceChildren();
    for (const { site, km } of this.sitesByDistance(this.filteredSites())) this.sites.append(this.siteCard(site, km));
    this.renderClaimModal();
    const legacy = this.overlay.querySelector('.earth-legacy')!;
    legacy.replaceChildren();
    for (const city of this.world?.cities.filter(city => !city.siteId) ?? []) {
      const button = document.createElement('button');
      const badge = this.formatCityBadge(city);
      button.textContent = badge ? `Enter ${city.name} (${badge.label})` : `Enter ${city.name} (original city)`;
      button.append(this.eraPill(city));
      button.onclick = () => this.callbacks.onEnterCity(city.cityId);
      legacy.append(button);
    }
    this.syncGlobe();
    if (scrollTo) this.sites.querySelector(`[data-site-id="${scrollTo}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  updateWorld(world: WorldState) { this.world = world; this.render(); this.syncRealMap(); }

  // ---- Optional real-world map ---------------------------------------------

  /** Shows the Earth / Real map tabs only while the "Real-world maps" option is on. */
  private refreshModeTabs() {
    const enabled = readRealWorldMapsEnabled();
    this.modeTabs.hidden = !enabled;
    if (!enabled && this.mode === 'real') this.showEarthMode();
    if (!enabled) this.realMapNotice.hidden = true;
  }

  private setModeTabs(mode: 'earth' | 'real') {
    for (const tab of this.modeTabs.querySelectorAll<HTMLButtonElement>('button')) {
      tab.setAttribute('aria-selected', String(tab.dataset.mode === mode));
    }
  }

  private realMapData() {
    const owned = new Set(this.callbacks.ownedCityIds?.() ?? []);
    const { placed, unplaced } = splitPlacedCities(this.world?.cities ?? [], owned, this.callbacks.playerId);
    const era = (cultureId: string | undefined) => {
      const badge = resolveEraBadge(cultureId, id => getCulture(id));
      return { label: badge.label, accent: badge.accent };
    };
    return { placed, unplaced, features: citiesToGeoJSON(placed, era, this.callbacks.playerId) };
  }

  private syncRealMap() {
    if (this.mode === 'real') this.realMapView?.setData(this.realMapData());
  }

  private async openRealMap() {
    if (this.realMapOpening || this.mode === 'real') return;
    this.realMapOpening = true;
    this.realMapNotice.hidden = true;
    try {
      const module = await openRealMap({
        enabled: readRealWorldMapsEnabled(),
        load: this.realMapLoader,
        onFallback: message => this.fallbackFromRealMap(message),
      });
      if (!module || !this.isVisible()) return;
      this.mode = 'real';
      this.setModeTabs('real');
      this.earthLayout.hidden = true;
      this.realMapHost.hidden = false;
      this.globe?.stop();
      if (!this.realMapView) {
        const view = new module.RealWorldMapView({
          onEnterCity: cityId => this.callbacks.onEnterCity(cityId),
          onPlaceCity: (cityId, geo) => this.callbacks.onPlaceCity?.(cityId, geo) ?? { success: false, error: 'Placing towns is not available here' },
          onImportCity: this.callbacks.onImportCity ? city => this.callbacks.onImportCity!(city) : undefined,
          ownerId: this.callbacks.playerId,
          onBack: () => this.showEarthMode(),
          onFailure: message => this.fallbackFromRealMap(message),
        });
        try {
          view.mount(this.realMapHost);
        } catch (error) {
          console.warn('Real-world map could not start', error);
          view.destroy();
          this.fallbackFromRealMap('Real-world map unavailable on this device. Showing the usual World Map.');
          return;
        }
        this.realMapView = view;
      }
      this.realMapView.setData(this.realMapData());
      requestAnimationFrame(() => this.realMapView?.resize());
    } finally {
      this.realMapOpening = false;
    }
  }

  private showEarthMode() {
    this.mode = 'earth';
    this.setModeTabs('earth');
    this.earthLayout.hidden = false;
    this.realMapHost.hidden = true;
    if (this.isVisible()) this.globe?.start();
  }

  private fallbackFromRealMap(message: string) {
    this.realMapView?.destroy();
    this.realMapView = undefined;
    this.showEarthMode();
    this.realMapNotice.textContent = message;
    this.realMapNotice.hidden = false;
  }

  show() {
    this.overlay.style.display = 'flex';
    this.refreshModeTabs();
    const globe = this.ensureGlobe();
    if (globe) {
      globe.start();
      if (!this.introPlayed) {
        // Open on the far side of the planet, then sweep around to the player (or active DLC region).
        this.introPlayed = true;
        const restricted = hasLocationRestriction(this.activeEraFilter());
        const target = restricted && this.allowedSites().length
          ? centroid(this.allowedSites())
          : { lat: this.location.latitude, lon: this.location.longitude, dist: 3.1 };
        globe.setView(15, target.lon + 150, 5.5);
        globe.flyTo(target.lat, target.lon, target.dist, 2200);
      }
    }
    void this.locate(false);
  }

  hide() {
    this.eraFilter.close();
    this.overlay.style.display = 'none';
    this.globe?.stop();
    this.realMapView?.destroy();
    this.realMapView = undefined;
    this.showEarthMode();
    this.selected = undefined;
    this.cityName.value = '';
    this.render();
  }

  isVisible() { return this.overlay.style.display !== 'none'; }
}
