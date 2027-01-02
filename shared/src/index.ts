export { BUILDING_COLLAPSE_SECONDS, BUILDING_BURN_SECONDS, BUILDING_FIRE_RESPONSE_SECONDS } from './constants/simulation.js';
export { countBuildingCrews, countFreeCrews, getBuilderStats, type BuilderStats } from './logic/builders.js';
export { countWorkers } from './logic/labor.js';
export { operatingCity, isUnderConstruction, scheduleConstruction, crewClaimCheck, SEGMENT_LEAD_MS } from './logic/construction.js';
export { STUNT_TRACK_TYPES, STUNT_PIECES, MAX_STUNT_LEVEL, HEADING_STEP, isStuntPiece, layoutStuntTrack, stuntExitHeading, stuntSnapHeading } from './logic/stuntTrack.js';
export type { StuntType, StuntPieceShape, StuntTrackSlot } from './logic/stuntTrack.js';
// Types
export type { Position, GridCell, Grid, UtilityLayer } from './types/grid.js';
export {
  BuildingType, ZoneDensity, isRoundabout, ROUNDABOUT_TYPES, isZone, isRoad, isRailTrack, isRailStation, isRailBuilding, isRoadDrivable, canCrossRail, ROAD_UPGRADE_ORDER, upgradesRoad,
  isUtilityConduit, isWaterConduit, isCityWall, isMilitaryBuilding, isUpgradableBuilding, MAX_BUILDING_UPGRADE_LEVEL,
  MAX_ROAD_ELEVATION, ROAD_ELEVATION_STEP, normalizeRoadElevation,
  getBuildingUtilityLayer, isWaterfront, isAirport, canDockBoats,
  SERVICE_BUILDING_FLEETS, getEffectiveFleetSize,
  UTILITY_PUMP_LEVELS, getEffectivePumpLevel, getPumpCapacityMultiplier, getPumpPowerMultiplier,
  ZONE_TYPES, ROAD_TYPES, RAIL_TRACK_TYPES, RAIL_STATION_TYPES, RAIL_CATALOG_TYPES, UTILITY_CONDUIT_TYPES,
  INFRA_CATEGORIES, INFRA_ART_TYPES, INFRA_WATERFRONT_TYPES, INFRA_MILITARY_TYPES,
  INFRA_ENERGY_TYPES, INFRA_WATER_TYPES, INFRA_SEWAGE_TYPES,
  INFRA_POLICE_TYPES, INFRA_FIRE_TYPES,
  INFRA_HEALTH_TYPES, INFRA_EDU_TYPES,
  INFRA_GOV_TYPES, INFRA_TOUR_TYPES,
  INFRA_TRANS_TYPES,
  HEADINGS, isHeading,
} from './types/building.js';
export type {
  BuildingDef, BuildingEffects, MaslowContribution, PlacedBuilding,
  ServiceFleetKind, ServiceFleetConfig, UtilityPumpConfig,
  ZoneType, RoadType, RoundaboutType, RailTrackType, RailStationType, UtilityConduitType, WaterfrontType, RoadOrientation, Heading, InfraCategory,
} from './types/building.js';
export type {
  ResourceState, DemandState, PopulationSummary, ZonePopulationEntry,
  Loan, UtilitySummary, UtilityWarningLevel, UtilityWarnings, TaxRates, CreditRating, CityMilestone,
  UtilityExportKind, UtilityExportDeal, UtilityExportSummary,
  UtilityContract, UtilityContractStatus, UtilityEntry, WaterImport, CommuteLink,
} from './types/resources.js';
export { MAX_CITY_NAME_LENGTH, type CityState } from './types/city.js';
export {
  DEFAULT_CULTURE_ID,
  WORSHIP_STYLES,
  SCAFFOLDING_METHODS,
  SCAFFOLDING_HOISTS,
  SCAFFOLDING_PERIMETERS,
  CULTURE_FARM_ANIMALS, CULTURE_FARM_BARNS,
  CULTURE_SHOP_KINDS,
  CULTURE_SHOP_SIGN_STYLES,
  CULTURE_WEAPON_SHAPES,
  CULTURE_USABLE_ITEM_IDS,
  CULTURE_ACCESSORY_IDS,
  normalizeCultureId,
  resolveStreetFurniture,
  resolveCultureEnvironment,
  hasRoadMarkings,
  hasTrafficSignals,
  validateCultureConfig,
  formatCalendarYear,
  hasLocationRestriction,
  isSiteAllowedForCulture,
  filterSitesForCulture,
  formatLocationRestriction,
  isBuildingAllowedInCulture,
  getCultureBuildingLabel,
} from './types/culture.js';
export type {
  CultureTrainCar,
  CultureTrainSpec,
  BuiltinStyleBase,
  CultureColorValue,
  CulturePalette,
  CultureEraRules,
  CultureStreetFurnitureStyle,
  CultureStreetFurnitureConfig,
  CultureStreetNamesConfig,
  CultureWaterworksModels,
  CultureBuildingOverride,
  CultureToolbar,
  CultureToolbarGroup,
  CultureModelSpec,
  CultureZoneKind,
  CultureFarmAnimal, CultureFarmBarn,
  CultureFarmAnimals,
  CultureShopKind,
  CultureShopSignStyle,
  CultureShopSignConfig,
  CultureShopOverride,
  CultureBarberItemSpec,
  CultureLaundryItemSpec,
  CultureTattooItemSpec,
  CultureVehicleShopItemSpec,
  CultureWeaponShape,
  CultureUsableItemId,
  CultureWeaponShopItemSpec,
  CultureShopProducts,
  CultureAccessoryId,
  CultureCustomAccessorySpec,
  CultureAccessorySpec,
  CultureOutfitSpec,
  BillboardAdEntry,
  CultureEnvironmentMode,
  CultureEnvironmentConfig,
  ResolvedCultureEnvironmentConfig,
  CultureLocationRestriction,
  WorshipStyle,
  CultureWorshipSite,
  CultureWorshipConfig,
  ScaffoldingMethod,
  ScaffoldingHoist,
  ScaffoldingPerimeter,
  CultureScaffoldingColors,
  CultureScaffoldingConfig,
  CultureConfig,
  CityEra,
} from './types/culture.js';
export {
  CULTURE_WORSHIP_DEFAULTS,
  resolveWorshipSite,
  drawsWorshippers,
  getCultureWorshipSites,
} from './logic/worship.js';
export type { ResolvedWorshipSite } from './logic/worship.js';
export {
  CLIMATE_GROUND_KEYS, CLIMATE_PRESETS, CLIMATE_SEASONS, TEMPERATE_CLIMATE, WEATHER_KINDS, resolveClimate, validateClimate,
} from './types/climate.js';
export type {
  Climate, ClimateGround, ClimatePreset, ClimateSeason, CultureClimateConfig, WeatherKind, WeatherOdds,
} from './types/climate.js';
export { applyCultureToCity, isBuildingAllowedInEra, CITY_WALL_STYLES } from './types/culture.js';
export { BOAT_CREW_POSES } from './types/culture.js';
export type { CityWallStyle, CultureBoatCrew } from './types/culture.js';
export { layoutCityWalls, MAX_GATE_SPAN } from './logic/cityWalls.js';
export type { CityWallCell, CityWallGate } from './logic/cityWalls.js';
export {
  KNOWN_DRAFT_VEHICLES, draftSpecOf, draftProfile, gaitForSpeed, gaitLabel, draftSurfaceFactor, draftSlopeFactor,
} from './logic/draftAnimals.js';
export type { DraftAnimal, DraftBuild, DraftSpec, DraftProfile, DraftVehicleLike, Gait } from './logic/draftAnimals.js';
export { isPreIndustrialCulture, isEraCulture, resolveEraServiceVehicle, eraAllowsElectricSirens, SERVICE_VEHICLE_ROLES } from './logic/eraServiceVehicles.js';
export type { ServiceVehicleRole, EraServiceVehicleChoice, EraCultureLike, EraVehicleLike } from './logic/eraServiceVehicles.js';
export { eraConstructionLook, resolveCultureScaffolding, ERA_CONSTRUCTION_LOOK_IDS } from './logic/eraConstructionLook.js';
export type {
  EraConstructionLook, EraHeadwear, EraHandTool, EraSiteStyle,
  ResolvedScaffoldingConfig, ScaffoldingCultureLike,
} from './logic/eraConstructionLook.js';
export type {
  HistoricalFactCategory,
  HistoricalFact,
  MissionObjective,
  MissionReward,
  HistoricalMission,
  StoryWeatherCue,
  StoryAnimationCue,
  StoryEventCue,
  StoryEventChoice,
  StoryEventTrigger,
  HistoricalStoryEvent,
  ScenarioDifficulty,
  HistoricalScenario,
  CityHistoryProgress,
} from './types/history.js';
export {
  hasCultureHistory,
  createInitialHistoryProgress,
  normalizeHistoryProgress,
  getActiveScenario,
  getApplicableMissions,
  getApplicableStoryEvents,
  getFactsForBuilding,
  getFactsForMission,
  evaluateObjective,
  evaluateMission,
  evaluateAllMissions,
  stepCityHistory,
  applyStoryEventChoice,
} from './logic/historyEngine.js';
export type { ObjectiveEvaluation, MissionStatus, MissionEvaluation, HistoryStepResult } from './logic/historyEngine.js';
export type { CityEmergency, CityEmergencyKind, CityEmergencyOutcome } from './types/emergencies.js';
export type {
  WarfareStyle,
  UnitType,
  UnitRole,
  UnitFaction,
  UnitVeterancy,
  WarTechId,
  CultureWarfareConfig,
  WarResourceCost,
  WarResources,
  UnitOrder,
  ArmyUnit,
  TrainingQueueItem,
  ActiveTechResearch,
  FortificationState,
  RivalFacilityKind,
  RivalFacility,
  RivalCityState,
  EnemyCamp,
  ActiveRaid,
  WarStatus,
  ActiveWar,
  WarProjectile,
  WarfareStats,
  CityWarfareState,
} from './types/warfare.js';
export {
  INITIAL_WAR_RESOURCES,
  UNIT_DEFS,
  TRAINABLE_UNIT_TYPES,
  WAR_TECH_DEFS,
  WALL_BASE_MAX_HP,
  WATCHTOWER_BASE_MAX_HP,
  WALL_GARRISON_CAPACITY,
  WATCHTOWER_GARRISON_CAPACITY,
  GARRISON_RANGE_BONUS,
  GARRISON_DAMAGE_REDUCTION,
  WALL_REPAIR_STONE_COST,
  WALL_REPAIR_MONEY_COST,
} from './constants/warfare.js';
export type { UnitDefinition, WarTechDefinition } from './constants/warfare.js';
export {
  isWarfareEnabled,
  createInitialWarfareState,
  ensureWarfareState,
  getBuildingCenter,
  isFortificationBuilding,
  getFortificationMaxHp,
  getFortificationGarrisonCapacity,
  syncFortifications,
  computeUnitEffectiveStats,
  createArmyUnit,
  canAffordWarCost,
  spendWarCost,
  enqueueUnitTraining,
  startWarTechResearch,
  toggleWallGateLock,
  repairFortification,
  setRallyPoint,
  issueUnitsOrder,
  spawnEnemyCamp,
  spawnRaidWave,
  ensureRivalCity,
  launchRivalAttackWave,
  declareWar,
  evaluateWarOutcome,
  resolveWarAftermath,
  planWarStarterBase,
  spawnStarterGarrison,
  simulateWarfareTick,
  stepWarfareRealTime,
} from './logic/warfare.js';
export type { RealTimeCombatEvent } from './logic/warfare.js';
export type { Player, PlayerProfile } from './types/player.js';
export type { GameClock } from './types/time.js';
export { CROP_SEASONS, FARM_FREIGHT_CAPACITY, FARM_USES, getCropSeason, getFarmCost, getFarmJobs, isFarmUse } from './constants/agriculture.js';
export type { CropSeason, FarmParcel, FarmUse } from './constants/agriculture.js';
export { getFarmEntrance, getFarmOutput, getFarmTileProblem, getFoodBalance, getOperatingFarmEntrance, quoteFarmParcel } from './logic/agriculture.js';
export type { FarmFreightYard, FoodBalance } from './logic/agriculture.js';
export { normalizeGeoAnchor, type GeoAnchor } from './types/world.js';
export type { WorldState, WorldCityEntry, ZoningSummary, WorldPosition, TilePosition, EdgeDirection, EdgeConnection } from './types/world.js';

// Person & Maslow
export {
  LifeStage, LIFE_STAGE_AGE_RANGES, getLifeStage,
  MaslowNeed, MASLOW_NEEDS_ORDERED,
  createDefaultMaslow, getPersonHappiness,
} from './types/person.js';
export type { MaslowState, Person } from './types/person.js';

// Messages
export {
  MessageType, MessageCategory, MessagePriority, DisplayType,
} from './types/messages.js';
export type { GameMessage, MessageTemplate, MessageCondition, MessageContext, MessageState } from './types/messages.js';

// Events
export {
  C2S, S2C,
  type JoinCityPayload,
  type CreateCityPayload,
  type ClaimPlotPayload,
  type PlaceBuildingPayload,
  type PlaceBuildingsPayload,
  type DemolishPayload,
  type CityStatePayload,
  type WorldStatePayload,
  type BuildingPlacedPayload,
  type BuildingsPlacedPayload,
  type BuildingUpdatedPayload,
  type BuildingsUpdatedPayload,
  type BuildingDemolishedPayload,
  type ResourcesUpdatePayload,
  type ZoneGrowthPayload,
  type ErrorPayload,
  type CityListItem,
  type SetTaxRatePayload,
  type SetUnlimitedMoneyPayload,
  type SetGameSpeedPayload,
  type SetBuildingFleetPayload,
  type SetBuildingPumpLevelPayload,
  type UpgradeBuildingPayload,
  type MoveBuildingPayload,
  type PopulationUpdatePayload,
  type MigrationEventPayload,
  type WorldTickPayload,
  type EmergencyStartedPayload,
  type EmergencyRespondingPayload,
  type EmergencyOutcomePayload,
} from './types/events.js';

export { resolveRoundaboutType, resolveRoundaboutPlacement, getRoundaboutGeometry } from './logic/roundabouts.js';

// Constants
export {
  DEFAULT_GRID_SIZE,
  TOWN_GRID_SIZES,
  type TownGridSize,
  MIN_TOWN_GRID_SIZE,
  MAX_TOWN_GRID_SIZE,
  normalizeTownGridSize,
  nearestTownGridSize,
  cityGridSize,
  CELL_SIZE,
  CELL_METRES,
  UNITS_PER_METRE,
} from './constants/grid.js';
export { expandCityGrid, type ExpandGridResult } from './logic/expandGrid.js';
export {
  TICK_INTERVAL_MS, INITIAL_RESOURCES, AUTO_SAVE_INTERVAL_MS,
  MIN_TAX_RATE, MAX_TAX_RATE, TAX_RATE_STEP,
  DEMAND_GROWTH_RATE, ZONE_GROWTH_MIN_CHANCE, ZONE_GROWTH_CHANCE, ZONE_UPGRADE_WAIT_TICKS, ZONE_DENSIFY_WAIT_TICKS, MIN_DEMAND_TO_GROW,
  COMMERCIAL_JOBS_PER_WORKER, INDUSTRIAL_JOBS_PER_WORKER, MIN_JOBS_WANTED,
  HOUSING_BUFFER_RATIO, HOUSING_BUFFER_MIN,
  ZONE_LEVEL_MIN_HAPPINESS, DEMAND_UNHAPPY_BELOW,
  SERVICE_BASE_SATISFACTION, SERVICE_QUALITY_FACTOR,
  SMALL_TOWN_SATISFACTION, SMALL_TOWN_POPULATION, SMALL_TOWN_FADE_POPULATION,
  IMMIGRATION_RATE, IMMIGRATION_MAX_PER_TICK, IMMIGRATION_MIN_ATTRACTIVENESS,
  EMIGRATION_HAPPINESS_THRESHOLD, EMIGRATION_MAX_RATE,
  WORLD_POOL_RESERVE, WORLD_POOL_RESERVE_PER_CITY, WORLD_POOL_GROWTH_PER_CITY,
  GAME_MS_PER_TICK, TICKS_PER_GAME_DAY, DAYS_PER_GAME_YEAR,
  DEFAULT_GAME_SPEED, MAX_GAME_SPEED,
  BIRTH_RATE_PER_YEAR, ELDER_MORTALITY_BASE_AGE, ELDER_MORTALITY_RATE_PER_YEAR,
  MAX_PERSON_AGE, LOW_PHYSIO_DEATH_MULTIPLIER, INITIAL_CITY_SEED,
  MASLOW_LERP_RATE, ZONE_SUMMARY_TICKS,
  MIGRATION_HAPPINESS_THRESHOLD, MIGRATION_HAPPINESS_DELTA, MIGRATION_MAX_RATE,
} from './constants/simulation.js';
export { BUDGET_YEAR_TICKS, MONEY_ESTIMATES, OLD_MONEY_WORTH, contractValue, formatMoney, formatYearly, getCurrencySymbol, perTick, setCurrencySymbol } from './constants/money.js';
export { BUILD_ESTIMATES } from './constants/buildCosts.js';
export { WORLD_MAP_SIZE, DEFAULT_WORLD_NAME } from './constants/world.js';
export {
  INITIAL_CITY_MONEY, PLANNED_TOWN_MIN_MONEY, PLANNED_TOWN_MAX_MONEY, PLANNED_TOWN_RUNWAY_TICKS,
  DEFAULT_TAX_RATE, CITY_MILESTONES,
  SMALL_TOWN_SUBSIDY_MAX, SMALL_TOWN_SUBSIDY_FULL_POP, SMALL_TOWN_SUBSIDY_FADE_POP,
  TAX_PER_PERSON, DEFICIT_MASLOW_PENALTY_RATE, MIN_BUDGET_MULTIPLIER,
  MAX_DEBT, TAX_COMFORT_RATE, TAX_MASLOW_PENALTY_PER_POINT, TAX_MASLOW_BONUS_PER_POINT, MAX_TAX_MASLOW_BONUS,
  TAX_PER_PERSON_FALLBACK, WORKFORCE_PARTICIPATION, WORKFORCE_SHARE_FALLBACK,
  COMMUTER_JOBS, COMMUTE_EXCHANGE_SHARE, RAIL_COMMUTE_SHARE, UNEMPLOYED_INCOME_SHARE,
  COMMERCIAL_INCOME_PER_JOB, INDUSTRIAL_INCOME_PER_JOB,
  ZONE_LEVEL_TAX_MULTIPLIER, ZONE_DENSITY_TAX_MULTIPLIER,
  TAX_LAFFER_THRESHOLD, TAX_LAFFER_DECAY, MIN_TAX_COMPLIANCE,
  TAX_DEMAND_BOOST_PER_POINT, TAX_DEMAND_DRAG_PER_POINT,
  CREDIT_RATING_RATE_MULT,
  UTILITY_EXPORT_PRICE, UTILITY_EXPORT_NEIGHBOR_BASE, UTILITY_EXPORT_NEIGHBOR_PER_RESIDENT,
  UTILITY_CONTRACT_MAX_PRICE_RATIO, UTILITY_CONTRACT_MAX_APPETITE, UTILITY_CONTRACT_SHORTFALL_PENALTY,
  UTILITY_CONTRACT_MAX_AMOUNT, UTILITY_CONTRACT_MAX_COUNT, WASTE_PER_RESIDENT, WASTE_PER_TRUCK,
} from './constants/economy.js';
export { calculateImmigrationCount, calculateEmigrationCount, calculateHousingDisplacementCount } from './logic/immigration.js';
export { AIR_TRAVELLERS_PER_DAY, SMALL_AIRPORT_TRAVELLERS_PER_DAY } from './constants/capacity.js';
export { calculateLaborStats, countTourists } from './logic/labor.js';
export type { LaborStats } from './logic/labor.js';
export { calculateCommuting } from './logic/commuting.js';
export {
  LOAN_TERMS, LOAN_MIN_AMOUNT, LOAN_AMOUNT_STEP, LOAN_BASE_CREDIT_LIMIT,
  LOAN_CREDIT_PER_CITIZEN, LOAN_CREDIT_REVENUE_MULT, MAX_ACTIVE_LOANS,
} from './constants/economy.js';
export {
  calculateCreditRating, getCreditLimit, getOutstandingDebt, getAvailableCredit, calculateLoanPayments,
  quoteLoan, validateLoanRequest, createLoan, applyLoanPayments,
} from './logic/loans.js';
export type { LoanQuote, CreditAssessment } from './logic/loans.js';
export {
  CAR_REPAIR_FULL_COST, CAR_REPAIR_MIN_COST, carRepairCost,
  CAR_FUEL_FULL_COST, CAR_FUEL_MIN_COST, carFuelCost,
  CAR_SERVICE_BUILDINGS, carServiceCost,
} from './constants/buildings.js';
export type { CarService } from './constants/buildings.js';
export { BUILDING_DEFS, ZONE_LEVELS, ZONE_DENSITY_COSTS, ZONE_DENSITY_COLORS, ROAD_GRADING_COST, BRIDGE_COST_PER_CELL, ROAD_GRADING_MARGIN, getZoneColor, getZoneLevelDef, getBuildingZoneLevelDef } from './constants/buildings.js';
export type { ZoneLevelDef } from './constants/buildings.js';
export {
  BUILDING_UPGRADES,
  getBuildingUpgradeTiers,
  getEffectiveUpgradeLevel,
  getActiveUpgradeTier,
  getNextUpgradeTier,
  getUpgradeTierCost,
  getUpgradeOutputMultiplier,
  getUpgradeQualityMultiplier,
  getUpgradeUpkeepMultiplier,
  getUpgradeDemandMultiplier,
  getUpgradeHappinessBonus,
  getSubstationUpgradeRadiusBonus,
  getBuildingTotalInvestedCost,
} from './constants/upgrades.js';
export type { BuildingUpgradeTier } from './constants/upgrades.js';

export {
  BRIDGE_PAINTS, BRIDGE_PAINT_DEFS, BRIDGE_STYLES, BRIDGE_STYLE_LABELS, BRIDGE_UPGRADES,
  getBridgeLevel, getBridgeSpeedMultiplier, getBridgeUpkeepMultiplier,
} from './constants/bridges.js';
export type { BridgePaint, BridgeStyle, BridgeUpgradeTier } from './constants/bridges.js';

// Logic
export { findBridges, getBridge, getBridgeUpgradeSpend, getNextBridgeUpgrade } from './logic/bridges.js';
export type { Bridge, BridgeLook } from './logic/bridges.js';
export {
  canPlaceBuilding, canReplace, canRezone, canUpgradeRoad, getRoadUpgradeCredit, clearGridBuilding, createEmptyGrid, findGridBuildingToDemolish, getBridgeCells, getEffectiveSize,
  getPlacementCost, getRailStationTrackRow, isRailStationFlipped, getReplacedBuildings, getReplacedRoads, getRoadGradingCells, STATION_NEEDS_TRACK,
  getWaterfrontFacing, hasMarinaSuperyachtAccess, levelRoadTerrain, normalizeGridSlots, replacesRoads, resolveWaterfrontOrientation, setGridBuilding,
} from './logic/placement.js';
export type { PlacementCostQuote, PlacementResult, WaterfrontFacing } from './logic/placement.js';
export {
  WATER_SOURCE_THRESHOLD,
  POWER_MAX_SPAN, POWER_PYLON_STEP,
  POWER_LINE_RADIUS, POWER_GENERATOR_RADIUS, POWER_SUBSTATION_RADIUS, POWER_URBAN_HOP_LIMIT,
  WATER_PIPE_RADIUS,
  AQUEDUCT_TRUNK_RADIUS,
  WATER_CANAL_RADIUS,
  WATER_CANAL_FARM_RADIUS, WATER_FACILITY_RADIUS, WATER_TOWER_RADIUS,
  SEWAGE_PIPE_RADIUS, SEWAGE_FACILITY_RADIUS,
  CELL_FLAG_POWER, CELL_FLAG_WATER, CELL_FLAG_SEWAGE, CELL_FLAG_WATER_SOURCE,
  getWaterSourceInfo, hasWaterSourceInFootprint,
  isGeneratorBuilding, isPowerConductorBuilding, isWaterFacilityBuilding, isSewageFacilityBuilding,
  computePowerCableSpans, getBuildingUtilityProfile, evaluateCityUtilities, getCellUtilityCoverage, getUtilityWarnings,
} from './logic/utilities.js';
export type {
  WaterSourceKind, WaterSourceInfo,
  PowerSupplyState, WaterSupplyState, SewageSupplyState,
  BuildingUtilityStatus, PowerCableSpan, PowerSubgridInfo, UtilityGridReport, UtilityResourceProfile,
  UtilityNetworkInfo,
} from './logic/utilities.js';
export {
  findUtilityNeighbors, calculateUtilityExports, getUtilityExportEdges, getUtilityEdgeCells, getNeighborUtilityDemand,
  UTILITY_EXPORT_KINDS, getBuyerAppetite, getBuyerDemandAtPrice, calculateWasteBalance, quoteUtilityContract,
  validateUtilityContract, toRealUnits,
} from './logic/utilityExports.js';
export type {
  UtilityNeighbor, CityTickContext, UtilityEdgeCell, UtilityContractQuote, UtilityContractRequest,
} from './logic/utilityExports.js';
export { collectWaterImports, findWaterSuppliers, waterCost, waterImportCost, withWaterEntries } from './logic/waterImports.js';
export type { TownSource, WaterDeal, WaterSupplier } from './logic/waterImports.js';
export { rebuildCityGrid } from './logic/cityGrid.js';
export {
  DENSIFIED_ZONE_LEVEL, MATURE_ZONE_LEVEL, getAdjacentZone, getDensifyCost, getNextZoneDensity, hasStoodFor, summarizeZoning,
} from './logic/zoning.js';
export { findUnconnectedRoadCells, roadCellKey } from './logic/unconnectedRoads.js';
export { planZoneStreets } from './logic/zoneStreets.js';
export type { ZoneStreet } from './logic/zoneStreets.js';
export { createStarterLayout, chooseRemoteStarterHub, chooseStarterEntrance, getStarterEntranceX, isStarterEntranceRoad, starterEntrancesFor, starterTracksFor } from './logic/starterLayout.js';
export type { RemoteStarterHub, StarterEntrance } from './logic/starterLayout.js';
export {
  MAX_ACTIVE_EMERGENCIES,
  EMERGENCY_SPAWN_COOLDOWN_TICKS,
  EMERGENCY_MIN_DEVELOPED_ZONES,
  EMERGENCY_DEADLINE_TICKS,
  EMERGENCY_AUTO_RESPONSE_TICKS,
  EMERGENCY_LABELS,
  hasRoadFrontage,
  hasVehicleAccess,
  hasOperationalResponder,
  maybeSpawnEmergency,
  createEmergency,
  failEmergency,
  resolveEmergencyOutcome,
} from './logic/emergencies.js';
export {
  planTown, getTownNeighborConnections, normalizeTownSettings, TOWN_CHARACTERS, TOWN_CHARACTER_KNOBS, DEFAULT_TOWN,
} from './logic/townPlan.js';
export type { TownSettings, TownCharacter, TownPlan } from './logic/townPlan.js';
export { planMaintenance, autoMaintenanceFor, MAINTENANCE_CATEGORIES, DEFAULT_MAINTENANCE_CATEGORIES } from './logic/autoMaintain.js';
export type { AutoMaintenance, AutoMaintenanceSchedule, MaintenanceAction, MaintenanceCategory, MaintenanceOptions, MaintenancePlan } from './logic/autoMaintain.js';
export {
  AGENT_BUILDABLE, AGENT_CONNECT_CATEGORIES, AGENT_PLAN_SCHEMA, DEFAULT_AGENT_LIMITS, MAX_AGENT_STEPS,
  MAX_AGENT_ZONE_LOTS, agentBriefing, agentLookupFollowUp, agentMessages, agentSystemPrompt, chatText, executeAgentPlan, extractJson, findBuildSite, findZoneLots,
  isLookupStep, parseAgentPlan, summarizeSurvey,
} from './logic/agentPlan.js';
export type {
  AgentCommandTarget, AgentContext, AgentDepartment, AgentLimits, AgentLookupStep, AgentMode, AgentOfficeStep, AgentOp, AgentPlan, AgentSeat, AgentStep,
  AgentStepResult, AgentZoneKind, ParsedAgentPlan,
} from './logic/agentPlan.js';
export { AGENT_DEPARTMENTS, MAX_AGENT_GOALS, MAX_AGENT_STAFF, seatOps } from './logic/agentPlan.js';
export {
  AGENT_TRAITS, addressedPersona, administrationBriefing, administrationReport, applyOfficeStep, createAdministration, endTurn, findPersona, nextSpeaker,
  openGoals, personaSeat, reviveAdministration, roster, staffMessages,
} from './logic/agentStaff.js';
export type { Administration, AgentChatLine, AgentGoal, AgentPersona, AgentTrait } from './logic/agentStaff.js';
export { MAX_AGENT_ROAD_CELLS, ROAD_KINDS, ROAD_KIND_TYPE, STREET_BLOCK_SIZES, openLandForStreets, planRoadRoute, planStreetBlock, quoteStreetRuns } from './logic/agentRoads.js';
export type { RoadKind, StreetBlockSize, StreetRun } from './logic/agentRoads.js';
export {
  AGENT_REPORT_TOPICS, AGENT_SHAPES, MAX_AGENT_SHAPE_CELLS, describeFinding, findInTown, readReportTopic, sortPlaces, readShape, searchWords, shapeCells, townReport, wordsMatch,
} from './logic/agentLookups.js';
export type { AgentFinding, AgentPlace, AgentReportTopic, AgentShape, AgentShapeSize } from './logic/agentLookups.js';
export type { TaxBreakdown, ExpenseBreakdown, MilestoneEvaluation } from './logic/resources.js';
export {
  getBuildingMaintenance, getEffectiveTaxRates, getAverageTaxRate,
  calculateTaxCompliance, calculateTaxDemandEffect, calculateSmallTownSubsidy,
  getZoneTaxValueMultiplier, evaluateMilestones, calculatePlannedTownMoney,
  calculateTaxBreakdown, calculateTaxRevenue, calculateExpenseBreakdown,
  calculateMaintenance, calculateDepartmentCosts, calculateNetIncome, calculatePopulationGrowth,
  calculateHappiness, calculateHousingCapacity, calculateHabitableHousingCapacity, calculateBudgetPenalty,
  calculateTaxPenalty, clamp, calculateCityScore,
} from './logic/resources.js';
export { simulateTick, simulateCityTick, advanceClock } from './logic/simulation.js';
export { calculateDemand, calculateDemandTargets, calculateGrowthBudget, getZoneGrowthChance, getZoneLevelHappinessRequirement, processZoneGrowth } from './logic/demand.js';
export { calculateBirthCount } from './logic/birth.js';
export { getDeathProbability } from './logic/death.js';
export {
  calculateCityMaslowCapacity,
  calculateBaseMaslowTargets,
  calculateLocalMaslowTargets,
  adjustTargetsForLifeStage,
  getServiceSatisfaction,
  getSmallTownSatisfaction,
  LIFE_STAGE_MASLOW_WEIGHTS,
} from './logic/maslow.js';
export type {
  CityMaslowCapacity, CityMaslowProfile, MaslowProvider, ResidentCluster, LocalMaslowTargets,
} from './logic/maslow.js';
export {
  SERVICE_RADIUS_DEFS, SERVICE_RADIUS_UPGRADE_STEP, SERVICE_SERIES_META, SERVICE_SERIES_ORDER,
  hasServiceRadius, getServiceSeries, getBaseServiceRadius, getServiceRadiusAtLevel,
  getServiceRadius, getServiceCenter, isCellInServiceRadius, evaluateServiceCoverage,
} from './logic/serviceCoverage.js';
export type {
  ServiceSeries, ServiceCoverageReport, ServiceCoverageZone, ServiceSeriesCoverage,
} from './logic/serviceCoverage.js';
export { findConnectedCities, evaluateMigration } from './logic/migration.js';
export type { MigrationCandidate } from './logic/migration.js';
export {
  getRailStationTrackCells,
  evaluateRailNetwork,
  hasAdjacentRailTrack,
} from './logic/rail.js';
export type {
  StationTrackCell,
  RailStationNetworkInfo,
  RailNetworkReport,
} from './logic/rail.js';
export {
  calculateEdgeConnections,
  getOppositeDirection,
  getNeighborDirection,
  findMatchingConnections,
  findAdjacentCity
} from './logic/edgeConnections.js';
export * from './terrain/sites.js';
export { climateAt } from './logic/townClimate.js';
export * from './terrain/regions.js';
export * from './terrain/height.js';
export * from './terrain/sculpt.js';
export * from './terrain/waterFlooding.js';

// Simulation runtime (runs on the server or in a peer-to-peer host's browser)
export { newId } from './sim/id.js';
export { PopulationManager } from './sim/PopulationManager.js';
export type { SerializedPerson } from './sim/PopulationManager.js';
export { isPackedPopulation, type PackedPopulation } from './sim/packedPopulation.js';
export { CityRoom } from './sim/CityRoom.js';
export type { CityMessageSink, MaintenanceResult } from './sim/CityRoom.js';
export { WorldTickEngine } from './sim/WorldTickEngine.js';
export type { TickRoom, WorldBroadcaster, WorldTickEngineOptions } from './sim/WorldTickEngine.js';

export * from './logic/streetNames.js';
export * from './logic/busLines.js';

export * from './logic/freeformTransport.js';

export * from './logic/parcelGeometry.js';
export * from './logic/roadParcels.js';

export * from './logic/transportEdit.js';

export {applyBuildingChanges} from './logic/placement.js';
export * from './logic/transportTopology.js';
