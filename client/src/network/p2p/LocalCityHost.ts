import { validParcelStroke, isParcelZone } from '@cityzen/shared';
import { isValidFreeformPath, supportsFreeformTransport } from '@cityzen/shared';
import {
  BuildingType, autoMaintenanceFor, isFarmUse,
  type AutoMaintenanceSchedule,
  type CityState,
  type CultureConfig,
  type MaintenanceCategory,
  type MaintenancePlan,
  type MaintenanceResult,
  type WaterSupplier,
  type PackedPopulation,
  type EdgeDirection,
  type GameClock,
  type RemoteStarterHub,
  type StarterEntrance,
  type TilePosition,
  type PlaceBuildingsPayload,
  type PlacedBuilding,
  type SerializedPerson,
  type WorldCityEntry,
  type WorldState,
  CityRoom,
  DEFAULT_GRID_SIZE,
  HOME_TILE,
  MAX_TOWN_GRID_SIZE,
  expandCityGrid,
  normalizeTownGridSize,
  tileSpanForGridSize,
  townsOverlapTiles,
  EARTH_SITES,
  applySiteTerrain,
  applyCultureToCity,
  applyCultureStreetNaming,
  climateAt,
  createInitialHistoryProgress,
  formatLocationRestriction,
  getActiveScenario,
  isSiteAllowedForCulture,
  normalizeCultureId,
  normalizeGeoAnchor,
  DEFAULT_CULTURE_ID,
  chooseRemoteStarterHub,
  isBuildingAllowedInEra,
  chooseStarterEntrance,
  starterEntrancesFor,
  starterTracksFor,
  createEmptyGrid,
  getOppositeDirection,
  isTileInRegion,
  loadSiteRegion,
  neighbourTile,
  tileKey,
  tileOf,
  tileWorldPosition,
  INITIAL_CITY_SEED,
  MAINTENANCE_CATEGORIES,
  PopulationManager,
  S2C,
  TICK_INTERVAL_MS,
  WorldTickEngine,
  ZoneDensity,
  calculateEdgeConnections, operatingCity,
  findGridBuildingToDemolish,
  findWaterSuppliers,
  getSite,
  isAirport,
  isPackedPopulation,
  isRailTrack,
  isRoad,
  isUnderConstruction,
  isUtilityConduit,
  isCityWall,
  isZone,
  newId,
  normalizeTownSettings,
  getTownNeighborConnections,
  type UtilityExportKind,
  isHeading,
} from '@cityzen/shared';
import type { OwnedCityRecord, OwnedWorldRecord } from './LocalStore.js';
import type { TownRecord } from '../../cart/townCart.js';
import { resolveSiteConflicts } from './siteConflict.js';
import { createMaintenancePlanner, type MaintenancePlanner } from './maintenancePlanner.js';

export interface CommandResult {
  success: boolean;
  error?: string;
  code?: string;
  [key: string]: unknown;
}

/** Who holds the land a town would go on. */
export interface LandHolder {
  cityId: string;
  name: string;
  /** One of this player's own towns. */
  own: boolean;
}

export interface TownImportResult {
  imported: string[];
  /** Names of towns left out because someone else holds their land. */
  skipped: string[];
}

export interface CityEventSink {
  /** Send an event to viewers of a specific owned city (or only `onlyPeerId` when set). */
  onCityEvent(cityId: string, event: string, data: unknown, onlyPeerId?: string | 'local'): void;
  /** Called whenever our owned world entries change (claim, road edge, summary). */
  onOwnedSummariesChanged(entries: WorldCityEntry[]): void;
  /** Called when residents of an owned city want to migrate to a remote peer's city. */
  onRemoteMigration(fromCityId: string, toCityId: string, personIds: string[]): void;
  /** Called when Auto maintain, running by itself, has ordered work in a town. */
  onAutoMaintained?(cityName: string, cost: number, cityId: string): void;
  /** Persist our owned world state to IndexedDB. The record holds the live cities: copy it before waiting for anything slow. */
  persist(record: OwnedWorldRecord): Promise<void>;
}

/** Where a newly founded town sits in its region and where its starter street and track come in. */
interface NewTownStart {
  tile?: TilePosition;
  entrance?: StarterEntrance;
  tracks?: StarterEntrance[];
  remoteHub?: RemoteStarterHub;
  gridSize?: number;
}

/** One owned city whose broadcasts route through LocalCityHost. */
class OwnedPeerCityRoom extends CityRoom {
  constructor(
    id: string,
    name: string,
    ownerId: string,
    ownerName: string,
    existing: CityState | undefined,
    siteId: string | undefined,
    private readonly onEvent: (event: string, data: unknown) => void,
    private readonly onDirty: () => void,
    start: NewTownStart = {},
  ) {
    super(id, name, ownerId, ownerName, existing, siteId, start.tile, start.entrance, start.tracks, start.remoteHub, start.gridSize);
  }

  protected override broadcast(event: string, data: unknown): void {
    this.onEvent(event, data);
  }

  protected override onMutated(): void {
    this.onDirty();
  }
}

function createInitialClock(): GameClock {
  return { gameTimeMs: 0, speed: 1, gameDay: 0, gameYear: 1 };
}

/** What to save for a player starting the world over, having deleted these towns. */
export function createEmptyWorldRecord(worldId: string, removedCityIds: string[]): OwnedWorldRecord {
  return { version: 2, worldId, clock: createInitialClock(), population: [], cities: [], removedCityIds, savedAt: Date.now() };
}

function createWorldState(worldId: string, clock: GameClock): WorldState {
  return {
    id: worldId,
    name: 'Earth',
    gridSize: 8,
    maxCities: EARTH_SITES.length,
    cities: [],
    clock,
    totalPopulation: 100,
    initialPopulation: 100,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

/**
 * A growing world asks to be saved on every tick, and saving a large one takes a few frames. Not a
 * whole number of ticks, or saves asked for by one tick would land on a later one. Closing the page saves at once.
 */
const SAVE_DEBOUNCE_MS = 4_500;
/** Between parts of a save, for the game to draw a frame. */
const SAVE_PART_GAP_MS = 20;
/** After a slow save, wait at least this many times as long as it took. */
const SAVE_REST = 40;
/** But never let more than this go unsaved. */
const MAX_SAVE_DELAY_MS = 60_000;
/** Ticks between towns that Auto maintain looks at by itself: one at a time, as planning holds up the page. */
const AUTO_MAINTAIN_TICKS = 5;
/** After a slow look, wait at least this many times as long as it took. */
const AUTO_MAINTAIN_REST = 40;
/** A town that needed nothing is looked at again once its buildings change, or after this many ticks anyway. */
const AUTO_MAINTAIN_IDLE_TICKS = 60;
/**
 * Between the steps Auto maintain orders a plan in. Each new building, upgrade or retirement
 * has the page redraw the town, so they come a few frames apart instead of all in one.
 */
const AUTO_MAINTAIN_STEP_GAP_MS = 80;

/** Whether a road or railway in the town is still being built. */
function buildingTransport(city: CityState): boolean {
  const now = city.clock?.gameTimeMs ?? 0;
  return city.buildings.some(b => (isRoad(b.type) || isRailTrack(b.type)) && isUnderConstruction(b, now));
}

/** Changes when a town's buildings are placed, removed, grow or finish building: what Auto maintain plans from. */
function maintenanceSignature(city: CityState): string {
  let levels = 0;
  let building = 0;
  for (const b of city.buildings) {
    levels += b.developmentLevel ?? 0;
    if (b.construction) building++;
  }
  return `${city.buildings.length}:${levels}:${building}:${city.resources.utilityContracts?.length ?? 0}`;
}
const PERIODIC_SAVE_TICKS = 10; // Save tick progress roughly every 10s when running

/**
 * Owner-authoritative local simulation host for one player's owned cities in a
 * distributed P2P world.
 *
 * Unlike a shared single-host server, each browser runs `LocalCityHost` only
 * for the cities it owns. Remote peers' cities are merged into `this.world` as
 * read-only neighbor entries so edge road links and citizen migration work
 * seamlessly across devices.
 */
export class LocalCityHost {
  readonly world: WorldState;
  private readonly rooms = new Map<string, OwnedPeerCityRoom>();
  private readonly createdAtByCity = new Map<string, number>();
  /** Remote visitors per owned city: cityId -> (peerId -> playerId). */
  private readonly visitors = new Map<string, Map<string, string>>();
  /** Non-owned cities (online peers + cached offline peers). */
  private remoteEntries = new Map<string, WorldCityEntry>();
  private readonly population: PopulationManager;
  private readonly engine: WorldTickEngine;

  /** Towns this player deleted; see `OwnedWorldRecord`. */
  readonly removedCityIds: readonly string[];
  private discarded = false;
  /** Whether the world is meant to be ticking, and whether it is held still for now (see `setSuspended`). */
  private running = false;
  private suspended = false;
  private buildingFireTimer: ReturnType<typeof setTimeout> | null = null;
  private burningCities = new Set<string>();
  private fireStepAt = 0;
  private dirty = false;
  private ticksSinceSave = 0;
  private autoMaintenance: AutoMaintenanceSchedule | null = null;
  /** The era every owned town lives in. Until it is known, each keeps the one it was saved with. */
  private culture: CultureConfig | null = null;
  private ticksToMaintain = AUTO_MAINTAIN_TICKS;
  /** The towns still to be looked at on this round. */
  private maintainQueue: string[] = [];
  /** Plans Auto maintain off the page's thread, so the animation doesn't stall. Made when first needed. */
  private maintainPlanner: MaintenancePlanner | null = null;
  /** A town is being planned for; the next waits until it has been dealt with. */
  private maintainInFlight = false;
  /** Towns whose last look found nothing to do: how they were then, and the tick to look anyway. */
  private maintainIdle = new Map<string, { signature: string; until: number }>();
  /** The clock Auto maintain times its looks by, to rest after a slow one. Tests stop it, so the machine's speed cannot change their schedule. */
  private now = () => performance.now();
  /** Runs the next step of a plan being ordered a little later, and gives a way to call it off. Tests run it at once. */
  private later = (step: () => void): (() => void) => {
    const timer = setTimeout(step, AUTO_MAINTAIN_STEP_GAP_MS);
    return () => clearTimeout(timer);
  };
  /** A plan being ordered step by step: finishes it at once, or drops what is left. */
  private ordering: { finish(): void; cancel(): void } | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private saveDelay = SAVE_DEBOUNCE_MS;
  /** Counts saves, so that one still being prepared gives way to the next. */
  private savesStarted = 0;
  /** Scopes CITY_STATE emitted inside CityRoom.addPlayer() solely to the joining peer. */
  private pendingJoinTarget: string | 'local' | null = null;

  constructor(
    private readonly worldId: string,
    private readonly ownerId: string,
    initialRecord: OwnedWorldRecord | null,
    private readonly sink: CityEventSink,
  ) {
    const clock = initialRecord?.clock ? structuredClone(initialRecord.clock) : createInitialClock();
    this.removedCityIds = [...initialRecord?.removedCityIds ?? []];
    this.world = createWorldState(worldId, clock);

    const people = initialRecord?.population;
    if (people && (isPackedPopulation(people) ? people.count : people.length)) {
      this.population = PopulationManager.deserialize(people);
    } else {
      this.population = new PopulationManager();
      this.population.initWorldPopulation(this.world.initialPopulation, clock.gameTimeMs);
    }

    for (const saved of initialRecord?.cities ?? []) {
      const city = structuredClone(saved.city);
      const room = this.createOwnedRoom(city.id, city.name, city.ownerId || ownerId, 'You', city, city.siteId);
      this.rooms.set(city.id, room);
      this.createdAtByCity.set(city.id, saved.createdAt || city.createdAt || Date.now());
    }

    this.rebuildWorldCities();

    this.engine = new WorldTickEngine(
      this.world,
      () => Array.from(this.rooms.values()),
      this.population,
      {
        toAll: (event, payload) => {
          if (event === S2C.WORLD_TICK && this.rooms.size > 0) {
            this.ticksSinceSave++;
            if (this.world.clock.speed > 0 && this.ticksSinceSave >= PERIODIC_SAVE_TICKS) {
              this.ticksSinceSave = 0;
              this.markDirty();
            }
            this.sink.onOwnedSummariesChanged(this.getOwnedEntries());
          }
          // Notify local UI about world ticks
          this.sink.onCityEvent('__world__', event, payload, 'local');
          if (event === S2C.WORLD_TICK && this.world.clock.speed > 0) this.tickAutoMaintenance();
        },
        toCity: (cityId, event, payload) => {
          if (this.rooms.has(cityId)) {
            this.sink.onCityEvent(cityId, event, payload);
          }
        },
      },
      {
        onRemoteMigration: (fromCityId, toCityId, personIds) => {
          this.sink.onRemoteMigration(fromCityId, toCityId, personIds);
        },
      },
    );
  }

  /**
   * Sets the default era for newly founded towns, and when `cityId` is provided moves
   * that specific owned town to the era without affecting other towns.
   */
  setCulture(culture: CultureConfig, cityId?: string): void {
    this.culture = culture;
    this.fillClimates(culture);
    this.fillEraRules(culture);
    if (cityId) {
      const room = this.rooms.get(cityId);
      if (room) {
        applyCultureToCity(room.state, culture);
        // The town that founded the region brings its climate; one founded later keeps the region's.
        if (this.regionFounder(room) === room) room.state.climate = climateAt(culture, room.state.siteId);
        this.settleRegionClimate(room);
        room.state.streetNaming = applyCultureStreetNaming(room.state.streetNaming, culture);
        this.markDirty();
        void this.flushSave();
        // The world summary carries the town's era, so refresh it for the map and neighbours.
        this.rebuildWorldCities();
        this.sink.onOwnedSummariesChanged(this.getOwnedEntries());
      }
    }
  }

  /** Persists historical mission/fact/event progress on an owned town and applies any reward money delta. */
  updateHistoryProgress(cityId: string, progress: import('@cityzen/shared').CityHistoryProgress, moneyDelta = 0): void {
    const room = this.rooms.get(cityId);
    if (!room) return;
    room.state.historyProgress = progress;
    if (moneyDelta) {
      room.state.resources.money = Math.round((room.state.resources.money + moneyDelta) * 100) / 100;
    }
    this.markDirty();
  }

  start(): void {
    this.running = true;
    for (const [id, room] of this.rooms) if (room.state.buildings.some(b => b.blastFire)) this.burningCities.add(id);
    this.scheduleBuildingFires();
    if (!this.suspended) this.engine.start();
  }

  /**
   * Holds every owned town still, or lets them go on: no ticks, so no growth, construction,
   * economy or Auto maintain, and no town updates for the page to redraw. The game clock and
   * speed are left as they were, so the towns carry on from where they stopped.
   */
  setSuspended(suspended: boolean): void {
    if (suspended === this.suspended) return;
    this.suspended = suspended;
    if (this.discarded || !this.running) return;
    if (suspended) {
      this.engine.stop();
      this.markDirty(); // Keep what the last ticks did.
    } else {
      this.engine.start();
    }
  }

  isSuspended(): boolean {
    return this.suspended;
  }

  stop(): void {
    this.stopBuildingFires();
    this.running = false;
    this.engine.stop();
    this.ordering?.finish(); // Saved with the rest of the plan in.
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.disposePlanner();
    void this.flushSave();
  }

  private disposePlanner(): void {
    this.maintainPlanner?.dispose();
    this.maintainPlanner = null;
  }

  /** Stop for good without saving, because what is in storage is about to be replaced. */
  discard(): void {
    this.stopBuildingFires();
    this.discarded = true;
    this.running = false;
    this.engine.stop();
    this.disposePlanner();
    this.ordering?.cancel();
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
  }

  /** Run Auto maintain by itself in the owned towns from now on, each with its own settings, or stop with null. */
  setAutoMaintenance(schedule: AutoMaintenanceSchedule | null): void {
    this.autoMaintenance = schedule;
    this.maintainIdle.clear();
  }

  /**
   * Every few ticks, has the next town in turn look for missing work and order it.
   * The looking happens on a copy of the town in a worker; only ordering the work is done here,
   * a step at a time (see `orderInSteps`).
   */
  private tickAutoMaintenance(): void {
    const schedule = this.autoMaintenance;
    if (!schedule || this.discarded || this.maintainInFlight || --this.ticksToMaintain > 0) return;
    this.ticksToMaintain = AUTO_MAINTAIN_TICKS;
    if (!this.maintainQueue.length) this.maintainQueue = [...this.rooms.keys()].filter(id => autoMaintenanceFor(schedule, id));
    const cityId = this.maintainQueue.shift() ?? '';
    const room = this.rooms.get(cityId);
    const settings = autoMaintenanceFor(schedule, cityId);
    if (!room || !settings) return;
    // Roads and railways are built first: new work would take their contractor trucks.
    if (buildingTransport(room.state)) {
      this.ticksToMaintain = 1;
      return;
    }
    // Copying a town to the worker and weighing up its neighbours' water holds up the page,
    // so a town that needed nothing is left alone until it has changed.
    const tick = room.state.tick;
    const signature = maintenanceSignature(room.state);
    const idle = this.maintainIdle.get(cityId);
    if (idle && idle.signature === signature && tick < idle.until) {
      this.ticksToMaintain = 1; // Nothing was done: move on to the next town straight away.
      return;
    }
    const started = this.now();
    room.unlimitedMoney = settings.unlimitedMoney;
    const budget = settings.unlimitedMoney
      ? Number.MAX_SAFE_INTEGER
      : Math.max(0, Math.floor(room.state.resources.money * settings.budgetShare));
    const suppliers = findWaterSuppliers(room.state, this.world.cities, id => this.getCityState(id));
    const options = room.maintenanceOptions(settings.categories, budget, settings.modernize, suppliers);

    this.maintainInFlight = true;
    this.maintainPlanner ??= createMaintenancePlanner();
    // Time spent on the page's thread: finding suppliers, handing the town over, then ordering the work.
    let busy = -1;
    const handedOver = () => { if (busy < 0) busy = this.now() - started; };
    this.maintainPlanner.plan(room.state, options, plan => {
      handedOver(); // Only counts if planned in place, when all of it was on the page's thread.
      // Turned off, stopped or the town removed while the plan was being made.
      if (!plan || !autoMaintenanceFor(this.autoMaintenance, cityId) || this.discarded || this.rooms.get(cityId) !== room) {
        this.maintainInFlight = false;
        return;
      }
      const playerId = room.state.ownerId || this.ownerId;
      // The next town waits until this one's work has all been ordered.
      this.orderInSteps(room, room.applyMaintenancePlanInSteps(playerId, plan, suppliers, true), (res, spent) => {
        this.maintainInFlight = false;
        busy += spent;
        this.ticksToMaintain = Math.max(this.ticksToMaintain, Math.ceil(busy * AUTO_MAINTAIN_REST / TICK_INTERVAL_MS));
        if (res.success) {
          this.settleMaintenance(room, playerId, res);
          this.maintainIdle.delete(cityId);
          this.sink.onAutoMaintained?.(room.state.name, res.cost ?? 0, cityId);
        } else {
          this.maintainIdle.set(cityId, { signature: maintenanceSignature(room.state), until: room.state.tick + AUTO_MAINTAIN_IDLE_TICKS });
        }
      });
    });
    handedOver();
  }

  /**
   * Orders a plan's work one step at a time, a few frames apart, so the page redraws the
   * town for a little of it at a time rather than stalling on all of it at once. Calls back
   * with the result and the time spent on the page's thread, unless the town goes meanwhile.
   */
  private orderInSteps(
    room: OwnedPeerCityRoom, steps: Generator<void, MaintenanceResult, void>,
    done: (res: MaintenanceResult, busy: number) => void,
  ): void {
    let busy = 0;
    let cancelTimer: (() => void) | null = null;
    const gone = () => this.discarded || this.rooms.get(room.id) !== room;
    const step = (): boolean => {
      const started = this.now();
      const next = steps.next();
      busy += this.now() - started;
      if (!next.done) return false;
      this.ordering = null;
      done(next.value, busy);
      return true;
    };
    const ordering = {
      finish: () => {
        cancelTimer?.();
        while (this.ordering === ordering && !step());
      },
      cancel: () => {
        cancelTimer?.();
        if (this.ordering === ordering) this.ordering = null;
        this.maintainInFlight = false;
      },
    };
    const go = () => {
      cancelTimer = null;
      if (this.ordering !== ordering) return;
      if (gone()) return ordering.cancel();
      if (!step()) cancelTimer = this.later(go);
    };
    this.ordering = ordering;
    go();
  }

  private maintain(
    room: OwnedPeerCityRoom, playerId: string, categories: readonly MaintenanceCategory[],
    budget: number, modernize: boolean, keepSolvent = false,
  ) {
    const suppliers = findWaterSuppliers(room.state, this.world.cities, id => this.getCityState(id));
    const res = room.autoMaintain(playerId, categories, budget, modernize, suppliers, keepSolvent);
    return this.settleMaintenance(room, playerId, res);
  }

  private settleMaintenance(room: OwnedPeerCityRoom, playerId: string, res: MaintenanceResult): MaintenanceResult {
    for (const deal of res.waterDeals ?? []) {
      this.rooms.get(deal.cityId)?.supplyWater(playerId, { id: room.id, name: room.state.name }, deal);
    }
    if (res.success) this.markDirty();
    return res;
  }

  ownsCity(cityId: string): boolean {
    return this.rooms.has(cityId);
  }

  /** The live state of a town we own, for drawing it beside the one on screen. Don't modify it. */
  getCityState(cityId: string): CityState | null {
    return this.rooms.get(cityId)?.state ?? null;
  }

  getOwnedCityIds(): string[] {
    return Array.from(this.rooms.keys());
  }

  getOwnedCityState(cityId: string): CityState | null {
    return this.rooms.get(cityId)?.state ?? null;
  }

  getVisitorPeerIds(cityId: string): string[] {
    const map = this.visitors.get(cityId);
    return map ? Array.from(map.keys()) : [];
  }

  getVisitorCount(cityId: string): number {
    return this.visitors.get(cityId)?.size ?? 0;
  }

  /** Remove a disconnected remote peer from every owned city it was visiting. */
  dropPeer(peerId: string): void {
    for (const [cityId, map] of this.visitors.entries()) {
      const playerId = map.get(peerId);
      if (!playerId) continue;
      map.delete(peerId);
      this.rooms.get(cityId)?.removePlayer(playerId);
    }
  }

  /** Replace the known non-owned cities (online peers + offline IndexedDB cache). */
  setRemoteCities(entries: WorldCityEntry[]): { conflictingOwnedCityIds: string[] } {
    this.remoteEntries.clear();
    for (const entry of entries) {
      if (!this.rooms.has(entry.cityId)) {
        this.remoteEntries.set(entry.cityId, entry);
      }
    }
    return this.rebuildWorldCities();
  }

  /** Build lightweight summary entries for all cities owned by this device. */
  getOwnedEntries(): WorldCityEntry[] {
    const entries: WorldCityEntry[] = [];
    for (const room of this.rooms.values()) {
      const pop = this.population.getCityPopulationCount(room.id);
      const site = getSite(room.state.siteId);
      const gridSize = room.state.grid.length || room.state.gridSize || DEFAULT_GRID_SIZE;
      entries.push({
        cityId: room.id,
        siteId: room.state.siteId,
        ...(room.state.tile ? { tile: room.state.tile } : {}),
        ...(gridSize !== DEFAULT_GRID_SIZE ? { gridSize } : {}),
        ownerId: room.state.ownerId || this.ownerId,
        ownerName: room.ownerName,
        name: room.state.name,
        position: site ? tileWorldPosition(site, room.state.tile) : { wx: 0, wz: 0 },
        population: pop,
        happiness: room.state.resources.happiness,
        edgeConnections: calculateEdgeConnections(operatingCity(room.state).buildings),
        ...room.getZoneSummary(),
        ...room.getUtilityWarnings(),
        online: true,
        hasCachedSnapshot: true,
        lastSeen: Date.now(),
        createdAt: this.createdAtByCity.get(room.id) ?? room.state.createdAt,
        ...(normalizeGeoAnchor(room.state.geo) ? { geo: normalizeGeoAnchor(room.state.geo) } : {}),
        // Read from the town itself, so a change of era shows on the world straight away.
        ...(room.state.cultureId && normalizeCultureId(room.state.cultureId) !== DEFAULT_CULTURE_ID
          ? { cultureId: room.state.cultureId }
          : {}),
      });
    }
    return entries;
  }

  /** A copy of all owned cities + local population, with the people one by one. */
  toOwnedWorldRecord(): OwnedWorldRecord {
    return structuredClone(this.liveRecord(this.population.serialize()));
  }

  /** The same without copying the cities, which go on changing. */
  private liveRecord(population: unknown[] | PackedPopulation): OwnedWorldRecord {
    const now = Date.now();
    const cities: OwnedCityRecord[] = [];
    for (const room of this.rooms.values()) {
      cities.push({
        city: room.state,
        createdAt: this.createdAtByCity.get(room.id) ?? room.state.createdAt ?? now,
        savedAt: now,
      });
    }
    return {
      version: 2,
      worldId: this.worldId,
      clock: this.world.clock,
      population,
      cities,
      ...(this.removedCityIds.length ? { removedCityIds: [...this.removedCityIds] } : {}),
      savedAt: now,
    };
  }

  /** Immediately persist owned state to IndexedDB (safe to call on background/pagehide). */
  async flushSave(): Promise<void> {
    if (this.discarded) return;
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.savesStarted++;
    this.dirty = false;
    const packing = this.population.packing();
    let part = packing.next();
    while (!part.done) part = packing.next();
    await this.persist(part.value);
  }

  /** The same without holding up the game: a large population is packed over several frames. */
  private async save(): Promise<void> {
    const save = ++this.savesStarted;
    this.dirty = false;
    const packing = this.population.packing();
    let part = packing.next();
    while (!part.done) {
      await new Promise(resolve => setTimeout(resolve, SAVE_PART_GAP_MS));
      // Another save has overtaken this one, or there is nothing left to save.
      if (save !== this.savesStarted || this.discarded) return;
      part = packing.next();
    }
    await this.persist(part.value);
  }

  private async persist(population: PackedPopulation): Promise<void> {
    const started = performance.now();
    await this.sink.persist(this.liveRecord(population));
    this.saveDelay = Math.min(MAX_SAVE_DELAY_MS, Math.max(SAVE_DEBOUNCE_MS, (performance.now() - started) * SAVE_REST));
  }

  /** Claim a new Earth site locally and make this device its authoritative owner. */
  /** The first of the player's towns in a town's region: the one whose climate the region has. */
  private regionFounder(room: OwnedPeerCityRoom): OwnedPeerCityRoom {
    const { siteId } = room.state;
    if (!siteId) return room;
    let founder = room;
    for (const other of this.rooms.values()) {
      if (other.state.siteId !== siteId) continue;
      if ((this.createdAtByCity.get(other.id) ?? 0) < (this.createdAtByCity.get(founder.id) ?? 0)) founder = other;
    }
    return founder;
  }

  /** Give every town in a town's region its founder's climate, so the land doesn't change at a border. */
  private settleRegionClimate(room: OwnedPeerCityRoom): void {
    const { climate } = this.regionFounder(room).state;
    if (!climate) return;
    room.state.climate = structuredClone(climate);
    if (!room.state.siteId) return;
    for (const other of this.rooms.values()) {
      if (other.state.siteId === room.state.siteId) other.state.climate = structuredClone(climate);
    }
  }

  /** Towns founded before their era had walls or electric light saved its rules without them. */
  private fillEraRules(culture: CultureConfig): void {
    const { cityWalls, optionalPower } = culture.rules ?? {};
    for (const room of this.rooms.values()) {
      const { state } = room;
      if (normalizeCultureId(state.cultureId) !== normalizeCultureId(culture.id)) continue;
      if (cityWalls && !state.eraRules?.cityWalls) {
        state.eraRules = { ...state.eraRules, cityWalls };
        this.markDirty();
      }
      if (optionalPower && !state.eraRules?.optionalPower) {
        state.eraRules = { ...state.eraRules, optionalPower };
        // The wires were off limits too.
        if (!culture.disabledBuildings?.includes(BuildingType.UTILITY_POWER_LINE)) {
          state.disabledBuildings = state.disabledBuildings?.filter(type => type !== BuildingType.UTILITY_POWER_LINE);
        }
        this.markDirty();
      }
    }
  }

  /** Towns saved before climates existed take their era's, once its DLC is there to say what it is. */
  private fillClimates(culture: CultureConfig): void {
    const id = normalizeCultureId(culture.id);
    // An older copy of a DLC may only not say yet: leave its towns open rather than settle on temperate.
    if (!culture.climate && id !== DEFAULT_CULTURE_ID) return;
    for (const room of this.rooms.values()) {
      if (room.state.climate) continue;
      const founder = this.regionFounder(room);
      if (!founder.state.climate) {
        if (normalizeCultureId(founder.state.cultureId) !== id) continue;
        founder.state.climate = climateAt(culture, founder.state.siteId);
      }
      this.settleRegionClimate(room);
      this.markDirty();
    }
  }

  claimSite(siteId: string, cityName: string, playerId: string, playerName: string, culture?: CultureConfig, scenarioId?: string, gridSize?: number): CommandResult {
    const site = getSite(siteId);
    if (!site) return { success: false, error: 'Choose an Earth site' };
    if (!isSiteAllowedForCulture(site, culture)) {
      const region = formatLocationRestriction(culture?.allowedLocations);
      return { success: false, error: `${culture?.name ?? 'This era'} can only be founded in ${region || 'its allowed region'}.` };
    }

    const resolvedSize = gridSize !== undefined ? normalizeTownGridSize(gridSize) : DEFAULT_GRID_SIZE;
    const taken = this.world.cities.find(c => c.siteId === site.id && townsOverlapTiles(HOME_TILE, resolvedSize, c.tile, c.gridSize));
    if (taken) {
      return { success: false, error: `${site.name} already has ${taken.name}. Enter it from the map.` };
    }
    if (resolvedSize > DEFAULT_GRID_SIZE) {
      void loadSiteRegion(site.id).catch(() => {});
    }

    const name = String(cityName || 'New City').slice(0, 40);
    const ownerName = String(playerName || 'Player').slice(0, 40);
    const cityId = newId();
    const room = this.createOwnedRoom(cityId, name, playerId || this.ownerId, ownerName, undefined, site.id, { gridSize: resolvedSize }, culture, scenarioId);
    this.rooms.set(cityId, room);
    this.createdAtByCity.set(cityId, Date.now());
    this.population.foundCity(cityId, INITIAL_CITY_SEED, this.world.clock.gameTimeMs);

    this.rebuildWorldCities();
    this.sink.onOwnedSummariesChanged(this.getOwnedEntries());
    void this.flushSave();
    return { success: true, cityId };
  }

  /**
   * Registers an imported town (e.g. from OpenStreetMap) as a normal owned city save
   * that plays offline without any external map module.
   */
  importCity(imported: CityState, playerName: string): CommandResult {
    const cityId = imported.id && !this.rooms.has(imported.id) ? imported.id : newId();
    const state = structuredClone(imported);
    state.id = cityId;
    state.name = String(state.name || 'Imported Town').slice(0, 40);
    state.ownerId = state.ownerId || this.ownerId;
    state.clock = { ...this.world.clock };
    const ownerName = String(playerName || 'Player').slice(0, 40);
    const room = this.createOwnedRoom(cityId, state.name, state.ownerId, ownerName, state, undefined);
    this.rooms.set(cityId, room);
    this.createdAtByCity.set(cityId, Date.now());
    this.population.foundCity(cityId, INITIAL_CITY_SEED, this.world.clock.gameTimeMs);

    this.rebuildWorldCities();
    this.sink.onOwnedSummariesChanged(this.getOwnedEntries());
    void this.flushSave();
    return { success: true, cityId };
  }

  /** Whether any of the player's own towns in `siteId` has an operational airport. */
  hasRegionAirport(siteId: string): boolean {
    for (const room of this.rooms.values()) {
      if (room.state.siteId !== siteId) continue;
      if (operatingCity(room.state).buildings.some(b => isAirport(b.type))) return true;
    }
    return false;
  }

  /**
   * Found a town on the tile across one edge of a town we own. If a road or track
   * reaches that edge, the new town's starter road/track carries it on. Otherwise,
   * once any owned town in the region has an operational airport, the town can still
   * be founded and starts with a Ferry Terminal (on coastline) or a Small Airport.
   */
  async expandTerritory(fromCityId: string, direction: EdgeDirection, cityName: string, playerName: string): Promise<CommandResult> {
    const from = this.rooms.get(fromCityId);
    if (!from) return { success: false, error: 'You can only expand from your own towns' };
    const site = getSite(from.state.siteId);
    if (!site) return { success: false, error: 'This town is not on an Earth site, so it has no neighbouring land' };
    const fromSize = from.state.grid.length || DEFAULT_GRID_SIZE;
    const span = tileSpanForGridSize(fromSize);
    const baseTile = tileOf(from.state);
    const tile = direction === 'east' ? { tx: baseTile.tx + span, tz: baseTile.tz }
      : direction === 'south' ? { tx: baseTile.tx, tz: baseTile.tz + span }
      : neighbourTile(baseTile, direction);
    if (!isTileInRegion(tile)) return { success: false, error: `${site.name} ends here: there is no land to the ${direction}` };
    const key = tileKey(site.id, tile);
    const existing = this.world.cities.find(c => c.siteId === site.id && townsOverlapTiles(tile, DEFAULT_GRID_SIZE, c.tile, c.gridSize));
    if (existing) return { success: false, error: `${existing.name} is already to the ${direction}` };
    const border = calculateEdgeConnections(operatingCity(from.state).buildings, fromSize).find(c => c.direction === direction);
    if (!border?.positions.length && !border?.rails?.length) {
      if (this.hasRegionAirport(site.id)) {
        return this.expandToTile(fromCityId, tile, cityName, playerName);
      }
      return { success: false, error: `Build a road or rail to the ${direction} edge of ${from.state.name} first` };
    }

    try {
      await loadSiteRegion(site.id);
    } catch {
      return { success: false, error: 'Could not load the land next door. Check your connection and try again.' };
    }
    // Another expansion may have claimed the tile while the terrain loaded.
    if ([...this.rooms.values()].some(room => room.state.siteId === site.id && tileKey(site.id, room.state.tile) === key)) {
      return { success: false, error: `There is already a town to the ${direction}` };
    }

    const terrain = createEmptyGrid();
    applySiteTerrain(terrain, site.id, tile);
    if (terrain.every(column => column.every(cell => cell.terrain === 'water'))) {
      return { success: false, error: `There is only open sea to the ${direction}` };
    }
    // The new town meets its founder on the edge facing back.
    const edge = getOppositeDirection(direction);
    // A road the era no longer builds carries on as a street (or dirt road if streets are disabled in the era).
    const fallbackRoad = isBuildingAllowedInEra(BuildingType.ROAD_STREET, from.state)
      ? BuildingType.ROAD_STREET
      : BuildingType.ROAD_DIRT;
    const roadTypes = border.roadTypes?.map(type => isBuildingAllowedInEra(type, from.state) ? type : fallbackRoad);
    const entrance = chooseStarterEntrance(terrain, edge, starterEntrancesFor(edge, border.positions, roadTypes), true) ?? undefined;
    const tracks = starterTracksFor(edge, border.rails, border.railTypes).filter(t => isBuildingAllowedInEra(t.type!, from.state));
    if (!entrance && !chooseStarterEntrance(terrain, edge, tracks, true)) {
      if (this.hasRegionAirport(site.id)) {
        return this.expandToTile(fromCityId, tile, cityName, playerName);
      }
      return { success: false, error: `Every road and track to the ${direction} runs into water across the border` };
    }

    const name = String(cityName || 'New Town').slice(0, 40);
    const ownerName = String(playerName || from.ownerName || 'Player').slice(0, 40);
    const cityId = newId();
    const parentEra: CultureConfig | undefined = from.state.cultureId ? { id: from.state.cultureId, name: from.state.cultureId, startYear: from.state.startYear, rules: from.state.eraRules, disabledBuildings: from.state.disabledBuildings } : undefined;
    const room = this.createOwnedRoom(cityId, name, from.state.ownerId || this.ownerId, ownerName, undefined, site.id, { tile, entrance, tracks }, parentEra);
    room.state.climate = structuredClone(from.state.climate);
    this.rooms.set(cityId, room);
    this.createdAtByCity.set(cityId, Date.now());
    this.population.foundCity(cityId, INITIAL_CITY_SEED, this.world.clock.gameTimeMs);

    this.rebuildWorldCities();
    this.sink.onOwnedSummariesChanged(this.getOwnedEntries());
    void this.flushSave();
    return { success: true, cityId };
  }

  /**
   * Found a town on any unoccupied tile in the region without a connecting road or rail,
   * unlocked once any owned town in the region has an operational airport. The new town
   * starts with a Ferry Terminal when the tile has a coastline, or a Small Airport otherwise.
   */
  async expandToTile(fromCityId: string, tile: TilePosition, cityName: string, playerName: string): Promise<CommandResult> {
    const from = this.rooms.get(fromCityId);
    if (!from) return { success: false, error: 'You can only expand from your own towns' };
    const site = getSite(from.state.siteId);
    if (!site) return { success: false, error: 'This town is not on an Earth site' };
    if (!isTileInRegion(tile)) return { success: false, error: 'Invalid tile coordinates' };
    if (![BuildingType.WATERFRONT_FERRY, BuildingType.TRANS_SMALL_AIRPORT].some(type => isBuildingAllowedInEra(type, from.state))) {
      return { success: false, error: 'This era has no ferries or airports: build a road to the edge of one of your towns to found the next' };
    }
    if (!this.hasRegionAirport(site.id)) {
      return { success: false, error: 'Build an airport in one of your towns to found unconnected towns' };
    }
    const key = tileKey(site.id, tile);
    const existing = this.world.cities.find(c => c.siteId === site.id && townsOverlapTiles(tile, DEFAULT_GRID_SIZE, c.tile, c.gridSize));
    if (existing) return { success: false, error: `${existing.name} is already on that tile` };

    try {
      await loadSiteRegion(site.id);
    } catch {
      return { success: false, error: 'Could not load the terrain there. Check your connection and try again.' };
    }
    if ([...this.rooms.values()].some(room => room.state.siteId === site.id && tileKey(site.id, room.state.tile) === key)) {
      return { success: false, error: 'There is already a town on that tile' };
    }

    const terrain = createEmptyGrid();
    applySiteTerrain(terrain, site.id, tile);
    if (terrain.every(column => column.every(cell => cell.terrain === 'water'))) {
      return { success: false, error: 'There is only open sea there' };
    }
    const remoteHub = chooseRemoteStarterHub(terrain, from.state);
    if (!remoteHub) {
      return { success: false, error: 'No suitable dry land for a ferry terminal or small airport there' };
    }

    const name = String(cityName || 'New Town').slice(0, 40);
    const ownerName = String(playerName || from.ownerName || 'Player').slice(0, 40);
    const cityId = newId();
    const parentEra: CultureConfig | undefined = from.state.cultureId ? { id: from.state.cultureId, name: from.state.cultureId, startYear: from.state.startYear, rules: from.state.eraRules, disabledBuildings: from.state.disabledBuildings } : undefined;
    const room = this.createOwnedRoom(cityId, name, from.state.ownerId || this.ownerId, ownerName, undefined, site.id, { tile, remoteHub }, parentEra);
    room.state.climate = structuredClone(from.state.climate);
    this.rooms.set(cityId, room);
    this.createdAtByCity.set(cityId, Date.now());
    this.population.foundCity(cityId, INITIAL_CITY_SEED, this.world.clock.gameTimeMs);

    this.rebuildWorldCities();
    this.sink.onOwnedSummariesChanged(this.getOwnedEntries());
    void this.flushSave();
    return { success: true, cityId };
  }

  /** Copies of these owned towns and the people in them, to pack into a cart. */
  exportTowns(cityIds: readonly string[]): TownRecord[] {
    return cityIds.flatMap(cityId => {
      const room = this.rooms.get(cityId);
      if (!room) return [];
      const residents = this.population.serializeCity(cityId);
      for (const person of residents) {
        person[0] = '';
        person[2] = null;
      }
      return [{ city: structuredClone(room.state), residents }];
    });
  }

  /** The town already on the land of one from a cart, or null if the land is free. */
  landHolder(city: Pick<CityState, 'siteId' | 'tile'>): LandHolder | null {
    if (!city.siteId) return null;
    const key = tileKey(city.siteId, city.tile);
    const holders = this.world.cities.filter(c => c.siteId && tileKey(c.siteId, c.tile) === key);
    const holder = holders[0];
    return holder ? { cityId: holder.cityId, name: holder.name, own: this.rooms.has(holder.cityId) } : null;
  }

  /**
   * Adds towns from a cart to this world, as this player's. One on land the player already
   * has takes the place of the town there; one on someone else's land is left out.
   * The towns must have been checked (see `readTownCart`).
   */
  importTowns(towns: readonly TownRecord[], playerId: string, playerName: string): TownImportResult {
    const result: TownImportResult = { imported: [], skipped: [] };
    const placed: { record: TownRecord; cityId: string; replaces: boolean }[] = [];
    const landTaken = new Set<string>();
    for (const record of towns) {
      const { city } = record;
      const key = city.siteId ? tileKey(city.siteId, city.tile) : null;
      const holder = this.landHolder(city);
      if ((holder && !holder.own) || (key && landTaken.has(key))) {
        result.skipped.push(city.name);
        continue;
      }
      if (key) landTaken.add(key);
      placed.push({ record, cityId: holder?.cityId ?? newId(), replaces: !!holder });
    }

    // Towns that came together go on trading with each other, under their new ids.
    const newIds = new Map(placed.map(({ record, cityId }) => [record.city.id, cityId]));
    const { clock } = this.world;
    const owner = playerId || this.ownerId;
    for (const { record, cityId, replaces } of placed) {
      const city = structuredClone(record.city);
      // Building work carries on from where it was, by this world's clock.
      const shift = clock.gameTimeMs - city.clock.gameTimeMs;
      for (const building of city.buildings) {
        building.placedBy = owner;
        if (building.retireAt !== undefined) building.retireAt += shift;
        if (building.construction) {
          building.construction.start += shift;
          building.construction.end += shift;
        }
      }
      const { streetNaming } = city;
      delete city.streetNaming;
      city.id = cityId;
      city.ownerId = owner;
      city.clock = { ...clock };
      city.resources.utilityContracts = (city.resources.utilityContracts ?? []).flatMap(contract => {
        const buyer = newIds.get(contract.cityId);
        return buyer ? [{ ...contract, cityId: buyer }] : [];
      });
      // Sets the town up as if loading it, and checks its street names, before anyone sees it.
      const ready = new CityRoom(cityId, city.name, owner, playerName, city);
      if (streetNaming) ready.setStreetNames(streetNaming);

      const existing = this.rooms.get(cityId);
      if (replaces && existing) {
        existing.state = ready.state;
        this.maintainIdle.delete(cityId);
        this.population.extractCityPersons(cityId, this.population.viewCityPopulation(cityId).map(person => person.id));
      } else {
        this.rooms.set(cityId, this.createOwnedRoom(cityId, city.name, owner, playerName, ready.state, city.siteId));
        // Counts as founded now, so that it can't take land from a friend who is away.
        this.createdAtByCity.set(cityId, Date.now());
      }
      this.settleRegionClimate(this.rooms.get(cityId)!);
      this.population.admitPersons(cityId, record.residents.map(([, ...person]) => [newId(), ...person]), true);
      if (existing) this.sink.onCityEvent(cityId, S2C.CITY_STATE, { city: existing.state, players: existing.getPlayerList() });
      result.imported.push(cityId);
    }
    if (result.imported.length) {
      this.publishEdges();
      void this.flushSave();
    }
    return result;
  }

  /** Relocate a conflicting owned city to another open site without losing buildings. */
  relocateCity(cityId: string, newSiteId: string): CommandResult {
    const room = this.rooms.get(cityId);
    if (!room) return { success: false, error: 'City not owned locally' };
    const site = getSite(newSiteId);
    if (!site) return { success: false, error: 'Unknown site' };
    // A town moves to the new site's home tile; its old region offset means nothing there.
    const key = tileKey(site.id);
    if (this.world.cities.some(c => c.siteId && tileKey(c.siteId, c.tile) === key && c.cityId !== cityId)) {
      return { success: false, error: `${site.name} is already claimed` };
    }
    room.state.siteId = site.id;
    delete room.state.tile;
    this.settleRegionClimate(room);
    this.rebuildWorldCities();
    this.sink.onOwnedSummariesChanged(this.getOwnedEntries());
    void this.flushSave();
    return { success: true };
  }

  /** Extract departing residents for peer-to-peer migration. */
  extractMigrants(fromCityId: string, personIds: string[]): SerializedPerson[] {
    if (!this.rooms.has(fromCityId)) return [];
    const extracted = this.population.extractCityPersons(fromCityId, personIds);
    if (extracted.length > 0) this.markDirty();
    return extracted;
  }

  /** Admit migrants received over WebRTC (or roll back failed outbound transfers). */
  admitMigrants(toCityId: string, persons: unknown[], fromCityId?: string): number {
    if (!this.rooms.has(toCityId)) return 0;
    const count = this.population.admitPersons(toCityId, persons);
    if (count > 0) {
      this.markDirty();
      if (fromCityId && fromCityId !== toCityId) {
        this.sink.onCityEvent(toCityId, S2C.MIGRATION_EVENT, {
          personCount: count,
          fromCityId,
          toCityId,
          reason: 'low_happiness',
        });
      }
    }
    return count;
  }

  /** Notify local viewers of an owned city that residents migrated out to a remote city. */
  notifyOutboundMigration(fromCityId: string, toCityId: string, count: number): void {
    if (count <= 0 || !this.rooms.has(fromCityId)) return;
    this.sink.onCityEvent(fromCityId, S2C.MIGRATION_EVENT, {
      personCount: count,
      fromCityId,
      toCityId,
      reason: 'low_happiness',
    });
  }

  /**
   * Apply a command to one of this device's owned cities.
   * `sourcePeerId` is `'local'` for the owner's own UI, or a WebRTC peerId for a visitor.
   */
  handleCommand(
    cityId: string,
    op: string,
    args: Record<string, any>,
    playerId: string,
    sourcePeerId: string | 'local',
  ): CommandResult {
    const isOwner = sourcePeerId === 'local';
    if (op === 'speed') {
      if (!isOwner) return { success: false, error: 'Only the city owner can change game speed', code: 'FORBIDDEN' };
      return this.engine.setGameSpeed(args.speed);
    }

    const room = this.rooms.get(cityId);
    if (!room) return { success: false, error: 'City not found on this host', code: 'CITY_NOT_FOUND' };

    switch (op) {
      case 'join': {
        const cleanName = String(args.playerName || 'Player').slice(0, 40);
        if (isOwner && room.ownerName === 'You' && cleanName !== 'Player') {
          room.ownerName = cleanName;
        }
        if (sourcePeerId !== 'local') {
          let map = this.visitors.get(cityId);
          if (!map) {
            map = new Map();
            this.visitors.set(cityId, map);
          }
          map.set(sourcePeerId, playerId);
        }
        this.pendingJoinTarget = sourcePeerId;
        try {
          room.addPlayer(playerId, cleanName);
        } finally {
          this.pendingJoinTarget = null;
        }
        return { success: true };
      }
      case 'leave': {
        if (sourcePeerId !== 'local') {
          this.visitors.get(cityId)?.delete(sourcePeerId);
        }
        room.removePlayer(playerId);
        return { success: true };
      }
      case 'place': {
        const elev = typeof args.elevation === 'number' && Number.isFinite(args.elevation) ? args.elevation : undefined;
        const result = room.placeBuilding(playerId, args.position, args.type, args.density, args.orientation, isHeading(args.heading) ? args.heading : undefined, elev);
        if (result.success) {
          this.markDirty();
          if (isRoad(args.type) || isRailTrack(args.type)) this.publishEdges();
        }
        return result.success ? { success: true } : { ...result, code: 'PLACEMENT_FAILED' };
      }
      case 'placeBatch': {
        const stroke = args as PlaceBuildingsPayload;
        if (!isValidStroke(stroke, room.state.grid.length || DEFAULT_GRID_SIZE)) return { success: false, error: 'Invalid build stroke', code: 'PLACEMENT_FAILED' };
        const { success, buildings, error } = room.placeBuildings(playerId, stroke);
        if (success) {
          this.markDirty();
          if (isRoad(stroke.type) || isRailTrack(stroke.type)) this.publishEdges();
        }
        return { success, error, placement: success ? { buildings, resources: room.state.resources } : undefined };
      }
      case 'demolish': {
        const building = args.position
          ? findGridBuildingToDemolish(room.state.grid, room.state.buildings, args.position, args.layer)
          : undefined;
        const result = room.demolishBuilding(args.position, args.layer, args.parcelId);
        if (result.success) {
          this.markDirty();
          if (building && (isRoad(building.type) || isRailTrack(building.type))) this.publishEdges();
        }
        return result.success ? { success: true } : { ...result, code: 'DEMOLISH_FAILED' };
      }
      case 'shellBlast': {
        if (typeof args.x !== 'number' || typeof args.z !== 'number' || typeof args.elevation !== 'number') return { success: false, error: 'Invalid shell impact' };
        const res = room.applyShellBlast(args.x, args.z, args.elevation, typeof args.struckId === 'string' ? args.struckId : undefined);
        if (res.damaged) {
          this.markDirty();
          if (room.state.buildings.some(b => b.blastFire)) { this.burningCities.add(cityId); this.scheduleBuildingFires(); }
        }
        return res;
      }
      case 'buildingFleet': {
        const res = room.setBuildingFleetSize(String(args.buildingId || ''), Number(args.fleetSize));
        if (res.success) this.markDirty();
        return res;
      }
      case 'buildingPumpLevel': {
        const res = room.setBuildingPumpLevel(String(args.buildingId || ''), Number(args.pumpLevel));
        if (res.success) this.markDirty();
        return res;
      }
      case 'buildingUpgrade': {
        const res = room.upgradeBuilding(String(args.buildingId || ''));
        if (res.success) this.markDirty();
        return res;
      }
      case 'bridgeUpgrade': {
        const res = room.upgradeBridge(String(args.buildingId || ''));
        if (res.success) this.markDirty();
        return res;
      }
      case 'bridgeStyle': {
        const res = room.styleBridge(String(args.buildingId || ''), { style: args.style, paint: args.paint });
        if (res.success) this.markDirty();
        return res;
      }
      case 'buildingMove': {
        const res = room.moveBuilding(String(args.buildingId || ''), args.position, args.orientation, args.heading);
        if (res.success) this.markDirty();
        return res;
      }
      case 'busLineSave': {
        const res = room.saveBusLine(args.line);
        if (res.success) this.markDirty();
        return res;
      }
      case 'busLineDelete': {
        const res = room.deleteBusLine(String(args.lineId || ''));
        if (res.success) this.markDirty();
        return res;
      }
      case 'setGeo': {
        // Optional real-world anchor for the real-world map; null clears it.
        if (!isOwner) return { success: false, error: 'Only the city owner can place it on the real map', code: 'FORBIDDEN' };
        if (args.geo === null || args.geo === undefined) {
          delete room.state.geo;
        } else {
          const geo = normalizeGeoAnchor(args.geo);
          if (!geo) return { success: false, error: 'Invalid location', code: 'INVALID' };
          room.state.geo = geo;
        }
        this.markDirty();
        this.publishEdges();
        return { success: true };
      }
      case 'rename': {
        if (!isOwner) return { success: false, error: 'Only the city owner can rename it', code: 'FORBIDDEN' };
        const res = room.rename(args.name);
        if (res.success) {
          this.markDirty();
          // The map and the neighbours show the name too.
          this.publishEdges();
        }
        return res;
      }
      case 'streetNames': {
        const res = room.setStreetNames(args.naming);
        if (res.success) this.markDirty();
        return res;
      }
      case 'terrainEdits': {
        const res = room.setTerrainEdits(args.edits, typeof args.terrainScale === 'number' ? args.terrainScale : undefined);
        if (res.success) this.markDirty();
        return res;
      }
      case 'tax': {
        const res = args.taxRates ? room.setTaxRates(args.taxRates) : room.setTaxRate(args.taxRate);
        if (res.success) this.markDirty();
        return res;
      }
      case 'loanTake': {
        const res = room.takeLoan(Number(args.amount), Number(args.termDays));
        if (res.success) this.markDirty();
        return res;
      }
      case 'carService': {
        const res = room.payCarService(args.service === 'fuel' ? 'fuel' : 'repair', String(args.buildingId || ''), Number(args.amount));
        if (res.success) this.markDirty();
        return res;
      }
      case 'contractSign': {
        const res = room.signUtilityContract(
          String(args.kind || '') as UtilityExportKind,
          String(args.cityId || ''),
          String(args.cityName || ''),
          Number(args.amount),
          Number(args.price),
        );
        if (res.success) this.markDirty();
        return res;
      }
      case 'contractCancel': {
        const res = room.cancelUtilityContract(String(args.contractId || ''));
        if (res.success) this.markDirty();
        return res;
      }
      case 'loanRepay': {
        const res = room.repayLoan(args.loanId);
        if (res.success) this.markDirty();
        return res;
      }
      case 'emergencyRespond': {
        const res = room.markEmergencyResponding(String(args.emergencyId || ''));
        if (res.success) this.markDirty();
        return res;
      }
      case 'constructionClaim': {
        if (!isOwner) return { success: false, code: 'FORBIDDEN' };
        const res = room.claimConstructionCrew(String(args.buildingId || ''));
        if (res.success) this.markDirty();
        return res;
      }
      case 'constructionStart': {
        if (!isOwner) return { success: false, code: 'FORBIDDEN' };
        const res = room.startConstructionCrew(String(args.buildingId || ''));
        if (res.success) this.markDirty();
        return res;
      }
      case 'emergencyResolve': {
        const res = room.resolveEmergency(String(args.emergencyId || ''));
        if (res.success) this.markDirty();
        return res;
      }
      case 'unlimited': {
        if (isOwner) room.setUnlimitedMoney(args.enabled === true);
        return { success: true };
      }
      case 'save': {
        void this.flushSave();
        return { success: true };
      }
      case 'restart': {
        if (!isOwner) return { success: false, error: 'Only the city owner can restart this city', code: 'FORBIDDEN' };
        room.restart();
        this.markDirty();
        this.publishEdges();
        return { success: true };
      }
      case 'generate': {
        if (!isOwner) return { success: false, error: 'Only the city owner can use the Town Planner', code: 'FORBIDDEN' };
        room.generateTown(normalizeTownSettings(args.settings), getTownNeighborConnections(room.id, this.world.cities));
        this.markDirty();
        this.publishEdges();
        return { success: true, city: room.state, players: room.getPlayerList() };
      }
      case 'maintain': {
        if (!isOwner) return { success: false, error: 'Only the city owner can use Auto maintain', code: 'FORBIDDEN' };
        const budget = Number(args.budget);
        if (!Array.isArray(args.categories) || !(budget >= 0)) return { success: false, error: 'Invalid maintenance request' };
        return this.maintain(
          room, playerId, MAINTENANCE_CATEGORIES.filter(c => args.categories.includes(c)), budget, args.modernize !== false, args.keepSolvent === true,
        );
      }
      case 'expandCitySize': {
        if (!isOwner) return { success: false, error: 'Only the city owner can enlarge this town', code: 'FORBIDDEN' };
        const targetSize = Number(args.gridSize);
        if (!Number.isFinite(targetSize) || targetSize > MAX_TOWN_GRID_SIZE) {
          return { success: false, error: `Town size must be at most ${MAX_TOWN_GRID_SIZE}×${MAX_TOWN_GRID_SIZE}` };
        }
        const currentSize = room.state.grid.length || DEFAULT_GRID_SIZE;
        if (targetSize <= currentSize) {
          return { success: false, error: `Town is already ${currentSize}×${currentSize} (shrinking is not supported)` };
        }
        if (room.state.siteId) {
          const blocking = this.world.cities.find(
            c => c.cityId !== room.id && c.siteId === room.state.siteId
              && townsOverlapTiles(room.state.tile, targetSize, c.tile, c.gridSize),
          );
          if (blocking) {
            return { success: false, error: `Cannot enlarge to ${targetSize}×${targetSize}: overlaps ${blocking.name}'s territory` };
          }
        }
        const res = expandCityGrid(room.state, targetSize);
        if (!res.changed) return { success: false, error: 'Could not enlarge town' };
        this.markDirty();
        this.rebuildWorldCities();
        this.sink.onOwnedSummariesChanged(this.getOwnedEntries());
        void this.flushSave();
        this.sink.onCityEvent(room.id, S2C.CITY_STATE, { city: room.state, players: room.getPlayerList() });
        return { success: true, gridSize: res.newSize, city: room.state, players: room.getPlayerList() };
      }
      default:
        return { success: false, error: `Unknown command: ${op}` };
    }
  }

  private createOwnedRoom(
    id: string,
    name: string,
    ownerId: string,
    ownerName: string,
    existing: CityState | undefined,
    siteId: string | undefined,
    start: NewTownStart = {},
    explicitCulture?: CultureConfig,
    scenarioId?: string,
  ): OwnedPeerCityRoom {
    const room = new OwnedPeerCityRoom(
      id,
      name,
      ownerId,
      ownerName,
      existing,
      siteId,
      (event, data) => {
        // Send initial CITY_STATE on join solely to the joining peer to avoid
        // flooding existing visitors with redundant full snapshots.
        const onlyTarget = event === S2C.CITY_STATE && this.pendingJoinTarget ? this.pendingJoinTarget : undefined;
        this.sink.onCityEvent(id, event, data, onlyTarget);
      },
      () => this.markDirty(),
      start,
    );
    if (!existing) {
      room.state.clock = { ...this.world.clock };
      const era = explicitCulture ?? this.culture;
      room.state.climate = climateAt(era, siteId);
      if (era) {
        applyCultureToCity(room.state, era);
        room.state.streetNaming = applyCultureStreetNaming(room.state.streetNaming, era);
        if (era.facts?.length || era.missions?.length || era.scenarios?.length || era.storyEvents?.length) {
          const sc = getActiveScenario(era, scenarioId);
          room.state.historyProgress = createInitialHistoryProgress(era, sc?.id);
          if (sc?.startYear !== undefined) {
            room.state.startYear = sc.startYear;
          }
          if (sc?.startingMoney !== undefined) {
            room.state.resources.money = sc.startingMoney;
          }
        }
      }
    }
    return room;
  }

  private stopBuildingFires(): void {
    if (this.buildingFireTimer) clearTimeout(this.buildingFireTimer);
    this.buildingFireTimer = null;
  }

  private scheduleBuildingFires(): void {
    if (!this.running || this.buildingFireTimer || !this.burningCities.size) return;
    this.fireStepAt = performance.now();
    this.buildingFireTimer = setTimeout(() => {
      this.buildingFireTimer = null;
      if (!this.running || this.discarded) return;
      const seconds = Math.min(.25, Math.max(0, (performance.now() - this.fireStepAt) / 1000));
      for (const id of this.burningCities) {
        const room = this.rooms.get(id);
        room?.advanceBuildingFires(seconds);
        if (!room?.state.buildings.some(b => b.blastFire)) this.burningCities.delete(id);
      }
      this.scheduleBuildingFires();
    }, 100);
  }

  private markDirty(): void {
    this.dirty = true;
    if (this.saveTimer || this.discarded) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      if (this.dirty) void this.save();
    }, this.saveDelay);
  }

  private publishEdges(): void {
    this.rebuildWorldCities();
    this.sink.onOwnedSummariesChanged(this.getOwnedEntries());
  }

  private rebuildWorldCities(): { conflictingOwnedCityIds: string[] } {
    const combined = [...this.getOwnedEntries(), ...Array.from(this.remoteEntries.values())];
    const { winners, losers } = resolveSiteConflicts(combined);

    // Keep losing cities accessible as unslotted ("original") cities rather than dropping them
    const preservedLosers = losers.map(entry => ({ ...entry, siteId: undefined }));
    this.world.cities = [...winners, ...preservedLosers];
    this.world.updatedAt = Date.now();

    const conflictingOwnedCityIds = losers
      .filter(entry => this.rooms.has(entry.cityId))
      .map(entry => entry.cityId);

    return { conflictingOwnedCityIds };
  }
}

function isValidStroke({ positions, type, density, orientation, farmUse, elevation, freeformPath, parcelStroke, replaceFreeformIds }: PlaceBuildingsPayload, gridSize: number = DEFAULT_GRID_SIZE): boolean {
  return (replaceFreeformIds === undefined || (supportsFreeformTransport(type) && freeformPath !== undefined && Array.isArray(replaceFreeformIds) && replaceFreeformIds.length > 0 && replaceFreeformIds.length <= gridSize ** 2 && replaceFreeformIds.every(id => typeof id === 'string' && id.length > 0 && id.length <= 128)))
    && (isRoad(type) || isRailTrack(type) || isZone(type) || isCityWall(type) || isUtilityConduit(type) || type === BuildingType.PARKING)
    && (parcelStroke === undefined || (isParcelZone(type) && freeformPath === undefined && !elevation && validParcelStroke(parcelStroke, gridSize)))
    && (freeformPath === undefined || (supportsFreeformTransport(type) && !elevation && isValidFreeformPath(freeformPath, gridSize)))
    && (farmUse === undefined || (type === BuildingType.ZONE_AGRICULTURE && isFarmUse(farmUse)))
    && (density === undefined || Object.values(ZoneDensity).includes(density))
    && (orientation === undefined || orientation === 'NS' || orientation === 'EW')
    && (elevation === undefined || (typeof elevation === 'number' && Number.isFinite(elevation) && elevation >= 0 && elevation <= 3))
    && Array.isArray(positions) && positions.length > 0 && positions.length <= gridSize ** 2
    && positions.every(pos => Number.isInteger(pos?.x) && Number.isInteger(pos?.z)
      && pos.x >= 0 && pos.z >= 0 && pos.x < gridSize && pos.z < gridSize);
}
