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
const { Crowd, CHILD_SHARE, MAX_CROWD, makeRandom } = await import('../src/world/people/Crowd.ts');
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

test('people wait at the stops, ride the bus and step off at their stop', () => {
  const b = crossroads();
  const crowd = new Crowd(makeRandom(11));
  crowd.setGraph(graphOf(b));
  crowd.setDemand({ population: 800, homes: new Map() });
  crowd.setBusLines([{ id: 'L', stops: [{ x: 3, z: 10 }, { x: 17, z: 10 }] }]);
  const bus = { id: 1, lineId: 'L', x: 10.5, z: 10.5, stop: null as number | null };
  const holds: number[] = [];
  crowd.setBusControl({ buses: () => [bus], hold: (id, seconds) => holds.push(seconds) });
  const run = (seconds: number) => { for (let t = 0; t < seconds; t += 0.25) crowd.update(0.25); };

  run(20);
  const before = crowd.lineRidership('L');
  assert.ok(before.waiting > 0, 'people wait at the first stop');
  // Waiting people stand still by the kerb of the stop, facing the road.
  const waiting = crowd.walkers.filter(w => w.idle && Math.abs(w.x - 3.5) < 0.6 && Math.abs(w.z - 10.5) < 0.8);
  assert.ok(waiting.length > 0);
  for (const w of waiting) assert.ok(Math.abs(w.z - 10.5) > 0.5, 'on the sidewalk, not the road');

  // The bus calls at stop 0: they board, and it waits for them.
  bus.x = 3.5; bus.stop = 0;
  run(8);
  assert.ok(holds.length > 0, 'the bus was held while people boarded');
  const aboard = crowd.lineRidership('L').riding;
  assert.ok(aboard > 0 && aboard <= 40, `people aboard (${aboard})`);
  assert.equal(crowd.lineRidership('L').waiting, 0, 'nobody left behind with room aboard');

  // On the way, nobody aboard shows on the street.
  bus.stop = null; bus.x = 10.5;
  run(2);
  const hidden = crowd.walkers.filter(w => w.presence === 0 && Math.abs(w.x - 10.5) < 0.01);
  assert.equal(hidden.length, aboard);

  // At the last stop everyone gets off, one by one, and walks on.
  bus.x = 17.5; bus.stop = 1;
  run(4);
  assert.equal(crowd.lineRidership('L').riding, 0);
  const off = crowd.walkers.filter(w => w.presence > 0 && Math.hypot(w.x - 17.5, w.z - 10.5) < 1.2);
  assert.ok(off.length > 0, 'riders appear by the stop');
});

test('with no bus coming, people give up and walk back', () => {
  const b = crossroads();
  const crowd = new Crowd(makeRandom(13));
  crowd.setGraph(graphOf(b));
  crowd.setDemand({ population: 600, homes: new Map() });
  crowd.setBusLines([{ id: 'L', stops: [{ x: 3, z: 10 }, { x: 17, z: 10 }] }]);
  crowd.setBusControl({ buses: () => [], hold: () => {} });
  for (let t = 0; t < 10; t += 0.5) crowd.update(0.5);
  assert.ok(crowd.lineRidership('L').waiting > 0);
  // New riders keep arriving, but nobody waits more than two minutes.
  const waitedSince = new Map<object, number>();
  for (let t = 0; t < 400; t += 0.5) {
    crowd.update(0.5);
    for (const w of crowd.walkers) {
      if (!w.idle) { waitedSince.delete(w); continue; }
      if (!waitedSince.has(w)) waitedSince.set(w, t);
      assert.ok(t - waitedSince.get(w)! <= 125, 'gave up within two minutes');
    }
  }
});

/** A stand-in dispatcher: cabs appear where they are sent, and move on only when the test says. */
function fakeCabs(limit: number) {
  type Kerb = { x: number; z: number; side: number };
  const cabs = new Map<number, { x: number; z: number; stage: 'coming' | 'waiting' | 'carrying' | 'arrived'; from: Kerb; to: Kerb; boarded: boolean }>();
  const log: string[] = [];
  let next = 1;
  return {
    cabs, log,
    control: {
      available: () => true,
      request: (from: Kerb, to: Kerb) => {
        if ([...cabs.values()].length >= limit) return null;
        const id = next++;
        cabs.set(id, { x: from.x + 0.5, z: from.z + 0.5, stage: 'coming' as const, from, to, boarded: false });
        log.push(`request ${id}`);
        return id;
      },
      cab: (id: number) => cabs.get(id) ?? null,
      boarded: (id: number) => { const c = cabs.get(id); if (c?.stage === 'waiting') { c.stage = 'carrying'; c.boarded = true; } log.push(`boarded ${id}`); },
      released: (id: number) => { cabs.delete(id); log.push(`released ${id}`); },
      cancel: (id: number) => { cabs.delete(id); log.push(`cancel ${id}`); },
    },
  };
}

test('people hail a cab at the kerb outside, ride it and get out at the far door', () => {
  const b = crossroads();
  const crowd = new Crowd(makeRandom(21));
  crowd.setGraph(graphOf(b));
  crowd.setDemand({ population: 800, homes: new Map() });
  const fake = fakeCabs(1);
  crowd.setCabControl(fake.control);
  const run = (seconds: number) => { for (let t = 0; t < seconds; t += 0.25) crowd.update(0.25); };

  run(30);
  assert.equal(fake.cabs.size, 1, 'someone sent for a cab');
  const [id, cab] = [...fake.cabs][0];
  assert.equal(crowd.cabRidership().hailing, 1);
  // They wait on their kerb, on the sidewalk, facing the road.
  const [dx, dz] = [[1, 0], [0, 1], [-1, 0], [0, -1]][cab.from.side];
  const hailer = crowd.walkers.find(w => w.idle && w.presence === 1
    && Math.abs((w.x - cab.from.x - 0.5) * dx + (w.z - cab.from.z - 0.5) * dz - 0.57) < 0.06);
  assert.ok(hailer, 'someone stands at the kerb of the cab\'s cell');
  assert.ok(Math.abs(hailer.fx + dx) < 0.01 && Math.abs(hailer.fz + dz) < 0.01, 'facing the road');

  // The cab pulls up: they get in and vanish into it.
  cab.stage = 'waiting';
  run(6);
  assert.ok(fake.log.includes(`boarded ${id}`));
  assert.equal(cab.stage, 'carrying');
  assert.equal(hailer.presence, 0, 'inside the cab');
  cab.x = 10.5; cab.z = 10.5;
  run(1);
  assert.ok(Math.abs(hailer.x - 10.5) < 1e-6, 'carried along with it');

  // At the far kerb they get out and walk in at the door.
  cab.x = cab.to.x + 0.5; cab.z = cab.to.z + 0.5; cab.stage = 'arrived';
  run(2);
  assert.ok(fake.log.includes(`released ${id}`));
  assert.equal(crowd.cabRidership().riding, 0);
  assert.ok(hailer.presence > 0 && Math.hypot(hailer.x - cab.x, hailer.z - cab.z) < 1, 'out beside the cab');
  run(20);
  assert.ok(!crowd.walkers.includes(hailer), 'gone in at the door');
});

test('with no cab coming, people give up and go back in', () => {
  const b = crossroads();
  const crowd = new Crowd(makeRandom(23));
  crowd.setGraph(graphOf(b));
  crowd.setDemand({ population: 800, homes: new Map() });
  const fake = fakeCabs(2);
  crowd.setCabControl(fake.control);
  for (let t = 0; t < 30; t += 0.5) crowd.update(0.5);
  assert.ok(crowd.cabRidership().hailing > 0);
  for (let t = 0; t < 90; t += 0.5) crowd.update(0.5);
  assert.ok(fake.log.some(l => l.startsWith('cancel')), 'cabs that never came were called off');
  // A cab sent away (taken off its fare) leaves nobody waiting for nothing either.
  for (const id of [...fake.cabs.keys()]) fake.cabs.delete(id);
  fake.control.available = () => false;
  for (let t = 0; t < 70; t += 0.5) crowd.update(0.5);
  assert.equal(crowd.cabRidership().hailing, 0);
});

/** A car bearing down on whoever stands at (x, z), from `back` cells behind them, going east. */
const carAt = (x: number, z: number, speed: number, back = 0.1) => ({
  x: x - back, z, yaw: 0, vx: speed, vz: 0, halfLength: 0.13, halfWidth: 0.05,
});

function busyStreet(night = 0) {
  const crowd = new Crowd(makeRandom(11));
  crowd.setGraph(graphOf(crossroads()));
  crowd.setDemand({ population: 2000, homes: new Map() });
  crowd.setNight(night);
  crowd.update(0.1);
  return crowd;
}

test('a car that runs into someone knocks them down, and they leave the walkers', () => {
  const crowd = busyStreet();
  const victim = crowd.walkers.find(w => w.presence >= 1 && !w.child)!;
  const before = crowd.walkers.length;
  const { x, z } = victim;
  crowd.update(0.001, [], [carAt(x, z, 1.2)]);
  assert.ok(!crowd.walkers.includes(victim));
  assert.ok(crowd.walkers.length < before);
  assert.ok(crowd.fallen.length >= 1);
  const hits = crowd.takeHits();
  assert.ok(hits.length >= 1);
  assert.ok(hits[0].dx > 0.5, 'thrown on the way the car went');
  assert.equal(crowd.takeHits().length, 0, 'each hit is told once');
});

test('a hard hit throws them through the air; they come down, skid and lie still', () => {
  const crowd = busyStreet();
  const victim = crowd.walkers.find(w => w.presence >= 1 && !w.child)!;
  const { x, z } = victim;
  crowd.update(0.001, [], [carAt(x, z, 1.5)]);
  const body = crowd.fallen.find(f => f.look === victim.look)!;
  let highest = 0;
  for (let t = 0; t < 8; t += 0.05) {
    crowd.update(0.05);
    highest = Math.max(highest, body.y);
  }
  assert.ok(highest > 0.02, 'off the ground');
  assert.equal(body.y, 0);
  assert.ok(body.still > 0, 'lying still');
  assert.ok(body.x - x > 0.3, 'thrown some way down the road');
  // The somersaults end upright, so the fall clip lays them flat.
  assert.ok(Math.abs(Math.sin(body.tumble)) < 1e-6 && Math.cos(body.tumble) > 0.999);
});

test('a car at a crawl, or pulling away, hurts nobody', () => {
  const crowd = busyStreet();
  const victim = crowd.walkers.find(w => w.presence >= 1 && !w.child)!;
  const { x, z } = victim;
  crowd.update(0.001, [], [carAt(x, z, 0.05)]);
  crowd.update(0.001, [], [carAt(x, z, -1, 0.1)]);
  assert.ok(crowd.walkers.includes(victim));
  assert.equal(crowd.fallen.length, 0);
});

test('traffic stops short of someone lying in the road, until they are taken away', () => {
  const crowd = busyStreet();
  crowd.setCarriageway(() => true);
  const victim = crowd.walkers.find(w => w.presence >= 1 && !w.child)!;
  crowd.update(0.001, [], [carAt(victim.x, victim.z, 0.3)]);
  for (let t = 0; t < 5; t += 0.1) crowd.update(0.1);
  const body = crowd.fallen[0];
  assert.ok(crowd.isCrossing(Math.floor(body.x), Math.floor(body.z)));
  for (let t = 0; t < 100; t += 1) crowd.update(1);
  assert.equal(crowd.fallen.length, 0);
});

test('now and then a crowd gathers outside a government building with placards, then goes home', () => {
  const b = crossroads();
  // A city hall on the corner lot north-west of the junction, in place of a home.
  const at = b.findIndex(x => x.position.x === 8 && x.position.z === 9);
  const hall = lot(BuildingType.GOV_CITY_HALL, 8, 9);
  b[at] = hall;
  const g = graphOf(b);
  const crowd = new Crowd(makeRandom(5));
  crowd.setGraph(g);
  crowd.setDemand({ population: 3000, homes: new Map() });
  crowd.update(0.1);
  const everyday = crowd.walkers.length;
  assert.equal(crowd.protest(), null, 'no demonstration straight away');

  // Left to itself, one starts within the hour.
  let waited = 0;
  while (!crowd.protest() && waited < 3600) { crowd.update(0.5); waited += 0.5; }
  assert.ok(crowd.protest(), 'a demonstration started');
  assert.equal(crowd.protest()!.building, hall.id);

  // They arrive and stand on the sidewalk in front of it, carrying signs.
  let most = 0;
  for (let t = 0; t < 200; t += 0.5) {
    crowd.update(0.5);
    most = Math.max(most, crowd.protest()?.rallying ?? 0);
  }
  assert.ok(most >= 6, `a crowd gathered (${most})`);
  const standing = crowd.walkers.filter(w => w.placard !== undefined && w.idle);
  assert.ok(standing.length >= 6);
  for (const w of standing) {
    assert.ok(Math.abs(w.x - 8.5) < 0.6 && w.z > 10 - 0.3 && w.z < 10, `stands outside the hall (${w.x.toFixed(2)},${w.z.toFixed(2)})`);
    assert.ok(w.fz < 0, 'faces the building');
    assert.equal(w.onRoad, false);
  }
  for (let i = 0; i < standing.length; i++) {
    for (let j = i + 1; j < standing.length; j++) {
      const gap = Math.hypot(standing[i].x - standing[j].x, standing[i].z - standing[j].z);
      assert.ok(gap > 0.03, `not on top of each other (${gap.toFixed(3)}: ${standing[i].x.toFixed(3)},${standing[i].z.toFixed(3)} of ${standing.length})`);
    }
  }
  assert.ok(Math.abs(crowd.walkers.filter(w => w.placard === undefined).length - everyday) <= 6, 'the everyday crowd carries on');

  // In time they all head home, and the placards leave the street.
  for (let t = 0; t < 900 && crowd.protest(); t += 0.5) crowd.update(0.5);
  assert.equal(crowd.protest(), null, 'it broke up');
  for (let t = 0; t < 600; t += 0.5) crowd.update(0.5);
  assert.equal(crowd.walkers.filter(w => w.placard !== undefined).length, 0, 'everyone went home');
});

test('no demonstrations without a government building, nor at night', () => {
  const crowd = new Crowd(makeRandom(9));
  crowd.setGraph(graphOf(crossroads()));
  crowd.setDemand({ population: 3000, homes: new Map() });
  assert.equal(crowd.startProtest(), false);
  for (let t = 0; t < 3600; t += 1) crowd.update(1);
  assert.equal(crowd.protest(), null);

  const b = crossroads();
  b[b.findIndex(x => x.position.x === 8 && x.position.z === 9)] = lot(BuildingType.GOV_COURTHOUSE, 8, 9);
  const night = new Crowd(makeRandom(9));
  night.setGraph(graphOf(b));
  night.setDemand({ population: 3000, homes: new Map() });
  night.setNight(1);
  for (let t = 0; t < 3600; t += 1) night.update(1);
  assert.equal(night.protest(), null);
  assert.equal(night.startProtest(), true, 'though one can still be called');
});

test('some of the people out by day are children, and cars, shots and blows never hurt them', () => {
  const crowd = busyStreet();
  const children = crowd.walkers.filter(w => w.child && w.presence >= 1);
  assert.ok(children.length > 0, 'children are out');
  assert.ok(children.length < crowd.walkers.length * CHILD_SHARE * 2.5, 'most people are grown up');
  for (const child of children) {
    assert.equal(crowd.shoot(child, 1, 0, 1), false);
    crowd.update(0.001, [], [carAt(child.x, child.z, 1.5)]);
    assert.ok(crowd.walkers.includes(child), 'still walking');
    assert.ok(!crowd.fallen.some(f => f.look === child.look));
  }
});

test('children stay in after dark, and do not demonstrate', () => {
  const crowd = busyStreet(1);
  assert.ok(crowd.walkers.length > 0);
  assert.ok(crowd.walkers.every(w => !w.child));
  const day = busyStreet();
  for (let t = 0; t < 120; t += 0.25) day.update(0.25);
  assert.ok(day.walkers.every(w => !w.child || w.placard === undefined));
});

test('the Rocketbox crowd pack holds together', async () => {
  const { readFile, stat } = await import('node:fs/promises');
  const folder = new URL('../public/models/rocketbox-crowd/', import.meta.url);
  const pack = JSON.parse(await readFile(new URL('people.json', folder), 'utf8'));
  const { size } = await stat(new URL('people.bin', folder));
  assert.equal(pack.figures.filter((f: { child?: boolean }) => f.child).length, 4);
  assert.equal(pack.figures.filter((f: { child?: boolean }) => !f.child).length, 12);
  for (const [name, body] of Object.entries<{ bones: number; rows: number; clips: Array<Record<string, never>>; seated?: Record<string, number> }>(pack.bodies)) {
    assert.ok(body.bones + body.rows * pack.bones * 24 <= size);
    // Every row is a clip frame, but for the two still seated frames at the end (see SeatedCrowd).
    assert.equal(body.clips.reduce((n, c) => n + Number(c.frames), 0) + Object.keys(body.seated ?? {}).length, body.rows);
    assert.ok(body.clips.some(c => c.walk && Number(c.stride) > 0.6), `${name} walks`);
    assert.ok(body.clips.some(c => !c.walk && !c.oneShot), `${name} stands`);
    assert.equal(body.clips.some(c => c.oneShot && !c.act), name === 'male' || name === 'female', 'only grown-ups have a fall clip');
  }
  for (const f of pack.figures) {
    assert.ok(pack.bodies[f.body]);
    assert.ok(f.triangles < 3700, `${f.name}: ${f.triangles} triangles`);
    assert.ok(f.weights + f.vertices * 4 <= size);
    await stat(new URL(pack.textures[f.texture], folder));
  }
});
