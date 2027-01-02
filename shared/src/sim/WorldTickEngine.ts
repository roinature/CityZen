import { calculateEdgeConnections } from '../logic/edgeConnections.js';
import { operatingCity } from '../logic/construction.js';
import type { WorldCityEntry, WorldState } from '../types/world.js';
import type { CityState } from '../types/city.js';
import type { GameClock } from '../types/time.js';
import type { PopulationSummary, ZonePopulationEntry } from '../types/resources.js';
import { type MigrationEventPayload, S2C } from '../types/events.js';
import {
  TICK_INTERVAL_MS, GAME_MS_PER_TICK, TICKS_PER_GAME_DAY, DAYS_PER_GAME_YEAR, MAX_GAME_SPEED,
  WORLD_POOL_RESERVE, WORLD_POOL_RESERVE_PER_CITY, WORLD_POOL_GROWTH_PER_CITY,
  MIGRATION_HAPPINESS_THRESHOLD, INITIAL_CITY_SEED,
} from '../constants/simulation.js';
import { MaslowNeed } from '../types/person.js';
import { BuildingType, isRoad, isRailTrack } from '../types/building.js';
import {
  calculateHousingCapacity, calculateHabitableHousingCapacity, calculateBudgetPenalty, calculateTaxPenalty,
} from '../logic/resources.js';
import { calculateBirthCount } from '../logic/birth.js';
import { calculateCityMaslowCapacity, calculateLocalMaslowTargets, type ResidentCluster } from '../logic/maslow.js';
import {
  calculateImmigrationCount, calculateEmigrationCount, calculateHousingDisplacementCount,
} from '../logic/immigration.js';
import { calculateLaborStats } from '../logic/labor.js';
import { evaluateCityUtilities } from '../logic/utilities.js';
import { findConnectedCities, evaluateMigration } from '../logic/migration.js';
import { findUtilityNeighbors, type CityTickContext } from '../logic/utilityExports.js';
import { collectWaterImports, withWaterEntries } from '../logic/waterImports.js';
import { calculateCommuting } from '../logic/commuting.js';
import type { PopulationManager } from './PopulationManager.js';

/** What the tick engine needs from each city it drives. */
export interface TickRoom {
  id: string;
  state: CityState;
  worldTick(
    clock: GameClock,
    summary?: PopulationSummary,
    zonePopulations?: ZonePopulationEntry[],
    populationManager?: PopulationManager,
    context?: CityTickContext,
  ): void;
  getZoneSummary(): Pick<WorldCityEntry, 'zoning' | 'demand' | 'workers'>;
  getUtilityWarnings(): Pick<WorldCityEntry, 'utilityWarnings'>;
}

/** Where world-level events go: everyone, or one city's players. */
export interface WorldBroadcaster {
  toAll(event: string, payload: unknown): void;
  toCity(cityId: string, event: string, payload: unknown): void;
}

export interface WorldTickEngineOptions {
  /**
   * Called when residents of a locally simulated city want to migrate to a
   * connected city that is not hosted locally (e.g., owned by a remote peer).
   */
  onRemoteMigration?: (fromCityId: string, toCityId: string, personIds: string[]) => void;
}

/** Time between one city's part of a tick and the next, for the game to draw a frame or two. */
const PART_GAP_MS = 30;

export class WorldTickEngine {
  private interval: ReturnType<typeof setInterval> | null = null;
  /** What is left of the tick being worked through, and the timer for its next part. */
  private parts: Generator<void, void> | null = null;
  private partTimer: ReturnType<typeof setTimeout> | null = null;
  private lastGameYear: number;
  private lastGameDay: number;

  constructor(
    private worldState: WorldState,
    private getRooms: () => TickRoom[],
    private populationManager: PopulationManager,
    private broadcaster: WorldBroadcaster,
    private options?: WorldTickEngineOptions,
  ) {
    this.lastGameYear = worldState.clock.gameYear;
    this.lastGameDay = worldState.clock.gameDay;
  }

  /** Advance the world by one whole tick. */
  step(): void {
    this.finishTick();
    this.parts = this.tick();
    this.finishTick();
  }

  start(): void {
    if (this.interval) return;
    this.interval = setInterval(() => {
      // In a background tab timers are slow, and some of the last tick may be left.
      this.finishTick();
      this.parts = this.tick();
      this.nextPart();
    }, TICK_INTERVAL_MS);
    console.log('World tick engine started');
  }

  stop(): void {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
    this.finishTick();
  }

  private nextPart(): void {
    this.partTimer = null;
    if (!this.parts) return;
    let done: boolean | undefined = true;
    try {
      done = this.parts.next().done;
    } finally {
      if (done) this.parts = null;
    }
    if (this.parts) this.partTimer = setTimeout(() => this.nextPart(), PART_GAP_MS);
  }

  private finishTick(): void {
    if (this.partTimer) clearTimeout(this.partTimer);
    this.partTimer = null;
    const { parts } = this;
    this.parts = null;
    if (parts) while (!parts.next().done);
  }

  setGameSpeed(speed: number): { success: boolean; error?: string } {
    if (speed < 0 || speed > MAX_GAME_SPEED || !Number.isInteger(speed)) {
      return { success: false, error: 'Invalid game speed' };
    }
    this.worldState.clock.speed = speed;
    return { success: true };
  }

  getGameSpeed(): number {
    return this.worldState.clock.speed;
  }

  /**
   * One tick of the world, a city at a time: it stops between cities, so that a
   * world of many never holds up the game for longer than its largest city takes.
   */
  private *tick(): Generator<void, void> {
    const prevYear = this.worldState.clock.gameYear;
    const prevDay = this.worldState.clock.gameDay;

    // Advance world clock
    this.advanceWorldClock();

    // The speed may be changed between cities; this tick is the same length for all of them.
    const clock = { ...this.worldState.clock };
    const yearChanged = clock.gameYear !== prevYear;
    const dayChanged = clock.gameDay !== prevDay;

    // On year boundary: age all persons, process deaths, process births
    if (yearChanged && clock.speed > 0) {
      this.processYearBoundary();
    }

    // On day boundary: evaluate migration between connected cities,
    // then let people abandon cities that are making them miserable
    if (dayChanged && clock.speed > 0) {
      this.processDailyMigration();
      this.processDailyEmigration();
    }

    // Tick all active rooms: update Maslow → assign zones → compute summary → tick room
    const rooms = this.getRooms();

    if (clock.speed > 0) {
      let totalVacancies = 0;
      for (const room of rooms) {
        const cap = calculateHousingCapacity(operatingCity(room.state, clock.gameTimeMs));
        const pop = this.populationManager.getCityPopulationCount(room.id);
        if (cap > pop) totalVacancies += cap - pop;
      }
      this.growWorldPool(rooms.length, totalVacancies);
    }
    // Counted for all towns at once, so that both ends of a commute agree.
    const commuting = clock.speed > 0
      ? calculateCommuting(rooms.map(r => r.state), this.worldState.cities) : undefined;
    let edgesChanged = false;
    for (const [index, room] of rooms.entries()) {
      yield;
      const operating = operatingCity(room.state, clock.gameTimeMs);
      const segmentOpened = room.state.buildings.some(b => (isRoad(b.type) || isRailTrack(b.type)) && b.construction
        && !b.construction.crewPending
        && b.construction.end > room.state.clock.gameTimeMs && b.construction.end <= clock.gameTimeMs);
      // Update each person's Maslow satisfaction toward city-provided targets
      if (clock.speed > 0) {
        const utilities = evaluateCityUtilities(operating);
        const maslowProfile = calculateCityMaslowCapacity(operating, utilities);
        const popCount = this.populationManager.getCityPopulationCount(room.id);
        // Neighbourhood services (police, fire, health, schools, culture, parks)
        // only reach residents whose zone lies inside their radius.
        const residentialById = new Map(
          operating.buildings
            .filter(b => b.type === BuildingType.ZONE_RESIDENTIAL)
            .map(b => [b.id, b] as const),
        );
        const clusters: ResidentCluster[] = [];
        for (const entry of this.populationManager.getZonePopulations(room.id, operating.buildings)) {
          const zone = residentialById.get(entry.buildingId);
          if (zone && entry.population > 0) {
            clusters.push({ zoneId: zone.id, x: zone.position.x, z: zone.position.z, population: entry.population });
          }
        }
        const local = calculateLocalMaslowTargets(maslowProfile, clusters, popCount);

        // Apply budget penalty: deficit reduces Maslow targets (cascading failure)
        // Tax penalty: rates above the comfort rate make everyone less satisfied
        const budgetMultiplier =
          calculateBudgetPenalty(operating.resources.money) *
          calculateTaxPenalty(operating.resources);
        if (budgetMultiplier < 1.0) {
          for (const targets of [local.unhoused, ...local.byZone.values()]) {
            for (const need of Object.keys(targets) as Array<keyof typeof targets>) {
              targets[need] *= budgetMultiplier;
            }
          }
        }

        this.populationManager.updateCityMaslow(room.id, local.unhoused, local.byZone);

        // Immigration: vacant habitable housing attracts people from the unassigned world pool,
        // modulated by city happiness and job availability.
        const share = Math.ceil(this.populationManager.getUnassignedCount() / (rooms.length - index));
        const habitableHousing = calculateHabitableHousingCapacity(operating, utilities);
        const labor = calculateLaborStats(operating);
        const arrivals = calculateImmigrationCount(
          habitableHousing - popCount,
          operating.resources.happiness,
          share,
          labor.employmentRate,
        );
        if (arrivals > 0) {
          this.populationManager.seedCity(room.id, arrivals);
        }

        // Assign/reassign people to residential zones
        this.populationManager.assignPeopleToZones(room.id, operating.buildings);

        // Housing displacement: if population exceeds total housing capacity (e.g. homes were
        // demolished), unhoused residents gradually leave back to the world pool.
        const housingCapacity = calculateHousingCapacity(operating);
        const currentPop = this.populationManager.getCityPopulationCount(room.id);
        const graceFloor = housingCapacity === 0 && room.state.tick < TICKS_PER_GAME_DAY ? INITIAL_CITY_SEED : 0;
        const displaced = calculateHousingDisplacementCount(currentPop, housingCapacity, graceFloor);
        if (displaced > 0) {
          this.populationManager.leaveUnhoused(room.id, displaced);
        }
      }

      const summary = this.populationManager.getCityPopulationSummary(room.id);
      const zonePopulations = this.populationManager.getZonePopulations(room.id, operating.buildings);
      const getTown = (cityId: string) => rooms.find(r => r.id === cityId)?.state ?? null;
      const neighbors = withWaterEntries(room.state, findUtilityNeighbors(room.id, this.worldState.cities), getTown);
      const waterImports = collectWaterImports(room.id, neighbors, getTown);
      room.worldTick(clock, summary, zonePopulations, this.populationManager, {
        neighbors, waterImports, commuting: commuting?.get(room.id),
      });

      // Update world city entry with latest population/happiness (including any emergency casualties)
      const finalSummary = room.state.resources.populationSummary ?? summary;
      const cityEntry = this.worldState.cities.find(c => c.cityId === room.id);
      if (cityEntry) {
        if (segmentOpened) {
          const edges = calculateEdgeConnections(operating.buildings);
          if (JSON.stringify(edges) !== JSON.stringify(cityEntry.edgeConnections)) {
            cityEntry.edgeConnections = edges;
            edgesChanged = true;
          }
        }
        cityEntry.population = finalSummary.total;
        cityEntry.happiness = finalSummary.averageHappiness;
        Object.assign(cityEntry, room.getZoneSummary(), room.getUtilityWarnings());
      }
    }

    // Update world total population (local population pool + any remote peer cities)
    const localRoomIds = new Set(rooms.map(r => r.id));
    let remotePopulation = 0;
    for (const c of this.worldState.cities) {
      if (!localRoomIds.has(c.cityId)) remotePopulation += c.population;
    }
    this.worldState.totalPopulation = this.populationManager.getTotalPopulation() + remotePopulation;

    if (edgesChanged) this.broadcaster.toAll(S2C.WORLD_STATE, { world: this.worldState });

    // Broadcast world tick to all clients
    this.broadcaster.toAll(S2C.WORLD_TICK, {
      clock: this.worldState.clock,
      totalPopulation: this.worldState.totalPopulation,
      citySummaries: this.worldState.cities.map(c => ({
        cityId: c.cityId,
        population: c.population,
        happiness: c.happiness,
      })),
    });
  }

  private processDailyMigration(): void {
    const cities = this.worldState.cities;
    if (cities.length < 2) return;

    const localRoomIds = new Set(this.getRooms().map(r => r.id));

    // Aggregate local migrations per route for broadcasting, and remote ones for P2P handoff
    const migrationRoutes = new Map<string, { fromCityId: string; toCityId: string; count: number }>();
    const remoteRoutes = new Map<string, { fromCityId: string; toCityId: string; personIds: string[] }>();

    for (const cityEntry of cities) {
      // Only simulate outbound migration for cities hosted by this engine
      if (!localRoomIds.has(cityEntry.cityId)) continue;

      const connectedCities = findConnectedCities(cityEntry, cities);
      if (connectedCities.length === 0) continue;

      // Where everyone is content, there is no need to ask each of them.
      if (this.populationManager.getLowestHappiness(cityEntry.cityId) >= MIGRATION_HAPPINESS_THRESHOLD) continue;

      const persons = this.populationManager.viewCityPopulation(cityEntry.cityId);
      const candidates = evaluateMigration(cityEntry, persons, connectedCities);

      for (const candidate of candidates) {
        const routeKey = `${candidate.fromCityId}->${candidate.toCityId}`;

        if (!localRoomIds.has(candidate.toCityId)) {
          if (!this.options?.onRemoteMigration) continue;
          const existingRemote = remoteRoutes.get(routeKey);
          if (existingRemote) {
            existingRemote.personIds.push(candidate.personId);
          } else {
            remoteRoutes.set(routeKey, {
              fromCityId: candidate.fromCityId,
              toCityId: candidate.toCityId,
              personIds: [candidate.personId],
            });
          }
          continue;
        }

        this.populationManager.migrate(candidate.personId, candidate.fromCityId, candidate.toCityId);

        const existing = migrationRoutes.get(routeKey);
        if (existing) {
          existing.count++;
        } else {
          migrationRoutes.set(routeKey, {
            fromCityId: candidate.fromCityId,
            toCityId: candidate.toCityId,
            count: 1,
          });
        }
      }
    }

    for (const route of remoteRoutes.values()) {
      this.options?.onRemoteMigration?.(route.fromCityId, route.toCityId, route.personIds);
    }

    // Broadcast migration events to affected city channels
    for (const route of migrationRoutes.values()) {
      const payload: MigrationEventPayload = {
        personCount: route.count,
        fromCityId: route.fromCityId,
        toCityId: route.toCityId,
        reason: 'low_happiness',
      };
      this.broadcaster.toCity(route.fromCityId, S2C.MIGRATION_EVENT, payload);
      this.broadcaster.toCity(route.toCityId, S2C.MIGRATION_EVENT, payload);

      const fromName = this.worldState.cities.find(c => c.cityId === route.fromCityId)?.name ?? route.fromCityId;
      const toName = this.worldState.cities.find(c => c.cityId === route.toCityId)?.name ?? route.toCityId;
      console.log(`Migration: ${route.count} people moved from "${fromName}" to "${toName}"`);
    }
  }

  /**
   * The unclaimed population grows by itself up to a reserve, so there are always
   * newcomers for cities with vacant homes. Without this the world's starting
   * population was a hard cap on every city in it.
   */
  private growWorldPool(cityCount: number, totalVacancies = 0): void {
    const cities = Math.max(1, cityCount);
    const reserve = Math.max(
      WORLD_POOL_RESERVE + WORLD_POOL_RESERVE_PER_CITY * cities,
      Math.ceil(totalVacancies * 0.5),
    );
    const missing = reserve - this.populationManager.getUnassignedCount();
    if (missing <= 0) return;

    const perTickGrowth = Math.max(
      WORLD_POOL_GROWTH_PER_CITY * cities,
      Math.ceil(totalVacancies * 0.015),
    );
    this.populationManager.growWorldPool(
      Math.min(missing, perTickGrowth),
      this.worldState.clock.gameTimeMs,
    );
  }

  /** Residents of very unhappy cities move back to the world pool, a few per game day. */
  private processDailyEmigration(): void {
    for (const room of this.getRooms()) {
      const population = this.populationManager.getCityPopulationCount(room.id);
      const leaving = calculateEmigrationCount(population, room.state.resources.happiness);
      if (leaving <= 0) continue;

      const left = this.populationManager.leaveCity(room.id, leaving);
      if (left > 0) {
        console.log(`Emigration: ${left} people left "${room.state.name}" (happiness ${Math.round(room.state.resources.happiness)})`);
      }
    }
  }

  private processYearBoundary(): void {
    // 1. Age everyone
    this.populationManager.ageAll();

    // 2. Process deaths in all cities
    const rooms = this.getRooms();
    let totalDeaths = 0;

    for (const room of rooms) {
      const deceased = this.populationManager.processCityDeaths(room.id);
      totalDeaths += deceased.length;
    }

    // Process deaths in unassigned pool too
    const unassignedDeceased = this.populationManager.processUnassignedDeaths();
    totalDeaths += unassignedDeceased.length;

    // 3. Process births in each city
    let totalBirths = 0;

    for (const room of rooms) {
      const fertileCount = this.populationManager.getCityFertileCount(room.id);
      const housingCapacity = calculateHousingCapacity(room.state);
      const currentPop = this.populationManager.getCityPopulationCount(room.id);
      const avgLoveBelonging = this.populationManager.getCityAverageMaslowNeed(
        room.id,
        MaslowNeed.LOVE_BELONGING,
      );

      const expectedBirths = calculateBirthCount(
        fertileCount,
        avgLoveBelonging,
        housingCapacity,
        currentPop,
      );

      // Integer part guaranteed, fractional part is probabilistic
      const guaranteed = Math.floor(expectedBirths);
      const fractional = expectedBirths - guaranteed;
      const actualBirths = guaranteed + (Math.random() < fractional ? 1 : 0);

      for (let i = 0; i < actualBirths; i++) {
        this.populationManager.birth(room.id, this.worldState.clock.gameTimeMs);
      }
      totalBirths += actualBirths;
    }

    if (totalBirths > 0 || totalDeaths > 0) {
      console.log(`Year ${this.worldState.clock.gameYear}: ${totalBirths} births, ${totalDeaths} deaths (world pop: ${this.populationManager.getTotalPopulation()})`);
    }
  }

  private advanceWorldClock(): void {
    const clock = this.worldState.clock;
    const speed = clock.speed;
    clock.gameTimeMs += GAME_MS_PER_TICK * speed;
    const totalDays = Math.floor(clock.gameTimeMs / (GAME_MS_PER_TICK * TICKS_PER_GAME_DAY));
    clock.gameDay = totalDays % DAYS_PER_GAME_YEAR;
    clock.gameYear = Math.floor(totalDays / DAYS_PER_GAME_YEAR) + 1;
  }
}
