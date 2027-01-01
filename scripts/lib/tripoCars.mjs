/**
 * Tripo car exports for scripts/import-tripo-cars.mjs. `angle` turns the nose to +X.
 * Offsets in `move` are in the source file's units, measured against the body beside each part.
 */
const FROM_Z = Math.PI / 2, FROM_BACK = Math.PI;
export const TRIPO_CARS = [
  { id: 'fifties-coupe', file: 'Car (1).glb', angle: FROM_BACK },
  { id: 'drag-muscle-car', file: 'Car (2).glb', angle: FROM_Z },
  { id: 'tailfin-coupe', file: 'Car (3).glb', angle: FROM_BACK },
  { id: 'lead-sled', file: 'Car.glb', angle: FROM_Z },
  { id: 'hot-rod-coupe', file: 'classic car 3d model (1).glb', angle: FROM_Z },
  // The file holds two campers. The upper one is tipped up and has no front wheels, so only the lower is used.
  { id: 'six-wheel-camper', file: 'classic car 3d model (2).glb', angle: Math.atan2(.057, .3545), below: .3 },
  { id: 'bubble-car', file: 'classic car 3d model (3).glb', angle: FROM_Z },
  // Exported pulled apart: bonnet, roof, grille, and the two sides with the strip behind them.
  { id: 'eighties-hatchback', file: 'classic car 3d model.glb', angle: FROM_Z,
    move: { tripo_part_7: [0, -.532, 0], tripo_part_28: [0, -.308, 0], tripo_part_14: [0, 0, -.184], tripo_part_3: [-.335, 0, 0] } },
  // Exported with a back wheel dropped out of its arch, below the other three.
  { id: 'ecto-1', file: 'ecto-1 ghost car 3d model.glb', angle: FROM_Z, move: { tripo_part_5: [0, .038, 0] } },
  // Stands askew in its file; this is the line between the tyres.
  { id: 'cafe-racer', file: 'japanese auto race sear 600cc motorcycle 3d model.glb', angle: -1.947 },
  { id: 'military-jeep', file: 'military jeep 3d model.glb', angle: FROM_BACK },
  { id: 'wasteland-racer', file: 'post-apocalyptic car 3d model.glb', angle: FROM_Z },
  // Exported with both doors pulled off sideways. They go back .006 proud, clear of the black panel behind.
  { id: 'rusty-muscle-car', file: 'rusty muscle car 3d model.glb', angle: FROM_BACK,
    move: { tripo_part_5: [0, 0, -.083], tripo_part_6: [0, 0, .133] } },
  { id: 'vintage-saloon', file: 'vintage car 3d model (1).glb', angle: FROM_Z },
  { id: 'tin-snail', file: 'vintage car 3d model (2).glb', angle: FROM_Z },
  { id: 'brass-era-tourer', file: 'vintage car 3d model (3).glb', angle: FROM_Z },
  { id: 'seventies-station-wagon', file: 'vintage car 3d model.glb', angle: FROM_Z },
  { id: 'white-pickup', file: 'white pickup truck 3d model.glb', angle: FROM_Z },
];

/**
 * City buses, from Downloads/bus. Each is drawn on its own, so they are lighter than the cars.
 * `seams` is how strongly simplifying keeps to the edges of the texture's patches: lighter models need it higher.
 */
export const TRIPO_BUSES = [
  { id: 'blue-bus', file: 'blue bus 3d model.glb', angle: FROM_Z },
  { id: 'blue-minibus', file: 'blue minibus 3d model.glb', angle: FROM_Z },
  // The cab, doors and mirrors say which end leads; Tripo painted the windscreen on the other one.
  { id: 'city-bus', file: 'bus 3d model.glb', angle: -FROM_Z },
  { id: 'futuristic-bus', file: 'futuristic transit bus 3d model.glb', angle: FROM_Z },
  { id: 'jitney-bus', file: 'jitney bus 3d model.glb', angle: FROM_Z },
  { id: 'school-bus', file: 'school bus 3d model.glb', angle: FROM_Z },
  { id: 'transit-bus', file: 'transit bus 3d model.glb', angle: FROM_Z },
  { id: 'white-bus', file: 'white bus 3d model.glb', angle: FROM_Z },
  { id: 'yellow-city-bus', file: 'yellow city bus 3d model.glb', angle: FROM_Z },
  // Named a bus, but it is a two-car tram: it runs on the electrified railway (see VintageTram.ts).
  { id: 'vintage-tram', file: 'vintage bus 3d model.glb', angle: FROM_Z },
].map(bus => ({ ...bus, triangles: 40000, seams: 8 }));

/** Shelters, from the same folder. Their open side stays toward +Z. Many stand in a town at once. */
export const TRIPO_BUS_STOPS = [
  { id: 'retro-shelter', file: 'bus stop 3d model (1).glb', angle: 0 },
  { id: 'japanese-shelter', file: 'bus stop 3d model.glb', angle: 0 },
  { id: 'glass-shelter', file: 'modern bus stop 3d model.glb', angle: 0 },
].map(stop => ({ ...stop, triangles: 20000, seams: 8, folder: 'tripo-bus-stops' }));

/**
 * Buildings, from Downloads/buildings. `angle` turns the front to +Z, `height` is in metres, foot to chimney top,
 * and `plot` is the square of ground round it. Sizes go by the doors, and match the packs' own buildings, which have
 * some seven metres to a cell: a plot of 11 to 13 metres is for a 2x2 site, and one of 19 for 3x3.
 */
// Exported in some 30 to 120 parts, whose small pictures and many edges blur at the usual size when walked past.
const IN_PARTS = { triangles: 32000, sizes: { base: 2048, normal: 1024, orm: 512 } };
const COBBLES = [145, 138, 125], GRASS = [102, 128, 76], GRAVEL = [176, 168, 150], PAVING = [168, 162, 150];
const MING = 'dlc/ming-china/models';
export const TRIPO_BUILDINGS = [
  { id: 'gabled-stone-house', file: 'medieval house 3d model.glb', angle: 0, height: 11, plot: { side: 12, color: GRASS }, ...IN_PARTS },
  { id: 'slate-half-timbered-house', file: 'medieval half-timbered house 3d model.glb', angle: 0, height: 11.5, plot: { side: 13, color: COBBLES } },
  // Stands askew in its file.
  { id: 'jettied-townhouse', file: 'timber-framed house 3d model.glb', angle: 19.7 * Math.PI / 180, height: 13.5, plot: { side: 12, color: COBBLES }, ...IN_PARTS },
  { id: 'yeoman-hall-house', file: 'tudor-style house 3d model.glb', angle: 0, height: 9.5, plot: { side: 18, color: GRASS }, ...IN_PARTS },
  { id: 'twin-gabled-house', file: 'medieval building 3d model.glb', angle: 0, height: 9, plot: { side: 20, color: GRASS } },
  { id: 'stepped-gable-house', file: 'old house 3d model.glb', angle: 0, height: 13, plot: { side: 12, color: COBBLES } },
  { id: 'alpine-stone-house', file: 'rustic stone house 3d model.glb', angle: 0, height: 11.5, plot: { side: 13, color: COBBLES } },
  { id: 'gothic-merchant-hall', file: 'gothic building 3d model.glb', angle: 0, height: 14.5, plot: { side: 12, color: COBBLES } },
  { id: 'timber-storehouse', file: 'Harbor Cargo Warehouse – Free 3D Asset.glb', angle: 0, height: 11, plot: { side: 12, color: COBBLES } },
  // Turned sails to the street; there is a door on this side too.
  { id: 'tower-windmill', file: 'stone windmill 3d model.glb', angle: 0, height: 15, plot: { side: 18, color: GRASS }, ...IN_PARTS },
  // These two fill the lot of a public building, so they need no plot.
  { id: 'aldermens-guildhall', file: 'medieval stone house 3d model.glb', angle: 0, height: 17 },
  { id: 'royal-hill-castle', file: 'medieval castle 3d model.glb', angle: FROM_BACK, height: 60, ...IN_PARTS },
  // Ming China. scripts/eras/ming-china.mjs lists them as supplied.
  { id: 'confucius-temple', file: 'chinese temple 3d model.glb', angle: 0, height: 9, out: MING },
  { id: 'scroll-pavilion', file: 'chinese wooden temple 3d model.glb', angle: 0, height: 6, out: MING, ...IN_PARTS },
  { id: 'glazed-tile-shophouse', file: 'traditional chinese architecture 3d model.glb', angle: 0, height: 13, plot: { side: 12, color: PAVING }, out: MING },
  // Its steps and gate are on the -X side; the other three are mostly blank terrace.
  { id: 'lantern-inn-quarter', file: 'pagoda temple 3d model (1).glb', angle: FROM_Z, height: 12.5, plot: { side: 18.5, color: PAVING }, out: MING, ...IN_PARTS },
  { id: 'five-story-pagoda', file: 'five-story pagoda 3d model.glb', angle: 0, height: 24, plot: { side: 16, color: GRAVEL }, triangles: 20000, out: 'dlc/edo-japan/models' },
  { id: 'blue-dome-gate', file: 'ornate arch gateway 3d model.glb', angle: 0, height: 24, out: 'dlc/islamic-golden-age/models', ...IN_PARTS },
].map(building => ({ triangles: 15000, seams: 8, sizes: { base: 1024, normal: 512, orm: 256 }, out: 'dlc/medieval-europe/models', ...building }));
