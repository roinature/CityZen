/**
 * Temples, churches and shrines for scripts/import-tripo-cars.mjs, from Downloads/temples. Options are as for
 * TRIPO_BUILDINGS in tripoCars.mjs. Name the ids when importing: one file here has the same name as one of its files.
 *
 * `tone` multiplies the picture's colours, and `hall` builds the walls of a model that is only a roof.
 */
const FROM_Z = Math.PI / 2;
const COBBLES = [145, 138, 125], GRASS = [102, 128, 76], GRAVEL = [176, 168, 150], PAVING = [168, 162, 150], DUST = [172, 148, 112];
const pack = id => `dlc/${id}/models`;
const MODERN = 'client/public/models/tripo-buildings';
/** The souvenir plinth that some stand on is left out: only what has its middle above `y` is kept. */
const above = y => [[-1, y, -1], [1, 2, 1]];

export const TRIPO_TEMPLES = [
  // Civic buildings of the packs. The game fits them to their lots, so `height` only sets how big a plot is beside them.
  { id: 'parthenon-temple', file: 'ancient greek temple 3d model.glb', angle: 0, height: 14, out: pack('ancient-greece') },
  { id: 'asclepeion-sanctuary', file: 'greek temple 3d model.glb', angle: 0, height: 10, plot: { side: 35, color: GRASS }, out: pack('ancient-greece') },
  { id: 'winged-sun-temple', file: 'ancient temple 3d model (1).glb', angle: 0, height: 10, out: pack('age-of-pyramids') },
  // Its stairs are on the +X side.
  { id: 'offering-chapel', file: 'ancient temple 3d model.glb', angle: -FROM_Z, height: 10, out: pack('age-of-pyramids') },
  { id: 'divine-music-hall', file: 'chinese temple 3d model.glb', angle: 0, height: 14, out: pack('ming-china') },
  { id: 'opera-stage', file: 'ornate chinese temple 3d model.glb', angle: 0, height: 14, out: pack('ming-china') },
  { id: 'two-storied-pagoda', file: 'red black and white japanese temple 3d model.glb', angle: 0, height: 13, plot: { side: 17.5, color: GRAVEL }, out: pack('edo-japan') },
  // Only a roof: 24 metres of it, 15 high, so that its brackets rest on the walls below.
  { id: 'shoheizaka-academy', file: 'traditional temple roof 3d model.glb', angle: 0, height: 15, hall: { half: 8, height: 4.4 }, out: pack('edo-japan') },
  { id: 'teramachi-temple', file: 'japanese temple 3d model.glb', angle: 0, height: 10.5, plot: { side: 13, color: GRAVEL }, out: pack('edo-japan') },
  { id: 'mask-temple', file: 'ancient temple 3d model (2).glb', angle: 0, height: 14, triangles: 22000, out: pack('maya-aztec-inca') },
  { id: 'tower-temple', file: 'temple tower 3d model (1).glb', angle: 0, height: 19, plot: { side: 13, color: DUST }, out: pack('ancient-india') },
  { id: 'natya-stage', file: 'hindu temple 3d model.glb', angle: 0, height: 12, out: pack('ancient-india') },
  { id: 'gilded-vimana', file: 'ornate temple 3d model.glb', angle: 0, height: 17, out: pack('ancient-india') },
  { id: 'temple-quarter', file: 'temple 3d model (2).glb', angle: 0, height: 11, box: above(.105), plot: { side: 27, color: DUST }, out: pack('ancient-india') },
  { id: 'gothic-cathedral', file: 'gothic cathedral 3d model (2).glb', angle: 0, height: 24, out: pack('medieval-europe') },
  { id: 'cathedral-school', file: 'gothic cathedral 3d model.glb', angle: 0, height: 24, out: pack('medieval-europe') },
  { id: 'pilgrim-cathedral', file: 'cathedral 3d model.glb', angle: 0, height: 24, out: pack('medieval-europe') },
  { id: 'royal-chapel', file: 'gothic cathedral 3d model (1).glb', angle: 0, height: 24, out: pack('medieval-europe') },
  { id: 'brick-ziggurat', file: 'ziggurat temple 3d model.glb', angle: 0, height: 20, out: pack('islamic-golden-age') },
  { id: 'cone-domed-shrine', file: 'temple 3d model.glb', angle: 0, height: 15, out: pack('islamic-golden-age') },
  { id: 'drowned-temple', file: 'Ancient Angokor Watt Temple.glb', angle: 0, height: 20, out: pack('abyssal-reef') },
  // A scan-like piece with ragged ground round it.
  { id: 'spanish-mission', file: 'old cathedral 3d model.glb', angle: 0, height: 18, plot: { side: 22, color: DUST }, out: pack('wild-west') },

  // The modern city's. client/src/world/modernSites.ts says where each may stand, at some 6.5 metres to a cell.
  { id: 'onion-dome-cathedral', file: 'orthodox cathedral 3d model.glb', angle: 0, height: 18, plot: { side: 19.5, color: PAVING }, out: MODERN },
  { id: 'baroque-cathedral', file: 'cathedral 3d model (1).glb', angle: 0, height: 20, plot: { side: 19.5, color: PAVING }, out: MODERN },
  { id: 'red-dome-cathedral', file: 'cathedral 3d model (2).glb', angle: 0, height: 15.5, plot: { side: 26, color: PAVING }, out: MODERN },
  { id: 'sandstone-minster', file: 'gothic cathedral 3d model copy.glb', angle: 0, height: 26, out: MODERN },
  { id: 'marble-mandir', file: 'temple 3d model (4).glb', angle: 0, height: 9.3, out: MODERN },
  { id: 'thai-temple', file: 'thai temple 3d model.glb', angle: 0, height: 12.3, out: MODERN },
  // Exported in plain grey.
  { id: 'golden-stupa', file: 'thai temple 3d model (1).glb', angle: 0, height: 13.8, tone: [1.45, 1.1, .5], out: MODERN },
  { id: 'lotus-spire-temple', file: 'temple 3d model (1).glb', angle: 0, height: 15.5, out: MODERN },
  { id: 'blue-gopuram', file: 'temple tower 3d model.glb', angle: 0, height: 15.5, box: above(.16), plot: { side: 13, color: PAVING }, out: MODERN },
  { id: 'painted-gopuram', file: 'colorful temple tower 3d model.glb', angle: 0, height: 17, plot: { side: 13, color: PAVING }, out: MODERN },
  { id: 'temple-courts', file: 'temple 3d model (3).glb', angle: 0, height: 7.5, box: above(.112), plot: { side: 26, color: PAVING }, out: MODERN },
  { id: 'stone-faces-temple', file: 'Ancient Angkor Watt inspired temple.glb', angle: 0, height: 19, out: MODERN },
  { id: 'painted-step-pyramid', file: 'temple pyramid 3d model.glb', angle: 0, height: 17, out: MODERN },
  // Its attendant and a scrap of cloth float beside it in the file.
  { id: 'golden-buddha', file: 'ancient buddha temple 3d model.glb', angle: 0, height: 11, largest: true, plot: { side: 13, color: GRASS }, out: MODERN },
].map(temple => ({ triangles: 32000, seams: 8, sizes: { base: 2048, normal: 1024, orm: 512 }, ...temple }));

/** A festival float, a unit long with its front to +X as a pack's vehicles are. */
export const TRIPO_FLOATS = [
  { id: 'festival-float', file: 'japanese temple carriage 3d model.glb', angle: FROM_Z, triangles: 12000, seams: 8, sizes: { base: 1024, normal: 512, orm: 256 }, out: pack('edo-japan') },
];
