import { isUnderConstruction } from './construction.js';
import { BuildingType, type PlacedBuilding, type RoadOrientation } from '../types/building.js';
import { getEffectiveUpgradeLevel } from '../constants/upgrades.js';
import { getEffectiveSize } from './placement.js';

/**
 * Neighbourhood services only reach residents living within a radius of the
 * building. Bigger buildings in a series reach further, and each purchased
 * upgrade tier widens the radius. Citywide draws (government, tourism,
 * transport, waterfront, utilities) have no radius and serve everyone.
 */
export type ServiceSeries = 'police' | 'fire' | 'health' | 'education' | 'culture' | 'parks';

interface ServiceRadiusDef {
  series: ServiceSeries;
  /** Reach in tiles from the building's centre, at upgrade level 0. */
  radius: number;
}

/** A basic station, clinic or school reaches across a whole small town; capacity, not range, is what calls for more. */
export const SERVICE_RADIUS_DEFS: Partial<Record<BuildingType, ServiceRadiusDef>> = {
  // Police
  [BuildingType.POLICE_STATION]: { series: 'police', radius: 24 },
  [BuildingType.POLICE_HQ]: { series: 'police', radius: 32 },
  [BuildingType.POLICE_JAIL]: { series: 'police', radius: 16 },
  [BuildingType.POLICE_ACADEMY]: { series: 'police', radius: 18 },
  // Fire
  [BuildingType.FIRE_STATION]: { series: 'fire', radius: 24 },
  [BuildingType.FIRE_HQ]: { series: 'fire', radius: 32 },
  [BuildingType.FIRE_HELICOPTER]: { series: 'fire', radius: 40 },
  [BuildingType.FIRE_TRAINING]: { series: 'fire', radius: 18 },
  // Health
  [BuildingType.HEALTH_CLINIC]: { series: 'health', radius: 24 },
  [BuildingType.HEALTH_HOSPITAL]: { series: 'health', radius: 32 },
  [BuildingType.HEALTH_RESEARCH_CENTER]: { series: 'health', radius: 40 },
  [BuildingType.HEALTH_CEMETERY]: { series: 'health', radius: 16 },
  // Education
  [BuildingType.EDU_ELEMENTARY]: { series: 'education', radius: 24 },
  [BuildingType.EDU_HIGH_SCHOOL]: { series: 'education', radius: 28 },
  [BuildingType.EDU_UNIVERSITY]: { series: 'education', radius: 40 },
  [BuildingType.EDU_LIBRARY]: { series: 'education', radius: 16 },
  // Art & culture
  [BuildingType.ART_GALLERY]: { series: 'culture', radius: 9 },
  [BuildingType.ART_THEATER]: { series: 'culture', radius: 12 },
  [BuildingType.ART_CONCERT_HALL]: { series: 'culture', radius: 18 },
  [BuildingType.ART_SCULPTURE_PARK]: { series: 'culture', radius: 8 },
  // Parks
  [BuildingType.PARK]: { series: 'parks', radius: 4 },
};

/** Radius growth per purchased upgrade tier (Lv1 ×1.2, Lv2 ×1.4, Lv3 ×1.6). */
export const SERVICE_RADIUS_UPGRADE_STEP = 0.2;

export const SERVICE_SERIES_META: Record<ServiceSeries, { label: string; color: string }> = {
  police: { label: 'Police', color: '#448aff' },
  fire: { label: 'Fire', color: '#ff5252' },
  health: { label: 'Health', color: '#69f0ae' },
  education: { label: 'Education', color: '#ffd740' },
  culture: { label: 'Culture', color: '#e040fb' },
  parks: { label: 'Parks', color: '#9ccc65' },
};

export const SERVICE_SERIES_ORDER: readonly ServiceSeries[] = ['police', 'fire', 'health', 'education', 'culture', 'parks'];

export function hasServiceRadius(type: BuildingType): boolean {
  return SERVICE_RADIUS_DEFS[type] !== undefined;
}

export function getServiceSeries(type: BuildingType): ServiceSeries | null {
  return SERVICE_RADIUS_DEFS[type]?.series ?? null;
}

/** Base reach (tiles) of a building type before upgrades, or 0 for citywide buildings. */
export function getBaseServiceRadius(type: BuildingType): number {
  return SERVICE_RADIUS_DEFS[type]?.radius ?? 0;
}

/** Reach in tiles at a given upgrade level. */
export function getServiceRadiusAtLevel(type: BuildingType, level: number): number {
  const base = getBaseServiceRadius(type);
  if (base <= 0) return 0;
  return Math.round(base * (1 + SERVICE_RADIUS_UPGRADE_STEP * Math.max(0, level)));
}

/** Current reach in tiles of a placed building (0 = citywide / no radius). */
export function getServiceRadius(building: Pick<PlacedBuilding, 'type' | 'upgradeLevel'>): number {
  return getServiceRadiusAtLevel(building.type, getEffectiveUpgradeLevel(building));
}

/** Centre of a building's footprint, in tile units. */
export function getServiceCenter(
  building: { type: BuildingType; position: { x: number; z: number }; orientation?: RoadOrientation; parcel?: PlacedBuilding['parcel'] },
): { x: number; z: number } {
  if (building.parcel) return building.parcel.centre;
  const { w, d } = getEffectiveSize(building.type, building.orientation);
  return { x: building.position.x + w / 2, z: building.position.z + d / 2 };
}

/** Whether the cell (x, z) has its centre inside the building's service radius. */
export function isCellInServiceRadius(
  building: Pick<PlacedBuilding, 'type' | 'position' | 'orientation' | 'upgradeLevel'>,
  x: number,
  z: number,
): boolean {
  const radius = getServiceRadius(building);
  if (radius <= 0) return true;
  const c = getServiceCenter(building);
  const dx = x + 0.5 - c.x;
  const dz = z + 0.5 - c.z;
  return dx * dx + dz * dz <= radius * radius;
}

// ── Coverage report (for the Services map layer) ─────────────

export interface ServiceCoverageZone {
  id: string;
  x: number;
  z: number;
  population: number;
  /** Neighbourhood service series whose radius reaches this home. */
  series: Set<ServiceSeries>;
}

export interface ServiceSeriesCoverage {
  buildings: number;
  coveredZones: number;
  coveredResidents: number;
}

export interface ServiceCoverageReport {
  zones: ServiceCoverageZone[];
  series: Record<ServiceSeries, ServiceSeriesCoverage>;
  totalZones: number;
  totalResidents: number;
}

/** Which residential zones each neighbourhood service series reaches. */
export function evaluateServiceCoverage(state: {
  clock?: { gameTimeMs: number };
  buildings: readonly PlacedBuilding[];
  resources?: { zonePopulations?: ReadonlyArray<{ buildingId: string; population: number }> };
}): ServiceCoverageReport {
  const popById = new Map((state.resources?.zonePopulations ?? []).map(e => [e.buildingId, e.population] as const));
  const buildings = state.buildings.filter(b => !isUnderConstruction(b, state.clock?.gameTimeMs ?? 0));
  const providers = buildings
    .filter(b => hasServiceRadius(b.type))
    .map(b => ({ series: getServiceSeries(b.type)!, center: getServiceCenter(b), radius: getServiceRadius(b) }));

  const series = {} as Record<ServiceSeries, ServiceSeriesCoverage>;
  for (const s of SERVICE_SERIES_ORDER) series[s] = { buildings: 0, coveredZones: 0, coveredResidents: 0 };
  for (const p of providers) series[p.series].buildings++;

  const zones: ServiceCoverageZone[] = [];
  let totalResidents = 0;
  for (const b of buildings) {
    if (b.type !== BuildingType.ZONE_RESIDENTIAL) continue;
    const population = popById.get(b.id) ?? 0;
    totalResidents += population;
    const reached = new Set<ServiceSeries>();
    const cx = b.position.x + 0.5;
    const cz = b.position.z + 0.5;
    for (const p of providers) {
      if (reached.has(p.series)) continue;
      const dx = cx - p.center.x;
      const dz = cz - p.center.z;
      if (dx * dx + dz * dz <= p.radius * p.radius) reached.add(p.series);
    }
    for (const s of reached) {
      series[s].coveredZones++;
      series[s].coveredResidents += population;
    }
    zones.push({ id: b.id, x: b.position.x, z: b.position.z, population, series: reached });
  }

  return { zones, series, totalZones: zones.length, totalResidents };
}
