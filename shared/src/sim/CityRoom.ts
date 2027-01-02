import { pointInPolygon, pointSegmentDistance } from '../logic/parcelGeometry.js';
import {planTransportReshape} from '../logic/transportEdit.js';
import { planLiveRoadLots, proposedFreeformRoads, planExistingRoadLots, quoteRoadParcels, surfacePolygons, type ParcelStroke } from '../logic/roadParcels.js';
import { isValidFreeformPath, planFreeformTransport, supportsFreeformTransport } from '../logic/freeformTransport.js';
import { isStuntPiece } from '../logic/stuntTrack.js';
import { countFreeCrews } from '../logic/builders.js';
import { crewClaimCheck, developZone, isUnderConstruction, operatingCity, scheduleConstruction } from '../logic/construction.js';
import { BUILDING_COLLAPSE_SECONDS, BUILDING_BURN_SECONDS, BUILDING_FIRE_RESPONSE_SECONDS, GAME_MS_PER_TICK } from '../constants/simulation.js';
import { resolveRoundaboutPlacement } from '../logic/roundabouts.js';
import { STREET_THEMES, collectStreets, sanitizeCustomStreetNames, type StreetNaming } from '../logic/streetNames.js';
import { getBusLineCost, sanitizeBusLine } from '../logic/busLines.js';
import { sanitizeTerrainEdits, type TerrainEdits } from '../terrain/sculpt.js';
import { syncCityTerrainWater } from '../terrain/waterFlooding.js';
import { newId } from './id.js';
import { DEFAULT_GRID_SIZE, normalizeTownGridSize } from '../constants/grid.js';
import { MAX_CITY_NAME_LENGTH, type CityState } from '../types/city.js';
import type { Player } from '../types/player.js';
import type { Position, UtilityLayer } from '../types/grid.js';
import type { GameClock } from '../types/time.js';
import type { PopulationSummary, TaxRates, UtilityContract, UtilityEntry, UtilityExportKind, ZonePopulationEntry } from '../types/resources.js';
import { isRoundabout, isHeading, normalizeRoadElevation, type Heading, type PlacedBuilding, type RoadOrientation, BuildingType, SERVICE_BUILDING_FLEETS, UTILITY_PUMP_LEVELS, ZoneDensity, isRailStation, isRailTrack, isRoad, isUpgradableBuilding, isUtilityConduit, isWaterfront, isZone } from '../types/building.js';
import { type PlaceBuildingsPayload, S2C } from '../types/events.js';
import { INITIAL_RESOURCES, MIN_TAX_RATE, MAX_TAX_RATE, DEFAULT_GAME_SPEED, ZONE_SUMMARY_TICKS } from '../constants/simulation.js';
import { getAdjacentZone, summarizeZoning } from '../logic/zoning.js';
import { quoteFarmParcel } from '../logic/agriculture.js';
import { calculateLaborStats } from '../logic/labor.js';
import { planZoneStreets } from '../logic/zoneStreets.js';
import { isBuildingAllowedInEra } from '../types/culture.js';
import { isWarfareEnabled, simulateWarfareTick } from '../logic/warfare.js';
import { WAR_TECH_DEFS } from '../constants/warfare.js';
import { BUILDING_DEFS, ZONE_DENSITY_COSTS, CAR_SERVICE_BUILDINGS, carServiceCost, type CarService } from '../constants/buildings.js';
import {
  getBuildingTotalInvestedCost,
  getNextUpgradeTier,
  getUpgradeTierCost,
} from '../constants/upgrades.js';
import { BRIDGE_PAINTS, BRIDGE_STYLES } from '../constants/bridges.js';
import { getAdjoiningBridgeLook, getBridge, getBridgeUpgradeSpend, getNextBridgeUpgrade, type BridgeLook } from '../logic/bridges.js';
import {
  canPlaceBuilding,
  clearGridBuilding,
  getEffectiveSize,
  createEmptyGrid,
  findGridBuildingToDemolish,
  getPlacementCost,
  getRailStationTrackRow,
  isRailStationFlipped,
  getReplacedBuildings,
  getRoadUpgradeCredit,
  levelRoadTerrain,
  normalizeGridSlots,
  resolveWaterfrontOrientation,
  setGridBuilding,
} from '../logic/placement.js';
import { createStarterLayout } from '../logic/starterLayout.js';
import { planTown, type TownSettings } from '../logic/townPlan.js';
import { DENSIFIED_ZONE_LEVEL, getDensifyCost, getNextZoneDensity } from '../logic/zoning.js';
import {
  planMaintenance, type MaintenanceCategory, type MaintenanceOptions, type MaintenancePlan,
} from '../logic/autoMaintain.js';

import { formatMoney } from '../constants/money.js';
import type { WaterDeal, WaterSupplier } from '../logic/waterImports.js';
import { getOppositeDirection } from '../logic/edgeConnections.js';
import { applySiteTerrain } from '../terrain/sites.js';
import { isHomeTile } from '../terrain/regions.js';
import type { EdgeConnection, TilePosition, WorldCityEntry } from '../types/world.js';
import type { RemoteStarterHub, StarterEntrance } from '../logic/starterLayout.js';
import { simulateCityTick } from '../logic/simulation.js';
import { toRealUnits, validateUtilityContract, type CityTickContext } from '../logic/utilityExports.js';
import { validateLoanRequest, createLoan } from '../logic/loans.js';
import {
  calculatePlannedTownMoney,
  toRealMoney,
  getAverageTaxRate,
  getEffectiveTaxRates,
} from '../logic/resources.js';
import { CITY_MILESTONES, UTILITY_CONTRACT_MAX_COUNT } from '../constants/economy.js';
import { evaluateCityUtilities, getUtilityWarnings } from '../logic/utilities.js';
import {
  EMERGENCY_AUTO_RESPONSE_TICKS,
  EMERGENCY_DEADLINE_TICKS,
  EMERGENCY_ON_SCENE_TICKS,
  failEmergency,
  hasOperationalResponder,
  maybeSpawnEmergency,
  resolveEmergencyOutcome,
} from '../logic/emergencies.js';
import type { CityEmergency, CityEmergencyKind } from '../types/emergencies.js';
import type { PopulationManager } from './PopulationManager.js';

function createInitialClock(): GameClock {
  return {
    gameTimeMs: 0,
    speed: DEFAULT_GAME_SPEED,
    gameDay: 0,
    gameYear: 1,
  };
}

function createInitialResources(moneyOverride?: number) {
  return {
    ...INITIAL_RESOURCES,
    ...(moneyOverride !== undefined ? { money: moneyOverride } : {}),
    taxRates: { ...INITIAL_RESOURCES.taxRates },
    claimedMilestones: [] as string[],
    demand: { ...INITIAL_RESOURCES.demand },
  };
}

/** The parts of the message system a city room talks to. */
export interface CityMessageSink {
  updateCityState(cityId: string, state: CityState): void;
  createCustomMessage(
    type: string, category: string, priority: string, title: string, content: string,
    cityId?: string, playerId?: string, displayType?: string,
  ): unknown;
}

export type MaintenanceResult = {
  success: boolean;
  cost?: number;
  actionCount?: number;
  waterDeals?: WaterDeal[];
  error?: string;
};

/** Ticks work waits for a contractor's crew that has not arrived before it starts without one. */
const CREW_WAIT_TICKS = 30;

/** New buildings from a maintenance plan sent to viewers at a time, when it is ordered in steps. */
const PLAN_STEP_BUILDINGS = 32;

/**
 * The authoritative rules for one city: placement, demolition, budget, loans and
 * the per-tick update. It has no transport or storage of its own, so it runs the
 * same on the server and in a browser that hosts a peer-to-peer game.
 */
export class CityRoom {
  id: string;
  state: CityState;
  players: Map<string, { player: Player }> = new Map();
  unlimitedMoney = false;
  ownerName = 'Unknown';
  protected messageManager: CityMessageSink | null = null;
  private lastEmergencySpawnTick = 0;
  private zoneSummary: Required<Pick<WorldCityEntry, 'zoning' | 'demand' | 'workers'>> | null = null;
  private zoneSummaryAge = 0;

  constructor(
    id: string, name: string, ownerId: string, ownerName: string, existingState?: CityState, siteId?: string,
    tile?: TilePosition, entrance?: StarterEntrance, tracks?: readonly StarterEntrance[], remoteHub?: RemoteStarterHub,
    gridSize?: number,
  ) {
    this.id = id;
    this.ownerName = ownerName;
    const resolvedGridSize = gridSize !== undefined ? normalizeTownGridSize(gridSize) : DEFAULT_GRID_SIZE;
    this.state = existingState ?? {
      id,
      name,
      ownerId,
      siteId,
      ...(resolvedGridSize !== DEFAULT_GRID_SIZE ? { gridSize: resolvedGridSize } : {}),
      ...(tile && !isHomeTile(tile) ? { tile } : {}),
      ...createStarterLayout(id, ownerId, siteId, tile, entrance, tracks, remoteHub, resolvedGridSize),
      resources: createInitialResources(),
      clock: createInitialClock(),
      tick: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    // Ensure existing states have clock, ownerId, and normalized grid layer slots (e.g. railId)
    if (!this.state.clock) {
      this.state.clock = createInitialClock();
    }
    if (!this.state.ownerId) {
      this.state.ownerId = ownerId;
    }
    if (existingState) {
      this.migrateLegacyRailGridSlots();
      if (this.state.resources) this.state.resources = toRealMoney(this.state.resources);
      const { resources } = this.state;
      if (resources?.utilityContracts) resources.utilityContracts = resources.utilityContracts.map(toRealUnits);
      if (!this.state.roadLotAdaptationVersion) this.adaptExistingRoadLots(false);
    }
    this.state.roadLotAdaptationVersion = 1;
  }

  /** Preserve each property's identity, people, development, clock and invested money. */
  private adaptExistingRoadLots(notify: boolean, changedRoads?: readonly PlacedBuilding[]): PlacedBuilding[] {
    const changes = planExistingRoadLots(this.state, changedRoads);
    const byId = new Map(this.state.buildings.map(b => [b.id, b]));
    const buildings = changes.map(change => byId.get(change.buildingId)!);
    for (const b of buildings) clearGridBuilding(this.state.grid, b);
    for (const change of changes) {
      const b = byId.get(change.buildingId)!;
      b.parcel = change.parcel; setGridBuilding(this.state.grid, b);
    }
    if (buildings.length) {
      normalizeGridSlots(this.state.grid, this.state.buildings);
      this.zoneSummary = null;
      this.state.updatedAt = Date.now();
      if (notify) this.broadcast(S2C.BUILDINGS_UPDATED, {buildings, resources:this.state.resources});
    }
    return buildings;
  }

  /**
   * Migrates pre-coexistence saves where rail tracks were stored in `cell.buildingId`
   * into `cell.railId`, and heals any 1-tile road gaps where a pre-fix road drag skipped
   * across a railroad track.
   */
  private migrateLegacyRailGridSlots(): void {
    const { grid, buildings } = this.state;
    const byId = new Map(buildings.map(b => [b.id, b]));
    const legacyRailCells: Array<{ x: number; z: number }> = [];

    for (let x = 0; x < grid.length; x++) {
      const col = grid[x];
      if (!col) continue;
      for (let z = 0; z < col.length; z++) {
        const cell = col[z];
        if (!cell?.buildingId) continue;
        const b = byId.get(cell.buildingId);
        if (b && isRailTrack(b.type) && b.type !== BuildingType.RAIL_CROSSING) {
          legacyRailCells.push({ x, z });
        }
      }
    }

    normalizeGridSlots(grid, buildings);
    if (legacyRailCells.length === 0) return;

    const roadAt = (x: number, z: number): PlacedBuilding | undefined => {
      const id = grid[x]?.[z]?.buildingId;
      if (!id) return undefined;
      const b = byId.get(id);
      return b && (b.type === BuildingType.ROAD_STREET || b.type === BuildingType.ROAD_DIRT) ? b : undefined;
    };
    const hasRailAt = (x: number, z: number): boolean => Boolean(grid[x]?.[z]?.railId);

    for (const { x, z } of legacyRailCells) {
      if (grid[x]?.[z]?.buildingId !== null) continue;
      const west = roadAt(x - 1, z);
      const east = roadAt(x + 1, z);
      const north = roadAt(x, z - 1);
      const south = roadAt(x, z + 1);

      let healRoad: PlacedBuilding | undefined;
      let orientation: RoadOrientation | undefined;
      if (west && east && west.type === east.type && (hasRailAt(x, z - 1) || hasRailAt(x, z + 1))) {
        healRoad = west;
        orientation = 'EW';
      } else if (north && south && north.type === south.type && (hasRailAt(x - 1, z) || hasRailAt(x + 1, z))) {
        healRoad = north;
        orientation = 'NS';
      }

      if (healRoad) {
        const bridged: PlacedBuilding = {
          id: newId(),
          type: healRoad.type,
          position: { x, z },
          placedBy: healRoad.placedBy,
          placedAt: this.state.tick,
          orientation,
        };
        this.state.buildings.push(bridged);
        byId.set(bridged.id, bridged);
        setGridBuilding(grid, bridged);
      }
    }
  }

  /**
   * How the land is zoned, which zones are wanted and how many work here, for the town's label.
   * Counting walks the whole grid, so the answer is kept for a few ticks.
   */
  getZoneSummary(): Required<Pick<WorldCityEntry, 'zoning' | 'demand' | 'workers'>> {
    if (!this.zoneSummary || this.zoneSummaryAge >= ZONE_SUMMARY_TICKS) {
      this.zoneSummary = {
        zoning: summarizeZoning(this.state),
        demand: { ...this.state.resources.demand },
        workers: Math.round(calculateLaborStats(this.state).employed),
      };
      this.zoneSummaryAge = 0;
    }
    return this.zoneSummary;
  }

  /** The utilities in trouble, for the town's label; nothing known before the first tick. */
  getUtilityWarnings(): Pick<WorldCityEntry, 'utilityWarnings'> {
    const { utilities } = this.state.resources;
    return utilities ? { utilityWarnings: getUtilityWarnings(utilities) } : {};
  }

  /** Called by WorldTickEngine each world tick with the shared clock. */
  worldTick(
    worldClock: GameClock,
    populationSummary?: PopulationSummary,
    zonePopulations?: ZonePopulationEntry[],
    populationManager?: PopulationManager,
    context?: CityTickContext,
  ): void {
    this.zoneSummaryAge++;
    // Copy world clock to city state
    this.state.clock = { ...worldClock };
    // Deliveries cannot hold a city forever after its visual client disconnects.
    for (const b of this.state.buildings) if (worldClock.speed > 0 && b.construction?.crewPending
      && (this.players.size === 0 || worldClock.gameTimeMs >= (b.construction.crewDeadline ?? Infinity))) this.startConstructionCrew(b.id);

    const previousZones = new Map(this.state.buildings.filter(b => isZone(b.type)).map(b => [b.id, b]));

    // Sync population from PopulationManager before simulating so demand,
    // growth budgets, taxes and happiness use the current tick's demographics.
    if (populationSummary) {
      this.state.resources.population = populationSummary.total;
      this.state.resources.populationSummary = populationSummary;
    }

    const prevMilestones = new Set(this.state.resources.claimedMilestones ?? []);
    const queued = new Set(this.state.buildings.filter(b => b.construction?.queued).map(b => b.id));
    this.state = simulateCityTick(this.state, context);
    if (queued.size) this.announceStarted(this.state.buildings.filter(b => queued.has(b.id) && !b.construction?.queued));
    this.removeRetired();

    // Notify players when a new population milestone charter grant is awarded
    if (this.messageManager) {
      for (const id of this.state.resources.claimedMilestones ?? []) {
        if (!prevMilestones.has(id)) {
          const m = CITY_MILESTONES.find(item => item.id === id);
          if (m) {
            this.messageManager.createCustomMessage(
              'milestone',
              'achievement',
              'high',
              `${m.label} Reached!`,
              `${this.state.name} reached ${m.population.toLocaleString()} citizens and received a ${formatMoney(m.grant)} municipal grant!`,
              this.id,
              undefined,
              'banner',
            );
          }
        }
      }
    }

    // Process active city emergencies & spawn new ones when unpaused
    if (worldClock.speed > 0) {
      this.tickEmergencies(populationManager);
      if (isWarfareEnabled(this.state)) {
        const warResult = simulateWarfareTick(this.state);
        if (this.messageManager) {
          if (warResult.completedTech) {
            const tech = WAR_TECH_DEFS[warResult.completedTech];
            this.messageManager.createCustomMessage(
              'warfare', 'achievement', 'high',
              `Blacksmith Forged: ${tech.label}`,
              tech.description,
              this.id, undefined, 'banner',
            );
          }
          if (warResult.raidSpawned) {
            this.messageManager.createCustomMessage(
              'warfare', 'warning', 'high',
              `Raid Incoming: ${warResult.raidSpawned.title}!`,
              `${warResult.raidSpawned.totalSpawned} enemy raiders are marching on ${this.state.name}. Muster your army and man the walls!`,
              this.id, undefined, 'banner',
            );
          }
        }
      }
    }

    // Refresh population summary if an emergency caused casualties
    if (populationManager) {
      const latestSummary = populationManager.getCityPopulationSummary(this.id);
      this.state.resources.population = latestSummary.total;
      this.state.resources.populationSummary = latestSummary;
      this.state.resources.zonePopulations = populationManager.getZonePopulations(this.id, operatingCity(this.state).buildings);
    } else if (zonePopulations) {
      this.state.resources.zonePopulations = zonePopulations;
    }

    // Generate messages based on state changes
    if (this.messageManager) {
      this.messageManager.updateCityState(this.id, this.state);
    }

    // Broadcast resources with clock
    this.broadcast(S2C.RESOURCES_UPDATE, {
      resources: this.state.resources,
      tick: this.state.tick,
      clock: this.state.clock,
    });

    // Detect zone growth (or downgrade/razing from disasters) and broadcast
    const changedZones: import('../types/events.js').ZoneGrowthPayload['buildings'] = [];
    for (const b of this.state.buildings) {
      if (isZone(b.type)) {
        const previous = previousZones.get(b.id);
        const prevLevel = previous?.developmentLevel ?? 0;
        const currLevel = b.developmentLevel ?? 0;
        if (currLevel !== prevLevel || b.density !== previous?.density
          || (previous?.construction && !b.construction && worldClock.gameTimeMs < previous.construction.end)) {
          changedZones.push({
            id: b.id,
            developmentLevel: currLevel,
            density: b.density !== previous?.density ? b.density : undefined,
            developedAt: b.developedAt ?? this.state.tick,
            construction: b.construction,
          });
        }
      }
    }

    if (changedZones.length > 0) {
      this.broadcast(S2C.ZONE_GROWTH, { buildings: changedZones });
      this.onMutated();
    }
  }

  /** Tells viewers that crews have begun on these buildings. Old plants wait for the ones replacing them. */
  private announceStarted(started: PlacedBuilding[]): void {
    if (!started.length) return;
    const readyAt = Math.max(...started.map(b => b.construction?.end ?? 0));
    for (const b of this.state.buildings) if (b.retireAt !== undefined) b.retireAt = Math.max(b.retireAt, readyAt);
    this.broadcast(S2C.BUILDINGS_UPDATED, { buildings: started, resources: this.state.resources });
    this.onMutated();
  }

  /** Advance active emergencies, fail expired ones, and occasionally trigger a new incident. */
  protected tickEmergencies(populationManager?: PopulationManager): void {
    const active = this.state.emergencies ? [...this.state.emergencies] : [];
    const remaining: CityEmergency[] = [];
    let mutated = false;
    const utilities = active.length > 0 ? evaluateCityUtilities(this.state) : undefined;

    for (const em of active) {
      // If the target building was manually bulldozed, drop the incident quietly
      const targetBuilding = this.state.buildings.find(b => b.id === em.buildingId);
      if (!targetBuilding) {
        mutated = true;
        continue;
      }

      // Combat fires are owned by the real-time responder/collapse lifecycle even while growth is suspended.
      if (em.source === 'blast') { remaining.push(em); continue; }

      // Headless fallback: if no visual client is connected to drive 3D cars, let an operational
      // responder building resolve the incident before the deadline.
      if (
        this.players.size === 0 &&
        !em.respondingAtTick &&
        this.state.tick - em.startedAtTick >= EMERGENCY_AUTO_RESPONSE_TICKS &&
        hasOperationalResponder(operatingCity(this.state), em.kind, utilities)
      ) {
        const outcome = resolveEmergencyOutcome(em);
        this.broadcast(S2C.EMERGENCY_OUTCOME, { outcome, resources: this.state.resources });
        mutated = true;
        continue;
      }

      // A responder already on scene holds off the deadline while working; up to a limit
      const effectiveDeadline = em.respondingAtTick ? em.respondingAtTick + EMERGENCY_ON_SCENE_TICKS : em.deadlineTick;
      if (this.state.tick >= effectiveDeadline) {
        if (em.respondingAtTick) {
          const outcome = resolveEmergencyOutcome(em);
          this.broadcast(S2C.EMERGENCY_OUTCOME, { outcome, resources: this.state.resources });
        } else {
          const prevPos = { ...targetBuilding.position };
          const outcome = failEmergency(this.state, em, populationManager);
          if (outcome.destroyedBuildingId) {
            this.state.resources.utilities = evaluateCityUtilities(this.state).summary;
            this.broadcast(S2C.BUILDING_DEMOLISHED, {
              position: prevPos,
              buildingId: outcome.destroyedBuildingId,
              resources: this.state.resources,
            });
            if (outcome.destroyedBuildingId === targetBuilding.id && isRailStation(targetBuilding.type)) {
              this.restoreStationTrack(targetBuilding);
            }
          }
          this.broadcast(S2C.EMERGENCY_OUTCOME, { outcome, resources: this.state.resources });
        }
        mutated = true;
        continue;
      }

      remaining.push(em);
    }

    this.state.emergencies = remaining;

    const spawned = maybeSpawnEmergency(operatingCity(this.state), this.lastEmergencySpawnTick);
    if (spawned) {
      this.lastEmergencySpawnTick = this.state.tick;
      this.state.emergencies = [...remaining, spawned];
      this.broadcast(S2C.EMERGENCY_STARTED, { emergency: spawned });
      mutated = true;
    }

    if (mutated) {
      this.state.updatedAt = Date.now();
      this.onMutated();
    }
  }

  /** Manually spawn an emergency (used by tests and debug tools). */
  spawnEmergency(kind: CityEmergencyKind, buildingId: string): CityEmergency | null {
    const b = this.state.buildings.find(item => item.id === buildingId);
    if (!b) return null;
    const em: CityEmergency = {
      id: newId(),
      kind,
      buildingId: b.id,
      position: { ...b.position },
      startedAtTick: this.state.tick,
      deadlineTick: this.state.tick + EMERGENCY_DEADLINE_TICKS[kind],
    };
    this.state.emergencies = [...(this.state.emergencies ?? []), em];
    this.lastEmergencySpawnTick = this.state.tick;
    this.broadcast(S2C.EMERGENCY_STARTED, { emergency: em });
    this.onMutated();
    return em;
  }

  /** Reserve a reachable job while its contractor truck delivers the crew. */
  claimConstructionCrew(buildingId: string): { success: boolean } {
    const b = this.state.buildings.find(b => b.id === buildingId), c = b?.construction;
    if (!b || !c || !crewClaimCheck(this.state.buildings)(b, this.state.clock.gameTimeMs)) return { success: false };
    c.crewPending = true;
    c.crewDeadline ??= this.state.clock.gameTimeMs + CREW_WAIT_TICKS * GAME_MS_PER_TICK;
    this.broadcast(S2C.BUILDING_UPDATED, { building: b, resources: this.state.resources });
    // The rest of the same road/rail stroke waits for this crew, which builds it all.
    for (const next of this.strokeAfter(b, work => !work.crewStarted)) {
      next.construction!.crewPending = true;
      next.construction!.crewDeadline ??= c.crewDeadline;
      this.broadcast(S2C.BUILDING_UPDATED, { building: next, resources: this.state.resources });
    }
    this.onMutated();
    return { success: true };
  }

  /**
   * The segments of a road or rail stroke that come after `b`, in order: each starts as the one
   * before it ends, beside it, and is of the same kind.
   */
  private strokeAfter(b: PlacedBuilding, include: (work: NonNullable<PlacedBuilding['construction']>) => boolean): PlacedBuilding[] {
    if (!isRoad(b.type) && !isRailTrack(b.type)) return [];
    const byStart = new Map<number, PlacedBuilding[]>();
    for (const candidate of this.state.buildings) if (candidate.construction) {
      const list = byStart.get(candidate.construction.start) ?? [];
      list.push(candidate); byStart.set(candidate.construction.start, list);
    }
    const stroke: PlacedBuilding[] = [];
    const queue = [b], seen = new Set([b.id]);
    while (queue.length) {
      const previous = queue.shift()!;
      const size = getEffectiveSize(previous.type, previous.orientation);
      for (const next of byStart.get(previous.construction!.end) ?? []) {
        const work = next.construction;
        if (seen.has(next.id) || !work || !include(work) || work.start !== previous.construction!.end
          || isRoad(next.type) !== isRoad(previous.type) || isRailTrack(next.type) !== isRailTrack(previous.type)) continue;
        const dx = Math.abs(next.position.x - previous.position.x), dz = Math.abs(next.position.z - previous.position.z);
        if (!((dx === size.w && dz === 0) || (dz === size.d && dx === 0))) continue;
        seen.add(next.id); queue.push(next); stroke.push(next);
      }
    }
    return stroke;
  }

  /**
   * Start the original work duration after the delivered crew reaches the work point. On a road
   * or railway the one crew then goes on through the rest of its stroke, segment after segment.
   */
  startConstructionCrew(buildingId: string): { success: boolean } {
    const b = this.state.buildings.find(b => b.id === buildingId), c = b?.construction;
    if (!b || !c) return { success: false };
    if (!c.crewPending) return { success: !!c.crewStarted };
    const stroke = this.strokeAfter(b, work => !!work.crewPending);
    let start = Math.max(this.state.clock.gameTimeMs, c.start);
    for (const segment of [b, ...stroke]) {
      const work = segment.construction!;
      const duration = Math.max(GAME_MS_PER_TICK, work.end - work.start);
      work.start = start;
      work.end = start + duration;
      start = work.end;
      work.crewPending = false; work.crewStarted = true; delete work.crewDeadline;
      this.broadcast(S2C.BUILDING_UPDATED, { building: segment, resources: this.state.resources });
    }
    this.onMutated();
    return { success: true };
  }

  /** Called when a service vehicle arrives on scene and begins handling the incident. */
  markEmergencyResponding(emergencyId: string): { success: boolean } {
    const list = this.state.emergencies;
    if (!list) return { success: false };
    const em = list.find(e => e.id === emergencyId);
    if (!em) return { success: false };
    if (em.source === 'blast') {
      const building = this.state.buildings.find(b => b.id === em.buildingId);
      if (!building?.blastFire || building.blastFire.collapsing) return { success: false };
      // One grace period per incident; repeated arrival messages cannot reset its countdown.
      if (em.respondingAtTick === undefined) {
        building.blastFire.responseRemaining = BUILDING_FIRE_RESPONSE_SECONDS;
        this.broadcast(S2C.BUILDING_UPDATED, { building, resources: this.state.resources });
      }
    }
    if (em.respondingAtTick === undefined) {
      em.respondingAtTick = this.state.tick;
      this.state.updatedAt = Date.now();
      this.broadcast(S2C.EMERGENCY_RESPONDING, {
        emergencyId: em.id,
        respondingAtTick: em.respondingAtTick,
      });
      this.onMutated();
    }
    return { success: true };
  }

  /** Called when a service vehicle finishes working at the scene and resolves the incident. */
  resolveEmergency(emergencyId: string): { success: boolean } {
    const list = this.state.emergencies;
    if (!list) return { success: false };
    const em = list.find(e => e.id === emergencyId);
    if (!em) return { success: false };
    if (em.source === 'blast') {
      const building = this.state.buildings.find(b => b.id === em.buildingId);
      if (!building?.blastFire || building.blastFire.collapsing || em.respondingAtTick === undefined) return { success: false };
      delete building.blastFire;
      // Stabilize the saved structure below ignition threshold, retaining significant damage.
      building.blastDamage = Math.min(building.blastDamage ?? .6, .6);
      this.broadcast(S2C.BUILDING_UPDATED, { building, resources: this.state.resources });
    }
    this.state.emergencies = list.filter(e => e.id !== emergencyId);
    this.state.updatedAt = Date.now();
    const outcome = resolveEmergencyOutcome(em);
    this.broadcast(S2C.EMERGENCY_OUTCOME, { outcome, resources: this.state.resources });
    this.onMutated();
    return { success: true };
  }

  addPlayer(playerId: string, playerName: string): Player {
    const player: Player = {
      id: playerId,
      name: playerName,
      joinedAt: Date.now(),
    };
    this.players.set(playerId, { player });

    // Broadcast full state to the channel (new player will receive it via subscription)
    this.broadcast(S2C.CITY_STATE, {
      city: this.state,
      players: this.getPlayerList(),
    });

    // Notify about new player
    this.broadcast(S2C.PLAYER_JOINED, { player });

    // Generate first city message for new players
    if (this.messageManager && this.players.size === 1) {
      this.messageManager.createCustomMessage(
        'first_city',
        'achievement',
        'medium',
        'Welcome to CityZen!',
        `Welcome ${playerName}! You've founded ${this.state.name}. Begin your urban adventure!`,
        this.id,
        playerId,
        'banner'
      );
    }

    return player;
  }

  removePlayer(playerId: string): void {
    const entry = this.players.get(playerId);
    if (!entry) return;
    this.players.delete(playerId);
    this.broadcast(S2C.PLAYER_LEFT, { playerId });
  }

  /** Starts work on what was just placed, which is already among the town's buildings: as much as there are crews for. */
  private scheduleWork(placed: PlacedBuilding[]): void {
    scheduleConstruction(placed, this.state.clock.gameTimeMs, countFreeCrews(this.state));
  }

  placeBuilding(playerId: string, position: Position, type: BuildingType, density?: ZoneDensity, orientation?: RoadOrientation, heading?: Heading, elevation?: number): { success: boolean; error?: string } {
    const result = this.addBuilding(playerId, position, type, density, orientation, heading, elevation);
    if (!result.success) return result;

    this.scheduleWork([result.building]);
    this.state.resources.utilities = evaluateCityUtilities(this.state).summary;
    this.broadcast(S2C.BUILDING_PLACED, { building: result.building, resources: this.state.resources });
    this.onMutated();
    return { success: true };
  }

  placeBuildings(playerId: string, { positions, type, density, orientation, streets, farmUse, elevation, freeformPath, parcelStroke, replaceFreeformIds }: PlaceBuildingsPayload): {
    success: boolean; buildings: PlacedBuilding[]; error?: string;
  } {
    if (!isBuildingAllowedInEra(type, this.state)) {
      return { success: false, buildings: [], error: 'Not available in this era' };
    }
    if (parcelStroke !== undefined) return this.placeRoadParcels(playerId, type, density, parcelStroke);
    if (freeformPath !== undefined) {
      return this.placeFreeformTransport(playerId, type, freeformPath, elevation, replaceFreeformIds);
    }
    if (type === BuildingType.ZONE_AGRICULTURE) {
      const quote = quoteFarmParcel(this.state, positions, farmUse, this.unlimitedMoney);
      if (!quote.valid) return { success: false, buildings: [], error: quote.reason };
      const { existing, position, farm, cost } = quote;
      const building: PlacedBuilding = {
        id: existing?.id ?? newId(), type, position, farm, placedBy: playerId,
        placedAt: this.state.tick, developmentLevel: 0,
      };
      if (existing) this.state.buildings[this.state.buildings.indexOf(existing)] = building;
      else this.state.buildings.push(building);
      setGridBuilding(this.state.grid, building);
      if (!this.unlimitedMoney) this.state.resources.money -= cost;
      this.state.resources.utilities = evaluateCityUtilities(this.state).summary;
      this.state.updatedAt = Date.now();
      if (existing) this.broadcast(S2C.BUILDING_UPDATED, { building, resources: this.state.resources });
      else this.broadcast(S2C.BUILDINGS_PLACED, { buildings: [building], resources: this.state.resources });
      this.onMutated();
      return { success: true, buildings: [building] };
    }

    const buildings: PlacedBuilding[] = [];
    let error: string | undefined;

    // Streets go first: they level the slopes beside them, and lots then fill what is left.
    const zoneStreets = streets && isZone(type) ? planZoneStreets(this.state.grid, positions, this.state.buildings) : [];
    const streetCells = new Set<string>();
    for (const street of zoneStreets) {
      const laid: PlacedBuilding[] = [];
      for (const position of street.positions) {
        streetCells.add(`${position.x},${position.z}`);
        const result = this.addBuilding(playerId, position, BuildingType.ROAD_STREET, undefined, street.orientation);
        if (result.success) laid.push(result.building);
        else error ??= result.error;
      }
      // Each street is built from its own start, all at the same time.
      scheduleConstruction(laid, this.state.clock.gameTimeMs);
      buildings.push(...laid);
    }

    const placed: PlacedBuilding[] = [];
    for (const position of positions) {
      if (streetCells.has(`${position.x},${position.z}`)) continue;
      const result = this.addBuilding(playerId, position, type, density, orientation, undefined, elevation);
      if (result.success) {
        placed.push(result.building);
      } else if (result.error === 'Not enough money') {
        error = result.error;
        break;
      } else {
        error ??= result.error;
      }
    }

    this.scheduleWork(placed);
    buildings.push(...placed);
    if (buildings.length) {
      this.state.resources.utilities = evaluateCityUtilities(this.state).summary;
      // Keep realtime messages small even for a stroke covering the whole city.
      for (let start = 0; start < buildings.length; start += 128) {
        this.broadcast(S2C.BUILDINGS_PLACED, {
          buildings: buildings.slice(start, start + 128),
          resources: this.state.resources,
        });
      }
      this.onMutated();
    }
    return { success: buildings.length > 0, buildings, error };
  }

  private placeRoadParcels(playerId: string, type: BuildingType, density: ZoneDensity | undefined, stroke: ParcelStroke): {
    success: boolean; buildings: PlacedBuilding[]; error?: string;
  } {
    const quote = quoteRoadParcels(this.state, stroke, type, density, this.unlimitedMoney);
    if (!quote.valid) return { success: false, buildings: [], error: quote.reason };
    const byId = new Map(this.state.buildings.map(b => [b.id, b]));
    for (const id of quote.replaceIds) {
      const b = byId.get(id); if (b) this.demolishBuildingByEntity(b, b.position, false);
    }
    const placed: PlacedBuilding[] = [], updated: PlacedBuilding[] = [];
    for (const entry of quote.entries) {
      const existing = entry.existingId ? byId.get(entry.existingId) : undefined;
      if (existing) {
        if (existing.type === type && (existing.density ?? ZoneDensity.MEDIUM) === (density ?? ZoneDensity.MEDIUM)) continue;
        existing.type = type; existing.density = density ?? ZoneDensity.MEDIUM;
        existing.developmentLevel = 0; existing.placedAt = this.state.tick; delete existing.construction; delete existing.developedAt;
        updated.push(existing);
      } else {
        const p = entry.parcel.centre;
        const building: PlacedBuilding = { id: newId(), type, density: density ?? ZoneDensity.MEDIUM,
          position: { x: Math.floor(p.x), z: Math.floor(p.z) }, placedBy: playerId, placedAt: this.state.tick,
          developmentLevel: 0, parcel: entry.parcel };
        this.state.buildings.push(building); setGridBuilding(this.state.grid, building); placed.push(building);
      }
    }
    if (!this.unlimitedMoney) this.state.resources.money -= quote.cost;
    this.state.updatedAt = Date.now(); this.state.resources.utilities = evaluateCityUtilities(this.state).summary;
    for (const building of updated) this.broadcast(S2C.BUILDING_UPDATED, { building, resources: this.state.resources });
    for (let i = 0; i < placed.length; i += 64) this.broadcast(S2C.BUILDINGS_PLACED, { buildings: placed.slice(i, i + 64), resources: this.state.resources });
    this.onMutated();
    return { success: true, buildings: [...placed, ...updated] };
  }

  private placeFreeformTransport(playerId:string,type:BuildingType,path:Position[],elevation?:number,replaceIds:string[]=[]):{success:boolean;buildings:PlacedBuilding[];error?:string}{
    if(!replaceIds.length)return this.applyFreeformTransport(playerId,type,path,elevation,replaceIds);
    const snapshot=structuredClone(this.state),originals=new Map(this.state.buildings.map(b=>[b.id,b]));
    const broadcast=this.broadcast,mutated=this.onMutated;
    this.broadcast=()=>{};this.onMutated=()=>{};
    const restore=()=>{
      const buildings=snapshot.buildings.map(saved=>{const original=originals.get(saved.id)!;for(const k of Object.keys(original))if(!Object.hasOwn(saved,k))delete (original as unknown as Record<string,unknown>)[k];return Object.assign(original,saved);});
      Object.assign(this.state,{...snapshot,buildings});
    };
    let result:{success:boolean;buildings:PlacedBuilding[];error?:string};
    try{result=this.applyFreeformTransport(playerId,type,path,elevation,replaceIds);if(!result.success)restore();}
    catch(error){restore();throw error;}
    finally{this.broadcast=broadcast;this.onMutated=mutated;}
    if(result.success){
      const before=new Map(snapshot.buildings.map(b=>[b.id,JSON.stringify(b)])),after=new Set(this.state.buildings.map(b=>b.id));
      this.broadcast(S2C.BUILDINGS_UPDATED,{buildings:this.state.buildings.filter(b=>before.get(b.id)!==JSON.stringify(b)),removedIds:snapshot.buildings.filter(b=>!after.has(b.id)).map(b=>b.id),resources:this.state.resources});
      this.onMutated();
    }
    return result;
  }

  private applyFreeformTransport(playerId: string, type: BuildingType, path: Position[], elevation?: number, replaceIds: string[] = []): {
    success: boolean; buildings: PlacedBuilding[]; error?: string;
  } {
    const fail = (error: string) => ({ success: false, buildings: [] as PlacedBuilding[], error });
    if (!supportsFreeformTransport(type) || !isValidFreeformPath(path, this.state.grid.length) || elevation) {
      return fail('Invalid freeform route (ground level only)');
    }
    const reshape=planTransportReshape(this.state.buildings,type,path,replaceIds);
    if(reshape.reason)return fail(reshape.reason);
    const pieces = planFreeformTransport(reshape.path, type, this.state.grid.length);
    if (!pieces.length) return fail('Draw a longer route');
    if (replaceIds.length && (!supportsFreeformTransport(type) || replaceIds.some(id => !this.state.buildings.some(b => b.id === id && (isRailTrack(type) ? isRailTrack(b.type) : isRoad(b.type)) && b.freeformSegments && !b.elevation)))) return fail('Select an existing freeform route to reshape');
    const removed = new Set(reshape.removedIds);
    const retained=new Map(reshape.retained.map(b=>[b.id,b]));
    const base={...this.state,buildings:this.state.buildings.map(b=>retained.get(b.id)??b)};
    const live = isRoad(type) ? planLiveRoadLots(base, proposedFreeformRoads(base,type,pieces,reshape.removedIds),reshape.removedIds) : null;
    if (live?.reason) return fail(live.reason);
    const changes = new Map(live?.changes.map(c => [c.buildingId,c.parcel]) ?? []);
    const validationBuildings = base.buildings.filter(b => !removed.has(b.id)).map(b => changes.has(b.id) ? {...b,parcel:changes.get(b.id)!} : b);
    const validationGrid = this.state.grid.map(column => column.map(cell => ({...cell,parcelIds:cell.parcelIds?.slice()})));
    normalizeGridSlots(validationGrid,validationBuildings);
    const { w, d } = getEffectiveSize(type, 'EW');
    const existing = new Map<string, PlacedBuilding>();
    const byId = new Map(validationBuildings.map(b => [b.id, b]));
    let total = 0;
    const leveled = new Set<string>();
    // Validate the entire corridor before taking money, replacing zones, or changing paths.
    for (const piece of pieces) {
      const p = piece.position;
      for (let dx = 0; dx < w; dx++) for (let dz = 0; dz < d; dz++) {
        if (validationGrid[p.x + dx]?.[p.z + dz]?.terrain === 'water') return fail('Freeform routes need dry ground');
      }
      const cell = validationGrid[p.x]?.[p.z];
      const old = byId.get((isRailTrack(type) ? cell?.railId : cell?.buildingId) ?? '');
      if (old && old.type === type && !old.elevation && old.position.x === p.x && old.position.z === p.z
        && (!old.orientation || old.orientation === 'EW' || w === d)) {
        existing.set(`${p.x},${p.z}`, old);
      }
      const shape = surfacePolygons({ id: '__quote__', type, position: p, orientation: 'EW', placedBy: playerId, placedAt: 0, freeformSegments: piece.segments });
      const check = canPlaceBuilding(validationGrid, p, type, this.state.resources, true, validationBuildings, undefined, 'EW', existing.get(`${p.x},${p.z}`)?.id, this.state, 0, shape);
      if (!check.valid) return fail(check.reason ?? 'Route is blocked');
      if (existing.has(`${p.x},${p.z}`)) continue;
      const quote = getPlacementCost(validationGrid, p, type, undefined, 'EW', leveled);
      const upgrade = getRoadUpgradeCredit(validationGrid, p, type, this.state.buildings, 'EW');
      total += Math.max(0, quote.totalCost - upgrade.credit);
      for (const cell of quote.gradedCells) leveled.add(`${cell.x},${cell.z}`);
    }
    if (!this.unlimitedMoney && total > this.state.resources.money) return fail('Not enough money');
    const adapted: PlacedBuilding[] = [];
    for(const update of reshape.retained){const b=this.state.buildings.find(b=>b.id===update.id)!;b.freeformSegments=update.freeformSegments;}
    for (const b of this.state.buildings) if (changes.has(b.id)) clearGridBuilding(this.state.grid,b);
    for (const b of this.state.buildings) if (changes.has(b.id)) { b.parcel=changes.get(b.id)!;setGridBuilding(this.state.grid,b);adapted.push(b); }
    for (const id of reshape.removedIds) {
      const road=this.state.buildings.find(b=>b.id===id);if(road)this.demolishBuildingByEntity(road,road.position,false);
    }
    const placed: PlacedBuilding[] = [], updated: PlacedBuilding[] = [...reshape.retained];
    for (const piece of pieces) {
      const quoted = existing.get(`${piece.position.x},${piece.position.z}`);
      const old = quoted && this.state.buildings.find(b => b.id === quoted.id);
      if (old) {
        // A tile road remains a tile at a mixed-mode junction. Freeform strokes merge.
        if (old.freeformSegments) {
          old.freeformSegments = [...old.freeformSegments, ...piece.segments];
          updated.push(old);
        }
        continue;
      }
      const result = this.addBuilding(playerId, piece.position, type, undefined, 'EW', undefined, 0, surfacePolygons({ id: '__quote__', type, position: piece.position, orientation: 'EW', placedBy: playerId, placedAt: 0, freeformSegments: piece.segments }));
      if (!result.success) return fail(result.error ?? 'Route is blocked');
      result.building.freeformSegments = piece.segments;
      placed.push(result.building);
    }
    if (adapted.length) { normalizeGridSlots(this.state.grid,this.state.buildings); this.zoneSummary=null; }
    this.scheduleWork(placed);
    this.state.updatedAt = Date.now();
    this.state.resources.utilities = evaluateCityUtilities(this.state).summary;
    if (adapted.length || updated.length) this.broadcast(S2C.BUILDINGS_UPDATED, {buildings:[...updated,...adapted],resources:this.state.resources});
    for (let i = 0; i < placed.length; i += 128) {
      this.broadcast(S2C.BUILDINGS_PLACED, { buildings: placed.slice(i, i + 128), resources: this.state.resources });
    }
    if (placed.length || updated.length) this.onMutated();
    return { success: true, buildings: [...placed, ...updated] };
  }

  protected addBuilding(
    playerId: string, position: Position, type: BuildingType, density?: ZoneDensity, orientation?: RoadOrientation,
    heading?: Heading, elevation?: number, surfaceShapes?: Position[][],
  ): { success: true; building: PlacedBuilding } | { success: false; error?: string } {
    if (isRoundabout(type)) {
      const resolved = resolveRoundaboutPlacement(position, this.state.buildings);
      type = resolved.type;
      position = resolved.pos;
    }
    const effOrientation = !orientation && isWaterfront(type)
      ? resolveWaterfrontOrientation(this.state.grid, position, type, this.state.buildings)
      : orientation;
    const supportsElevation = (isRoad(type) && !isRoundabout(type))
      || (isRailTrack(type) && type !== BuildingType.RAIL_CROSSING);
    const normElevation = supportsElevation && elevation !== undefined ? normalizeRoadElevation(elevation) : undefined;
    const result = canPlaceBuilding(
      this.state.grid, position, type, this.state.resources,
      this.unlimitedMoney, this.state.buildings, density, effOrientation,
      undefined, this.state, normElevation, surfaceShapes,
    );
    if (!result.valid) {
      return { success: false, error: result.reason };
    }

    // Quote total cost (including road grading) before leveling clears steep terrain. A road built
    // over smaller ones costs only the difference: what they cost comes off, and they are not refunded.
    const { totalCost } = getPlacementCost(
      this.state.grid, position, type, density, effOrientation,
    );
    const upgrade = getRoadUpgradeCredit(this.state.grid, position, type, this.state.buildings, effOrientation, normElevation);
    const cost = Math.max(0, totalCost - upgrade.credit);
    const upgradedIds = new Set(upgrade.roads.map(b => b.id));
    const oldLook = upgrade.roads.find(b => b.bridgeStyle || b.bridgePaint);

    const flipped = isRailStationFlipped(this.state.grid, position, type, effOrientation, this.state.buildings);

    // A roundabout replaces the roads under it; non-zone surface buildings replace zoned tiles; a different zone
    // type/density rezones a tile; electrified rail upgrades standard rail in-place.
    const replacedBuildings = getReplacedBuildings(
      this.state.grid, position, type, this.state.buildings, effOrientation, undefined, density, normElevation,
    );
    for (const replaced of replacedBuildings) {
      this.demolishBuildingByEntity(replaced, replaced.position, !upgradedIds.has(replaced.id));
    }

    const building: PlacedBuilding = {
      id: newId(),
      type,
      position,
      placedBy: playerId,
      placedAt: this.state.tick,
      ...(isZone(type) ? { developmentLevel: 0, density: density ?? ZoneDensity.MEDIUM } : {}),
      ...(effOrientation ? { orientation: effOrientation } : {}),
      ...(flipped ? { flipped } : {}),
      ...(isStuntPiece(type) && isHeading(heading) ? { heading } : {}),
      ...(isRoad(type) ? getAdjoiningBridgeLook(this.state.grid, this.state.buildings, { position, type, orientation: effOrientation }) : {}),
      // An upgraded bridge keeps the style and paint it had.
      ...(oldLook?.bridgeStyle ? { bridgeStyle: oldLook.bridgeStyle } : {}),
      ...(oldLook?.bridgePaint ? { bridgePaint: oldLook.bridgePaint } : {}),
      ...(normElevation && normElevation > 0 ? { elevation: normElevation } : {}),
      ...(!normElevation && supportsFreeformTransport(type) && replacedBuildings.length === 1 && replacedBuildings[0].freeformSegments
        && replacedBuildings[0].position.x === position.x && replacedBuildings[0].position.z === position.z
        && getEffectiveSize(replacedBuildings[0].type, replacedBuildings[0].orientation).w === getEffectiveSize(type, effOrientation).w
        && getEffectiveSize(replacedBuildings[0].type, replacedBuildings[0].orientation).d === getEffectiveSize(type, effOrientation).d
        && (isRailTrack(type) === isRailTrack(replacedBuildings[0].type))
        ? { freeformSegments: replacedBuildings[0].freeformSegments } : {}),
    };

    // Grade steep terrain under and 1 tile alongside roads & rail tracks so corridors never break
    // and adjacent lots become buildable.
    if (isRoad(type) || isRailTrack(type)) {
      levelRoadTerrain(this.state.grid, position, type, effOrientation);
    }

    // Update grid layer slot(s)
    setGridBuilding(this.state.grid, building);

    // Update state
    this.state.buildings.push(building);
    if (!this.unlimitedMoney) {
      this.state.resources.money -= cost;
    }
    this.state.updatedAt = Date.now();

    // A roundabout can cover only part of a wide road it replaces.
    for (const replaced of replacedBuildings) {
      this.removeStrandedPoles(replaced);
      this.rezoneFreedLand(replaced);
    }

    return { success: true, building };
  }

  /**
   * Zones land that replaced or moved infrastructure left bare like the lots beside it, at the usual
   * price per lot. Does nothing without a zone next to it, or the money for all of it.
   */
  private rezoneFreedLand(old: PlacedBuilding): void {
    if (isZone(old.type) || isUtilityConduit(old.type)) return;
    const { w, d } = getEffectiveSize(old.type, old.orientation);
    const area: Position[] = [];
    for (let x = old.position.x; x < old.position.x + w; x++) {
      for (let z = old.position.z; z < old.position.z + d; z++) {
        if (this.state.grid[x]?.[z] && !this.state.grid[x][z].buildingId) area.push({ x, z });
      }
    }
    const zone = getAdjacentZone(this.state, area);
    if (!zone) return;
    const { type, density } = zone;
    const lots = area.filter(position => canPlaceBuilding(
      this.state.grid, position, type, this.state.resources, true, this.state.buildings, density,
    ).valid);
    if (!lots.length) return;
    if (!this.unlimitedMoney && this.state.resources.money < lots.length * ZONE_DENSITY_COSTS[density]) return;

    const buildings = lots.flatMap(position => {
      const result = this.addBuilding(old.placedBy, position, type, density);
      return result.success ? [result.building] : [];
    });
    this.state.resources.utilities = evaluateCityUtilities(this.state).summary;
    this.broadcast(S2C.BUILDINGS_PLACED, { buildings, resources: this.state.resources });
    this.onMutated();
  }

  demolishBuilding(position: Position, layer: UtilityLayer = 'surface', parcelId?: string): { success: boolean; error?: string } {
    if (parcelId) {
      const b = this.state.buildings.find(b => b.id === parcelId && b.parcel);
      if (!b || !this.state.grid[position.x]?.[position.z]?.parcelIds?.includes(parcelId)) return { success: false, error: 'Lot not found here' };
      return this.demolishBuildingByEntity(b);
    }
    const building = findGridBuildingToDemolish(this.state.grid, this.state.buildings, position, layer);
    if (!building) {
      return { success: false, error: 'No building here' };
    }
    const result = this.demolishBuildingByEntity(building, position);
    this.removeStrandedPoles(building);
    return result;
  }

  /** Takes down power poles left standing in open water where a removed or moved road bridge used to be. */
  private removeStrandedPoles(old: PlacedBuilding): void {
    if (!isRoad(old.type)) return;
    const { w, d } = getEffectiveSize(old.type, old.orientation);
    for (let x = old.position.x; x < old.position.x + w; x++) {
      for (let z = old.position.z; z < old.position.z + d; z++) {
        const cell = this.state.grid[x]?.[z];
        if (cell?.terrain !== 'water' || cell.buildingId || !cell.powerLineId) continue;
        const pole = this.state.buildings.find(b => b.id === cell.powerLineId);
        if (pole) this.demolishBuildingByEntity(pole);
      }
    }
  }

  protected demolishBuildingByEntity(
    building: PlacedBuilding, position: Position = building.position, refund = true, reason?: 'collapse',
  ): { success: boolean; error?: string } {
    const buildingId = building.id;

    // Clear grid layer slot(s)
    clearGridBuilding(this.state.grid, building);

    // Remove building, refund half of what was actually paid (including any purchased upgrades)
    this.state.buildings = this.state.buildings.filter((b: PlacedBuilding) => b.id !== buildingId);
    if (!this.unlimitedMoney && refund) {
      const paid = getBuildingTotalInvestedCost(building) + getBridgeUpgradeSpend(this.state.grid, building);
      this.state.resources.money += Math.floor(paid / 2);
    }
    this.state.resources.utilities = evaluateCityUtilities(this.state).summary;
    this.state.updatedAt = Date.now();

    this.broadcast(S2C.BUILDING_DEMOLISHED, {
      ...(reason ? { reason } : {}),
      position,
      buildingId,
      resources: this.state.resources,
    });

    const endedFires = (this.state.emergencies ?? []).filter(e => e.source === 'blast' && e.buildingId === buildingId);
    if (endedFires.length) {
      this.state.emergencies = this.state.emergencies!.filter(e => !endedFires.includes(e));
      for (const emergency of endedFires) this.broadcast(S2C.EMERGENCY_OUTCOME, {
        outcome: { ...resolveEmergencyOutcome(emergency), resolution: reason === 'collapse' ? 'failed' : 'resolved',
          ...(reason === 'collapse' ? { destroyedBuildingId: buildingId } : {}),
          summary: reason === 'collapse' ? 'The burning building collapsed before firefighters could save it.' : 'The fire response ended when the building was removed.' },
        resources: this.state.resources,
      });
    }

    // Stations are built over the railway; taking one down leaves the line itself intact.
    if (isRailStation(building.type)) this.restoreStationTrack(building);

    // Lines that start or end at a demolished depot go with it.
    if (building.type === BuildingType.TRANS_BUS_DEPOT && this.state.busLines?.length) {
      const kept = this.state.busLines.filter(l => l.startDepotId !== buildingId && l.endDepotId !== buildingId);
      if (kept.length !== this.state.busLines.length) {
        this.state.busLines = kept;
        this.broadcast(S2C.CITY_STATE, { city: this.state, players: this.getPlayerList() });
      }
    }

    this.onMutated();
    return { success: true };
  }

  /**
   * Lays plain track back along a removed or moved station's old track row, wherever
   * nothing else now stands, so the railway it was built over stays joined up.
   * Electrified if the line either side of the platform was.
   */
  protected restoreStationTrack(station: PlacedBuilding): void {
    const row = getRailStationTrackRow(station.type, station.position, station.orientation, station.flipped);
    if (row.length === 0) return;
    const railAt = (x: number, z: number) => {
      const id = this.state.grid[x]?.[z]?.railId;
      return id ? this.state.buildings.find(b => b.id === id) : undefined;
    };
    const [ax, az] = station.orientation === 'NS' ? [0, 1] : [1, 0];
    const first = row[0];
    const last = row[row.length - 1];
    const electrified = [railAt(first.x - ax, first.z - az), railAt(last.x + ax, last.z + az)]
      .some(b => b?.type === BuildingType.RAIL_ELECTRIFIED);
    const type = electrified ? BuildingType.RAIL_ELECTRIFIED : BuildingType.RAIL_TRACK;
    const laid: PlacedBuilding[] = [];
    for (const c of row) {
      const cell = this.state.grid[c.x]?.[c.z];
      if (!cell || cell.buildingId || cell.railId) continue;
      const rail: PlacedBuilding = {
        id: newId(),
        type,
        position: { x: c.x, z: c.z },
        placedBy: station.placedBy,
        placedAt: this.state.tick,
        orientation: station.orientation === 'NS' ? 'NS' : 'EW',
      };
      setGridBuilding(this.state.grid, rail);
      this.state.buildings.push(rail);
      laid.push(rail);
    }
    if (laid.length === 0) return;
    this.state.resources.utilities = evaluateCityUtilities(this.state).summary;
    this.broadcast(S2C.BUILDINGS_PLACED, { buildings: laid, resources: this.state.resources });
  }

  /** A cannon impact. Damage and radius are fixed by the host, never supplied by the shooter. */
  applyShellBlast(x: number, z: number, elevation: number, struckId?: string): { success: boolean; damaged?: number; error?: string } {
    if (![x, z, elevation].every(Number.isFinite) || x < -.75 || z < -.75 || x > this.state.grid.length + .75 || z > this.state.grid.length + .75 || elevation < -.1) {
      return { success: false, error: 'Invalid shell impact' };
    }
    let damaged = 0;
    for (const b of [...this.state.buildings]) {
      // Surface infrastructure and empty zoning have no structure to destroy.
      if (isRoad(b.type) || isRailTrack(b.type) || isUtilityConduit(b.type) || isStuntPiece(b.type)
        || b.type === BuildingType.ZONE_AGRICULTURE || (isZone(b.type) && !b.developmentLevel)
        || (!isZone(b.type) && BUILDING_DEFS[b.type].height <= .15)) continue;
      const polygon = b.parcel?.boundary;
      const { w, d } = getEffectiveSize(b.type, b.orientation, b.farm);
      const point = { x, z };
      const distance = polygon
        ? pointInPolygon(point, polygon) ? 0 : Math.min(...polygon.map((p, i) => pointSegmentDistance(point, p, polygon[(i + 1) % polygon.length])))
        : Math.hypot(Math.max(b.position.x - x, 0, x - b.position.x - w), Math.max(b.position.z - z, 0, z - b.position.z - d));
      const direct = b.id === struckId && distance < .12;
      if (distance >= .75 || (!direct && elevation > .75)) continue;
      const damage = direct ? .4 : .28 * (1 - distance / .75);
      b.blastDamage = Math.min(1, (b.blastDamage ?? 0) + damage);
      damaged++;
      if (b.blastDamage >= .65) {
        b.blastFire ??= { remaining: BUILDING_BURN_SECONDS };
        if (b.blastDamage >= 1 - 1e-6 && !b.blastFire.collapsing) {
          b.blastFire.remaining = Math.min(b.blastFire.remaining, 1.2);
          b.blastFire.responseRemaining = 0;
        }
        this.ensureBuildingFireIncident(b);
      }
      this.broadcast(S2C.BUILDING_UPDATED, { building: b, resources: this.state.resources });
    }
    if (damaged) { this.state.updatedAt = Date.now(); this.onMutated(); }
    return { success: true, damaged };
  }

  private ensureBuildingFireIncident(building: PlacedBuilding): void {
    const active = this.state.emergencies ??= [];
    const existing = active.find(e => e.kind === 'fire' && e.buildingId === building.id);
    if (existing?.source === 'blast') return;
    const emergency: CityEmergency = existing ?? { id: newId(), kind: 'fire', buildingId: building.id,
      position: { ...building.position }, startedAtTick: this.state.tick, deadlineTick: this.state.tick + EMERGENCY_DEADLINE_TICKS.fire };
    emergency.source = 'blast';
    if (!existing) active.push(emergency);
    else if (emergency.respondingAtTick !== undefined && !building.blastFire!.collapsing) building.blastFire!.responseRemaining = BUILDING_FIRE_RESPONSE_SECONDS;
    this.broadcast(S2C.EMERGENCY_STARTED, { emergency });
  }

  /** Combat time is independent of town growth, which rests while the player explores. */
  advanceBuildingFires(seconds: number): void {
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    let changed = false;
    for (const b of [...this.state.buildings]) {
      const fire = b.blastFire; if (!fire) continue;
      changed = true;
      this.ensureBuildingFireIncident(b);
      let elapsed = seconds;
      if (!fire.collapsing && (fire.responseRemaining ?? 0) > 0) {
        const held = Math.min(elapsed, fire.responseRemaining!);
        fire.responseRemaining! -= held; elapsed -= held;
        if (elapsed <= 0) continue;
      }
      const left = Math.max(0, fire.remaining - elapsed);
      if (fire.remaining > elapsed) { fire.remaining = left; continue; }
      if (fire.collapsing) { this.demolishBuildingByEntity(b, b.position, false, 'collapse'); continue; }
      // Keep the footprint while the original model visibly crumples into its foundations.
      const overflow = Math.max(0, elapsed - fire.remaining);
      b.blastDamage = 1; fire.collapsing = true; fire.remaining = Math.max(0, BUILDING_COLLAPSE_SECONDS - overflow);
      this.broadcast(S2C.BUILDING_UPDATED, { building: b, resources: this.state.resources });
      if (!fire.remaining) this.demolishBuildingByEntity(b, b.position, false, 'collapse');
    }
    if (changed) { this.state.updatedAt = Date.now(); this.onMutated(); }
  }

  setBuildingFleetSize(buildingId: string, fleetSize: number): { success: boolean; building?: PlacedBuilding; error?: string } {
    const building = this.state.buildings.find(b => b.id === buildingId);
    if (!building) {
      return { success: false, error: 'Building not found' };
    }
    const cfg = SERVICE_BUILDING_FLEETS[building.type];
    if (!cfg) {
      return { success: false, error: 'This building does not operate a vehicle fleet' };
    }
    if (!Number.isFinite(fleetSize)) {
      return { success: false, error: 'Invalid fleet size' };
    }
    const clamped = Math.max(0, Math.min(cfg.maxFleet, Math.round(fleetSize)));
    if (clamped === cfg.defaultFleet) {
      delete building.fleetSize;
    } else {
      building.fleetSize = clamped;
    }
    this.state.updatedAt = Date.now();
    this.broadcast(S2C.BUILDING_UPDATED, {
      building,
      resources: this.state.resources,
    });
    this.onMutated();
    return { success: true, building };
  }

  setBuildingPumpLevel(buildingId: string, pumpLevel: number): { success: boolean; building?: PlacedBuilding; error?: string } {
    const building = this.state.buildings.find(b => b.id === buildingId);
    if (!building) {
      return { success: false, error: 'Building not found' };
    }
    const cfg = UTILITY_PUMP_LEVELS[building.type];
    if (!cfg) {
      return { success: false, error: 'This building does not have adjustable pump power levels' };
    }
    if (!Number.isFinite(pumpLevel)) {
      return { success: false, error: 'Invalid pump power level' };
    }
    const clamped = Math.max(1, Math.min(cfg.maxLevel, Math.round(pumpLevel)));
    if (clamped === cfg.defaultLevel) {
      delete building.pumpLevel;
    } else {
      building.pumpLevel = clamped;
    }
    this.state.updatedAt = Date.now();
    this.broadcast(S2C.BUILDING_UPDATED, {
      building,
      resources: this.state.resources,
    });
    this.onMutated();
    return { success: true, building };
  }

  upgradeBuilding(buildingId: string): { success: boolean; building?: PlacedBuilding; error?: string } {
    const idx = this.state.buildings.findIndex(b => b.id === buildingId);
    if (idx === -1) {
      return { success: false, error: 'Building not found' };
    }
    const building = this.state.buildings[idx];
    if (!isUpgradableBuilding(building.type)) {
      return { success: false, error: 'This building cannot be upgraded' };
    }
    const nextTier = getNextUpgradeTier(building);
    if (!nextTier) {
      return { success: false, error: 'Building is already at maximum upgrade level' };
    }
    const cost = getUpgradeTierCost(building.type, nextTier.tier);
    if (!this.unlimitedMoney && this.state.resources.money < cost) {
      return { success: false, error: `Insufficient funds (need ${formatMoney(cost)})` };
    }

    if (!this.unlimitedMoney) {
      this.state.resources.money -= cost;
    }

    // Replace object reference so persistence diffs detect the updated building row
    const updated: PlacedBuilding = {
      ...building,
      upgradeLevel: nextTier.tier,
    };
    this.state.buildings[idx] = updated;
    this.state.resources.utilities = evaluateCityUtilities(this.state).summary;
    this.state.updatedAt = Date.now();

    this.broadcast(S2C.BUILDING_UPDATED, {
      building: updated,
      resources: this.state.resources,
    });
    this.onMutated();
    return { success: true, building: updated };
  }

  /** Buys the next upgrade for the whole bridge `buildingId` is part of. Pieces that already have it are not charged again. */
  upgradeBridge(buildingId: string): { success: boolean; error?: string } {
    const road = this.state.buildings.find(b => b.id === buildingId);
    const bridge = road && getBridge(this.state.grid, this.state.buildings, road);
    if (!bridge) return { success: false, error: 'This is not a bridge' };
    const next = getNextBridgeUpgrade(this.state.grid, bridge);
    if (!next) return { success: false, error: 'This bridge is already fully upgraded' };
    if (!this.unlimitedMoney) {
      if (this.state.resources.money < next.cost) {
        return { success: false, error: `Insufficient funds (need ${formatMoney(next.cost)})` };
      }
      this.state.resources.money -= next.cost;
    }
    const { tier } = next.tier;
    this.updateBuildings(bridge.pieces, b => ({ ...b, bridgeLevel: Math.max(b.bridgeLevel ?? 0, tier) }));
    return { success: true };
  }

  /** Restyles or repaints the whole bridge `buildingId` is part of. */
  styleBridge(buildingId: string, look: Partial<BridgeLook>): { success: boolean; error?: string } {
    const road = this.state.buildings.find(b => b.id === buildingId);
    const bridge = road && getBridge(this.state.grid, this.state.buildings, road);
    if (!bridge) return { success: false, error: 'This is not a bridge' };
    const { style = bridge.style, paint = bridge.paint } = look;
    if (!BRIDGE_STYLES.includes(style) || !BRIDGE_PAINTS.includes(paint)) {
      return { success: false, error: 'Unknown bridge style' };
    }
    this.updateBuildings(bridge.pieces, ({ bridgeStyle: _style, bridgePaint: _paint, ...b }) => ({
      ...b,
      ...(style === 'standard' ? {} : { bridgeStyle: style }),
      ...(paint === 'steel' ? {} : { bridgePaint: paint }),
    }));
    return { success: true };
  }

  /** Swaps buildings for changed copies, so persistence sees them, and tells every player. */
  private updateBuildings(targets: readonly PlacedBuilding[], change: (building: PlacedBuilding) => PlacedBuilding): void {
    const updated = new Map(targets.map(b => [b.id, change(b)]));
    this.state.buildings = this.state.buildings.map(b => updated.get(b.id) ?? b);
    this.state.updatedAt = Date.now();
    this.broadcast(S2C.BUILDINGS_UPDATED, { buildings: [...updated.values()], resources: this.state.resources });
    this.onMutated();
  }

  /**
   * Relocates an existing non-road, non-conduit building to `position` (and optional `orientation`),
   * preserving its ID, upgrades, fleet size, pump level, zone development level, and resident assignments.
   */
  moveBuilding(
    buildingId: string,
    position: Position,
    orientation?: RoadOrientation,
    heading?: Heading,
  ): { success: boolean; building?: PlacedBuilding; error?: string } {
    if (!position || !Number.isInteger(position.x) || !Number.isInteger(position.z)) {
      return { success: false, error: 'Invalid target position' };
    }
    if (heading !== undefined && !isHeading(heading)) {
      return { success: false, error: 'Invalid heading' };
    }
    if (orientation !== undefined && orientation !== 'EW' && orientation !== 'NS') {
      return { success: false, error: 'Invalid orientation' };
    }

    const idx = this.state.buildings.findIndex(b => b.id === buildingId);
    if (idx === -1) {
      return { success: false, error: 'Building not found' };
    }
    const building = this.state.buildings[idx];
    if (building.farm || building.parcel || isRoad(building.type) || isRailTrack(building.type) || isUtilityConduit(building.type)) {
      return { success: false, error: 'This structure cannot be moved' };
    }

    const effOrientation: RoadOrientation | undefined = isWaterfront(building.type)
      ? resolveWaterfrontOrientation(
          this.state.grid,
          position,
          building.type,
          this.state.buildings,
          orientation ?? building.orientation ?? 'EW',
          building.id,
        )
      : (orientation ?? building.orientation);
    // A stunt piece keeps the way it points unless it is turned as it moves.
    const effHeading = isStuntPiece(building.type) ? heading ?? building.heading : undefined;

    if (
      position.x === building.position.x
      && position.z === building.position.z
      && (effOrientation ?? undefined) === (building.orientation ?? undefined)
      && effHeading === building.heading
    ) {
      return { success: true, building };
    }

    const check = canPlaceBuilding(
      this.state.grid,
      position,
      building.type,
      this.state.resources,
      true,
      this.state.buildings,
      building.density,
      effOrientation,
      building.id,
    );
    if (!check.valid) {
      return { success: false, error: check.reason };
    }

    const flipped = isRailStationFlipped(
      this.state.grid, position, building.type, effOrientation, this.state.buildings, building.id,
    );

    // Clear old grid cells first so partial overlaps with the previous footprint stay clean
    clearGridBuilding(this.state.grid, building);

    // Demolish any replaceable zoned tiles underneath the new footprint
    for (const replaced of getReplacedBuildings(
      this.state.grid,
      position,
      building.type,
      this.state.buildings,
      effOrientation,
      building.id,
    )) {
      this.demolishBuildingByEntity(replaced);
    }

    const moved: PlacedBuilding = {
      ...building,
      position: { x: position.x, z: position.z },
      ...(effOrientation ? { orientation: effOrientation } : {}),
    };
    if (!effOrientation) {
      delete moved.orientation;
    }
    if (flipped) moved.flipped = true;
    else delete moved.flipped;
    if (effHeading) moved.heading = effHeading;
    else delete moved.heading;

    const currentIdx = this.state.buildings.findIndex(b => b.id === building.id);
    if (currentIdx === -1) {
      this.state.buildings.push(moved);
    } else {
      this.state.buildings[currentIdx] = moved;
    }
    setGridBuilding(this.state.grid, moved);
    if (isRailStation(building.type)) this.restoreStationTrack(building);

    // Keep any active emergency marker pinned to the building's new coordinates
    if (this.state.emergencies) {
      for (const em of this.state.emergencies) {
        if (em.buildingId === moved.id) {
          em.position = { x: moved.position.x, z: moved.position.z };
        }
      }
    }

    this.state.resources.utilities = evaluateCityUtilities(this.state).summary;
    this.state.updatedAt = Date.now();

    this.broadcast(S2C.BUILDING_UPDATED, {
      building: moved,
      resources: this.state.resources,
    });
    this.removeStrandedPoles(building);
    this.rezoneFreedLand(building);
    this.onMutated();
    return { success: true, building: moved };
  }

  rename(input: unknown): { success: boolean; error?: string } {
    const name = typeof input === 'string' ? input.trim() : '';
    if (!name || name.length > MAX_CITY_NAME_LENGTH || /[\x00-\x1f\x7f]/.test(name)) {
      return { success: false, error: `City names must be 1–${MAX_CITY_NAME_LENGTH} characters` };
    }
    this.state.name = name;
    this.state.updatedAt = Date.now();
    this.broadcast(S2C.CITY_STATE, { city: this.state, players: this.getPlayerList() });
    this.onMutated();
    return { success: true };
  }

  setStreetNames(input: unknown): { success: boolean; error?: string } {
    const value = input as StreetNaming | null;
    if (!value || !Object.hasOwn(STREET_THEMES, value.theme) || !Number.isSafeInteger(value.seed)
      || !value.names || typeof value.names !== 'object' || Array.isArray(value.names)) return { success: false, error: 'Invalid street collection' };
    const allowed = new Set(collectStreets(this.state.buildings).flatMap(street => street.cells));
    const names: Record<string, string> = {};
    if (Object.keys(value.names).length > allowed.size) return { success: false, error: 'Too many street names' };
    for (const [key, name] of Object.entries(value.names)) {
      if (!allowed.has(key) || typeof name !== 'string' || !name.trim() || name.trim().length > 32 || /[\x00-\x1f\x7f]/.test(name)) return { success: false, error: 'Street names must be 1–32 characters' };
      names[key] = name.trim();
    }
    let custom: StreetNaming['custom'];
    if (value.custom !== undefined) {
      custom = sanitizeCustomStreetNames(value.custom);
      if (!custom) return { success: false, error: 'Invalid custom street naming' };
    }
    this.state.streetNaming = { theme: value.theme, seed: value.seed, names, ...(custom ? { custom } : {}) };
    this.state.updatedAt = Date.now();
    this.broadcast(S2C.CITY_STATE, { city: this.state, players: this.getPlayerList() });
    this.onMutated();
    return { success: true };
  }

  /**
   * Creates a bus line, or replaces one when `input.id` names an existing line.
   * New stops are paid for; the line's route must drive from depot to depot.
   */
  saveBusLine(input: unknown): { success: boolean; lineId?: string; cost?: number; error?: string } {
    const { line, error } = sanitizeBusLine(this.state, input, newId());
    if (!line) return { success: false, error };
    const lines = this.state.busLines ?? [];
    const index = lines.findIndex(l => l.id === line.id);
    const cost = getBusLineCost(line, index >= 0 ? lines[index] : undefined);
    if (!this.unlimitedMoney && this.state.resources.money < cost) {
      return { success: false, error: `Insufficient funds (need ${formatMoney(cost)})` };
    }
    if (!this.unlimitedMoney) this.state.resources.money -= cost;
    this.state.busLines = index >= 0 ? lines.map((l, i) => (i === index ? line : l)) : [...lines, line];
    this.state.updatedAt = Date.now();
    this.broadcast(S2C.CITY_STATE, { city: this.state, players: this.getPlayerList() });
    this.onMutated();
    return { success: true, lineId: line.id, cost };
  }

  setTerrainEdits(
    input: unknown,
    terrainScale?: number,
  ): { success: boolean; terrainEdits?: TerrainEdits; waterChanged?: boolean; error?: string } {
    const clean = sanitizeTerrainEdits(input, this.state.grid.length);
    const { edits: synced, applied } = syncCityTerrainWater(this.state, clean, {
      previousEdits: this.state.terrainEdits,
      terrainScale,
    });
    this.state.terrainEdits = synced;
    this.state.updatedAt = Date.now();
    if (applied.changed) {
      this.broadcast(S2C.CITY_STATE, {
        city: this.state,
        players: this.getPlayerList(),
      });
    }
    this.onMutated();
    return { success: true, terrainEdits: synced, waterChanged: applied.changed };
  }

  deleteBusLine(lineId: string): { success: boolean; error?: string } {
    const lines = this.state.busLines ?? [];
    if (!lines.some(l => l.id === lineId)) return { success: false, error: 'That bus line no longer exists' };
    this.state.busLines = lines.filter(l => l.id !== lineId);
    this.state.updatedAt = Date.now();
    this.broadcast(S2C.CITY_STATE, { city: this.state, players: this.getPlayerList() });
    this.onMutated();
    return { success: true };
  }

  setTaxRate(rate: number): { success: boolean; error?: string } {
    return this.setTaxRates({ residential: rate, commercial: rate, industrial: rate });
  }

  setTaxRates(partial: Partial<TaxRates>): { success: boolean; error?: string } {
    const current = getEffectiveTaxRates(this.state.resources);
    const next: TaxRates = {
      residential: partial.residential ?? current.residential,
      commercial: partial.commercial ?? current.commercial,
      industrial: partial.industrial ?? current.industrial,
    };

    for (const rate of [next.residential, next.commercial, next.industrial]) {
      if (rate < MIN_TAX_RATE || rate > MAX_TAX_RATE || !Number.isInteger(rate)) {
        return { success: false, error: 'Invalid tax rate' };
      }
    }

    this.state.resources.taxRates = next;
    this.state.resources.taxRate = getAverageTaxRate(next);
    this.state.updatedAt = Date.now();

    this.broadcast(S2C.RESOURCES_UPDATE, {
      resources: this.state.resources,
      tick: this.state.tick,
      clock: this.state.clock,
    });

    this.onMutated();
    return { success: true };
  }

  /**
   * Sign a supply contract with a neighbouring town, or amend the one already
   * held for that service and town: deliver `amount` per tick at `price` per unit.
   * The buyer and the connection are checked every tick, not here, since the
   * room does not know the world around it.
   */
  signUtilityContract(
    kind: UtilityExportKind,
    cityId: string,
    cityName: string,
    amount: number,
    price: number,
    entry?: UtilityEntry,
  ): { success: boolean; error?: string; contract?: UtilityContract } {
    const refused = validateUtilityContract({ kind, cityId, amount, price });
    if (refused) return { success: false, error: refused };
    if (cityId === this.state.id) return { success: false, error: 'A town cannot supply itself' };

    const contracts = this.state.resources.utilityContracts ?? [];
    const existing = contracts.find(c => c.kind === kind && c.cityId === cityId);
    const name = String(cityName || existing?.cityName || 'Neighbouring town').slice(0, 60);
    let contract: UtilityContract;
    if (existing) {
      contract = { ...existing, cityName: name, amount, price, ...(entry ? { entry } : {}) };
      this.state.resources.utilityContracts = contracts.map(c => c.id === existing.id ? contract : c);
    } else {
      if (contracts.length >= UTILITY_CONTRACT_MAX_COUNT) {
        return { success: false, error: 'Too many contracts: cancel one first' };
      }
      contract = { id: newId(), kind, cityId, cityName: name, amount, price, signedAtTick: this.state.tick, realUnits: true, realMoney: true, ...(entry ? { entry } : {}) };
      this.state.resources.utilityContracts = [...contracts, contract];
    }
    this.state.updatedAt = Date.now();
    this.broadcastResources();
    this.onMutated();
    return { success: true, contract };
  }

  /** End a supply contract. Deliveries and payments stop from the next tick. */
  cancelUtilityContract(contractId: string): { success: boolean; error?: string } {
    const contracts = this.state.resources.utilityContracts ?? [];
    if (!contracts.some(c => c.id === contractId)) return { success: false, error: 'Contract not found' };
    this.state.resources.utilityContracts = contracts.filter(c => c.id !== contractId);
    this.state.updatedAt = Date.now();
    this.broadcastResources();
    this.onMutated();
    return { success: true };
  }

  /** Borrow money: the principal lands in the treasury now and is repaid every tick. */
  takeLoan(amount: number, termDays: number): { success: boolean; error?: string } {
    const check = validateLoanRequest(this.state, amount, termDays);
    if (!check.valid) {
      return { success: false, error: check.reason };
    }

    const loan = createLoan(newId(), amount, termDays, this.state.tick, this.state);
    this.state.resources.loans = [...(this.state.resources.loans ?? []), loan];
    this.state.resources.money += amount;
    this.state.updatedAt = Date.now();

    this.broadcastResources();
    this.onMutated();
    return { success: true };
  }

  /**
   * An explore-mode driver buys `amount` (0..1) of a car service: crash repairs
   * at an Auto Repair Garage, or a tank's worth of fuel at a Gas Station. The
   * building must exist and sell it, and the treasury must cover the bill.
   */
  payCarService(service: CarService, buildingId: string, amount: number): { success: boolean; cost?: number; error?: string } {
    if (!(service in CAR_SERVICE_BUILDINGS)) return { success: false, error: 'Unknown car service' };
    const seller = operatingCity(this.state).buildings.find(b => b.id === buildingId);
    if (!seller || seller.type !== CAR_SERVICE_BUILDINGS[service]) {
      return { success: false, error: service === 'fuel' ? 'No gas station here' : 'No repair garage here' };
    }
    const cost = carServiceCost(service, amount);
    if (cost <= 0) return { success: false, error: service === 'fuel' ? 'The tank is already full' : 'Nothing to repair' };
    if (!this.unlimitedMoney && this.state.resources.money < cost) {
      return { success: false, cost, error: `Insufficient funds (need ${formatMoney(cost)})` };
    }
    if (!this.unlimitedMoney) this.state.resources.money -= cost;
    this.state.updatedAt = Date.now();
    this.broadcastResources();
    this.onMutated();
    return { success: true, cost };
  }

  /** Pay off the whole remaining balance of one loan. */
  repayLoan(loanId: string): { success: boolean; error?: string } {
    const loans = this.state.resources.loans ?? [];
    const loan = loans.find(l => l.id === loanId);
    if (!loan) {
      return { success: false, error: 'Loan not found' };
    }
    if (!this.unlimitedMoney && this.state.resources.money < loan.remaining) {
      return { success: false, error: 'Not enough money to repay this loan' };
    }

    if (!this.unlimitedMoney) {
      this.state.resources.money -= loan.remaining;
    }
    this.state.resources.loans = loans.filter(l => l.id !== loanId);
    this.state.updatedAt = Date.now();

    this.broadcastResources();
    this.onMutated();
    return { success: true };
  }

  protected broadcastResources(): void {
    this.broadcast(S2C.RESOURCES_UPDATE, {
      resources: this.state.resources,
      tick: this.state.tick,
      clock: this.state.clock,
    });
  }

  setUnlimitedMoney(enabled: boolean): void {
    this.unlimitedMoney = enabled;
    this.broadcast(S2C.RESOURCES_UPDATE, {
      resources: this.state.resources,
      tick: this.state.tick,
      clock: this.state.clock,
    });
  }

  restart(): void {
    this.lastEmergencySpawnTick = 0;
    this.state = {
      ...this.state,
      ...createStarterLayout(this.id, this.state.ownerId, this.state.siteId, this.state.tile),
      resources: createInitialResources(),
      tick: 0,
      emergencies: [],
      busLines: [],
      terrainEdits: undefined,
      updatedAt: Date.now(),
    };

    // Broadcast fresh state to all players via channel
    this.broadcast(S2C.CITY_STATE, {
      city: this.state,
      players: this.getPlayerList(),
    });

    this.onMutated();
  }

  /** Replace the city with a planned town. */
  generateTown(settings: TownSettings, neighbors: readonly EdgeConnection[] = []): void {
    this.lastEmergencySpawnTick = 0;
    const terrain = createEmptyGrid();
    applySiteTerrain(terrain, this.state.siteId, this.state.tile);
    const plan = planTown(terrain, settings, newId(), this.state.ownerId, neighbors, this.state);
    this.state = {
      ...this.state,
      ...plan,
      resources: createInitialResources(calculatePlannedTownMoney(plan.buildings)),
      tick: 0,
      emergencies: [],
      busLines: [],
      terrainEdits: undefined,
      updatedAt: Date.now(),
    };
    this.state.resources.utilities = evaluateCityUtilities(this.state).summary;

    this.broadcast(S2C.CITY_STATE, {
      city: this.state,
      players: this.getPlayerList(),
    });

    this.onMutated();
  }

  /**
   * Builds what the city is missing in the given categories, spending at most `budget`.
   * Plans against the live city, so a preview that has gone stale can't overspend.
   * `waterDeals` are for the caller to pass on to the towns that will supply the water.
   */
  autoMaintain(
    playerId: string, categories: readonly MaintenanceCategory[], budget: number, modernize = true,
    waterSuppliers?: readonly WaterSupplier[], keepSolvent = false,
  ): MaintenanceResult {
    const plan = planMaintenance(this.state, this.maintenanceOptions(categories, budget, modernize, waterSuppliers));
    return this.applyMaintenancePlan(playerId, plan, waterSuppliers, keepSolvent);
  }

  /** What `planMaintenance` is asked for this city, so the planning can also happen elsewhere (a worker). */
  maintenanceOptions(
    categories: readonly MaintenanceCategory[], budget: number, modernize = true, waterSuppliers?: readonly WaterSupplier[],
  ): MaintenanceOptions {
    const limit = this.unlimitedMoney ? budget : Math.min(budget, this.state.resources.money);
    return { categories, budget: limit, modernize, waterSuppliers };
  }

  /**
   * Carries out a plan made by `planMaintenance`. The plan may have been made a moment ago
   * against a copy of the city: work that no longer fits is skipped, and a plan the town
   * can no longer pay for is turned down whole.
   */
  applyMaintenancePlan(
    playerId: string, plan: MaintenancePlan, waterSuppliers?: readonly WaterSupplier[], keepSolvent = false,
  ): MaintenanceResult {
    const steps = this.applyMaintenancePlanInSteps(playerId, plan, waterSuppliers, keepSolvent);
    for (;;) {
      const next = steps.next();
      if (next.done) return next.value;
    }
  }

  /**
   * `applyMaintenancePlan` a little at a time: it stops after each piece of work that viewers
   * redraw the town for, so a caller can let the page draw a frame before going on. The town
   * is whole at every stop; work that no longer fits when its turn comes is skipped.
   */
  *applyMaintenancePlanInSteps(
    playerId: string, plan: MaintenancePlan, waterSuppliers?: readonly WaterSupplier[], keepSolvent = false,
  ): Generator<void, MaintenanceResult, void> {
    if (!plan.actions.length) {
      return { success: false, error: plan.limitedByBudget ? 'Not enough money for any of the work' : 'Nothing needs doing' };
    }

    if (keepSolvent && !this.unlimitedMoney && plan.incomeAfter < 0 && plan.incomeAfter < plan.incomeBefore) {
      return { success: false, error: 'The upkeep would leave the city losing money' };
    }
    if (!this.unlimitedMoney && plan.cost > this.state.resources.money) {
      return { success: false, error: 'Not enough money for the work any more' };
    }

    const realIds = new Map<string, string>();
    const placed: PlacedBuilding[] = [];
    for (const action of plan.actions) {
      if (action.kind !== 'place') continue;
      const result = this.addBuilding(playerId, action.position, action.type, action.density, action.orientation);
      if (!result.success) continue;
      realIds.set(action.buildingId, result.building.id);
      placed.push(result.building);
    }
    if (placed.length) {
      this.scheduleWork(placed);
      this.state.resources.utilities = evaluateCityUtilities(this.state).summary;
      for (let start = 0; start < placed.length; start += PLAN_STEP_BUILDINGS) {
        if (start) yield;
        this.broadcast(S2C.BUILDINGS_PLACED, {
          buildings: placed.slice(start, start + PLAN_STEP_BUILDINGS),
          resources: this.state.resources,
        });
      }
    }
    for (const action of plan.actions) {
      const id = realIds.get(action.buildingId) ?? action.buildingId;
      if (action.kind !== 'upgrade' && action.kind !== 'pump') continue;
      yield;
      if (action.kind === 'upgrade') this.upgradeBuilding(id);
      else this.setBuildingPumpLevel(id, action.level);
    }
    const densify = plan.actions.flatMap(a => a.kind === 'densify' ? [a.buildingId] : []);
    if (densify.length) {
      yield;
      this.densifyZones(densify);
    }
    // Old plants run until everything being built is ready, so the city never goes dark.
    // If part of the plan could not be built they are still needed, and stay.
    if (placed.length === plan.actions.filter(a => a.kind === 'place').length) {
      const now = this.state.clock.gameTimeMs;
      const readyAt = this.state.buildings.reduce((at, b) => Math.max(at, b.construction?.end ?? 0), now);
      const retired = new Set(plan.actions.filter(a => a.kind === 'retire').map(a => a.buildingId));
      for (const building of this.state.buildings.filter(b => retired.has(b.id))) {
        yield;
        building.retireAt = readyAt;
        this.broadcast(S2C.BUILDING_UPDATED, { building, resources: this.state.resources });
      }
      this.removeRetired();
    }
    const waterDeals = plan.actions.flatMap((action): WaterDeal[] => {
      const supplier = action.kind === 'import' && waterSuppliers?.find(s => s.cityId === action.cityId);
      if (!supplier) return [];
      const { cityId, cityName, along, amount, price, cost } = action;
      if (!this.unlimitedMoney) this.state.resources.money -= cost;
      return [{
        cityId, cityName, along, amount, price,
        direction: getOppositeDirection(supplier.direction),
        pipes: supplier.current ? [] : supplier.pipesTo(along),
      }];
    });
    if (waterDeals.length) this.broadcastResources();
    this.onMutated();
    return { success: true, cost: plan.cost, actionCount: plan.actions.length, waterDeals };
  }

  /** Moves fully grown lots up to the next density in place, so the people in them stay. */
  private densifyZones(ids: readonly string[]): void {
    if (!ids.length) return;
    const wanted = new Set(ids);
    let crews = countFreeCrews(this.state);
    const changed: import('../types/events.js').ZoneGrowthPayload['buildings'] = [];
    for (const b of this.state.buildings) {
      if (!crews) break;
      const density = wanted.has(b.id) && !isUnderConstruction(b, this.state.clock.gameTimeMs) ? getNextZoneDensity(b) : null;
      if (!density) continue;
      const cost = getDensifyCost(b, density);
      if (!this.unlimitedMoney) {
        if (this.state.resources.money < cost) break;
        this.state.resources.money -= cost;
      }
      developZone(b, DENSIFIED_ZONE_LEVEL, density, this.state);
      crews--;
      changed.push({ id: b.id, density, developmentLevel: DENSIFIED_ZONE_LEVEL, developedAt: this.state.tick, construction: b.construction });
    }
    if (!changed.length) return;
    this.state.resources.utilities = evaluateCityUtilities(this.state).summary;
    this.state.updatedAt = Date.now();
    this.broadcast(S2C.ZONE_GROWTH, { buildings: changed });
    this.broadcastResources();
  }

  /** Takes on a deal to supply a neighbouring town with water. The buyer has paid for the pipes it needs. */
  supplyWater(playerId: string, buyer: { id: string; name: string }, deal: WaterDeal): { success: boolean; error?: string } {
    const { unlimitedMoney } = this;
    const placed: PlacedBuilding[] = [];
    this.unlimitedMoney = true;
    try {
      for (const position of deal.pipes) {
        const result = this.addBuilding(playerId, position, BuildingType.UTILITY_WATER_PIPE);
        if (result.success) placed.push(result.building);
      }
    } finally {
      this.unlimitedMoney = unlimitedMoney;
    }
    if (placed.length) {
      this.state.resources.utilities = evaluateCityUtilities(this.state).summary;
      this.broadcast(S2C.BUILDINGS_PLACED, { buildings: placed, resources: this.state.resources });
    }
    return this.signUtilityContract('water', buyer.id, buyer.name, deal.amount, deal.price, { direction: deal.direction, along: deal.along });
  }

  /** Takes down buildings whose replacements are now running. */
  private removeRetired(): void {
    // What replaces them may still be waiting for a crew.
    if (this.state.buildings.some(b => b.construction?.queued)) return;
    const now = this.state.clock.gameTimeMs;
    const retired = this.state.buildings.filter(x => x.retireAt !== undefined && x.retireAt <= now);
    for (const b of retired) this.demolishBuildingByEntity(b);
    for (const b of retired) this.rezoneFreedLand(b);
  }

  getPlayerList(): Player[] {
    return Array.from(this.players.values()).map(e => e.player);
  }

  // Set message manager for this room
  setMessageManager(messageManager: CityMessageSink): void {
    this.messageManager = messageManager;
  }

  /** Sends an event to everyone in this city. Subclasses pick the transport. */
  protected broadcast(_event: string, _data: unknown): void {}

  /** Called after any change worth persisting. Subclasses decide how to save. */
  protected onMutated(): void {}
}
