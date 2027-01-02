import * as THREE from 'three';
import type { StreetBikes } from '../BikeRacks.js';
import { BUILDING_DEFS, BuildingType, CELL_SIZE, REGION_RADIUS, getSite, isRoad, type CityState } from '@cityzen/shared';
import type { SceneManager } from '../../scene/SceneManager.js';
import type { CameraController } from '../../scene/CameraController.js';
import type { CarManager, Rideable } from '../CarManager.js';
import type { BoatManager } from '../BoatManager.js';
import type { TrainManager } from '../TrainManager.js';
import type { Ocean } from '../Ocean.js';
import type { ObstacleMap } from './ObstacleMap.js';
import { RegionTraffic, RegionTrains, type FleetLookup } from './RegionFleet.js';
import { SHOT_SCARE } from '../people/Crowd.js';
import { ExploreWorld, type CrowdReactions, type ExploreTile, type ExploreTown, type RegionLookup } from './ExploreWorld.js';
import type { GroundTrack } from './GroundTrack.js';
import { HorseTraveller } from './HorseTraveller.js';
import { HorseKeeper, type Pastures } from './HorseKeeper.js';
import { loadHorse } from './HorseFigure.js';
import { CarTraveller, createPlayerCarMesh, dealershipDeliverySpot, preloadPlayerCar } from './CarTraveller.js';
import { WalkTraveller } from './WalkTraveller.js';
import { BREATH_LOW_THRESHOLD, SwimTraveller } from './SwimTraveller.js';
import { CAMERA_SEABED_CLEARANCE, seabedAt } from './UnderwaterEnvironment.js';
import { MarineLife } from './MarineLife.js';
import { HELICOPTERS, DEFAULT_HELICOPTER, type HelicopterId } from './Helicopters.js';
import { FlyTraveller } from './FlyTraveller.js';
import { LandedPlaneStore, PlaneTraveller } from './PlaneTraveller.js';
import type { AirTraffic, BoardablePlane } from '../AirTraffic.js';
import { loadPubgHelicopter } from './PubgHelicopter.js';
import { loadSeahawk } from './Seahawk.js';
import { preloadExplorer } from './PersonAvatar.js';
import { BoatTraveller } from './BoatTraveller.js';
import { RideTraveller } from './RideTraveller.js';
import { TrainTraveller } from './TrainTraveller.js';
import { groundAt, tunnelRunAt } from '../ground.js';
import { TUNNEL_WALL_INSET, tunnelFloorAt, tunnelVaultAt, type TunnelRun } from '../bridgeDeck.js';
import { CameraOrbit, HoverLook, clampZoom } from './CameraOrbit.js';
import type { CameraShot, EngineState, ExploreInput, ExploreKind, Handoff, Traveller } from './types.js';
import type { ExploreSession } from './ExploreSession.js';
import { LastStreetMemory, type LastStreetLocation } from './LastStreet.js';
import { ShopPanel } from '../../ui/ShopPanel.js';
import { ShopSigns } from './ShopSigns.js';
import { ShopDoors } from './ShopDoors.js';
import { VehicleOrdnance } from './VehicleOrdnance.js';
import { Gunfire, type GunTargets } from './Gunfire.js';
import { FINE_PER_STAR, MAX_STARS, Wanted } from './Wanted.js';
import { FULL_HEALTH, MAX_ARMOR, Pursuit, type Officer } from './Pursuit.js';
import { overlap, vehicleBoxes, vehicleBoxesNear } from './VehicleApproach.js';
import { GUN_SPECS } from './Ballistics.js';
import {
  AMMO_SPECS, GUN_LABELS, ReloadController, SIGHT_SPECS, effectiveSpread, isMeleeWeapon, usableItemSpec,
} from './WeaponSystem.js';
import {
  AUTO_AIM_CONE_ADS, AUTO_AIM_CONE_HIP, findAutoAimTarget, steerAimDirection,
  type AutoAimCandidate, type AutoAimLock,
} from './AutoAim.js';
import { LaserSight3D, computeLaserBeam } from './LaserSight.js';
import { WeaponWheel } from '../../ui/WeaponWheel.js';
import { ExploreStatusGauge } from '../../ui/ExploreStatusGauge.js';
import type { WheelSlot } from './WeaponWheelModel.js';
import { HUMAN_HEIGHT } from '../HumanScale.js';
import { PoliceOfficers } from './PoliceOfficers.js';
import { EXPLORE_HUMAN_HEIGHT } from '../HumanScale.js';
import { activeWallet, formatCash, setActiveWallet, type CarModelId, type GunShape, type PlayerWallet } from './PlayerWallet.js';
import { MAP_COLORS, ROUTE_COLOR, drawPin, drawPlaces, drawPlayerArrow, paintTileImage, type PlaceMark } from './MapPaint.js';
import { GpsNavigator, angleBetween, formatDistance, type Guidance, type Point, type RoadNetwork } from './Gps.js';
import { ExploreMap } from './ExploreMap.js';
import type { BuildingEntrance } from './ObstacleMap.js';
import { POI_CATEGORIES, doorPois, outdoorPois, type Poi } from './PointsOfInterest.js';
import { getCulture } from '../../cart/cultureRegistry.js';
import { METRES_PER_CELL } from './types.js';
import { DRIVING_METRES_PER_CELL } from './CarDynamics.js';

import { TouchControls } from '../../ui/TouchControls.js';
import { touchIcon } from '../../ui/touchIcons.js';
import { hasStick, promptedControls, stickInput, stickRuns, touchLayout, touchOffers, touchPrompt, type HeldControl, type TouchAction } from './TouchActions.js';

export type { ExploreKind } from './types.js';

const HUD_ICONS = {
  camera: touchIcon('camera'), build: touchIcon('build'), back: touchIcon('back'), exit: touchIcon('close'),
};

/** A HUD button reads as words on a wide screen and as its icon on a touch screen. */
function setHudButton(button: HTMLButtonElement, icon: string, label: string): void {
  button.innerHTML = icon;
  const text = document.createElement('span');
  text.textContent = label;
  button.append(text);
  button.setAttribute('aria-label', label);
}

/** Shown while the trip is parked so the player can build from where they are. */
const BUILD_HINT = 'Pick a tool and click to build';
/** A row in the controls overlay: keys (space-separated, "/" between alternatives) and what they do. */
type Control = [keys: string, action: string];
const BUILD_CONTROLS: Control[] = [
  ['Click', 'Build with the picked tool'], ['Right-click', 'Demolish'], ['R', 'Rotate'],
  ['Drag', 'Look around'], ['Scroll', 'Zoom'], ['B', 'Drive on'], ['Esc', 'Drop tool'],
];
/** Keys that work on every trip, listed after the mode's own. */
const TRIP_CONTROLS: Control[] = [['M', 'Map'], ['B', 'Build from here'], ['V', 'Camera'], ['Esc', 'End trip']];
export const FREEFALL_CONTROLS: Control[] = [
  ['Space', 'Open parachute'],
  ['W / S', 'Track forward / slow'],
  ['A D / ← →', 'Bank / steer'],
  ['Drag', 'Look around'],
  ['Scroll', 'Zoom'],
];
export const BICYCLE_CONTROLS: Control[] = [
  ['W / ↑', 'Pedal forward'],
  ['S / ↓', 'Brake / reverse'],
  ['A D', 'Steer'],
  ['Shift', 'Stand & sprint boost'],
  ['Space', 'Bunny hop'],
  ['Q', 'Wheelie'],
  ['F', 'Stoppie'],
  ['E', 'Get off'],
  ['Drag', 'Look around'],
  ['Scroll', 'Zoom'],
];
export const MOTORCYCLE_CONTROLS: Control[] = [
  ['W / ↑', 'Throttle'],
  ['S / ↓', 'Brake / reverse'],
  ['A D', 'Steer / lean'],
  ['Shift', 'Aero tuck'],
  ['Q', 'Wheelie'],
  ['F', 'Stoppie'],
  ['Space', 'Rear brake / slide'],
  ['E', 'Get off'],
  ['Drag', 'Look around'],
  ['Scroll', 'Zoom'],
];
export const PARACHUTE_CONTROLS: Control[] = [
  ['W / ↑', 'Glide faster'],
  ['S / ↓', 'Flare / slow'],
  ['A D / ← →', 'Steer canopy'],
  ['Drag', 'Look around'],
  ['Scroll', 'Zoom'],
];
/** Minimap: cells from centre to rim. */
const MAP_RADIUS_CELLS = 14;

interface ModeInfo {
  /** Shown in the Ctrl overlay, ahead of TRIP_CONTROLS. */
  controls: Control[];
  exit: string;
}

export const EXPLORE_MODES: Record<ExploreKind, ModeInfo & { label: string; key: string; pick: string; none: string;
  /** Only ever reached from another mode (out of a sinking car), so not offered to start a trip with. */
  internal?: boolean;
}> = {
  drive: {
    label: 'Drive', key: 'C', pick: 'Click a road on the map to start driving', none: 'No road there. Click closer to a road',
    controls: [['W / ↑', 'Accelerate'], ['S / ↓', 'Brake / reverse'], ['A D', 'Steer'], ['Space', 'Handbrake / drift'], ['E', 'Get out'], ['Drag', 'Look around'], ['Scroll', 'Zoom']],
    exit: 'Exit car',
  },
  horse: {
    label: 'Horse', key: 'P', pick: 'Click anywhere on the map to set off on horseback', none: 'No room for a horse there. Click somewhere more open',
    controls: [['W / ↑', 'Walk on / trot'], ['Shift', 'Canter / gallop'], ['S / ↓', 'Pull up / back'], ['A D', 'Turn'], ['Space', 'Jump'], ['E', 'Get down'], ['Drag', 'Look around'], ['Scroll', 'Zoom']],
    exit: 'Get down',
  },
  walk: {
    label: 'Walk', key: 'G', pick: 'Click anywhere on the map to start walking', none: 'Nowhere to stand there. Click somewhere else',
    controls: [['W A S D', 'Walk'], ['Shift', 'Run'], ['K', 'Crouch'], ['Space', 'Jump / jetpack'], ['Drag', 'Look around'], ['Tab', 'Weapon wheel'], ['Ctrl / RMB', 'Raise the sights (tap Ctrl to keep them up)'], ['LMB / Q', 'Fire'], ['R', 'Reload'], ['X', 'Auto-aim'], ['L', 'Laser sight'], ['Y', 'Wave'], ['U', 'Threaten'], ['E', 'Enter / drive'], ['F', 'Car door']],
    exit: 'Stop walking',
  },
  fly: {
    label: 'Fly', key: 'H', pick: 'Click anywhere on the map to take off', none: 'Cannot take off there',
    controls: [['W S', 'Fly forward / back'], ['A D', 'Turn'], ['Space', 'Climb'], ['Shift', 'Descend'], ['Drag', 'Look around'], ['Scroll', 'Zoom']],
    exit: 'Land and exit',
  },
  plane: {
    label: 'Plane', key: '', pick: '', none: 'No plane there', internal: true,
    controls: [
      ['S / ↓', 'Pitch nose up / lift off'],
      ['W / ↑', 'Pitch nose down / dive'],
      ['A D / ← →', 'Bank / steer'],
      ['Shift / R / +', 'Thruster up (faster)'],
      ['Z / F / -', 'Thruster down / brake'],
      ['E', 'Step out / parachute jump'],
      ['Drag', 'Look around'],
      ['Scroll', 'Zoom'],
    ],
    exit: 'Leave plane',
  },
  boat: {
    label: 'Boat', key: 'N', pick: 'Click on water to launch the boat', none: 'No open water there. Click closer to water',
    controls: [['W S', 'Throttle'], ['A D', 'Steer'], ['Space', 'Stop'], ['Drag', 'Look around'], ['Scroll', 'Zoom']],
    exit: 'Leave boat',
  },
  ride: {
    label: 'Ride along', key: 'J', pick: 'Click a car, bus, truck or boat to ride along', none: 'No vehicle there. Click right on one',
    controls: [['Space', 'Jump to the next vehicle'], ['E', 'Get out'], ['Drag', 'Look around'], ['Scroll', 'Zoom']],
    exit: 'Stop riding',
  },
  train: {
    label: 'Ride the train', key: 'T', pick: 'Click a train or a station to climb aboard', none: 'No train or station there. Click closer to the railway',
    controls: [['Space', 'Hop to a passing train'], ['E', 'Get off'], ['Drag', 'Look around'], ['Scroll', 'Zoom']],
    exit: 'Leave the train',
  },
  swim: {
    label: 'Swim', key: '', pick: '', none: 'No water there', internal: true,
    controls: [['W / ↑', 'Swim'], ['Shift', 'Sprint'], ['S / ↓', 'Backstroke'], ['A D', 'Turn'], ['X', 'Change stroke'], ['C', 'Dive'], ['Space', 'Surface / swim up'], ['Drag', 'Look around'], ['Scroll', 'Zoom']],
    exit: 'Stop swimming',
  },
};

const isTyping = (target: EventTarget | null) =>
  target instanceof Element && !!target.closest('input, select, textarea, [contenteditable="true"]');

type Held = Omit<ExploreInput, 'lookX' | 'lookY' | 'use' | 'door'>;
const idle = (): Held => ({ forward: false, back: false, left: false, right: false, action: false, shift: false, throttleUp: false, throttleDown: false, fire: false, wheelie: false, stoppie: false, dive: false });
/** A press on the view shorter than this, in milliseconds and pixels moved, is a tap: one shot. */
const TAP_MS = 250;
/** A press of Ctrl shorter than this leaves the sights up until the next one. */
const SIGHTS_TAP_MS = 250;
/** The near plane with a gun held up to the eye, in world units (about 14 cm). */
const SIGHT_NEAR = 0.012;
const TAP_PX = 5;
/** A police car stopped within this many cells of the wanted lets its officers out, and again after these seconds. */
const OFFICERS_OUT_WITHIN = 2.5;
const OFFICERS_AGAIN_SECONDS = 45;
/** What being shot down costs at the hospital. */
const HOSPITAL_BILL = 500;
/** The fastest road's speed multiplier: the GPS's estimate of what is left never overshoots with it. */
const FASTEST_ROAD = Math.max(1, ...Object.values(BUILDING_DEFS).map(def => def.speedMultiplier ?? 1));
/** What the GPS says for each kind of instruction. */
const TURN_ICONS: Record<Guidance['turn'], string> = {
  left: '↰', right: '↱', straight: '↑', uturn: '⤺', arrive: '⚑', direct: '↑',
};

/** A waypoint, in cells of the town `cityId` it was set from. */
interface Waypoint extends Point {
  name: string;
  cityId: string;
}

/**
 * Explore mode: the player takes a car, goes on foot, flies a helicopter or
 * steers a boat through their own city.
 */
export class ExploreMode {
  private traveller: Traveller | null = null;
  private world: ExploreWorld;
  private landedPlanes = new LandedPlaneStore();
  private readonly horses = new HorseKeeper();
  private keys = idle();
  private touch = idle();
  private look = { x: 0, y: 0 };
  /** E was pressed (or the touch button tapped) since the last frame. */
  private usePending = false;
  private doorPending = false;
  private garagePending = false;
  private crouchPending = false;
  private greetPending = false;
  private threatenPending = false;
  /** Pointers down on the view: one looks round, two pinch to zoom. */
  private pointers = new Map<number, { x: number; y: number; at: number; moved: number }>();
  /** Touchpad-friendly hover-to-look without holding a mouse button down. */
  private hoverLook = new HoverLook();
  /** The right mouse button or Ctrl raises the sights; a left click (or holding it with them up) pulls the trigger. */
  private mouseAim = false;
  /** Ctrl held down since then (ms) for the sights, and the sights left up by a tap of it. */
  private ctrlSince: number | null = null;
  private sightsUp = false;
  private mouseFire = false;
  /** The press now ending already fired, with the sights up. */
  private firedDown = false;
  private tapFire = false;
  private gunfire = new Gunfire();
  private vehicleOrdnance = new VehicleOrdnance(this.gunfire);
  private laser = new LaserSight3D();
  private laserOn = false;
  private autoAimOn = true;
  private autoAimLock: AutoAimLock | null = null;
  private reload = new ReloadController();
  private emptyFlash = 0;
  private wheel: WeaponWheel;
  private crosshair: HTMLDivElement;
  /** The sniper scope sight: a round view with a mil-dot reticle, shown while the sniper rifle is up. */
  private scope: HTMLDivElement;
  /** Tactical rifle sight overlay (AK-74 / HK416) and reflex red-dot (Uzi). */
  private reflexSight: HTMLDivElement;
  /** Projected lock-on bracket over the current auto-aim target. */
  private autoAimEl: HTMLDivElement;
  /** Tactical combat HUD: reload bar and wheel/auto-aim/laser toggles. */
  private combatHud: HTMLDivElement;
  private reloadBarEl: HTMLDivElement;
  private reloadFillEl: HTMLSpanElement;
  private wheelBtn: HTMLButtonElement;
  private autoAimBtn: HTMLButtonElement;
  private laserBtn: HTMLButtonElement;
  private sightsBtn: HTMLButtonElement;
  private vehicleFireBtn: HTMLButtonElement;
  /** Unified circular status gauge: health (outer), armor (middle), oxygen (inner), weapon & ammo (center). */
  private statusGauge: ExploreStatusGauge;
  /** The camera's own field of view / orthographic zoom before the scope narrowed it. */
  private scopeBase: { camera: THREE.PerspectiveCamera | THREE.OrthographicCamera; fov?: number; zoom: number } | null = null;
  /** How badly the police want the explorer, its stars in the HUD, and who sends the patrol cars. */
  private wanted = new Wanted();
  private wantedEl: HTMLDivElement;
  private wantedShown = '';
  private callPolice: ((x: number, z: number) => boolean) | null = null;
  /** The officers on foot after the explorer, and their figures. */
  private pursuit = new Pursuit();
  private officers = new PoliceOfficers();
  private trafficImpactSpeed = 0;
  private trafficImpactDir: { x: number; z: number } | null = null;
  private trafficImpactCooldown = 0;
  private readonly recordTrafficImpact = (speed: number, dirX = 1, dirZ = 0): void => {
    if (this.trafficImpactCooldown <= 0 && speed >= this.trafficImpactSpeed) {
      this.trafficImpactSpeed = speed;
      this.trafficImpactDir = { x: dirX, z: dirZ };
    }
  };
  private hurtEl: HTMLDivElement;
  /** Soft full-screen fade scrim played when stepping through a building door or taking a lift. */
  private doorFadeEl: HTMLDivElement;
  /** Subtle blue-teal vignette/tint overlay while the camera is submerged underwater. */
  private underwaterEl: HTMLDivElement;
  private underwater = { active: false, depth: 0 };
  private doorFade = 0;
  private lastIndoorTransition = -1;
  /** Smooth 0..1 blend toward wider indoor FOV so rooms feel open and readable. */
  private indoorFovBlend = 0;
  private indoorBaseFov: { camera: THREE.PerspectiveCamera; fov: number } | null = null;
  /** Police cars whose officers are out, and when (seconds of trip) they got out. */
  private deployed = new WeakMap<object, number>();
  private tripTime = 0;
  private townPeople: GunTargets | null = null;
  private orbit = new CameraOrbit();
  /** Parked while the player builds: the map takes clicks, and drags still turn this camera. */
  private building = false;

  private view = 0;
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private shot: CameraShot = { position: new THREE.Vector3(), look: new THREE.Vector3(), rigid: false };
  private snapCamera = true;

  private helicopter: HelicopterId = DEFAULT_HELICOPTER;
  /** The sea, drawn on coast sites while a trip is on. */
  private ocean: Ocean | null = null;
  /** What the sea's cell map was last built for, so it is built again only when a tile loads. */
  private oceanKey = '';
  /** A number for each tile the sea's map has met: a tile built again (its terrain loaded) is a new one. */
  private tileIds = new WeakMap<ExploreTile, number>();
  private nextTileId = 0;
  private aircraftPicker: HTMLLabelElement;
  private hud: HTMLDivElement;
  private speedEl: HTMLSpanElement;
  private unitEl: HTMLSpanElement;
  private hintEl: HTMLDivElement;
  /** Hold-Ctrl overlay listing the current trip's controls. */
  private keysEl: HTMLDivElement;
  private keysTipEl: HTMLButtonElement;
  private exitEl: HTMLButtonElement;
  private buildEl: HTMLButtonElement;
  private cameraEl: HTMLButtonElement;
  /** The stick and buttons, on a touch screen only. */
  private touchControls: TouchControls | null = null;
  /** What the prompt offers now as buttons of their own. */
  private offers: TouchAction[] = [];
  /** Touch buttons pressed since the last frame: a tap shorter than a frame still counts for one. */
  private touchTaps = new Set<HeldControl>();
  private minimap: HTMLCanvasElement;
  /** Where the player is: one of their towns, or open land. */
  private townEl: HTMLDivElement;
  /** The town last shown in townEl ('' on open land), or null before the trip's first frame. */
  private townKey: string | null = null;
  /** Where the last trip ended, for City view's "Back to street". */
  private lastStreet = new LastStreetMemory();
  /** The town on screen now, so a remembered spot can be tied to it. */
  private screenCityId: string | null = null;
  private cityImage = document.createElement('canvas');
  private fleets: FleetLookup | null = null;
  /** The region's other tiles, painted once each; a town is painted again when it is redrawn (a new tile). */
  private tileImages = new WeakMap<ExploreTile, HTMLCanvasElement>();
  /** The explorer's own money, the shops' gallery and the signs over their doors; absent until setWallet. */
  private wallet: PlayerWallet | null = null;
  private shopPanel: ShopPanel | null = null;
  private activeShopDoor: BuildingEntrance | null = null;
  private signs = new ShopSigns();
  private shopDoors = new ShopDoors();
  private marineLife = new MarineLife();
  private walletEl: HTMLDivElement;
  /** The full map of the region, opened from the minimap or with M. */
  private map: ExploreMap;
  /** Where the GPS takes the player, its route there, and what it last said. */
  private waypoint: Waypoint | null = null;
  private gps = new GpsNavigator();
  private guidance: Guidance | null = null;
  private gpsEl: HTMLDivElement;
  private gpsIcon: HTMLSpanElement;
  private gpsMain: HTMLElement;
  private gpsSub: HTMLElement;
  /** The places on each of the region's other tiles, found once per tile and offset. */
  private tilePoiCache = new WeakMap<ExploreTile, { dx: number; dz: number; pois: Poi[] }>();
  /** The places of the town on screen; found again when it changes. */
  private homePois: Poi[] | null = null;
  /** The doors `homePois` was made from. */
  private homePoiDoors: readonly BuildingEntrance[] | null = null;

  /**
   * Called whenever explore mode ends. `at` is where the player chose to stop,
   * in cells of the town on screen (beyond its edge in another tile); null
   * when the trip was ended for them, such as by leaving the town.
   */
  onExit: ((at: { x: number; z: number } | null) => void) | null = null;
  /** Called when the player crosses into another of their towns mid-trip. */
  onTownChange: ((town: ExploreTown) => void) | null = null;
  /** Called when the player presses B to build from here, or to carry on. */
  onBuildToggle: (() => void) | null = null;
  /** While true, keys are left alone: another screen over the trip has them. */
  inputBlocked: (() => boolean) | null = null;
  /** Called with news for the player, such as a paycheck. */
  onNotice: ((text: string) => void) | null = null;
  /** Called when the trip changes kind mid-way (getting into or out of a vehicle). */
  onChange: ((kind: ExploreKind) => void) | null = null;

  constructor(
    private scene: THREE.Scene,
    private sceneManager: SceneManager,
    private cameraController: CameraController,
    carManager: CarManager,
    boatManager: BoatManager,
    trainManager: TrainManager,
    loadObstacles: () => ObstacleMap,
    parent: HTMLElement,
    private canvas: HTMLCanvasElement,
  ) {
    const around: FleetLookup = () => this.fleets?.() ?? [];
    this.world = new ExploreWorld(new RegionTraffic(carManager, trainManager, around), boatManager,
      new RegionTrains(carManager, trainManager, around), loadObstacles);
    this.world.landedPlanes = this.landedPlanes;
    this.world.horses = this.horses;
    this.scene.add(this.landedPlanes.group);
    this.hud = document.createElement('div');
    this.hud.className = 'drive-hud';
    this.hud.hidden = true;

    const gauge = document.createElement('div');
    gauge.className = 'drive-gauge';
    this.speedEl = document.createElement('span');
    this.speedEl.className = 'drive-speed';
    this.speedEl.textContent = '0';
    this.unitEl = document.createElement('span');
    this.unitEl.className = 'drive-unit';
    gauge.append(this.speedEl, this.unitEl);

    this.hintEl = document.createElement('div');
    this.hintEl.className = 'drive-hint';
    this.hintEl.hidden = true;

    this.keysTipEl = document.createElement('button');
    this.keysTipEl.type = 'button';
    this.keysTipEl.className = 'drive-keys-tip';
    this.keysTipEl.innerHTML = '<kbd>?</kbd> Controls';
    this.keysTipEl.title = 'Show the controls (?)';
    this.keysTipEl.addEventListener('click', (e) => {
      e.stopPropagation();
      this.showKeys(this.keysEl.hidden);
    });

    this.keysEl = document.createElement('div');
    this.keysEl.className = 'drive-keys';
    this.keysEl.hidden = true;
    this.keysEl.setAttribute('role', 'dialog');
    this.keysEl.setAttribute('aria-label', 'Controls');
    this.keysEl.addEventListener('click', (e) => {
      e.stopPropagation();
      this.showKeys(false);
    });

    this.exitEl = document.createElement('button');
    this.exitEl.className = 'hud-button drive-exit';
    this.exitEl.addEventListener('click', () => {
      // By touch the button ends the trip: getting out has a button of its own.
      if (!this.touchControls && (this.traveller instanceof CarTraveller || this.traveller instanceof HorseTraveller)) this.usePending = true;
      else this.stop(true);
    });

    this.buildEl = document.createElement('button');
    this.buildEl.className = 'hud-button drive-build';
    setHudButton(this.buildEl, HUD_ICONS.build, 'Build here');
    this.buildEl.title = 'Build from here (B)';
    this.buildEl.addEventListener('click', () => {
      this.buildEl.blur();
      this.onBuildToggle?.();
    });

    this.cameraEl = document.createElement('button');
    this.cameraEl.className = 'hud-button drive-camera';
    setHudButton(this.cameraEl, HUD_ICONS.camera, 'Camera');
    this.cameraEl.addEventListener('click', () => this.cycleCamera());


    this.minimap = document.createElement('canvas');
    this.minimap.className = 'drive-minimap';
    this.minimap.title = 'Open the map (M)';
    this.minimap.setAttribute('role', 'button');
    this.minimap.setAttribute('aria-label', 'Open the map');
    this.minimap.addEventListener('click', () => this.openMap());

    this.gpsEl = document.createElement('div');
    this.gpsEl.className = 'drive-gps';
    this.gpsEl.hidden = true;
    this.gpsEl.setAttribute('role', 'status');
    this.gpsIcon = document.createElement('span');
    this.gpsIcon.className = 'drive-gps-icon';
    this.gpsIcon.setAttribute('aria-hidden', 'true');
    const gpsText = document.createElement('div');
    gpsText.className = 'drive-gps-text';
    this.gpsMain = document.createElement('strong');
    this.gpsSub = document.createElement('small');
    gpsText.append(this.gpsMain, this.gpsSub);
    const gpsClear = document.createElement('button');
    gpsClear.className = 'drive-gps-clear';
    gpsClear.textContent = '✕';
    gpsClear.title = 'Clear the waypoint';
    gpsClear.setAttribute('aria-label', 'Clear the waypoint');
    gpsClear.addEventListener('click', () => {
      gpsClear.blur();
      this.clearWaypoint();
    });
    this.gpsEl.append(this.gpsIcon, gpsText, gpsClear);
    // A click on the instruction opens the map, to see the whole way.
    gpsText.addEventListener('click', () => this.openMap());

    this.townEl = document.createElement('div');
    this.townEl.className = 'drive-town';

    this.walletEl = document.createElement('div');
    this.walletEl.className = 'drive-wallet';
    this.walletEl.title = 'Your own money, for the shops';
    this.walletEl.hidden = true;

    this.aircraftPicker = document.createElement('label');
    this.aircraftPicker.className = 'drive-aircraft-picker';
    this.aircraftPicker.hidden = true;
    this.aircraftPicker.append('Helicopter ');
    const aircraft = document.createElement('select');
    aircraft.setAttribute('aria-label', 'Helicopter');
    for (const model of HELICOPTERS) {
      const option = document.createElement('option');
      option.value = model.id; option.textContent = model.label;
      aircraft.append(option);
    }
    aircraft.value = this.helicopter;
    aircraft.addEventListener('change', () => {
      this.helicopter = aircraft.value as HelicopterId;
      if (this.traveller instanceof FlyTraveller) this.traveller.selectAircraft(this.helicopter);
      aircraft.blur();
    });
    this.aircraftPicker.append(aircraft);
    this.crosshair = document.createElement('div');
    this.crosshair.className = 'drive-crosshair';
    this.crosshair.hidden = true;
    this.world.shoot = (gun, muzzle, x, z) => {
      if (this.reload.reloading) return false;
      if (this.wallet) {
        const ammo = this.wallet.getAmmo(gun);
        if (ammo.mag <= 0) {
          if (ammo.reserve > 0) {
            this.startReload(gun);
          } else {
            this.emptyFlash = 0.65;
            this.onNotice?.('Out of ammo · buy an Ammo pack at the Gun shop');
          }
          return false;
        }
        if (!this.wallet.consumeRound(gun)) return false;
      }
      const eye = this.camPos, way = this.camLook.clone().sub(eye);
      if (way.lengthSq() < 1e-8) return false;
      way.normalize();
      const walker = this.traveller instanceof WalkTraveller ? this.traveller : null;
      const aimWeight = walker?.sightWeight ?? 0;
      const spread = effectiveSpread(gun, GUN_SPECS[gun].spread, aimWeight, this.laserOn);
      if (this.autoAimOn && this.autoAimLock) {
        const steered = steerAimDirection(
          { x: way.x, y: way.y, z: way.z },
          this.autoAimLock.direction,
          0.92,
        );
        way.set(steered.x, steered.y, steered.z);
      }
      // Start past the one who shoots: nothing between the camera and them is hit.
      const from = Math.max(0, (x * CELL_SIZE - eye.x) * way.x + (muzzle.y - eye.y) * way.y + (z * CELL_SIZE - eye.z) * way.z) + 0.03;
      this.gunfire.fire(gun, muzzle, eye, way, from, this.world, spread);
      this.world.crowd?.startle(x, z, SHOT_SCARE);
      // Auto-reload cleanly when the last round in the magazine is fired and reserve remains.
      if (this.wallet) {
        const after = this.wallet.getAmmo(gun);
        if (after.mag <= 0 && after.reserve > 0) this.startReload(gun);
      }
      return true;
    };
    this.world.fireVehicle = shot => this.vehicleOrdnance.fire(shot, this.world);
    this.world.melee = (kind, x, z, dirX, dirZ, power) =>
      this.gunfire.melee(kind, x, z, dirX, dirZ, this.world, power);
    this.wantedEl = document.createElement('div');
    this.wantedEl.className = 'drive-wanted';
    this.wantedEl.title = 'Wanted by the police';
    this.wantedEl.hidden = true;
    this.gunfire.onVictim = () => this.wanted.crime();
    this.statusGauge = new ExploreStatusGauge();
    // By touch the weapon in hand is the way to the others.
    this.statusGauge.element.addEventListener('click', () => { if (this.touchControls) this.openWheel(); });
    this.hurtEl = document.createElement('div');
    this.hurtEl.className = 'drive-hurt';
    this.doorFadeEl = document.createElement('div');
    this.doorFadeEl.className = 'drive-door-fade';
    this.doorFadeEl.style.cssText = 'position:fixed;inset:0;background:#0e1117;pointer-events:none;opacity:0;z-index:25;';
    this.underwaterEl = document.createElement('div');
    this.underwaterEl.className = 'drive-underwater';
    // The townspeople and the officers alike can be shot; children are never a target, so shots,
    // blows and the aim assist all pass them by.
    this.gunfire.targets = {
      people: () => [...(this.townPeople?.people() ?? []).filter(w => !w.child), ...this.pursuit.officers],
      shoot: (walker, dx, dz, power) => {
        if (!this.pursuit.officers.includes(walker as Officer)) return this.townPeople?.shoot(walker, dx, dz, power) ?? false;
        // An officer down is worth two stars: one here, one as for anyone shot.
        if (!this.pursuit.shoot(walker)) return false;
        this.wanted.crime();
        return true;
      },
    };
    this.scope = document.createElement('div');
    this.scope.className = 'sniper-scope';
    this.scope.hidden = true;
    this.scope.setAttribute('aria-hidden', 'true');

    this.reflexSight = document.createElement('div');
    this.reflexSight.className = 'reflex-sight';
    this.reflexSight.hidden = true;
    this.reflexSight.setAttribute('aria-hidden', 'true');

    this.autoAimEl = document.createElement('div');
    this.autoAimEl.className = 'auto-aim-reticle';
    this.autoAimEl.hidden = true;
    this.autoAimEl.setAttribute('aria-hidden', 'true');
    this.autoAimEl.innerHTML = '<span class="aa-c tl"></span><span class="aa-c tr"></span><span class="aa-c bl"></span><span class="aa-c br"></span><span class="aa-tag">LOCK</span>';

    // Combat HUD (reload bar & tactical toggles; weapon & ammo live in the circular status gauge)
    this.combatHud = document.createElement('div');
    this.combatHud.className = 'combat-hud';
    this.combatHud.hidden = true;

    this.reloadBarEl = document.createElement('div');
    this.reloadBarEl.className = 'combat-reload-bar';
    this.reloadBarEl.hidden = true;
    this.reloadFillEl = document.createElement('span');
    this.reloadBarEl.append(this.reloadFillEl);

    const toggleRow = document.createElement('div');
    toggleRow.className = 'combat-toggles';

    this.wheelBtn = document.createElement('button');
    this.wheelBtn.type = 'button';
    this.wheelBtn.className = 'combat-pill';
    this.wheelBtn.innerHTML = '<kbd>Tab</kbd>Wheel';
    this.wheelBtn.title = 'Open weapon & item wheel (Tab)';
    this.wheelBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.wheel.isOpen()) this.closeWheel();
      else this.openWheel();
    });

    this.autoAimBtn = document.createElement('button');
    this.autoAimBtn.type = 'button';
    this.autoAimBtn.className = 'combat-pill gun-toggle active';
    this.autoAimBtn.innerHTML = '<kbd>X</kbd>Auto-aim';
    this.autoAimBtn.title = 'Toggle target auto-aim (X)';
    this.autoAimBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleAutoAim();
    });

    this.laserBtn = document.createElement('button');
    this.laserBtn.type = 'button';
    this.laserBtn.className = 'combat-pill gun-toggle';
    this.laserBtn.innerHTML = '<kbd>L</kbd>Laser';
    this.laserBtn.title = 'Toggle 3D laser sight (L)';
    this.laserBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleLaser();
    });

    this.sightsBtn = document.createElement('button');
    this.sightsBtn.type = 'button';
    this.sightsBtn.className = 'combat-pill gun-toggle';
    this.sightsBtn.innerHTML = '<kbd>Ctrl</kbd>Sights';
    this.sightsBtn.title = 'Raise or lower the sights (Ctrl)';
    this.sightsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.sightsUp = !this.sightsUp;
    });

    this.vehicleFireBtn = document.createElement('button');
    this.vehicleFireBtn.type = 'button';
    this.vehicleFireBtn.textContent = 'Fire';
    this.vehicleFireBtn.className = 'combat-pill vehicle-fire';
    this.vehicleFireBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.touch.fire = true;
      this.vehicleFireBtn.setPointerCapture(e.pointerId);
    });
    for (const type of ['pointerup', 'pointercancel'] as const) this.vehicleFireBtn.addEventListener(type, () => { this.touch.fire = false; });
    this.vehicleFireBtn.hidden = true;
    this.vehicleFireBtn.setAttribute('aria-label', 'Fire vehicle weapon');
    toggleRow.append(this.wheelBtn, this.sightsBtn, this.autoAimBtn, this.laserBtn, this.vehicleFireBtn);
    this.combatHud.append(this.reloadBarEl, toggleRow);

    this.wheel = new WeaponWheel(this.hud);
    this.wheel.onSelect = (slot) => this.applyWheelSlot(slot);
    this.wheel.onClose = () => this.releaseControls();

    this.hud.append(
      this.underwaterEl, this.hurtEl, this.doorFadeEl, this.scope, this.reflexSight, this.autoAimEl,
      this.crosshair, this.wantedEl, this.statusGauge.element, this.combatHud,
      this.minimap, this.townEl, this.walletEl, this.gpsEl, gauge, this.hintEl, this.keysTipEl, this.keysEl,
      this.exitEl, this.buildEl, this.cameraEl, this.aircraftPicker,
    );
    parent.appendChild(this.hud);
    // A tablet may gain or lose its mouse, and a browser its device emulation, at any time.
    const coarse = window.matchMedia?.('(pointer: coarse)');
    if (coarse) {
      this.setTouch(coarse.matches);
      coarse.addEventListener?.('change', () => this.setTouch(coarse.matches));
    }

    const mode = this;
    this.map = new ExploreMap(parent, {
      get size() { return mode.world.size; },
      radius: REGION_RADIUS,
      tileImage: (dx, dz) => this.tileImage(dx, dz),
      tileTown: (dx, dz) => !dx && !dz ? { cityId: this.world.state.id, name: this.world.state.name } : this.world.region?.(dx, dz)?.town ?? null,
      pois: () => this.allPois(),
      player: () => this.traveller && { x: this.traveller.x, z: this.traveller.z, yaw: this.traveller.yaw },
      route: () => this.gps.getRoute()?.slice(this.gps.getLeg() + 1) ?? null,
      waypoint: () => this.waypointHere(),
      metresPerCell: () => this.metresPerCell(),
    });
    this.map.onPick = (at, name) => this.setWaypoint(at, name);
    this.map.onClear = () => this.clearWaypoint();
    this.map.onClose = () => this.releaseControls();

    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    window.addEventListener('blur', () => this.releaseControls());
    // Drag on the view to look around; scroll or pinch to zoom.
    canvas.addEventListener('pointerdown', (e) => {
      // While building or wheel open, the map/wheel takes the pointer.
      if (!this.traveller || this.building || this.wheel.isOpen() || this.pointers.size >= 2) return;
      if (e.pointerType === 'mouse') {
        this.readMouse(e);
        // With the sights up the trigger answers at once, not when the button comes back up.
        this.firedDown = this.mouseFire;
        if (this.mouseFire) this.tapFire = true;
      }
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, at: e.timeStamp, moved: 0 });
      // Keep the drag when it passes over the HUD or leaves the window.
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      const from = this.pointers.get(e.pointerId);
      if (!from) {
        // Touchpad-friendly hover-to-look: moving the mouse across the canvas turns the view without holding a button.
        if (e.pointerType !== 'mouse' || this.pointers.size > 0 || !this.canHoverLook()) {
          this.hoverLook.reset();
          return;
        }
        const delta = this.hoverLook.move(e.clientX, e.clientY);
        this.look.x += delta.x;
        this.look.y += delta.y;
        return;
      }
      // A second mouse button going down or up arrives as a move.
      if (e.pointerType === 'mouse') {
        this.readMouse(e);
        this.hoverLook.sync(e.clientX, e.clientY);
      }
      from.moved += Math.abs(e.clientX - from.x) + Math.abs(e.clientY - from.y);
      const spread = this.pinchSpread();
      if (!spread) {
        this.look.x += e.clientX - from.x;
        this.look.y += e.clientY - from.y;
      }
      from.x = e.clientX;
      from.y = e.clientY;
      if (spread) this.zoomBy(spread / Math.max(1, this.pinchSpread()));
    });
    canvas.addEventListener('pointerleave', () => this.hoverLook.reset());
    const release = (e: PointerEvent) => {
      const from = this.pointers.get(e.pointerId);
      this.pointers.delete(e.pointerId);
      if (e.pointerType === 'mouse') {
        this.readMouse(e);
      }
      if (from && !this.firedDown && e.type === 'pointerup' && e.button === 0 && !this.pointers.size
        && from.moved < TAP_PX && e.timeStamp - from.at < TAP_MS) this.tapFire = true;
      this.firedDown = false;
    };
    canvas.addEventListener('wheel', (e) => {
      if (!this.traveller) return;
      e.preventDefault();
      // A trackpad pinch arrives as small ctrl+wheel steps.
      const delta = (e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY) * (e.ctrlKey && this.ctrlSince === null ? 6 : 1);
      this.zoomBy(Math.exp(THREE.MathUtils.clamp(delta, -300, 300) * 0.0015));
    }, { passive: false });
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
  }

  /**
   * Gives the explorer a wallet: shops open their doors, the figure wears what
   * it has bought, and time spent exploring is paid.
   */
  setWallet(wallet: PlayerWallet, parent: HTMLElement): void {
    this.wallet = wallet;
    this.world.wallet = wallet;
    this.gunfire.onCashPrize = amount => wallet.earn(amount);
    setActiveWallet(wallet);
    this.shopPanel = new ShopPanel(parent, wallet);
    this.shopPanel.onClose = () => this.releaseControls();
    this.shopPanel.onBuyCar = car => void this.deliverPurchasedCar(car);
    this.world.openShop = door => this.openShop(door);
    this.walletEl.hidden = false;
    const show = () => { this.walletEl.textContent = formatCash(wallet.cash); };
    wallet.subscribe(show);
    wallet.subscribe(() => this.horses.setSaddle(wallet.saddle()));
    show();
  }

  /** The hour of the day (0..24) by the sky: shops open and close by it. */
  setHour(hour: number): void {
    this.world.hour = hour;
  }

  /** Whether the player is looking through a shop's gallery. */
  isShopping(): boolean {
    return !!this.shopPanel?.isOpen();
  }

  closeShop(): void {
    this.shopPanel?.close();
  }

  /** Whether the radial weapon & item wheel is open. */
  isWheelOpen(): boolean {
    return this.wheel.isOpen();
  }

  openWheel(): void {
    if (!this.traveller || !this.wallet || this.building || this.isShopping() || this.map.isOpen()) return;
    if (!(this.traveller instanceof WalkTraveller)) return;
    this.releaseControls();
    this.wheel.open(this.wallet);
  }

  closeWheel(): void {
    this.wheel.close();
  }

  toggleAutoAim(): void {
    this.autoAimOn = !this.autoAimOn;
    if (!this.autoAimOn) {
      this.autoAimLock = null;
      this.autoAimEl.hidden = true;
    }
    this.onNotice?.(`Auto-aim ${this.autoAimOn ? 'ON' : 'OFF'}`);
  }

  toggleLaser(): void {
    this.laserOn = !this.laserOn;
    if (!this.laserOn) this.laser.hide();
    const color = this.wallet?.hasGreenLaser() ? 'green' : 'red';
    this.onNotice?.(`Laser sight ${this.laserOn ? `ON (${color})` : 'OFF'}`);
  }

  private startReload(gun: GunShape): void {
    if (!this.wallet) return;
    const ammo = this.wallet.getAmmo(gun);
    if (this.reload.start(gun, ammo)) {
      this.onNotice?.(`Reloading ${GUN_LABELS[gun].short}…`);
    }
  }

  private applyWheelSlot(slot: WheelSlot): void {
    if (!this.wallet) return;
    if (slot.kind === 'unarmed') {
      this.wallet.equipGun(null);
      this.reload.cancel();
      this.onNotice?.('Weapon holstered');
      return;
    }
    if (slot.kind === 'weapon') {
      this.wallet.equipGun(slot.id);
      this.reload.cancel();
      const ammo = this.wallet.getAmmo(slot.gun);
      this.onNotice?.(`Equipped ${slot.shortLabel} · ${ammo.mag}/${ammo.reserve}`);
      return;
    }
    // Usable item
    const spec = usableItemSpec(slot.id);
    if (!this.wallet.useItem(slot.id)) return;
    const notes: string[] = [];
    if (spec.heal) {
      const gained = this.pursuit.heal(spec.heal);
      notes.push(gained > 0 ? `+${Math.round(gained)} HP` : 'Health full');
    }
    if (spec.armor) {
      const gained = this.pursuit.addArmor(spec.armor);
      notes.push(gained > 0 ? `+${Math.round(gained)} Armor` : 'Armor full');
    }
    if (spec.sprintBoostSeconds && this.traveller instanceof WalkTraveller) {
      this.traveller.grantSprintBoost(spec.sprintBoostSeconds);
      notes.push(`${spec.sprintBoostSeconds}s sprint boost`);
    }
    this.showHealth();
    this.onNotice?.(`Used ${spec.name}${notes.length ? ` · ${notes.join(', ')}` : ''}`);
  }

  // ── Map and GPS ───────────────────────────────────────────

  /** Whether the full map is open. */
  isMapOpen(): boolean {
    return this.map.isOpen();
  }

  openMap(): void {
    if (!this.traveller || this.isShopping()) return;
    this.releaseControls();
    this.map.open();
  }

  closeMap(): void {
    this.map.close();
  }

  /** Sends the GPS to a point, in cells of the town on screen. */
  setWaypoint(at: Point, name: string): void {
    if (!this.world.state) return;
    this.waypoint = { x: at.x, z: at.z, name, cityId: this.world.state.id };
    this.gps.reset();
    this.guidance = null;
    this.onNotice?.(`Waypoint set · ${name}`);
  }

  clearWaypoint(): void {
    this.waypoint = null;
    this.gps.reset();
    this.guidance = null;
    this.showGps();
  }

  /**
   * The waypoint in cells of the town on screen. One set from another town of
   * the region is moved over once that town's tile is found; null until then.
   */
  private waypointHere(): Waypoint | null {
    const w = this.waypoint;
    const state = this.world.state;
    if (!w || !state) return null;
    if (w.cityId === state.id) return w;
    const size = this.world.size;
    for (let dz = -REGION_RADIUS; dz <= REGION_RADIUS; dz++) {
      for (let dx = -REGION_RADIUS; dx <= REGION_RADIUS; dx++) {
        if ((dx || dz) && this.world.region?.(dx, dz)?.town?.cityId === w.cityId) {
          this.waypoint = { ...w, x: w.x + dx * size, z: w.z + dz * size, cityId: state.id };
          return this.waypoint;
        }
      }
    }
    return null;
  }

  /** The roads of the whole region, as the GPS routes along them. */
  private roadNetwork(): RoadNetwork {
    const world = this.world, size = world.size;
    return {
      isRoad: (x, z) => world.surfaceAt(x + 0.5, z + 0.5) === 'road',
      cost: (x, z) => 1 / Math.max(0.25, world.roadSpeedAt(x + 0.5, z + 0.5)),
      minCost: 1 / FASTEST_ROAD,
      bounds: { x0: -REGION_RADIUS * size, z0: -REGION_RADIUS * size, x1: (REGION_RADIUS + 1) * size, z1: (REGION_RADIUS + 1) * size },
    };
  }

  /** Metres in a cell, as this trip's own gauge counts them. */
  private metresPerCell(): number {
    return this.traveller?.kind === 'drive' || this.traveller?.kind === 'horse' ? DRIVING_METRES_PER_CELL : METRES_PER_CELL;
  }

  /** Keeps the GPS's route and instruction up to date; announces arrival. */
  private updateGps(dt: number): void {
    const me = this.traveller!;
    const target = this.waypointHere();
    if (!target) {
      this.guidance = null;
      this.showGps();
      return;
    }
    // Drivers and walkers keep to the streets; in the air (a jetpack too), at sea or along for the ride, it points the way.
    const airborne = me instanceof WalkTraveller && me.flying;
    const roads = me.kind === 'drive' || me.kind === 'horse' || (me.kind === 'walk' && !airborne) ? this.roadNetwork() : null;
    this.guidance = this.gps.update(dt, me, me.yaw, target, roads);
    if (!this.guidance) {
      this.onNotice?.(`You have arrived · ${target.name}`);
      this.clearWaypoint();
      return;
    }
    this.showGps();
  }

  /** The GPS panel: the next instruction, where to, and how far. */
  private showGps(): void {
    const g = this.guidance;
    const target = this.waypoint;
    this.gpsEl.hidden = !g || !target;
    if (!g || !target) return;
    const metres = this.metresPerCell();
    const turnIn = formatDistance(g.turnIn, metres);
    const main = g.turn === 'left' || g.turn === 'right'
      ? g.turnIn < 0.8 ? `Turn ${g.turn} now` : `Turn ${g.turn} in ${turnIn}`
      : g.turn === 'uturn' ? 'Turn around'
      : g.turn === 'arrive' ? `Arrive in ${turnIn}`
      : g.turn === 'direct' ? `Head this way · ${turnIn}`
      : `Continue · ${turnIn}`;
    const sub = `${target.name} · ${formatDistance(g.remaining, metres)}${g.onRoads ? '' : ' as the crow flies'}`;
    if (this.gpsMain.textContent !== main) this.gpsMain.textContent = main;
    if (this.gpsSub.textContent !== sub) this.gpsSub.textContent = sub;
    const icon = TURN_ICONS[g.turn];
    if (this.gpsIcon.textContent !== icon) this.gpsIcon.textContent = icon;
    // Off the roads the arrow turns with the view, towards the waypoint.
    const me = this.traveller!;
    const angle = g.turn === 'direct' ? angleBetween(g.bearing, me.heading ?? me.yaw) : 0;
    this.gpsIcon.style.transform = angle ? `rotate(${angle.toFixed(3)}rad)` : '';
  }

  /** Every place the explorer can use, in the town on screen and on the region's other tiles; shops come last. */
  private allPois(): Poi[] {
    const state = this.world.state;
    if (!state) return [];
    const doors = this.world.doors();
    if (!this.homePois || this.homePoiDoors !== doors) {
      this.homePoiDoors = doors;
      this.homePois = [
        ...outdoorPois(state.grid, id => this.world.typeOf(id), 0, 0, state.name, getCulture(state.cultureId)),
        ...doorPois(doors, 0, 0, state.name),
      ];
    }
    const all = [...this.homePois];
    const size = this.world.size;
    for (let dz = -REGION_RADIUS; dz <= REGION_RADIUS; dz++) {
      for (let dx = -REGION_RADIUS; dx <= REGION_RADIUS; dx++) {
        const tile = (dx || dz) ? this.world.region?.(dx, dz) : null;
        if (!tile) continue;
        let cached = this.tilePoiCache.get(tile);
        if (!cached || cached.dx !== dx || cached.dz !== dz) {
          const ox = dx * size, oz = dz * size, town = tile.town?.name;
          cached = { dx, dz, pois: [
            // Boats and stunt tracks are only taken in the town on screen.
            ...outdoorPois(tile.grid, id => tile.typeOf(id), ox, oz, town).filter(p => p.category === 'car'),
            ...doorPois(tile.obstacles?.entrances ?? [], ox, oz, town),
          ] };
          this.tilePoiCache.set(tile, cached);
        }
        all.push(...cached.pois);
      }
    }
    // Where icons crowd, the first listed is the one drawn: civic places before shops.
    return [...all.filter(p => p.category !== 'shop'), ...all.filter(p => p.category === 'shop')];
  }

  private openShop(door: BuildingEntrance): void {
    if (!this.shopPanel || this.building || !door.shop) return;
    this.activeShopDoor = door;
    this.closeMap();
    this.releaseControls();
    this.shopPanel.open(door.shop);
  }

  /** Spawns a purchased dealership vehicle outside and plays the walk-out-and-board cutscene. */
  private async deliverPurchasedCar(car: { id: string; model: CarModelId; paint: number; name: string }): Promise<void> {
    const door = (this.traveller instanceof WalkTraveller ? this.traveller.currentEntrance : null) ?? this.activeShopDoor;
    this.activeShopDoor = null;
    if (!door || !(this.traveller instanceof WalkTraveller)) return;
    let mesh = createPlayerCarMesh(car.model, car.paint);
    if (!mesh) {
      try {
        await preloadPlayerCar(car.model);
      } catch {
        return;
      }
      mesh = createPlayerCarMesh(car.model, car.paint);
    }
    if (!mesh || !(this.traveller instanceof WalkTraveller)) return;
    const spot = dealershipDeliverySpot(door, this.world);
    const target = this.world.traffic.spawnParkedVehicle(mesh, spot.x, spot.z, spot.yaw);
    this.shopDoors.openDoor(door);
    this.traveller.exitAndBoardCar(this.world, target, door, car.name);
    this.releaseControls();
  }

  /** Whether the trip is parked for building. */
  isBuilding(): boolean {
    return this.building;
  }

  /** Parks the trip so the map takes clicks, or sets off again. */
  setBuilding(on: boolean): void {
    if (on && !this.traveller) return;
    if (on === this.building) return;
    this.building = on;
    this.releaseControls();
    this.hud.classList.toggle('drive-hud-building', on);
    setHudButton(this.buildEl, on ? HUD_ICONS.back : HUD_ICONS.build, on ? 'Drive on' : 'Build here');
    this.buildEl.title = on ? 'Back to the trip (B)' : 'Build from here (B)';
    this.setPrompt(on ? BUILD_HINT : '');
    if (!this.keysEl.hidden) this.showKeys(true);
  }

  /** A drag over the view while building, in pixels. */
  lookBy(dx: number, dy: number): void {
    if (!this.traveller) return;
    this.look.x += dx;
    this.look.y += dy;
  }

  /** Pixels between two fingers on the view; 0 with fewer down. */
  private pinchSpread(): number {
    if (this.pointers.size < 2) return 0;
    const [a, b] = [...this.pointers.values()];
    return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
  }

  /** Moves the camera farther (above 1) or nearer; a view from inside has no distance to change. */
  zoomBy(factor: number): void {
    const outside = this.traveller?.kind === 'walk' ? this.view === 0 : !this.shot.rigid;
    if (outside) this.orbit.zoom = clampZoom(this.orbit.zoom * factor);
  }

  /** Who a bullet can hit, beyond the buildings and cars explore mode already knows. */
  setGunTargets(targets: GunTargets | null): void {
    this.townPeople = targets;
  }

  /** Who sends a patrol car to a spot in the town on screen, in cells; false when there are none to send. */
  setPoliceCaller(call: ((x: number, z: number) => boolean) | null): void {
    this.callPolice = call;
  }

  /** How many stars the police want the explorer by, 0 to 5. */
  getWanted(): number {
    return this.wanted.stars;
  }

  /** Arrested with this many stars: the fine, the gun, and the search is over. */
  private bust(stars: number): void {
    const { paid, gun } = this.wallet?.arrest(stars * FINE_PER_STAR) ?? { paid: 0, gun: null };
    this.wanted.clear();
    const taken = this.sendTo([BuildingType.POLICE_STATION, BuildingType.POLICE_HQ]);
    this.onNotice?.(`Busted · ${formatCash(paid)} fine${gun ? ` · ${gun.name} confiscated` : ''}${taken ? ' · released at the police station' : ''}`);
  }

  /**
   * Puts the explorer on foot outside the nearest building of one of these
   * kinds in the town on screen. False, leaving them where they are, if the town has none.
   */
  private sendTo(types: readonly BuildingType[]): boolean {
    const me = this.traveller!;
    let best: { x: number; z: number } | null = null, bestDistance = Infinity;
    for (const b of this.world.state.buildings) {
      if (!types.includes(b.type) || b.construction) continue;
      const size = BUILDING_DEFS[b.type].size;
      const x = b.position.x + size.w / 2, z = b.position.z + size.d / 2;
      const distance = Math.hypot(x - me.x, z - me.z);
      if (distance < bestDistance) {
        best = { x, z };
        bestDistance = distance;
      }
    }
    if (!best) return false;
    if (me instanceof WalkTraveller) {
      if (!me.place(this.world, best.x, best.z, false)) return false;
      this.snapCamera = true;
      return true;
    }
    // Out of the car: it stays where it was stopped.
    const walker = new WalkTraveller();
    const stands = walker.place(this.world, best.x, best.z, false);
    walker.dispose();
    if (!stands) return false;
    me.handoff = { kind: 'walk', x: walker.x, z: walker.z, yaw: 0, exact: true };
    return true;
  }

  /**
   * The officers on foot: out of any police car that has pulled up nearby,
   * after the explorer, shooting once the stars call for it.
   */
  private updatePursuit(dt: number, grounded: boolean): void {
    const me = this.traveller!;
    const world = this.world;
    // First, so that nobody shoots at them for the stars they had.
    if (me instanceof WalkTraveller && me.deathDone) {
      this.wakeInHospital();
      me.revive();
    }
    const stars = this.wanted.stars;
    this.tripTime += dt;
    this.trafficImpactCooldown = Math.max(0, this.trafficImpactCooldown - dt);
    const walker = me instanceof WalkTraveller ? me : null;
    let trafficWasted = false, killer: { x: number; z: number } | undefined;
    if (this.trafficImpactSpeed > 0) {
      trafficWasted = this.pursuit.damage(Math.min(45, 10 + this.trafficImpactSpeed * 18));
      const dir = this.trafficImpactDir;
      this.trafficImpactSpeed = 0;
      this.trafficImpactDir = null;
      this.trafficImpactCooldown = 2.6;
      this.flashHurt();
      if (trafficWasted && dir) killer = { x: me.x - dir.x, z: me.z - dir.z };
      if (!trafficWasted && walker && dir) walker.hitByCar(dir.x, dir.z);
    }
    const feet = walker ? walker.height : world.groundY(me.x, me.z);
    if (stars) {
      for (const car of world.traffic.getCars()) {
        if (car.mesh.userData.vehicleModel !== 'police' || Math.abs(car.v) > 0.05) continue;
        if (Math.hypot(car.x - me.x, car.z - me.z) > OFFICERS_OUT_WITHIN) continue;
        if (this.tripTime - (this.deployed.get(car.mesh) ?? -Infinity) < OFFICERS_AGAIN_SECONDS) continue;
        this.deployed.set(car.mesh, this.tripTime);
        // One out of each front door.
        for (const side of [-1, 1]) {
          const x = car.x + Math.sin(car.yaw) * side * 0.16, z = car.z + Math.cos(car.yaw) * side * 0.16;
          if (!this.footBlocked(x, z)) this.pursuit.spawn(x, z, car.yaw);
        }
      }
    }
    if (!this.pursuit.officers.length && this.pursuit.health >= FULL_HEALTH) {
      this.showHealth();
      return;
    }
    const pursuitWorld = {
      blocked: (x: number, z: number) => this.footBlocked(x, z),
      sight: (ax: number, az: number, bx: number, bz: number) => {
        const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.05);
        for (let i = 1; i < steps; i++) {
          const x = ax + (bx - ax) * i / steps, z = az + (bz - az) * i / steps;
          const y = world.groundY(x, z) + EXPLORE_HUMAN_HEIGHT * 0.75;
          if (world.obstacles.hits(x, z, 0.004, y, y)) return false;
        }
        return true;
      },
    };
    if (me.kind === 'drive' && Math.abs(me.v) >= 0.11 && this.pursuit.officers.length) {
      const driven = world.traffic.getCars().find(c => c.leaving < 0 && Math.hypot(c.x - me.x, c.z - me.z) < 0.05);
      const boxes = driven ? vehicleBoxes(driven) : [{ x: me.x, z: me.z, yaw: me.yaw, halfLength: 0.24, halfWidth: 0.10 }];
      const hitOfficers = this.pursuit.hitByVehicle(boxes, Math.cos(me.yaw) * me.v, -Math.sin(me.yaw) * me.v, pursuitWorld);
      for (let i = 0; i < hitOfficers.length; i++) this.wanted.crime();
    }
    const tick = this.pursuit.update(dt, {
      x: me.x, z: me.z, speed: me.v, stars,
      reachable: grounded && !walker?.indoors && !walker?.isDying && feet - world.groundY(me.x, me.z) < EXPLORE_HUMAN_HEIGHT,
      exposure: me.kind === 'drive' ? 0.4 : 1,
    }, pursuitWorld);
    const chest = new THREE.Vector3(me.x * CELL_SIZE, feet + EXPLORE_HUMAN_HEIGHT * 0.7, me.z * CELL_SIZE);
    this.officers.update(dt, this.pursuit.officers, (x, z) => {
      const deck = world.obstacles.walkableTopAt(x, z, Infinity);
      return Math.max(world.groundY(x, z), Number.isFinite(deck) ? deck : -Infinity);
    }, chest);
    const muzzle = new THREE.Vector3();
    for (const shot of tick.shots) {
      this.officers.muzzle(shot.officer, muzzle);
      const end = chest.clone();
      // A miss goes wide and on past.
      if (!shot.hit) {
        end.add(new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.4, Math.random() - 0.5).multiplyScalar(0.25))
          .add(end.clone().sub(muzzle).normalize().multiplyScalar(1.5));
      }
      this.gunfire.shotFrom(muzzle, end, shot.hit);
      if (!shot.hit) continue;
      this.flashHurt();
      killer = shot.officer;
      walker?.flinch();
    }
    if (trafficWasted || tick.wasted) {
      me.handoff = null;
      // On foot they go down first, and wake up in hospital after.
      if (!walker?.die(killer)) this.wakeInHospital();
    } else if (tick.arrested && stars) {
      this.bust(stars);
    }
    this.showHealth();
  }

  /** Health ran out: patched up at the nearest hospital, for a bill, and the police call it off. */
  private wakeInHospital(): void {
    const paid = this.wallet?.bill(HOSPITAL_BILL) ?? 0;
    this.traveller!.handoff = null;
    this.wanted.clear();
    this.pursuit.recover();
    const taken = this.sendTo([BuildingType.HEALTH_HOSPITAL, BuildingType.HEALTH_CLINIC]);
    this.onNotice?.(`Wasted · ${formatCash(paid)} hospital bill${taken ? ' · discharged from the hospital' : ''}`);
  }

  private flashHurt(): void {
    this.hurtEl.classList.remove('drive-hurt-on');
    void this.hurtEl.offsetWidth;
    this.hurtEl.classList.add('drive-hurt-on');
  }

  /** Whether someone on foot cannot stand at a point of the street (allows walkable piers, avoids cars). */
  private footBlocked(x: number, z: number): boolean {
    const surface = this.world.surfaceAt(x, z);
    if (surface === 'outside') return true;
    const deck = this.world.obstacles.walkableTopAt(x, z, Infinity);
    if (surface === 'water' && !Number.isFinite(deck)) return true;
    const y = Math.max(this.world.groundY(x, z), Number.isFinite(deck) ? deck : -Infinity);
    if (this.world.obstacles.hits(x, z, 0.03, y + 0.06, y + EXPLORE_HUMAN_HEIGHT)) return true;
    const cars = this.world.traffic.getCars().filter(car => Math.abs(car.mesh.position.y - y) < 0.22);
    return overlap(vehicleBoxesNear(cars, x, z), x, z) > 0;
  }

  /** Keep the life and armor rings synchronized throughout exploration. */
  private showHealth(): void {
    this.statusGauge.setHealth(this.pursuit.health, FULL_HEALTH);
    this.statusGauge.setArmor(this.pursuit.armor, MAX_ARMOR);
  }

  /** Keeps the oxygen ring synchronized throughout exploration. */
  private showBreath(oxygen: number, _visible: boolean, scuba: boolean): void {
    this.statusGauge.setOxygen(oxygen, oxygen <= BREATH_LOW_THRESHOLD, scuba);
  }

  /** Counts the wanted level on: sends the police, lets it fade out of their sight, and makes the arrest. */
  private updateWanted(dt: number): void {
    const me = this.traveller!;
    let police = Infinity;
    if (this.wanted.stars) {
      for (const car of this.world.traffic.getCars()) {
        if (car.mesh.userData.vehicleModel !== 'police') continue;
        police = Math.min(police, Math.hypot(car.x - me.x, car.z - me.z));
      }
    }
    // Only someone on the ground can be stopped.
    const grounded = me.kind === 'walk' ? !(me as WalkTraveller).flying : me.kind === 'drive' || me.kind === 'horse';
    const tick = this.wanted.update(dt, grounded ? police : Math.max(police, 1), me.v);
    if (tick.call) this.callPolice?.(me.x, me.z);
    if (tick.busted) this.bust(tick.busted);
    this.updatePursuit(dt, grounded);
    const stars = this.wanted.stars;
    const shown = `${stars}${this.wanted.cooling ? 'c' : ''}`;
    if (shown === this.wantedShown) return;
    this.wantedShown = shown;
    this.wantedEl.hidden = !stars;
    this.wantedEl.textContent = '★'.repeat(stars) + '☆'.repeat(MAX_STARS - stars);
    this.wantedEl.classList.toggle('drive-wanted-cooling', this.wanted.cooling);
  }

  /** Hears each shot, with its weight from 0 (a light pistol) to 1 (a shotgun). */
  setGunshotListener(listener: ((weight: number) => void) | null): void {
    this.gunfire.onShot = listener;
  }

  /** Brings out the stick and buttons for a touch screen, or puts them away. */
  private setTouch(on: boolean): void {
    if (on === !!this.touchControls) return;
    if (this.traveller) this.releaseControls();
    if (on) {
      this.touchControls = new TouchControls({
        onPress: (control, down) => this.pressTouch(control, down),
        onLook: (dx, dy) => { this.look.x += dx; this.look.y += dy; },
      });
      this.hud.append(this.touchControls.element);
    } else {
      this.touchControls!.dispose();
      this.touchControls = null;
    }
    if (this.traveller) this.labelExit(this.traveller.kind);
  }

  /** By touch the button ends the trip; otherwise it may only get the player out of the vehicle. */
  private labelExit(kind: ExploreKind): void {
    setHudButton(this.exitEl, HUD_ICONS.exit, this.touchControls ? 'End trip' : EXPLORE_MODES[kind].exit);
  }

  /** A button of the touch controls went down or came up. */
  private pressTouch(control: TouchAction['control'], down: boolean): void {
    switch (control) {
      case 'use': if (down) this.usePending = true; break;
      case 'door': if (down) this.doorPending = true; break;
      case 'garage': if (down) this.garagePending = true; break;
      case 'crouch': if (down) this.crouchPending = true; break;
      case 'greet': if (down) this.greetPending = true; break;
      case 'stroke': if (down) this.changeStroke(); break;
      case 'sights': if (down) this.sightsUp = !this.sightsUp; break;
      case 'autoAim': if (down) this.toggleAutoAim(); break;
      case 'laser': if (down) this.toggleLaser(); break;
      case 'reload':
        if (down && this.traveller instanceof WalkTraveller && this.traveller.gunInHand) this.startReload(this.traveller.gunInHand);
        break;
      default:
        this.touch[control] = down;
        if (down) this.touchTaps.add(control);
    }
  }

  /** Lays the touch buttons out for what the traveller can do now, with what the prompt asks for lit. */
  private updateTouchControls(prompt: string): void {
    const t = this.traveller;
    if (!this.touchControls || !t) return;
    const walker = t instanceof WalkTraveller ? t : null, car = t instanceof CarTraveller ? t : null;
    const layout = touchLayout({
      kind: t.kind,
      gun: !!walker?.gunInHand && !isMeleeWeapon(walker.gunInHand),
      jet: !!walker?.flying && !walker.parachuting,
      parachute: walker?.parachuting ? walker.parachuteDeployed ? 'open' : 'packed' : null,
      bay: !!walker?.drivingBayTruck,
      bicycle: !!car?.isBicycle, sportbike: !!car?.isSportbike, vehicleArmed: !!car?.armament,
    });
    this.offers = touchOffers(prompt, layout);
    this.touchControls.setLayout(layout, this.offers, hasStick(t.kind), stickRuns(t.kind));
    const lit = promptedControls(prompt);
    if (this.sightsUp) lit.add('sights');
    if (this.autoAimOn) lit.add('autoAim');
    if (this.laserOn) lit.add('laser');
    this.touchControls.setLit(lit);
  }

  isActive(): boolean {
    return !!this.traveller;
  }

  /** Where the player is, in cells of the town on screen; null when not exploring. */
  /** The key of the building the player is walking around inside; null out of doors. */
  indoorsKey(): string | null {
    const t = this.traveller;
    return t instanceof WalkTraveller ? t.insideKey : null;
  }

  /** Lets the trip go of the keys while another screen, such as an editor, has them. */
  releaseInput(): void {
    this.releaseControls();
  }

  getPosition(): { x: number; z: number } | null {
    return this.traveller && { x: this.traveller.x, z: this.traveller.z };
  }

  /** Surface pilot hooks keep the existing road, bridge and interior rules in ExploreWorld. */
  surfaceAt(x: number, z: number) { return this.world.surfaceAt(x, z); }
  onSidewalk(x: number, z: number) { return this.world.onSidewalk(x, z); }
  groundContactY(x: number, z: number): number { return this.world.groundY(x, z); }
  setSurfacePilot(height: (x: number, z: number, base: number) => number, grip: (x: number, z: number) => number): void {
    this.world.surfaceHeight = height;
    this.world.surfaceGrip = grip;
  }
  /** What the vehicle being driven presses into soft ground; null for none. */
  getGroundTrack(): GroundTrack | null {
    return this.traveller instanceof CarTraveller ? this.traveller.groundTrack() : null;
  }
  setHoofprintListener(listener: NonNullable<ExploreWorld['onHoofprint']>): void {
    this.world.onHoofprint = listener;
  }
  getHeading(): number { return this.traveller?.yaw ?? 0; }

  /**
   * How close the player is to open water, 1 at the shore and 0 from about
   * six cells (300 m) inland. Samples rings around the player, so call it a
   * few times a second, not every frame.
   */
  waterNearby(): number {
    const at = this.getPosition();
    if (!at) return 0;
    const RINGS = 6;
    for (let r = 0; r <= RINGS; r++) {
      const steps = r === 0 ? 1 : 8 + 4 * r;
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        if (this.world.surfaceAt(at.x + Math.cos(a) * r, at.z + Math.sin(a) * r) === 'water') return 1 - r / (RINGS + 1);
      }
    }
    return 0;
  }

  getKind(): ExploreKind | null {
    return this.traveller?.kind ?? null;
  }

  /** The explore method last used by the player, or null if none has been used yet. */
  getLastUsedKind(): ExploreKind | null {
    return this.lastUsedKind ?? this.lastStreet.get()?.kind ?? null;
  }

  /** Whether the explore camera is currently below the water surface, and how deep (world units). */
  underwaterState(): Readonly<{ active: boolean; depth: number }> {
    return this.underwater;
  }

  private setUnderwaterState(active: boolean, depth = 0): void {
    const d = active ? Math.max(0, depth) : 0;
    this.underwater.active = active;
    this.underwater.depth = d;
    this.underwaterEl.classList.toggle('drive-underwater-on', active);
    const depthT = active ? Math.min(1, d / 1.8) : 0;
    this.underwaterEl.style.setProperty('--uw-depth', depthT.toFixed(3));
    this.sceneManager.setUnderwater(active, d);
  }

  getSession(cityId: string): ExploreSession | null {
    const t = this.traveller;
    if (!t) return null;
    const position = t instanceof WalkTraveller ? t.getResumePosition() : { x: t.x, z: t.z, yaw: t.yaw };
    return { cityId, kind: t.kind, ...position,
      view: this.view, helicopter: this.helicopter, y: t instanceof FlyTraveller || t instanceof PlaneTraveller ? t.y : undefined };
  }

  restore(session: ExploreSession, state: CityState, glide = true): boolean {
    if (session.cityId !== state.id) return false;
    this.helicopter = session.helicopter;
    this.aircraftPicker.querySelector('select')!.value = this.helicopter;
    // Traffic is regenerated on reload. If the former ride is gone, resume on foot nearby.
    const started = this.start(session.kind, state, session, session, glide)
      || this.start('walk', state, session, session, glide);
    if (started) this.setView(Math.min(session.view, this.traveller!.views.length - 1));
    return started;
  }

  /** Whether this kind of trip is possible in the city at all. */
  canStart(kind: ExploreKind, state: CityState): boolean {
    if (kind === 'drive') return state.buildings.some(b => isRoad(b.type)) || !!this.fleets?.().length;
    if (kind === 'boat' || kind === 'swim') return state.grid.some(column => column.some(cell => cell.terrain === 'water'));
    if (kind === 'ride') return this.world.traffic.getCars().length > 0 || this.world.boats.getBoats().length > 0;
    if (kind === 'train') return this.world.trains.hasNetwork(state);
    return true;
  }

  /**
   * Fetches the models a trip of `kind` shows first, so they are ready before the camera glides
   * down: the character always (on foot and at the wheel), the player's car, or the chosen helicopter.
   * Failures are left for the trip itself to report.
   */
  preload(kind: ExploreKind = 'drive'): void {
    const quiet = (p: Promise<unknown>) => void p.catch(() => {});
    quiet(preloadExplorer());
    if (kind === 'drive') quiet(preloadPlayerCar((this.wallet ?? activeWallet())?.car().model ?? 'civic'));
    if (kind === 'horse') quiet(loadHorse());
    if (kind === 'fly' && this.helicopter !== 'scout') quiet(this.helicopter === 'pubg' ? loadPubgHelicopter() : loadSeahawk());
  }

  /**
   * Sets off near a ground point (in cells), or near the view without one.
   * Returns false if there is nowhere suitable close enough.
   */
  start(kind: ExploreKind, state: CityState, at?: { x: number; z: number }, resume?: ExploreSession, glide = true): boolean {
    // Setting off from the overview sinks into the street; changing one trip for another cuts.
    const from = glide && !this.traveller ? this.cameraController.overviewPose() : undefined;
    // Arrive facing the way the overview looked, so the glide down doesn't swing round.
    const facing = from ? this.cameraController.getRotationAngle() + Math.PI / 2 : undefined;
    if (this.traveller) this.stop(false, false);
    this.world.sync(state);
    this.paintCityImage(state);

    const traveller = this.create(kind);
    const target = this.cameraController.getTarget();
    const tx = at ? at.x : target.x / CELL_SIZE;
    const tz = at ? at.z : target.z / CELL_SIZE;
    if (!traveller.place(this.world, tx, tz, !!at, resume, facing)) {
      traveller.dispose();
      return false;
    }
    this.mount(traveller);
    this.townKey = null;
    this.showTown();
    this.releaseControls();
    this.updateOcean(state);
    this.signs.sync(this.world.shopDoors(), (x, z) => this.world.groundY(x, z));
    this.shopDoors.sync(this.world.shopDoors(), (x, z) => this.world.groundY(x, z));
    this.scene.add(this.signs.group, this.shopDoors.group, this.gunfire.group, this.vehicleOrdnance.group, this.laser.group, this.officers.group, this.marineLife.group, this.horses.group);
    this.sceneManager.setCloseUp(true, from);
    this.hud.hidden = false;
    this.statusGauge.setVisible(true);
    this.showHealth();
    this.showBreath(1, false, Boolean(this.wallet?.hasScubaSuit()));
    this.updateStatusWeapon(traveller instanceof WalkTraveller ? traveller : null);
    document.body.classList.add('driving');
    return true;
  }

  /** `borrowed`: the vehicle comes from the street (a bike), not from the player's garage. */
  private create(kind: ExploreKind, target?: Rideable, borrowed = false, plane?: BoardablePlane): Traveller {
    switch (kind) {
      case 'drive': return new CarTraveller(!target && !borrowed, this.wallet?.car());
      case 'walk': return new WalkTraveller();
      case 'fly': return new FlyTraveller(this.helicopter);
      case 'plane': return new PlaneTraveller(plane);
      case 'boat': return new BoatTraveller(this.ocean);
      case 'ride': return new RideTraveller();
      case 'train': return new TrainTraveller();
      case 'swim': return new SwimTraveller(this.ocean);
      case 'horse': return new HorseTraveller();
    }
  }

  private lastUsedKind: ExploreKind | null = null;

  private mount(traveller: Traveller): void {
    this.traveller = traveller;
    this.lastUsedKind = traveller.kind;
    this.aircraftPicker.hidden = traveller.kind !== 'fly';
    this.scene.add(traveller.object);
    if (traveller.environment) this.scene.add(traveller.environment);
    this.setPrompt('');
    this.labelExit(traveller.kind);
    this.setView(0);
    this.hud.dataset.mode = traveller.kind;
    if (traveller.kind !== 'swim') this.setUnderwaterState(false, 0);
  }

  /** Swaps traveller mid-trip, keeping the camera where it is so the cut eases over. */
  private switchTo(handoff: Handoff): void {
    const old = this.traveller!;
    old.handoff = null;
    let next: Traveller | null = null;
    for (const kind of [handoff.kind, handoff.fallback]) {
      if (!kind) continue;
      const candidate = this.create(kind, handoff.target, !!handoff.bike, handoff.plane);
      const ok = candidate instanceof CarTraveller && handoff.fireTruck
        ? candidate.board(this.world, this.world.traffic.spawnDrivenFireTruck(handoff.x, handoff.z, handoff.yaw))
        : candidate instanceof CarTraveller && handoff.bike
        ? candidate.rideStreetBike(this.world, handoff.bike)
        : candidate instanceof HorseTraveller && handoff.horse
        ? candidate.mount(this.world, handoff.horse)
        : candidate instanceof CarTraveller && handoff.target
        ? candidate.board(this.world, handoff.target)
        : candidate instanceof RideTraveller && handoff.target
        ? (candidate.board(this.world, handoff.target, !!handoff.vessel, handoff), true)
        : candidate instanceof PlaneTraveller && handoff.plane
        ? candidate.board(this.world, handoff.plane)
        : candidate instanceof WalkTraveller && handoff.parachute
        ? (candidate.startParachute(
            this.world, handoff.x, handoff.z, handoff.parachute.y,
            handoff.parachute.vx, handoff.parachute.vz, handoff.parachute.yaw,
          ), true)
        : candidate.place(this.world, handoff.x, handoff.z, true, handoff.exact ? { yaw: handoff.yaw, y: handoff.y } : undefined);
      if (ok) {
        next = candidate;
        break;
      }
      candidate.dispose();
    }
    if (!next) return;
    if (old instanceof WalkTraveller && next instanceof CarTraveller && next.supportsDriver) {
      next.enterCharacter(old.takeCharacter());
    } else if (old instanceof WalkTraveller && next instanceof HorseTraveller) {
      next.enterCharacter(old.takeCharacter());
    } else if (old instanceof WalkTraveller && next instanceof SwimTraveller) {
      next.acceptCharacter(old.takeCharacter().character);
      if (handoff.plunge) next.plungeIn(handoff.plunge);
      else next.splashIn();
    } else if (old instanceof WalkTraveller && next instanceof RideTraveller && next.onDeck) {
      next.acceptCharacter(old.takeCharacter().character);
    } else if ((old instanceof CarTraveller || old instanceof HorseTraveller || old instanceof SwimTraveller || old instanceof RideTraveller) && (next instanceof WalkTraveller || next instanceof SwimTraveller)) {
      const character = old.takeCharacter();
      if (character) next.acceptCharacter(character);
    }
    if (next instanceof PlaneTraveller && handoff.plane) {
      if (handoff.plane.landedId !== undefined) this.landedPlanes.take(handoff.plane.landedId);
      else if (handoff.plane.airportId !== undefined && handoff.plane.standIndex !== undefined) {
        this.world.airTraffic?.claimPlane(handoff.plane.airportId, handoff.plane.standIndex);
      }
    }
    if (old instanceof PlaneTraveller) {
      if (handoff.parachute) {
        const airportId = old.airportId;
        const standIndex = old.standIndex;
        this.landedPlanes.addGliding({
          kind: old.planeKind,
          livery: old.livery,
          x: old.x,
          y: old.y,
          z: old.z,
          yaw: old.yaw,
          pitch: old.pitch,
          roll: old.roll,
          speed: old.v,
          onDone: airportId !== undefined && standIndex !== undefined
            ? () => this.world.airTraffic?.releasePlane(airportId, standIndex)
            : undefined,
        });
      } else {
        this.landedPlanes.park({
          kind: old.planeKind,
          livery: old.livery,
          x: old.x,
          z: old.z,
          y: old.y,
          yaw: old.yaw,
          airportId: old.airportId,
          standIndex: old.standIndex,
        });
      }
    }
    // The horse waits where its rider got down.
    if (old instanceof HorseTraveller) old.release();
    // Out of a sinking car: the swimmer watches it go down, and clears it away once it is under.
    const wreck = old instanceof CarTraveller && next instanceof SwimTraveller ? old.abandon() : null;
    if (wreck) (next as SwimTraveller).adoptWreck(wreck);
    else {
      this.scene.remove(old.object);
      old.dispose();
    }
    this.world.traffic.setPlayer(null);
    // Step out facing the way the car was going.
    if ((next instanceof WalkTraveller && !handoff.parachute) || next instanceof SwimTraveller) next.face(handoff.yaw);
    this.mount(next);
    this.snapCamera = false;
    this.onChange?.(next.kind);
  }

  /** Parks and hands the view back to the city camera, over where the trip ended. */
  /** Hears every crash the player's car is in, with its strength 0..1. */
  setFootstepListener(listener: NonNullable<ExploreWorld['onFootstep']>): void {
    this.world.onFootstep = listener;
  }

  /** The engine of the vehicle being driven or flown; null on foot or as a passenger. */
  getEngine(): EngineState | null {
    return this.traveller?.engineState?.() ?? null;
  }

  /** The bikes standing in the town's streets, for the explorer to ride. */
  setStreetBikes(bikes: StreetBikes): void {
    this.world.bikes = bikes;
  }

  /** The horses in the town's pastures, for the explorer to ride. */
  setPastures(pastures: Pastures): void {
    this.horses.pastures = pastures;
  }

  /** Lets walkers board parked planes at the town's airports. */
  setAirTraffic(airTraffic: AirTraffic): void {
    this.world.airTraffic = airTraffic;
  }

  /** Connects soft player-vs-crowd separation when walking on foot. */
  setCrowdSeparator(separator: ((x: number, z: number, radius: number) => { dx: number; dz: number } | null) | undefined): void {
    this.world.separateCrowd = separator;
  }

  /** Connects the people in the street, who react to the player waving, threatening or shooting. */
  setCrowdReactions(crowd: CrowdReactions | undefined): void {
    this.world.crowd = crowd;
  }

  /** The vehicle being driven ran into something loose and lost `loss` of its speed. */
  bumpVehicle(loss: number): void {
    this.traveller?.bump?.(loss);
  }

  /** Hears every splash the player makes: swimming strokes, jumping in, a car going in. */
  setSplashListener(listener: (strength: number) => void): void {
    this.world.onSplash = listener;
  }

  /** A traffic vehicle detonated: apply one secondary blast and its sound/crowd response. */
  vehicleExplosion(model: THREE.Object3D): void {
    if (!this.isActive()) return;
    const at = model.getWorldPosition(new THREE.Vector3());
    const x = at.x / CELL_SIZE, z = at.z / CELL_SIZE;
    at.y = this.world.groundY(x, z) + .08;
    this.gunfire.vehicleBlast(at, this.world, model);
    this.world.blastAt(x, at.y, z, x, z);
  }

  setCrashListener(listener: (strength: number) => void): void {
    this.world.onCrash = listener;
  }

  /**
   * Lets travellers carry on past the town's edge, onto the tiles `region`
   * returns, among the cars and trains of the towns there.
   */
  setRegion(
    region: RegionLookup | null,
    fleets: FleetLookup | null = null,
    woods: ((dx: number, dz: number) => ObstacleMap | null) | null = null,
  ): void {
    this.world.region = region;
    this.world.woods = woods;
    this.fleets = fleets;
  }

  /** The sea to draw during trips on coast sites. */
  setOcean(ocean: Ocean): void {
    this.ocean = ocean;
  }

  /**
   * Show the sea on a coast site, built from the region's water cells; the
   * map is built again when another tile of the region has loaded.
   */
  private updateOcean(state: CityState): void {
    const ocean = this.ocean;
    if (!ocean) return;
    if (!getSite(state.siteId)?.coast) {
      ocean.setVisible(false);
      this.oceanKey = '';
      return;
    }
    const size = state.grid.length;
    const waterEditSig = state.terrainEdits
      ? `f:${state.terrainEdits.floodedCells?.length ?? 0}:${state.terrainEdits.floodedCells?.[0] ?? ''}:r:${state.terrainEdits.reclaimedCells?.length ?? 0}`
      : '';
    let key = `${state.id}:${size}:${waterEditSig}`;
    for (let dz = -REGION_RADIUS; dz <= REGION_RADIUS; dz++) {
      for (let dx = -REGION_RADIUS; dx <= REGION_RADIUS; dx++) {
        const tile = (dx || dz) && this.world.region?.(dx, dz);
        if (!tile) {
          key += ':';
          continue;
        }
        let id = this.tileIds.get(tile);
        if (id === undefined) this.tileIds.set(tile, id = this.nextTileId++);
        key += `:${id}`;
      }
    }
    if (key !== this.oceanKey) {
      this.oceanKey = key;
      const across = 2 * REGION_RADIUS + 1;
      const width = size * across;
      const origin = -REGION_RADIUS * size;
      const water = new Uint8Array(width * width);
      for (let zi = 0; zi < width; zi++) {
        for (let xi = 0; xi < width; xi++) {
          if (this.world.surfaceAt(origin + xi + 0.5, origin + zi + 0.5) === 'water') water[zi * width + xi] = 1;
        }
      }
      ocean.setWater(water, width, width, origin, origin);
    }
    ocean.setVisible(true);
  }

  setShellBlastHandler(handler: ExploreWorld['shellBlast']): void { this.world.shellBlast = handler; }

  /** Charges garage repairs and fuel to the city treasury. */
  setServicePayer(payer: ExploreWorld['payService']): void {
    this.world.payService = payer;
  }

  /**
   * The town on screen is now the one whose origin is (dx, dz) cells from the last: the trip
   * goes on as it was, moved into the new town's cells. The police of the last town give up.
   */
  rebase(dx: number, dz: number): void {
    const traveller = this.traveller;
    if (!traveller) return;
    traveller.x -= dx;
    traveller.z -= dz;
    const shift = new THREE.Vector3(dx * CELL_SIZE, 0, dz * CELL_SIZE);
    this.camPos.sub(shift);
    this.camLook.sub(shift);
    // Moved now, not next frame: the new town may be drawn before the trip moves again.
    traveller.object.position.sub(shift);
    this.landedPlanes.shift(dx, dz);
    this.horses.sendHome();
    if (this.traveller instanceof HorseTraveller) this.traveller.leaveTown();
    this.marineLife.shift(dx, dz);
    this.sceneManager.camera.position.sub(shift);
    this.sceneManager.camera.updateMatrixWorld();
    this.gunfire.clear();
    this.vehicleOrdnance.clear();
    this.wanted.clear();
    this.pursuit.reset();
    this.trafficImpactSpeed = this.trafficImpactCooldown = 0;
    this.officers.clear();
    this.wantedEl.hidden = true;
    this.wantedShown = '';
    this.world.traffic.setPlayer(null);
    this.townKey = null;
  }

  /** Saves where this trip is, in cells of the town on screen. Indoors, the spot outside the door is kept. */
  private rememberStreet(t: Traveller): void {
    const cityId = this.screenCityId ?? this.world.state?.id;
    if (!cityId) return;
    const position = t instanceof WalkTraveller ? t.getResumePosition() : { x: t.x, z: t.z, yaw: t.yaw };
    this.lastStreet.remember({
      cityId, kind: t.kind, ...position,
      view: this.view, helicopter: this.helicopter, y: t instanceof FlyTraveller || t instanceof PlaneTraveller ? t.y : undefined,
    });
  }

  /** Whether a trip in this city has ended, leaving a spot to go back to. */
  hasLastLocation(): boolean {
    return this.lastStreet.has();
  }

  getLastLocation(): LastStreetLocation | null {
    return this.lastStreet.get();
  }

  /** Forgets the last street spot, such as when another city is opened or this one is restarted. */
  clearLastLocation(): void {
    this.lastStreet.clear();
  }

  /**
   * The town on screen changed. A trip that ended in a neighbouring town opens that town, so the
   * remembered spot moves into its cells; opening any other city, or restarting this one, forgets it.
   */
  lastLocationTownChanged(cityId: string, restarted = false, endedTripIn?: { dx: number; dz: number } | null): void {
    const last = this.lastStreet.get();
    this.screenCityId = cityId;
    if (!last) return;
    if (restarted) this.lastStreet.clear();
    else if (endedTripIn && cityId !== last.cityId) this.lastStreet.shift(endedTripIn.dx, endedTripIn.dz, cityId);
    else if (cityId !== last.cityId) this.lastStreet.clear();
  }

  /**
   * Goes straight back to where the last trip ended, as the same kind of trip (on foot if that
   * kind cannot be put back in place), facing the same way. If the spot is blocked now, such as by
   * a building placed there, the nearest spot where the player can stand or drive is used.
   * Returns false if there is nowhere to go back to.
   */
  returnToLastLocation(state: CityState, glide = true): boolean {
    const last = this.lastStreet.get();
    if (!last || this.traveller) return false;
    this.world.sync(state);
    const size = state.grid.length;
    const at = LastStreetMemory.clampToRegion(last.x, last.z, size, REGION_RADIUS);
    this.helicopter = last.helicopter;
    this.aircraftPicker.querySelector('select')!.value = this.helicopter;
    const kind = LastStreetMemory.returnKind(last.kind);
    const session = (k: ExploreKind): ExploreSession => ({
      cityId: state.id, kind: k, ...at, yaw: last.yaw, y: k === 'fly' || k === 'plane' ? last.y : undefined,
      view: last.view, helicopter: last.helicopter,
    });
    // Resume exactly, or at the nearest suitable spot; a vehicle that cannot go back there comes back on foot.
    const started = this.start(kind, state, at, session(kind), glide)
      || (kind !== 'walk' && this.start('walk', state, at, session('walk'), glide));
    if (started) this.setView(Math.min(last.view, this.traveller!.views.length - 1));
    return started;
  }

  /**
   * Ends the trip; `chosen` when the player stopped it themselves, so they arrive where they are.
   * The camera rises back to the overview unless `glide` is false, as when another town is opened.
   */
  stop(chosen = false, glide = true): void {
    const traveller = this.traveller;
    if (!traveller) return;
    this.rememberStreet(traveller);
    this.world.boats.setDeckWalker(null);
    const camera = this.sceneManager.camera;
    const from = glide ? { position: camera.position.clone(), quaternion: camera.quaternion.clone() } : undefined;
    this.traveller = null;
    this.closeShop();
    this.closeMap();
    this.gpsEl.hidden = true;
    this.signs.group.removeFromParent();
    this.shopDoors.group.removeFromParent();
    this.marineLife.group.removeFromParent();
    this.marineLife.reset();
    this.horses.group.removeFromParent();
    this.gunfire.group.removeFromParent();
    this.vehicleOrdnance.group.removeFromParent();
    this.gunfire.clear();
    this.vehicleOrdnance.clear();
    this.laser.group.removeFromParent();
    this.laser.hide();
    this.reload.cancel();
    this.wheel.close();
    this.autoAimLock = null;
    this.autoAimEl.hidden = true;
    this.combatHud.hidden = true;
    this.statusGauge.setVisible(false);
    this.crosshair.hidden = true;
    this.updateOptics(null);
    this.restoreIndoorFov();
    this.doorFade = 0;
    this.lastIndoorTransition = -1;
    this.doorFadeEl.style.opacity = '0';
    this.wanted.clear();
    this.pursuit.reset();
    this.trafficImpactSpeed = this.trafficImpactCooldown = 0;
    this.officers.clear();
    this.officers.group.removeFromParent();
    this.showHealth();
    this.showBreath(1, false, false);
    this.wantedEl.hidden = true;
    this.wantedShown = '';
    this.setUnderwaterState(false, 0);
    this.setBuilding(false);
    this.releaseControls();
    this.scene.remove(traveller.object);
    traveller.dispose();
    this.horses.sendHome();
    this.world.traffic.setPlayer(null);
    this.ocean?.setVisible(false);
    this.sceneManager.setCloseUp(false, from);
    this.sceneManager.setPerspective(this.cameraController.isPerspectiveView());
    this.cameraController.lookAt(traveller.x * CELL_SIZE, traveller.z * CELL_SIZE);
    this.hud.hidden = true;
    document.body.classList.remove('driving');
    this.onExit?.(chosen ? { x: traveller.x, z: traveller.z } : null);
  }

  update(deltaTime: number, state: CityState | null): void {
    const traveller = this.traveller;
    if (!traveller) return;
    if (!state) {
      this.stop(false, false);
      return;
    }
    if (this.world.sync(state)) this.paintCityImage(state);
    this.updateOcean(state);
    this.signs.sync(this.world.shopDoors(), (x, z) => this.world.groundY(x, z));
    this.shopDoors.sync(this.world.shopDoors(), (x, z) => this.world.groundY(x, z));
    const pay = this.wallet?.work(deltaTime) ?? 0;
    if (pay) this.onNotice?.(`Paycheck · ${formatCash(pay)} in your wallet`);

    const rawDt = Math.min(deltaTime, 0.05);
    const wheelOpen = this.wheel.isOpen();
    // Subtle tactical slow-motion while choosing from the weapon & item wheel.
    const dt = wheelOpen ? rawDt * 0.25 : rawDt;
    if (this.pointers.size === 0 && this.canHoverLook()) {
      const rect = this.canvas.getBoundingClientRect();
      this.look.x += this.hoverLook.edgeDelta(dt, rect.left, rect.width);
    }
    const lookMag = Math.hypot(this.look.x, this.look.y);
    const k = this.keys, t = { ...this.touch };
    for (const control of this.touchTaps) t[control] = true;
    this.touchTaps.clear();
    const stick = this.touchControls && stickInput(this.touchControls.stick, traveller.kind, t.forward || t.back,
      traveller instanceof WalkTraveller && traveller.flying);
    // Keys held as well have the say.
    const byKey = k.forward || k.back || k.left || k.right;
    if (traveller instanceof WalkTraveller) {
      traveller.setReloadProgress(this.reload.reloading ? this.reload.progress : 0);
    }
    // Parked to build, in a shop, reading the map or choosing from the wheel: freeze movement controls.
    const isBicycle = traveller instanceof CarTraveller && traveller.isBicycle;
    if (traveller instanceof SwimTraveller) {
      traveller.setScubaEquipped(Boolean(this.wallet?.hasScubaSuit()));
    }
    if (this.building || this.isShopping() || this.map.isOpen() || wheelOpen || this.inputBlocked?.()) traveller.update(dt, {
      ...idle(), action: (traveller.kind === 'drive' && !isBicycle) || traveller.kind === 'boat',
      use: false, door: false, lookX: wheelOpen ? 0 : this.look.x, lookY: wheelOpen ? 0 : this.look.y,
    }, this.world);
    else traveller.update(dt, {
      forward: k.forward || t.forward || !!stick?.forward,
      back: k.back || t.back || !!stick?.back,
      left: k.left || !!stick?.left,
      right: k.right || !!stick?.right,
      action: k.action || t.action,
      shift: k.shift || t.shift || !!stick?.shift,
      throttleUp: k.throttleUp || t.throttleUp,
      throttleDown: k.throttleDown || t.throttleDown,
      use: this.usePending,
      door: this.doorPending,
      garage: this.garagePending,
      crouch: this.crouchPending,
      greet: this.greetPending,
      threaten: this.threatenPending,
      fire: k.fire || t.fire || this.mouseFire || this.tapFire,
      aim: this.mouseAim || this.ctrlSince !== null || this.sightsUp,
      wheelie: k.wheelie || t.wheelie,
      stoppie: k.stoppie || t.stoppie,
      steer: byKey ? undefined : stick?.steer,
      ahead: byKey ? undefined : stick?.ahead,
      dive: k.dive || t.dive,
      lookX: this.look.x,
      lookY: this.look.y,
    }, this.world);
    this.tapFire = false;
    if (traveller instanceof SwimTraveller) {
      this.showBreath(traveller.breath, traveller.isSubmerged || traveller.breath < 0.999, traveller.hasScuba);
      const drownDamage = traveller.consumeDrownDamage();
      if (drownDamage > 0) {
        const drowned = this.pursuit.damage(drownDamage);
        this.flashHurt();
        this.showHealth();
        if (drowned) {
          const paid = this.wallet?.bill(HOSPITAL_BILL) ?? 0;
          traveller.handoff = null;
          this.wanted.clear();
          this.pursuit.recover();
          this.showBreath(1, false, false);
          const taken = this.sendTo([BuildingType.HEALTH_HOSPITAL, BuildingType.HEALTH_CLINIC]);
          this.onNotice?.(`Drowned · ${formatCash(paid)} hospital bill${taken ? ' · discharged from the hospital' : ''}`);
        }
      }
    } else {
      this.showBreath(1, false, false);
    }
    const activeTraveller = this.traveller ?? traveller;
    const marineStep = this.marineLife.update(dt, this.world, {
      x: activeTraveller.x,
      z: activeTraveller.z,
      y: activeTraveller.object.position.y,
      swimming: activeTraveller instanceof SwimTraveller,
    });
    if (marineStep.sharkWarning) {
      this.onNotice?.('Shark nearby · swim back to shallow water!');
    }
    if (marineStep.biteDamage > 0 && activeTraveller instanceof SwimTraveller) {
      activeTraveller.applyKnockback(marineStep.knockbackX, marineStep.knockbackZ, this.world);
      const mauled = this.pursuit.damage(marineStep.biteDamage);
      this.flashHurt();
      this.showHealth();
      if (mauled) {
        const paid = this.wallet?.bill(HOSPITAL_BILL) ?? 0;
        activeTraveller.handoff = null;
        this.wanted.clear();
        this.pursuit.recover();
        this.showBreath(1, false, false);
        const taken = this.sendTo([BuildingType.HEALTH_HOSPITAL, BuildingType.HEALTH_CLINIC]);
        this.onNotice?.('Shark attack · ' + formatCash(paid) + ' hospital bill' + (taken ? ' · discharged from the hospital' : ''));
      } else {
        this.onNotice?.('Shark bite! Swim to shallow water');
      }
    }
    const onFoot = this.traveller instanceof WalkTraveller && !this.traveller.indoors ? this.traveller : null;
    const ashore = onFoot ?? (this.traveller instanceof CarTraveller ? this.traveller : null);
    this.world.boats.setDeckWalker(ashore ? { x: ashore.x, z: ashore.z, y: ashore.object.position.y / CELL_SIZE, driving: !onFoot } : null);
    this.shopDoors.update(dt, kind => this.world.shopOpen(kind), onFoot, this.traveller);
    this.signs.update(this.traveller);
    this.gunfire.update(dt);
    this.vehicleOrdnance.update(dt);
    this.landedPlanes.update(dt);
    this.horses.update(dt, activeTraveller.x, activeTraveller.z);
    this.updateWanted(dt);
    // On foot and as a passenger, the traveller itself turns the view.
    if (traveller.kind === 'drive' || traveller.kind === 'fly' || traveller.kind === 'boat' || traveller.kind === 'swim' || traveller.kind === 'horse') {
      if (!this.shot.rigid && !(traveller instanceof CarTraveller && traveller.armament?.aiming)) this.orbit.update(dt, this.look.x, this.look.y, this.pointers.size > 0, traveller.v);
    }
    this.look.x = this.look.y = 0;
    this.usePending = false;
    this.doorPending = false;
    this.garagePending = false;
    this.crouchPending = false;
    this.greetPending = this.threatenPending = false;
    if (traveller.handoff) {
      this.switchTo(traveller.handoff);
      // A failed handoff stays put; the traveller cleared nothing, so drop the request.
      if (this.traveller) this.traveller.handoff = null;
    }
    const current = this.traveller!;
    const walker = current instanceof WalkTraveller ? current : null;
    if (walker) {
      this.world.traffic.setPlayer(
        this.wanted.stars > 2
          ? walker.trafficPose(this.world, this.recordTrafficImpact)
          : walker.trafficPose(this.world, undefined, this.recordTrafficImpact),
      );
    }
    const armed = !!walker && walker.armed && !this.building && !this.isShopping() && !this.map.isOpen() && !wheelOpen;
    this.emptyFlash = Math.max(0, this.emptyFlash - rawDt);
    const finishedReload = this.reload.update(rawDt, walker?.gunInHand ?? null);
    if (finishedReload && this.wallet) {
      const loaded = this.wallet.finishReload(finishedReload);
      if (loaded > 0) this.onNotice?.(`Reloaded ${GUN_LABELS[finishedReload].short}`);
    }
    const vehicleArmed = current instanceof CarTraveller && !!current.armament && !this.building && !this.isShopping() && !this.map.isOpen() && !wheelOpen && !this.inputBlocked?.();
    if (!armed && !vehicleArmed) {
      this.sightsUp = false;
      this.ctrlSince = null;
    }
    this.crosshair.hidden = !armed && !vehicleArmed;
    this.updateOptics(armed ? walker : null, vehicleArmed && current instanceof CarTraveller ? current : null);
    const prompt = current.prompt?.() ?? '';
    this.updateTouchControls(prompt);
    this.setPrompt(this.building ? BUILD_HINT : vehicleArmed && current instanceof CarTraveller ? `${current.armament!.label} · ${current.armament!.cooldown > .15 ? 'Reloading…' : 'Ready'} · RMB / Ctrl aim · LMB / Q fire` : prompt);
    this.updateIndoorPresentation(walker, rawDt);
    this.updateCamera(dt);
    this.updateAutoAim(armed ? walker : null, rawDt, lookMag);
    this.updateLaserSight(armed ? walker : null);
    this.updateStatusWeapon(walker);
    this.updateCombatHud(walker && !this.building && !this.isShopping() && !this.map.isOpen() ? walker : null);
    this.showTown();
    this.updateGps(dt);
    this.drawMinimap();
    this.map.draw();
    const [value, unit] = current.gauge();
    this.speedEl.textContent = value;
    this.unitEl.textContent = current instanceof CarTraveller ? `${unit} · ${current.gearLabel()}` : unit;
  }

  /** Names the town under the player, and tells onTownChange when they cross into another. */
  private showTown(): void {
    const me = this.traveller!;
    const town = this.world.townAt(me.x, me.z);
    const key = town?.cityId ?? '';
    if (key === this.townKey) return;
    const first = this.townKey === null;
    this.townKey = key;
    this.townEl.textContent = town?.name ?? 'Open country';
    this.townEl.classList.toggle('drive-town-open', !town);
    if (town && !first) this.onTownChange?.(town);
  }

  /** X in the water: the next surface stroke. */
  private changeStroke(): void {
    if (this.traveller instanceof SwimTraveller) this.onNotice?.(this.traveller.cycleStroke());
  }

  cycleCamera(): void {
    if (!this.traveller) return;
    this.setView((this.view + 1) % this.traveller.views.length);
  }

  private setView(view: number): void {
    this.view = view;
    this.orbit.reset();
    this.snapCamera = true;
    this.traveller?.setView?.(view);
  }

  // ── Input ─────────────────────────────────────────────────

  private onKey(e: KeyboardEvent, down: boolean): void {
    if (!this.traveller || this.inputBlocked?.()) return;
    // With a gun in hand Ctrl raises its sights: held, for as long as it is; tapped, until the next press.
    // Otherwise holding it shows the controls.
    if (e.key === 'Control') {
      if (e.repeat || (down && isTyping(e.target))) return;
      if (!down) {
        if (this.ctrlSince !== null) this.sightsUp = e.timeStamp - this.ctrlSince < SIGHTS_TAP_MS;
        this.ctrlSince = null;
        this.showKeys(false);
      } else if (this.canSight()) {
        if (this.sightsUp) this.sightsUp = false;
        else this.ctrlSince = e.timeStamp;
      } else this.showKeys(true);
      return;
    }
    if (down && (isTyping(e.target) || e.metaKey || e.altKey)) return;
    if (down && e.ctrlKey) {
      if (!this.canSight()) return;
      // Ctrl is on the sights: walking or reloading under it must not save or reload the page.
      e.preventDefault();
    }
    if (e.key === '?') {
      if (down && !e.repeat) this.showKeys(this.keysEl.hidden);
      e.preventDefault();
      return;
    }
    if (e.code === 'KeyB') {
      if (down && !e.repeat) this.onBuildToggle?.();
      e.preventDefault();
      return;
    }
    // M opens and closes the map; while it is open, the other keys are its own.
    if (e.code === 'KeyM' && !this.building && !this.isShopping()) {
      if (down && !e.repeat) {
        if (this.map.isOpen()) this.closeMap();
        else this.openMap();
      }
      e.preventDefault();
      return;
    }
    if (this.map.isOpen()) return;
    // In a shop the keys are the gallery's; E walks back out, as it walked in.
    if (this.isShopping()) {
      if (down && !e.repeat && e.code === 'KeyE') {
        this.closeShop();
        e.preventDefault();
      }
      return;
    }
    // Weapon & Item Wheel: Tab opens/toggles (hold >220ms & release confirms); 1-9 / Arrows / Enter / Esc navigate.
    if (e.code === 'Tab' && !this.building) {
      if (down && !e.repeat) {
        if (this.wheel.isOpen()) this.closeWheel();
        else this.openWheel();
      } else if (!down && this.wheel.isOpen() && this.wheel.openDurationMs() > 220) {
        this.wheel.confirm();
      }
      e.preventDefault();
      return;
    }
    if (this.wheel.isOpen()) {
      if (down) {
        if (e.code === 'Escape') { this.closeWheel(); e.preventDefault(); return; }
        if (e.code === 'Enter' || e.code === 'Space') { this.wheel.confirm(); e.preventDefault(); return; }
        if (e.code === 'ArrowRight' || e.code === 'KeyD' || e.code === 'ArrowDown' || e.code === 'KeyS') { this.wheel.step(1); e.preventDefault(); return; }
        if (e.code === 'ArrowLeft' || e.code === 'KeyA' || e.code === 'ArrowUp' || e.code === 'KeyW') { this.wheel.step(-1); e.preventDefault(); return; }
        if (/^Digit[0-9]$/.test(e.code)) {
          this.wheel.selectByNumber(Number(e.code.slice(5)));
          e.preventDefault();
          return;
        }
      }
      e.preventDefault();
      return;
    }
    // Parked to build: the keys belong to the build tools, apart from the camera.
    if (this.building && e.code !== 'KeyV') return;
    const k = this.keys;
    switch (e.code) {
      case 'KeyW': case 'ArrowUp': k.forward = down; break;
      case 'KeyS': case 'ArrowDown': k.back = down; break;
      case 'KeyA': case 'ArrowLeft': k.left = down; break;
      case 'KeyD': case 'ArrowRight': k.right = down; break;
      case 'Space': k.action = down; break;
      case 'ShiftLeft': case 'ShiftRight': k.shift = down; k.throttleUp = down; break;
      case 'Equal': case 'NumpadAdd': case 'PageUp': k.throttleUp = down; break;
      case 'KeyZ': case 'Minus': case 'NumpadSubtract': case 'PageDown': k.throttleDown = down; break;
      case 'KeyE':
        if (down && !e.repeat) this.usePending = true;
        break;
      case 'KeyF':
        k.throttleDown = down;
        k.stoppie = down;
        if (down && !e.repeat) this.doorPending = true;
        break;
      case 'KeyQ': k.fire = down; k.wheelie = down; break;
      case 'KeyR':
        k.throttleUp = down;
        if (down && !e.repeat && this.traveller instanceof WalkTraveller && this.traveller.gunInHand) {
          this.startReload(this.traveller.gunInHand);
        }
        break;
      case 'KeyX':
        if (down && !e.repeat && this.traveller instanceof WalkTraveller) this.toggleAutoAim();
        else if (down && !e.repeat) this.changeStroke();
        break;
      case 'KeyL':
        if (down && !e.repeat && this.traveller instanceof WalkTraveller) this.toggleLaser();
        break;
      case 'KeyO':
        if (down && !e.repeat) this.garagePending = true;
        break;
      case 'KeyC':
        if (this.traveller.kind === 'swim') k.dive = down;
        else return;
        break;
      case 'KeyK':
        if (down && !e.repeat) this.crouchPending = true;
        break;
      case 'KeyY':
        if (down && !e.repeat) this.greetPending = true;
        break;
      case 'KeyU':
        if (down && !e.repeat) this.threatenPending = true;
        break;
      case 'KeyV':
        if (down && !e.repeat) this.cycleCamera();
        break;
      default: return;
    }
    // Keep arrows/space from scrolling or pressing a focused button.
    e.preventDefault();
  }

  /** Whether there is a gun in hand, outdoors on foot, whose sights can be raised. */
  private canSight(): boolean {
    return ((this.traveller instanceof WalkTraveller && this.traveller.armed) || (this.traveller instanceof CarTraveller && !!this.traveller.armament))
      && !this.building && !this.isShopping() && !this.map.isOpen() && !this.wheel.isOpen() && !this.inputBlocked?.();
  }

  /** Reads the mouse buttons off an event: the right one raises the sights, the left fires with them up. */
  private readMouse(e: PointerEvent): void {
    // A Mac may report a click under Ctrl as the right button.
    const ctrl = this.ctrlSince !== null;
    this.mouseAim = !ctrl && (e.buttons & 2) !== 0;
    this.mouseFire = (this.mouseAim || ctrl || this.sightsUp) && (e.buttons & (ctrl ? 3 : 1)) !== 0;
  }

  /** Shows a context prompt above the controls tip, or hides it when there is none. */
  private setPrompt(text: string): void {
    if (this.touchControls) text = touchPrompt(text, this.offers);
    if (this.hintEl.textContent !== text) this.hintEl.textContent = text;
    this.hintEl.hidden = !text;
  }

  /** Opens or closes the controls overlay, filled for the current trip (or the build tools). */
  private showKeys(on: boolean): void {
    if (!on || !this.traveller) {
      this.keysEl.hidden = true;
      this.keysTipEl.classList.remove('active');
      return;
    }
    const info = EXPLORE_MODES[this.traveller.kind];
    const skydiving = this.traveller instanceof WalkTraveller && this.traveller.parachuting;
    const deployed = skydiving && (this.traveller as WalkTraveller).parachuteDeployed;
    const bicycle = this.traveller instanceof CarTraveller && this.traveller.isBicycle;
    const sportbike = this.traveller instanceof CarTraveller && this.traveller.isSportbike;
    const vehicleArmed = this.traveller instanceof CarTraveller && !!this.traveller.armament;
    const modeControls = vehicleArmed ? [...info.controls, ['RMB / Ctrl', 'Aim vehicle weapon'], ['LMB / Q', 'Fire shells or mounted bullets']] : skydiving ? (deployed ? PARACHUTE_CONTROLS : FREEFALL_CONTROLS)
      : bicycle ? BICYCLE_CONTROLS
      : sportbike ? MOTORCYCLE_CONTROLS
      : info.controls;
    const title = this.building ? 'Build controls'
      : skydiving ? (deployed ? 'Parachute controls' : 'Skydiving controls')
      : bicycle ? 'Bicycle controls'
      : sportbike ? 'Motorcycle controls'
      : `${info.label} controls`;
    const rows = this.building ? BUILD_CONTROLS : [...modeControls, ...TRIP_CONTROLS];
    const head = document.createElement('div');
    head.className = 'drive-keys-head';
    head.textContent = title;
    const list = document.createElement('dl');
    list.className = 'drive-keys-list';
    for (const [keys, action] of rows) {
      const dt = document.createElement('dt');
      for (const token of keys.split(' ')) {
        if (token === '/') {
          const or = document.createElement('span');
          or.className = 'drive-keys-or';
          or.textContent = '/';
          dt.append(or);
        } else {
          const kbd = document.createElement('kbd');
          kbd.textContent = token;
          dt.append(kbd);
        }
      }
      const dd = document.createElement('dd');
      dd.textContent = action;
      list.append(dt, dd);
    }
    const foot = document.createElement('div');
    foot.className = 'drive-keys-foot';
    foot.textContent = 'Press ? or click to close';
    this.keysEl.replaceChildren(head, list, foot);
    this.keysEl.hidden = false;
    this.keysTipEl.classList.add('active');
  }

  private canHoverLook(): boolean {
    return !!this.traveller && !this.building && !this.isShopping() && !this.map.isOpen()
      && !this.wheel.isOpen() && !this.inputBlocked?.();
  }

  private releaseControls(): void {
    this.showKeys(false);
    this.keys = idle();
    this.touch = idle();
    this.touchTaps.clear();
    this.touchControls?.release();
    this.look.x = this.look.y = 0;
    this.usePending = false;
    this.doorPending = false;
    this.mouseAim = this.mouseFire = this.tapFire = this.firedDown = this.sightsUp = false;
    this.ctrlSince = null;
    this.pointers.clear();
    this.hoverLook.reset();
  }

  // ── Presentation ──────────────────────────────────────────

  /** One pixel block per cell; redrawn only when the city changes. */
  private paintCityImage(state: CityState): void {
    paintTileImage(this.cityImage, state.grid, id => this.world.typeOf(id));
    this.homePois = null;
  }

  /** The picture of the tile at this offset from the town on screen; null where the player can't go. */
  private tileImage(dx: number, dz: number): HTMLCanvasElement | null {
    if (!dx && !dz) return this.cityImage;
    const tile = this.world.region?.(dx, dz);
    if (!tile) return null;
    let image = this.tileImages.get(tile);
    if (!image) {
      image = document.createElement('canvas');
      paintTileImage(image, tile.grid, id => tile.typeOf(id));
      this.tileImages.set(tile, image);
    }
    return image;
  }

  /** Camera-up map around the player, with traffic, boats and a north marker. */
  private drawMinimap(): void {
    const me = this.traveller!;
    const canvas = this.minimap;
    const css = canvas.clientWidth;
    if (!css) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const px = Math.round(css * dpr);
    if (canvas.width !== px) canvas.width = canvas.height = px;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const r = css / 2;
    // Zoom out with altitude when flying.
    const radius = MAP_RADIUS_CELLS * (me instanceof FlyTraveller || me instanceof PlaneTraveller ? 1 + Math.min(2, me.altitude / 8) : me.kind === 'walk' ? 0.6 : me.kind === 'train' ? 1.4 : 1);
    const scale = r / radius;
    // Turn the map so the way ahead, (cos, -sin) of the heading on the canvas, points up.
    const heading = me.heading ?? me.yaw;
    const turn = heading - Math.PI / 2;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, css, css);
    ctx.save();
    ctx.beginPath();
    ctx.arc(r, r, r - 1, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = MAP_COLORS.outside;
    ctx.fillRect(0, 0, css, css);

    ctx.save();
    ctx.translate(r, r);
    ctx.rotate(turn);
    ctx.scale(scale, scale);
    ctx.translate(-me.x, -me.z);
    const size = this.world.size;
    ctx.imageSmoothingEnabled = false;
    // Every tile in sight: the town on screen, and the region's tiles past its edge.
    const reach = radius * 1.5;
    for (let dx = Math.floor((me.x - reach) / size); dx <= Math.floor((me.x + reach) / size); dx++) {
      for (let dz = Math.floor((me.z - reach) / size); dz <= Math.floor((me.z + reach) / size); dz++) {
        const image = this.tileImage(dx, dz);
        if (image) ctx.drawImage(image, dx * size, dz * size, size, size);
      }
    }
    // The GPS route from here: along the roads, or a dashed line straight there.
    const target = this.guidance && this.waypointHere();
    if (target) {
      const route = this.guidance!.onRoads ? this.gps.getRoute() : null;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(me.x, me.z);
      for (const p of route ? route.slice(this.gps.getLeg() + 1) : [target]) ctx.lineTo(p.x, p.z);
      if (route) {
        ctx.strokeStyle = '#1b1b1b';
        ctx.lineWidth = 6 / scale;
        ctx.stroke();
      } else ctx.setLineDash([5 / scale, 4 / scale]);
      ctx.strokeStyle = ROUTE_COLOR;
      ctx.lineWidth = 3.5 / scale;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const near = (x: number, z: number) => Math.abs(x - me.x) <= radius * 1.5 && Math.abs(z - me.z) <= radius * 1.5;
    ctx.fillStyle = '#f5f5f0';
    for (const car of this.world.traffic.getCars()) {
      if (!near(car.x, car.z)) continue;
      ctx.beginPath();
      ctx.arc(car.x, car.z, 0.28, 0, Math.PI * 2);
      ctx.fill();
    }
    // Trains: a short bar along the track
    ctx.strokeStyle = '#ffd54f';
    ctx.lineCap = 'round';
    ctx.lineWidth = 0.5;
    for (const train of this.world.trains.getTrainMarkers()) {
      if (!near(train.x, train.z)) continue;
      const hx = Math.cos(train.yaw), hz = -Math.sin(train.yaw);
      ctx.beginPath();
      ctx.moveTo(train.x, train.z);
      ctx.lineTo(train.x - hx * train.length, train.z - hz * train.length);
      ctx.stroke();
    }
    ctx.fillStyle = '#ffffff';
    for (const boat of this.world.boats.getBoats()) {
      if (!near(boat.x, boat.z)) continue;
      ctx.beginPath();
      ctx.arc(boat.x, boat.z, 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Places to go in or use: upright icons, whichever way the map is turned.
    const cos = Math.cos(turn), sin = Math.sin(turn);
    const marks: PlaceMark[] = [];
    for (const poi of this.allPois()) {
      if (!near(poi.x, poi.z)) continue;
      const ox = (poi.x - me.x) * scale, oz = (poi.z - me.z) * scale;
      const info = POI_CATEGORIES[poi.category];
      marks.push({ x: r + ox * cos - oz * sin, y: r + ox * sin + oz * cos, color: info.color, icon: poi.icon ?? info.icon });
    }
    drawPlaces(ctx, marks, 7.5);

    // The waypoint: a pin where it is, or held at the rim pointing the way when it is out of sight.
    if (target) {
      const ox = (target.x - me.x) * scale, oz = (target.z - me.z) * scale;
      const c = Math.cos(turn), s = Math.sin(turn);
      let px = ox * c - oz * s, py = ox * s + oz * c;
      const rim = r - 9, out = Math.hypot(px, py);
      if (out > rim) {
        px *= rim / out;
        py *= rim / out;
        ctx.beginPath();
        ctx.arc(r + px, r + py, 6, 0, Math.PI * 2);
        ctx.fillStyle = '#ff4fa3';
        ctx.strokeStyle = '#1b1b1b';
        ctx.lineWidth = 1.5;
        ctx.fill();
        ctx.stroke();
      } else drawPin(ctx, r + px, r + py, 12);
    }

    // The player: an arrow the way they face, up unless the camera looks elsewhere.
    drawPlayerArrow(ctx, r, r, heading - me.yaw);
    ctx.restore();

    // North (-z) sits at canvas angle -90° before the map is turned.
    const north = -Math.PI / 2 + turn;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const nx = r + Math.cos(north) * (r - 10);
    const ny = r + Math.sin(north) * (r - 10);
    ctx.fillStyle = '#192720';
    ctx.beginPath();
    ctx.arc(nx, ny, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ff8a80';
    ctx.fillText('N', nx, ny + 0.5);
  }

  /**
   * The view with the sights up: it narrows by the gun's magnification. Iron sights are the
   * gun's own, seen from the eye (WalkTraveller.shot); a scope has its own round picture, and
   * a holographic sight its dot. From the hip there is the plain crosshair.
   */
  private updateOptics(walker: WalkTraveller | null, car: CarTraveller | null = null): void {
    const gun = walker?.gunInHand ?? null;
    const weapon = car?.armament;
    const sight = weapon ? { zoom: weapon.zoom } : gun ? SIGHT_SPECS[gun] : null;
    const target = weapon ? (weapon.aiming ? 1 : 0) : walker && sight ? walker.sightWeight : 0;
    const on = target > 0.01;
    const optic = on ? weapon ? (weapon.profile.kind === 'cannon' ? 'scope' : 'dot') : walker!.optic : null;
    const scoped = optic === 'scope' && target > 0.6;
    this.sceneManager.setEyepiece(on ? SIGHT_NEAR : null);

    this.scope.hidden = !scoped;
    this.scope.style.opacity = Math.min(1, (target - 0.6) / 0.25).toFixed(3);
    this.reflexSight.hidden = optic !== 'dot' || target < 0.95;
    if (target > 0.35) this.crosshair.hidden = true;

    const isSniper = !!walker && walker.gunInHand === 'sniper';
    if (isSniper && !scoped) this.crosshair.classList.add('drive-crosshair-mildot');
    else this.crosshair.classList.remove('drive-crosshair-mildot');

    const camera = this.sceneManager.camera;
    if (this.scopeBase && this.scopeBase.camera !== camera) this.restoreScopeZoom();
    if (on && sight && sight.zoom > 1) {
      if (!this.scopeBase) {
        this.scopeBase = { camera, zoom: camera.zoom, fov: camera instanceof THREE.PerspectiveCamera ? camera.fov : undefined };
      }
      const magnification = 1 + (sight.zoom - 1) * target;
      if (camera instanceof THREE.PerspectiveCamera && this.scopeBase.fov !== undefined) {
        camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(this.scopeBase.fov) / 2) / magnification));
      } else {
        camera.zoom = this.scopeBase.zoom * magnification;
      }
      camera.updateProjectionMatrix();
    } else {
      this.restoreScopeZoom();
    }
  }

  /** Finds and smoothly locks onto the best target in the forward assist cone when Auto-Aim is enabled. */
  private updateAutoAim(walker: WalkTraveller | null, dt: number, lookMag: number): void {
    const gun = walker?.gunInHand ?? null;
    if (!walker || !gun || !this.autoAimOn || lookMag > 14) {
      this.autoAimLock = null;
      this.autoAimEl.hidden = true;
      return;
    }
    const eye = this.camPos;
    const camDir = this.camLook.clone().sub(eye);
    if (camDir.lengthSq() < 1e-8) {
      this.autoAimLock = null;
      this.autoAimEl.hidden = true;
      return;
    }
    camDir.normalize();
    const originCell = { x: eye.x / CELL_SIZE, y: eye.y, z: eye.z / CELL_SIZE };
    const people = this.gunfire.targets?.people() ?? [];
    const officers = this.pursuit.officers;
    const candidates: AutoAimCandidate[] = [];
    for (let i = 0; i < people.length; i++) {
      const p = people[i];
      if (p.presence < 0.5) continue;
      candidates.push({
        id: i,
        x: p.x,
        z: p.z,
        base: this.world.groundY(p.x, p.z),
        height: HUMAN_HEIGHT * p.scale,
        priority: officers.includes(p as Officer) ? 1 : 0,
      });
    }
    const lock = findAutoAimTarget(originCell, { x: camDir.x, y: camDir.y, z: camDir.z }, candidates, {
      maxRange: GUN_SPECS[gun].range,
      maxAngle: walker.aimWeight > 0.35 ? AUTO_AIM_CONE_ADS : AUTO_AIM_CONE_HIP,
      hasLineOfSight: (a, b) => {
        const steps = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.15));
        for (let s = 1; s < steps; s++) {
          const u = s / steps;
          const sx = a.x + (b.x - a.x) * u;
          const sy = a.y + (b.y - a.y) * u;
          const sz = a.z + (b.z - a.z) * u;
          if (this.world.obstacles.hits(sx, sz, 0.01, sy, sy)) return false;
        }
        return true;
      },
    });
    this.autoAimLock = lock;
    if (!lock) {
      this.autoAimEl.hidden = true;
      return;
    }
    // Gently steer aim toward the locked target while aiming or firing.
    if (walker.aimWeight > 0.2) {
      const targetHeading = Math.atan2(-lock.direction.z, lock.direction.x);
      const horiz = Math.hypot(lock.direction.x, lock.direction.z);
      const targetPitch = Math.atan2(lock.direction.y, horiz);
      walker.steerAim(targetHeading, targetPitch, 1 - Math.exp(-dt * 9));
    }
    // Project locked target's chest into 2D HUD coordinates.
    const worldPt = new THREE.Vector3(lock.aimPoint.x * CELL_SIZE, lock.aimPoint.y, lock.aimPoint.z * CELL_SIZE);
    const projected = worldPt.project(this.sceneManager.camera);
    if (projected.z >= -1 && projected.z <= 1) {
      const sx = (projected.x * 0.5 + 0.5) * window.innerWidth;
      const sy = (-projected.y * 0.5 + 0.5) * window.innerHeight;
      this.autoAimEl.hidden = false;
      this.autoAimEl.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`;
    } else {
      this.autoAimEl.hidden = true;
    }
  }

  /** Projects the 3D laser sight beam and target dot from the equipped gun's muzzle. */
  private updateLaserSight(walker: WalkTraveller | null): void {
    const gun = walker?.gunInHand ?? null;
    if (!walker || !gun || !this.laserOn) {
      this.laser.hide();
      return;
    }
    const muzzle = new THREE.Vector3();
    if (!walker.muzzleWorld(muzzle)) {
      this.laser.hide();
      return;
    }
    const aimDir = walker.aimWeight > 0.25
      ? this.camLook.clone().sub(this.camPos).normalize()
      : walker.aimDirection();
    if (this.autoAimOn && this.autoAimLock && walker.aimWeight > 0.25) {
      aimDir.set(this.autoAimLock.direction.x, this.autoAimLock.direction.y, this.autoAimLock.direction.z).normalize();
    }
    const muzzleCell = { x: muzzle.x / CELL_SIZE, y: muzzle.y, z: muzzle.z / CELL_SIZE };
    const range = GUN_SPECS[gun].range;
    const { scene } = this.gunfire.buildScene(muzzleCell, range + 1, this.world);
    const result = computeLaserBeam(muzzleCell, { x: aimDir.x, y: aimDir.y, z: aimDir.z }, range, scene, 0.02);
    const endWorld = new THREE.Vector3(result.end.x * CELL_SIZE, result.end.y, result.end.z * CELL_SIZE);
    this.laser.setColor(this.wallet?.hasGreenLaser() ? 'green' : 'red');
    this.laser.updateBeam(muzzle, endWorld, result.hit.kind !== 'none', walker.aimWeight > 0.2 ? 1 : 0.78);
  }

  /** Keeps the center weapon model and ammo count of the circular status gauge in sync. */
  private updateStatusWeapon(walker: WalkTraveller | null): void {
    const weapon = this.traveller instanceof CarTraveller ? this.traveller.armament : null;
    if (weapon) {
      this.statusGauge.setWeapon({ vehicle: true, gun: null, label: weapon.label, icon: weapon.profile.kind === 'cannon' ? '💥' : '🎯', melee: false, mag: 0, reserve: 0, low: false, empty: false, reloading: weapon.cooldown > .15 });
      return;
    }
    const gun = walker ? walker.gunInHand : (this.wallet?.getLook().gun ?? null);
    if (!gun) {
      this.statusGauge.setWeapon({
        gun: null,
        label: 'Fists',
        icon: '✊',
        melee: true,
        mag: 0,
        reserve: 0,
        low: false,
        empty: false,
        reloading: false,
      });
      return;
    }
    const look = this.wallet?.getLook();
    const meta = GUN_LABELS[gun];
    const label = look?.gunName ?? meta.short;
    const icon = look?.gunIcon ?? meta.icon;
    const modelUrl = look?.gunModel ?? null;
    if (isMeleeWeapon(gun) || !this.wallet) {
      this.statusGauge.setWeapon({
        gun,
        modelUrl,
        label,
        icon,
        melee: true,
        mag: 0,
        reserve: 0,
        low: false,
        empty: false,
        reloading: false,
      });
      return;
    }
    const ammo = this.wallet.getAmmo(gun);
    const spec = AMMO_SPECS[gun];
    const reloading = !!walker && this.reload.reloading;
    this.statusGauge.setWeapon({
      gun,
      modelUrl,
      label,
      icon,
      melee: false,
      mag: ammo.mag,
      reserve: ammo.reserve,
      low: ammo.mag > 0 && ammo.mag <= Math.ceil(spec.magSize * 0.25),
      empty: ammo.mag === 0 || this.emptyFlash > 0,
      reloading,
    });
  }

  /** Keeps the bottom-right combat HUD synchronized with reload progress and tactical toggles. */
  private updateCombatHud(walker: WalkTraveller | null): void {
    const weapon = this.traveller instanceof CarTraveller && !this.building && !this.isShopping() && !this.map.isOpen() && !this.wheel.isOpen() ? this.traveller.armament : null;
    this.wheelBtn.hidden = this.autoAimBtn.hidden = this.laserBtn.hidden = !!weapon;
    this.vehicleFireBtn.hidden = !weapon;
    if (weapon) {
      this.combatHud.hidden = false;
      this.combatHud.classList.remove('unarmed');
      this.reloadBarEl.hidden = weapon.profile.kind !== 'cannon' || weapon.cooldown <= 0;
      this.reloadFillEl.style.width = `${Math.round(weapon.reloadProgress * 100)}%`;
      this.sightsBtn.classList.toggle('active', weapon.aiming);
      return;
    }
    if (!walker || !this.wallet) {
      this.combatHud.hidden = true;
      return;
    }
    this.combatHud.hidden = false;
    const gun = walker.gunInHand;
    if (!gun || isMeleeWeapon(gun)) {
      this.reloadBarEl.hidden = true;
    } else if (this.reload.reloading) {
      this.reloadBarEl.hidden = false;
      this.reloadFillEl.style.width = `${Math.round(this.reload.progress * 100)}%`;
    } else {
      this.reloadBarEl.hidden = true;
    }
    this.combatHud.classList.toggle('unarmed', !gun);
    this.sightsBtn.classList.toggle('active', walker.sightWeight > 0.5);
    this.autoAimBtn.classList.toggle('active', this.autoAimOn);
    this.autoAimBtn.classList.toggle('locked', this.autoAimOn && !!this.autoAimLock);
    const greenLaser = this.wallet.hasGreenLaser();
    this.laserBtn.classList.toggle('active', this.laserOn);
    this.laserBtn.classList.toggle('laser-green', this.laserOn && greenLaser);
    this.laserBtn.classList.toggle('laser-red', this.laserOn && !greenLaser);
  }

  private restoreScopeZoom(): void {
    const base = this.scopeBase;
    if (!base) return;
    if (base.camera instanceof THREE.PerspectiveCamera && base.fov !== undefined) base.camera.fov = base.fov;
    base.camera.zoom = base.zoom;
    base.camera.updateProjectionMatrix();
    this.scopeBase = null;
  }

  /** Smoothly eases vertical FOV to a wider 60° indoors and plays a soft fade scrim across door/lift transitions. */
  private updateIndoorPresentation(walker: WalkTraveller | null, dt: number): void {
    const indoors = !!walker?.indoors;
    if (walker) {
      const transition = walker.indoorTransition;
      if (this.lastIndoorTransition !== -1 && transition !== this.lastIndoorTransition) {
        this.doorFade = 0.68;
      }
      this.lastIndoorTransition = transition;
    } else {
      this.lastIndoorTransition = -1;
    }
    // Dying fades to black; waking in hospital then clears like any door.
    if (walker?.isDying) this.doorFade = Math.max(this.doorFade, walker.deathFade);
    if (this.doorFade > 0) {
      this.doorFade = Math.max(0, this.doorFade - dt * 2.6);
      this.doorFadeEl.style.opacity = this.doorFade > 0.005 ? this.doorFade.toFixed(3) : '0';
    }

    // Only manage indoor FOV when ADS optics aren't actively overriding FOV (guns are holstered indoors).
    if (this.scopeBase) return;
    const camera = this.sceneManager.camera;
    if (!(camera instanceof THREE.PerspectiveCamera)) return;
    const target = indoors ? 1 : 0;
    if (target === 0 && this.indoorFovBlend <= 0.001) {
      this.restoreIndoorFov();
      return;
    }
    if (!this.indoorBaseFov || this.indoorBaseFov.camera !== camera) {
      this.indoorBaseFov = { camera, fov: camera.fov };
    }
    this.indoorFovBlend += (target - this.indoorFovBlend) * (1 - Math.exp(-Math.min(dt, 0.1) * 6));
    if (Math.abs(target - this.indoorFovBlend) < 0.002) this.indoorFovBlend = target;
    const INDOOR_FOV = 60;
    camera.fov = THREE.MathUtils.lerp(this.indoorBaseFov.fov, INDOOR_FOV, this.indoorFovBlend);
    camera.updateProjectionMatrix();
    if (this.indoorFovBlend === 0) this.restoreIndoorFov();
  }

  private restoreIndoorFov(): void {
    const base = this.indoorBaseFov;
    if (base) {
      base.camera.fov = base.fov;
      base.camera.updateProjectionMatrix();
      this.indoorBaseFov = null;
    }
    this.indoorFovBlend = 0;
  }

  private updateCamera(dt: number): void {
    const camera = this.sceneManager.camera;
    const traveller = this.traveller!;
    this.shot.zoom = this.orbit.zoom;
    this.shot.follow = undefined;
    traveller.shot(this.view, this.shot);
    const { position, look, rigid } = this.shot;
    // The walker places its own camera, clear of walls.
    if (!rigid && traveller.kind !== 'walk') {
      this.orbit.apply(this.shot, traveller.x * CELL_SIZE, traveller.z * CELL_SIZE);
      const camCellX = position.x / CELL_SIZE, camCellZ = position.z / CELL_SIZE;
      const floorY = traveller instanceof SwimTraveller && this.world.isWater(camCellX, camCellZ)
        ? seabedAt(this.world, camCellX, camCellZ) + CAMERA_SEABED_CLEARANCE
        : groundAt(camCellX, camCellZ) + 0.1;
      position.y = Math.max(position.y, floorY);
    }
    const bore = tunnelRunAt(traveller.x, traveller.z);
    const inBore = bore && traveller.object.position.y < tunnelVaultAt(bore,
      bore.alongX ? traveller.x : traveller.z, bore.alongX ? traveller.z : traveller.x);
    const ease = this.snapCamera || rigid ? 1 : 1 - Math.exp(-dt * (this.shot.follow ?? 10));
    this.camPos.lerp(position, ease);
    this.camLook.lerp(look, ease);
    if (inBore) {
      this.keepInTunnel(this.camPos, bore);
      this.keepInTunnel(this.camLook, bore);
    }
    this.snapCamera = false;
    camera.position.copy(this.camPos);
    camera.lookAt(this.camLook);
    camera.updateMatrixWorld();
    if (traveller instanceof SwimTraveller) {
      const cx = camera.position.x / CELL_SIZE, cz = camera.position.z / CELL_SIZE;
      const waterY = traveller.waterSurfaceAt(camera.position.x, camera.position.z);
      const submersion = this.world.isWater(cx, cz) ? Math.max(0, waterY - camera.position.y) : 0;
      this.setUnderwaterState(submersion > 0.002, submersion);
    } else if (this.underwater.active) {
      this.setUnderwaterState(false, 0);
    }
  }

  private keepInTunnel(point: THREE.Vector3, bore: TunnelRun): void {
    const alongAxis = bore.alongX ? 'x' : 'z';
    const acrossAxis = bore.alongX ? 'z' : 'x';
    const inset = TUNNEL_WALL_INSET + 0.06;
    const across = THREE.MathUtils.clamp(point[acrossAxis] / CELL_SIZE, bore.across + inset, bore.across + bore.width - inset);
    const along = THREE.MathUtils.clamp(point[alongAxis] / CELL_SIZE, bore.start, bore.start + bore.length);
    point[acrossAxis] = across * CELL_SIZE;
    point.y = THREE.MathUtils.clamp(point.y, tunnelFloorAt(bore, along) + 0.06, tunnelVaultAt(bore, along, across) - 0.06);
  }
}
