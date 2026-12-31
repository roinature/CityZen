import { BuildingType } from '../types/building.js';
import type {
  UnitRole,
  UnitType,
  WarResourceCost,
  WarResources,
  WarTechId,
} from '../types/warfare.js';

export interface UnitDefinition {
  type: UnitType;
  label: string;
  role: UnitRole;
  rank: 1 | 2 | 3;
  trainedAt: BuildingType;
  requiresTech?: WarTechId;
  cost: WarResourceCost;
  /** Training time in simulation ticks (1 tick = 1 s at 1× speed). */
  trainTicks: number;
  /** Food consumed per tick per unit. */
  foodUpkeepPerTick: number;
  maxHp: number;
  attack: number;
  defense: number;
  /** Attack reach in grid cells. */
  range: number;
  /** Movement speed in grid cells per second. */
  speed: number;
  /** Seconds between attacks. */
  attackInterval: number;
  /** Bonus multiplier vs specific roles. */
  bonusVs?: Partial<Record<UnitRole, number>>;
  description: string;
}

export interface WarTechDefinition {
  id: WarTechId;
  label: string;
  description: string;
  cost: WarResourceCost;
  researchTicks: number;
  requiresTech?: WarTechId;
}

export const INITIAL_WAR_RESOURCES: WarResources = {
  food: 120,
  foodCap: 300,
  foodRate: 0,
  iron: 60,
  ironCap: 200,
  ironRate: 0,
  stone: 100,
  stoneCap: 300,
  stoneRate: 0,
  manpowerAvailable: 20,
  manpowerEnlisted: 0,
  manpowerCap: 40,
};

export const UNIT_DEFS: Record<UnitType, UnitDefinition> = {
  militia: {
    type: 'militia',
    label: 'Town Militia',
    role: 'infantry',
    rank: 1,
    trainedAt: BuildingType.MIL_BARRACKS,
    cost: { money: 25_000, food: 15, iron: 5, stone: 0, manpower: 2 },
    trainTicks: 2,
    foodUpkeepPerTick: 0.25,
    maxHp: 90,
    attack: 12,
    defense: 4,
    range: 0.85,
    speed: 0.7,
    attackInterval: 2.5,
    description: 'Rank I levy spearmen — quick to muster for town defense.',
  },
  footman: {
    type: 'footman',
    label: 'Footman',
    role: 'infantry',
    rank: 2,
    trainedAt: BuildingType.MIL_BARRACKS,
    requiresTech: 'forged_weapons',
    cost: { money: 55_000, food: 25, iron: 18, stone: 0, manpower: 3 },
    trainTicks: 3,
    foodUpkeepPerTick: 0.4,
    maxHp: 145,
    attack: 20,
    defense: 8,
    range: 0.9,
    speed: 0.68,
    attackInterval: 2.3,
    bonusVs: { cavalry: 1.25 },
    description: 'Rank II armoured infantry armed with forged steel blades & shields.',
  },
  man_at_arms: {
    type: 'man_at_arms',
    label: 'Man-at-Arms',
    role: 'infantry',
    rank: 3,
    trainedAt: BuildingType.MIL_BARRACKS,
    requiresTech: 'plate_armor',
    cost: { money: 95_000, food: 35, iron: 32, stone: 0, manpower: 4 },
    trainTicks: 5,
    foodUpkeepPerTick: 0.55,
    maxHp: 220,
    attack: 29,
    defense: 14,
    range: 0.95,
    speed: 0.62,
    attackInterval: 2.2,
    bonusVs: { infantry: 1.2, cavalry: 1.2 },
    description: 'Rank III plate-clad heavy infantry who hold breaches against any assault.',
  },
  bowman: {
    type: 'bowman',
    label: 'Bowman',
    role: 'archer',
    rank: 1,
    trainedAt: BuildingType.MIL_ARCHERY_RANGE,
    cost: { money: 35_000, food: 18, iron: 8, stone: 0, manpower: 2 },
    trainTicks: 2,
    foodUpkeepPerTick: 0.28,
    maxHp: 68,
    attack: 14,
    defense: 2,
    range: 4.5,
    speed: 0.75,
    attackInterval: 2.9,
    bonusVs: { infantry: 1.15 },
    description: 'Rank I archer — fires volleys from afar or atop city walls and watchtowers.',
  },
  longbowman: {
    type: 'longbowman',
    label: 'Longbowman',
    role: 'archer',
    rank: 2,
    trainedAt: BuildingType.MIL_ARCHERY_RANGE,
    requiresTech: 'bodkin_arrows',
    cost: { money: 70_000, food: 26, iron: 20, stone: 0, manpower: 3 },
    trainTicks: 4,
    foodUpkeepPerTick: 0.38,
    maxHp: 90,
    attack: 23,
    defense: 4,
    range: 6.2,
    speed: 0.72,
    attackInterval: 2.7,
    bonusVs: { infantry: 1.25 },
    description: 'Rank II elite archer with armor-piercing bodkin arrows and extended range.',
  },
  scout_rider: {
    type: 'scout_rider',
    label: 'Scout Rider',
    role: 'cavalry',
    rank: 1,
    trainedAt: BuildingType.MIL_STABLES,
    cost: { money: 65_000, food: 35, iron: 14, stone: 0, manpower: 3 },
    trainTicks: 3,
    foodUpkeepPerTick: 0.5,
    maxHp: 135,
    attack: 19,
    defense: 6,
    range: 1.0,
    speed: 1.25,
    attackInterval: 2.3,
    bonusVs: { archer: 1.45, harvester: 1.5 },
    description: 'Rank I fast light cavalry — excels at flanking archers and intercepting raiders.',
  },
  knight: {
    type: 'knight',
    label: 'Mounted Knight',
    role: 'cavalry',
    rank: 3,
    trainedAt: BuildingType.MIL_STABLES,
    requiresTech: 'plate_armor',
    cost: { money: 135_000, food: 55, iron: 42, stone: 0, manpower: 5 },
    trainTicks: 6,
    foodUpkeepPerTick: 0.8,
    maxHp: 265,
    attack: 36,
    defense: 15,
    range: 1.05,
    speed: 1.15,
    attackInterval: 2.2,
    bonusVs: { archer: 1.5, infantry: 1.15 },
    description: 'Rank III armored charger — devastating shock cavalry for breaking enemy camps.',
  },
  battering_ram: {
    type: 'battering_ram',
    label: 'Battering Ram',
    role: 'siege',
    rank: 2,
    trainedAt: BuildingType.MIL_BLACKSMITH,
    cost: { money: 115_000, food: 20, iron: 35, stone: 25, manpower: 4 },
    trainTicks: 5,
    foodUpkeepPerTick: 0.35,
    maxHp: 340,
    attack: 42,
    defense: 16,
    range: 1.15,
    speed: 0.48,
    attackInterval: 3.8,
    description: 'Covered timber siege ram — deals 2.5× damage to walls, gates, and enemy outposts.',
  },
  ballista: {
    type: 'ballista',
    label: 'Field Ballista',
    role: 'siege',
    rank: 3,
    trainedAt: BuildingType.MIL_BLACKSMITH,
    requiresTech: 'bodkin_arrows',
    cost: { money: 150_000, food: 20, iron: 45, stone: 0, manpower: 4 },
    trainTicks: 6,
    foodUpkeepPerTick: 0.35,
    maxHp: 150,
    attack: 32,
    defense: 4,
    range: 6.5,
    speed: 0.42,
    attackInterval: 4.8,
    bonusVs: { cavalry: 1.3 },
    description: 'Wheeled bolt thrower — outranges archers and deals 2.5× damage to walls and enemy outposts, but is slow and fragile up close.',
  },
  harvester: {
    type: 'harvester',
    label: 'Supply Cart',
    role: 'harvester',
    rank: 1,
    trainedAt: BuildingType.MIL_GRANARY,
    cost: { money: 20_000, food: 10, iron: 5, stone: 5, manpower: 1 },
    trainTicks: 2,
    foodUpkeepPerTick: 0.1,
    maxHp: 85,
    attack: 2,
    defense: 3,
    range: 0.7,
    speed: 0.78,
    attackInterval: 3.2,
    description: 'Ferry cart that gathers harvests from fields and ore from mines.',
  },
};

export const TRAINABLE_UNIT_TYPES: readonly UnitType[] = [
  'militia',
  'footman',
  'man_at_arms',
  'bowman',
  'longbowman',
  'scout_rider',
  'knight',
  'battering_ram',
  'ballista',
  'harvester',
];

export const WAR_TECH_DEFS: Record<WarTechId, WarTechDefinition> = {
  forged_weapons: {
    id: 'forged_weapons',
    label: 'Forged Steel Weapons',
    description: '+25% melee & cavalry attack. Unlocks Footman at Barracks.',
    cost: { money: 90_000, food: 30, iron: 45, stone: 10, manpower: 0 },
    researchTicks: 3,
  },
  bodkin_arrows: {
    id: 'bodkin_arrows',
    label: 'Bodkin Arrows',
    description: '+20% archer attack & +1.0 range. Unlocks Longbowman at Archery Range.',
    cost: { money: 100_000, food: 25, iron: 40, stone: 0, manpower: 0 },
    researchTicks: 3,
  },
  plate_armor: {
    id: 'plate_armor',
    label: 'Plate Armor',
    description: '+30% max HP & +4 defense for infantry & cavalry. Unlocks Man-at-Arms & Knight.',
    cost: { money: 160_000, food: 40, iron: 75, stone: 20, manpower: 0 },
    researchTicks: 6,
    requiresTech: 'forged_weapons',
  },
  fortified_masonry: {
    id: 'fortified_masonry',
    label: 'Fortified Masonry',
    description: '+40% City Wall & Watchtower HP and faster wall repairs.',
    cost: { money: 110_000, food: 20, iron: 20, stone: 70, manpower: 0 },
    researchTicks: 4,
  },
};

export const WALL_BASE_MAX_HP = 320;
export const WATCHTOWER_BASE_MAX_HP = 480;
export const WALL_GARRISON_CAPACITY = 2;
export const WATCHTOWER_GARRISON_CAPACITY = 4;
export const GARRISON_RANGE_BONUS = 2.0;
export const GARRISON_DAMAGE_REDUCTION = 0.55;
export const WALL_REPAIR_STONE_COST = 12;
export const WALL_REPAIR_MONEY_COST = 15_000;
