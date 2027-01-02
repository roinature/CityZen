import type {
  BuildingDemolishedPayload, BuildingType, BuildingUpdatedPayload, BuildingsPlacedPayload, CityListItem, CityState,
  EmergencyOutcomePayload, EmergencyRespondingPayload, EmergencyStartedPayload, ErrorPayload, GameClock,
  MigrationEventPayload, PlaceBuildingsPayload, PlacedBuilding, Player, PopulationSummary, Position, ResourceState,
  Heading, RoadOrientation, TaxRates, TownSettings, UtilityLayer, WorldState, WorldTickPayload, ZoneDensity, ZoneGrowthPayload,
} from '@cityzen/shared';

/** Events a city connection pushes to the game UI. */
export interface GameCallbacks {
  onWorldState: (world: WorldState) => void;
  onCityState: (city: CityState, players: Player[]) => void;
  onBuildingsPlaced: (payload: BuildingsPlacedPayload) => void;
  onBuildingUpdated?: (payload: BuildingUpdatedPayload) => void;
  onBuildingsUpdated?: (payload: import('@cityzen/shared').BuildingsUpdatedPayload) => void;
  onBuildingDemolished: (payload: BuildingDemolishedPayload) => void;
  onResourcesUpdate: (resources: ResourceState, tick: number, clock: GameClock) => void;
  onZoneGrowth: (payload: ZoneGrowthPayload) => void;
  onPlayerJoined: (player: Player) => void;
  onPlayerLeft: (playerId: string) => void;
  onError: (error: ErrorPayload) => void;
  onSaved?: () => void;
  onPopulationUpdate?: (summary: PopulationSummary) => void;
  onMigrationEvent?: (payload: MigrationEventPayload) => void;
  onWorldTick?: (payload: WorldTickPayload) => void;
  /** Auto maintain, running by itself, has ordered work in one of the player's towns. */
  onAutoMaintained?: (cityName: string, cost: number, cityId: string) => void;
  onEmergencyStarted?: (payload: EmergencyStartedPayload) => void;
  onEmergencyResponding?: (payload: EmergencyRespondingPayload) => void;
  onEmergencyOutcome?: (payload: EmergencyOutcomePayload) => void;
  /** Fired when viewing an offline peer's cached city (read-only) or returning to live editing. */
  onReadOnlyChange?: (readOnly: boolean, reason?: string) => void;
  /** Fired when connected WebRTC peer count changes (P2P mode). */
  onPeerStatusChange?: (peerCount: number) => void;
  /** Fired when another tab deleted all of this player's towns, so this one shows a world that is gone. */
  onWorldReset?: () => void;
}

/**
 * What the game UI needs from its connection to a city. P2PGameClient talks to
 * friends over WebRTC with one browser acting as the host.
 */
export interface CityConnection {
  fetchWorldState(): Promise<boolean>;
  listCities(): Promise<CityListItem[]>;
  claimPlot(siteId: string, cityName: string, playerName: string, playerId?: string, culture?: import('@cityzen/shared').CultureConfig, scenarioId?: string, gridSize?: number): Promise<void>;
  joinCity(cityId: string, playerName: string, playerId?: string): Promise<void>;
  /**
   * Optional (P2P mode): found a town on the tile across `direction` from a town
   * the player owns, then open it. Rejects with the reason if it can't.
   */
  /** Optional (P2P mode): the live state of one of the player's own towns, read-only. */
  getTownState?(cityId: string): CityState | null;
  /** Optional (P2P mode): the towns this browser hosts for the player. */
  ownedTownIds?(): string[];
  /** Optional (P2P mode): runs a command in one of the player's own towns, on screen or not. Used by the AI mayor. */
  runTownCommand?(cityId: string, op: string, args: Record<string, unknown>): { success: boolean; error?: string; cost?: number };
  /** Optional real-world map: anchors one of the player's own towns at a lat/lon (null clears). */
  setTownGeo?(cityId: string, geo: { lat: number; lon: number } | null): { success: boolean; error?: string };
  /** Optional real-world map: saves and opens a town imported from OpenStreetMap. */
  importCity?(cityState: CityState, playerName: string, playerId?: string): Promise<{ success: boolean; cityId?: string; error?: string }>;
  /** Enlarge an owned town's square grid outward, keeping existing content centered. */
  expandCitySize?(cityId: string, gridSize: number): Promise<{ success: boolean; gridSize?: number; error?: string }>;
  expandTerritory?(fromCityId: string, direction: import('@cityzen/shared').EdgeDirection, cityName: string, playerName: string, playerId?: string): Promise<void>;
  expandToTile?(fromCityId: string, tile: import('@cityzen/shared').TilePosition, cityName: string, playerName: string, playerId?: string): Promise<void>;
  placeBuilding(position: Position, type: BuildingType, playerId?: string, density?: ZoneDensity, orientation?: RoadOrientation, heading?: Heading, elevation?: number): Promise<void>;
  paintBuildings(stroke: PlaceBuildingsPayload, playerId: string): Promise<void>;
  shellBlast?(cityId: string, x: number, z: number, elevation: number, struckId?: string, playerId?: string): Promise<{ success: boolean; error?: string }>;
  demolish(position: Position, playerId?: string, layer?: UtilityLayer, parcelId?: string): Promise<void>;
  setBuildingFleet(buildingId: string, fleetSize: number, playerId?: string): Promise<{ success: boolean; error?: string }>;
  setBuildingPumpLevel(buildingId: string, pumpLevel: number, playerId?: string): Promise<{ success: boolean; error?: string }>;
  upgradeBuilding(buildingId: string, playerId?: string): Promise<{ success: boolean; error?: string }>;
  /** Both act on the whole bridge the road `buildingId` is part of. */
  upgradeBridge(buildingId: string, playerId?: string): Promise<{ success: boolean; error?: string }>;
  styleBridge(buildingId: string, look: Partial<import('@cityzen/shared').BridgeLook>, playerId?: string): Promise<{ success: boolean; error?: string }>;
  moveBuilding(buildingId: string, position: Position, playerId?: string, orientation?: RoadOrientation, heading?: Heading): Promise<{ success: boolean; building?: PlacedBuilding; error?: string }>;
  /** Creates a line, or replaces the one `line.id` names. */
  saveBusLine(line: import('@cityzen/shared').BusLineDraft, playerId?: string): Promise<{ success: boolean; lineId?: string; error?: string }>;
  deleteBusLine(lineId: string, playerId?: string): Promise<{ success: boolean; error?: string }>;
  /** Gives the city on screen a new name; only its owner can. */
  renameCity(name: string, playerId?: string): Promise<{ success: boolean; error?: string }>;
  setStreetNames(naming: import('@cityzen/shared').StreetNaming, playerId?: string): Promise<{ success: boolean; error?: string }>;
  setTerrainEdits(edits: import('@cityzen/shared').TerrainEdits | undefined, playerId?: string, terrainScale?: number): Promise<{ success: boolean; error?: string }>;
  save(playerId?: string): Promise<void>;
  restart(playerId?: string): Promise<void>;
  generateTown(settings: TownSettings, playerId: string): Promise<boolean>;
  /** Builds the utilities and services the city is missing, spending at most `budget`. With `modernize`, old plants make way for new ones. */
  autoMaintain(categories: readonly import('@cityzen/shared').MaintenanceCategory[], budget: number, modernize: boolean, playerId?: string): Promise<{ success: boolean; cost?: number; error?: string }>;
  /** Has Auto maintain run by itself in the player's towns, each with its own settings, or stops it with null. */
  setAutoMaintenance(settings: import('@cityzen/shared').AutoMaintenanceSchedule | null): void;
  /** Optional (P2P mode): moves the player's own towns to an era, which the simulation and all automatic building go by. */
  setCulture?(culture: import('@cityzen/shared').CultureConfig, cityId?: string): void;
  /** Optional (P2P mode): persists updated historical mission/fact/event progress and applies any reward money delta. */
  updateHistoryProgress?(cityId: string, progress: import('@cityzen/shared').CityHistoryProgress, moneyDelta?: number): void;
  /** Optional (P2P mode): holds the player's own towns still (no ticks, building or upkeep), or lets them go on. */
  setSimulationSuspended?(suspended: boolean): void;
  setTaxRate(taxRate: number, playerId?: string): Promise<void>;
  setTaxRates(taxRates: Partial<TaxRates>, playerId?: string): Promise<void>;
  takeLoan(amount: number, termDays: number, playerId?: string): Promise<{ success: boolean; error?: string }>;
  repayLoan(loanId: string, playerId?: string): Promise<{ success: boolean; error?: string }>;
  /** Sign a supply contract with a neighbouring town, or amend the one held for that service and town. */
  signUtilityContract(terms: import('@cityzen/shared').UtilityContractRequest, playerId?: string): Promise<{ success: boolean; error?: string }>;
  /** End a supply contract. */
  cancelUtilityContract(contractId: string, playerId?: string): Promise<{ success: boolean; error?: string }>;
  /** Pays a garage or gas station from the treasury for `amount` (0..1) of repairs or fuel. */
  payCarService(service: import('@cityzen/shared').CarService, buildingId: string, amount: number, playerId?: string): Promise<{ success: boolean; cost?: number; error?: string }>;
  /** Pays a garage or gas station in another of the player's own towns, from that town's treasury. */
  payTownCarService?(cityId: string, service: import('@cityzen/shared').CarService, buildingId: string, amount: number, playerId?: string): Promise<{ success: boolean; cost?: number; error?: string }>;
  setUnlimitedMoney(enabled: boolean, playerId?: string): Promise<void>;
  setGameSpeed(speed: number, playerId?: string): Promise<void>;
  reportTownEmergency?(cityId: string, emergencyId: string, stage: 'arrived' | 'resolved', playerId?: string): Promise<void>;
  reportEmergencyResponding(emergencyId: string, playerId?: string): Promise<void>;
  reportEmergencyResolved(emergencyId: string, playerId?: string): Promise<void>;
  claimConstructionCrew(buildingId: string, playerId?: string): Promise<boolean>;
  startConstructionCrew(buildingId: string, playerId?: string): Promise<void>;
  leave(playerId?: string): Promise<void>;
  disconnect(): void;
  /** Optional: write unsaved local state to storage now (P2P mode). */
  flush?(): Promise<void>;
  /** Optional (P2P mode): copies of these towns of the player's and the people in them, to pack into a cart. */
  exportTowns?(cityIds: readonly string[]): import('../cart/townCart.js').TownRecord[];
  /** Optional (P2P mode): the town already on the land of one from a cart, or null. */
  landHolder?(city: Pick<CityState, 'siteId' | 'tile'>): import('./p2p/LocalCityHost.js').LandHolder | null;
  /** Optional (P2P mode): adds towns from a cart to the world as the player's own. */
  importTowns?(towns: readonly import('../cart/townCart.js').TownRecord[], playerName: string, playerId?: string): import('./p2p/LocalCityHost.js').TownImportResult;
  /** Optional local backup export (P2P mode). */
  exportBackup?(): Promise<string>;
  /** Optional local backup import (P2P mode). Returns true if applied. */
  importBackup?(rawJson: string): Promise<boolean>;
  /** Deletes every town the player owns in this world and starts its clock again. Friends' towns stay. */
  resetWorld(): Promise<void>;
}
