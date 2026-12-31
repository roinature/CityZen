import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILDING_DEFS,
  BuildingType,
  ZoneDensity,
  WORSHIP_STYLES,
  resolveWorshipSite,
  drawsWorshippers,
  getCultureWorshipSites,
  validateCultureConfig,
  type CultureConfig,
  type PlacedBuilding,
} from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { SidewalkGraph } = await import('../src/world/people/SidewalkGraph.ts');
const { Crowd, makeRandom } = await import('../src/world/people/Crowd.ts');
const { indexRoads } = await import('../src/world/RoadSurface.ts');
const { computeWorshipPose } = await import('../src/world/people/WorshipAnimations.ts');

let ids = 0;
const lot = (type: BuildingType, x: number, z: number, extra: Partial<PlacedBuilding> = {}): PlacedBuilding => ({
  id: `${type}-${x}-${z}-${ids++}`,
  type,
  position: { x, z },
  placedBy: 'test',
  placedAt: 0,
  ...extra,
} as PlacedBuilding);

const street = (x: number, z: number) => lot(BuildingType.ROAD_STREET, x, z);
const home = (x: number, z: number) => lot(BuildingType.ZONE_RESIDENTIAL, x, z, { developmentLevel: 1, density: ZoneDensity.LOW });

function templeTown(templeType: BuildingType = BuildingType.TOUR_LANDMARK): { buildings: PlacedBuilding[]; temple: PlacedBuilding } {
  const size = BUILDING_DEFS[templeType].size;
  const buildings: PlacedBuilding[] = [];
  for (let x = 2; x <= 14; x++) buildings.push(street(x, 8));
  for (let x = 2; x <= 14; x++) {
    if (x >= 7 && x < 7 + size.w) continue;
    buildings.push(home(x, 7));
  }
  for (let x = 2; x <= 14; x++) buildings.push(home(x, 9));
  const temple = lot(templeType, 7, 8 - size.d);
  buildings.push(temple);
  return { buildings, temple };
}

test('resolveWorshipSite maps temples and sacred sites to culturally authentic worship styles', () => {
  assert.equal(resolveWorshipSite(BuildingType.TOUR_LANDMARK, { id: 'second-temple-days' })?.style, 'shuckling');
  assert.equal(resolveWorshipSite(BuildingType.TOUR_LANDMARK, { id: 'hasmonean-crossroads' })?.style, 'shuckling');
  assert.equal(resolveWorshipSite(BuildingType.TOUR_MUSEUM, { id: 'edo-japan' })?.style, 'bowing');
  assert.equal(resolveWorshipSite(BuildingType.TOUR_LANDMARK, { id: 'edo-japan' })?.style, 'bowing');
  assert.equal(resolveWorshipSite(BuildingType.TOUR_MUSEUM, { id: 'tibetan-plateau' })?.style, 'prostration');
  assert.equal(resolveWorshipSite(BuildingType.ART_SCULPTURE_PARK, { id: 'tibetan-plateau' })?.style, 'prayer-wheel');
  assert.equal(resolveWorshipSite(BuildingType.TOUR_LANDMARK, { id: 'medieval-europe' })?.style, 'kneeling');
  assert.equal(resolveWorshipSite(BuildingType.TOUR_LANDMARK, { id: 'ancient-greece' })?.style, 'orans');
  assert.equal(resolveWorshipSite(BuildingType.TOUR_LANDMARK, { id: 'imperial-rome' })?.style, 'orans');
  assert.equal(resolveWorshipSite(BuildingType.ART_THEATER, { id: 'age-of-pyramids' })?.style, 'orans');
  assert.equal(resolveWorshipSite(BuildingType.TOUR_LANDMARK, { id: 'polynesian-island' })?.style, 'chanting');
  assert.equal(resolveWorshipSite(BuildingType.TOUR_MUSEUM, { id: 'wild-west' })?.style, 'kneeling');

  // Multi-faith cultures resolve distinct styles per building type.
  assert.equal(resolveWorshipSite(BuildingType.TOUR_LANDMARK, { id: 'occupied-europe' })?.style, 'kneeling');
  assert.equal(resolveWorshipSite(BuildingType.TOUR_MUSEUM, { id: 'occupied-europe' })?.style, 'shuckling');
  assert.equal(resolveWorshipSite(BuildingType.TOUR_LANDMARK, { id: 'viking-norse' })?.style, 'kneeling');
  assert.equal(resolveWorshipSite(BuildingType.GOV_MONUMENT, { id: 'viking-norse' })?.style, 'chanting');

  // Modern default culture has no temple worship sites.
  assert.equal(drawsWorshippers(BuildingType.TOUR_LANDMARK, { id: 'modern' }), false);
  assert.equal(getCultureWorshipSites({ id: 'modern' }).length, 0);
});

test('CultureConfig.worship explicit overrides and keyword auto-detection work and validate cleanly', () => {
  const custom: CultureConfig = {
    id: 'custom-faith',
    name: 'Custom Faith',
    worship: {
      defaultStyle: 'chanting',
      gatheringLabel: 'Sun Rite',
      sites: [{ buildingType: BuildingType.GOV_MONUMENT, style: 'orans', draw: 1.5 }],
    },
    buildingOverrides: {
      [BuildingType.TOUR_MUSEUM]: { label: 'Ancient Mosque', description: 'Domed sanctuary' },
    },
  };
  assert.equal(validateCultureConfig(custom).length, 0);
  assert.equal(resolveWorshipSite(BuildingType.GOV_MONUMENT, custom)?.style, 'orans');
  assert.equal(resolveWorshipSite(BuildingType.GOV_MONUMENT, custom)?.gatheringLabel, 'Sun Rite');
  assert.equal(resolveWorshipSite(BuildingType.TOUR_MUSEUM, custom)?.style, 'prostration');

  const invalid: CultureConfig = {
    id: 'bad-faith',
    name: 'Bad Faith',
    worship: {
      defaultStyle: 'dancing' as never,
      sites: [{ buildingType: BuildingType.TOUR_LANDMARK, draw: -2 }],
    },
  };
  const errors = validateCultureConfig(invalid);
  assert.ok(errors.length >= 2, 'invalid worship style and non-positive draw are rejected');
});

test('temples draw ambient believers and congregational gatherings with cultural worship states', () => {
  const { buildings, temple } = templeTown(BuildingType.TOUR_LANDMARK);
  const graph = SidewalkGraph.build(buildings, indexRoads(buildings), 24);
  const crowd = new Crowd(makeRandom(42));
  crowd.setCulture({ id: 'edo-japan' });
  crowd.setGraph(graph);
  const homes = new Map(buildings.filter(b => b.type === BuildingType.ZONE_RESIDENTIAL).map(b => [b.id, 25]));
  crowd.setDemand({ population: 500, homes });

  // Trigger a worship gathering at the Pagoda (edo-japan -> bowing).
  assert.equal(crowd.startWorship(temple.id), true);
  assert.equal(crowd.worship()?.style, 'bowing');

  // Advance simulation so believers walk over and begin worshipping.
  for (let i = 0; i < 600; i++) crowd.update(0.25);

  const worshipping = crowd.walkers.filter(w => w.worship && w.idle);
  assert.ok(worshipping.length >= 3, `expected believers worshipping outside temple, got ${worshipping.length}`);
  for (const w of worshipping) {
    assert.equal(w.worship!.style, 'bowing');
    assert.equal(w.placard, undefined, 'believers never hold protest placards');
    // Temple is on the north side (z < 8), so believers face north (fz < 0).
    assert.ok(w.fz < -0.5, `believer should face north toward temple, got fz=${w.fz}`);
  }

  const atSite = crowd.worshippersAt(temple.id);
  assert.ok(atSite && atSite.praying >= 3);

  // Switching culture updates active believers' worship style seamlessly.
  crowd.setCulture({ id: 'second-temple-days' });
  crowd.update(0.1);
  const updated = crowd.walkers.filter(w => w.worship && w.idle);
  assert.ok(updated.length > 0);
  for (const w of updated) assert.equal(w.worship!.style, 'shuckling');
});

test('computeWorshipPose produces distinct, bounded poses for every worship style', () => {
  const height = 0.145;
  const peaks: Record<string, { maxDrop: number; maxPitch: number; maxSpin: number }> = {};
  for (const style of WORSHIP_STYLES) {
    let maxDrop = 0, maxPitch = 0, maxSpin = 0;
    for (let t = 0; t < 16; t += 0.2) {
      const p = computeWorshipPose(style, t, 0.25, height);
      assert.ok(Number.isFinite(p.dropY) && Number.isFinite(p.pitchX) && Number.isFinite(p.rollZ));
      maxDrop = Math.max(maxDrop, p.dropY);
      maxPitch = Math.max(maxPitch, p.pitchX);
      maxSpin = Math.max(maxSpin, Math.abs(p.propSpin));
    }
    peaks[style] = { maxDrop, maxPitch, maxSpin };
  }
  assert.ok(peaks.prostration.maxDrop > height * 0.35, 'prostration drops low to the ground');
  assert.ok(peaks.prostration.maxPitch > 1.0, 'prostration bows deeply');
  assert.ok(peaks.kneeling.maxDrop > height * 0.20, 'kneeling drops to knee height');
  assert.ok(peaks.bowing.maxPitch > 0.6, 'bowing performs a deep bow');
  assert.ok(peaks.shuckling.maxPitch > 0.4, 'shuckling includes sway and deep bow');
  assert.ok(peaks['prayer-wheel'].maxSpin > 50, 'prayer wheel spins continuously');
  assert.ok(peaks.orans.maxPitch > 0.25, 'orans includes reverent bow');
  assert.ok(peaks.chanting.maxDrop > height * 0.04, 'chanting pulses with knee bend');
});
