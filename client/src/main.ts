import {applyBuildingChanges} from '@cityzen/shared';
import { ZoneLayoutBar } from './ui/ZoneLayoutBar.js';
import { updateVehicleDoors } from './world/VehicleDoors.js';
import * as THREE from 'three';
import {
  formatLocationRestriction,
  formatMoney,
  getCropSeason,
  collectStreets,
  generatedStreetName,
  resolveCultureStreetNaming,
  applyCultureStreetNaming,
  type CityState,
  BuildingType,
  type ZoneDensity,
  type WorldState,
  type EdgeDirection,
  type TilePosition,
  type PlacedBuilding,
  BUILDING_DEFS,
  getCultureBuildingLabel,
  CELL_SIZE,
  DEFAULT_GRID_SIZE,
  computeWaterFlooding,
  syncCityTerrainWater,
  EMERGENCY_LABELS,
  canPlaceBuilding,
  clearGridBuilding,
  getBuildingUtilityLayer,
  hasOperationalResponder,
  levelRoadTerrain,
  normalizeGridSlots,
  setGridBuilding,
  findAdjacentCity,
  findWaterSuppliers,
  getOppositeDirection,
  isZone,
  isRoad,
  isRailTrack,
  isAirport,
  operatingCity,
  tileOf,
  calculateNetIncome,
  calculateLaborStats,
  calculateDemandTargets,
  getZoneLevelHappinessRequirement,
  MIN_DEMAND_TO_GROW,
  MessageType,
  MessageCategory,
  MessagePriority,
  DisplayType,
  setSiteRegionLoader,
  getSite,
  DEFAULT_MAINTENANCE_CATEGORIES,
  type AutoMaintenanceSchedule,
  autoMaintenanceFor,
  type BusLine,
  type FarmUse,
  type CultureConfig,
  applyCultureToCity,
  applyStoryEventChoice,
  createInitialHistoryProgress,
  DEFAULT_CULTURE_ID,
  getEffectiveSize,
  hasCultureHistory,
  climateAt,
  resolveClimate,
  resolveCultureEnvironment,
  isBuildingAllowedInCulture,
  stepCityHistory,
  type StoryEventCue,
  eraAllowsElectricSirens,
  ensureRivalCity,
  isWarfareEnabled,
  planWarStarterBase,
  simulateWarfareTick,
  spawnEnemyCamp,
  spawnRaidWave,
  spawnStarterGarrison,
  stepWarfareRealTime,
  UNIT_DEFS,
  WAR_TECH_DEFS,
} from '@cityzen/shared';
import { ArmyRenderer } from './world/ArmyRenderer.js';
import { CommandMode } from './input/CommandMode.js';
import { WarfarePanel } from './ui/WarfarePanel.js';
import { SceneManager } from './scene/SceneManager.js';
import { CAMERA_VIEWS, CameraController } from './scene/CameraController.js';
import { setupLighting } from './scene/LightingSetup.js';
import { WeatherSystem, type WeatherUpdateContext } from './scene/WeatherSystem.js';
import { SkyBirds, type SkyBirdsUpdateContext } from './scene/SkyBirds.js';
import { setSnowCover } from './world/snowCover.js';
import { landClimate, setLandClimate } from './world/landClimate.js';
import { UnderwaterEnvironment } from './world/UnderwaterEnvironment.js';
import { WeatherControl } from './ui/WeatherControl.js';
import { DayCycle, formatHour } from './scene/DayCycle.js';
import { CarLights } from './world/CarLights.js';
import { Ocean } from './world/Ocean.js';
import { createGridOverlay, drapeGridOverlay, setGridEditing } from './scene/GridOverlay.js';
import { EdgeRoadIndicator } from './scene/EdgeRoadIndicator.js';
import { ConnectionMarkers } from './ui/ConnectionMarkers.js';
import { UtilityExportIndicator, type ConnectionPointHit } from './scene/UtilityExportIndicator.js';
import { ContractPanel } from './ui/ContractPanel.js';
import { BusLineEditor } from './ui/BusLineEditor.js';
import { BusLineOverlay } from './scene/BusLineOverlay.js';
import { UnconnectedRoadOverlay } from './scene/UnconnectedRoadOverlay.js';
import { createTerrain } from './world/Terrain.js';
import { setTerrainRelief, terrainScale } from './world/terrainScale.js';
import { CityRenderer } from './world/CityRenderer.js';
import { setHistoricalSymbolsSetting } from './world/historicalSymbols.js';
import { MIN_STRIKE_SPEED } from './world/people/Crowd.js';
import { BuildMode } from './input/BuildMode.js';
import { MapInput } from './input/MapInput.js';
import { ResourceBar } from './ui/ResourceBar.js';
import { TownNameDialog } from './ui/TownNameDialog.js';
import { UpdateNotice, watchForUpdates } from './ui/UpdateNotice.js';
import { CityAdvisor } from './ui/CityAdvisor.js';
import { HistoryPanel } from './ui/HistoryPanel.js';
import { getBlockedZoneLevel, getHappinessAdvice, needsHappinessAdvice } from './ui/happinessAdvice.js';
import { Toolbar } from './ui/Toolbar.js';
import { SecondaryToolbar } from './ui/SecondaryToolbar.js';
import { Lobby } from './ui/Lobby.js';
import { WorldMap } from './ui/WorldMap.js';
import { DlcCatalogPage } from './ui/DlcCatalogPage.js';
import { PascalBuildingEditor } from './ui/PascalBuildingEditor.js';
import { CityChatPanel } from './ui/CityChatPanel.js';
import { findShops } from './agent/findShops.js';
import {
  MAX_STUNT_PIECES, MIN_STUNT_PIECES, STUNT_PLAN_SCHEMA, compileStuntPlan, extendStuntTrackOnEmptyLots,
  parseStuntPlan, stuntFollowUp, stuntMessages, surveyStuntSites, type StuntArea,
} from './agent/stuntPlan.js';
import { TownHalls } from './agent/townHall.js';
import { GameMenu } from './ui/GameMenu.js';
import { TownCartDialog } from './ui/TownCartDialog.js';
import { CITYZEN_DLC_REGISTRY_URL, readCartBundle } from './cart/cartFile.js';
import { loadInstalledDlcCarts, saveInstalledDlcCart } from './cart/dlcCartStore.js';
import { DLCManager, type PngCartDLC } from './cart/dlcManager.js';
import { getActiveCulture, getCulture, onActiveCultureChanged, resolveTownCulture, setActiveCulture } from './cart/cultureRegistry.js';
import { getActiveDLCVehicleSpecs, getRegisteredDLCVehicleSpecs, loadDLCVehicleModel } from './world/DLCVehicleModels.js';
import { getActiveDLCBoatSpecs, loadDLCBoatModel } from './world/DLCBoatModels.js';
import { getDLCTrains, loadDLCTrain } from './world/DLCTrainModels.js';
import { loadAqueductKit } from './world/Aqueduct.js';
import { loadWallKit } from './world/WallKit.js';
import { loadScaffoldingProp } from './world/ScaffoldingProp.js';
import type { FrameStyle } from './cart/frame.js';
import type { TownCartLabel } from './cart/townCart.js';
import { StreetAtelier } from './ui/StreetAtelier.js';
import { ModelGallery } from './ui/ModelGallery.js';
import { OptionsPanel, type GameOptions, type OptionsChangeReason } from './ui/OptionsPanel.js';
import { optionsEffects } from './ui/optionsEffects.js';
import { SoundControl } from './ui/SoundControl.js';
import { CarManager } from './world/CarManager.js';
import { BoatManager } from './world/BoatManager.js';
import { TrainManager } from './world/TrainManager.js';
import { EXPLORE_MODES, ExploreMode, type ExploreKind } from './world/explore/ExploreMode.js';
import { SurfacePilot } from './world/explore/SurfacePilot.js';
import { setRoadWetness } from './world/RoadSurface.js';
import { ExploreSessionStore } from './world/explore/ExploreSession.js';
import { PlayerWallet } from './world/explore/PlayerWallet.js';
import { GridRaycaster } from './input/Raycaster.js';
import { BuildTools, type ToolMode } from './ui/BuildTools.js';
import { TerrainBrushMarker } from './world/TerrainBrushMarker.js';
import { TerrainEditorController } from './input/TerrainEditorController.js';
import { TerrainEditorBar } from './ui/TerrainEditorBar.js';
import { RoadElevationBar } from './ui/RoadElevationBar.js';
import { FinancePanel } from './ui/FinancePanel.js';
import { MaslowPanel } from './ui/MaslowPanel.js';
import { ShareModal } from './ui/ShareModal.js';
import { FooterIndicator } from './ui/FooterIndicator.js';
import { NewsTicker } from './ui/NewsTicker.js';
import { townsOnMap } from './world/townsOnMap.js';
import { TouchConfirmBar } from './ui/TouchConfirmBar.js';
import { CompassIndicator } from './ui/CompassIndicator.js';
import { ZoomControl } from './ui/ZoomControl.js';
import { MessageManager } from './ui/MessageManager.js';
import type { CityConnection, GameCallbacks } from './network/CityConnection.js';
import { P2PGameClient } from './network/p2p/P2PGameClient.js';
import { buildInviteLink, inviteBaseUrl, isWorldId, parseInvite, type Invite } from './network/p2p/invite.js';
import { browserPascalConnection, localPascalConnection } from './desktop/pascalConnection.js';
import { connectDesktop, type DesktopBridge } from './desktop/nativeBridge.js';
import { SoundManager } from './audio/SoundManager.js';
import { TownPlannerPanel } from './ui/TownPlannerPanel.js';
import { FirstCityGuide } from './ui/FirstCityGuide.js';
import { MaintenancePanel } from './ui/MaintenancePanel.js';
import { AgentPanel } from './ui/AgentPanel.js';
import { TownLabels } from './ui/TownLabels.js';
import { TerritoryControls } from './ui/TerritoryControls.js';
import { suggestTownName } from './ui/townNames.js';
import { RegionView } from './world/RegionView.js';
import { getGround, groundAt } from './world/ground.js';
import { CityLoading } from './ui/CityLoading.js';
import { isTransportType } from './world/transportView.js';
import { UtilityLayerEditor, placementLayer, type MapLayer } from './ui/UtilityLayerEditor.js';
import { BuildingCard } from './ui/BuildingCard.js';
import { PerfHud } from './ui/PerfHud.js';

// Terrain around each Earth site loads the first time a town beyond the home tile needs it.
setSiteRegionLoader(async id => {
  const response = await fetch(`${import.meta.env.BASE_URL}terrain/${id}.bin`);
  if (!response.ok) throw new Error(`Could not load terrain for ${id} (${response.status})`);
  return new Uint8Array(await response.arrayBuffer());
});

const LAST_WORLD_KEY = 'cityzen_last_p2p_world';

/**
 * Each player owns and stores their own city locally in IndexedDB and connects
 * to friends in the same `?world=<id>` over WebRTC.
 */
function resolveP2PWorld(): string {
  const params = new URLSearchParams(window.location.search);

  const valid = (value: string | null): string | null => (isWorldId(value) ? value : null);

  let world = valid(params.get('world')) ?? valid(params.get('room'));
  const hadLegacyRoom = !params.get('world') && Boolean(params.get('room'));
  const hadLegacyP2P = params.has('p2p');

  if (!world) {
    world = valid(localStorage.getItem(LAST_WORLD_KEY)) ?? crypto.randomUUID().slice(0, 8);
  }
  localStorage.setItem(LAST_WORLD_KEY, world);

  if (params.get('world') !== world || hadLegacyRoom || hadLegacyP2P) {
    params.delete('room');
    params.delete('p2p');
    params.set('world', world);
    window.history.replaceState({}, '', `${window.location.pathname}?${params}`);
  }
  return world;
}
const P2P_WORLD = resolveP2PWorld();

function connect(callbacks: GameCallbacks): Promise<CityConnection> {
  return P2PGameClient.create(P2P_WORLD, playerId, callbacks);
}
// Each P2P world remembers its own last visited city separately.
const SESSION_KEY = `cityzen_session_p2p_${P2P_WORLD}`;
const exploreSessionStore = new ExploreSessionStore(`cityzen_explore_p2p_${P2P_WORLD}`, localStorage);
let pendingExploreSession = exploreSessionStore.load();
let restoreExploreOnArrival = true;
let exploreSaveElapsed = 0;
let exploreRestoreElapsed = 0;
const PLAYER_ID_KEY = 'cityzen_player_id';
const PLAYER_NAME_KEY = 'cityzen_player_name';

function loadSavedPlayerName(): string | null {
  try {
    const raw = localStorage.getItem(PLAYER_NAME_KEY)?.trim();
    return raw ? raw : null;
  } catch {
    return null;
  }
}

function savePlayerName(name: string): void {
  const clean = name.trim();
  if (!clean) return;
  try {
    localStorage.setItem(PLAYER_NAME_KEY, clean);
  } catch {
    // Storage unavailable (private mode or quota)
  }
}

interface SavedSession {
  cityId: string;
  playerName: string;
}

function saveSession(cityId: string, playerName: string): void {
  localStorage.setItem(SESSION_KEY, JSON.stringify({ cityId, playerName }));
}

function loadSession(): SavedSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw) as SavedSession;
    if (session.cityId && session.playerName) return session;
    return null;
  } catch {
    return null;
  }
}

function clearSession(): void {
  localStorage.removeItem(SESSION_KEY);
}

function getOrCreatePlayerId(): string {
  let id = localStorage.getItem(PLAYER_ID_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(PLAYER_ID_KEY, id);
  }
  return id;
}

// --- State ---
let cityState: CityState | null = null;
let worldState: WorldState | null = null;
let isReadOnlyCity = false;
const playerId = getOrCreatePlayerId();

// --- Scene setup ---
const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui-root')!;

const sceneManager = new SceneManager(canvas);
const perfHud = new PerfHud(sceneManager.renderer, () => sceneManager.shadows.redraws, () => sceneManager.getResolutionScale());
const cameraController = new CameraController(sceneManager);
const lighting = setupLighting(sceneManager.scene, sceneManager.renderer);
const weatherSystem = new WeatherSystem(sceneManager.scene);
const skyBirds = new SkyBirds(sceneManager.scene);
const underwaterEnvironment = new UnderwaterEnvironment(sceneManager.scene);
const { setSite, onHeightFieldChange, refreshHeightField, applyCityTerrain, getNaturalHeightField, setTerrainEdits, previewTerrainField, syncWaterFlooding, updateWater: updateTerrainWater, setTreesVisible, setBorderVisible, setGroundMoisture } = createTerrain(sceneManager.scene);
const gridHelper = createGridOverlay(sceneManager.scene);
onHeightFieldChange(field => {
  drapeGridOverlay(gridHelper, field);
  GridRaycaster.setGround(field);
});
const edgeRoadIndicator = new EdgeRoadIndicator(sceneManager.scene);
const unconnectedRoadOverlay = new UnconnectedRoadOverlay(sceneManager.scene);
const utilityExportIndicator = new UtilityExportIndicator(sceneManager.scene);
utilityExportIndicator.setTownSource(id => gameClient?.getTownState?.(id) ?? null);

const cityRenderer = new CityRenderer(sceneManager.scene);
cityRenderer.onTerrainGraded = (graded, deck) => {
  applyCityTerrain(graded, deck);
  if (graded) drapeGridOverlay(gridHelper, graded);
};
// Stand buildings on the town's ground; the first call comes at once, before any town loads.
onHeightFieldChange(field => {
  cityRenderer.setGround(field);
  GridRaycaster.setGround(cityRenderer.getDeckGround());
  edgeRoadIndicator.refresh();
  unconnectedRoadOverlay.refresh();
});
// The player's other towns and open land on the tiles around the town on screen.
const regionView = new RegionView(sceneManager.scene);
const carManager = new CarManager(sceneManager.scene);
carManager.setFreightPortLookup(id => cityRenderer.getFreightPort(id));
carManager.emergencyCrews = cityRenderer.emergencyCrewControl();
carManager.claimConstructionCrew = id => !isReadOnlyCity && gameClient ? gameClient.claimConstructionCrew(id, playerId) : Promise.resolve(false);
carManager.onConstructionCrewReady = id => { if (!isReadOnlyCity && gameClient) void gameClient.startConstructionCrew(id, playerId); };
const boatManager = new BoatManager(sceneManager.scene);
boatManager.setFreightPortLookup(id => cityRenderer.getFreightPort(id));
boatManager.setFerryTraffic(carManager);
cityRenderer.setCrewedBoats(() => boatManager.getCrewed());
boatManager.setPierDeckHeight((x, z) => cityRenderer.getObstacles().walkableTopAt(x, z, Infinity));
const trainManager = new TrainManager(sceneManager.scene);
// Cars stop for lowered level-crossing gates, and for people out on a zebra crossing.
carManager.setCrossingClosedChecker((x, z) => trainManager.isCrossingClosed(x, z) || cityRenderer.isPedestrianCrossing(x, z));
carManager.setTrainHulls(() => trainManager.getCarHulls());
carManager.setObstacles(() => cityRenderer.getObstacles());
carManager.setWaterChecker((x, z) => cityState?.grid[Math.floor(x)]?.[Math.floor(z)]?.terrain === 'water');
cityRenderer.setTraffic(() => carManager.getCars(), (x, z, alongX) => carManager.pedestrianSignal(x, z, alongX));
cityRenderer.setStrikers(() => [
  ...carManager.strikers(MIN_STRIKE_SPEED),
  ...trainManager.getCarHulls().filter(h => h.speed >= MIN_STRIKE_SPEED),
], hit => {
  if (!hit.shot) soundManager.triggerPedestrianHit(hit.strength);
  // Someone run down: the nearest ambulance and police crew are sent to the scene.
  if (carManager.reportAccident(hit.fallenId, hit.x, hit.z)) cityRenderer.awaitHelp(hit.fallenId);
});
carManager.onAccidentCleared = fallenId => cityRenderer.takeAwayFallen(fallenId);
cityRenderer.setPropHitListener(hit => {
  soundManager.triggerPropHit(hit.kind, hit.strength);
  if (hit.player) exploreMode.bumpVehicle(hit.loss);
});
cityRenderer.setBusControl({ buses: () => carManager.getLineBuses(), hold: (id, seconds) => carManager.holdLineBus(id, seconds) });
cityRenderer.setCabControl({
  available: () => carManager.hasCabs(),
  request: (from, to) => carManager.requestCab(from, to),
  cab: id => carManager.getCab(id),
  boarded: id => carManager.cabBoarded(id),
  released: id => carManager.cabReleased(id),
  cancel: id => carManager.cancelCab(id),
});
const exploreMode = new ExploreMode(
  sceneManager.scene, sceneManager, cameraController, carManager, boatManager, trainManager,
  () => cityRenderer.getObstacles(), uiRoot, canvas,
);
const surfacePilot = new SurfacePilot(
  sceneManager.scene, localStorage, P2P_WORLD,
  (x, z) => exploreMode.surfaceAt(x, z),
  (x, z) => exploreMode.onSidewalk(x, z), groundAt, (x, z) => exploreMode.groundContactY(x, z),
);
exploreMode.setSurfacePilot((x, z, base) => surfacePilot.heightAt(x, z, base), (x, z) => surfacePilot.gripAt(x, z));
const buildMode = new BuildMode(sceneManager.scene, () => sceneManager.camera, canvas);
const soundManager = new SoundManager();
exploreMode.setRegion((dx, dz) => regionView.exploreTile(dx, dz), () => regionView.fleets(), (dx, dz) => regionView.woodsObstaclesAt(dx, dz));
exploreMode.setStreetBikes(cityRenderer.streetBikes());
exploreMode.setPastures(cityRenderer.pastures());
exploreMode.setAirTraffic(cityRenderer.airTraffic);
exploreMode.setCrowdSeparator((x, z, r) => cityRenderer.separateCrowd(x, z, r));
exploreMode.setCrowdReactions(cityRenderer.crowdReactions);
// Explore models load on demand, so a trip would start on stand-in boxes while the camera glides down.
// A saved trip to resume needs its models now; otherwise fetch the character and car once the page is idle.
if (pendingExploreSession) exploreMode.preload(pendingExploreSession.kind);
else if ('requestIdleCallback' in window) requestIdleCallback(() => exploreMode.preload(), { timeout: 8000 });
else setTimeout(() => exploreMode.preload(), 3000);
// The sea along coast sites, drawn while exploring.
const ocean = new Ocean(sceneManager.scene, window.matchMedia('(pointer: coarse)').matches);
exploreMode.setOcean(ocean);
boatManager.setOcean(ocean);
regionView.setHomeTraffic(carManager, trainManager);
regionView.setHomeTown(cityRenderer);
regionView.setHomeGrid(() => cityState?.grid ?? null);
exploreMode.onTownChange = town => {
  footerIndicator.toast(`Entering ${town.name}`);
  carryTripAcrossBorder(town.cityId);
};
exploreMode.setCrashListener(strength => soundManager.triggerCrash(strength));
carManager.onVehicleExplosion = regionView.onVehicleExplosion = model => {
  if (exploreMode.isActive()) exploreMode.vehicleExplosion(model);
  else soundManager.triggerCrash(1);
};
// The explorer's own money and belongings, kept in this browser for this world.
exploreMode.setWallet(new PlayerWallet(`cityzen_wallet_p2p_${P2P_WORLD}`, localStorage), uiRoot);
exploreMode.onNotice = text => footerIndicator.toast(text);
exploreMode.setGunTargets({
  people: () => cityRenderer.walkers(),
  shoot: (walker, dx, dz, power) => cityRenderer.shootWalker(walker as Parameters<typeof cityRenderer.shootWalker>[0], dx, dz, power),
});
exploreMode.setPoliceCaller((x, z) => carManager.callPolice(x, z));
exploreMode.setGunshotListener(weight => soundManager.triggerGunshot(weight));
exploreMode.setFootstepListener((surface, strength) => {
  const at = exploreMode.getPosition();
  const town = cityRenderer.getOperatingCity() ?? cityState;
  const mud = at && town && exploreMode.indoorsKey() === null
    ? surfacePilot.footstep(town.id, at.x, at.z, exploreMode.getHeading(), strength) : false;
  soundManager.triggerFootstep(mud ? 'mud' : surface, strength);
});
exploreMode.setHoofprintListener((x, z, yaw, shape, size, strength) => {
  const town = cityRenderer.getOperatingCity() ?? cityState;
  if (town) surfacePilot.hoofprint(town.id, x, z, yaw, shape, size, strength);
});
exploreMode.setSplashListener(strength => soundManager.triggerSplash(strength));
exploreMode.setServicePayer(async (service, buildingId, amount, cityId) => {
  if (isReadOnlyCity) return { success: false, error: 'Read-only view — the treasury is closed' };
  if (cityId === cityState?.id) return gameClient.payCarService(service, buildingId, amount, playerId);
  // A garage in another of the player's towns bills that town.
  if (!gameClient.payTownCarService) return { success: false, error: 'This town\'s treasury can\'t be reached from here' };
  return gameClient.payTownCarService(cityId, service, buildingId, amount, playerId);
});

exploreMode.setShellBlastHandler((cityId, x, z, elevation, struckId) => {
  if (isReadOnlyCity) return;
  void gameClient.shellBlast?.(cityId, x, z, elevation, struckId, playerId).catch(error => console.warn('Shell impact could not be saved', error));
});

// --- HUD visibility ---
// The build toolbars, resource bar etc. only make sense with a city on screen.
// CSS hides them unless <body> has the "in-city" class.
function setInCity(inCity: boolean): void {
  document.body.classList.toggle('in-city', inCity);
  if (!inCity) newsTicker.clear();
}

// --- Entering a city ---
// Switch to the city screen the instant the player picks a city; the state
// arrives a moment later and fills it in.
const cityLoading = new CityLoading(uiRoot);
const firstCityGuide = new FirstCityGuide(uiRoot);

/** Going from one town straight to another keeps the camera's angle, and the region around them. */
let keepViewOnArrival = false;

function beginCityLoad(label: string, keepView = false): void {
  firstCityGuide.stop();
  keepViewOnArrival = keepView;
  pendingFrame = null;
  // Another town is opening: no rising out of the street into the one being left.
  stopExploring(false, false);
  lobby.hide();
  worldMap.hide();
  cityState = null;
  pascalEditor.setCity(null);
  cityAdvisor.hide();
  buildingCard.hide();
  cityRenderer.setSelectedBuilding(null);
  buildMode.setCityState(null);
  setToolMode('pointer');
  cityRenderer.clear();
  edgeRoadIndicator.clear();
  unconnectedRoadOverlay.clear();
  utilityExportIndicator.clear();
  contractPanel.hide();
  historyPanel.reset();
  historyUnreadCount = 0;
  secondaryToolbar.setHistoryOpen(false);
  secondaryToolbar.setHistoryBadge(0);
  secondaryToolbar.setHistoryVisible(false);
  busLineEditor.close();
  carManager.clear();
  boatManager.clear();
  trainManager.clear();
  setInCity(true);
  cityLoading.show(label, () => abortCityLoad('The city took too long to load. Please try again.'));
  soundManager.prepare(); // no-op once built; a stall here hides behind the loading screen
}

/** The framing of a town that arrived behind the loading screen, run as the screen lifts. */
let pendingFrame: (() => void) | null = null;
/** Longest the loading screen waits for DLC carts and town models before showing the city anyway. */
const MODEL_WAIT_MS = 15_000;
/** Resolves once all startup DLC carts (pngcart + dev manifest) have finished mounting. */
let cartsReady: Promise<void> = Promise.resolve();

/**
 * Preloads the active DLC culture's extra assets (vehicles, boats, trains, aqueduct and wall kits)
 * so the city never reveals with missing DLC assets.
 */
async function preloadActiveDlcAssets(cultureId?: string | null): Promise<void> {
  const culture = resolveTownCulture(cultureId);
  if (culture.id === DEFAULT_CULTURE_ID) return;
  const jobs: Promise<unknown>[] = [];
  for (const spec of getActiveDLCVehicleSpecs(culture.id)) {
    jobs.push(loadDLCVehicleModel(spec));
  }
  // The era's service vehicles (ambulance, fire, police, garbage...) too, so stations never
  // send out a stand-in while their model is still loading.
  for (const spec of getRegisteredDLCVehicleSpecs()) {
    if (spec.serviceRole && spec.cultureId === culture.id) jobs.push(loadDLCVehicleModel(spec));
  }
  for (const spec of getActiveDLCBoatSpecs(culture.id)) {
    jobs.push(loadDLCBoatModel(spec));
  }
  for (const spec of getDLCTrains(culture.id)) {
    jobs.push(loadDLCTrain(spec));
  }
  if (culture.aqueductModelUrl) {
    jobs.push(loadAqueductKit(culture.id));
  }
  if (culture.wallModelUrl) jobs.push(loadWallKit(culture.id));
  if (culture.scaffoldingPropModelUrl) jobs.push(loadScaffoldingProp(culture.id));
  if (jobs.length) await Promise.allSettled(jobs);
}

/**
 * Lifts the blur loading screen once startup DLC carts and the town's buildings, trees, plants,
 * street furniture, vehicles, and boats have arrived (or after MODEL_WAIT_MS),
 * so the opening zoom never shows Modern fallbacks or stand-in boxes.
 * Does nothing if another town was opened meanwhile.
 */
function revealWhenModelsReady(cityId: string): void {
  const pendingDlc = Boolean(cityState?.cultureId && cityState.cultureId !== DEFAULT_CULTURE_ID);
  cityLoading.hold(pendingDlc ? 'Loading DLC & town assets…' : 'Loading the town…');
  const timeout = new Promise<void>(resolve => setTimeout(resolve, MODEL_WAIT_MS));
  void Promise.race([townModelsSettled(cityId), timeout]).then(() => {
    if (cityState?.id !== cityId || !cityLoading.isVisible()) return;
    const frame = pendingFrame;
    pendingFrame = null;
    frame?.();
    cityLoading.hide();
    if (cityState?.ownerId === playerId && !isReadOnlyCity) {
      const isWarCampaign = isWarfareEnabled(cityState) && Boolean(cityState.historyProgress?.scenarioId);
      if (isWarCampaign) {
        void deployWarStarterBase(cityState).then(() => {
          if (!FirstCityGuide.hasCompletedWarGuide()) firstCityGuide.startWarfareCampaign();
        });
      } else if (!FirstCityGuide.hasCompleted()) {
        firstCityGuide.start();
      }
    }
  });
}

const nextFrame = () => new Promise<number>(resolve => requestAnimationFrame(resolve));

/**
 * Resolves once startup DLC carts have mounted and the town's buildings, trees, plants,
 * street furniture, and DLC vehicle/boat/aqueduct assets are ready.
 * The town is built on the frames after it arrives, and each build may ask for more, so this waits
 * until a pass finds nothing left to fetch.
 */
async function townModelsSettled(cityId: string): Promise<void> {
  await cartsReady;
  if (cityState?.id !== cityId) return;
  const townCulture = resolveTownCulture(cityState.cultureId);
  if (getActiveCulture().id !== townCulture.id) {
    optionsPanel.syncCulture(cityState.cultureId ?? DEFAULT_CULTURE_ID);
    setActiveCulture(townCulture.id);
  }
  const dlcExtras = preloadActiveDlcAssets(cityState.cultureId);
  for (;;) {
    await nextFrame();
    await nextFrame();
    const asked = performance.now();
    await Promise.all([cityRenderer.whenModelsReady(), regionView.whenTreesReady()]);
    // Nothing was loading: the wait ended at once.
    if (performance.now() - asked < 5) break;
  }
  await dlcExtras;
}

function abortCityLoad(message: string): void {
  if (!cityLoading.isVisible()) return;
  cityLoading.hide();
  footerIndicator.toast(message, 4000);
  showWorldMap();
}

// --- Notification Cooldowns ---
// Prevents the same notification type from firing more than once per cooldown period
const notificationCooldowns = new Map<string, number>();
function canNotify(key: string, cooldownMs: number): boolean {
  const now = Date.now();
  const last = notificationCooldowns.get(key) ?? 0;
  if (now - last < cooldownMs) return false;
  notificationCooldowns.set(key, now);
  return true;
}

// Creating the AudioContext blocks the main thread for 0.2-0.5 s on macOS.
// Do it during boot (lobby or loading screen) rather than inside the
// player's first click, where it froze the game. beginCityLoad also calls it.
const prepareAudio = () => soundManager.prepare();
if ('requestIdleCallback' in window) requestIdleCallback(prepareAudio, { timeout: 500 });
else setTimeout(prepareAudio, 0);

// Start sound on first user interaction (browser autoplay policy)
const resumeAudio = () => {
  soundManager.resume();
  window.removeEventListener('pointerdown', resumeAudio);
  window.removeEventListener('click', resumeAudio);
  window.removeEventListener('keydown', resumeAudio);
};
window.addEventListener('pointerdown', resumeAudio);
window.addEventListener('click', resumeAudio);
window.addEventListener('keydown', resumeAudio);

// --- UI ---
const cityHud = document.createElement('div');
cityHud.className = 'city-hud';
uiRoot.appendChild(cityHud);
const resourceBar = new ResourceBar(cityHud);
const footerIndicator = new FooterIndicator(uiRoot, cityHud);
const newsTicker = new NewsTicker(cityHud);
const compassIndicator = new CompassIndicator(cityHud);
// Mounted on #ui-root (not .city-hud) so the weather pill and its open dropdown
// share a stacking context with the build dock: .city-hud is z-index 28 while
// .build-dock is 30, which otherwise paints the build rail over the dropdown.
const weatherControl = new WeatherControl(uiRoot, (kind) => weatherSystem.setWeather(kind));
weatherSystem.onChange = (kind, auto) => weatherControl.sync(kind, auto);
weatherSystem.onThunder = (strength) => soundManager.triggerThunder(strength);
const weatherCtx: WeatherUpdateContext = {
  camera: sceneManager.camera,
  focusTarget: cameraController.getTarget(),
  closeness: 0,
  night: 0,
  golden: 0,
  season: 'spring',
  indoors: false,
};
const skyBirdsCtx: SkyBirdsUpdateContext = {
  camera: sceneManager.camera,
  focusTarget: cameraController.getTarget(),
  closeness: 0,
  night: 0,
  golden: 0,
  indoors: false,
  rainIntensity: 0,
  dustIntensity: 0,
  sunDir: new THREE.Vector3(0, 1, 0),
  paused: false,
};
const zoomControl = new ZoomControl(cityHud, cameraController);
const townNameDialog = new TownNameDialog(cityHud);
const territoryControls = new TerritoryControls(cityHud, townNameDialog, {
  onExpand: (direction, name) => expandTerritory(direction, name),
  onTravel: town => travelToCity(town.cityId, town.name),
});
const townLabels = new TownLabels(cityHud, {
  onTravel: town => travelToCity(town.cityId, town.name),
  onHome: () => { if (cityState) cameraController.frameCity(cityState); },
  groundHeight: (dx, dz) => dx || dz
    ? regionView.groundHeight(dx, dz)
    : groundAt(DEFAULT_GRID_SIZE / 2, DEFAULT_GRID_SIZE / 2),
  onWheel: event => { canvas.dispatchEvent(new WheelEvent(event.type, event)); },
});

// --- Message System ---
const messageManager = new MessageManager(cityHud, {
  onMessageRead: (messageId) => {
    console.log(`Message read: ${messageId}`);
  },
  onMessageClick: (message) => {
    const pos = message.data?.position as { x: number; z: number } | undefined;
    if (pos && !exploreMode.isActive()) {
      cameraController.lookAt((pos.x + 0.5) * CELL_SIZE, (pos.z + 0.5) * CELL_SIZE);
    }
  },
  onToggleToasts: (enabled) => {
    optionsPanel.setShowToasts(enabled);
  },
});
const toolbar = new Toolbar(
  uiRoot,
  resourceBar.demand,
  resourceBar.demandPie,
  (type: BuildingType, density?: ZoneDensity, farmUse?: FarmUse) => {
    if (isReadOnlyCity) {
      footerIndicator.toast('Read-only view — owner is offline', 2500);
      return;
    }
    if (buildMode.getSelectedType() === type && !density && !farmUse) {
      setToolMode('pointer');
      return;
    }

    const targetLayer = getBuildingUtilityLayer(type);
    if (targetLayer !== 'surface') {
      setActiveLayer(targetLayer);
    } else if (utilityLayerEditor.getLayer() === 'transport' && !isTransportType(type)) {
      // It would be hidden as soon as it was built.
      setActiveLayer('surface');
    }
    setToolMode('build');
    buildMode.select(type, farmUse);
    buildMode.setDensity(density ?? null);
    toolbar.setActive(type, farmUse);
    firstCityGuide.selected(type);
    utilityLayerEditor.setActiveTool('build', type);
    cityRenderer.highlightZones(isZone(type));
  },
  () => {
    if (cityRenderer.getActiveLayer() !== 'surface') {
      const selected = buildMode.getSelectedType();
      if ((selected && getBuildingUtilityLayer(selected) !== 'surface') || buildMode.getToolMode() === 'bulldoze') {
        setToolMode('pointer');
      }
      setActiveLayer('surface');
    }
  },
  () => setToolMode('pointer'),
  () => toggleAutoStuntMode(),
);
const buildTools = new BuildTools(toolbar.controls, setToolMode, (size) => buildMode.setBrushSize(size));
const mapInput = new MapInput(canvas, cameraController, buildMode, () => toolbar.dismissPicker());
const terrainRaycaster = new GridRaycaster(canvas);
const terrainBrushMarker = new TerrainBrushMarker(sceneManager.scene);
const terrainEditor = new TerrainEditorController(terrainRaycaster, terrainBrushMarker, {
  getCityState: () => cityState,
  getCamera: () => sceneManager.camera,
  getNaturalHeightField: () => getNaturalHeightField(),
  getNativeTrees: () => regionView.getHomeNativeTrees(),
  onPreviewField: (field, edits) => {
    previewTerrainField(field);
    GridRaycaster.setGround(field);
    drapeGridOverlay(gridHelper, field);
    if (cityState) {
      const flooding = computeWaterFlooding({
        grid: cityState.grid,
        field,
        siteId: cityState.siteId,
        tile: cityState.tile,
        previousEdits: cityState.terrainEdits,
      });
      syncWaterFlooding(flooding, field, false);
    }
    regionView.setHomeTerrainEdits(edits, field);
  },
  onCommitEdits: (edits) => {
    if (!cityState) return;
    const prevEdits = cityState.terrainEdits;
    const synced = syncCityTerrainWater(cityState, edits, {
      previousEdits: prevEdits,
      baseField: getNaturalHeightField(),
      terrainScale: terrainScale(),
    });
    cityState = { ...cityState, terrainEdits: synced.edits };
    setTerrainEdits(synced.edits);
    const live = cityRenderer.getGradedGround() ?? getGround();
    syncWaterFlooding(synced.flooding, live, false);
    if (synced.applied.changed) {
      buildMode.setCityState(cityState);
      cityRenderer.syncState(cityState);
      utilityLayerEditor.update(cityState);
    }
    regionView.setHomeTerrainEdits(synced.edits, live);
    if (!isReadOnlyCity && gameClient) {
      void gameClient.setTerrainEdits(synced.edits, playerId, terrainScale());
    }
  },
  onStateChange: () => terrainEditorBar.sync(),
});
const terrainEditorBar = new TerrainEditorBar(uiRoot, terrainEditor, () => setToolMode('pointer'));
const zoneLayoutBar = new ZoneLayoutBar(uiRoot, (mode, width, depth) => buildMode.setZoneLayout(mode, width, depth));
const roadElevationBar = new RoadElevationBar(uiRoot, (level) => buildMode.setRoadElevation(level), (mode) => buildMode.setTransportDrawMode(mode), (enabled) => buildMode.setFreeformEditMode(enabled));
mapInput.terrainEditor = terrainEditor;
const touchConfirmBar = new TouchConfirmBar(uiRoot, {
  onConfirm: () => buildMode.confirmTouch(),
  onCancel: () => buildMode.cancelTouch(),
  onRotate: () => buildMode.rotateSelection(),
});
buildMode.onTouchPendingChange = (pending) => {
  if (pending) touchConfirmBar.show(pending.rotatable);
  else touchConfirmBar.hide();
};
const isTouchScreen = window.matchMedia('(pointer: coarse)').matches;
/** How to end a trip, for the toast that starts one. */
const stopHint = (): string => window.matchMedia('(pointer: coarse)').matches ? ' · ✕ to stop' : ' · Esc to stop';

const utilityLayerEditor = new UtilityLayerEditor(cityHud, {
  onSelectLayer: (layer) => {
    if (layer !== 'surface' && warfarePanel.isOpen()) {
      warfarePanel.setOpen(false);
    }
    setActiveLayer(layer);
    const selected = buildMode.getSelectedType();
    if (selected && getBuildingUtilityLayer(selected) !== placementLayer(layer)) {
      setToolMode('pointer');
    }
  },
  onToggleWarfare: () => {
    const nextOpen = !warfarePanel.isOpen();
    if (nextOpen) {
      setActiveLayer('surface');
      setToolMode('pointer');
    }
    warfarePanel.setOpen(nextOpen);
  },
  onServiceFilter: (filter) => {
    cityRenderer.setServiceView(true, filter);
  },
  onSelectBuilding: (type, layer) => {
    if (isReadOnlyCity) {
      footerIndicator.toast('Read-only view — owner is offline', 2500);
      return;
    }
    if (buildMode.getSelectedType() === type && buildMode.getToolMode() === 'build') {
      setToolMode('pointer');
      return;
    }
    setActiveLayer(layer);
    setToolMode('build');
    buildMode.select(type);
    buildMode.setDensity(null);
    toolbar.setActive(type);
    utilityLayerEditor.setActiveTool('build', type);
  },
  onSelectBulldoze: (layer) => {
    if (isReadOnlyCity) {
      footerIndicator.toast('Read-only view — owner is offline', 2500);
      return;
    }
    setActiveLayer(layer);
    setToolMode(buildMode.getToolMode() === 'bulldoze' ? 'pointer' : 'bulldoze');
  },
  onFocusBuilding: (building, center) => {
    if (!exploreMode.isActive()) {
      cameraController.lookAt(center.x * CELL_SIZE, center.z * CELL_SIZE);
    }
    if (!cityState) return;
    cityRenderer.setSelectedBuilding(building);
    buildingCard.show(building, cityState, cityRenderer.getUtilityReport());
  },
});

let moveAutoSwitchedLayer = false;

/**
 * Switch the map layer. The Services layer is a view on top of the surface:
 * placement stays on the surface (service buildings are surface buildings),
 * but every service building's radius of effect is drawn. The Transport layer
 * is one too, with everything but the transport networks hidden.
 */
function setActiveLayer(layer: MapLayer): void {
  if (layer !== 'surface') {
    toolbar.close();
  }
  const utilityLayer = placementLayer(layer);
  const transport = layer === 'transport';
  if (transport) {
    // Nothing hidden may stay selected, in hand, or in the way of the bulldozer.
    const selectedType = buildMode.getSelectedType();
    const moving = buildMode.getMovingBuilding();
    if (buildMode.getToolMode() === 'bulldoze' || (selectedType && !isTransportType(selectedType))
      || (moving && !isTransportType(moving.type))) setToolMode('pointer');
    const shownId = buildingCard.isVisible() ? buildingCard.getBuildingId() : null;
    const shown = shownId ? cityState?.buildings.find(b => b.id === shownId) : undefined;
    if (shown && !isTransportType(shown.type)) {
      buildingCard.hide();
      cityRenderer.setSelectedBuilding(null);
    }
  }
  buildMode.pickable = transport ? isTransportType : null;
  buildMode.setActiveLayer(utilityLayer);
  buildTools.setActiveMode(buildMode.getToolMode(), utilityLayer === 'surface');
  const report = cityRenderer.setActiveLayer(utilityLayer);
  cityRenderer.setServiceView(layer === 'services', utilityLayerEditor.getServiceFilter());
  cityRenderer.setTransportView(transport);
  regionView.setTransportView(transport);
  // Only the roads and railways: the cars and boats go out of sight, and the boats hold still (see gameLoop).
  carManager.setHidden(transport);
  boatManager.setHidden(transport);
  regionView.setHomeWooded(layer === 'surface');
  utilityLayerEditor.setLayer(layer);
  utilityLayerEditor.update(cityState, report);
  utilityExportIndicator.setLayer(layer);
  if (cityState && buildingCard.isVisible()) buildingCard.refresh(cityState, report);
  setGridEditing(gridHelper, utilityLayer !== 'surface' || buildMode.getToolMode() !== 'pointer' || buildMode.isMoving());
}

function finishMoveMode(restoreSelection?: PlacedBuilding | null): void {
  const wasMoving = buildMode.isMoving();
  buildMode.cancelMove(false);
  if (moveAutoSwitchedLayer) {
    moveAutoSwitchedLayer = false;
    setActiveLayer('surface');
  }
  setGridEditing(gridHelper, buildMode.getToolMode() !== 'pointer' || cityRenderer.getActiveLayer() !== 'surface');
  footerIndicator.hide();
  if (restoreSelection && cityState) {
    const current = cityState.buildings.find(b => b.id === restoreSelection.id);
    if (current) {
      cityRenderer.setSelectedBuilding(current);
      buildingCard.show(current, cityState, cityRenderer.getUtilityReport());
      return;
    }
  }
  if (wasMoving) {
    cityRenderer.setSelectedBuilding(null);
  }
}

function beginMoveBuilding(building: PlacedBuilding): void {
  if (isReadOnlyCity || !cityState || isRoad(building.type)) return;
  setToolMode('pointer');
  const targetLayer = getBuildingUtilityLayer(building.type);
  if (targetLayer !== 'surface' && cityRenderer.getActiveLayer() === 'surface') {
    moveAutoSwitchedLayer = true;
    setActiveLayer(targetLayer);
  } else {
    moveAutoSwitchedLayer = false;
  }
  buildingCard.hide();
  cityRenderer.setSelectedBuilding(building);
  setGridEditing(gridHelper, true);
  buildMode.startMove(building);
}

let activeToolMode: ToolMode = 'pointer';
let commandModeRef: CommandMode | null = null;
let warfarePanelRef: WarfarePanel | null = null;

function setToolMode(mode: ToolMode): void {
  if (mode === 'terrain' && isReadOnlyCity) {
    footerIndicator.toast('Read-only view — owner is offline', 2500);
    return;
  }
  activeToolMode = mode;
  if (buildMode.isMoving()) {
    finishMoveMode(null);
  }
  if (mode !== 'pointer') {
    commandModeRef?.setActive(false);
    setExplorePicking(null);
    buildingCard.hide();
    cityRenderer.setSelectedBuilding(null);
  } else if (warfarePanelRef?.isOpen() && !exploreMode.isActive()) {
    commandModeRef?.setActive(true);
  }
  // Never bulldoze buildings that are hidden, and edit terrain on the surface layer.
  if ((mode === 'bulldoze' || mode === 'terrain') && utilityLayerEditor.getLayer() !== 'surface') {
    if (mode === 'terrain' || utilityLayerEditor.getLayer() === 'transport') setActiveLayer('surface');
  }
  mapInput.cancel();
  terrainEditor.setActive(mode === 'terrain');
  buildMode.setToolMode(mode === 'terrain' ? 'pointer' : mode);
  // Zone colours show only with the zone tool, which turns them on once it is picked.
  cityRenderer.highlightZones(false);
  buildTools.setActiveMode(mode, cityRenderer.getActiveLayer() === 'surface');
  // Keep tile grid overlay off in terrain mode so continuous sub-tile sculpting feels unrestricted.
  setGridEditing(gridHelper, (mode !== 'pointer' && mode !== 'terrain') || cityRenderer.getActiveLayer() !== 'surface');
  if (mode !== 'build') {
    toolbar.setActive(null);
    toolbar.setAutoStuntSelecting(false);
    toolbar.close();
  }
  utilityLayerEditor.setActiveTool(mode, buildMode.getSelectedType());
}

let isNight = false;
/** The time of day: the sun, the sky and whether lamps and windows are lit follow it. */
const dayCycle = new DayCycle();
let shownTime = '';

/** Lamps, lit windows and night-only scenery switch over at dusk and dawn. */
function setNightScenery(night: boolean): void {
  isNight = night;
  lighting.setNight(night);
  sceneManager.setDayNight(night);
  boatManager.setNight(night);
  trainManager.setNight(night);
  secondaryToolbar.setNight(night);
}
const financePanel = new FinancePanel(uiRoot, {
  onTaxRateChange: (rate) => gameClient.setTaxRate(rate, playerId),
  onTaxRatesChange: (rates) => gameClient.setTaxRates(rates, playerId),
  onTakeLoan: (amount, termDays) => gameClient.takeLoan(amount, termDays, playerId),
  onRepayLoan: (loanId) => gameClient.repayLoan(loanId, playerId),
});
const maslowPanel = new MaslowPanel(uiRoot);
const hostedPascal = import.meta.env.VITE_PASCAL_URL;
const pascalEditor = new PascalBuildingEditor(
  uiRoot,
  (lotId, design) => cityRenderer.setPascalDesign(lotId, design),
  () => cityRenderer.clearPascalDesigns(),
  async () => {
    if (__DESKTOP_BUILD__) {
      const bridge = await desktopReady;
      if (!bridge) throw new Error('CityZen desktop services are unavailable');
      return bridge.openPascal();
    }
    return hostedPascal ? browserPascalConnection(hostedPascal) : localPascalConnection(import.meta.env.BASE_URL);
  },
  (what, run) => agentPanel.useModel(what, run),
);
const buildingCard = new BuildingCard(uiRoot, {
  getDesignName: building => cityRenderer.getPascalBuilding(building)?.name,
  canEditDesign: building => !!cityRenderer.getPascalBuilding(building),
  onEditDesign: building => {
    if (!cityState || isReadOnlyCity) return;
    const target = cityRenderer.getPascalBuilding(building);
    if (!target) return;
    exploreMode.stop();
    pascalEditor.show(cityState.id, target);
  },
  getBuildingFootprint: (building) => cityRenderer.getBuildingFootprint(building),
  getDepotStatus: (buildingId) => carManager.getDepotFleetStatus(buildingId, cityRenderer.getOperatingCity()),
  getLineRidership: (lineId) => cityRenderer.lineRidership(lineId),
  getProtest: () => cityRenderer.protest(),
  onStartProtest: (buildingId) => cityRenderer.startProtest(buildingId),
  getWorship: () => cityRenderer.worship(),
  getWorshippersAt: (buildingId) => cityRenderer.worshippersAt(buildingId),
  onStartWorship: (buildingId) => cityRenderer.startWorship(buildingId),
  getMaritimeStatus: (buildingId) => boatManager.getBuildingMaritimeStatus(buildingId, cityState),
  getRailStatus: (buildingId) => trainManager.getStationRailStatus(buildingId, cityState),
  onSetFleetSize: (buildingId, fleetSize) => gameClient.setBuildingFleet(buildingId, fleetSize, playerId),
  onSetPumpLevel: (buildingId, pumpLevel) => gameClient.setBuildingPumpLevel(buildingId, pumpLevel, playerId),
  onUpgradeBuilding: (buildingId) => gameClient.upgradeBuilding(buildingId, playerId),
  onUpgradeBridge: (buildingId) => gameClient.upgradeBridge(buildingId, playerId),
  onStyleBridge: (buildingId, look) => gameClient.styleBridge(buildingId, look, playerId),
  onDispatchVehicle: (buildingId) => carManager.dispatchDepotVehicle(buildingId, cityRenderer.getOperatingCity()),
  onRecallVehicles: (buildingId) => carManager.recallDepotVehicles(buildingId),
  onDispatchVessel: (buildingId) => boatManager.dispatchVesselToBuilding(buildingId, cityState),
  onDispatchTrain: (buildingId) => trainManager.dispatchTrain(buildingId, cityState),
  onFocusPosition: (cellX, cellZ) => {
    if (!exploreMode.isActive()) {
      cameraController.lookAt(cellX * CELL_SIZE, cellZ * CELL_SIZE);
    }
  },
  onOpenUtilityLayer: (layer) => setActiveLayer(layer),
  onFarmUse: (positions, farmUse) => {
    if (!isReadOnlyCity) void gameClient.paintBuildings({ positions, type: BuildingType.ZONE_AGRICULTURE, farmUse }, playerId);
  },
  isUnlimitedMoney: () => optionsPanel.getOptions().unlimitedMoney,
  onMove: (building) => {
    beginMoveBuilding(building);
  },
  onDemolish: (building) => {
    if (isReadOnlyCity) return;
    cityRenderer.setSelectedBuilding(null);
    void gameClient.demolish(building.position, playerId, 'surface', building.parcel ? building.id : undefined);
  },
  onClose: () => {
    cityRenderer.setSelectedBuilding(null);
  },
  onNewBusLine: depotId => openBusLineEditor(depotId),
  onEditBusLine: lineId => {
    const line = cityState?.busLines?.find(l => l.id === lineId);
    if (line) openBusLineEditor(line.startDepotId, line);
  },
  onDeleteBusLine: async lineId => {
    const res = await gameClient.deleteBusLine(lineId, playerId);
    if (res.success) footerIndicator.toast('Bus line deleted', 2000);
    return res;
  },
  onOpenFact: (factId) => {
    historyPanel.focusFact(factId);
    secondaryToolbar.setHistoryOpen(true);
  },
});

const cityAdvisor = new CityAdvisor(uiRoot, action => {
  if (!cityState) return;
  if (action.kind === 'finance') {
    toolbar.close();
    financePanel.update(cityState);
    financePanel.show();
  } else if (action.kind === 'layer') {
    toolbar.close();
    setActiveLayer(action.layer);
  } else if (action.kind === 'build') {
    toolbar.showBuilding(action.building);
  } else {
    toolbar.close();
    maslowPanel.update(cityState.resources.populationSummary ?? null);
    maslowPanel.show();
  }
});

const toggleFinancePanel = () => {
  if (!cityState) return;
  toolbar.close();
  financePanel.update(cityState);
  financePanel.toggle();
};

resourceBar.onOpenFinance = toggleFinancePanel;
resourceBar.onBackToMap = () => { void exitToEarth(); };
resourceBar.onFundsChange = funds => {
  toolbar.setFunds(funds);
  utilityLayerEditor.setFunds(funds);
};
resourceBar.onRenameCity = () => {
  if (!cityState || isReadOnlyCity) return;
  const { id, name: current } = cityState;
  townNameDialog.open({
    title: 'Rename city',
    value: current,
    submitLabel: 'Rename',
    taken: (worldState?.cities ?? []).map(town => town.name),
    onSubmit: async name => {
      if (name === current || isReadOnlyCity || cityState?.id !== id) return;
      const result = await gameClient.renameCity(name, playerId);
      footerIndicator.toast(result.success ? `${current} is now ${name}` : result.error ?? 'Could not rename the city', 3000);
    },
  });
};

resourceBar.onOpenAdvisor = () => {
  if (!cityState) return;
  toolbar.close();
  cityAdvisor.show(cityState);
};

resourceBar.onOpenDemandAdvisor = kind => {
  if (!cityState) return;
  toolbar.close();
  cityAdvisor.show(cityState, kind);
};

let historyUnreadCount = 0;

function focusFirstBuildingOfType(buildingType: string): void {
  if (!cityState || exploreMode.isActive()) return;
  const target = cityState.buildings.find(b => b.type === buildingType);
  if (!target) return;
  const size = getEffectiveSize(target.type, target.orientation, target.farm);
  cameraController.lookAt((target.position.x + size.w / 2) * CELL_SIZE, (target.position.z + size.d / 2) * CELL_SIZE);
}

function applyStoryCue(cue?: StoryEventCue): void {
  if (!cue) return;
  if (cue.focusBuildingType) {
    focusFirstBuildingOfType(cue.focusBuildingType);
  }
  if (cue.spawnEnemyCamp && cityState && isWarfareEnabled(cityState)) {
    const camp = spawnEnemyCamp(cityState, cue.spawnEnemyCamp);
    footerIndicator.toast(`Enemy outpost spotted: ${camp.name}!`, 4200);
    soundManager.triggerNotification();
  }
  if (cue.spawnRaid && cityState && isWarfareEnabled(cityState)) {
    const raid = spawnRaidWave(cityState, cue.spawnRaid);
    footerIndicator.toast(`Raid incoming: ${raid.title} (${raid.totalSpawned} raiders)!`, 4500);
    soundManager.triggerNotification();
  }
  if (cue.animationCue) {
    const labels: Record<NonNullable<StoryEventCue['animationCue']>, string> = {
      celebration: 'The city celebrates this historic milestone!',
      fire_alert: 'Watchmen sound the alarm across the districts!',
      construction_boom: 'Builders and artisans rally to expand the city!',
      parade: 'Citizens gather along the avenues for a civic procession!',
      blackout: 'Lanterns dim across the city under emergency orders.',
    };
    footerIndicator.toast(labels[cue.animationCue], 3400);
  }
}

const armyRenderer = new ArmyRenderer(sceneManager.scene);
armyRenderer.setWorldGroundResolver((x, z) => regionView.groundAtCell(x, z));
const commandMode = new CommandMode({
  getCityState: () => cityState,
  getCamera: () => sceneManager.camera,
  getCanvas: () => sceneManager.renderer.domElement,
  getWorldGround: (x, z) => regionView.groundAtCell(x, z),
  canHandleInput: () =>
    activeToolMode === 'pointer' &&
    !buildMode.isMoving() &&
    !terrainEditor.isActive() &&
    !exploreMode.isActive(),
  onSelectionChange: (ids) => {
    armyRenderer.setSelectedUnits(ids);
  },
  onOrderIssued: (summary) => footerIndicator.toast(summary, 2200),
  onOrderPing: (x, z, kind) => armyRenderer.spawnOrderPing(x, z, kind),
});
commandModeRef = commandMode;
async function deployWarStarterBase(city: CityState): Promise<boolean> {
  if (isReadOnlyCity || !isWarfareEnabled(city)) return false;
  if (city.buildings.some(b => b.type === BuildingType.MIL_BARRACKS)) return false;
  const placements = planWarStarterBase(city);
  if (!placements.length) return false;
  for (const p of placements) {
    await gameClient.placeBuilding(p.position, p.type, playerId, p.density);
  }
  const latest = cityState ?? city;
  spawnStarterGarrison(latest);
  focusFirstBuildingOfType(BuildingType.MIL_BARRACKS);
  footerIndicator.toast('Fortified starter base deployed with starting Militia & Supply Cart!', 3600);
  return true;
}

const warfarePanel = new WarfarePanel({
  dockParent: utilityLayerEditor.getDockElement(),
  getCityState: () => cityState,
  getCommandMode: () => commandMode,
  isExploreMode: () => exploreMode.isActive(),
  getExplorePosition: () => exploreMode.getPosition(),
  onOpenChange: (open) => {
    utilityLayerEditor.setWarfareActive(open);
    if (open) {
      if (activeToolMode === 'pointer' && !buildMode.isMoving() && !exploreMode.isActive()) {
        commandMode.setActive(true);
      }
      firstCityGuide.warfarePanelOpened();
    } else {
      commandMode.setActive(false);
    }
  },
  onUnitTrained: () => firstCityGuide.warfareUnitTrained(),
  onRtsToggled: (active) => { if (active) firstCityGuide.warfareRtsToggled(); },
  onEnsurePointerTool: () => {
    if (activeToolMode !== 'pointer' || buildMode.isMoving()) {
      setToolMode('pointer');
    }
  },
  onDeployStarterBase: () => {
    if (cityState) void deployWarStarterBase(cityState);
  },
  onFocusPoint: (x, z) => {
    cameraController.lookAt(x * CELL_SIZE, z * CELL_SIZE);
  },
  onClaimRivalCity: () => {
    if (!cityState?.warfare?.rivalCity) return;
    const rival = cityState.warfare.rivalCity;
    if (rival.status !== 'conquered' || rival.claimed) return;
    rival.claimed = true;
    const home = tileOf(cityState);
    const targetTile: TilePosition = { tx: home.tx + rival.tileDx, tz: home.tz + rival.tileDz };
    expandToTile(targetTile, rival.name);
    footerIndicator.toast(`🏰 Claimed ${rival.name} — the conquered tile is now yours!`, 4000);
  },
  onSelectBuildTool: (type) => {
    if (isReadOnlyCity) {
      footerIndicator.toast('Read-only view — owner is offline', 2500);
      return;
    }
    commandMode.setActive(false);
    setActiveLayer('surface');
    setToolMode('build');
    const farmUse = type === BuildingType.ZONE_AGRICULTURE ? 'crops' : undefined;
    buildMode.select(type, farmUse);
    buildMode.setDensity(null);
    toolbar.showBuilding(type);
    toolbar.setActive(type, farmUse);
    utilityLayerEditor.setActiveTool('build', type);
    cityRenderer.highlightZones(isZone(type));
  },
  onToast: (msg) => footerIndicator.toast(msg, 2600),
});
warfarePanelRef = warfarePanel;

const historyPanel = new HistoryPanel(uiRoot, {
  onFocusBuildingType: (buildingType) => focusFirstBuildingOfType(buildingType),
  onStartScenario: (scenario) => {
    if (!cityState || isReadOnlyCity) return;
    const culture = getCulture(cityState.cultureId);
    if (!culture) return;
    const nextProgress = createInitialHistoryProgress(culture, scenario.id);
    // Preserve already unlocked facts when activating a scenario on an existing city.
    for (const fid of cityState.historyProgress?.unlockedFactIds ?? []) {
      if (!nextProgress.unlockedFactIds.includes(fid)) nextProgress.unlockedFactIds.push(fid);
    }
    cityState.historyProgress = nextProgress;
    if (scenario.startYear !== undefined) cityState.startYear = scenario.startYear;
    gameClient.updateHistoryProgress?.(cityState.id, nextProgress, 0);
    if (isWarfareEnabled(cityState)) {
      void deployWarStarterBase(cityState).then(() => {
        firstCityGuide.startWarfareCampaign();
      });
    }
    footerIndicator.toast(`Scenario active: ${scenario.title} (${scenario.yearLabel})`, 3400);
    refreshCityHistory(cityState);
  },
  onStoryChoice: (event, choice) => {
    if (!cityState || isReadOnlyCity) return;
    const culture = getCulture(cityState.cultureId);
    const res = applyStoryEventChoice(culture, cityState.historyProgress, event.id, choice.id);
    cityState.historyProgress = res.progress;
    if (res.moneyDelta) {
      cityState.resources.money = Math.round((cityState.resources.money + res.moneyDelta) * 100) / 100;
      resourceBar.update(cityState.resources, cityState);
    }
    gameClient.updateHistoryProgress?.(cityState.id, res.progress, res.moneyDelta);
    applyStoryCue(choice.cue);
    if (choice.outcomeText) {
      footerIndicator.toast(choice.outcomeText, 4200);
    }
    // Advance missions that wait on this decision immediately. The story modal
    // queues any newly triggered events behind the current one.
    if (culture?.missions?.some(m => m.objectives.some(o => o.kind === 'story_choice' && o.eventId === event.id))
        || culture?.storyEvents?.some(e => e.trigger.kind === 'choice_made' && e.trigger.eventId === event.id && e.trigger.choiceId === undefined)) {
      refreshCityHistory(cityState);
    } else {
      historyPanel.update(cityState, culture ?? null);
    }
  },
  onClose: () => secondaryToolbar.setHistoryOpen(false),
});

function refreshCityHistory(city: CityState): void {
  const culture = getCulture(city.cultureId) ?? null;
  const enabled = hasCultureHistory(culture);
  secondaryToolbar.setHistoryVisible(enabled);
  if (!enabled || !culture) {
    historyPanel.reset();
    secondaryToolbar.setHistoryOpen(false);
    secondaryToolbar.setHistoryBadge(0);
    return;
  }

  const step = stepCityHistory(city, culture, city.historyProgress);
  if (step.changed || !city.historyProgress) {
    city.historyProgress = step.progress;
    if (!isReadOnlyCity) {
      if (step.moneyDelta) {
        city.resources.money = Math.round((city.resources.money + step.moneyDelta) * 100) / 100;
        resourceBar.update(city.resources, city);
      }
      gameClient.updateHistoryProgress?.(city.id, step.progress, step.moneyDelta);
    }
  }

  if (step.newlyCompletedMissions.length) {
    for (const mission of step.newlyCompletedMissions) {
      const rewardNote = mission.reward?.money ? ` (+${formatMoney(mission.reward.money)})` : '';
      footerIndicator.toast(`Mission complete: ${mission.title}${rewardNote}`, 4200);
      soundManager.triggerNotification();
    }
    if (!historyPanel.isVisible()) {
      historyUnreadCount += step.newlyCompletedMissions.length;
      secondaryToolbar.setHistoryBadge(historyUnreadCount);
    }
  } else if (step.newlyUnlockedFacts.length && !historyPanel.isVisible()) {
    historyUnreadCount += step.newlyUnlockedFacts.length;
    secondaryToolbar.setHistoryBadge(historyUnreadCount);
  }

  if (step.newlyTriggeredEvents.length) {
    for (const ev of step.newlyTriggeredEvents) applyStoryCue(ev.cue);
    historyPanel.enqueueStoryEvents(step.newlyTriggeredEvents);
  }

  historyPanel.update(city, culture);
}

let unhappyCityId: string | null = null;
function refreshCityAdvisor(city: CityState): void {
  refreshCityHistory(city);
  if (cityAdvisor.isOpen()) cityAdvisor.update(city);
  if (!needsHappinessAdvice(city)) {
    unhappyCityId = null;
    return;
  }
  if (unhappyCityId === city.id) return;
  unhappyCityId = city.id;
  if (!canNotify(`city_advisor_${city.id}`, 120_000)) return;

  const [firstTip] = getHappinessAdvice(city);
  messageManager.addMessage({
    id: `city_advisor_${city.id}_${Date.now()}`,
    type: MessageType.HAPPINESS_LOW,
    category: MessageCategory.HAPPINESS,
    priority: MessagePriority.HIGH,
    title: 'City Advisor',
    content: `Happiness is at ${Math.floor(city.resources.happiness)}%. ${firstTip.title}. Select Happiness for details.`,
    cityId: city.id,
    playerId,
    createdAt: Date.now(),
    isRead: false,
    displayType: DisplayType.NOTIFICATION,
  });
  soundManager.triggerNotification();
}

// --- Explore mode: drive, walk, fly or sail through the city ---
// Explore → pick a mode → click a spot on the map → set off from the nearest suitable place.
const exploreRaycaster = new GridRaycaster(canvas);
let explorePicking: ExploreKind | null = null;

function setExplorePicking(kind: ExploreKind | null): void {
  if (kind) busLineEditor.close();
  // The player is about to choose a spot: fetch what the trip shows first meanwhile.
  if (kind) exploreMode.preload(kind);
  explorePicking = kind;
  mapInput.onTap = kind ? pickExploreStart : null;
  canvas.classList.toggle('drive-picking', !!kind);
  refreshExploreButton();
}

function refreshExploreButton(): void {
  const kind = explorePicking ?? exploreMode.getKind();
  secondaryToolbar?.setExploreActive(kind);
  refreshBackToStreet();
}

// --- Back to street: one click from City view to where the last trip ended ---
const backToStreetBtn = document.createElement('button');
backToStreetBtn.type = 'button';
backToStreetBtn.className = 'back-to-street';
backToStreetBtn.hidden = true;
backToStreetBtn.title = 'Go back to where you left the street';
backToStreetBtn.setAttribute('aria-label', 'Back to street');
backToStreetBtn.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg><span>Back to street</span>';
// Left of the right-hand toolbar, beside Explore: clear of the top bar at every width.
uiRoot.appendChild(backToStreetBtn);

/** Shown in City view once a trip in this city has ended, until the city is left or restarted. */
function refreshBackToStreet(): void {
  backToStreetBtn.hidden = !cityState || exploreMode.isActive() || !exploreMode.hasLastLocation();
}

function returnToLastStreet(): void {
  if (!cityState || exploreMode.isActive() || !exploreMode.hasLastLocation()) return;
  const state = cityRenderer.getOperatingCity() ?? cityState;
  setExplorePicking(null);
  if (!exploreMode.returnToLastLocation(state)) {
    exploreMode.clearLastLocation();
    refreshBackToStreet();
    footerIndicator.toast('Cannot go back there now. Pick a spot with Explore', 3000);
    return;
  }
  toolbar.close();
  setToolMode('pointer');
  secondaryToolbar.setExploreOpen(false);
  // A trip runs into buildings, so they have to be seen.
  if (utilityLayerEditor.getLayer() === 'transport') setActiveLayer('surface');
  mapInput.enabled = false;
  refreshExploreButton();
  footerIndicator.toast(`Back on the street${stopHint()}`);
  saveExploreSession();
}

backToStreetBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  returnToLastStreet();
});

function saveExploreSession(): void {
  if (cityState && !pendingExploreSession) exploreSessionStore.save(exploreMode.getSession(cityState.id));
}

window.addEventListener('pagehide', () => { saveExploreSession(); surfacePilot.save(); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { saveExploreSession(); surfacePilot.save(); }
});

function pickExploreStart(clientX: number, clientY: number): void {
  const kind = explorePicking;
  if (!cityState || !kind) return setExplorePicking(null);
  // Any spot on the ground: the trip may set off in another town of the region.
  const point = exploreRaycaster.getWorldPosition(clientX, clientY, sceneManager.camera);
  if (!point) return;
  const cell = { x: Math.floor(point.x / CELL_SIZE), z: Math.floor(point.z / CELL_SIZE) };
  if (!exploreMode.start(kind, cityRenderer.getOperatingCity() ?? cityState, { x: cell.x + 0.5, z: cell.z + 0.5 })) {
    footerIndicator.toast(EXPLORE_MODES[kind].none);
    return;
  }
  // A trip runs into buildings, so they have to be seen.
  if (utilityLayerEditor.getLayer() === 'transport') setActiveLayer('surface');
  setExplorePicking(null);
  newsTicker.clear();
  mapInput.enabled = false;
  refreshExploreButton();
  footerIndicator.toast(`${EXPLORE_MODES[kind].label}${stopHint()}`);
  saveExploreSession();
}

function dropIntoExploreAt(clientX: number, clientY: number): void {
  if (!cityState || exploreMode.isActive() || explorePicking || terrainEditor.isActive() || commandMode.isActive()) return;
  const point = exploreRaycaster.getWorldPosition(clientX, clientY, sceneManager.camera);
  if (!point) return;
  const state = cityRenderer.getOperatingCity() ?? cityState;
  const cell = { x: Math.floor(point.x / CELL_SIZE), z: Math.floor(point.z / CELL_SIZE) };
  const at = { x: cell.x + 0.5, z: cell.z + 0.5 };
  const preferred = exploreMode.getLastUsedKind() ?? 'walk';
  let used: ExploreKind | null = null;
  if (exploreMode.canStart(preferred, state) && exploreMode.start(preferred, state, at)) {
    used = preferred;
  } else if (preferred !== 'walk' && exploreMode.start('walk', state, at)) {
    used = 'walk';
  }
  if (!used) {
    footerIndicator.toast(EXPLORE_MODES[preferred].none);
    return;
  }
  buildingCard.hide();
  cityRenderer.setSelectedBuilding(null);
  toolbar.close();
  secondaryToolbar.setExploreOpen(false);
  // A trip runs into buildings, so they have to be seen.
  if (utilityLayerEditor.getLayer() === 'transport') setActiveLayer('surface');
  newsTicker.clear();
  mapInput.enabled = false;
  refreshExploreButton();
  footerIndicator.toast(`${EXPLORE_MODES[used].label}${stopHint()}`);
  saveExploreSession();
}
mapInput.onDoubleTap = dropIntoExploreAt;

function toggleExplore(kind: ExploreKind): void {
  secondaryToolbar.setExploreOpen(false);
  const current = exploreMode.getKind();
  if (current) {
    exploreMode.stop(current === kind);
    if (current === kind) return;
  }
  if (explorePicking === kind) {
    setExplorePicking(null);
    return;
  }
  if (!cityState) return;
  if (!exploreMode.canStart(kind, cityRenderer.getOperatingCity() ?? cityState)) {
    footerIndicator.toast(kind === 'drive' ? 'Build a road first, then take it for a drive'
      : kind === 'ride' ? 'No cars or boats about yet. Build roads and zones to bring in traffic'
        : kind === 'train' ? 'No railway yet. Lay track and build a Train Station to ride the train'
          : 'This city has no water to sail on');
    return;
  }
  toolbar.close();
  setToolMode('pointer');
  setExplorePicking(kind);
  footerIndicator.toast(EXPLORE_MODES[kind].pick, 4000);
}

/** Leaves explore mode, or stops waiting for a starting spot. */
/** `chosen` when the player ended the trip, so they arrive in whichever town they stopped in. */
function stopExploring(chosen = false, glide = true): void {
  setExplorePicking(null);
  exploreMode.stop(chosen, glide);
}

function openTownPlanner(): void {
  if (!cityState) return;
  if (isReadOnlyCity || cityState.ownerId !== playerId) {
    footerIndicator.toast('Only the city owner can use the Town Planner', 2500);
    return;
  }
  if (exploreMode.isActive() || explorePicking) stopExploring();
  toolbar.close();
  townPlanner.show(cityState);
  firstCityGuide.plannerOpened();
}

const secondaryToolbar = new SecondaryToolbar(uiRoot, {
  onFinance: toggleFinancePanel,
  onHistory: () => {
    if (!cityState) return;
    toolbar.close();
    const open = historyPanel.toggle();
    secondaryToolbar.setHistoryOpen(open);
    if (open) {
      historyUnreadCount = 0;
      secondaryToolbar.setHistoryBadge(0);
      historyPanel.update(cityState, getCulture(cityState.cultureId) ?? null);
    }
  },
  onPlanTown: openTownPlanner,
  onAutoMaintain: () => {
    if (!cityState) return;
    if (isReadOnlyCity || cityState.ownerId !== playerId) {
      footerIndicator.toast('Only the city owner can use Auto maintain', 2500);
      return;
    }
    if (exploreMode.isActive() || explorePicking) stopExploring();
    toolbar.close();
    setToolMode('pointer');
    maintenancePanel.show(cityState, optionsPanel.getOptions().unlimitedMoney,
      () => cityState ? findWaterSuppliers(cityState, worldState?.cities ?? [], id => gameClient?.getTownState?.(id) ?? null) : []);
  },
  onAiMayor: () => {
    if (exploreMode.isActive() || explorePicking) stopExploring();
    toolbar.close();
    setToolMode('pointer');
    agentPanel.show();
  },
  onTownChat: () => cityChat.toggle(),
  onExploreToggle: () => {
    if (exploreMode.isActive() || explorePicking) {
      stopExploring(true);
      return true;
    }
    return false;
  },
  onExploreSelect: (kind) => toggleExplore(kind),
  onPerspective: () => {
    footerIndicator.toast(`${CAMERA_VIEWS[optionsPanel.nextCameraView()].label} view`);
  },
  onToggleNight: () => dayCycle.skip(),
  onMenu: () => {
    if (!cityState) return;
    toolbar.close();
    gameMenu.show();
  },
});

exploreMode.onExit = (at) => {
  exploreSessionStore.save(null);
  refreshBackToStreet();
  mapInput.look = null;
  mapInput.enabled = true;
  document.body.classList.remove('explore-building');
  refreshExploreButton();
  if (at) arriveAt(at.x, at.z);
};

// --- Building from a trip: park where you are and build in the town around you ---
/** The town a trip was carried into to build there: build view opens once the trip resumes in it. */
let buildOnArrival: string | null = null;
exploreMode.onBuildToggle = () => {
  if (!exploreMode.isBuilding() && editBuildingInside()) return;
  setExploreBuilding(!exploreMode.isBuilding());
};
exploreMode.inputBlocked = () => pascalEditor.isOpen();

/** Inside a designable building of this town: opens its design in Pascal, leaving the walker where they stand. */
function editBuildingInside(): boolean {
  const key = exploreMode.indoorsKey();
  const at = exploreMode.getPosition();
  if (!key || !at || !cityState) return false;
  const size = cityState.grid.length;
  if (Math.floor(at.x / size) || Math.floor(at.z / size)) return false;
  const target = cityRenderer.getPascalBuildingByKey(key);
  if (!target) return false;
  if (isReadOnlyCity || cityState.ownerId !== playerId) {
    footerIndicator.toast(`Only the owner can redesign buildings in ${cityState.name}`, 2500);
    return true;
  }
  exploreMode.releaseInput();
  pascalEditor.show(cityState.id, target);
  return true;
}

/** Parks the trip and hands the map's clicks to the build tools, or sets off again. */
function setExploreBuilding(on: boolean): void {
  if (on === exploreMode.isBuilding()) return;
  if (on) {
    const at = exploreMode.getPosition();
    if (!at || !cityState) return;
    const size = cityState.grid.length;
    const dx = Math.floor(at.x / size), dz = Math.floor(at.z / size);
    if (dx || dz) {
      buildInTownAround(at, dx, dz, size);
      return;
    }
    if (isReadOnlyCity || cityState.ownerId !== playerId) {
      footerIndicator.toast(`Only the owner can build in ${cityState.name}`, 2500);
      return;
    }
  }
  mapInput.cancel();
  exploreMode.setBuilding(on);
  mapInput.look = on ? exploreMode : null;
  mapInput.enabled = on;
  document.body.classList.toggle('explore-building', on);
  if (on) {
    footerIndicator.toast(`Building in ${cityState!.name} · ${isTouchScreen ? '▶' : 'B'} to drive on`, 2500);
    return;
  }
  // Back on the road: put the tools down so nothing is built by a stray click later.
  if (buildMode.isMoving()) finishMoveMode();
  setToolMode('pointer');
  toolbar.close();
  buildingCard.hide();
  cityRenderer.setSelectedBuilding(null);
  // A trip runs into buildings, so they have to be seen.
  if (cityRenderer.getActiveLayer() !== 'surface') setActiveLayer('surface');
}

/**
 * The trip is in another town of the region: open that town with the trip carried
 * into it, at the same spot in its own cells, and build there once it resumes.
 */
function buildInTownAround(at: { x: number; z: number }, dx: number, dz: number, size: number): void {
  const town = regionView.townAt(at.x * CELL_SIZE, at.z * CELL_SIZE);
  if (!town) {
    footerIndicator.toast('Open country: drive into one of your towns to build', 2500);
    return;
  }
  if (town.ownerId !== playerId) {
    footerIndicator.toast(`Only the owner can build in ${town.name}`, 2500);
    return;
  }
  if (carryTripInto(town, dx, dz, size)) buildOnArrival = town.cityId;
}

/** Trips that can be carried into another town: the ones that bring their own way of getting about. */
const CARRIED_TRIPS: ReadonlySet<ExploreKind> = new Set(['drive', 'walk', 'fly', 'plane', 'boat', 'swim', 'horse']);

/** Driving, walking, flying or sailing into another town of the region makes it the town on screen. */
function carryTripAcrossBorder(cityId: string): void {
  const at = exploreMode.getPosition();
  const kind = exploreMode.getKind();
  if (!at || !kind || !cityState || cityId === cityState.id || !CARRIED_TRIPS.has(kind)) return;
  if (exploreMode.isBuilding() || pascalEditor.isOpen()) return;
  const size = cityState.grid.length;
  const dx = Math.floor(at.x / size), dz = Math.floor(at.z / size);
  if (!dx && !dz) return;
  const town = regionView.townAt(at.x * CELL_SIZE, at.z * CELL_SIZE);
  if (town?.cityId !== cityId || crossing) return;
  // The trip goes on while the town is opened behind it: no loading screen, no new start.
  crossing = { cityId, dx: dx * size, dz: dz * size };
  (async () => {
    await gameClient.leave(playerId);
    await gameClient.joinCity(cityId, currentPlayerName, playerId);
  })().catch(() => {
    if (crossing?.cityId !== cityId) return;
    crossing = null;
    // The quiet way failed: take the trip over the long way, through the loading screen.
    if (exploreMode.isActive()) carryTripInto(town, dx, dz, size);
    else travelToCity(town.cityId, town.name);
  });
}

/** A trip crossing into another town, which is opening behind it: its origin, in the last town's cells. */
let crossing: { cityId: string; dx: number; dz: number } | null = null;

/**
 * Opens a town of the region with the trip carried into it, at the same spot in
 * its own cells: travelling ends the trip, and it resumes once the town opens.
 */
function carryTripInto(town: { cityId: string; name: string }, dx: number, dz: number, size: number): boolean {
  const session = exploreMode.getSession(town.cityId);
  if (!session) return false;
  session.x -= dx * size;
  session.z -= dz * size;
  travelToCity(town.cityId, town.name);
  pendingExploreSession = session;
  restoreExploreOnArrival = true;
  carriedTrip = true;
  exploreRestoreElapsed = 0;
  exploreSessionStore.save(session);
  return true;
}

/** The trip waiting to resume was carried over from another town, so it goes on without a glide. */
let carriedTrip = false;

/** Where to look once a town opens, in its own cells: the spot a trip ended in it. */
let arrivalLook: { cityId: string; x: number; z: number } | null = null;
/** The town opening now is the one the last trip ended in, so its remembered street spot moves with it. */
let endedTripTown = false;

/** A trip that ends in another of the player's towns opens that town, looking at the spot. */
function arriveAt(x: number, z: number): void {
  const size = cityState?.grid.length;
  if (!size) return;
  const dx = Math.floor(x / size), dz = Math.floor(z / size);
  if (!dx && !dz) return;
  const town = regionView.townAt(x * CELL_SIZE, z * CELL_SIZE);
  if (!town) return;
  arrivalLook = { cityId: town.cityId, x: x - dx * size, z: z - dz * size };
  travelToCity(town.cityId, town.name);
}
exploreMode.onChange = () => {
  refreshExploreButton();
  saveExploreSession();
};

const readOnlyPill = document.createElement('span');
readOnlyPill.className = 'hud-readonly-pill';
readOnlyPill.textContent = 'Read-Only';
readOnlyPill.title = 'Read-only view — city owner is offline';
readOnlyPill.hidden = true;
resourceBar.actions.appendChild(readOnlyPill);

// --- Supply contracts at connection points ---
// Tapping a beacon where a line, pipe or road crosses the map edge toward a
// neighbouring town opens the contracts for that service and town.
// --- Bus lines: drawn from a Bus Depot's card, stop by stop on the map ---
const busLineOverlay = new BusLineOverlay(sceneManager.scene);
const busLineRaycaster = new GridRaycaster(canvas);
let busLineDraft: BusLine | null = null;
let busLineDepotId: string | null = null;
/** What the overlay shows now, so it is only rebuilt when that changes. */
let busOverlayKey = '';

const busLineEditor = new BusLineEditor(uiRoot, {
  onDraftChange: draft => {
    busLineDraft = draft ? { ...draft, stops: [...draft.stops] } : null;
  },
  onSave: async draft => {
    if (isReadOnlyCity) return { success: false, error: 'This city is read-only' };
    const res = await gameClient.saveBusLine(draft, playerId);
    if (res.success) footerIndicator.toast(draft.id ? 'Bus line updated' : 'Bus line opened', 2200);
    return res;
  },
  onClose: () => {
    mapInput.onTap = null;
    canvas.classList.remove('bus-line-picking');
    busLineDraft = null;
    // Back to the depot's card, where the line now shows.
    const depot = busLineDepotId && cityState?.buildings.find(b => b.id === busLineDepotId);
    busLineDepotId = null;
    if (depot && cityState) {
      cityRenderer.setSelectedBuilding(depot);
      buildingCard.show(depot, cityState, cityRenderer.getUtilityReport());
    }
  },
});

function openBusLineEditor(depotId: string, line?: BusLine): void {
  if (!cityState || isReadOnlyCity) return;
  setExplorePicking(null);
  setToolMode('pointer');
  buildingCard.hide();
  cityRenderer.setSelectedBuilding(null);
  busLineDepotId = depotId;
  mapInput.onTap = pickBusStop;
  canvas.classList.add('bus-line-picking');
  busLineEditor.open(cityState, depotId, line);
}

function pickBusStop(clientX: number, clientY: number): void {
  if (!cityState || !busLineEditor.isOpen()) return;
  const point = busLineRaycaster.getWorldPosition(clientX, clientY, sceneManager.camera);
  if (!point) return;
  const x = Math.floor(point.x / CELL_SIZE), z = Math.floor(point.z / CELL_SIZE);
  const id = cityState.grid[x]?.[z]?.buildingId;
  busLineEditor.tapCell(x, z, id ? cityState.buildings.find(b => b.id === id) : undefined);
}

/** Lines show while one is drawn (all of them, the draft on top), for a selected Bus Depot, and on the Transport layer (all). */
function syncBusLineOverlay(): void {
  const lines = cityState?.busLines ?? [];
  const cardId = buildingCard.isVisible() ? buildingCard.getBuildingId() : null;
  const depot = cardId ? cityState?.buildings.find(b => b.id === cardId && b.type === BuildingType.TRANS_BUS_DEPOT) : undefined;
  const editing = busLineEditor.isOpen();
  const all = !depot && utilityLayerEditor.getLayer() === 'transport';
  const mode = editing ? 'edit' : depot ? `depot:${depot.id}` : all ? 'all' : '';
  // Cheap to build each frame: a handful of short lines.
  const key = mode && `${mode}|${cityState?.id}|${cityState?.buildings.length}|${JSON.stringify(lines)}|${JSON.stringify(busLineDraft)}`;
  if (key === busOverlayKey) return;
  busOverlayKey = key;
  if (!cityState || !mode) return busLineOverlay.clear();
  const shown = editing || all ? lines : lines.filter(l => l.startDepotId === depot!.id || l.endDepotId === depot!.id);
  const focus = new Set(editing ? [] : shown.map(l => l.id));
  busLineOverlay.show(cityState, shown, focus, editing ? busLineDraft : null);
}

const contractPanel = new ContractPanel(uiRoot, {
  onSign: (terms) => {
    if (isReadOnlyCity) return Promise.resolve({ success: false, error: 'Read-only view: contracts can\'t be changed' });
    return gameClient.signUtilityContract(terms, playerId);
  },
  onCancel: (contractId) => {
    if (isReadOnlyCity) return Promise.resolve({ success: false, error: 'Read-only view: contracts can\'t be changed' });
    return gameClient.cancelUtilityContract(contractId, playerId);
  },
});

/** Redraw the connection point beacons and unconnected road markings, and update an open contracts panel. */
function refreshConnectionPoints(state: CityState): void {
  unconnectedRoadOverlay.update(state);
  state = cityRenderer.getOperatingCity() ?? state;
  edgeRoadIndicator.update(state.buildings, worldState, state.id);
  utilityExportIndicator.update(state, worldState);
  contractPanel.refresh(state, worldState, cityRenderer.getUtilityReport());
}

const pickNdc = new THREE.Vector2();
buildMode.onPointerPick = (clientX, clientY) => {
  if (!cityState) return false;
  const rect = canvas.getBoundingClientRect();
  pickNdc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
  const hit = utilityExportIndicator.pick(pickNdc, sceneManager.camera);
  if (!hit) return false;
  openContracts(hit);
  return true;
};

function openContracts(point: ConnectionPointHit): void {
  if (!cityState) return;
  buildingCard.hide();
  cityRenderer.setSelectedBuilding(null);
  contractPanel.show(point, cityState, worldState, cityRenderer.getUtilityReport());
}

const connectionMarkers = new ConnectionMarkers(cityHud, ({ kind, direction }) => openContracts({ kind, direction }));
utilityExportIndicator.onMarkers = markers => connectionMarkers.setMarkers(markers);

function setReadOnlyCity(readOnly: boolean, reason?: string): void {
  const wasReadOnly = isReadOnlyCity;
  isReadOnlyCity = readOnly;
  document.body.classList.toggle('read-only-city', readOnly);
  readOnlyPill.hidden = !readOnly;
  buildingCard.setReadOnly(readOnly);
  contractPanel.setReadOnly(readOnly);
  if (readOnly) {
    setToolMode('pointer');
    toolbar.close();
    financePanel.hide();
    townPlanner.hide();
    maintenancePanel.hide();
    agentPanel.hide();
    streetAtelier.hide();
    if (reason) footerIndicator.toast(reason, 5000);
  } else if (wasReadOnly) {
    footerIndicator.toast('Owner reconnected — live co-building resumed!', 3500);
  }
}

const shareModal = new ShareModal(uiRoot, {
  onCopySuccess: () => footerIndicator.toast('World invite link copied. Friends who open it share this Earth.', 4000),
  onCopyFallback: (link) => footerIndicator.toast(`Share this link: ${link}`, 8000),
  onJoin: (input) => {
    const invite = parseInvite(input);
    if (!invite) return 'Paste an invite link or a World ID.';
    if (invite.worldId === P2P_WORLD && !invite.cityId) return 'You are already in that world.';
    void joinWorld(invite);
    return null;
  },
});

/** Reload into another world (or a city in this one), saving local progress first. */
async function joinWorld({ worldId, cityId }: Invite): Promise<void> {
  try {
    await gameClient?.flush?.();
  } catch (err) {
    console.error('Save before switching worlds failed:', err);
  }
  localStorage.setItem(LAST_WORLD_KEY, worldId);
  const params = new URLSearchParams(cityId ? { world: worldId, cityId } : { world: worldId });
  window.location.replace(`${window.location.pathname}?${params}`);
}

function shareWorldInvite(): void {
  const base = inviteBaseUrl(window.location, __DESKTOP_BUILD__ || !!window.pngcart, import.meta.env.VITE_PUBLIC_WEB_URL);
  shareModal.show(buildInviteLink(base, { worldId: P2P_WORLD, cityId: cityState?.id }));
}

// Quick sound switches; volumes live in Options. optionsPanel is read only on click.
const soundControl = new SoundControl(resourceBar.actions, patch => optionsPanel.updateSound(patch), () => optionsPanel.show());

// --- Session ---
let currentPlayerName = loadSavedPlayerName() ?? 'Player';

// --- Network ---
let gameClient!: CityConnection;

/**
 * What the HUD still has to do about the last tick, one piece a frame: done at once,
 * on top of the tick itself, it would hold up a frame every second.
 */
let tickWork: Array<() => void> = [];

connect({
  onWorldState: (world) => {
    worldState = world;
    worldMap.updateWorld(world);
    resourceBar.updateWorld(world);
    // Refresh edge road indicators so connection status stays current
    // (e.g. neighbor placed/demolished a road, or worldState arrived after cityState)
    if (cityState) {
      refreshConnectionPoints(cityState);
    }
  },

  onCityState: (city, players) => {
    GridRaycaster.setGridSize(city.grid.length || DEFAULT_GRID_SIZE);
    optionsPanel.setTownSizeInfo(city.grid.length || DEFAULT_GRID_SIZE, !isReadOnlyCity && !!gameClient?.expandCitySize);
    if (cityState && cityState.id !== city.id) {
      streetAtelier.hide();
      townNameDialog.close();
    }
    // A fresh copy of the city on screen (a bus line saved, streets renamed) keeps its traffic moving.
    const sameCity = cityState?.id === city.id && !(city.tick === 0 && cityState.tick > 0);
    if (!sameCity) {
      busLineEditor.close();
      cityRenderer.clearConstruction();
    }
    // A trip that crossed into this town goes on in it, moved into its cells.
    const crossed = crossing?.cityId === city.id && cityState?.id !== city.id && exploreMode.isActive() ? crossing : null;
    if (crossing?.cityId === city.id || !exploreMode.isActive()) crossing = null;
    if (crossed) {
      exploreMode.rebase(crossed.dx, crossed.dz);
      buildingCard.hide();
      cityRenderer.setSelectedBuilding(null);
      // The town left is taken down here, as opening one through the loading screen does, and
      // the new one drawn below before the next frame: the town just left joins the region around.
      setToolMode('pointer');
      cityRenderer.clear();
      edgeRoadIndicator.clear();
      unconnectedRoadOverlay.clear();
      utilityExportIndicator.clear();
      contractPanel.hide();
      const target = cameraController.getTarget();
      cameraController.lookAt(target.x - crossed.dx * CELL_SIZE, target.z - crossed.dz * CELL_SIZE);
    } else if (cityState?.id !== city.id || (city.tick === 0 && cityState.tick > 0)) {
      exploreMode.stop(false, false);
      buildingCard.hide();
      cityRenderer.setSelectedBuilding(null);
      // A trip that ended here keeps its zoom on the spot; otherwise the city fills the screen.
      const endsTrip = arrivalLook?.cityId === city.id;
      const keep = !keepViewOnArrival ? 'nothing' : endsTrip ? 'angle-and-zoom' : 'angle';
      const look = arrivalLook && endsTrip ? arrivalLook : null;
      endedTripTown = endsTrip;
      keepViewOnArrival = false;
      arrivalLook = null;
      const frame = () => {
        cameraController.frameCity(city, keep);
        if (look) cameraController.lookAt(look.x * CELL_SIZE, look.z * CELL_SIZE);
      };
      // Behind the loading screen the framing (and its zoom glide) waits for the town's models.
      if (cityLoading.isVisible()) pendingFrame = frame;
      else frame();
    }
    normalizeGridSlots(city.grid, city.buildings);
    showClimate(city);
    setTerrainEdits(city.terrainEdits);
    if (cityState?.siteId !== city.siteId) newsTicker.clear();
    setSite(city.siteId, city.grid, city.tile);
    const arrived = cityState?.id !== city.id;
    // Back to street: keep the spot only within this city, moved into a neighbouring town the trip ended in.
    if (!sameCity) {
      const last = exploreMode.getLastLocation();
      const size = cityState?.grid.length;
      const shift = endedTripTown && last && size && last.cityId !== city.id
        ? { dx: Math.floor(last.x / size) * size, dz: Math.floor(last.z / size) * size }
        : null;
      exploreMode.lastLocationTownChanged(city.id, !arrived, shift);
    } else if (!exploreMode.hasLastLocation()) {
      exploreMode.lastLocationTownChanged(city.id);
    }
    endedTripTown = false;
    refreshBackToStreet();
    const townCulture = resolveTownCulture(city.cultureId);
    optionsPanel.syncCulture(city.cultureId ?? DEFAULT_CULTURE_ID);
    if (getActiveCulture().id !== townCulture.id) {
      setActiveCulture(townCulture.id);
    }
    const nextNaming = applyCultureStreetNaming(city.streetNaming, townCulture);
    if (nextNaming !== city.streetNaming) city.streetNaming = nextNaming;
    resourceBar.setCulture(townCulture);
    syncBuildMenus(townCulture);
    if (sameCity && cityState?.warfare) {
      city.warfare = cityState.warfare;
    }
    if (isWarfareEnabled(city) && !city.warfare?.rivalCity) {
      ensureRivalCity(city);
    }
    cityState = city;
    if (arrived) cityChat.refresh();
    pascalEditor.setCity(city.id);
    buildMode.setCityState(city);
    cityRenderer.syncState(city);
    const loadedGround = cityRenderer.getGradedGround() ?? getGround();
    const loadedFlooding = computeWaterFlooding({
      grid: city.grid,
      field: loadedGround,
      siteId: city.siteId,
      tile: city.tile,
      previousEdits: city.terrainEdits,
    });
    syncWaterFlooding(loadedFlooding, loadedGround, true);
    regionView.setHomeTerrainEdits(city.terrainEdits, loadedGround);
    if (!sameCity) terrainEditor.resetForCity();
    utilityLayerEditor.update(city);
    refreshConnectionPoints(city);
    if (!sameCity) {
      carManager.clear(crossed ?? undefined);
      boatManager.clear();
      trainManager.clear();
    }
    busLineEditor.refresh(city);
    if (buildingCard.isVisible()) {
      const shown = city.buildings.find(b => b.id === buildingCard.getBuildingId());
      if (shown) buildingCard.show(shown, city, cityRenderer.getUtilityReport());
      else buildingCard.hide();
    }
    resourceBar.update(city.resources, cityState);
    refreshCityAdvisor(cityState);
    lobby.hide();
    worldMap.hide();
    if (cityLoading.isVisible()) revealWhenModelsReady(city.id);
    setInCity(true);
    footerIndicator.hideToast();
    saveSession(city.id, currentPlayerName);
    // Re-apply options to the new server room (unlimited money, etc.)
    applyOptions(optionsPanel.getOptions());
    // Now rather than next frame, so the region never spends a frame laid out around the town just left.
    syncTerritoryControls();
    if (buildOnArrival !== city.id) buildOnArrival = null;
    if (restoreExploreOnArrival) {
      restoreExploreOnArrival = false;
      if (pendingExploreSession?.cityId !== city.id) pendingExploreSession = null;
    } else if (!sameCity) {
      pendingExploreSession = null;
    }
    console.log(`Joined city: ${city.name} with ${players.length} players`);
  },

  onBuildingsPlaced: (payload) => {
    if (!cityState) return;
    const existingIds = new Set(cityState.buildings.map(building => building.id));
    const additions = payload.buildings.filter(building => !existingIds.has(building.id));
    if (!additions.length) return;
    for (const building of additions) firstCityGuide.placed(building.type);
    let terrainLeveled = false;
    for (const building of additions) {
      // A rezoned tile replaces the old zone; drop it now in case its demolish broadcast lags.
      if (isZone(building.type) && !building.parcel) {
        const oldId = cityState.grid[building.position.x]?.[building.position.z]?.buildingId;
        const old = oldId ? cityState.buildings.find(b => b.id === oldId) : undefined;
        if (old && isZone(old.type)) {
          clearGridBuilding(cityState.grid, old);
          cityState.buildings = cityState.buildings.filter(b => b.id !== old.id);
        }
      }
      cityState.buildings.push(building);
      if ((isRoad(building.type) || isRailTrack(building.type)) && levelRoadTerrain(cityState.grid, building.position, building.type, building.orientation) > 0) {
        terrainLeveled = true;
      }
      setGridBuilding(cityState.grid, building);
    }
    if (terrainLeveled) {
      setSite(cityState.siteId, cityState.grid, cityState.tile);
    }

    cityState.resources = payload.resources;
    cityRenderer.syncState(cityState);
    cityRenderer.reactToServicePlacements(additions);
    utilityLayerEditor.update(cityState);
    refreshConnectionPoints(cityState);
    resourceBar.update(cityState.resources, cityState);
    refreshCityAdvisor(cityState);
    if (buildingCard.isVisible()) buildingCard.refresh(cityState, cityRenderer.getUtilityReport());
    soundManager.triggerConstruction();
  },

  onBuildingUpdated: (payload) => {
    if (!cityState) return;
    const idx = cityState.buildings.findIndex((b: PlacedBuilding) => b.id === payload.building.id);
    if (idx >= 0) {
      const prev = cityState.buildings[idx];
      if (
        prev.position.x !== payload.building.position.x
        || prev.position.z !== payload.building.position.z
        || prev.orientation !== payload.building.orientation
        || JSON.stringify(prev.parcel) !== JSON.stringify(payload.building.parcel)
      ) {
        clearGridBuilding(cityState.grid, prev);
        setGridBuilding(cityState.grid, payload.building);
        if (cityState.emergencies) {
          for (const em of cityState.emergencies) {
            if (em.buildingId === payload.building.id) {
              em.position = { x: payload.building.position.x, z: payload.building.position.z };
            }
          }
        }
      }
      cityState.buildings[idx] = payload.building;
    }
    cityState.resources = payload.resources;
    cityRenderer.syncState(cityState);
    utilityLayerEditor.update(cityState);
    refreshConnectionPoints(cityState);
    resourceBar.update(cityState.resources, cityState);
    refreshCityAdvisor(cityState);
    if (financePanel.isVisible()) financePanel.update(cityState);
    if (buildingCard.getBuildingId() === payload.building.id) {
      cityRenderer.setSelectedBuilding(payload.building);
    }
    if (buildingCard.isVisible()) buildingCard.refresh(cityState, cityRenderer.getUtilityReport());
  },

  onBuildingsUpdated: ({ buildings, resources, removedIds = [] }) => {
    if (!cityState) return;
    const oldIds=new Set(cityState.buildings.map(b=>b.id));
    cityState.buildings=applyBuildingChanges(cityState.grid,cityState.buildings,buildings,removedIds);
    let graded=false;
    for(const b of buildings)if(!oldIds.has(b.id)){
      firstCityGuide.placed(b.type);
      if((isRoad(b.type)||isRailTrack(b.type))&&levelRoadTerrain(cityState.grid,b.position,b.type,b.orientation)>0)graded=true;
    }
    if(graded)setSite(cityState.siteId,cityState.grid,cityState.tile);
    cityState.resources = resources;
    cityRenderer.syncState(cityState);
    utilityLayerEditor.update(cityState);
    refreshConnectionPoints(cityState);
    if (buildingCard.isVisible()) {
      const selected=cityState.buildings.find(b=>b.id===buildingCard.getBuildingId());
      if(selected)cityRenderer.setSelectedBuilding(selected);
      else {buildingCard.hide();cityRenderer.setSelectedBuilding(null);}
    }
    resourceBar.update(cityState.resources, cityState);
    if (financePanel.isVisible()) financePanel.update(cityState);
    if (buildingCard.isVisible()) buildingCard.refresh(cityState, cityRenderer.getUtilityReport());
  },

  onBuildingDemolished: (payload) => {
    if (!cityState) return;
    const building = cityState.buildings.find((b: PlacedBuilding) => b.id === payload.buildingId);
    if (building) {
      clearGridBuilding(cityState.grid, building);
    }
    cityState.buildings = cityState.buildings.filter((b: PlacedBuilding) => b.id !== payload.buildingId);
    cityState.resources = payload.resources;
    cityRenderer.syncState(cityState);
    utilityLayerEditor.update(cityState);
    refreshConnectionPoints(cityState);
    resourceBar.update(cityState.resources, cityState);
    refreshCityAdvisor(cityState);
    if (buildMode.getMovingBuilding()?.id === payload.buildingId) {
      finishMoveMode(null);
    }
    if (buildingCard.getBuildingId() === payload.buildingId) {
      buildingCard.hide();
      cityRenderer.setSelectedBuilding(null);
    } else if (buildingCard.isVisible()) {
      buildingCard.refresh(cityState, cityRenderer.getUtilityReport());
    }
    if (payload.reason === 'collapse') soundManager.triggerCrash(1);
    else soundManager.triggerBulldoze();
  },

  onResourcesUpdate: (resources, tick, clock) => {
    if (!cityState) return;

    // Store previous state for change detection
    const previousState = { ...cityState.resources };

    cityState.resources = resources;
    cityState.tick = tick;
    cityState.clock = clock;
    cityRenderer.updateConstructionClock(cityState);

    if (clock.speed > 0 && isWarfareEnabled(cityState)) {
      const warResult = simulateWarfareTick(cityState);
      if (warResult.completedUnits.length > 0) {
        const labels = warResult.completedUnits.map(u => UNIT_DEFS[u.type].label);
        footerIndicator.toast(
          labels.length === 1 ? `${labels[0]} trained and ready!` : `${labels.length} units trained and ready!`,
          2600,
        );
      }
      if (warResult.completedTech) {
        const tech = WAR_TECH_DEFS[warResult.completedTech];
        footerIndicator.toast(`Blacksmith Forged: ${tech.label}`, 3600);
        soundManager.triggerNotification();
      }
      if (warResult.rivalAlerted && cityState.warfare?.rivalCity) {
        const rival = cityState.warfare.rivalCity;
        footerIndicator.toast(
          `👁️ Enemy scouts spotted your army and reported to ${rival.name}! Expect an attack soon!`,
          4500,
        );
        soundManager.triggerNotification();
      }
      if (warResult.raidSpawned) {
        footerIndicator.toast(
          `Raid Incoming: ${warResult.raidSpawned.title}! (${warResult.raidSpawned.totalSpawned} raiders)`,
          4000,
        );
        soundManager.triggerNotification();
      }
      if (warResult.completedUnits.length > 0 || warResult.completedTech) {
        refreshCityHistory(cityState);
      }
      warfarePanel.update();
    }

    // Nothing is drawn in a hidden tab, so the last tick's work may still be waiting.
    for (const work of tickWork) work();
    const cityId = cityState.id;
    const pieces: Array<(city: CityState) => void> = [
      city => resourceBar.update(resources, city),
      city => utilityLayerEditor.update(city, cityRenderer.getUtilityReport()),
      refreshConnectionPoints,
      refreshCityAdvisor,
      city => {
        if (financePanel.isVisible()) financePanel.update(city);
        if (maslowPanel.isVisible()) maslowPanel.update(resources.populationSummary ?? null);
        if (buildingCard.isVisible()) buildingCard.refresh(city, cityRenderer.getUtilityReport());
      },
      // Generate messages based on resource changes
      city => generateResourceMessages(previousState, resources, city),
      generateAdvisorHints,
    ];
    // Dropped if the player has gone to another town meanwhile.
    tickWork = pieces.map(piece => () => { if (cityState?.id === cityId) piece(cityState); });
  },

  onZoneGrowth: (payload) => {
    if (!cityState) return;

    // Collect zone type breakdown while updating state
    const typeCounts = new Map<string, number>();
    let started = 0;
    for (const update of payload.buildings) {
      const building = cityState.buildings.find((b: PlacedBuilding) => b.id === update.id);
      if (building) {
        building.construction = update.construction;
        building.developmentLevel = update.developmentLevel;
        building.developedAt = update.developedAt;
        if (update.density) building.density = update.density;
        if (!update.construction) continue;
        const label = building.type.replace(/_/g, ' ').replace(/^zone /i, '');
        typeCounts.set(label, (typeCounts.get(label) || 0) + 1);
        started++;
      }
    }

    // Throttled aggregated notification (at most once per 30 s)
    if (started && canNotify('zone_development', 30_000)) {
      const parts = Array.from(typeCounts.entries()).map(
        ([type, n]) => `${n} ${type.charAt(0).toUpperCase() + type.slice(1)}`
      );
      const message = {
        id: `dev_${Date.now()}`,
        type: MessageType.ZONE_DEVELOPED,
        category: MessageCategory.DEVELOPMENT,
        priority: MessagePriority.LOW,
        title: 'Construction started',
        content: `Work is starting on ${parts.join(', ')} zoned ${started === 1 ? 'lot' : 'lots'}.`,
        cityId: cityState.id,
        playerId,
        createdAt: Date.now(),
        isRead: false,
        displayType: DisplayType.NOTIFICATION,
      };
      messageManager.addMessage(message);
      soundManager.triggerNotification();
    }

    cityRenderer.syncState(cityState);
    if (buildingCard.isVisible()) {
      buildingCard.refresh(cityState, cityRenderer.getUtilityReport());
    }
    if (started) soundManager.triggerConstruction();
  },

  onPlayerJoined: (player) => {
    console.log(`${player.name} joined the city`);
  },

  onPlayerLeft: (leftPlayerId) => {
    console.log(`Player ${leftPlayerId} left the city`);
  },

  onError: (error) => {
    console.error(`Server error: ${error.message} (${error.code})`);
    // Tell the player why a build failed. "Cell occupied" is skipped: the red
    // preview already shows it, and dragging a road across another one is normal.
    if (error.code === 'PLACEMENT_FAILED' && error.message !== 'Cell occupied' && canNotify('placement_error', 1500)) {
      footerIndicator.toast(error.message);
    }
    if (error.code === 'CLAIM_FAILED' || error.code === 'JOIN_FAILED') {
      if (cityLoading.isVisible()) {
        abortCityLoad(error.message);
      } else {
        footerIndicator.toast(error.message, 4000);
      }
    }
    if (error.code === 'SITE_CONFLICT') {
      footerIndicator.toast(error.message, 7000);
    }
    if (error.code === 'NOT_FOUND') {
      clearSession();
      cityState = null;
      cityLoading.hide();
      footerIndicator.toast('That city no longer exists', 4000);
      showWorldMap();
    }
  },

  // This tab's world is gone, and it no longer saves.
  onWorldReset: () => window.location.reload(),

  onReadOnlyChange: (readOnly, reason) => {
    setReadOnlyCity(readOnly, reason);
  },

  onSaved: () => {
    gameMenu.showStatus('Game saved!');
  },

  onMigrationEvent: (payload) => {
    if (!cityState) return;
    const direction = payload.fromCityId === cityState.id ? 'out' : 'in';
    const otherCityId = direction === 'out' ? payload.toCityId : payload.fromCityId;
    const otherName = worldState?.cities.find(c => c.cityId === otherCityId)?.name ?? otherCityId;
    maslowPanel.showMigrationWarning(payload.personCount, direction, otherName);
  },

  onEmergencyStarted: ({ emergency }) => {
    if (!cityState) return;
    const existing = cityState.emergencies ?? [];
    const previous = existing.find(e => e.id === emergency.id);
    if (previous) Object.assign(previous, emergency);
    else cityState.emergencies = [...existing, emergency];
    const responderOk = hasOperationalResponder(cityState, emergency.kind);
    const neededLabel = {
      robbery: 'Police Station',
      fire: 'Fire Station',
      medical: 'Clinic or Hospital',
      sewage_overflow: 'Sewage Station or Plant',
    }[emergency.kind];
    const icon = {
      robbery: '🚨',
      fire: '🔥',
      medical: '🚑',
      sewage_overflow: '☣️',
    }[emergency.kind];

    messageManager.addMessage({
      id: `em_start_${emergency.id}`,
      type: MessageType.GAME_EVENT,
      category: MessageCategory.SYSTEM,
      priority: responderOk ? MessagePriority.HIGH : MessagePriority.CRITICAL,
      title: `${icon} ${EMERGENCY_LABELS[emergency.kind]}!`,
      content: responderOk
        ? `Emergency units are dispatching to (${emergency.position.x}, ${emergency.position.z}). Click to view.`
        : `No ${neededLabel} connected by road! Build one fast or face catastrophe!`,
      data: { position: emergency.position, emergencyId: emergency.id },
      cityId: cityState.id,
      playerId,
      createdAt: Date.now(),
      isRead: false,
      displayType: responderOk ? DisplayType.NOTIFICATION : DisplayType.BOTH,
    });
    // Pre-industrial towns have no electric sirens; their crews answer with bells, horns or shouts.
    if (eraAllowsElectricSirens(resolveTownCulture(cityState.cultureId))) soundManager.triggerEmergencyAlert();
    if (buildingCard.isVisible()) buildingCard.refresh(cityState, cityRenderer.getUtilityReport());
  },

  onEmergencyResponding: ({ emergencyId, respondingAtTick }) => {
    if (!cityState?.emergencies) return;
    const em = cityState.emergencies.find(e => e.id === emergencyId);
    if (em) em.respondingAtTick = respondingAtTick;
    if (cityState && buildingCard.isVisible()) buildingCard.refresh(cityState, cityRenderer.getUtilityReport());
  },

  onEmergencyOutcome: ({ outcome, resources }) => {
    if (!cityState) return;
    cityState.emergencies = (cityState.emergencies ?? []).filter(e => e.id !== outcome.emergency.id);
    cityState.resources = resources;
    resourceBar.update(resources, cityState);
    refreshCityAdvisor(cityState);
    if (buildingCard.isVisible()) buildingCard.refresh(cityState, cityRenderer.getUtilityReport());

    if (outcome.resolution === 'failed') {
      messageManager.addMessage({
        id: `em_fail_${outcome.emergency.id}`,
        type: MessageType.SYSTEM_ALERT,
        category: MessageCategory.SYSTEM,
        priority: MessagePriority.CRITICAL,
        title: `💀 ${EMERGENCY_LABELS[outcome.emergency.kind]} — Disaster!`,
        content: outcome.summary,
        data: { position: outcome.emergency.position },
        cityId: cityState.id,
        playerId,
        createdAt: Date.now(),
        isRead: false,
        displayType: DisplayType.BOTH,
      });
      soundManager.triggerBulldoze();
    } else {
      footerIndicator.toast(`✅ ${outcome.summary}`, 3500);
    }
  },
  onAutoMaintained: (cityName, cost, cityId) => {
    // Every town the player owns is looked after, on other sites too: only those on this map are news here.
    if (exploreMode.isActive() || !optionsPanel.getOptions().showToasts) return;
    if (!townsOnMap(cityState, worldState).some(town => town.cityId === cityId)) return;
    newsTicker.add({ key: cityId, place: cityName, cost });
  },
}).then((client) => {
  gameClient = client;
  syncTownEra(getActiveCulture());
  syncAutoMaintenance();

  // Check for deep-link: ?cityId=xxx
  const urlParams = new URLSearchParams(window.location.search);
  const urlCityId = urlParams.get('cityId');
  if (urlCityId) {
    // Clear only cityId so refreshes preserve ?world=<id>
    urlParams.delete('cityId');
    const query = urlParams.toString();
    window.history.replaceState({}, '', query ? `${window.location.pathname}?${query}` : window.location.pathname);
    beginCityLoad('Loading city…');
    gameClient.joinCity(urlCityId, currentPlayerName, playerId);
  } else {
    // Auto-rejoin saved session, or skip the name prompt if the player is already known
    const savedSession = loadSession();
    // The saved city may not be cached locally yet.
    const sessionCityExists = worldState?.cities.some(c => c.cityId === savedSession?.cityId);
    const knownPlayerName = loadSavedPlayerName() ?? savedSession?.playerName ?? null;
    if (savedSession && sessionCityExists) {
      currentPlayerName = savedSession.playerName;
      savePlayerName(savedSession.playerName);
      beginCityLoad('Loading your city…');
      gameClient.joinCity(savedSession.cityId, savedSession.playerName, playerId);
    } else if (knownPlayerName) {
      currentPlayerName = knownPlayerName;
      savePlayerName(knownPlayerName);
      beginCityLoad('Loading Earth…');
      gameClient.fetchWorldState().then((loaded) => {
        cityLoading.hide();
        if (loaded) {
          lobby.hide();
          worldMap.show();
        } else {
          lobby.show('Could not load Earth. Try again.');
        }
      }).catch(() => {
        cityLoading.hide();
        lobby.show('Could not load Earth. Try again.');
      });
    } else {
      lobby.show();
    }
  }
});

// --- Build mode wiring ---
carManager.onEmergencyArrived = (emergencyId) => {
  if (isReadOnlyCity || !gameClient) return;
  void gameClient.reportEmergencyResponding(emergencyId, playerId);
};
carManager.onEmergencyResolved = (emergencyId) => {
  if (isReadOnlyCity || !gameClient) return;
  void gameClient.reportEmergencyResolved(emergencyId, playerId);
};

regionView.onEmergencyArrived = (cityId, emergencyId) => {
  if (!isReadOnlyCity) void gameClient?.reportTownEmergency?.(cityId, emergencyId, 'arrived', playerId);
};
regionView.onEmergencyResolved = (cityId, emergencyId) => {
  if (!isReadOnlyCity) void gameClient?.reportTownEmergency?.(cityId, emergencyId, 'resolved', playerId);
};

// --- Game speed wiring ---
resourceBar.onGameSpeedChange = (speed) => {
  if (isReadOnlyCity) return;
  gameClient.setGameSpeed(speed, playerId);
};

buildMode.onZoneLayoutChange = () => zoneLayoutBar.setState(buildMode.zoneLayout, buildMode.parcelWidth, buildMode.parcelDepth, buildMode.supportsRoadLots() && !isReadOnlyCity);
buildMode.onTransportDrawModeChange = (mode) => roadElevationBar.setDrawMode(mode);
buildMode.onRoadElevationChange = (elevation, visible) => {
  roadElevationBar.setDrawMode(buildMode.getTransportDrawMode());
  roadElevationBar.setRouteKind(!!buildMode.getSelectedType() && isRailTrack(buildMode.getSelectedType()!));
  roadElevationBar.setState(elevation, visible && !isReadOnlyCity, !!buildMode.getSelectedType() && (isRoad(buildMode.getSelectedType()!) || isRailTrack(buildMode.getSelectedType()!)));
};

buildMode.onPlace = (pos, type, density, orientation, heading, elevation) => {
  if (isReadOnlyCity) return;
  gameClient.placeBuilding(pos, type, playerId, density, orientation, heading, elevation);
};

buildMode.onMoveBuilding = (building, pos, orientation, heading) => {
  if (isReadOnlyCity || !cityState) return;
  if (
    pos.x === building.position.x
    && pos.z === building.position.z
    && (orientation ?? undefined) === (building.orientation ?? undefined)
    && (heading ?? building.heading) === building.heading
  ) {
    finishMoveMode(building);
    return;
  }
  const check = canPlaceBuilding(
    cityState.grid,
    pos,
    building.type,
    cityState.resources,
    true,
    cityState.buildings,
    building.density,
    orientation,
    building.id,
  );
  if (!check.valid) {
    footerIndicator.toast(check.reason || 'Cannot move building here');
    return;
  }
  finishMoveMode(null);
  void gameClient.moveBuilding(building.id, pos, playerId, orientation, heading).then((res) => {
    if (!cityState) return;
    if (!res.success) {
      footerIndicator.toast(res.error || 'Could not move building');
      const existing = cityState.buildings.find(b => b.id === building.id);
      if (existing) {
        cityRenderer.setSelectedBuilding(existing);
        buildingCard.show(existing, cityState, cityRenderer.getUtilityReport());
      }
      return;
    }
    soundManager.triggerConstruction();
    const updated = cityState.buildings.find(b => b.id === building.id) ?? res.building;
    if (updated) {
      cityRenderer.setSelectedBuilding(updated);
      buildingCard.show(updated, cityState, cityRenderer.getUtilityReport());
    }
  });
};

buildMode.onCancelMove = (building) => {
  finishMoveMode(building);
};

buildMode.onMoveStatusUpdate = (building, valid = true, invalidReason, rotatable = false) => {
  if (!building) {
    footerIndicator.hide();
    return;
  }
  const label = getCultureBuildingLabel(building.type, BUILDING_DEFS[building.type].label, getCulture(cityState?.cultureId));
  if (!valid && invalidReason) {
    footerIndicator.show(`Cannot move ${label} here — ${invalidReason.toLowerCase()} (Esc to cancel)`, 'warn');
  } else {
    footerIndicator.show(
      isTouchScreen
        ? `Moving ${label} — tap the new location, drag to adjust, then ✓`
        : `Moving ${label} — click new location (${rotatable ? 'R to rotate · ' : ''}Esc to cancel)`,
      'info',
    );
  }
};

buildMode.onPaint = (stroke) => {
  if (isReadOnlyCity) return;
  void gameClient.paintBuildings(stroke, playerId);
};

buildMode.onDemolish = (pos, layer, parcelId) => {
  if (isReadOnlyCity) return;
  gameClient.demolish(pos, playerId, layer, parcelId);
};

buildMode.onPreviewClearance = (rect) => {
  cityRenderer.setPreviewClearance(rect);
};

buildMode.onDragCostUpdate = (cost, affordable = true, gradingCost = 0, invalidReason, note) => {
  if (cost !== null) {
    const levelingNote = gradingCost > 0 ? ` (includes ${formatMoney(gradingCost)} leveling)` : '';
    if (!affordable) {
      footerIndicator.show(`Cost: ${formatMoney(cost)}${levelingNote} — not enough money`, 'warn');
    } else if (invalidReason) {
      footerIndicator.show(`Cost: ${formatMoney(cost)}${levelingNote} — ${invalidReason.toLowerCase()}`, 'warn');
    } else {
      footerIndicator.show(`${note ? `${note} · ` : ''}Cost: ${formatMoney(cost)}${levelingNote}`, 'info');
    }
  } else {
    footerIndicator.hide();
  }
};

buildMode.onStuntAreaStatus = (info) => {
  if (!info) {
    footerIndicator.hide();
  } else if (info.w === 0) {
    footerIndicator.show('Drag an area on empty lots for the AI stunt course', 'info');
  } else if (!info.valid) {
    footerIndicator.show(
      `Stunt area: ${info.w}×${info.d} (${info.emptyCount} empty lots) — need at least ${MIN_STUNT_PIECES} empty lots`,
      'warn',
    );
  } else {
    footerIndicator.show(
      `Stunt area: ${info.w}×${info.d} (${info.emptyCount} empty lots) — release to let AI design`,
      'info',
    );
  }
};

buildMode.onAreaSelected = (rect) => {
  void runAutoStunt(rect);
};

// --- Building selection & Edge road click ---
buildMode.onSelectBuilding = (building) => {
  contractPanel.hide();
  if (!cityState || !building) {
    buildingCard.hide();
    cityRenderer.setSelectedBuilding(null);
    return;
  }
  cityRenderer.setSelectedBuilding(building);
  buildingCard.show(building, cityState, cityRenderer.getUtilityReport());
};

buildMode.onEdgeRoadClick = (direction: EdgeDirection, position: number): boolean => {
  if (!worldState || !cityState) return false;

  // Find current city's world position
  const currentCityEntry = worldState.cities.find(c => c.cityId === cityState!.id);
  if (!currentCityEntry) return false;

  // Find adjacent city in the clicked direction
  const adjacentCity = findAdjacentCity(currentCityEntry.position, direction, worldState.cities);
  if (!adjacentCity) {
    console.log(`No city found to the ${direction}`);
    return false;
  }

  // Check if the adjacent city has a matching connection
  const oppositeDir = getOppositeDirection(direction);
  const hasMatchingRoad = adjacentCity.edgeConnections?.some(
    conn => conn.direction === oppositeDir && conn.positions.includes(position)
  );

  if (hasMatchingRoad) {
    travelToCity(adjacentCity.cityId, adjacentCity.name);
    return true;
  }
  console.log(`Road not connected to ${adjacentCity.name}`);
  return false;
};

/** Leave the town on screen for another. */
function travelToCity(cityId: string, name: string): void {
  beginCityLoad(`Traveling to ${name}…`, true);
  (async () => {
    await gameClient.leave(playerId);
    await gameClient.joinCity(cityId, currentPlayerName, playerId);
  })().catch(() => abortCityLoad('Could not reach the server'));
}

/** Found a town on any unoccupied region tile (unlocked by an airport) and go there; come back if that fails. */
function expandToTile(tile: TilePosition, name: string): void {
  const from = cityState;
  if (!from || !gameClient.expandToTile) return;
  beginCityLoad(`Founding ${name}…`, true);
  (async () => {
    await gameClient.leave(playerId);
    await gameClient.expandToTile!(from.id, tile, name, currentPlayerName, playerId);
  })().catch((err: unknown) => {
    console.error('Expansion failed:', err);
    const message = err instanceof Error ? err.message : 'Could not found the town';
    gameClient.joinCity(from.id, currentPlayerName, playerId)
      .then(() => footerIndicator.toast(message, 6000))
      .catch(() => abortCityLoad('Could not reopen the town'));
  });
}

/** Whether the active city or any owned town in the same region has an operational airport. */
function hasRegionAirport(): boolean {
  if (!cityState?.siteId) return false;
  if (operatingCity(cityState).buildings.some(b => isAirport(b.type))) return true;
  if (!worldState || !gameClient?.getTownState) return false;
  for (const c of worldState.cities) {
    if (c.ownerId !== playerId || c.siteId !== cityState.siteId || c.cityId === cityState.id) continue;
    const state = gameClient.getTownState(c.cityId);
    if (state && operatingCity(state).buildings.some(b => isAirport(b.type))) return true;
  }
  return false;
}

/** Found a town across one edge of the town on screen and go there; come back if that fails. */
function expandTerritory(direction: EdgeDirection, name: string): void {
  const from = cityState;
  if (!from || !gameClient.expandTerritory) return;
  beginCityLoad(`Founding ${name}…`, true);
  (async () => {
    await gameClient.leave(playerId);
    await gameClient.expandTerritory!(from.id, direction, name, currentPlayerName, playerId);
  })().catch((err: unknown) => {
    console.error('Expansion failed:', err);
    const message = err instanceof Error ? err.message : 'Could not found the town';
    gameClient.joinCity(from.id, currentPlayerName, playerId)
      .then(() => footerIndicator.toast(message, 6000))
      .catch(() => abortCityLoad('Could not reopen the town'));
  });
}

// What the territory buttons were last drawn for; they only change when one of these does.
let territoryKey = '';
// The world the town labels were last drawn for: a new one arrives with every tick, as people come and go.
let labelledWorld: WorldState | null = null;
/** Whether the player's town is looked after by itself (Auto maintain or the AI mayor), which its label shows. */
function autoMaintained(town: { cityId: string; ownerId: string }): boolean {
  return town.ownerId === playerId && (agentPanel.isAutopilot() || !!autoMaintenanceFor(appliedAutoMaintenance, town.cityId));
}

/** Let the map camera pan (and zoom out) across every town of the world, from the town on screen. */
function syncCameraWorldBounds(): void {
  if (!cityState) return;
  const home = tileOf(cityState);
  const towns = townsOnMap(cityState, worldState)
    .map(town => {
      const tile = tileOf(town);
      return { dx: tile.tx - home.tx, dz: tile.tz - home.tz };
    });
  if (cityState.warfare?.rivalCity) {
    towns.push({ dx: cityState.warfare.rivalCity.tileDx, dz: cityState.warfare.rivalCity.tileDz });
  }
  cameraController.setWorldTowns(towns);
}

function syncTerritoryControls(): void {
  const exploring = exploreMode.isActive() || explorePicking !== null;
  syncCameraWorldBounds();
  if (worldState !== labelledWorld) {
    labelledWorld = worldState;
    townLabels.setTowns(exploring ? null : cityState, worldState, autoMaintained);
  }
  // On the way from one town to another there is no town on screen, but the region stays up.
  const travelling = !cityState && keepViewOnArrival;
  const entry = cityState && worldState?.cities.find(c => c.cityId === cityState!.id);
  const owned = !!entry && entry.ownerId === playerId;
  const airExpansion = owned && hasRegionAirport();
  const key = [cityState?.id, cityState?.buildings.length, worldState?.updatedAt, worldState?.cities.length, isReadOnlyCity, exploring, travelling, airExpansion].join('|');
  if (key === territoryKey) return;
  territoryKey = key;
  resourceBar.setRenamable(owned && !isReadOnlyCity);
  territoryControls.setCity(cityState, worldState, owned && !isReadOnlyCity && !exploring && !!gameClient?.expandTerritory, airExpansion);
  townLabels.setTowns(exploring ? null : cityState, worldState, autoMaintained);
  if (travelling) return;
  regionView.setActive(cityState, worldState, id => gameClient?.getTownState?.(id) ?? null);
}

/** Tapping a town beside this one goes there; with an airport, tapping an empty tile founds a new town there. */
buildMode.onOutsideTap = (x, z) => {
  const hit = regionView.tileAt(x, z);
  if (!hit) return;
  if (hit.town) {
    travelToCity(hit.town.cityId, hit.town.name);
    return;
  }
  const entry = cityState && worldState?.cities.find(c => c.cityId === cityState!.id);
  const owned = !!entry && entry.ownerId === playerId;
  const exploring = exploreMode.isActive() || explorePicking !== null;
  if (!cityState || !owned || isReadOnlyCity || exploring || !gameClient?.expandToTile || !hasRegionAirport()) return;
  const taken = (worldState?.cities ?? []).map(t => t.name);
  const home = tileOf(cityState);
  const dx = hit.tile.tx - home.tx;
  const dz = hit.tile.tz - home.tz;
  const dir: EdgeDirection = Math.abs(dx) >= Math.abs(dz) ? (dx >= 0 ? 'east' : 'west') : (dz >= 0 ? 'south' : 'north');
  townNameDialog.open({
    title: 'New town (by air)',
    value: suggestTownName(cityState.name, dir, taken),
    submitLabel: 'Found town',
    taken,
    onSubmit: name => expandToTile(hit.tile, name),
  });
};

// --- Earth lobby ---
const lobby = new Lobby(uiRoot, {
  initialName: currentPlayerName,
  onEnterWorld: async (playerName) => {
    currentPlayerName = playerName;
    savePlayerName(playerName);
    if (!gameClient) {
      throw new Error('Game client is not connected yet');
    }
    const loaded = await gameClient.fetchWorldState();
    if (!loaded) {
      throw new Error('Could not load Earth');
    }
    lobby.hide();
    worldMap.show();
  },
});
// Don't flash the name prompt if we already know who is playing or are deep-linking into a city.
if (loadSavedPlayerName() || loadSession() || new URLSearchParams(window.location.search).has('cityId')) {
  lobby.hide();
}

// --- Era DLC Showcase ---
const dlcCatalogPage = new DlcCatalogPage(uiRoot, {
  onImportCart: () => void importCart(),
  importUrl: CITYZEN_DLC_REGISTRY_URL,
  onInstallRegistryCart: async (item, cartUrl) => {
    try {
      footerIndicator.toast(`Downloading ${item.entry.name}…`, 4000);
      const res = await fetch(cartUrl);
      if (!res.ok) {
        throw new Error(`Could not download ${item.entry.name} (${res.status})`);
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      const mounted = await dlcManager.mountCartBytes(bytes, false);
      await saveInstalledDlcCart(mounted.id, bytes);
      footerIndicator.toast(`Installed ${item.entry.name} — click Play to start!`, 3600);
    } catch (err) {
      console.error('Registry DLC install failed:', err);
      const msg = err instanceof Error ? err.message : 'Download failed';
      footerIndicator.toast(`Could not install ${item.entry.name}: ${msg}`, 4500);
    }
  },
  onSelectCulture: (cultureId) => {
    optionsPanel.setCulture(cultureId);
    const chosen = getActiveCulture();
    worldMap.setPreferredCulture(chosen.id);
    const region = formatLocationRestriction(chosen.allowedLocations);
    footerIndicator.toast(
      region
        ? `Selected ${chosen.name} (${region}) — pick an allowed site on Earth`
        : `Selected ${chosen.name} — pick a site on Earth to found your city`,
      3200,
    );
  },
});

// --- World Map ---
const worldMap = new WorldMap(uiRoot, {
  playerId,
  onInvite: shareWorldInvite,
  onImportCart: () => void importCart(),
  onOpenDlcCatalog: () => dlcCatalogPage.show(),
  onClaimPlot: (siteId, cityName, cultureId, scenarioId, gridSize) => {
    const chosenCulture = cultureId ? getCulture(cultureId) : undefined;
    optionsPanel.syncCulture(chosenCulture?.id ?? DEFAULT_CULTURE_ID);
    beginCityLoad(`Founding ${cityName}…`);
    gameClient.claimPlot(siteId, cityName, currentPlayerName, playerId, chosenCulture, scenarioId, gridSize).catch((err) => {
      console.error('Claim failed:', err);
      abortCityLoad('Could not reach the host');
    });
  },
  ownedCityIds: () => gameClient.ownedTownIds?.() ?? [],
  onPlaceCity: (cityId, geo) => gameClient.setTownGeo?.(cityId, geo) ?? { success: false, error: 'Placing towns is not available here' },
  onImportCity: async (importedCity) => {
    if (!gameClient.importCity) return { success: false, error: 'Importing towns is not available here' };
    beginCityLoad(`Opening ${importedCity.name}…`);
    try {
      const res = await gameClient.importCity(importedCity, currentPlayerName, playerId);
      if (!res.success) abortCityLoad(res.error ?? 'Could not open imported town');
      return res;
    } catch (err) {
      console.error('Import failed:', err);
      abortCityLoad('Could not open imported town');
      return { success: false, error: 'Could not open imported town' };
    }
  },
  onEnterCity: (cityId) => {
    const name = worldState?.cities.find(c => c.cityId === cityId)?.name ?? 'city';
    beginCityLoad(`Loading ${name}…`);
    gameClient.joinCity(cityId, currentPlayerName, playerId).catch((err) => {
      console.error('Join failed:', err);
      abortCityLoad('Could not load city');
    });
  },
});

/** Saves and leaves the town on screen for the globe. */
async function exitToEarth(): Promise<void> {
  await gameClient.save(playerId);
  await gameClient.leave(playerId);
  closeCity();
}

/** Clears the town on screen and goes back to the globe. */
function closeCity(): void {
  exploreMode.stop(false, false);
  exploreMode.clearLastLocation();
  refreshBackToStreet();
  setReadOnlyCity(false);
  cityState = null;
  cityRenderer.clear();
  edgeRoadIndicator.clear();
  unconnectedRoadOverlay.clear();
  utilityExportIndicator.clear();
  contractPanel.hide();
  historyPanel.reset();
  historyUnreadCount = 0;
  secondaryToolbar.setHistoryOpen(false);
  secondaryToolbar.setHistoryBadge(0);
  secondaryToolbar.setHistoryVisible(false);
  carManager.clear();
  boatManager.clear();
  trainManager.clear();
  clearSession();
  showWorldMap();
}

// --- New versions ---
// In a cart, any service worker belongs to the launcher.
if (!__DESKTOP_BUILD__ && !window.pngcart && 'serviceWorker' in navigator) {
  const updateNotice = new UpdateNotice(uiRoot, async () => {
    try {
      await gameClient?.flush?.();
    } finally {
      window.location.reload();
    }
  });
  watchForUpdates(navigator.serviceWorker, () => updateNotice.show());
}

// --- Game Menu ---
const gameMenu = new GameMenu(uiRoot, {
  onSave: () => {
    gameClient.save(playerId);
    gameMenu.showStatus('Saving...');
  },
  onLoadCity: async (cityId: string) => {
    beginCityLoad('Loading city…');
    try {
      await gameClient.leave(playerId);
      clearSession();
      await gameClient.joinCity(cityId, currentPlayerName, playerId);
    } catch (err) {
      console.error('Load city failed:', err);
      abortCityLoad('Could not load city');
    }
  },
  fetchCities: async () => {
    return gameClient.listCities();
  },
  onPlanTown: openTownPlanner,
  onIntroduction: () => {
    if (!cityState || isReadOnlyCity || cityState.ownerId !== playerId) {
      footerIndicator.toast('Open one of your towns to play the introduction', 2800);
      return;
    }
    townPlanner.hide();
    toolbar.close();
    setToolMode('pointer');
    firstCityGuide.start();
  },
  onRestart: () => {
    if (isReadOnlyCity) {
      footerIndicator.toast('Read-only view — cannot restart', 2500);
      return;
    }
    exploreMode.stop(false, false);
    exploreMode.clearLastLocation();
    refreshBackToStreet();
    cityRenderer.clear();
    edgeRoadIndicator.clear();
    unconnectedRoadOverlay.clear();
    utilityExportIndicator.clear();
    contractPanel.hide();
    carManager.clear();
    boatManager.clear();
    trainManager.clear();
    gameClient.restart(playerId);
  },
  onEndGame: exitToEarth,
  getOwnTownNames: () => (worldState?.cities ?? []).filter(town => town.ownerId === playerId).map(town => town.name),
  onResetMap: async () => {
    await gameClient.leave(playerId);
    await gameClient.resetWorld();
    closeCity();
    footerIndicator.toast('The map has been reset', 3000);
  },
  onOptions: () => {
    optionsPanel.show();
  },
  onStreetNames: () => {
    if (isReadOnlyCity || !cityState) { footerIndicator.toast('Join an editable city to name its streets', 2500); return; }
    streetAtelier.show(cityState);
  },
  onGallery: () => {
    modelGallery.show();
  },
  onInvite: shareWorldInvite,
  onExportBackup: async () => {
    if (!gameClient.exportBackup) return;
    const json = await gameClient.exportBackup();
    const filename = `cityzen-${P2P_WORLD}-${new Date().toISOString().slice(0, 10)}.json`;
    if (desktop) {
      try {
        if (await desktop.saveBackup(filename, json)) gameMenu.showStatus('Backup saved!');
      } catch (err) {
        console.error('Save backup failed:', err);
        gameMenu.showStatus('Could not save backup');
      }
      return;
    }
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    gameMenu.showStatus('Backup downloaded!');
  },
  onImportBackup: async (rawJson: string) => {
    if (!gameClient.importBackup) return;
    const ok = await gameClient.importBackup(rawJson);
    if (!ok) {
      gameMenu.showStatus('Invalid backup file');
      return;
    }
    gameMenu.showStatus('Backup restored!');
    await gameClient.leave(playerId);
    setReadOnlyCity(false);
    cityState = null;
    clearSession();
    gameMenu.hide();
    showWorldMap();
  },
  onExportCart: exportCart,
  onImportCart: () => void importCart(),
  onResume: () => {
    // Menu closes itself
  },
  pickNativeBackup: () => desktop?.openBackup() ?? null,
});

// --- Town carts: towns packed into a picture (see docs/town-carts.md) ---
const townCartDialog = new TownCartDialog(uiRoot);

/** The town on screen as the player sees it, without the guides drawn over it. Null if it can't be drawn. */
function photographTown(size: number): HTMLCanvasElement | null {
  const guides = [gridHelper, ...['edge-road-indicators', 'unconnected-roads', 'utility-export-indicators']
    .flatMap(name => sceneManager.scene.getObjectByName(name) ?? [])];
  const shown = guides.map(guide => guide.visible);
  try {
    for (const guide of guides) guide.visible = false;
    setBorderVisible(false); // the next frame puts it back
    return sceneManager.photograph(size, cameraController.overviewPose(), camera => {
      cityRenderer.prepareDraw(camera);
      carManager.prepareDraw(camera);
      regionView.prepareDraw(camera, sceneManager.renderer);
    });
  } catch (err) {
    console.error('Could not photograph the town:', err);
    return null;
  } finally {
    guides.forEach((guide, i) => { guide.visible = shown[i]; });
  }
}

function exportCart(): void {
  if (!gameClient?.exportTowns) return;
  const own = new Set(gameClient.ownedTownIds?.() ?? []);
  const towns = (worldState?.cities ?? []).filter(town => own.has(town.cityId))
    .map(town => ({ id: town.cityId, name: town.name, detail: `${town.population.toLocaleString()} residents` }));
  if (!towns.length) {
    footerIndicator.toast('You have no towns to export', 3000);
    return;
  }
  const current = towns.find(town => town.id === cityState?.id)?.id ?? null;
  const photo = current ? photographTown(768) : null;
  const photoFor = (ids: string[]) => current && ids.includes(current) ? photo : null;
  const modules = () => Promise.all([import('./cart/townCart.js'), import('./cart/cover.js')]);
  // The preview's map stays as it was when first drawn; exporting takes the towns as they are then.
  const labels = new Map<string, Promise<TownCartLabel>>();
  const preview = async (ids: string[], frame: FrameStyle | null) => {
    const [{ labelTownCart }, { drawTownCover }] = await modules();
    const key = ids.join();
    let label = labels.get(key);
    if (!label) labels.set(key, label = labelTownCart(gameClient.exportTowns!(ids)));
    return drawTownCover(await label, photoFor(ids), frame).canvas;
  };
  townCartDialog.showExport(towns, photo ? current : null, preview, async (ids, style) => {
    const records = gameClient.exportTowns!(ids);
    const [{ packTownCart, townCartName }, { drawTownCover, toPng }] = await modules();
    const cart = await packTownCart(records, async (label) => {
      const { canvas, frame } = drawTownCover(label, photoFor(ids), style);
      return { png: await toPng(canvas), frame };
    });
    const filename = `${townCartName(records)}.cart.png`;
    if (desktop) {
      if (!await desktop.saveCart(filename, cart)) return false;
    } else {
      const url = URL.createObjectURL(new Blob([cart as BlobPart], { type: 'image/png' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    }
    footerIndicator.toast(`Saved ${filename}`, 4000);
    return true;
  });
}

function pickCartFile(): Promise<Uint8Array | null> {
  if (desktop) return desktop.openCart();
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.png,image/png';
    input.oncancel = () => resolve(null);
    input.onchange = () => {
      const file = input.files?.[0];
      if (file) file.arrayBuffer().then(data => resolve(new Uint8Array(data)), reject);
      else resolve(null);
    };
    input.click();
  });
}

async function importCart(): Promise<void> {
  try {
    const file = await pickCartFile();
    if (!file) return;

    // Check if the chosen .cart.png is an Era/Building DLC cart first.
    let isDlcCart = false;
    try {
      const bundle = await readCartBundle(file);
      isDlcCart = bundle.manifest.kind === 'dlc' || 'pack.json' in bundle.files;
    } catch {
      // Fall through to readTownCart so it surfaces the user-facing CartError message.
    }
    if (isDlcCart) {
      const mounted = await dlcManager.mountCartBytes(file, true);
      await saveInstalledDlcCart(mounted.id, file);
      gameMenu.hide();
      return;
    }

    if (!gameClient?.importTowns) return;
    const { readTownCart } = await import('./cart/townCart.js');
    const records = await readTownCart(file);
    gameMenu.hide();
    townCartDialog.showImport(records.map(({ city, residents }) => ({
      name: city.name,
      detail: `${getSite(city.siteId)?.name ?? 'No Earth site'} · ${residents.length.toLocaleString()} residents`,
      holder: gameClient.landHolder?.(city) ?? null,
    })), async (chosen) => {
      if (cityState) {
        await gameClient.leave(playerId);
        closeCity();
      }
      const { imported, skipped } = gameClient.importTowns!(chosen.map(i => records[i]), currentPlayerName, playerId);
      footerIndicator.toast([
        imported.length ? `Added ${imported.length === 1 ? '1 town' : `${imported.length} towns`} to your map` : 'No towns were added',
        skipped.length ? `Land taken: ${skipped.join(', ')}` : '',
      ].filter(Boolean).join('. '), 5000);
      return true;
    });
  } catch (err) {
    console.error('Cart import failed:', err);
    townCartDialog.showError(err);
  }
}

// --- Desktop app ---
let desktop: DesktopBridge | null = null;
const desktopReady = __DESKTOP_BUILD__
  ? connectDesktop({
    onOpenUrl: (url) => {
      const invite = parseInvite(url);
      if (!invite) {
        footerIndicator.toast('That CityZen link is not valid', 4000);
      } else if (invite.worldId !== P2P_WORLD || invite.cityId) {
        void joinWorld(invite);
      }
    },
    onBeforeQuit: async () => {
      await gameClient?.flush?.();
    },
    }).then(bridge => {
      desktop = bridge;
      return bridge;
    })
  : Promise.resolve(null);

// --- Options Panel ---
/** The cell lines show in the map view, and in street view only while building. */
function gridShown(options: GameOptions): boolean {
  return options.showGrid && (!exploreMode.isActive() || exploreMode.isBuilding());
}

/** Shows the build menus as an era has them, and puts down a tool it lacks. */
function syncBuildMenus(culture: CultureConfig): void {
  const selected = buildMode.getSelectedType();
  if (selected && !isBuildingAllowedInCulture(selected, culture)) setToolMode('pointer');
  toolbar.setCulture(culture);
  buildTools.setCulture(culture);
  utilityLayerEditor.setCulture(culture);
}

/**
 * Moves the player's own towns to the active era. While the chosen era's cart is still loading the
 * game runs as Modern: the towns keep the era they were saved with, rather than being modernised.
 */
function syncTownEra(culture: CultureConfig, chosenId = optionsPanel.getOptions().cultureId, targetCityId?: string): void {
  if (culture.id === chosenId) gameClient?.setCulture?.(culture, targetCityId);
}

/**
 * Give the land a town's climate: the one it was founded with or, for a town from before climates
 * were saved, its era's. Returns whether the land has to be drawn again.
 */
function showClimate(city: CityState): boolean {
  // Resolved again because the town may be another player's.
  const climate = city.climate ? resolveClimate(city.climate) : climateAt(resolveTownCulture(city.cultureId), city.siteId);
  weatherSystem.setClimate(climate, getCropSeason(city.clock.gameDay));
  ocean.setClimate(climate);
  setSnowCover(climate.snowCover);
  return setLandClimate(climate);
}

/** Bring the land on screen up to date after its town, or its town's DLC, has changed. */
function refreshClimate(): void {
  if (!cityState) return;
  const own = gameClient?.getTownState?.(cityState.id);
  if (own?.climate) cityState.climate = own.climate;
  if (!showClimate(cityState)) return;
  setSite(cityState.siteId, cityState.grid, cityState.tile);
  cityRenderer.syncState(cityState);
}

function applyOptions(options: GameOptions, reason?: OptionsChangeReason): void {
  const effects = optionsEffects(reason);
  if (effects.grid) gridHelper.visible = gridShown(options);
  if (effects.toasts) messageManager.setToastsEnabled(options.showToasts);
  if (effects.streetLook) sceneManager.streetLook = options.streetLook;

  const activeCulture = effects.culture ? setActiveCulture(options.cultureId) : getActiveCulture();
  if (effects.culture) {
    const targetCityId = reason?.cultureChanged && cityState && !isReadOnlyCity && cityState.ownerId === playerId ? cityState.id : undefined;
    syncTownEra(activeCulture, options.cultureId, targetCityId);
    refreshClimate();
    resourceBar.setCulture(activeCulture);
    syncBuildMenus(activeCulture);
  }

  if (effects.traffic) {
    const eraRules = cityState?.eraRules ?? activeCulture.rules;
    const road = options.showCars && (eraRules?.roadVehicles ?? true);
    const boats = options.showCars && (eraRules?.boats ?? true);
    carManager.setEnabled(road);
    carManager.setMaxCars(options.maxCars);
    regionView.setTraffic(road, options.maxCars);
    boatManager.setEnabled(boats);
    boatManager.setMaxBoats(Math.max(0, Math.round(options.maxCars * 0.7)));
    trainManager.setEnabled(options.showCars && (eraRules?.railTraffic ?? true));
  }

  if (effects.look) {
    const look = { style: options.cityStyle, skyline: options.skyline / 100, crossings: options.crossings, trees: options.trees };
    cityRenderer.setLook(look);
    regionView.setLook(look);
  }
  if (effects.trees) setTreesVisible(options.trees);
  if (effects.terrain) { setTerrainRelief(options.terrainRelief); refreshHeightField(); }
  if (effects.historicalSymbols) {
    setHistoricalSymbolsSetting(options.historicalSymbols);
    cityRenderer.setHistoricalSymbols(options.historicalSymbols);
  }
  if (effects.buildStyle) buildMode.setStyle(options.cityStyle);
  if (effects.camera) cameraController.setView(options.cameraView);
  if (effects.dayCycle) dayCycle.setSource(options.dayCycle);
  if (effects.headlights) CarLights.dayHeadlights = options.dayHeadlights;
  if (effects.cameraSpeed) cameraController.setPanSpeed(options.cameraSpeed);

  // gameClient may not be ready during initial OptionsPanel construction.
  if (effects.money) {
    gameClient?.setUnlimitedMoney(options.unlimitedMoney, playerId);
    syncAutoMaintenance();
    resourceBar.setUnlimitedMoney(options.unlimitedMoney);
    buildMode.setUnlimitedMoney(options.unlimitedMoney);
  }
  if (effects.shadows) sceneManager.renderer.shadowMap.enabled = options.shadowsEnabled;
  if (effects.post) sceneManager.post.enabled = options.postEffects;
  if (effects.resolution) sceneManager.setAdaptiveResolution(options.adaptiveResolution);

  if (effects.sound) {
    soundManager.setEnabled(options.soundEnabled);
    soundManager.setMasterVolume(options.masterVolume / 100);
    soundManager.setMusicVolume(options.musicVolume / 100);
    soundManager.setSfxVolume(options.sfxVolume / 100);
    soundManager.setAmbienceVolume(options.ambienceVolume / 100);
    soundManager.setMusicEnabled(options.musicEnabled);
    soundManager.setSfxEnabled(options.sfxEnabled);
    soundManager.setAmbienceEnabled(options.ambienceEnabled);
    soundControl.sync(options);
  }
}

const townPlanner = new TownPlannerPanel(uiRoot, async (settings) => {
  const built = await gameClient.generateTown(settings, playerId);
  if (built && cityState) cameraController.frameCity(cityState);
  return built;
}, () => worldState, () => firstCityGuide.plannerChanged());

const maintenancePanel = new MaintenancePanel(uiRoot, async (categories, budget, modernize) => {
  const result = await gameClient.autoMaintain(categories, budget, modernize, playerId);
  // The panel has already closed, so a failure is reported here too.
  footerIndicator.toast(result.success
    ? `Work has started: ${formatMoney(result.cost ?? 0)} spent`
    : result.error ?? 'The work could not be started', 3500);
}, syncAutoMaintenance);

// --- Exploring holds the towns still ---
// While the player explores, their towns stop growing, building and maintaining themselves (and
// the AI mayor stops planning), so the frame time goes to the trip. Building from a trip lets the
// towns go on, and so does leaving the game alone for a while: the city lives on while nobody plays.
/** Real seconds without any input after which the towns go on while exploring. */
const EXPLORE_IDLE_RESUME_S = 60;
let lastInputAt = performance.now();
for (const type of ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart'] as const) {
  window.addEventListener(type, () => { lastInputAt = performance.now(); }, { capture: true, passive: true });
}
/** Whether the towns are held still now, and the connection that was told so. */
let townsSuspended = false;
let suspendedClient: CityConnection | null = null;
let suspensionExplained = false;

function syncTownSuspension(now: number): void {
  const idle = now - lastInputAt >= EXPLORE_IDLE_RESUME_S * 1000;
  const suspend = exploreMode.isActive() && !exploreMode.isBuilding() && !idle;
  if (suspend === townsSuspended && gameClient === suspendedClient) return;
  const started = suspend && !townsSuspended;
  townsSuspended = suspend;
  suspendedClient = gameClient ?? null;
  gameClient?.setSimulationSuspended?.(suspend);
  document.body.classList.toggle('towns-suspended', suspend);
  if (!started) return;
  agentPanel.holdAutopilot();
  if (!suspensionExplained && gameClient?.setSimulationSuspended) {
    suspensionExplained = true;
    footerIndicator.toast('Your towns rest while you explore', 3000);
  }
}

/** The built-in Auto maintain settings in force, which the AI mayor is told about. */
let appliedAutoMaintenance: AutoMaintenanceSchedule | null = null;

/** Share of the treasury Auto maintain may spend per run beneath the AI mayor, when the player hasn't set it up. */
const AUTOPILOT_BACKGROUND_SHARE = 0.3;
/** Each town's AI administration and its group chat. */
const townHalls = new TownHalls();
/** A local language model that advises on the player's towns, or runs them with Auto maintain beneath it. */
const agentPanel = new AgentPanel(uiRoot, {
  ids: () => gameClient?.ownedTownIds?.() ?? [],
  state: id => gameClient?.getTownState?.(id) ?? null,
  command: (id, op, args) => gameClient?.runTownCommand?.(id, op, args) ?? { success: false, error: 'Only towns hosted in this browser can be run' },
  unlimitedMoney: () => optionsPanel.getOptions().unlimitedMoney,
  autoMaintain: cityId => autoMaintenanceFor(appliedAutoMaintenance, cityId)?.categories ?? null,
  suspended: () => townsSuspended,
  find: (id, what) => findShops(gameClient?.getTownState?.(id) ?? null, what),
}, {
  currentCityId: () => cityState && !isReadOnlyCity && gameClient?.getTownState?.(cityState.id) ? cityState.id : null,
  onAutopilotChange: () => syncAutoMaintenance(),
  toast: text => footerIndicator.toast(text, 3500),
  onThinking: what => cityChat.setThinking(what),
}, townHalls);

let autoStuntAbort: AbortController | null = null;

function toggleAutoStuntMode(): void {
  if (autoStuntAbort) {
    autoStuntAbort.abort();
    return;
  }
  if (buildMode.isStuntAreaSelected()) {
    setToolMode('pointer');
    return;
  }
  if (isReadOnlyCity || !cityState || !gameClient) {
    footerIndicator.toast('Read-only view — owner is offline', 2500);
    return;
  }
  if (!agentPanel.hasModel()) {
    footerIndicator.toast('Load a local AI model in AI mayor first', 3500);
    agentPanel.show();
    return;
  }
  if (utilityLayerEditor.getLayer() !== 'surface') {
    setActiveLayer('surface');
  }
  setToolMode('build');
  toolbar.setActive(null);
  buildMode.selectStuntArea();
  toolbar.setAutoStuntSelecting(true);
  utilityLayerEditor.setActiveTool('build', null);
  cityRenderer.highlightZones(false);
  footerIndicator.toast('Drag an area on empty lots for the AI stunt course', 3500);
}

async function runAutoStunt(area: StuntArea): Promise<void> {
  if (autoStuntAbort) {
    autoStuntAbort.abort();
    return;
  }
  if (isReadOnlyCity || !cityState || !gameClient) {
    setToolMode('pointer');
    footerIndicator.toast('Read-only view — owner is offline', 2500);
    return;
  }
  if (!agentPanel.hasModel()) {
    setToolMode('pointer');
    footerIndicator.toast('Load a local AI model in AI mayor first', 3500);
    agentPanel.show();
    return;
  }

  const targetCityId = cityState.id;
  const unlimitedMoney = optionsPanel.getOptions().unlimitedMoney;
  const survey = surveyStuntSites(cityState, unlimitedMoney, area);
  if (survey.sites.length === 0) {
    // Keep area-selection active so the player can immediately drag a larger or clearer zone.
    footerIndicator.toast(`Draw a larger area with at least ${MIN_STUNT_PIECES} connected empty lots`, 3500);
    return;
  }
  if (!unlimitedMoney && survey.maxAffordablePieces < MIN_STUNT_PIECES) {
    setToolMode('pointer');
    footerIndicator.toast('Not enough funds to build a stunt course', 3000);
    return;
  }

  setToolMode('pointer');
  const own = autoStuntAbort = new AbortController();
  toolbar.setAutoStuntBusy(true);
  footerIndicator.toast(`AI is designing a stunt course for your ${area.w}×${area.d} area…`, 4000);

  const areaTargetPieces = Math.min(
    MAX_STUNT_PIECES,
    survey.maxAffordablePieces,
    Math.max(8, Math.round(survey.totalEmptyLots * 0.6)),
  );

  try {
    const compiled = await agentPanel.useModel('Designing a stunt course…', async (engine, lent) => {
      const signal = AbortSignal.any([own.signal, lent]);
      const firstMessages = stuntMessages(survey);
      let raw = await engine.complete(firstMessages, { schema: STUNT_PLAN_SCHEMA, maxTokens: 900, signal });
      let parsed = parseStuntPlan(raw);

      const snapshot = cityState && cityState.id === targetCityId ? cityState : null;
      if (!snapshot) throw new Error('City changed while designing the stunt course');

      let track = parsed.plan
        ? compileStuntPlan(parsed.plan, survey, snapshot, unlimitedMoney)
        : null;

      // Give the local model one follow-up turn if its first plan hit obstacles or was invalid.
      if (!track || (track.problems.length > 0 && track.pieces.length < Math.min(10, areaTargetPieces))) {
        const fallbackTrack = track ?? {
          name: 'AI Stunt Course',
          summary: '',
          site: survey.sites[0],
          pieces: [],
          totalCost: 0,
          problems: parsed.problems,
        };
        const followUp = stuntFollowUp(firstMessages, raw, fallbackTrack, parsed.problems);
        raw = await engine.complete(followUp, { schema: STUNT_PLAN_SCHEMA, maxTokens: 900, signal });
        const retryParsed = parseStuntPlan(raw);
        if (retryParsed.plan) {
          const retryTrack = compileStuntPlan(retryParsed.plan, survey, snapshot, unlimitedMoney);
          if (!track || retryTrack.pieces.length >= track.pieces.length) {
            parsed = retryParsed;
            track = retryTrack;
          }
        }
      }

      if (!track || track.pieces.length === 0) {
        const seedPlan = {
          name: parsed.plan?.name ?? 'AI Stunt Course',
          summary: parsed.plan?.summary ?? 'A stunt track woven through empty lots.',
          siteId: survey.sites[0].id,
          segments: ['straight', 'straight', 'climb'] as const,
        };
        track = compileStuntPlan({ ...seedPlan, segments: [...seedPlan.segments] }, survey, snapshot, unlimitedMoney);
      }

      if (track.pieces.length < Math.min(12, areaTargetPieces)) {
        track = extendStuntTrackOnEmptyLots(
          track,
          parsed.plan?.segments ?? [],
          survey,
          snapshot,
          unlimitedMoney,
          areaTargetPieces,
        );
      }

      return track;
    });

    if (own.signal.aborted) return;
    if (isReadOnlyCity || !cityState || !gameClient || cityState.id !== targetCityId) {
      footerIndicator.toast('City changed before the stunt course could be built', 3000);
      return;
    }
    if (compiled.pieces.length === 0) {
      footerIndicator.toast('Could not fit a stunt course on the available empty lots', 3500);
      return;
    }

    let placed = 0;
    let spent = 0;
    for (const piece of compiled.pieces) {
      if (own.signal.aborted || !cityState || cityState.id !== targetCityId) break;
      const liveCheck = canPlaceBuilding(
        cityState.grid,
        piece.position,
        piece.type,
        cityState.resources,
        unlimitedMoney,
        cityState.buildings,
      );
      if (!liveCheck.valid) break;
      await gameClient.placeBuilding(piece.position, piece.type, playerId, undefined, undefined, piece.heading);
      placed++;
      spent += piece.cost;
    }

    if (placed === 0) {
      footerIndicator.toast('Could not place stunt pieces on the empty lots', 3500);
      return;
    }

    const start = compiled.pieces[0].position;
    if (!exploreMode.isActive()) {
      cameraController.lookAt((start.x + 0.5) * CELL_SIZE, (start.z + 0.5) * CELL_SIZE);
    }
    const costNote = unlimitedMoney ? '' : ` · ${formatMoney(spent)}`;
    footerIndicator.toast(`Built "${compiled.name}" (${placed} pieces${costNote})`, 4500);
  } catch (err) {
    if (own.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      footerIndicator.toast('Auto stunt cancelled', 2000);
    } else {
      const msg = err instanceof Error ? err.message : String(err);
      footerIndicator.toast(`Auto stunt failed: ${msg}`, 4000);
    }
  } finally {
    if (autoStuntAbort === own) autoStuntAbort = null;
    toolbar.setAutoStuntBusy(false);
  }
}
/** The town hall's group chat, at the side of the game: its members think out loud there, and the player joins in. */
const cityChat = new CityChatPanel(uiRoot, townHalls, {
  currentTown: () => cityState && !isReadOnlyCity && gameClient?.getTownState?.(cityState.id) ? { id: cityState.id, name: cityState.name } : null,
  hasModel: () => agentPanel.hasModel(),
  say: (cityId, text) => agentPanel.say(cityId, text),
  settle: (cityId, messageId, accept) => agentPanel.settle(cityId, messageId, accept),
  openMayor: () => agentPanel.show(),
  show: (x, z) => {
    if (exploreMode.isActive()) footerIndicator.toast('Leave explore mode to look around the map', 3000);
    else cameraController.lookAt((x + 0.5) * CELL_SIZE, (z + 0.5) * CELL_SIZE);
  },
}, { unread: count => secondaryToolbar.setChatUnread(count), shown: open => secondaryToolbar.setChatOpen(open) });

function syncAutoMaintenance(): void {
  if (!gameClient) return;
  const unlimitedMoney = optionsPanel.getOptions().unlimitedMoney;
  maintenancePanel.adoptShared(gameClient.ownedTownIds?.() ?? []);
  const towns = maintenancePanel.getAutomatic(unlimitedMoney);
  // Under the AI mayor's autopilot, Auto maintain keeps running beneath it (with its defaults in
  // towns the player hasn't turned it on for), unless the player lets the AI run the towns alone.
  const autopilot = agentPanel.isAutopilot();
  const schedule: AutoMaintenanceSchedule | null = !autopilot ? { towns }
    : !agentPanel.keepsAutoMaintain() ? null
    : { towns, others: { categories: DEFAULT_MAINTENANCE_CATEGORIES, modernize: true, budgetShare: AUTOPILOT_BACKGROUND_SHARE, unlimitedMoney } };
  appliedAutoMaintenance = schedule;
  gameClient.setAutoMaintenance(schedule);
  // Draw the labels again on the next frame.
  labelledWorld = null;
}

const optionsPanel = new OptionsPanel(uiRoot, applyOptions);
optionsPanel.onExpandTownSize = async (targetSize) => {
  if (!cityState || isReadOnlyCity || !gameClient?.expandCitySize) return;
  const res = await gameClient.expandCitySize(cityState.id, targetSize);
  if (!res.success) {
    footerIndicator.toast(res.error || 'Could not enlarge town', 4000);
    return;
  }
  footerIndicator.toast(`Enlarged ${cityState.name} to ${targetSize}×${targetSize}!`, 3500);
};
const streetAtelier = new StreetAtelier(uiRoot, async (naming, cityId) => {
  if (isReadOnlyCity || !cityState || cityState.id !== cityId) return { success: false, error: 'The active city changed. Reopen Street Atelier.' };
  const result = await gameClient.setStreetNames(naming, playerId);
  if (result.success && cityState?.id === cityId) { cityState.streetNaming = naming; cityRenderer.syncState(cityState); footerIndicator.toast('Your streets have new names', 2500); }
  return result;
});
const modelGallery = new ModelGallery(uiRoot, () => gameMenu.show(), () => {
  const activeCulture = resolveTownCulture(cityState?.cultureId);
  const effectiveNaming = resolveCultureStreetNaming(cityState?.streetNaming, activeCulture);
  const streets = cityState ? collectStreets(cityState.buildings, effectiveNaming) : [];
  const fallbackX = effectiveNaming ? generatedStreetName('x:0:0', effectiveNaming.theme, effectiveNaming.seed, effectiveNaming.custom) : 'Your street';
  const fallbackZ = effectiveNaming ? generatedStreetName('z:0:0', effectiveNaming.theme, effectiveNaming.seed, effectiveNaming.custom) : 'Your avenue';
  return [streets.find(s => s.axis === 'x')?.name ?? fallbackX, streets.find(s => s.axis === 'z')?.name ?? fallbackZ];
});

const dlcManager = new DLCManager({
  addGalleryModels: models => modelGallery.addModels(models),
  removeGalleryModels: dlcId => modelGallery.removeModelsByDLC(dlcId),
  notify: msg => footerIndicator.toast(msg, 3000),
});
const cartsMounted: Promise<void>[] = [
  dlcManager.start(),
  loadInstalledDlcCarts()
    .then(async stored => {
      for (const item of stored) {
        try {
          await dlcManager.mountCartBytes(item.bytes, false);
        } catch (err) {
          console.warn(`Could not restore installed DLC "${item.id}":`, err);
        }
      }
    })
    .catch(() => { /* IndexedDB unavailable */ }),
];
if (import.meta.env.DEV) {
  cartsMounted.push(fetch('/__dev_dlc/manifest.json')
    .then(res => (res.ok ? (res.json() as Promise<PngCartDLC[]>) : []))
    .then(async dlcs => {
      for (const dlc of dlcs) {
        await dlcManager.mount(dlc, false);
      }
    })
    .catch(() => { /* dev DLC middleware unavailable */ }));
}
// With every cart in, the active era is the real one, even if the saved one's cart is gone.
cartsReady = Promise.allSettled(cartsMounted).then(() => {
  syncTownEra(getActiveCulture(), getActiveCulture().id);
  refreshClimate();
});
onActiveCultureChanged(active => {
  resourceBar.setCulture(active);
  syncBuildMenus(active);
  syncTownEra(active);
  carManager.clear();
  boatManager.clear();
  if (cityState) {
    applyCultureToCity(cityState, active);
    cityState.streetNaming = applyCultureStreetNaming(cityState.streetNaming, active);
    cityRenderer.syncState(cityState);
    resourceBar.update(cityState.resources, cityState);
    refreshCityHistory(cityState);
    // Open panels show prices, which are in the era's money.
    if (financePanel.isVisible()) financePanel.update(cityState);
    if (buildingCard.isVisible()) buildingCard.refresh(cityState, cityRenderer.getUtilityReport());
    busLineEditor.refresh(cityState);
    refreshConnectionPoints(cityState);
  }
});

// --- ESC key handler ---
window.addEventListener('keydown', (e) => {
  if (pascalEditor.isOpen() || e.code !== 'Escape' || cityAdvisor.isOpen() || streetAtelier.isVisible()) return;

  if (busLineEditor.isOpen()) {
    busLineEditor.close();
  } else if (shareModal.isVisible()) {
    shareModal.hide();
  } else if (maslowPanel.isVisible()) {
    maslowPanel.hide();
  } else if (financePanel.isVisible()) {
    financePanel.hide();
  } else if (townPlanner.isVisible()) {
    townPlanner.hide();
  } else if (maintenancePanel.isVisible()) {
    maintenancePanel.hide();
  } else if (agentPanel.isVisible()) {
    agentPanel.hide();
  } else if (optionsPanel.isVisible()) {
    optionsPanel.hide();
    gameMenu.show();
  } else if (townCartDialog.isVisible()) {
    townCartDialog.hide();
  } else if (gameMenu.isVisible()) {
    gameMenu.hide();
  } else if (secondaryToolbar.isExploreOpen()) {
    secondaryToolbar.setExploreOpen(false);
  } else if (exploreMode.isWheelOpen()) {
    exploreMode.closeWheel();
  } else if (exploreMode.isMapOpen()) {
    exploreMode.closeMap();
  } else if (exploreMode.isShopping()) {
    exploreMode.closeShop();
  } else if (exploreMode.isBuilding()) {
    // Esc puts down what is in hand first; with nothing left, the trip carries on.
    if (buildMode.isMoving()) finishMoveMode(buildMode.getMovingBuilding());
    else if (buildingCard.isVisible()) {
      buildingCard.hide();
      cityRenderer.setSelectedBuilding(null);
    } else if (buildMode.getSelectedType() || buildMode.getToolMode() === 'bulldoze') setToolMode('pointer');
    else if (!toolbar.close()) setExploreBuilding(false);
  } else if (exploreMode.isActive() || explorePicking) {
    stopExploring(true);
  } else if (buildMode.isMoving()) {
    finishMoveMode(buildMode.getMovingBuilding());
  } else if (buildingCard.isVisible()) {
    buildingCard.hide();
    cityRenderer.setSelectedBuilding(null);
  } else if (cityState) {
    if (terrainEditor.isActive() || buildMode.getSelectedType() || buildMode.getToolMode() === 'bulldoze') {
      setToolMode('pointer');
    } else if (utilityLayerEditor.getLayer() !== 'surface') {
      setActiveLayer('surface');
    } else if (!toolbar.close()) {
      gameMenu.show();
    }
  }
});

// --- Terrain Editor shortcuts: [ / ] brush size, Ctrl+Z / Cmd+Z undo ---
window.addEventListener('keydown', (e) => {
  if (!terrainEditor.isActive()) return;
  const el = e.target as HTMLElement | null;
  if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.code === 'KeyZ') {
    e.preventDefault();
    terrainEditor.undo();
    return;
  }
  if (!e.ctrlKey && !e.metaKey && !e.altKey) {
    if (e.code === 'BracketLeft') {
      e.preventDefault();
      terrainEditor.stepRadius(-1);
    } else if (e.code === 'BracketRight') {
      e.preventDefault();
      terrainEditor.stepRadius(1);
    }
  }
});

// --- Gameplay shortcuts: Space = pause/resume, 1-3 = speed, B = bulldoze ---
let speedBeforePause = 1;
window.addEventListener('keydown', (e) => {
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  const el = e.target as HTMLElement | null;
  if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
  if (pascalEditor.isOpen() || !cityState || !gameClient || cityAdvisor.isOpen() || shareModal.isVisible() || townCartDialog.isVisible() || gameMenu.isVisible() || optionsPanel.isVisible() || townPlanner.isVisible() || maintenancePanel.isVisible() || agentPanel.isVisible() || streetAtelier.isVisible()) return;

  // In a shop or on the map, the keys are the gallery's or the map's.
  if (exploreMode.isShopping() || exploreMode.isMapOpen() || exploreMode.isWheelOpen()) return;
  const exploreKey = ({ KeyC: 'drive', KeyG: 'walk', KeyH: 'fly', KeyN: 'boat', KeyJ: 'ride', KeyT: 'train', KeyP: 'horse' } as const)[e.code as 'KeyC'];
  if (exploreKey && !(e.code === 'KeyC' && exploreMode.isActive() && exploreMode.getKind() === 'swim')) {
    toggleExplore(exploreKey);
    return;
  }
  // Explore mode owns the movement keys (Space brakes or jumps, V switches camera).
  // Parked to build, the build shortcuts work again, but B and V still belong to the trip.
  const tripKey = exploreMode.isActive() && (!exploreMode.isBuilding() || e.code === 'KeyB' || e.code === 'KeyV');
  if (tripKey && e.code !== 'Digit1' && e.code !== 'Digit2' && e.code !== 'Digit3') return;

  if (e.code === 'Space' && !el?.closest('button, select')) {
    if (isReadOnlyCity) return;
    e.preventDefault();
    const current = cityState.clock?.speed ?? 1;
    if (current > 0) {
      speedBeforePause = current;
      gameClient.setGameSpeed(0, playerId);
    } else {
      gameClient.setGameSpeed(speedBeforePause, playerId);
    }
  } else if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3') {
    if (isReadOnlyCity) return;
    gameClient.setGameSpeed(Number(e.code.slice(-1)), playerId);
  } else if (e.code === 'KeyV') {
    footerIndicator.toast(`${CAMERA_VIEWS[optionsPanel.nextCameraView()].label} view`);
  } else if (e.code === 'KeyB') {
    if (isReadOnlyCity) return;
    setToolMode(buildMode.getToolMode() === 'bulldoze' ? 'pointer' : 'bulldoze');
  } else if (buildMode.supportsActiveRoadElevation() && !isReadOnlyCity) {
    if (e.code === 'PageUp' || e.code === 'BracketRight') {
      e.preventDefault();
      buildMode.stepRoadElevation(1);
    } else if (e.code === 'PageDown' || e.code === 'BracketLeft') {
      e.preventDefault();
      buildMode.stepRoadElevation(-1);
    } else if (e.code === 'Digit0' || e.code === 'Home') {
      e.preventDefault();
      buildMode.setRoadElevation(0);
    }
  } else if (e.code === 'KeyL') {
    const next = utilityLayerEditor.cycleLayer();
    footerIndicator.toast(`${next === 'surface' ? 'Surface' : next[0].toUpperCase() + next.slice(1)} layer`);
  } else if (e.code === 'KeyR' && (buildMode.getToolMode() === 'build' || buildMode.isMoving())) {
    buildMode.rotateSelection();
  } else if (e.code === 'KeyM' && buildingCard.isVisible() && !isReadOnlyCity) {
    const id = buildingCard.getBuildingId();
    const target = id ? cityState.buildings.find(b => b.id === id) : undefined;
    if (target) beginMoveBuilding(target);
  }
});

// --- Show world map helper ---
function showWorldMap(): void {
  firstCityGuide.stop();
  keepViewOnArrival = false;
  pascalEditor.setCity(null);
  stopExploring();
  cityAdvisor.hide();
  buildingCard.hide();
  cityRenderer.setSelectedBuilding(null);
  unhappyCityId = null;
  // No city on screen any more: drop the active tool and hide the HUD
  setToolMode('pointer');
  setInCity(false);
  worldMap.show();
}

// --- Game loop ---
let lastTime = performance.now();
let cardRefreshTimer = 0;
let roadCount = 0;
let roadCountSource: PlacedBuilding[] | null = null;
let roadCountLength = -1;
let parkCount = 0;
let soundWaterFrame = 0;
let soundNearWater = 0;

let placementFocusKey = '';

/** While placing or moving a service building, show its whole series' radii. */
function syncPlacementFocus(): void {
  const moving = buildMode.getMovingBuilding();
  const type = moving?.type ?? (buildMode.getToolMode() === 'build' ? buildMode.getSelectedType() : null);
  const key = `${type ?? ''}:${moving?.id ?? ''}`;
  if (key === placementFocusKey) return;
  placementFocusKey = key;
  cityRenderer.setPlacementFocus(type, moving?.id ?? null);
}

/**
 * `now` is the frame's own time, not the time this code gets to run. That varies with
 * whatever the page did just before, and measuring by it makes everything that moves
 * jump ahead and fall back, even at a full frame rate.
 */
function gameLoop(now = performance.now()): void {
  requestAnimationFrame(gameLoop);

  // Clamp so a backgrounded tab doesn't come back with one giant step
  const deltaTime = Math.min(Math.max(0, now - lastTime) / 1000, 0.1);
  lastTime = now;

  if (modelGallery.isVisible()) {
    modelGallery.update(deltaTime);
    return;
  }

  syncTownSuspension(now);
  exploreMode.setHour(dayCycle.hour);
  if (exploreMode.isActive()) exploreMode.update(deltaTime, cityRenderer.getOperatingCity());
  else cameraController.update(deltaTime);
  ocean.update(deltaTime, sceneManager.camera, lighting, sceneManager.renderer);
  updateTerrainWater(deltaTime, ocean.isVisible());
  // Paused, the sky's own clock stands still with everything else.
  dayCycle.update(deltaTime, cityState?.clock ?? null);
  const underwater = exploreMode.isActive() ? exploreMode.underwaterState() : { active: false, depth: 0 };
  const weatherIndoors = exploreMode.isActive() && exploreMode.indoorsKey() !== null;
  weatherCtx.camera = sceneManager.camera;
  weatherCtx.focusTarget = cameraController.getTarget();
  weatherCtx.closeness = sceneManager.getCloseness();
  weatherCtx.night = dayCycle.night;
  weatherCtx.golden = dayCycle.golden;
  weatherCtx.season = cityState ? getCropSeason(cityState.clock.gameDay) : 'spring';
  const activeCulture = getActiveCulture();
  const cultureUnderwater = resolveCultureEnvironment(activeCulture).mode === 'underwater';
  weatherCtx.indoors = weatherIndoors || underwater.active || cultureUnderwater;
  weatherSystem.update(deltaTime, weatherCtx, dayCycle.sunDir);
  const weatherParams = weatherSystem.getParams();
  skyBirdsCtx.camera = sceneManager.camera;
  skyBirdsCtx.focusTarget = cameraController.getTarget();
  skyBirdsCtx.closeness = weatherCtx.closeness;
  skyBirdsCtx.night = weatherCtx.night;
  skyBirdsCtx.golden = weatherCtx.golden;
  skyBirdsCtx.indoors = weatherCtx.indoors;
  skyBirdsCtx.rainIntensity = weatherParams.rainIntensity;
  skyBirdsCtx.dustIntensity = weatherParams.dustIntensity;
  skyBirdsCtx.sunDir = dayCycle.sunDir;
  skyBirdsCtx.paused = cityState?.clock?.speed === 0;
  skyBirds.update(deltaTime, skyBirdsCtx);
  setGroundMoisture(landClimate().moisture + weatherSystem.getParams().rainIntensity * 0.65);
  setRoadWetness(weatherSystem.getParams().rainIntensity);
  const surfaceAt = exploreMode.getPosition();
  surfacePilot.update(deltaTime, (cityRenderer.getOperatingCity() ?? cityState)?.id ?? null,
    surfaceAt && exploreMode.indoorsKey() === null
      ? { ...surfaceAt, yaw: exploreMode.getHeading(), kind: exploreMode.getKind() ?? '', track: exploreMode.getGroundTrack() } : null,
    weatherSystem.getParams().rainIntensity);
  lighting.setWeather(weatherSystem.getLightingSnapshot());
  lighting.setUnderwater(underwater.active, underwater.depth);
  sceneManager.setWeatherFog(weatherSystem.getParams().fogDensity, weatherIndoors || cultureUnderwater);
  lighting.setSky(dayCycle.sunDir, dayCycle.night, dayCycle.golden);
  sceneManager.setUnderwater(underwater.active, underwater.depth, dayCycle.night);
  underwaterEnvironment.update(deltaTime, dayCycle.hour, sceneManager.camera.position, activeCulture, {
    night: dayCycle.night,
    sunDir: dayCycle.sunDir,
    cameraSubmerged: underwater.active,
  });
  if (dayCycle.isNight !== isNight) setNightScenery(dayCycle.isNight);
  const time = formatHour(dayCycle.hour);
  if (time !== shownTime) secondaryToolbar.setTimeOfDay(shownTime = time);
  lighting.update(deltaTime);
  sceneManager.post.setNight(lighting.getNight());
  cityRenderer.setVisitor(exploreMode.getKind() === 'walk' ? exploreMode.getPosition() : null);
  cityRenderer.update(deltaTime, isNight);
  // Traffic, people and clicks stand on the roads as drawn: up on the bridge decks too.
  // Set here, outside the renderer: it builds the decks with its own ground swapped in.
  terrainEditor.tick(deltaTime);
  const deck = cityRenderer.getDeckGround();
  if (!terrainEditor.isActive() && getGround() !== deck) GridRaycaster.setGround(deck);
  // Paused (speed 0) freezes all simulated movement; camera/UI stay live
  const paused = cityState?.clock?.speed === 0;
  const focus = exploreMode.getPosition() ?? pendingExploreSession ?? (() => {
    const target = cameraController.getTarget();
    return { x: target.x / CELL_SIZE, z: target.z / CELL_SIZE };
  })();
  regionView.setDrawDistance(sceneManager.getDrawDistance() / CELL_SIZE);
  regionView.setOverview(!exploreMode.isActive());
  regionView.update(deltaTime, isNight, focus, paused);
  carManager.setNight(isNight);
  if (!paused) {
    carManager.update(deltaTime, cityRenderer.getOperatingCity(), cityState);
    if (!cityRenderer.isTransportView()) boatManager.update(deltaTime, cityRenderer.getOperatingCity());
    trainManager.update(deltaTime, cityRenderer.getOperatingCity());
    cityRenderer.updateRailCrossings(trainManager.getClosedCrossings(), deltaTime);
    if (cityState && isWarfareEnabled(cityState)) {
      const explorePos = exploreMode.isActive() ? exploreMode.getPosition() : null;
      const warEvents = stepWarfareRealTime(cityState, deltaTime, explorePos);
      if (warEvents.length) armyRenderer.spawnCombatEvents(warEvents);
    }
  }
  armyRenderer.sync(cityState, paused ? 0 : deltaTime, sceneManager.camera);
  const warEnabled = Boolean(cityState && isWarfareEnabled(cityState));
  utilityLayerEditor.setWarfareVisible(warEnabled);
  secondaryToolbar.setPlanTownVisible(!warEnabled);
  if (warEnabled && cityState?.warfare) {
    const hasEnemy = cityState.warfare.units.some(u => u.faction === 'enemy') || cityState.warfare.activeWar?.status === 'active';
    const hasCamp = cityState.warfare.enemyCamps.some(c => c.active);
    utilityLayerEditor.setWarfareAlert(hasEnemy ? 'alert' : hasCamp ? 'warn' : 'ok');
  }
  warfarePanel.update();
  // Region terrain and traffic must be available before placing the saved traveller.
  if (cityState && pendingExploreSession) exploreRestoreElapsed += deltaTime;
  const savedDx = cityState && pendingExploreSession ? Math.floor(pendingExploreSession.x / cityState.grid.length) : 0;
  const savedDz = cityState && pendingExploreSession ? Math.floor(pendingExploreSession.z / cityState.grid.length) : 0;
  const savedTileReady = (!savedDx && !savedDz) || regionView.exploreTile(savedDx, savedDz) !== null;
  // Not behind the loading screen either: the trip's glide down waits for the town to be shown.
  if (cityState && pendingExploreSession && !cityLoading.isVisible() && (savedTileReady || exploreRestoreElapsed >= 10)) {
    const session = pendingExploreSession;
    pendingExploreSession = null;
    // A trip carried over a border goes on at street level; one resumed on opening the game sinks into it.
    const glide = !carriedTrip;
    carriedTrip = false;
    if (exploreMode.restore(session, cityRenderer.getOperatingCity() ?? cityState, glide)) {
      if (utilityLayerEditor.getLayer() === 'transport') setActiveLayer('surface');
      setExplorePicking(null);
      mapInput.enabled = false;
      refreshExploreButton();
      if (buildOnArrival === cityState.id) setExploreBuilding(true);
    }
    buildOnArrival = null;
    saveExploreSession();
  }
  exploreSaveElapsed += deltaTime;
  if (exploreSaveElapsed >= 1) {
    exploreSaveElapsed = 0;
    if (exploreMode.isActive()) saveExploreSession();
  }
  if (cityState && buildingCard.isVisible()) {
    cardRefreshTimer += deltaTime;
    if (cardRefreshTimer >= 0.4) {
      cardRefreshTimer = 0;
      buildingCard.refresh(cityState, cityRenderer.getUtilityReport());
    }
  } else {
    cardRefreshTimer = 0;
  }
  buildMode.updatePreview(cityState);
  syncPlacementFocus();
  compassIndicator.update(cameraController.getRotationAngle());
  zoomControl.update();
  syncTerritoryControls();
  territoryControls.setViewHeight(sceneManager.getFrustumSize());
  const townsLabelled = townLabels.setViewHeight(sceneManager.getFrustumSize());
  territoryControls.setTownsLabelled(townsLabelled);
  connectionMarkers.setHidden(exploreMode.isActive() || explorePicking !== null);
  gridHelper.visible = gridShown(optionsPanel.getOptions());
  // The plot's outline is a map-view guide too.
  setBorderVisible(!exploreMode.isActive() || exploreMode.isBuilding());
  connectionMarkers.setCompact(townsLabelled);
  territoryControls.update(sceneManager.camera, canvas, connectionMarkers.locate(sceneManager.camera, canvas));
  connectionMarkers.update(canvas, territoryControls.getBoxes());
  townLabels.update(sceneManager.camera, canvas);

  syncBusLineOverlay();

  // Update sound system
  soundManager.updateZoom(sceneManager.getFrustumSize());
  if (cityState) {
    // Recount roads and parks only when the building list changes, not every frame
    if (cityState.buildings !== roadCountSource || cityState.buildings.length !== roadCountLength) {
      roadCountSource = cityState.buildings;
      roadCountLength = cityState.buildings.length;
      roadCount = cityState.buildings.filter(b => b.type.startsWith('road_')).length;
      parkCount = cityState.buildings.filter(b => (b.type as string) === 'park').length;
    }
    const exploring = exploreMode.isActive();
    // The shore search samples the map, so it runs a few times a second.
    if (exploring && ++soundWaterFrame % 20 === 0) soundNearWater = exploreMode.waterNearby();
    soundManager.updateEngine(exploring ? exploreMode.getEngine() : null);
    soundManager.setWaterGush(cityRenderer.waterGush());
    soundManager.updateScene({
      roads: paused ? 0 : roadCount,
      parks: parkCount,
      coast: !!getSite(cityState.siteId)?.coast,
      exploring,
      nearWater: exploring ? soundNearWater : 0,
    });
  }

  updateVehicleDoors(deltaTime);
  cityRenderer.setOverviewZoom(sceneManager.getFrustumSize(), exploreMode.isActive());
  cityRenderer.prepareDraw(sceneManager.camera);
  carManager.prepareDraw(sceneManager.camera);
  regionView.prepareDraw(sceneManager.camera, sceneManager.renderer);
  sceneManager.render();
  perfHud.frameDone();
  tickWork.shift()?.();
}

gameLoop();

// --- Advisor: explain *why* the city is stuck, not just that it is ---
function advise(key: string, title: string, content: string, city: CityState, priority = MessagePriority.MEDIUM): void {
  if (!canNotify(`advisor_${key}`, 180_000)) return;
  messageManager.addMessage({
    id: `advisor_${key}_${Date.now()}`,
    type: MessageType.INFRASTRUCTURE_NEEDED,
    category: MessageCategory.DEVELOPMENT,
    priority,
    title,
    content,
    cityId: city.id,
    playerId,
    createdAt: Date.now(),
    isRead: false,
    displayType: DisplayType.NOTIFICATION,
  });
  soundManager.triggerNotification();
}

function generateAdvisorHints(city: CityState): void {
  if (city.clock?.speed === 0) return;
  const res = city.resources;
  const zones = city.buildings.filter(b => isZone(b.type));
  const emptyOf = (type: string) => zones.some(b => b.type === type && (b.developmentLevel ?? 0) === 0);
  const hasAny = (type: string) => zones.some(b => b.type === type);
  const happiness = Math.round(res.happiness);
  if (res.money < 0 && !needsHappinessAdvice(city)) {
    advise('debt', 'The city is in debt',
      `The treasury is at ${formatMoney(res.money)}. Review expenses and income in Finance to restore city services.`,
      city, MessagePriority.HIGH);
  } else if (res.money >= 0 && res.population > 0 && calculateNetIncome(city) < 0 && res.money < 10e6) {
    advise('deficit', 'Running a deficit',
      'Upkeep costs more than taxes bring in. Zone more housing and workplaces or review expenses in Finance.',
      city);
  }

  const labor = calculateLaborStats(city);
  const target = calculateDemandTargets(city);
  const housingFull = labor.housingCapacity > 0 && res.population >= labor.housingCapacity * 0.9;

  if (hasAny('zone_residential') && (emptyOf('zone_residential') || housingFull)
    && target.residential <= MIN_DEMAND_TO_GROW && labor.employmentRate < 0.9) {
    advise('no_jobs', 'Not enough jobs',
      `There are ${Math.round(labor.jobs)} jobs for ${Math.round(labor.workers)} workers, so nobody new wants to move in. ` +
      (hasAny('zone_industrial') || hasAny('zone_commercial')
        ? 'Zone more commercial or industrial land. It also pays tax once staffed.'
        : 'Zone some commercial and industrial land next to your housing.'),
      city);
  } else if (emptyOf('zone_commercial') && target.commercial <= MIN_DEMAND_TO_GROW && city.tick > 30) {
    advise('no_customers', 'Shops have no customers',
      'Commercial zones develop as the population grows. Grow your residential zones first.',
      city, MessagePriority.LOW);
  }

  // Zones that are ready to grow taller but held back by the mood of the city
  const blockedLevel = getBlockedZoneLevel(city);
  if (blockedLevel && res.population > 0 && !needsHappinessAdvice(city)) {
    advise('growth_capped', 'Buildings have stopped growing',
      `Zones only develop to level ${blockedLevel} once happiness reaches ${getZoneLevelHappinessRequirement(blockedLevel)}% (now ${happiness}%).`,
      city);
  }
}

// --- Message Generation Functions ---
function generateResourceMessages(previousState: any, currentResources: any, city: CityState): void {
  // Check for low funds (cooldown: 60 s to avoid oscillation spam)
  if (currentResources.money < 5e6 && previousState.money >= 5e6 && canNotify('low_funds', 60_000)) {
    const message = {
      id: `low_funds_${Date.now()}`,
      type: MessageType.LOW_FUNDS,
      category: MessageCategory.ECONOMY,
      priority: MessagePriority.HIGH,
      title: 'Low Funds Alert',
      content: `Your city treasury is critically low at ${formatMoney(currentResources.money)}! Consider adjusting tax rates or cutting expenses.`,
      cityId: city.id,
      playerId,
      createdAt: Date.now(),
      isRead: false,
      displayType: DisplayType.NOTIFICATION,
    };
    messageManager.addMessage(message);
    soundManager.triggerNotification();
  }

  // Check for budget surplus (cooldown: 60 s)
  if (currentResources.money > 100e6 && previousState.money <= 100e6 && calculateNetIncome(city) > 0 && canNotify('budget_surplus', 60_000)) {
    const message = {
      id: `surplus_${Date.now()}`,
      type: MessageType.BUDGET_SURPLUS,
      category: MessageCategory.ECONOMY,
      priority: MessagePriority.MEDIUM,
      title: 'Budget Surplus!',
      content: `Excellent! Your city has a budget surplus of ${formatMoney(currentResources.money)}.`,
      cityId: city.id,
      playerId,
      createdAt: Date.now(),
      isRead: false,
      displayType: DisplayType.BANNER,
    };
    messageManager.addMessage(message);
    soundManager.triggerNotification();
  }

  // Check population milestones (no cooldown — these are one-time crossings)
  const popMilestones = [100, 500, 1000, 2500, 5000];
  for (const milestone of popMilestones) {
    if (currentResources.population >= milestone && previousState.population < milestone) {
      const message = {
        id: `pop_${milestone}_${Date.now()}`,
        type: MessageType.POPULATION_MILESTONE,
        category: MessageCategory.POPULATION,
        priority: MessagePriority.MEDIUM,
        title: 'Population Milestone!',
        content: `Congratulations! ${city.name} has reached ${milestone} citizens!`,
        cityId: city.id,
        playerId,
        createdAt: Date.now(),
        isRead: false,
        displayType: DisplayType.BANNER,
      };
      messageManager.addMessage(message);
      soundManager.triggerNotification();
      break;
    }
  }

  // Celebrate crossings into very high happiness.
  if (currentResources.happiness > 80 && previousState.happiness <= 80 && canNotify('happiness_high', 60_000)) {
    const message = {
      id: `happiness_high_${Date.now()}`,
      type: MessageType.HAPPINESS_HIGH,
      category: MessageCategory.HAPPINESS,
      priority: MessagePriority.MEDIUM,
      title: 'Happy Citizens!',
      content: `Your citizens are thriving with ${Math.floor(currentResources.happiness)}% happiness in ${city.name}!`,
      cityId: city.id,
      playerId,
      createdAt: Date.now(),
      isRead: false,
      displayType: DisplayType.BANNER,
    };
    messageManager.addMessage(message);
    soundManager.triggerNotification();
  }
}

// Dev-only handle for poking the game from the console or browser tests.
if (import.meta.env.DEV) {
  Object.assign(window, {
    __cityzen: {
      get client() { return gameClient; },
      get city() { return cityState; },
      get world() { return worldState; },
      get explore() { return exploreMode; },
      get region() { return regionView; },
      get camera() { return cameraController; },
      get scene() { return sceneManager; },
      get weather() { return weatherSystem; },
      get skyBirds() { return skyBirds; },
    },
  });
}
