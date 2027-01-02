/**
 * Real-city import orchestrator & RealMapPlugin UI.
 * Lazy-loaded inside the optional real-world map chunk; never imported by the main bundle.
 */
import { CELL_METRES, TOWN_GRID_SIZES, nearestTownGridSize, type CityState } from '@cityzen/shared';
import type { GeoBounds, RealMapHost, RealMapPlugin } from './realMapModel.js';
import {
  IDEAL_IMPORT_SPAN_METRES,
  MAX_IMPORT_SPAN_METRES,
  idealSpanForGridSize,
  computeDominantBearingDeg,
  convertOsmToCityState,
  formatDistance,
  measureBounds,
  squareBoundsAroundCenter,
  validateImportBounds,
  type OsmImportSummary,
} from './osmToCity.js';
import { fetchOverpassArea } from './osmOverpass.js';
import { fetchElevationTiles, sampleElevationLattice } from './osmElevation.js';

export interface ImportProgress {
  step: 'validate' | 'overpass' | 'elevation' | 'convert' | 'save';
  percent: number;
  label: string;
}

export interface RunRealCityImportOptions {
  bounds: GeoBounds;
  cityName: string;
  ownerId: string;
  cityId?: string;
  /** Target town grid size (32..256). When omitted, auto-computed at true 12 m/cell scale from bounds. */
  gridSize?: number;
  onProgress?: (progress: ImportProgress) => void;
  onBearingDetected?: (rotationDeg: number) => void;
  signal?: AbortSignal;
}

export interface RunRealCityImportResult {
  city: CityState;
  summary: OsmImportSummary;
}

function generateCityId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `osm-${crypto.randomUUID().slice(0, 12)}`;
  }
  return `osm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Computes the exact square bounds to import from the current map viewport.
 * If the viewport's smaller side exceeds MAX_IMPORT_SPAN_METRES, returns the viewport
 * unchanged so validateImportBounds() reports the exact oversized dimensions.
 */
export function resolveImportBounds(viewport: GeoBounds, fixedGridSize?: number | null): GeoBounds {
  const m = measureBounds(viewport);
  if (fixedGridSize && fixedGridSize > 0) {
    return squareBoundsAroundCenter(viewport, idealSpanForGridSize(fixedGridSize));
  }
  if (m.minSpanMetres > MAX_IMPORT_SPAN_METRES) {
    return viewport;
  }
  // Use the largest centered square inside the viewport up to MAX_IMPORT_SPAN_METRES.
  const span = Math.min(m.minSpanMetres, MAX_IMPORT_SPAN_METRES);
  return squareBoundsAroundCenter(viewport, span);
}

/**
 * Runs the full Step 2 pipeline:
 * 1. Validate bounds
 * 2. Fetch roads, buildings, parks & water from OpenStreetMap (Overpass)
 * 3. Fetch elevation once from Mapzen Terrain Tiles (graceful fallback if unavailable)
 * 4. Convert into a normal offline-playable CityZen CityState
 */
export async function runRealCityImport(opts: RunRealCityImportOptions): Promise<RunRealCityImportResult> {
  opts.onProgress?.({ step: 'validate', percent: 5, label: 'Checking area size…' });
  const check = validateImportBounds(opts.bounds);
  if (!check.ok) {
    throw new Error(check.message);
  }

  opts.onProgress?.({ step: 'overpass', percent: 20, label: 'Fetching roads, buildings, parks & water from OpenStreetMap…' });
  // Start elevation tile fetch in parallel with Overpass so both finish faster
  const tilesPromise = fetchElevationTiles(opts.bounds, opts.signal).catch(() => null);
  const overpass = await fetchOverpassArea(opts.bounds, { signal: opts.signal });

  const rotationDeg = computeDominantBearingDeg(overpass, opts.bounds);
  opts.onBearingDetected?.(rotationDeg);

  opts.onProgress?.({
    step: 'elevation',
    percent: 65,
    label: rotationDeg
      ? `Aligning street grid (${rotationDeg > 0 ? '+' : ''}${rotationDeg}°) & sampling elevation…`
      : 'Sampling terrain elevation (Mapzen)…',
  });
  const targetGridSize = opts.gridSize ?? nearestTownGridSize(check.metrics.maxSpanMetres / CELL_METRES);
  const elevationTiles = await tilesPromise;
  const elevationMetres = sampleElevationLattice(elevationTiles, opts.bounds, rotationDeg, targetGridSize);

  opts.onProgress?.({ step: 'convert', percent: 82, label: `Building ${targetGridSize}×${targetGridSize} CityZen town save…` });
  const result = convertOsmToCityState({
    bounds: opts.bounds,
    overpass,
    elevationMetres,
    rotationDeg,
    gridSize: targetGridSize,
    preferredLang: typeof navigator !== 'undefined' ? navigator.language : undefined,
    cityName: opts.cityName,
    cityId: opts.cityId ?? generateCityId(),
    ownerId: opts.ownerId,
  });

  opts.onProgress?.({ step: 'save', percent: 95, label: 'Opening imported town…' });
  return result;
}

export interface RealCityImportPluginOptions {
  ownerId: string;
  onImportCity: (city: CityState) => Promise<{ success: boolean; error?: string }>;
}

/**
 * Active Step 2 RealMapPlugin that replaces comingSoonImportPlugin.
 * Renders area framing info, town name field, progress bar, error messages, and handles import.
 */
export function createRealCityImportPlugin(opts: RealCityImportPluginOptions): RealMapPlugin {
  let busy = false;
  let abortController: AbortController | null = null;
  let nameInput: HTMLInputElement | null = null;
  let statusEl: HTMLElement | null = null;
  let errorEl: HTMLElement | null = null;
  let progressWrap: HTMLElement | null = null;
  let progressBar: HTMLElement | null = null;
  let sizeEl: HTMLElement | null = null;
  let sizeSelect: HTMLSelectElement | null = null;
  let zoomBtn: HTMLButtonElement | null = null;
  const chosenGridSize = (): number | null => {
    const raw = sizeSelect?.value;
    if (!raw || raw === 'auto') return null;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  let importBtn: HTMLButtonElement | null = null;
  let hostRef: RealMapHost | null = null;
  let userEditedName = false;

  const setProgress = (p: ImportProgress | null) => {
    if (!progressWrap || !progressBar || !statusEl) return;
    if (!p) {
      progressWrap.hidden = true;
      statusEl.hidden = true;
      statusEl.textContent = '';
      return;
    }
    progressWrap.hidden = false;
    progressBar.style.width = `${Math.max(0, Math.min(100, p.percent))}%`;
    statusEl.hidden = false;
    statusEl.textContent = p.label;
  };

  const setError = (msg: string) => {
    if (!errorEl) return;
    errorEl.textContent = msg;
    errorEl.hidden = !msg;
  };

  const updateViewport = () => {
    if (!hostRef || !sizeEl) return;
    const raw = hostRef.getSelectedBounds();
    if (!raw) {
      sizeEl.textContent = 'Pan and zoom to a city area to import.';
      hostRef.setImportFrame?.(null, false);
      return;
    }
    const fixedSize = chosenGridSize();
    const target = resolveImportBounds(raw, fixedSize);
    const check = validateImportBounds(target);
    if (check.ok) {
      const m = check.metrics;
      const gridN = fixedSize ?? nearestTownGridSize(m.maxSpanMetres / CELL_METRES);
      sizeEl.textContent = `Import square: ${formatDistance(m.widthMetres)} × ${formatDistance(m.heightMetres)} → ${gridN}×${gridN} town (12 m/cell)`;
      sizeEl.classList.remove('realmap-size-warn');
      if (zoomBtn) zoomBtn.hidden = true;
      hostRef.setImportFrame?.(target, true);
    } else {
      const m = measureBounds(raw);
      sizeEl.textContent =
        check.code === 'AREA_TOO_LARGE'
          ? `View too wide (${formatDistance(m.widthMetres)} × ${formatDistance(m.heightMetres)}). Zoom in to ≤ ${formatDistance(MAX_IMPORT_SPAN_METRES)}.`
          : `View too close (${formatDistance(m.widthMetres)} × ${formatDistance(m.heightMetres)}). Zoom out slightly.`;
      sizeEl.classList.add('realmap-size-warn');
      if (zoomBtn) zoomBtn.hidden = check.code !== 'AREA_TOO_LARGE';
      // Show a preview of the ideal 768 m square when moderately zoomed in
      if (m.minSpanMetres < 12_000) {
        hostRef.setImportFrame?.(squareBoundsAroundCenter(raw, IDEAL_IMPORT_SPAN_METRES), false);
      } else {
        hostRef.setImportFrame?.(null, false);
      }
    }
    if (nameInput && !userEditedName) {
      const suggested = hostRef.getSuggestedPlaceName?.() ?? '';
      if (suggested) nameInput.placeholder = suggested;
    }
  };

  return {
    id: 'osm-area-import',
    label: 'Import this area as a town',
    enabled: true,
    mount(panel, host) {
      hostRef = host;
      importBtn = panel.querySelector<HTMLButtonElement>('[data-plugin="osm-area-import"]');

      const box = document.createElement('div');
      box.className = 'realmap-import-box';
      box.innerHTML = `
        <p class="realmap-import-size"></p>
        <button type="button" class="realmap-btn realmap-zoom-ideal-btn" hidden>Zoom to town size (~768 m)</button>
        <select class="realmap-search-input realmap-import-size" aria-label="Imported town grid size">
          <option value="auto" selected>Size: Auto (12 m/cell from frame)</option>
          ${TOWN_GRID_SIZES.map((s) => {
            const m = s * CELL_METRES;
            const label = m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`;
            return `<option value="${s}">${s}×${s} (${label} at 12 m/cell)</option>`;
          }).join('')}
        </select>
        <input type="text" class="realmap-search-input realmap-import-name" placeholder="Town name (optional)" maxlength="40" aria-label="Imported town name" />
        <div class="realmap-progress" hidden><div class="realmap-progress-bar"></div></div>
        <p class="realmap-import-status" role="status" hidden></p>
        <p class="realmap-import-error" role="alert" hidden></p>
        <p class="realmap-credit">Import: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors (Overpass) · Elevation: USGS &amp; NOAA via Mapzen Terrain Tiles</p>
      `;
      // Insert controls right above the import button so the button stays at the bottom
      if (importBtn && importBtn.parentElement === panel) {
        panel.insertBefore(box, importBtn);
        // Move progress/error/credit below the button for natural reading order
      } else {
        panel.append(box);
      }

      sizeEl = box.querySelector('.realmap-import-size');
      sizeSelect = box.querySelector('select.realmap-import-size');
      zoomBtn = box.querySelector('.realmap-zoom-ideal-btn');
      sizeSelect?.addEventListener('change', () => updateViewport());
      nameInput = box.querySelector('.realmap-import-name');
      progressWrap = box.querySelector('.realmap-progress');
      progressBar = box.querySelector('.realmap-progress-bar');
      statusEl = box.querySelector('.realmap-import-status');
      errorEl = box.querySelector('.realmap-import-error');

      nameInput?.addEventListener('input', () => {
        userEditedName = Boolean(nameInput?.value.trim());
      });

      zoomBtn?.addEventListener('click', () => {
        const raw = host.getSelectedBounds();
        if (!raw) return;
        const m = measureBounds(raw);
        host.flyTo(m.centerLat, m.centerLon, 15.3);
      });

      const unsub = host.onViewportChange?.(() => updateViewport());
      updateViewport();

      return () => {
        abortController?.abort();
        abortController = null;
        unsub?.();
        host.setImportFrame?.(null, false);
        box.remove();
        hostRef = null;
      };
    },
    async onImportArea(rawBounds) {
      if (busy) return;
      setError('');
      const fixedSize = chosenGridSize();
      const target = resolveImportBounds(rawBounds, fixedSize);
      const check = validateImportBounds(target);
      if (!check.ok) {
        setError(check.message);
        return;
      }

      busy = true;
      abortController = new AbortController();
      if (importBtn) {
        importBtn.disabled = true;
        importBtn.textContent = 'Importing…';
      }

      try {
        const typedName = nameInput?.value.trim() ?? '';
        const suggested = hostRef?.getSuggestedPlaceName?.() ?? '';
        const cityName = typedName || suggested || 'Imported Town';
        const { city } = await runRealCityImport({
          bounds: target,
          cityName,
          ownerId: opts.ownerId,
          gridSize: fixedSize ?? undefined,
          signal: abortController.signal,
          onBearingDetected: deg => hostRef?.setImportFrame?.(target, true, deg),
          onProgress: p => setProgress(p),
        });
        const res = await opts.onImportCity(city);
        if (!res.success) {
          setError(res.error ?? 'Could not open imported town.');
          setProgress(null);
        }
      } catch (err) {
        setProgress(null);
        setError(err instanceof Error ? err.message : 'Real-city import failed.');
      } finally {
        busy = false;
        abortController = null;
        if (importBtn) {
          importBtn.disabled = false;
          importBtn.textContent = 'Import this area as a town';
        }
      }
    },
  };
}
