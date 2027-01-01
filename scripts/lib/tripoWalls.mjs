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
].map(part => ({ angle: 0, seams: 2, sizes, out: 'build/wall-parts', ...part }));

/**
 * `run` is the stretch of the wall, along x in the source's unit length, that makes two cells of it: its ends are left
 * out. `tower` is how much of the gate's end is mirrored into a tower, from its
 * right-hand end if `right`. `opening` is half the width of the gate's way
 * through, `ends` where its sides are cut off, and `middle` the z that stands over the middle of the wall; it faces +z,
 * which is out of town. `core` is
 * plain masonry inside the gate round its arch, `half` as wide as the arch's wall, with a jamb at each side from
 * `jamb` out as far forward as `jambFront`, in the colour of the stone in front at the point `colour`. A gate that ends short of the cells beside it gets a tower at each side. Scales are cells to the source's unit, and the opening has one of its own, so that the pavements fit.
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
];
