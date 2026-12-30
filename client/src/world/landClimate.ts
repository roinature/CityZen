import * as THREE from 'three';
import { TEMPERATE_CLIMATE, siteDatum, type Climate, type ClimateGround, type SiteId } from '@cityzen/shared';

/**
 * The climate of the land on screen. Everything that paints or plants the land
 * reads it from here, so a region and its surroundings always agree.
 */

type RGB = readonly [number, number, number];

const TEMPERATE_MEADOW = rgb(TEMPERATE_CLIMATE.ground.meadow);

let climate = TEMPERATE_CLIMATE;
let key = JSON.stringify(TEMPERATE_CLIMATE);
let ground = groundRgb(climate);

function rgb(hex: string): RGB {
  const value = parseInt(hex.slice(1), 16);
  return [value >> 16, (value >> 8) & 255, value & 255];
}

function groundRgb({ ground: colors }: Climate): Record<keyof ClimateGround, RGB> {
  return {
    meadow: rgb(colors.meadow), lush: rgb(colors.lush), dry: rgb(colors.dry), forestFloor: rgb(colors.forestFloor),
    rock: rgb(colors.rock), sand: rgb(colors.sand), sea: rgb(colors.sea), snow: rgb(colors.snow),
  };
}

/** Change the climate of the land on screen. Returns whether it is a different one, and the land needs drawing again. */
export function setLandClimate(next: Climate): boolean {
  const nextKey = JSON.stringify(next);
  if (nextKey === key) return false;
  climate = next;
  key = nextKey;
  ground = groundRgb(next);
  return true;
}

/** What turns ground drawn in a temperate meadow's green into this climate's meadow: multiply its colour by this. */
export function landTint(color: THREE.Color): THREE.Color {
  const [r, g, b] = ground.meadow;
  const [tr, tg, tb] = TEMPERATE_MEADOW;
  color.setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
  const from = new THREE.Color().setRGB(tr / 255, tg / 255, tb / 255, THREE.SRGBColorSpace);
  return color.setRGB(color.r / from.r, color.g / from.g, color.b / from.b);
}

/** The elevation, in metres, above which snow lies on a site's land; Infinity where none does. */
export function snowElevation(siteId: SiteId): number {
  return climate.snowLine === null ? Infinity : siteDatum(siteId) + climate.snowLine;
}

export const landClimate = (): Climate => climate;
/** Tells climates apart, for caches of what was drawn with one. */
export const landClimateKey = (): string => key;
/** The land's colours as sRGB bytes. */
export const landGround = (): Record<keyof ClimateGround, RGB> => ground;
