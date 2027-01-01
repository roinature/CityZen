/**
 * City wall models for scripts/build-wall-kits.mjs, from Downloads/walls. Each kit is cut from a length of wall and a
 * gate, which scripts/import-tripo-cars.mjs first joins and simplifies.
 */
const sizes = { base: 1024, normal: 1024, orm: 256 };

export const TRIPO_WALLS = [
  // As supplied: with fewer, its patchwork of a picture tears and black shards show between the stones.
  { id: 'stone-fortress-wall', file: 'stone fortress wall 3d model.glb', triangles: 8000 },
  { id: 'fortress-arch', file: 'medieval fortress arch 3d model.glb', triangles: 6000 },
  { id: 'castle-wall', file: 'stone wall 3d model (2).glb', triangles: 6000, seams: 20 },
  { id: 'castle-gatehouse', file: 'medieval gatehouse 3d model.glb', triangles: 9000, seams: 20 },
  { id: 'desert-wall', file: 'desert fortress wall 3d model.glb', triangles: 9000, reshade: true, seams: 40 },
  // Without its floor slab and the two leaves of its door, which would stand in the road.
  { id: 'desert-gate', file: 'desert fortress gate 3d model.glb', drop: ['tripo_part_13', 'tripo_part_14', 'tripo_part_17'], triangles: 40000, seams: 40 },
  { id: 'sandstone-wall', file: 'sandstone wall 3d model.glb', triangles: 6000, reshade: true, seams: 40 },
  { id: 'sandstone-gate', file: 'sandstone gate 3d model.glb', angle: Math.PI / 2, triangles: 8000, seams: 40, tone: [.96, .97, 1.38] },
  // It runs along z in the file.
  { id: 'tiled-wall', file: 'stone wall 3d model.glb', angle: Math.PI / 2, triangles: 7000, seams: 40 },
  { id: 'tiled-gate', file: 'tiled gate 3d model.glb', angle: Math.PI / 2, triangles: 12000, seams: 40, tone: [1.08, 1.06, 1.19] },
  { id: 'pillar-wall', file: 'stone wall 3d model (1).glb', triangles: 7000, seams: 40 },
  { id: 'plain-stone-gate', file: 'plain stone gate 3d model.glb', angle: Math.PI / 2, triangles: 8000, seams: 40, tone: [1.02, .95, .9] },
].map(part => ({ angle: 0, seams: 2, sizes, out: 'build/wall-parts', ...part }));

/**
 * `run` is the stretch of the wall, along x in the source's unit length, that makes two cells of it: its ends are left
 * out. `tower` is how much of the gate's end is mirrored into a tower, from its
 * right-hand end if `right`. `opening` is half the width of the gate's way
 * through, `ends` where its sides are cut off, and `middle` the z that stands over the middle of the wall; it faces +z,
 * which is out of town. `core` is
 * plain masonry inside the gate round its arch, `half` as wide as the arch's wall, with a jamb at each side from
 * `jamb` out as far forward as `jambFront`, in the colour of the stone in front at the point `colour`. A gate that ends short of the cells beside it gets a tower at each side. `twoFaced` puts the front (+z) on both sides, and `lens` evens
 * out a wall that is thicker in the middle: half its depth there, and how fast that falls with the square of x. Scales are cells to the source's unit, and the opening has one of its own, so that the pavements fit.
 */
export const WALL_KITS = [
  {
    out: ['roman-times', 'ancient-greece', 'hasmonean-crossroads', 'second-temple-days', 'kingdom-of-israel'],
    wall: { part: 'stone-fortress-wall', run: [-.44, .44], height: 2.05, depth: 2 },
    tower: { part: 'fortress-arch', width: .156, scale: 1.62 },
    gate: { part: 'fortress-arch', opening: .145, across: 3.45, along: 2.2, height: 2.1, depth: 1.6 },
  },
  {
    out: ['medieval-europe'],
    wall: { part: 'castle-wall', run: [-.3, .3], height: 2.75, depth: 3, middle: -.018 },
    tower: { part: 'castle-wall', width: .09, scale: 2.6 },
    // Its wings bend back from the wall, so they are left off.
    gate: { part: 'castle-gatehouse', opening: .12, ends: .303, middle: -.04, across: 4.1, along: 2.3, height: 2.4, depth: 1.6 },
  },
  {
    out: ['islamic-golden-age', 'ancient-india'],
    wall: { part: 'desert-wall', run: [-.44, .2], height: 2.37, depth: 2.6, middle: -.015 },
    tower: { part: 'desert-wall', right: true, width: .14, scale: 1.85, height: 2.75 },
    // Cut off just outside its towers: the town's wall goes on from there.
    gate: { part: 'desert-gate', opening: .088, ends: .302, across: 5.2, along: 2.6, height: 2.6, depth: 1.9,
      // Nothing was modelled behind the door leaves, and its parts do not quite meet.
      core: { half: .1, jamb: .084, top: .33, depth: [-.082, .052], jambFront: .07, colour: [-.19, .2] } },
  },
  // These came without a gate, so theirs were made to order: see WALL_GATES_TRIPO_HANDOFF.md.
  {
    out: ['age-of-pyramids', 'imperial-ethiopia'],
    wall: { part: 'sandstone-wall', run: [-.4, .4], height: 1.5, depth: 1.25, twoFaced: true, lens: [.134, .24] },
    tower: { part: 'sandstone-wall', width: .14, scale: 1.8, height: 1.85, twoFaced: true },
    gate: { part: 'sandstone-gate', opening: .24, across: 1.95, along: 2.1, height: 1.65, depth: 1.2 },
  },
  {
    out: ['ming-china', 'edo-japan', 'tibetan-plateau'],
    wall: { part: 'tiled-wall', run: [-.46, .46], height: 2, depth: 1.7 },
    tower: { part: 'tiled-wall', width: .1, scale: 2.4, height: 2.5 },
    gate: { part: 'tiled-gate', opening: .215, across: 2.2, along: 2.1, height: 1.85, depth: .92 },
  },
  {
    out: ['maya-aztec-inca'],
    wall: { part: 'pillar-wall', run: [-.32, .47], height: 2.15, depth: 1.9 },
    tower: { part: 'pillar-wall', width: .08, scale: 2.4, across: 2.9, height: 2.3 },
    gate: { part: 'plain-stone-gate', opening: .22, across: 2.2, along: 2.1, height: 1.72, depth: 1.25 },
  },
];
