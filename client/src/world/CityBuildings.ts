import { polygonBounds } from '@cityzen/shared';
import { parcelOverlay, parcelPad } from './ParcelOverlay.js';
import { parcelObstacle, setParcelFrontages, type ParcelFrame } from './ParcelFrontage.js';
import { MeshBuilder } from './MeshBuilder.js';
import * as THREE from 'three';
import { setStreetFrontages, subdivideFrontage } from './StreetFrontage.js';
import { roadFacingFit, roadFitMatrix, roadFitObstacle, type RoadFit } from './RoadAlignment.js';
import {
  BUILDING_DEFS, BuildingType, CELL_SIZE, DEFAULT_CULTURE_ID, ZoneDensity, buildingFootprint, getEffectiveSize, getZoneColor, getZoneLevelDef,
  isRailTrack, isRoad, isStuntPiece, isCityWall, isUtilityConduit, isZone,
  type CropSeason, type Grid, type HeightField, type PlacedBuilding, type RoadOrientation, type ZoneType,
} from '@cityzen/shared';
import { FarmModels, isFarmModel } from './FarmModels.js';
import type { CultureEraRules } from '@cityzen/shared';
import { getActiveCulture, resolveTownCulture } from '../cart/cultureRegistry.js';
import { JUNIPER_COURT_BUILDING, JUNIPER_COURT_MODEL, JUNIPER_COURT_NAME } from './JuniperCourt.js';
import { chineseCornerDoor, chineseCornerGeometry, chineseCornerHeight, chineseCornerMaterial, layoutChineseCorner, planChineseCorner, type ChineseCornerPlan } from './ChineseCorner.js';
import { CORNER_FRONT, cornerDoor, cornerGeometry, cornerHeight, cornerMaterial, layoutCorner, planCorner, type CornerPlan } from './NewYorkCorner.js';
import { COURTYARD_FLOOR_HEIGHT, COURTYARD_FRONT, COURTYARD_LAWN_DROP as GARDEN_LAWN_DROP, courtyardDoor, courtyardGeometry, courtyardWings, layoutCourtyard, planCourtyard, type CourtyardPlan } from './CourtyardApartments.js';
import { COTTAGE_HEIGHT, cottageGeometry, layoutCottage, planCottage, type CottagePlan } from './GardenCottage.js';
import { GABLE_CREST, gableHouseBounds, gableHouseGeometry, layoutGableHouse, type GableHouseBlock, type GableHouseModule } from './GableHouse.js';
import {
  BUILDING_MODULES, FIRE_STATION_ROOF, FIRE_STATION_WALL, fireStationBounds, fireStationGeometry, fireStationMaterial,
} from './FireStation.js';
import { CORNER_SHOP_HEIGHT, cornerShopGeometry, cornerShopMaterial, layoutCornerShop } from './CornerShop.js';
import {
  COMMERCIAL_BLOCK_HEIGHT, commercialBlockDoor, commercialBlockGeometry, commercialBlockMaterial, layoutCommercialBlock,
} from './CommercialBlock.js';
import { FAR_CHANGE_AT, InstanceDetail, plantGeometry } from './DetailLevels.js';
import { floraFor, loadFlora, METRE, styleIdOf, type FloraModel } from './Flora.js';
import { templatesFor as treeTemplatesFor, treeTrunkGeometry, treeTrunkMaterial, type TreeTemplate } from './TreeModels.js';
import { simplifyBlocks, simplifySolid } from './SimpleMesh.js';
import { layoutSawmill, sawmillGeometry, sawmillMaterial, sawmillYard, type SawmillDesign, type SawmillModule } from './Sawmill.js';
import { layoutWorks, timberLook, worksFamily, worksRoofGeometry, type WorksPart } from './IndustrialWorks.js';
import { layoutRowhouse, planRowhouse, rowhouseHeight, rowhouseMaterial, rowhouseModuleGeometry, type RowhousePlan } from './BrickRowhouse.js';
import { CITY_STYLES, type CityStyle, type CityStyleId } from './CityStyle.js';
import { getBillboardUniforms, MAX_BILLBOARD_SLOTS } from './BillboardAds.js';
import { planEraSites, type EraModel } from './eraSites.js';
import { hasExtraModel } from './ExtraModels.js';
import { isModernSiteGrown, MODERN_MODELS, planModernSites } from './modernSites.js';
import { SIDES, SIDEWALK, WALK_Y, createRoadSurfaceMaterial, indexRoads, isPaved, type RoadMap } from './RoadSurface.js';
import { hasServiceModel } from './ServiceModels.js';
import { isTransportType } from './transportView.js';
import { planFoundationRamp, plinthRect, rampGeometry, rampObstacles, sidewalkInsets, type Foundation, type FoundationRamp } from './FoundationRamps.js';
import { FLOOR_PLANS } from './floorplans/index.js';
import type { FloorPlan, PlanDetail } from './floorplans/FloorPlan.js';
import { ZONE_PLANS, type ZonePlan, type ZoneUse } from './floorplans/zoneShapes.js';
import {
  buildCivicGarageBayMesh,
  drivewayFacingToYaw,
  findDepotDriveway,
  isFleetBuilding,
  type DrivewayFacing,
} from './DepotDriveway.js';
import { ownOpacity } from './Glass.js';
import { STREET_FINISH_GLSL, finishDeclarations, finishUniforms, streetDetail, streetFinishes } from './StreetTextures.js';
import { planStuntRamp, stuntRampFacing, stuntRampHeading, stuntRampMesh, stuntRampObstacle } from './StuntRamps.js';
import { planStuntTrack, stuntTrackMesh, stuntTrackObstacles, StuntTrackMap } from './StuntTrack.js';
import {
  RESIDENTIAL_MODELS,
  availableComplexes,
  getAllDLCZoneModelIds,
  getAllResidentialModelIds,
  getDLCResidentialModelIds,
  getResidentialModelFootprint,
  bringsOwnFront,
  isExclusiveCultureResidentialMode,
  loadResidentialModel,
  onResidentialModelsChanged,
  type ResidentialModel,
  type ResidentialModelId,
} from './ResidentialModels.js';
import { buildPascalExterior, disposePascalExterior } from './PascalExterior.js';
import {
  createHaussmannMaterials, haussmannHeight, layoutHaussmann, loadHaussmannKit,
  type HaussmannDesign, type HaussmannKit,
} from './Haussmann.js';
import type { BuildingTarget, PascalBuilding } from './explore/PascalInterior.js';
import type { Obstacle } from './explore/ObstacleMap.js';
import { getShopInfo, shopKindFor, type ShopKind } from './explore/PlayerWallet.js';

/** Values of the `kind` attribute the facade shader switches on. */
const HOUSE = 0, SHOP = 1, TOWER = 2, WORKS = 3;

/** Third `facade` value for public buildings: ground floor like commerce, but no signs or glass curtain. */
const CIVIC_FACADE = 0.25;

const BUILDING_BASE = 0.03;
const GROW_SECONDS = 0.6;

export interface GridRect {
  x: number;
  z: number;
  w: number;
  d: number;
}

type ResidentialFamily = 'cottage' | 'gable' | 'flat' | 'balcony' | 'cornice' | 'terrace' | 'rowhouse' | 'courtyard' | 'new-york-corner' | 'chinese-corner';
interface ResidentialDesign {
  family: ResidentialFamily;
  /** Index into SIDES: east, south, west, north. */
  facing: number;
}

interface LiveDesign {
  building: PascalBuilding;
  models: ResidentialModel[];
}

/** One rectangle of a shaped building, in the world. */
interface Block {
  x: number;
  z: number;
  w: number;
  d: number;
  /** Reaches the front of the plot, so it may carry balconies. */
  front: boolean;
  /** Where the door sits across this block's frontage, for the block that has it. */
  door?: number;
  /** Set where the blocks of one building differ in these. */
  h?: number;
  roof?: number;
  color?: number;
  roofColor?: number;
}

/**
 * Picks which side (index into SIDES: E=0, S=1, W=2, N=3) a shop lot at (x, z, w, d)
 * should face so that shops always face a road:
 * 1. Directly adjacent paved roads (preferring the side with the widest road frontage).
 * 2. Directly adjacent unpaved/highway roads (preferring the widest road frontage).
 * 3. Nearest road tile anywhere in `roads` (preferring paved on a tie), facing toward it.
 */
export function shopRoadFacing(
  x: number, z: number, w: number, d: number, roads: RoadMap, roll: number,
): number {
  const countAdjacent = (match: (type: BuildingType | undefined) => boolean): number[] =>
    SIDES.map(([dx, dz]) => {
      let count = 0;
      if (dx !== 0) {
        const rx = dx > 0 ? x + w : x - 1;
        for (let k = 0; k < d; k++) if (match(roads.get(`${rx},${z + k}`)?.type)) count++;
      } else {
        const rz = dz > 0 ? z + d : z - 1;
        for (let i = 0; i < w; i++) if (match(roads.get(`${x + i},${rz}`)?.type)) count++;
      }
      return count;
    });

  const pickBest = (counts: number[]): number | null => {
    const best = Math.max(...counts);
    if (best <= 0) return null;
    const tied = counts.flatMap((c, side) => c === best ? [side] : []);
    return tied[Math.floor(roll * tied.length) % tied.length];
  };

  const pavedSide = pickBest(countAdjacent(isPaved));
  if (pavedSide !== null) return pavedSide;

  const anyRoadSide = pickBest(countAdjacent(type => type !== undefined));
  if (anyRoadSide !== null) return anyRoadSide;

  const cx = x + w / 2, cz = z + d / 2;
  let bestDist = Infinity;
  let bestPaved = false;
  let bestDx = 0, bestDz = 1;
  for (const tile of roads.values()) {
    const dx = tile.x + 0.5 - cx;
    const dz = tile.z + 0.5 - cz;
    const dist = dx * dx + dz * dz;
    const paved = isPaved(tile.type);
    if (dist < bestDist - 1e-6 || (Math.abs(dist - bestDist) <= 1e-6 && paved && !bestPaved)) {
      bestDist = dist;
      bestPaved = paved;
      bestDx = dx;
      bestDz = dz;
    }
  }
  if (bestDist < Infinity) {
    if (Math.abs(bestDx) >= Math.abs(bestDz)) return bestDx >= 0 ? 0 : 2;
    return bestDz >= 0 ? 1 : 3;
  }
  return 1;
}

/** Shaped lots as a share of those that could take a shape. */
const L_SHARE = 0.22, U_SHARE = 0.12;

/** Lays a plan's wings over a w × d footprint centred on x, z, turned to face its street. */
function shapeBlocks({ plan }: ZonePlan, x: number, z: number, w: number, d: number, facing: number) {
  const [fx, fz] = SIDES[facing];
  const span = fx ? d : w, depth = fx ? w : d;
  const xs = plan.wings.flatMap(r => [r.x0, r.x1]), zs = plan.wings.flatMap(r => [r.z0, r.z1]);
  const left = Math.min(...xs), back = Math.min(...zs);
  const width = Math.max(...xs) - left, length = Math.max(...zs) - back;
  /** Across the frontage, and outward towards the street, from the middle of the footprint. */
  const across = (px: number) => ((px - left) / width - 0.5) * span;
  const outward = (pz: number) => ((pz - back) / length - 0.5) * depth;
  const at = (a: number, o: number): [number, number] => [x + fx * o + fz * a, z + fz * o - fx * a];
  const door = plan.streetDoor;
  const blocks = plan.wings.map((wing): Block => {
    const a0 = across(wing.x0), a1 = across(wing.x1), o0 = outward(wing.z0), o1 = outward(wing.z1);
    const [bx, bz] = at((a0 + a1) / 2, (o0 + o1) / 2);
    const carries = door.x > wing.x0 && door.x < wing.x1 && Math.abs(door.z - wing.z1) < 1e-6;
    return {
      x: bx, z: bz, w: fx ? o1 - o0 : a1 - a0, d: fx ? a1 - a0 : o1 - o0,
      front: Math.abs(o1 - depth / 2) < 1e-6,
      // The frontage measures across the opposite way to the plan.
      door: carries ? (a0 + a1) / 2 - across(door.x) : undefined,
    };
  }).sort((a, b) => Number(b.door !== undefined) - Number(a.door !== undefined));
  const [dx, dz] = at(across(door.x), depth / 2);
  return { blocks, door: { x: dx, z: dz, fx, fz, width: door.width / width * span } };
}

interface Unit {
  parcelFrame?: ParcelFrame;
  roadFit?: RoadFit;
  frontFacing?: number;
  key: string;
  /** Its imported model is still being fetched: the site is held, with nothing drawn on it. */
  awaitingModel?: boolean;
  lotId?: string;
  liveDesign?: LiveDesign;
  doorOffset?: number;
  pascalTarget?: BuildingTarget;
  kind: number;
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  wall: number;
  seed: number;
  residential?: ResidentialDesign;
  chineseCorner?: { design: ChineseCornerPlan; stage: number };
  corner?: { design: CornerPlan; stage: number; side: number };
  /** `plants`: its garden trees and hedges are the city's plant models, which the kit's own stand in for until they load. */
  courtyard?: { design: CourtyardPlan; stage: number; plants: boolean };
  cottage?: { design: CottagePlan; stage: number };
  rowhouse?: { design: RowhousePlan; stage: number };
  /** Keeps advertising screens and curtain-wall glazing off the facade. */
  civic?: boolean;
  bareRoof?: boolean;
  /** Windowless ornament placed in the world, carried by one unit of its building. */
  details?: PlanDetail[];
  /** Blocks of an L or U shaped lot, whose first carries the door, or of a works. Without them the unit is one block. */
  blocks?: Block[];
  /** Everything drawn of an industrial building, unless it is a plain box. */
  works?: WorksPart[];
  /** Public door of a building with a floor plan; `fx, fz` is its outward normal. */
  planDoor?: { x: number; z: number; fx: number; fz: number; width: number; plan: FloorPlan; name: string };
  importedResidential?: ResidentialModelId;
  /** The way the imported model looks. Content packs also put them on lots with no residential design. */
  importedFacing?: number;
  /** Roof colour that tells a public building from the rest. */
  accent?: number;
  /** Grid footprint for zone units so placement hover can temporarily clear them. */
  cells?: GridRect;
  /** A Paris apartment block from the module kit, in place of the box tower. */
  haussmann?: { design: HaussmannDesign; facing: number; streets: number[] };
  /** What a shop sells, and the side its door is on. */
  shop?: { kind: ShopKind; facing: number };
  /** A first-level low-density shop, drawn as its own model (see CornerShop). */
  cornerShop?: boolean;
  /**
   * Drawn from the fire station's model in place of this block; the block still gives collision, the
   * door and the view from afar. The first block of a lot says where the whole model stands.
   */
  fireStation?: { at?: { x: number; z: number; yaw: number } };
  /** A first-level medium-density shop block, drawn as its own model (see CommercialBlock). */
  commercialBlock?: boolean;
  /** A first-level low-density sawmill, drawn as its own model (see Sawmill); `works` then only holds what blocks the way. */
  sawmill?: SawmillDesign;
  /** Cells of the whole building this unit belongs to, which share one pad on raised ground. */
  site?: GridRect & Pick<Foundation, 'front' | 'driveway'>;
  /** World y of the building's pad: every part of the unit stands on it. */
  groundY?: number;
}

interface Part {
  mesh: THREE.InstancedMesh;
  index: number;
  unit: Unit;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  /** Full-size world matrix of a kit module; growth then scales it up from the ground. */
  matrix?: THREE.Matrix4;
  /** The facade shader's kind and facade type, where they are not the unit's. */
  facade?: readonly [kind: number, type: number];
}

function roofHeight(unit: Unit, width: number, depth: number, block?: Block): number {
  if (block?.roof !== undefined) return block.roof;
  if (unit.liveDesign || unit.haussmann || unit.rowhouse || unit.cottage || unit.corner || unit.chineseCorner) return 0;
  if (unit.kind === HOUSE && unit.importedResidential) return 0.05; // The model's height includes its roof.
  if (unit.kind === HOUSE) return unit.residential?.family === 'flat' ? 0.09
    : Math.min(width, depth) * 0.46 + (unit.residential?.family === 'gable' ? GABLE_CREST : 0);
  return unit.residential ? 0.18 : 0.12;
}

/** A part before it has a place in a mesh. Without a colour it keeps its material's. */
type Draft = Omit<Part, 'mesh' | 'index'> & { color?: number };

/** How to make what a batch's mesh is drawn with. */
interface BatchLook {
  /** With `perPart`, made again for every change of parts, of which it holds something. */
  geometry(parts: readonly Draft[]): THREE.BufferGeometry;
  material(): THREE.Material;
  perPart?: boolean;
  /**
   * The geometry at levels 1 and 2, for batches drawn as detailed as they look,
   * from the batch's own. Null draws nothing; the geometry given draws it as near.
   */
  simpler?(geometry: THREE.BufferGeometry): Array<THREE.BufferGeometry | null>;
  /** How large each part counts as when choosing its level; a cell without it. */
  detailSize?(geometry: THREE.BufferGeometry): number;
  /** When each level after 0 begins (DetailLevels), with as many levels in `simpler`; levels 1 and 2 without it. */
  detailChangeAt?: readonly number[];
}

/** Like parts of many buildings, drawn together; the mesh's name is the batch's. */
interface Batch {
  mesh: THREE.InstancedMesh;
  /** By index in the mesh. */
  parts: Part[];
  look: BatchLook;
}

/** Finest detail kept at levels 1, 2 and 3 for imported residential GLB parts (unit-normalized). */
const RESIDENTIAL_LOD_STEPS = [0.025, 0.06, 0.14];
const residentialLodCache = new WeakMap<THREE.BufferGeometry, Array<THREE.BufferGeometry | null>>();

function residentialModelLevels(source: THREE.BufferGeometry): Pick<BatchLook, 'simpler' | 'detailChangeAt'> {
  return {
    detailChangeAt: FAR_CHANGE_AT,
    simpler: batchGeometry => {
      let cached = residentialLodCache.get(source);
      if (!cached) {
        cached = RESIDENTIAL_LOD_STEPS.map(step => simplifySolid(source, step));
        residentialLodCache.set(source, cached);
      }
      return cached.map(geo => (geo === source ? batchGeometry : geo ? geo.clone() : null));
    },
  };
}

/**
 * Finest detail kept at levels 1, 2 and 3, as a share of a module's size:
 * about a pixel and a half where each level begins (FAR_CHANGE_AT: the module
 * 5%, 2% and 0.6% of the view's height), and less beyond.
 */
const KIT_LEVEL_STEPS = [0.03, 0.08, 0.27];
/** Modules smaller than this share of a cell, such as air conditioners and shutters, are left out at level 3. */
const KIT_SMALL = 0.25;

/**
 * A kit module's levels 1 and 2, and the size it counts as in choosing them:
 * its own up to a cell, so a small air conditioner is drawn simpler sooner
 * than a whole wall. Its parts' matrices say how large a unit of the module is along each
 * of its axes; the largest, so no part loses more than it should.
 */
function kitLevels(drafts: readonly Draft[]): Pick<BatchLook, 'simpler' | 'detailSize' | 'detailChangeAt'> {
  const scale = new THREE.Vector3();
  const axis = new THREE.Vector3();
  for (const { matrix } of drafts) {
    if (!matrix) continue;
    for (let i = 0; i < 3; i++) scale.setComponent(i, Math.max(scale.getComponent(i), axis.setFromMatrixColumn(matrix, i).length()));
  }
  if (!(scale.x > 0 && scale.y > 0 && scale.z > 0)) return {};
  const sizes = new WeakMap<THREE.BufferGeometry, number>();
  const detailSize = (geometry: THREE.BufferGeometry) => {
    let size = sizes.get(geometry);
    if (size === undefined) {
      geometry.computeBoundingBox();
      const extent = geometry.boundingBox!.getSize(new THREE.Vector3()).multiply(scale);
      // Never below a sliver of a cell, so a flat or empty module still has a size; never above a
      // cell, so the large ones are drawn simpler as soon as whole buildings are.
      sizes.set(geometry, size = THREE.MathUtils.clamp(Math.max(extent.x, extent.y, extent.z), 0.02 * CELL_SIZE, CELL_SIZE));
    }
    return size;
  };
  return {
    detailSize,
    detailChangeAt: FAR_CHANGE_AT,
    simpler: geometry => {
      const size = detailSize(geometry);
      return KIT_LEVEL_STEPS.map((share, i) => i === 2 && size < KIT_SMALL * CELL_SIZE ? null
        : simplifyBlocks(geometry, new THREE.Vector3(share * size / scale.x, share * size / scale.y, share * size / scale.z)));
    },
  };
}

/** Whether two plans are the same throughout. Models and the like are the same only if they are one object. */
function samePlan(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  const kind = Object.getPrototypeOf(a);
  if (kind !== Object.getPrototypeOf(b) || (kind !== Object.prototype && kind !== Array.prototype)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length
    && keys.every(key => Object.hasOwn(b, key) && samePlan((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
}

type RoofDraft = Draft & { color: number };
interface RoofLists {
  part: (list: RoofDraft[], y: number, w: number, h: number, d: number, color: number, x?: number, z?: number) => void;
  slabs: RoofDraft[];
  stacks: RoofDraft[];
  kit: RoofDraft[];
  drums: RoofDraft[];
  caps: RoofDraft[];
}

export interface CityBuildingsOptions {
  style: CityStyle;
  /** Multiplier on building heights. */
  skyline: number;
  featuredApartment?: boolean;
  /** Outward direction of a service model's front (driveway or door), for the ramp up its plinth. */
  modelFront?: (building: PlacedBuilding) => Pick<Foundation, 'front' | 'driveway'> | undefined;
  /** The town's ground; buildings stand on flat pads with foundations below. Flat without it. */
  ground?: HeightField | null;
  grid?: Grid;
  cropSeason?: CropSeason;
  constructionCells?: ReadonlySet<string>;
  eraRules?: CultureEraRules;
  /** The active culture without it; BASE_GAME_ONLY keeps DLC models out. */
  cultureId?: string;
  /** Lay out a pack's buildings before their models have been fetched. */
  assumeModels?: boolean;
  /** Set to false to leave out the zone overlay, which is hidden until zones are highlighted. */
  zoneTints?: boolean;
}

/** One block of a building seen from afar, in cells: walls from `base`, then a roof `roof` high. */
export interface Massing {
  parcelFrame?: ParcelFrame;
  oriented?: Obstacle['oriented'];
  streetCurve?: Obstacle['streetCurve'];
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  base: number;
  wall: number;
  roof: number;
  /** A house's hipped roof rather than a flat one. */
  hip: boolean;
  color: number;
  roofColor: number;
  /** The facade shader's kind, seed and facade type (see createFacadeMaterial). */
  kind: number;
  seed: number;
  facade: number;
}

/** Height of the zone colours above the ground: just clear of the sidewalks. */
export const ZONE_TINT_LIFT = WALK_Y + 0.015;
/** Foundations stop just under the ground so their bottom edge never shows. */
const FOUNDATION_SINK = 0.04;
/** A pad less than this above the lowest ground under it needs no foundation. */
const FOUNDATION_MIN = 0.005;

/**
 * One coloured square per lot, laid on the ground: split into a 2×2 grid so
 * it follows the cell's corners on raised ground, `lift` above it.
 */
function drapedLotGeometry(lots: PlacedBuilding[], size: number, lift: number, ground: HeightField | null | undefined): THREE.BufferGeometry {
  const steps = 2;
  const perLot = (steps + 1) * (steps + 1);
  const positions = new Float32Array(lots.length * perLot * 3);
  const colors = new Float32Array(lots.length * perLot * 3);
  const indices: number[] = [];
  const color = new THREE.Color();
  lots.forEach((lot, l) => {
    color.set(getZoneColor(lot.type as ZoneType, lot.density));
    const cx = (lot.position.x + 0.5) * CELL_SIZE;
    const cz = (lot.position.z + 0.5) * CELL_SIZE;
    const base = l * perLot;
    for (let j = 0; j <= steps; j++) {
      for (let i = 0; i <= steps; i++) {
        const x = cx + (i / steps - 0.5) * size;
        const z = cz + (j / steps - 0.5) * size;
        const v = base + j * (steps + 1) + i;
        positions.set([x, (ground ? ground.heightAt(x / CELL_SIZE, z / CELL_SIZE) : 0) + lift, z], v * 3);
        colors.set([color.r, color.g, color.b], v * 3);
        if (i < steps && j < steps) {
          const a = v, b = v + 1, c = v + steps + 1, d = v + steps + 2;
          indices.push(a, c, b, b, c, d);
        }
      }
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * The imported complex a medium-density lot may anchor: two lots in five, as before the brick corner block
 * joined the other two, which gives up a third of their sites to it rather than taking any from the courtyards.
 */
function complexCandidate(x: number, z: number, cultureId?: string): ResidentialModelId | undefined {
  const dlcIds = getDLCResidentialModelIds(cultureId, 'residential', ZoneDensity.MEDIUM);
  const pick = Math.floor(hash(x, z, 43) * 5);
  if (pick > 1) return undefined;
  if (dlcIds.length > 0) {
    const pool: ResidentialModelId[] = isExclusiveCultureResidentialMode()
      ? dlcIds
      : [...availableComplexes(), ...dlcIds];
    return pool[Math.floor(hash(x, z, 44) * pool.length)];
  }
  const id = hash(x, z, 44) < 1 / 3 ? 'brick-block' : RESIDENTIAL_MODELS[pick];
  // A complex whose pack is not mounted leaves its site to ordinary homes.
  return availableComplexes().includes(id) ? id : undefined;
}

/** Height in cells of the tallest imported complex, the brick block. */
const COMPLEX_HEIGHT = 1.5;

/** The pack models that stand in for every building of a zone, if the active culture has any (see planEraSites). */
function eraModelIds(type: BuildingType, density: ZoneDensity, cultureId?: string): string[] {
  if (type === BuildingType.ZONE_RESIDENTIAL) {
    return isExclusiveCultureResidentialMode() ? getDLCResidentialModelIds(cultureId, 'residential', density) : [];
  }
  if (type === BuildingType.ZONE_COMMERCIAL) return getDLCResidentialModelIds(cultureId, 'commercial', density);
  if (type === BuildingType.ZONE_INDUSTRIAL) return getDLCResidentialModelIds(cultureId, 'industrial', density);
  return [];
}

function hash(x: number, z: number, salt = 0): number {
  let h = Math.imul(x + 11, 374761393) ^ Math.imul(z + 7, 668265263) ^ Math.imul(salt + 1, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const pick = (colors: readonly number[], roll: number) => colors[Math.floor(roll * colors.length) % colors.length];

/** Overshoots slightly past 1 before settling, giving new buildings a little bounce. */
function easeOutBack(t: number): number {
  const c1 = 1.70158;
  return 1 + (c1 + 1) * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

/**
 * Walls with rows of windows sized in world units, whatever the box's scale,
 * after citygen's facade shader (MIT, see THIRD_PARTY_NOTICES.md). Shops get a
 * glazed ground floor, works get strip windows, and windows light up at night.
 *
 * Glass is smooth and mirrors a made-up surrounding: sky, a ragged skyline of
 * neighbouring buildings (their windows lit at night) and the street. No two
 * panes sit quite in one plane, so each mirrors a slightly different piece of
 * it. The reflection goes in as three's environment light, so fresnel and the
 * sun's (shadowed) glint come out of the standard lighting. After
 * manhattan-free-roam (MIT, see THIRD_PARTY_NOTICES.md).
 */
export function createFacadeMaterial(night: { value: number }): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0.04 });
  const finishes = streetFinishes();
  const billboardUniforms = getBillboardUniforms();
  material.customProgramCacheKey = () => 'cityzen-facade-v8';
  const varyings = `#include <common>
    varying vec3 vFacade;
    varying vec3 vFacadeNormal;
    varying vec3 vFacadeSize;
    varying vec3 vFacadeInfo;`;
  material.onBeforeCompile = (shader) => {
    Object.assign(
      shader.uniforms,
      { uNight: night, streetDetail },
      billboardUniforms,
      finishUniforms('bldgPlaster', finishes?.plaster),
      finishUniforms('bldgStone', finishes?.stone),
    );
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `${varyings}\nattribute vec3 facade;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vFacadeSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vFacade = position * vFacadeSize;
        vFacadeNormal = normal;
        vFacadeInfo = facade;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `${varyings}
        uniform float uNight;
        uniform sampler2D uBillboardAtlas;
        uniform vec2 uBillboardGrid;
        uniform float uBillboardCount;
        uniform float uBillboardsEnabled;
        uniform float uBillboardAspects[${MAX_BILLBOARD_SLOTS}];
        ${finishDeclarations('bldgPlaster')}
        ${finishDeclarations('bldgStone')}
        ${STREET_FINISH_GLSL}
        Finish bldgFinish;
        FinishPlace bldgPlace;
        float bldgFinishShare;
        vec3 facadeLit;
        float facadeGlass;
        vec2 facadePane;
        vec3 facadeBillboard;
        float facadeHash(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        vec3 billboardPalette(float idx) {
          float m = mod(floor(idx), 6.0);
          if (m < 0.5) return vec3(0.06, 0.72, 1.0);   // electric cyan
          if (m < 1.5) return vec3(1.0, 0.16, 0.48);   // Times Square magenta
          if (m < 2.5) return vec3(1.0, 0.45, 0.05);   // vibrant orange
          if (m < 3.5) return vec3(0.16, 0.36, 1.0);   // cobalt blue
          if (m < 4.5) return vec3(0.98, 0.82, 0.12);  // bright gold
          return vec3(0.62, 0.24, 1.0);                // neon violet
        }
        // Fast sky/horizon/street glass reflection (linear colour).
        vec3 facadeReflection(vec3 r, float seed) {
          float elev = r.y;
          vec3 horizon = mix(vec3(0.74, 0.84, 0.95), vec3(0.018, 0.024, 0.055), uNight);
          vec3 zenith = mix(vec3(0.14, 0.40, 0.86), vec3(0.004, 0.008, 0.022), uNight);
          vec3 sky = mix(horizon, zenith, smoothstep(0.0, 0.72, elev));
          float band = smoothstep(0.06, 0.42, elev) * (1.0 - uNight);
          float cloud = 0.5 + 0.5 * sin(r.x * 4.5 + seed * 12.0) * cos(r.z * 4.0 - seed * 7.0);
          sky = mix(sky, vec3(0.95, 0.97, 1.0), smoothstep(0.62, 0.92, cloud) * band * 0.35);
          // Warm/cool urban horizon band and dark street below
          vec3 urban = mix(vec3(0.18, 0.21, 0.26), vec3(0.03, 0.035, 0.055), uNight);
          vec3 street = mix(vec3(0.09, 0.10, 0.12), vec3(0.008, 0.01, 0.016), uNight);
          vec3 lower = mix(urban, street, smoothstep(-0.08, -0.55, elev));
          return mix(lower, sky, smoothstep(-0.04, 0.14, elev));
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        facadeLit = vec3(0.0);
        facadeGlass = 0.0;
        facadePane = vec2(0.0);
        facadeBillboard = vec3(0.0);
        bldgFinish = NO_FINISH;
        bldgFinishShare = 0.0;
        bool bldgUseStone = false;
        if (streetDetail > 0.5) {
          bool bldgRoof = abs(vFacadeNormal.y) >= 0.5;
          float bKind = vFacadeInfo.x;
          float bSeed = vFacadeInfo.y;
          // Stone/cladding panels on commercial, downtown, industrial and select residential; plaster on the rest and roofs.
          bldgUseStone = !bldgRoof && (bKind > 1.5 || (bKind > 0.5 && bSeed < 0.6) || (bKind < 0.5 && bSeed >= 0.65));
          vec2 bCoord = bldgRoof
            ? vFacade.xz
            : vec2(abs(vFacadeNormal.x) > 0.5 ? vFacade.z : vFacade.x, vFacade.y);
          bldgPlace = finishPlace(bCoord * (bldgUseStone ? 5.0 : 5.5));
          bldgFinishShare = finishNear(bldgPlace);
        }
        if (abs(vFacadeNormal.y) >= 0.5) {
          if (bldgFinishShare > 0.0) {
            bldgFinish = finishAt(bldgPlasterColor, bldgPlasterNormal, bldgPlasterRough, bldgPlace, false);
            diffuseColor.rgb *= mix(vec3(1.0), bldgFinish.detail, bldgFinishShare * 0.75);
          }
        } else {
          bool side = abs(vFacadeNormal.x) > 0.5;
          float span = side ? vFacadeSize.z : vFacadeSize.x;
          float along = (side ? vFacade.z : vFacade.x) + span * 0.5;
          float kind = vFacadeInfo.x;
          float seed = vFacadeInfo.y;
          float pitch = kind > 2.5 ? 0.34 : kind > 1.5 ? 0.2 : 0.22;
          float floorHeight = kind < 0.5 ? 0.34 : kind > 2.5 ? 0.42 : 0.3;
          // Whole windows only: stretch the spacing to fit the wall.
          float columns = max(1.0, floor(span / pitch + 0.25));
          float floors = max(1.0, floor(vFacadeSize.y / floorHeight + 0.2));
          float u = along / span * columns;
          float v = vFacade.y / vFacadeSize.y * floors;
          float fu = fract(u);
          float fv = fract(v);
          bool ground = v < 1.0;

          // Times Square-style glowing LED billboards on select commercial / downtown facades
          float faceSignSeed = facadeHash(vec2(floor(seed * 97.0), side ? 3.0 : 7.0));
          float billboardTop = min(floors - 0.35, kind > 1.5 ? 6.5 : 3.6);
          bool hasBillboard = uBillboardsEnabled > 0.5 && vFacadeInfo.z < 0.1 && (kind > 0.5 && kind < 2.5) && floors >= 2.5 && span >= 0.48
            && faceSignSeed > 0.62 && v >= 1.05 && v < billboardTop
            && along > 0.04 && along < span - 0.04;

          if (hasBillboard) {
            bldgFinishShare = 0.0;
            // Split billboard zone into 1..3 bold adjacent LED screen panels
            float panelCols = span > 1.1 ? 3.0 : (span > 0.7 ? 2.0 : 1.0);
            float panelRows = kind > 1.5 ? 2.0 : 1.0;
            float billboardSpan = max(span - 0.08, 0.01);
            float billboardVRange = max(billboardTop - 1.05, 0.5);
            float pu = (along - 0.04) / billboardSpan * panelCols;
            float pv = (v - 1.05) / billboardVRange;
            float pfu = fract(pu);
            float pfv = fract(pv * panelRows);
            vec2 panelId = vec2(floor(pu) + floor(seed * 53.0), floor(pv * panelRows) + (side ? 11.0 : 0.0));
            bool bezel = pfu < 0.045 || pfu > 0.955 || pfv < 0.055 || pfv > 0.945;
            if (bezel) {
              diffuseColor.rgb = vec3(0.05, 0.06, 0.08);
            } else if (uBillboardCount > 0.5) {
              float adSlot = floor(facadeHash(panelId + vec2(3.7, 9.1)) * uBillboardCount);
              int slotIdx = int(clamp(adSlot, 0.0, float(${MAX_BILLBOARD_SLOTS - 1})));
              float imgAspect = max(uBillboardAspects[slotIdx], 0.1);
              float panelWorldW = (billboardSpan / panelCols) * 0.91;
              float panelWorldH = (billboardVRange / panelRows) * (vFacadeSize.y / max(floors, 1.0)) * 0.89;
              float panelAspect = panelWorldW / max(panelWorldH, 0.001);

              float nu = (pfu - 0.045) / 0.91;
              float nv = (pfv - 0.055) / 0.89;
              bool flipU = side ? (vFacadeNormal.x > 0.0) : (vFacadeNormal.z < 0.0);
              if (flipU) nu = 1.0 - nu;

              // Cover-crop (object-fit: cover) so ads never stretch on portrait or landscape panels
              vec2 cropUv = vec2(nu, nv);
              if (panelAspect > imgAspect) {
                float scaleY = imgAspect / max(panelAspect, 0.001);
                cropUv.y = (cropUv.y - 0.5) * scaleY + 0.5;
              } else {
                float scaleX = panelAspect / max(imgAspect, 0.001);
                cropUv.x = (cropUv.x - 0.5) * scaleX + 0.5;
              }
              cropUv = clamp(cropUv, vec2(0.004), vec2(0.996));

              float aCols = max(uBillboardGrid.x, 1.0);
              float aRows = max(uBillboardGrid.y, 1.0);
              float aCol = mod(adSlot, aCols);
              float aRow = floor(adSlot / aCols);
              vec2 atlasUv = vec2(
                (aCol + cropUv.x) / aCols,
                1.0 - (aRow + 1.0 - cropUv.y) / aRows
              );
              vec3 graphic = texture2D(uBillboardAtlas, atlasUv).rgb;
              float led = 0.94 + 0.06 * step(0.16, fract(pfu * 48.0)) * step(0.16, fract(pfv * 36.0));
              diffuseColor.rgb = graphic * 0.35;
              facadeBillboard = graphic * led * mix(0.68, 0.92, uNight);
              facadeGlass = 0.22;
            } else {
              float style = facadeHash(panelId);
              vec3 c1 = billboardPalette(style * 6.0);
              vec3 c2 = billboardPalette(style * 6.0 + 2.0 + floor(facadeHash(panelId + 4.1) * 3.0));
              vec3 c3 = vec3(0.86, 0.89, 0.94);
              vec3 graphic = c1;
              if (style < 0.33) {
                // Bold horizontal neon stripes + bright headline band
                float stripe = step(0.5, fract(pfv * 6.0));
                graphic = mix(c1, c2, stripe);
                if (pfv > 0.28 && pfv < 0.62 && pfu > 0.14 && pfu < 0.86) graphic = mix(c3, c2, 0.25);
              } else if (style < 0.66) {
                // Framed poster with bold geometric centre block and accent border
                bool inner = pfu > 0.14 && pfu < 0.86 && pfv > 0.18 && pfv < 0.82;
                bool banner = pfv < 0.30 && pfu > 0.12 && pfu < 0.88;
                graphic = banner ? c2 : (inner ? c1 : mix(c2, c3, 0.35));
                if (inner && pfv > 0.42 && pfv < 0.58) graphic = c3;
              } else {
                // Diagonal color-block graphic
                float diag = step(0.0, (pfu - 0.5) + (pfv - 0.5) * 0.85);
                graphic = mix(c1, c2, diag);
                if (length(vec2(pfu - 0.5, (pfv - 0.5) * 1.2)) < 0.24) graphic = c3;
              }
              // Subtle LED pixel matrix scanlines
              float led = 0.90 + 0.10 * step(0.18, fract(pfu * 24.0)) * step(0.18, fract(pfv * 18.0));
              diffuseColor.rgb = graphic * 0.22;
              facadeBillboard = graphic * led * mix(0.36, 0.52, uNight);
              facadeGlass = 0.25;
            }
          } else {
            bool glass = fu > 0.22 && fu < 0.78 && fv > 0.28 && fv < 0.80;
            bool frame = !glass && fu > 0.17 && fu < 0.83 && fv > 0.23 && fv < 0.85;
            if (kind > 2.5) {
              glass = fv > 0.48 && fv < 0.76 && fu > 0.06 && fu < 0.94;
              frame = false;
            }
            if (vFacadeInfo.z < 0.5 && kind > 0.5 && kind < 2.5 && ground) {
              glass = fu > 0.07 && fu < 0.93 && fv > 0.06 && fv < 0.70;
              frame = false;
            }
            // Glass curtain-wall towers for tall modern skyscrapers
            bool curtain = vFacadeInfo.z < 0.1 && kind > 1.5 && kind < 2.5 && seed > 0.52 && !ground;
            if (curtain) {
              glass = fu > 0.07 && fu < 0.93 && fv > 0.14 && fv < 0.94;
              frame = !glass;
            }
            vec3 wall = diffuseColor.rgb;
            if (glass) {
              bldgFinishShare = 0.0;
              bool isShop = vFacadeInfo.z < 0.5 && kind > 0.5 && kind < 2.5 && ground;
              // Local [0..1] pane coordinates for recessed interior lighting and curtains/displays
              vec2 paneUv = isShop
                ? vec2((fu - 0.07) / 0.86, (fv - 0.06) / 0.64)
                : curtain
                  ? vec2((fu - 0.07) / 0.86, (fv - 0.14) / 0.80)
                  : kind > 2.5
                    ? vec2((fu - 0.06) / 0.88, (fv - 0.48) / 0.28)
                    : vec2((fu - 0.22) / 0.56, (fv - 0.28) / 0.52);
              paneUv = clamp(paneUv, 0.0, 1.0);
              facadeGlass = curtain ? 1.0 : 0.78;
              facadePane = vec2(floor(u), floor(v)) + (side ? vec2(0.5, 0.0) : vec2(0.0));
              float paneVar = facadeHash(facadePane + seed * 19.0);
              vec3 pane = mix(vec3(0.06, 0.11, 0.18), vec3(0.18, 0.28, 0.38), paneVar);
              // Subtle interior blind / top shadow inside each window recess
              float recess = mix(0.68, 1.0, smoothstep(0.80, 0.55, fv));
              diffuseColor.rgb = mix(wall, pane * recess, curtain ? 0.92 : 0.88);
              float roll = fract(sin(dot(vec2(floor(u), floor(v)) + seed * 71.0 + (side ? 13.0 : 0.0), vec2(12.9898, 78.233))) * 43758.5453);
              float litChance = isShop ? 0.78 : (curtain ? 0.38 : 0.42);
              if (roll < litChance) {
                float roomVar = facadeHash(facadePane + seed * 43.0 + 3.7);
                float tempRoll = facadeHash(facadePane + seed * 89.0 + 11.3);
                // Recessed edge vignette so glow clearly emanates from inside behind the frame
                float edgeX = smoothstep(0.0, 0.16, paneUv.x) * smoothstep(1.0, 0.84, paneUv.x);
                float edgeY = smoothstep(0.0, 0.14, paneUv.y) * smoothstep(1.0, 0.88, paneUv.y);
                float inside = mix(0.45, 1.0, edgeX * edgeY);
                if (isShop) {
                  // Shop interior: warm overhead lights under a darkened awning/transom, with display silhouettes below
                  float topLintel = smoothstep(1.0, 0.76, paneUv.y);
                  float ceilingGlow = mix(0.48, 1.0, smoothstep(0.08, 0.74, paneUv.y)) * mix(0.58, 1.0, topLintel);
                  // Subtle vertical window divider and transom mullion
                  float mullion = smoothstep(0.012, 0.026, abs(paneUv.x - 0.5)) * smoothstep(0.015, 0.032, abs(paneUv.y - 0.80));
                  // Interior display / counter silhouettes along the lower back of the shop
                  float colId = floor(paneUv.x * 5.0);
                  float dispH = 0.16 + 0.24 * facadeHash(facadePane * 3.1 + vec2(colId, seed * 29.0));
                  float displaySil = mix(0.50, 1.0, smoothstep(dispH - 0.05, dispH + 0.05, paneUv.y));
                  // Soft interior depth pools from ceiling pendants
                  float pool = 0.82 + 0.18 * sin(paneUv.x * 6.28318 * 1.5 - 0.8);
                  vec3 shopColor = mix(vec3(1.0, 0.70, 0.36), vec3(1.0, 0.84, 0.62), tempRoll);
                  float shopBright = mix(0.24, 0.44, roomVar) * inside * ceilingGlow * displaySil * pool * mix(0.35, 1.0, mullion);
                  facadeLit = shopColor * shopBright;
                } else if (curtain) {
                  // Office interior: recessed ceiling-band lighting with dark floor/desk zone below
                  float floorBand = smoothstep(0.10, 0.36, paneUv.y);
                  float ceilingStrip = mix(0.62, 1.0, smoothstep(0.45, 0.84, paneUv.y)) * smoothstep(1.0, 0.86, paneUv.y);
                  vec3 officeColor = mix(vec3(1.0, 0.78, 0.50), vec3(0.76, 0.86, 1.0), smoothstep(0.35, 0.85, tempRoll));
                  float officeBright = mix(0.18, 0.38, roomVar) * inside * mix(0.42, 1.0, floorBand) * ceilingStrip;
                  facadeLit = officeColor * officeBright;
                } else {
                  // Apartment interior: warm room glow from ceiling/lamp, with optional curtains or pulled blind
                  float ceilingFalloff = mix(0.50, 1.0, smoothstep(0.05, 0.68, paneUv.y)) * mix(0.68, 1.0, smoothstep(1.0, 0.80, paneUv.y));
                  // Half of lit apartments have side curtains; some have a top roller blind pulled partway down
                  float hasCurtain = step(0.45, roomVar);
                  float curtainW = 0.12 + 0.16 * fract(roomVar * 5.3);
                  float curtainMask = 1.0 - hasCurtain * (1.0 - smoothstep(curtainW - 0.04, curtainW + 0.04, min(paneUv.x, 1.0 - paneUv.x))) * 0.58;
                  float blindH = 0.52 + 0.38 * fract(roomVar * 9.7);
                  float blindMask = mix(1.0, 0.34, step(0.62, tempRoll) * smoothstep(blindH - 0.04, blindH + 0.04, paneUv.y));
                  // Subtle dark furniture/sill silhouette near the bottom
                  float lowerShadow = mix(0.62, 1.0, smoothstep(0.06, 0.28, paneUv.y));
                  vec3 aptColor = mix(vec3(1.0, 0.64, 0.28), vec3(1.0, 0.78, 0.46), fract(tempRoll * 3.1));
                  if (tempRoll > 0.88) aptColor = vec3(0.66, 0.80, 1.0); // occasional cool TV / desk lamp
                  float aptBright = mix(0.16, 0.38, roomVar) * inside * ceilingFalloff * curtainMask * blindMask * lowerShadow;
                  facadeLit = aptColor * aptBright;
                }
              }
            } else {
              // Subtle masonry / architectural paneling grain
              float brick = facadeHash(floor(vec2(along * 18.0, vFacade.y * 28.0)));
              wall *= 0.94 + brick * 0.12;
              if (curtain && frame) {
                // Dark metallic curtain-wall mullions & spandrel bands
                wall = wall * 0.42 + vec3(0.05, 0.07, 0.10);
                bldgFinishShare = 0.0;
              } else if (frame && kind < 2.5) {
                // Recessed window frame + lighter stone sill
                wall *= fv < 0.28 ? 1.12 : 0.66;
                bldgFinishShare *= 0.4;
              } else if (vFacadeInfo.z < 0.5 && kind > 0.5 && kind < 2.5 && ground && fv > 0.72) {
                // Dark storefront canopy / cornice separating ground retail from upper floors
                wall = wall * vec3(0.32, 0.33, 0.38);
                bldgFinishShare = 0.0;
              } else if (fv < 0.06 && kind > 0.5) {
                // Horizontal architectural belt course / cornice shadow
                wall *= 0.80;
              }
              if (bldgFinishShare > 0.0) {
                if (bldgUseStone) bldgFinish = finishAt(bldgStoneColor, bldgStoneNormal, bldgStoneRough, bldgPlace, false);
                else bldgFinish = finishAt(bldgPlasterColor, bldgPlasterNormal, bldgPlasterRough, bldgPlace, false);
                wall *= mix(vec3(1.0), bldgFinish.detail, bldgFinishShare * 0.85);
              }
              diffuseColor.rgb = wall;
            }
          }
          // Darker at the foot, where wall meets sidewalk (ambient occlusion).
          diffuseColor.rgb *= mix(0.66, 1.0, smoothstep(0.0, 0.26, vFacade.y));
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += facadeBillboard;
        totalEmissiveRadiance += facadeLit * uNight;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        if (facadeGlass > 0.0) roughnessFactor = mix(0.22, 0.05, facadeGlass);
        else if (bldgFinishShare > 0.0) roughnessFactor = mix(roughnessFactor, mix(0.62, 0.98, bldgFinish.rough), bldgFinishShare);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (facadeGlass > 0.5) {
          // each pane tilted a hair, sideways and up or down
          vec3 worldNormal = inverseTransformDirection(normal, viewMatrix);
          vec3 along = normalize(cross(vec3(0.0, 1.0, 0.0), worldNormal));
          float a = facadeHash(facadePane + vFacadeInfo.y * 31.0) - 0.5;
          float b = facadeHash(facadePane.yx + vFacadeInfo.y * 17.0 + 5.0) - 0.5;
          vec3 tilted = normalize(worldNormal + along * a * 0.08 + vec3(0.0, b * 0.06, 0.0));
          normal = normalize((viewMatrix * vec4(tilted, 0.0)).xyz);
        } else if (bldgFinishShare > 0.0) {
          normal = normalize(mix(normal, finishNormal(normal, bldgPlace, bldgFinish.normal), bldgFinishShare * 0.85));
        }`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        if (facadeGlass > 0.0) {
          // three lights reflections with the first and the sun's glint with the second
          material.specularColor = mix(material.specularColor, vec3(0.09, 0.11, 0.13), facadeGlass);
          material.specularColorBlended = mix(material.specularColorBlended, vec3(0.09, 0.11, 0.13), facadeGlass);
        }`)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        if (facadeGlass > 0.5) {
          vec3 mirrored = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix);
          radiance += facadeReflection(mirrored, vFacadeInfo.y) * facadeGlass * 2.3;
        }`);
  };
  return material;
}

/** All zone buildings, instanced, so the whole city keeps its detail at every zoom. */
export class CityBuildings {
  readonly group = new THREE.Group();
  private readonly farms = new FarmModels(this.group, () => {
    this.revision++;
    this.applyLayerOpacity();
  });
  /** The foundations and ramps of transport buildings alone, shown in place of `group` on the Transport layer. */
  readonly transportPlinths = new THREE.Group();
  private night = { value: 0 };
  /** The rowhouses' facades, drawn only as detailed as they look from the camera. */
  private facades = new InstanceDetail(CELL_SIZE);
  private known: Set<string> | null = null;
  private growing: Array<{ unit: Unit; parts: Part[]; age: number }> = [];
  private zoneUnitParts: Array<{ cells: GridRect; unit: Unit; parts: Part[] }> = [];
  private hiddenUnits = new Set<Unit>();
  private clearedRect: GridRect | null = null;
  private highlighted = false;
  private layerOpacity = 1;
  private transform = new THREE.Matrix4();
  private footprints: Obstacle[] = [];
  private foundationInsets = new Map<string, readonly [number, number, number, number]>();
  private stuntTrack = new StuntTrackMap();
  private massing: Massing[] = [];
  private residentialModels = new Map<ResidentialModelId, ResidentialModel[]>();
  private juniperPreview?: ResidentialModel[];
  private liveDesigns = new Map<string, LiveDesign>();
  private requestedModels = new Set<ResidentialModelId>();
  private haussmannKit?: HaussmannKit;
  private haussmannRequested = false;
  /** Residential models on their way. */
  private loading = new Map<ResidentialModelId | 'haussmann' | `plants:${CityStyleId}`, Promise<void>>();
  /** The city's tree and shrub models by style, for courtyard gardens; either is empty if it could not be loaded. */
  private gardenPlants = new Map<CityStyleId, { trees: TreeTemplate[]; shrubs: FloraModel[] }>();
  private requestedPlants = new Set<CityStyleId>();
  private awaitingModels = false;
  /** Every building as it is drawn now, by key. */
  private drawn = new Map<string, { unit: Unit; parts: Part[] }>();
  private drawnStyle?: CityStyle;
  private batches = new Map<string, Batch>();
  /** The Paris blocks' materials, each shared by several batches. */
  private haussmannMaterials?: Map<string, THREE.Material>;
  private zoneTints?: { key: string; ground: HeightField | null | undefined };
  /** Counts rebuilds, after which some meshes are new. */
  revision = 0;
  private streetFits = new Map<string, RoadFit>();
  /** The most a building laid out from code may rise, in cells: the town's maxBuildingHeight. */
  private heightCap = Infinity;
  /** A town capped below three modern storeys has no silos, tall chimneys or rooftop plant either. */
  private get lowRise(): boolean { return this.heightCap < COMPLEX_HEIGHT; }
  private latestBuild?: { buildings: readonly PlacedBuilding[]; roads: RoadMap; options: CityBuildingsOptions };

  private requestResidentialModels(featuredApartment = false, cultureId?: string): void {
    // Node-side procedural previews and tests do not fetch browser assets.
    if (typeof window === 'undefined') return;
    const dlcIds = getAllDLCZoneModelIds(cultureId);
    const ids: readonly ResidentialModelId[] = featuredApartment
      ? [...availableComplexes(), JUNIPER_COURT_MODEL, ...dlcIds]
      : [...availableComplexes(), ...dlcIds];
    for (const id of ids) this.requestModel(id);
  }

  private requestModel(id: ResidentialModelId): void {
    if (typeof window === 'undefined' || this.requestedModels.has(id)) return;
    this.requestedModels.add(id);
    this.fetchModel(id, loadResidentialModel(id).then(models => { this.residentialModels.set(id, models); }));
  }

  private requestHaussmannKit(): void {
    if (typeof window === 'undefined' || this.haussmannRequested) return;
    this.haussmannRequested = true;
    this.fetchModel('haussmann', loadHaussmannKit().then(kit => { this.haussmannKit = kit; }));
  }

  /** Courtyard gardens are redrawn with the city's own trees and shrubs once these arrive. */
  private requestGardenPlants(style: CityStyle): void {
    const id = styleIdOf(style);
    if (typeof window === 'undefined' || this.requestedPlants.has(id)) return;
    this.requestedPlants.add(id);
    this.fetchModel(`plants:${id}`, Promise.all([
      treeTemplatesFor(id).catch(error => (console.warn('Garden trees unavailable; keeping the kit\'s.', error), [])),
      Promise.allSettled(floraFor('shrub', id).map(loadFlora))
        .then(results => results.flatMap(result => result.status === 'fulfilled' ? [result.value] : [])),
    ]).then(([trees, shrubs]) => { this.gardenPlants.set(id, { trees, shrubs }); }));
  }

  /** Draw the homes that wait for a model once it arrives, or as procedural buildings if it never does. */
  private fetchModel(id: ResidentialModelId | 'haussmann' | `plants:${CityStyleId}`, request: Promise<void>): void {
    this.loading.set(id, request
      .catch(error => console.warn(`${id} unavailable; using procedural residential buildings.`, error))
      .then(() => {
        this.loading.delete(id);
        const latest = this.latestBuild;
        if (latest) this.rebuild(latest.buildings, latest.roads, latest.options);
      }));
  }

  /** Resolves once every model asked for so far, garden plants included, has arrived or failed. */
  async whenModelsLoaded(): Promise<void> {
    while (this.loading.size) await Promise.race(this.loading.values());
  }

  /** Resolves once no building is left undrawn for want of its model. */
  async whenDrawn(): Promise<void> {
    while (this.awaitingModels && this.loading.size) await Promise.race(this.loading.values());
  }

  constructor() {
    this.group.name = 'city-buildings';
    this.transportPlinths.name = 'transport-plinths';
    this.transportPlinths.visible = false;
    onResidentialModelsChanged(({ type, id }) => {
      if (type === 'added') {
        if (typeof window === 'undefined' || this.requestedModels.has(id)) return;
        this.requestedModels.add(id);
        this.fetchModel(id, loadResidentialModel(id).then(models => { this.residentialModels.set(id, models); }));
      } else {
        this.requestedModels.delete(id);
        this.loading.delete(id);
        const old = this.residentialModels.get(id);
        if (old) {
          for (const variant of old) {
            for (const part of variant.parts) {
              part.geometry.dispose();
              part.material.dispose();
            }
          }
          this.residentialModels.delete(id);
        }
        const latest = this.latestBuild;
        if (latest) this.rebuild(latest.buildings, latest.roads, latest.options);
      }
    });
  }

  setPascalDesign(lotId: string, building: PascalBuilding): void {
    const models = buildPascalExterior(building);
    const previous = this.liveDesigns.get(lotId);
    this.liveDesigns.set(lotId, { building, models });
    if (previous) disposePascalExterior(previous.models);
  }

  clearPascalDesigns(): void {
    for (const { models } of this.liveDesigns.values()) disposePascalExterior(models);
    this.liveDesigns.clear();
  }

  /** Actual drawn parts of one lot, for temporary collapse poses without touching shared geometry. */
  getBuildingInstances(building: PlacedBuilding): Array<{ mesh: THREE.InstancedMesh; index: number }> {
    const f = buildingFootprint(building);
    return [...this.drawn.values()].flatMap(({ unit, parts }) => {
      const matches = unit.lotId ? unit.lotId === building.id
        : unit.x >= f.x && unit.x < f.x + f.w && unit.z >= f.z && unit.z < f.z + f.d;
      return matches ? parts : [];
    });
  }

  getPascalBuilding(building: PlacedBuilding): BuildingTarget | undefined {
    if (!isZone(building.type) || building.farm) return undefined;
    if (building.parcel) return this.zoneUnitParts.find(({unit}) => unit.lotId === building.id)?.unit.pascalTarget;
    const { x, z } = building.position;
    return this.zoneUnitParts.find(({ cells }) => x >= cells.x && x < cells.x + cells.w
      && z >= cells.z && z < cells.z + cells.d)?.unit.pascalTarget;
  }

  /** The design target of the building whose entrance carries this key, as an explorer inside it knows it. */
  getPascalBuildingByKey(key: string): BuildingTarget | undefined {
    for (const { unit } of this.drawn.values()) if (unit.key === key && unit.pascalTarget) return unit.pascalTarget;
    return undefined;
  }

  /** Ground footprint and height of every building, in cells. */
  /** The town's stunt track as last laid out, for cars to ride. */
  getStuntTrack(): StuntTrackMap {
    return this.stuntTrack;
  }

  getFootprints(): readonly Obstacle[] {
    return this.footprints;
  }

  /** Sidewalk insets `[+x, -x, +z, -z]` (in cells) applied to a building lot's foundation plinth, if any. */
  getFoundationInset(site: GridRect): readonly [number, number, number, number] | undefined {
    return this.foundationInsets.get(`${site.x},${site.z},${site.w},${site.d}`);
  }

  /** Every building as plain masses with its colours, for drawing the town from afar (see TownImpostor). */
  getMassing(): readonly Massing[] {
    return this.massing;
  }

  /** How far into the night the windows are lit, shared with the town's impostor. */
  get nightUniform(): { value: number } {
    return this.night;
  }

  /** The developed complex containing a zoning tile; simulation lots remain individual tiles. */
  getDevelopedLot(building: PlacedBuilding): GridRect | undefined {
    if (!isZone(building.type) || building.farm) return undefined;
    if (building.parcel) return polygonBounds(building.parcel.boundary);
    const { x, z } = building.position;
    return this.zoneUnitParts.find(({ cells }) => x >= cells.x && x < cells.x + cells.w
      && z >= cells.z && z < cells.z + cells.d)?.cells;
  }

  /** Unzoned cells that a building's yard has spread over, as `x,z`. */
  getSpreadLand(grid: Grid): Set<string> {
    const land = new Set<string>();
    for (const { unit: { cells, importedResidential } } of this.drawn.values()) {
      if (!cells || !importedResidential) continue;
      for (let x = cells.x; x < cells.x + cells.w; x++) {
        for (let z = cells.z; z < cells.z + cells.d; z++) if (grid[x]?.[z]?.buildingId === null) land.add(`${x},${z}`);
      }
    }
    return land;
  }

  /** Rooflines of the occupied designs, also available when loading a town mid-build. */
  getZoneRooflines(buildings: readonly PlacedBuilding[], roads: RoadMap, options: CityBuildingsOptions): Map<number, number> {
    const heights = new Map<number, number>();
    const size = options.grid?.length ?? 0;
    for (const unit of this.layOut(buildings.filter(b => isZone(b.type)), roads, options)) {
      const rect = unit.cells;
      if (!rect) continue;
      const top = unit.courtyard ? Math.max(...this.courtyardObstacles(unit).map(box => box.top))
        : BUILDING_BASE + Math.max(unit.h + roofHeight(unit, unit.w, unit.d),
          ...(unit.blocks ?? []).map(block => (block.h ?? unit.h) + roofHeight(unit, block.w, block.d, block)),
          ...(unit.works ?? []).filter(part => part.solid).map(part => part.y + part.h));
      const roofline = top + (options.ground?.padY(rect) ?? 0) / CELL_SIZE;
      for (let x = Math.floor(rect.x); x < Math.ceil(rect.x + rect.w); x++) {
        for (let z = Math.floor(rect.z); z < Math.ceil(rect.z + rect.d); z++) heights.set(z * size + x, roofline);
      }
    }
    return heights;
  }

  setNight(amount: number): void {
    this.night.value = amount;
  }

  rebuild(buildings: readonly PlacedBuilding[], roads: RoadMap, options: CityBuildingsOptions): void {
    this.latestBuild = { buildings, roads, options };
    const hasEraZoneModels = getAllDLCZoneModelIds(options.cultureId).length > 0;
    if (buildings.some(b => (b.developmentLevel ?? 0) > 0 && (
      (b.type === BuildingType.ZONE_RESIDENTIAL && (hasEraZoneModels || (b.density ?? ZoneDensity.MEDIUM) === ZoneDensity.MEDIUM))
      || (hasEraZoneModels && (b.type === BuildingType.ZONE_COMMERCIAL || b.type === BuildingType.ZONE_INDUSTRIAL))
    ))) {
      this.requestResidentialModels(options.featuredApartment, options.cultureId);
    }
    if (buildings.some(b => b.type === BuildingType.ZONE_RESIDENTIAL
      && (b.developmentLevel ?? 0) > 0 && b.density === ZoneDensity.HIGH)) this.requestHaussmannKit();
    this.revision++;
    const planned = this.layOut(buildings, roads, options);
    if (planned.some(unit => unit.courtyard)) this.requestGardenPlants(options.style);
    const units = planned.filter(unit => !unit.awaitingModel);
    const bySite = new Map<string, Unit[]>();
    this.streetFits.clear();
    for (const unit of units) {
      const site = unit.site ?? unit.cells;
      if (!site || unit.parcelFrame) continue;
      const key = `${site.x},${site.z},${site.w},${site.d}`, list = bySite.get(key) ?? [];
      list.push(unit); bySite.set(key, list);
    }
    for (const group of bySite.values()) {
      const primary = group.find(u => u.planDoor) ?? group.find(u => u.residential || u.shop) ?? group[0];
      const site = primary.site ?? primary.cells!;
      const [fx, fz] = SIDES[primary.haussmann?.facing ?? primary.residential?.facing ?? primary.importedFacing ?? primary.shop?.facing ?? primary.sawmill?.facing ?? primary.frontFacing ?? 1];
      const front = primary.planDoor ? { x: primary.planDoor.fx, z: primary.planDoor.fz } : { x: fx, z: fz };
      const fit = roadFacingFit(site, front, roads, undefined, true);
      if (fit) {
        this.streetFits.set(`${site.x},${site.z},${site.w},${site.d}`, fit);
        for (const unit of group) unit.roadFit = fit;
      }
    }
    this.awaitingModels = units.length < planned.length;
    // Service buildings drawn as their own models (see CityRenderer) still need a plinth.
    const modelSites = buildings.filter(b => hasServiceModel(b.type, options.cultureId))
      .map(b => ({ ...buildingFootprint(b), ...options.modelFront?.(b) }));
    const foundations = this.placeOnGround(units, options.ground, modelSites);
    const massing: Massing[] = [];
    const mass = (u: Unit, box: Obstacle, roof: number, block?: Block) => {
      const source = {...box};
      if (u.roadFit) Object.assign(box, roadFitObstacle(box, u.roadFit));
      if (u.parcelFrame) parcelObstacle(box, u.parcelFrame);
      const house = u.kind === HOUSE && roof > 0.15;
      massing.push({
        ...(u.parcelFrame ? {parcelFrame: u.parcelFrame} : {}),
        x0: u.parcelFrame ? source.x0 : box.x0, x1: u.parcelFrame ? source.x1 : box.x1, z0: u.parcelFrame ? source.z0 : box.z0, z1: u.parcelFrame ? source.z1 : box.z1, base: box.base ?? 0,
        ...(box.oriented ? { oriented: box.oriented } : {}),
        ...(box.streetCurve ? { streetCurve: box.streetCurve } : {}),
        wall: Math.max(0.05, box.top - roof), roof, hip: house,
        color: block?.color ?? u.wall, roofColor: block?.roofColor ?? (house ? pick(options.style.houseRoofs, u.seed)
          : u.fireStation ? FIRE_STATION_ROOF : u.accent ?? options.style.flatRoof),
        kind: u.kind, seed: u.seed, facade: u.residential ? 1 : u.civic ? CIVIC_FACADE : 0,
      });
    };
    this.footprints = units.flatMap((u): Obstacle[] => u.courtyard ? this.courtyardObstacles(u).map(box => (mass(u, box, 0), box)) : (u.blocks ?? [undefined]).map((block, i): Obstacle => {
      const { x, z, w, d } = block ?? u;
      const streetCorner = u.corner || u.chineseCorner;
      const pascalExterior = Boolean(u.liveDesign);
      const roof = roofHeight(u, w, d, block);
      const grow = u.kind === HOUSE && !pascalExterior && !u.importedResidential && !u.rowhouse && !u.cottage ? 1.14 : 1;
      // A narrow wing grows too little to cover its own roof overhang.
      const trim = streetCorner ? 0 : u.rowhouse ? 0.028 : u.cottage ? 0.012 : u.residential && u.kind !== HOUSE ? 0.03 : block ? 0.008 : 0;
      const [fx, fz] = SIDES[u.residential?.facing ?? u.importedFacing ?? u.shop?.facing ?? 1];
      const frontage = u.residential && !pascalExterior && !u.cottage && !streetCorner && block?.front !== false ? 0.1 : 0;
      const entranceDepth = (fx ? u.w : u.d) * (streetCorner ? CORNER_FRONT : 0.5) + 0.028;
      const footprintScale = streetCorner ? CORNER_FRONT * 2 : grow;
      const obstacle: Obstacle = {
        x0: x - w * footprintScale / 2 - trim + Math.min(0, fx) * frontage,
        x1: x + w * footprintScale / 2 + trim + Math.max(0, fx) * frontage,
        z0: z - d * footprintScale / 2 - trim + Math.min(0, fz) * frontage,
        z1: z + d * footprintScale / 2 + trim + Math.max(0, fz) * frontage,
        top: 0.03 + (block?.h ?? u.h) + roof,
        base: u.groundY ?? 0,
        // Every residential unit has a street-facing entrance, including imported complexes.
        entrance: i ? undefined : u.planDoor ? {
          key: u.key,
          x: u.planDoor.x + u.planDoor.fx * 0.028,
          z: u.planDoor.z + u.planDoor.fz * 0.028,
          fx: u.planDoor.fx, fz: u.planDoor.fz,
          label: u.planDoor.name.toLowerCase(),
          name: u.planDoor.name,
          floorPlan: u.planDoor.plan,
        } : u.residential ? {
          key: u.key,
          x: u.x + fx * entranceDepth + fz * (u.doorOffset ?? 0),
          z: u.z + fz * entranceDepth - fx * (u.doorOffset ?? 0),
          fx, fz, label: u.kind === HOUSE ? 'house' : u.pascalTarget?.office ? 'office building'
            : u.importedResidential ? bringsOwnFront(u.importedResidential) ? 'house' : 'apartment complex' : u.liveDesign ? 'apartment building' : 'apartment',
          name: u.pascalTarget?.name,
          interiorPlanId: u.residential.family === 'cottage' ? 'cottage' : undefined,
          liveBuilding: u.liveDesign?.building,
        } : u.shop ? {
          key: u.key,
          x: u.x + fx * entranceDepth + fz * (u.doorOffset ?? 0), z: u.z + fz * entranceDepth - fx * (u.doorOffset ?? 0), fx, fz,
          label: getShopInfo(u.shop.kind).name.toLowerCase(), name: getShopInfo(u.shop.kind).name, shop: u.shop.kind,
        } : undefined,
      };
      mass(u, obstacle, roof, block);
      return obstacle;
    }));
    this.massing = massing;
    for (const { works, groundY, kind, seed, roadFit, parcelFrame } of units) {
      for (const part of works ?? []) {
        if (!part.solid) continue;
        const box = {
          x0: part.x - part.w / 2, x1: part.x + part.w / 2, z0: part.z - part.d / 2, z1: part.z + part.d / 2, base: groundY ?? 0,
        };
        const obstacle = { ...box, top: 0.03 + part.y + part.h };
        const fitted: Obstacle = roadFit ? roadFitObstacle(obstacle, roadFit) : obstacle;
        if (parcelFrame) parcelObstacle(fitted, parcelFrame);
        this.footprints.push(fitted);
        // Nearly all roof, which has no windows from afar.
        massing.push({ ...box, ...(parcelFrame ? {parcelFrame} : {}), ...(roadFit ? { x0: fitted.x0, x1: fitted.x1, z0: fitted.z0, z1: fitted.z1, oriented: fitted.oriented } : {}), wall: 0.05, roof: part.h, hip: false, color: part.color, roofColor: part.color, kind, seed, facade: 0 });
      }
    }
    for (const { details, groundY, roadFit, parcelFrame } of units) {
      for (const part of details ?? []) {
        if (part.y > 0.1) continue;
        const obstacle = {
          x0: part.x - part.w / 2, x1: part.x + part.w / 2,
          z0: part.z - part.d / 2, z1: part.z + part.d / 2, top: 0.03 + part.y + part.h, base: groundY ?? 0,
        };
        if (parcelFrame) parcelObstacle(obstacle, parcelFrame);
        this.footprints.push(roadFit ? roadFitObstacle(obstacle, roadFit) : obstacle);
      }
    }
    // Plinths stand back behind their sidewalks, which stay at street level, as far as what stands on them allows.
    // A service model's own bounds are not known here, and it fills most of its lot: its plinth keeps to the lot.
    const standing = this.footprints.filter(o => !o.walkable);
    this.foundationInsets.clear();
    for (const f of foundations) {
      if (!f.model) {
        f.inset = sidewalkInsets(f, roads, standing);
        this.foundationInsets.set(`${f.x},${f.z},${f.w},${f.d}`, f.inset);
      }
    }
    // Plinths are decks a walker stands on (or jumps onto), not walls they sink through.
    for (const f of foundations) {
      const base = { ...plinthRect(f), top: f.top / CELL_SIZE, walkable: true };
      const fit = this.streetFits.get(`${f.x},${f.z},${f.w},${f.d}`);
      this.footprints.push(fit?.curve ? roadFitObstacle(base, fit) : base);
    }
    // A building's own street door fronts its lot; models bring their front with their site.
    const doors = this.footprints.flatMap(o => o.entrance ? [o.entrance] : []);
    const planRamps = (lots: typeof foundations) => lots.flatMap(f => {
      const door = f.front ? undefined : doors.find(e => e.x >= f.x - 0.1 && e.x <= f.x + f.w + 0.1 && e.z >= f.z - 0.1 && e.z <= f.z + f.d + 0.1);
      return planFoundationRamp(door ? { ...f, front: [door.fx, door.fz] } : f, roads, options.ground) ?? [];
    });
    const ramps = planRamps(foundations);
    for (const ramp of ramps) this.footprints.push(...rampObstacles(ramp));
    // Stunt pieces join into tracks; a kicker on its own keeps its plain ramp.
    // Each points where the player turned it, or a kicker away from the road beside it.
    this.stuntTrack = planStuntTrack(buildings, b => stuntRampHeading(b, roads), options.ground);
    const onTrack = new Set(this.stuntTrack.pieces.map(p => p.id));
    const stunts = buildings.filter(b => b.type === BuildingType.STUNT_RAMP && !onTrack.has(b.id))
      .map(b => planStuntRamp(b, stuntRampFacing(b, roads), options.ground));
    for (const ramp of stunts) this.footprints.push(stuntRampObstacle(ramp));
    for (const piece of this.stuntTrack.pieces) this.footprints.push(...stuntTrackObstacles(piece, options.ground));
    this.drawUnits(units, options.style, options.constructionCells);
    this.disposeNamed('foundations', 'foundation-ramps', 'stunt-ramps', 'stunt-track', 'street-frontage-lots', 'road-parcel-lots');
    if (stunts.length) this.group.add(stuntRampMesh(stunts));
    if (this.stuntTrack.pieces.length) this.group.add(stuntTrackMesh(this.stuntTrack.pieces, options.ground));
    this.addFoundations(this.group, foundations, options.style);
    this.addStreetLots(units, options.style);
    const parcels = new THREE.Group(); parcels.name = 'road-parcel-lots';
    for (const b of buildings) if (b.parcel) {
      const color = (b.developmentLevel ?? 0) > 0 ? options.style.walk : new THREE.Color(getZoneColor(b.type as ZoneType, b.density)).getHex();
      if ((b.developmentLevel ?? 0) > 0) {
        const bounds = polygonBounds(b.parcel.boundary);
        const top = (options.ground?.footprintRange(bounds).max ?? 0) + .03 * CELL_SIZE;
        parcels.add(parcelPad(b.parcel.boundary, color, top, options.ground));
        this.footprints.push({polygon: b.parcel.boundary, x0: bounds.x, x1: bounds.x + bounds.w,
          z0: bounds.z, z1: bounds.z + bounds.d, top: top / CELL_SIZE, walkable: true});
      } else parcels.add(parcelOverlay(b.parcel.boundary, color, .3, options.ground));
    }
    if (parcels.children.length) this.group.add(parcels);
    this.addRamps(this.group, ramps, options.style);
    const transportLots = new Set(buildings.filter(b => isTransportType(b.type)).map(b => `${b.position.x},${b.position.z}`));
    const transportFoundations = foundations.filter(f => transportLots.has(`${f.x},${f.z}`));
    this.addFoundations(this.transportPlinths, transportFoundations, options.style);
    this.addRamps(this.transportPlinths, planRamps(transportFoundations), options.style);
    const { farmAnimals, farmBarn } = resolveTownCulture(options.cultureId);
    this.farms.rebuild(buildings, options.grid, options.ground, options.cropSeason, farmAnimals, farmBarn);
    this.footprints.push(...this.farms.obstacles);
    this.massing.push(...this.farms.massing);
    this.disposeNamed('parcel-zone-tints');
    if (options.zoneTints !== false) {
      const tints = new THREE.Group(); tints.name = 'parcel-zone-tints'; tints.visible = this.highlighted;
      for (const b of buildings) if (b.parcel) tints.add(parcelOverlay(b.parcel.boundary, new THREE.Color(getZoneColor(b.type as ZoneType, b.density)).getHex(), .5, options.ground, .055 * CELL_SIZE));
      if (tints.children.length) this.group.add(tints);
    }
    if (options.zoneTints !== false) this.addZoneTints(buildings, options.ground);
    // Homes that waited for their model appear full-grown.
    this.known = new Set(planned.map(unit => unit.key));
    if (this.clearedRect) this.applyPreviewClearance(this.clearedRect);
    if (this.layerOpacity < 1) this.applyLayerOpacity();
  }

  private courtyardObstacles(unit: Unit): Obstacle[] {
    const { design, stage } = unit.courtyard!;
    const [fx, fz] = SIDES[unit.residential!.facing];
    const span = fx ? unit.d : unit.w, depth = fx ? unit.w : unit.d;
    const world = (across: number, outward: number) =>
      [unit.x + fz * across * span + fx * outward * depth, unit.z - fx * across * span + fz * outward * depth];
    const [entryX, entryZ] = world(courtyardDoor(design), COURTYARD_FRONT + 0.015);
    return courtyardWings(design, stage).slice(0, 3).map((wing, index) => {
      const [x, z] = world(wing.x, wing.z);
      const w = fx ? wing.d * depth : wing.w * span;
      const d = fx ? wing.w * span : wing.d * depth;
      return {
        x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2,
        top: BUILDING_BASE + 0.05 + (index === 0 && stage === 3 ? 4 : wing.floors) * COURTYARD_FLOOR_HEIGHT,
        base: unit.groundY ?? 0,
        entrance: index === 0 ? {
          key: unit.key, x: entryX, z: entryZ, fx, fz, label: 'apartment building', name: 'Courtyard apartments',
        } : undefined,
      };
    });
  }

  /** Draw these buildings in place of the last ones. Only the batches that have a part of one that changed are made again. */
  private drawUnits(units: readonly Unit[], style: CityStyle, constructionCells?: ReadonlySet<string>): void {
    // Batches are copied from full-size buildings.
    for (const { unit, parts } of this.growing) if (!this.hiddenUnits.has(unit)) this.placeParts(parts, 1);
    this.growing = [];
    this.applyPreviewClearance(null);
    if (this.drawnStyle !== style) this.disposeBatches();
    this.drawnStyle = style;

    const before = this.drawn;
    this.drawn = new Map();
    const fresh: Unit[] = [];
    for (const unit of units) {
      let key = unit.key;
      while (this.drawn.has(key)) key += '+';
      const last = before.get(key);
      if (last && samePlan(last.unit, unit)) {
        this.drawn.set(key, last);
        before.delete(key);
      } else {
        this.drawn.set(key, { unit, parts: [] });
        fresh.push(unit);
      }
    }
    const gone = new Set<Unit>();
    const thinned = new Set<string>();
    for (const { unit, parts } of before.values()) {
      gone.add(unit);
      for (const { mesh } of parts) thinned.add(mesh.name);
    }
    const staying = new Map([...thinned].map(name => [name, this.batches.get(name)!.parts.filter(part => !gone.has(part.unit))]));

    const partsOf = new Map([...this.drawn.values()].map(({ unit, parts }) => [unit, parts]));
    const draftsByName = new Map<string, { look: BatchLook; drafts: Draft[] }>();
    for (const [name, batch] of this.draftUnits(fresh, style)) {
      for (const draft of batch.drafts) {
        const key = name + (draft.unit.parcelFrame ? ':road-parcel' : draft.unit.roadFit?.curve ? ':street-frontage' : '');
        let target = draftsByName.get(key); if (!target) draftsByName.set(key, target = { look: batch.look, drafts: [] });
        target.drafts.push(draft);
      }
    }
    for (const [name, { look, drafts }] of draftsByName) {
      const added = this.drawBatch(name, staying.get(name) ?? this.batches.get(name)?.parts ?? [], drafts, look);
      staying.delete(name);
      for (const part of added) partsOf.get(part.unit)!.push(part);
    }
    for (const [name, parts] of staying) this.drawBatch(name, parts, [], this.batches.get(name)!.look);

    this.zoneUnitParts = [];
    for (const { unit, parts } of this.drawn.values()) {
      if (!parts.length) continue;
      if (unit.cells) this.zoneUnitParts.push({ cells: unit.cells, unit, parts });
      if (this.known && !this.known.has(unit.key) && !this.hasConstruction(unit.cells, constructionCells)) {
        this.growing.push({ unit, parts, age: 0 });
      }
    }
    for (const { parts } of this.growing) this.placeParts(parts, 0.02);
  }

  private hasConstruction(rect: GridRect | undefined, cells: ReadonlySet<string> | undefined): boolean {
    if (!rect || !cells?.size) return false;
    for (let x = rect.x; x < rect.x + rect.w; x++) {
      for (let z = rect.z; z < rect.z + rect.d; z++) if (cells.has(`${x},${z}`)) return true;
    }
    return false;
  }

  /** Make a batch's mesh anew from parts it has already and new ones, which are returned in their places. */
  private drawBatch(name: string, kept: Part[], drafts: readonly Draft[], look: BatchLook): Part[] {
    const old = this.batches.get(name);
    if (old && !kept.length) this.disposeBatch(old);
    if (!kept.length && !drafts.length) return [];
    const last = kept.length ? old!.mesh : undefined;

    const parcel = name.endsWith(':road-parcel');
    const curved = parcel || name.endsWith(':street-frontage');
    let geometry = last && !look.perPart ? last.geometry : look.geometry([...kept, ...drafts]);
    if (curved && (!last || look.perPart)) {
      const divided = subdivideFrontage(geometry); if (divided !== geometry) geometry.dispose(); geometry = divided;
    }
    const mesh = new THREE.InstancedMesh(geometry, last && !parcel ? last.material : look.material(), kept.length + drafts.length);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if ((last ? last.instanceColor : drafts[0].color !== undefined)) {
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(mesh.count * 3), 3);
    }
    const copy = (to: THREE.InstancedBufferAttribute | null, from: THREE.InstancedBufferAttribute | null, index: number, part: Part) => {
      if (to && from) to.array.set(from.array.subarray(part.index * to.itemSize, (part.index + 1) * to.itemSize), index * to.itemSize);
    };
    kept.forEach((part, index) => {
      copy(mesh.instanceMatrix, last!.instanceMatrix, index, part);
      copy(mesh.instanceColor, last!.instanceColor, index, part);
      part.mesh = mesh;
      part.index = index;
    });
    const color = new THREE.Color();
    const added = drafts.map((draft, i): Part => {
      const index = kept.length + i;
      if (draft.color !== undefined) mesh.setColorAt(index, color.setHex(draft.color));
      return { ...draft, mesh, index };
    });
    if (parcel) setParcelFrontages(mesh, [...kept, ...added].map(part => part.unit.parcelFrame));
    else if (curved) setStreetFrontages(mesh, [...kept, ...added].map(part => part.unit.roadFit?.curve));
    this.placeParts(added, 1);
    mesh.computeBoundingSphere();
    this.group.add(mesh);
    if (look.simpler && !curved) {
      if (last) this.facades.replace(last, mesh);
      else this.facades.add(mesh, look.simpler(mesh.geometry), look.detailSize?.(mesh.geometry), look.detailChangeAt);
    }
    if (last) {
      this.group.remove(last);
      last.userData.parcelAtlas?.dispose();
      if (parcel) (last.material as THREE.Material).dispose();
      last.dispose();
      last.customDepthMaterial?.dispose(); last.customDistanceMaterial?.dispose();
      if (look.perPart) last.geometry.dispose();
    }
    this.batches.set(name, { mesh, parts: [...kept, ...added], look });
    return added;
  }

  private disposeBatch({ mesh, look }: Batch): void {
    if (look.simpler) this.facades.remove(mesh);
    this.group.remove(mesh);
    mesh.geometry.dispose();
    mesh.dispose();
    mesh.userData.parcelAtlas?.dispose();
    mesh.customDepthMaterial?.dispose(); mesh.customDistanceMaterial?.dispose();
    const material = mesh.material as THREE.Material;
    // Other batches may still be using it.
    if (![...this.haussmannMaterials?.values() ?? []].includes(material)) material.dispose();
    this.batches.delete(mesh.name);
  }

  private disposeBatches(): void {
    for (const batch of [...this.batches.values()]) this.disposeBatch(batch);
    for (const material of this.haussmannMaterials?.values() ?? []) material.dispose();
    this.haussmannMaterials = undefined;
    this.drawn.clear();
    this.growing = [];
    this.zoneUnitParts = [];
    this.hiddenUnits.clear();
  }

  private disposeNamed(...names: string[]): void {
    for (const child of [...this.group.children, ...this.transportPlinths.children].filter(child => names.includes(child.name))) {
      child.removeFromParent();
      child.traverse(object => {
        if (!(object instanceof THREE.Mesh) && !(object instanceof THREE.Line)) return;
        object.geometry.dispose();
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) material.dispose();
        if (object instanceof THREE.Mesh) { object.customDepthMaterial?.dispose(); object.customDistanceMaterial?.dispose(); }
        if (object instanceof THREE.InstancedMesh) object.dispose();
      });
    }
  }

  /** Fades surface buildings into translucent silhouettes during underground utility editing. */
  setLayerOpacity(opacity: number): void {
    if (this.layerOpacity === opacity) return;
    this.layerOpacity = opacity;
    this.applyLayerOpacity();
  }

  private applyLayerOpacity(): void {
    for (const child of this.group.children) {
      if (!(child instanceof THREE.Mesh) || (!(child instanceof THREE.InstancedMesh) && !isFarmModel(child.name))) continue;
      if ((child.name === 'zone-tints' || child.name === 'parcel-zone-tints')) continue;
      const mat = child.material as THREE.Material;
      const opacity = this.layerOpacity * ownOpacity(mat);
      const translucent = opacity < 0.99;
      mat.transparent = translucent;
      mat.opacity = opacity;
      mat.depthWrite = !translucent;
      mat.needsUpdate = true;
    }
  }

  /** Call before drawing each frame, after update(). Without it every building is drawn in full. */
  prepareDraw(camera: THREE.Camera): void {
    this.facades.update(camera);
  }

  /** The horses out on the farms, for someone exploring to ride. */
  get pastures(): FarmModels { return this.farms; }

  /** See FarmModels.setVisitor. */
  setVisitor(...visitor: Parameters<FarmModels['setVisitor']>): void {
    this.farms.setVisitor(...visitor);
  }

  update(deltaTime: number): void {
    this.farms.update(deltaTime);
    if (!this.growing.length) return;
    for (const entry of this.growing) {
      entry.age += deltaTime / GROW_SECONDS;
      if (!this.hiddenUnits.has(entry.unit)) {
        this.placeParts(entry.parts, entry.age >= 1 ? 1 : easeOutBack(Math.max(0.02, entry.age)));
      }
    }
    this.growing = this.growing.filter(entry => entry.age < 1);
  }

  /** Temporarily hides developed zone buildings overlapping a valid build preview footprint. */
  setPreviewClearance(rect: GridRect | null): void {
    this.clearedRect = rect;
    this.applyPreviewClearance(rect);
  }

  private applyPreviewClearance(rect: GridRect | null): void {
    const nextHidden = new Set<Unit>();
    if (rect) {
      for (const { cells, unit } of this.zoneUnitParts) {
        if (cells.x < rect.x + rect.w && cells.x + cells.w > rect.x
          && cells.z < rect.z + rect.d && cells.z + cells.d > rect.z) {
          nextHidden.add(unit);
        }
      }
    }
    for (const { unit, parts } of this.zoneUnitParts) {
      const wasHidden = this.hiddenUnits.has(unit);
      const isHidden = nextHidden.has(unit);
      if (wasHidden && !isHidden) this.placeParts(parts, 1);
      else if (!wasHidden && isHidden) this.placeParts(parts, 0);
    }
    this.hiddenUnits = nextHidden;
  }

  highlightZones(highlighted: boolean): void {
    this.highlighted = highlighted;
    for (const child of this.group.children) {
      if ((child.name === 'zone-tints' || child.name === 'parcel-zone-tints')) child.visible = highlighted;
    }
  }

  clear(): void {
    this.latestBuild = undefined;
    this.farms.clear();
    this.revision++;
    this.disposeBatches();
    this.disposeNamed('foundations', 'foundation-ramps', 'stunt-ramps', 'stunt-track', 'zone-tints', 'parcel-zone-tints', 'street-frontage-lots', 'road-parcel-lots');
    this.zoneTints = undefined;
    this.footprints = [];
    this.foundationInsets.clear();
    this.massing = [];
    this.known = null;
  }

  /** Builds a standalone 3D model for a civic service building centered at (0, 0, 0). */
  static createServiceModelMesh(
    type: BuildingType,
    style: CityStyle,
    orientation?: RoadOrientation,
    drivewayFacing: DrivewayFacing = 'S',
    parkedUnits = false,
  ): THREE.Group {
    const { w, d } = getEffectiveSize(type, orientation);
    const builder = new CityBuildings();
    const units = CityBuildings.layoutServiceUnits(type, -w / 2, -d / 2, 'preview', orientation, drivewayFacing);
    const group = new THREE.Group();
    const plaza = new THREE.Mesh(
      new THREE.BoxGeometry(w * CELL_SIZE, 0.028 * CELL_SIZE, d * CELL_SIZE),
      new THREE.MeshStandardMaterial({ color: style.concrete, roughness: 0.95 }),
    );
    plaza.position.y = 0.014 * CELL_SIZE;
    group.add(plaza);
    builder.drawUnits(units, style);
    group.add(...builder.group.children);
    // A preview holds the one building, so its parts need no prefix to tell them from another's.
    for (const child of group.children) child.name = child.name.replace('fire-station-', '');
    if (isFleetBuilding(type)) {
      group.add(buildCivicGarageBayMesh(type, style, drivewayFacing, orientation, parkedUnits));
    }
    return group;
  }

  /**
   * The shops a town's buildings make, laid out as they are drawn (a shop may take more than one
   * lot): what each sells, and the lot it stands on. For any town, on screen or not.
   */
  static shopsIn(buildings: readonly PlacedBuilding[], grid?: Grid): Array<{ kind: ShopKind; lotId: string; x: number; z: number }> {
    if (!buildings.some(b => b.type === BuildingType.ZONE_COMMERCIAL && (b.developmentLevel ?? 0) > 0)) return [];
    const units = new CityBuildings().layOut(buildings, indexRoads(buildings), { style: CITY_STYLES.classic, skyline: 1, grid, assumeModels: true });
    return units.flatMap(u => u.shop && u.lotId && u.cells ? [{ kind: u.shop.kind, lotId: u.lotId, x: u.cells.x, z: u.cells.z }] : []);
  }

  // ── Layout ────────────────────────────────────────────────

  /** Neighbouring dense lots of the same kind and level share one building. */
  private layOut(buildings: readonly PlacedBuilding[], roads: RoadMap, { style, skyline, featuredApartment, modelFront, cultureId, grid, assumeModels, eraRules }: CityBuildingsOptions): Unit[] {
    const rules = eraRules ?? resolveTownCulture(cultureId ?? getActiveCulture().id).rules;
    this.heightCap = rules?.maxBuildingHeight || Infinity;
    // Buildings of a fixed design are left out of a town where they would grow past the cap.
    const fits = (height: number) => height <= this.heightCap;
    const lots = new Map<string, PlacedBuilding>();
    for (const b of buildings) {
      if (!b.parcel && isZone(b.type) && b.type !== BuildingType.ZONE_AGRICULTURE && (b.developmentLevel ?? 0) > 0) lots.set(`${b.position.x},${b.position.z}`, b);
    }
    // Adjacent low-density addresses along one paved street form a brick terrace.
    // Include empty zones so a neighbour developing never re-rolls an existing house.
    const lowLots = new Set(buildings.filter(b => !b.parcel && b.type === BuildingType.ZONE_RESIDENTIAL && b.density === ZoneDensity.LOW)
      .map(b => `${b.position.x},${b.position.z}`));
    const taken = new Set<string>();
    const units: Unit[] = [];
    for (const lot of buildings) if (lot.parcel && (lot.developmentLevel ?? 0) > 0) {
      const f: ParcelFrame = {parcel: lot.parcel, x: lot.position.x, z: lot.position.z, w: lot.parcel.width, d: lot.parcel.depth};
      const unit = this.unit(lot, f.w, f.d, lot.density ?? ZoneDensity.MEDIUM, hash(lot.parcel.centre.x, lot.parcel.centre.z), new Map(), style, skyline);
      unit.parcelFrame = f; unit.cells = polygonBounds(lot.parcel.boundary); unit.site = unit.cells;
      units.push(unit);
    }

    // A pack's buildings are laid out first, over all the land zoned for them.
    const eraModels = new Map<string, EraModel[]>();
    const eraModelsFor = (lot: PlacedBuilding): readonly EraModel[] => {
      const density = lot.density ?? ZoneDensity.MEDIUM, key = `${lot.type}:${density}`;
      let models = eraModels.get(key);
      if (!models) {
        models = eraModelIds(lot.type, density, cultureId)
          .filter(id => assumeModels || this.residentialModels.has(id) || this.loading.has(id))
          .map(id => ({ id, ...getResidentialModelFootprint(id)! }));
        eraModels.set(key, models);
      }
      return models;
    };
    const eraLots = buildings.filter(b => !b.parcel && !b.farm && isZone(b.type) && !this.liveDesigns.has(b.id) && eraModelsFor(b).length > 0);
    if (eraLots.length) {
      const occupied = new Set(buildings.filter(b => !b.parcel).flatMap(b => {
        const { x, z, w, d } = buildingFootprint(b);
        return Array.from({ length: w * d }, (_, i) => `${x + i % w},${z + Math.floor(i / w)}`);
      }));
      const sites = planEraSites(eraLots, eraModelsFor, {
        open: (x, z) => {
          const cell = grid?.[x]?.[z];
          return !!cell && !cell.terrain && !cell.buildingId && !cell.railId && !cell.parcelIds?.length && !occupied.has(`${x},${z}`) && !roads.has(`${x},${z}`);
        },
        paved: (x, z) => isPaved(roads.get(`${x},${z}`)?.type),
        roll: (x, z) => hash(x, z, 44),
      });
      for (const { owner, tiles, model, x, z, w, d } of sites) {
        for (const tile of tiles) taken.add(`${tile.position.x},${tile.position.z}`);
        const grown = tiles.filter(tile => (tile.developmentLevel ?? 0) > 0);
        const lot = grown.find(tile => tile.type === owner.type) ?? grown[0];
        if (!lot) continue;
        const unit = this.unit({ ...lot, type: owner.type, position: { x, z } }, w, d, lot.density ?? ZoneDensity.MEDIUM, hash(x, z), roads, style, skyline, model.id);
        // It stays the same building as more of its land develops.
        units.push({ ...unit, key: `era:${x},${z}:${model.id}` });
      }
    }

    // A modern town has imported buildings here and there among its own.
    if ((cultureId ?? getActiveCulture().id) === DEFAULT_CULTURE_ID && !rules?.maxBuildingHeight) {
      const zones = buildings.filter(b => !b.parcel && !b.farm && isZone(b.type));
      for (const site of planModernSites(zones, {
        taken: lot => taken.has(`${lot.position.x},${lot.position.z}`) || this.liveDesigns.has(lot.id),
        paved: (x, z) => isPaved(roads.get(`${x},${z}`)?.type),
        roll: hash,
      }, MODERN_MODELS.filter(model => hasExtraModel(model.id)))) {
        if (!isModernSiteGrown(site)) continue;
        const { model: { id }, lot, tiles, x, z, w, d, facing } = site;
        // Only what a town has is fetched. Without its model the site is built up as any other.
        if (!assumeModels) this.requestModel(id);
        if (!assumeModels && !this.residentialModels.has(id) && !this.loading.has(id)) continue;
        for (const tile of tiles) taken.add(`${tile.position.x},${tile.position.z}`);
        const unit = this.unit(lot, w, d, lot.density ?? ZoneDensity.MEDIUM, hash(x, z), roads, style, skyline, id, false, -1, facing);
        units.push({ ...unit, key: `modern:${x},${z}:${id}` });
      }
    }

    const skipModernHighRes = isExclusiveCultureResidentialMode()
      && getDLCResidentialModelIds(cultureId, 'residential', ZoneDensity.HIGH).length > 0;
    // A mixed-use corner requires both street frontages and an entire developed high-density site.
    const dense = skipModernHighRes ? [] : [...lots.values()].filter(lot => lot.type === BuildingType.ZONE_RESIDENTIAL && lot.density === ZoneDensity.HIGH)
      .sort((a, b) => a.position.z - b.position.z || a.position.x - b.position.x);
    for (const lot of dense) {
      const { x, z } = lot.position;
      const keys = [`${x},${z}`, `${x + 1},${z}`, `${x},${z + 1}`, `${x + 1},${z + 1}`];
      const site = keys.map(key => lots.get(key));
      if (site.some((cell, i) => !cell || cell.type !== lot.type || cell.density !== lot.density ||
        taken.has(keys[i]) || this.liveDesigns.has(cell.id))) continue;
      const street = SIDES.map(([dx, dz]) => {
        const sx = x + Math.max(dx, 0) * 2 + Math.min(dx, 0);
        const sz = z + Math.max(dz, 0) * 2 + Math.min(dz, 0);
        return [0, 1].every(i => isPaved(roads.get(`${sx + i * Math.abs(dz)},${sz + i * Math.abs(dx)}`)?.type));
      });
      const facing = street.findIndex((present, i) => present && street[(i + 3) % 4]);
      if (facing < 0) continue;
      const stage = Math.min(...site.map(cell => cell!.developmentLevel!));
      const size = 1.40;
      const common = {
        lotId: lot.id, kind: TOWER, seed: hash(x, z), x: x + 1, z: z + 1, w: size, d: size,
        cells: { x, z, w: 2, d: 2 },
      };
      const chinese = hash(x, z, 181) >= 0.5;
      if (!fits(chinese ? chineseCornerHeight(3) : cornerHeight(3))) continue;
      if (chinese) {
        const design = planChineseCorner(channel => hash(x, z, 189 + channel));
        const key = `${lot.id}:chinese-corner`;
        units.push({
          ...common, key, wall: design.wall, h: chineseCornerHeight(stage),
          residential: { family: 'chinese-corner', facing }, chineseCorner: { design, stage },
          doorOffset: chineseCornerDoor(design) * size,
          pascalTarget: { id: lot.id, key, cottage: false, office: false, initialFloors: stage + 2, name: 'Chinese corner apartments' },
        });
      } else {
        const design = planCorner(channel => hash(x, z, 155 + channel));
        const key = `${lot.id}:new-york-corner`;
        units.push({
          ...common, key, wall: design.brick, h: cornerHeight(stage),
          residential: { family: 'new-york-corner', facing }, corner: { design, stage, side: 1 },
          doorOffset: cornerDoor(design) * size,
          pascalTarget: { id: lot.id, key, cottage: false, office: false, initialFloors: stage + 2, name: 'New York corner apartments' },
        });
      }
      keys.forEach(key => taken.add(key));
    }

    const skipModernCourtyard = isExclusiveCultureResidentialMode()
      && getDLCResidentialModelIds(cultureId, 'residential', ZoneDensity.MEDIUM).length > 0;
    // Claim 2×2 courtyard sites before same-level apartment merging. A single
    // tile upgrading can never change the site's anchor, footprint or seed.
    const candidates = skipModernCourtyard || !fits(4 * COURTYARD_FLOOR_HEIGHT + 0.05) ? [] : [...lots.values()].filter(lot => lot.type === BuildingType.ZONE_RESIDENTIAL
      && (lot.density ?? ZoneDensity.MEDIUM) === ZoneDensity.MEDIUM)
      .sort((a, b) => a.position.z - b.position.z || a.position.x - b.position.x);
    const medium = new Map(candidates.map(lot => [`${lot.position.x},${lot.position.z}`, lot]));
    for (const lot of candidates) {
      const { x, z } = lot.position;
      if (complexCandidate(x, z, cultureId)) continue; // Keep the imported complex candidates.
      const keys = [`${x},${z}`, `${x + 1},${z}`, `${x},${z + 1}`, `${x + 1},${z + 1}`];
      const site = keys.map(key => medium.get(key));
      if (site.some((cell, i) => !cell || taken.has(keys[i]) || this.liveDesigns.has(cell.id))) continue;
      const facing = SIDES.findIndex(([dx, dz]) => {
        const sx = x + Math.max(dx, 0) * 2 + Math.min(dx, 0);
        const sz = z + Math.max(dz, 0) * 2 + Math.min(dz, 0);
        return isPaved(roads.get(`${sx},${sz}`)?.type)
          || isPaved(roads.get(`${sx + Math.abs(dz)},${sz + Math.abs(dx)}`)?.type);
      });
      if (facing < 0) continue;
      const [fx, fz] = SIDES[facing];
      const design = planCourtyard(channel => hash(x, z, 130 + channel));
      const stage = Math.min(...site.map(cell => cell!.developmentLevel!));
      const key = `${lot.id}:courtyard`;
      units.push({
        key, lotId: lot.id, kind: TOWER, wall: design.wall, seed: hash(x, z),
        x: x + 1 - fx * 0.035, z: z + 1 - fz * 0.035, w: 1.61, d: 1.61, h: (stage === 3 ? 4 : 3) * COURTYARD_FLOOR_HEIGHT + 0.05,
        residential: { family: 'courtyard', facing }, courtyard: { design, stage, plants: this.gardenPlants.has(styleIdOf(style)) },
        cells: { x, z, w: 2, d: 2 },
        pascalTarget: { id: lot.id, key, cottage: false, office: false, initialFloors: 3, name: 'Courtyard apartments' },
      });
      keys.forEach(key => taken.add(key));
    }

    for (const [key, lot] of lots) {
      if (taken.has(key)) continue;
      const { x, z } = lot.position;
      const density = lot.density ?? ZoneDensity.MEDIUM;
      const roll = hash(x, z);
      const matches = (w: number, d: number) => {
        for (let dx = 0; dx < w; dx++) {
          for (let dz = 0; dz < d; dz++) {
            const id = `${x + dx},${z + dz}`;
            const other = lots.get(id);
            if (!other || taken.has(id) || (other !== lot && this.liveDesigns.has(other.id))
              || other.type !== lot.type || other.density !== lot.density
              || other.developmentLevel !== lot.developmentLevel) return false;
          }
        }
        return true;
      };
      // Works come in more sizes, so that an estate is not a grid of equal boxes.
      const industrial = lot.type === BuildingType.ZONE_INDUSTRIAL;
      const shapes: Array<[number, number]> = industrial && roll < (density === ZoneDensity.HIGH ? 0.6 : 0.25) ? [[2, 2], [2, 1], [1, 2]]
        : industrial ? (hash(x, z, 203) < 0.5 ? [[2, 1], [1, 2]] : [[1, 2], [2, 1]])
        : density === ZoneDensity.HIGH ? [[2, 2], [2, 1], [1, 2]]
        : density === ZoneDensity.MEDIUM
          ? (roll < 0.5 ? [[2, 1], [1, 2]] : [[1, 2], [2, 1]]) : [];
      const candidate = lot.type === BuildingType.ZONE_RESIDENTIAL && density === ZoneDensity.MEDIUM
        ? complexCandidate(x, z, cultureId) : undefined;
      const candidateReady = candidate !== undefined && (fits(COMPLEX_HEIGHT) || bringsOwnFront(candidate)) && (this.residentialModels.has(candidate) || this.loading.has(candidate));
      const footprint = candidateReady ? getResidentialModelFootprint(candidate) : undefined;
      const fitsFullFootprint = Boolean(footprint && matches(footprint.w, footprint.d));
      const imported = candidateReady && fitsFullFootprint ? candidate : undefined;
      const [w, d] = fitsFullFootprint && imported ? [footprint!.w, footprint!.d]
        : shapes.find(([sw, sd]) => matches(sw, sd)) ?? [1, 1];
      for (let dx = 0; dx < w; dx++) for (let dz = 0; dz < d; dz++) taken.add(`${x + dx},${z + dz}`);
      const rowFacing = lowLots.has(key) && fits(rowhouseHeight(3)) ? SIDES.findIndex(([fx, fz]) =>
        isPaved(roads.get(`${x + fx},${z + fz}`)?.type) && [-1, 1].some(sign => {
          const nx = x + sign * fz, nz = z - sign * fx;
          return lowLots.has(`${nx},${nz}`) && isPaved(roads.get(`${nx + fx},${nz + fz}`)?.type);
        })) : -1;
      units.push(this.unit(lot, w, d, density, roll, roads, style, skyline, imported, false, rowFacing));
    }
    if (featuredApartment && fits(COMPLEX_HEIGHT)) {
      let selected: { index: number; lot: PlacedBuilding } | undefined;
      units.forEach((unit, index) => {
        if (!unit.cells || unit.importedResidential || unit.awaitingModel || unit.courtyard) return;
        const lot = lots.get(`${unit.cells.x},${unit.cells.z}`);
        if (!lot || lot.type !== BuildingType.ZONE_RESIDENTIAL || (lot.density ?? ZoneDensity.MEDIUM) !== ZoneDensity.MEDIUM) return;
        if (!selected || lot.placedAt < selected.lot.placedAt
          || (lot.placedAt === selected.lot.placedAt && lot.id < selected.lot.id)) selected = { index, lot };
      });
      if (selected) {
        const { index, lot } = selected;
        const { x, z, w, d } = units[index].cells!;
        units[index] = this.unit(lot, w, d, ZoneDensity.MEDIUM, hash(x, z), roads, style, skyline, undefined, true);
      }
    }
    for (const b of buildings) {
      if (isRoad(b.type) || isRailTrack(b.type) || isZone(b.type) || isCityWall(b.type) || isUtilityConduit(b.type) || hasServiceModel(b.type, cultureId)
        || b.type === BuildingType.PARK || b.type === BuildingType.PARKING || isStuntPiece(b.type)) continue;
      // Fleet depots and forecourts open onto the road, as do public doors drawn from a floor plan.
      const forecourt = b.type === BuildingType.AUTO_GARAGE || b.type === BuildingType.GAS_STATION;
      const fleet = isFleetBuilding(b.type);
      const facing = fleet || forecourt || FLOOR_PLANS[b.type] ? findDepotDriveway(b, roads).facing : 'S';
      const site = fleet
        ? { ...buildingFootprint(b), ...modelFront?.(b) }
        : buildingFootprint(b);
      for (const unit of CityBuildings.layoutServiceUnits(b.type, b.position.x, b.position.z, b.id, b.orientation, facing)) {
        units.push({ ...unit, site });
      }
    }
    return units;
  }

  /** Distinct architectural massing for public & civic buildings, with lit windows and coloured roofs. */
  private static layoutServiceUnits(
    type: BuildingType, x: number, z: number, id: string, orientation?: RoadOrientation,
    drivewayFacing: DrivewayFacing = 'S',
  ): Unit[] {
    const def = BUILDING_DEFS[type];
    const { w, d } = getEffectiveSize(type, orientation);
    const color = new THREE.Color(def.color);
    const accent = color.clone().lerp(new THREE.Color(0x585c62), 0.2).getHex();
    const seed = hash(Math.round(x) + 31, Math.round(z) + 17, 9) * 0.5;
    const h = 0.5 + def.height * 0.2;
    const pad = Math.min(w, d) === 1 ? 0.18 : 0.24;
    const bw = w - 2 * pad;
    const bd = d - 2 * pad;
    const defaultWall = color.clone().lerp(new THREE.Color(0xf1ece2), 0.78).getHex();
    const cx = x + w / 2;
    const cz = z + d / 2;

    /** Turns a lot-local offset so that +z faces `facing`. */
    const turn = (rx: number, rz: number, facing: DrivewayFacing): [number, number] => {
      switch (facing) {
        case 'N': return [-rx, -rz];
        case 'E': return [rz, -rx];
        case 'W': return [-rz, rx];
        default: return [rx, rz];
      }
    };
    // Hand-placed massing only turns on square lots.
    const massingFacing: DrivewayFacing = w === d ? drivewayFacing : 'S';

    /** A block given by its edges, in cells from the centre of the lot. */
    const at = (
      partId: string, x0: number, z0: number, x1: number, z1: number, height: number,
      opts?: { kind?: number; wall?: number; seedOffset?: number }, facing = massingFacing,
    ): Unit => {
      const [rx, rz] = turn((x0 + x1) / 2, (z0 + z1) / 2, facing);
      const sideways = facing === 'E' || facing === 'W';
      return {
        key: `${id}@${x},${z}:${partId}`,
        kind: opts?.kind ?? SHOP,
        wall: opts?.wall ?? defaultWall,
        seed: (seed + (opts?.seedOffset ?? 0)) % 1,
        accent,
        x: cx + rx,
        z: cz + rz,
        w: sideways ? z1 - z0 : x1 - x0,
        d: sideways ? x1 - x0 : z1 - z0,
        h: height,
      };
    };

    /** A block given as fractions of the lot inside its padding. */
    const box = (
      partId: string, u0: number, v0: number, u1: number, v1: number, height: number,
      opts?: { kind?: number; wall?: number; seedOffset?: number },
    ): Unit => at(partId,
      pad + u0 * bw - w / 2, pad + v0 * bd - d / 2,
      pad + u1 * bw - w / 2, pad + v1 * bd - d / 2, height, opts);

    const planned = (wall: number): Unit[] => {
      const plan = FLOOR_PLANS[type]!;
      // An oblong plan fits its lot either way round only: a quarter turn when the lot is turned.
      const facing: DrivewayFacing = def.size.w === def.size.d ? drivewayFacing
        : orientation === 'NS' ? (drivewayFacing === 'W' ? 'W' : 'E') : (drivewayFacing === 'N' ? 'N' : 'S');
      const door = plan.streetDoor;
      const [rx, rz] = turn(door.x, door.z, facing);
      const [fx, fz] = turn(0, 1, facing);
      const sideways = facing === 'E' || facing === 'W';
      const units = plan.wings.map(wing => {
        const unit = at(wing.id, wing.x0, wing.z0, wing.x1, wing.z1, h * wing.height,
          { kind: { tower: TOWER, shop: SHOP, works: WORKS }[wing.style], wall: wing.wall ?? wall, seedOffset: wing.seedOffset }, facing);
        unit.civic = true;
        unit.bareRoof = wing.bareRoof;
        // The wing carrying the public door also carries the way in.
        if (door.x > wing.x0 && door.x < wing.x1 && Math.abs(door.z - wing.z1) < 1e-6) {
          // Adding zero turns -0 from a rotation back into 0.
          unit.planDoor = { x: cx + rx, z: cz + rz, fx: fx + 0, fz: fz + 0, width: door.width, plan, name: def.label };
        }
        return unit;
      });
      units[0].details = plan.details?.map(part => {
        const [ox, oz] = turn(part.x, part.z, facing);
        return { ...part, x: cx + ox, z: cz + oz, w: sideways ? part.d : part.w, d: sideways ? part.w : part.d };
      });
      return units;
    };

    switch (type) {
      case BuildingType.EDU_LIBRARY:
        return planned(0xeadbc5);

      case BuildingType.POLICE_HQ:
        return planned(color.clone().lerp(new THREE.Color(0xe6ecf2), 0.58).getHex());

      case BuildingType.HEALTH_RESEARCH_CENTER:
        return planned(0xe3ebf0);

      case BuildingType.POLICE_STATION:
      case BuildingType.POLICE_ACADEMY:
        return planned(color.clone().lerp(new THREE.Color(0xe6ecf2), 0.65).getHex());

      case BuildingType.POLICE_JAIL:
        return planned(0xb5bcc2);

      case BuildingType.FIRE_STATION: {
        const units = planned(FIRE_STATION_WALL);
        units.forEach((unit, i) => {
          unit.fireStation = i ? {} : { at: { x: cx, z: cz, yaw: drivewayFacingToYaw(drivewayFacing) } };
        });
        return units;
      }

      case BuildingType.FIRE_HQ:
        return planned(color.clone().lerp(new THREE.Color(0xf0dfd8), 0.56).getHex());

      case BuildingType.FIRE_TRAINING: {
        const wall = color.clone().lerp(new THREE.Color(0xf0dfd8), 0.56).getHex();
        return [
          box('house', 0.04, 0.06, 0.72, 0.56, h * 0.96, { kind: TOWER, wall }),
          box('bays', 0.04, 0.56, 0.86, 0.96, h * 0.54, { kind: SHOP, wall }),
          box('drill-tower', 0.74, 0.04, 0.98, 0.34, h * 1.52, { kind: TOWER, wall, seedOffset: 0.21 }),
        ];
      }

      case BuildingType.AUTO_GARAGE: {
        // Workshop across the back, with an open forecourt towards the road
        // where drivers pull in for repairs.
        const wall = 0xe9e4da;
        return [
          box('workshop', -0.2, -0.22, 0.82, 0.34, h * 0.62, { kind: SHOP, wall }),
          box('office', 0.82, -0.22, 1.2, 0.18, h * 0.5, { kind: SHOP, wall: 0xc75b2a, seedOffset: 0.17 }),
        ];
      }

      case BuildingType.GAS_STATION: {
        // Shop kiosk across the back and a tall price pylon at the corner,
        // leaving the forecourt open for cars pulling in to fill up.
        return [
          box('kiosk', 0.0, -0.22, 0.78, 0.22, h * 0.45, { kind: SHOP, wall: 0xf3f1ea }),
          box('price-pylon', 1.06, -0.22, 1.2, -0.08, h * 1.1, { kind: SHOP, wall: 0x1f8a4c, seedOffset: 0.31 }),
        ];
      }

      case BuildingType.HEALTH_CLINIC:
      case BuildingType.HEALTH_HOSPITAL:
        return planned(0xf0f4f5);

      case BuildingType.EDU_ELEMENTARY:
      case BuildingType.EDU_HIGH_SCHOOL:
      case BuildingType.EDU_UNIVERSITY:
        return planned(0xe8d9c3);

      case BuildingType.GOV_CITY_HALL:
      case BuildingType.GOV_COURTHOUSE:
      case BuildingType.GOV_PARLIAMENT:
        return planned(0xece7dc);

      case BuildingType.ART_THEATER:
      case BuildingType.ART_CONCERT_HALL:
      case BuildingType.ART_GALLERY:
      case BuildingType.TOUR_MUSEUM:
        return planned(0xece3d0);

      default: {
        if (w === 1 || d === 1) return [box('main', 0.06, 0.06, 0.94, 0.94, h)];
        return [
          box('west-gallery', 0.02, 0.08, 0.36, 0.9, h * 0.88),
          box('east-gallery', 0.64, 0.08, 0.98, 0.9, h * 0.88, { seedOffset: 0.21 }),
          box('atrium', 0.36, 0.16, 0.64, 0.82, h * 1.06, { kind: TOWER }),
        ];
      }
    }
  }

  private unit(
    lot: PlacedBuilding, w: number, d: number, density: ZoneDensity, roll: number,
    roads: RoadMap, style: CityStyle, skyline: number, imported?: ResidentialModelId, juniperCourt = false, rowFacing = -1,
    importedFront?: number,
  ): Unit {
    const { x, z } = lot.position;
    const level = lot.developmentLevel!;
    const roll2 = hash(x, z, 5);
    const isResidential = lot.type === BuildingType.ZONE_RESIDENTIAL;
    const suburban = isResidential && density === ZoneDensity.LOW;
    const office = lot.type === BuildingType.ZONE_COMMERCIAL && density === ZoneDensity.HIGH;
    let liveDesign = isResidential || office ? this.liveDesigns.get(lot.id) : undefined;
    const parisian = haussmannHeight(2) <= this.heightCap;
    const awaitingModel = !liveDesign && ((juniperCourt && this.loading.has(JUNIPER_COURT_MODEL))
      || (imported !== undefined && this.loading.has(imported))
      || (isResidential && density === ZoneDensity.HIGH && parisian && this.loading.has('haussmann')));
    if (juniperCourt && !liveDesign && !awaitingModel) {
      const models = this.residentialModels.get(JUNIPER_COURT_MODEL)
        ?? (this.juniperPreview ??= buildPascalExterior(JUNIPER_COURT_BUILDING));
      liveDesign = { building: JUNIPER_COURT_BUILDING, models };
    }
    // Keep clear of the sidewalk on every side that fronts a street.
    const front = SIDES.map(([dx, dz]) => {
      for (let i = 0; i < w; i++) {
        for (let k = 0; k < d; k++) if (isPaved(roads.get(`${x + i + dx},${z + k + dz}`)?.type)) return true;
      }
      return false;
    });
    const gap = suburban ? 0.14 : density === ZoneDensity.HIGH ? 0.05 : 0.06;
    const inset = front.map(facing => facing ? SIDEWALK + (suburban ? 0.07 : 0.02) : gap);
    const x0 = x + inset[2], x1 = x + w - inset[0];
    const z0 = z + inset[3], z1 = z + d - inset[1];
    let bw = x1 - x0, bd = z1 - z0;
    let cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;

    let kind = TOWER;
    let wall = pick(style.downtown, roll2);
    const base = getZoneLevelDef(lot.type as ZoneType, lot.density, level).height;
    let h: number;
    if (suburban) {
      kind = HOUSE;
      wall = pick(style.houses, roll2);
      h = 0.3 + level * 0.07 + roll * 0.06;
      // Houses vary in size and sit towards the street. A model has the whole of its site.
      const sw = imported ? bw : Math.min(bw, 0.52 + roll * 0.12), sd = imported ? bd : Math.min(bd, 0.46 + roll2 * 0.12);
      cx += (front[0] ? 1 : 0) * (bw - sw) / 2 - (front[2] ? 1 : 0) * (bw - sw) / 2;
      cz += (front[1] ? 1 : 0) * (bd - sd) / 2 - (front[3] ? 1 : 0) * (bd - sd) / 2;
      bw = sw;
      bd = sd;
    } else if (lot.type === BuildingType.ZONE_INDUSTRIAL) {
      kind = WORKS;
      wall = pick(style.industry, roll2);
      h = Math.min(0.45 + base * 0.1, this.heightCap);
    } else if (lot.type === BuildingType.ZONE_COMMERCIAL && density !== ZoneDensity.HIGH) {
      kind = SHOP;
      wall = pick(style.shops, roll2);
      h = base * (density === ZoneDensity.LOW ? 0.24 : 0.32) * (0.85 + roll * 0.3);
    } else if (density === ZoneDensity.MEDIUM) {
      wall = pick(style.apartments, roll2);
      h = base * 0.36 * (0.85 + roll * 0.3);
    } else {
      // Uneven heights make a skyline; a few landmarks stand above the rest.
      h = base * (w * d > 1 ? 0.5 : 0.36) * (0.7 + roll * 0.45 + (roll2 > 0.9 ? 0.35 : 0));
    }
    if (kind === TOWER || kind === SHOP) {
      h = Math.min(Math.max(0.45, h * skyline), this.heightCap);
    }
    // Low-density shops start out as one modelled shop, the same height in every city.
    const cornerShop = !imported && kind === SHOP && density === ZoneDensity.LOW && level === 1
      && CORNER_SHOP_HEIGHT <= this.heightCap;
    if (cornerShop) h = CORNER_SHOP_HEIGHT;
    // Likewise the three-storey block that medium-density commerce starts out as.
    const commercialBlock = !imported && lot.type === BuildingType.ZONE_COMMERCIAL && density === ZoneDensity.MEDIUM && level === 1
      && COMMERCIAL_BLOCK_HEIGHT <= this.heightCap;
    if (commercialBlock) h = COMMERCIAL_BLOCK_HEIGHT;

    let residential: ResidentialDesign | undefined;
    if (suburban || (isResidential && density === ZoneDensity.MEDIUM) || liveDesign) {
      const families: ResidentialFamily[] = suburban ? ['cottage', 'gable', 'flat'] : ['balcony', 'cornice', 'terrace'];
      const streets = front.flatMap((onStreet, side) => onStreet ? [side] : []);
      residential = {
        family: families[Math.floor(hash(x, z, 31) * families.length)],
        facing: importedFront ?? (streets.length ? streets[Math.floor(hash(x, z, 32) * streets.length)] : 1),
      };
    }

    if (rowFacing >= 0 && !liveDesign && !imported) {
      const [fx, fz] = SIDES[rowFacing];
      const span = 0.98 - (front[(rowFacing + 1) % 4] ? SIDEWALK : 0) - (front[(rowFacing + 3) % 4] ? SIDEWALK : 0);
      const design = planRowhouse(Math.floor(hash(x, z, 89) * 0x100000000), span);
      const depth = Math.min(0.62, (fx ? x1 - x0 : z1 - z0) - 0.06);
      const offset = 0.5 - SIDEWALK - depth / 2 - 0.075;
      // Keep the occupied facade standing when a new storey appears.
      const key = `${lot.id}:rowhouse`;
      return {
        key, lotId: lot.id, kind: HOUSE, wall, seed: roll, residential: { family: 'rowhouse', facing: rowFacing },
        rowhouse: { design, stage: level }, x: x + 0.5 + fx * offset + (fx ? 0 : (Number(front[2]) - Number(front[0])) * SIDEWALK / 2),
        z: z + 0.5 + fz * offset + (fz ? 0 : (Number(front[3]) - Number(front[1])) * SIDEWALK / 2),
        w: fx ? depth : span, d: fx ? span : depth, h: rowhouseHeight(level),
        doorOffset: design.doorX * span, cells: { x, z, w, d },
        pascalTarget: { id: lot.id, key, cottage: false, office: false, initialFloors: level + 1, name: 'Brick rowhouse' },
      };
    }
    if (residential?.family === 'cottage' && !liveDesign && !imported) {
      const [fx, fz] = SIDES[residential.facing];
      const design = planCottage(channel => hash(x, z, 100 + channel));
      // Reserve space for the eventual wing before the first cottage is built.
      const width = Math.min(x1 - x0, fx ? 0.76 : 0.85);
      const depth = Math.min(z1 - z0, fx ? 0.85 : 0.76);
      const key = `${lot.id}:cottage`;
      return {
        key, lotId: lot.id, kind: HOUSE, wall, seed: roll, residential, cottage: { design, stage: level },
        x: (x0 + x1) / 2 + fx * (x1 - x0 - width) / 2,
        z: (z0 + z1) / 2 + fz * (z1 - z0 - depth) / 2,
        w: width, d: depth, h: COTTAGE_HEIGHT, doorOffset: design.doorX * (fx ? depth : width),
        cells: { x, z, w, d },
        pascalTarget: { id: lot.id, key, cottage: true, office: false, initialFloors: 1, name: 'Garden cottage' },
      };
    }
    const id = imported;
    const streetsForImported = front.flatMap((onStreet, side) => onStreet ? [side] : []);
    const facing = residential?.facing ?? importedFront ?? (streetsForImported.length ? streetsForImported[Math.floor(hash(x, z, 32) * streetsForImported.length)] : 1);
    const model = liveDesign?.models[facing] ?? (id && this.residentialModels.get(id)?.[facing]);
    const importedResidential = model && !liveDesign ? id : undefined;
    let doorOffset: number | undefined;
    if (model) {
      const packed = id && !liveDesign && bringsOwnFront(id) ? getResidentialModelFootprint(id) : undefined;
      // On a site larger than its own a pack's building keeps its size, and on any it stands at the street.
      const side = SIDES[facing][0] ? [packed?.d, packed?.w] : [packed?.w, packed?.d];
      const scale = Math.min(Math.min(bw, side[0] ?? bw) / model.size.x, Math.min(bd, side[1] ?? bd) / model.size.z);
      if (packed) {
        cx += SIDES[facing][0] * (bw - model.size.x * scale) / 2;
        cz += SIDES[facing][1] * (bd - model.size.z * scale) / 2;
      }
      bw = model.size.x * scale;
      bd = model.size.z * scale;
      if (liveDesign && model.entry) {
        const [fx, fz] = SIDES[facing];
        doorOffset = fz * model.entry.x * bw - fx * model.entry.z * bd;
      }
      // Edited storeys retain Pascal's vertical proportions even on narrow plots.
      if (liveDesign && (!suburban || liveDesign.building.floors.length > 1)) h = model.size.y;
      else if (!liveDesign) h = model.size.y * scale;
    }

    // High-density homes are Paris blocks: ground floor, a few storeys and a mansard.
    let haussmann: Unit['haussmann'];
    if (isResidential && density === ZoneDensity.HIGH && !liveDesign && !imported && parisian && this.haussmannKit) {
      const streets = front.flatMap((onStreet, side) => onStreet ? [side] : []);
      let floorCap = 9;
      while (haussmannHeight(floorCap) > this.heightCap) floorCap--;
      const floors = Math.min(floorCap, Math.max(2, Math.round((2 + level + (roll < 0.5 ? 0 : 1)) * skyline)));
      const detail = hash(x, z, 61);
      haussmann = {
        design: {
          floors,
          dormers: hash(x, z, 62) < 0.7,
          exteriorBalconies: hash(x, z, 63) < 0.5,
          detail: detail < 0.2 ? -1 : detail < 0.6 ? 0 : 1,
        },
        facing: streets.length ? streets[Math.floor(hash(x, z, 32) * streets.length)] : 1,
        streets,
      };
      h = haussmannHeight(floors);
      wall = 0xd9cdb4;
    }

    // Gable and flat houses, apartments and office towers sometimes take an L or U plan.
    const use: ZoneUse | undefined = model || id ? undefined
      : residential ? suburban ? 'house' : 'apartment' : office ? 'office' : undefined;
    const draw = hash(x, z, 77);
    const shape = use && draw < L_SHARE + U_SHARE && Math.min(bw, bd) >= 0.45
      ? ZONE_PLANS.find(p => p.use === use && p.shape === (draw < L_SHARE ? 'L' : 'U')) : undefined;
    let shaped: Pick<Unit, 'blocks' | 'planDoor'> = {};
    if (shape) {
      const streets = front.flatMap((onStreet, side) => onStreet ? [side] : []);
      const side = residential?.facing ?? (streets.length ? streets[Math.floor(hash(x, z, 32) * streets.length)] : 1);
      const laid = shapeBlocks(shape, cx, cz, bw, bd, side);
      shaped = { blocks: laid.blocks, planDoor: { ...laid.door, plan: shape.plan, name: shape.name } };
    }

    let works: WorksPart[] | undefined;
    let frontFacing: number | undefined;
    let sawmill: SawmillDesign | undefined;
    const family = !imported && kind === WORKS && !this.lowRise ? worksFamily(x, z) : 'classic';
    if (family !== 'classic') {
      const streets = front.flatMap((onStreet, side) => onStreet ? [side] : []);
      const side = streets.length ? streets[Math.floor(hash(x, z, 32) * streets.length)] : 1;
      const laid = layoutWorks(family, { x: cx, z: cz, w: bw, d: bd, h, level, front: SIDES[side] }, channel => hash(x, z, 210 + channel));
      works = laid.parts;
      frontFacing = side;
      if (family === 'timber' && density === ZoneDensity.LOW && level === 1 && w === 1 && d === 1) {
        const { side: millSide, ...colors } = timberLook(channel => hash(x, z, 210 + channel));
        sawmill = { facing: side, mirrored: millSide > 0, ...colors };
        works = sawmillYard(sawmill, { x: cx, z: cz, w: bw, d: bd }, SIDES[side]);
      }
      shaped = { blocks: laid.blocks.map(block => ({ ...block, front: false })) };
    }

    const key = `${lot.id}:${level}`;
    // A shop keeps its trade as it grows, and always faces the road.
    const shop = kind === SHOP ? {
      kind: shopKindFor(hash(x, z, 301)),
      facing: shopRoadFacing(x, z, w, d, roads, hash(x, z, 32)),
    } : undefined;
    if (commercialBlock) doorOffset = commercialBlockDoor(SIDES[shop!.facing][0] ? bd : bw);
    const pascalTarget = isResidential || office ? {
      id: lot.id, key, cottage: residential?.family === 'cottage', office,
      initialFloors: suburban ? 1 : density === ZoneDensity.HIGH ? 6 : 3,
      template: juniperCourt ? 'juniper-court' as const : undefined,
      name: juniperCourt ? JUNIPER_COURT_NAME : undefined,
    } : undefined;
    return {
      key, awaitingModel, lotId: lot.id, kind, x: cx, z: cz, w: bw, d: bd, h, wall,
      seed: hash(x, z, 9), residential, importedResidential, importedFacing: importedResidential ? facing : undefined, liveDesign, doorOffset, pascalTarget, cells: { x, z, w, d }, haussmann, works, frontFacing, shop, cornerShop, commercialBlock, sawmill, ...shaped,
    };
  }

  // ── Meshes ────────────────────────────────────────────────

  /** Every part of these buildings, by the batch it belongs to. */
  private draftUnits(units: readonly Unit[], style: CityStyle): Map<string, { look: BatchLook; drafts: Draft[] }> {
    const batches = new Map<string, { look: BatchLook; drafts: Draft[] }>();
    if (!units.length) return batches;
    const walls: RoofDraft[] = [];
    const slabs: RoofDraft[] = [];
    const hips: RoofDraft[] = [];
    const worksGables: RoofDraft[] = [];
    const entries: RoofDraft[] = [];
    const complexEntries: RoofDraft[] = [];
    const serviceEntries: RoofDraft[] = [];
    const balconies: RoofDraft[] = [];
    const saws: RoofDraft[] = [];
    const vaults: RoofDraft[] = [];
    const belts: RoofDraft[] = [];
    const spheres: RoofDraft[] = [];
    const stacks: RoofDraft[] = [];
    /** Rooftop plant: boxes, then round things (fans, tanks, vents), then the caps on water towers. */
    const kit: RoofDraft[] = [];
    const drums: RoofDraft[] = [];
    const caps: RoofDraft[] = [];
    const foot = BUILDING_BASE;
    /** Kit modules of Paris blocks, by module name. */
    const haussmann = new Map<string, Array<{ unit: Unit; matrix: THREE.Matrix4 }>>();

    for (const u of units) {
      if (u.rowhouse || u.cottage || u.courtyard || u.corner || u.chineseCorner || u.liveDesign || u.cornerShop || u.commercialBlock || u.sawmill) continue;
      if (u.haussmann) {
        const { design, facing, streets } = u.haussmann;
        const instances = layoutHaussmann({
          x: u.x, z: u.z, w: u.w, d: u.d, y: foot,
          facing: SIDES[facing], streets: streets.map(side => SIDES[side]),
        }, design);
        for (const { key, matrix } of instances) {
          let list = haussmann.get(key);
          if (!list) haussmann.set(key, (list = []));
          list.push({ unit: u, matrix });
        }
        continue;
      }
      if (u.importedResidential && bringsOwnFront(u.importedResidential)) continue; // It has its own door.
      if (u.importedResidential) {
        // A small lobby portal on the plot perimeter stays reachable despite the
        // complex's conservative collision envelope and any recessed model doors.
        const [fx, fz] = SIDES[u.importedFacing!];
        const depth = fx ? u.w : u.d;
        const front = (across: number, outward: number, y: number, w: number, h: number, d: number, color: number) =>
          complexEntries.push({ unit: u,
            x: u.x + fx * (depth / 2 + outward) - fz * across,
            z: u.z + fz * (depth / 2 + outward) + fx * across,
            y, w: fx ? d : w, h, d: fx ? w : d, color });
        front(0, -0.02, foot, 0.28, 0.29, 0.08, style.walk);
        front(0, 0.022, foot + 0.004, 0.22, 0.26, 0.008, 0x29383f);
        front(0, 0.028, foot + 0.13, 0.008, 0.13, 0.008, 0xb7c9c3);
        for (const side of [-1, 1])
          front(side * 0.025, 0.03, foot + 0.105, 0.008, 0.035, 0.008, 0xc5b48b);
        front(0, 0.04, foot + 0.29, 0.34, 0.025, 0.12, style.walk);
        front(0, 0.03, WALK_Y, 0.34, 0.008, 0.14, style.walk);
        continue;
      }
      const part = (list: RoofDraft[], y: number, w: number, h: number, d: number, color: number, x = u.x, z = u.z) =>
        list.push({ unit: u, x, y, z, w, h, d, color });
      if (u.residential) {
        const lists = { walls, slabs, hips, entries, balconies, stacks };
        for (const block of u.blocks ?? [undefined]) this.addResidential(u, style, lists, block);
        continue;
      }
      if (u.works) {
        for (const { shape, x, y, z, w, h, d, color, yaw } of u.works) {
          const draft: RoofDraft = { unit: u, x, y: foot + y, z, w, h, d, color };
          if (yaw !== undefined) {
            draft.matrix = new THREE.Matrix4().makeRotationY(yaw).scale(new THREE.Vector3(w, h, d)).setPosition(x, foot + y, z);
          }
          if (shape === 'office') draft.facade = [SHOP, CIVIC_FACADE];
          ({ wall: walls, office: walls, box: slabs, drum: drums, cone: caps, gable: worksGables, saw: saws, vault: vaults, belt: belts, sphere: spheres })[shape].push(draft);
        }
        continue;
      }
      if (u.fireStation) continue;
      if (u.planDoor) {
        const { x, z, fx, fz, width } = u.planDoor;
        const door = (outward: number, y: number, w: number, h: number, d: number, color: number) =>
          part(serviceEntries, y, fx ? d : w, h, fx ? w : d, color, x + fx * outward, z + fz * outward);
        door(0.004, foot, width + 0.045, 0.29, 0.012, style.walk);
        door(0.012, foot, width, 0.265, 0.008, 0x29383f);
        door(0.05, foot + 0.295, width + 0.08, 0.025, 0.1, u.accent ?? style.flatRoof);
      }
      // A shaped office is drawn block by block; everything else is a single block.
      for (const block of u.blocks ?? [undefined]) {
        const shell = block ? { ...u, x: block.x, z: block.z, w: block.w, d: block.d } : u;
        // The tallest step back near the top.
        const stepped = !block && u.kind === TOWER && u.h > 3.2 && u.seed < 0.55;
        const main = stepped ? u.h * 0.72 : u.h;
        const pitchedRoofs = Boolean((this.latestBuild?.options.eraRules ?? getActiveCulture().rules)?.pitchedRoofs);
        const roof = (y: number, w: number, d: number) => {
          part(slabs, y, w + 0.03, 0.045, d + 0.03, style.walk, shell.x, shell.z);
          if (pitchedRoofs) {
            const roofCol = pick(style.houseRoofs, u.seed);
            part(caps, y + 0.045, Math.max(w, d) * 0.72, Math.min(0.28, Math.min(w, d) * 0.32), Math.max(w, d) * 0.72, roofCol, shell.x, shell.z);
          } else {
            part(slabs, y + 0.045, w - 0.04, 0.012, d - 0.04, u.accent ?? style.flatRoof, shell.x, shell.z);
          }
        };
        part(walls, foot, shell.w, main, shell.d, u.wall, shell.x, shell.z);
        roof(foot + main, shell.w, shell.d);
        let w = shell.w, d = shell.d;
        if (stepped) {
          w *= 0.72;
          d *= 0.72;
          part(walls, foot + main + 0.04, w, u.h - main, d, u.wall, shell.x, shell.z);
          roof(foot + u.h + 0.04, w, d);
        }
        const top = foot + u.h + (stepped ? 0.09 : 0.05);
        for (const { x, y, z, w, h, d, color, shape } of u.details ?? []) {
          part(shape === 'drum' ? drums : shape === 'cone' ? caps : slabs, foot + y, w, h, d, color, x, z);
        }
        if (u.bareRoof) continue;
        if (u.kind === WORKS) {
          // Ridged roof lights and a chimney.
          const bays = Math.max(1, Math.round(w / 0.45));
          for (let i = 0; i < bays; i++) {
            part(slabs, top, w / bays * 0.6, 0.09, d * 0.82, style.industry[0], shell.x - w / 2 + (i + 0.5) * w / bays, shell.z);
          }
          if (u.seed > 0.45 && !this.lowRise) part(stacks, top, 0.1, 0.5 + u.seed * 0.5, 0.1, 0x9b7a66, shell.x + w * 0.36, shell.z - d * 0.36);
        } else {
          part(slabs, top, w * 0.3, 0.1 + u.seed * 0.08, d * 0.28, style.kerb, shell.x + (u.seed - 0.5) * w * 0.4, shell.z + (0.5 - u.seed) * d * 0.4);
          if (u.kind === TOWER && u.h > 5 && u.seed > 0.4) part(stacks, top, 0.035, 0.7, 0.035, 0xd8dadc, shell.x, shell.z);
        }
        if (!this.lowRise) this.roofPlant(shell, top, w, d, {
          part: (list, y, pw, ph, pd, color, px = shell.x, pz = shell.z) => part(list, y, pw, ph, pd, color, px, pz),
          slabs, stacks, kit, drums, caps,
        });
      }
    }

    const box = () => new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const hip = () => new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1).rotateY(Math.PI / 4).translate(0, 0.5, 0);
    const plain = () => new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true });

    const add = (
      name: string, geometry: BatchLook['geometry'], material: () => THREE.Material, drafts: RoofDraft[], more: Partial<BatchLook> = {},
    ) => {
      if (drafts.length) batches.set(name, { look: { geometry, material, ...more }, drafts });
    };

    const chineseCorners = new Map<Parameters<typeof chineseCornerGeometry>[0], RoofDraft[]>();
    const corners = new Map<Parameters<typeof cornerGeometry>[0], RoofDraft[]>();
    const courts = new Map<Parameters<typeof courtyardGeometry>[0], RoofDraft[]>();
    const cottages = new Map<Parameters<typeof cottageGeometry>[0], RoofDraft[]>();
    const rows = new Map<Parameters<typeof rowhouseModuleGeometry>[0], RoofDraft[]>();
    const shops = new Map<Parameters<typeof cornerShopGeometry>[0], RoofDraft[]>();
    const sawmills = [false, true].map(mirrored => ({ mirrored, parts: new Map<SawmillModule, RoofDraft[]>() }));
    const commercialBlocks = new Map<Parameters<typeof commercialBlockGeometry>[0], RoofDraft[]>();
    function batchModules<Module>(unit: Unit, parts: Array<{
      module: Module; x: number; y: number; z: number; sx: number; sy: number; sz: number; yaw: number; color: number;
    }>, batches: Map<Module, RoofDraft[]>) {
      const facing = (unit.residential ?? unit.shop ?? unit.sawmill)!.facing;
      const alongX = SIDES[facing][0] !== 0;
      const home = new THREE.Matrix4().makeRotationY((1 - facing) * Math.PI / 2)
        .scale(new THREE.Vector3(alongX ? unit.d : unit.w, 1, alongX ? unit.w : unit.d))
        .setPosition(unit.x, foot, unit.z);
      for (const part of parts) {
        const matrix = new THREE.Matrix4().makeRotationY(part.yaw)
          .scale(new THREE.Vector3(part.sx, part.sy, part.sz)).setPosition(part.x, part.y, part.z).premultiply(home);
        let batch = batches.get(part.module);
        if (!batch) batches.set(part.module, batch = []);
        batch.push({ unit, matrix, x: unit.x, y: foot, z: unit.z, w: unit.w, h: unit.h, d: unit.d, color: part.color });
      }
    }
    // Gable houses keep their shader-drawn walls; everything on them is modelled.
    const gableHouses = new Map<string, { module: GableHouseModule; drafts: RoofDraft[] }>();
    for (const unit of units) {
      if (unit.residential?.family !== 'gable' || unit.liveDesign || unit.importedResidential) continue;
      const { facing } = unit.residential;
      const [fx, fz] = SIDES[facing];
      // The layout has its street toward +z.
      const blocks = (unit.blocks ?? [undefined]).map((block): GableHouseBlock => {
        const b = block ?? unit;
        const dx = b.x - unit.x, dz = b.z - unit.z;
        const w = fx ? b.d : b.w, d = fx ? b.w : b.d;
        const door = block ? block.door : 0;
        return {
          x: dx * fz - dz * fx, z: dx * fx + dz * fz, w, d, h: unit.h,
          // The wings of a shaped house have their ridges along their longer sides.
          alongX: block ? w >= d : false,
          door: door === undefined ? undefined : -door,
        };
      });
      const home = new THREE.Matrix4().makeRotationY((1 - facing) * Math.PI / 2).setPosition(unit.x, 0, unit.z);
      for (const part of layoutGableHouse(blocks, foot, unit.wall, pick(style.houseRoofs, unit.seed), unit.seed)) {
        const matrix = new THREE.Matrix4().makeRotationY(part.yaw)
          .scale(new THREE.Vector3(part.sx, part.sy, part.sz)).setPosition(part.x, part.y, part.z).premultiply(home);
        // Roofs are named by the way their ridges run in the world.
        const ridgeX = Math.abs(matrix.elements[8]) > Math.abs(matrix.elements[10]);
        const name = part.module === 'roof' ? `gable-roofs-${ridgeX ? 'x' : 'z'}`
          : part.module === 'chimney' ? 'chimneys' : `gable-house-${part.module}`;
        let batch = gableHouses.get(name);
        if (!batch) gableHouses.set(name, batch = { module: part.module, drafts: [] });
        const bounds = gableHouseBounds(part.module).applyMatrix4(matrix);
        const size = bounds.getSize(new THREE.Vector3()), centre = bounds.getCenter(new THREE.Vector3());
        batch.drafts.push({ unit, matrix, x: centre.x, y: bounds.min.y, z: centre.z, w: size.x, h: size.y, d: size.z, color: part.color });
      }
    }
    for (const unit of units) {
      if (unit.rowhouse) batchModules(unit, layoutRowhouse(unit.rowhouse.design, unit.rowhouse.stage), rows);
      if (unit.chineseCorner) batchModules(unit, layoutChineseCorner(unit.chineseCorner.design, unit.chineseCorner.stage), chineseCorners);
      if (unit.corner) batchModules(unit, layoutCorner(unit.corner.design, unit.corner.stage, unit.corner.side), corners);
      if (unit.courtyard) batchModules(unit, layoutCourtyard(unit.courtyard.design, unit.courtyard.stage), courts);
      if (unit.cottage) batchModules(unit, layoutCottage(unit.cottage.design, unit.cottage.stage), cottages);
      if (unit.cornerShop) batchModules(unit, layoutCornerShop(foot, unit.wall), shops);
      if (unit.sawmill) {
        const sideways = SIDES[unit.sawmill.facing][0] !== 0;
        batchModules(unit, layoutSawmill(unit.sawmill, sideways ? unit.d : unit.w, sideways ? unit.w : unit.d, foot),
          sawmills[Number(unit.sawmill.mirrored)].parts);
      }
      if (unit.commercialBlock) {
        const sideways = SIDES[unit.shop!.facing][0] !== 0;
        batchModules(unit, layoutCommercialBlock(sideways ? unit.d : unit.w, sideways ? unit.w : unit.d, foot, unit.wall), commercialBlocks);
      }
    }
    for (const [name, { module, drafts }] of gableHouses)
      add(name, () => gableHouseGeometry(module), () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }), drafts,
        kitLevels(drafts));
    for (const [module, drafts] of rows)
      add('brick-rowhouse-' + module, () => rowhouseModuleGeometry(module), () => rowhouseMaterial(this.night), drafts,
        { simpler: () => [rowhouseModuleGeometry(module, 1), rowhouseModuleGeometry(module, 2)] });
    for (const [module, drafts] of chineseCorners)
      add('chinese-corner-' + module, () => chineseCornerGeometry(module),
        () => chineseCornerMaterial(module === 'tile' ? 'tile' : module.startsWith('CNK_Awn') ? 'awning' : 'plain'), drafts,
        kitLevels(drafts));
    for (const [module, drafts] of corners)
      add('new-york-corner-' + module, () => cornerGeometry(module), () => cornerMaterial(module === 'brick'), drafts,
        kitLevels(drafts));
    // The garden's trees and hedges are the city's own plants once those have loaded: the kit's mark where they stand.
    const gardenPlants = this.gardenPlants.get(styleIdOf(style));
    const treeModels = gardenPlants?.trees ?? [];
    const shrubModels = gardenPlants?.shrubs ?? [];
    const gardenTrees = treeModels.length ? courts.get('tree') ?? [] : [];
    const gardenHedges = shrubModels.length ? courts.get('hedge') ?? [] : [];
    if (treeModels.length) courts.delete('tree');
    if (shrubModels.length) courts.delete('hedge');
    const tint = new THREE.Color();
    const plant = (name: string, look: BatchLook, kit: RoofDraft, matrix: THREE.Matrix4, color?: number) => {
      let batch = batches.get(name);
      if (!batch) batches.set(name, batch = { look, drafts: [] });
      batch.drafts.push({ ...kit, matrix, color });
    };
    /** A plant's largest extent and the triangles of its foliage, for drawing it simpler from afar. */
    const measure = (parts: ReadonlyArray<{ geometry: THREE.BufferGeometry; foliage: boolean }>) => {
      const bounds = new THREE.Box3();
      let leaves = 0;
      for (const { geometry, foliage } of parts) {
        if (!geometry.boundingBox) geometry.computeBoundingBox();
        bounds.union(geometry.boundingBox!);
        if (foliage) leaves += (geometry.index?.count ?? geometry.getAttribute('position').count) / 3;
      }
      const extent = bounds.getSize(new THREE.Vector3());
      return { size: Math.max(extent.x, extent.y, extent.z), leaves };
    };
    const plantLook = (part: { geometry: THREE.BufferGeometry; material: THREE.Material; foliage: boolean },
      { size, leaves }: ReturnType<typeof measure>, drawnSize: number): BatchLook => ({
      geometry: () => part.geometry.clone(),
      material: () => part.material.clone(),
      simpler: geometry => [1, 2].map(level => plantGeometry(geometry, part.foliage, leaves, size, level)),
      detailSize: () => drawnSize * CELL_SIZE,
    });
    for (const kitTree of gardenTrees) {
      const at = new THREE.Vector3().setFromMatrixPosition(kitTree.matrix!);
      const seedX = Math.round(at.x * 64), seedZ = Math.round(at.z * 64);
      const roll = hash(seedX, seedZ, 61);
      const index = Math.min(treeModels.length - 1, Math.floor(roll * treeModels.length));
      const template = treeModels[index];
      // About a floor and a half tall, so the crown stays inside the garden.
      const scale = 0.32 + hash(seedX, seedZ, 62) * 0.08;
      const standing = (size: number) => new THREE.Matrix4().makeRotationY(roll * 40)
        .scale(new THREE.Vector3(size, size, size)).setPosition(at.x, at.y - GARDEN_LAWN_DROP, at.z);
      const measured = measure(template.parts);
      const shade = (roll * 31) % 1;
      template.parts.forEach((part, i) => {
        const color = !part.foliage ? undefined
          : template.tint ? tint.setHex(style.leaves[Math.floor(roll * 97) % style.leaves.length]).multiplyScalar(0.88 + shade * 0.24).getHex()
          : tint.setScalar(0.9 + shade * 0.1).getHex();
        plant(`courtyard-tree-${index}-${i}`, plantLook(part, measured, measured.size * 0.4 * template.height),
          kitTree, standing(scale * template.height), color);
      });
      if (template.proceduralTrunk) {
        plant('courtyard-tree-trunk', { geometry: treeTrunkGeometry, material: treeTrunkMaterial }, kitTree, standing(scale));
      }
    }
    // A hedge is a row of one kind of shrub, as long as the kit's.
    const SHRUBS_IN_HEDGE = 3;
    for (const kitHedge of gardenHedges) {
      const at = new THREE.Vector3().setFromMatrixPosition(kitHedge.matrix!);
      const along = new THREE.Vector3().setFromMatrixColumn(kitHedge.matrix!, 0);
      const seedX = Math.round(at.x * 64), seedZ = Math.round(at.z * 64);
      const index = Math.min(shrubModels.length - 1, Math.floor(hash(seedX, seedZ, 63) * shrubModels.length));
      const model = shrubModels[index];
      // Life size (as in parks) where the row has room, and no wider than its share of the row plus a little overlap.
      const scale = Math.min(METRE * 1.25, along.length() / SHRUBS_IN_HEDGE * 1.25 / model.plant.width);
      const measured = measure(model.parts);
      for (let k = 0; k < SHRUBS_IN_HEDGE; k++) {
        const vary = hash(seedX, seedZ, 64 + k);
        const size = scale * (0.9 + vary * 0.2);
        const spot = at.clone().addScaledVector(along, (k + 0.5) / SHRUBS_IN_HEDGE - 0.5);
        const matrix = new THREE.Matrix4().makeRotationY(vary * Math.PI * 2)
          .scale(new THREE.Vector3(size, size, size)).setPosition(spot.x, spot.y - 0.004, spot.z);
        model.parts.forEach((part, i) => plant(`courtyard-shrub-${model.plant.id}-${i}`,
          plantLook(part, measured, measured.size * scale), kitHedge, matrix,
          part.foliage ? tint.setScalar(0.9 + ((vary * 97) % 1) * 0.1).getHex() : undefined));
      }
    }
    for (const [module, drafts] of courts)
      add('courtyard-' + module, () => courtyardGeometry(module), () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: module === 'window' || module === 'lobby' ? 0.35 : 0.87 }), drafts,
        kitLevels(drafts));
    for (const [module, drafts] of cottages)
      add('garden-cottage-' + module, () => cottageGeometry(module), () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }), drafts,
        kitLevels(drafts));

    for (const [module, drafts] of shops)
      add('corner-shop-' + module, () => cornerShopGeometry(module), () => cornerShopMaterial(module, this.night), drafts,
        kitLevels(drafts));

    const stations = units.filter(u => u.fireStation?.at);
    for (const module of BUILDING_MODULES) {
      const drafts = stations.map((unit): RoofDraft => {
        const { x, z, yaw } = unit.fireStation!.at!;
        const matrix = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, 0, z);
        const bounds = fireStationBounds(module).applyMatrix4(matrix);
        const size = bounds.getSize(new THREE.Vector3()), centre = bounds.getCenter(new THREE.Vector3());
        return { unit, matrix, x: centre.x, y: bounds.min.y, z: centre.z, w: size.x, h: size.y, d: size.z, color: 0xffffff };
      });
      add('fire-station-' + module, () => fireStationGeometry(module), () => fireStationMaterial(module, this.night), drafts,
        kitLevels(drafts));
    }

    for (const { mirrored, parts } of sawmills) for (const [module, drafts] of parts)
      add(`sawmill-${module}${mirrored ? '-mirrored' : ''}`, () => sawmillGeometry(module, mirrored), () => sawmillMaterial(module, this.night), drafts,
        kitLevels(drafts));

    for (const [module, drafts] of commercialBlocks)
      add('commercial-medium-' + module, () => commercialBlockGeometry(module), () => commercialBlockMaterial(module, this.night), drafts,
        kitLevels(drafts));

    for (const id of getAllResidentialModelIds()) for (let facing = 0; facing < 4; facing++) {
      const selected = units.filter(u => u.importedResidential === id && u.importedFacing === facing);
      if (!selected.length) continue;
      const variants = this.residentialModels.get(id);
      if (!variants) continue;
      const model = variants[facing];
      model.parts.forEach(({ geometry, material }, i) => {
        const drafts = selected.map(unit => ({
          unit, x: unit.x, y: foot, z: unit.z, w: unit.w, h: unit.h, d: unit.d, color: 0xffffff,
        }));
        add(`${id}-${facing}-${i}`, () => geometry.clone(), () => material.clone(), drafts, residentialModelLevels(geometry));
      });
    }

    for (const unit of units) {
      const model = unit.liveDesign?.models[unit.residential?.facing ?? 1];
      if (!model) continue;
      model.parts.forEach(({ geometry, material }, i) => {
        add(`pascal-building-${unit.lotId}-${i}`, () => geometry.clone(), () => material.clone(), [{
          unit, x: unit.x, y: foot, z: unit.z, w: unit.w, h: unit.h, d: unit.d, color: 0xffffff,
        }]);
      });
    }

    if (haussmann.size && this.haussmannKit) {
      const materials = this.haussmannMaterials ??= createHaussmannMaterials(this.haussmannKit, this.night);
      for (const [key, list] of haussmann) {
        for (const { geometry, material } of this.haussmannKit.modules.get(key) ?? []) {
          const mat = materials.get(material);
          if (!mat) continue;
          const drafts = list.map(({ unit, matrix }) => ({ unit, matrix, x: unit.x, y: foot, z: unit.z, w: unit.w, h: unit.h, d: unit.d }));
          batches.set(`haussmann-${key}-${material}`, {
            look: { geometry: () => geometry.clone(), material: () => mat, ...kitLevels(drafts) },
            drafts,
          });
        }
      }
    }

    const wallGeometry: BatchLook['geometry'] = parts => {
      const facade = new Float32Array(parts.length * 3);
      parts.forEach(({ unit, facade: own }, i) => {
        facade[i * 3] = own?.[0] ?? unit.kind;
        facade[i * 3 + 1] = unit.seed;
        // 0 commercial, CIVIC_FACADE plain public building, 1 residential.
        facade[i * 3 + 2] = own ? own[1] : unit.residential ? 1 : unit.civic ? CIVIC_FACADE : 0;
      });
      return box().setAttribute('facade', new THREE.InstancedBufferAttribute(facade, 3));
    };
    add('walls', wallGeometry, () => createFacadeMaterial(this.night), walls, { perPart: true });
    add('roofs', box, plain, slabs);
    add('house-roofs', hip, plain, hips);
    // Triangular prism, ridge along local Z; use two batches to avoid rotating facade instances.
    const gable = () => {
      const shape = new THREE.Shape();
      shape.moveTo(-0.5, 0); shape.lineTo(0.5, 0); shape.lineTo(0, 1); shape.closePath();
      return new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false, steps: 1 }).translate(0, 0, -0.5);
    };
    add('works-gables', gable, plain, worksGables);
    add('sawtooth-roofs', () => worksRoofGeometry('saw'), plain, saws);
    add('vault-roofs', () => worksRoofGeometry('vault'), plain, vaults);
    add('conveyors', () => worksRoofGeometry('belt'), plain, belts);
    add('round-tanks', () => new THREE.SphereGeometry(0.5, 14, 9).translate(0, 0.5, 0), plain, spheres);
    add('residential-entries', box, plain, entries);
    add('complex-entries', box, plain, complexEntries);
    add('service-entries', box, plain, serviceEntries);
    add('residential-balconies', box, plain, balconies);
    add('roof-stacks', box, plain, stacks);
    add('roof-kit', box, plain, kit);
    add('roof-drums', () => new THREE.CylinderGeometry(0.5, 0.5, 1, 12).translate(0, 0.5, 0), plain, drums);
    add('roof-caps', () => new THREE.ConeGeometry(0.5, 1, 12).translate(0, 0.5, 0), plain, caps);
    return batches;
  }

  /** Residential parts share their unit's growth, preview clearance and disposal lifecycle. */
  private addResidential(u: Unit, style: CityStyle, lists: Record<
    'walls' | 'slabs' | 'hips' | 'entries' | 'balconies' | 'stacks', RoofDraft[]
  >, block?: Block): void {
    const { family, facing } = u.residential!;
    const [fx, fz] = SIDES[facing];
    const house = u.kind === HOUSE;
    // Parts belong to the unit but are measured from the block being drawn.
    const b = block ?? u;
    const doorAt = block ? block.door : 0;
    const span = fx ? b.d : b.w;
    const depth = fx ? b.w : b.d;
    const foot = 0.03;
    const part = (list: RoofDraft[], x: number, y: number, z: number, w: number, h: number, d: number, color: number) => {
      if (w > 0 && h > 0 && d > 0) list.push({ unit: u, x, y, z, w, h, d, color });
    };
    // Local coordinates: across the frontage, then outward toward its street.
    const front = (list: RoofDraft[], across: number, outward: number, y: number, w: number, h: number, d: number, color: number) =>
      part(list, b.x + fx * outward - fz * across, y, b.z + fz * outward + fx * across,
        fx ? d : w, h, fx ? w : d, color);
    const trim = style.walk;
    const roofColor = house ? pick(style.houseRoofs, u.seed) : style.flatRoof;
    const terraced = family === 'terrace';
    // Put the top floor back from the street to create an occupied roof terrace.
    const floors = Math.max(1, Math.floor(u.h / 0.3 + 0.2));
    const floorHeight = u.h / floors;
    const setback = terraced && floors >= 3 ? Math.min(depth * 0.24, 0.18) : 0;
    const mainHeight = setback ? u.h - floorHeight : u.h;
    part(lists.walls, b.x, foot, b.z, b.w, mainHeight, b.d, u.wall);
    if (setback) {
      front(lists.walls, 0, -setback / 2, foot + mainHeight, span, floorHeight, depth - setback, u.wall);
      front(lists.slabs, 0, depth / 2 - setback / 2, foot + mainHeight, span + 0.02, 0.025, setback + 0.02, trim);
      front(lists.balconies, 0, depth / 2 - 0.012, foot + mainHeight + 0.025, span, 0.08, 0.018, trim);
      for (const side of [-1, 1]) front(lists.balconies, side * (span / 2 - 0.009), depth / 2 - setback / 2,
        foot + mainHeight + 0.025, 0.018, 0.08, setback, trim);
    }

    // A gable house's roof, chimney and entrance are modelled (see GableHouse).
    const modelled = family === 'gable';
    if (family === 'cottage') {
      part(lists.hips, b.x, foot + u.h, b.z, b.w * 1.14, Math.min(b.w, b.d) * 0.46, b.d * 1.14, roofColor);
      if (doorAt !== undefined) part(lists.stacks, b.x + b.w * 0.24, foot + u.h, b.z + b.d * 0.16,
        0.06, Math.min(b.w, b.d) * 0.42, 0.06, 0x8a6a58);
    } else if (!modelled) {
      const top = foot + u.h;
      const rd = depth - setback;
      front(lists.slabs, 0, -setback / 2, top, span + 0.035, 0.025, rd + 0.035, trim);
      front(lists.slabs, 0, -setback / 2, top + 0.025, span - 0.02, 0.012, rd - 0.02, roofColor);
      // Four parapets leave the roof visibly recessed, rather than another solid cap.
      for (const side of [-1, 1]) {
        front(lists.slabs, 0, -setback / 2 + side * rd / 2, top + 0.025, span + 0.035, 0.055, 0.02, trim);
        front(lists.slabs, side * span / 2, -setback / 2, top + 0.025, 0.02, 0.055, rd, trim);
      }
      if (!house) {
        front(lists.slabs, -span * 0.22, -depth * 0.18, top + 0.04,
          span * 0.22, 0.09, rd * 0.25, style.kerb);
      }
    }

    // A dark door within a light frame, with a small canopy and a path to the sidewalk.
    if (doorAt !== undefined) {
      const doorW = Math.min(house ? 0.105 : 0.14, span * 0.32);
      const doorH = Math.min(house ? 0.23 : 0.26, mainHeight * 0.72);
      if (!modelled) {
        front(lists.entries, doorAt, depth / 2 + 0.007, foot, doorW + 0.03, doorH + 0.02, 0.025, trim);
        front(lists.entries, doorAt, depth / 2 + 0.022, foot + 0.004, doorW, doorH, 0.008, 0x29383f);
        front(lists.entries, doorAt + doorW * 0.32, depth / 2 + 0.028, foot + doorH * 0.42, 0.008, 0.025, 0.008, 0xc5b48b);
        front(lists.entries, doorAt, depth / 2 + 0.04, foot + doorH + 0.025, doorW + 0.075, 0.025, 0.1, trim);
      }
      if (u.cells) {
        const edge = fx === 1 ? u.cells.x + u.cells.w - SIDEWALK - b.x
          : fx === -1 ? b.x - u.cells.x - SIDEWALK
          : fz === 1 ? u.cells.z + u.cells.d - SIDEWALK - b.z : b.z - u.cells.z - SIDEWALK;
        const length = Math.max(0, edge - depth / 2);
        front(lists.entries, doorAt, depth / 2 + length / 2, WALK_Y, doorW + 0.05, 0.008, length, style.walk);
      }
    }

    if (house || (block && !block.front)) return;
    if (family === 'cornice') {
      // Projecting floor bands and a heavier crown distinguish the masonry family.
      for (let floor = 1; floor < floors; floor++)
        part(lists.slabs, b.x, foot + floor * floorHeight - 0.014, b.z, b.w + 0.025, 0.028, b.d + 0.025, trim);
      part(lists.slabs, b.x, foot + u.h - 0.045, b.z, b.w + 0.06, 0.045, b.d + 0.06, trim);
    }
    const balconyFloors = setback ? floors - 1 : floors;
    const columns = family === 'cornice' ? 1 : Math.max(1, Math.floor(span / 0.32));
    const balconyW = Math.min(0.25, span / columns * 0.75);
    for (let floor = 1; floor < balconyFloors; floor++) {
      for (let col = 0; col < columns; col++) {
        const across = (col + 0.5) * span / columns - span / 2;
        const y = foot + floor * floorHeight;
        // A balcony needs an opening at floor level, rather than a window above a solid wall.
        front(lists.entries, across, depth / 2 + 0.006, y + 0.022,
          balconyW * 0.6 + 0.016, floorHeight * 0.72, 0.018, trim);
        front(lists.entries, across, depth / 2 + 0.017, y + 0.03,
          balconyW * 0.6, floorHeight * 0.72 - 0.016, 0.006, 0x3c5965);
        front(lists.balconies, across, depth / 2 + 0.04, y, balconyW, 0.022, 0.1, trim);
        front(lists.balconies, across, depth / 2 + 0.085, y + 0.022, balconyW, 0.07, 0.012, style.kerb);
        for (const side of [-1, 1]) front(lists.balconies, across + side * (balconyW / 2 - 0.006), depth / 2 + 0.04,
          y + 0.022, 0.012, 0.07, 0.1, style.kerb);
      }
    }
  }

  /**
   * Clutter on a flat roof whose top tier is w × d and stands at height top:
   * air-conditioning units, water towers on mid-rise blocks, cooling plant on
   * the tallest towers and extractor vents on works. Laid out from the
   * building's seed, so a roof looks the same every time, and nothing overlaps
   * the plant room or each other.
   */
  private roofPlant(u: Unit, top: number, w: number, d: number, lists: RoofLists): void {
    const { part, kit, drums, caps, stacks } = lists;
    const margin = 0.05, spacing = 0.025;
    const taken: Array<[number, number, number, number]> = [];
    let draws = 0;
    const rand = () => hash(Math.floor(u.seed * 1e6), draws++, 21);
    const free = (x: number, z: number, hw: number, hd: number) =>
      Math.abs(x - u.x) + hw <= w / 2 - margin && Math.abs(z - u.z) + hd <= d / 2 - margin
      && taken.every(([x0, z0, x1, z1]) =>
        x + hw + spacing <= x0 || x - hw - spacing >= x1 || z + hd + spacing <= z0 || z - hd - spacing >= z1);
    const claim = (x: number, z: number, hw: number, hd: number) => taken.push([x - hw, z - hd, x + hw, z + hd]);
    /** A free spot for something hw × hd (half sizes), or null when the roof is full. */
    const spot = (hw: number, hd: number): [number, number] | null => {
      for (let i = 0; i < 14; i++) {
        const x = u.x + (rand() - 0.5) * Math.max(0, w - 2 * hw - 2 * margin);
        const z = u.z + (rand() - 0.5) * Math.max(0, d - 2 * hd - 2 * margin);
        if (free(x, z, hw, hd)) {
          claim(x, z, hw, hd);
          return [x, z];
        }
      }
      return null;
    };
    const metal = [0xc9ccce, 0xb3b8bc, 0xdedfdb, 0x9ea4a9];
    const fan = 0x2c3034;

    if (u.kind === WORKS) {
      const vents = 2 + Math.floor(rand() * 3);
      for (let i = 0; i < vents; i++) {
        const at = spot(0.035, 0.035);
        if (!at) break;
        part(drums, top, 0.06, 0.12 + rand() * 0.06, 0.06, pick(metal, rand()), at[0], at[1]);
        part(drums, top + 0.12, 0.075, 0.02, 0.075, 0x6d7276, at[0], at[1]);
      }
      return;
    }

    // The plant room laid down in draftUnits.
    claim(u.x + (u.seed - 0.5) * w * 0.4, u.z + (0.5 - u.seed) * d * 0.4, w * 0.15, d * 0.14);

    if (u.kind === TOWER && u.h > 3.2) {
      // Cooling plant: big louvred boxes with fans on top.
      const units = 1 + Math.floor(rand() * 2);
      for (let i = 0; i < units; i++) {
        const along = rand() < 0.5;
        const hw = along ? 0.13 : 0.07, hd = along ? 0.07 : 0.13;
        const at = spot(hw, hd);
        if (!at) break;
        part(kit, top, hw * 2, 0.11, hd * 2, pick(metal, rand()), at[0], at[1]);
        for (const side of [-1, 1]) {
          part(drums, top + 0.11, 0.08, 0.012, 0.08, fan, at[0] + (along ? side * hw * 0.5 : 0), at[1] + (along ? 0 : side * hd * 0.5));
        }
      }
    } else if ((u.kind === TOWER || u.kind === SHOP) && !u.accent && Math.min(w, d) > 0.45 && rand() < 0.45) {
      // A timber water tower on legs.
      const at = spot(0.1, 0.1);
      if (at) {
        const legs = 0.09, tank = 0.15;
        for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          part(stacks, top, 0.014, legs, 0.014, 0x4a4643, at[0] + lx * 0.055, at[1] + lz * 0.055);
        }
        part(drums, top + legs, 0.16, tank, 0.16, rand() < 0.5 ? 0x8b6a4e : 0x9a7a5a, at[0], at[1]);
        part(caps, top + legs + tank, 0.18, 0.07, 0.18, 0x5a4a3e, at[0], at[1]);
      }
    }

    // Air-conditioning units, more on bigger roofs.
    const units = 1 + Math.floor(rand() * Math.min(6, w * d * 5));
    for (let i = 0; i < units; i++) {
      const along = rand() < 0.5;
      const hw = along ? 0.045 : 0.035, hd = along ? 0.035 : 0.045;
      const at = spot(hw, hd);
      if (!at) break;
      const height = 0.05 + rand() * 0.02;
      part(kit, top, hw * 2, height, hd * 2, pick(metal, rand()), at[0], at[1]);
      part(drums, top + height, 0.05, 0.008, 0.05, fan, at[0], at[1]);
    }
  }

  private placeParts(parts: Part[], scale: number): void {
    for (const { mesh, index, unit, x, y, z, w, h, d, matrix } of parts) {
      if (matrix) this.transform.makeScale(CELL_SIZE, scale * CELL_SIZE, CELL_SIZE).multiply(matrix);
      else this.transform.makeScale(w * CELL_SIZE, h * scale * CELL_SIZE, d * CELL_SIZE)
        .setPosition(x * CELL_SIZE, y * scale * CELL_SIZE, z * CELL_SIZE);
      if (unit.roadFit) roadFitMatrix(this.transform, unit.roadFit);
      // Raise onto the pad after scaling, so growth still rises from the pad.
      this.transform.elements[13] += (unit.groundY ?? 0) * CELL_SIZE;
      mesh.setMatrixAt(index, this.transform);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /**
   * Set each unit's pad on the ground: the highest ground under its whole
   * building, so no corner is buried. Returns the foundations that fill the
   * gap down to the lowest ground, one per building.
   */
  private placeOnGround(
    units: Unit[], ground: HeightField | null | undefined, modelSites: Array<GridRect & Pick<Foundation, 'front' | 'driveway'>>,
  ): Array<Foundation & { bottom: number; model?: boolean }> {
    if (!ground || ground.scale === 0) return [];
    for (const u of units) if (u.parcelFrame) u.groundY = ground.footprintRange(u.site!).max / CELL_SIZE;
    const foundations = new Map<string, Foundation & { bottom: number; model?: boolean }>();
    const sites = [
      ...units.filter(unit => !unit.parcelFrame).map(unit => ({ unit, site: unit.site ?? unit.cells ?? { x: unit.x - unit.w / 2, z: unit.z - unit.d / 2, w: unit.w, d: unit.d } })),
      ...modelSites.map(site => ({ unit: undefined, site })),
    ];
    for (const { unit, site } of sites) {
      const { min, max } = ground.footprintRange(site);
      if (unit) unit.groundY = max / CELL_SIZE;
      const key = `${site.x},${site.z},${site.w},${site.d}`;
      if (max - min > FOUNDATION_MIN && !foundations.has(key)) {
        foundations.set(key, { ...site, top: max, bottom: min - FOUNDATION_SINK, model: !unit });
      }
    }
    return [...foundations.values()];
  }

  /** A single parcel surface follows the same curved boundary as its building, rather than leaving square pads. */
  private addStreetLots(units: readonly Unit[], style: CityStyle): void {
    const mesh = new MeshBuilder(), seen = new Set<string>();
    for (const unit of units) {
      const site = unit.cells, fit = unit.roadFit;
      if (!site || !fit) continue;
      const key = `${site.x},${site.z},${site.w},${site.d}`;
      if (seen.has(key)) continue; seen.add(key);
      const parcel = roadFitObstacle({ x0: site.x, z0: site.z, x1: site.x + site.w, z1: site.z + site.d, top: 0 }, fit);
      const points = parcel.polygon ?? [{ x: site.x, z: site.z }, { x: site.x + site.w, z: site.z }, { x: site.x + site.w, z: site.z + site.d }, { x: site.x, z: site.z + site.d }].map(p => {
        const matrix = new THREE.Matrix4().setPosition(p.x * CELL_SIZE, 0, p.z * CELL_SIZE); roadFitMatrix(matrix, fit);
        return { x: matrix.elements[12] / CELL_SIZE, z: matrix.elements[14] / CELL_SIZE };
      });
      const contour = points.map(p => new THREE.Vector2(p.x, p.z));
      const triangles = THREE.ShapeUtils.triangulateShape(contour, []);
      const top = (unit.groundY ?? 0) + .024, color = unit.kind === HOUSE ? style.lawn : style.concrete;
      for (const indices of triangles) mesh.polygon(indices.map(i => [points[i].x, points[i].z] as const), top, color);
      points.forEach((p, i) => { const q = points[(i + 1) % points.length]; mesh.wall([p.x, p.z], [q.x, q.z], top - .012, top, style.kerb); });
    }
    const geometry = mesh.build();
    if (!geometry.attributes.position.count) { geometry.dispose(); return; }
    geometry.scale(CELL_SIZE, CELL_SIZE, CELL_SIZE);
    const surface = new THREE.Mesh(geometry, createRoadSurfaceMaterial()); surface.name = 'street-frontage-lots'; surface.receiveShadow = true; surface.castShadow = true;
    this.group.add(surface);
  }

  /** Plinths under buildings on sloping ground, from their pad down into the ground. */
  private addFoundations(parent: THREE.Group, foundations: Array<Foundation & { bottom: number }>, style: CityStyle): void {
    if (!foundations.length) return;
    const mesh = new THREE.InstancedMesh(
      subdivideFrontage(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)),
      new THREE.MeshStandardMaterial({ color: style.concrete, roughness: 0.95 }),
      foundations.length,
    );
    mesh.name = 'foundations';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    foundations.forEach((f, i) => {
      const { x0, x1, z0, z1 } = plinthRect(f);
      // A whisker wider than its footprint, so building walls never overhang the plinth.
      this.transform.makeScale((x1 - x0 + 0.02) * CELL_SIZE, f.top - f.bottom, (z1 - z0 + 0.02) * CELL_SIZE)
        .setPosition((x0 + x1) / 2 * CELL_SIZE, f.bottom, (z0 + z1) / 2 * CELL_SIZE);
      mesh.setMatrixAt(i, this.transform);
    });
    mesh.computeBoundingSphere();
    parent.add(mesh);
  }

  /** Ramps from the street up onto raised lots (see FoundationRamps). */
  private addRamps(parent: THREE.Group, ramps: readonly FoundationRamp[], style: CityStyle): void {
    if (!ramps.length) return;
    // Paved like the sidewalk they stand on: its slabs on top, its kerb stone on the sides.
    const mesh = new THREE.Mesh(rampGeometry(ramps, { top: style.walk, side: style.kerb }), createRoadSurfaceMaterial());
    mesh.name = 'foundation-ramps';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
  }

  /** Zone colours (shaded light → dark by density) over every lot, shown only while the zone tool is selected. */
  private addZoneTints(buildings: readonly PlacedBuilding[], ground: HeightField | null | undefined): void {
    const zones = buildings.filter(b => isZone(b.type) && !b.parcel).flatMap(b => {
      if (!b.farm) return [b];
      const { x, z, w, d } = buildingFootprint(b);
      return Array.from({ length: w * d }, (_, i) => ({
        ...b, position: { x: x + i % w, z: z + Math.floor(i / w) },
      }));
    });
    const key = zones.map(b => `${b.position.x},${b.position.z},${b.type},${b.density}`).join(';');
    if (this.zoneTints?.key === key && this.zoneTints.ground === ground) return;
    this.disposeNamed('zone-tints');
    this.zoneTints = { key, ground };
    if (!zones.length) return;
    const tints = new THREE.Mesh(
      drapedLotGeometry(zones, 0.98 * CELL_SIZE, ZONE_TINT_LIFT, ground),
      new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.6, depthWrite: false, vertexColors: true }),
    );
    tints.name = 'zone-tints';
    tints.receiveShadow = true;
    tints.visible = this.highlighted;
    this.group.add(tints);
  }
}
