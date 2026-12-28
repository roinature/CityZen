import { DEFAULT_CULTURE_ID, normalizeCultureId, setCurrencySymbol, type CultureConfig } from '@cityzen/shared';
import { setActiveCultureResidentialFilter } from '../world/ResidentialModels.js';
import { setActiveCultureBillboardFilter } from '../world/BillboardAds.js';
import { setActiveCultureBuildingFilter } from '../world/DLCBuildingModels.js';
import { setActiveCultureVehicleFilter } from '../world/DLCVehicleModels.js';
import { setActiveCultureBoatFilter } from '../world/DLCBoatModels.js';
import { setActiveCultureClothing } from '../world/explore/PlayerWallet.js';

export const MODERN_CULTURE: CultureConfig = {
  id: DEFAULT_CULTURE_ID,
  name: 'Modern (Default)',
  description: 'Contemporary CityZen with full modern infrastructure and vehicles.',
  baseStyle: 'classic',
};

const cultures = new Map<string, CultureConfig>([[DEFAULT_CULTURE_ID, MODERN_CULTURE]]);
let activeCultureId: string = DEFAULT_CULTURE_ID;

const listListeners = new Set<(all: CultureConfig[]) => void>();
const activeListeners = new Set<(active: CultureConfig) => void>();

function notifyList(): void {
  const all = listCultures();
  for (const fn of listListeners) fn(all);
}

function notifyActive(): void {
  const current = getActiveCulture();
  // First, so that whatever redraws counts in the era's own money.
  setCurrencySymbol(current.currencySymbol);
  for (const fn of activeListeners) fn(current);
}

export function listCultures(): CultureConfig[] {
  return [...cultures.values()];
}

export function getCulture(id: string | undefined | null): CultureConfig | undefined {
  if (!id) return undefined;
  return cultures.get(id) ?? cultures.get(normalizeCultureId(id));
}

/** Resolves a town's culture without mutating its saved cultureId (falls back to Modern if the pack is not mounted). */
export function resolveTownCulture(cultureId?: string | null): CultureConfig {
  return getCulture(cultureId) ?? MODERN_CULTURE;
}

export function getActiveCulture(): CultureConfig {
  return cultures.get(activeCultureId) ?? MODERN_CULTURE;
}

export function setActiveCulture(id: string): CultureConfig {
  const next = getCulture(id) ?? MODERN_CULTURE;
  const changed = next.id !== activeCultureId;
  activeCultureId = next.id;
  const scopedId = next.id === DEFAULT_CULTURE_ID ? undefined : next.id;
  setActiveCultureResidentialFilter(scopedId, Boolean(next.exclusiveResidentialModels));
  setActiveCultureBuildingFilter(scopedId);
  setActiveCultureVehicleFilter(scopedId, Boolean(next.exclusiveVehicles));
  setActiveCultureBoatFilter(scopedId, Boolean(next.exclusiveBoats));
  setActiveCultureClothing(scopedId);
  setActiveCultureBillboardFilter(
    scopedId,
    Boolean(next.exclusiveBillboardAds),
    next.rules?.billboards ?? true,
  );
  if (changed) notifyActive();
  return next;
}

export function registerCulture(culture: CultureConfig): void {
  const canonicalId = normalizeCultureId(culture.id);
  if (!canonicalId || canonicalId === DEFAULT_CULTURE_ID) return;
  const normalized: CultureConfig = canonicalId === culture.id ? culture : { ...culture, id: canonicalId };
  cultures.set(canonicalId, normalized);
  notifyList();
  if (activeCultureId === canonicalId) {
    setActiveCultureResidentialFilter(canonicalId, Boolean(normalized.exclusiveResidentialModels));
    setActiveCultureBuildingFilter(canonicalId);
    setActiveCultureVehicleFilter(canonicalId, Boolean(normalized.exclusiveVehicles));
    setActiveCultureBoatFilter(canonicalId, Boolean(normalized.exclusiveBoats));
    setActiveCultureClothing(canonicalId);
    setActiveCultureBillboardFilter(
      canonicalId,
      Boolean(normalized.exclusiveBillboardAds),
      normalized.rules?.billboards ?? true,
    );
    notifyActive();
  }
}

export function unregisterCulture(id: string): void {
  const canonicalId = normalizeCultureId(id);
  if (!canonicalId || canonicalId === DEFAULT_CULTURE_ID || !cultures.delete(canonicalId)) return;
  notifyList();
  if (activeCultureId === canonicalId) {
    activeCultureId = DEFAULT_CULTURE_ID;
    setActiveCultureResidentialFilter(undefined, false);
    setActiveCultureBuildingFilter(undefined);
    setActiveCultureVehicleFilter(undefined, false);
    setActiveCultureBoatFilter(undefined, false);
    setActiveCultureClothing(undefined);
    setActiveCultureBillboardFilter(undefined, false, true);
    notifyActive();
  }
}

export function onCulturesChanged(fn: (all: CultureConfig[]) => void): () => void {
  listListeners.add(fn);
  return () => listListeners.delete(fn);
}

export function onActiveCultureChanged(fn: (active: CultureConfig) => void): () => void {
  activeListeners.add(fn);
  return () => activeListeners.delete(fn);
}
