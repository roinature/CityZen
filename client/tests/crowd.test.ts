import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BuildingType, ZoneDensity, type PlacedBuilding } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { SidewalkGraph, WALK_LINE } = await import('../src/world/people/SidewalkGraph.ts');
const { Crowd, MAX_CROWD, makeRandom } = await import('../src/world/people/Crowd.ts');
const { indexRoads } = await import('../src/world/RoadSurface.ts');

let ids = 0;
const lot = (type: BuildingType, x: number, z: number, extra: Partial<PlacedBuilding> = {}): PlacedBuilding => ({
  id: `${type}-${x}-${z}-${ids++}`, type, position: { x, z }, placedBy: 'test', placedAt: 0, ...extra,
} as PlacedBuilding);
const street = (x: number, z: number) => lot(BuildingType.ROAD_STREET, x, z);
const home = (x: number, z: number) => lot(BuildingType.ZONE_RESIDENTIAL, x, z, { developmentLevel: 1, density: ZoneDensity.LOW });
const shop = (x: number, z: number) => lot(BuildingType.ZONE_COMMERCIAL, x, z, { developmentLevel: 1, density: ZoneDensity.LOW });

/** A plus-shaped junction: an east-west street at z=10 crossed by a north-south one at x=10, lots all along. */
function crossroads(): PlacedBuilding[] {
  const b: PlacedBuilding[] = [];
  for (let i = 2; i <= 18; i++) {
    b.push(street(i, 10));
    if (i !== 10) b.push(street(10, i));
  }
  for (let i = 2; i <= 18; i++) {
    if (i === 10) continue;
    b.push((i % 3 ? home : shop)(i, 9), (i % 2 ? home : shop)(i, 11));
    b.push(home(9, i), shop(11, i));
  }
  return b;
}

const graphOf = (b: PlacedBuilding[]) => SidewalkGraph.build(b, indexRoads(b), 30);

test('sidewalks run along both sides of a street and join up end to end', () => {
  const b = [street(5, 5), street(6, 5), street(7, 5), home(5, 4), home(6, 4), home(7, 4), home(5, 6), home(6, 6), home(7, 6)];
  const g = graphOf(b);
  const H = WALK_LINE;
  // North side: from x=5 to x=8 at z = 5 - H, continuous.
  const north = g.nodes.filter(n => Math.abs(n.z - (5 - H)) < 1e-6);
  assert.ok(north.length >= 4);
  const west = g.nodes.findIndex(n => Math.abs(n.z - (5 - H)) < 1e-6 && Math.abs(n.x - 5) < 1e-6);
  const east = g.nodes.findIndex(n => Math.abs(n.z - (5 - H)) < 1e-6 && Math.abs(n.x - 8) < 1e-6);
  const path = g.route(west, east)!;
  assert.ok(path, 'north sidewalk is one walk');
  const length = path.slice(1).reduce((n, id, i) => n + g.edge(path[i], id)!.length, 0);
  assert.ok(Math.abs(length - 3) < 1e-6);
  // A door for each home, on its own side.
  assert.equal(g.doors.length, 6);
  for (const d of g.doors) assert.ok(d.z < 5 ? d.building.position.z === 4 : d.building.position.z === 6);
});

test('at a junction people cross the road on the crossing, not through the middle', () => {
  const g = graphOf(crossroads());
  const crossings = g.nodes.flatMap(n => n.edges.filter(e => e.crossing));
  // One crossing over each of the four arms, walkable both ways.
  assert.equal(crossings.length, 8);
  for (const e of crossings) assert.equal(e.crossing!.length, 1);
  // Corner to opposite corner goes over two crossings.
  const H = WALK_LINE;
  const nw = g.nodes.findIndex(n => Math.abs(n.x - (10 - H)) < 1e-6 && Math.abs(n.z - (10 - H)) < 1e-6);
  const se = g.nodes.findIndex(n => Math.abs(n.x - (11 + H)) < 1e-6 && Math.abs(n.z - (11 + H)) < 1e-6);
  assert.ok(nw >= 0 && se >= 0);
  const path = g.route(nw, se)!;
  const over = path.slice(1).filter((id, i) => g.edge(path[i], id)!.crossing).length;
  assert.equal(over, 2);
});

test('a bend carries its sidewalk round the outside of the curve', () => {
  // East along z=5 to x=8, then south down x=8.
  const b = [street(5, 5), street(6, 5), street(7, 5), street(8, 5), street(8, 6), street(8, 7)];
  for (let x = 4; x <= 9; x++) b.push(home(x, 4));
  for (let z = 5; z <= 8; z++) b.push(home(9, z));
  const g = graphOf(b);
  const H = WALK_LINE;
  const from = g.nodes.findIndex(n => Math.abs(n.x - 5) < 1e-6 && Math.abs(n.z - (5 - H)) < 1e-6);
  const to = g.nodes.findIndex(n => Math.abs(n.x - (9 + H)) < 1e-6 && Math.abs(n.z - 8) < 1e-6);
  assert.ok(from >= 0 && to >= 0);
  const path = g.route(from, to)!;
  assert.ok(path, 'the outside of the bend is one walk');
  const arc = path.slice(1).map((id, i) => g.edge(path[i], id)!).find(e => e.via);
  assert.ok(arc, 'goes round the curve');
  for (const p of arc!.via!) assert.ok(Math.abs(Math.hypot(p.x - 8, p.z - 6) - (1 + H)) < 1e-6);
});

test('no sidewalk beside water, and no crossing over a highway', () => {
  const b = [street(5, 5), street(6, 5)];
  const g = SidewalkGraph.build(b, indexRoads(b), 30, (x, z) => z === 4);
  assert.ok(g.nodes.length > 0);
  assert.ok(g.nodes.every(n => n.z >= 5), 'nothing on the water side');
  // Lots either side of a highway: no way over it.
  const h = [lot(BuildingType.ROAD_HIGHWAY, 5, 5), street(4, 5), street(4, 6), street(7, 5), street(7, 6)];
  for (let z = 3; z <= 8; z++) h.push(home(3, z), home(8, z));
  const hg = SidewalkGraph.build(h, indexRoads(h), 30);
  assert.ok(hg.nodes.every(n => n.edges.every(e => !e.crossing?.some(c => c === '5,5' || c === '6,5'))));
});

test('the crowd follows the population, thins at night and walks the sidewalks', () => {
  const b = crossroads();
  const g = graphOf(b);
  const crowd = new Crowd(makeRandom(7));
  crowd.setGraph(g);
  crowd.setDemand({ population: 600, homes: new Map(b.filter(x => x.type === BuildingType.ZONE_RESIDENTIAL).map(x => [x.id, 12])) });
  assert.equal(crowd.target(), 60);
  crowd.update(0.1);
  assert.equal(crowd.walkers.length, 60, 'the town starts out busy');
  const onSidewalk = (w: { x: number; z: number; onRoad: boolean; presence: number }) => {
    // Away from the road cells, unless crossing or stepping through a door.
    const cx = Math.floor(w.x), cz = Math.floor(w.z);
    const road = (cz === 10 && cx >= 2 && cx <= 18) || (cx === 10 && cz >= 2 && cz <= 18);
    return !road || w.onRoad;
  };
  for (let i = 0; i < 600; i++) {
    crowd.update(0.5);
    for (const w of crowd.walkers) assert.ok(onSidewalk(w), `walker at ${w.x.toFixed(2)},${w.z.toFixed(2)} is on the road`);
  }
  assert.ok(Math.abs(crowd.walkers.length - 60) <= 4, `stays near its size (${crowd.walkers.length})`);
  crowd.setNight(1);
  assert.equal(crowd.target(), 18);
  crowd.setDemand({ population: 1e6, homes: new Map() });
  crowd.setNight(0);
  assert.ok(crowd.target() <= MAX_CROWD);
});

test('people wait at the kerb for a car, and cars wait for people on the crossing', () => {
  // Just two lots facing each other across the street at a junction corner.
  const b = crossroads();
  const g = graphOf(b);
  const crowd = new Crowd(makeRandom(3));
  crowd.setGraph(g);
  crowd.setDemand({ population: 2000, homes: new Map() });
  // A car parked in the middle of the junction blocks every crossing.
  const cars = [{ x: 10.5, z: 10.5 }];
  let waited = 0;
  let crossed = 0;
  for (let i = 0; i < 200; i++) {
    crowd.update(0.2, cars);
    waited = Math.max(waited, crowd.walkers.filter(w => w.idle).length);
    for (let x = 8; x <= 12; x++) for (let z = 8; z <= 12; z++) if (crowd.isCrossing(x, z)) crossed++;
  }
  assert.ok(waited > 0, 'someone waited at the kerb');
  // Nobody waits forever: after a while they cross, and the car would have to stop.
  for (let i = 0; i < 400; i++) {
    crowd.update(0.2, cars);
    for (let x = 8; x <= 12; x++) for (let z = 8; z <= 12; z++) if (crowd.isCrossing(x, z)) crossed++;
  }
  assert.ok(crossed > 0);
});

test('a rebuild keeps the trips the new sidewalks still carry', () => {
  const b = crossroads();
  const crowd = new Crowd(makeRandom(5));
  crowd.setGraph(graphOf(b));
  crowd.setDemand({ population: 400, homes: new Map() });
  crowd.update(0.1);
  const before = crowd.walkers.length;
  // Something built far away changes nothing for the people out walking.
  const more = [...b, lot(BuildingType.PARK, 25, 25)];
  crowd.setGraph(graphOf(more));
  assert.equal(crowd.walkers.length, before);
});
