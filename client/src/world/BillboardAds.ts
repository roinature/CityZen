import * as THREE from 'three';

/** Maximum number of distinct billboard ads packed into the live GPU atlas. */
export const MAX_BILLBOARD_SLOTS = 32;

/** Built-in fictional brand billboard images served from `public/textures/billboards/`. */
export const BUILTIN_BILLBOARD_ADS = [
  'solaris.webp',
  'chronos.webp',
  'aerovista.webp',
  'veloce.webp',
  'roastcraft.webp',
  'lumina.webp',
  'orbital.webp',
] as const;

export interface DLCBillboardAdSpec {
  id: string;
  url: string;
  /** When set, this ad only appears when the matching culture is active. */
  cultureId?: string;
  /** When true on a global DLC ad, suppresses built-in ads so the DLC replaces them. */
  exclusive?: boolean;
}

export interface BillboardUniforms {
  uBillboardAtlas: { value: THREE.Texture };
  uBillboardGrid: { value: THREE.Vector2 };
  uBillboardCount: { value: number };
  uBillboardsEnabled: { value: number };
  uBillboardAspects: { value: Float32Array };
}

const dlcBillboardAds = new Map<string, DLCBillboardAdSpec>();
const billboardChangeListeners = new Set<() => void>();

let activeCultureFilter: string | undefined;
let exclusiveCultureMode = false;
let billboardsEnabled = true;

// Cached loaded HTMLImageElements keyed by resolved URL.
const imageCache = new Map<string, HTMLImageElement>();
const imagePending = new Set<string>();
const imageFailed = new Set<string>();

let fallbackTexture: THREE.DataTexture | null = null;
let activeAtlasTexture: THREE.CanvasTexture | null = null;
let sharedUniforms: BillboardUniforms | null = null;
let atlasInitialized = false;
let atlasVersion = 0;

function baseUrl(): string {
  try {
    const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL;
    return typeof base === 'string' ? base : './';
  } catch {
    return './';
  }
}

export function getBuiltinBillboardAdUrls(): string[] {
  const base = baseUrl();
  const prefix = base.endsWith('/') ? base : `${base}/`;
  return BUILTIN_BILLBOARD_ADS.map(name => `${prefix}textures/billboards/${name}`);
}

function notifyBillboardChange(): void {
  for (const fn of billboardChangeListeners) fn();
}

export function onBillboardAdsChanged(fn: () => void): () => void {
  billboardChangeListeners.add(fn);
  return () => billboardChangeListeners.delete(fn);
}

/** Register a DLC-provided billboard ad image URL (global or culture-scoped). */
export function registerDLCBillboardAd(
  id: string,
  url: string,
  options: { cultureId?: string; exclusive?: boolean } = {},
): void {
  dlcBillboardAds.set(id, {
    id,
    url,
    cultureId: options.cultureId,
    exclusive: Boolean(options.exclusive),
  });
  refreshBillboardAtlas();
  notifyBillboardChange();
}

/** Unregister a previously registered DLC billboard ad. */
export function unregisterDLCBillboardAd(id: string): void {
  if (!dlcBillboardAds.delete(id)) return;
  refreshBillboardAtlas();
  notifyBillboardChange();
}

/**
 * Updates the active culture filter for billboards.
 * Called by `cultureRegistry` whenever the active culture switches or updates.
 */
export function setActiveCultureBillboardFilter(
  cultureId: string | undefined,
  exclusive = false,
  enabled = true,
): void {
  activeCultureFilter = cultureId;
  exclusiveCultureMode = Boolean(cultureId && exclusive);
  billboardsEnabled = enabled;
  if (sharedUniforms) {
    sharedUniforms.uBillboardsEnabled.value = billboardsEnabled ? 1.0 : 0.0;
  }
  refreshBillboardAtlas();
  notifyBillboardChange();
}

export function areBillboardsEnabled(): boolean {
  return billboardsEnabled;
}

export function isExclusiveCultureBillboardMode(): boolean {
  return exclusiveCultureMode;
}

/**
 * Returns the ordered list of billboard ad URLs currently active for rendering,
 * respecting `billboardsEnabled`, culture-scoped ads, and exclusive override modes.
 */
export function getActiveBillboardAdUrls(
  cultureId: string | undefined = activeCultureFilter,
): string[] {
  if (!billboardsEnabled) return [];

  const cultureUrls: string[] = [];
  const globalUrls: string[] = [];
  let hasExclusiveGlobal = false;

  for (const spec of dlcBillboardAds.values()) {
    if (spec.cultureId) {
      if (cultureId && spec.cultureId === cultureId) {
        cultureUrls.push(spec.url);
      }
    } else {
      globalUrls.push(spec.url);
      if (spec.exclusive) hasExclusiveGlobal = true;
    }
  }

  let combined: string[];
  if (cultureId && exclusiveCultureMode && cultureUrls.length > 0) {
    combined = cultureUrls;
  } else if (hasExclusiveGlobal && globalUrls.length > 0) {
    combined = [...cultureUrls, ...globalUrls];
  } else {
    combined = [...getBuiltinBillboardAdUrls(), ...globalUrls, ...cultureUrls];
  }

  // Deduplicate while preserving order and cap to shader uniform capacity.
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const url of combined) {
    if (seen.has(url)) continue;
    seen.add(url);
    unique.push(url);
    if (unique.length >= MAX_BILLBOARD_SLOTS) break;
  }
  return unique;
}

function getFallbackTexture(): THREE.DataTexture {
  if (!fallbackTexture) {
    const data = new Uint8Array([20, 24, 34, 255]);
    fallbackTexture = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
    fallbackTexture.colorSpace = THREE.SRGBColorSpace;
    fallbackTexture.needsUpdate = true;
  }
  return fallbackTexture;
}

/**
 * Returns the shared shader uniforms used by `CityBuildings` facade materials.
 * Updating the atlas automatically updates all existing building meshes live.
 */
export function getBillboardUniforms(): BillboardUniforms {
  if (!sharedUniforms) {
    const aspects = new Float32Array(MAX_BILLBOARD_SLOTS);
    aspects.fill(1.0);
    sharedUniforms = {
      uBillboardAtlas: { value: getFallbackTexture() },
      uBillboardGrid: { value: new THREE.Vector2(1, 1) },
      uBillboardCount: { value: 0 },
      uBillboardsEnabled: { value: billboardsEnabled ? 1.0 : 0.0 },
      uBillboardAspects: { value: aspects },
    };
  }
  if (!atlasInitialized) {
    atlasInitialized = true;
    refreshBillboardAtlas();
  }
  return sharedUniforms;
}

function loadBillboardImage(url: string, version: number): void {
  if (typeof Image === 'undefined') return;
  if (imageCache.has(url) || imagePending.has(url) || imageFailed.has(url)) return;
  imagePending.add(url);
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    imagePending.delete(url);
    imageCache.set(url, img);
    if (version === atlasVersion) {
      rebuildCanvasAtlas();
    } else {
      // Active list changed while loading; rebuild if still needed.
      if (getActiveBillboardAdUrls().includes(url)) {
        rebuildCanvasAtlas();
      }
    }
  };
  img.onerror = () => {
    imagePending.delete(url);
    imageFailed.add(url);
  };
  img.src = url;
}

function rebuildCanvasAtlas(): void {
  if (!sharedUniforms) return;
  sharedUniforms.uBillboardsEnabled.value = billboardsEnabled ? 1.0 : 0.0;

  if (!billboardsEnabled || typeof document === 'undefined') {
    sharedUniforms.uBillboardCount.value = 0;
    return;
  }

  const urls = getActiveBillboardAdUrls();
  const loaded: HTMLImageElement[] = [];
  for (const url of urls) {
    const img = imageCache.get(url);
    if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
      loaded.push(img);
    }
  }

  if (loaded.length === 0) {
    sharedUniforms.uBillboardCount.value = 0;
    return;
  }

  const count = Math.min(loaded.length, MAX_BILLBOARD_SLOTS);
  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);
  const cellSize = Math.max(128, Math.min(512, Math.floor(2048 / Math.max(cols, rows))));

  const canvas = document.createElement('canvas');
  canvas.width = cols * cellSize;
  canvas.height = rows * cellSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#0e1118';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const aspects = sharedUniforms.uBillboardAspects.value;
  aspects.fill(1.0);

  for (let i = 0; i < count; i++) {
    const img = loaded[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    // Draw full-bleed into the atlas cell and pass natural aspect ratio to the shader
    // so the shader performs exact single-pass cover-crop with zero double-cropping.
    ctx.drawImage(img, col * cellSize, row * cellSize, cellSize, cellSize);
    aspects[i] = img.naturalWidth / img.naturalHeight;
  }

  const nextTex = new THREE.CanvasTexture(canvas);
  nextTex.colorSpace = THREE.SRGBColorSpace;
  nextTex.flipY = true;
  nextTex.generateMipmaps = true;
  nextTex.minFilter = THREE.LinearMipmapLinearFilter;
  nextTex.magFilter = THREE.LinearFilter;
  nextTex.wrapS = THREE.ClampToEdgeWrapping;
  nextTex.wrapT = THREE.ClampToEdgeWrapping;
  nextTex.anisotropy = 4;
  nextTex.needsUpdate = true;

  const prevTex = activeAtlasTexture;
  activeAtlasTexture = nextTex;
  sharedUniforms.uBillboardAtlas.value = nextTex;
  sharedUniforms.uBillboardGrid.value.set(cols, rows);
  sharedUniforms.uBillboardCount.value = count;
  if (prevTex) prevTex.dispose();
}

/** Triggers loading of any uncached active billboard images and refreshes the GPU atlas. */
export function refreshBillboardAtlas(): void {
  atlasVersion++;
  const version = atlasVersion;
  if (!sharedUniforms) return;
  sharedUniforms.uBillboardsEnabled.value = billboardsEnabled ? 1.0 : 0.0;
  if (!billboardsEnabled) {
    sharedUniforms.uBillboardCount.value = 0;
    return;
  }
  const urls = getActiveBillboardAdUrls();
  for (const url of urls) {
    loadBillboardImage(url, version);
  }
  rebuildCanvasAtlas();
}
