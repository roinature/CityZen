import { DEFAULT_CULTURE_ID, setCurrencySymbol, type CultureConfig } from '@cityzen/shared';
import { setActiveCultureResidentialFilter } from '../world/ResidentialModels.js';
import { setActiveCultureBillboardFilter } from '../world/BillboardAds.js';
import { setActiveCultureBuildingFilter } from '../world/DLCBuildingModels.js';
import { setActiveCultureVehicleFilter } from '../world/DLCVehicleModels.js';
import { setActiveCultureBoatFilter } from '../world/DLCBoatModels.js';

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

export function getCulture(id: string): CultureConfig | undefined {
  return cultures.get(id);
}

export function getActiveCulture(): CultureConfig {
  return cultures.get(activeCultureId) ?? MODERN_CULTURE;
}

export function setActiveCulture(id: string): CultureConfig {
  const next = cultures.get(id) ?? MODERN_CULTURE;
  const changed = next.id !== activeCultureId;
  activeCultureId = next.id;
  const scopedId = next.id === DEFAULT_CULTURE_ID ? undefined : next.id;
  setActiveCultureResidentialFilter(scopedId, Boolean(next.exclusiveResidentialModels));
  setActiveCultureBuildingFilter(scopedId);
  setActiveCultureVehicleFilter(scopedId, Boolean(next.exclusiveVehicles));
  setActiveCultureBoatFilter(scopedId, Boolean(next.exclusiveBoats));
  setActiveCultureBillboardFilter(
    scopedId,
    Boolean(next.exclusiveBillboardAds),
    next.rules?.billboards ?? true,
  );
  if (changed) notifyActive();
  return next;
}

export function registerCulture(culture: CultureConfig): void {
  if (!culture.id || culture.id === DEFAULT_CULTURE_ID) return;
  cultures.set(culture.id, culture);
  notifyList();
  if (activeCultureId === culture.id) {
    setActiveCultureResidentialFilter(culture.id, Boolean(culture.exclusiveResidentialModels));
    setActiveCultureBuildingFilter(culture.id);
    setActiveCultureVehicleFilter(culture.id, Boolean(culture.exclusiveVehicles));
    setActiveCultureBoatFilter(culture.id, Boolean(culture.exclusiveBoats));
    setActiveCultureBillboardFilter(
      culture.id,
      Boolean(culture.exclusiveBillboardAds),
      culture.rules?.billboards ?? true,
    );
    notifyActive();
  }
}

export function unregisterCulture(id: string): void {
  if (!id || id === DEFAULT_CULTURE_ID || !cultures.delete(id)) return;
  notifyList();
  if (activeCultureId === id) {
    activeCultureId = DEFAULT_CULTURE_ID;
    setActiveCultureResidentialFilter(undefined, false);
    setActiveCultureBuildingFilter(undefined);
    setActiveCultureVehicleFilter(undefined, false);
    setActiveCultureBoatFilter(undefined, false);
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
