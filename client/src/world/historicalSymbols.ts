import * as THREE from 'three';

/**
 * User setting controlling Nazi-era visual symbols in 1930s historical scenarios.
 * - 'auto': substitutes symbols in Germany and Austria (de-DE, de-AT, plain de, Europe/Berlin, Europe/Vienna).
 * - 'show': always shows historically accurate symbols.
 * - 'substitute': always swaps Nazi emblems and hate slogans for neutral period substitutes.
 */
export type HistoricalSymbolsSetting = 'auto' | 'show' | 'substitute';

export type HistoricalSymbolMode = 'historical' | 'substitute';

export const DEFAULT_HISTORICAL_SYMBOLS: HistoricalSymbolsSetting = 'auto';

export const HISTORICAL_SYMBOLS_OPTIONS: Record<HistoricalSymbolsSetting, { label: string }> = {
  auto: { label: 'Auto (regional)' },
  show: { label: 'Always show' },
  substitute: { label: 'Always substitute' },
};

export interface LocaleEnvironment {
  languages?: readonly string[];
  language?: string;
  timeZone?: string;
}

export interface HistoricalSymbolAssets {
  mode: HistoricalSymbolMode;
  emblemKind: 'swastika' | 'neutral_disc';
  armbandEmblem: 'swastika' | 'neutral_disc';
  /** Documented 1 April 1933 boycott placard text, or neutral substitute in restricted regions. */
  boycottPlacardLines: readonly string[];
  /** Shop window paint daub text ("JUDE" vs neutral "GESPERRT"). */
  windowDaubText: string;
  /** Whether to draw the painted Star of David on daubed shopfronts. */
  showStarOfDavid: boolean;
  /** Period Litfaßsäule poster lines. */
  litfassPosterLines: readonly string[];
  /** Subtle footer caption on official banners (empty in substitute mode). */
  bannerCaption: string;
}

const RESTRICTED_TZ_RE = /^Europe\/(Berlin|Vienna|Busingen)$/i;
const RESTRICTED_LOCALE_RE = /^de[-_](de|at)(?:$|[-_])/i;
const NON_RESTRICTED_DE_LOCALE_RE = /^de[-_](ch|li|lu|be|it)(?:$|[-_])/i;
const PLAIN_DE_RE = /^de$/i;

function readBrowserEnvironment(): LocaleEnvironment {
  let languages: readonly string[] = [];
  let language: string | undefined;
  if (typeof navigator !== 'undefined') {
    if (Array.isArray(navigator.languages) && navigator.languages.length > 0) {
      languages = navigator.languages;
    }
    if (typeof navigator.language === 'string' && navigator.language) {
      language = navigator.language;
    }
  }
  let timeZone: string | undefined;
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    timeZone = undefined;
  }
  return { languages, language, timeZone };
}

/**
 * Determines whether the environment is in Germany or Austria (where §86a StGB /
 * Verbotsgesetz restrict unconstitutional symbols outside rated historical contexts).
 *
 * Heuristic for plain 'de' (no region subtag):
 * - Substitutes conservatively when only plain 'de' is present, unless an explicit
 *   non-restricted German-speaking locale (e.g. de-CH, de-LI, de-LU) is also present
 *   and the timezone is not Europe/Berlin or Europe/Vienna.
 */
export function isRestrictedHistoricalSymbolRegion(env?: LocaleEnvironment): boolean {
  const resolved = env ?? readBrowserEnvironment();
  if (resolved.timeZone && RESTRICTED_TZ_RE.test(resolved.timeZone.trim())) {
    return true;
  }
  const tags: string[] = [];
  if (resolved.languages?.length) {
    for (const tag of resolved.languages) {
      if (tag && typeof tag === 'string') tags.push(tag.trim());
    }
  }
  if (resolved.language && !tags.includes(resolved.language.trim())) {
    tags.push(resolved.language.trim());
  }
  let hasPlainDe = false;
  let hasNonRestrictedDe = false;
  for (const tag of tags) {
    if (RESTRICTED_LOCALE_RE.test(tag)) return true;
    if (NON_RESTRICTED_DE_LOCALE_RE.test(tag)) hasNonRestrictedDe = true;
    else if (PLAIN_DE_RE.test(tag)) hasPlainDe = true;
  }
  return hasPlainDe && !hasNonRestrictedDe;
}

export function normalizeHistoricalSymbolsSetting(value: unknown): HistoricalSymbolsSetting {
  if (value === 'auto' || value === 'show' || value === 'substitute') return value;
  return DEFAULT_HISTORICAL_SYMBOLS;
}

export function shouldSubstituteHistoricalSymbols(
  setting: HistoricalSymbolsSetting,
  env?: LocaleEnvironment,
): boolean {
  if (setting === 'substitute') return true;
  if (setting === 'show') return false;
  return isRestrictedHistoricalSymbolRegion(env);
}

export function resolveHistoricalSymbolMode(
  setting: HistoricalSymbolsSetting,
  env?: LocaleEnvironment,
): HistoricalSymbolMode {
  return shouldSubstituteHistoricalSymbols(setting, env) ? 'substitute' : 'historical';
}

const HISTORICAL_ASSETS: HistoricalSymbolAssets = Object.freeze({
  mode: 'historical',
  emblemKind: 'swastika',
  armbandEmblem: 'swastika',
  boycottPlacardLines: Object.freeze(['DEUTSCHE!', 'WEHRT EUCH!', 'KAUFT NICHT', 'BEI JUDEN!']),
  windowDaubText: 'JUDE',
  showStarOfDavid: true,
  litfassPosterLines: Object.freeze(['1. APRIL 1933', 'BOYKOTT', 'DEUTSCHE!', 'KAUFT NICHT', 'BEI JUDEN!']),
  bannerCaption: '',
});

const SUBSTITUTE_ASSETS: HistoricalSymbolAssets = Object.freeze({
  mode: 'substitute',
  emblemKind: 'neutral_disc',
  armbandEmblem: 'neutral_disc',
  boycottPlacardLines: Object.freeze(['BOYKOTT', '1. APRIL 1933', 'GESCHÄFT', 'GESPERRT']),
  windowDaubText: 'GESPERRT',
  showStarOfDavid: false,
  litfassPosterLines: Object.freeze(['1. APRIL 1933', 'BEKANNTMACHUNG', 'GESCHÄFTE', 'GESPERRT']),
  bannerCaption: '',
});

/** Single centralized resolver for every Nazi-era symbol and slogan asset. */
export function resolveHistoricalSymbolAssets(
  setting: HistoricalSymbolsSetting = currentSetting,
  env?: LocaleEnvironment,
): HistoricalSymbolAssets {
  return shouldSubstituteHistoricalSymbols(setting, env) ? SUBSTITUTE_ASSETS : HISTORICAL_ASSETS;
}

// Module-level active setting + listeners so renderers refresh live on change.
let currentSetting: HistoricalSymbolsSetting = DEFAULT_HISTORICAL_SYMBOLS;
const listeners = new Set<(setting: HistoricalSymbolsSetting) => void>();

export function getHistoricalSymbolsSetting(): HistoricalSymbolsSetting {
  return currentSetting;
}

export function setHistoricalSymbolsSetting(setting: HistoricalSymbolsSetting): void {
  const next = normalizeHistoricalSymbolsSetting(setting);
  if (next === currentSetting) return;
  currentSetting = next;
  for (const listener of listeners) listener(next);
}

export function onHistoricalSymbolsChanged(listener: (setting: HistoricalSymbolsSetting) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// ---------------------------------------------------------------------------
// Procedural texture generators (browser Canvas2D with safe headless fallback)
// ---------------------------------------------------------------------------

function makeCanvas(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  return { canvas, ctx };
}

function makeFallbackTexture(r: number, g: number, b: number, a = 255): THREE.DataTexture {
  const data = new Uint8Array([r, g, b, a]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Draws either the rotated historical swastika or the neutral substitute emblem
 * (plain black ring & disc) centered at (cx, cy) inside a white disc of radius `discR`.
 */
export function drawEmblemOnContext(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  discR: number,
  emblemKind: HistoricalSymbolAssets['emblemKind'],
): void {
  // White circular field
  ctx.save();
  ctx.fillStyle = '#f2efe6';
  ctx.beginPath();
  ctx.arc(cx, cy, discR, 0, Math.PI * 2);
  ctx.fill();

  ctx.translate(cx, cy);
  if (emblemKind === 'swastika') {
    ctx.rotate(Math.PI / 4);
    const arm = discR * 0.66;
    const thick = discR * 0.19;
    ctx.fillStyle = '#141414';
    // Central cross bars
    ctx.fillRect(-arm, -thick / 2, arm * 2, thick);
    ctx.fillRect(-thick / 2, -arm, thick, arm * 2);
    // Four clockwise outer hooks
    ctx.fillRect(0, -arm, arm, thick);
    ctx.fillRect(arm - thick, 0, thick, arm);
    ctx.fillRect(-arm, arm - thick, arm, thick);
    ctx.fillRect(-arm, -arm, thick, arm);
  } else {
    // Neutral substitute: stark black concentric ring & solid center disc
    ctx.strokeStyle = '#181818';
    ctx.lineWidth = discR * 0.16;
    ctx.beginPath();
    ctx.arc(0, 0, discR * 0.62, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#181818';
    ctx.beginPath();
    ctx.arc(0, 0, discR * 0.3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function createBannerTexture(assets: HistoricalSymbolAssets, vertical = true): THREE.Texture {
  const w = vertical ? 128 : 256;
  const h = vertical ? 384 : 160;
  const surface = makeCanvas(w, h);
  if (!surface) return makeFallbackTexture(172, 26, 26);
  const { canvas, ctx } = surface;

  // Crimson cloth field with subtle vertical weave
  ctx.fillStyle = '#a81818';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(0,0,0,0.08)';
  for (let i = 0; i < w; i += 6) ctx.fillRect(i, 0, 2, h);

  // Dark border trim
  ctx.strokeStyle = '#5a0e0e';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, w - 4, h - 4);

  const cx = w / 2;
  const cy = vertical ? h * 0.36 : h * 0.5;
  const discR = vertical ? w * 0.36 : h * 0.34;
  drawEmblemOnContext(ctx, cx, cy, discR, assets.emblemKind);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createArmbandTexture(assets: HistoricalSymbolAssets): THREE.Texture {
  const surface = makeCanvas(128, 64);
  if (!surface) return makeFallbackTexture(176, 28, 28);
  const { canvas, ctx } = surface;
  ctx.fillStyle = '#b41c1c';
  ctx.fillRect(0, 0, 128, 64);
  drawEmblemOnContext(ctx, 64, 32, 23, assets.armbandEmblem);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createBoycottPlacardTexture(assets: HistoricalSymbolAssets): THREE.Texture {
  const surface = makeCanvas(256, 320);
  if (!surface) return makeFallbackTexture(230, 218, 194);
  const { canvas, ctx } = surface;

  // Weathered paper board
  ctx.fillStyle = '#e7ddc4';
  ctx.fillRect(0, 0, 256, 320);
  ctx.strokeStyle = '#1d1b18';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 240, 304);

  // Red header stripe
  ctx.fillStyle = '#a81c1c';
  ctx.fillRect(14, 14, 228, 52);
  ctx.fillStyle = '#f5f0e2';
  ctx.font = 'bold 28px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(assets.boycottPlacardLines[0] ?? 'BOYKOTT', 128, 42);

  // Remaining lines in stark black poster type
  ctx.fillStyle = '#151412';
  const rest = assets.boycottPlacardLines.slice(1);
  const startY = 112;
  const stepY = 58;
  rest.forEach((line, idx) => {
    ctx.font = idx === rest.length - 1 ? 'bold 30px Georgia, serif' : 'bold 26px Georgia, serif';
    ctx.fillText(line, 128, startY + idx * stepY, 216);
  });

  // Small emblem badge at bottom
  drawEmblemOnContext(ctx, 128, 278, 20, assets.emblemKind);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createWindowDaubTexture(assets: HistoricalSymbolAssets): THREE.Texture {
  const surface = makeCanvas(256, 192);
  if (!surface) return makeFallbackTexture(210, 198, 165, 220);
  const { canvas, ctx } = surface;

  // Semi-transparent glass backing with grime
  ctx.fillStyle = 'rgba(26, 34, 42, 0.55)';
  ctx.fillRect(0, 0, 256, 192);
  ctx.strokeStyle = 'rgba(220, 224, 230, 0.25)';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 248, 184);

  // Rough white/yellow paint strokes
  ctx.strokeStyle = '#efe08a';
  ctx.fillStyle = '#efe08a';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (assets.showStarOfDavid) {
    // Painted Star of David on right half
    const cx = 192;
    const cy = 96;
    const r = 42;
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const a = -Math.PI / 2 + (i * Math.PI * 2) / 3;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();

    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const a = Math.PI / 2 + (i * Math.PI * 2) / 3;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
  } else {
    // Neutral painted X
    ctx.beginPath();
    ctx.moveTo(162, 62);
    ctx.lineTo(222, 130);
    ctx.moveTo(222, 62);
    ctx.lineTo(162, 130);
    ctx.stroke();
  }

  // Hand-daubed word on left
  ctx.save();
  ctx.translate(84, 102);
  ctx.rotate(-0.08);
  ctx.font = 'bold 42px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(assets.windowDaubText, 0, 0, 138);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createLitfassPosterTexture(assets: HistoricalSymbolAssets): THREE.Texture {
  const surface = makeCanvas(512, 256);
  if (!surface) return makeFallbackTexture(214, 200, 174);
  const { canvas, ctx } = surface;

  // Paper collage around cylinder
  ctx.fillStyle = '#d7ccb4';
  ctx.fillRect(0, 0, 512, 256);

  // Panel 1: 1930s Hamburg theatre / concert poster (period flavour)
  ctx.fillStyle = '#25394f';
  ctx.fillRect(10, 18, 148, 220);
  ctx.fillStyle = '#e8d8b0';
  ctx.font = 'bold 18px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('HAMBURG', 84, 54);
  ctx.font = 'bold 15px Georgia, serif';
  ctx.fillText('STADTTHEATER', 84, 86);
  ctx.fillStyle = '#d48a46';
  ctx.fillRect(28, 106, 112, 4);
  ctx.fillStyle = '#f2ead4';
  ctx.font = '13px Georgia, serif';
  ctx.fillText('ABENDVORSTELLUNG', 84, 136);
  ctx.fillText('19:30 UHR', 84, 162);

  // Panel 2: Official boycott / notice placard (routed through resolver)
  ctx.fillStyle = '#efe5cc';
  ctx.fillRect(172, 18, 168, 220);
  ctx.fillStyle = '#a81c1c';
  ctx.fillRect(172, 18, 168, 42);
  ctx.fillStyle = '#f5f0e2';
  ctx.font = 'bold 16px Georgia, serif';
  ctx.fillText(assets.litfassPosterLines[0] ?? '1. APRIL 1933', 256, 44);
  ctx.fillStyle = '#181614';
  assets.litfassPosterLines.slice(1).forEach((line, idx) => {
    ctx.font = idx === 0 ? 'bold 20px Georgia, serif' : 'bold 15px Georgia, serif';
    ctx.fillText(line, 256, 86 + idx * 30, 152);
  });
  drawEmblemOnContext(ctx, 256, 212, 18, assets.emblemKind);

  // Panel 3: Reichsbahn timetable poster
  ctx.fillStyle = '#3b4a3e';
  ctx.fillRect(354, 18, 148, 220);
  ctx.fillStyle = '#e7dec5';
  ctx.font = 'bold 16px Georgia, serif';
  ctx.fillText('REICHSBAHN', 428, 56);
  ctx.font = '14px Georgia, serif';
  ctx.fillText('FAHRPLAN 1933', 428, 90);
  ctx.fillText('DAMMTOR - HBF', 428, 132);
  ctx.fillText('ALTONA - TRIEST', 428, 162);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function createStationSignTexture(): THREE.Texture {
  const surface = makeCanvas(512, 128);
  if (!surface) return makeFallbackTexture(28, 42, 66);
  const { canvas, ctx } = surface;

  // Classic German enamelled dark-blue & cream Reichsbahn station board
  ctx.fillStyle = '#1a2b44';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#ece5d2';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 112);

  ctx.fillStyle = '#f2ebd9';
  ctx.font = 'bold 34px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('HAMBURG DAMMTOR', 256, 48);
  ctx.font = 'bold 18px Georgia, serif';
  ctx.fillStyle = '#d4c8a6';
  ctx.fillText('DEUTSCHE REICHSBAHN', 256, 92);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export const GERMANY_PROLOGUE_SCENARIO_ID = 'early-israel-1933-1950-prologue';
export const GERMANY_PROLOGUE_BOYCOTT_EVENT_ID = 'early-israel-1933-1950-prologue-boycott';
export const GERMANY_PROLOGUE_KRISTALLNACHT_EVENT_ID = 'early-israel-1933-1950-prologue-kristallnacht';

export interface ProloguePhase {
  active: boolean;
  boycott: boolean;
  kristallnacht: boolean;
}

/** Resolves which visual set-dressing phases are active for the current city state. */
export function resolveProloguePhase(state: {
  clock?: { gameYear?: number };
  historyProgress?: {
    scenarioId?: string;
    triggeredEventIds?: string[];
    completedMissionIds?: string[];
  };
}): ProloguePhase {
  const progress = state.historyProgress;
  if (progress?.scenarioId !== GERMANY_PROLOGUE_SCENARIO_ID) {
    return { active: false, boycott: false, kristallnacht: false };
  }
  const triggered = new Set(progress.triggeredEventIds ?? []);
  const completed = new Set(progress.completedMissionIds ?? []);
  const year = state.clock?.gameYear ?? 1;
  const boycott =
    triggered.has(GERMANY_PROLOGUE_BOYCOTT_EVENT_ID) ||
    completed.has('early-israel-1933-1950-prologue-m1') ||
    year >= 2;
  const kristallnacht =
    triggered.has(GERMANY_PROLOGUE_KRISTALLNACHT_EVENT_ID) ||
    completed.has('early-israel-1933-1950-prologue-m3') ||
    year >= 6;
  return { active: true, boycott, kristallnacht };
}
