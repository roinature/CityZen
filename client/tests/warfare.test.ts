import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BuildingType,
  UNIT_DEFS,
  createArmyUnit,
  createEmptyGrid,
  createInitialHistoryProgress,
  declareWar,
  enqueueUnitTraining,
  ensureRivalCity,
  ensureWarfareState,
  evaluateAllMissions,
  evaluateWarOutcome,
  isBuildingAllowedInEra,
  issueUnitsOrder,
  launchRivalAttackWave,
  planWarStarterBase,
  repairFortification,
  resolveWarAftermath,
  simulateWarfareTick,
  spawnEnemyCamp,
  spawnRaidWave,
  spawnStarterGarrison,
  startWarTechResearch,
  stepWarfareRealTime,
  syncFortifications,
  toggleWallGateLock,
  validateCultureConfig,
  type CityState,
  type CultureConfig,
  type PlacedBuilding,
} from '@cityzen/shared';

function makeWarfareCity(): CityState {
  const grid = createEmptyGrid(32, 32);
  const buildings: PlacedBuilding[] = [
    { id: 'b-mine', type: BuildingType.MIL_MINE, position: { x: 4, z: 4 }, level: 1, createdAt: 0 },
    { id: 'b-granary', type: BuildingType.MIL_GRANARY, position: { x: 7, z: 4 }, level: 1, createdAt: 0 },
    { id: 'b-field', type: BuildingType.ZONE_AGRICULTURE, position: { x: 10, z: 4 }, level: 1, createdAt: 0 },
    { id: 'b-barracks', type: BuildingType.MIL_BARRACKS, position: { x: 4, z: 8 }, level: 1, createdAt: 0 },
    { id: 'b-archery', type: BuildingType.MIL_ARCHERY_RANGE, position: { x: 8, z: 8 }, level: 1, createdAt: 0 },
    { id: 'b-stables', type: BuildingType.MIL_STABLES, position: { x: 12, z: 8 }, level: 1, createdAt: 0 },
    { id: 'b-smith', type: BuildingType.MIL_BLACKSMITH, position: { x: 16, z: 8 }, level: 1, createdAt: 0 },
    { id: 'b-wall-1', type: BuildingType.CITY_WALL, position: { x: 10, z: 12 }, level: 1, createdAt: 0 },
    { id: 'b-tower-1', type: BuildingType.MIL_WATCHTOWER, position: { x: 11, z: 12 }, level: 1, createdAt: 0 },
  ];
  return {
    id: 'test-med-city',
    name: 'Camelot',
    ownerId: 'p1',
    grid,
    buildings,
    resources: {
      money: 1_500_000,
      population: 200,
      happiness: 80,
      taxRate: 10,
      demand: { residential: 0, commercial: 0, industrial: 0 },
      populationSummary: {
        total: 200,
        children: 30,
        teens: 20,
        youngAdults: 60,
        adults: 70,
        elders: 20,
        averageHappiness: 80,
        averageMaslow: {
          physiological: 80,
          safety: 80,
          loveBelonging: 80,
          esteem: 80,
          selfActualization: 80,
          aesthetic: 80,
        },
      },
    },
    clock: { gameTimeMs: 10_000, speed: 1, gameDay: 1, gameYear: 1 },
    tick: 1,
    createdAt: 0,
    updatedAt: 0,
    cultureId: 'medieval-europe',
    eraRules: {
      cityWalls: 'stone',
      requiresPower: false,
      warfare: { enabled: true, style: 'medieval', enemyFactionName: "Iron Baron's Raiders" },
    },
  };
}

describe('DLC Warfare & Army System', () => {
  it('gates military buildings to warfare-enabled eras', () => {
    assert.equal(isBuildingAllowedInEra(BuildingType.MIL_BARRACKS, { eraRules: { warfare: { enabled: true } } }), true);
    assert.equal(isBuildingAllowedInEra(BuildingType.MIL_BARRACKS, { eraRules: { requiresPower: true } }), false);
    assert.equal(isBuildingAllowedInEra(BuildingType.MIL_STABLES, null), false);
  });

  it('gathers food, iron, stone and derives manpower from city population', () => {
    const city = makeWarfareCity();
    const w = ensureWarfareState(city);
    const startFood = w.resources.food;
    const startIron = w.resources.iron;
    const startStone = w.resources.stone;

    simulateWarfareTick(city);

    assert.ok(w.resources.food > startFood, 'fields + granary should increase food');
    assert.ok(w.resources.iron > startIron, 'mine should increase iron');
    assert.ok(w.resources.stone > startStone, 'mine should increase stone');
    assert.ok(w.resources.manpowerCap > 40, 'manpower cap should scale with city adult population + military buildings');
  });

  it('trains soldiers, enforces Blacksmith tech locks for higher ranks, and upgrades stats', () => {
    const city = makeWarfareCity();
    simulateWarfareTick(city);

    // Rank II Footman is locked until Forged Steel Weapons is researched
    const locked = enqueueUnitTraining(city, 'b-barracks', 'footman');
    assert.equal(locked.success, false);
    assert.match(locked.error ?? '', /Forged Steel Weapons/);

    // Rank I Militia trains immediately
    const ok = enqueueUnitTraining(city, 'b-barracks', 'militia');
    assert.equal(ok.success, true);

    // Advance ticks until Militia spawns
    for (let i = 0; i < UNIT_DEFS.militia.trainTicks; i++) {
      simulateWarfareTick(city);
    }
    const militia = city.warfare!.units.find(u => u.type === 'militia');
    assert.ok(militia, 'militia should spawn after training completes');
    const baseAttack = militia.attack;

    // Research Forged Steel Weapons at Blacksmith
    const res = startWarTechResearch(city, 'b-smith', 'forged_weapons');
    assert.equal(res.success, true);
    for (let i = 0; i < 10; i++) simulateWarfareTick(city);
    assert.ok(city.warfare!.researchedTechs.includes('forged_weapons'));
    assert.ok(militia.attack > baseAttack, 'existing soldiers should receive Blacksmith weapon bonus');

    // Now Footman is unlocked!
    const unlocked = enqueueUnitTraining(city, 'b-barracks', 'footman');
    assert.equal(unlocked.success, true);
  });

  it('supports destructible walls, gate locking, repairing, and archer garrisoning', () => {
    const city = makeWarfareCity();
    syncFortifications(city);
    const w = city.warfare!;

    const lockRes = toggleWallGateLock(city, 'b-wall-1');
    assert.equal(lockRes.success, true);
    assert.equal(lockRes.locked, true);

    // Damage wall and repair it
    w.fortifications['b-wall-1'].hp = 100;
    const rep = repairFortification(city, 'b-wall-1');
    assert.equal(rep.success, true);
    assert.equal(w.fortifications['b-wall-1'].hp, w.fortifications['b-wall-1'].maxHp);

    // Train a bowman and garrison on watchtower
    assert.equal(enqueueUnitTraining(city, 'b-archery', 'bowman').success, true);
    for (let i = 0; i < UNIT_DEFS.bowman.trainTicks; i++) simulateWarfareTick(city);
    const bowman = w.units.find(u => u.type === 'bowman')!;
    assert.ok(bowman);

    issueUnitsOrder(city, [bowman.id], { kind: 'garrison', buildingId: 'b-tower-1' });
    for (let i = 0; i < 40; i++) stepWarfareRealTime(city, 0.2);
    assert.equal(bowman.garrisonedBuildingId, 'b-tower-1');
  });

  it('resolves AI raids, enemy camps, combat arrows, and Explore-mode follow orders', () => {
    const city = makeWarfareCity();
    for (let i = 0; i < 6; i++) simulateWarfareTick(city);
    // Train 3 scout riders + 2 bowmen
    for (let i = 0; i < 3; i++) assert.equal(enqueueUnitTraining(city, 'b-stables', 'scout_rider').success, true);
    for (let i = 0; i < 2; i++) assert.equal(enqueueUnitTraining(city, 'b-archery', 'bowman').success, true);
    for (let i = 0; i < 20; i++) simulateWarfareTick(city);

    const playerIds = city.warfare!.units.filter(u => u.faction === 'player').map(u => u.id);
    assert.equal(playerIds.length, 5);

    // Follow player in Explore Mode
    issueUnitsOrder(city, playerIds, { kind: 'follow_player' });
    for (let i = 0; i < 10; i++) stepWarfareRealTime(city, 0.2, { x: 15, z: 15 });

    // Spawn an enemy camp & raid wave and let combat run
    const camp = spawnEnemyCamp(city, { x: 18, z: 15, level: 1 });
    assert.ok(camp.active);
    const raid = spawnRaidWave(city, { strength: 2, fromCampId: camp.id });
    assert.equal(raid.totalSpawned, 2);

    issueUnitsOrder(city, playerIds, { kind: 'attack_move', x: 18, z: 15 });
    let sawArrow = false;
    for (let i = 0; i < 120; i++) {
      const evs = stepWarfareRealTime(city, 0.2);
      if (evs.some(e => e.kind === 'arrow')) sawArrow = true;
    }
    assert.ok(sawArrow, 'archers should fire arrow events during combat');
    assert.ok(city.warfare!.stats.enemiesDefeated > 0, 'player army should defeat raiders');
  });

  it('validates Medieval Europe DLC warfare config and The Border Keep story scenario', () => {
    const packPath = path.resolve(import.meta.dirname, '../../dlc/medieval-europe/pack.json');
    const pack = JSON.parse(fs.readFileSync(packPath, 'utf8')) as { cultures: CultureConfig[] };
    const med = pack.cultures.find(c => c.id === 'medieval-europe');
    assert.ok(med, 'medieval-europe culture should exist');
    assert.equal(med.rules?.warfare?.enabled, true);

    const errors = validateCultureConfig(med);
    assert.deepEqual(errors, [], `Medieval Europe pack.json should validate cleanly: ${errors.join('; ')}`);

    const scenario = med.scenarios?.find(s => s.id === 'border-keep');
    assert.ok(scenario, 'The Border Keep story scenario should exist');

    const city = makeWarfareCity();
    city.historyProgress = createInitialHistoryProgress(med, 'border-keep');
    const evals = evaluateAllMissions(city, med, city.historyProgress);
    assert.equal(evals.length, 4);
    assert.equal(evals[0].mission.id, 'med-mission-feed-fortify');
  });

  it('trains a Field Ballista once Bodkin Arrows are known, and it shoots bolts at a camp from afar', () => {
    const city = makeWarfareCity();
    for (let i = 0; i < 6; i++) simulateWarfareTick(city);
    assert.equal(enqueueUnitTraining(city, 'b-smith', 'ballista').success, false);
    city.warfare!.researchedTechs.push('bodkin_arrows');
    city.warfare!.resources.iron = 200;
    assert.equal(enqueueUnitTraining(city, 'b-smith', 'ballista').success, true);
    for (let i = 0; i < UNIT_DEFS.ballista.trainTicks; i++) simulateWarfareTick(city);
    const ballista = city.warfare!.units.find(u => u.type === 'ballista');
    assert.ok(ballista, 'Ballista should train at Blacksmith');

    const campId = declareWar(city, { campCount: 1, difficulty: 1 }).targetCampIds[0];
    city.warfare!.units = [ballista];
    const camp = city.warfare!.enemyCamps.find(c => c.id === campId)!;
    ballista.x = camp.x - 5;
    ballista.z = camp.z;
    ballista.attackCooldown = 0;
    issueUnitsOrder(city, [ballista.id], { kind: 'attack_camp', campId });
    const before = camp.hp;
    const events = stepWarfareRealTime(city, 0.1);
    assert.ok(events.some(e => e.kind === 'arrow' && e.faction === 'player'));
    assert.equal(before - camp.hp, Math.round(ballista.attack * 2.5));
  });

  it('rival warbands bring a ballista from the fifth wave, for as long as their Archery Range stands', () => {
    const city = makeWarfareCity();
    const rival = ensureRivalCity(city, { distanceTiles: 1 });
    const ballistas = () => city.warfare!.units.filter(u => u.faction === 'enemy' && u.type === 'ballista').length;
    for (let i = 0; i < 4; i++) launchRivalAttackWave(city);
    assert.equal(ballistas(), 0);
    launchRivalAttackWave(city);
    assert.equal(ballistas(), 1);
    rival.facilities.find(f => f.kind === 'archery_range')!.destroyed = true;
    launchRivalAttackWave(city);
    assert.equal(ballistas(), 1);
  });

  it('only the hardest wars open with a ballista', () => {
    for (const difficulty of [1, 2, 3] as const) {
      const city = makeWarfareCity();
      declareWar(city, { difficulty });
      assert.equal(city.warfare!.units.some(u => u.type === 'ballista'), difficulty === 3, `difficulty ${difficulty}`);
    }
  });

  it('an enemy ballista breaches a wall, then besieges the Stronghold, both from bolt range', () => {
    const city = makeWarfareCity();
    const w = ensureWarfareState(city);
    syncFortifications(city);
    const war = declareWar(city, { campCount: 1, difficulty: 1 });
    // The wall at (10, 12) stands between the ballista and a Stronghold due north of it.
    war.strongholdX = 10.5;
    war.strongholdZ = 2.5;
    const ballista = createArmyUnit('ballista', 'enemy', 10.5, 22);
    ballista.order = { kind: 'attack_move', x: war.strongholdX, z: war.strongholdZ };
    w.units = [ballista];

    const wall = w.fortifications['b-wall-1'];
    const wallHp = wall.hp, keepHp = war.strongholdHp;
    let nearestToWall = Infinity, sawBolt = false;
    for (let i = 0; i < 2000 && war.strongholdHp === keepHp; i++) {
      if (wall.hp > 0) nearestToWall = Math.min(nearestToWall, ballista.z - 12.5);
      if (stepWarfareRealTime(city, 0.25).some(e => e.kind === 'arrow' && e.faction === 'enemy')) sawBolt = true;
    }
    assert.ok(wallHp > 0 && wall.hp <= 0, 'the wall falls');
    assert.ok(nearestToWall > 4, `it kept its distance from the wall: ${nearestToWall}`);
    assert.ok(sawBolt);
    assert.ok(war.strongholdHp < keepHp, 'then it turns on the Stronghold');
    assert.ok(ballista.z - war.strongholdZ > 5, `from range: ${ballista.z - war.strongholdZ}`);
  });

  it('resolves a full War to Victory with war spoils when camps & enemies are eliminated', () => {
    const city = makeWarfareCity();
    for (let i = 0; i < 6; i++) simulateWarfareTick(city);
    const startMoney = city.resources.money;

    // Train a Battering Ram at the Blacksmith
    assert.equal(enqueueUnitTraining(city, 'b-smith', 'battering_ram').success, true);
    for (let i = 0; i < UNIT_DEFS.battering_ram.trainTicks; i++) simulateWarfareTick(city);
    const ram = city.warfare!.units.find(u => u.type === 'battering_ram');
    assert.ok(ram, 'Battering Ram should train at Blacksmith');

    const war = declareWar(city, { campCount: 1, difficulty: 1 });
    assert.equal(war.status, 'active');
    assert.equal(war.targetCampIds.length, 1);

    // Clear enemy units and let Battering Ram raze the enemy camp
    city.warfare!.units = city.warfare!.units.filter(u => u.faction === 'player');
    const campId = war.targetCampIds[0];
    issueUnitsOrder(city, [ram.id], { kind: 'attack_camp', campId });
    for (let i = 0; i < 200; i++) stepWarfareRealTime(city, 0.25);

    assert.equal(city.warfare!.activeWar?.status, 'victory');
    assert.ok(city.warfare!.activeWar?.victorySpoils);
    assert.ok(city.resources.money > startMoney, 'victory should award war spoils');
    assert.equal(city.warfare!.stats.warsWon, 1);

    const endRes = resolveWarAftermath(city, 'continue');
    assert.equal(endRes.success, true);
    assert.equal(city.warfare!.activeWar, undefined);
  });

  it('resolves a War to Defeat when raiders destroy the Keep and allows paying tribute for peace', () => {
    const city = makeWarfareCity();
    const war = declareWar(city, { campCount: 1, difficulty: 1 });
    war.strongholdHp = 35;

    // Place an enemy right at the Keep and step combat until the Keep falls
    const raider = city.warfare!.units.find(u => u.faction === 'enemy')!;
    raider.x = war.strongholdX;
    raider.z = war.strongholdZ;
    raider.order = { kind: 'idle' };

    for (let i = 0; i < 30; i++) stepWarfareRealTime(city, 0.25);
    evaluateWarOutcome(city);

    assert.equal(city.warfare!.activeWar?.status, 'defeat');
    assert.equal(city.warfare!.stats.warsLost, 1);

    // Pay tribute to restore peace and clear raiders
    const trib = resolveWarAftermath(city, 'pay_tribute');
    assert.equal(trib.success, true);
    assert.equal(city.warfare!.activeWar, undefined);
    assert.equal(city.warfare!.units.filter(u => u.faction === 'enemy').length, 0);
  });

  it('generates a fortified starter base and starting garrison for war campaigns', () => {
    const city = makeWarfareCity();
    city.buildings = [];
    const plan = planWarStarterBase(city);
    assert.ok(plan.some(p => p.type === BuildingType.MIL_BARRACKS), 'should place Barracks');
    assert.ok(plan.some(p => p.type === BuildingType.MIL_ARCHERY_RANGE), 'should place Archery Range');
    assert.ok(plan.some(p => p.type === BuildingType.MIL_GRANARY), 'should place Granary');
    assert.ok(plan.some(p => p.type === BuildingType.MIL_MINE), 'should place Mine');
    assert.ok(plan.some(p => p.type === BuildingType.CITY_WALL), 'should place City Walls');
    assert.ok(plan.some(p => p.type === BuildingType.MIL_WATCHTOWER), 'should place Watchtower');

    const garrison = spawnStarterGarrison(city);
    assert.equal(garrison.length, 3, 'should spawn 2 Militia + 1 Supply Cart');
  });

  it('generates an AI rival city on a neighboring tile, sends cross-tile attack waves, and allows conquering its Keep', () => {
    const city = makeWarfareCity();
    const rival = ensureRivalCity(city, { distanceTiles: 1, name: 'Ironhold', triggerArmySize: 3, prepTicks: 15 });
    assert.equal(rival.tileDx, 2, '1 blank tile gap should place rival city at tileDx = 2');
    assert.equal(rival.alerted, false, 'rival city should stay peaceful before player musters a small army');
    assert.equal(rival.status, 'active');
    assert.ok(rival.centerX > 64, 'rival city should sit across 1 blank 32x32 tile east of the home 32x32 grid');
    assert.ok(rival.facilities.some(f => f.kind === 'keep'));
    assert.ok(rival.facilities.some(f => f.kind === 'barracks'));

    // Ticking while player has 0 combat units should NOT alert rival HQ or count down
    for (let i = 0; i < 5; i++) simulateWarfareTick(city);
    assert.equal(rival.alerted, false);
    assert.equal(rival.nextAttackTicks, 15);

    // Muster 3 soldiers -> enemy scouts report to rival HQ!
    for (let i = 0; i < 3; i++) assert.equal(enqueueUnitTraining(city, 'b-barracks', 'militia').success, true);
    let alerted = false;
    for (let i = 0; i < 8; i++) {
      if (simulateWarfareTick(city).rivalAlerted) alerted = true;
    }
    assert.equal(alerted, true, 'enemy scouts should alert rival HQ once player has a small army');
    assert.equal(rival.alerted, true);

    // Launch a rival attack wave toward the player city
    const wave = launchRivalAttackWave(city);
    assert.ok(wave && wave.totalSpawned >= 3);
    assert.equal(city.warfare!.activeWar?.status, 'active');

    // Train a Battering Ram and march it across the border to destroy the rival Keep
    for (let i = 0; i < 6; i++) simulateWarfareTick(city);
    assert.equal(enqueueUnitTraining(city, 'b-smith', 'battering_ram').success, true);
    for (let i = 0; i < UNIT_DEFS.battering_ram.trainTicks; i++) simulateWarfareTick(city);
    const ram = city.warfare!.units.find(u => u.type === 'battering_ram')!;
    assert.ok(ram);

    // Clear enemy guards so the ram can siege the rival Keep cleanly
    city.warfare!.units = city.warfare!.units.filter(u => u.faction === 'player');
    const keep = rival.facilities.find(f => f.kind === 'keep')!;
    issueUnitsOrder(city, [ram.id], { kind: 'attack_facility', facilityId: keep.id });

    for (let i = 0; i < 400; i++) stepWarfareRealTime(city, 0.25);

    assert.equal(keep.destroyed, true, 'Battering Ram should cross into the rival tile and destroy the rival Keep');
    assert.equal(rival.status, 'conquered');
    assert.equal(city.warfare!.activeWar?.status, 'victory');
  });
});
