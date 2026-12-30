export type WarfareStyle = 'medieval' | 'classical' | 'feudal' | 'modern';

export type UnitType =
  | 'militia'
  | 'footman'
  | 'man_at_arms'
  | 'bowman'
  | 'longbowman'
  | 'scout_rider'
  | 'knight'
  | 'battering_ram'
  | 'harvester';

export type UnitRole = 'infantry' | 'archer' | 'cavalry' | 'siege' | 'harvester';

export type UnitFaction = 'player' | 'enemy';

/** Combat experience chevrons earned in battle. */
export type UnitVeterancy = 0 | 1 | 2;

export type WarTechId =
  | 'forged_weapons'
  | 'plate_armor'
  | 'bodkin_arrows'
  | 'fortified_masonry';

export interface CultureWarfareConfig {
  enabled: boolean;
  style?: WarfareStyle;
  enemyFactionName?: string;
  unitLabels?: Partial<Record<UnitType, string>>;
  resourceLabels?: {
    food?: string;
    iron?: string;
    stone?: string;
  };
}

export interface WarResourceCost {
  money: number;
  food: number;
  iron: number;
  stone: number;
  manpower: number;
}

export interface WarResources {
  food: number;
  foodCap: number;
  foodRate: number;
  iron: number;
  ironCap: number;
  ironRate: number;
  stone: number;
  stoneCap: number;
  stoneRate: number;
  manpowerAvailable: number;
  manpowerEnlisted: number;
  manpowerCap: number;
}

export type UnitOrder =
  | { kind: 'idle' }
  | { kind: 'move'; x: number; z: number }
  | { kind: 'attack_move'; x: number; z: number }
  | { kind: 'attack_unit'; targetId: string }
  | { kind: 'attack_building'; buildingId: string }
  | { kind: 'attack_camp'; campId: string }
  | { kind: 'garrison'; buildingId: string }
  | { kind: 'follow_player' }
  | { kind: 'hold' };

export interface ArmyUnit {
  id: string;
  type: UnitType;
  faction: UnitFaction;
  role: UnitRole;
  /** Fractional cell coordinates on the city grid. */
  x: number;
  z: number;
  /** Facing angle in radians. */
  heading: number;
  hp: number;
  maxHp: number;
  attack: number;
  defense: number;
  /** Attack reach in grid cells. */
  range: number;
  /** Movement speed in grid cells per second. */
  speed: number;
  /** Unit tier rank (1 = levy/basic, 2 = regular, 3 = elite/knight). */
  rank: 1 | 2 | 3;
  veterancy: UnitVeterancy;
  kills: number;
  order: UnitOrder;
  /** Building id if currently garrisoned on a wall or watchtower. */
  garrisonedBuildingId?: string;
  /** Seconds remaining before next attack. */
  attackCooldown: number;
  /** Production building id that spawned this unit. */
  sourceBuildingId?: string;
  /** Harvester cart state. */
  carryKind?: 'food' | 'iron' | 'stone';
  carryAmount?: number;
  harvesterPhase?: 'to_source' | 'gathering' | 'to_depot';
  harvesterTargetBuildingId?: string;
}

export interface TrainingQueueItem {
  id: string;
  buildingId: string;
  unitType: UnitType;
  /** 0..1 */
  progress: number;
  durationTicks: number;
}

export interface ActiveTechResearch {
  techId: WarTechId;
  buildingId: string;
  /** 0..1 */
  progress: number;
  durationTicks: number;
}

export interface FortificationState {
  hp: number;
  maxHp: number;
  gateLocked?: boolean;
  garrisonUnitIds?: string[];
}

export interface EnemyCamp {
  id: string;
  name: string;
  /** Cell coordinates of the camp center. */
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  level: 1 | 2 | 3;
  /** Ticks until next raiding party spawns from this camp. */
  spawnCooldownTicks: number;
  active: boolean;
}

export interface ActiveRaid {
  id: string;
  title: string;
  totalSpawned: number;
  defeated: number;
  active: boolean;
  startedAtTick: number;
}

export interface WarProjectile {
  id: string;
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  /** 0..1 */
  progress: number;
  faction: UnitFaction;
}

export type WarStatus = 'active' | 'victory' | 'defeat';

export interface ActiveWar {
  id: string;
  title: string;
  enemyFactionName: string;
  status: WarStatus;
  startedAtTick: number;
  endedAtTick?: number;
  /** Building id representing the city's Keep / Stronghold (City Hall, Barracks, or fallback). */
  strongholdBuildingId?: string;
  strongholdX: number;
  strongholdZ: number;
  strongholdHp: number;
  strongholdMaxHp: number;
  /** Camp IDs that must be destroyed to win the war. */
  targetCampIds: string[];
  /** Snapshot of stats when war began so we can show per-war battle summary. */
  startEnemiesDefeated: number;
  startCasualties: number;
  startCampsDestroyed: number;
  /** Spoils granted on victory. */
  victorySpoils?: { money: number; iron: number; stone: number };
}

export interface WarfareStats {
  unitsTrained: number;
  enemiesDefeated: number;
  raidsRepelled: number;
  campsDestroyed: number;
  casualties: number;
  warsWon?: number;
  warsLost?: number;
}

export interface CityWarfareState {
  resources: WarResources;
  units: ArmyUnit[];
  trainingQueue: TrainingQueueItem[];
  researchedTechs: WarTechId[];
  researchingTech?: ActiveTechResearch;
  rallyPoints: Record<string, { x: number; z: number }>;
  fortifications: Record<string, FortificationState>;
  enemyCamps: EnemyCamp[];
  activeRaids: ActiveRaid[];
  /** Current declared war or pending Victory/Defeat aftermath screen. */
  activeWar?: ActiveWar;
  stats: WarfareStats;
  /** Last tick a periodic AI raid was evaluated. */
  lastAutoRaidTick?: number;
}
