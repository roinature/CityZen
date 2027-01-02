import { alignModelToRoad, canAlignToRoad, roadFitObstacle } from './RoadAlignment.js';
import * as THREE from 'three';
import { createNuclearPlant, hasNuclearPlant } from './NuclearPlant.js';
import { createPumpingStation, hasPumpingStation, type PumpCollisionPart } from './PumpingStation.js';
import { createReichstag, hasReichstag } from './Reichstag.js';
import { createGasStation, hasGasStation } from './GasStation.js';
import { createAirport, hasAirport, type AirportCollisionPart } from './Airport.js';
import { createStadium, STADIUM_FLOOR_Y, type StadiumCollisionPart } from './Stadium.js';
import { festivalArenaParts, festivalGround } from './FestivalArena.js';
import { ghatSteps, riverGhatParts } from './RiverGhat.js';
import { createSculpturePark } from './SculpturePark.js';
import { FREIGHT_CONTAINER_20 } from './FreightContainers.js';
import { buildMaritimeModel } from './MaritimeModels.js';
import { createPubgHelipad, hasPubgHelipad } from './explore/PubgHelicopter.js';
import {
  BUILDING_DEFS, BuildingType, CELL_SIZE, DEFAULT_CULTURE_ID, UNITS_PER_METRE, getEffectiveSize, getWaterfrontFacing, hasMarinaSuperyachtAccess, isAirport, isWaterfront,
  type CultureEraRules, type Grid, type PlacedBuilding, type RoadOrientation, type WaterfrontFacing,
} from '@cityzen/shared';
import { createWindTurbine, hasWindTurbines } from './WindTurbines.js';
import { getActiveCulture, resolveTownCulture } from '../cart/cultureRegistry.js';
import { createDLCBuildingModel, getActiveDLCBuildingModel } from './DLCBuildingModels.js';
import { hasParkingStructure } from './ParkingLayout.js';
import type { CityStyle } from './CityStyle.js';
import type { RoadMap } from './RoadSurface.js';
import { STEP_HEIGHT, type BuildingEntrance, type Obstacle } from './explore/ObstacleMap.js';
import { FLOOR_PLANS } from './floorplans/index.js';
import {
  addGarageBayToGroup,
  drivewayDepths,
  drivewayFacingToYaw,
  findDepotDriveway,
  isFleetBuilding,
  type DrivewayFacing,
} from './DepotDriveway.js';

/** `level` is the building's purchased upgrade tier (0 = base). */
type Build = (kit: Kit, w: number, d: number, level?: number) => void;

/** Small helper for putting together a model out of plain shapes. */
class Kit {
  readonly group = new THREE.Group();
  readonly style: CityStyle;
  readonly accent: number;

  constructor(style: CityStyle, accent: number) {
    this.style = style;
    this.accent = accent;
  }

  add(geometry: THREE.BufferGeometry, color: number, x: number, y: number, z: number): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true }));
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }

  box(w: number, h: number, d: number, color: number, x = 0, y = 0, z = 0): THREE.Mesh {
    return this.add(new THREE.BoxGeometry(w, h, d), color, x, y + h / 2, z);
  }

  cylinder(top: number, bottom: number, h: number, color: number, x = 0, y = 0, z = 0): THREE.Mesh {
    return this.add(new THREE.CylinderGeometry(top, bottom, h, 20), color, x, y + h / 2, z);
  }

  /** A horizontal pipe of length `len` centred on (x, y, z), running along the x or z axis. */
  pipe(len: number, r: number, color: number, x: number, y: number, z: number, axis: 'x' | 'z'): THREE.Mesh {
    const geo = new THREE.CylinderGeometry(r, r, len, 12);
    if (axis === 'x') geo.rotateZ(Math.PI / 2);
    else geo.rotateX(Math.PI / 2);
    return this.add(geo, color, x, y, z);
  }

  tree(x: number, z: number, scale = 1): void {
    this.cylinder(0.025, 0.035, 0.2 * scale, 0x6b4f35, x, 0.03, z);
    this.add(new THREE.IcosahedronGeometry(0.2 * scale, 1), this.style.leaves[0], x, 0.36 * scale, z);
  }
}

const WHITE = 0xe9eaea;
const METAL = 0x8d949b;
const GLASS = 0x39566b;
const BRICK = 0x9a5c45;
const PINE_BOARD = 0x94693f;

/** The blocks of a building that has a floor plan, with windows and the public door. */
function planWings(kit: Kit, type: BuildingType, wall: number): void {
  const plan = FLOOR_PLANS[type]!;
  const base = 0.5 + BUILDING_DEFS[type].height * 0.2;
  const door = plan.streetDoor;
  for (const wing of plan.wings) {
    const w = wing.x1 - wing.x0, d = wing.z1 - wing.z0, h = base * wing.height;
    const x = (wing.x0 + wing.x1) / 2, z = (wing.z0 + wing.z1) / 2;
    kit.box(w, h, d, wing.wall ?? wall, x, 0.03, z);
    kit.box(w + 0.02, 0.05, d + 0.02, kit.accent, x, 0.03 + h, z);
    const columns = Math.max(1, Math.floor(w / 0.2));
    for (let i = 0; i < columns; i++) {
      const wx = wing.x0 + (i + 0.5) * w / columns;
      if (Math.abs(wx - door.x) < door.width / 2 + 0.06 && Math.abs(wing.z1 - door.z) < 1e-6) continue;
      kit.box(0.09, 0.14, 0.008, GLASS, wx, 0.17, wing.z1 + 0.002);
      kit.box(0.09, 0.14, 0.008, GLASS, wx, 0.17, wing.z0 - 0.002);
    }
  }
  kit.box(door.width, 0.27, 0.012, 0x24343c, door.x, 0.03, door.z + 0.004).name = 'service-entry';
  kit.box(door.width + 0.08, 0.025, 0.09, kit.accent, door.x, 0.31, door.z + 0.04);
}

const plant: Build = (kit, w, d) => {
  kit.box(w * 0.5, 0.75, d * 0.42, kit.style.industry[0], -w * 0.18, 0.04, d * 0.2);
  kit.box(w * 0.52, 0.06, d * 0.44, kit.style.flatRoof, -w * 0.18, 0.79, d * 0.2);
  for (const x of [-0.28, -0.1, 0.08]) {
    kit.cylinder(0.11, 0.15, 2.4, 0xc7bdb2, x * w, 0.04, -d * 0.2);
    kit.cylinder(0.12, 0.12, 0.2, 0xb0483c, x * w, 2.1, -d * 0.2);
  }
  kit.cylinder(0.3, 0.3, 0.5, METAL, w * 0.3, 0.04, d * 0.22);
  kit.box(w * 0.2, 0.3, d * 0.2, 0x2c2c2e, w * 0.3, 0.04, -d * 0.2);
};

const makeBasins = (waterColor: number): Build => (kit, w, d) => {
  const r = Math.min(w, d) * 0.19;
  for (const x of [-0.24, 0.24]) {
    for (const z of [-0.24, 0.24]) {
      if (x > 0 && z > 0) continue;
      kit.cylinder(r, r, 0.16, kit.style.concrete, x * w, 0.03, z * d);
      kit.cylinder(r * 0.86, r * 0.86, 0.02, waterColor, x * w, 0.18, z * d);
      kit.box(r * 1.7, 0.03, 0.05, METAL, x * w, 0.2, z * d);
    }
  }
  kit.box(w * 0.34, 0.5, d * 0.34, kit.style.apartments[0], w * 0.24, 0.03, d * 0.24);
  kit.box(w * 0.36, 0.06, d * 0.36, kit.accent, w * 0.24, 0.53, d * 0.24);
};

const gardens: Build = (kit, w, d) => {
  kit.box(w * 0.86, 0.02, d * 0.1, kit.style.walk, 0, 0.04, 0);
  kit.box(w * 0.1, 0.02, d * 0.86, kit.style.walk, 0, 0.04, 0);
  for (const x of [-0.36, 0.36]) for (const z of [-0.36, 0.36]) kit.tree(x * w, z * d);
};

/** Services with a shape of their own. The rest are ordinary buildings with a coloured roof. */
const MODELS: Partial<Record<BuildingType, Build>> = {
  [BuildingType.ENERGY_SUBSTATION]: (kit, w, d) => {
    // Fenced gravel yard, twin step-down transformers, ceramic HV bushings & gantry frame
    kit.box(w * 0.88, 0.03, d * 0.88, 0x7b8085, 0, 0.03, 0);
    for (const sx of [-0.2, 0.18]) {
      kit.box(0.24, 0.34, 0.28, 0x455a64, sx * w, 0.05, -0.08 * d);
      kit.box(0.28, 0.24, 0.04, 0x607d8b, sx * w, 0.09, -0.24 * d);
      for (const bz of [-0.16, -0.02]) {
        kit.cylinder(0.022, 0.028, 0.22, 0xcfd8dc, sx * w, 0.39, bz * d);
        kit.cylinder(0.03, 0.03, 0.025, 0xffb300, sx * w, 0.59, bz * d);
      }
    }
    // Overhead busbar portal gantry
    for (const gx of [-0.34, 0.34]) kit.cylinder(0.02, 0.026, 0.92, METAL, gx * w, 0.04, -0.08 * d);
    kit.box(w * 0.76, 0.035, 0.04, METAL, 0, 0.94, -0.08 * d);
    // Control switchgear kiosk
    kit.box(w * 0.54, 0.28, d * 0.24, WHITE, 0, 0.05, 0.26 * d);
    kit.box(w * 0.58, 0.04, d * 0.27, kit.accent, 0, 0.33, 0.26 * d);
  },
  [BuildingType.ENERGY_WIND_TURBINE]: (kit, w, d, level) => {
    if (!hasWindTurbines()) return;
    kit.box(w, 0.03, d, kit.style.lawn);
    const turbine = createWindTurbine(level);
    turbine.position.y = 0.03;
    kit.group.add(turbine);
  },
  [BuildingType.ENERGY_SOLAR_FARM]: (kit, w, d, level) => {
    for (let row = 0; row < 4; row++) {
      for (let i = 0; i < 4; i++) {
        // Tier 3 clears the front-right corner for the battery bank.
        if ((level ?? 0) >= 3 && row === 3 && i >= 2) continue;
        const panel = kit.add(new THREE.BoxGeometry(w * 0.2, 0.02, d * 0.17), 0x22426e, (i - 1.5) * w * 0.22, 0.14, (row - 1.5) * d * 0.23);
        panel.rotation.x = 0.5;
        kit.box(0.03, 0.12, 0.03, METAL, (i - 1.5) * w * 0.22, 0.02, (row - 1.5) * d * 0.23);
      }
    }
  },
  [BuildingType.ENERGY_STEAM_DYNAMO]: (kit, w, d) => {
    // Board engine shed with a pitched shingle roof and wide doors
    kit.box(w * 0.5, 0.3, d * 0.5, PINE_BOARD, -w * 0.18, 0.03, -d * 0.1);
    for (const side of [-1, 1]) {
      const slope = kit.add(new THREE.BoxGeometry(w * 0.33, 0.025, d * 0.58), 0x5b4636, -w * 0.18 + side * w * 0.135, 0.437, -d * 0.1);
      slope.rotation.z = -side * 0.68;
    }
    const gable = new THREE.Shape([new THREE.Vector2(-w * 0.25, 0), new THREE.Vector2(w * 0.25, 0), new THREE.Vector2(0, 0.2)]);
    kit.add(new THREE.ExtrudeGeometry(gable, { depth: d * 0.5, bevelEnabled: false }), PINE_BOARD, -w * 0.18, 0.33, -d * 0.35);
    kit.box(w * 0.2, 0.22, 0.014, 0x3f2e20, -w * 0.18, 0.03, d * 0.153);
    for (const x of [-0.37, 0.01]) kit.box(w * 0.07, 0.1, 0.012, GLASS, x * w, 0.16, d * 0.153);
    // Riveted boiler on a brick setting, with its firebox and smokestack
    kit.box(w * 0.2, 0.08, d * 0.46, BRICK, w * 0.27, 0.03, -d * 0.13);
    kit.pipe(d * 0.44, 0.1, 0x3a3d40, w * 0.27, 0.19, -d * 0.13, 'z');
    for (const z of [-0.28, -0.13, 0.02]) kit.pipe(0.014, 0.104, 0xb08a3c, w * 0.27, 0.19, z * d, 'z');
    kit.box(0.08, 0.07, 0.014, 0xd8742a, w * 0.27, 0.13, d * 0.096);
    kit.cylinder(0.035, 0.04, 0.55, 0x2d3034, w * 0.27, 0.27, -d * 0.28);
    kit.cylinder(0.06, 0.035, 0.07, 0x2d3034, w * 0.27, 0.82, -d * 0.28);
    kit.pipe(w * 0.14, 0.014, 0xb08a3c, w * 0.12, 0.25, -d * 0.05, 'x');
    // Cordwood for the fire, and the pole that carries the first wire
    for (const [x, y] of [[0.2, 0.055], [0.26, 0.055], [0.32, 0.055], [0.23, 0.1], [0.29, 0.1]]) kit.pipe(d * 0.14, 0.026, 0x8a6238, x * w, y, d * 0.33, 'z');
    kit.cylinder(0.012, 0.016, 0.75, 0x6b4a30, -w * 0.4, 0.03, d * 0.36);
    kit.box(0.2, 0.018, 0.018, 0x6b4a30, -w * 0.4, 0.7, d * 0.36);
    for (const x of [-0.08, 0.08]) kit.cylinder(0.008, 0.01, 0.03, 0xd9d4c7, -w * 0.4 + x, 0.718, d * 0.36);
  },
  [BuildingType.ENERGY_DIESEL_GENERATOR]: (kit, w, d) => {
    // Brick engine hall under a curved iron roof
    kit.box(w * 0.56, 0.32, d * 0.46, BRICK, -w * 0.14, 0.03, -d * 0.1);
    const roof = kit.pipe(w * 0.6, d * 0.25, 0x6f7a80, -w * 0.14, 0.35, -d * 0.1, 'x');
    roof.scale.y = 0.5;
    for (const x of [-0.34, 0.06]) kit.box(w * 0.1, 0.15, 0.012, GLASS, x * w, 0.13, d * 0.133);
    kit.box(w * 0.16, 0.23, 0.014, 0x3d5a45, -w * 0.14, 0.03, d * 0.134);
    // Exhaust stack with its silencer
    kit.cylinder(0.045, 0.045, 0.2, DARK_METAL, -w * 0.32, 0.44, -d * 0.16);
    kit.cylinder(0.022, 0.022, 0.42, METAL, -w * 0.32, 0.6, -d * 0.16);
    // Fuel tank on cradles
    for (const z of [-0.24, 0.02]) kit.box(w * 0.16, 0.1, 0.04, kit.style.concrete, w * 0.33, 0.03, z * d);
    kit.add(new THREE.CapsuleGeometry(0.095, d * 0.3, 6, 14).rotateX(Math.PI / 2), 0xa8432f, w * 0.33, 0.2, -d * 0.11);
    kit.pipe(w * 0.1, 0.012, METAL, w * 0.19, 0.12, -d * 0.02, 'x');
    // Transformer that feeds the lines
    kit.box(0.17, 0.17, 0.13, 0x5f7169, w * 0.3, 0.03, d * 0.32);
    for (const x of [-0.05, 0, 0.05]) kit.cylinder(0.01, 0.014, 0.08, 0xd9d4c7, w * 0.3 + x, 0.2, d * 0.32);
  },
  [BuildingType.ENERGY_COAL_PLANT]: plant,
  [BuildingType.ENERGY_NUCLEAR_PLANT]: (kit, _w, _d, level) => {
    if (hasNuclearPlant()) kit.group.add(createNuclearPlant(level));
  },
  [BuildingType.WATER_TOWER]: (kit) => {
    for (const x of [-0.17, 0.17]) for (const z of [-0.17, 0.17]) kit.cylinder(0.02, 0.025, 1.1, METAL, x, 0.02, z);
    kit.cylinder(0.035, 0.035, 1.1, METAL, 0, 0.02);
    kit.cylinder(0.3, 0.24, 0.42, 0xdfe6ea, 0, 1.08);
    kit.cylinder(0.302, 0.302, 0.07, 0x5f9ec4, 0, 1.36);
    kit.add(new THREE.ConeGeometry(0.33, 0.18, 20), 0x9fb4c0, 0, 1.6, 0);
  },
  [BuildingType.WATER_PUMP_STATION]: (kit, _w, _d, level) => {
    if (hasPumpingStation()) kit.group.add(createPumpingStation(level));
  },
  [BuildingType.WATER_TREATMENT]: makeBasins(0x4f8fa8),
  [BuildingType.SEWAGE_PUMP_STATION]: (kit, w, d) => {
    // Circular clarifier tank & lift pump house behind a sanitation truck garage bay + driveway (+z)
    kit.cylinder(w * 0.2, w * 0.21, 0.22, kit.style.concrete, -w * 0.27, 0.03, -d * 0.25);
    kit.cylinder(w * 0.17, w * 0.17, 0.02, 0x5d6b4d, -w * 0.27, 0.24, -d * 0.25);
    kit.box(w * 0.34, 0.03, 0.04, METAL, -w * 0.27, 0.26, -d * 0.25);
    kit.box(w * 0.36, 0.48, d * 0.34, kit.style.industry[0], w * 0.26, 0.03, -d * 0.26);
    kit.box(w * 0.38, 0.05, d * 0.36, kit.accent, w * 0.26, 0.51, -d * 0.26);
    kit.add(new THREE.CapsuleGeometry(0.09, w * 0.16, 6, 12).rotateZ(Math.PI / 2), 0x26a69a, -w * 0.34, 0.14, d * 0.14);
    addGarageBayToGroup(kit.group, {
      axisDepth: d,
      wallColor: kit.style.industry[0],
      accentColor: kit.accent,
      style: kit.style,
      bayHeight: 0.56,
      bayWidth: 0.74,
      hazardStripe: true,
    });
  },
  [BuildingType.WATER_SEWAGE_PLANT]: (kit, w, d) => {
    // Three circular treatment basins around a central sanitation truck garage bay + driveway (+z)
    const r = Math.min(w, d) * 0.175;
    for (const [bx, bz] of [[-0.28, -0.27], [0.28, -0.27], [-0.32, 0.18]] as const) {
      kit.cylinder(r, r, 0.16, kit.style.concrete, bx * w, 0.03, bz * d);
      kit.cylinder(r * 0.86, r * 0.86, 0.02, 0x6b6a45, bx * w, 0.18, bz * d);
      kit.box(r * 1.7, 0.03, 0.05, METAL, bx * w, 0.2, bz * d);
    }
    // Operations hall on the right flank behind the bay
    kit.box(w * 0.28, 0.54, d * 0.38, kit.style.apartments[0], w * 0.32, 0.03, d * 0.14);
    kit.box(w * 0.3, 0.06, d * 0.4, kit.accent, w * 0.32, 0.57, d * 0.14);
    addGarageBayToGroup(kit.group, {
      axisDepth: d,
      wallColor: kit.style.industry[0],
      accentColor: kit.accent,
      style: kit.style,
      bayHeight: 0.60,
      bayWidth: 0.82,
      hazardStripe: true,
    });
  },
  [BuildingType.FIRE_HELICOPTER]: (kit, w, d) => {
    if (!hasPubgHelipad()) return;
    const pad = createPubgHelipad();
    pad.scale.setScalar(Math.min(w, d) * 0.94);
    pad.position.y = 0.03;
    kit.group.add(pad);
  },
  [BuildingType.TOUR_LANDMARK]: (kit, w, d) => {
    gardens(kit, w, d);
    kit.cylinder(0.36, 0.46, 0.22, kit.style.concrete, 0, 0.03);
    kit.cylinder(0.1, 0.2, 2.0, WHITE, 0, 0.25);
    kit.cylinder(0.42, 0.28, 0.16, kit.accent, 0, 2.15);
    kit.cylinder(0.44, 0.44, 0.12, 0x263238, 0, 2.31);
    kit.cylinder(0.26, 0.4, 0.12, WHITE, 0, 2.43);
    kit.cylinder(0.015, 0.04, 0.65, METAL, 0, 2.55);
  },
  [BuildingType.TOUR_REICHSTAG]: (kit, w, d) => {
    if (!hasReichstag()) return;
    kit.box(w, 0.03, d, kit.style.lawn);
    kit.group.add(createReichstag());
  },
  [BuildingType.GAS_STATION]: kit => {
    if (hasGasStation()) kit.group.add(createGasStation());
  },
  [BuildingType.TOUR_STADIUM]: (kit, _w, _d, level) => {
    kit.group.add(createStadium(kit.style, kit.accent, level ?? 0));
  },
  [BuildingType.TOUR_AMUSEMENT]: (kit, w, d) => {
    gardens(kit, w, d);
    const wheel = kit.add(new THREE.TorusGeometry(Math.min(w, d) * 0.3, 0.03, 6, 32), kit.accent, 0, Math.min(w, d) * 0.36, 0);
    for (let i = 0; i < 4; i++) {
      const spoke = kit.add(new THREE.BoxGeometry(Math.min(w, d) * 0.6, 0.015, 0.015), WHITE, 0, wheel.position.y, 0);
      spoke.rotation.z = (i * Math.PI) / 4;
    }
    for (const x of [-0.14, 0.14]) kit.box(0.04, wheel.position.y, 0.04, METAL, x * w, 0.02, 0.06);
    kit.add(new THREE.ConeGeometry(0.4, 0.5, 8), 0xd9534f, -w * 0.28, 0.55, d * 0.26);
    kit.cylinder(0.32, 0.32, 0.3, 0xf2e3c6, -w * 0.28, 0.03, d * 0.26);
  },
  [BuildingType.GOV_MONUMENT]: (kit, w, d) => {
    gardens(kit, w, d);
    kit.box(0.5, 0.14, 0.5, kit.style.concrete, 0, 0.04);
    kit.add(new THREE.CylinderGeometry(0.06, 0.13, 1.7, 4), 0xe6e0d2, 0, 1.02, 0);
    kit.add(new THREE.ConeGeometry(0.09, 0.16, 4), 0xd8b45a, 0, 1.95, 0);
  },
  [BuildingType.HEALTH_CEMETERY]: (kit, w, d) => {
    gardens(kit, w, d);
    for (let i = 0; i < 24; i++) {
      const x = ((i % 6) - 2.5) * w * 0.14, z = (Math.floor(i / 6) - 1.5) * d * 0.2;
      if (Math.abs(x) > w * 0.06 && Math.abs(z) > d * 0.06) kit.box(0.06, 0.1, 0.025, 0xb9bab6, x, 0.03, z);
    }
  },
  [BuildingType.ART_SCULPTURE_PARK]: kit => {
    kit.group.add(createSculpturePark(kit.style, kit.accent));
  },
  [BuildingType.TRANS_BUS_DEPOT]: (kit, w, d) => {
    kit.box(w * 0.92, 0.016, d * 0.92, kit.style.asphalt, 0, 0.024, 0);
    planWings(kit, BuildingType.TRANS_BUS_DEPOT, kit.style.apartments[0]);
    // Central recessed bus bay & driveway opening onto +z
    addGarageBayToGroup(kit.group, {
      axisDepth: d,
      wallColor: kit.style.apartments[0],
      accentColor: kit.accent,
      style: kit.style,
      bayHeight: 0.56,
      bayWidth: 0.74,
      hazardStripe: false,
    });
  },
  [BuildingType.TRANS_TAXI_STATION]: (kit, w, d) => {
    // Cab rank: dispatch office (-x), covered waiting rank (+x), cab garage bay & driveway onto +z
    kit.box(w * 0.92, 0.016, d * 0.92, kit.style.asphalt, 0, 0.024, 0);
    const office = kit.style.apartments[0];
    kit.box(w * 0.3, 0.5, d * 0.5, office, -w * 0.3, 0.03, -d * 0.12);
    kit.box(w * 0.32, 0.05, d * 0.52, 0x2b2b2b, -w * 0.3, 0.53, -d * 0.12);
    // Yellow-and-black checker band under the office roofline
    for (let i = 0; i < 6; i++) {
      kit.box(w * 0.05, 0.05, 0.008, i % 2 ? 0x1b1b1b : kit.accent, -w * 0.3 + (i - 2.5) * w * 0.05, 0.42, -d * 0.12 + d * 0.25 + 0.004);
    }
    for (const x of [-0.36, -0.24]) kit.box(0.09, 0.14, 0.008, GLASS, x * w, 0.17, -d * 0.12 + d * 0.25 + 0.004);
    // Waiting rank: canopy on posts over a kerbside bench
    kit.box(w * 0.26, 0.03, d * 0.3, kit.accent, w * 0.33, 0.44, d * 0.08);
    for (const [x, z] of [[0.22, -0.05], [0.44, -0.05], [0.22, 0.21], [0.44, 0.21]] as const) {
      kit.cylinder(0.012, 0.012, 0.41, METAL, x * w, 0.03, z * d);
    }
    kit.box(w * 0.18, 0.04, 0.06, 0x6d4c41, w * 0.33, 0.1, -d * 0.02);
    // TAXI totem by the driveway: dark post, lit sign box
    kit.cylinder(0.01, 0.012, 0.62, 0x2b2b2b, w * 0.42, 0.03, d * 0.4);
    kit.box(0.2, 0.1, 0.04, kit.accent, w * 0.42, 0.62, d * 0.4);
    kit.box(0.16, 0.05, 0.045, 0x1b1b1b, w * 0.42, 0.645, d * 0.4);
    addGarageBayToGroup(kit.group, {
      axisDepth: d,
      wallColor: office,
      accentColor: kit.accent,
      style: kit.style,
      bayHeight: 0.5,
      bayWidth: 0.7,
      hazardStripe: false,
    });
  },
  [BuildingType.TRANS_TRAIN_STATION]: (kit, w, d) => {
    // Trackbed, sleepers & twin steel rails centered along dz = 0 (z = -0.5) so incoming tracks join seamlessly
    const trackZ = -d * 0.5 + 0.5;
    // Boarding platform & glass/metal canopy alongside the double track
    kit.box(w * 0.92, 0.07, 0.2, kit.style.walk, 0, 0.03, trackZ + 0.56);
    kit.box(w * 0.92, 0.008, 0.02, 0xf2c200, 0, 0.1, trackZ + 0.47);
    kit.box(w * 0.88, 0.035, 0.3, kit.accent, 0, 0.44, trackZ + 0.54);
    for (const x of [-0.34, 0, 0.34]) {
      kit.cylinder(0.022, 0.022, 0.34, METAL, x * w, 0.1, trackZ + 0.6);
    }
    // Concourse station wings flanking the shuttle bus bay (+z) & clock tower
    planWings(kit, BuildingType.TRANS_TRAIN_STATION, kit.style.downtown[0]);
    kit.box(0.28, 0.44, 0.28, kit.style.downtown[0], -w * 0.3, 0.65, d * 0.24);
    kit.add(new THREE.ConeGeometry(0.22, 0.2, 4).rotateY(Math.PI / 4), kit.accent, -w * 0.3, 1.19, d * 0.24);
    // Shuttle bus bay & driveway opening onto +z, squeezed into the back row so it stays
    // clear of the platform and both tracks
    const bay = new THREE.Group();
    addGarageBayToGroup(bay, {
      axisDepth: d,
      wallColor: kit.style.downtown[0],
      accentColor: kit.accent,
      style: kit.style,
      bayHeight: 0.58,
      bayWidth: 0.78,
      hazardStripe: false,
    });
    const { bayBackDepth } = drivewayDepths(d);
    const squeeze = Math.min(1, (d - 1 - 0.18) / bayBackDepth);
    bay.scale.z = squeeze;
    bay.position.z = (d / 2) * (1 - squeeze);
    kit.group.add(bay);
  },
  [BuildingType.RAIL_DEPOT]: (kit, w, d) => {
    // Through-track aligned on dz = 0 (z = -0.5)
    const trackZ = -d * 0.5 + 0.5;
    // Open-ended locomotive engine shed straddling the track (side walls + pitched roof so trains drive right through)
    const brick = 0x8d4e3b;
    const roof = 0x37474f;
    kit.box(w * 0.72, 0.52, 0.07, brick, 0, 0.03, trackZ - 0.455);
    kit.box(w * 0.72, 0.52, 0.07, brick, 0, 0.03, trackZ + 0.455);
    kit.box(w * 0.76, 0.08, 1.0, roof, 0, 0.55, trackZ);
    // Clerestory roof monitor
    kit.box(w * 0.64, 0.12, 0.28, 0x546e7a, 0, 0.63, trackZ);
    kit.box(w * 0.68, 0.04, 0.32, roof, 0, 0.75, trackZ);
    // Maintenance workshop & dispatch office on +z side
    kit.box(w * 0.44, 0.42, d * 0.34, brick, -w * 0.2, 0.03, d * 0.26);
    kit.box(w * 0.48, 0.05, d * 0.38, roof, -w * 0.2, 0.45, d * 0.26);
    // Classic railway water tower on +x, +z corner
    for (const [lx, lz] of [[-0.08, -0.08], [0.08, -0.08], [-0.08, 0.08], [0.08, 0.08]]) {
      kit.cylinder(0.02, 0.024, 0.44, 0x4e342e, w * 0.28 + lx, 0.03, d * 0.26 + lz);
    }
    kit.cylinder(0.18, 0.18, 0.24, 0x795548, w * 0.28, 0.46, d * 0.26);
    kit.add(new THREE.ConeGeometry(0.21, 0.14, 10), roof, w * 0.28, 0.77, d * 0.26);
  },
  [BuildingType.RAIL_FREIGHT_YARD]: (kit, w, d) => {
    // Through-siding track aligned on dz = 0 (z = -0.5)
    const trackZ = -d * 0.5 + 0.5;
    // Tall yellow/orange intermodal rail gantry crane straddling the siding track
    const crane = 0xe65100;
    for (const cx of [-0.22, 0.16]) {
      for (const lz of [-0.46, 0.46]) {
        kit.box(0.05, 0.74, 0.05, crane, cx * w, 0.03, trackZ + lz);
      }
      kit.box(0.12, 0.06, 1.0, crane, cx * w, 0.76, trackZ);
    }
    kit.box(w * 0.46, 0.06, 0.14, 0xfb8c00, -0.03 * w, 0.8, trackZ);
    kit.box(0.22, 0.09, 0.22, 0xf5f5f5, -0.03 * w, 0.7, trackZ);
    // Stacked intermodal containers on the concrete yard (+z side)
    const palette = [0xc62828, 0x1565c0, 0x2e7d32, 0xef6c00, 0x00838f];
    for (let i = 0; i < 6; i++) {
      const cx = (-0.34 + (i % 3) * 0.2) * w;
      const cz = (0.14 + Math.floor(i / 3) * 0.2) * d;
      const { w: length, h: height, d: width } = FREIGHT_CONTAINER_20;
      kit.box(length, height, width, palette[i % palette.length], cx, 0.03, cz);
      if (i % 2 === 0) {
        kit.box(length, height, width, palette[(i + 2) % palette.length], cx, 0.03 + height, cz);
      }
    }
    // Freight logistics warehouse on east end (+x, +z)
    kit.box(w * 0.3, 0.46, d * 0.42, kit.style.industry[0], w * 0.32, 0.03, d * 0.22);
    kit.box(w * 0.32, 0.05, d * 0.44, kit.accent, w * 0.32, 0.49, d * 0.22);
  },
  [BuildingType.TRANS_SMALL_AIRPORT]: (kit, w, d) => {
    // Grass airfield base
    kit.box(w, 0.03, d, kit.style.lawn, 0, 0.005, 0);
    // Asphalt runway along the +z half
    const runwayZ = d * 0.25;
    const runwayD = d * 0.34;
    kit.box(w * 0.94, 0.035, runwayD, 0x37474f, 0, 0.02, runwayZ);
    // White centerline dashes
    for (let i = -3; i <= 3; i++) {
      kit.box(w * 0.075, 0.01, 0.045, 0xf5f5f5, i * w * 0.11, 0.042, runwayZ);
    }
    // Runway threshold stripes at both ends
    for (const side of [-1, 1]) {
      for (const dz of [-0.09, -0.03, 0.03, 0.09]) {
        kit.box(w * 0.055, 0.01, 0.035, 0xf5f5f5, side * w * 0.42, 0.042, runwayZ + dz * d);
      }
    }
    // Concrete apron & taxiway connectors
    kit.box(w * 0.68, 0.03, d * 0.32, kit.style.concrete, 0, 0.018, -d * 0.14);
    for (const tx of [-0.26, 0.26]) {
      kit.box(w * 0.08, 0.03, d * 0.18, 0x546e7a, tx * w, 0.019, d * 0.04);
    }
    // Compact regional terminal / FBO building
    kit.box(w * 0.24, 0.34, d * 0.22, 0xeceff1, -w * 0.12, 0.03, -d * 0.34);
    kit.box(w * 0.26, 0.05, d * 0.25, kit.accent, -w * 0.12, 0.37, -d * 0.34);
    kit.box(w * 0.20, 0.12, 0.03, 0x81d4fa, -w * 0.12, 0.18, -d * 0.23);
    // Aviation hangar on east side
    kit.box(w * 0.22, 0.36, d * 0.24, 0xdce4ea, w * 0.24, 0.03, -d * 0.32);
    kit.box(w * 0.23, 0.06, d * 0.26, 0x3b6ea5, w * 0.24, 0.39, -d * 0.32);
    kit.box(w * 0.16, 0.24, 0.03, 0x263238, w * 0.24, 0.03, -d * 0.20);
    // Small control tower on west side
    kit.box(0.24, 0.68, 0.24, 0xcfd8dc, -w * 0.36, 0.03, -d * 0.33);
    kit.box(0.32, 0.18, 0.32, 0x4fc3f7, -w * 0.36, 0.71, -d * 0.33);
    kit.box(0.36, 0.04, 0.36, DARK_METAL, -w * 0.36, 0.89, -d * 0.33);
    kit.cylinder(0.015, 0.015, 0.16, 0xef5350, -w * 0.36, 0.93, -d * 0.33);
    // Windsock mast
    kit.cylinder(0.015, 0.015, 0.38, 0xb0bec5, w * 0.43, 0.03, -d * 0.06);
    kit.box(0.14, 0.05, 0.05, 0xff7043, w * 0.43 + 0.07, 0.35, -d * 0.06);
    // Parked regional twin-prop aircraft on the apron
    const px = 0.04 * w;
    const pz = -0.10 * d;
    kit.box(0.12, 0.10, 0.42, 0xfafafa, px, 0.08, pz);
    kit.box(0.56, 0.03, 0.11, 0xeceff1, px, 0.12, pz - 0.02);
    kit.box(0.03, 0.12, 0.10, 0x1e88e5, px, 0.16, pz - 0.17);
    kit.box(0.20, 0.025, 0.06, 0x1e88e5, px, 0.14, pz - 0.18);
  },
  [BuildingType.TRANS_AIRPORT]: (kit, _w, _d, level) => {
    if (hasAirport()) kit.group.add(createAirport(level));
  },
  [BuildingType.TRANS_HARBOR]: (kit, w, d) => buildMaritimeModel(BuildingType.TRANS_HARBOR, kit, w, d),
  [BuildingType.WATERFRONT_DOCK]: (kit, w, d) => buildMaritimeModel(BuildingType.WATERFRONT_DOCK, kit, w, d),
  [BuildingType.WATERFRONT_FERRY]: (kit, w, d) => buildMaritimeModel(BuildingType.WATERFRONT_FERRY, kit, w, d),
  [BuildingType.WATERFRONT_PORT]: (kit, w, d) => buildMaritimeModel(BuildingType.WATERFRONT_PORT, kit, w, d),

  // === MILITARY & WARFARE BUILDINGS ===
  [BuildingType.MIL_MINE]: (kit, w, d) => {
    // Quarry rock base & dirt yard
    kit.box(w * 0.94, 0.04, d * 0.94, 0x7a7060, 0, 0.02, 0);
    // Rocky hillside / mine mouth
    kit.box(w * 0.62, 0.56, d * 0.44, 0x6b665e, -w * 0.14, 0.04, -d * 0.2);
    kit.box(w * 0.42, 0.34, d * 0.32, 0x5c5750, -w * 0.18, 0.58, -d * 0.22);
    // Dark tunnel entrance with timber shoring
    kit.box(w * 0.24, 0.34, 0.08, 0x1e1b18, -w * 0.14, 0.04, d * 0.02);
    kit.box(0.06, 0.38, 0.1, 0x6b4728, -w * 0.27, 0.04, d * 0.03);
    kit.box(0.06, 0.38, 0.1, 0x6b4728, -w * 0.01, 0.04, d * 0.03);
    kit.box(w * 0.32, 0.07, 0.12, 0x6b4728, -w * 0.14, 0.38, d * 0.03);
    // Timber hoist / winch frame & iron ore piles
    kit.box(0.06, 0.62, 0.06, 0x5e3e22, w * 0.26, 0.04, -d * 0.14);
    kit.box(0.06, 0.62, 0.06, 0x5e3e22, w * 0.36, 0.04, -d * 0.14);
    kit.box(0.18, 0.06, 0.08, 0x5e3e22, w * 0.31, 0.64, -d * 0.14);
    kit.box(w * 0.22, 0.16, d * 0.22, 0x4b4e54, w * 0.24, 0.04, d * 0.22);
    kit.box(w * 0.18, 0.14, d * 0.18, 0xa89f8e, -w * 0.24, 0.04, d * 0.26);
  },

  [BuildingType.MIL_GRANARY]: (kit, w, d) => {
    // Cobblestone yard
    kit.box(w * 0.94, 0.04, d * 0.94, 0x9c927d, 0, 0.02, 0);
    // Stone foundation + timber-framed storehouse hall
    kit.box(w * 0.68, 0.22, d * 0.58, 0x9e9584, 0, 0.04, -d * 0.08);
    kit.box(w * 0.64, 0.42, d * 0.54, 0xd4c4a4, 0, 0.26, -d * 0.08);
    // Pitched thatch/timber roof
    kit.box(w * 0.72, 0.16, d * 0.6, 0x8f6b36, 0, 0.68, -d * 0.08);
    kit.box(w * 0.52, 0.16, d * 0.44, 0x7d5d2d, 0, 0.84, -d * 0.08);
    // Grain sacks & supply barrels out front
    for (const sx of [-0.22, -0.08, 0.08, 0.22]) {
      kit.cylinder(0.08, 0.09, 0.18, 0xb8965a, sx * w, 0.04, d * 0.3);
    }
  },

  [BuildingType.MIL_BARRACKS]: (kit, w, d) => {
    // Parade courtyard
    kit.box(w * 0.96, 0.04, d * 0.94, 0x8e8678, 0, 0.02, 0);
    // Fortified stone hall
    kit.box(w * 0.74, 0.62, d * 0.46, 0x9b9282, 0, 0.04, -d * 0.16);
    // Sloped slate roof
    kit.box(w * 0.78, 0.16, d * 0.5, 0x4b5563, 0, 0.66, -d * 0.16);
    // Flanking corner turrets with crenellations
    for (const side of [-1, 1]) {
      kit.box(w * 0.16, 0.92, d * 0.26, 0x8c8374, side * w * 0.36, 0.04, -d * 0.16);
      kit.box(w * 0.19, 0.1, d * 0.29, 0x7a7164, side * w * 0.36, 0.96, -d * 0.16);
      // Crimson heraldic banner
      kit.box(0.04, 0.36, 0.12, 0x9e2624, side * w * 0.36, 0.48, d * 0.01);
    }
    // Arched oak doors & training dummies in courtyard
    kit.box(w * 0.16, 0.34, 0.05, 0x5c3a21, 0, 0.04, d * 0.08);
    for (const dx of [-0.24, 0.24]) {
      kit.cylinder(0.03, 0.03, 0.34, 0x6e4b2a, dx * w, 0.04, d * 0.28);
      kit.box(0.2, 0.05, 0.05, 0x6e4b2a, dx * w, 0.28, d * 0.28);
    }
  },

  [BuildingType.MIL_ARCHERY_RANGE]: (kit, w, d) => {
    // Grassy range lawn
    kit.box(w * 0.96, 0.04, d * 0.94, 0x688248, 0, 0.02, 0);
    // Timber shooting pavilion on the west/south side
    kit.box(w * 0.28, 0.42, d * 0.72, 0x7c5938, -w * 0.3, 0.04, 0);
    kit.box(w * 0.34, 0.12, d * 0.78, 0x5c3f24, -w * 0.3, 0.46, 0);
    // Earthen backstop berm on the east side
    kit.box(w * 0.14, 0.34, d * 0.78, 0x7a684e, w * 0.38, 0.04, 0);
    // Three archery bullseye targets
    for (const tz of [-0.26, 0, 0.26]) {
      kit.box(0.05, 0.26, 0.24, 0xe8dec8, w * 0.26, 0.12, tz * d);
      kit.box(0.06, 0.14, 0.14, 0xb82924, w * 0.25, 0.18, tz * d);
      kit.box(0.07, 0.06, 0.06, 0xeab308, w * 0.245, 0.22, tz * d);
    }
  },

  [BuildingType.MIL_STABLES]: (kit, w, d) => {
    // Dirt paddock + timber fence
    kit.box(w * 0.96, 0.04, d * 0.94, 0x997d56, 0, 0.02, 0);
    // Timber barn structure
    kit.box(w * 0.56, 0.48, d * 0.48, 0x7c5432, -w * 0.16, 0.04, -d * 0.16);
    kit.box(w * 0.62, 0.16, d * 0.54, 0x593a20, -w * 0.16, 0.52, -d * 0.16);
    // Stalls & hay bales
    kit.box(w * 0.24, 0.16, d * 0.2, 0xd4ad52, w * 0.26, 0.04, -d * 0.22);
    // Paddock fence rails
    kit.box(w * 0.88, 0.05, 0.04, 0x6b4728, 0, 0.18, d * 0.4);
    kit.box(0.04, 0.05, d * 0.44, 0x6b4728, w * 0.44, 0.18, d * 0.18);
    kit.box(0.04, 0.05, d * 0.44, 0x6b4728, -w * 0.44, 0.18, d * 0.18);
  },

  [BuildingType.MIL_BLACKSMITH]: (kit, w, d) => {
    // Sooty cobble yard
    kit.box(w * 0.94, 0.04, d * 0.94, 0x6e6860, 0, 0.02, 0);
    // Stone smithy hall
    kit.box(w * 0.64, 0.48, d * 0.56, 0x7d766d, -w * 0.08, 0.04, -d * 0.1);
    kit.box(w * 0.7, 0.14, d * 0.62, 0x3f434a, -w * 0.08, 0.52, -d * 0.1);
    // Tall stone chimney
    kit.box(0.24, 0.96, 0.24, 0x5c5750, -w * 0.28, 0.04, -d * 0.26);
    // Glowing forge hearth & iron anvil out front
    kit.box(0.26, 0.22, 0.22, 0x3b3532, w * 0.26, 0.04, d * 0.08);
    kit.box(0.18, 0.1, 0.14, 0xff6b1a, w * 0.26, 0.26, d * 0.08);
    kit.box(0.14, 0.14, 0.08, 0x2c3036, 0, 0.04, d * 0.28);
  },

  [BuildingType.MIL_WATCHTOWER]: (kit, w, d) => {
    // Stone plinth
    kit.box(w * 0.86, 0.1, d * 0.86, 0x8b8272, 0, 0.05, 0);
    // Tall fortified stone shaft
    kit.box(w * 0.62, 1.15, d * 0.62, 0xa59c8a, 0, 0.1, 0);
    // Projecting wooden hoarding / battlement parapet
    kit.box(w * 0.78, 0.22, d * 0.78, 0x8b8272, 0, 1.25, 0);
    // Corner merlons
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        kit.box(w * 0.18, 0.12, d * 0.18, 0x7a7164, sx * w * 0.3, 1.47, sz * d * 0.3);
      }
    }
    // Heraldic pennant
    kit.cylinder(0.018, 0.018, 0.42, 0x5c3e24, 0, 1.47, 0);
    kit.box(0.22, 0.12, 0.02, 0x9e2624, 0.11, 1.76, 0);
  },

};

const DARK_METAL = 0x455a64;
const VALVE_RED = 0xc62828;
const SLUDGE = 0x6b6a45;

/**
 * Visible upgrade details for utility buildings, drawn on top of the base model.
 * Tiers are cumulative: a level-3 building shows the tier 1, 2 and 3 details.
 */
const TIERS: Partial<Record<BuildingType, (kit: Kit, w: number, d: number, level: number) => void>> = {
  [BuildingType.TRANS_SMALL_AIRPORT]: (kit, w, d, level) => {
    if (level >= 1) {
      // Second parked regional plane on west apron
      const px = -0.22 * w;
      const pz = -0.08 * d;
      kit.box(0.12, 0.10, 0.40, 0xfafafa, px, 0.08, pz);
      kit.box(0.52, 0.03, 0.10, 0xeceff1, px, 0.12, pz - 0.02);
      kit.box(0.03, 0.12, 0.10, 0xc62828, px, 0.16, pz - 0.16);
    }
    if (level >= 2) {
      // Radar dome & approach lights
      kit.cylinder(0.09, 0.09, 0.12, 0xffffff, -w * 0.36, 0.93, -d * 0.33);
      for (const side of [-1, 1]) {
        kit.box(0.05, 0.06, 0.05, 0x66bb6a, side * w * 0.46, 0.04, d * 0.25);
      }
    }
    if (level >= 3) {
      // Modernized boarding lounge wing
      kit.box(w * 0.16, 0.28, d * 0.18, 0x81d4fa, 0.04 * w, 0.03, -d * 0.35);
      kit.box(w * 0.18, 0.04, d * 0.20, kit.accent, 0.04 * w, 0.31, -d * 0.35);
    }
  },
  [BuildingType.ENERGY_SUBSTATION]: (kit, w, d, level) => {
    if (level >= 1) {
      // High-voltage step-down bus: second crossbar with hanging insulator strings
      kit.box(w * 0.76, 0.03, 0.035, METAL, 0, 0.74, -0.08 * d);
      for (const x of [-0.24, 0, 0.24]) kit.cylinder(0.018, 0.018, 0.14, 0xcfd8dc, x * w, 0.6, -0.08 * d);
    }
    if (level >= 2) {
      // Automated load balancers: smart switchgear cabinets with status lamps
      for (const x of [-0.37, 0.37]) {
        kit.box(0.11, 0.24, 0.14, 0x90a4ae, x * w, 0.05, 0.26 * d);
        kit.box(0.04, 0.03, 0.04, 0x66bb6a, x * w, 0.29, 0.26 * d);
      }
    }
    if (level >= 3) {
      // Superconducting feeder: cryogenic coolant column between the transformers
      kit.cylinder(0.065, 0.065, 0.46, 0x81d4fa, -0.01 * w, 0.05, -0.08 * d);
      kit.cylinder(0.07, 0.07, 0.03, WHITE, -0.01 * w, 0.51, -0.08 * d);
    }
  },
  [BuildingType.ENERGY_WIND_TURBINE]: (kit, _w, _d, level) => {
    // The first two tiers each stand a different turbine.
    if (level >= 3 && hasWindTurbines()) {
      // Flywheel grid stabilizer: kinetic storage housing by the base
      kit.box(0.2, 0.14, 0.2, kit.style.industry[0], 0.3, 0.02, 0.3);
      kit.cylinder(0.08, 0.08, 0.05, kit.accent, 0.3, 0.16, 0.3);
    }
  },
  [BuildingType.ENERGY_SOLAR_FARM]: (kit, w, d, level) => {
    for (let row = 0; row < 4; row++) {
      const z = (row - 1.5) * d * 0.23;
      const panels = level >= 3 && row === 3 ? 2 : 4;
      const len = w * 0.22 * (panels - 1) + w * 0.2;
      const cx = -w * 0.33 + len / 2;
      if (level >= 1) {
        // Dual-axis trackers: torque tube and drive motor per row
        kit.pipe(len, 0.012, METAL, cx, 0.13, z, 'x');
        kit.box(0.07, 0.1, 0.07, DARK_METAL, cx - len / 2 - 0.04, 0.02, z);
      }
      if (level >= 2) {
        // Bifacial cells: bright albedo gravel under each row
        kit.box(len, 0.006, d * 0.19, 0xeeeae0, cx, 0.03, z);
      }
    }
    if (level >= 3) {
      // Grid-scale battery bank: two storage containers in the cleared corner
      for (const z of [0.3, 0.42]) {
        kit.box(w * 0.4, 0.16, d * 0.09, WHITE, w * 0.27, 0.03, z * d);
        kit.box(w * 0.4, 0.02, d * 0.02, kit.accent, w * 0.27, 0.14, z * d + d * 0.046);
      }
    }
  },
  [BuildingType.ENERGY_STEAM_DYNAMO]: (kit, w, d, level) => {
    if (level >= 1) {
      // Taller smokestack: another length of pipe over the first
      kit.cylinder(0.032, 0.035, 0.28, 0x2d3034, w * 0.27, 0.88, -d * 0.28);
      kit.cylinder(0.06, 0.032, 0.07, 0x2d3034, w * 0.27, 1.16, -d * 0.28);
    }
    if (level >= 2) {
      // Boiler feed tank: a hooped barrel by the doors
      kit.cylinder(0.085, 0.085, 0.2, 0x8a6238, 0, 0.03, d * 0.34);
      for (const y of [0.07, 0.17]) kit.cylinder(0.088, 0.088, 0.016, DARK_METAL, 0, y, d * 0.34);
    }
    if (level >= 3) {
      // Second boiler, standing upright behind the first
      kit.cylinder(0.075, 0.075, 0.34, 0x3a3d40, w * 0.4, 0.03, -d * 0.42);
      kit.cylinder(0.022, 0.025, 0.5, 0x2d3034, w * 0.4, 0.37, -d * 0.42);
    }
  },
  [BuildingType.ENERGY_DIESEL_GENERATOR]: (kit, w, d, level) => {
    if (level >= 1) {
      // Supercharged engine: air intake on the roof
      kit.box(0.14, 0.1, 0.14, METAL, w * 0.02, 0.45, -d * 0.1);
      kit.cylinder(0.05, 0.05, 0.04, DARK_METAL, w * 0.02, 0.55, -d * 0.1);
    }
    if (level >= 2) {
      // Bulk fuel tank in the front corner
      kit.cylinder(0.12, 0.12, 0.34, 0xdad5c8, -w * 0.32, 0.03, d * 0.32);
      kit.cylinder(0.123, 0.123, 0.03, 0xa8432f, -w * 0.32, 0.3, d * 0.32);
    }
    if (level >= 3) {
      // Second engine set: a lean-to along the back with its own stack
      kit.box(w * 0.52, 0.24, d * 0.13, BRICK, -w * 0.14, 0.03, -d * 0.395);
      kit.box(w * 0.55, 0.025, d * 0.15, 0x6f7a80, -w * 0.14, 0.27, -d * 0.395);
      kit.cylinder(0.022, 0.022, 0.72, METAL, w * 0.02, 0.28, -d * 0.4);
    }
  },
  [BuildingType.ENERGY_COAL_PLANT]: (kit, w, d, level) => {
    if (level >= 1) {
      // Pulverized coal injectors: mill and conveyor from the coal pile to the boiler hall
      kit.cylinder(0.14, 0.16, 0.42, METAL, w * 0.3, 0.04, 0);
      kit.box(w * 0.2, 0.05, 0.1, 0x37474f, w * 0.15, 0.5, 0);
    }
    if (level >= 2) {
      // Superheated steam turbines: turbine casing on the boiler hall roof
      kit.add(new THREE.CapsuleGeometry(0.13, w * 0.24, 6, 14).rotateZ(Math.PI / 2), 0x78909c, -w * 0.18, 0.95, d * 0.2);
    }
    if (level >= 3) {
      // Cogeneration recovery hall: heat-recovery boiler hall along the back with its own stack
      kit.box(w * 0.62, 0.45, d * 0.13, kit.style.industry[1] ?? kit.style.industry[0], -w * 0.08, 0.04, -d * 0.41);
      kit.box(w * 0.64, 0.04, d * 0.15, kit.accent, -w * 0.08, 0.49, -d * 0.41);
      kit.cylinder(0.08, 0.1, 1.2, 0xc7bdb2, w * 0.38, 0.04, -d * 0.41);
    }
  },
  [BuildingType.WATER_TOWER]: (kit, _w, _d, level) => {
    if (level >= 1) {
      // Reinforced pressure tank: steel hoop bands
      for (const y of [1.14, 1.27, 1.46]) kit.cylinder(0.305, 0.305, 0.025, DARK_METAL, 0, y);
    }
    if (level >= 2) {
      // Booster valve manifold at the base
      kit.box(0.26, 0.14, 0.12, 0x5f9ec4, 0, 0.03, 0.32);
      for (const x of [-0.08, 0.08]) {
        kit.add(new THREE.TorusGeometry(0.035, 0.008, 6, 14), VALVE_RED, x, 0.22, 0.32);
      }
    }
    if (level >= 3) {
      // Dual-chamber reservoir: a second tank slung between the legs
      kit.cylinder(0.15, 0.13, 0.28, 0xdfe6ea, 0, 0.48);
      kit.cylinder(0.152, 0.152, 0.04, 0x5f9ec4, 0, 0.66);
    }
  },
  [BuildingType.WATER_TREATMENT]: (kit, w, d, level) => {
    const r = Math.min(w, d) * 0.19;
    const basins = [[-0.24, -0.24], [-0.24, 0.24], [0.24, -0.24]] as const;
    if (level >= 1) {
      // Rapid sand filtration: sand filter beds inside each basin
      for (const [x, z] of basins) kit.cylinder(r * 0.42, r * 0.42, 0.02, 0xd8c79a, x * w, 0.2, z * d);
    }
    if (level >= 2) {
      // UV & ozone purifiers on the control building roof
      for (const x of [0.16, 0.3]) kit.cylinder(0.08, 0.08, 0.22, 0x7e57c2, x * w, 0.59, d * 0.2);
      kit.cylinder(0.04, 0.04, 0.45, METAL, w * 0.3, 0.59, d * 0.32);
    }
    if (level >= 3) {
      // Reverse-osmosis membrane racks along the outer edges
      for (const y of [0.08, 0.2, 0.32]) {
        kit.pipe(d * 0.3, 0.05, WHITE, w * 0.455, y, d * 0.24, 'z');
        kit.pipe(w * 0.3, 0.05, WHITE, w * 0.24, y, d * 0.455, 'x');
      }
      kit.box(0.04, 0.38, d * 0.32, METAL, w * 0.485, 0.03, d * 0.24);
      kit.box(w * 0.32, 0.38, 0.04, METAL, w * 0.24, 0.03, d * 0.485);
    }
  },
  [BuildingType.SEWAGE_PUMP_STATION]: (kit, w, d, level) => {
    if (level >= 1) {
      // Heavy-duty grinder pumps: a second lift pump with motor heads
      kit.add(new THREE.CapsuleGeometry(0.09, w * 0.16, 6, 12).rotateZ(Math.PI / 2), 0x26a69a, -w * 0.34, 0.14, d * 0.32);
      for (const z of [0.14, 0.32]) kit.box(0.1, 0.1, 0.1, DARK_METAL, -w * 0.18, 0.12, z * d);
    }
    if (level >= 2) {
      // Surge retention basin in the front-right corner
      kit.box(w * 0.28, 0.14, d * 0.28, kit.style.concrete, w * 0.34, 0.03, d * 0.26);
      kit.box(w * 0.24, 0.02, d * 0.24, SLUDGE, w * 0.34, 0.16, d * 0.26);
    }
    if (level >= 3) {
      // Twin force-main outfall: two pressurized mains along the right edge
      for (const x of [0.43, 0.48]) kit.pipe(d * 0.62, 0.035, DARK_METAL, x * w, 0.08, -d * 0.12, 'z');
      kit.box(w * 0.12, 0.18, 0.1, VALVE_RED, w * 0.455, 0.03, -d * 0.44);
    }
  },
  [BuildingType.WATER_SEWAGE_PLANT]: (kit, w, d, level) => {
    const r = Math.min(w, d) * 0.175;
    const basins = [[-0.28, -0.27], [0.28, -0.27], [-0.32, 0.18]] as const;
    if (level >= 1) {
      // Expanded aeration: churning foam patches on every basin
      for (const [bx, bz] of basins) kit.cylinder(r * 0.45, r * 0.45, 0.012, 0xe6e9dc, bx * w, 0.2, bz * d);
    }
    if (level >= 2) {
      // Clarifier & methane digester: egg-shaped digester between the back basins, with a flare
      const egg = kit.add(new THREE.SphereGeometry(0.26, 18, 12), 0xb0bec5, 0, 0.42, -d * 0.3);
      egg.scale.y = 1.45;
      kit.cylinder(0.025, 0.03, 0.9, METAL, 0, 0.03, -d * 0.45);
      kit.cylinder(0.04, 0.03, 0.06, 0xff7043, 0, 0.93, -d * 0.45);
    }
    if (level >= 3) {
      // Tertiary reclamation: polishing tanks on the hall roof and a clean-water lagoon
      for (const z of [0.04, 0.24]) kit.cylinder(0.12, 0.12, 0.2, 0x4f8fa8, w * 0.32, 0.63, z * d);
      kit.box(w * 0.3, 0.06, d * 0.12, kit.style.concrete, -w * 0.32, 0.03, d * 0.43);
      kit.box(w * 0.27, 0.02, d * 0.09, 0x4fa3c8, -w * 0.32, 0.09, d * 0.43);
    }
  },
};

export function hasServiceModel(type: BuildingType, cultureId?: string): boolean {
  // Open lots are laid out across their tiles, never as a model on each.
  if (type === BuildingType.PARKING && !hasParkingStructure(cultureId)) return false;
  // The imported one is today's. Other eras keep the plain one, unless they bring their own.
  if (type === BuildingType.GAS_STATION && (cultureId ?? getActiveCulture().id) !== DEFAULT_CULTURE_ID) return Boolean(getActiveDLCBuildingModel(type, cultureId));
  return type === BuildingType.WATERFRONT_MARINA || type in MODELS || Boolean(getActiveDLCBuildingModel(type, cultureId));
}

const GREEN = new Set<BuildingType>([
  BuildingType.PARK,
  BuildingType.GOV_MONUMENT, BuildingType.HEALTH_CEMETERY, BuildingType.ART_SCULPTURE_PARK,
  BuildingType.TOUR_AMUSEMENT, BuildingType.TOUR_LANDMARK, BuildingType.ENERGY_SOLAR_FARM,
  BuildingType.ENERGY_WIND_TURBINE,
]);

/** Imported or full-lot models that bring their own ground. */
const OWN_GROUND = new Set<BuildingType>([
  BuildingType.WATER_PUMP_STATION, BuildingType.ENERGY_NUCLEAR_PLANT, BuildingType.TRANS_AIRPORT, BuildingType.TOUR_STADIUM,
  BuildingType.TOUR_REICHSTAG, BuildingType.ENERGY_WIND_TURBINE,
]);

export function facingToYaw(facing: WaterfrontFacing): number {
  switch (facing) {
    case 'N': return 0;
    case 'S': return Math.PI;
    case 'W': return Math.PI / 2;
    case 'E': return -Math.PI / 2;
  }
}

/** Buildings that cars drive into, which are turned to the road. */
export const facesDriveway = (type: BuildingType): boolean => isFleetBuilding(type) || type === BuildingType.GAS_STATION;

/** Oblong models built for their unturned lot, and turned as a whole with it. */
const turnsWithLot = (type: BuildingType): boolean =>
  isAirport(type) || type === BuildingType.TOUR_STADIUM || type === BuildingType.TOUR_REICHSTAG;

/** How far a service model is turned from its plan, which fronts +z: to its water, track or driveway. */
function serviceModelYaw(type: BuildingType, orientation?: RoadOrientation, facing?: WaterfrontFacing, drivewayFacing?: DrivewayFacing, flipped = false): number {
  const waterfront = isWaterfront(type) || type === BuildingType.TRANS_HARBOR;
  const resolvedFacing = facing ?? (waterfront ? (orientation === 'NS' ? 'W' : 'N') : undefined);
  if (type === BuildingType.TRANS_TRAIN_STATION || type === BuildingType.RAIL_DEPOT || type === BuildingType.RAIL_FREIGHT_YARD) {
    return (orientation === 'NS' ? Math.PI / 2 : 0) + (flipped ? Math.PI : 0);
  }
  if (resolvedFacing) return facingToYaw(resolvedFacing);
  if (turnsWithLot(type) && orientation === 'NS') return Math.PI / 2;
  // Square buildings with a driveway rotate freely
  if (drivewayFacing && facesDriveway(type)) return drivewayFacingToYaw(drivewayFacing);
  return 0;
}

/** A service building's front: which way it faces, in cells, and for a depot where its driveway meets the lot edge. */
export interface ServiceFront {
  front: [number, number];
  driveway?: { x: number; z: number };
}

/**
 * The front of a service building: its driveway for a fleet depot or gas station, otherwise
 * its street door. Undefined when it has neither.
 */
export function serviceFront(building: PlacedBuilding, grid?: Grid, roads?: RoadMap): ServiceFront | undefined {
  const fleet = Boolean(roads && facesDriveway(building.type));
  if (!fleet && !FLOOR_PLANS[building.type]) return undefined;
  const facing = grid && (isWaterfront(building.type) || building.type === BuildingType.TRANS_HARBOR)
    ? getWaterfrontFacing(grid, building.position, building.type, building.orientation, true) ?? undefined
    : undefined;
  const driveway = fleet ? findDepotDriveway(building, roads!) : undefined;
  const yaw = serviceModelYaw(building.type, building.orientation, facing, driveway?.facing, building.flipped);
  // +z turned by yaw, as planEntrance does; adding zero turns -0 into 0.
  return {
    front: [Math.round(Math.sin(yaw)) + 0, Math.round(Math.cos(yaw)) + 0],
    driveway: driveway && { x: driveway.mouthX, z: driveway.mouthZ },
  };
}

const TRAVERTINE = 0xd8cdb8;
const TRAVERTINE_DARK = 0xb9ac96;
const TERRACOTTA = 0xb85c3c;
const TIMBER = 0x6e472b;
const TIMBER_DARK = 0x4f311c;
const AQUA_WATER = 0x29a8df;

/** Roman Castellum Aquae: arched travertine distribution cistern with terracotta cap. */
function buildRomanCastellumAquae(kit: Kit): void {
  // Base plinth & four travertine corner piers
  kit.box(0.82, 0.08, 0.82, TRAVERTINE_DARK, 0, 0.02, 0);
  for (const x of [-0.28, 0.28]) {
    for (const z of [-0.28, 0.28]) {
      kit.box(0.18, 0.82, 0.18, TRAVERTINE, x, 0.08, z);
    }
  }
  // Spandrel lintels framing the four lower arches
  kit.box(0.76, 0.2, 0.16, TRAVERTINE, 0, 0.72, -0.28);
  kit.box(0.76, 0.2, 0.16, TRAVERTINE, 0, 0.72, 0.28);
  kit.box(0.16, 0.2, 0.76, TRAVERTINE, -0.28, 0.72, 0);
  kit.box(0.16, 0.2, 0.76, TRAVERTINE, 0.28, 0.72, 0);
  // Cornice & elevated distribution tank (castellum)
  kit.box(0.84, 0.07, 0.84, TRAVERTINE_DARK, 0, 0.92, 0);
  kit.box(0.76, 0.36, 0.76, TRAVERTINE, 0, 0.99, 0);
  // Visible open-top water basin inside the stone parapet
  kit.box(0.58, 0.04, 0.58, AQUA_WATER, 0, 1.32, 0);
  // Four corner columns supporting a pitched terracotta pavilion roof
  for (const x of [-0.3, 0.3]) {
    for (const z of [-0.3, 0.3]) {
      kit.cylinder(0.045, 0.05, 0.28, TRAVERTINE, x, 1.34, z);
    }
  }
  kit.add(new THREE.ConeGeometry(0.56, 0.26, 4).rotateY(Math.PI / 4), TERRACOTTA, 0, 1.74, 0);
}

/** Roman Water Wheel (Noria / Barbegal mill) with stone millhouse, flume, and spinning paddle wheel. */
function buildRomanWaterWheel(kit: Kit, w: number, d: number): void {
  // Travertine stone apron
  kit.box(w * 0.94, 0.06, d * 0.94, TRAVERTINE_DARK, 0, 0.02, 0);

  // Recessed stone millrace / flume channel along the +z edge (parallel to X)
  const flumeZ = d * 0.3;
  kit.box(w * 0.88, 0.18, 0.07, TRAVERTINE, 0, 0.06, flumeZ - 0.22);
  kit.box(w * 0.88, 0.18, 0.07, TRAVERTINE, 0, 0.06, flumeZ + 0.22);
  kit.box(w * 0.86, 0.06, 0.38, AQUA_WATER, 0, 0.08, flumeZ);

  // Stone millhouse behind the flume
  const houseW = w * 0.54;
  const houseD = d * 0.42;
  const houseX = -w * 0.12;
  const houseZ = -d * 0.16;
  kit.box(houseW, 0.78, houseD, TRAVERTINE, houseX, 0.08, houseZ);
  kit.box(houseW + 0.08, 0.06, houseD + 0.08, TRAVERTINE_DARK, houseX, 0.86, houseZ);
  // Terracotta hip roof over millhouse
  kit.add(
    new THREE.ConeGeometry(Math.max(houseW, houseD) * 0.72, 0.36, 4).rotateY(Math.PI / 4),
    TERRACOTTA,
    houseX,
    1.1,
    houseZ,
  );
  // Arched wooden mill doorway
  kit.box(0.24, 0.38, 0.04, TIMBER_DARK, houseX - houseW * 0.22, 0.08, houseZ + houseD / 2 + 0.01);

  // Aqueduct takeoff pier on the right flank (connects cleanly to outgoing stone aqueducts)
  const pierX = w * 0.32;
  kit.box(0.32, 0.9, 0.36, TRAVERTINE, pierX, 0.06, -d * 0.12);
  kit.box(0.38, 0.08, 0.42, TRAVERTINE_DARK, pierX, 0.94, -d * 0.12);
  kit.box(0.24, 0.05, 0.28, AQUA_WATER, pierX, 1.0, -d * 0.12);

  // Elevated wooden delivery launder (chute) from the top of the wheel to the aqueduct pier
  kit.box(w * 0.46, 0.08, 0.16, TIMBER, 0.1, 0.96, 0.06);
  kit.box(w * 0.42, 0.03, 0.1, AQUA_WATER, 0.1, 1.03, 0.06);

  // Horizontal wooden axle protruding from the millhouse over the flume
  kit.add(
    new THREE.CylinderGeometry(0.055, 0.055, 0.46, 10).rotateX(Math.PI / 2),
    TIMBER_DARK,
    houseX + 0.04,
    0.58,
    flumeZ - 0.18,
  );

  // Animated timber paddle wheel (named 'rotor' so CityRenderer spins it around Z)
  const rotor = new THREE.Group();
  rotor.name = 'rotor';
  rotor.position.set(houseX + 0.04, 0.58, flumeZ);
  const wheelMat = new THREE.MeshStandardMaterial({ color: TIMBER, roughness: 0.85 });
  const rimMat = new THREE.MeshStandardMaterial({ color: TIMBER_DARK, roughness: 0.85 });

  // Double wooden wheel rims
  for (const rz of [-0.07, 0.07]) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.032, 8, 20), rimMat);
    rim.position.z = rz;
    rotor.add(rim);
  }
  // Central hub
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.22, 10).rotateX(Math.PI / 2), rimMat);
  rotor.add(hub);
  // 8 radial spokes
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4;
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.82, 0.04), wheelMat);
    spoke.rotation.z = angle;
    rotor.add(spoke);
  }
  // 12 wooden water-lifting paddles around the rim
  for (let i = 0; i < 12; i++) {
    const angle = (i * Math.PI * 2) / 12;
    const paddle = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.12, 0.2), wheelMat);
    paddle.position.set(Math.cos(angle) * 0.44, Math.sin(angle) * 0.44, 0);
    paddle.rotation.z = angle;
    rotor.add(paddle);
  }
  kit.group.add(rotor);
}

/** Roman Piscina Limaria: terraced travertine settling pools with colonnade. */
function buildRomanSettlingBasin(kit: Kit, w: number, d: number): void {
  kit.box(w * 0.94, 0.06, d * 0.94, TRAVERTINE_DARK, 0, 0.02, 0);
  // Two terraced travertine settling pools
  for (const sx of [-0.23, 0.23]) {
    kit.box(w * 0.4, 0.22, d * 0.62, TRAVERTINE, sx * w, 0.06, 0.08 * d);
    kit.box(w * 0.34, 0.04, d * 0.54, AQUA_WATER, sx * w, 0.26, 0.08 * d);
  }
  // Rear colonnaded Roman portico
  kit.box(w * 0.86, 0.08, d * 0.22, TRAVERTINE_DARK, 0, 0.08, -d * 0.34);
  for (const cx of [-0.36, -0.12, 0.12, 0.36]) {
    kit.cylinder(0.045, 0.055, 0.52, TRAVERTINE, cx * w, 0.16, -d * 0.34);
  }
  kit.box(w * 0.9, 0.09, d * 0.26, TERRACOTTA, 0, 0.68, -d * 0.34);
}

/** Builds a service model centered at (0, 0, 0) in world units. */
export function buildServiceModelMesh(
  type: BuildingType,
  style: CityStyle,
  orientation?: RoadOrientation,
  facing?: WaterfrontFacing,
  drivewayFacing?: DrivewayFacing,
  level = 0,
  flipped = false,
  superyachtAccess = true,
  eraRules?: CultureEraRules,
  cultureId?: string,
): THREE.Group {
  const rules = eraRules ?? resolveTownCulture(cultureId).rules;
  const useRomanWaterWheel = type === BuildingType.WATER_PUMP_STATION && Boolean(rules?.waterWheels);
  const useRomanAqueduct = (type === BuildingType.WATER_TOWER || type === BuildingType.WATER_TREATMENT) && Boolean(rules?.aqueducts);
  const waterfront = isWaterfront(type) || type === BuildingType.TRANS_HARBOR;
  const resolvedFacing: WaterfrontFacing | undefined = facing
    ?? (waterfront ? (orientation === 'NS' ? 'W' : 'N') : undefined);

  const railStation = type === BuildingType.TRANS_TRAIN_STATION
    || type === BuildingType.RAIL_DEPOT
    || type === BuildingType.RAIL_FREIGHT_YARD;
  const def = BUILDING_DEFS[type];
  const { w, d } = (resolvedFacing || railStation || turnsWithLot(type))
    ? def.size : getEffectiveSize(type, orientation);
  const kit = new Kit(style, new THREE.Color(def.color).getHex());
  const dlcModel = createDLCBuildingModel(type, w, d, cultureId);
  const hasDlcOverride = Boolean(getActiveDLCBuildingModel(type, cultureId));
  if (railStation) {
    // Forecourt only: the track row itself is drawn by the railway, so the platform
    // track is the very same track as the line either side of the station.
    kit.box(w, 0.03, d - 1, style.concrete, 0, 0, 0.5);
  } else if (!waterfront && (!OWN_GROUND.has(type) || useRomanWaterWheel || hasDlcOverride)) {
    kit.box(w, 0.03, d, GREEN.has(type) ? style.lawn : style.concrete);
  }
  if (dlcModel) {
    // Pack models front +Z, so a dock's steps and jetties do too, while the sea is at local -Z.
    if (waterfront) dlcModel.rotation.y = Math.PI;
    kit.group.add(dlcModel);
  }
  else if (hasDlcOverride) {
    // Wait for the DLC GLB to finish loading rather than flashing the modern fallback model.
  }
  else if (useRomanWaterWheel) buildRomanWaterWheel(kit, w, d);
  else if (useRomanAqueduct && type === BuildingType.WATER_TOWER) buildRomanCastellumAquae(kit);
  else if (useRomanAqueduct && type === BuildingType.WATER_TREATMENT) buildRomanSettlingBasin(kit, w, d);
  else if (type === BuildingType.WATERFRONT_MARINA) buildMaritimeModel(type, kit, w, d, superyachtAccess);
  else MODELS[type]?.(kit, w, d, level);
  if (!railStation && !hasDlcOverride && !useRomanWaterWheel && !useRomanAqueduct && level > 0) TIERS[type]?.(kit, w, d, level);
  kit.group.rotation.y = serviceModelYaw(type, orientation, facing, drivewayFacing, flipped);
  kit.group.scale.setScalar(CELL_SIZE);
  return kit.group;
}

/** The public door of a model built from a floor plan, turned with the model. */
function planEntrance(building: PlacedBuilding, yaw: number): BuildingEntrance | undefined {
  const plan = FLOOR_PLANS[building.type];
  if (!plan) return undefined;
  const { w, d } = getEffectiveSize(building.type, building.orientation);
  const up = new THREE.Vector3(0, 1, 0);
  const out = new THREE.Vector3(0, 0, 1).applyAxisAngle(up, yaw).round();
  const at = new THREE.Vector3(plan.streetDoor.x, 0, plan.streetDoor.z).applyAxisAngle(up, yaw).addScaledVector(out, 0.028);
  const { label } = BUILDING_DEFS[building.type];
  return {
    key: `${building.id}@${building.position.x},${building.position.z}:door`,
    x: building.position.x + w / 2 + at.x,
    z: building.position.z + d / 2 + at.z,
    // Adding zero turns -0 from a rotation back into 0.
    fx: out.x + 0, fz: out.z + 0,
    label: label.toLowerCase(), name: label, floorPlan: plan,
  };
}

/** What a placed model puts in a walker's way, and its public door if it has one. */
export function modelObstacles(model: THREE.Group): Obstacle[] {
  const aligned = model.userData.roadAlignedObstacles as Obstacle[] | undefined;
  if (aligned) {
    const base = model.position.y / CELL_SIZE;
    return aligned.map(o => ({ ...o, base: (o.base ?? 0) + base,
      ...(o.bottom === undefined ? {} : { bottom: o.bottom + base }) }));
  }
  const boxes: Obstacle[] = [];
  const entrance: BuildingEntrance | undefined = model.userData.entrance;
  if (entrance) boxes.push({ x0: entrance.x, z0: entrance.z, x1: entrance.x, z1: entrance.z, top: 0, entrance });
  const box = new THREE.Box3();
  // The model stands on its pad (see CityRenderer); heights are measured from there.
  const base = model.position.y / CELL_SIZE;
  model.updateMatrixWorld(true);
  model.traverse(child => {
    const parts = child.userData.collisionBoxes as Array<{ x: number; z: number; w: number; d: number; bottom?: number; top: number; walkable?: boolean; slopeLow?: number }> | undefined;
    if (!parts) return;
    for (const part of parts) {
      box.min.set(part.x - part.w / 2, part.bottom ?? 0, part.z - part.d / 2);
      box.max.set(part.x + part.w / 2, part.top, part.z + part.d / 2);
      box.applyMatrix4(child.matrixWorld);
      const direction = part.slopeLow === undefined ? undefined
        : new THREE.Vector3(0, 0, -1).transformDirection(child.matrixWorld).round();
      boxes.push({ x0: box.min.x / CELL_SIZE, z0: box.min.z / CELL_SIZE,
        x1: box.max.x / CELL_SIZE, z1: box.max.z / CELL_SIZE,
        bottom: part.bottom === undefined ? undefined : box.min.y / CELL_SIZE,
        top: box.max.y / CELL_SIZE - base, base,
        walkable: part.walkable,
        slope: direction && { low: part.slopeLow!, dirX: direction.x, dirZ: direction.z } });
    }
  });
  if (model.userData.collisionBoxes && model.name.startsWith('maritime-')) return boxes;
  const pump = model.getObjectByName('forma-pumping-station');
  if (pump) {
    for (const part of pump.userData.collisionParts as PumpCollisionPart[]) {
      box.min.fromArray(part.min);
      box.max.fromArray(part.max);
      box.applyMatrix4(pump.matrixWorld);
      boxes.push({
        x0: box.min.x / CELL_SIZE, z0: box.min.z / CELL_SIZE,
        x1: box.max.x / CELL_SIZE, z1: box.max.z / CELL_SIZE,
        bottom: box.min.y / CELL_SIZE,
        top: box.max.y / CELL_SIZE - base, base,
        walkable: part.name === 'catwalk' || part.name === 'stair_landing' || part.name.startsWith('stair_tread_'),
      });
    }
    return boxes;
  }
  const airport = model.getObjectByName('forma-airport');
  if (airport) {
    for (const part of (airport.userData.collisionParts as AirportCollisionPart[] | undefined) ?? []) {
      box.min.fromArray(part.min);
      box.max.fromArray(part.max);
      box.applyMatrix4(airport.matrixWorld);
      boxes.push({
        x0: box.min.x / CELL_SIZE, z0: box.min.z / CELL_SIZE,
        x1: box.max.x / CELL_SIZE, z1: box.max.z / CELL_SIZE,
        bottom: part.walkable ? undefined : box.min.y / CELL_SIZE,
        top: box.max.y / CELL_SIZE - base, base,
        walkable: part.walkable,
      });
    }
    return boxes;
  }
  const colosseum = model.getObjectByName('dlc-building-colosseum');
  if (colosseum) {
    // Walkable Roman Colosseum: 4 open cardinal tunnels (N/S/E/W) leading into the circular
    // sandy arena (local r < 10.0), ringed by 4 quadrant seating/arcade walls (local r 10.5..18.5).
    const clone = colosseum.children[0];
    if (clone) {
      clone.updateMatrixWorld(true);
      const pushLocal = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, walkable?: boolean) => {
        box.min.set(x0, y0, z0);
        box.max.set(x1, y1, z1);
        box.applyMatrix4(clone.matrixWorld);
        boxes.push({
          x0: box.min.x / CELL_SIZE, z0: box.min.z / CELL_SIZE,
          x1: box.max.x / CELL_SIZE, z1: box.max.z / CELL_SIZE,
          bottom: walkable ? undefined : (y0 > 0.5 ? box.min.y / CELL_SIZE : undefined),
          top: box.max.y / CELL_SIZE - base, base,
          walkable,
        });
      };
      // Walkable arena floor
      pushLocal(-10.0, 0, -10.0, 10.0, 0.08, 10.0, true);
      // 4 quadrant seating walls (5 boxes per quadrant along the ring, clear of |x| < 1.65 and |z| < 1.65 tunnels)
      const segs = 5;
      const gap = 0.24; // keeps the 4 cardinal entrance tunnels (~3.5m wide) completely unobstructed
      for (let q = 0; q < 4; q++) {
        const a0 = q * (Math.PI / 2) + gap;
        const a1 = (q + 1) * (Math.PI / 2) - gap;
        for (let s = 0; s < segs; s++) {
          const a = a0 + ((s + 0.5) / segs) * (a1 - a0);
          const cx = Math.cos(a) * 14.0;
          const cz = Math.sin(a) * 14.0;
          const half = 2.6;
          pushLocal(cx - half, 0, cz - half, cx + half, 11.5, cz + half);
        }
      }
      return boxes;
    }
  }
  const festival = festivalGround(model), laidOut = festival ?? ghatSteps(model);
  if (laidOut) {
    for (const part of festival ? festivalArenaParts() : riverGhatParts()) {
      box.min.fromArray(part.min);
      box.max.fromArray(part.max);
      box.applyMatrix4(laidOut.matrixWorld);
      boxes.push({
        x0: box.min.x / CELL_SIZE, z0: box.min.z / CELL_SIZE,
        x1: box.max.x / CELL_SIZE, z1: box.max.z / CELL_SIZE,
        bottom: part.min[1] > 0 ? box.min.y / CELL_SIZE : undefined,
        top: box.max.y / CELL_SIZE - base, base,
        walkable: part.walkable,
      });
    }
    return boxes;
  }
  const stadium = model.getObjectByName('stadium');
  if (stadium) {
    for (const part of (stadium.userData.collisionParts as StadiumCollisionPart[] | undefined) ?? []) {
      box.min.fromArray(part.min);
      box.max.fromArray(part.max);
      box.applyMatrix4(stadium.matrixWorld);
      const direction = part.slope
        ? new THREE.Vector3(part.slope.dirX, 0, part.slope.dirZ).transformDirection(stadium.matrixWorld).round()
        : undefined;
      boxes.push({
        x0: box.min.x / CELL_SIZE, z0: box.min.z / CELL_SIZE,
        x1: box.max.x / CELL_SIZE, z1: box.max.z / CELL_SIZE,
        bottom: part.min[1] > STADIUM_FLOOR_Y + 0.5 ? box.min.y / CELL_SIZE : undefined,
        top: box.max.y / CELL_SIZE - base, base,
        walkable: part.walkable,
        slope: direction && { low: part.slope!.low * UNITS_PER_METRE, dirX: direction.x + 0, dirZ: direction.z + 0 },
      });
    }
    return boxes;
  }
  model.traverse(child => {
    // Dressing spread over a lot is one mesh, whose bounds would wall off everything between its parts.
    if (!(child instanceof THREE.Mesh) || child.name === 'wake' || child.userData.passable) return;
    box.setFromObject(child);
    if (box.isEmpty()) return;
    const top = box.max.y / CELL_SIZE - base;
    const bottom = box.min.y / CELL_SIZE;
    boxes.push({
      x0: box.min.x / CELL_SIZE, z0: box.min.z / CELL_SIZE,
      x1: box.max.x / CELL_SIZE, z1: box.max.z / CELL_SIZE,
      bottom: bottom > base + STEP_HEIGHT ? bottom : undefined,
      top, base,
      // Aprons, forecourts and kerbs too low to walk into are stood on.
      walkable: top < STEP_HEIGHT || undefined,
    });
  });
  return boxes;
}

export function createServiceModel(
  building: PlacedBuilding,
  style: CityStyle,
  grid?: Grid,
  roads?: RoadMap,
  eraRules?: CultureEraRules,
  cultureId?: string,
): THREE.Group {
  const { w, d } = getEffectiveSize(building.type, building.orientation);
  const facing = grid && (isWaterfront(building.type) || building.type === BuildingType.TRANS_HARBOR)
    ? getWaterfrontFacing(grid, building.position, building.type, building.orientation, true) ?? undefined
    : undefined;
  const drivewayFacing = roads && facesDriveway(building.type)
    ? findDepotDriveway(building, roads).facing
    : undefined;
  const group = buildServiceModelMesh(
    building.type, style, building.orientation, facing, drivewayFacing, building.upgradeLevel ?? 0, building.flipped,
    !grid || hasMarinaSuperyachtAccess(grid, building),
    eraRules,
    cultureId,
  );
  group.position.set((building.position.x + w / 2) * CELL_SIZE, 0, (building.position.z + d / 2) * CELL_SIZE);
  group.userData.entrance = planEntrance(building, group.rotation.y);
  if (roads && canAlignToRoad(building.type)) {
    const raw = modelObstacles(group);
    const door = group.userData.entrance;
    const facing = serviceFront(building, grid, roads)?.front;
    const front = door ? { x: door.fx, z: door.fz } : { x: facing?.[0] ?? 0, z: facing?.[1] ?? 1 };
    const fit = alignModelToRoad(group, { ...building.position, w, d }, roads, front, facesDriveway(building.type));
    if (fit) group.userData.roadAlignedObstacles = raw.map(o => roadFitObstacle(o, fit));
  }
  return group;
}
