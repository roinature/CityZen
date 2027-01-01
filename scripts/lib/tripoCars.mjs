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
