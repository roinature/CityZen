/**
 * Ships, wind turbines and cranes from Downloads/tripo-models, for scripts/import-tripo-cars.mjs.
 * `box` keeps what is inside it, in the source file's units, and `largest` only the largest connected piece.
 */
const FROM_Z = Math.PI / 2, FROM_BACK = Math.PI;
const SMALL = { base: 1024, normal: 512, orm: 256 };
const pack = id => `dlc/${id}/models`;

/** A unit long with the bow to +X. They keep their whole hull; the game sets how deep each one sits. */
export const TRIPO_VESSELS = [
  // The modern city's. client/src/world/TripoVessels.ts says where each one sails.
  { id: 'dark-sail-yacht', file: 'sailboat 3d model (1).glb', angle: FROM_BACK, triangles: 12000 },
  { id: 'white-sloop', file: 'sailboat 3d model.glb', angle: 0, triangles: 12000 },
  // Stands askew in its file, with its centreboard and rudder floating beside it.
  { id: 'racing-dinghy', file: 'sailboat 3d model (2).glb', angle: FROM_BACK + .187, triangles: 12000, largest: true },
  // The file also holds a tug, a quay crane, a gantry, a buoy and loose containers.
  { id: 'general-freighter', file: 'cargo ship 3d model (1).glb', angle: FROM_BACK, box: [[-.42, -.01, .15], [.46, .35, .33]] },
  { id: 'supply-ship', file: 'cargo ship 3d model (2).glb', angle: FROM_Z },
  { id: 'container-feeder', file: 'cargo ship 3d model.glb', angle: FROM_Z },
  { id: 'island-ferry', file: 'passenger ferry 3d model.glb', angle: FROM_Z },
  { id: 'commuter-ferry', file: 'realistic ferry boat 3d model.glb', angle: FROM_Z },
  { id: 'coast-guard-cutter', file: 'coast guard ship 3d model.glb', angle: FROM_Z },
  { id: 'attack-craft', file: 'armored naval vessel 3d model.glb', angle: FROM_Z },
  // Exported on a cradle, which is cut off with the bottom of the hull, well below the waterline.
  { id: 'attack-submarine', file: 'submarine 3d model (1).glb', angle: FROM_Z, above: .075 },
  { id: 'flying-dutchman', file: 'flying dutch man ship 3d model.glb', angle: FROM_Z },
  { id: 'ghost-ship', file: 'mystical ghost ship 3d model.glb', angle: FROM_BACK },
  // The packs'. Each pack.json gives their roles, length and draught.
  { id: 'wave-gun-battleship', file: 'retro-futuristic space battleship 3d model.glb', angle: FROM_Z, out: pack('cyberpunk-2099') },
  { id: 'brass-bathysphere', file: 'atlantis submarine 3d model.glb', angle: FROM_Z, out: pack('abyssal-reef') },
  { id: 'glass-nose-submersible', file: 'steampunk submarine 3d model.glb', angle: 0, out: pack('abyssal-reef') },
  { id: 'ironclad-nautilus', file: 'submarine 3d model.glb', angle: FROM_Z, out: pack('abyssal-reef') },
  { id: 'salvage-submarine', file: 'stylized submarine 3d model.glb', angle: 0, out: pack('abyssal-reef') },
  { id: 'midget-submarine', file: 'submarine 3d model (2).glb', angle: -FROM_Z, out: pack('ww2-times') },
  { id: 'crusader-carrack', file: 'wooden sailboat 3d model (1).glb', angle: FROM_BACK, out: pack('medieval-europe') },
  { id: 'clinker-faering', file: 'wooden sailboat 3d model (2).glb', angle: 0, triangles: 12000, out: pack('viking-norse') },
  { id: 'lateen-fishing-boat', file: 'wooden sailboat 3d model.glb', angle: FROM_BACK, triangles: 12000, out: pack('islamic-golden-age') },
  { id: 'crab-claw-canoe', file: 'Vessel.glb', angle: FROM_BACK, triangles: 15000, out: pack('polynesian-island') },
  { id: 'galilee-boat', file: 'wooden sailing boat 3d model.glb', angle: FROM_BACK, triangles: 12000, out: pack('second-temple-days') },
  { id: 'coasting-ketch', file: 'sailing ship 3d model.glb', angle: FROM_BACK, out: pack('early-israel-1933-1950') },
  { id: 'trading-sloop', file: 'wooden sailing ship 3d model.glb', angle: FROM_BACK, out: pack('wild-west') },
].map(vessel => ({ triangles: 18000, seams: 8, sizes: SMALL, out: 'client/public/models/tripo-vessels', ...vessel }));

/** One unit tall. Turbines have their blades to +Z, and cranes their jib to -Z, over the water. */
export const TRIPO_MACHINES = [
  { id: 'slim-turbine', file: 'wind turbine 3d model.glb', angle: 0 },
  { id: 'striped-turbine', file: 'wind turbine 3d model (2).glb', angle: 0 },
  // The file is a teaching kit: a cut-open turbine, a pylon and loose parts. This is its one whole turbine.
  { id: 'red-tip-turbine', file: 'wind turbine 3d model (1).glb', angle: FROM_Z, box: [[-.45, -.01, -.3], [-.31, .67, .1]], largest: true },
  // Stands askew among containers several times its scale. They are cut off, and the port gives it legs to the ground.
  { id: 'quay-gantry', file: '集装箱桥式起重机3d模型.glb', angle: FROM_BACK + .179, box: [[-.27, .236, -.51], [.11, .73, .51]], triangles: 10000, out: 'client/public/models/freight-port' },
  { id: 'dockyard-crane', file: 'dockyard crane 3d model.glb', angle: FROM_Z, triangles: 9000, out: 'client/public/models/freight-port' },
].map(machine => ({ height: 1, triangles: 6000, seams: 8, sizes: SMALL, out: 'client/public/models/tripo-turbines', ...machine }));
