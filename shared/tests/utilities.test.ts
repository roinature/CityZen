import { finishConstruction } from './finishConstruction.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILDING_DEFS,
  BuildingType,
  CELL_FLAG_POWER,
  CityRoom,
  DEFAULT_TOWN,
  GAME_MS_PER_TICK,
  ZoneDensity,
  canPlaceBuilding,
  computePowerCableSpans,
  createEmptyGrid,
  evaluateCityUtilities,
  getBuildingMaintenance,
  getBuildingUtilityProfile,
  getEffectivePumpLevel,
  getWaterSourceInfo,
  planTown,
  processZoneGrowth,
} from '../dist/index.js';

function makeCleanRoom(): CityRoom {
  const room = new CityRoom('c-util', 'UtilVille', 'p1', 'Mayor');
  room.state.grid = createEmptyGrid();
  room.state.buildings = [];
  room.state.resources.money = 10e9;
  room.state.tick = 100;
  return room;
}

test('power grid models subgrid islands, MW load vs generation, priority dispatch, and brownouts/blackouts', () => {
  const room = makeCleanRoom();

  // Place 6 medium-density L3 industrial factories in a block -> 35 jobs, 0.28 MW each = 1.68 MW demand
  for (const [x, z] of [[5, 5], [6, 5], [7, 5], [5, 6], [6, 6], [7, 6]]) {
    room.placeBuilding('p1', { x, z }, BuildingType.ZONE_INDUSTRIAL, ZoneDensity.MEDIUM);
    const b = room.state.buildings.find(item => item.position.x === x && item.position.z === z)!;
    b.developmentLevel = 3;
    b.developedAt = 0;
  }

  // Place a Solar Farm (5.1 MW) far away at (45, 45) — isolated island, does not reach (5, 5)
  room.placeBuilding('p1', { x: 45, z: 45 }, BuildingType.ENERGY_SOLAR_FARM);
  finishConstruction(room.state);
  let report = evaluateCityUtilities(room.state);
  assert.equal(report.summary.powerGenerationMW, 5.1);
  assert.equal(report.summary.poweredBuildings, 0);
  assert.equal(report.summary.unpoweredBuildings, 6);

  // Place a Wind Turbine (1.17 MW) near the factories at (3, 5) -> 1.17 MW < 1.68 MW demand!
  // Two separate subgrids now exist (1.17 MW + 5.1 MW = 6.27 MW total, 2 subgrids)
  room.placeBuilding('p1', { x: 3, z: 5 }, BuildingType.ENERGY_WIND_TURBINE);
  finishConstruction(room.state);
  report = evaluateCityUtilities(room.state);
  assert.equal(report.summary.powerSubgrids, 2);
  assert.equal(report.summary.powerGenerationMW, 6.27);
  // 1.17 MW covers 4 factories (1.12 MW), the 5th browns out (1.40 MW <= 1.46 MW), the 6th blacks out (1.68 MW > 1.46 MW)
  assert.equal(report.summary.poweredBuildings, 5);
  assert.equal(report.summary.brownoutBuildings, 1);
  assert.equal(report.summary.unpoweredBuildings, 1);

  // Add a Coal Plant (34.1 MW) at (22, 5) — 15 tiles away from the factories — and bridge the gap
  // with just TWO spaced Power Line pylons at (11, 5) and (17, 5) (6-tile stretched spans, no 1-tile chain!)
  room.placeBuilding('p1', { x: 22, z: 5 }, BuildingType.ENERGY_COAL_PLANT);
  finishConstruction(room.state);
  report = evaluateCityUtilities(room.state);
  assert.equal(report.summary.powerSubgrids, 3, 'Unconnected Coal Plant forms a 3rd separate subgrid');
  assert.equal(report.summary.unpoweredBuildings, 1, 'Coal Plant at (22,5) should not reach (7,5) before stretching cables');

  const wired = room.placeBuildings('p1', {
    positions: [{ x: 11, z: 5 }, { x: 17, z: 5 }],
    type: BuildingType.UTILITY_POWER_LINE,
  });
  assert.equal(wired.success, true);

  const spans = computePowerCableSpans(room.state.buildings);
  assert.equal(spans.length, 2, 'Expected 2 clean non-overlapping stretched spans: (11,5)-(17,5) and (17,5)-CoalPlant');

  finishConstruction(room.state);
  report = evaluateCityUtilities(room.state);
  assert.equal(report.summary.powerSubgrids, 2, 'Coal Plant and Wind Turbine merge through stretched spans + zoned factories');
  assert.equal(report.summary.poweredBuildings, 6);
  assert.equal(report.summary.brownoutBuildings, 0);
  assert.equal(report.summary.unpoweredBuildings, 0);
});

test('zoned districts pass electricity automatically across blocks and streets without internal power lines', () => {
  const room = makeCleanRoom();

  // Place a Wind Turbine on the West edge at (4, 10)
  room.placeBuilding('p1', { x: 4, z: 10 }, BuildingType.ENERGY_WIND_TURBINE);

  // Lay a long zoned neighborhood from x = 9 to x = 29, including empty (level 0) zones
  // and a 2-tile Avenue gap at x = 18..19 — NO power lines anywhere inside the district!
  for (let x = 9; x <= 29; x++) {
    if (x === 18 || x === 19) {
      if (x === 18) room.placeBuilding('p1', { x: 18, z: 10 }, BuildingType.ROAD_AVENUE, undefined, 'NS');
      continue;
    }
    room.placeBuilding('p1', { x, z: 10 }, BuildingType.ZONE_RESIDENTIAL, ZoneDensity.LOW);
  }
  // Only develop the far-East house at (29, 10) — 25 tiles away from the Wind Turbine!
  const farEastHome = room.state.buildings.find(
    b => b.type === BuildingType.ZONE_RESIDENTIAL && b.position.x === 29,
  )!;
  farEastHome.developmentLevel = 1;

  // Also stretch a single pylon from (33, 10) (within range 4 of the East zone at 29) to (38, 10)
  // to power an outlying Clinic at (41, 10) — electricity flows right through the zoned area!
  room.placeBuildings('p1', {
    positions: [{ x: 33, z: 10 }, { x: 38, z: 10 }],
    type: BuildingType.UTILITY_POWER_LINE,
  });
  room.placeBuilding('p1', { x: 41, z: 10 }, BuildingType.HEALTH_CLINIC);

  finishConstruction(room.state);
  const report = evaluateCityUtilities(room.state);
  assert.equal(report.summary.unpoweredBuildings, 0, 'Both far-East home and outlying clinic should receive power through the zoned district');
  assert.equal(report.summary.poweredBuildings, 2);
  assert.ok(
    (report.cellFlags[20 * report.gridSize + 10] & CELL_FLAG_POWER) !== 0,
    'Empty zoned lots across the avenue should carry CELL_FLAG_POWER coverage',
  );
});

test('water pumps require water sources, need power to pump, and pressurize connected pipes & upland towers', () => {
  const room = makeCleanRoom();

  // Find a dry upland tile (not a water source) and a rich aquifer tile
  let dryPos = { x: 2, z: 2 };
  let sourcePos = { x: 31, z: 31 };
  assert.equal(getWaterSourceInfo(room.state.grid, dryPos.x, dryPos.z).isWaterSource, false);
  assert.equal(getWaterSourceInfo(room.state.grid, sourcePos.x, sourcePos.z).isWaterSource, true);

  // Pump Station CANNOT be placed on dry upland
  const badPump = canPlaceBuilding(room.state.grid, dryPos, BuildingType.WATER_PUMP_STATION, room.state.resources);
  assert.equal(badPump.valid, false);
  assert.match(badPump.reason ?? '', /water source/i);

  // Pump Station CAN be placed on aquifer source
  assert.equal(room.placeBuilding('p1', sourcePos, BuildingType.WATER_PUMP_STATION).success, true);

  // Place a residential apartment at (10, 31) and an upland Water Tower at (12, 31) (off-source)
  room.placeBuilding('p1', { x: 10, z: 31 }, BuildingType.ZONE_RESIDENTIAL, ZoneDensity.MEDIUM);
  const home = room.state.buildings.find(b => b.type === BuildingType.ZONE_RESIDENTIAL)!;
  home.developmentLevel = 1;
  assert.equal(getWaterSourceInfo(room.state.grid, 12, 31).isWaterSource, false);
  room.placeBuilding('p1', { x: 12, z: 31 }, BuildingType.WATER_TOWER);

  // Connect home + upland tower with pipes from x=10..31, but Pump Station has NO electricity yet!
  const pipePositions = [];
  for (let x = 10; x <= 31; x++) pipePositions.push({ x, z: 31 });
  assert.equal(room.placeBuildings('p1', { positions: pipePositions, type: BuildingType.UTILITY_WATER_PIPE }).success, true);

  finishConstruction(room.state);
  let report = evaluateCityUtilities(room.state);
  assert.equal(report.summary.waterSupplyM3, 0, 'Unpowered pump + dry upland tower should yield 0 water');
  assert.equal(report.summary.wateredBuildings, 0);
  assert.equal(report.summary.unwateredBuildings, 1);

  // Power the Pump Station with an adjacent Solar Farm -> pipes pressurize AND upland Water Tower activates!
  room.placeBuilding('p1', { x: 33, z: 31 }, BuildingType.ENERGY_SOLAR_FARM);
  finishConstruction(room.state);
  report = evaluateCityUtilities(room.state);
  assert.ok(report.summary.waterSupplyM3 > 400, `Expected pump + reservoir supply > 400, got ${report.summary.waterSupplyM3}`);
  assert.equal(report.summary.wateredBuildings, 1);
  assert.equal(report.summary.unwateredBuildings, 0);
});

test('multi-layer conduits coexist under roads/zones and layer-specific bulldoze preserves surface buildings', () => {
  const room = makeCleanRoom();

  // Place a street at (15, 15), plus a Power Line, Water Pipe, and Sewage Pipe on the exact same cell
  assert.equal(room.placeBuilding('p1', { x: 15, z: 15 }, BuildingType.ROAD_STREET).success, true);
  assert.equal(room.placeBuilding('p1', { x: 15, z: 15 }, BuildingType.UTILITY_POWER_LINE).success, true);
  assert.equal(room.placeBuilding('p1', { x: 15, z: 15 }, BuildingType.UTILITY_WATER_PIPE).success, true);
  assert.equal(room.placeBuilding('p1', { x: 15, z: 15 }, BuildingType.UTILITY_SEWAGE_PIPE).success, true);

  const cell = room.state.grid[15][15];
  assert.ok(cell.buildingId, 'Surface road preserved');
  assert.ok(cell.powerLineId, 'Overhead power line stored in power slot');
  assert.ok(cell.waterPipeId, 'Water pipe stored in water slot');
  assert.ok(cell.sewagePipeId, 'Sewage pipe stored in sewage slot');

  // Bulldozing in 'water' layer removes ONLY the water pipe
  assert.equal(room.demolishBuilding({ x: 15, z: 15 }, 'water').success, true);
  assert.equal(cell.waterPipeId, null);
  assert.ok(cell.buildingId, 'Road untouched by water bulldoze');
  assert.ok(cell.sewagePipeId, 'Sewage pipe untouched by water bulldoze');

  // Bulldozing in 'sewage' layer removes ONLY the sewage pipe
  assert.equal(room.demolishBuilding({ x: 15, z: 15 }, 'sewage').success, true);
  assert.equal(cell.sewagePipeId, null);
  assert.ok(cell.buildingId, 'Road untouched by sewage bulldoze');
  assert.ok(cell.powerLineId, 'Power line untouched by sewage bulldoze');

  // Bulldozing in 'power' layer removes ONLY the power line
  assert.equal(room.demolishBuilding({ x: 15, z: 15 }, 'power').success, true);
  assert.equal(cell.powerLineId, null);
  assert.ok(cell.buildingId, 'Road still intact');
});

test('surface bulldoze removes a power pole without taking the road beneath it', () => {
  const room = makeCleanRoom();
  assert.equal(room.placeBuilding('p1', { x: 15, z: 15 }, BuildingType.ROAD_STREET).success, true);
  assert.equal(room.placeBuilding('p1', { x: 15, z: 15 }, BuildingType.UTILITY_POWER_LINE).success, true);
  const cell = room.state.grid[15][15];

  // First pass takes only the pole
  assert.equal(room.demolishBuilding({ x: 15, z: 15 }, 'surface').success, true);
  assert.equal(cell.powerLineId, null);
  assert.ok(cell.buildingId, 'Road survives bulldozing the pole');

  // Second pass takes the road
  assert.equal(room.demolishBuilding({ x: 15, z: 15 }, 'surface').success, true);
  assert.equal(cell.buildingId, null);
});

test('zone upgrades enforce Electricity + Water for Level 2 and Sewage for Level 3', () => {
  const room = makeCleanRoom();
  room.state.resources.population = 500;
  room.state.resources.happiness = 85;
  room.state.resources.demand = { residential: 1, commercial: 1, industrial: 1 };

  room.placeBuilding('p1', { x: 30, z: 30 }, BuildingType.ZONE_RESIDENTIAL, ZoneDensity.HIGH);
  const resZone = room.state.buildings[0];
  resZone.developmentLevel = 1;
  resZone.developedAt = 0;

  const origRandom = Math.random;
  Math.random = () => 0;
  try {
    // 1. Without power & water, cannot upgrade from L1 -> L2
    room.state.tick = 100;
    assert.equal(processZoneGrowth(room.state).upgradedBuildings.length, 0);
    assert.equal(resZone.developmentLevel, 1);

    // 2. Add Power + Water (on central aquifer at 31, 31) -> unlocks L2, but blocks L3 without Sewage!
    room.placeBuilding('p1', { x: 28, z: 30 }, BuildingType.ENERGY_SOLAR_FARM);
    room.placeBuilding('p1', { x: 31, z: 31 }, BuildingType.WATER_PUMP_STATION);
    finishConstruction(room.state);
    room.state.tick = 200;
    room.state.clock.gameTimeMs += 100 * GAME_MS_PER_TICK;
    assert.equal(processZoneGrowth(room.state).upgradedBuildings.length, 1);
    assert.equal(resZone.developmentLevel, 2);

    // Still no sewage -> L2 -> L3 is blocked
    room.state.tick = 300;
    room.state.clock.gameTimeMs += 100 * GAME_MS_PER_TICK;
    assert.equal(processZoneGrowth(room.state).upgradedBuildings.length, 0);
    assert.equal(resZone.developmentLevel, 2);

    // 3. Add Sewage Station -> unlocks L3!
    room.placeBuilding('p1', { x: 28, z: 32 }, BuildingType.SEWAGE_PUMP_STATION);
    finishConstruction(room.state);
    room.state.tick = 400;
    room.state.clock.gameTimeMs += 100 * GAME_MS_PER_TICK;
    assert.equal(processZoneGrowth(room.state).upgradedBuildings.length, 1);
    assert.equal(resZone.developmentLevel, 3);
  } finally {
    Math.random = origRandom;
  }
});

test('TownPlanner with services enabled lays connected power, water, and sewage networks', () => {
  const terrain = createEmptyGrid();
  const plan = planTown(terrain, { ...DEFAULT_TOWN, services: true, built: 0.4 }, 'tp', 'p1');
  const room = makeCleanRoom();
  room.state.grid = plan.grid;
  room.state.buildings = plan.buildings;

  finishConstruction(room.state);
  const report = evaluateCityUtilities(room.state);
  assert.ok(report.summary.powerGenerationMW > 0, 'Planned town should generate electricity');
  assert.ok(report.summary.waterSupplyM3 > 0, 'Planned town should have an active water source');
  assert.ok(report.summary.sewageCapacityM3 > 0, 'Planned town should have sewage treatment');
  assert.ok(report.summary.poweredBuildings > 0, 'Planned town buildings should be powered');
  assert.ok(report.summary.wateredBuildings > 0, 'Planned town buildings should receive piped water');
  assert.ok(report.summary.drainedBuildings > 0, 'Planned town buildings should drain sewage');
});

test('water and sewage demand stay realistic and sewage never exceeds water consumption', () => {
  const room = makeCleanRoom();
  const sampleTypes = [
    BuildingType.ZONE_RESIDENTIAL,
    BuildingType.ZONE_COMMERCIAL,
    BuildingType.ZONE_INDUSTRIAL,
  ] as const;

  let x = 5;
  for (const type of sampleTypes) {
    for (const density of [ZoneDensity.LOW, ZoneDensity.MEDIUM, ZoneDensity.HIGH]) {
      for (const level of [1, 2, 3]) {
        room.placeBuilding('p1', { x, z: 10 }, type, density);
        const b = room.state.buildings[room.state.buildings.length - 1];
        b.developmentLevel = level;
        const p = getBuildingUtilityProfile(b);
        assert.ok(p.waterDemandM3 > 0, `${type} ${density} L${level} should require water`);
        assert.ok(
          p.sewageOutputM3 <= p.waterDemandM3,
          `${type} ${density} L${level} sewage (${p.sewageOutputM3}) must not exceed water (${p.waterDemandM3})`,
        );
        x++;
      }
    }
  }

  // 350 residents and 500 jobs are a small fraction of a single Sewage Plant (790 m³/h)
  finishConstruction(room.state);
  const report = evaluateCityUtilities(room.state);
  assert.ok(
    report.summary.sewageDemandM3 > 5 && report.summary.sewageDemandM3 < 20,
    `Expected realistic 27-building sewage load of 5-20 m³/h, got ${report.summary.sewageDemandM3}`,
  );
});

test('water pumps and sewage pumping stations support Power Levels 1-5 scaling capacity, MW draw, and upkeep', () => {
  const room = makeCleanRoom();
  // Plenty of power for upgraded pumps
  room.placeBuilding('p1', { x: 26, z: 31 }, BuildingType.ENERGY_COAL_PLANT);
  // Water pump on central aquifer (31, 31) and sewage station nearby at (31, 26)
  assert.equal(room.placeBuilding('p1', { x: 31, z: 31 }, BuildingType.WATER_PUMP_STATION).success, true);
  assert.equal(room.placeBuilding('p1', { x: 31, z: 26 }, BuildingType.SEWAGE_PUMP_STATION).success, true);

  const waterPump = room.state.buildings.find(b => b.type === BuildingType.WATER_PUMP_STATION)!;
  const sewageStation = room.state.buildings.find(b => b.type === BuildingType.SEWAGE_PUMP_STATION)!;

  assert.equal(getEffectivePumpLevel(waterPump), 1);
  assert.equal(getEffectivePumpLevel(sewageStation), 1);

  finishConstruction(room.state);
  const baseReport = evaluateCityUtilities(room.state);
  const baseWaterSupply = baseReport.summary.waterSupplyM3;
  const baseSewageCap = baseReport.summary.sewageCapacityM3;
  const baseWaterMW = getBuildingUtilityProfile(waterPump).powerDemandMW;
  const baseSewageMW = getBuildingUtilityProfile(sewageStation).powerDemandMW;
  const baseWaterMaint = getBuildingMaintenance(waterPump);
  const baseSewageMaint = getBuildingMaintenance(sewageStation);

  // Raise both to Power Level 4
  assert.equal(room.setBuildingPumpLevel(waterPump.id, 4).success, true);
  assert.equal(room.setBuildingPumpLevel(sewageStation.id, 4).success, true);
  assert.equal(getEffectivePumpLevel(waterPump), 4);
  assert.equal(getEffectivePumpLevel(sewageStation), 4);

  const boostedReport = evaluateCityUtilities(room.state);
  assert.ok(
    boostedReport.summary.waterSupplyM3 > baseWaterSupply * 3.2,
    `Expected Lv 4 water pump supply > 3.2x base (${baseWaterSupply}), got ${boostedReport.summary.waterSupplyM3}`,
  );
  assert.ok(
    boostedReport.summary.sewageCapacityM3 > baseSewageCap * 3.2,
    `Expected Lv 4 sewage station cap > 3.2x base (${baseSewageCap}), got ${boostedReport.summary.sewageCapacityM3}`,
  );
  assert.ok(getBuildingUtilityProfile(waterPump).powerDemandMW > baseWaterMW * 3.5, 'Higher pump level draws more MW');
  assert.ok(getBuildingUtilityProfile(sewageStation).powerDemandMW > baseSewageMW * 3.5, 'Higher sewage pump level draws more MW');
  assert.ok(getBuildingMaintenance(waterPump) > baseWaterMaint, 'Higher pump level increases upkeep');
  assert.ok(getBuildingMaintenance(sewageStation) > baseSewageMaint, 'Higher sewage pump level increases upkeep');

  // Clamping & resetting back to Level 1 clears optional pumpLevel field
  assert.equal(room.setBuildingPumpLevel(waterPump.id, 99).success, true);
  assert.equal(getEffectivePumpLevel(waterPump), 5);
  assert.equal(room.setBuildingPumpLevel(waterPump.id, 1).success, true);
  assert.equal(waterPump.pumpLevel, undefined);
});

test('overloaded sewage networks prioritize buildings closer to the pumping station', t => {
  // A station far too small for 20 factories: real ones cope with thousands of residents.
  const { effects } = BUILDING_DEFS[BuildingType.SEWAGE_PUMP_STATION];
  const rated = effects.sewageCapacityM3;
  effects.sewageCapacityM3 = 15;
  t.after(() => { effects.sewageCapacityM3 = rated; });
  const room = makeCleanRoom();
  // Power + Sewage Station (15 m³/h) at (10, 10)
  room.placeBuilding('p1', { x: 6, z: 10 }, BuildingType.ENERGY_SOLAR_FARM);
  room.placeBuilding('p1', { x: 10, z: 10 }, BuildingType.SEWAGE_PUMP_STATION);

  // Run a sewer pipe eastward from x=12..35 along z=10
  const pipes = [];
  for (let x = 12; x <= 35; x++) pipes.push({ x, z: 10 });
  room.placeBuildings('p1', { positions: pipes, type: BuildingType.UTILITY_SEWAGE_PIPE });

  // Place 20 high-density L3 industrial buildings (65 jobs, 1.1 m³/h sewage each => 23 m³/h > 15 m³/h)
  // Insert them far-to-near so array order would otherwise favor far buildings!
  const factories = [];
  for (let x = 34; x >= 15; x--) {
    room.placeBuilding('p1', { x, z: 12 }, BuildingType.ZONE_INDUSTRIAL, ZoneDensity.HIGH);
    const b = room.state.buildings[room.state.buildings.length - 1];
    b.developmentLevel = 3;
    factories.push(b);
  }

  finishConstruction(room.state);
  const report = evaluateCityUtilities(room.state);
  const nearest = factories[factories.length - 1]; // x=15
  const farthest = factories[0]; // x=34
  assert.equal(report.buildings.get(nearest.id)?.sewageState, 'drained', 'Nearest building should stay drained');
  assert.equal(report.buildings.get(farthest.id)?.sewageState, 'backed_up', 'Farthest downstream building should back up first');
});

test('utility reports are shared while a city is unchanged, and worked out again after any change that matters', () => {
  const room = makeCleanRoom();
  const { state } = room;
  for (const [type, x, z] of [
    [BuildingType.ENERGY_SOLAR_FARM, 3, 5], [BuildingType.ENERGY_SUBSTATION, 10, 5],
    [BuildingType.WATER_PUMP_STATION, 31, 31], [BuildingType.ZONE_INDUSTRIAL, 14, 5],
  ] as const) room.placeBuilding('p1', { x, z }, type);
  finishConstruction(state);
  const of = (type: BuildingType) => state.buildings.find(b => b.type === type)!;
  const zone = of(BuildingType.ZONE_INDUSTRIAL);
  assert.equal(state.buildings.length >= 4, true);

  const first = evaluateCityUtilities(state);
  assert.equal(evaluateCityUtilities(state), first);
  assert.equal(evaluateCityUtilities(structuredClone(state)), first, 'A copy of the city, as the screen has, shares it too');
  state.resources.money += 5;
  state.tick++;
  assert.equal(evaluateCityUtilities(state), first, 'Money and time do not matter');

  const changes: Array<[string, () => void]> = [
    ['level', () => { zone.developmentLevel = 3; }],
    ['density', () => { zone.density = ZoneDensity.HIGH; }],
    ['position', () => { zone.position.x += 1; }],
    ['pump level', () => { of(BuildingType.WATER_PUMP_STATION).pumpLevel = 4; }],
    ['upgrade', () => { of(BuildingType.ENERGY_SUBSTATION).upgradeLevel = 2; }],
    ['orientation', () => { of(BuildingType.ENERGY_SOLAR_FARM).orientation = 'NS'; }],
    ['terrain', () => { state.grid[40][40].terrain = 'water'; }],
    ['site', () => { state.siteId = 'judean-hills'; }],
    ['construction', () => { zone.construction = { start: 0, end: state.clock.gameTimeMs + 1e9 }; }],
    ['demolition', () => { state.buildings.shift(); }],
  ];
  let previous = first;
  for (const [name, change] of changes) {
    change();
    const report = evaluateCityUtilities(state);
    assert.notEqual(report, previous, `${name} is noticed`);
    // A city never seen before has no report to reuse.
    assert.deepEqual(report, evaluateCityUtilities({ ...state, id: `fresh-${name}` }), `${name} gives an up-to-date report`);
    previous = report;
  }
});

test('power poles can stand on a road bridge, but not in open water or on a rail bridge', () => {
  const room = makeCleanRoom();
  for (let x = 10; x < 20; x++) for (let z = 10; z < 20; z++) room.state.grid[x][z].terrain = 'water';
  const place = (x: number, type: BuildingType) => room.placeBuilding('p1', { x, z: 15 }, type, undefined, 'EW');

  assert.equal(place(12, BuildingType.UTILITY_POWER_LINE).error, 'Open water');
  assert.equal(place(13, BuildingType.RAIL_TRACK).success, true);
  assert.equal(place(13, BuildingType.UTILITY_POWER_LINE).error, 'Open water');

  assert.equal(place(15, BuildingType.ROAD_STREET).success, true);
  assert.equal(place(15, BuildingType.UTILITY_POWER_LINE).success, true);
  assert.equal(place(15, BuildingType.UTILITY_WATER_PIPE).error, 'Open water');
  assert.ok(room.state.grid[15][15].powerLineId);
});

test('removing a wide road bridge takes the power poles on it down too', () => {
  const room = makeCleanRoom();
  for (let x = 10; x < 20; x++) for (let z = 10; z < 20; z++) room.state.grid[x][z].terrain = 'water';
  assert.equal(room.placeBuilding('p1', { x: 15, z: 15 }, BuildingType.ROAD_AVENUE, undefined, 'EW').success, true);
  const road = room.state.buildings.find(b => b.type === BuildingType.ROAD_AVENUE)!;
  const cells = room.state.grid.flatMap((col, x) => col.flatMap((c, z) => c.buildingId === road.id ? [{ x, z }] : []));
  assert.ok(cells.length > 1);
  assert.equal(room.placeBuilding('p1', cells[0], BuildingType.UTILITY_POWER_LINE).success, true);

  // Bulldozed from a tile without the pole
  assert.equal(room.demolishBuilding(cells[1], 'surface').success, true);
  assert.equal(room.state.grid[cells[0].x][cells[0].z].powerLineId, null);
  assert.ok(!room.state.buildings.some(b => b.type === BuildingType.UTILITY_POWER_LINE));
});
