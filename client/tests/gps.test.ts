import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

const { GpsNavigator, findRoute, formatDistance, guide, nearestRoad, simplify, turnAt } = await import('../src/world/explore/Gps.ts');
type Network = Parameters<typeof findRoute>[0];

/** A road network drawn as text: '#' a street, '=' a highway (twice as fast), anything else no road. */
function roads(rows: string[]): Network {
  const at = (x: number, z: number) => rows[z]?.[x] ?? ' ';
  return {
    isRoad: (x, z) => at(x, z) === '#' || at(x, z) === '=',
    cost: (x, z) => at(x, z) === '=' ? 0.5 : 1,
    minCost: 0.5,
    bounds: { x0: 0, z0: 0, x1: Math.max(...rows.map(r => r.length)), z1: rows.length },
  };
}

test('the nearest road is found ring by ring, and none past the reach', () => {
  const net = roads(['.....', '.....', '....#']);
  assert.deepEqual(nearestRoad(net, { x: 0.5, z: 0.5 }), { x: 4, z: 2 });
  assert.equal(nearestRoad(net, { x: 0.5, z: 0.5 }, 2), null);
});

test('a route follows the streets round a corner, ending at the points themselves', () => {
  const net = roads([
    '#####',
    '....#',
    '....#',
  ]);
  const route = findRoute(net, { x: 0.5, z: 0.5 }, { x: 4.5, z: 2.5 });
  assert.deepEqual(route, [{ x: 0.5, z: 0.5 }, { x: 4.5, z: 0.5 }, { x: 4.5, z: 2.5 }]);
});

test('no road between the ends: no route', () => {
  const net = roads([
    '##..##',
  ]);
  assert.equal(findRoute(net, { x: 0.5, z: 0.5 }, { x: 5.5, z: 0.5 }), null);
});

test('a faster road wins over a shorter street', () => {
  const net = roads([
    '#####',
    '=...=',
    '=====',
  ]);
  // The street along the top is 4 cells; the highway round the bottom is 8 at half the cost each, so it is as quick,
  // and with the top made slow it wins.
  const slowTop = { ...net, cost: (x: number, z: number) => z === 0 && x > 0 && x < 4 ? 3 : net.cost(x, z) };
  const route = findRoute(slowTop, { x: 0.5, z: 0.5 }, { x: 4.5, z: 0.5 })!;
  assert.ok(route.some(p => p.z === 2.5), 'goes round by the highway');
});

test('straight runs collapse to their ends', () => {
  assert.deepEqual(simplify([{ x: 0, z: 0 }, { x: 1, z: 0 }, { x: 2, z: 0 }, { x: 2, z: 0 }, { x: 2, z: 1 }]),
    [{ x: 0, z: 0 }, { x: 2, z: 0 }, { x: 2, z: 1 }]);
});

test('turns read as seen from above with north up', () => {
  // Heading north (-z), then east: a right turn. Then west: a left.
  assert.equal(turnAt({ x: 0, z: 1 }, { x: 0, z: 0 }, { x: 1, z: 0 }), 'right');
  assert.equal(turnAt({ x: 0, z: 1 }, { x: 0, z: 0 }, { x: -1, z: 0 }), 'left');
  assert.equal(turnAt({ x: 0, z: 2 }, { x: 0, z: 1 }, { x: 0, z: 0 }), 'straight');
});

test('guidance names the next turn and how far it is, and what is left in all', () => {
  const route = [{ x: 0, z: 10 }, { x: 0, z: 0 }, { x: 5, z: 0 }];
  const heading = Math.PI / 2; // facing north
  const g = guide(route, { x: 0, z: 6 }, heading);
  assert.equal(g.turn, 'right');
  assert.equal(g.turnIn, 6);
  assert.equal(g.remaining, 11);
  // Past the corner, the next thing is arriving.
  const later = guide(route, { x: 2, z: 0 }, 0);
  assert.equal(later.turn, 'arrive');
  assert.equal(later.remaining, 3);
});

test('facing the wrong way on a long stretch says to turn round', () => {
  const route = [{ x: 0, z: 10 }, { x: 0, z: 0 }];
  const g = guide(route, { x: 0, z: 8 }, -Math.PI / 2); // facing south, away from the way
  assert.equal(g.turn, 'uturn');
});

test('the navigator goes straight there without roads, routes along them with, and stops on arrival', () => {
  const nav = new GpsNavigator();
  const target = { x: 4.5, z: 2.5 };
  const direct = nav.update(0.016, { x: 0.5, z: 0.5 }, 0, target, null)!;
  assert.equal(direct.turn, 'direct');
  assert.equal(direct.onRoads, false);
  assert.equal(nav.getRoute(), null);

  const net = roads(['#####', '....#', '....#']);
  const routed = nav.update(0.016, { x: 0.5, z: 0.5 }, 0, target, net)!;
  assert.equal(routed.onRoads, true);
  assert.equal(routed.turn, 'right');
  assert.ok(nav.getRoute());

  assert.equal(nav.update(0.016, { x: 4.4, z: 2.2 }, 0, target, net), null);
});

test('the navigator finds a new route once the player strays from it', () => {
  const net = roads([
    '#####',
    '#...#',
    '#...#',
    '#####',
  ]);
  const nav = new GpsNavigator();
  const target = { x: 4.5, z: 1.5 };
  nav.update(0.016, { x: 0.5, z: 0.5 }, 0, target, net);
  const first = nav.getRoute()!;
  assert.deepEqual(first[1], { x: 4.5, z: 0.5 }, 'along the top first');
  // Now on the bottom street, well off the route along the top.
  nav.update(2, { x: 2.5, z: 3.5 }, 0, target, net);
  const second = nav.getRoute()!;
  assert.notEqual(second, first);
  assert.deepEqual(second, [{ x: 2.5, z: 3.5 }, { x: 4.5, z: 3.5 }, target]);
});

test('distances read in metres, then kilometres', () => {
  assert.equal(formatDistance(3, 10), '30 m');
  assert.equal(formatDistance(45.3, 10), '450 m');
  assert.equal(formatDistance(123, 10), '1.2 km');
  assert.equal(formatDistance(1500, 10), '15 km');
});
