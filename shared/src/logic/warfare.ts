import { BuildingType, ZoneDensity, isCityWall, type PlacedBuilding } from '../types/building.js';
import type { CityState } from '../types/city.js';
import type {
  ActiveRaid,
  ActiveWar,
  ArmyUnit,
  CityWarfareState,
  EnemyCamp,
  FortificationState,
  RivalCityState,
  RivalFacility,
  UnitFaction,
  UnitOrder,
  UnitType,
  WarResourceCost,
  WarTechId,
} from '../types/warfare.js';
import {
  GARRISON_DAMAGE_REDUCTION,
  GARRISON_RANGE_BONUS,
  INITIAL_WAR_RESOURCES,
  UNIT_DEFS,
  WALL_BASE_MAX_HP,
  WALL_GARRISON_CAPACITY,
  WALL_REPAIR_MONEY_COST,
  WALL_REPAIR_STONE_COST,
  WAR_TECH_DEFS,
  WATCHTOWER_BASE_MAX_HP,
  WATCHTOWER_GARRISON_CAPACITY,
} from '../constants/warfare.js';
import { BUILDING_DEFS } from '../constants/buildings.js';
import { isUnderConstruction } from './construction.js';

let seqCounter = 1;
function nextWarId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${(seqCounter++).toString(36)}`;
}

export function isWarfareEnabled(city: Pick<CityState, 'eraRules'> | null | undefined): boolean {
  return Boolean(city?.eraRules?.warfare?.enabled);
}

export function createInitialWarfareState(): CityWarfareState {
  return {
    resources: { ...INITIAL_WAR_RESOURCES },
    units: [],
    trainingQueue: [],
    researchedTechs: [],
    rallyPoints: {},
    fortifications: {},
    enemyCamps: [],
    activeRaids: [],
    stats: {
      unitsTrained: 0,
      enemiesDefeated: 0,
      raidsRepelled: 0,
      campsDestroyed: 0,
      casualties: 0,
      warsWon: 0,
      warsLost: 0,
    },
  };
}

export function ensureWarfareState(city: CityState): CityWarfareState {
  if (!city.warfare) {
    city.warfare = createInitialWarfareState();
  }
  return city.warfare;
}

export function getBuildingCenter(b: PlacedBuilding): { x: number; z: number } {
  const def = BUILDING_DEFS[b.type];
  const w = def?.size.w ?? 1;
  const d = def?.size.d ?? 1;
  return { x: b.position.x + w * 0.5, z: b.position.z + d * 0.5 };
}

export function isFortificationBuilding(type: BuildingType): boolean {
  return isCityWall(type) || type === BuildingType.MIL_WATCHTOWER;
}

export function getFortificationMaxHp(type: BuildingType, researchedTechs: readonly WarTechId[]): number {
  const base = type === BuildingType.MIL_WATCHTOWER ? WATCHTOWER_BASE_MAX_HP : WALL_BASE_MAX_HP;
  return researchedTechs.includes('fortified_masonry') ? Math.round(base * 1.4) : base;
}

export function getFortificationGarrisonCapacity(type: BuildingType): number {
  return type === BuildingType.MIL_WATCHTOWER ? WATCHTOWER_GARRISON_CAPACITY : WALL_GARRISON_CAPACITY;
}

/** Sync fortification HP records with placed walls & watchtowers. */
export function syncFortifications(city: CityState): void {
  const w = ensureWarfareState(city);
  const validIds = new Set<string>();
  for (const b of city.buildings) {
    if (!isFortificationBuilding(b.type)) continue;
    validIds.add(b.id);
    const maxHp = getFortificationMaxHp(b.type, w.researchedTechs);
    const existing = w.fortifications[b.id];
    if (!existing) {
      w.fortifications[b.id] = { hp: maxHp, maxHp, gateLocked: false, garrisonUnitIds: [] };
    } else if (existing.maxHp !== maxHp) {
      const diff = maxHp - existing.maxHp;
      existing.maxHp = maxHp;
      existing.hp = Math.min(maxHp, existing.hp + Math.max(0, diff));
    }
  }
  for (const id of Object.keys(w.fortifications)) {
    if (!validIds.has(id)) {
      // Eject any garrisoned units safely
      for (const u of w.units) {
        if (u.garrisonedBuildingId === id) {
          u.garrisonedBuildingId = undefined;
          u.order = { kind: 'idle' };
        }
      }
      delete w.fortifications[id];
    }
  }
}

export function computeUnitEffectiveStats(
  type: UnitType,
  researchedTechs: readonly WarTechId[],
  veterancy: 0 | 1 | 2 = 0,
): { maxHp: number; attack: number; defense: number; range: number; speed: number } {
  const def = UNIT_DEFS[type];
  let maxHp = def.maxHp;
  let attack = def.attack;
  let defense = def.defense;
  let range = def.range;
  let speed = def.speed;

  if ((def.role === 'infantry' || def.role === 'cavalry') && researchedTechs.includes('forged_weapons')) {
    attack = Math.round(attack * 1.25);
  }
  if ((def.role === 'infantry' || def.role === 'cavalry') && researchedTechs.includes('plate_armor')) {
    maxHp = Math.round(maxHp * 1.3);
    defense += 4;
  }
  if (def.role === 'archer' && researchedTechs.includes('bodkin_arrows')) {
    attack = Math.round(attack * 1.2);
    range += 1.0;
  }

  // Veterancy chevrons: +12% per chevron
  if (veterancy > 0) {
    const mult = 1 + veterancy * 0.12;
    maxHp = Math.round(maxHp * mult);
    attack = Math.round(attack * mult);
    speed = Number((speed * (1 + veterancy * 0.05)).toFixed(2));
  }

  return { maxHp, attack, defense, range, speed };
}

export function createArmyUnit(
  type: UnitType,
  faction: UnitFaction,
  x: number,
  z: number,
  researchedTechs: readonly WarTechId[] = [],
  sourceBuildingId?: string,
): ArmyUnit {
  const def = UNIT_DEFS[type];
  const stats = computeUnitEffectiveStats(type, faction === 'player' ? researchedTechs : []);
  return {
    id: nextWarId(faction === 'player' ? 'u' : 'e'),
    type,
    faction,
    role: def.role,
    x,
    z,
    heading: 0,
    hp: stats.maxHp,
    maxHp: stats.maxHp,
    attack: stats.attack,
    defense: stats.defense,
    range: stats.range,
    speed: stats.speed,
    rank: def.rank,
    veterancy: 0,
    kills: 0,
    order: { kind: 'idle' },
    attackCooldown: 0,
    sourceBuildingId,
  };
}

export function canAffordWarCost(
  city: CityState,
  cost: WarResourceCost,
): { ok: boolean; reason?: string } {
  const w = ensureWarfareState(city);
  const unlimited = !Number.isFinite(city.resources.money);
  if (!unlimited && city.resources.money < cost.money) {
    return { ok: false, reason: 'Insufficient treasury' };
  }
  if (w.resources.food < cost.food) return { ok: false, reason: 'Insufficient food (build fields or granaries)' };
  if (w.resources.iron < cost.iron) return { ok: false, reason: 'Insufficient iron (build an Iron & Stone Mine)' };
  if (w.resources.stone < cost.stone) return { ok: false, reason: 'Insufficient stone (build an Iron & Stone Mine)' };
  if (w.resources.manpowerAvailable < cost.manpower) {
    return { ok: false, reason: 'Insufficient manpower (grow city population)' };
  }
  return { ok: true };
}

export function spendWarCost(city: CityState, cost: WarResourceCost): void {
  const w = ensureWarfareState(city);
  if (Number.isFinite(city.resources.money)) {
    city.resources.money = Math.max(0, city.resources.money - cost.money);
  }
  w.resources.food = Math.max(0, w.resources.food - cost.food);
  w.resources.iron = Math.max(0, w.resources.iron - cost.iron);
  w.resources.stone = Math.max(0, w.resources.stone - cost.stone);
  w.resources.manpowerAvailable = Math.max(0, w.resources.manpowerAvailable - cost.manpower);
  w.resources.manpowerEnlisted += cost.manpower;
}

/** Queue a unit for training at a specific military building. */
export function enqueueUnitTraining(
  city: CityState,
  buildingId: string,
  unitType: UnitType,
): { success: boolean; error?: string } {
  if (!isWarfareEnabled(city)) return { success: false, error: 'Warfare not enabled in this era' };
  const building = city.buildings.find(b => b.id === buildingId);
  if (!building) return { success: false, error: 'Building not found' };
  if (isUnderConstruction(building, city.clock?.gameTimeMs ?? 0)) {
    return { success: false, error: 'Building is still under construction' };
  }

  const def = UNIT_DEFS[unitType];
  if (!def) return { success: false, error: 'Unknown unit type' };
  if (building.type !== def.trainedAt) {
    return { success: false, error: `${def.label} must be trained at ${BUILDING_DEFS[def.trainedAt].label}` };
  }

  const w = ensureWarfareState(city);
  if (def.requiresTech && !w.researchedTechs.includes(def.requiresTech)) {
    const techLabel = WAR_TECH_DEFS[def.requiresTech].label;
    return { success: false, error: `Requires Blacksmith research: ${techLabel}` };
  }

  const queueForBuilding = w.trainingQueue.filter(q => q.buildingId === buildingId);
  if (queueForBuilding.length >= 5) {
    return { success: false, error: 'Training queue full (max 5)' };
  }

  const afford = canAffordWarCost(city, def.cost);
  if (!afford.ok) return { success: false, error: afford.reason };

  spendWarCost(city, def.cost);
  w.trainingQueue.push({
    id: nextWarId('tq'),
    buildingId,
    unitType,
    progress: 0,
    durationTicks: def.trainTicks,
  });
  return { success: true };
}

/** Start a Blacksmith tech upgrade. */
export function startWarTechResearch(
  city: CityState,
  buildingId: string,
  techId: WarTechId,
): { success: boolean; error?: string } {
  if (!isWarfareEnabled(city)) return { success: false, error: 'Warfare not enabled in this era' };
  const building = city.buildings.find(b => b.id === buildingId && b.type === BuildingType.MIL_BLACKSMITH);
  if (!building) return { success: false, error: 'Blacksmith not found' };
  if (isUnderConstruction(building, city.clock?.gameTimeMs ?? 0)) {
    return { success: false, error: 'Blacksmith is under construction' };
  }

  const w = ensureWarfareState(city);
  if (w.researchedTechs.includes(techId)) return { success: false, error: 'Already researched' };
  if (w.researchingTech) return { success: false, error: 'Another upgrade is already being forged' };

  const tech = WAR_TECH_DEFS[techId];
  if (tech.requiresTech && !w.researchedTechs.includes(tech.requiresTech)) {
    return { success: false, error: `Requires ${WAR_TECH_DEFS[tech.requiresTech].label} first` };
  }

  const afford = canAffordWarCost(city, tech.cost);
  if (!afford.ok) return { success: false, error: afford.reason };

  spendWarCost(city, tech.cost);
  w.researchingTech = {
    techId,
    buildingId,
    progress: 0,
    durationTicks: tech.researchTicks,
  };
  return { success: true };
}

/** Toggle a wall gate's locked state. */
export function toggleWallGateLock(city: CityState, buildingId: string): { success: boolean; locked?: boolean; error?: string } {
  const w = ensureWarfareState(city);
  syncFortifications(city);
  const fort = w.fortifications[buildingId];
  if (!fort) return { success: false, error: 'Not a fortification' };
  fort.gateLocked = !fort.gateLocked;
  return { success: true, locked: fort.gateLocked };
}

/** Repair a damaged wall or watchtower using Stone and treasury. */
export function repairFortification(city: CityState, buildingId: string): { success: boolean; error?: string } {
  const w = ensureWarfareState(city);
  syncFortifications(city);
  const fort = w.fortifications[buildingId];
  if (!fort) return { success: false, error: 'Not a fortification' };
  if (fort.hp >= fort.maxHp) return { success: false, error: 'Already at full strength' };

  const cost: WarResourceCost = {
    money: WALL_REPAIR_MONEY_COST,
    food: 0,
    iron: 0,
    stone: WALL_REPAIR_STONE_COST,
    manpower: 0,
  };
  const afford = canAffordWarCost(city, cost);
  if (!afford.ok) return { success: false, error: afford.reason };
  spendWarCost(city, cost);
  fort.hp = fort.maxHp;
  return { success: true };
}

export function setRallyPoint(city: CityState, buildingId: string, x: number, z: number): void {
  const w = ensureWarfareState(city);
  w.rallyPoints[buildingId] = { x, z };
}

export function issueUnitsOrder(city: CityState, unitIds: readonly string[], order: UnitOrder): number {
  const w = ensureWarfareState(city);
  const idSet = new Set(unitIds);
  let count = 0;

  // Spread formation offset if moving multiple units to a point
  const targets = w.units.filter(u => u.faction === 'player' && idSet.has(u.id));
  const cols = Math.max(1, Math.ceil(Math.sqrt(targets.length)));

  targets.forEach((u, idx) => {
    // Ungarrison if moving away
    if (u.garrisonedBuildingId && order.kind !== 'garrison') {
      const fort = w.fortifications[u.garrisonedBuildingId];
      if (fort?.garrisonUnitIds) {
        fort.garrisonUnitIds = fort.garrisonUnitIds.filter(id => id !== u.id);
      }
      u.garrisonedBuildingId = undefined;
    }

    if ((order.kind === 'move' || order.kind === 'attack_move') && targets.length > 1) {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const spacing = 0.55;
      const ox = (col - (cols - 1) * 0.5) * spacing;
      const oz = (row - Math.floor((targets.length - 1) / cols) * 0.5) * spacing;
      u.order = { kind: order.kind, x: order.x + ox, z: order.z + oz };
    } else {
      u.order = { ...order };
    }
    count++;
  });
  return count;
}

/** Spawn an enemy camp on the outskirts of the city. */
export function spawnEnemyCamp(
  city: CityState,
  opts?: { name?: string; x?: number; z?: number; level?: 1 | 2 | 3 },
): EnemyCamp {
  const w = ensureWarfareState(city);
  const gridH = city.grid.length || 64;
  const gridW = city.grid[0]?.length || 64;

  // Pick a land cell near the map edge away from the city center
  let bestX = Math.max(4, Math.min(gridW - 5, opts?.x ?? gridW - 7));
  let bestZ = Math.max(4, Math.min(gridH - 5, opts?.z ?? 7));

  if (opts?.x === undefined || opts?.z === undefined) {
    const candidates: Array<[number, number]> = [
      [gridW - 7, 7],
      [7, gridH - 7],
      [gridW - 7, gridH - 7],
      [7, 7],
      [Math.floor(gridW / 2), 6],
      [Math.floor(gridW / 2), gridH - 7],
    ];
    for (const [cx, cz] of candidates) {
      const cell = city.grid[cz]?.[cx];
      if (cell && cell.terrain !== 'water' && !cell.buildingId) {
        bestX = cx + 0.5;
        bestZ = cz + 0.5;
        break;
      }
    }
  }

  const level = opts?.level ?? 1;
  const maxHp = 450 + level * 200;
  const camp: EnemyCamp = {
    id: nextWarId('camp'),
    name: opts?.name ?? (city.eraRules?.warfare?.enemyFactionName ?? 'Raider Outpost'),
    x: bestX,
    z: bestZ,
    hp: maxHp,
    maxHp,
    level,
    spawnCooldownTicks: 75,
    active: true,
  };
  w.enemyCamps.push(camp);

  // Garrison the camp with initial defenders
  const guardCount = 2 + level;
  for (let i = 0; i < guardCount; i++) {
    const angle = (i / guardCount) * Math.PI * 2;
    const type: UnitType = i % 3 === 0 ? 'bowman' : i % 3 === 1 ? 'footman' : 'militia';
    const unit = createArmyUnit(type, 'enemy', camp.x + Math.cos(angle) * 1.4, camp.z + Math.sin(angle) * 1.4);
    unit.order = { kind: 'hold' };
    w.units.push(unit);
  }
  return camp;
}

/** Spawn a raiding wave marching toward the city's fields, mines, or center. */
export function spawnRaidWave(
  city: CityState,
  opts?: {
    title?: string;
    strength?: number;
    fromCampId?: string;
    composition?: UnitType[];
  },
): ActiveRaid {
  const w = ensureWarfareState(city);
  const strength = Math.max(2, Math.min(14, opts?.strength ?? 4));
  const camp = opts?.fromCampId
    ? w.enemyCamps.find(c => c.id === opts.fromCampId && c.active)
    : w.enemyCamps.find(c => c.active);

  const gridH = city.grid.length || 64;
  const gridW = city.grid[0]?.length || 64;
  const originX = camp ? camp.x : Math.max(4, gridW - 6);
  const originZ = camp ? camp.z : 6;

  // Target outer mines/fields first, otherwise city center
  const targetB =
    city.buildings.find(b => b.type === BuildingType.MIL_MINE || b.type === BuildingType.ZONE_AGRICULTURE) ??
    city.buildings.find(b => b.type === BuildingType.MIL_BARRACKS || b.type === BuildingType.GOV_CITY_HALL) ??
    city.buildings[0];
  const tx = targetB ? getBuildingCenter(targetB).x : gridW * 0.5;
  const tz = targetB ? getBuildingCenter(targetB).z : gridH * 0.5;

  const defaultPool: UnitType[] = ['militia', 'bowman', 'footman', 'scout_rider'];
  const pool = opts?.composition?.length ? opts.composition : defaultPool;

  for (let i = 0; i < strength; i++) {
    const type = pool[i % pool.length];
    const spreadX = ((i % 3) - 1) * 0.8;
    const spreadZ = Math.floor(i / 3) * 0.8;
    const unit = createArmyUnit(type, 'enemy', originX + spreadX, originZ + spreadZ);
    unit.order = { kind: 'attack_move', x: tx, z: tz };
    w.units.push(unit);
  }

  const raid: ActiveRaid = {
    id: nextWarId('raid'),
    title: opts?.title ?? 'Raiding Party',
    totalSpawned: strength,
    defeated: 0,
    active: true,
    startedAtTick: city.tick,
  };
  w.activeRaids.push(raid);
  return raid;
}

/**
 * Declare a full War with explicit Victory (destroy all enemy camps & forces)
 * and Defeat (enemy destroys the city's Keep / Stronghold) conditions.
 */
export function declareWar(
  city: CityState,
  opts?: { title?: string; campCount?: number; difficulty?: 1 | 2 | 3 },
): ActiveWar {
  const w = ensureWarfareState(city);
  const gridH = city.grid.length || 64;
  const gridW = city.grid[0]?.length || 64;
  const difficulty = opts?.difficulty ?? 1;
  const campCount = Math.max(1, Math.min(3, opts?.campCount ?? (difficulty >= 2 ? 2 : 1)));
  const factionName = city.eraRules?.warfare?.enemyFactionName ?? "Iron Baron's Raiders";

  // Pick city stronghold: City Hall -> Barracks -> Granary -> first building -> map center
  const stronghold =
    city.buildings.find(b => b.type === BuildingType.GOV_CITY_HALL) ??
    city.buildings.find(b => b.type === BuildingType.MIL_BARRACKS) ??
    city.buildings.find(b => b.type === BuildingType.MIL_GRANARY) ??
    city.buildings[0];
  const sc = stronghold ? getBuildingCenter(stronghold) : { x: gridW * 0.5, z: gridH * 0.5 };
  const strongholdMaxHp = 1800 + (w.researchedTechs.includes('fortified_masonry') ? 600 : 0);

  // Spawn target enemy camps around the perimeter
  const corners: Array<[number, number]> = [
    [gridW - 7, 7],
    [7, gridH - 7],
    [gridW - 7, gridH - 7],
  ];
  const targetCampIds: string[] = [];
  for (let i = 0; i < campCount; i++) {
    const [cx, cz] = corners[i % corners.length];
    const camp = spawnEnemyCamp(city, {
      name: campCount > 1 ? `${factionName} Camp ${i + 1}` : `${factionName} Stronghold`,
      x: cx,
      z: cz,
      level: difficulty,
    });
    targetCampIds.push(camp.id);
  }

  // Launch opening vanguard raid (a Battering Ram on difficulty >= 2, and a Field Ballista behind it on 3)
  const openingComp: UnitType[] = difficulty >= 2
    ? ['militia', 'bowman', 'footman', 'battering_ram', 'scout_rider', ...(difficulty >= 3 ? ['ballista' as const] : [])]
    : ['militia', 'bowman', 'footman', 'militia'];
  spawnRaidWave(city, {
    title: `${factionName} Vanguard`,
    strength: 3 + difficulty * 2,
    fromCampId: targetCampIds[0],
    composition: openingComp,
  });

  const war: ActiveWar = {
    id: nextWarId('war'),
    title: opts?.title ?? `War Against ${factionName}`,
    enemyFactionName: factionName,
    status: 'active',
    startedAtTick: city.tick,
    strongholdBuildingId: stronghold?.id,
    strongholdX: sc.x,
    strongholdZ: sc.z,
    strongholdHp: strongholdMaxHp,
    strongholdMaxHp,
    targetCampIds,
    startEnemiesDefeated: w.stats.enemiesDefeated,
    startCasualties: w.stats.casualties,
    startCampsDestroyed: w.stats.campsDestroyed,
  };
  w.activeWar = war;
  return war;
}

/**
 * Generate the AI-controlled Rival City on a neighboring tile (configurable distance,
 * defaults to 1 tile east). Includes a Main Keep, Barracks, Archery Range, Mine,
 * Watchtowers, Curtain Walls, Houses, and an initial red garrison guarding the city.
 */
export function ensureRivalCity(
  city: CityState,
  opts?: { distanceTiles?: number; name?: string; triggerArmySize?: number; prepTicks?: number },
): RivalCityState {
  const w = ensureWarfareState(city);
  if (w.rivalCity) return w.rivalCity;

  const gridW = city.grid[0]?.length || 64;
  const gridH = city.grid.length || 64;
  const gapTiles = Math.max(0, Math.round(opts?.distanceTiles ?? city.eraRules?.warfare?.rivalDistanceTiles ?? 1));
  const tileDx = gapTiles + 1;
  const tileDz = 0;
  // Place the rival city near the western-center of its tile so it is clearly visible across the blank gap tile
  const cx = tileDx * gridW + Math.round(gridW * 0.34);
  const cz = tileDz * gridH + Math.round(gridH * 0.48);

  const factionName = city.eraRules?.warfare?.enemyFactionName ?? "Iron Baron's Raiders";
  const name = opts?.name ?? city.eraRules?.warfare?.rivalCityName ?? `${factionName.replace(/'s Raiders$/i, '')} Hold`;

  const fac = (
    suffix: string,
    kind: RivalFacility['kind'],
    label: string,
    ox: number,
    oz: number,
    wCells: number,
    dCells: number,
    maxHp: number,
  ): RivalFacility => ({
    id: `rfac_${suffix}`,
    kind,
    label,
    x: cx + ox,
    z: cz + oz,
    w: wCells,
    d: dCells,
    hp: maxHp,
    maxHp,
    destroyed: false,
    ...(kind === 'watchtower' ? { attackCooldown: 0 } : {}),
  });

  const facilities: RivalFacility[] = [
    fac('keep', 'keep', `${name} Keep`, 0, 0, 3, 3, 720),
    fac('barracks', 'barracks', 'Rival Barracks', -5, -3, 3, 2, 340),
    fac('archery', 'archery_range', 'Rival Archery Range', -5, 3, 3, 2, 300),
    fac('mine', 'mine', 'Rival Iron Mine', 5, -3, 2, 2, 240),
    fac('house_1', 'house', 'Rival Quarters', 5, 3, 2, 2, 160),
    fac('house_2', 'house', 'Rival Granary', 1, 6, 2, 2, 160),
    fac('tower_n', 'watchtower', 'North Watchtower', -9, -3, 1, 1, 240),
    fac('tower_s', 'watchtower', 'South Watchtower', -9, 3, 1, 1, 240),
    fac('wall_1', 'wall', 'Rival Wall', -9, -5, 1, 1, 180),
    fac('wall_2', 'wall', 'Rival Wall', -9, -4, 1, 1, 180),
    fac('wall_3', 'wall', 'Rival Wall', -9, 4, 1, 1, 180),
    fac('wall_4', 'wall', 'Rival Wall', -9, 5, 1, 1, 180),
  ];

  const rivalCity: RivalCityState = {
    id: nextWarId('rival'),
    name,
    factionName,
    tileDx,
    tileDz,
    centerX: cx + 1.5,
    centerZ: cz + 1.5,
    status: 'active',
    alerted: false,
    triggerArmySize: Math.max(1, Math.round(opts?.triggerArmySize ?? city.eraRules?.warfare?.rivalTriggerArmySize ?? 4)),
    facilities,
    nextAttackTicks: Math.max(10, Math.round(opts?.prepTicks ?? city.eraRules?.warfare?.rivalPrepTicks ?? 90)),
    wavesSent: 0,
  };
  w.rivalCity = rivalCity;

  // Spawn visible garrison guards patrolling/holding the rival city's western gate & keep
  const guards: Array<{ type: UnitType; ox: number; oz: number }> = [
    { type: 'militia', ox: -10.2, oz: -1.2 },
    { type: 'militia', ox: -10.2, oz: 1.2 },
    { type: 'bowman', ox: -7.5, oz: -2.2 },
    { type: 'bowman', ox: -7.5, oz: 2.2 },
    { type: 'footman', ox: -2.5, oz: 0 },
  ];
  for (const g of guards) {
    const unit = createArmyUnit(g.type, 'enemy', cx + g.ox, cz + g.oz);
    unit.order = { kind: 'hold' };
    w.units.push(unit);
  }

  return rivalCity;
}

/**
 * Launch an attacking army from the AI Rival City across the border toward the player's city.
 * Wave strength depends on which rival production facilities (Barracks, Archery Range) are still standing.
 */
export function launchRivalAttackWave(city: CityState): ActiveRaid | null {
  const w = ensureWarfareState(city);
  const rival = w.rivalCity;
  if (!rival || rival.status !== 'active') return null;

  const hasBarracks = rival.facilities.some(f => f.kind === 'barracks' && !f.destroyed);
  const hasArchery = rival.facilities.some(f => f.kind === 'archery_range' && !f.destroyed);
  const keep = rival.facilities.find(f => f.kind === 'keep' && !f.destroyed);
  if (!keep) return null;
  rival.alerted = true;

  const spawnFac = rival.facilities.find(f => f.kind === 'barracks' && !f.destroyed) ?? keep;
  const originX = spawnFac.x - 1.5;
  const originZ = spawnFac.z + spawnFac.d * 0.5;

  // Target the player's main building (City Hall / Barracks / first building)
  const gridW = city.grid[0]?.length || 64;
  const gridH = city.grid.length || 64;
  const stronghold =
    city.buildings.find(b => b.type === BuildingType.GOV_CITY_HALL) ??
    city.buildings.find(b => b.type === BuildingType.MIL_BARRACKS) ??
    city.buildings.find(b => b.type === BuildingType.MIL_GRANARY) ??
    city.buildings[0];
  const sc = stronghold ? getBuildingCenter(stronghold) : { x: gridW * 0.5, z: gridH * 0.5 };

  // Ensure activeWar tracks the player's main building HP so attackers can besiege it
  if (!w.activeWar || w.activeWar.status !== 'active') {
    const strongholdMaxHp = 1800 + (w.researchedTechs.includes('fortified_masonry') ? 600 : 0);
    w.activeWar = {
      id: nextWarId('war'),
      title: `War with ${rival.name}`,
      enemyFactionName: rival.factionName,
      status: 'active',
      startedAtTick: city.tick,
      strongholdBuildingId: stronghold?.id,
      strongholdX: sc.x,
      strongholdZ: sc.z,
      strongholdHp: strongholdMaxHp,
      strongholdMaxHp,
      targetCampIds: [],
      startEnemiesDefeated: w.stats.enemiesDefeated,
      startCasualties: w.stats.casualties,
      startCampsDestroyed: w.stats.campsDestroyed,
    };
  }

  rival.wavesSent++;
  const comp: UnitType[] = [];
  if (hasBarracks) {
    comp.push('militia');
    if (rival.wavesSent >= 2) comp.push('footman');
    if (rival.wavesSent >= 3) comp.push('scout_rider');
    if (rival.wavesSent >= 4) comp.push('battering_ram');
  }
  if (hasArchery) {
    comp.push('bowman');
    if (rival.wavesSent >= 3) comp.push('bowman');
    // Bolts come from the Archery Range: razing it ends the ballistas along with the bowmen.
    if (rival.wavesSent >= 5) comp.push('ballista');
  }
  if (comp.length === 0) {
    comp.push('militia', 'militia');
  }

  // Spread attackers in a clean marching formation heading west toward the player's city
  comp.forEach((ut, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const unit = createArmyUnit(ut, 'enemy', originX - col * 0.9, originZ + (row - 0.5) * 0.9);
    unit.order = { kind: 'attack_move', x: sc.x, z: sc.z };
    w.units.push(unit);
  });

  const raid: ActiveRaid = {
    id: nextWarId('raid'),
    title: `${rival.name} Warband #${rival.wavesSent}`,
    totalSpawned: comp.length,
    defeated: 0,
    active: true,
    startedAtTick: city.tick,
  };
  w.activeRaids.push(raid);
  rival.nextAttackTicks = Math.max(85, 130 - rival.wavesSent * 6);
  return raid;
}

/** Check Victory / Defeat conditions for an active war. */
export function evaluateWarOutcome(city: CityState): ActiveWar | null {
  const w = city.warfare;
  if (!w?.activeWar || w.activeWar.status !== 'active') return null;
  const war = w.activeWar;

  // Defeat: city Keep / Stronghold fell
  if (war.strongholdHp <= 0) {
    war.strongholdHp = 0;
    war.status = 'defeat';
    war.endedAtTick = city.tick;
    w.stats.warsLost = (w.stats.warsLost ?? 0) + 1;
    return war;
  }

  // Victory: all target enemy camps destroyed AND no enemy units left
  // (or Rival City Keep conquered!)
  const rivalConquered = w.rivalCity?.status === 'conquered';
  const campsRemaining = war.targetCampIds.some(cid => w.enemyCamps.some(c => c.id === cid && c.active));
  const enemiesRemaining = w.units.some(u => u.faction === 'enemy' && u.hp > 0);
  const campVictory = war.targetCampIds.length > 0 && !campsRemaining && !enemiesRemaining;
  if (rivalConquered || campVictory) {
    war.status = 'victory';
    war.endedAtTick = city.tick;
    const spoils = {
      money: 250_000 + war.targetCampIds.length * 125_000,
      iron: 60 + war.targetCampIds.length * 30,
      stone: 80 + war.targetCampIds.length * 40,
    };
    war.victorySpoils = spoils;
    if (Number.isFinite(city.resources.money)) {
      city.resources.money += spoils.money;
    }
    w.resources.iron = Math.min(w.resources.ironCap, w.resources.iron + spoils.iron);
    w.resources.stone = Math.min(w.resources.stoneCap, w.resources.stone + spoils.stone);
    w.stats.warsWon = (w.stats.warsWon ?? 0) + 1;
    return war;
  }

  return null;
}

/** Resolve the aftermath of a completed war (continue in peace, pay tribute on defeat, or retry). */
export function resolveWarAftermath(
  city: CityState,
  action: 'continue' | 'pay_tribute' | 'retry',
): { success: boolean; message: string } {
  const w = ensureWarfareState(city);
  const prevWar = w.activeWar;
  if (!prevWar) return { success: false, message: 'No active war' };

  if (action === 'continue') {
    w.activeWar = undefined;
    return { success: true, message: 'Peace restored across the shire!' };
  }

  if (action === 'pay_tribute') {
    const tributeMoney = Number.isFinite(city.resources.money)
      ? Math.min(250_000, Math.round(city.resources.money * 0.2))
      : 0;
    if (Number.isFinite(city.resources.money)) {
      city.resources.money = Math.max(0, city.resources.money - tributeMoney);
    }
    w.resources.food = Math.round(w.resources.food * 0.6);
    w.resources.iron = Math.round(w.resources.iron * 0.6);
    // Clear hostile forces & camps so the city can rebuild in peace
    w.units = w.units.filter(u => u.faction === 'player');
    for (const c of w.enemyCamps) c.active = false;
    for (const r of w.activeRaids) r.active = false;
    w.activeWar = undefined;
    return { success: true, message: 'Tribute paid — enemy forces withdraw and peace is restored.' };
  }

  // Retry: clear old enemies/camps and declare a fresh war
  w.units = w.units.filter(u => u.faction === 'player');
  w.enemyCamps = [];
  w.activeRaids = [];
  declareWar(city, {
    title: prevWar.title,
    campCount: prevWar.targetCampIds.length,
    difficulty: prevWar.targetCampIds.length >= 2 ? 2 : 1,
  });
  return { success: true, message: 'The war horns sound anew — rally your defenders!' };
}

export interface StarterBasePlacement {
  type: BuildingType;
  position: { x: number; z: number };
  density?: ZoneDensity;
}

/**
 * Generates a compact, terrain-safe fortified medieval starter base (Keep, Barracks,
 * Granary, Mine, Fields, Cottages, Dirt Roads, Stone Walls & Watchtower) for war campaigns.
 */
export function planWarStarterBase(city: CityState): StarterBasePlacement[] {
  const gridH = city.grid.length || 64;
  const gridW = city.grid[0]?.length || 64;
  const cx = Math.floor(gridW / 2);
  const cz = Math.floor(gridH / 2);

  // Find a dry, unoccupied 14x14 patch closest to city center
  const isAreaClear = (ox: number, oz: number, w: number, d: number): boolean => {
    if (ox < 2 || oz < 2 || ox + w >= gridW - 2 || oz + d >= gridH - 2) return false;
    for (let z = oz; z < oz + d; z++) {
      for (let x = ox; x < ox + w; x++) {
        const cell = city.grid[z]?.[x];
        if (!cell || cell.terrain === 'water' || cell.terrain === 'steep' || cell.buildingId) return false;
      }
    }
    return true;
  };

  let originX = cx - 6;
  let originZ = cz - 6;
  outer: for (let r = 0; r <= 18; r += 2) {
    for (let dz = -r; dz <= r; dz += 2) {
      for (let dx = -r; dx <= r; dx += 2) {
        if (isAreaClear(cx + dx - 6, cz + dz - 6, 13, 13)) {
          originX = cx + dx - 6;
          originZ = cz + dz - 6;
          break outer;
        }
      }
    }
  }

  const plan: StarterBasePlacement[] = [];
  const used = new Set<string>();
  const tryAdd = (type: BuildingType, rx: number, rz: number, density?: ZoneDensity) => {
    const def = BUILDING_DEFS[type];
    const w = def?.size.w ?? 1;
    const d = def?.size.d ?? 1;
    const x = originX + rx;
    const z = originZ + rz;
    if (!isAreaClear(x, z, w, d)) return;
    for (let dz = 0; dz < d; dz++) {
      for (let dx = 0; dx < w; dx++) {
        if (used.has(`${x + dx},${z + dz}`)) return;
      }
    }
    for (let dz = 0; dz < d; dz++) {
      for (let dx = 0; dx < w; dx++) used.add(`${x + dx},${z + dz}`);
    }
    plan.push({ type, position: { x, z }, ...(density ? { density } : {}) });
  };

  // 1. Central crossroad (dirt/cobblestone)
  for (let i = 1; i <= 11; i++) {
    tryAdd(BuildingType.ROAD_DIRT, i, 6);
    tryAdd(BuildingType.ROAD_DIRT, 6, i);
  }

  // 2. Core Military & Economic Structures (affordable on campaign start, all bordering x=6 or z=6)
  tryAdd(BuildingType.MIL_BARRACKS, 7, 4);      // Barracks (3x2, borders x=6 & z=6)
  tryAdd(BuildingType.MIL_GRANARY, 4, 7);       // Granary (2x2, borders x=6 & z=6)
  tryAdd(BuildingType.MIL_MINE, 7, 7);          // Iron & Stone Mine (2x2, borders x=6 & z=6)
  tryAdd(BuildingType.MIL_ARCHERY_RANGE, 3, 4); // Archery Range (3x2, borders x=6 & z=6)

  // 3. Starter Farms & Cottages (food + manpower, all bordering z=6 road)
  tryAdd(BuildingType.ZONE_AGRICULTURE, 2, 7);
  tryAdd(BuildingType.ZONE_AGRICULTURE, 3, 7);
  tryAdd(BuildingType.ZONE_RESIDENTIAL, 9, 7, ZoneDensity.LOW);
  tryAdd(BuildingType.ZONE_RESIDENTIAL, 10, 7, ZoneDensity.LOW);
  tryAdd(BuildingType.ZONE_RESIDENTIAL, 10, 5, ZoneDensity.LOW);

  // 4. Northern defensive curtain wall & Watchtower (leaving gate gap at x=6)
  for (let wx = 1; wx <= 11; wx++) {
    if (wx === 6) continue;
    if (wx === 7) tryAdd(BuildingType.MIL_WATCHTOWER, wx, 1);
    else tryAdd(BuildingType.CITY_WALL, wx, 1);
  }

  return plan;
}

/** Spawns a small starting garrison (2 Militia + 1 Supply Cart) near the starter Barracks/Keep. */
export function spawnStarterGarrison(city: CityState): ArmyUnit[] {
  const w = ensureWarfareState(city);
  if (w.units.some(u => u.faction === 'player')) return [];
  const barracks = city.buildings.find(b => b.type === BuildingType.MIL_BARRACKS) ?? city.buildings[0];
  const center = barracks ? getBuildingCenter(barracks) : { x: (city.grid[0]?.length || 64) / 2, z: (city.grid.length || 64) / 2 };

  const spawned = [
    createArmyUnit('militia', 'player', center.x - 0.6, center.z + 1.4, w.researchedTechs, barracks?.id),
    createArmyUnit('militia', 'player', center.x + 0.6, center.z + 1.4, w.researchedTechs, barracks?.id),
    createArmyUnit('harvester', 'player', center.x, center.z + 2.2, w.researchedTechs, barracks?.id),
  ];
  w.units.push(...spawned);
  return spawned;
}

/**
 * Simulation tick update (runs every world tick, ~2s at 1× speed):
 * - Updates Food, Iron, Stone rates & stockpiles
 * - Updates Manpower from city population
 * - Advances training queues & Blacksmith research
 * - Steps AI camp raid cooldowns
 */
export function simulateWarfareTick(city: CityState): {
  completedUnits: ArmyUnit[];
  completedTech?: WarTechId;
  raidSpawned?: ActiveRaid;
  rivalAlerted?: boolean;
} {
  if (!isWarfareEnabled(city)) return { completedUnits: [] };
  const w = ensureWarfareState(city);
  syncFortifications(city);

  const now = city.clock?.gameTimeMs ?? 0;
  const operating = city.buildings.filter(b => !isUnderConstruction(b, now));
  const fieldCount = operating.filter(b => b.type === BuildingType.ZONE_AGRICULTURE).length;
  const mineCount = operating.filter(b => b.type === BuildingType.MIL_MINE).length;
  const granaryCount = operating.filter(b => b.type === BuildingType.MIL_GRANARY).length;
  const barracksCount = operating.filter(
    b => b.type === BuildingType.MIL_BARRACKS || b.type === BuildingType.MIL_STABLES || b.type === BuildingType.MIL_ARCHERY_RANGE,
  ).length;
  const harvesterCount = w.units.filter(u => u.faction === 'player' && u.role === 'harvester').length;
  const harvesterBonus = 1 + Math.min(1.0, harvesterCount * 0.25);

  // Storage caps
  w.resources.foodCap = 300 + granaryCount * 400;
  w.resources.ironCap = 200 + granaryCount * 250 + mineCount * 100;
  w.resources.stoneCap = 300 + granaryCount * 300 + mineCount * 150;

  // Production & food upkeep
  const playerUnits = w.units.filter(u => u.faction === 'player');
  const foodUpkeep = playerUnits.reduce((acc, u) => acc + UNIT_DEFS[u.type].foodUpkeepPerTick, 0);
  const rawFoodGain = (2.5 + fieldCount * 3.5 + granaryCount * 1.5) * harvesterBonus;
  const netFood = rawFoodGain - foodUpkeep;
  const ironGain = (0.8 + mineCount * 4.5) * harvesterBonus;
  const stoneGain = (1.2 + mineCount * 6.0) * harvesterBonus;

  w.resources.foodRate = Number(netFood.toFixed(1));
  w.resources.ironRate = Number(ironGain.toFixed(1));
  w.resources.stoneRate = Number(stoneGain.toFixed(1));

  w.resources.food = Math.max(0, Math.min(w.resources.foodCap, w.resources.food + netFood));
  w.resources.iron = Math.max(0, Math.min(w.resources.ironCap, w.resources.iron + ironGain));
  w.resources.stone = Math.max(0, Math.min(w.resources.stoneCap, w.resources.stone + stoneGain));

  // Manpower linked to city population (human resources!)
  const pop = city.resources.populationSummary;
  const workingAdults = pop
    ? pop.youngAdults + pop.adults
    : Math.round(city.resources.population * 0.55);
  const manpowerCap = Math.max(20, Math.floor(workingAdults * 0.35) + barracksCount * 12);
  w.resources.manpowerCap = manpowerCap;
  const currentEnlisted = playerUnits.reduce((acc, u) => acc + UNIT_DEFS[u.type].cost.manpower, 0)
    + w.trainingQueue.reduce((acc, q) => acc + UNIT_DEFS[q.unitType].cost.manpower, 0);
  w.resources.manpowerEnlisted = currentEnlisted;
  w.resources.manpowerAvailable = Math.max(0, manpowerCap - currentEnlisted);

  // Advance training queues (one active item per building at a time, C&C style)
  const completedUnits: ArmyUnit[] = [];
  const activeBuildings = new Set<string>();
  const remainingQueue: typeof w.trainingQueue = [];

  for (const item of w.trainingQueue) {
    const b = city.buildings.find(x => x.id === item.buildingId);
    if (!b) continue; // Building demolished
    if (!activeBuildings.has(item.buildingId)) {
      activeBuildings.add(item.buildingId);
      item.progress += 1 / Math.max(1, item.durationTicks);
      if (item.progress >= 0.9999) {
        const center = getBuildingCenter(b);
        const def = BUILDING_DEFS[b.type];
        // Spread trained soldiers in a neat muster formation in front of the barracks
        // (or around the rally flag) so they stand visibly side-by-side instead of stacking.
        const rally = w.rallyPoints[b.id];
        const baseX = center.x;
        const baseZ = b.position.z + (def?.size.d ?? 2) + 0.6;
        const nearbyFromBuilding = w.units.filter(
          u => u.faction === 'player' && u.sourceBuildingId === b.id,
        ).length;
        const col = (nearbyFromBuilding % 4) - 1.5;
        const row = Math.floor(nearbyFromBuilding / 4);
        const spawnX = baseX + col * 0.75;
        const spawnZ = baseZ + row * 0.75;
        const unit = createArmyUnit(item.unitType, 'player', spawnX, spawnZ, w.researchedTechs, b.id);
        if (rally) {
          unit.order = {
            kind: 'attack_move',
            x: rally.x + col * 0.8,
            z: rally.z + row * 0.8,
          };
        }
        w.units.push(unit);
        w.stats.unitsTrained++;
        completedUnits.push(unit);
        continue;
      }
    }
    remainingQueue.push(item);
  }
  w.trainingQueue = remainingQueue;

  // Advance Blacksmith research
  let completedTech: WarTechId | undefined;
  if (w.researchingTech) {
    const smith = city.buildings.find(b => b.id === w.researchingTech!.buildingId);
    if (!smith) {
      w.researchingTech = undefined;
    } else {
      w.researchingTech.progress += 1 / Math.max(1, w.researchingTech.durationTicks);
      if (w.researchingTech.progress >= 0.9999) {
        completedTech = w.researchingTech.techId;
        w.researchedTechs.push(completedTech);
        w.researchingTech = undefined;
        // Apply upgrades immediately to existing player units & walls
        for (const u of w.units) {
          if (u.faction !== 'player') continue;
          const nextStats = computeUnitEffectiveStats(u.type, w.researchedTechs, u.veterancy);
          const hpBonus = Math.max(0, nextStats.maxHp - u.maxHp);
          u.maxHp = nextStats.maxHp;
          u.hp = Math.min(u.maxHp, u.hp + hpBonus);
          u.attack = nextStats.attack;
          u.defense = nextStats.defense;
          u.range = nextStats.range;
          u.speed = nextStats.speed;
        }
        syncFortifications(city);
      }
    }
  }

  // Auto-generate AI Rival City if campaign configures rivalDistanceTiles
  if (!w.rivalCity && city.eraRules?.warfare?.rivalDistanceTiles) {
    ensureRivalCity(city);
  }

  // Step active AI Rival City: stays peaceful until enemy scouts spot the player's small army (or a border crossing)
  let raidSpawned: ActiveRaid | undefined;
  let rivalAlerted = false;
  if (w.rivalCity && w.rivalCity.status === 'active') {
    if (!w.rivalCity.alerted) {
      const gridW = city.grid[0]?.length || 64;
      const combatUnits = playerUnits.filter(u => u.role !== 'harvester');
      const crossedBorder = combatUnits.some(u => u.x >= gridW + 8);
      if (combatUnits.length >= w.rivalCity.triggerArmySize || crossedBorder) {
        w.rivalCity.alerted = true;
        rivalAlerted = true;
      }
    } else {
      w.rivalCity.nextAttackTicks--;
      if (w.rivalCity.nextAttackTicks <= 0) {
        const currentEnemies = w.units.filter(u => u.faction === 'enemy').length;
        if (currentEnemies < 12) {
          raidSpawned = launchRivalAttackWave(city) ?? undefined;
        } else {
          w.rivalCity.nextAttackTicks = 45;
        }
      }
    }
  }

  // Step active enemy camps
  for (const camp of w.enemyCamps) {
    if (!camp.active) continue;
    camp.spawnCooldownTicks--;
    if (camp.spawnCooldownTicks <= 0) {
      const currentEnemies = w.units.filter(u => u.faction === 'enemy').length;
      if (currentEnemies < 10) {
        raidSpawned = spawnRaidWave(city, {
          title: `${camp.name} Raid`,
          strength: 2 + camp.level,
          fromCampId: camp.id,
        });
      }
      camp.spawnCooldownTicks = Math.max(65, 100 - camp.level * 8);
    }
  }

  // Mark active raids complete if no enemy units remain
  const enemiesAlive = w.units.some(u => u.faction === 'enemy');
  if (!enemiesAlive) {
    for (const r of w.activeRaids) {
      if (r.active) {
        r.active = false;
        r.defeated = r.totalSpawned;
        w.stats.raidsRepelled++;
      }
    }
  }

  evaluateWarOutcome(city);
  return { completedUnits, completedTech, raidSpawned, ...(rivalAlerted ? { rivalAlerted: true } : {}) };
}

/** Units whose attacks fly: archers' arrows and the ballista's bolts. */
const shootsArrows = (u: ArmyUnit): boolean => u.role === 'archer' || u.type === 'ballista';

export interface RealTimeCombatEvent {
  kind: 'arrow' | 'hit' | 'unit_died' | 'camp_destroyed' | 'wall_breached';
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  faction: UnitFaction;
}

/**
 * Real-time per-frame unit movement, harvester loop, wall garrisoning, and combat resolution.
 * Designed to run smoothly at 30–60fps on the client (and callable in tests with fixed dt).
 */
export function stepWarfareRealTime(
  city: CityState,
  dt: number,
  playerExplorePos?: { x: number; z: number } | null,
): RealTimeCombatEvent[] {
  if (!isWarfareEnabled(city) || !city.warfare) return [];
  const w = city.warfare;
  const clampedDt = Math.min(0.25, Math.max(0, dt));
  if (clampedDt <= 0) return [];

  const events: RealTimeCombatEvent[] = [];
  const unitsById = new Map(w.units.map(u => [u.id, u]));
  const deadUnitIds = new Set<string>();

  // Helper: check if cell is blocked by a locked gate or intact wall for enemies
  const findBlockingWall = (x: number, z: number, faction: UnitFaction): PlacedBuilding | null => {
    if (faction === 'player') return null;
    const gx = Math.floor(x);
    const gz = Math.floor(z);
    for (const b of city.buildings) {
      if (!isFortificationBuilding(b.type)) continue;
      if (b.position.x !== gx || b.position.z !== gz) continue;
      const fort = w.fortifications[b.id];
      if (!fort || fort.hp <= 0) continue;
      return b;
    }
    return null;
  };

  const moveToward = (u: ArmyUnit, tx: number, tz: number): boolean => {
    const dx = tx - u.x;
    const dz = tz - u.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.15) return true;
    u.heading = Math.atan2(dx, dz);
    const maxSpeed = UNIT_DEFS[u.type].speed * (1 + u.veterancy * 0.05);
    const effSpeed = Math.min(u.speed, maxSpeed);
    const step = Math.min(dist, effSpeed * clampedDt);
    const nx = u.x + (dx / dist) * step;
    const nz = u.z + (dz / dist) * step;

    const wall = findBlockingWall(nx, nz, u.faction);
    if (wall) {
      // Enemy hits the wall instead of walking through it!
      u.order = { kind: 'attack_building', buildingId: wall.id };
      return false;
    }

    // Clamp to home tile + rival city tile span so armies can march across blank tiles
    const gridH = city.grid.length || 64;
    const gridW = city.grid[0]?.length || 64;
    const minTileX = Math.min(0, w.rivalCity?.tileDx ?? 0);
    const maxTileX = Math.max(0, w.rivalCity?.tileDx ?? 0);
    const minTileZ = Math.min(0, w.rivalCity?.tileDz ?? 0);
    const maxTileZ = Math.max(0, w.rivalCity?.tileDz ?? 0);
    u.x = Math.max(minTileX * gridW + 0.5, Math.min((maxTileX + 1) * gridW - 0.5, nx));
    u.z = Math.max(minTileZ * gridH + 0.5, Math.min((maxTileZ + 1) * gridH - 0.5, nz));
    return false;
  };

  /** The first wall or tower standing across the straight way to (tx, tz) within `reach` cells. */
  const wallAhead = (u: ArmyUnit, tx: number, tz: number, reach: number): PlacedBuilding | null => {
    const dist = Math.hypot(tx - u.x, tz - u.z);
    const end = Math.min(dist, reach);
    for (let d = 0.25; d <= end; d += 0.25) {
      const wall = findBlockingWall(u.x + ((tx - u.x) / dist) * d, u.z + ((tz - u.z) / dist) * d, u.faction);
      if (wall) return wall;
    }
    return null;
  };

  const findNearestEnemy = (u: ArmyUnit, maxRange: number): ArmyUnit | null => {
    let best: ArmyUnit | null = null;
    let bestDist = maxRange;
    for (const other of w.units) {
      if (other.faction === u.faction || other.hp <= 0 || deadUnitIds.has(other.id)) continue;
      const d = Math.hypot(other.x - u.x, other.z - u.z);
      if (d <= bestDist) {
        bestDist = d;
        best = other;
      }
    }
    return best;
  };

  const applyUnitDamage = (attacker: ArmyUnit, target: ArmyUnit): void => {
    const def = UNIT_DEFS[attacker.type];
    const roleBonus = def.bonusVs?.[target.role] ?? 1;
    let raw = attacker.attack * roleBonus - target.defense * 0.45;
    if (target.garrisonedBuildingId) {
      raw *= 1 - GARRISON_DAMAGE_REDUCTION;
    }
    const dmg = Math.max(3, Math.round(raw));
    target.hp -= dmg;
    events.push({
      kind: shootsArrows(attacker) ? 'arrow' : 'hit',
      fromX: attacker.x,
      fromZ: attacker.z,
      toX: target.x,
      toZ: target.z,
      faction: attacker.faction,
    });

    if (target.hp <= 0 && !deadUnitIds.has(target.id)) {
      deadUnitIds.add(target.id);
      attacker.kills++;
      // Veterancy promotion at 2 kills (Veteran) and 5 kills (Elite)
      const nextVet: 0 | 1 | 2 = attacker.kills >= 5 ? 2 : attacker.kills >= 2 ? 1 : 0;
      if (nextVet > attacker.veterancy) {
        attacker.veterancy = nextVet;
        const upgraded = computeUnitEffectiveStats(
          attacker.type,
          attacker.faction === 'player' ? w.researchedTechs : [],
          attacker.veterancy,
        );
        const bonus = Math.max(0, upgraded.maxHp - attacker.maxHp);
        attacker.maxHp = upgraded.maxHp;
        attacker.hp = Math.min(attacker.maxHp, attacker.hp + bonus);
        attacker.attack = upgraded.attack;
        attacker.speed = upgraded.speed;
      }

      if (target.faction === 'enemy') {
        w.stats.enemiesDefeated++;
      } else {
        w.stats.casualties++;
      }
      events.push({
        kind: 'unit_died',
        fromX: attacker.x,
        fromZ: attacker.z,
        toX: target.x,
        toZ: target.z,
        faction: target.faction,
      });
    }
  };

  // Step every alive unit
  for (const u of w.units) {
    if (u.hp <= 0 || deadUnitIds.has(u.id)) continue;
    u.attackCooldown = Math.max(0, u.attackCooldown - clampedDt);

    // 1. Harvester cart automated gathering loop
    if (u.role === 'harvester' && u.faction === 'player' && u.order.kind === 'idle') {
      const depot = city.buildings.find(b => b.type === BuildingType.MIL_GRANARY)
        ?? city.buildings.find(b => b.type === BuildingType.GOV_CITY_HALL);
      const source = city.buildings.find(b => b.type === BuildingType.MIL_MINE || b.type === BuildingType.ZONE_AGRICULTURE);
      if (depot && source) {
        if (!u.harvesterPhase || u.harvesterPhase === 'to_source') {
          const sc = getBuildingCenter(source);
          if (moveToward(u, sc.x, sc.z)) {
            u.harvesterPhase = 'to_depot';
            u.carryKind = source.type === BuildingType.MIL_MINE ? 'iron' : 'food';
            u.carryAmount = 12;
          }
        } else {
          const dc = getBuildingCenter(depot);
          if (moveToward(u, dc.x, dc.z)) {
            if (u.carryKind === 'iron') {
              w.resources.iron = Math.min(w.resources.ironCap, w.resources.iron + (u.carryAmount ?? 10));
              w.resources.stone = Math.min(w.resources.stoneCap, w.resources.stone + Math.round((u.carryAmount ?? 10) * 0.8));
            } else {
              w.resources.food = Math.min(w.resources.foodCap, w.resources.food + (u.carryAmount ?? 10));
            }
            u.carryAmount = 0;
            u.harvesterPhase = 'to_source';
          }
        }
      }
      continue;
    }

    const effectiveRange = u.range + (u.garrisonedBuildingId ? GARRISON_RANGE_BONUS : 0);

    // 2. Garrisoned units fire at enemies in extended range
    if (u.garrisonedBuildingId) {
      const target = findNearestEnemy(u, effectiveRange);
      if (target) {
        u.heading = Math.atan2(target.x - u.x, target.z - u.z);
        if (u.attackCooldown <= 0) {
          applyUnitDamage(u, target);
          u.attackCooldown = UNIT_DEFS[u.type].attackInterval;
        }
      }
      continue;
    }

    // 3. Follow player in Explore Mode
    if (u.order.kind === 'follow_player') {
      const enemy = findNearestEnemy(u, Math.max(effectiveRange, 3.5));
      if (enemy) {
        const dist = Math.hypot(enemy.x - u.x, enemy.z - u.z);
        if (dist <= effectiveRange) {
          u.heading = Math.atan2(enemy.x - u.x, enemy.z - u.z);
          if (u.attackCooldown <= 0) {
            applyUnitDamage(u, enemy);
            u.attackCooldown = UNIT_DEFS[u.type].attackInterval;
          }
        } else {
          moveToward(u, enemy.x, enemy.z);
        }
      } else if (playerExplorePos) {
        const d = Math.hypot(playerExplorePos.x - u.x, playerExplorePos.z - u.z);
        if (d > 1.6) {
          moveToward(u, playerExplorePos.x, playerExplorePos.z);
        }
      }
      continue;
    }

    // 4. Garrison order
    if (u.order.kind === 'garrison') {
      const targetBuildingId = u.order.buildingId;
      const b = city.buildings.find(x => x.id === targetBuildingId && isFortificationBuilding(x.type));
      const fort = b ? w.fortifications[b.id] : undefined;
      if (!b || !fort || fort.hp <= 0) {
        u.order = { kind: 'idle' };
      } else {
        const c = getBuildingCenter(b);
        if (moveToward(u, c.x, c.z)) {
          const cap = getFortificationGarrisonCapacity(b.type);
          fort.garrisonUnitIds ??= [];
          if (fort.garrisonUnitIds.length < cap) {
            u.garrisonedBuildingId = b.id;
            if (!fort.garrisonUnitIds.includes(u.id)) fort.garrisonUnitIds.push(u.id);
          } else {
            u.order = { kind: 'idle' };
          }
        }
      }
      continue;
    }

    // 5. Attack specific unit
    if (u.order.kind === 'attack_unit') {
      const target = unitsById.get(u.order.targetId);
      if (!target || target.hp <= 0 || deadUnitIds.has(target.id)) {
        u.order = { kind: 'idle' };
      } else {
        const dist = Math.hypot(target.x - u.x, target.z - u.z);
        if (dist <= effectiveRange) {
          u.heading = Math.atan2(target.x - u.x, target.z - u.z);
          if (u.attackCooldown <= 0) {
            applyUnitDamage(u, target);
            u.attackCooldown = UNIT_DEFS[u.type].attackInterval;
          }
        } else {
          moveToward(u, target.x, target.z);
        }
      }
      continue;
    }

    // 6. Attack enemy camp
    if (u.order.kind === 'attack_camp') {
      const targetCampId = u.order.campId;
      const camp = w.enemyCamps.find(c => c.id === targetCampId && c.active);
      if (!camp) {
        u.order = { kind: 'idle' };
      } else {
        const dist = Math.hypot(camp.x - u.x, camp.z - u.z);
        if (dist <= Math.max(1.4, effectiveRange)) {
          u.heading = Math.atan2(camp.x - u.x, camp.z - u.z);
          if (u.attackCooldown <= 0) {
            camp.hp -= Math.max(8, Math.round(u.attack * (u.role === 'siege' ? 2.5 : 1)));
            u.attackCooldown = UNIT_DEFS[u.type].attackInterval;
            events.push({
              kind: shootsArrows(u) ? 'arrow' : 'hit',
              fromX: u.x,
              fromZ: u.z,
              toX: camp.x,
              toZ: camp.z,
              faction: u.faction,
            });
            if (camp.hp <= 0) {
              camp.hp = 0;
              camp.active = false;
              w.stats.campsDestroyed++;
              events.push({
                kind: 'camp_destroyed',
                fromX: u.x,
                fromZ: u.z,
                toX: camp.x,
                toZ: camp.z,
                faction: u.faction,
              });
              u.order = { kind: 'idle' };
            }
          }
        } else {
          moveToward(u, camp.x, camp.z);
        }
      }
      continue;
    }

    // 6b. Attack AI Rival City facility (Keep, Barracks, Archery Range, Tower, Wall, Mine)
    if (u.order.kind === 'attack_facility') {
      const targetFacId = u.order.facilityId;
      const rival = w.rivalCity;
      const fac = rival?.facilities.find(f => f.id === targetFacId && !f.destroyed);
      if (!rival || !fac) {
        u.order = { kind: 'idle' };
      } else {
        const fx = fac.x + fac.w * 0.5;
        const fz = fac.z + fac.d * 0.5;
        const reach = Math.max(1.4, effectiveRange + Math.max(fac.w, fac.d) * 0.45);
        const dist = Math.hypot(fx - u.x, fz - u.z);
        if (dist <= reach) {
          u.heading = Math.atan2(fx - u.x, fz - u.z);
          if (u.attackCooldown <= 0) {
            const siegeMult = u.role === 'siege' ? 2.5 : 1.0;
            fac.hp = Math.max(0, fac.hp - Math.max(8, Math.round(u.attack * siegeMult)));
            u.attackCooldown = UNIT_DEFS[u.type].attackInterval;
            events.push({
              kind: shootsArrows(u) ? 'arrow' : 'hit',
              fromX: u.x,
              fromZ: u.z,
              toX: fx,
              toZ: fz,
              faction: u.faction,
            });
            if (fac.hp <= 0) {
              fac.hp = 0;
              fac.destroyed = true;
              events.push({
                kind: 'camp_destroyed',
                fromX: u.x,
                fromZ: u.z,
                toX: fx,
                toZ: fz,
                faction: u.faction,
              });
              // Raid spoils per facility
              if (fac.kind === 'mine') {
                w.resources.iron = Math.min(w.resources.ironCap, w.resources.iron + 35);
                w.resources.stone = Math.min(w.resources.stoneCap, w.resources.stone + 35);
              } else if (fac.kind === 'barracks' || fac.kind === 'archery_range') {
                if (Number.isFinite(city.resources.money)) city.resources.money += 60_000;
              }
              if (fac.kind === 'keep') {
                rival.status = 'conquered';
                w.stats.campsDestroyed++;
                // Route remaining rival troops
                for (const eu of w.units) {
                  if (eu.faction === 'enemy') deadUnitIds.add(eu.id);
                }
                if (!w.activeWar || w.activeWar.status !== 'active') {
                  w.activeWar = {
                    id: nextWarId('war'),
                    title: `Conquest of ${rival.name}`,
                    enemyFactionName: rival.factionName,
                    status: 'active',
                    startedAtTick: city.tick,
                    strongholdX: 32,
                    strongholdZ: 32,
                    strongholdHp: 900,
                    strongholdMaxHp: 900,
                    targetCampIds: [],
                    startEnemiesDefeated: w.stats.enemiesDefeated,
                    startCasualties: w.stats.casualties,
                    startCampsDestroyed: Math.max(0, w.stats.campsDestroyed - 1),
                  };
                }
                evaluateWarOutcome(city);
              }
              u.order = { kind: 'idle' };
            }
          }
        } else {
          moveToward(u, fx, fz);
        }
      }
      continue;
    }

    // 7. Attack fortification/wall
    if (u.order.kind === 'attack_building') {
      const targetBuildingId = u.order.buildingId;
      const b = city.buildings.find(x => x.id === targetBuildingId);
      const fort = b ? w.fortifications[b.id] : undefined;
      if (!b || !fort || fort.hp <= 0) {
        u.order = { kind: 'idle' };
      } else {
        const c = getBuildingCenter(b);
        const dist = Math.hypot(c.x - u.x, c.z - u.z);
        if (dist <= Math.max(1.1, effectiveRange)) {
          u.heading = Math.atan2(c.x - u.x, c.z - u.z);
          if (u.attackCooldown <= 0) {
            const siegeMult = u.role === 'siege' ? 2.5 : 0.85;
            fort.hp = Math.max(0, fort.hp - Math.max(6, Math.round(u.attack * siegeMult)));
            u.attackCooldown = UNIT_DEFS[u.type].attackInterval;
            events.push({
              kind: shootsArrows(u) ? 'arrow' : 'hit',
              fromX: u.x,
              fromZ: u.z,
              toX: c.x,
              toZ: c.z,
              faction: u.faction,
            });
            if (fort.hp <= 0) {
              // Eject defenders on breach
              for (const gid of fort.garrisonUnitIds ?? []) {
                const gu = unitsById.get(gid);
                if (gu) gu.garrisonedBuildingId = undefined;
              }
              fort.garrisonUnitIds = [];
              events.push({
                kind: 'wall_breached',
                fromX: u.x,
                fromZ: u.z,
                toX: c.x,
                toZ: c.z,
                faction: u.faction,
              });
              u.order = { kind: 'idle' };
            }
          }
        } else {
          moveToward(u, c.x, c.z);
        }
      }
      continue;
    }

    // 8. Pure Move order
    if (u.order.kind === 'move') {
      if (moveToward(u, u.order.x, u.order.z)) {
        u.order = { kind: 'idle' };
      }
      continue;
    }

    // 9. Attack-move, Idle, or Hold: auto-acquire nearby enemies
    const aggroRange = u.order.kind === 'hold' ? effectiveRange : Math.max(effectiveRange, 5.0);
    const enemy = findNearestEnemy(u, aggroRange);
    if (enemy) {
      const dist = Math.hypot(enemy.x - u.x, enemy.z - u.z);
      if (dist <= effectiveRange) {
        u.heading = Math.atan2(enemy.x - u.x, enemy.z - u.z);
        if (u.attackCooldown <= 0) {
          applyUnitDamage(u, enemy);
          u.attackCooldown = UNIT_DEFS[u.type].attackInterval;
        }
      } else if (u.order.kind !== 'hold') {
        moveToward(u, enemy.x, enemy.z);
      }
      continue;
    }

    // Player units near an enemy camp or rival city facility auto-engage it on attack_move/idle
    if (u.faction === 'player' && u.order.kind !== 'hold') {
      const nearCamp = w.enemyCamps.find(c => c.active && Math.hypot(c.x - u.x, c.z - u.z) <= Math.max(effectiveRange, 4.0));
      if (nearCamp) {
        u.order = { kind: 'attack_camp', campId: nearCamp.id };
        continue;
      }
      if (w.rivalCity?.status === 'active') {
        const nearFac = w.rivalCity.facilities.find(
          f => !f.destroyed && Math.hypot(f.x + f.w * 0.5 - u.x, f.z + f.d * 0.5 - u.z) <= Math.max(effectiveRange, 4.5),
        );
        if (nearFac) {
          u.order = { kind: 'attack_facility', facilityId: nearFac.id };
          continue;
        }
      }
    }

    // Enemy ballistas stand off: they shoot down the wall in their way, or the Stronghold, from bolt range.
    if (u.faction === 'enemy' && u.type === 'ballista' && (u.order.kind === 'attack_move' || u.order.kind === 'idle')) {
      const war = w.activeWar?.status === 'active' ? w.activeWar : null;
      const goal = u.order.kind === 'attack_move' ? u.order : war ? { x: war.strongholdX, z: war.strongholdZ } : null;
      const wall = goal && wallAhead(u, goal.x, goal.z, effectiveRange);
      if (wall) {
        u.order = { kind: 'attack_building', buildingId: wall.id };
        continue;
      }
      if (war && Math.hypot(war.strongholdX - u.x, war.strongholdZ - u.z) <= effectiveRange) u.order = { kind: 'idle' };
    }

    if (u.order.kind === 'attack_move') {
      if (moveToward(u, u.order.x, u.order.z)) {
        u.order = { kind: 'idle' };
      }
    }

    // 10. During an active war, idle enemy raiders march on and besiege the city's Stronghold / Keep!
    if (u.faction === 'enemy' && u.order.kind === 'idle' && w.activeWar?.status === 'active') {
      const war = w.activeWar;
      const dist = Math.hypot(war.strongholdX - u.x, war.strongholdZ - u.z);
      if (dist <= Math.max(1.5, effectiveRange)) {
        u.heading = Math.atan2(war.strongholdX - u.x, war.strongholdZ - u.z);
        if (u.attackCooldown <= 0) {
          const siegeMult = u.role === 'siege' ? 2.5 : 1.0;
          war.strongholdHp = Math.max(0, war.strongholdHp - Math.max(8, Math.round(u.attack * siegeMult)));
          u.attackCooldown = UNIT_DEFS[u.type].attackInterval;
          events.push({
            kind: shootsArrows(u) ? 'arrow' : 'hit',
            fromX: u.x,
            fromZ: u.z,
            toX: war.strongholdX,
            toZ: war.strongholdZ,
            faction: 'enemy',
          });
        }
      } else {
        moveToward(u, war.strongholdX, war.strongholdZ);
      }
    }
  }

  // Rival Watchtowers fire defensive arrows at approaching player troops
  if (w.rivalCity?.status === 'active') {
    for (const fac of w.rivalCity.facilities) {
      if (fac.destroyed || fac.kind !== 'watchtower') continue;
      fac.attackCooldown = Math.max(0, (fac.attackCooldown ?? 0) - clampedDt);
      if (fac.attackCooldown > 0) continue;
      const tx = fac.x + fac.w * 0.5;
      const tz = fac.z + fac.d * 0.5;
      const target = w.units.find(
        pu => pu.faction === 'player' && pu.hp > 0 && !deadUnitIds.has(pu.id) && Math.hypot(pu.x - tx, pu.z - tz) <= 6.0,
      );
      if (target) {
        target.hp -= Math.max(6, Math.round(14 - target.defense * 0.4));
        fac.attackCooldown = 3.2;
        events.push({
          kind: 'arrow',
          fromX: tx,
          fromZ: tz,
          toX: target.x,
          toZ: target.z,
          faction: 'enemy',
        });
        if (target.hp <= 0) {
          deadUnitIds.add(target.id);
          w.stats.casualties++;
          events.push({
            kind: 'unit_died',
            fromX: tx,
            fromZ: tz,
            toX: target.x,
            toZ: target.z,
            faction: 'player',
          });
        }
      }
    }
  }

  // Remove dead units and clean up garrison references
  if (deadUnitIds.size > 0) {
    w.units = w.units.filter(u => !deadUnitIds.has(u.id));
    for (const fort of Object.values(w.fortifications)) {
      if (fort.garrisonUnitIds?.length) {
        fort.garrisonUnitIds = fort.garrisonUnitIds.filter(id => !deadUnitIds.has(id));
      }
    }
  }

  evaluateWarOutcome(city);
  return events;
}
