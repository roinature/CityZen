import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BuildingType, ZoneDensity, type PlacedBuilding } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});
const { CityBuildings } = await import('../src/world/CityBuildings.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
const { indexRoads } = await import('../src/world/RoadSurface.ts');

const ZONES = [BuildingType.ZONE_RESIDENTIAL, BuildingType.ZONE_COMMERCIAL, BuildingType.ZONE_INDUSTRIAL];
const DENSITIES = [ZoneDensity.LOW, ZoneDensity.MEDIUM, ZoneDensity.HIGH];
/** Blocks of six by four between streets, all of one zone at one level. */
function town(type: BuildingType, density: ZoneDensity, developmentLevel: number): PlacedBuilding[] {
  const lots: PlacedBuilding[] = [];
  for (let x = 0; x <= 35; x++) for (let z = 0; z <= 25; z++) {
    const road = x % 7 === 0 || z % 5 === 0;
    lots.push({ id: `${x},${z}`, type: road ? BuildingType.ROAD_STREET : type, position: { x, z }, placedBy: 'qa', placedAt: 0,
      ...(road ? {} : { density, developmentLevel }) });
  }
  return lots;
}
/** The tallest walls in the town, in cells. Paris blocks need the browser's model kit, so none stand here. */
function tallest(lots: PlacedBuilding[], maxBuildingHeight?: number): number {
  const city = new CityBuildings();
  city.rebuild(lots, indexRoads(lots), { style: CITY_STYLES.classic, skyline: 1.6, featuredApartment: true, ...(maxBuildingHeight ? { eraRules: { maxBuildingHeight } } : {}) });
  const units = [...(city as unknown as { drawn: Map<string, { unit: { h: number; works?: Array<{ y: number; h: number }> } }> }).drawn.values()].map(d => d.unit);
  assert.ok(units.length > 0);
  return Math.max(...units.flatMap(u => [u.h, ...(u.works ?? []).map(part => part.y + part.h)]));
}

test('nothing laid out from code rises past a low height cap, whatever its zone, density or level', () => {
  for (const cap of [0.7, 1]) for (const type of ZONES) for (const density of DENSITIES) for (const level of [1, 2, 3]) {
    const top = tallest(town(type, density, level), cap);
    assert.ok(top <= cap + 1e-9, `${type} ${density} level ${level} under ${cap}: ${top}`);
  }
});

test('a town without a cap still has its taller blocks', () => {
  for (const type of ZONES) assert.ok(tallest(town(type, ZoneDensity.HIGH, 3)) > 1.2, type);
});
