import {
  DEFAULT_CULTURE_ID,
  normalizeCultureId,
  resolveCultureEnvironment,
  type CultureColorValue,
  type CultureConfig,
} from '@cityzen/shared';

/**
 * Mixed-era worlds: every town keeps its own culture, so the world layer (distant
 * town impostors, World Map pins and cards, town labels) reads each town's era from
 * its saved cultureId. Everything here is derived from the CultureConfig's palette,
 * rules and environment, never from a particular culture id.
 */

/** The part of a culture these helpers read. */
export type EraCulture = Pick<CultureConfig, 'id' | 'name' | 'eraLabel' | 'palette' | 'rules' | 'environment' | 'baseStyle'>;

/** Looks a saved cultureId up among the mounted cultures (undefined when its pack is not mounted). */
export type CultureLookup = (cultureId: string | undefined | null) => EraCulture | undefined;

// Built-in Modern colours (CityStyle "classic"), used when a culture sets no palette of its own.
const MODERN = {
  houses: [0xf2ede4, 0xe8d9c0, 0xd6e0e6, 0xf0e0d0],
  apartments: [0xd4c6b6, 0xc99c82, 0xb87e66],
  downtown: [0xc9d3dc, 0xa9b8c6, 0xd8d2c4],
  flatRoof: 0x4f545c,
  houseRoofs: [0x4f545c, 0x6d5f58, 0x7a5548],
  paint: 0xe9e8e0,
  centreLine: 0xe3b138,
  concrete: 0xa4acb6,
};

export function parseEraColor(value: CultureColorValue | undefined, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, Math.min(0xffffff, Math.trunc(value)));
  if (typeof value === 'string') {
    const cleaned = value.trim().replace(/^#|^0x/i, '');
    if (/^[0-9a-f]{6}$/i.test(cleaned)) return Number.parseInt(cleaned, 16);
  }
  return fallback;
}

function parseList(values: readonly CultureColorValue[] | undefined, fallback: readonly number[]): number[] {
  if (!Array.isArray(values) || !values.length) return [...fallback];
  return values.map((v, i) => parseEraColor(v, fallback[i % fallback.length]));
}

/** Average of colours in linear-ish RGB, so a palette reads as one tone from afar. */
export function averageColor(colors: readonly number[]): number {
  if (!colors.length) return 0xffffff;
  let r = 0, g = 0, b = 0;
  for (const c of colors) {
    r += ((c >> 16) & 255) ** 2;
    g += ((c >> 8) & 255) ** 2;
    b += (c & 255) ** 2;
  }
  const n = colors.length;
  return (Math.round(Math.sqrt(r / n)) << 16) | (Math.round(Math.sqrt(g / n)) << 8) | Math.round(Math.sqrt(b / n));
}

/** Mixes colour `a` toward colour `b` by `t` (0..1). */
export function mixColor(a: number, b: number, t: number): number {
  const k = Math.max(0, Math.min(1, t));
  const ch = (shift: number) => Math.round(((a >> shift) & 255) * (1 - k) + ((b >> shift) & 255) * k);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

function luminance(c: number): number {
  return (0.2126 * ((c >> 16) & 255) + 0.7152 * ((c >> 8) & 255) + 0.0722 * (c & 255)) / 255;
}

function saturation(c: number): number {
  const r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  return max === 0 ? 0 : (max - min) / max;
}

export interface ImpostorPalette {
  /** Wall tone of the era's buildings. */
  wall: number;
  /** Roof tone: pitched-roof eras use their house roofs, flat-roof eras their flat roof. */
  roof: number;
  /** Era accent (paint / lane colour), used for trims and night glow. */
  accent: number;
  /** Plinths and plain solids. */
  concrete: number;
  /** Colour the lit windows glow at night. */
  windowGlow: number;
  pitchedRoofs: boolean;
  /** Walls with a few small unglazed openings rather than rows of glass: eras from before electricity. */
  plainWalls: boolean;
  /** Era height cap in cells, when the culture sets one. */
  maxBuildingHeight?: number;
  underwater: boolean;
  /**
   * How strongly a distant town's own building colours are pulled toward this palette
   * (0 = leave as drawn, for Modern and towns with no era).
   */
  tint: number;
}

/** The distant-view palette of a culture, from its palette, rules and environment. */
export function resolveImpostorPalette(culture?: EraCulture | null): ImpostorPalette {
  const p = culture?.palette;
  const rules = culture?.rules;
  const pitchedRoofs = Boolean(rules?.pitchedRoofs);
  const underwater = resolveCultureEnvironment(culture ?? null).mode === 'underwater';
  const wall = averageColor([
    ...parseList(p?.houses, MODERN.houses),
    ...parseList(p?.apartments, MODERN.apartments),
    ...parseList(p?.downtown, MODERN.downtown),
  ]);
  const roof = pitchedRoofs
    ? averageColor(parseList(p?.houseRoofs, MODERN.houseRoofs))
    : parseEraColor(p?.flatRoof, averageColor(parseList(p?.houseRoofs, [MODERN.flatRoof])));
  const paint = parseEraColor(p?.paint, MODERN.paint);
  const centreLine = parseEraColor(p?.centreLine, MODERN.centreLine);
  // The more colourful of the era's paint and centre line is its accent.
  const accent = saturation(centreLine) > saturation(paint) + 0.15 ? centreLine : paint;
  const concrete = parseEraColor(p?.concrete, MODERN.concrete);
  // Neon-style accents (bright and saturated) colour the night windows; otherwise warm lamplight.
  const neon = saturation(accent) > 0.45 && luminance(accent) > 0.35;
  const isModern = !culture || (!p && normalizeCultureId(culture.id) === DEFAULT_CULTURE_ID);
  return {
    wall,
    roof,
    accent,
    concrete,
    windowGlow: underwater ? mixColor(accent, 0x66f0ff, 0.5) : neon ? accent : 0xffc27a,
    pitchedRoofs,
    plainWalls: rules?.requiresPower === false,
    ...(typeof rules?.maxBuildingHeight === 'number' ? { maxBuildingHeight: rules.maxBuildingHeight } : {}),
    underwater,
    tint: isModern ? 0 : 0.78,
  };
}

/** A short key that changes whenever the distant palette would look different. */
export function impostorPaletteKey(palette: ImpostorPalette): string {
  return [palette.wall, palette.roof, palette.accent, palette.concrete, palette.windowGlow, palette.tint, Number(palette.pitchedRoofs), Number(palette.plainWalls)].join(':');
}

/**
 * Pulls one of a distant town's building colours toward its era palette, keeping a
 * little of the building's own variation so the skyline does not go flat.
 */
export function tintImpostorColor(color: number, target: number, tint: number): number {
  return tint <= 0 ? color : mixColor(color, target, tint);
}

export interface EraBadge {
  /** The era as shown on the map, e.g. "Pax Romana", "Modern", or a saved id whose pack is not mounted. */
  label: string;
  /** CSS colour of the era's accent dot/border. */
  accent: string;
  /** The culture the badge was resolved from, or null when the saved pack is not mounted. */
  cultureId: string | null;
  mounted: boolean;
}

function hex(c: number): string {
  return `#${c.toString(16).padStart(6, '0')}`;
}

/** Turns a saved id like "cityzen-rome:imperial-rome" into "Imperial Rome". */
export function prettifyCultureId(cultureId: string): string {
  const id = normalizeCultureId(cultureId);
  const words = id.split(/[-_\s]+/).filter(Boolean);
  return words.length ? words.map(w => w[0].toUpperCase() + w.slice(1)).join(' ') : id;
}

/**
 * The era badge for a town's saved cultureId. Missing ids are Modern; an id whose
 * pack is not mounted locally keeps its own name (prettified) rather than pretending to be Modern.
 */
export function resolveEraBadge(cultureId: string | undefined | null, lookup: CultureLookup): EraBadge {
  const modernAccent = hex(averageColor(MODERN.houseRoofs));
  if (!cultureId || !cultureId.trim() || normalizeCultureId(cultureId) === DEFAULT_CULTURE_ID) {
    return { label: 'Modern', accent: modernAccent, cultureId: DEFAULT_CULTURE_ID, mounted: true };
  }
  const culture = lookup(cultureId);
  if (!culture) {
    return { label: prettifyCultureId(cultureId), accent: '#8a939c', cultureId: null, mounted: false };
  }
  if (normalizeCultureId(culture.id) === DEFAULT_CULTURE_ID) {
    return { label: 'Modern', accent: modernAccent, cultureId: DEFAULT_CULTURE_ID, mounted: true };
  }
  const palette = resolveImpostorPalette(culture);
  // Badge accent: the era's accent when it is colourful, else its roof tone.
  const accent = saturation(palette.accent) > 0.3 ? palette.accent : palette.roof;
  return {
    label: culture.eraLabel?.trim() || culture.name,
    accent: hex(accent),
    cultureId: culture.id,
    mounted: true,
  };
}
