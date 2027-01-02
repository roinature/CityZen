/** Where a gallery model's editable Bob script is, from the repository root. */
export interface BobSource {
  pipe: string;
  /** The command that rebuilds what the game loads, when there is a script for it. */
  build?: string;
}

const MODELS = 'client/public/models';
const GABLE_HOUSE: BobSource = { pipe: `${MODELS}/gable-house/gable-house.pipe`, build: 'node scripts/build-gable-house.mjs' };

/** Gallery ids of the base game's models that are already made with Bob. */
export const BOB_SOURCES: Readonly<Record<string, BobSource>> = {
  'zone_residential-low-1': GABLE_HOUSE,
  'zone_residential-low-2': GABLE_HOUSE,
  'zone_residential-low-3': GABLE_HOUSE,
  'garden-cottages': { pipe: `${MODELS}/garden-cottages/garden-cottages.pipe`, build: 'node scripts/build-garden-cottages.mjs' },
  'zone_commercial-low-1': { pipe: `${MODELS}/corner-shop/corner-shop.pipe`, build: 'node scripts/build-corner-shop.mjs' },
  'zone_commercial-medium-1': { pipe: `${MODELS}/commercial-medium/commercial-medium-1.pipe`, build: 'node scripts/build-commercial-medium.mjs' },
  'zone_industrial-low-1': { pipe: `${MODELS}/industrial-low/industrial-low-1.pipe`, build: 'node scripts/build-industrial-low.mjs' },
  fire_station: { pipe: `${MODELS}/fire-station/fire-station.pipe`, build: 'node scripts/build-fire-station.mjs' },
  art_sculpture_park: { pipe: `${MODELS}/sculpture-park/sculpture-park.pipe`, build: 'node scripts/build-sculpture-park.mjs' },
  road_dirt: { pipe: `${MODELS}/dirt-road/dirt-road.pipe`, build: 'node scripts/build-dirt-road.mjs' },
  'ak-74/ak-74': { pipe: `${MODELS}/ak-74/ak-74.pipe`, build: 'node scripts/build-ak74.mjs' },
  'street-bench/street-bench': { pipe: `${MODELS}/street-bench/street-bench.pipe` },
  'pascal-items/basket-hoop': { pipe: `${MODELS}/pascal-items/basket-hoop/basket-hoop.pipe`, build: 'python3 scripts/build-basket-hoop.py' },
  ferry: { pipe: `${MODELS}/passenger-ferry/passenger-ferry.pipe` },
  sailboat: { pipe: `${MODELS}/sailboat/sailboat.pipe` },
  'dlc/ancient-greece:attic-cottage': { pipe: 'dlc/ancient-greece/models/attic-cottage.pipe', build: 'npm run dlc:attic-cottage' },
  'dlc/ancient-greece:courtyard-oikos': { pipe: 'dlc/ancient-greece/models/courtyard-oikos.pipe', build: 'npm run dlc:greek-houses' },
  'dlc/ancient-greece:artisan-stoa-house': { pipe: 'dlc/ancient-greece/models/artisan-stoa-house.pipe', build: 'npm run dlc:greek-houses' },
  'dlc/ancient-greece:archon-villa': { pipe: 'dlc/ancient-greece/models/archon-villa.pipe', build: 'npm run dlc:greek-houses' },
  'dlc/ancient-greece:agora-shops': { pipe: 'dlc/ancient-greece/models/agora-shops.pipe', build: 'npm run dlc:greek-shops' },
  'dlc/ancient-greece:market-stoa': { pipe: 'dlc/ancient-greece/models/market-stoa.pipe', build: 'npm run dlc:greek-shops' },
  'dlc/ancient-greece:potters-yard': { pipe: 'dlc/ancient-greece/models/potters-yard.pipe', build: 'npm run dlc:greek-shops' },
  'dlc/ancient-greece:bronze-smithy': { pipe: 'dlc/ancient-greece/models/bronze-smithy.pipe', build: 'npm run dlc:greek-shops' },
  'dlc/imperial-rome:insula': { pipe: 'dlc/roman-times/models/insula.pipe', build: 'npm run dlc:roman-insula' },
};
