import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BuildingType,
  CityRoom,
  ZoneDensity,
  PopulationManager,
  WorldTickEngine,
  MaslowNeed,
  calculateHabitableHousingCapacity,
  calculateHousingCapacity,
  calculateHousingDisplacementCount,
  calculateImmigrationCount,
  calculateLaborStats,
  calculateLocalMaslowTargets,
  calculateCityMaslowCapacity,
  calculateTaxBreakdown,
  calculateExpenseBreakdown,
  calculatePopulationGrowth,
  createEmptyGrid,
  type CityState,
  type PlacedBuilding,
  type WorldState,
} from '../dist/index.js';

function makeBuilding(
  id: string,
  type: BuildingType,
  x: number,
  z: number,
  opts: { level?: number; density?: ZoneDensity } = {},
): PlacedBuilding {
  return {
    id,
    type,
    position: { x, z },
    placedBy: 'tester',
    placedAt: 0,
    ...(opts.density ? { density: opts.density } : {}),
    ...(opts.level !== undefined ? { developmentLevel: opts.level, developedAt: 0 } : {}),
  };
}

function makeCity(overrides: {
  population?: number;
  happiness?: number;
  buildings?: PlacedBuilding[];
  zonePopulations?: CityState['resources']['zonePopulations'];
  commuting?: CityState['resources']['commuting'];
} = {}): CityState {
  const buildings = overrides.buildings ?? [];
  const grid = createEmptyGrid();
  // Ensure water source for water towers/pumps in utility tests
  grid[0][0].terrain = 'water';
  return {
    id: 'realism-city',
    name: 'Realville',
    ownerId: 'tester',
    grid,
    buildings,
    resources: {
      money: 75e6,
      realMoney: true,
      population: overrides.population ?? 50,
      happiness: overrides.happiness ?? 70,
      taxRate: 9,
      taxRates: { residential: 9, commercial: 9, industrial: 9 },
      claimedMilestones: [],
      demand: { residential: 0.5, commercial: 0.5, industrial: 0.5 },
      ...(overrides.zonePopulations ? { zonePopulations: overrides.zonePopulations } : {}),
      ...(overrides.commuting ? { commuting: overrides.commuting } : {}),
    },
    clock: { gameTimeMs: 0, speed: 1, gameDay: 1, gameYear: 1 },
    tick: 50,
    createdAt: 1,
    updatedAt: 1,
  };
}

test('demolishing houses and apartments displaces unhoused residents down to remaining housing', () => {
  const room = new CityRoom('c-housing', 'Homeville', 'owner', 'Mayor');
  room.state.buildings = [
    makeBuilding('h1', BuildingType.ZONE_RESIDENTIAL, 10, 10, { level: 3, density: ZoneDensity.MEDIUM }), // cap 45
    makeBuilding('h2', BuildingType.ZONE_RESIDENTIAL, 11, 10, { level: 3, density: ZoneDensity.MEDIUM }), // cap 45
  ];
  room.state.tick = 48;

  const people = new PopulationManager();
  people.foundCity(room.id, 90, 0);
  people.assignPeopleToZones(room.id, room.state.buildings);
  assert.equal(people.getCityPopulationCount(room.id), 90);

  // Demolish one apartment block (remaining capacity = 45)
  room.state.buildings = [room.state.buildings[0]];
  const worldState = {
    id: 'w',
    name: 'w',
    gridSize: 8,
    maxCities: 9,
    cities: [],
    clock: { gameTimeMs: 0, speed: 1, gameDay: 2, gameYear: 1 },
    totalPopulation: 90,
    initialPopulation: 90,
    createdAt: 1,
    updatedAt: 1,
  } as WorldState;
  const engine = new WorldTickEngine(worldState, () => [room], people, { toAll() {}, toCity() {} });

  for (let i = 0; i < 30; i++) engine.step();

  const finalPop = people.getCityPopulationCount(room.id);
  assert.equal(finalPop, 45, `population should converge to remaining housing capacity (45), got ${finalPop}`);
  assert.equal(calculateHousingDisplacementCount(45, 45), 0);

  // Legacy fallback also shrinks when population exceeds housing capacity
  const legacyOvercrowded = makeCity({
    population: 80,
    buildings: [makeBuilding('r1', BuildingType.ZONE_RESIDENTIAL, 10, 10, { level: 1, density: ZoneDensity.LOW })], // cap 4
  });
  assert.ok(calculatePopulationGrowth(legacyOvercrowded) < 0, 'legacy population growth should be negative when over capacity');
});

test('immigration responds to employment rate, scales with large apartment vacancies, and respects habitability', () => {
  const fullJobs = calculateImmigrationCount(500, 75, 1000, 1.0);
  const noJobs = calculateImmigrationCount(500, 75, 1000, 0.0);
  assert.ok(fullJobs > noJobs * 2, `full employment (${fullJobs}) should attract >2x more newcomers than 0% employment (${noJobs})`);
  assert.ok(fullJobs > 10, `large apartment vacancy should scale above the old flat 10/tick cap, got ${fullJobs}`);

  // Unserviced L3 apartment tower has much lower habitable capacity than a serviced one
  const dryTower = makeCity({
    buildings: [makeBuilding('apt', BuildingType.ZONE_RESIDENTIAL, 10, 10, { level: 3, density: ZoneDensity.HIGH })],
  });
  const servicedTower = makeCity({
    buildings: [
      makeBuilding('apt', BuildingType.ZONE_RESIDENTIAL, 10, 10, { level: 3, density: ZoneDensity.HIGH }),
      makeBuilding('pw', BuildingType.ENERGY_WIND_TURBINE, 8, 10),
      makeBuilding('wt', BuildingType.WATER_TOWER, 1, 1),
      makeBuilding('wp1', BuildingType.UTILITY_WATER_PIPE, 4, 4),
      makeBuilding('wp2', BuildingType.UTILITY_WATER_PIPE, 7, 7),
      makeBuilding('wp3', BuildingType.UTILITY_WATER_PIPE, 10, 9),
      makeBuilding('sw', BuildingType.SEWAGE_PUMP_STATION, 12, 10),
    ],
  });
  assert.equal(calculateHousingCapacity(dryTower), 100);
  assert.equal(calculateHousingCapacity(servicedTower), 100);
  assert.ok(
    calculateHabitableHousingCapacity(servicedTower) > calculateHabitableHousingCapacity(dryTower) * 2,
    `serviced apartments (${calculateHabitableHousingCapacity(servicedTower)}) should offer much more habitable capacity than unserviced ones (${calculateHabitableHousingCapacity(dryTower)})`,
  );
});

test('unhoused residents suffer a shelter penalty on physiological and safety needs', () => {
  const city = makeCity({
    population: 40,
    buildings: [
      makeBuilding('r1', BuildingType.ZONE_RESIDENTIAL, 10, 10, { level: 2, density: ZoneDensity.MEDIUM }),
      makeBuilding('pw', BuildingType.ENERGY_WIND_TURBINE, 10, 11),
      makeBuilding('pol', BuildingType.POLICE_STATION, 12, 10),
    ],
  });
  const profile = calculateCityMaslowCapacity(city);
  const targets = calculateLocalMaslowTargets(profile, [{ zoneId: 'r1', x: 10, z: 10, population: 25 }], 40);
  const housedTargets = targets.byZone.get('r1')!;
  assert.ok(
    targets.unhoused[MaslowNeed.PHYSIOLOGICAL] < housedTargets[MaslowNeed.PHYSIOLOGICAL],
    'unhoused residents should have lower physiological satisfaction than housed residents',
  );
  assert.ok(
    targets.unhoused[MaslowNeed.SAFETY] < housedTargets[MaslowNeed.SAFETY],
    'unhoused residents should have lower safety satisfaction than housed residents',
  );
});

test('residential tax and utility bills correlate with actual occupied housing rather than empty towers or homeless population', () => {
  // City A: 20 people living in L1 cottages, plus an EMPTY L3 high-density tower
  const cottageWithEmptyTower = makeCity({
    population: 20,
    buildings: [
      makeBuilding('cot', BuildingType.ZONE_RESIDENTIAL, 10, 10, { level: 1, density: ZoneDensity.LOW }),
      makeBuilding('tower', BuildingType.ZONE_RESIDENTIAL, 12, 10, { level: 3, density: ZoneDensity.HIGH }),
    ],
    zonePopulations: [
      { buildingId: 'cot', population: 20, capacity: 4 },
      { buildingId: 'tower', population: 0, capacity: 100 },
    ],
  });

  // City B: Same 20 people actually living in the L3 high-density tower
  const occupiedTower = makeCity({
    population: 20,
    buildings: cottageWithEmptyTower.buildings,
    zonePopulations: [
      { buildingId: 'cot', population: 0, capacity: 4 },
      { buildingId: 'tower', population: 20, capacity: 100 },
    ],
  });

  const taxCottage = calculateTaxBreakdown(cottageWithEmptyTower);
  const taxTower = calculateTaxBreakdown(occupiedTower);
  assert.ok(
    taxTower.residents > taxCottage.residents * 1.5,
    `residents living in L3 tower (${taxTower.residents}) should pay more tax than residents living in L1 cottages beside an empty tower (${taxCottage.residents})`,
  );

  // Unhoused population pays less residential tax (no property tax) and $0 residential utility bills
  const noHomes = makeCity({ population: 50, buildings: [makeBuilding('pw', BuildingType.ENERGY_WIND_TURBINE, 10, 10)] });
  const withHomes = makeCity({
    population: 50,
    buildings: [
      makeBuilding('pw', BuildingType.ENERGY_WIND_TURBINE, 10, 10),
      makeBuilding('apt', BuildingType.ZONE_RESIDENTIAL, 11, 10, { level: 2, density: ZoneDensity.HIGH }), // cap 50
    ],
  });
  const noHomesTax = calculateTaxBreakdown(noHomes);
  const withHomesTax = calculateTaxBreakdown(withHomes);
  assert.ok(withHomesTax.residents > noHomesTax.residents, 'housed residents should generate more residential tax than unhoused residents');
  assert.equal(noHomesTax.utilityBills, 0, 'unhoused residents should not pay home utility bills');
  assert.ok(withHomesTax.utilityBills > 0, 'housed residents with power should pay home utility bills');
});

test('civic buildings do not generate commercial business tax, and overbuilt commerce scales with customer base', () => {
  // Standalone public/transport facilities -> civicJobs > 0, commercialJobs = 0, commercial tax = 0
  const civicOnly = makeCity({
    population: 100,
    buildings: [
      makeBuilding('dep', BuildingType.RAIL_DEPOT, 10, 10),
      makeBuilding('fy', BuildingType.RAIL_FREIGHT_YARD, 15, 10),
      makeBuilding('r1', BuildingType.ZONE_RESIDENTIAL, 10, 15, { level: 3, density: ZoneDensity.HIGH }),
    ],
  });
  const civicLabor = calculateLaborStats(civicOnly);
  assert.ok(civicLabor.civicJobs > 0, 'public buildings should provide civic jobs');
  assert.equal(civicLabor.commercialJobs, 0, 'public buildings should not count as commercial zone jobs');
  assert.equal(calculateTaxBreakdown(civicOnly).commercial, 0, 'public employees should not generate commercial business tax');

  // Overbuilt commercial zones staffed by inbound commuters but with tiny local customer base
  const comBuildings = [
    makeBuilding('pw', BuildingType.ENERGY_WIND_TURBINE, 8, 10),
    ...Array.from({ length: 4 }, (_, i) =>
      makeBuilding(`c${i}`, BuildingType.ZONE_COMMERCIAL, 10 + i, 10, { level: 3, density: ZoneDensity.HIGH }), // 180 jobs
    ),
  ];
  const fewCustomers = makeCity({
    population: 20,
    buildings: comBuildings,
    commuting: [{ cityId: 'other', cityName: 'Other', incoming: 150, outgoing: 0 }],
  });
  const manyCustomers = makeCity({
    population: 400,
    buildings: comBuildings,
    commuting: [{ cityId: 'other', cityName: 'Other', incoming: 150, outgoing: 0, touristsIn: 50 }],
  });
  const taxFew = calculateTaxBreakdown(fewCustomers);
  const taxMany = calculateTaxBreakdown(manyCustomers);
  assert.ok(
    taxMany.commercial > taxFew.commercial,
    `commercial zones with full customer base (${taxMany.commercial}) should earn more than overbuilt commerce with few customers (${taxFew.commercial})`,
  );
});

test('utility running costs reflect actual R/C/I zone occupancy and staffing rather than residential occupancy alone', () => {
  // Full residential occupancy (50/50), but factories are unstaffed (no workers because 0 working-age / huge factory overbuild)
  const baseBuildings = [
    makeBuilding('coal', BuildingType.ENERGY_COAL_PLANT, 5, 5),
    makeBuilding('r1', BuildingType.ZONE_RESIDENTIAL, 10, 5, { level: 2, density: ZoneDensity.HIGH }), // cap 50
    ...Array.from({ length: 8 }, (_, i) =>
      makeBuilding(`i${i}`, BuildingType.ZONE_INDUSTRIAL, 12 + i, 5, { level: 3, density: ZoneDensity.HIGH }), // 520 jobs
    ),
  ];
  const lightlyStaffed = makeCity({ population: 50, buildings: baseBuildings });
  const fullyStaffed = makeCity({
    population: 50,
    buildings: baseBuildings,
    commuting: [{ cityId: 'neighbor', cityName: 'Neighbor', incoming: 490, outgoing: 0 }],
  });

  const expLight = calculateExpenseBreakdown(lightlyStaffed);
  const expFull = calculateExpenseBreakdown(fullyStaffed);
  assert.ok(
    expFull.utilities > expLight.utilities,
    `fully staffed factories (${expFull.utilities}) should incur higher utility fuel/delivery cost than mostly empty factories (${expLight.utilities})`,
  );
});
