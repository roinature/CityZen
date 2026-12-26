import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BuildingType, createEmptyGrid, layoutStuntTrack, setGridBuilding,
  type CityState, type PlacedBuilding,
} from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({
    width: 0,
    height: 0,
    getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }),
  }),
};

const {
  compileStuntPlan,
  extendStuntTrackOnEmptyLots,
  parseStuntPlan,
  stuntBriefing,
  stuntFollowUp,
  stuntMessages,
  surveyStuntSites,
} = await import('../src/agent/stuntPlan.ts');
const { planStuntTrack, stuntTrackObstacles } = await import('../src/world/StuntTrack.ts');
const { ObstacleMap } = await import('../src/world/explore/ObstacleMap.ts');
const { CarTraveller } = await import('../src/world/explore/CarTraveller.ts');

function makeCity(size = 24, money = 500_000): CityState {
  const grid = createEmptyGrid(size);
  return {
    id: 'test-city',
    name: 'Stuntville',
    grid,
    buildings: [],
    resources: { money, population: 0, happiness: 50 },
  } as unknown as CityState;
}

function addBuilding(city: CityState, type: BuildingType, x: number, z: number): PlacedBuilding {
  const b: PlacedBuilding = {
    id: `${type}@${x},${z}`,
    type,
    position: { x, z },
    placedBy: 'p',
    placedAt: 0,
  };
  city.buildings.push(b);
  setGridBuilding(city.grid, b);
  return b;
}

test('surveyStuntSites finds road-adjacent empty lots and excludes roads, buildings, water, and steep slopes', () => {
  const city = makeCity(20);
  // East-west road along z = 14
  for (let x = 2; x < 18; x++) addBuilding(city, BuildingType.ROAD_STREET, x, 14);
  // Put a park at (5, 13), water at (6, 13), steep at (7, 13)
  addBuilding(city, BuildingType.PARK, 5, 13);
  city.grid[6][13].terrain = 'water';
  city.grid[7][13].terrain = 'steep';

  const survey = surveyStuntSites(city, true);
  assert.ok(survey.sites.length > 0, 'found candidate sites');
  assert.ok(survey.sites.every(s => s.fromRoad), 'prefers road-adjacent entries');
  assert.ok(!survey.emptyKeys.has('5,13'), 'park excluded');
  assert.ok(!survey.emptyKeys.has('6,13'), 'water excluded');
  assert.ok(!survey.emptyKeys.has('7,13'), 'steep excluded');
  assert.ok(!survey.emptyKeys.has('10,14'), 'road excluded');

  const briefing = stuntBriefing(survey);
  assert.match(briefing, /CITY: Stuntville/);
  assert.match(briefing, /S1:/);
  assert.match(briefing, /MAP around S1/);
});

test('parseStuntPlan handles fences, think blocks, aliases, and run-length entries', () => {
  const raw = `<think>Let's build a cool loop track.</think>
\`\`\`json
{
  "name": "Neon Corkscrew",
  "summary": "Fast climb into a loop and corkscrew.",
  "site": "s1",
  "segments": [
    {"piece": "straight", "count": 2},
    "climb",
    "stunt_loop",
    "right",
    "corkscrew",
    "wall",
    "left",
    "descend",
    "kicker"
  ]
}
\`\`\``;
  const { plan, problems } = parseStuntPlan(raw);
  assert.equal(problems.length, 0);
  assert.ok(plan);
  assert.equal(plan.name, 'Neon Corkscrew');
  assert.equal(plan.siteId, 'S1');
  assert.deepEqual(plan.segments, [
    'straight', 'straight', 'climb', 'loop', 'turn_right', 'corkscrew', 'wall_ride', 'turn_left', 'landing', 'ramp',
  ]);

  const bad = parseStuntPlan('not json at all');
  assert.equal(bad.plan, null);
  assert.ok(bad.problems.length > 0);
});

test('compileStuntPlan strictly respects empty lots, avoids self-collision, enforces run-up and budget', () => {
  const city = makeCity(20, 500_000);
  for (let x = 2; x < 18; x++) addBuilding(city, BuildingType.ROAD_STREET, x, 14);
  // Block (10, 10) with a park right in the middle of a straight northward run from (10, 13)
  addBuilding(city, BuildingType.PARK, 10, 10);

  const survey = surveyStuntSites(city, true);
  const compiled = compileStuntPlan({
    name: 'Blocked Run',
    summary: 'Tests obstacle stop and run-up guard.',
    siteId: 'S1',
    start: { x: 10, z: 13, heading: 'N' },
    segments: ['loop', 'landing', 'climb', 'straight', 'straight'],
  }, survey, city, true);

  // Piece 0: loop on index 0 converted to straight for run-up;
  // Piece 1: landing at level 0 converted to straight;
  // Piece 2: climb at (10, 11);
  // Piece 3: (10, 10) is occupied by park -> stops!
  assert.equal(compiled.pieces.length, 3);
  assert.equal(compiled.pieces[0].token, 'straight', 'loop at index 0 converted to straight');
  assert.equal(compiled.pieces[1].token, 'straight', 'landing at level 0 converted to straight');
  assert.equal(compiled.pieces[2].token, 'climb');
  assert.ok(compiled.problems.some(p => p.includes('(10, 10)')), 'reports blocked lot');
  assert.ok(compiled.stoppedAt && compiled.stoppedAt.openMoves.length > 0, 'suggests open turns');

  // Follow-up message includes the obstacle and open moves
  const msgs = stuntMessages(survey);
  const retry = stuntFollowUp(msgs, '{}', compiled);
  assert.match(retry[retry.length - 1].content, /\(10, 10\)/);

  // Self-intersection guard: 4 right turns in a row hits the starting cell on the 5th piece
  const loopBack = compileStuntPlan({
    name: 'Self Cross',
    summary: 'Turns in a tight box.',
    siteId: 'S1',
    start: { x: 12, z: 12, heading: 'N' },
    segments: ['turn_right', 'turn_right', 'turn_right', 'turn_right', 'straight'],
  }, survey, city, true);
  assert.equal(loopBack.pieces.length, 4);
  assert.ok(loopBack.problems.some(p => p.includes('collides')));

  // Budget guard: tiny budget caps the number of placed pieces
  const poorCity = makeCity(20, 600);
  const poorSurvey = surveyStuntSites(poorCity, false);
  const capped = compileStuntPlan({
    name: 'Budget Run',
    summary: 'Should stop at budget.',
    siteId: 'S1',
    start: { x: 5, z: 15, heading: 'N' },
    segments: Array(12).fill('straight'),
  }, poorSurvey, poorCity, false);
  assert.ok(capped.totalCost <= 600, `spent ${capped.totalCost} <= 600`);
  assert.ok(capped.pieces.length < 12, 'capped before 12 pieces');
});

test('extendStuntTrackOnEmptyLots curves around an obstacle and stays strictly on empty lots', () => {
  const city = makeCity(20, 500_000);
  for (let x = 2; x < 18; x++) addBuilding(city, BuildingType.ROAD_STREET, x, 15);
  // Wall right ahead of (10, 11)
  addBuilding(city, BuildingType.PARK, 10, 10);

  const survey = surveyStuntSites(city, true);
  const initial = compileStuntPlan({
    name: 'Steer Around',
    summary: 'Hits wall then gets extended.',
    siteId: 'S1',
    start: { x: 10, z: 14, heading: 'N' },
    segments: ['straight', 'straight', 'straight', 'straight', 'straight'],
  }, survey, city, true);
  assert.equal(initial.pieces.length, 4);

  const extended = extendStuntTrackOnEmptyLots(
    initial,
    ['straight', 'straight', 'straight', 'straight', 'climb', 'loop', 'corkscrew', 'wall_ride', 'landing', 'ramp'],
    survey,
    city,
    true,
    14,
  );
  assert.ok(extended.pieces.length >= 10, `extended to ${extended.pieces.length} pieces`);
  const seen = new Set<string>();
  for (const p of extended.pieces) {
    const k = `${p.position.x},${p.position.z}`;
    assert.ok(survey.emptyKeys.has(k), `${k} is an empty lot`);
    assert.ok(!seen.has(k), `${k} is unique`);
    seen.add(k);
  }
});

test('a complex AI-compiled stunt course is continuous and genuinely drivable by a car from the road', () => {
  const city = makeCity(28, 1_000_000);
  for (let x = 2; x < 26; x++) addBuilding(city, BuildingType.ROAD_STREET, x, 20);

  const survey = surveyStuntSites(city, true);
  const compiled = compileStuntPlan({
    name: 'Skyline Thrill',
    summary: 'Climb, loop, banked turns, corkscrew, wall ride, and descent.',
    siteId: 'S1',
    start: { x: 6, z: 19, heading: 'N' },
    segments: [
      'straight', 'straight', 'climb', 'loop', 'straight',
      'turn_right', 'straight', 'corkscrew', 'straight',
      'wall_ride', 'turn_left', 'straight', 'landing', 'straight',
    ],
  }, survey, city, true);

  assert.equal(compiled.problems.length, 0);
  assert.equal(compiled.pieces.length, 14);

  const placed: PlacedBuilding[] = compiled.pieces.map((p, idx) => ({
    id: `stunt-${idx}`,
    type: p.type,
    position: p.position,
    heading: p.heading,
    placedBy: 'ai',
    placedAt: 0,
  }));

  // Every piece chains seamlessly in layoutStuntTrack
  const slots = layoutStuntTrack(placed);
  for (let i = 0; i < placed.length - 1; i++) {
    assert.equal(slots.get(placed[i].id)!.next, placed[i + 1].id, `piece ${i} chains to ${i + 1}`);
  }

  // Drive a real CarTraveller from the road onto the start of the compiled course
  const track = planStuntTrack(placed, b => b.heading ?? 'N');
  const obstacles = new ObstacleMap(28, track.pieces.flatMap(p => stuntTrackObstacles(p)));
  obstacles.stunts = track;
  const world = {
    surfaceAt: () => 'road',
    roadSpeedAt: () => 1,
    groundY: () => 0.02,
    obstacles,
    traffic: { getCars: () => [], setPlayer() {} },
  } as any;

  const car = new CarTraveller(false);
  car.x = 6.5;
  car.z = 20.6;
  car.yaw = Math.PI / 2; // heading north (-z) from the road onto (6, 19)
  car['settle'](world, 0, true);
  car.v = 2.3;
  car['dynamics'].synchronize(2.3);

  const gas = { forward: true, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };
  const visitedTypes = new Set<string>();
  let wentUpsideDown = false;
  for (let i = 0; i < 12 * 60; i++) {
    car.update(1 / 60, gas, world);
    const ride = car['ride'];
    if (ride) {
      visitedTypes.add(ride.piece.type);
      if (ride.frame.n.y < -0.5) wentUpsideDown = true;
    }
  }
  car.dispose();

  assert.ok(wentUpsideDown, 'car went upside down through loop/corkscrew');
  assert.ok(visitedTypes.has(BuildingType.STUNT_LOOP), 'drove through loop');
  assert.ok(visitedTypes.has(BuildingType.STUNT_CORKSCREW), 'drove through corkscrew');
  assert.ok(visitedTypes.has(BuildingType.STUNT_WALL_RIDE), 'drove through wall ride');
  assert.ok(visitedTypes.has(BuildingType.STUNT_TURN_RIGHT), 'drove through right banked turn');
  assert.ok(visitedTypes.has(BuildingType.STUNT_TURN_LEFT), 'drove through left banked turn');
  assert.ok(visitedTypes.has(BuildingType.STUNT_LANDING), 'descended the landing ramp');
});

test('surveyStuntSites and compilation stay strictly inside a player-drawn stunt area while using bordering roads', () => {
  const city = makeCity(24, 1_000_000);
  // Road along z = 14 just south of the drawn 6x5 zone (x=8..13, z=9..13)
  for (let x = 2; x < 22; x++) addBuilding(city, BuildingType.ROAD_STREET, x, 14);

  const area = { x: 8, z: 9, w: 6, d: 5 };
  const survey = surveyStuntSites(city, true, area);
  assert.equal(survey.totalEmptyLots, 30, 'only counts the 6x5 drawn lots');
  assert.ok(survey.sites.length > 0, 'found start sites inside drawn area');
  assert.ok(survey.sites[0].fromRoad, 'recognizes bordering road at z=14 as entry');
  assert.equal(survey.sites[0].start.z, 13, 'starts on southern edge beside the road');
  assert.equal(survey.sites[0].heading, 'N', 'heads north into the drawn zone');

  const briefing = stuntBriefing(survey);
  assert.match(briefing, /PLAYER-DRAWN STUNT ZONE: 6x5/);

  // Try to drive straight past the northern edge of the drawn zone (z < 9)
  const compiled = compileStuntPlan({
    name: 'Compact Box',
    summary: 'Tries to overshoot north.',
    siteId: survey.sites[0].id,
    segments: ['straight', 'straight', 'climb', 'loop', 'straight', 'straight', 'straight'],
  }, survey, city, true);
  assert.equal(compiled.pieces.length, 5, 'stops at the northern border of the 5-deep zone');
  assert.ok(compiled.problems.length > 0, 'reports boundary stop');

  // Extending must curve and stay strictly inside the 6x5 rectangle
  const extended = extendStuntTrackOnEmptyLots(compiled, ['corkscrew', 'wall_ride', 'landing', 'ramp'], survey, city, true, 14);
  assert.ok(extended.pieces.length >= 10, `extended to ${extended.pieces.length} pieces inside drawn area`);
  for (const p of extended.pieces) {
    assert.ok(
      p.position.x >= area.x && p.position.x < area.x + area.w &&
      p.position.z >= area.z && p.position.z < area.z + area.d,
      `piece at (${p.position.x}, ${p.position.z}) stays inside drawn area`,
    );
  }
});
