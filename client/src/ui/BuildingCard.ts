import { CELL_METRES } from '@cityzen/shared';
import { getBuildingZoneLevelDef } from '@cityzen/shared';
import {
  TERRAIN_SAMPLE_METRES, CROP_SEASONS, FARM_USES, getCropSeason, getFarmJobs, getFarmOutput, getFoodBalance, getOperatingFarmEntrance, quoteFarmParcel, type FarmUse,
  formatMoney, formatYearly, getBuilderStats, isStuntPiece, isUnderConstruction, TICK_INTERVAL_MS } from '@cityzen/shared';
import {
  AIR_TRAVELLERS_PER_DAY,
  SMALL_AIRPORT_TRAVELLERS_PER_DAY,
  BUILDING_DEFS,
  BuildingType,
  isAirport,
  EMERGENCY_LABELS,
  INFRA_CATEGORIES,
  MAX_BUILDING_UPGRADE_LEVEL,
  MaslowNeed,
  POWER_SUBSTATION_RADIUS,
  SERVICE_BUILDING_FLEETS,
  UTILITY_PUMP_LEVELS,
  ZONE_DENSITY_COSTS,
  ZoneDensity,
  BUS_STOP_WALK_RADIUS,
  BUS_DEPOT_STANDALONE_SHARE,
  BUS_RIDERS_PER_BUS,
  calculateLaborStats,
  type CommuteLink,
  evaluateBusNetwork,
  canDockBoats,
  evaluateCityUtilities,
  getBuildingMaintenance,
  getBuildingTotalInvestedCost,
  BRIDGE_PAINTS,
  BRIDGE_PAINT_DEFS,
  BRIDGE_STYLES,
  BRIDGE_STYLE_LABELS,
  BRIDGE_UPGRADES,
  getBridge,
  getBridgeUpgradeSpend,
  getNextBridgeUpgrade,
  type Bridge,
  type BridgeLook,
  type BridgeStyle,
  getBuildingUpgradeTiers,
  getCultureBuildingLabel,
  getEffectiveFleetSize,
  getEffectivePumpLevel,
  getEffectiveSize,
  getEffectiveUpgradeLevel,
  getNextUpgradeTier,
  getPumpCapacityMultiplier,
  getPumpPowerMultiplier,
  getSubstationUpgradeRadiusBonus,
  getServiceRadius,
  getServiceRadiusAtLevel,
  getServiceCenter,
  getServiceSeries,
  isCellInServiceRadius,
  SERVICE_SERIES_META,
  getUpgradeHappinessBonus,
  getUpgradeOutputMultiplier,
  getUpgradeQualityMultiplier,
  getUpgradeTierCost,
  getUpgradeUpkeepMultiplier,
  getZoneLevelDef,
  getZoneLevelHappinessRequirement,
  hasOperationalResponder,
  hasRoadFrontage,
  hasVehicleAccess,
  isGeneratorBuilding,
  isSewageFacilityBuilding,
  isUpgradableBuilding,
  isUtilityConduit,
  isRailStation,
  isRoad,
  getFactsForBuilding,
  resolveWorshipSite,
  type WorshipStyle,
  isWaterFacilityBuilding,
  isZone,
  type BuildingUpgradeTier,
  type CityState,
  type PlacedBuilding, type Position,
  type UtilityGridReport,
  type UtilityLayer,
  type ZoneType,
} from '@cityzen/shared';
import { BuildingFactory } from '../world/BuildingFactory.js';
import { hasParkingStructure, layoutParkingLots } from '../world/ParkingLayout.js';
import { indexRoads } from '../world/RoadSurface.js';
import { drawsProtests } from '../world/people/Crowd.js';
import type { DepotFleetStatus, DepotVehicleStatus } from '../world/CarManager.js';
import type { BoatKind, BoatPhase, BuildingMaritimeStatus } from '../world/BoatManager.js';
import { TRAIN_KIND_LABELS, type BuildingRailStatus, type TrainPhase } from '../world/TrainManager.js';
import { formatAmount, formatFlow, formatPower } from './utilityFormat.js';
import { getCulture } from '../cart/cultureRegistry.js';
import { isRasterIconUrl } from './cultureToolbar.js';

export interface BuildingCardCallbacks {
  getBuildingFootprint?: (building: PlacedBuilding) => { x: number; z: number; w: number; d: number };
  getDepotStatus: (buildingId: string) => DepotFleetStatus;
  /** People aboard a bus line's buses, and waiting at its stops. */
  getLineRidership?: (lineId: string) => { riding: number; waiting: number };
  getMaritimeStatus: (buildingId: string) => BuildingMaritimeStatus;
  getRailStatus?: (buildingId: string) => BuildingRailStatus;
  onSetFleetSize: (buildingId: string, fleetSize: number) => Promise<{ success: boolean; error?: string }>;
  onSetPumpLevel: (buildingId: string, pumpLevel: number) => Promise<{ success: boolean; error?: string }>;
  onUpgradeBuilding: (buildingId: string) => Promise<{ success: boolean; error?: string }>;
  onUpgradeBridge?: (buildingId: string) => Promise<{ success: boolean; error?: string }>;
  onStyleBridge?: (buildingId: string, look: Partial<BridgeLook>) => Promise<{ success: boolean; error?: string }>;
  onDispatchVehicle: (buildingId: string) => boolean;
  onRecallVehicles: (buildingId: string) => number;
  onDispatchVessel: (buildingId: string) => boolean;
  onDispatchTrain?: (buildingId: string) => boolean;
  onFocusPosition: (cellX: number, cellZ: number) => void;
  onOpenUtilityLayer: (layer: UtilityLayer | 'services') => void;
  getDesignName?: (building: PlacedBuilding) => string | undefined;
  canEditDesign?: (building: PlacedBuilding) => boolean;
  onEditDesign?: (building: PlacedBuilding) => void;
  onMove: (building: PlacedBuilding) => void;
  onFarmUse?: (positions: Position[], use: FarmUse) => void;
  isUnlimitedMoney?: () => boolean;
  onDemolish: (building: PlacedBuilding) => void;
  onClose?: () => void;
  /** Bus depots: draw a new line from this depot, edit or delete one. */
  onNewBusLine?: (depotId: string) => void;
  onEditBusLine?: (lineId: string) => void;
  onDeleteBusLine?: (lineId: string) => Promise<{ success: boolean; error?: string }>;
  /** The demonstration going on in town, if any, and a way to start one outside a government building. */
  getProtest?: () => { building: string; protesters: number; rallying: number } | null;
  onStartProtest?: (buildingId: string) => boolean;
  /** Active worship gathering & believers at temples / sacred sites, and a way to call a gathering. */
  getWorship?: () => { building: string; style: WorshipStyle; label: string; believers: number; praying: number } | null;
  getWorshippersAt?: (buildingId: string) => { believers: number; praying: number; style: WorshipStyle; label: string } | null;
  onStartWorship?: (buildingId: string) => boolean;
  /** Opens a correlated historical fact in the Chronicle panel. */
  onOpenFact?: (factId: string) => void;
}

const bridgeIcon = (paths: string): string =>
  `<svg viewBox="0 0 48 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

const BRIDGE_STYLE_ICONS: Record<BridgeStyle, string> = {
  standard: bridgeIcon('<path d="M2 12h44M10 12v6M24 12v6M38 12v6"/>'),
  stone: bridgeIcon('<path d="M2 10h44M2 18V10M46 18V10M6 18a8 6 0 0 1 16 0M26 18a8 6 0 0 1 16 0M24 10v8"/>'),
  arch: bridgeIcon('<path d="M2 16h44M4 16Q24-8 44 16M14 16V8M24 16V4M34 16V8"/>'),
  truss: bridgeIcon('<path d="M2 16h44M8 5h32M2 16 8 5l8 11 8-11 8 11 8-11 6 11"/>'),
  suspension: bridgeIcon('<path d="M2 16h44M13 2v16M35 2v16M2 15Q9 12 13 3q11 18 22 0 4 9 11 12M19 11v5M24 12v4M29 11v5"/>'),
  cable_stayed: bridgeIcon('<path d="M2 16h44M24 1v17M24 2 5 16M24 5l-13 11M24 8l-7 8M24 2l19 14M24 5l13 11M24 8l7 8"/>'),
};

const MASLOW_LABELS: Record<MaslowNeed, string> = {
  [MaslowNeed.PHYSIOLOGICAL]: 'Physiological',
  [MaslowNeed.SAFETY]: 'Safety',
  [MaslowNeed.LOVE_BELONGING]: 'Community & Health',
  [MaslowNeed.ESTEEM]: 'Esteem',
  [MaslowNeed.COGNITIVE]: 'Education',
  [MaslowNeed.AESTHETIC]: 'Culture & Parks',
  [MaslowNeed.SELF_ACTUALIZATION]: 'Civic Pride',
};

const VEHICLE_ICONS: Record<string, string> = {
  police: '🚓',
  fire: '🚒',
  ambulance: '🚑',
  garbage: '🚛',
  bus: '🚌',
};

const BOAT_LABELS: Record<BoatKind, string> = {
  cargo: 'Cargo Ship',
  ferry: 'Car Ferry',
  sailboat: 'Sailboat',
  yacht: 'Motor Yacht',
  superyacht: 'Superyacht',
  fishing: 'Fishing Trawler',
};

const BOAT_ICONS: Record<BoatKind, string> = {
  cargo: '🚢',
  ferry: '⛴️',
  sailboat: '⛵',
  yacht: '🛥️',
  superyacht: '🛥️',
  fishing: '🎣',
};

function formatBoatPhase(phase: BoatPhase): string {
  switch (phase) {
    case 'cruising': return 'Inbound';
    case 'docking': return 'Docking';
    case 'docked': return 'Moored at Berth';
    case 'undocking': return 'Undocking';
    case 'departing': return 'Departing';
  }
}

function formatVehicleState(v: DepotVehicleStatus): { label: string; tone: 'alert' | 'ok' | 'muted' } {
  switch (v.state) {
    case 'responding':
      return { label: '🚨 Responding to Incident', tone: 'alert' };
    case 'on_scene':
      return { label: '⚡ Working on Scene', tone: 'alert' };
    case 'at_stop':
      return { label: `Stopped (${Math.max(0, v.stopsLeft - 1)} left)`, tone: 'ok' };
    case 'patrolling':
      return { label: `En Route (${v.stopsLeft} stop${v.stopsLeft === 1 ? '' : 's'})`, tone: 'ok' };
    case 'returning':
      return { label: '↩ Returning to Depot', tone: 'muted' };
  }
}

function getBuildingCategoryMeta(type: BuildingType): { label: string; icon: string } {
  if (type === BuildingType.ZONE_RESIDENTIAL) return { label: 'Residential Zone', icon: '🏠' };
  if (type === BuildingType.ZONE_COMMERCIAL) return { label: 'Commercial Zone', icon: '🏪' };
  if (type === BuildingType.ZONE_INDUSTRIAL) return { label: 'Industrial Zone', icon: '🏭' };
  if (type === BuildingType.ZONE_AGRICULTURE) return { label: 'Agriculture', icon: '🌾' };
  if (type === BuildingType.PARK) return { label: 'Public Park', icon: '🌳' };
  if (type === BuildingType.CITY_WALL) return { label: 'Fortification', icon: '🏰' };
  if (type === BuildingType.PARKING) return { label: 'Parking Facility', icon: '🅿️' };
  if (type === BuildingType.AUTO_GARAGE) return { label: 'Car Repairs', icon: '🔧' };
  if (type === BuildingType.GAS_STATION) return { label: 'Fuel Station', icon: '⛽' };
  if (isStuntPiece(type)) return { label: 'Stunt Driving', icon: '🏁' };
  const cat = INFRA_CATEGORIES.find(c => c.types.includes(type));
  if (cat) return { label: `${cat.label} Service`, icon: cat.icon };
  return { label: 'City Building', icon: '🏢' };
}

/**
 * Computes how many citizens this specific building actively serves for its primary
 * Maslow contribution, using the same quality-ordered provider allocation as the simulation.
 */
/** Residents whose home zone lies inside a building's service radius. */
export function residentsInServiceRadius(state: CityState, building: PlacedBuilding): number {
  const pops = new Map((state.resources.zonePopulations ?? []).map(z => [z.buildingId, z.population] as const));
  let total = 0;
  for (const b of state.buildings) {
    if (b.type !== BuildingType.ZONE_RESIDENTIAL) continue;
    if (isCellInServiceRadius(building, b.position.x, b.position.z)) total += pops.get(b.id) ?? 0;
  }
  return total;
}

/** Riders the running lines starting at a depot can carry, and how many live near their stops. */
export function computeDepotLineService(
  state: CityState,
  depot: PlacedBuilding,
): { lines: number; buses: number; capacity: number; residents: number; served: number; quality: number } {
  const empty = { lines: 0, buses: 0, capacity: 0, residents: 0, served: 0, quality: 0 };
  if (depot.type !== BuildingType.TRANS_BUS_DEPOT) return empty;
  const report = evaluateBusNetwork(state);
  const stops = report.providers.filter(p => (state.busLines ?? []).some(l => l.id === p.lineId && l.startDepotId === depot.id));
  if (!stops.length) return empty;
  const lineIds = new Set(stops.map(s => s.lineId));
  const buses = (state.busLines ?? []).filter(l => lineIds.has(l.id)).reduce((n, l) => n + l.buses, 0);
  return { lines: lineIds.size, buses, ...busStopRidership(state, stops) };
}

function busStopRidership(
  state: CityState,
  stops: ReadonlyArray<{ center: { x: number; z: number }; radius: number; capacity: number; value: number }>,
): { capacity: number; residents: number; served: number; quality: number } {
  const capacity = stops.reduce((n, s) => n + s.capacity, 0);
  const pops = new Map((state.resources.zonePopulations ?? []).map(z => [z.buildingId, z.population] as const));
  let residents = 0;
  for (const b of state.buildings) {
    if (b.type !== BuildingType.ZONE_RESIDENTIAL || !stops.length) continue;
    const x = b.position.x + 0.5, z = b.position.z + 0.5;
    if (stops.some(s => (x - s.center.x) ** 2 + (z - s.center.z) ** 2 <= s.radius * s.radius)) residents += pops.get(b.id) ?? 0;
  }
  return { capacity, residents, served: Math.min(capacity, residents), quality: stops[0]?.value ?? 0 };
}

export function computeBuildingServiceReach(
  state: CityState,
  targetBuilding: PlacedBuilding,
  utilities: UtilityGridReport,
): Array<{ need: MaslowNeed; served: number; effectiveCapacity: number; rawCapacity: number; quality: number; factor: number }> {
  const def = BUILDING_DEFS[targetBuilding.type];
  const contributions = def?.effects?.maslowContributions;
  if (!contributions || contributions.length === 0) return [];

  const getOperationalFactor = (building: PlacedBuilding): number => {
    const { summary } = utilities;
    const totalConsumers = summary.poweredBuildings + summary.unpoweredBuildings;
    const lit = summary.electrifiedBuildings ?? summary.poweredBuildings;
    if (isGeneratorBuilding(building.type)) {
      if (totalConsumers > 0 && lit === 0) return 0;
      if (totalConsumers > 0) {
        const connectedShare = lit / totalConsumers;
        const overloadPenalty = summary.powerDemandMW > summary.powerGenerationMW && summary.powerGenerationMW > 0
          ? summary.powerGenerationMW / summary.powerDemandMW
          : 1;
        return connectedShare * Math.min(1, overloadPenalty);
      }
      return 1;
    }
    if (isWaterFacilityBuilding(building.type)) {
      const pipeState = utilities.waterPipeState.get(building.id);
      if (pipeState === 'dry') return 0;
      if (totalConsumers > 0) {
        const connectedShare = (summary.wateredBuildings + summary.unwateredBuildings) > 0
          ? summary.wateredBuildings / (summary.wateredBuildings + summary.unwateredBuildings)
          : 1;
        return connectedShare * (pipeState === 'low_pressure' ? 0.7 : 1);
      }
      return 1;
    }
    if (isSewageFacilityBuilding(building.type)) {
      const sewerState = utilities.sewagePipeState.get(building.id);
      if (sewerState === 'disconnected') return 0;
      if (totalConsumers > 0) {
        const connectedShare = (summary.drainedBuildings + summary.backedUpBuildings) > 0
          ? summary.drainedBuildings / (summary.drainedBuildings + summary.backedUpBuildings)
          : 1;
        return connectedShare * (sewerState === 'backed_up' ? 0.65 : 1);
      }
      return 1;
    }
    return utilities.buildings.get(building.id)?.efficiency ?? 1;
  };

  const targetFactor = getOperationalFactor(targetBuilding);
  const targetPumpMult = (isWaterFacilityBuilding(targetBuilding.type) || isSewageFacilityBuilding(targetBuilding.type))
    ? getPumpCapacityMultiplier(targetBuilding)
    : 1;
  const targetUpgradeCapMult = getUpgradeOutputMultiplier(targetBuilding);
  const targetUpgradeQualityMult = getUpgradeQualityMultiplier(targetBuilding);
  // A bus depot keeps only a small share of its capacity on its own; its lines do the rest.
  const depotShare = (b: PlacedBuilding): number => b.type === BuildingType.TRANS_BUS_DEPOT ? BUS_DEPOT_STANDALONE_SHARE : 1;
  // Neighbourhood services only serve residents living inside their radius.
  const hasRadius = getServiceRadius(targetBuilding) > 0;
  const targetCenter = getServiceCenter(targetBuilding);
  const population = hasRadius
    ? residentsInServiceRadius(state, targetBuilding)
    : Math.max(0, state.resources.population);
  const competes = (b: PlacedBuilding): boolean => {
    if (!hasRadius || getServiceRadius(b) <= 0) return true;
    return isCellInServiceRadius(b, Math.floor(targetCenter.x), Math.floor(targetCenter.z));
  };

  return contributions.map(mc => {
    const scaledRawCap = Math.round(mc.capacityServed * targetPumpMult * targetUpgradeCapMult * depotShare(targetBuilding));
    const effectiveCapacity = Math.round(scaledRawCap * targetFactor);
    const scaledQuality = mc.value * targetUpgradeQualityMult;
    if (effectiveCapacity <= 0 || population <= 0) {
      return {
        need: mc.need,
        served: 0,
        effectiveCapacity,
        rawCapacity: scaledRawCap,
        quality: scaledQuality,
        factor: targetFactor,
      };
    }

    // Collect all active providers for this need in quality-descending order
    const providers: Array<{ id: string; value: number; cap: number }> = [];
    for (const b of state.buildings) {
      if (isZone(b.type) || isUtilityConduit(b.type) || !competes(b)) continue;
      const bContribs = BUILDING_DEFS[b.type]?.effects?.maslowContributions;
      const match = bContribs?.find(c => c.need === mc.need);
      if (!match) continue;
      const f = getOperationalFactor(b);
      const pMult = (isWaterFacilityBuilding(b.type) || isSewageFacilityBuilding(b.type))
        ? getPumpCapacityMultiplier(b)
        : 1;
      const uCapMult = getUpgradeOutputMultiplier(b);
      const uQualMult = getUpgradeQualityMultiplier(b);
      const cap = Math.round(match.capacityServed * pMult * uCapMult * f * depotShare(b));
      if (cap > 0) providers.push({ id: b.id, value: match.value * uQualMult, cap });
    }
    if (mc.need === MaslowNeed.LOVE_BELONGING) {
      // Bus stops serve the same need first (higher quality), but only for the
      // residents living near them.
      if (!hasRadius) {
        const stops = busStopRidership(state, evaluateBusNetwork(state).providers);
        if (stops.served > 0) providers.push({ id: 'bus-stops', value: stops.quality, cap: stops.served });
      }
    }
    providers.sort((a, b) => b.value - a.value);

    let unserved = population;
    let servedByTarget = 0;
    for (const p of providers) {
      if (unserved <= 0) break;
      const take = Math.min(p.cap, unserved);
      if (p.id === targetBuilding.id) {
        servedByTarget = take;
        break;
      }
      unserved -= take;
    }

    return {
      need: mc.need,
      served: servedByTarget,
      effectiveCapacity,
      rawCapacity: scaledRawCap,
      quality: scaledQuality,
      factor: targetFactor,
    };
  });
}

/** Where a building stands in line for one of the town's building crews. */
function describeQueue(building: PlacedBuilding, state: CityState): string {
  const { crews, queue } = getBuilderStats(state);
  const ahead = queue.findIndex(b => b.id === building.id);
  const line = ahead > 0 ? `${ahead} ${ahead === 1 ? 'building is' : 'buildings are'} ahead of it.` : 'It is next in line.';
  return `All ${crews} building crews are busy. ${line} A town with more workers has more crews.`;
}

/**
 * Floating Building & Service Building Inspector Card.
 * Displays Card Data, Fleet Management, Occupancy, and Utility Usage with live telemetry.
 */
export class BuildingCard {
  private readonly root: HTMLElement;
  private readonly iconEl: HTMLDivElement;
  private readonly titleEl: HTMLHeadingElement;
  private readonly subtitleEl: HTMLDivElement;
  private readonly statusBadgeEl: HTMLSpanElement;
  private readonly alertEl: HTMLDivElement;
  private readonly cardDataEl: HTMLDivElement;
  private readonly historyEl: HTMLDivElement;
  private readonly upgradesEl: HTMLDivElement;
  private readonly fleetEl: HTMLDivElement;
  private readonly occupancyEl: HTMLDivElement;
  private readonly usageEl: HTMLDivElement;
  private readonly statusMsgEl: HTMLDivElement;
  private readonly designBtn: HTMLButtonElement;
  private readonly moveBtn: HTMLButtonElement;
  private readonly demolishBtn: HTMLButtonElement;

  private buildingId: string | null = null;
  private lastState: CityState | null = null;
  private readOnly = false;
  private busyFleet = false;
  private busyPump = false;
  private busyUpgrade = false;
  private confirmDemolish = false;
  private confirmTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(parent: HTMLElement, private readonly callbacks: BuildingCardCallbacks) {
    this.root = document.createElement('aside');
    this.root.className = 'building-card';
    this.root.setAttribute('aria-label', 'Building inspector');
    this.root.hidden = true;

    // Header
    const header = document.createElement('header');
    header.className = 'building-card-header';

    this.iconEl = document.createElement('div');
    this.iconEl.className = 'building-card-icon';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'building-card-title-wrap';
    const topRow = document.createElement('div');
    topRow.className = 'building-card-top-row';
    this.titleEl = document.createElement('h2');
    this.statusBadgeEl = document.createElement('span');
    this.statusBadgeEl.className = 'building-status-pill';
    topRow.append(this.titleEl, this.statusBadgeEl);

    this.subtitleEl = document.createElement('div');
    this.subtitleEl.className = 'building-card-subtitle';
    titleWrap.append(topRow, this.subtitleEl);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'hud-button building-card-close';
    closeBtn.setAttribute('aria-label', 'Close building card');
    closeBtn.title = 'Close (Esc)';
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => {
      this.hide();
      this.callbacks.onClose?.();
    });

    header.append(this.iconEl, titleWrap, closeBtn);

    // Emergency banner
    this.alertEl = document.createElement('div');
    this.alertEl.className = 'building-card-alert';
    this.alertEl.hidden = true;

    // Scrollable body with the 4 sections
    const body = document.createElement('div');
    body.className = 'building-card-body';

    this.cardDataEl = this.createSection('Card Data');
    this.historyEl = this.createSection('Historical Note');
    this.historyEl.parentElement!.hidden = true;
    this.upgradesEl = this.createSection('Upgrades');
    this.fleetEl = this.createSection('Fleet Management');
    this.occupancyEl = this.createSection('Occupancy');
    this.usageEl = this.createSection('Usage & Utilities');

    body.append(
      this.cardDataEl.parentElement!,
      this.historyEl.parentElement!,
      this.upgradesEl.parentElement!,
      this.fleetEl.parentElement!,
      this.occupancyEl.parentElement!,
      this.usageEl.parentElement!,
    );

    this.statusMsgEl = document.createElement('div');
    this.statusMsgEl.className = 'building-card-feedback';
    this.statusMsgEl.hidden = true;

    // Footer actions
    const footer = document.createElement('footer');
    footer.className = 'building-card-footer';

    const locateBtn = document.createElement('button');
    locateBtn.type = 'button';
    locateBtn.className = 'hud-button building-card-action';
    locateBtn.textContent = 'Center View';
    locateBtn.title = 'Center camera on building';
    locateBtn.addEventListener('click', () => {
      const b = this.getSelectedBuilding();
      if (!b) return;
      const { x, z, w, d } = this.callbacks.getBuildingFootprint?.(b)
        ?? { ...b.position, ...getEffectiveSize(b.type, b.orientation, b.farm) };
      this.callbacks.onFocusPosition(x + w / 2, z + d / 2);
    });

    this.moveBtn = document.createElement('button');
    this.moveBtn.type = 'button';
    this.moveBtn.className = 'hud-button building-card-move';
    this.moveBtn.textContent = 'Move';
    this.moveBtn.title = 'Move building to a new location (M)';
    this.moveBtn.addEventListener('click', () => {
      const b = this.getSelectedBuilding();
      if (!b || this.readOnly) return;
      this.resetDemolishConfirm();
      this.hide();
      this.callbacks.onMove(b);
    });

    this.demolishBtn = document.createElement('button');
    this.demolishBtn.type = 'button';
    this.demolishBtn.className = 'hud-button building-card-demolish';
    this.demolishBtn.addEventListener('click', () => this.handleDemolishClick());

    this.designBtn = document.createElement('button');
    this.designBtn.type = 'button';
    this.designBtn.className = 'hud-button building-card-action building-card-design';
    this.designBtn.textContent = 'Edit Design';
    this.designBtn.addEventListener('click', () => {
      const building = this.getSelectedBuilding();
      if (building && !this.readOnly) this.callbacks.onEditDesign?.(building);
    });
    footer.append(locateBtn, this.designBtn, this.moveBtn, this.demolishBtn);

    this.root.append(header, this.alertEl, body, this.statusMsgEl, footer);
    parent.appendChild(this.root);
  }

  private createSection(heading: string): HTMLDivElement {
    const section = document.createElement('section');
    section.className = 'building-card-section';
    const h3 = document.createElement('h3');
    h3.className = 'building-card-section-title';
    h3.textContent = heading;
    const content = document.createElement('div');
    content.className = 'building-card-section-content';
    section.append(h3, content);
    return content;
  }

  show(building: PlacedBuilding, state: CityState, utilityReport?: UtilityGridReport | null): void {
    const switched = this.buildingId !== building.id;
    this.buildingId = building.id;
    this.lastState = state;
    if (switched) {
      this.resetDemolishConfirm();
      this.setFeedback('');
    }
    this.root.hidden = false;
    this.refresh(state, utilityReport);
  }

  hide(): void {
    this.buildingId = null;
    this.resetDemolishConfirm();
    this.setFeedback('');
    this.root.hidden = true;
  }

  isVisible(): boolean {
    return !this.root.hidden && this.buildingId !== null;
  }

  getBuildingId(): string | null {
    return this.buildingId;
  }

  setReadOnly(readOnly: boolean): void {
    this.readOnly = readOnly;
    if (this.isVisible() && this.lastState) {
      this.refresh(this.lastState);
    }
  }

  private getSelectedBuilding(): PlacedBuilding | null {
    if (!this.buildingId || !this.lastState) return null;
    return this.lastState.buildings.find(b => b.id === this.buildingId) ?? null;
  }

  refresh(state: CityState, precomputedReport?: UtilityGridReport | null): void {
    this.lastState = state;
    if (!this.buildingId || this.root.hidden) return;
    const building = state.buildings.find(b => b.id === this.buildingId);
    if (!building) {
      this.hide();
      this.callbacks.onClose?.();
      return;
    }

    const utilities = precomputedReport ?? evaluateCityUtilities(state);
    this.renderHeader(building, state, utilities);
    this.renderAlert(building, state);
    this.renderCardData(building, state, utilities);
    this.renderHistoryNote(building, state);
    this.renderUpgrades(building, state);
    const onBridge = isRoad(building.type);
    const work = isUnderConstruction(building, state.clock?.gameTimeMs ?? 0) ? building.construction : undefined;
    for (const el of [this.fleetEl, this.occupancyEl, this.usageEl]) el.parentElement!.hidden = onBridge;
    if (onBridge) {
      // Nobody lives or works on a bridge.
    } else if (work && !work.previousZone) {
      this.fleetEl.textContent = work.queued ? describeQueue(building, state) : 'Opens when construction finishes.';
      this.occupancyEl.textContent = 'Unoccupied during construction.';
      this.usageEl.textContent = 'Awaiting completion.';
    } else {
      const operating = work?.previousZone ? { ...building, ...work.previousZone, density: work.previousZone.density } : building;
      this.renderFleet(operating, state, utilities);
      this.renderOccupancy(operating, state, utilities);
      this.renderUsage(operating, state, utilities);
    }
    this.renderFooter(building);
  }

  private renderHistoryNote(building: PlacedBuilding, state: CityState): void {
    const culture = getCulture(state.cultureId);
    const facts = getFactsForBuilding(culture, building.type);
    const section = this.historyEl.parentElement!;
    if (!facts.length) {
      section.hidden = true;
      return;
    }
    section.hidden = false;
    this.historyEl.replaceChildren();
    for (const fact of facts) {
      const box = document.createElement('div');
      box.className = 'building-history-note';
      const title = document.createElement('div');
      title.className = 'building-history-note-title';
      title.textContent = fact.yearLabel ? `${fact.title} (${fact.yearLabel})` : fact.title;
      const summary = document.createElement('div');
      summary.textContent = fact.summary;
      box.append(title, summary);
      if (this.callbacks.onOpenFact) {
        const link = document.createElement('button');
        link.type = 'button';
        link.className = 'history-fact-chip';
        link.style.marginTop = '6px';
        link.textContent = 'Read in Chronicle →';
        link.addEventListener('click', () => this.callbacks.onOpenFact?.(fact.id));
        box.appendChild(link);
      }
      this.historyEl.appendChild(box);
    }
  }

  private renderHeader(building: PlacedBuilding, state: CityState, utilities: UtilityGridReport): void {
    const def = BUILDING_DEFS[building.type];
    const cat = getBuildingCategoryMeta(building.type);
    const { w, d } = getEffectiveSize(building.type, building.orientation, building.farm);

    const culture = getCulture(state.cultureId);
    const label = getCultureBuildingLabel(building.type, def.label, culture);
    const eraPicture = culture?.buildingOverrides?.[building.type]?.icon;
    const iconUrl = isRasterIconUrl(eraPicture) ? eraPicture : BuildingFactory.getBuildingIcon(building.type);
    this.iconEl.style.backgroundColor = def.color;
    if (iconUrl) {
      this.iconEl.style.backgroundImage = `url(${iconUrl})`;
      this.iconEl.textContent = '';
    } else {
      this.iconEl.style.backgroundImage = '';
      this.iconEl.textContent = cat.icon;
    }

    const bridge = getBridge(state.grid, state.buildings, building);
    this.titleEl.textContent = building.farm
      ? FARM_USES[building.farm.use].label
      : this.callbacks.getDesignName?.(building) ?? (bridge ? `${label} Bridge` : label);

    const subParts = [bridge ? `${bridge.cells}-tile span` : cat.label];
    if (building.farm) {
      const acres = w * d * TERRAIN_SAMPLE_METRES ** 2 / 4046.8564224;
      subParts.push(`${w}×${d} tiles`, `${acres.toFixed(1)} acres`);
    } else if (isZone(building.type)) {
      const densityLabel = (building.density ?? ZoneDensity.MEDIUM);
      subParts[0] = `${densityLabel.charAt(0).toUpperCase() + densityLabel.slice(1)} Density`;
      const lvl = building.developmentLevel ?? 0;
      subParts.push(lvl > 0 ? `Level ${lvl}/3` : 'Empty Lot');
    } else {
      subParts.push(`${w}×${d}`);
      const upgradeLvl = bridge ? bridge.level : getEffectiveUpgradeLevel(building);
      if (upgradeLvl > 0) {
        subParts.push(`Tier ${upgradeLvl}/${MAX_BUILDING_UPGRADE_LEVEL}`);
      }
      const pumpCfg = UTILITY_PUMP_LEVELS[building.type];
      if (pumpCfg) {
        subParts.push(`Power Lv ${getEffectivePumpLevel(building)}/${pumpCfg.maxLevel}`);
      }
    }
    subParts.push(`(${building.position.x}, ${building.position.z})`);
    this.subtitleEl.textContent = subParts.join(' · ');

    // Operational status badge
    const activeEm = (state.emergencies ?? []).find(e => e.buildingId === building.id);
    const uStatus = utilities.buildings.get(building.id);
    const fleetCfg = SERVICE_BUILDING_FLEETS[building.type];
    const roadConnected = building.farm
      ? !!getOperatingFarmEntrance(state, building, new Map(state.buildings.map(b => [b.id, b])))
      : hasRoadFrontage(state, building);
    const vehicleAccess = hasVehicleAccess(state, building);
    const noAccessText = roadConnected ? 'Unconnected Road' : 'No Road Access';

    let badgeText = 'Operational';
    let badgeTone: 'ok' | 'warn' | 'alert' | 'muted' = 'ok';

    if (isUnderConstruction(building, state.clock?.gameTimeMs ?? 0)) {
      badgeText = building.construction?.queued ? 'Waiting for a crew'
        : building.construction?.crewPending ? 'Waiting for construction crew'
        : building.construction?.previousZone ? 'Expansion underway' : 'Under construction';
      badgeTone = 'muted';
    } else if (activeEm) {
      badgeText = building.blastFire?.collapsing ? 'Collapsing' : activeEm.respondingAtTick !== undefined ? 'Responding' : 'Emergency!';
      badgeTone = 'alert';
    } else if (isZone(building.type) && (building.developmentLevel ?? 0) === 0) {
      badgeText = roadConnected ? 'Developing' : 'Needs Road';
      badgeTone = roadConnected ? 'muted' : 'warn';
    } else if (building.farm && !roadConnected) {
      badgeText = 'No Road Access';
      badgeTone = 'warn';
    } else if (building.type === BuildingType.TRANS_BUS_DEPOT) {
      const lines = (state.busLines ?? []).filter(l => l.startDepotId === building.id || l.endDepotId === building.id);
      if (!vehicleAccess) { badgeText = noAccessText; badgeTone = 'warn'; }
      else if (!lines.length) { badgeText = 'No Bus Lines'; badgeTone = 'muted'; }
    } else if (fleetCfg && getEffectiveFleetSize(building) === 0) {
      badgeText = 'Fleet Suspended';
      badgeTone = 'warn';
    } else if (fleetCfg && !vehicleAccess) {
      badgeText = noAccessText;
      badgeTone = 'warn';
    } else if (isRoad(building.type)) {
      badgeText = 'Open';
    } else if (isWaterFacilityBuilding(building.type)) {
      const ps = utilities.waterPipeState.get(building.id);
      if (ps === 'dry') { badgeText = 'Dry / Offline'; badgeTone = 'alert'; }
      else if (ps === 'low_pressure') { badgeText = 'Low Pressure'; badgeTone = 'warn'; }
    } else if (isSewageFacilityBuilding(building.type)) {
      const ss = utilities.sewagePipeState.get(building.id);
      if (ss === 'disconnected') { badgeText = 'Offline'; badgeTone = 'alert'; }
      else if (ss === 'backed_up') { badgeText = 'Overloaded'; badgeTone = 'warn'; }
    } else if (uStatus) {
      if (uStatus.efficiency <= 0.05) { badgeText = 'Offline'; badgeTone = 'alert'; }
      else if (uStatus.efficiency < 0.9) { badgeText = `${Math.round(uStatus.efficiency * 100)}% Eff.`; badgeTone = 'warn'; }
    }

    this.statusBadgeEl.textContent = badgeText;
    this.statusBadgeEl.dataset.tone = badgeTone;
  }

  private renderAlert(building: PlacedBuilding, state: CityState): void {
    const em = (state.emergencies ?? []).find(e => e.buildingId === building.id);
    if (!em) {
      this.alertEl.hidden = true;
      return;
    }
    this.alertEl.hidden = false;
    const icon = { robbery: '🚨', fire: '🔥', medical: '🚑', sewage_overflow: '☣️' }[em.kind];
    const ticksLeft = Math.max(0, em.deadlineTick - state.tick);
    const statusLine = em.source === 'blast'
      ? building.blastFire?.collapsing ? 'The structure is collapsing. Crews can no longer save it.'
        : em.respondingAtTick !== undefined ? 'Firefighters are on scene. Extinguishing the fire saves the building but leaves structural damage.'
          : 'An available fire engine needs road access to reach this building before it collapses.'
      : em.respondingAtTick !== undefined ? 'Emergency crew is on scene resolving the incident.'
        : `Unit needed within ~${Math.round(ticksLeft * TICK_INTERVAL_MS / 1000)}s before severe damage!`;
    this.alertEl.innerHTML = `
      <strong>${icon} ${EMERGENCY_LABELS[em.kind]}</strong>
      <span>${statusLine}</span>
    `;
  }

  private renderCardData(building: PlacedBuilding, state: CityState, utilities: UtilityGridReport): void {
    const def = BUILDING_DEFS[building.type];
    const paidCost = getBuildingTotalInvestedCost(building) + getBridgeUpgradeSpend(state.grid, building);
    const maint = getBuildingMaintenance(building);
    const baseMaint = def.effects.maintenance ?? 0;
    const upgradedBaseMaint = Math.round(baseMaint * getUpgradeUpkeepMultiplier(building) * 10) / 10;
    const upgradeMaintDelta = Math.round((upgradedBaseMaint - baseMaint) * 10) / 10;

    let happiness = (def.effects.happiness ?? 0) + getUpgradeHappinessBonus(building);
    if (isZone(building.type) && (building.developmentLevel ?? 0) > 0) {
      happiness += getZoneLevelDef(building.type as ZoneType, building.density, building.developmentLevel!).happiness;
    }

    const { w, d } = this.callbacks.getBuildingFootprint?.(building)
      ?? getEffectiveSize(building.type, building.orientation, building.farm);
    const pumpCfg = UTILITY_PUMP_LEVELS[building.type];
    const pumpMaintDelta = pumpCfg
      ? (getEffectivePumpLevel(building) - pumpCfg.defaultLevel) * pumpCfg.upkeepPerLevel
      : 0;
    const fleetMaintDelta = Math.round((maint - upgradedBaseMaint - pumpMaintDelta) * 10) / 10;
    const deltaNotes: string[] = [];
    if (upgradeMaintDelta !== 0) deltaNotes.push(`+${formatYearly(upgradeMaintDelta)} upgrade`);
    if (fleetMaintDelta !== 0) deltaNotes.push(`${fleetMaintDelta > 0 ? '+' : ''}${formatYearly(fleetMaintDelta)} fleet`);
    if (pumpMaintDelta !== 0) deltaNotes.push(`+${formatYearly(pumpMaintDelta)} pump`);
    const MaintNote = deltaNotes.length > 0 ? ` (${deltaNotes.join(', ')})` : '';

    const grid = document.createElement('div');
    grid.className = 'building-stat-grid';
    const cells: Array<[string, string, string?]> = [
      ['Value', `${formatMoney(paidCost)}`],
      ['Upkeep', `${formatYearly(maint)}${MaintNote}`, maint > 0 ? 'warn-soft' : undefined],
      ['Happiness', `${happiness > 0 ? '+' : ''}${happiness}`, happiness > 0 ? 'positive' : happiness < 0 ? 'negative' : undefined],
      ['Footprint', building.parcel ? `${Math.round(building.parcel.area * CELL_METRES * CELL_METRES).toLocaleString()} m² · road lot` : `${w}×${d} (${w * d} tile${w * d === 1 ? '' : 's'})`],
    ];
    for (const [label, val, cls] of cells) {
      const item = document.createElement('div');
      item.className = 'building-stat-box';
      item.innerHTML = `<span class="building-stat-label">${label}</span><strong class="building-stat-val ${cls ?? ''}">${val}</strong>`;
      grid.appendChild(item);
    }

    this.cardDataEl.replaceChildren(grid);

    // Zone growth hint or Maslow service contribution tags
    if (building.farm) {
      const { use, w, d } = building.farm;
      const note = document.createElement('div');
      note.className = 'building-card-note';
      const food = getFoodBalance(state, utilities);
      const season = CROP_SEASONS[getCropSeason(state.clock.gameDay)];
      const seasonText = use === 'crops' ? `${season.label} · ${season.stage} · ${Math.round(season.yield * 100)}% seasonal yield. ` : '';
      const accessHint = getOperatingFarmEntrance(state, building, new Map(state.buildings.map(b => [b.id, b])))
        ? '' : 'Connect a road to the parcel edge to activate this farm. ';
      note.textContent = `${accessHint}${seasonText}Town food per tick · ${food.produced} produced · ${food.demand} demand · ${food.railExports} by rail · ${food.roadExports} by road`;
      this.cardDataEl.appendChild(note);
      const change = this.callbacks.onFarmUse;
      if (!this.readOnly && change) {
        const { x, z } = building.position;
        const positions = Array.from({ length: w * d }, (_, i) => ({ x: x + i % w, z: z + Math.floor(i / w) }));
        const choices = document.createElement('div');
        choices.className = 'building-stat-grid';
        for (const next of Object.keys(FARM_USES) as FarmUse[]) {
          if (next === use) continue;
          const quote = quoteFarmParcel(state, positions, next, this.callbacks.isUnlimitedMoney?.());
          const choice = document.createElement('button');
          choice.type = 'button';
          choice.className = 'building-stat-box farm-use-choice';
          choice.textContent = FARM_USES[next].label;
          choice.disabled = !quote.valid;
          choice.title = quote.valid ? formatMoney(quote.cost) : quote.reason;
          const detail = document.createElement('small');
          detail.className = 'building-stat-label';
          detail.textContent = choice.title;
          choice.appendChild(detail);
          choice.addEventListener('click', () => change(positions, next));
          choices.appendChild(choice);
        }
        const label = document.createElement('div');
        label.className = 'building-card-note';
        label.textContent = 'Change farm use';
        this.cardDataEl.append(label, choices);
      }
    } else if (isZone(building.type)) {
      const level = building.developmentLevel ?? 0;
      const note = document.createElement('div');
      note.className = 'building-card-note';
      if (level >= 3) {
        note.textContent = 'Maximum development level (Level 3) reached.';
      } else {
        const nextLevel = level + 1;
        const reqHappiness = getZoneLevelHappinessRequirement(nextLevel);
        const roadOk = hasRoadFrontage(state, building);
        if (!roadOk) {
          note.textContent = 'Connect an adjacent road so builders can develop this lot.';
        } else if (Math.round(state.resources.happiness) < reqHappiness) {
          note.textContent = `Next upgrade (Level ${nextLevel}) requires ${reqHappiness}% city happiness (currently ${Math.round(state.resources.happiness)}%).`;
        } else if (nextLevel === 2) {
          note.textContent = 'Next upgrade (Level 2) requires Electricity & Water supply plus zone demand.';
        } else if (nextLevel === 3) {
          note.textContent = 'Next upgrade (Level 3) requires Electricity, Water & Sewage drainage plus strong demand.';
        } else {
          note.textContent = 'Ready to develop when zone demand rises.';
        }
      }
      this.cardDataEl.appendChild(note);
    } else {
      const reaches = computeBuildingServiceReach(state, building, utilities);
      if (reaches.length > 0) {
        const tags = document.createElement('div');
        tags.className = 'building-tag-list';
        for (const r of reaches) {
          const pill = document.createElement('span');
          pill.className = 'building-tag';
          pill.textContent = `${MASLOW_LABELS[r.need]} +${Math.round(r.quality * r.factor)} (cap ${r.effectiveCapacity})`;
          tags.appendChild(pill);
        }
        const lineService = computeDepotLineService(state, building);
        if (lineService.lines > 0) {
          const pill = document.createElement('span');
          pill.className = 'building-tag';
          pill.textContent = `Bus lines +${Math.round(lineService.quality)} (cap ${lineService.capacity})`;
          tags.appendChild(pill);
        }
        this.cardDataEl.appendChild(tags);
      }
    }
  }

  private formatUpgradeDeltas(building: PlacedBuilding, tier: BuildingUpgradeTier, prevMult: number, prevUpkeepMult: number, prevHappinessBonus: number): string[] {
    const def = BUILDING_DEFS[building.type];
    const deltas: string[] = [];

    if (def.effects.powerGenerationMW) {
      const diff = def.effects.powerGenerationMW * (tier.outputMultiplier - prevMult);
      if (diff > 0) deltas.push(`+${formatPower(diff)}`);
    }
    if (building.type === BuildingType.ENERGY_SUBSTATION) {
      deltas.push('+2 tiles reach');
    }
    const tierLevel = getBuildingUpgradeTiers(building.type).indexOf(tier) + 1;
    if (tierLevel > 0) {
      const radiusDiff = getServiceRadiusAtLevel(building.type, tierLevel) - getServiceRadiusAtLevel(building.type, tierLevel - 1);
      if (radiusDiff > 0) deltas.push(`+${radiusDiff} tiles radius`);
    }
    if (def.effects.waterSupplyM3) {
      const pumpMult = getPumpCapacityMultiplier(building);
      const diff = Math.round(def.effects.waterSupplyM3 * pumpMult * (tier.outputMultiplier - prevMult));
      if (diff > 0) deltas.push(`+${diff.toLocaleString()} m³/h`);
    }
    if (def.effects.sewageCapacityM3) {
      const pumpMult = getPumpCapacityMultiplier(building);
      const diff = Math.round(def.effects.sewageCapacityM3 * pumpMult * (tier.outputMultiplier - prevMult));
      if (diff > 0) deltas.push(`+${diff.toLocaleString()} m³/h`);
    }
    if (def.effects.maslowContributions && def.effects.maslowContributions.length > 0) {
      const primary = def.effects.maslowContributions[0];
      const pumpMult = (isWaterFacilityBuilding(building.type) || isSewageFacilityBuilding(building.type))
        ? getPumpCapacityMultiplier(building)
        : 1;
      let diff = Math.round(primary.capacityServed * pumpMult * (tier.outputMultiplier - prevMult));
      if (building.type === BuildingType.TRANS_BUS_DEPOT) {
        // The depot's own share, plus every bus of the lines it runs.
        const buses = (this.lastState?.busLines ?? [])
          .filter(l => l.startDepotId === building.id)
          .reduce((n, l) => n + l.buses, 0);
        diff = Math.round((primary.capacityServed * BUS_DEPOT_STANDALONE_SHARE + buses * BUS_RIDERS_PER_BUS) * (tier.outputMultiplier - prevMult));
      }
      if (diff > 0) deltas.push(`+${diff.toLocaleString()} served`);
    }
    if (def.effects.jobs) {
      const diff = Math.round(def.effects.jobs * tier.outputMultiplier) - Math.round(def.effects.jobs * prevMult);
      if (diff > 0) deltas.push(`+${diff} jobs`);
    }
    const happyDiff = tier.happinessBonus - prevHappinessBonus;
    if (happyDiff > 0) {
      deltas.push(`+${happyDiff} happiness`);
    }
    const baseMaint = def.effects.maintenance ?? 0;
    if (baseMaint > 0) {
      const beforeM = Math.round(baseMaint * prevUpkeepMult * 10) / 10;
      const afterM = Math.round(baseMaint * tier.upkeepMultiplier * 10) / 10;
      const diffM = Math.round((afterM - beforeM) * 10) / 10;
      if (diffM > 0) deltas.push(`+${formatYearly(diffM)}`);
    }
    return deltas;
  }

  private renderUpgrades(building: PlacedBuilding, state: CityState): void {
    const section = this.upgradesEl.parentElement!;
    const bridge = getBridge(state.grid, state.buildings, building);
    section.querySelector('.building-card-section-title')!.textContent = bridge ? 'Bridge' : 'Upgrades';
    if (bridge) {
      section.hidden = false;
      this.renderBridge(building, bridge, state);
      return;
    }
    if (!isUpgradableBuilding(building.type)) {
      section.hidden = true;
      this.upgradesEl.replaceChildren();
      return;
    }

    section.hidden = false;
    this.upgradesEl.replaceChildren();

    const tiers = getBuildingUpgradeTiers(building.type);
    const eraTiers = getCulture(state.cultureId)?.buildingOverrides?.[building.type]?.upgrades;
    const currentLevel = getEffectiveUpgradeLevel(building);
    const nextTier = getNextUpgradeTier(building);

    const headerRow = document.createElement('div');
    headerRow.className = 'building-upgrade-summary';
    headerRow.innerHTML = `
      <span>Facility Tier</span>
      <strong class="${currentLevel >= MAX_BUILDING_UPGRADE_LEVEL ? 'positive' : ''}">${currentLevel} / ${MAX_BUILDING_UPGRADE_LEVEL}${currentLevel >= MAX_BUILDING_UPGRADE_LEVEL ? ' · Maxed' : ''}</strong>
    `;
    this.upgradesEl.appendChild(headerRow);

    const list = document.createElement('div');
    list.className = 'building-upgrade-list';

    for (let i = 0; i < tiers.length; i++) {
      const tier = tiers[i];
      const { name, description } = eraTiers?.[i] ?? tier;
      const unlocked = currentLevel >= tier.tier;
      const isNext = nextTier?.tier === tier.tier;
      const prevTier = i > 0 ? tiers[i - 1] : null;
      const prevMult = prevTier?.outputMultiplier ?? 1;
      const prevUpkeepMult = prevTier?.upkeepMultiplier ?? 1;
      const prevHappy = prevTier?.happinessBonus ?? 0;
      const cost = getUpgradeTierCost(building.type, tier.tier);
      const deltas = this.formatUpgradeDeltas(building, tier, prevMult, prevUpkeepMult, prevHappy);

      const item = document.createElement('div');
      item.className = `building-upgrade-item ${unlocked ? 'unlocked' : isNext ? 'next' : 'locked'}`;

      const top = document.createElement('div');
      top.className = 'building-upgrade-top';

      const nameWrap = document.createElement('div');
      nameWrap.className = 'building-upgrade-name';
      const badge = document.createElement('span');
      badge.className = 'building-upgrade-tier-badge';
      badge.textContent = unlocked ? '✓' : `T${tier.tier}`;
      const title = document.createElement('strong');
      title.textContent = name;
      nameWrap.append(badge, title);

      const statusEl = document.createElement('span');
      statusEl.className = 'building-upgrade-status';
      if (unlocked) {
        statusEl.textContent = 'Installed';
      } else if (isNext) {
        statusEl.textContent = `${formatMoney(cost)}`;
      } else {
        statusEl.textContent = `Tier ${tier.tier} · ${formatMoney(cost)}`;
      }
      top.append(nameWrap, statusEl);
      item.appendChild(top);

      if (isNext || unlocked) {
        const desc = document.createElement('div');
        desc.className = 'building-upgrade-desc';
        desc.textContent = description;
        item.appendChild(desc);
      }

      if (deltas.length > 0 && (isNext || !unlocked)) {
        const meta = document.createElement('div');
        meta.className = 'building-upgrade-deltas';
        for (const d of deltas) {
          const chip = document.createElement('span');
          chip.className = `building-upgrade-chip ${d.startsWith('+$') ? 'cost' : 'gain'}`;
          chip.textContent = d;
          meta.appendChild(chip);
        }
        item.appendChild(meta);
      }

      if (isNext && !this.readOnly) {
        const canAfford = state.resources.money >= cost;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `hud-button building-upgrade-btn${canAfford ? '' : ' low-funds'}`;
        btn.disabled = this.busyUpgrade;
        btn.textContent = this.busyUpgrade
          ? 'Upgrading…'
          : `Upgrade to ${name} · ${formatMoney(cost)}`;
        btn.addEventListener('click', () => void this.purchaseUpgrade(building.id, name));
        item.appendChild(btn);
      }

      list.appendChild(item);
    }

    this.upgradesEl.appendChild(list);
  }

  /** Style, paint and upgrades, which all apply to the whole bridge. */
  private renderBridge(building: PlacedBuilding, bridge: Bridge, state: CityState): void {
    const locked = this.readOnly || this.busyUpgrade;
    const row = (label: string, value: string) => {
      const el = document.createElement('div');
      el.className = 'building-upgrade-summary';
      el.innerHTML = `<span>${label}</span><strong>${value}</strong>`;
      return el;
    };
    const picker = (label: string, className: string) => {
      const el = document.createElement('div');
      el.className = className;
      el.setAttribute('role', 'group');
      el.setAttribute('aria-label', label);
      return el;
    };
    const option = (label: string, active: boolean, look: Partial<BridgeLook>) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.title = label;
      btn.setAttribute('aria-label', label);
      btn.setAttribute('aria-pressed', String(active));
      btn.disabled = locked;
      btn.addEventListener('click', () => {
        if (!active) void this.changeBridge(() => this.callbacks.onStyleBridge?.(building.id, look), `${label} applied to the whole bridge.`);
      });
      return btn;
    };

    const styles = picker('Bridge style', 'bridge-style-list');
    for (const style of BRIDGE_STYLES) {
      const btn = option(BRIDGE_STYLE_LABELS[style], bridge.style === style, { style });
      btn.className = 'hud-button bridge-style-btn';
      btn.innerHTML = `${BRIDGE_STYLE_ICONS[style]}<span>${BRIDGE_STYLE_LABELS[style]}</span>`;
      styles.appendChild(btn);
    }
    const paints = picker('Bridge paint', 'bridge-paint-list');
    for (const paint of BRIDGE_PAINTS) {
      const { label, color } = BRIDGE_PAINT_DEFS[paint];
      const btn = option(label, bridge.paint === paint, { paint });
      btn.className = 'bridge-paint-btn';
      btn.style.backgroundColor = `#${color.toString(16).padStart(6, '0')}`;
      paints.appendChild(btn);
    }

    const list = document.createElement('div');
    list.className = 'building-upgrade-list';
    const next = getNextBridgeUpgrade(state.grid, bridge);
    for (const tier of BRIDGE_UPGRADES) {
      const unlocked = bridge.level >= tier.tier;
      const isNext = next?.tier === tier;
      const cost = isNext ? next.cost : bridge.cells * tier.costPerCell;
      const item = document.createElement('div');
      item.className = `building-upgrade-item ${unlocked ? 'unlocked' : isNext ? 'next' : 'locked'}`;
      item.innerHTML = `
        <div class="building-upgrade-top">
          <div class="building-upgrade-name">
            <span class="building-upgrade-tier-badge">${unlocked ? '✓' : `T${tier.tier}`}</span>
            <strong>${tier.name}</strong>
          </div>
          <span class="building-upgrade-status">${unlocked ? 'Installed' : formatMoney(cost)}</span>
        </div>
        ${unlocked || isNext ? `<div class="building-upgrade-desc">${tier.description}</div>` : ''}
        ${unlocked ? '' : `<div class="building-upgrade-deltas">
          <span class="building-upgrade-chip gain">+${Math.round((tier.speedMultiplier - 1) * 100)}% traffic speed</span>
          <span class="building-upgrade-chip cost">+${Math.round((tier.upkeepMultiplier - 1) * 100)}% upkeep</span>
        </div>`}
      `;
      if (isNext && !this.readOnly) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `hud-button building-upgrade-btn${state.resources.money >= cost ? '' : ' low-funds'}`;
        btn.disabled = this.busyUpgrade;
        btn.textContent = `Upgrade whole bridge · ${formatMoney(cost)}`;
        btn.addEventListener('click', () => void this.changeBridge(
          () => this.callbacks.onUpgradeBridge?.(building.id), `Upgraded: ${tier.name} installed.`,
        ));
        item.appendChild(btn);
      }
      list.appendChild(item);
    }

    this.upgradesEl.replaceChildren(
      row('Span over water', `${bridge.cells} tile${bridge.cells === 1 ? '' : 's'}`),
      row('Style', BRIDGE_STYLE_LABELS[bridge.style]), styles,
      row('Paint', BRIDGE_PAINT_DEFS[bridge.paint].label), paints,
      row('Bridge Tier', `${bridge.level} / ${BRIDGE_UPGRADES.length}${next ? '' : ' · Maxed'}`), list,
    );
  }

  private async changeBridge(
    send: () => Promise<{ success: boolean; error?: string }> | undefined, done: string,
  ): Promise<void> {
    if (this.busyUpgrade || this.readOnly) return;
    this.busyUpgrade = true;
    if (this.lastState) this.refresh(this.lastState);
    try {
      const res = await send();
      this.setFeedback(res?.success ? done : res?.error ?? 'Could not change the bridge', !res?.success);
    } catch {
      this.setFeedback('Could not reach city host.', true);
    } finally {
      this.busyUpgrade = false;
      if (this.lastState) this.refresh(this.lastState);
    }
  }

  private renderRailSection(building: PlacedBuilding, state: CityState, utilities: UtilityGridReport): void {
    const rStatus = this.callbacks.getRailStatus?.(building.id);
    if (!rStatus) return;
    const info = rStatus.networkInfo;

    const summary = document.createElement('div');
    summary.className = 'fleet-control-row';
    const badges: string[] = [];
    if (info?.connected) {
      badges.push(`${info.connectedTrackCount} track tiles`);
      if (info.reachableStations > 0) badges.push(`${info.reachableStations} station${info.reachableStations === 1 ? '' : 's'} linked`);
      if (info.hasEdgeConnection) badges.push('Inter-City Line');
      if (info.electrified) badges.push('⚡ Electrified');
    } else {
      badges.push('No track connected');
    }
    const served = rStatus.servedBy.map(k => TRAIN_KIND_LABELS[k].replace(' Train', '')).join(', ');
    summary.innerHTML = `
      <div class="fleet-control-meta">
        <strong>🚆 ${rStatus.stationName ?? 'Rail Line'} (${rStatus.trains.length} train${rStatus.trains.length === 1 ? '' : 's'})</strong>
        <small>${badges.join(' · ')}</small>
        ${served ? `<small>Served by: ${served}</small>` : ''}
      </div>
    `;
    if (rStatus.canDispatch && this.callbacks.onDispatchTrain && !this.readOnly) {
      const dispatchBtn = document.createElement('button');
      dispatchBtn.type = 'button';
      dispatchBtn.className = 'hud-button fleet-action-btn';
      dispatchBtn.textContent = 'Dispatch Train';
      dispatchBtn.addEventListener('click', () => {
        const ok = this.callbacks.onDispatchTrain?.(building.id) ?? false;
        this.setFeedback(ok ? 'Train dispatched onto rail line.' : 'No reachable destination on this rail line.');
        this.refresh(state);
      });
      summary.appendChild(dispatchBtn);
    }
    this.fleetEl.appendChild(summary);

    if (building.type === BuildingType.RAIL_FREIGHT_YARD) {
      const yard = getFoodBalance(state, utilities, true).freightYards.find(y => y.id === building.id);
      if (yard) {
        const cargo = document.createElement('div');
        cargo.className = 'building-card-note';
        cargo.textContent = !yard.roadAccess ? 'Farm freight needs a road alongside the yard.'
          : !yard.outboundTrack ? 'Connect the yard to a railway that leaves the map to export farm surplus.'
          : `Farm freight · ${yard.shipped} / ${yard.capacity} food units per tick`;
        this.fleetEl.appendChild(cargo);
      }
    }

    if (!info?.connected) {
      const warn = document.createElement('div');
      warn.className = 'building-card-note warn';
      warn.textContent = 'Lay Railroad Track or Electrified Rail from the Rail toolbar into either end of this facility’s track row.';
      this.fleetEl.appendChild(warn);
      return;
    }

    if (info.reachableStations === 0 && !info.hasEdgeConnection) {
      const note = document.createElement('div');
      note.className = 'building-card-note';
      note.textContent = 'Connect this line to another Train Station, Depot, Freight Yard, or the map edge to start train service.';
      this.fleetEl.appendChild(note);
      return;
    }

    const list = document.createElement('div');
    list.className = 'fleet-unit-list';
    if (rStatus.trains.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'fleet-unit-standby';
      empty.textContent = 'Track clear — awaiting next scheduled train.';
      list.appendChild(empty);
    } else {
      const phaseLabel = (p: TrainPhase) => (p === 'boarding' ? 'Boarding' : p === 'departing' ? 'Departing' : 'In Transit');
      for (const train of rStatus.trains) {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'fleet-unit-row';
        row.dataset.tone = train.phase === 'boarding' ? 'ok' : 'muted';
        row.title = 'Click to locate train on tracks';
        const icon = train.kind === 'freight' ? '🚂' : train.kind === 'express' ? '🚄' : '🚆';
        row.innerHTML = `
          <span class="fleet-unit-id">${icon} ${TRAIN_KIND_LABELS[train.kind]} #${train.id}</span>
          <span class="fleet-unit-state">${phaseLabel(train.phase)} · ${train.destinationName}</span>
        `;
        row.addEventListener('click', () => this.callbacks.onFocusPosition(train.x, train.z));
        list.appendChild(row);
      }
    }
    this.fleetEl.appendChild(list);
  }

  private renderFleet(building: PlacedBuilding, state: CityState, utilities: UtilityGridReport): void {
    this.fleetEl.replaceChildren();
    const title = this.fleetEl.parentElement?.querySelector('.building-card-section-title');
    if (title) title.textContent = building.type === BuildingType.TRANS_BUS_DEPOT ? 'Bus Lines' : 'Fleet Management';
    const fleetCfg = SERVICE_BUILDING_FLEETS[building.type];

    if (drawsProtests(building.type)) this.renderProtest(building, state);
    const worshipSite = resolveWorshipSite(building.type, getCulture(state.cultureId));
    if (worshipSite) this.renderWorship(building, state, worshipSite.gatheringLabel);

    // 0. Rail Network Telemetry (Train Station, Train Depot, Freight Yard)
    if (isRailStation(building.type)) {
      this.renderRailSection(building, state, utilities);
      if (!fleetCfg) return;
    }

    // Bus depots run bus lines instead of a roaming fleet.
    if (building.type === BuildingType.TRANS_BUS_DEPOT) {
      this.renderBusLines(building, state);
      return;
    }

    // 1. Road Service Fleet Depot (Police, Fire, Health, Sanitation, Transit)
    if (fleetCfg) {
      const depotStatus = this.callbacks.getDepotStatus(building.id);
      const configured = getEffectiveFleetSize(building);
      const deployedCount = depotStatus.vehicles.length;
      const standbyCount = Math.max(0, configured - deployedCount);
      const vIcon = VEHICLE_ICONS[fleetCfg.kind] ?? '🚐';

      // Stepper row
      const controlRow = document.createElement('div');
      controlRow.className = 'fleet-control-row';

      const meta = document.createElement('div');
      meta.className = 'fleet-control-meta';
      meta.innerHTML = `
        <strong>${vIcon} ${fleetCfg.pluralLabel}</strong>
        <small>${deployedCount} deployed · ${standbyCount} standby (max ${fleetCfg.maxFleet})</small>
      `;

      const stepper = document.createElement('div');
      stepper.className = 'fleet-stepper';

      const minusBtn = document.createElement('button');
      minusBtn.type = 'button';
      minusBtn.className = 'hud-button fleet-step-btn';
      minusBtn.textContent = '−';
      minusBtn.title = `Remove 1 ${fleetCfg.unitLabel} (-${formatYearly(fleetCfg.upkeepPerUnit)})`;
      minusBtn.disabled = this.readOnly || this.busyFleet || configured <= 0;
      minusBtn.addEventListener('click', () => void this.changeFleetSize(building.id, configured - 1));

      const countEl = document.createElement('span');
      countEl.className = 'fleet-step-value';
      countEl.textContent = `${configured}`;

      const plusBtn = document.createElement('button');
      plusBtn.type = 'button';
      plusBtn.className = 'hud-button fleet-step-btn';
      plusBtn.textContent = '+';
      plusBtn.title = `Add 1 ${fleetCfg.unitLabel} (+${formatYearly(fleetCfg.upkeepPerUnit)})`;
      plusBtn.disabled = this.readOnly || this.busyFleet || configured >= fleetCfg.maxFleet;
      plusBtn.addEventListener('click', () => void this.changeFleetSize(building.id, configured + 1));

      stepper.append(minusBtn, countEl, plusBtn);
      controlRow.append(meta, stepper);
      this.fleetEl.appendChild(controlRow);

      if (!depotStatus.hasRoadAccess && !hasVehicleAccess(state, building)) {
        const warn = document.createElement('div');
        warn.className = 'building-card-note warn';
        warn.textContent = hasRoadFrontage(state, building)
          ? '⚠️ This building is on an unconnected road. Join it to the road network so vehicles can leave.'
          : '⚠️ Place a street, avenue, or highway adjacent to this building so vehicles can exit the bay.';
        this.fleetEl.appendChild(warn);
        return;
      }

      // Dispatch / Recall action buttons
      const actions = document.createElement('div');
      actions.className = 'fleet-action-row';

      const dispatchBtn = document.createElement('button');
      dispatchBtn.type = 'button';
      dispatchBtn.className = 'hud-button fleet-action-btn';
      dispatchBtn.textContent = `Dispatch ${fleetCfg.unitLabel}`;
      dispatchBtn.disabled = this.readOnly || standbyCount <= 0 || !depotStatus.hasRoadAccess;
      dispatchBtn.addEventListener('click', () => {
        const ok = this.callbacks.onDispatchVehicle(building.id);
        this.setFeedback(ok ? `${fleetCfg.unitLabel} dispatched onto road network.` : 'Driveway busy or no reachable road destination.');
        this.refresh(state);
      });

      const canRecall = depotStatus.vehicles.some(v => !v.emergencyId && v.state !== 'returning');
      const recallBtn = document.createElement('button');
      recallBtn.type = 'button';
      recallBtn.className = 'hud-button fleet-action-btn';
      recallBtn.textContent = 'Recall Patrols';
      recallBtn.disabled = this.readOnly || !canRecall;
      recallBtn.addEventListener('click', () => {
        const n = this.callbacks.onRecallVehicles(building.id);
        this.setFeedback(n > 0 ? `Recalled ${n} unit${n === 1 ? '' : 's'} to base.` : 'No patrolling units to recall.');
        this.refresh(state);
      });

      actions.append(dispatchBtn, recallBtn);
      this.fleetEl.appendChild(actions);

      // Live unit roster
      const list = document.createElement('div');
      list.className = 'fleet-unit-list';
      if (configured === 0) {
        const empty = document.createElement('div');
        empty.className = 'fleet-unit-empty';
        empty.textContent = 'Fleet grounded (0 units). Press + to commission vehicles.';
        list.appendChild(empty);
      } else {
        for (const v of depotStatus.vehicles) {
          const st = formatVehicleState(v);
          const row = document.createElement('button');
          row.type = 'button';
          row.className = 'fleet-unit-row';
          row.dataset.tone = st.tone;
          row.title = 'Click to follow unit on map';
          row.innerHTML = `
            <span class="fleet-unit-id">${vIcon} Unit #${v.id}</span>
            <span class="fleet-unit-state">${st.label}</span>
          `;
          row.addEventListener('click', () => this.callbacks.onFocusPosition(v.x, v.z));
          list.appendChild(row);
        }
        if (standbyCount > 0) {
          const standbyRow = document.createElement('div');
          standbyRow.className = 'fleet-unit-standby';
          const nextSec = Math.ceil(depotStatus.nextDispatchInSec);
          standbyRow.textContent = `${standbyCount} ${standbyCount === 1 ? 'unit' : 'units'} parked in bay` +
            (state.clock.speed > 0 && nextSec > 0 ? ` · next patrol ~${nextSec}s` : '');
          list.appendChild(standbyRow);
        }
      }
      this.fleetEl.appendChild(list);
      return;
    }

    // 2. Maritime / Waterfront Fleet & Berths
    if (canDockBoats(building.type)) {
      const mStatus = this.callbacks.getMaritimeStatus(building.id);
      const summary = document.createElement('div');
      summary.className = 'fleet-control-row';
      const allowedNames = mStatus.allowedKinds.map(k => BOAT_LABELS[k]).join(', ') || 'Maritime Vessels';
      summary.innerHTML = `
        <div class="fleet-control-meta">
          <strong>⚓ Harbor Berths (${mStatus.occupiedBerths} / ${mStatus.totalBerths} active)</strong>
          <small>${allowedNames}</small>
        </div>
      `;
      if (mStatus.totalBerths > mStatus.occupiedBerths && !this.readOnly) {
        const callBtn = document.createElement('button');
        callBtn.type = 'button';
        callBtn.className = 'hud-button fleet-action-btn';
        callBtn.textContent = 'Call Vessel';
        callBtn.addEventListener('click', () => {
          const ok = this.callbacks.onDispatchVessel(building.id);
          this.setFeedback(ok ? 'Inbound vessel routed to berth.' : 'No open water channel available right now.');
          this.refresh(state);
        });
        summary.appendChild(callBtn);
      }
      this.fleetEl.appendChild(summary);

      if (mStatus.totalBerths === 0) {
        const warn = document.createElement('div');
        warn.className = 'building-card-note warn';
        warn.textContent = 'Needs open navigable water frontage (at least 12 connected water tiles) for vessels to dock.';
        this.fleetEl.appendChild(warn);
        return;
      }

      const list = document.createElement('div');
      list.className = 'fleet-unit-list';
      if (mStatus.vessels.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'fleet-unit-standby';
        empty.textContent = 'All berths open — awaiting next scheduled vessel.';
        list.appendChild(empty);
      } else {
        for (const vessel of mStatus.vessels) {
          const row = document.createElement('button');
          row.type = 'button';
          row.className = 'fleet-unit-row';
          row.dataset.tone = vessel.phase === 'docked' ? 'ok' : 'muted';
          row.title = 'Click to locate vessel on water';
          row.innerHTML = `
            <span class="fleet-unit-id">${BOAT_ICONS[vessel.kind]} ${BOAT_LABELS[vessel.kind]} #${vessel.id}</span>
            <span class="fleet-unit-state">${formatBoatPhase(vessel.phase)}</span>
          `;
          row.addEventListener('click', () => this.callbacks.onFocusPosition(vessel.x, vessel.z));
          list.appendChild(row);
        }
      }
      this.fleetEl.appendChild(list);
      return;
    }

    // 3. Fire Helicopter Pad (Aerial Fleet)
    if (building.type === BuildingType.FIRE_HELICOPTER) {
      const info = document.createElement('div');
      info.className = 'building-card-note';
      info.textContent = '🚁 Aerial Response Unit stationed on pad · Provides high-reach city safety coverage.';
      this.fleetEl.appendChild(info);
      return;
    }

    // 4. Non-depot buildings: Show Road Access & Municipal Fleet Coverage
    const roadOk = hasVehicleAccess(state, building);
    const accessRow = document.createElement('div');
    accessRow.className = 'building-kv-row';
    accessRow.innerHTML = `
      <span>Road Network Access</span>
      <strong class="${roadOk ? 'positive' : 'warn-soft'}">${roadOk ? 'Connected' : 'Unconnected'}</strong>
    `;
    this.fleetEl.appendChild(accessRow);

    const services: Array<[string, string, boolean]> = [
      ['🚓 Police', 'robbery', roadOk && hasOperationalResponder(state, 'robbery')],
      ['🚒 Fire', 'fire', roadOk && hasOperationalResponder(state, 'fire')],
      ['🚑 Medical', 'medical', roadOk && hasOperationalResponder(state, 'medical')],
      ['🚛 Sanitation', 'sewage_overflow', roadOk && hasOperationalResponder(state, 'sewage_overflow')],
    ];
    const coverage = document.createElement('div');
    coverage.className = 'building-tag-list';
    for (const [label, , covered] of services) {
      const chip = document.createElement('span');
      chip.className = `building-tag ${covered ? 'covered' : 'uncovered'}`;
      chip.textContent = `${label} ${covered ? '✓' : '—'}`;
      coverage.appendChild(chip);
    }
    this.fleetEl.appendChild(coverage);
  }

  /** Government buildings: the demonstration outside, or a button to start one. */
  private renderProtest(building: PlacedBuilding, state: CityState): void {
    const protest = this.callbacks.getProtest?.() ?? null;
    const here = protest?.building === building.id;
    const row = document.createElement('div');
    row.className = 'fleet-control-row';
    const status = here
      ? `Under way · ${protest!.rallying} outside${protest!.protesters > protest!.rallying ? `, ${protest!.protesters - protest!.rallying} on their way` : ''}`
      : protest ? 'One is under way elsewhere in town' : 'All quiet outside';
    row.innerHTML = `
      <div class="fleet-control-meta">
        <strong>📣 Demonstrations</strong>
        <small>${status}</small>
      </div>
    `;
    if (this.callbacks.onStartProtest && !this.readOnly) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hud-button fleet-action-btn';
      btn.textContent = 'Start Demonstration';
      btn.disabled = Boolean(protest);
      btn.addEventListener('click', () => {
        const ok = this.callbacks.onStartProtest?.(building.id) ?? false;
        this.setFeedback(ok
          ? 'Locals are heading over with their placards.'
          : 'Nobody can walk here: it needs a street with sidewalks out front.');
        this.refresh(state);
      });
      row.appendChild(btn);
    }
    this.fleetEl.appendChild(row);
  }

  /** Temples & sacred sites: believers praying outside, and a button to call a gathering. */
  private renderWorship(building: PlacedBuilding, state: CityState, label: string): void {
    const gathering = this.callbacks.getWorship?.() ?? null;
    const atSite = this.callbacks.getWorshippersAt?.(building.id) ?? null;
    const here = gathering?.building === building.id;
    const praying = atSite?.praying ?? (here ? gathering!.praying : 0);
    const believers = atSite?.believers ?? (here ? gathering!.believers : 0);
    const arriving = Math.max(0, believers - praying);

    const row = document.createElement('div');
    row.className = 'fleet-control-row';
    let status: string;
    if (here) {
      status = `${label} under way · ${praying} worshipping${arriving > 0 ? `, ${arriving} arriving` : ''}`;
    } else if (believers > 0) {
      status = `${praying} worshipping${arriving > 0 ? `, ${arriving} on their way` : ''}`;
    } else if (gathering) {
      status = 'A gathering is under way elsewhere in town';
    } else {
      status = 'Quiet sanctuary · believers visit throughout the day';
    }
    row.innerHTML = `
      <div class="fleet-control-meta">
        <strong>🙏 ${label}</strong>
        <small>${status}</small>
      </div>
    `;
    if (this.callbacks.onStartWorship && !this.readOnly) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hud-button fleet-action-btn';
      btn.textContent = 'Call Believers';
      btn.disabled = Boolean(gathering);
      btn.addEventListener('click', () => {
        const ok = this.callbacks.onStartWorship?.(building.id) ?? false;
        this.setFeedback(ok
          ? `Believers are gathering for ${label}.`
          : 'Nobody can walk here: it needs a street with sidewalks out front.');
        this.refresh(state);
      });
      row.appendChild(btn);
    }
    this.fleetEl.appendChild(row);
  }

  private renderOccupancy(building: PlacedBuilding, state: CityState, utilities: UtilityGridReport): void {
    this.occupancyEl.replaceChildren();
    const def = BUILDING_DEFS[building.type];
    const labor = calculateLaborStats(state);
    const staffingRatio = labor.jobs > 0 ? labor.employed / labor.jobs : 0;
    const uEff = utilities.buildings.get(building.id)?.efficiency ?? 1;

    const addOccupancyMeter = (label: string, current: number, capacity: number, unit: string, accent: string, detail?: string) => {
      const pct = capacity > 0 ? Math.min(100, Math.round((current / capacity) * 100)) : 0;
      const block = document.createElement('div');
      block.className = 'building-meter-block';
      block.innerHTML = `
        <div class="building-kv-row">
          <span>${label}</span>
          <strong>${current.toLocaleString()} / ${capacity.toLocaleString()} ${unit} (${pct}%)</strong>
        </div>
        <div class="utility-meter-track">
          <div class="utility-meter-fill" style="width:${pct}%;background:${accent}"></div>
        </div>
      `;
      if (detail) {
        const sub = document.createElement('small');
        sub.className = 'building-meter-sub';
        sub.textContent = detail;
        block.appendChild(sub);
      }
      this.occupancyEl.appendChild(block);
    };

    if (building.farm) {
      const road = getOperatingFarmEntrance(state, building, new Map(state.buildings.map(b => [b.id, b])));
      const jobs = building.developmentLevel && road ? getFarmJobs(building.farm) : 0;
      addOccupancyMeter('Farm jobs', Math.round(jobs * staffingRatio), jobs, 'workers', '#b69243');
      if (building.farm.use === 'horse') return;
      const output = document.createElement('div');
      output.className = 'building-card-note';
      output.textContent = `${getFarmOutput(state, building, utilities)} food units per tick (${FARM_USES[building.farm.use].product})`;
      this.occupancyEl.appendChild(output);
      return;
    }

    // 1. Residential Zone
    if (building.type === BuildingType.ZONE_RESIDENTIAL) {
      const level = building.developmentLevel ?? 0;
      if (level <= 0) {
        const empty = document.createElement('div');
        empty.className = 'building-card-note';
        empty.textContent = '0 / 0 residents — Undeveloped residential lot.';
        this.occupancyEl.appendChild(empty);
        return;
      }
      const levelDef = getBuildingZoneLevelDef(building, level);
      const entry = state.resources.zonePopulations?.find(z => z.buildingId === building.id);
      const cap = entry?.capacity ?? levelDef.populationCapacity;
      const pop = entry
        ? entry.population
        : labor.housingCapacity > 0
          ? Math.min(cap, Math.round((state.resources.population / labor.housingCapacity) * cap))
          : 0;
      addOccupancyMeter(
        'Residents Housed',
        pop,
        cap,
        'citizens',
        '#66bb6a',
        pop >= cap ? 'At full housing capacity' : pop === 0 ? 'Vacant units available for newcomers' : `${cap - pop} housing spaces open`,
      );
      return;
    }

    // 2. Commercial / Industrial Zone
    if (building.type === BuildingType.ZONE_COMMERCIAL || building.type === BuildingType.ZONE_INDUSTRIAL) {
      const level = building.developmentLevel ?? 0;
      if (level <= 0) {
        const empty = document.createElement('div');
        empty.className = 'building-card-note';
        empty.textContent = `0 / 0 jobs — Undeveloped ${building.type === BuildingType.ZONE_COMMERCIAL ? 'commercial' : 'industrial'} lot.`;
        this.occupancyEl.appendChild(empty);
        return;
      }
      const levelDef = getBuildingZoneLevelDef(building, level);
      const jobs = levelDef.jobs;
      const filled = Math.min(jobs, Math.round(jobs * staffingRatio * (uEff > 0 ? 1 : 0)));
      const accent = building.type === BuildingType.ZONE_COMMERCIAL ? '#42a5f5' : '#ffa726';
      addOccupancyMeter(
        'Active Workforce',
        filled,
        jobs,
        'jobs',
        accent,
        uEff <= 0
          ? 'Workplace closed due to utility outage'
          : filled < jobs
            ? `${jobs - filled} open position${jobs - filled === 1 ? '' : 's'} — grow residential population to staff`
            : 'Fully staffed & paying business taxes',
      );
      return;
    }

    let renderedAny = false;

    // 3. Standalone buildings with direct jobs (e.g. Waterfront docks, ports, marinas, ferries)
    if ((def.effects.jobs ?? 0) > 0) {
      const jobs = def.effects.jobs!;
      const filled = Math.min(jobs, Math.round(jobs * staffingRatio * (uEff > 0 ? 1 : 0)));
      addOccupancyMeter('Facility Staff', filled, jobs, 'workers', '#4fc3f7');
      renderedAny = true;
    }

    // 4. Service / Civic / Utility buildings serving citizens (Maslow capacityServed)
    const reaches = computeBuildingServiceReach(state, building, utilities);
    if (reaches.length > 0) {
      const primary = reaches[0];
      const noun = building.type.startsWith('edu_') ? 'students'
        : building.type.startsWith('health_') && building.type !== BuildingType.HEALTH_CEMETERY ? 'patients'
        : building.type.startsWith('tour_') || building.type.startsWith('art_') || building.type === BuildingType.PARK ? 'visitors'
        : building.type.startsWith('trans_') || building.type === BuildingType.WATERFRONT_FERRY ? 'passengers'
        : 'citizens';
      const detail = primary.factor < 0.99
        ? `Capacity reduced from ${primary.rawCapacity} (${Math.round(primary.factor * 100)}% utility efficiency)`
        : state.resources.population > primary.effectiveCapacity && primary.served >= primary.effectiveCapacity
          ? 'Operating at maximum citizen capacity'
          : undefined;
      addOccupancyMeter('Citizens Served', primary.served, primary.effectiveCapacity, noun, '#a7dfb8', detail);
      renderedAny = true;
    }
    if (isAirport(building.type)) {
      const links = (state.resources.commuting ?? []).filter(l => l.incomingByAir !== undefined);
      const total = (count: (link: CommuteLink) => number | undefined) => links.reduce((sum, l) => sum + (count(l) ?? 0), 0);
      const workers = total(l => l.incomingByAir) + total(l => l.outgoingByAir);
      const tourists = total(l => l.touristsIn) + total(l => l.touristsOut);
      const seats = state.buildings.reduce((sum, b) => {
        if (b.type === BuildingType.TRANS_AIRPORT) return sum + AIR_TRAVELLERS_PER_DAY * getUpgradeOutputMultiplier(b);
        if (b.type === BuildingType.TRANS_SMALL_AIRPORT) return sum + SMALL_AIRPORT_TRAVELLERS_PER_DAY * getUpgradeOutputMultiplier(b);
        return sum;
      }, 0);
      addOccupancyMeter('Air Travellers', workers + tourists, Math.round(seats), 'a day', '#b0bec5', links.length
        ? `${workers.toLocaleString()} flying to work and ${tourists.toLocaleString()} tourists, to and from ${links.map(l => l.cityName).join(', ')}`
        : 'Build an airport in another of your towns, and workers and tourists will fly between them');
      renderedAny = true;
    }
    const lineService = computeDepotLineService(state, building);
    if (lineService.lines > 0) {
      addOccupancyMeter(
        'Bus Line Riders',
        lineService.served,
        lineService.capacity,
        'passengers',
        '#7fc8f8',
        `${lineService.residents.toLocaleString()} residents live within ${BUS_STOP_WALK_RADIUS} tiles of a stop · ${lineService.buses} bus${lineService.buses === 1 ? '' : 'es'} on ${lineService.lines} line${lineService.lines === 1 ? '' : 's'}`,
      );
    }
    this.appendServiceRadius(building, state);

    // 5. Parking Lot & unmanned utility structures
    if (!renderedAny) {
      if (building.type === BuildingType.PARKING) {
        // An open lot is one lot however many tiles it covers.
        const lot = hasParkingStructure() ? undefined
          : layoutParkingLots(state.buildings, indexRoads(state.buildings)).find(l => l.cells.includes(building));
        const capacity = lot?.bays.length ?? 24;
        let nearbyDev = 0;
        for (const other of state.buildings) {
          if (other.id === building.id) continue;
          const dist = Math.abs(other.position.x - building.position.x) + Math.abs(other.position.z - building.position.z);
          if (dist <= 6 && ((isZone(other.type) && (other.developmentLevel ?? 0) > 0) || (!isZone(other.type) && !isUtilityConduit(other.type)))) {
            nearbyDev++;
          }
        }
        const occupied = Math.min(capacity, Math.round(Math.min(1, nearbyDev / 10) * capacity));
        addOccupancyMeter('Parked Vehicles', occupied, capacity, 'spaces', '#90a4ae', 'Serves nearby shops, homes & commuters');
      } else {
        const note = document.createElement('div');
        note.className = 'building-card-note';
        note.textContent = 'Automated unmanned infrastructure · No on-site resident or staff occupancy.';
        this.occupancyEl.appendChild(note);
      }
    }
  }

  private renderUsage(building: PlacedBuilding, _state: CityState, utilities: UtilityGridReport): void {
    this.usageEl.replaceChildren();
    const def = BUILDING_DEFS[building.type];
    const s = utilities.summary;
    const bStatus = utilities.buildings.get(building.id);

    const addLayerAction = (layer: Exclude<UtilityLayer, 'surface'>, text: string) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hud-button building-layer-link';
      btn.textContent = text;
      btn.addEventListener('click', () => this.callbacks.onOpenUtilityLayer(layer));
      this.usageEl.appendChild(btn);
    };

    // A. Power Generators & Substations
    if (isGeneratorBuilding(building.type) || building.type === BuildingType.ENERGY_SUBSTATION) {
      const baseGenMW = def.effects.powerGenerationMW ?? 0;
      const genMW = baseGenMW * getUpgradeOutputMultiplier(building);
      const lineState = utilities.powerLineState.get(building.id) ?? 'energized';
      const rows: Array<[string, string, string?]> = [];
      if (genMW > 0) {
        rows.push(['Power Output', `+${formatPower(genMW)}`, 'positive']);
      } else {
        const radius = POWER_SUBSTATION_RADIUS + getSubstationUpgradeRadiusBonus(building);
        rows.push(['Distribution Radius', `${radius} tiles (Substation)`]);
      }
      rows.push(
        ['City Grid Load', `${formatPower(s.powerDemandMW)} / ${formatPower(s.powerGenerationMW)} (${s.powerLoadPct}%)`, s.powerLoadPct > 100 ? 'negative' : undefined],
        ['Grid Status', lineState === 'overloaded' ? 'Overloaded' : lineState === 'unenergized' ? 'Unenergized' : 'Energized',
          lineState === 'energized' ? 'positive' : 'warn-soft'],
        ['Powered Buildings', `${s.electrifiedBuildings ?? s.poweredBuildings} / ${s.poweredBuildings + s.unpoweredBuildings}`],
      );
      this.appendKvRows(rows);
      this.appendLoadBar(s.powerLoadPct, '#ffd54f');
      addLayerAction('power', '⚡ Inspect Power Grid');
      return;
    }

    // B. Water Supply Facilities
    if (isWaterFacilityBuilding(building.type)) {
      const capMult = getPumpCapacityMultiplier(building) * getUpgradeOutputMultiplier(building);
      const baseSupply = def.effects.waterSupplyM3 ?? 0;
      const supply = Math.round(baseSupply * capMult);
      const pipeState = utilities.waterPipeState.get(building.id) ?? 'pressurized';
      const powerOk = bStatus ? bStatus.powered : true;
      this.appendPumpPowerControl(building);
      const rows: Array<[string, string, string?]> = [
        ['Supply Capacity', `+${supply.toLocaleString()} m³/h`, pipeState === 'dry' ? 'negative' : 'positive'],
        ['City Water Load', `${formatAmount(s.waterDemandM3)} / ${formatFlow(s.waterSupplyM3)} (${s.waterLoadPct}%)`, s.waterLoadPct > 100 ? 'negative' : undefined],
        ['Pump Electricity', `${formatPower(bStatus?.powerDemandMW ?? ((def.effects.powerDemandMW ?? 0) * getPumpPowerMultiplier(building)))} · ${powerOk ? 'Powered' : 'No Power'}`, powerOk ? 'positive' : 'negative'],
        ['Facility Status', pipeState === 'dry' ? 'Dry / Offline' : pipeState === 'low_pressure' ? 'Low Pressure' : 'Pressurized',
          pipeState === 'pressurized' ? 'positive' : 'negative'],
      ];
      this.appendKvRows(rows);
      this.appendLoadBar(s.waterLoadPct, '#29b6f6');
      const note = utilities.facilityNotes.get(building.id);
      if (note) {
        const warn = document.createElement('div');
        warn.className = 'building-card-note warn';
        warn.textContent = note;
        this.usageEl.appendChild(warn);
      }
      addLayerAction('water', '💧 Inspect Water Network');
      return;
    }

    // C. Sewage Treatment Facilities
    if (isSewageFacilityBuilding(building.type)) {
      const capMult = getPumpCapacityMultiplier(building) * getUpgradeOutputMultiplier(building);
      const baseCap = def.effects.sewageCapacityM3 ?? 0;
      const cap = Math.round(baseCap * capMult);
      const sewerState = utilities.sewagePipeState.get(building.id) ?? 'draining';
      const powerOk = bStatus ? bStatus.powered : true;
      this.appendPumpPowerControl(building);
      const rows: Array<[string, string, string?]> = [
        ['Treatment Capacity', `+${cap.toLocaleString()} m³/h`, sewerState === 'disconnected' ? 'negative' : 'positive'],
        ['City Sewage Load', `${formatAmount(s.sewageDemandM3)} / ${formatFlow(s.sewageCapacityM3)} (${s.sewageLoadPct}%)`, s.sewageLoadPct > 100 ? 'negative' : undefined],
        ['Plant Electricity', `${formatPower(bStatus?.powerDemandMW ?? ((def.effects.powerDemandMW ?? 0) * getPumpPowerMultiplier(building)))} · ${powerOk ? 'Powered' : 'No Power'}`, powerOk ? 'positive' : 'negative'],
        ['Drainage Status', sewerState === 'disconnected' ? 'Offline' : sewerState === 'backed_up' ? 'Overloaded' : 'Draining Cleanly',
          sewerState === 'draining' ? 'positive' : 'negative'],
      ];
      this.appendKvRows(rows);
      this.appendLoadBar(s.sewageLoadPct, '#26a69a');
      const note = utilities.facilityNotes.get(building.id);
      if (note) {
        const warn = document.createElement('div');
        warn.className = 'building-card-note warn';
        warn.textContent = note;
        this.usageEl.appendChild(warn);
      }
      addLayerAction('sewage', '🚰 Inspect Sewage Network');
      return;
    }

    // D. Standard Consumer Building (Zones, Services, Parks, Waterfronts)
    if (!bStatus || (isZone(building.type) && (building.developmentLevel ?? 0) === 0)) {
      const note = document.createElement('div');
      note.className = 'building-card-note';
      note.textContent = 'No utility consumption yet — utilities activate once a building is constructed on this lot.';
      this.usageEl.appendChild(note);
      return;
    }

    const effPct = Math.round(bStatus.efficiency * 100);
    const effRow = document.createElement('div');
    effRow.className = 'building-meter-block';
    effRow.innerHTML = `
      <div class="building-kv-row">
        <span>Operating Efficiency</span>
        <strong class="${effPct >= 90 ? 'positive' : effPct > 0 ? 'warn-soft' : 'negative'}">${effPct}%</strong>
      </div>
      <div class="utility-meter-track">
        <div class="utility-meter-fill" style="width:${effPct}%;background:${effPct >= 90 ? '#69f0ae' : effPct > 0 ? '#ffa726' : '#ef5350'}"></div>
      </div>
    `;
    this.usageEl.appendChild(effRow);

    const powerStatus = (): [string, string] => {
      if (bStatus.powerState === 'not_needed') return ['0 MW · Not needed', ''];
      const mw = formatPower(bStatus.powerDemandMW);
      if (bStatus.powerState === 'powered') return [`${mw} · Powered`, 'positive'];
      if (bStatus.powerState === 'brownout') return [`${mw} · Brownout (${Math.round(bStatus.powerRatio * 100)}%)`, 'warn-soft'];
      if (bStatus.powerState === 'blackout') return [`${mw} · Blackout`, 'negative'];
      return [`${mw} · Unconnected`, 'negative'];
    };

    const waterStatus = (): [string, string] => {
      if (bStatus.waterState === 'not_needed') return ['0 m³/h · Not needed', ''];
      const m3 = formatFlow(bStatus.waterDemandM3);
      if (bStatus.waterState === 'supplied') return [`${m3} · ${bStatus.waterTreated ? 'Treated' : 'Supplied'}`, 'positive'];
      if (bStatus.waterState === 'low_pressure') return [`${m3} · Low Pressure`, 'warn-soft'];
      if (bStatus.waterState === 'dry_pipe') return [`${m3} · Dry Pipe`, 'negative'];
      return [`${m3} · Unconnected`, 'negative'];
    };

    const sewageStatus = (): [string, string] => {
      if (bStatus.sewageState === 'not_needed') return ['0 m³/h · Not needed', ''];
      const m3 = formatFlow(bStatus.sewageOutputM3);
      if (bStatus.sewageState === 'drained') return [`${m3} · Draining`, 'positive'];
      if (bStatus.sewageState === 'backed_up') return [`${m3} · Backed Up`, 'negative'];
      if (bStatus.sewageState === 'disconnected_pipe') return [`${m3} · Disconnected`, 'negative'];
      return [`${m3} · No Sewer`, 'warn-soft'];
    };

    const [pVal, pCls] = powerStatus();
    const [wVal, wCls] = waterStatus();
    const [sVal, sCls] = sewageStatus();

    this.appendKvRows([
      ['⚡ Electricity', pVal, pCls],
      ['💧 Water', wVal, wCls],
      ['🚰 Sewage', sVal, sCls],
    ]);

    // Quick-fix shortcut if a utility is missing
    if (!bStatus.powered && bStatus.powerState !== 'not_needed') {
      addLayerAction('power', '⚡ Connect Power');
    } else if (!bStatus.watered && bStatus.waterState !== 'not_needed') {
      addLayerAction('water', '💧 Connect Water');
    } else if (!bStatus.drained && bStatus.sewageState !== 'not_needed') {
      addLayerAction('sewage', '🚰 Connect Sewage');
    }
  }

  /** Radius of effect for neighbourhood services, with a shortcut to the Services layer. */
  private appendServiceRadius(building: PlacedBuilding, state: CityState): void {
    const radius = getServiceRadius(building);
    const series = getServiceSeries(building.type);
    if (radius <= 0 || !series) return;
    const level = getEffectiveUpgradeLevel(building);
    const next = level < MAX_BUILDING_UPGRADE_LEVEL && isUpgradableBuilding(building.type) ? getServiceRadiusAtLevel(building.type, level + 1) : null;
    const residents = residentsInServiceRadius(state, building);
    this.appendKvRows([
      ['◎ Service Radius', `${radius} tiles${next ? ` · ${next} at Tier ${level + 1}` : ' · max'}`],
      ['Residents in Reach', `${residents.toLocaleString()} of ${Math.max(0, state.resources.population).toLocaleString()}`,
        residents > 0 ? 'positive' : 'warn-soft'],
    ], this.occupancyEl);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'hud-button building-layer-link';
    btn.textContent = `◎ Show ${SERVICE_SERIES_META[series].label} Coverage`;
    btn.addEventListener('click', () => this.callbacks.onOpenUtilityLayer('services'));
    this.occupancyEl.appendChild(btn);
  }

  private appendPumpPowerControl(building: PlacedBuilding): void {
    const cfg = UTILITY_PUMP_LEVELS[building.type];
    if (!cfg) return;
    const level = getEffectivePumpLevel(building);
    const capMult = getPumpCapacityMultiplier(building);
    const pwrMult = getPumpPowerMultiplier(building);
    const icon = cfg.kind === 'water' ? '💧' : '🚰';
    const radiusBonus = level >= 5 ? ' · +2 reach' : level >= 3 ? ' · +1 reach' : '';

    const controlRow = document.createElement('div');
    controlRow.className = 'fleet-control-row';

    const meta = document.createElement('div');
    meta.className = 'fleet-control-meta';
    meta.innerHTML = `
      <strong>${icon} Pump Power Level</strong>
      <small>×${capMult} flow · ×${pwrMult} MW${radiusBonus} (max Lv ${cfg.maxLevel})</small>
    `;

    const stepper = document.createElement('div');
    stepper.className = 'fleet-stepper';

    const minusBtn = document.createElement('button');
    minusBtn.type = 'button';
    minusBtn.className = 'hud-button fleet-step-btn';
    minusBtn.textContent = '−';
    minusBtn.title = `Lower Pump Power Level (-${formatYearly(cfg.upkeepPerLevel)} upkeep)`;
    minusBtn.disabled = this.readOnly || this.busyPump || level <= 1;
    minusBtn.addEventListener('click', () => void this.changePumpLevel(building.id, level - 1));

    const valEl = document.createElement('span');
    valEl.className = 'fleet-step-value';
    valEl.textContent = `Lv ${level}`;

    const plusBtn = document.createElement('button');
    plusBtn.type = 'button';
    plusBtn.className = 'hud-button fleet-step-btn';
    plusBtn.textContent = '+';
    plusBtn.title = `Raise Pump Power Level (+${formatYearly(cfg.upkeepPerLevel)} upkeep, more MW & flow)`;
    plusBtn.disabled = this.readOnly || this.busyPump || level >= cfg.maxLevel;
    plusBtn.addEventListener('click', () => void this.changePumpLevel(building.id, level + 1));

    stepper.append(minusBtn, valEl, plusBtn);
    controlRow.append(meta, stepper);
    this.usageEl.appendChild(controlRow);
  }

  private appendKvRows(rows: Array<[string, string, string?]>, target: HTMLElement = this.usageEl): void {
    const list = document.createElement('div');
    list.className = 'building-kv-list';
    for (const [k, v, cls] of rows) {
      const row = document.createElement('div');
      row.className = 'building-kv-row';
      row.innerHTML = `<span>${k}</span><strong class="${cls ?? ''}">${v}</strong>`;
      list.appendChild(row);
    }
    target.appendChild(list);
  }

  private appendLoadBar(loadPct: number, color: string): void {
    const clamped = Math.max(0, Math.min(100, loadPct));
    const fill = loadPct > 100 ? '#ef5350' : loadPct > 85 ? '#ffa726' : color;
    const track = document.createElement('div');
    track.className = 'utility-meter-track';
    track.innerHTML = `<div class="utility-meter-fill" style="width:${clamped}%;background:${fill}"></div>`;
    this.usageEl.appendChild(track);
  }

  private renderFooter(building: PlacedBuilding): void {
    const paid = getBuildingTotalInvestedCost(building) + (this.lastState ? getBridgeUpgradeSpend(this.lastState.grid, building) : 0);
    const refund = Math.floor(paid / 2);
    this.designBtn.hidden = this.readOnly || !this.callbacks.canEditDesign?.(building);
    this.moveBtn.hidden = this.readOnly || !!building.farm || !!building.parcel || isRoad(building.type);
    this.demolishBtn.hidden = this.readOnly;
    if (this.confirmDemolish) {
      this.demolishBtn.textContent = `Confirm (+${formatMoney(refund)})`;
      this.demolishBtn.classList.add('confirm');
    } else {
      this.demolishBtn.textContent = `${building.farm ? 'Demolish Farm' : isRoad(building.type) ? 'Demolish Tile' : 'Demolish'} (+${formatMoney(refund)})`;
      this.demolishBtn.classList.remove('confirm');
    }
  }

  private handleDemolishClick(): void {
    const b = this.getSelectedBuilding();
    if (!b || this.readOnly) return;
    if (!this.confirmDemolish) {
      this.confirmDemolish = true;
      this.renderFooter(b);
      this.confirmTimer = setTimeout(() => {
        this.confirmDemolish = false;
        const cur = this.getSelectedBuilding();
        if (cur) this.renderFooter(cur);
      }, 3500);
      return;
    }
    this.resetDemolishConfirm();
    this.callbacks.onDemolish(b);
    this.hide();
  }

  private resetDemolishConfirm(): void {
    this.confirmDemolish = false;
    if (this.confirmTimer) {
      clearTimeout(this.confirmTimer);
      this.confirmTimer = null;
    }
    this.demolishBtn.classList.remove('confirm');
  }

  private async changeFleetSize(buildingId: string, nextSize: number): Promise<void> {
    if (this.busyFleet || this.readOnly) return;
    this.busyFleet = true;
    try {
      const res = await this.callbacks.onSetFleetSize(buildingId, nextSize);
      if (!res.success) {
        this.setFeedback(res.error ?? 'Could not update fleet size', true);
      } else {
        this.setFeedback(`Fleet size updated to ${nextSize}.`);
      }
    } catch {
      this.setFeedback('Could not reach city host.', true);
    } finally {
      this.busyFleet = false;
      if (this.lastState) this.refresh(this.lastState);
    }
  }

  private async changePumpLevel(buildingId: string, nextLevel: number): Promise<void> {
    if (this.busyPump || this.readOnly) return;
    this.busyPump = true;
    try {
      const res = await this.callbacks.onSetPumpLevel(buildingId, nextLevel);
      if (!res.success) {
        this.setFeedback(res.error ?? 'Could not update pump power level', true);
      } else {
        this.setFeedback(`Pump power level set to Level ${nextLevel}.`);
      }
    } catch {
      this.setFeedback('Could not reach city host.', true);
    } finally {
      this.busyPump = false;
      if (this.lastState) this.refresh(this.lastState);
    }
  }

  private async purchaseUpgrade(buildingId: string, tierName: string): Promise<void> {
    if (this.busyUpgrade || this.readOnly) return;
    this.busyUpgrade = true;
    if (this.lastState) this.refresh(this.lastState);
    try {
      const res = await this.callbacks.onUpgradeBuilding(buildingId);
      if (!res.success) {
        this.setFeedback(res.error ?? 'Could not upgrade building', true);
      } else {
        this.setFeedback(`Upgraded: ${tierName} installed.`);
      }
    } catch {
      this.setFeedback('Could not reach city host.', true);
    } finally {
      this.busyUpgrade = false;
      if (this.lastState) this.refresh(this.lastState);
    }
  }

  /** The lines that start or end at a bus depot, and a button to draw a new one. */
  private renderBusLines(building: PlacedBuilding, state: CityState): void {
    const lines = (state.busLines ?? []).filter(l => l.startDepotId === building.id || l.endDepotId === building.id);
    const routes = lines.length ? evaluateBusNetwork(state).routes : new Map();

    const intro = document.createElement('div');
    intro.className = 'building-card-note';
    intro.textContent = lines.length
      ? `Homes within ${BUS_STOP_WALK_RADIUS} tiles of a stop ride the bus: they feel more connected and drive less.`
      : `Draw a bus line to serve neighbourhoods. Homes within ${BUS_STOP_WALK_RADIUS} tiles of a stop feel more connected and drive less.`;
    this.fleetEl.appendChild(intro);

    const list = document.createElement('ul');
    list.className = 'bus-line-list';
    for (const line of lines) {
      const route = routes.get(line.id);
      const item = document.createElement('li');
      const loop = line.startDepotId === line.endDepotId;
      item.innerHTML = `
        <span class="bus-line-swatch" style="background:${line.color}"></span>
        <span class="bus-line-meta">
          <strong></strong>
          <small>${line.stops.length} stops · ${line.buses} bus${line.buses === 1 ? '' : 'es'} · ${loop ? 'loop' : 'one way'}</small>
          <small class="${route?.ok ? 'ok' : 'warn'}"></small>
        </span>`;
      item.querySelector('strong')!.textContent = line.name;
      const riders = route?.ok ? this.callbacks.getLineRidership?.(line.id) : undefined;
      item.querySelector('small:last-child')!.textContent = route?.ok
        ? `Running${riders ? ` · ${riders.riding} aboard · ${riders.waiting} waiting` : ''}`
        : `⚠ ${route?.error ?? 'Not running'}`;
      if (!this.readOnly) {
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.className = 'hud-button';
        edit.textContent = 'Edit';
        edit.addEventListener('click', () => this.callbacks.onEditBusLine?.(line.id));
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'hud-button';
        del.textContent = 'Delete';
        del.setAttribute('aria-label', `Delete ${line.name}`);
        del.addEventListener('click', async () => {
          if (!window.confirm(`Delete the bus line "${line.name}"? Its stops are not refunded.`)) return;
          const res = await this.callbacks.onDeleteBusLine?.(line.id);
          if (res && !res.success) this.setFeedback(res.error ?? 'Could not delete the line', true);
        });
        item.append(edit, del);
      }
      list.appendChild(item);
    }
    if (lines.length) this.fleetEl.appendChild(list);

    if (!hasVehicleAccess(state, building)) {
      const warn = document.createElement('div');
      warn.className = 'building-card-note warn';
      warn.textContent = hasRoadFrontage(state, building)
        ? '⚠️ The depot is on an unconnected road. Join it to the road network so buses can leave it.'
        : '⚠️ Build a street beside the depot so buses can leave it.';
      this.fleetEl.appendChild(warn);
      return;
    }
    if (this.readOnly || !this.callbacks.onNewBusLine) return;
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'hud-button fleet-action-btn bus-line-new';
    add.textContent = '+ New bus line';
    add.addEventListener('click', () => this.callbacks.onNewBusLine?.(building.id));
    this.fleetEl.appendChild(add);
  }

  private setFeedback(msg: string, isError = false): void {
    this.statusMsgEl.textContent = msg;
    this.statusMsgEl.hidden = !msg;
    this.statusMsgEl.classList.toggle('error', isError);
  }
}
