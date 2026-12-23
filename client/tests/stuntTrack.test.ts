import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BUILDING_DEFS, BuildingType, layoutStuntTrack, stuntSnapHeading, type Heading, type PlacedBuilding } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
(globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }) };
const { planStuntTrack, stuntTrackObstacles, stuntTrackGeometry, stuntPiecePreview, STUNT_LEVEL_HEIGHT } = await import('../src/world/StuntTrack.ts');
const { ObstacleMap } = await import('../src/world/explore/ObstacleMap.ts');
const { CarTraveller } = await import('../src/world/explore/CarTraveller.ts');
const { CityBuildings } = await import('../src/world/CityBuildings.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
const { indexRoads } = await import('../src/world/RoadSurface.ts');

const idle = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };
const gas = { ...idle, forward: true };
const T = BuildingType;
const put = (type: BuildingType, x: number, z: number, heading?: Heading): PlacedBuilding =>
  ({ id: `${type}@${x},${z}`, type, position: { x, z }, placedBy: 'p', placedAt: 0, ...(heading ? { heading } : {}) });
/** A run of pieces heading north (towards -z) up column x = 5, the first at z = 14. */
const northRun = (...types: BuildingType[]) => types.map((type, i) => put(type, 5, 14 - i, 'N'));

function world(buildings: PlacedBuilding[]) {
  const track = planStuntTrack(buildings, b => b.heading ?? 'N');
  const obstacles = new ObstacleMap(32, track.pieces.flatMap(p => stuntTrackObstacles(p)));
  obstacles.stunts = track;
  return {
    track,
    w: {
      surfaceAt: () => 'road', roadSpeedAt: () => 1, groundY: () => .02, obstacles,
      traffic: { getCars: () => [], setPlayer() {} },
    } as any,
  };
}

/** A car on the road at (x, z) heading north (yaw +90°) at `speed`. */
function car(w: any, x: number, z: number, speed: number) {
  const c = new CarTraveller(false);
  c.x = x; c.z = z; c.yaw = Math.PI / 2;
  c['settle'](w, 0, true);
  c.v = speed;
  c['dynamics'].synchronize(speed);
  return c;
}

/** Whether it came off anywhere but the end of a track that stops at z = `end`. */
const fellOff = (seen: { leaves: Array<{ z: number }> }, end: number) => seen.leaves.some(l => l.z > end + .05);

/** Drives for up to `seconds`, noting how the ride went. */
function drive(c: any, w: any, input: typeof idle, seconds: number, until?: () => boolean) {
  const seen = { boarded: false, upsideDown: false, top: -Infinity, leftAt: null as null | { z: number; y: number }, leaves: [] as Array<{ z: number; y: number }>, flew: false, types: new Set<string>() };
  for (let i = 0; i < seconds * 60 && !until?.(); i++) {
    const was = c['ride'];
    c.update(1 / 60, input, w);
    const ride = c['ride'];
    if (ride) {
      seen.boarded = true;
      seen.types.add(ride.piece.type);
      if (ride.frame.n.y < -0.5) seen.upsideDown = true;
      seen.top = Math.max(seen.top, c['rideY']);
    }
    if (was && !ride) {
      seen.leaves.push({ z: c.z, y: c['rideY'] });
      seen.leftAt ??= seen.leaves[0];
    }
    if (c['airborne']) seen.flew = true;
  }
  return seen;
}

test('every track piece is a catalogued one-cell building', () => {
  for (const type of [T.STUNT_STRAIGHT, T.STUNT_CLIMB, T.STUNT_LANDING, T.STUNT_TURN_LEFT, T.STUNT_TURN_RIGHT, T.STUNT_LOOP, T.STUNT_CORKSCREW, T.STUNT_WALL_RIDE]) {
    assert.deepEqual(BUILDING_DEFS[type].size, { w: 1, d: 1 }, type);
    assert.ok(BUILDING_DEFS[type].cost > 0, type);
  }
});

test('pieces in a row join into one track that climbs a level at each climb', () => {
  const run = northRun(T.STUNT_STRAIGHT, T.STUNT_CLIMB, T.STUNT_CLIMB, T.STUNT_LOOP, T.STUNT_LANDING);
  const slots = layoutStuntTrack(run);
  assert.deepEqual(run.map(b => [slots.get(b.id)!.level, slots.get(b.id)!.exitLevel]), [[0, 0], [0, 1], [1, 2], [2, 2], [2, 1]]);
  assert.equal(slots.get(run[0].id)!.next, run[1].id);
  assert.equal(slots.get(run[4].id)!.prev, run[3].id);
  // A landing ramp on its own starts a level up, to come down from.
  assert.deepEqual([...layoutStuntTrack([put(T.STUNT_LANDING, 3, 3, 'E')]).values()].map(s => [s.level, s.exitLevel]), [[1, 0]]);
  // A piece facing another way, or past a gap, starts a new track on the ground.
  const apart = layoutStuntTrack([put(T.STUNT_CLIMB, 5, 14, 'N'), put(T.STUNT_CLIMB, 5, 12, 'N'), put(T.STUNT_CLIMB, 6, 14, 'S')]);
  assert.deepEqual([...apart.values()].map(s => s.level), [0, 0, 0]);
});

test('turns carry the track round a corner, and the next piece snaps on where it ends', () => {
  const pieces = [put(T.STUNT_CLIMB, 5, 14, 'N'), put(T.STUNT_TURN_RIGHT, 5, 13, 'N'), put(T.STUNT_CLIMB, 6, 13, 'E'), put(T.STUNT_TURN_LEFT, 7, 13, 'E')];
  const slots = layoutStuntTrack(pieces);
  assert.deepEqual(pieces.map(b => slots.get(b.id)!.level), [0, 1, 1, 2]);
  assert.equal(slots.get(pieces[1].id)!.exit, 'E');
  assert.equal(slots.get(pieces[3].id)!.exit, 'N');
  assert.equal(stuntSnapHeading(pieces, { x: 7, z: 12 }), 'N', 'on from the left turn');
  assert.equal(stuntSnapHeading(pieces, { x: 8, z: 13 }), null, 'nothing points there');
  // Nothing carries on past a kicker's lip.
  assert.equal(stuntSnapHeading([put(T.STUNT_RAMP, 5, 5, 'N')], { x: 5, z: 4 }), null);
});

test('each piece starts exactly where the one before it ends, at its height', () => {
  const run = [...northRun(T.STUNT_STRAIGHT, T.STUNT_CLIMB, T.STUNT_LOOP, T.STUNT_TURN_RIGHT), put(T.STUNT_CORKSCREW, 6, 11, 'E'), put(T.STUNT_WALL_RIDE, 7, 11, 'E'), put(T.STUNT_TURN_LEFT, 8, 11, 'E'), put(T.STUNT_RAMP, 8, 10, 'N')];
  const { track } = world(run);
  assert.equal(track.pieces.length, run.length);
  for (const piece of track.pieces) {
    if (!piece.next) continue;
    const end = piece.frames[piece.frames.length - 1], start = piece.next.frames[0];
    assert.ok(Math.hypot(end.x - start.x, end.y - start.y, end.z - start.z) < 1e-6, `${piece.type} → ${piece.next.type}`);
    assert.ok(end.t.dot(start.t) > 0.99, `${piece.type} → ${piece.next.type} keeps its line`);
  }
  const loop = track.pieces.find(p => p.type === T.STUNT_LOOP)!;
  assert.ok(Math.abs(loop.frames[0].y - (.03 + STUNT_LEVEL_HEIGHT)) < 1e-9, 'the loop sits on top of the climb');
  assert.ok(stuntTrackGeometry(track.pieces).getAttribute('position').count > 0);
});

test('a car fast enough goes right round the loop, upside down at the top, and out the far side', () => {
  const { w } = world(northRun(T.STUNT_STRAIGHT, T.STUNT_STRAIGHT, T.STUNT_LOOP, T.STUNT_STRAIGHT));
  const c = car(w, 5.5, 15.6, 2.2);
  const seen = drive(c, w, gas, 6, () => c.z < 10.6);
  assert.ok(seen.boarded, 'drove onto the track from the road');
  assert.ok(seen.upsideDown, 'upside down at the top of the loop');
  assert.ok(seen.top > .7, `climbed the loop: ${seen.top}`);
  assert.ok(c.z < 10.6, `came out beyond it: z = ${c.z}`);
  assert.ok(!fellOff(seen, 11), `never fell off: ${JSON.stringify(seen.leaves)}`);
  c.dispose();
});

test('a car too slow for the loop never gets round it', () => {
  const { w } = world(northRun(T.STUNT_STRAIGHT, T.STUNT_LOOP, T.STUNT_STRAIGHT));
  const c = car(w, 5.5, 15.6, 1.1);
  const seen = drive(c, w, idle, 8);
  assert.ok(seen.boarded);
  assert.ok(!seen.types.has(T.STUNT_STRAIGHT) || c.z > 12.2, `rolled back or dropped out, at z = ${c.z}`);
  assert.ok(c.z > 12.2, `did not come out of the loop: z = ${c.z}`);
  c.dispose();
});

test('the corkscrew rolls a fast car over and sets it down beyond', () => {
  const { w } = world(northRun(T.STUNT_STRAIGHT, T.STUNT_STRAIGHT, T.STUNT_CORKSCREW, T.STUNT_STRAIGHT));
  const c = car(w, 5.5, 15.6, 2.4);
  const seen = drive(c, w, gas, 6, () => c.z < 10.6);
  assert.ok(seen.upsideDown, 'over the top of the tube');
  assert.ok(c.z < 10.6 && !fellOff(seen, 11), `through it: z = ${c.z}, left at ${JSON.stringify(seen.leaves)}`);
  c.dispose();
});

test('the wall ride takes a car up the wall and back down', () => {
  const { w } = world(northRun(T.STUNT_STRAIGHT, T.STUNT_STRAIGHT, T.STUNT_WALL_RIDE, T.STUNT_STRAIGHT));
  const c = car(w, 5.5, 15.6, 2.4);
  const seen = drive(c, w, gas, 6, () => c.z < 10.6);
  assert.ok(seen.top > .2, `up the wall: ${seen.top}`);
  assert.ok(c.z < 10.6 && !fellOff(seen, 11), `rode it out: ${JSON.stringify(seen.leaves)}`);
  c.dispose();
});

test('a raised kicker launches the car, and a landing ramp past the gap catches it', () => {
  // Up two levels and off the kicker's lip at about 90 km/h: it flies some seven cells, onto a landing ramp.
  const pieces = [...northRun(T.STUNT_STRAIGHT, T.STUNT_CLIMB, T.STUNT_CLIMB, T.STUNT_RAMP), put(T.STUNT_LANDING, 5, 4, 'N'), put(T.STUNT_STRAIGHT, 5, 3, 'N')];
  const { w } = world(pieces);
  const c = car(w, 5.5, 15.6, 2.2);
  const seen = drive(c, w, gas, 6, () => c.z < 2.5);
  assert.ok(seen.flew, 'flew off the lip');
  assert.ok(seen.leftAt && seen.leftAt.z < 11.1 && seen.leftAt.z > 10.9, `left from the lip: ${JSON.stringify(seen.leftAt)}`);
  assert.ok(seen.top > .5, 'from two levels up');
  assert.ok(seen.types.has(T.STUNT_LANDING), 'came down on the landing ramp');
  assert.ok(c.z < 2.5, `rolled on past it: ${c.z}`);
  c.dispose();
});

test('a banked turn takes the car round the corner without steering', () => {
  const pieces = [...northRun(T.STUNT_STRAIGHT, T.STUNT_TURN_RIGHT), put(T.STUNT_STRAIGHT, 6, 13, 'E'), put(T.STUNT_STRAIGHT, 7, 13, 'E')];
  const { w } = world(pieces);
  const c = car(w, 5.5, 15.6, 2);
  drive(c, w, gas, 4, () => c.x > 7.8);
  assert.ok(c.x > 7.8 && Math.abs(c.z - 13.5) < .2, `round the corner: (${c.x}, ${c.z})`);
  assert.ok(Math.abs(c.yaw) < .05, `heading east: ${c.yaw}`);
  c.dispose();
});

test('a raised deck is a wall to a car on the road beside it, which can drive under one high enough', () => {
  // Three levels up a run of climbs, with a road car crossing under the top.
  const { w } = world(northRun(T.STUNT_CLIMB, T.STUNT_CLIMB, T.STUNT_CLIMB, T.STUNT_STRAIGHT));
  const side = new CarTraveller(false);
  side.x = 3; side.z = 13.5; side.yaw = 0;
  side['settle'](w, 0, true);
  for (let i = 0; i < 180; i++) side.update(1 / 60, gas, w);
  assert.ok(side.x < 5.4, `stopped beside the second climb: ${side.x}`);
  assert.equal(side['ride'], null);
  side.dispose();
  const under = new CarTraveller(false);
  // Clear of the leg under the middle of the deck.
  under.x = 3; under.z = 11.25; under.yaw = 0;
  under['settle'](w, 0, true);
  for (let i = 0; i < 180; i++) under.update(1 / 60, gas, w);
  assert.ok(under.x > 6.5, `drove under the top: ${under.x}`);
  under.dispose();
});

test('the town draws its track, and keeps a kicker on its own as the plain ramp', () => {
  const buildings = [...northRun(T.STUNT_STRAIGHT, T.STUNT_CLIMB, T.STUNT_LOOP), put(T.STUNT_RAMP, 9, 9, 'E')];
  const city = new CityBuildings();
  city.rebuild(buildings, indexRoads(buildings), { style: CITY_STYLES.classic, skyline: 1 });
  assert.equal(city.group.children.filter((child: any) => child.name === 'stunt-track').length, 1);
  assert.equal(city.group.children.filter((child: any) => child.name === 'stunt-ramps').length, 1);
  assert.equal(city.getStuntTrack().pieces.length, 3);
  city.rebuild(buildings, indexRoads(buildings), { style: CITY_STYLES.classic, skyline: 1 });
  assert.equal(city.group.children.filter((child: any) => child.name === 'stunt-track').length, 1);
});

test('the placement preview stands a piece at the level it will join the track at, on legs to the ground', () => {
  const box = (level?: number) => { const g = stuntPiecePreview(T.STUNT_STRAIGHT, 'N', level).geometry; g.computeBoundingBox(); return g.boundingBox!; };
  assert.ok(box().max.y < .1, 'on the ground on its own');
  const raised = box(3);
  assert.ok(Math.abs(raised.max.y - (.03 + 3 * STUNT_LEVEL_HEIGHT + .035)) < .01, `three levels up: ${raised.max.y}`);
  assert.ok(raised.min.y <= 1e-6, 'its legs reach the ground');
});

test('a car on the road drives straight onto a track starting with any piece, even from a standstill', () => {
  for (const first of [T.STUNT_STRAIGHT, T.STUNT_CLIMB, T.STUNT_LOOP, T.STUNT_TURN_LEFT, T.STUNT_TURN_RIGHT, T.STUNT_CORKSCREW, T.STUNT_WALL_RIDE]) {
    for (const speed of [0, 2]) {
      const { w } = world([put(first, 5, 14, 'N'), put(T.STUNT_CLIMB, 5, 13, 'N')]);
      const c = car(w, 5.5, 15.6, speed);
      const seen = drive(c, w, gas, 4);
      assert.ok(seen.boarded, `${first} at ${speed}: got on`);
      assert.ok(c.z < 14.5 || Math.abs(c.x - 5.5) > .4, `${first} at ${speed}: got past its foot, at (${c.x}, ${c.z})`);
      c.dispose();
    }
  }
});

test('a car backing off the foot of a track rolls back onto the road', () => {
  const { w } = world([put(T.STUNT_CLIMB, 5, 14, 'N')]);
  const c = car(w, 5.5, 15.25, 0.6);
  drive(c, w, idle, 1, () => !!c['ride']);
  assert.ok(c['ride'], 'got on');
  drive(c, w, { ...idle, back: true }, 4);
  assert.equal(c['ride'], null);
  assert.ok(c.z > 15.3, `back on the road: ${c.z}`);
  c.dispose();
});
