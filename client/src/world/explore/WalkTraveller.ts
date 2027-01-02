import * as THREE from 'three';
import { EXPLORE_HUMAN_HEIGHT } from '../HumanScale.js';
import { BuildingInterior, type BayTruck } from './BuildingInterior.js';
import type { BuildingEntrance } from './ObstacleMap.js';
import { PlayerFigure } from './PlayerFigure.js';
import type { GestureKind } from './PersonAvatar.js';
import { GUN_SCARE } from '../people/Crowd.js';
import { BuildingType, CELL_SIZE } from '@cityzen/shared';
import { createContactShadow } from '../CarManager.js';
import { deckLiftAt } from '../ground.js';
import type { ExploreWorld, FootSurface } from './ExploreWorld.js';
import type { PlayerCar, Rideable } from '../CarManager.js';
import type { StreetBike } from '../BikeRacks.js';
import { breedOf } from './Mounts.js';
import type { StreetHorse } from './HorseKeeper.js';
import { PASSENGER_FERRY_MODEL } from '../PassengerFerry.js';
import { isMotorcycleModel, loadGigantRoad } from '../KawasakiNinja.js';
import { nearbyVehicleDoor, setVehicleDoor, poseVehicleDoor, vehicleDoorHandle, vehicleDoorOpenness, vehicleDoorIsOpen, vehicleDoorSide, hasVehicleDoors, type DoorSide, type DoorRow } from '../VehicleDoors.js';
import { vehicleCabin } from '../VehicleCabins.js';
import { sampleDoorSwingStand } from './CarEntryMotion.js';
import { VEHICLE_CLEARANCE, attention, overlap, pickVehicle, planApproach, pushOut, vehicleBoxes, vehicleBoxesNear } from './VehicleApproach.js';
import { bodyHeight } from '../VehicleExtents.js';
import { GUN_SPECS } from './Ballistics.js';
import { GUN_RECOIL } from './GunHold.js';
import { SIGHT_SPECS } from './WeaponSystem.js';
import { getShopInfo, isMeleeWeapon, shopOpensAt, type GunShape } from './PlayerWallet.js';
import type { BoardablePlane } from '../AirTraffic.js';
import { PLANE_BOARD_DISTANCE } from './PlaneTraveller.js';
import {
  ParachuteCanopy,
  PARACHUTE_DEPLOY_SECONDS,
  PARACHUTE_DESCENT_SPEED,
  PARACHUTE_FREEFALL_TERMINAL,
  PARACHUTE_FREEFALL_TRACK_SPEED,
  PARACHUTE_GLIDE_SPEED,
} from './Parachute.js';
import { METRES_PER_CELL, angleDelta, aheadOf, steerOf, approach, type CameraShot, type EngineState, type ExploreInput, type Handoff, type Traveller, type ExplorePose } from './types.js';

/** Cells per second: a brisk walk (1.5x the original 0.19) and a fast run at the figure's size (about 3.3 and 6.4 m/s). */
const WALK = 0.285;
const RUN = 0.55;
const BACKWARD = 0.12;
const ACCEL = 1.5;
/** How fast the body turns to face the direction it is moving, in radians per second. */
const TURN_RATE = 12;
/** Distance walked off-axis (cells, ~2–3 steps) before the camera begins gently realigning behind the walker. */
const AUTO_ALIGN_DIST = 0.16;
/** Seconds after manual look input before gentle camera auto-alignment resumes. */
const AUTO_ALIGN_LOOK_DELAY = 1.0;
/** Seconds to ramp gentle auto-alignment from 0 to full rate so it never jerks. */
const AUTO_ALIGN_RAMP = 0.8;
/** Gentle camera realignment rate (1/s) and top angular speed (rad/s). */
const AUTO_ALIGN_RATE = 1.35;
const AUTO_ALIGN_MAX = 1.5;
/** Radians turned per pixel dragged. */
const LOOK_RATE = 0.005;
const BODY_SCALE = EXPLORE_HUMAN_HEIGHT / 0.21;
const RADIUS = 0.05 * BODY_SCALE;
/** How far in from the edge of a bridge deck its parapets and railings reach, in cells. */
const PARAPET = 0.12;
const EYE = 0.18 * BODY_SCALE;
/** Shot dead: seconds to go down (the clip's length), to lie there, and of those to fade to black. */
const DEATH_SECONDS = 2.4;
/** Knocked down by a car, from the impact to back on their feet: the length of the clip. */
const CAR_HIT_SECONDS = 2.67;
/** Seconds they are thrown, and turning to face the car, and how far they go, in cells. */
const CAR_HIT_THROW = 0.7, CAR_HIT_TURN = 0.2, CAR_HIT_REACH = (EXPLORE_HUMAN_HEIGHT * 0.92) / CELL_SIZE;
const DEATH_HOLD = 1.1;
const DEATH_FADE = 0.8;
/** Crouch blend speed (1/s, ~0.2 s), walk speed multiplier, and camera/eye drop. */
const CROUCH_RATE = 5;
const CROUCH_WALK_SCALE = 0.55;
const CROUCH_EYE_DROP = 0.042 * BODY_SCALE;
/** A jump of about two thirds of a metre at the figure's size, half a second long. */
const JUMP_SPEED = 0.46;
const GRAVITY = 1.85;
/** How high a kerb the walker steps straight up. */
const STEP_UP = 0.06;
/** Gap the camera keeps from walls and the ceiling, in cells. */
const CAMERA_CLEARANCE = 0.03;
/** Closest an over-the-shoulder camera may come before switching to the eyes, in cells. */
const MIN_REACH = 0.12;
/** The camera behind circles a point just over the head, this far up and this far off, in world units. */
const PIVOT = 0.224 * BODY_SCALE;
const BOOM = 0.75 * BODY_SCALE;
/** Radians it tips down as it zooms all the way out, to look over trees and parked cars. */
const ZOOM_TILT = 0.6;
/** Lowest that camera goes above the feet. */
const CAMERA_FLOOR = 0.04 * BODY_SCALE;
/** Steepest looks down and up: from behind, through the eyes, and overhead. */
const PITCH_DOWN = -1.2;
const PITCH_UP = [0.6, 1.1, 0.2];
/** Indoor movement tuning: natural, unhurried pace inside rooms and doorways. */
const INDOOR_WALK_SCALE = 0.78;
const INDOOR_RUN_SCALE = 0.58;
const INDOOR_TURN_SCALE = 0.85;
/** Comfortable elevated indoor follow camera framing and overhead cutaway framing. */
const INDOOR_PIVOT = 0.175 * BODY_SCALE;
const INDOOR_BOOM = 0.62 * BODY_SCALE;
const INDOOR_PITCH_DEFAULT = -0.34;
const INDOOR_PITCH_MIN = -1.1;
const INDOOR_PITCH_MAX = 0.25;
const OVERHEAD_BOOM = 1.18 * BODY_SCALE;
const OVERHEAD_PITCH = -0.92;
/** Asymmetric damping and deadband for indoor camera reach so it never oscillates. */
const INDOOR_REACH_IN = 12;
const INDOOR_REACH_OUT = 4;
const INDOOR_REACH_DEADBAND = 0.008;
/** The camera behind tips down to see the walker over a building: tried this many radians at a time. */
const LIFT_STEP = 0.08;
/** Rates (1/s) at which it tips down for one, and settles back once past it. */
const LIFT_IN = 8;
const LIFT_OUT = 2;
const MAX_PICK_DISTANCE = 4;
/** Ways tried for facing on arrival, and how far ahead (cells) an open view is looked for. */
const ARRIVAL_HEADINGS = 8;
const ARRIVAL_VIEW = 8;
/** Jetpack: hold Space this long (seconds) after a jump to light it. */
const JET_DELAY = 0.18;
/**
 * Once lit it flies like the helicopter: it holds its height, Space climbs and
 * Shift descends. Cells per second for climbing, descending and cruising.
 */
const JET_CLIMB = 1.6;
const JET_DESCEND = 1.4;
const JET_LIFT = 5;
const JET_SPEED = 2.6;
const JET_ACCEL = 3;
/** Highest it goes above the ground, in cells. */
const JET_CEILING = 25;
/** How close a car (or a boat, from the quay) must be to climb in. */
/** Highest above the water (world units) a walker can step or jump into it from: a bank, a jetty, a low quay. */
const WADE_IN = 0.2;
/** Running off a ledge this far above the water (world units), a pier up to a high quay, is a head-first dive. */
const DIVE_LEDGE_MIN = 0.035;
const DIVE_LEDGE_MAX = 0.45;
/** Upward spring of the dive (world units/s), and the body's chest, about which it tips over. */
const DIVE_SPRING = 0.36;
const CHEST = 0.72 * EXPLORE_HUMAN_HEIGHT;
/** Chest height over the water at which the arms and head are in and swimming takes over. */
const DIVE_ENTRY = 0.18 * EXPLORE_HUMAN_HEIGHT;
/** Cars this far above or below (world units), as on a bridge overhead, are out of reach and out of the way. */
const CAR_LEVEL = 0.16;
/** Distance from a car's door, in cells, at which the walker turns from where they are going to face it. */
const TURN_TO_DOOR = 0.03;
const STOPPED_CAR_SPEED = 0.02;
/** How near a bike standing in the street must be to get on it, in cells: right beside it. */
const BOARD_BIKE = 0.12;
/** How near a horse's side, in cells, to get on it. */
const BOARD_HORSE = 0.14;
/** Height of the water's surface, as the boats float at it. */
const WATER_Y = 0.012;
const BOARD_BOAT = 1.6;
/** Seconds the gun stays up after the last pull of the trigger. */
const AIM_HOLD = 1.6;
/** How fast it comes up and goes down again (1/s), and how fast the body turns to the sights (rad/s). */
const AIM_RATE = 9;
const AIM_TURN = 14;
/** How fast the view comes to the sights and leaves them (1/s). */
const SIGHT_RATE = 5;

function movementKeys(input: ExploreInput): number {
  return Number(input.forward) | Number(input.back) << 1 | Number(input.left) << 2 | Number(input.right) << 3;
}

/** A pedestrian on foot: sidewalks, parks, plazas and crossings. Traffic stops for you. */
export class WalkTraveller implements Traveller {
  readonly kind = 'walk';
  readonly views = ['Behind', 'Eyes', 'Overhead'] as const;
  readonly object = new THREE.Group();
  handoff: Handoff | null = null;
  private interior = new BuildingInterior();
  readonly environment = this.interior.group;
  private door: BuildingEntrance | null = null;
  private cameraCut = false;
  private outside: { x: number; z: number; yaw: number } | null = null;
  private exitFace: { fx: number; fz: number } | null = null;
  private indoorReach = INDOOR_BOOM * Math.cos(INDOOR_PITCH_DEFAULT);
  private indoorDt = 1 / 60;
  private transitions = 0;
  private reach: { target: Rideable; vessel: boolean } | null = null;
  /** A horse standing close enough to get on. */
  private horse: StreetHorse | null = null;
  /** A bike standing close enough to get on. */
  private bike: StreetBike | null = null;
  x = 0;
  z = 0;
  /** Where the body faces. */
  yaw = 0;
  /** Where the camera looks; controlled independently from movement (GTA-style). */
  heading = 0;
  /** Encoded held WASD state and the camera heading captured when it last changed. */
  private moveKey = 0;
  private moveHeading = 0;
  /** Seconds since manual camera look input, distance walked off-axis, and auto-align ramp (0..1). */
  private sinceLook = Infinity;
  private offAxisDist = 0;
  private alignRamp = 0;
  /** The way the last step went. */
  private course = 0;
  private world: ExploreWorld | null = null;
  v = 0;
  private y = 0;
  private vy = 0;
  private ground = 0;
  private airborne = false;
  /** Space held since the jump, for the jetpack. */
  private held = 0;
  /** The jetpack has been lit since the last landing. */
  private jet = false;
  /** How hard it is firing: 1 climbing, about 0.6 hovering, 0.3 descending. */
  private thrust = 0;
  private jetpack = createJetpack();
  private parachuteCanopy = new ParachuteCanopy();
  private plane: BoardablePlane | null = null;
  private parachuteState: { phase: 'freefall' | 'canopy'; age: number; deployAge: number; vx: number; vz: number; sway: number; roll: number; pitch: number } | null = null;
  /** Mid-air in a head-first dive: seconds so far, and how long it lasts. */
  private ledgeDive: { age: number; duration: number } | null = null;
  private pitch = -0.08;
  /** Radians the camera behind is tipped down past `pitch`, to see the walker over what stands between. */
  private lift = 0;
  /** How far off the player last wanted that camera (CameraShot.zoom). */
  private zoom = 1;
  private stride = 0;
  /** Footfalls so far, fractional: a step sounds each time it passes a whole number. */
  private footPhase = 0;
  private distance = 0;
  private view = 0;
  private character = new PlayerFigure(true);
  private ownsCharacter = true;
  private get figure(): THREE.Group { return this.character.group; }
  private get fallback(): THREE.Group { return this.character.fallback; }
  private get avatar() { return this.character.avatar; }
  private carDoor: { target: Rideable; side: DoorSide; row: DoorRow } | null = null;
  /** The gun in hand out on the street; null with none, and indoors. */
  private gun: GunShape | null = null;
  /** How far it is raised, 0 at the side to 1 on aim, and the seconds it stays up. */
  private aim = 0;
  private aimHold = 0;
  /** The player is looking along the sights, and how far the view has come to them (0..1). */
  private sighting = false;
  private sights = 0;
  /** Procedural crouch toggle (K) and smoothed crouch blend (0 standing → 1 crouched). */
  private crouching = false;
  private crouch = 0;
  /** Seconds of energy-drink sprint boost remaining. */
  private sprintBoost = 0;
  /** A shot is owed for the trigger's last pull, and the seconds until the gun can fire again. */
  private shotDue = false;
  private cooldown = 0;
  /** Transient camera pitch kick from firing, settling smoothly back to 0. */
  private recoilPitch = 0;
  /** Bare-hands / bat melee combo, cooldown, guard stance, and delayed contact check. */
  private meleeCooldown = 0;
  private meleeCombo = 0;
  private meleeComboTimer = 0;
  private guardHold = 0;
  private guardWeight = 0;
  private meleeHit: { kind: 'fists' | 'bat'; timer: number; power: number } | null = null;
  /** Going down for good: the seconds since. */
  private dying: { elapsed: number } | null = null;
  /** Who was waved at or threatened, to turn to while standing, and the seconds left of it. */
  private facing: { x: number; z: number; left: number } | null = null;
  private carHit: { elapsed: number; /** The way the car was going. */ dirX: number; dirZ: number; fromYaw: number; /** Share of the throw covered. */ thrown: number; stopped: boolean } | null = null;
  private boarding: {
    target: Rideable; side: DoorSide; row: DoorRow; drive: boolean; open: boolean;
    phase: 'approach' | 'reach' | 'swing' | 'release'; elapsed: number;
    route: Array<{ x: number; z: number }>; from: number; heldMovement: number; hand?: 'L' | 'R';
    cutscene?: { doorX: number; doorZ: number; fx: number; fz: number; carName: string };
  } | null = null;

  constructor() {
    const shadow = createContactShadow();
    shadow.scale.set(0.3 * BODY_SCALE, 1, 0.5 * BODY_SCALE);
    this.object.add(shadow, this.figure, this.jetpack.group, this.parachuteCanopy.group);
  }

  /** Move the actual skeleton into the car, retaining its loaded mesh and materials. */
  takeCharacter(): { character: PlayerFigure; position: THREE.Vector3; yaw: number } {
    this.pose();
    this.ownsCharacter = false;
    this.figure.removeFromParent();
    return { character: this.character, position: new THREE.Vector3(this.x * CELL_SIZE, this.y, this.z * CELL_SIZE), yaw: this.yaw };
  }

  acceptCharacter(character: PlayerFigure): void {
    this.character.dispose();
    this.character = character;
    this.ownsCharacter = true;
    character.reset();
    this.object.add(character.group);
  }

  /** Begin true freefall right after bailing out of a flying plane; the player opens the chute manually with Space. */
  startParachute(world: ExploreWorld, x: number, z: number, y: number, vx: number, vz: number, yaw: number): void {
    this.world = world;
    this.x = x;
    this.z = z;
    this.ground = Math.max(world.groundY(x, z), world.obstacles.walkableTopAt(x, z, y + STEP_UP));
    this.y = Math.max(this.ground + 0.1, y);
    this.vy = -0.35;
    this.airborne = true;
    this.jet = false;
    this.v = Math.hypot(vx, vz);
    this.face(yaw);
    this.pitch = -0.38;
    this.parachuteState = { phase: 'freefall', age: 0, deployAge: 0, vx, vz, sway: 0, roll: 0, pitch: 0 };
    this.parachuteCanopy.update(true, 0, 0, 0, -Math.PI * 0.47);
    this.character.skydivingPose?.('freefall', 0, 0, 0);
    this.pose();
  }

  get parachuting(): boolean {
    return this.parachuteState !== null;
  }

  get parachuteDeployed(): boolean {
    return this.parachuteState !== null && this.parachuteState.phase === 'canopy';
  }

  place(world: ExploreWorld, tx: number, tz: number, strict: boolean, resume?: ExplorePose, facing?: number): boolean {
    const limit = strict ? MAX_PICK_DISTANCE : world.size;
    // Spiral out from the spot to the nearest place a person can stand, preferring sidewalks.
    let best: [number, number] | null = null;
    let bestScore = Infinity;
    // Look one ring past the first standable spot, so a sidewalk beside the road wins over the road itself.
    const footing = (x: number, z: number) => {
      const ground = world.groundY(x, z);
      const reach = resume?.y !== undefined ? resume.y + STEP_UP : world.surfaceAt(x, z) === 'water' ? Infinity : ground + STEP_UP;
      return Math.max(ground, world.obstacles.walkableTopAt(x, z, reach));
    };
    const exact = resume && !this.blocked(world, tx, tz, footing(tx, tz));
    if (exact) best = [tx, tz];
    let stopAt = exact ? -1 : limit;
    for (let r = 0; r <= stopAt; r++) {
      if (best) stopAt = Math.min(stopAt, r);
      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          for (const [ox, oz] of [[0.5, 0.5], [0.12, 0.5], [0.88, 0.5], [0.5, 0.12], [0.5, 0.88]]) {
            const x = Math.floor(tx) + dx + ox, z = Math.floor(tz) + dz + oz;
            if (this.blocked(world, x, z, footing(x, z))) continue;
            const score = Math.hypot(x - tx, z - tz) - (world.onSidewalk(x, z) ? 0.6 : 0)
              + (world.surfaceAt(x, z) === 'road' ? 0.5 : 0);
            if (score < bestScore) {
              bestScore = score;
              best = [x, z];
            }
          }
        }
      }
    }
    if (!best) return false;
    this.cancelDoorInteraction();
    [this.x, this.z] = best;
    this.world = world;
    this.y = this.ground = footing(this.x, this.z);
    this.v = this.vy = 0;
    this.airborne = false;
    this.ledgeDive = null;
    this.revive();
    this.land();
    this.face(resume ? resume.yaw : this.arrivalYaw(world, facing));
    // Arrive with the camera already over whatever stands behind, not easing up out of the ground.
    this.lift = this.sightLift();
    this.pose();
    return true;
  }

  /**
   * The way to face on arriving from the overview: the camera behind clear of
   * buildings, and an open view of the town ahead. Then the way the overview looked
   * (`facing`), so the glide down doesn't swing round; along the street wins a tie.
   */
  private arrivalYaw(world: ExploreWorld, facing?: number): number {
    const street = world.surfaceAt(this.x + 1, this.z) === 'road' || world.surfaceAt(this.x - 1, this.z) === 'road' ? -Math.PI / 2 : 0;
    const pivot = this.y + PIVOT;
    const sp = Math.sin(this.zoomedPitch()), cp = Math.cos(this.zoomedPitch());
    const boom = this.boom(sp);
    const wanted = boom * cp / CELL_SIZE;
    let best = street, bestScore = -Infinity;
    for (let i = 0; i < ARRIVAL_HEADINGS; i++) {
      const yaw = street + (i * Math.PI * 2) / ARRIVAL_HEADINGS;
      const fx = Math.cos(yaw), fz = -Math.sin(yaw);
      const behind = this.clearReach(fx, fz, wanted, pivot, -sp * boom) / wanted;
      const ahead = this.openAhead(world, fx, fz, pivot) / ARRIVAL_VIEW;
      // A camera with room behind matters most; then how far the view runs; then the overview's way; then the street.
      const along = facing === undefined ? 0 : Math.cos(angleDelta(facing, yaw));
      const score = behind * 4 + ahead + along * 0.6 + (i % (ARRIVAL_HEADINGS / 2) === 0 ? 0.15 : 0) + (i === 0 ? 0.05 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = yaw;
      }
    }
    return best;
  }

  /** How far, in cells, the view runs ahead at head height before a building stops it. */
  private openAhead(world: ExploreWorld, fx: number, fz: number, y: number): number {
    for (let d = 0.25; d <= ARRIVAL_VIEW; d += 0.25) {
      if (world.obstacles.hits(this.x + fx * d, this.z + fz * d, CAMERA_CLEARANCE, y, y)) return d - 0.25;
    }
    return ARRIVAL_VIEW;
  }

  /** Outdoor coordinates to use when the game reloads. */
  getResumePosition(): { x: number; z: number; yaw: number } {
    // Interiors use their own coordinates. Reload at the entrance in the outdoor world.
    return this.outside ?? { x: this.x, z: this.z, yaw: this.heading };
  }

  /** Turns the body and the camera behind it to `yaw`. */
  face(yaw: number): void {
    this.yaw = this.heading = this.course = this.moveHeading = yaw;
    this.moveKey = 0;
    this.sinceLook = Infinity;
    this.offAxisDist = 0;
    this.alignRamp = 0;
  }

  /**
   * Footfalls on what is underfoot, and a thud on landing from a jump or a
   * fall, at about the rate the figure's feet come down.
   */
  private footsteps(world: ExploreWorld, dt: number, speed: number, running: boolean, landedFrom: number | null): void {
    if (!world.onFootstep) return;
    if (landedFrom !== null && !this.airborne) {
      world.onFootstep(this.footSurface(world), Math.min(1.6, 0.9 + Math.abs(landedFrom) * 0.4));
      this.footPhase = Math.floor(this.footPhase) + 0.5;
      return;
    }
    if (this.airborne) return;
    if (speed < 0.02) {
      // The next step after standing still comes promptly.
      this.footPhase = Math.ceil(this.footPhase) - 0.15;
      return;
    }
    // In time with the figure's feet: 2.5 steps a second walking, 3.65 running.
    const cadence = speed <= WALK ? 1.3 + 1.2 * speed / WALK : 2.5 + 1.15 * Math.min(1, (speed - WALK) / (RUN - WALK));
    const before = Math.floor(this.footPhase);
    this.footPhase += cadence * dt;
    if (Math.floor(this.footPhase) === before) return;
    world.onFootstep(this.footSurface(world), running && speed > WALK ? 1.3 : 0.6 + 0.4 * Math.min(1, speed / WALK));
  }

  private footSurface(world: ExploreWorld): FootSurface {
    if (this.outside) return 'wood';
    switch (world.surfaceAt(this.x, this.z)) {
      case 'road': return 'concrete';
      case 'lot': return world.onSidewalk(this.x, this.z) || world.typeAt(this.x, this.z) !== BuildingType.PARK ? 'concrete' : 'grass';
      case 'ground': return world.onSidewalk(this.x, this.z) ? 'concrete' : 'grass';
      default: return 'grass';
    }
  }

  private blocked(world: ExploreWorld, x: number, z: number, y: number, parapet = PARAPET): boolean {
    if (this.outside) return this.interior.blocked(x, z, RADIUS);
    // Up on a bridge, the parapets stand inside the deck's edge: keep clear of them.
    const reach = deckLiftAt(x, z) > 0.05 ? RADIUS + parapet : RADIUS;
    for (const [ox, oz] of [[reach, 0], [-reach, 0], [0, reach], [0, -reach]]) {
      const s = world.surfaceAt(x + ox, z + oz);
      if (s === 'outside') return true;
      if (s === 'water' && !this.airborne && !this.jet && world.obstacles.walkableTopAt(x + ox, z + oz, y + STEP_UP) === -Infinity) return true;
    }
    return world.obstacles.hits(x, z, RADIUS, y + STEP_UP, y + EXPLORE_HUMAN_HEIGHT);
  }

  /**
   * Heading off a bank into the water: on from here, past the edge, is open
   * water at the walker's own level, so go in and swim. Not up on a bridge,
   * a roof or a jetpack, and not indoors.
   */
  private intoWater(world: ExploreWorld, dx: number, dz: number): boolean {
    if (this.outside || this.jet || this.handoff) return false;
    const length = Math.hypot(dx, dz);
    if (length < 1e-9) return false;
    const fx = dx / length, fz = dz / length;
    // A body's width past where it stands: the spot it would swim from.
    const x = this.x + fx * RADIUS * 3, z = this.z + fz * RADIUS * 3;
    if (!world.isWater(x, z) || world.surfaceAt(x, z) !== 'water' || deckLiftAt(x, z) > 0.05) return false;
    if (this.y - WATER_Y > WADE_IN) return false;
    if (world.obstacles.walkableTopAt(x, z, this.y + STEP_UP) > -Infinity) return false;
    // Whatever stops the step must be the water, not a wall or a boat in the way.
    const y = world.groundY(this.x, this.z);
    if (world.obstacles.hits(this.x + fx * RADIUS * 2, this.z + fz * RADIUS * 2, RADIUS, y + STEP_UP, y + EXPLORE_HUMAN_HEIGHT)) return false;
    this.handoff = { kind: 'swim', x, z, yaw: Math.atan2(-fz, fx), exact: true };
    return true;
  }

  /**
   * Running over the ledge of a pier, dock or quay: dive in head first, as long
   * as the whole way down is over open water with nothing moored in it.
   */
  private diveOff(world: ExploreWorld, dx: number, dz: number, running: boolean): boolean {
    if (!running || this.v < WALK || this.outside || this.jet || this.handoff) return false;
    const ledge = this.y - WATER_Y;
    if (ledge < DIVE_LEDGE_MIN || ledge > DIVE_LEDGE_MAX) return false;
    const length = Math.hypot(dx, dz);
    if (length < 1e-9) return false;
    const fx = dx / length, fz = dz / length;
    const vy = Math.max(this.vy, DIVE_SPRING);
    // Falls until the chest is down at the water, from its height standing.
    const fall = Math.max(0, ledge + CHEST - DIVE_ENTRY);
    const duration = (vy + Math.sqrt(vy * vy + 2 * GRAVITY * fall)) / GRAVITY;
    const reach = Math.max(this.v * duration, RADIUS * 4);
    const overWater = (x: number, z: number) => world.isWater(x, z) && world.surfaceAt(x, z) === 'water'
      && deckLiftAt(x, z) <= 0.05 && world.obstacles.walkableTopAt(x, z, this.y + STEP_UP) === -Infinity;
    // Starting two radii out leaves someone running along the edge on the pier.
    for (let d = RADIUS * 2; ; d = Math.min(reach, d + RADIUS)) {
      const x = this.x + fx * d, z = this.z + fz * d;
      if (!overWater(x, z) || world.obstacles.hits(x, z, RADIUS, this.y + STEP_UP, this.y + EXPLORE_HUMAN_HEIGHT)) return false;
      if (d >= reach) break;
    }
    const x = this.x + fx * reach, z = this.z + fz * reach;
    for (const [ox, oz] of [[RADIUS, 0], [-RADIUS, 0], [0, RADIUS], [0, -RADIUS]]) {
      if (!overWater(x + ox, z + oz)) return false;
    }
    if (world.obstacles.hits(x, z, RADIUS, WATER_Y, WATER_Y + EXPLORE_HUMAN_HEIGHT)) return false;
    this.ledgeDive = { age: 0, duration };
    this.yaw = this.course = Math.atan2(-fz, fx);
    this.v = reach / duration;
    this.vy = vy;
    this.airborne = true;
    this.crouching = false;
    this.crouch = this.aim = this.aimHold = this.sights = 0;
    this.shotDue = false;
    this.meleeHit = null;
    return true;
  }

  /** Through the air head first: up off the ledge, over, and down along the arc into the water. */
  private updateLedgeDive(dt: number, input: ExploreInput, world: ExploreWorld): void {
    const dive = this.ledgeDive!;
    const step = Math.min(Math.max(0, dt), 0.08, dive.duration - dive.age);
    dive.age += step;
    this.heading -= input.lookX * LOOK_RATE;
    this.pitch = THREE.MathUtils.clamp(this.pitch - input.lookY * LOOK_RATE, PITCH_DOWN, PITCH_UP[this.view]);
    const nx = this.x + Math.cos(this.yaw) * this.v * step, nz = this.z - Math.sin(this.yaw) * this.v * step;
    // A boat may have come by since the jump: drop in short of it.
    if (!world.obstacles.hits(nx, nz, RADIUS, this.y + STEP_UP, this.y + EXPLORE_HUMAN_HEIGHT)) {
      this.distance += Math.hypot(nx - this.x, nz - this.z);
      this.x = nx;
      this.z = nz;
    }
    this.y += this.vy * step - GRAVITY * step * step / 2;
    this.vy -= GRAVITY * step;
    this.ground = world.groundY(this.x, this.z);

    // Tips from upright until the body lies along the way it is falling, hands first.
    const progress = Math.min(1, dive.age / dive.duration);
    const entry = Math.atan2(this.vy, this.v);
    const tip = (Math.PI / 2 - entry) * THREE.MathUtils.smoothstep(progress, 0, 0.9);
    this.character.divePose?.(THREE.MathUtils.smoothstep(progress, 0, 0.5));
    // Turned about the chest, which keeps to the arc.
    this.figure.rotation.set(0, 0, -tip);
    this.figure.position.set(-CHEST * Math.sin(tip), CHEST * (1 - Math.cos(tip)), 0);
    this.pose();
    if (dive.duration - dive.age > 1e-6) return;
    this.endLedgeDive();
    this.handoff = {
      kind: 'swim', x: this.x, z: this.z, yaw: this.yaw, exact: true,
      plunge: { v: this.v, vy: this.vy, pitch: entry },
    };
  }

  private endLedgeDive(): void {
    this.ledgeDive = null;
    this.figure.position.set(0, 0, 0);
    this.figure.rotation.set(0, 0, 0);
  }

  /** A boat close enough to climb into, with no car nearer to hand. */
  private boatInReach(world: ExploreWorld): { target: Rideable; vessel: boolean } | null {
    const boat = world.boats.nearestRideable(this.x, this.z, BOARD_BOAT);
    return boat ? { target: boat, vessel: true } : null;
  }

  /** Works out what E and F act on from here: the car being faced, its door, or a boat. */
  private findVehicle(world: ExploreWorld): void {
    this.reach = this.carDoor = null;
    if (this.outside) return;
    const pick = pickVehicle(world.traffic.getCars(), this.x, this.z, this.yaw,
      car => Math.abs(car.mesh.position.y - this.y) < CAR_LEVEL && (world.traffic.canBoard?.(car) ?? true));
    if (!pick) {
      this.reach = this.boatInReach(world);
      return;
    }
    this.reach = { target: pick.target, vessel: false };
    // Only that car's own doors: in a row of parked cars the neighbour's may be nearer.
    this.carDoor = nearbyVehicleDoor([pick.target], this.x, this.z);
    // Beside a building's entrance, E goes to whichever of the two the walker is at.
    const door = this.door;
    if (door && attention(door, Math.hypot(door.x - this.x, door.z - this.z), this.x, this.z, this.yaw) > pick.score) this.door = null;
  }

  // ── Fire station apparatus bay: climb into the engine, open the bay door, drive out ──

  /** Seated in a fire engine inside the apparatus bay. */
  private bayDrive: { truck: BayTruck; v: number; blocked: 'door' | null } | null = null;

  /** Whether the player is driving the fire engine inside the station. */
  get drivingBayTruck(): boolean {
    return !!this.bayDrive;
  }

  private updateBayDrive(dt: number, input: ExploreInput): void {
    const drive = this.bayDrive!;
    const interior = this.interior;
    interior.updateBayDoor(dt);
    if (input.garage) interior.toggleBayDoor();
    const truck = drive.truck;
    if (input.use && Math.abs(drive.v) < 0.05) {
      // Climb back out beside the driver's door.
      const spot = interior.driverDoorSpot(truck);
      this.bayDrive = null;
      this.x = spot.x;
      this.z = spot.z;
      this.v = 0;
      this.character.reset();
      this.figure.visible = this.view !== 1;
      this.cameraCut = true;
      this.pose();
      return;
    }
    const top = 0.22, accel = 0.25;
    const throttle = Number(input.forward) - Number(input.back);
    if (input.action) drive.v = approach(drive.v, 0, 0.8 * dt);
    else if (throttle > 0) drive.v = Math.min(top, drive.v + accel * dt);
    else if (throttle < 0) drive.v = Math.max(-top * 0.45, drive.v - accel * dt);
    else drive.v = approach(drive.v, 0, 0.3 * dt);
    let yaw = truck.yaw;
    const steer = steerOf(input);
    if (steer && Math.abs(drive.v) > 0.005) yaw += steer * 1.1 * dt * Math.sign(drive.v);
    const pose = interior.truckPose(truck);
    const nx = pose.x + Math.cos(yaw) * drive.v * dt;
    const nz = pose.z - Math.sin(yaw) * drive.v * dt;
    const result = drive.v !== 0 || yaw !== truck.yaw ? interior.moveBayTruck(truck, nx, nz, yaw) : null;
    drive.blocked = result === 'door' ? 'door' : null;
    if (result === 'door' || result === 'blocked') drive.v = 0;
    if (result === 'out') {
      const exit = interior.bayExitPose();
      if (exit) {
        this.bayDrive = null;
        this.outside = null;
        this.exitFace = null;
        interior.leave();
        this.character.reset();
        this.handoff = { kind: 'drive', x: exit.x, z: exit.z, yaw: exit.yaw, exact: true, fireTruck: true };
        return;
      }
    }
    const seat = interior.driverSeat(truck);
    this.x = seat.x;
    this.z = seat.z;
    this.face(seat.yaw);
    this.v = drive.v;
    this.character.carPose(1, 0);
    this.pose();
  }

  private bayPrompt(): string | null {
    const interior = this.interior;
    if (!this.outside || !interior.hasFireBay) return null;
    if (this.bayDrive) {
      const door = interior.bayDoorOpening ? 'O: close bay door' : 'O: open bay door';
      const blocked = this.bayDrive.blocked ? 'Bay door closed · ' : '';
      return blocked + 'Fire engine · W/S drive · A/D steer · ' + door + ' · E: climb out · V camera';
    }
    if (interior.storeyId !== 'ground' && interior.storeyId !== undefined) return null;
    const truck = interior.fireTruckNear(this.x, this.z);
    if (truck) return 'E: climb into fire truck';
    if (interior.atBayDoorSwitch(this.x, this.z)) return interior.bayDoorOpening ? 'E: close bay door' : 'E: open bay door';
    if (interior.inFireBay(this.x, this.z)) {
      return 'Apparatus bay · E at the fire truck to climb in · ' + (interior.bayDoorOpening ? 'O: close' : 'O: open') + ' bay door · E at ground door to exit';
    }
    return null;
  }

  prompt(): string | null {
    const bay = this.bayPrompt();
    if (bay) return bay;
    if (this.boarding?.cutscene) return `Picking up your ${this.boarding.cutscene.carName}…`;
    if (this.boarding) return this.boarding.phase === 'approach' ? 'Walking to the door…'
      : this.boarding.open ? 'Opening door…' : 'Closing door…';
    if (this.outside) {
      if (this.interior.atExit(this.x, this.z)) {
        const name = this.interior.entrance?.name;
        return name ? `E: step outside · ${name}` : 'E: step outside';
      }
      const destination = this.interior.liftDestination(this.x, this.z);
      if (destination) return `E: take lift to ${destination}`;
      const shop = this.interior.shop;
      if (shop) {
        const { keeper, name } = getShopInfo(shop);
        if (this.interior.atCounter(this.x, this.z) && this.world?.openShop) {
          return this.world.shopOpen(shop) ? `E: talk to the ${keeper}` : `The ${keeper} is closing up · opens again at ${shopOpensAt(shop)}`;
        }
        return `${name} · walk to the counter · V camera · E at door to step outside`;
      }
      const loc = this.indoorLocation;
      if (this.interior.storeyName) {
        return `${loc ?? this.interior.storeyName} · Use lift to change floors · V camera · E at ground door to exit`;
      }
      return `${loc ?? 'Inside'} · W/A/S/D walk · drag to look · V camera · E at door to step outside`;
    }
    if (this.parachuteState) return this.parachuteDeployed
      ? 'Parachute · W/A/S/D steer glide · drag to look · ? controls'
      : 'Space: Open parachute · W/A/S/D steer freefall · ? controls';
    if (this.jet) return `Jetpack · W/A/S/D fly · Space up · Shift down to land · drag to look${this.gun ? ' · Q fire' : ''} · V camera · Esc exit`;
    if (this.door?.shop) {
      const shop = this.door.shop;
      const info = getShopInfo(shop);
      return this.world?.shopOpen(shop) ? `E: enter the ${info.name.toLowerCase()}`
        : `${info.name} · Closed · opens at ${shopOpensAt(shop)}`;
    }
    if (this.door) return this.door.name ? `E: enter ${this.door.name}` : `E: enter this ${this.door.label}`;
    if (this.plane) return 'E: fly this plane';
    if (this.bike) return 'E: ride this bike';
    if (this.horse) return `E: ride this ${this.horse.kind ?? 'horse'}`;
    if (this.carDoor) return `F: ${vehicleDoorIsOpen(this.carDoor.target.mesh, this.carDoor.side, this.carDoor.row) ? 'close' : 'open'} door · E: drive this car`;
    if (!this.reach) return null;
    if (this.reach.target.mesh.name === PASSENGER_FERRY_MODEL) return 'E: ride this car ferry';
    return this.reach.vessel ? 'E: ride this boat' : 'E: drive this car';
  }

  setView(view: number): void {
    this.view = view;
    this.figure.visible = view !== 1;
  }

  update(dt: number, input: ExploreInput, world: ExploreWorld): void {
    this.world = world;
    this.indoorDt = dt;
    if (this.bayDrive && (!this.outside || !this.interior.hasFireBay)) this.bayDrive = null;
    if (this.dying) {
      this.updateDying(dt, input, world);
      return;
    }
    if (this.carHit) {
      this.updateCarHit(dt, world);
      return;
    }
    if (this.bayDrive) {
      this.updateBayDrive(dt, input);
      return;
    }
    if (this.outside && this.interior.entrance) {
      const previous = this.interior.entrance;
      const current = world.obstacles.entrance(previous.key);
      if (!current) {
        this.leaveHome(world);
      } else if (current.liveBuilding !== previous.liveBuilding) {
        this.interior.enter(current, this.interior.storeyId);
        this.x += current.x - previous.x;
        this.z += current.z - previous.z;
        if (this.interior.blocked(this.x, this.z, RADIUS)) {
          const entry = this.interior.landingPosition();
          this.x = entry.x;
          this.z = entry.z;
        }
        this.cameraCut = true;
      }
    }
    this.gun = this.outside || this.boarding ? null : world.wallet?.getLook().gun ?? null;
    if (!this.gun) {
      this.aim = this.aimHold = this.sights = 0;
      this.shotDue = false;
    }
    this.door = this.outside ? null : world.obstacles.entranceNear(this.x, this.z);
    this.findVehicle(world);
    if (this.parachuteState) {
      this.updateParachute(dt, input, world);
      return;
    }
    if (this.ledgeDive) {
      this.updateLedgeDive(dt, input, world);
      return;
    }
    this.plane = this.outside ? null : world.nearestPlane?.(this.x, this.z, PLANE_BOARD_DISTANCE) ?? null;
    this.bike = this.outside ? null : world.bikes?.nearest(this.x, this.z, BOARD_BIKE) ?? null;
    this.horse = this.outside || this.bike ? null : world.horses?.nearest(this.x, this.z, BOARD_HORSE) ?? null;
    if (this.horse) void breedOf(this.horse.kind).load();
    // Fetched ahead, so getting on does not wait for the model.
    if (this.bike) void loadGigantRoad().catch(() => {});
    if (this.boarding) {
      const boarding = this.boarding;
      const movement = movementKeys(input);
      // The key used to reach the car may still be held when E is pressed.
      const interrupts = !boarding.cutscene && (input.action || (movement & ~boarding.heldMovement) !== 0);
      boarding.heldMovement &= movement;
      if (interrupts || Math.abs(boarding.target.v) > STOPPED_CAR_SPEED
        || !world.traffic.getCars().some(car => car.mesh === boarding.target.mesh && car.leaving < 0)) {
        this.cancelDoorInteraction();
      } else {
        this.updateDoorInteraction(dt, world);
        return;
      }
    }
    if (input.door && this.carDoor && !this.airborne) {
      const { target, side, row } = this.carDoor;
      this.beginDoorInteraction(target, side, row, false, movementKeys(input));
      return;
    }
    if (input.use && this.outside) {
      if (this.interior.atExit(this.x, this.z)) {
        this.leaveHome(world);
        return;
      }
      const landing = this.interior.takeLift(this.x, this.z);
      if (landing) {
        this.x = landing.x;
        this.z = landing.z;
        this.v = this.vy = 0;
        this.airborne = false;
        this.land();
        this.y = this.ground = this.interior.floor;
        this.cameraCut = true;
        this.transitions = (this.transitions ?? 0) + 1;
        return;
      }
      const shop = this.interior.shop;
      if (shop && world.openShop && this.interior.atCounter(this.x, this.z) && world.shopOpen(shop)) {
        this.v = 0;
        world.openShop(this.interior.entrance!);
        return;
      }
    }
    if (this.outside) {
      this.interior.update(dt, this.x, this.z);
      this.interior.updateBayDoor(dt);
    }
    if (this.outside && this.interior.hasFireBay && this.interior.storeyId === "ground") {
      if (input.garage && this.interior.inFireBay(this.x, this.z)) {
        this.interior.toggleBayDoor();
        return;
      }
      if (input.use) {
        const truck = this.interior.fireTruckNear(this.x, this.z);
        if (truck && !this.interior.atExit(this.x, this.z)) {
          this.bayDrive = { truck, v: 0, blocked: null };
          const seat = this.interior.driverSeat(truck);
          this.x = seat.x;
          this.z = seat.z;
          this.face(seat.yaw);
          this.v = 0;
          this.cameraCut = true;
          this.pose();
          return;
        }
        if (this.interior.atBayDoorSwitch(this.x, this.z) && !this.interior.atExit(this.x, this.z)) {
          this.interior.toggleBayDoor();
          return;
        }
      }
    }
    // A closed shop's door stays shut.
    if (input.use && this.door?.shop && !world.shopOpen(this.door.shop)) {
      this.v = 0;
      return;
    }
    if (input.use && this.door) {
      this.outside = { x: this.x, z: this.z, yaw: this.yaw };
      this.exitFace = { fx: this.door.fx, fz: this.door.fz };
      this.interior.enter(this.door);
      const entry = this.interior.entryPosition();
      this.x = entry.x;
      this.z = entry.z;
      this.face(Math.PI / 2);
      this.y = this.ground = this.interior.floor;
      this.v = this.vy = 0;
      this.airborne = false;
      this.land();
      this.pitch = this.view === 1 ? 0 : INDOOR_PITCH_DEFAULT;
      this.indoorReach = INDOOR_BOOM * Math.cos(INDOOR_PITCH_DEFAULT);
      this.reach = null;
      this.bike = this.horse = null;
      this.cameraCut = true;
      this.transitions = (this.transitions ?? 0) + 1;
      this.pose();
      return;
    }
    if (input.use && this.plane && !this.airborne) {
      this.handoff = { kind: 'plane', x: this.plane.x, z: this.plane.z, yaw: this.plane.yaw, plane: this.plane };
      return;
    }
    if (input.use && this.bike && !this.airborne) {
      this.handoff = { kind: 'drive', x: this.x, z: this.z, yaw: this.yaw, bike: this.bike };
      return;
    }
    if (input.use && this.horse && !this.airborne) {
      this.crouching = false;
      this.handoff = { kind: 'horse', x: this.x, z: this.z, yaw: this.yaw, horse: this.horse };
      return;
    }
    if (input.use && this.reach && !this.airborne) {
      this.crouching = false;
      if (!this.reach.vessel && Math.abs(this.reach.target.v) <= STOPPED_CAR_SPEED) {
        const target = this.reach.target;
        this.beginDoorInteraction(target, vehicleDoorSide(target, this.x, this.z), 'front', true, movementKeys(input));
        return;
      }
      this.handoff = { kind: this.reach.vessel ? 'ride' : 'drive', x: this.x, z: this.z, yaw: this.yaw, ...this.reach };
      return;
    }
    this.setSighting(!!input.aim && this.armed && !this.outside && !this.parachuteState && !this.boarding);
    this.sights = approach(this.sights, this.sighting ? 1 : 0, SIGHT_RATE * dt);
    // Magnified, the same sweep of the mouse turns the view less.
    const lookRate = LOOK_RATE / THREE.MathUtils.lerp(1, this.gun ? SIGHT_SPECS[this.gun].zoom : 1, this.sights);
    this.heading -= input.lookX * lookRate;
    this.pitch = THREE.MathUtils.clamp(this.pitch - input.lookY * lookRate, PITCH_DOWN, PITCH_UP[this.view]);
    if (Math.abs(input.lookX) > 1e-4 || Math.abs(input.lookY) > 1e-4) {
      this.sinceLook = 0;
      this.offAxisDist = 0;
      this.alignRamp = 0;
    } else {
      this.sinceLook = (this.sinceLook ?? Infinity) + dt;
    }
    // With the gun up the camera stays on the sights: it comes in closer rather than tipping down.
    const lift = this.aimHold > 0 ? 0 : this.sightLift();
    this.lift += (lift - this.lift) * (1 - Math.exp(-dt * (lift > this.lift ? LIFT_IN : LIFT_OUT)));

    // Camera-relative movement (GTA-style): look (`heading`) and movement direction are independent.
    // Dragging rotates the camera; WASD moves relative to where the camera looks without turning it.
    const ahead = aheadOf(input), aside = steerOf(input);
    const stick = input.ahead !== undefined || input.steer !== undefined;
    if (input.crouch && !this.airborne && !this.jet && !this.boarding && !this.parachuteState) {
      this.crouching = !this.crouching;
    }
    if (this.airborne || this.jet || (input.shift && (ahead !== 0 || aside !== 0)) || input.action) {
      this.crouching = false;
    }
    this.crouch = approach(this.crouch ?? 0, this.crouching ? 1 : 0, CROUCH_RATE * dt);
    this.sprintBoost = Math.max(0, this.sprintBoost - dt);
    const hasFirearm = !!this.gun && !isMeleeWeapon(this.gun);
    const meleeMode = !this.outside && !this.boarding && !this.jet && (!this.gun || isMeleeWeapon(this.gun));
    if (hasFirearm && input.aim) {
      this.aimHold = Math.max(this.aimHold, 0.12);
    }
    if (hasFirearm && input.fire) {
      this.shotDue = true;
      this.aimHold = AIM_HOLD;
    } else if (this.cooldown > 0) {
      // Let go while the gun was cycling: that shot has been fired, and no other is owed.
      this.shotDue = false;
    }
    this.aimHold = Math.max(0, this.aimHold - dt);
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.meleeCooldown = Math.max(0, (this.meleeCooldown ?? 0) - dt);
    this.meleeComboTimer = Math.max(0, (this.meleeComboTimer ?? 0) - dt);
    if (this.meleeComboTimer === 0) this.meleeCombo = 0;
    if (meleeMode && input.aim) this.guardHold = Math.max(this.guardHold ?? 0, 0.15);
    if (meleeMode && input.fire && this.meleeCooldown <= 0) {
      const kind: 'fists' | 'bat' = this.gun === 'bat' ? 'bat' : 'fists';
      const combo = this.meleeCombo ?? 0;
      this.character.triggerMelee?.(kind, combo);
      this.meleeCombo = (combo + 1) % (kind === 'bat' ? 2 : 3);
      this.meleeComboTimer = 1.15;
      this.meleeCooldown = kind === 'bat' ? 0.52 : combo === 2 ? 0.44 : 0.32;
      this.guardHold = 1.6;
      const power = kind === 'bat' ? 0.75 : combo === 2 ? 0.55 : 0.38;
      this.meleeHit = { kind, timer: kind === 'bat' ? 0.17 : 0.10, power };
    }
    if (!meleeMode) {
      this.guardHold = 0;
      this.meleeHit = null;
    }
    this.guardHold = Math.max(0, (this.guardHold ?? 0) - dt);
    const guarding = meleeMode && (!!input.aim || this.guardHold > 0);
    this.guardWeight = approach(this.guardWeight ?? 0, guarding ? 1 : 0, 8 * dt);
    this.character.setCombatGuard?.(this.guardWeight);
    if (this.meleeHit) {
      this.meleeHit.timer -= dt;
      if (this.meleeHit.timer <= 0) {
        const hit = this.meleeHit;
        this.meleeHit = null;
        const struck = world.melee?.(hit.kind, this.x, this.z, Math.cos(this.heading), -Math.sin(this.heading), hit.power);
        if (struck) {
          this.recoilPitch = Math.min(0.12, this.recoilPitch + (hit.kind === 'bat' ? 0.022 : 0.012));
        }
      }
    }
    if ((input.greet || input.threaten) && !this.airborne && !this.jet) this.gesture(world, input.greet ? 'wave' : 'threaten');
    if (this.recoilPitch) {
      this.recoilPitch *= Math.exp(-dt * 12);
      if (Math.abs(this.recoilPitch) < 1e-4) this.recoilPitch = 0;
    }
    const aiming = !!(hasFirearm && (input.aim || this.aimHold > 0));
    this.aim = approach(this.aim, aiming ? 1 : 0, AIM_RATE * dt);
    // In first-person, aiming a gun, or in melee guard, the body faces where the camera looks and strafes/backpedals.
    const eyes = this.view === 1 || aiming || guarding;
    if (this.view === 1) this.yaw = this.heading;
    else if (aiming || guarding) this.yaw += THREE.MathUtils.clamp(angleDelta(this.yaw, this.heading), -AIM_TURN * dt, AIM_TURN * dt);
    let target = 0;
    if (ahead || aside) {
      // A stick barely pushed is a stroll.
      const boost = (this.sprintBoost > 0 ? 1.35 : 1) * (stick ? THREE.MathUtils.clamp(Math.hypot(ahead, aside), 0.35, 1) : 1);
      const crouchScale = 1 - (1 - CROUCH_WALK_SCALE) * (this.crouch ?? 0);
      const walkSpeed = (this.outside ? WALK * INDOOR_WALK_SCALE : WALK) * crouchScale;
      const runSpeed = (this.outside ? RUN * INDOOR_RUN_SCALE : RUN) * crouchScale;
      const backSpeed = (this.outside ? BACKWARD * INDOOR_WALK_SCALE : BACKWARD) * crouchScale;
      const turnRate = this.outside ? TURN_RATE * INDOOR_TURN_SCALE : TURN_RATE;
      const steep = (!this.outside && world.surfaceAt(this.x, this.z) === 'steep' ? 0.6 : 1) * boost;
      const footing = this.outside || this.jet ? 1 : Math.max(0.68, world.surfaceGrip?.(this.x, this.z) ?? 1);
      if (eyes) {
        this.moveKey = 0;
        this.course = this.heading + Math.atan2(aside, ahead);
        target = this.jet ? JET_SPEED : (ahead < 0 ? backSpeed : input.shift && !this.sighting ? runSpeed : walkSpeed) * (this.sighting ? 0.7 : 1) * steep * footing;
      } else {
        // Lock the movement basis when WASD keys change so free mouse/touchpad look never bends an active walk.
        const key = (ahead + 2) * 4 + (aside + 2);
        // A stick always moves relative to the view as it is now.
        if (stick || key !== this.moveKey) {
          this.moveKey = key;
          this.moveHeading = this.heading;
        }
        const moveDir = this.moveHeading + Math.atan2(aside, ahead);
        this.course = moveDir;
        this.yaw += THREE.MathUtils.clamp(angleDelta(this.yaw, moveDir), -turnRate * dt, turnRate * dt);
        const align = Math.max(0, Math.cos(angleDelta(this.yaw, moveDir)));
        target = (this.jet ? JET_SPEED : (input.shift ? runSpeed : walkSpeed) * steep * footing) * (0.2 + 0.8 * align);
      }
      this.facing = null;
    } else {
      this.moveKey = 0;
      if (this.facing && !eyes) {
        const to = Math.atan2(-(this.facing.z - this.z), this.facing.x - this.x);
        this.yaw += THREE.MathUtils.clamp(angleDelta(this.yaw, to), -TURN_RATE * dt, TURN_RATE * dt);
      }
    }
    if (this.facing && (this.facing.left -= dt) <= 0) this.facing = null;
    this.v = approach(this.v, target, (this.jet ? JET_ACCEL : ACCEL) * dt);

    const x0 = this.x, z0 = this.z;
    // Flying fast, move in steps no longer than the body is wide, so nothing is passed through.
    const steps = Math.max(1, Math.ceil(this.v * dt / RADIUS));
    for (let i = 0; i < steps && this.v > 0; i++) {
      const dx = Math.cos(this.course) * this.v * dt / steps;
      const dz = -Math.sin(this.course) * this.v * dt / steps;
      // Already pressed against a parapet (as when put down there): free to walk away from it.
      const parapet = this.blocked(world, this.x, this.z, this.y) ? 0 : PARAPET;
      if (!this.blocked(world, this.x + dx, this.z + dz, this.y, parapet)) {
        this.x += dx;
        this.z += dz;
      } else if (this.diveOff(world, dx, dz, input.shift)) {
        this.updateLedgeDive(dt, input, world);
        return;
      } else if (this.intoWater(world, dx, dz)) {
        break;
      } else if (!this.blocked(world, this.x + dx, this.z, this.y, parapet)) {
        this.x += dx;
      } else if (!this.blocked(world, this.x, this.z + dz, this.y, parapet)) {
        this.z += dz;
      } else if (this.outside) {
        // Gentle corner-glide indoors so brushing past doorframes or furniture slides smoothly instead of snagging.
        const stepLen = Math.hypot(dx, dz);
        const px = -dz / Math.max(stepLen, 1e-6), pz = dx / Math.max(stepLen, 1e-6);
        const nudge = stepLen * 0.45;
        if (!this.blocked(world, this.x + px * nudge, this.z + pz * nudge, this.y, parapet)) {
          this.x += px * nudge;
          this.z += pz * nudge;
        } else if (!this.blocked(world, this.x - px * nudge, this.z - pz * nudge, this.y, parapet)) {
          this.x -= px * nudge;
          this.z -= pz * nudge;
        } else {
          this.v = 0;
        }
      } else {
        this.v = 0;
      }
    }
    if (!this.outside) {
      this.avoidTraffic(world, x0, z0, dt);
      if (!this.airborne) this.avoidCrowd(world);
    }
    const moved = Math.hypot(this.x - x0, this.z - z0);
    // After walking a few steps in a direction different from the camera view (and not actively looking),
    // slowly and smoothly drift the camera behind the character without bending their walking path.
    const off = angleDelta(this.heading, this.yaw);
    const offAxis = !eyes && moved > 1e-5 && Math.abs(off) > 0.04 && Math.abs(off) < Math.PI * 0.9;
    if (offAxis) {
      this.offAxisDist = (this.offAxisDist ?? 0) + moved;
      if (this.offAxisDist >= AUTO_ALIGN_DIST && (this.sinceLook ?? Infinity) >= AUTO_ALIGN_LOOK_DELAY) {
        this.alignRamp = Math.min(1, (this.alignRamp ?? 0) + dt / AUTO_ALIGN_RAMP);
        const smooth = this.alignRamp * this.alignRamp * (3 - 2 * this.alignRamp);
        const step = off * (1 - Math.exp(-dt * AUTO_ALIGN_RATE * smooth));
        const maxStep = AUTO_ALIGN_MAX * smooth * dt;
        this.heading += THREE.MathUtils.clamp(step, -maxStep, maxStep);
      } else {
        this.alignRamp = 0;
      }
    } else {
      this.offAxisDist = 0;
      this.alignRamp = 0;
    }
    // Clothes pick up the street's dirt on foot, not in the air or indoors.
    if (!this.outside && !this.jet) world.wallet?.wear(moved);
    this.distance += Math.hypot(this.x - x0, this.z - z0);

    // Kerbs are stepped onto; jumps arc under gravity.
    const street = this.outside ? this.interior.floor : world.groundY(this.x, this.z);
    const ground = this.ground = this.outside ? street : Math.max(
      street,
      world.obstacles.walkableTopAt(this.x, this.z, this.y + STEP_UP),
      this.roofAt(world, street),
    );
    const landedFrom = this.airborne ? this.vy : null;
    if (input.action && !this.airborne && !this.outside) {
      this.vy = JUMP_SPEED;
      this.airborne = true;
      this.held = 0;
    }
    if (!this.airborne && ground < this.y - STEP_UP) {
      this.vy = 0;
      this.airborne = true;
      this.held = 0;
    }
    // Keep holding Space after a jump (or off a ledge) and the jetpack lights.
    this.held = input.action && this.airborne ? this.held + dt : 0;
    if (this.airborne && !this.outside && this.held > JET_DELAY) this.jet = true;
    if (this.airborne) {
      if (this.jet) {
        // Hovers in place; Space climbs and Shift descends, as in the helicopter.
        const lift = Number(input.action) - Number(input.shift);
        this.vy = approach(this.vy, lift > 0 ? JET_CLIMB : lift < 0 ? -JET_DESCEND : 0, JET_LIFT * dt);
        this.thrust = lift > 0 ? 1 : lift < 0 ? 0.3 : 0.6;
      } else {
        this.vy -= GRAVITY * dt;
      }
      this.y += this.vy * dt;
      if (this.jet && this.y > street + JET_CEILING) {
        this.y = street + JET_CEILING;
        this.vy = Math.min(0, this.vy);
      }
      if (this.y <= ground) {
        this.y = ground;
        this.vy = 0;
        this.airborne = false;
        this.land();
        if (!this.outside && world.surfaceAt(this.x, this.z) === 'water' && ground <= street) {
          this.handoff = { kind: 'swim', x: this.x, z: this.z, yaw: this.yaw, exact: true };
          return;
        }
      }
    } else {
      this.y += (ground - this.y) * (1 - Math.exp(-dt * 25));
    }

    const speed = this.v;
    this.stride += speed * dt * (input.shift ? 21 : 45);
    const swing = Math.sin(this.stride) * Math.min(1, speed / WALK) * (input.shift && speed > WALK ? 0.75 : 0.5);
    const moveAngle = angleDelta(this.yaw, this.course);
    const moveDot = moved > 1e-6 ? Math.cos(moveAngle) : 1;
    const moveRight = moved > 1e-6 ? -Math.sin(moveAngle) : 0;
    this.character.walk(dt, moved * CELL_SIZE, this.airborne ? THREE.MathUtils.clamp(this.vy / JUMP_SPEED, -1, 1) : null, this.jet ? 0 : swing, moveDot, moveRight, this.crouch ?? 0, this.aim ?? 0);
    this.jetpack.update(dt, this.jet, this.thrust);
    this.pose();
    this.shoot(world);
    this.footsteps(world, dt, this.jet ? 0 : speed, input.shift, landedFrom === null ? null : THREE.MathUtils.clamp(landedFrom, -1, 1));
  }

  /** True while the walker is crouched on foot. */
  get isCrouching(): boolean { return !!this.crouching; }
  /** Smoothed crouch posture weight (0 standing → 1 crouched). */
  get crouchAmount(): number { return this.crouch ?? 0; }
  /** True while the walker is playing the car-hit knockdown & recovery sequence. */
  get isCarHit(): boolean { return this.carHit !== null; }

  /** Knocks the walker down along the striking vehicle's travel direction. */
  hitByCar(dirX: number, dirZ: number): void {
    if (this.dying || this.carHit || this.outside || this.flying || this.parachuteState) return;
    if (this.boarding) this.cancelDoorInteraction();
    const len = Math.hypot(dirX, dirZ);
    const nx = len > 1e-6 ? dirX / len : Math.cos(this.yaw);
    const nz = len > 1e-6 ? dirZ / len : -Math.sin(this.yaw);
    this.carHit = { elapsed: 0, dirX: nx, dirZ: nz, fromYaw: this.yaw, thrown: 0, stopped: false };
    this.v = 0;
    this.vy = 0;
    this.airborne = false;
    this.jet = false;
    this.crouching = false;
    this.crouch = 0;
    this.aim = this.aimHold = this.sights = 0;
    this.shotDue = false;
    this.meleeHit = null;
    this.character.carActionPose('car-hit', 0);
    this.pose();
  }

  /** A bullet hit home: a flinch, over whatever they are doing. */
  flinch(): void {
    if (!this.dying && !this.carHit) this.character.gesture?.('hit');
  }

  /**
   * Health ran out: down they go, backwards, away from (fromX, fromZ) if given.
   * False where there is no ground to fall on, or they are down already.
   */
  die(from?: { x: number; z: number }): boolean {
    if (this.dying || this.outside || this.flying || this.parachuteState || this.ledgeDive) return false;
    if (this.boarding) this.cancelDoorInteraction();
    if (from && Math.hypot(from.x - this.x, from.z - this.z) > 1e-6) this.yaw = Math.atan2(-(from.z - this.z), from.x - this.x);
    this.dying = { elapsed: 0 };
    this.carHit = this.facing = this.meleeHit = null;
    this.v = 0;
    this.jet = this.crouching = this.shotDue = false;
    this.aim = this.aimHold = this.sights = this.guardHold = this.guardWeight = 0;
    this.character.setCombatGuard?.(0);
    return true;
  }

  get isDying(): boolean { return !!this.dying; }
  /** They have lain there long enough: time to wake up in hospital. */
  get deathDone(): boolean { return !!this.dying && this.dying.elapsed >= DEATH_SECONDS + DEATH_HOLD; }
  /** How far the view has faded to black, 0 to 1. */
  get deathFade(): number {
    return this.dying ? THREE.MathUtils.smoothstep(this.dying.elapsed, DEATH_SECONDS + DEATH_HOLD - DEATH_FADE, DEATH_SECONDS + DEATH_HOLD) : 0;
  }

  /** Back on their feet. */
  revive(): void {
    if (!this.dying) return;
    this.dying = null;
    this.crouch = 0;
    this.character.carActionPose(null);
  }

  private updateDying(dt: number, input: ExploreInput, world: ExploreWorld): void {
    const dying = this.dying!;
    dying.elapsed += Math.max(0, dt);
    this.heading -= input.lookX * LOOK_RATE;
    this.pitch = THREE.MathUtils.clamp(this.pitch - input.lookY * LOOK_RATE, PITCH_DOWN, PITCH_UP[this.view]);
    // Shot in mid-jump, they still come down.
    this.ground = Math.max(world.groundY(this.x, this.z), world.obstacles.walkableTopAt(this.x, this.z, this.y + STEP_UP));
    if (this.y > this.ground) {
      this.vy -= GRAVITY * dt;
      this.y = Math.max(this.ground, this.y + this.vy * dt);
    }
    if (this.y <= this.ground) {
      this.y = this.ground;
      this.vy = 0;
      this.airborne = false;
    }
    const progress = Math.min(1, dying.elapsed / DEATH_SECONDS);
    // The eyes go down with the body, for the view through them.
    this.crouch = THREE.MathUtils.smoothstep(progress, 0.1, 0.6);
    this.character.carActionPose('death', progress);
    this.pose();
  }

  private updateCarHit(dt: number, world: ExploreWorld): void {
    const hit = this.carHit!;
    hit.elapsed += Math.max(0, dt);
    // Off their feet backwards, turned to face the car as they go.
    this.yaw = hit.fromYaw + angleDelta(hit.fromYaw, Math.atan2(hit.dirZ, -hit.dirX)) * THREE.MathUtils.smoothstep(hit.elapsed, 0, CAR_HIT_TURN);
    // Thrown fast and sliding to a stop, or up against whatever is in the way.
    const left = 1 - Math.min(1, hit.elapsed / CAR_HIT_THROW);
    const thrown = 1 - left * left;
    const steps = Math.ceil((thrown - hit.thrown) * 12);
    for (let i = 0; i < steps && !hit.stopped; i++) {
      const go = CAR_HIT_REACH * (thrown - hit.thrown) / steps;
      const x = this.x + hit.dirX * go, z = this.z + hit.dirZ * go;
      const surface = world.surfaceAt(x, z);
      if (surface === 'water' || surface === 'outside' || this.blocked(world, x, z, world.groundY(x, z))) hit.stopped = true;
      else { this.x = x; this.z = z; }
    }
    hit.thrown = thrown;
    this.y = this.ground = world.groundY(this.x, this.z);
    this.character.carActionPose('car-hit', Math.min(1, hit.elapsed / CAR_HIT_SECONDS));
    if (hit.elapsed >= CAR_HIT_SECONDS) {
      this.carHit = null;
      this.character.carActionPose(null);
    }
    this.pose();
  }

  trafficPose(
    world: ExploreWorld,
    onImpact?: (speed: number, dirX?: number, dirZ?: number) => void,
    passiveImpact?: (speed: number, dirX?: number, dirZ?: number) => void,
  ): PlayerCar | null {
    if (this.dying || this.carHit || this.outside || this.airborne || this.flying || this.y - world.groundY(this.x, this.z) >= EXPLORE_HUMAN_HEIGHT) return null;
    const yieldToPlayer = !onImpact && world.surfaceAt(this.x, this.z) === 'road';
    const boarding = !onImpact ? this.boarding?.target.mesh : undefined;
    const impactHandler = onImpact ?? passiveImpact;
    if (!yieldToPlayer && !boarding && !impactHandler) return null;
    return {
      x: this.x, z: this.z, yaw: this.yaw, v: 0,
      pedestrian: { y: this.y, radius: RADIUS, yield: yieldToPlayer, boarding, onImpact: impactHandler },
    };
  }

  private updateParachute(dt: number, input: ExploreInput, world: ExploreWorld): void {
    const p = this.parachuteState!;
    const step = Math.min(dt, 0.08);
    p.age += step;

    this.heading -= input.lookX * LOOK_RATE;
    this.pitch = THREE.MathUtils.clamp(this.pitch - input.lookY * LOOK_RATE, PITCH_DOWN, PITCH_UP[this.view]);
    if (Math.abs(input.lookX) > 1e-4 || Math.abs(input.lookY) > 1e-4) {
      this.sinceLook = 0;
      this.offAxisDist = 0;
      this.alignRamp = 0;
    } else {
      this.sinceLook = (this.sinceLook ?? Infinity) + dt;
    }

    // Player manually pulls the ripcord with Space while in freefall!
    if (p.phase === 'freefall' && input.action) {
      p.phase = 'canopy';
      p.deployAge = 0;
    }

    const steer = steerOf(input);
    const track = Number(input.forward) - Number(input.back);
    let deploy = 0;
    let freefallTilt = 0;

    if (p.phase === 'canopy') {
      p.deployAge += step;
      deploy = THREE.MathUtils.clamp(p.deployAge / PARACHUTE_DEPLOY_SECONDS, 0, 1);
      this.yaw += steer * 1.45 * step;
      if (Math.abs(input.lookX) < 1e-4) {
        this.heading += angleDelta(this.heading, this.yaw) * (1 - Math.exp(-step * 3.5));
      }
      const speedTarget = input.forward ? PARACHUTE_GLIDE_SPEED * 1.45 : input.back ? PARACHUTE_GLIDE_SPEED * 0.35 : PARACHUTE_GLIDE_SPEED;
      const fx = Math.cos(this.yaw);
      const fz = -Math.sin(this.yaw);
      p.vx += (fx * speedTarget - p.vx) * (1 - Math.exp(-step * 3.5));
      p.vz += (fz * speedTarget - p.vz) * (1 - Math.exp(-step * 3.5));
      this.vy = approach(this.vy, -PARACHUTE_DESCENT_SPEED, 4.4 * step);
      p.sway += step * 2.1;
      const targetRoll = -steer * 0.24 + Math.sin(p.sway) * 0.04;
      const targetPitch = input.forward ? -0.14 : input.back ? 0.14 : 0;
      p.roll += (targetRoll - p.roll) * (1 - Math.exp(-step * 6));
      p.pitch += (targetPitch - p.pitch) * (1 - Math.exp(-step * 6));
    } else {
      // True belly-to-earth freefall: accelerates to terminal velocity while player tracks with WASD.
      this.yaw += steer * 1.25 * step;
      if (Math.abs(input.lookX) < 1e-4) {
        this.heading += angleDelta(this.heading, this.yaw) * (1 - Math.exp(-step * 3.0));
      }
      const fx = Math.cos(this.yaw);
      const fz = -Math.sin(this.yaw);
      const trackSpeed = input.forward ? PARACHUTE_FREEFALL_TRACK_SPEED * 1.4 : input.back ? PARACHUTE_FREEFALL_TRACK_SPEED * 0.15 : PARACHUTE_FREEFALL_TRACK_SPEED * 0.55;
      p.vx += (fx * trackSpeed - p.vx) * (1 - Math.exp(-step * 2.2));
      p.vz += (fz * trackSpeed - p.vz) * (1 - Math.exp(-step * 2.2));
      this.vy = Math.max(-PARACHUTE_FREEFALL_TERMINAL, this.vy - GRAVITY * 0.9 * step);
      p.roll += (-steer * 0.45 - p.roll) * (1 - Math.exp(-step * 6));
      p.pitch += (track * 0.18 - p.pitch) * (1 - Math.exp(-step * 6));
      freefallTilt = -Math.PI * 0.47 - track * 0.14;
    }

    const nx = this.x + p.vx * step;
    const nz = this.z + p.vz * step;
    if (world.surfaceAt(nx, nz) !== 'outside' && !world.obstacles.hits(nx, nz, RADIUS, this.y, this.y + EXPLORE_HUMAN_HEIGHT)) {
      this.x = nx;
      this.z = nz;
    } else {
      p.vx *= 0.2;
      p.vz *= 0.2;
    }

    const street = world.groundY(this.x, this.z);
    const roof = this.roofAt(world, street);
    const ground = this.ground = Math.max(street, world.obstacles.walkableTopAt(this.x, this.z, this.y + STEP_UP), roof);
    this.y += this.vy * step;
    this.v = Math.hypot(p.vx, p.vz);

    this.parachuteCanopy.update(true, deploy, p.roll, p.pitch, freefallTilt);
    this.character.skydivingPose?.(p.phase, -p.roll, track, p.age);

    if (this.y <= ground) {
      const hardImpact = p.phase === 'freefall';
      this.y = ground;
      this.vy = 0;
      this.v = 0;
      this.airborne = false;
      this.parachuteState = null;
      this.parachuteCanopy.update(false, 0, 0, 0, 0);
      this.character.skydivingPose?.(null);
      this.land();
      this.pose();
      if (world.surfaceAt(this.x, this.z) === 'water' && ground <= street) {
        this.handoff = { kind: 'swim', x: this.x, z: this.z, yaw: this.yaw, exact: true };
        return;
      }
      world.onFootstep?.(world.surfaceAt(this.x, this.z) === 'ground' ? 'grass' : 'concrete', hardImpact ? 2.2 : 1.2);
      return;
    }

    this.pose();
  }

  /** Inside a building, where the street cannot reach. */
  get indoors(): boolean {
    return !!this.outside;
  }

  /** The key of the building walked inside; null out of doors. */
  get insideKey(): string | null {
    return this.outside ? this.interior.entrance?.key ?? null : null;
  }

  /** Human-readable indoor building and room/floor name; null out of doors. */
  get indoorLocation(): string | null {
    if (!this.outside) return null;
    const entrance = this.interior.entrance;
    const building = entrance?.shop ? getShopInfo(entrance.shop).name : (entrance?.name ?? 'Home');
    const room = this.interior.roomNameAt?.(this.x, this.z);
    if (room && room.toLowerCase() !== building.toLowerCase()) return `${building} · ${room}`;
    const storey = this.interior.storeyName;
    if (storey) return `${building} · ${storey}`;
    return building;
  }

  /** Monotonic counter incremented on indoor entry, exit, or floor lift transition (for fade scrim). */
  get indoorTransition(): number {
    return this.transitions ?? 0;
  }

  /** Height of the feet, in world units. */
  get height(): number {
    return this.y;
  }

  /** Whether a firearm is in hand and can be fired here, for the HUD's crosshair and optics. */
  get armed(): boolean {
    return !!this.gun && !isMeleeWeapon(this.gun);
  }

  /** The gun in hand, for the HUD's sight: the sniper rifle looks through its scope. */
  get gunInHand(): GunShape | null {
    return this.gun;
  }

  /** How far the gun is raised onto the sights, 0 (carried low) to 1 (aimed). */
  get aimWeight(): number {
    return this.gun ? this.aim : 0;
  }

  /** How far the view has come to the gun's sights, 0 (from behind) to 1 (along them). */
  get sightWeight(): number {
    return this.gun ? THREE.MathUtils.smoothstep(this.sights, 0, 1) : 0;
  }

  /** What the gun in hand is sighted with. */
  get optic(): 'iron' | 'scope' | 'dot' {
    return this.character.optic;
  }

  /** Raises or lowers the sights without moving the point aimed at: the view behind is tipped by its zoom, the sights are not. */
  private setSighting(on: boolean): void {
    if (on === this.sighting) return;
    const pitch = this.viewPitch();
    this.sighting = on;
    if (this.view === 1) return;
    this.lift = 0;
    this.pitch = THREE.MathUtils.clamp(pitch + (this.pitch - this.zoomedPitch()), PITCH_DOWN, PITCH_UP[this.view]);
  }

  /** The pitch the view and the gun share. */
  private viewPitch(): number {
    return this.view === 1 ? this.pitch : Math.max(PITCH_DOWN, this.zoomedPitch() - this.lift);
  }

  /** Grants temporary sprint speed boost (from an energy drink). */
  grantSprintBoost(seconds: number): void {
    this.sprintBoost = Math.max(this.sprintBoost, seconds);
  }

  /** Smoothly steers walker camera aim toward an auto-aim target. */
  steerAim(targetHeading: number, targetPitch: number, blend: number): void {
    const t = Math.max(0, Math.min(1, blend));
    this.heading += angleDelta(this.heading, targetHeading) * t;
    const clampedPitch = THREE.MathUtils.clamp(targetPitch, PITCH_DOWN, PITCH_UP[this.view]);
    this.pitch += (clampedPitch - this.pitch) * t;
  }

  /** Current unit sight direction of the walker's view/gun. */
  aimDirection(out = new THREE.Vector3()): THREE.Vector3 {
    const pitch = this.viewPitch();
    return out.set(Math.cos(this.heading) * Math.cos(pitch), Math.sin(pitch), -Math.sin(this.heading) * Math.cos(pitch)).normalize();
  }

  /** World-space position of the equipped gun's muzzle (or eye-offset fallback in first-person). */
  muzzleWorld(out = new THREE.Vector3()): boolean {
    if (!this.gun) return false;
    if (this.character.muzzle(out)) return true;
    const sight = this.aimDirection();
    out.set(this.x * CELL_SIZE, this.y + EYE * 0.86 - (this.crouch ?? 0) * CROUCH_EYE_DROP, this.z * CELL_SIZE)
      .addScaledVector(sight, 0.05 * BODY_SCALE)
      .add(new THREE.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading)).multiplyScalar(0.02 * BODY_SCALE));
    return true;
  }

  /** Waves to or threatens whoever is ahead on the street. A threat with a gun in hand sends everyone near running. */
  private gesture(world: ExploreWorld, kind: GestureKind): void {
    const armed = !!this.gun;
    if (armed && kind === 'wave') return;
    this.guardHold = this.guardWeight = 0;
    this.character.setCombatGuard?.(0);
    this.character.gesture?.(kind);
    if (this.outside) return;
    const dx = Math.cos(this.heading), dz = -Math.sin(this.heading);
    const who = kind === 'wave' ? world.crowd?.greet(this.x, this.z, dx, dz) : world.crowd?.threaten(this.x, this.z, dx, dz);
    if (armed) world.crowd?.startle(this.x, this.z, GUN_SCARE);
    this.facing = who ? { x: who.x, z: who.z, left: 1.2 } : null;
  }

  /** Updates the character's weapon reload animation progress (0 = idle, 0..1 = reloading). */
  setReloadProgress(progress: number): void {
    this.character.setReloadProgress(progress);
  }

  /** Holds the gun on the camera's line, and fires it when a shot is due and it has come up. */
  private shoot(world: ExploreWorld): void {
    const gun = this.gun;
    if (!gun || this.aim <= 0) return;
    const pitch = this.viewPitch();
    const sight = new THREE.Vector3(Math.cos(this.heading) * Math.cos(pitch), Math.sin(pitch), -Math.sin(this.heading) * Math.cos(pitch));
    this.character.aimGun(sight, this.aim);
    if (!this.shotDue || this.cooldown > 0 || this.aim < 0.85 || Math.abs(angleDelta(this.yaw, this.heading)) > 0.4) return;
    this.shotDue = false;
    const muzzle = new THREE.Vector3();
    this.muzzleWorld(muzzle);
    const fired = world.shoot?.(gun, muzzle, this.x, this.z);
    if (fired !== false) {
      this.character.triggerRecoil();
      this.recoilPitch = Math.min(0.12, this.recoilPitch + GUN_RECOIL[gun].cameraKick);
    }
    this.cooldown = fired === false ? 0.25 : GUN_SPECS[gun].interval;
  }

  /**
   * The roof under the feet, once up off the street: what a jetpack lands on.
   * Down on the street, low things nearby are stepped over as before.
   */
  private roofAt(world: ExploreWorld, street: number): number {
    if (this.y - street < STEP_UP * 2) return -Infinity;
    const roof = world.obstacles.heightNear(this.x, this.z, RADIUS * 0.5);
    return roof <= this.y + STEP_UP ? roof : -Infinity;
  }

  private land(): void {
    this.jet = false;
    this.thrust = 0;
    this.held = 0;
  }

  /** The jetpack's roar while it is lit; nothing on foot. */
  engineState(): EngineState | null {
    return this.jet ? { kind: 'jet', power: this.jetpack.power } : null;
  }

  /** Whether the jetpack is lit, for the HUD. */
  get flying(): boolean {
    return this.jet || this.parachuteState !== null;
  }

  /** The entrance of the building currently occupied, or null when outdoors. */
  get currentEntrance(): BuildingEntrance | null {
    return this.outside ? this.interior.entrance : null;
  }

  /** Whether the dealership walk-out-and-board cutscene is currently playing. */
  get isCutscene(): boolean {
    return !!this.boarding?.cutscene;
  }

  /**
   * Plays the dealership purchase cutscene: steps out of the shop doorway onto the sidewalk
   * and walks straight to the waiting car, opens the driver's door, and gets in.
   */
  exitAndBoardCar(world: ExploreWorld, target: Rideable, door: BuildingEntrance, carName: string): void {
    this.world = world;
    if (this.outside) {
      this.outside = null;
      this.exitFace = null;
      this.interior.leave();
    }
    const len = Math.hypot(door.fx, door.fz) || 1;
    const fx = door.fx / len, fz = door.fz / len;
    const exitYaw = Math.atan2(-fz, fx);
    let startX = door.x + fx * 0.03, startZ = door.z + fz * 0.03;
    let startY = this.footing(world, startX, startZ);
    if (this.blocked(world, startX, startZ, startY)) {
      startX = door.x + fx * 0.08;
      startZ = door.z + fz * 0.08;
      startY = this.footing(world, startX, startZ);
    }
    this.x = startX;
    this.z = startZ;
    this.y = this.ground = startY;
    this.v = this.vy = 0;
    this.airborne = false;
    this.crouching = false;
    this.jet = false;
    this.land();
    this.face(exitYaw);
    this.pitch = 0;
    this.cameraCut = true;
    this.transitions = (this.transitions ?? 0) + 1;
    this.pose();
    const side = vehicleDoorSide(target, this.x, this.z);
    this.beginDoorInteraction(target, side, 'front', true, 0);
    if (this.boarding) {
      this.boarding.cutscene = { doorX: door.x, doorZ: door.z, fx, fz, carName };
    }
  }

  /** Where to stand to open this door; for a vehicle without working doors, beside its cab. */
  private boardingStand(target: Rideable, side: DoorSide, row: DoorRow): { x: number; z: number } {
    if (hasVehicleDoors(target.mesh)) {
      const stand = { position: new THREE.Vector3(), yaw: 0 };
      sampleDoorSwingStand(vehicleDoorHandle(target.mesh, side, row), target.yaw, side,
        vehicleDoorOpenness(target.mesh, side, row), !!vehicleCabin(target.mesh)?.lift, stand);
      return { x: stand.position.x / CELL_SIZE, z: stand.position.z / CELL_SIZE };
    }
    const [{ x, z, halfLength, halfWidth }] = vehicleBoxes(target);
    const along = isMotorcycleModel(target.mesh.userData.vehicleModel) ? 0 : halfLength * .35;
    const across = side * (halfWidth + VEHICLE_CLEARANCE + .004);
    const c = Math.cos(target.yaw), s = Math.sin(target.yaw);
    return { x: x + along * c + across * s, z: z - along * s + across * c };
  }

  private beginDoorInteraction(target: Rideable, side: DoorSide, row: DoorRow, drive: boolean, heldMovement = 0): void {
    const world = this.world;
    const start = { x: this.x, z: this.z };
    let stand = this.boardingStand(target, side, row);
    let route: Array<{ x: number; z: number }> | null = null;
    if (world) {
      const clear = (x: number, z: number) => !this.blocked(world, x, z, this.footing(world, x, z));
      const near = vehicleBoxesNear(world.traffic.getCars(), target.x, target.z);
      route = planApproach(start, stand, near, clear);
      // Its near side is hemmed in: get in from the other one.
      if (!route && drive) {
        const other = -side as DoorSide, there = this.boardingStand(target, other, row);
        route = planApproach(start, there, near, clear);
        if (route) { side = other; stand = there; }
      }
      // Squeezed in on both sides: brush past the neighbours rather than refuse.
      route ??= planApproach(start, stand, vehicleBoxes(target), () => true);
    }
    this.boarding = { target, side, row, drive, open: drive || !vehicleDoorIsOpen(target.mesh, side, row),
      phase: 'approach', elapsed: 0, route: route ?? [stand], from: vehicleDoorOpenness(target.mesh, side, row), heldMovement };
    this.v = Math.min(this.v, WALK);
  }

  private cancelDoorInteraction(): void {
    const action = this.boarding;
    if (action && action.phase !== 'approach' && action.phase !== 'reach') {
      setVehicleDoor(action.target.mesh, action.side, action.open, null, action.row);
    }
    this.boarding = null;
  }

  private updateDoorInteraction(dt: number, world: ExploreWorld): void {
    const action = this.boarding!;
    const { target, side, row } = action;
    dt = Math.max(0, Math.min(dt, .05));
    const previous = new THREE.Vector3(this.x * CELL_SIZE, this.y, this.z * CELL_SIZE);
    const position = previous.clone();
    const lift = !!vehicleCabin(target.mesh)?.lift;
    const stand = { position: new THREE.Vector3(), yaw: 0 };
    let grip = 0;
    let desiredYaw = target.yaw + side * Math.PI / 2;
    action.elapsed += dt;
    if (action.phase === 'approach') {
      // Keep the walker's own pace, and ease off to arrive at the handle at rest.
      const legs = [{ x: this.x, z: this.z }, ...action.route];
      let left = 0;
      for (let i = 1; i < legs.length; i++) left += Math.hypot(legs[i].x - legs[i - 1].x, legs[i].z - legs[i - 1].z);
      this.v = approach(this.v, Math.min(WALK, Math.max(.05, Math.sqrt(ACCEL * left))), ACCEL * dt);
      let step = this.v * dt;
      while (action.route.length) {
        const next = action.route[0];
        const dx = next.x - position.x / CELL_SIZE, dz = next.z - position.z / CELL_SIZE, d = Math.hypot(dx, dz);
        // Walk facing the way; turn to the door over the last pace.
        if (d > 1e-4 && left > TURN_TO_DOOR) desiredYaw = Math.atan2(-dz, dx);
        const part = d > step ? step / d : 1;
        position.x += dx * part * CELL_SIZE;
        position.z += dz * part * CELL_SIZE;
        if (part < 1) break;
        step -= d;
        action.route.shift();
      }
      if (!action.route.length) {
        this.v = 0;
        action.phase = 'reach'; action.elapsed = 0;
        // Nothing to pull open: no working doors, or this one already stands wide.
        if (action.drive && (!hasVehicleDoors(target.mesh) || vehicleDoorOpenness(target.mesh, side, row) > .98)) {
          this.handoff = { kind: 'drive', x: this.x, z: this.z, yaw: this.yaw, target };
          this.boarding = null;
        }
      }
    } else if (action.phase === 'reach') {
      grip = THREE.MathUtils.smoothstep(action.elapsed, 0, .28);
      sampleDoorSwingStand(vehicleDoorHandle(target.mesh, side, row), target.yaw, side, vehicleDoorOpenness(target.mesh, side, row), lift, stand);
      desiredYaw = stand.yaw;
      if (action.elapsed >= .28) {
        action.phase = 'swing'; action.elapsed = 0;
        action.from = vehicleDoorOpenness(target.mesh, side, row);
        setVehicleDoor(target.mesh, side, action.open, null, row);
      }
    } else if (action.phase === 'swing') {
      grip = 1;
      const t = THREE.MathUtils.smoothstep(action.elapsed, 0, .78);
      const openness = THREE.MathUtils.lerp(action.from, action.open ? 1 : 0, t);
      poseVehicleDoor(target.mesh, side, openness, row);
      sampleDoorSwingStand(vehicleDoorHandle(target.mesh, side, row), target.yaw, side, openness, lift, stand);
      const delta = stand.position.clone().setY(position.y).sub(position);
      const step = Math.min(delta.length(), WALK * 1.6 * CELL_SIZE * dt);
      if (delta.length() > 1e-6) position.addScaledVector(delta.normalize(), step);
      desiredYaw = stand.yaw;
      if (action.elapsed >= .78) {
        action.phase = 'release'; action.elapsed = 0;
        setVehicleDoor(target.mesh, side, action.open, null, row);
      }
    } else {
      grip = 1 - THREE.MathUtils.smoothstep(action.elapsed, 0, .18);
      if (action.drive) desiredYaw = target.yaw + side * Math.PI / 2;
      if (action.elapsed >= .18) {
        if (action.drive) this.handoff = { kind: 'drive', x: this.x, z: this.z, yaw: this.yaw, target };
        this.boarding = null;
      }
    }
    const x = position.x / CELL_SIZE, z = position.z / CELL_SIZE;
    const ground = this.footing(world, x, z);
    if (this.blocked(world, x, z, ground)) {
      if (this.boarding?.phase === 'approach') { this.cancelDoorInteraction(); return; }
      // Hemmed in while the door swings: hold still and let it open.
      position.copy(previous);
    } else {
      this.x = x; this.z = z; this.ground = ground;
      this.y += (ground - this.y) * (1 - Math.exp(-dt * 25));
    }
    this.yaw += angleDelta(this.yaw, desiredYaw) * (1 - Math.exp(-dt * TURN_RATE));
    if (this.handoff) Object.assign(this.handoff, { x: this.x, z: this.z, yaw: this.yaw });
    const moved = Math.hypot(position.x - previous.x, position.z - previous.z);
    this.distance += moved / CELL_SIZE;
    this.stride += moved * 45 / CELL_SIZE;
    this.character.walk(dt, moved, null, Math.sin(this.stride) * Math.min(1, moved / Math.max(dt * WALK, 1e-6)) * .4);
    this.pose();
    if (grip > 0) action.hand = this.character.reachForDoor(vehicleDoorHandle(target.mesh, side, row), grip, action.hand);
    this.footsteps(world, dt, dt > 0 ? moved / (dt * CELL_SIZE) : 0, false, null);
  }

  private leaveHome(world: ExploreWorld): void {
    const outside = this.outside!;
    const ef = this.exitFace;
    this.outside = null;
    this.exitFace = null;
    this.interior.leave();
    // Step cleanly onto the sidewalk facing out toward the street rather than back into the door.
    const hasNormal = !!ef && Math.hypot(ef.fx, ef.fz) > 1e-4;
    const exitYaw = hasNormal ? Math.atan2(-ef!.fz, ef!.fx) : outside.yaw + Math.PI;
    this.x = outside.x;
    this.z = outside.z;
    this.y = this.ground = world.groundY(this.x, this.z);
    if (hasNormal) {
      const stepX = outside.x + ef!.fx * 0.06, stepZ = outside.z + ef!.fz * 0.06;
      const stepY = world.groundY(stepX, stepZ);
      if (!this.blocked(world, stepX, stepZ, stepY)) {
        this.x = stepX;
        this.z = stepZ;
        this.y = this.ground = stepY;
      }
    }
    this.face(exitYaw);
    if (this.blocked(world, this.x, this.z, this.y)) this.place(world, this.x, this.z, false);
    this.v = this.vy = 0;
    this.airborne = false;
    this.land();
    this.pitch = -0.08;
    this.door = null;
    this.cameraCut = true;
    this.transitions = (this.transitions ?? 0) + 1;
    this.setView(this.view);
    this.pose();
  }

  /** Walk right up to a car's or train's bodywork and along it, never through it; one that drives into the walker shoves them aside. */
  private avoidTraffic(world: ExploreWorld, x0: number, z0: number, dt: number): void {
    const cars = world.traffic.getCars().filter(car => {
      const carY = car.mesh.position.y;
      const roofY = carY + bodyHeight(car.mesh);
      return this.y < roofY - 0.01 && this.y + EXPLORE_HUMAN_HEIGHT > carY + 0.01;
    });
    const boxes = vehicleBoxesNear(cars, this.x, this.z);
    const trainHulls = world.trains?.getCarHulls?.();
    if (trainHulls) {
      for (const h of trainHulls) {
        if (this.y + EXPLORE_HUMAN_HEIGHT <= h.y || this.y >= h.y + h.height) continue;
        if (Math.abs(h.x - this.x) > 1.5 || Math.abs(h.z - this.z) > 1.5) continue;
        boxes.push({ x: h.x, z: h.z, yaw: h.yaw, halfLength: h.halfLength, halfWidth: h.halfWidth });
      }
    }
    const inside = overlap(boxes, this.x, this.z);
    if (!inside) return;
    const out = pushOut(boxes, this.x, this.z);
    if (overlap(boxes, out.x, out.z) < 1e-6 && !this.blocked(world, out.x, out.z, this.y)) {
      this.x = out.x;
      this.z = out.z;
    } else if (overlap(boxes, x0, z0) < inside) {
      // No room between two cars: stop at the gap.
      this.x = x0;
      this.z = z0;
    }
    if (dt > 0) this.v = Math.min(this.v, Math.hypot(this.x - x0, this.z - z0) / dt);
  }

  /** Gently part from nearby crowd pedestrians so you feel contact without ever getting trapped. */
  private avoidCrowd(world: ExploreWorld): void {
    const beside = world.horses?.clearOf(this.x, this.z, RADIUS);
    if (beside && !this.blocked(world, beside.x, beside.z, this.y)) {
      this.x = beside.x;
      this.z = beside.z;
    }
    const push = world.separateCrowd?.(this.x, this.z, RADIUS);
    if (!push || (!push.dx && !push.dz)) return;
    if (!this.blocked(world, this.x + push.dx, this.z + push.dz, this.y)) {
      this.x += push.dx;
      this.z += push.dz;
    }
  }

  /** Height a walker standing at (x, z) has underfoot: the street, or a step or deck within reach of it. */
  private footing(world: ExploreWorld, x: number, z: number): number {
    return Math.max(world.groundY(x, z), world.obstacles.walkableTopAt(x, z, this.y + STEP_UP));
  }

  private pose(): void {
    this.object.position.set(this.x * CELL_SIZE, this.y, this.z * CELL_SIZE);
    this.object.rotation.y = this.yaw;
    // The shadow stays on the ground through a jump.
    this.object.children[0].position.y = this.ground - this.y + 0.006;
  }

  gauge(): [string, string] {
    if ((this.jet || this.parachuteState) && this.world) return [String(Math.round(Math.max(0, this.y - this.world.groundY(this.x, this.z)) * METRES_PER_CELL)), 'm altitude'];
    const m = this.distance * METRES_PER_CELL;
    return m < 1000 ? [String(Math.round(m)), 'm walked'] : [(m / 1000).toFixed(2), 'km walked'];
  }

  /** Asymmetric damped reach with deadband so indoor zoom/framing never ping-pongs or jitters. */
  private dampIndoorReach(target: number, dt: number, snap: boolean): number {
    const prev = this.indoorReach ?? target;
    if (snap || dt <= 0) {
      this.indoorReach = target;
      return target;
    }
    const diff = target - prev;
    if (Math.abs(diff) <= INDOOR_REACH_DEADBAND) return prev;
    const rate = diff < 0 ? INDOOR_REACH_IN : INDOOR_REACH_OUT;
    const next = prev + diff * (1 - Math.exp(-Math.min(dt, 0.1) * rate));
    this.indoorReach = next;
    return next;
  }

  shot(view: number, out: CameraShot): void {
    this.placeCamera(view, out);
    const s = this.sightWeight;
    const eye = new THREE.Vector3();
    if (s <= 0 || this.outside || this.boarding || !this.character.sightEye(eye)) {
      this.character.setSighted?.(false);
      return;
    }
    // From wherever the view was, to the eye behind the sights, looking the way the gun points.
    const pitch = this.viewPitch() + this.recoilPitch;
    const way = new THREE.Vector3(Math.cos(this.heading) * Math.cos(pitch), Math.sin(pitch), -Math.sin(this.heading) * Math.cos(pitch));
    const from = out.look.clone().sub(out.position).normalize();
    const eyes = !this.figure.visible;
    out.position.lerp(eye, s);
    out.look.copy(out.position).addScaledVector(from.lerp(way, s).normalize(), 2);
    out.rigid ||= s >= 1;
    out.follow = 10 / Math.max(1e-3, 1 - s);
    // A scope fills the view with its own picture, so nothing of the gun is seen past it.
    this.figure.visible = !(this.optic === 'scope' && s > 0.85);
    this.character.setSighted?.(eyes || s > 0.35);
  }

  /** The camera of the view chosen, before the sights. */
  private placeCamera(view: number, out: CameraShot): void {
    if (this.boarding?.cutscene) {
      const { doorX, doorZ, fx, fz } = this.boarding.cutscene;
      const target = this.boarding.target;
      this.figure.visible = true;
      const midX = (doorX + target.x) * 0.5;
      const midZ = (doorZ + target.z) * 0.5;
      const sideX = fz, sideZ = -fx;
      const camCellX = midX + fx * 0.62 + sideX * 0.52;
      const camCellZ = midZ + fz * 0.62 + sideZ * 0.52;
      const ground = this.world ? this.world.groundY(camCellX, camCellZ) : this.y;
      out.position.set(
        camCellX * CELL_SIZE,
        Math.max(ground, this.y) + PIVOT * 1.45,
        camCellZ * CELL_SIZE,
      );
      out.look.set(
        (this.x * 0.65 + target.x * 0.35) * CELL_SIZE,
        this.y + PIVOT * 0.72,
        (this.z * 0.65 + target.z * 0.35) * CELL_SIZE,
      );
      out.rigid = this.cameraCut;
      out.follow = 6;
      this.cameraCut = false;
      return;
    }
    if (this.bayDrive && this.outside) {
      const truck = this.bayDrive.truck;
      const pose = this.interior.truckPose(truck);
      const cx = pose.x * CELL_SIZE, cz = pose.z * CELL_SIZE;
      const fx = Math.cos(pose.yaw), fz = -Math.sin(pose.yaw);
      const floor = this.interior.floor;
      this.figure.visible = false;
      if (view === 1) {
        // From the driver's seat, looking out through the windscreen.
        out.position.set(cx + fx * truck.halfLength * 0.55 * CELL_SIZE, floor + 0.17, cz + fz * truck.halfLength * 0.55 * CELL_SIZE);
        out.look.set(cx + fx * 3, floor + 0.14, cz + fz * 3);
        out.rigid = true;
      } else {
        const back = (truck.halfLength + (view === 2 ? 0.25 : 0.55)) * CELL_SIZE;
        const high = floor + (view === 2 ? 0.75 : 0.36);
        out.position.set(cx - fx * back, high, cz - fz * back);
        out.look.set(cx + fx * 0.25 * CELL_SIZE, floor + 0.14, cz + fz * 0.25 * CELL_SIZE);
        out.rigid = false;
        out.follow = 8;
      }
      const playerPos = new THREE.Vector3(cx, floor + 0.1, cz);
      this.interior.updateCutaway?.(out.position, playerPos, view === 1 ? 'eyes' : view === 2 ? "overhead" : "follow", this.cameraCut ? 1 : 0);
      this.cameraCut = false;
      return;
    }
    const cx = this.x * CELL_SIZE, cz = this.z * CELL_SIZE;
    const fx = Math.cos(this.heading), fz = -Math.sin(this.heading);
    this.zoom = out.zoom ?? 1;
    const dt = this.indoorDt ?? 1 / 60;
    const bob = this.airborne ? 0 : Math.abs(Math.sin(this.stride)) * 0.004 * BODY_SCALE * Math.min(1, this.v / RUN);

    // Indoors: rock-steady, cutaway-aware camera with zero wall-clamp oscillation or third/first-person strobing.
    if (this.outside) {
      const crouchDrop = (this.crouch ?? 0) * CROUCH_EYE_DROP;
      const playerPos = new THREE.Vector3(cx, this.y + INDOOR_PIVOT - crouchDrop, cz);
      const snap = !!this.cameraCut;
      if (view === 1) {
        const pitch = THREE.MathUtils.clamp(this.pitch, PITCH_DOWN, PITCH_UP[1]);
        const cp = Math.cos(pitch), sp = Math.sin(pitch);
        const eye = this.y + EYE - crouchDrop + bob * 0.4;
        this.figure.visible = false;
        out.position.set(cx + fx * 0.02 * BODY_SCALE, eye, cz + fz * 0.02 * BODY_SCALE);
        out.look.set(cx + fx * cp * 2, eye + sp * 2, cz + fz * cp * 2);
        out.rigid = true;
        this.interior.updateCutaway?.(out.position, playerPos, 'eyes', snap ? 0 : dt);
        this.cameraCut = false;
        return;
      }
      this.figure.visible = true;
      const overhead = view === 2;
      const pitch = overhead
        ? OVERHEAD_PITCH
        : THREE.MathUtils.clamp(this.pitch, INDOOR_PITCH_MIN, INDOOR_PITCH_MAX);
      const cp = Math.cos(pitch), sp = Math.sin(pitch);
      const zoomClamped = THREE.MathUtils.clamp(this.zoom, 0.65, overhead ? 2.4 : 2.2);
      const boom = (overhead ? OVERHEAD_BOOM : INDOOR_BOOM) * zoomClamped;
      const wanted = boom * cp;
      const reach = this.dampIndoorReach(wanted, dt, snap);
      const pivot = this.y + INDOOR_PIVOT - crouchDrop;
      const wantedY = Math.max(this.y + CAMERA_FLOOR, pivot - sp * boom * (reach / Math.max(wanted, 1e-4)));
      // Keep the walking camera beneath the solid ceiling, even at maximum zoom/tilt.
      const y = overhead ? wantedY : Math.min(wantedY, this.interior.ceiling - CAMERA_CLEARANCE * CELL_SIZE);
      out.position.set(cx - fx * reach, y, cz - fz * reach);
      const lead = overhead ? 0.05 * BODY_SCALE : 0.14 * BODY_SCALE;
      const lookY = overhead ? this.y + INDOOR_PIVOT * 0.7 - crouchDrop : this.y + INDOOR_PIVOT * 0.9 - crouchDrop;
      out.look.set(cx + fx * lead, lookY, cz + fz * lead);
      out.rigid = snap;
      out.follow = overhead ? 12 : 14;
      this.interior.updateCutaway?.(out.position, playerPos, overhead ? 'overhead' : 'follow', snap ? 0 : dt);
      this.cameraCut = false;
      return;
    }

    // Outdoors: Overhead view (V cycles Behind -> Eyes -> Overhead)
    if (view === 2) {
      this.figure.visible = true;
      const pitch = OVERHEAD_PITCH;
      const cp = Math.cos(pitch), sp = Math.sin(pitch);
      const boom = BOOM * 1.9 * THREE.MathUtils.clamp(this.zoom, 0.6, 3);
      const reach = boom * cp;
      const y = this.y + PIVOT - sp * boom;
      out.position.set(cx - fx * reach, y, cz - fz * reach);
      out.look.set(cx + fx * 0.08 * BODY_SCALE, this.y + PIVOT * 0.6, cz + fz * 0.08 * BODY_SCALE);
      out.rigid = this.cameraCut;
      out.follow = 10;
      this.cameraCut = false;
      return;
    }

    const behind = view !== 1;
    const basePitch = behind ? Math.max(PITCH_DOWN, this.zoomedPitch() - this.lift) : this.pitch;
    const pitch = THREE.MathUtils.clamp(basePitch + (this.recoilPitch ?? 0), PITCH_DOWN, PITCH_UP[view] + 0.12);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    // Circle a point over the head, so that level the view runs down the street
    // with the horizon and sky in it and the whole figure below. Looking up,
    // the camera comes in along the ground instead of sinking into it.
    const crouchDrop = (this.crouch ?? 0) * CROUCH_EYE_DROP;
    const pivot = this.y + (this.parachuteState ? PIVOT * 1.9 : PIVOT - crouchDrop);
    const boom = this.boom(sp) * (this.parachuteState ? 1.85 : 1);
    const wanted = boom * cp;
    let reach = wanted;
    if (view !== 1) reach = this.clearReach(fx, fz, wanted / CELL_SIZE, pivot, -sp * boom) * CELL_SIZE;
    let y = pivot - sp * boom * reach / wanted;
    // Far back on a slope, the ground there can be higher than here.
    if (this.world) y = Math.max(y, this.world.groundY(this.x - fx * reach / CELL_SIZE, this.z - fz * reach / CELL_SIZE) + CAMERA_FLOOR);
    // With a wall right behind, the over-the-shoulder camera would sit inside
    // the head: look through the eyes until there is room again.
    const eyes = view === 1 || reach < MIN_REACH * CELL_SIZE;
    this.figure.visible = !eyes;
    if (eyes) {
      const eye = this.y + EYE - crouchDrop + bob;
      out.position.set(cx + fx * 0.02 * BODY_SCALE, eye, cz + fz * 0.02 * BODY_SCALE);
      out.look.set(cx + fx * cp * 2, eye + sp * 2, cz + fz * cp * 2);
      out.rigid = true;
      return;
    }
    out.position.set(cx - fx * reach, y, cz - fz * reach);
    out.look.set(out.position.x + fx * cp * 3, out.position.y + sp * 3, out.position.z + fz * cp * 3);
    out.rigid = this.cameraCut;
    this.cameraCut = false;
  }

  /** The pitch of the camera behind as the player set it: it tips down as it zooms out. */
  private zoomedPitch(): number {
    if (this.sighting) return this.pitch;
    return Math.max(PITCH_DOWN, this.pitch - ZOOM_TILT * Math.max(0, 1 - 1 / this.zoom));
  }

  /** Length of the camera's boom at a pitch whose sine is `sp`, in world units. */
  private boom(sp: number): number {
    const length = BOOM * this.zoom;
    return sp > 0 ? Math.min(length, (PIVOT - CAMERA_FLOOR) / sp) : length;
  }

  /**
   * How far the camera behind has to tip down, in radians, to see the walker
   * over what stands between them: the least that clears the whole boom, or
   * failing that the tip that leaves the longest boom. Nothing while the
   * player looks up, which is theirs to do with a wall behind.
   */
  private sightLift(): number {
    const base = this.zoomedPitch();
    if (this.view === 1 || this.outside || base > 0) return 0;
    const fx = Math.cos(this.heading), fz = -Math.sin(this.heading);
    const pivot = this.y + PIVOT;
    let best = 0, longest = 0;
    // Counted, so a pitch or zoom that is not a number gives no lift rather than a frozen frame.
    const tips = Math.ceil((base - PITCH_DOWN) / LIFT_STEP);
    for (let tip = 0; tip <= tips; tip++) {
      const pitch = Math.max(PITCH_DOWN, base - tip * LIFT_STEP);
      const cp = Math.cos(pitch), sp = Math.sin(pitch);
      const boom = this.boom(sp);
      const wanted = boom * cp / CELL_SIZE;
      const clear = this.clearReach(fx, fz, wanted, pivot, -sp * boom);
      if (clear >= wanted) return base - pitch;
      const left = boom * clear / wanted;
      if (left > longest) {
        longest = left;
        best = base - pitch;
      }
    }
    return best;
  }

  /**
   * How far behind the walker the camera can sit, in cells, before something
   * stands between them: its line runs from `pivot` to `rise` above that,
   * `wanted` away. Outdoors never so near that the view has to jump to the
   * eyes: walls are see-through from inside, and the walker should stay in sight.
   */
  private clearReach(fx: number, fz: number, wanted: number, pivot: number, rise: number): number {
    const steps = Math.max(12, Math.ceil(wanted / 0.04));
    let clear = 0;
    for (let i = 1; i <= steps; i++) {
      const d = (wanted * i) / steps;
      const x = this.x - fx * d, z = this.z - fz * d;
      const y = pivot + (rise * i) / steps;
      if (this.outside ? !this.interior.inView(x, z, CAMERA_CLEARANCE) : this.world?.obstacles.hits(x, z, CAMERA_CLEARANCE, y, y)) break;
      clear = d;
    }
    return this.outside ? clear : Math.max(clear, Math.min(wanted, MIN_REACH));
  }

  dispose(): void {
    this.cancelDoorInteraction();
    if (this.outside) {
      this.x = this.outside.x;
      this.z = this.outside.z;
    }
    this.interior.dispose();
    this.jetpack.group.removeFromParent();
    this.jetpack.dispose();
    this.parachuteCanopy?.group.removeFromParent();
    this.parachuteCanopy?.dispose();
    if (this.ownsCharacter) this.character.dispose();
    this.object.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      child.geometry.dispose();
      (child.material as THREE.Material).dispose();
    });
  }
}


/**
 * A backpack with two nozzles, worn on the back once lit. Built on the
 * traveller rather than the figure, so it stays behind when the figure gets into a car.
 */
function createJetpack() {
  const group = new THREE.Group();
  group.visible = false;
  const s = BODY_SCALE;
  const metal = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.35, metalness: 0.8 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.6, metalness: 0.4 });
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xffa23a, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending });
  const coreMat = new THREE.MeshBasicMaterial({ color: 0xfff1b0, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending });
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x * s, y * s, z * s);
    group.add(mesh);
    return mesh;
  };
  // The figure faces +x: the pack sits behind it, on -x.
  add(new THREE.BoxGeometry(0.014 * s, 0.05 * s, 0.03 * s), dark, -0.026, 0.135, 0);
  const flames: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    add(new THREE.CylinderGeometry(0.011 * s, 0.011 * s, 0.06 * s, 10), metal, -0.042, 0.135, side * 0.016);
    add(new THREE.SphereGeometry(0.011 * s, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), metal, -0.042, 0.165, side * 0.016);
    add(new THREE.CylinderGeometry(0.008 * s, 0.012 * s, 0.012 * s, 10), dark, -0.042, 0.099, side * 0.016);
    // Cones hang point-down from the nozzles; scaled in y to flicker.
    const flame = add(new THREE.ConeGeometry(0.009 * s, 0.05 * s, 10).translate(0, -0.025 * s, 0).rotateX(Math.PI), flameMat, -0.042, 0.093, side * 0.016);
    const core = new THREE.Mesh(new THREE.ConeGeometry(0.005 * s, 0.03 * s, 8).translate(0, -0.015 * s, 0).rotateX(Math.PI), coreMat);
    flame.add(core);
    flames.push(flame);
  }
  let time = 0;
  let power = 0;
  return {
    group,
    /** How hard it is firing, eased like the flames: 0-1. */
    get power() { return power; },
    update(dt: number, worn: boolean, firing: number): void {
      group.visible = worn;
      time += dt;
      power = dt ? approach(power, worn ? firing : 0, dt * 6) : 0;
      flames.forEach((flame, i) => {
        flame.visible = power > 0.02;
        const flicker = 0.85 + 0.15 * Math.sin(time * 47 + i * 2.1) + 0.1 * Math.sin(time * 83 + i);
        flame.scale.set(0.7 + 0.3 * power, power * flicker * 1.6, 0.7 + 0.3 * power);
      });
    },
    dispose(): void {
      group.traverse(child => {
        if (child instanceof THREE.Mesh) child.geometry.dispose();
      });
      for (const material of [metal, dark, flameMat, coreMat]) material.dispose();
    },
  };
}
