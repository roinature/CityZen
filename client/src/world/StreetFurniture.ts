import { isRoundabout, getEffectiveSize } from '@cityzen/shared';
import { collectStreets, streetNamesAt, type StreetNaming } from '@cityzen/shared';
import * as THREE from 'three';
import { BuildingType, CELL_SIZE, ZoneDensity, isRailTrack, isRoad, type PlacedBuilding } from '@cityzen/shared';
import { NvidiaProps } from './NvidiaProps.js';
import { Crowd, type CrowdCar, type CrowdDemand, type CrowdHit, type CrowdStriker, type PedestrianSignal } from './people/Crowd.js';
import { CrowdRenderer } from './people/CrowdRenderer.js';
import { SidewalkGraph } from './people/SidewalkGraph.js';
import { ParkBenches } from './ParkBenches.js';
import { TrashBins } from './TrashBins.js';
import { BusStops } from './BusStops.js';
import { FireHydrants } from './FireHydrants.js';
import { SidewalkProps } from './SidewalkProps.js';
import { BIKE_GRILL_AHEAD, BIKE_GRILL_DEPTH, BIKE_RACK_LENGTH, BIKE_RACK_REACH, BIKE_RACK_SLOTS, BikeRacks, bikePaint, type BikeRackPlacement, type ParkedBike, type StreetBikes } from './BikeRacks.js';
import { StreetSigns, type StreetSignPlacement } from './StreetSigns.js';
import { PACK_LAMP_FOOT, Streetlights, STREETLIGHT_HEIGHT, STREETLIGHT_HEAD_OFFSET } from './Streetlights.js';
import { TreeModels, type TreePlacement } from './TreeModels.js';
import { FloraModels, type FloraPlacement } from './FloraModels.js';
import { FLORA, METRE } from './Flora.js';
import type { CityStyle } from './CityStyle.js';
import { SIDES, SIDEWALK, WALK_Y, isPaved, type RoadMap } from './RoadSurface.js';
import { parkingEntrances } from './ParkingLayout.js';
import { computeDepotDriveway, findDepotDriveway, isFleetBuilding, isPointInDriveway, type DepotDriveway } from './DepotDriveway.js';
import { groundAt, isTunnelAt, kerbsideGroundAt } from './ground.js';
import type { Obstacle } from './explore/ObstacleMap.js';
import { KnockedProps, type PropHit, type PropKind } from './KnockableProps.js';
import { whenFurnitureLoaded } from './furnitureLoads.js';
import { resolveStreetFurniture, type CultureEraRules, type CultureStreetFurnitureStyle } from '@cityzen/shared';

interface Tree {
  x: number;
  z: number;
  scale: number;
  roll: number;
  /** Planted in a pit in the sidewalk. */
  pit?: boolean;
}

/** A small item on the sidewalk, turned to face the road along (fx, fz). */
interface Item {
  x: number;
  z: number;
  fx: number;
  fz: number;
}

const LAMP_HEIGHT = STREETLIGHT_HEIGHT;
/** The kerb: a road's carriageway lies this far below its sidewalk, in cells. */
const CURB = 0.015;
/** A gushing hydrant is heard this far off, in cells. */
const WATER_HEARD = 2.5;

/** The Flora hedge that lines a park's sides away from the street, and its length in cells. */
const PARK_HEDGE = FLORA.find(plant => plant.id === 'sculpted-box-hedge');
const HEDGE_LENGTH = (PARK_HEDGE?.width ?? 3) * METRE * 1.25;

/**
 * A park's Flora: between the paths that cross it, a flower bed near the middle and a shrub or topiary
 * toward each corner with grass tufts beside it; a clipped hedge on each side that is `bounded`
 * (no street, and not another park the two would share as one lawn).
 */
function parkFlora(x: number, z: number, bounded: (d: number) => boolean, out: FloraPlacement[]): void {
  const flowers = roll(x, z, 200), shrubs = roll(x, z, 201), grass = roll(x, z, 203);
  const corner = roll(x, z, 202) < 0.35 ? 'topiary' : 'shrub';
  for (let q = 0; q < 4; q++) {
    const a = Math.PI / 4 + q * Math.PI / 2;
    const at = (r: number, turn = 0) => ({ x: x + 0.5 + Math.cos(a + turn) * r, z: z + 0.5 + Math.sin(a + turn) * r });
    // Seven of one flower, in a small hexagon.
    const bed = at(0.2);
    for (let k = 0; k < 7; k++) {
      const r = k ? 0.045 : 0, b = k * Math.PI / 3;
      out.push({ x: bed.x + Math.cos(b) * r, z: bed.z + Math.sin(b) * r, role: 'flower', roll: flowers, vary: roll(x, z, 210 + q * 7 + k) });
    }
    out.push({ ...at(0.46), role: corner, roll: shrubs, vary: roll(x, z, 240 + q) });
    for (const side of [-0.32, 0.32]) out.push({ ...at(0.4, side), role: 'grass', roll: grass, vary: roll(x, z, 250 + q * 2 + (side > 0 ? 1 : 0)) });
  }
  if (!PARK_HEDGE) return;
  // The whole side, so it runs on into the next park's hedge; the clipped hedge has rounded ends, so
  // the segments overlap by a fifth to read as one hedge.
  const span = 0.98;
  const count = Math.max(1, Math.ceil(span / (HEDGE_LENGTH * 0.8)));
  const step = span / count;
  for (let d = 0; d < 4; d++) {
    if (!bounded(d)) continue;
    const [dx, dz] = SIDES[d];
    for (let k = 0; k < count; k++) {
      const along = -span / 2 + step * (k + 0.5);
      out.push({
        x: x + 0.5 + dx * 0.44 + (dx ? 0 : along), z: z + 0.5 + dz * 0.44 + (dz ? 0 : along),
        role: 'topiary', plant: PARK_HEDGE.id, roll: 0, vary: roll(x, z, 260 + d * 4 + k), angle: dx ? Math.PI / 2 : 0,
      });
    }
  }
}

/** Merges multiple non-indexed BufferGeometries and bakes vertical AO shading into vertex colors. */
function mergeCrownLobes(
  lobes: Array<{ geo: THREE.BufferGeometry; shade: number }>,
): THREE.BufferGeometry {
  let totalVerts = 0;
  const normalized = lobes.map(({ geo, shade }) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    g.computeVertexNormals();
    totalVerts += g.attributes.position.count;
    return { g, shade };
  });

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  let offset = 0;

  for (const { g, shade } of normalized) {
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    for (let i = 0; i < pos.count; i++) {
      const idx = (offset + i) * 3;
      const y = pos.getY(i);
      const ny = norm.getY(i);
      positions[idx] = pos.getX(i);
      positions[idx + 1] = y;
      positions[idx + 2] = pos.getZ(i);
      normals[idx] = norm.getX(i);
      normals[idx + 1] = ny;
      normals[idx + 2] = norm.getZ(i);
      // Sunlit upper crown, deeper cool-shadowed underside
      const ao = THREE.MathUtils.clamp(shade * (0.76 + ny * 0.22 + (y - 0.45) * 0.28), 0.48, 1.18);
      colors[idx] = ao;
      colors[idx + 1] = ao;
      colors[idx + 2] = ao;
    }
    offset += pos.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return merged;
}

/** Lush multi-clustered broadleaf canopy geometry. */
function createBroadleafCrownGeometry(): THREE.BufferGeometry {
  return mergeCrownLobes([
    { geo: new THREE.IcosahedronGeometry(0.24, 1).scale(1.05, 0.92, 1.05).translate(0, 0.70, 0), shade: 1.06 },
    { geo: new THREE.IcosahedronGeometry(0.19, 1).scale(1.0, 0.85, 1.0).translate(0.15, 0.56, 0.08), shade: 0.94 },
    { geo: new THREE.IcosahedronGeometry(0.18, 1).scale(1.0, 0.85, 1.0).translate(-0.14, 0.57, 0.09), shade: 0.92 },
    { geo: new THREE.IcosahedronGeometry(0.18, 1).scale(1.0, 0.86, 1.0).translate(0.03, 0.55, -0.15), shade: 0.86 },
    { geo: new THREE.IcosahedronGeometry(0.16, 1).scale(1.0, 0.82, 1.0).translate(-0.08, 0.64, -0.10), shade: 0.98 },
  ]);
}

/** Layered 3-tier pine crown geometry. */
function createPineCrownGeometry(): THREE.BufferGeometry {
  return mergeCrownLobes([
    { geo: new THREE.ConeGeometry(0.26, 0.42, 7).translate(0, 0.46, 0), shade: 0.86 },
    { geo: new THREE.ConeGeometry(0.21, 0.38, 7).translate(0, 0.68, 0), shade: 0.98 },
    { geo: new THREE.ConeGeometry(0.14, 0.32, 7).translate(0, 0.88, 0), shade: 1.10 },
  ]);
}

/** Lots whose sidewalks get a bike grill more often than a quiet street's: shops, parks and where people study, work and go out. */
const CYCLED_TO = new Set<string>([
  BuildingType.EDU_HIGH_SCHOOL, BuildingType.EDU_UNIVERSITY, BuildingType.EDU_LIBRARY, BuildingType.GOV_CITY_HALL,
  BuildingType.TOUR_MUSEUM, BuildingType.TOUR_STADIUM, BuildingType.TRANS_TRAIN_STATION, BuildingType.HEALTH_HOSPITAL,
  BuildingType.ART_THEATER, BuildingType.ART_CONCERT_HALL, BuildingType.ART_SCULPTURE_PARK,
]);

/** How likely a sidewalk in front of this lot is to have a bike grill. */
function bikeRackChance(lot: PlacedBuilding | undefined): number {
  if (!lot) return 0;
  if (CYCLED_TO.has(lot.type)) return 0.6;
  if (lot.type === BuildingType.ZONE_COMMERCIAL) return 0.3;
  if (lot.type === BuildingType.PARK) return 0.3;
  if (lot.type === BuildingType.ZONE_RESIDENTIAL) return lot.density === ZoneDensity.HIGH ? 0.2 : lot.density === ZoneDensity.LOW ? 0.04 : 0.1;
  return 0;
}

function roll(x: number, z: number, salt: number): number {
  const v = Math.sin(x * 127.1 + z * 311.7 + salt * 74.7) * 43758.5453;
  return v - Math.floor(v);
}

function createGlowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,255,255,0.9)');
  gradient.addColorStop(0.4, 'rgba(255,255,255,0.35)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

/** Trees, street lamps and sidewalk props, instanced. (Parking-lot cars are real traffic cars.) */
export class StreetFurniture {
  readonly group = new THREE.Group();
  private obstacles: Obstacle[] = [];

  getObstacles(): readonly Obstacle[] { return this.obstacles; }

  /** The town's bikes, for someone on foot to ride. */
  get streetBikes(): StreetBikes { return this.bikeRacks; }
  private glow: THREE.MeshBasicMaterial | null = null;
  private glowTexture = createGlowTexture();
  private nightAmount = 0;
  private benches = new ParkBenches(() => this.hideProceduralBenches());
  private streetlights = new Streetlights(() => this.hideProceduralStreetlights());
  private bins = new TrashBins(() => this.hideProceduralBins());
  private busStops = new BusStops(() => this.refreshStopSlots());
  /** The benches and bins a bus stop replaces, kept so they come back if the shelter GLB cannot load. */
  private stopSlots: { benches: Item[]; bins: Item[]; keptBenches: Item[]; keptBins: Item[] } = { benches: [], bins: [], keptBenches: [], keptBins: [] };
  private hydrants = new FireHydrants(() => this.hideProceduralHydrants());
  private signs = new StreetSigns(() => this.hideProceduralSigns());
  /** Newspaper boxes and sandwich boards outside the shops. */
  private sidewalkProps = new SidewalkProps();
  /** Wheel-slot grills with bikes parked in them. */
  private bikeRacks = new BikeRacks();
  /** People walking the sidewalks between the town's buildings. */
  setCitizenColors(colors?: import('@cityzen/shared').CultureConfig['citizenColors']): void {
    this.crowdView.setCitizenColors(colors);
  }

  /** Sets the active town culture for citizen palettes and temple/sacred-site worship. */
  setCulture(culture: import('@cityzen/shared').CultureConfig): void {
    this.crowdView.setCitizenColors(culture.citizenColors);
    this.crowd.setCulture(culture);
  }

  readonly crowd = new Crowd();
  /** What snow settles on: everything but the people. */
  get snowy(): THREE.Object3D[] { return this.group.children.filter(child => child !== this.crowdView.group); }
  private crowdView = new CrowdRenderer();
  /** Where the town's traffic is, for people to wait for a gap. */
  private cars: () => readonly CrowdCar[] = () => [];
  /** The vehicles on the move, which knock down whoever they hit. */
  private strikers: () => readonly CrowdStriker[] = () => [];
  private onHit: ((hit: CrowdHit) => void) | null = null;
  /** Bins, benches, signs and lamps knocked over by cars, until they are put back up. */
  private knocked = new KnockedProps((x, z) => (this.onCarriageway(x, z) ? WALK_Y - CURB : WALK_Y) + groundAt(x, z));
  private onPropHit: ((hit: PropHit) => void) | null = null;
  private camera = new THREE.Vector3();
  private seen = false;
  /** Where each lamp's pool of light lies, once fitted to the paving: in the merged pools, and in any on fine detail. */
  private glowRanges: Array<Array<{ geometry: THREE.BufferGeometry; start: number; count: number }>> | null = null;
  /** Where each lamp's pool is centred, for fitting them again when the paving alone is rebuilt. */
  private poolSpots: Array<[x: number, z: number]> = [];
  /** The pools on the paving's fine detail, which show and hide with the patch of detail they lie on. */
  private detailPools: THREE.Mesh[] = [];
  /** Lamps knocked out, with their pool as it was: an instance matrix, or the vertices it covered in each range. */
  private darkLamps = new Map<number, THREE.Matrix4 | Float32Array[]>();
  private roads: RoadMap = new Map();
  private importedTrees = new TreeModels(() => this.hideProceduralTrees());
  private flora = new FloraModels();
  private nvidia = new NvidiaProps(() => {});
  /** Drawn for a town far from the camera: trees kept simple, the small things left out. */
  private distant = false;
  /** What distant mode hid, to show again when the town comes near. */
  private distantHidden = new Set<THREE.Object3D>();
  /** Zoomed out in city overview: hide sub-pixel street props and simplify trees. */
  private overviewPropsHidden = false;
  private overviewSimpleTrees = false;
  private overviewHidden = new Set<THREE.Object3D>();

  constructor(private useNvidiaProps = true) {
    this.group.name = 'street-furniture';
    this.group.add(this.nvidia.group);
    this.group.add(this.benches.group);
    this.group.add(this.streetlights.group);
    this.group.add(this.bins.group);
    this.group.add(this.busStops.group);
    this.group.add(this.hydrants.group);
    this.group.add(this.signs.group);
    this.group.add(this.sidewalkProps.group);
    this.group.add(this.bikeRacks.group);
    this.group.add(this.crowdView.group);
    this.group.add(this.importedTrees.group);
    this.group.add(this.flora.group);
    this.group.add(this.knocked.group, this.knocked.water.group);
    for (const set of [this.bins, this.benches, this.signs, this.streetlights, this.hydrants, this.bikeRacks.bikes, this.bikeRacks.grills]) this.knocked.add(set);
    this.streetlights.onLit = (i, lit) => this.setLampLit(i, lit);
    const carriageway = (x: number, z: number) => this.onCarriageway(x, z);
    this.crowd.setCarriageway(carriageway);
    this.crowdView.setCarriageway(carriageway);
  }

  /** Whether a point (in cells) is out on a road rather than on its sidewalk. */
  private onCarriageway(x: number, z: number): boolean {
    const cx = Math.floor(x), cz = Math.floor(z);
    const tile = this.roads.get(`${cx},${cz}`);
    if (!tile) return false;
    if (!isPaved(tile.type)) return true;
    const u = x - cx, v = z - cz;
    // From the middle of each side (east, south, west, north) in to the point.
    const inset = [1 - u, 1 - v, u, v];
    return SIDES.every(([dx, dz], d) => this.roads.has(`${cx + dx},${cz + dz}`) || inset[d] > SIDEWALK);
  }

  /** A stand-in the imported model has replaced: hidden however near or far the town is. */
  private hideForGood(child: THREE.Object3D): void {
    child.visible = false;
    this.distantHidden.delete(child);
    this.overviewHidden.delete(child);
  }

  /**
   * Far from the camera, a town keeps its street lamps and draws its trees as
   * simple low-poly ones; people, benches, bins and the like are left out.
   */
  setDistant(distant: boolean): void {
    if (distant === this.distant) return;
    this.distant = distant;
    this.importedTrees.setDistant(distant);
    if (distant) {
      this.restoreOverviewProps();
      this.hideDetail();
    } else {
      for (const child of this.distantHidden) child.visible = true;
      this.distantHidden.clear();
      if (this.overviewPropsHidden) this.hideOverviewProps();
    }
  }

  /**
   * Adjusts active-city street detail for overview zoom: hides sub-pixel sidewalk props
   * and switches street/park trees to low-poly canopies when zoomed far out.
   */
  setOverviewZoom(frustumSize: number, exploring: boolean): void {
    const simpleTrees = !exploring && (this.overviewSimpleTrees ? frustumSize >= 56 : frustumSize >= 64);
    if (simpleTrees !== this.overviewSimpleTrees) {
      this.overviewSimpleTrees = simpleTrees;
      this.importedTrees.setOverviewSimple(simpleTrees);
    }
    const hideProps = !exploring && (this.overviewPropsHidden ? frustumSize >= 48 : frustumSize >= 56);
    if (hideProps !== this.overviewPropsHidden) {
      this.overviewPropsHidden = hideProps;
      if (!this.distant) {
        if (hideProps) this.hideOverviewProps();
        else this.restoreOverviewProps();
      }
    }
  }

  /** Call last before drawing each frame. */
  prepareDraw(camera: THREE.Camera): void {
    camera.getWorldPosition(this.camera);
    this.seen = true;
    this.importedTrees.prepareDraw(camera);
    if (!this.distant && !this.overviewPropsHidden) {
      this.flora.prepareDraw(camera);
      this.nvidia.prepareDraw(camera);
    }
  }

  private hideOverviewProps(): void {
    const keep = new Set<THREE.Object3D>([
      this.streetlights.group,
      this.importedTrees.group,
      this.crowdView.group,
      this.busStops.group,
      this.knocked.group,
      this.knocked.water.group,
    ]);
    for (const child of this.group.children) {
      if (keep.has(child) || child.name === 'procedural-streetlight' || child.name === 'procedural-tree'
        || child.name === 'streetlight-glow-pools' || !child.visible) continue;
      child.visible = false;
      this.overviewHidden.add(child);
    }
  }

  private restoreOverviewProps(): void {
    for (const child of this.overviewHidden) child.visible = true;
    this.overviewHidden.clear();
  }

  private hideDetail(): void {
    for (const child of this.group.children) {
      const kept = child === this.streetlights.group || child.name === 'procedural-streetlight' || child === this.importedTrees.group;
      if (kept || !child.visible) continue;
      child.visible = false;
      this.distantHidden.add(child);
    }
  }

  /** The bus stop GLB finished loading: drop the benches and bins its shelters replace. */
  private refreshStopSlots(): void {
    if (this.benches.rebuild(this.stopSlots.keptBenches)) this.hideProceduralBenches();
    if (this.bins.rebuild(this.stopSlots.keptBins)) this.hideProceduralBins();
  }

  private hideProceduralTrees(): void {
    for (const child of this.group.children) {
      if (child.name === 'procedural-tree') this.hideForGood(child);
    }
  }

  /** Where the walkable decks (plinths under buildings, their ramps) are, for the crowd to walk over rather than through. */
  setDecks(source: () => readonly Obstacle[]): void {
    this.crowdView.setDecks(source);
  }

  update(dt: number): void {
    if (this.distant) {
      this.crowdView.hide();
      return;
    }
    const strikers = this.strikers();
    this.crowd.update(dt, this.cars(), strikers);
    const hits = this.crowd.takeHits();
    this.crowdView.update(dt, this.crowd.walkers, this.crowd.fallen, hits);
    if (this.onHit) for (const hit of hits) this.onHit(hit);
    this.knocked.update(dt, strikers, this.seen ? this.camera : null);
    this.bikeRacks.update(dt, this.seen ? this.camera : null);
    const knocks = this.knocked.takeHits();
    if (this.onPropHit) for (const hit of knocks) this.onPropHit(hit);
  }

  /** How loud broken hydrants gush where the camera is, 0 to 1. */
  waterGush(): number {
    if (this.distant || !this.seen) return 0;
    const d = this.knocked.water.nearest(this.camera.x / CELL_SIZE, this.camera.z / CELL_SIZE);
    const near = Math.max(0, 1 - d / WATER_HEARD);
    return near * near;
  }

  /** Who to tell when a car knocks over a bin, bench, sign, lamp or hydrant. */
  setPropHitListener(listener: ((hit: PropHit) => void) | null): void {
    this.onPropHit = listener;
  }

  /** A lamp knocked over goes dark, its pool of light with it; stood back up, it lights again. */
  private setLampLit(i: number, lit: boolean): void {
    const pools = this.group.getObjectByName('streetlight-glow-pools') as THREE.InstancedMesh | undefined;
    if (!pools) return;
    if (this.glowRanges) {
      const ranges = this.glowRanges[i];
      if (!ranges) return;
      const was = this.darkLamps.get(i);
      if (!lit && !was) this.darkLamps.set(i, []);
      else if (!lit || !Array.isArray(was)) return;
      else this.darkLamps.delete(i);
      ranges.forEach((range, k) => {
        const position = range.geometry.getAttribute('position') as THREE.BufferAttribute;
        const array = position.array as Float32Array;
        if (!lit) {
          (this.darkLamps.get(i) as Float32Array[]).push(array.slice(range.start * 3, (range.start + range.count) * 3));
          array.fill(0, range.start * 3, (range.start + range.count) * 3);
        } else {
          array.set(was![k], range.start * 3);
        }
        position.needsUpdate = true;
      });
      return;
    }
    if (i >= pools.count) return;
    if (!lit && !this.darkLamps.has(i)) {
      const matrix = new THREE.Matrix4();
      pools.getMatrixAt(i, matrix);
      this.darkLamps.set(i, matrix);
      pools.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0));
    } else if (lit) {
      const was = this.darkLamps.get(i);
      if (was instanceof THREE.Matrix4) pools.setMatrixAt(i, was);
      this.darkLamps.delete(i);
    }
    pools.instanceMatrix.needsUpdate = true;
  }

  /** The vehicles that can knock people down, and who to tell when one does. */
  setStrikers(strikers: () => readonly CrowdStriker[], onHit: ((hit: CrowdHit) => void) | null): void {
    this.strikers = strikers;
    this.onHit = onHit;
  }

  /** How many live in town, and where: sets how busy the sidewalks are. */
  setCrowdDemand(demand: CrowdDemand): void {
    this.crowd.setDemand(demand);
  }

  setTraffic(cars: () => readonly CrowdCar[], signal: PedestrianSignal): void {
    this.cars = cars;
    this.crowd.setSignals(signal);
  }

  private hideProceduralSigns(): void {
    for (const child of this.group.children) {
      if (child.name === 'procedural-street-sign') this.hideForGood(child);
    }
  }

  private hideProceduralHydrants(): void {
    for (const child of this.group.children) {
      if (child.name === 'procedural-fire-hydrant') this.hideForGood(child);
    }
  }

  private hideProceduralBins(): void {
    for (const child of this.group.children) {
      if (child.name === 'procedural-litter-bin') this.hideForGood(child);
    }
  }

  private hideProceduralStreetlights(): void {
    for (const child of this.group.children) {
      if (child.name === 'procedural-streetlight' || child.name === 'era-lantern' || child.name === 'roman-brazier') this.hideForGood(child);
    }
    const light = this.streetlights.light;
    if (light) this.glow?.color.copy(light);
  }

  private hideProceduralBenches(): void {
    for (const child of this.group.children) {
      if (child.name === 'procedural-park-bench') this.hideForGood(child);
    }
  }

  setNight(amount: number): void {
    this.nightAmount = amount;
    this.crowd.setNight(amount);
    this.streetlights.setNight(amount);
    if (!this.glow) return;
    this.glow.opacity = amount * 0.6;
    this.glow.visible = amount > 0.01;
  }

  /**
   * Project light onto the actual paving, rather than a plane cutting through
   * feet and props. `details` are the paving's patches of fine detail, drawn on
   * top of `surface` only when near: the light on each goes in a pool of its
   * own, a child of the patch, so it shows and hides with it.
   */
  alignStreetlightGlow(surface: THREE.BufferGeometry, details: readonly THREE.Mesh[] = []): void {
    const pools = this.group.getObjectByName('streetlight-glow-pools') as THREE.InstancedMesh | undefined;
    if (!pools || !this.glow) return;
    this.clearDetailPools();
    const matrix = new THREE.Matrix4();
    // Once fitted, the pools are one merged mesh, which no longer says where each lamp's was.
    if (!this.glowRanges) this.poolSpots = [];
    const lamps = this.poolSpots;
    for (let lamp = 0; !this.glowRanges && lamp < pools.count; lamp++) {
      // A lamp knocked out before the pools were fitted still has its pool's place.
      const dark = this.darkLamps.get(lamp);
      if (dark instanceof THREE.Matrix4) matrix.copy(dark);
      else pools.getMatrixAt(lamp, matrix);
      lamps.push([matrix.elements[12], matrix.elements[14]]);
    }
    // Bias depth instead of raising the geometry above people's soles.
    this.glow.polygonOffset = true;
    this.glow.polygonOffsetFactor = -1;
    this.glow.polygonOffsetUnits = -1;
    const ranges: NonNullable<typeof this.glowRanges> = lamps.map(() => []);

    const base = poolsOn(surface, lamps);
    const projected = this.batch(base.geometry, this.glow, 1, false);
    projected.name = pools.name;
    projected.setMatrixAt(0, new THREE.Matrix4());
    projected.instanceMatrix.needsUpdate = true;
    base.ranges.forEach((range, lamp) => ranges[lamp].push({ geometry: base.geometry, ...range }));
    for (const detail of details) {
      const own = poolsOn(detail.geometry, lamps);
      if (!own.geometry.getAttribute('position').count) {
        own.geometry.dispose();
        continue;
      }
      const pool = new THREE.Mesh(own.geometry, this.glow);
      pool.name = 'streetlight-glow-pools-detail';
      own.geometry.computeBoundingSphere();
      detail.add(pool);
      this.detailPools.push(pool);
      own.ranges.forEach((range, lamp) => ranges[lamp].push({ geometry: own.geometry, ...range }));
    }
    this.group.remove(pools);
    pools.geometry.dispose();
    pools.dispose();
    this.glowRanges = ranges;
    const dark = [...this.darkLamps.keys()];
    this.darkLamps.clear();
    for (const lamp of dark) this.setLampLit(lamp, false);
  }

  private clearDetailPools(): void {
    for (const pool of this.detailPools) {
      pool.removeFromParent();
      pool.geometry.dispose();
    }
    this.detailPools = [];
  }

  /** Resolves once the town's trees, plants and street furniture are drawn as models (or have failed to load). */
  async whenModelsReady(): Promise<void> {
    await Promise.all([this.importedTrees.whenReady(), this.flora.whenReady(), whenFurnitureLoaded()]);
  }

  rebuild(
    buildings: readonly PlacedBuilding[], roads: RoadMap, gridSize: number, style: CityStyle, showTrees: boolean,
    isWater: (x: number, z: number) => boolean = () => false, streetNaming?: StreetNaming,
    /**
     * Road cells ("x,z") where a bus line stops, and the side (0 east, 1 south,
     * 2 west, 3 north) whose kerb its buses pull up at, or -1 for any: each gets
     * a shelter there.
     */
    busStops: ReadonlyMap<string, number> = new Map(),
    eraRules?: CultureEraRules,
    /** The era's own street lamp model, drawn instead of the built-in one of its style. */
    lampModelUrl?: string,
    /** The era's own street sign model, drawn instead of the built-in green street sign. */
    signModelUrl?: string,
  ): void {
    this.clear(true);
    const lots = new Map<string, PlacedBuilding>();
    const driveways: DepotDriveway[] = parkingEntrances(buildings, roads);
    const rails = new Set<string>();
    for (const b of buildings) {
      if (isRailTrack(b.type)) rails.add(`${b.position.x},${b.position.z}`);
      if (!isRoad(b.type) && !isRailTrack(b.type)) {
        lots.set(`${b.position.x},${b.position.z}`, b);
        if (isFleetBuilding(b.type)) {
          const dw = findDepotDriveway(b, roads);
          if (dw.hasRoad) driveways.push(dw);
        }
        // A barracks opens to the south, whatever its roads: nothing stands in the way of what drives out.
        if (b.type === BuildingType.MIL_BARRACKS) driveways.push({ ...computeDepotDriveway(b), hasRoad: true });
      }
    }

    const trees: Tree[] = [];
    const flora: FloraPlacement[] = [];
    const lamps: Array<{ x: number; z: number; dx: number; dz: number }> = [];
    const hydrants: Item[] = [];
    const bins: Item[] = [];
    const crates: Item[] = [];
    const pallets: Item[] = [];
    const benches: Item[] = [];
    const stops: Item[] = [];
    const stopBenches: Item[] = [];
    const stopBins: Item[] = [];
    const newspaperBoxes: Item[] = [];
    const sandwichBoards: Item[] = [];
    const bikeRacks: BikeRackPlacement[] = [];
    const sheltered = new Set<string>();
    const signs: StreetSignPlacement[] = [];
    const namedStreets = collectStreets(buildings, streetNaming);
    const road = (x: number, z: number) => roads.get(`${x},${z}`);

    for (const { x, z, type, building } of roads.values()) {
      if (isRoundabout(type)) {
        const { w, d } = getEffectiveSize(type);
        if (building.position.x + Math.floor(w / 2) === x && building.position.z + Math.floor(d / 2) === z) trees.push({ x: x + 0.5, z: z + 0.5, scale: 1.1, roll: roll(x, z, 1) });
        continue;
      }
      if (!isPaved(type) || type === BuildingType.RAIL_CROSSING) continue;
      if (SIDES.filter(([dx, dz]) => road(x + dx, z + dz)).length > 2) {
        // A street-name sign on one corner of the junction.
        for (let d = 0; d < 4; d++) {
          const [dx, dz] = SIDES[d];
          const [ax, az] = SIDES[(d + 1) & 3];
          if (!road(x + dx, z + dz) || !road(x + ax, z + az) || road(x + dx + ax, z + dz + az) || isWater(x + dx + ax, z + dz + az)) continue;
          const inset = 0.5 + SIDEWALK * 0.55;
          const [horizontal, vertical] = streetNamesAt(namedStreets, x, z);
          signs.push({ upperName: dx === 0 ? horizontal : vertical, lowerName: dx === 0 ? vertical : horizontal, x: x + 0.5 + (dx + ax) * inset, z: z + 0.5 + (dz + az) * inset, fx: dx, fz: dz });
          break;
        }
      }
      if (isTunnelAt(x + 0.5, z + 0.5)) continue;
      for (let d = 0; d < 4; d++) {
        const [dx, dz] = SIDES[d];
        const [ax, az] = SIDES[(d + 1) & 3];
        const lx = x + dx, lz = z + dz;
        if (lx < 0 || lz < 0 || lx >= gridSize || lz >= gridSize || road(lx, lz) || isWater(lx, lz)) continue;
        // Only along straight runs, clear of corners and crossings.
        const straight = [1, -1].every(k => road(x + ax * k, z + az * k) && !road(lx + ax * k, lz + az * k));
        if (!straight) continue;
        const along = dx ? z : x;
        const at = (inset: number, shift: number) => ({
          x: x + 0.5 + dx * (0.5 + inset) + ax * shift,
          z: z + 0.5 + dz * (0.5 + inset) + az * shift,
        });
        const phase = (along + (d > 1 ? 1 : 0)) % 3;
        const lot = lots.get(`${lx},${lz}`)?.type;
        const facing = { fx: -dx, fz: -dz };
        const clear = (pt: { x: number; z: number }) => !isPointInDriveway(pt.x, pt.z, driveways);
        // A bus line stops here: a shelter on the first sidewalk with room for one.
        const cell = `${x},${z}`;
        const shelterAt = at(SIDEWALK * 0.62, 0.05);
        const side = busStops.get(cell);
        const stop = side !== undefined && (side < 0 || side === d) && !sheltered.has(cell) && clear(shelterAt);
        if (stop) {
          sheltered.add(cell);
          stops.push({ ...shelterAt, ...facing });
          stopBenches.push({ ...shelterAt, ...facing });
          const binAt = at(0.06, -0.26);
          if (clear(binAt)) stopBins.push({ ...binAt, ...facing });
        }
        const shopFront = lot === BuildingType.ZONE_COMMERCIAL && !stop;
        // A newspaper box at the kerb, along from the tree.
        if (phase === 0 && shopFront && roll(x, z, d + 60) < 0.35) {
          const np = at(0.06, 0.3);
          if (clear(np)) newspaperBoxes.push({ ...np, ...facing });
        }
        // A sandwich board by the shop front, along from the lamp.
        if (phase === 2 && shopFront && roll(x, z, d + 70) < 0.4) {
          const sp = at(SIDEWALK * 0.82, -0.2);
          if (clear(sp)) sandwichBoards.push({ ...sp, ...facing });
        }
        // A bike grill against the building line, along from the tree, its bikes' front wheels toward the wall
        // so their back wheels stay short of the walking line.
        if (phase === 0 && !stop && roll(x, z, d + 80) < bikeRackChance(lots.get(`${lx},${lz}`))) {
          const rp = at(SIDEWALK * 0.96 - BIKE_RACK_REACH, -0.28);
          if (clear(rp)) {
            const bikes: ParkedBike[] = [];
            for (let slot = 0; slot < BIKE_RACK_SLOTS; slot++) {
              if (roll(x, z, d * 10 + slot + 90) < 0.5) bikes.push({ slot, yaw: (roll(x, z, d * 10 + slot + 140) - 0.5) * 0.14, paint: bikePaint(roll(x, z, d * 10 + slot + 190)) });
            }
            if (!bikes.length) bikes.push({ slot: Math.floor(roll(x, z, d + 240) * BIKE_RACK_SLOTS), yaw: 0, paint: bikePaint(roll(x, z, d + 241)) });
            bikeRacks.push({ ...rp, fx: dx, fz: dz, bikes });
          }
        }
        // No street trees where the next cell is railway: they would stand on or over the track.
        if (phase === 0 && !stop && !rails.has(`${lx},${lz}`)) {
          const pt = at(SIDEWALK * 0.7, 0);
          if (clear(pt)) trees.push({ ...pt, scale: 0.62 + roll(x, z, d) * 0.2, roll: roll(x, z, d + 7), pit: true });
        }
        if (phase === 2) {
          const lp = at(0.05, 0);
          if (clear(lp)) lamps.push({ ...lp, dx: -dx, dz: -dz });
          const hp = at(0.05, 0.3);
          if (roll(x, z, d + 30) < 0.3 && clear(hp)) hydrants.push({ ...hp, ...facing });
        }
        if (phase === 1) {
          const shops = lot === BuildingType.ZONE_COMMERCIAL;
          const bp = at(SIDEWALK * 0.62, 0.05);
          // A shelter carries its own bench and bin.
          if (!stop && (shops || lot === BuildingType.PARK) && roll(x, z, d + 40) < 0.55 && clear(bp)) benches.push({ ...bp, ...facing });
          if (lot === BuildingType.ZONE_INDUSTRIAL && clear(bp)) {
            (along % 2 ? crates : pallets).push({ ...bp, ...facing });
          }
          const binp = at(0.06, -0.26);
          if (!stop && (shops || lot === BuildingType.ZONE_RESIDENTIAL) && roll(x, z, d + 50) < (shops ? 0.6 : 0.2) && clear(binp)) bins.push({ ...binp, ...facing });
        }
      }
    }

    for (const b of lots.values()) {
      const { x, z } = b.position;
      if (b.type === BuildingType.PARK) {
        for (let i = 0; i < 5; i++) {
          const a = i * 1.257 + roll(x, z, 3) * 6;
          const r = 0.24 + roll(x, z, i + 20) * 0.16;
          trees.push({ x: x + 0.5 + Math.cos(a) * r, z: z + 0.5 + Math.sin(a) * r, scale: 0.6 + roll(x, z, i) * 0.45, roll: roll(x, z, i + 40) });
        }
        parkFlora(x, z, d => {
          const nx = x + SIDES[d][0], nz = z + SIDES[d][1];
          return !road(nx, nz) && lots.get(`${nx},${nz}`)?.type !== BuildingType.PARK;
        }, flora);
      } else if (b.type === BuildingType.ZONE_RESIDENTIAL && b.density === ZoneDensity.LOW && b.developmentLevel) {
        // A tree in the back garden, away from the street.
        if (roll(x, z, 4) < 0.35) continue;
        const front = SIDES.filter(([dx, dz]) => road(x + dx, z + dz));
        if (front.length !== 1) continue;
        const [[dx, dz]] = front;
        const side = (roll(x, z, 6) - 0.5) * 0.7;
        trees.push({ x: x + 0.5 - dx * 0.38 + dz * side, z: z + 0.5 - dz * 0.38 + dx * side, scale: 0.55 + roll(x, z, 5) * 0.35, roll: roll(x, z, 9) });
        // A shrub across the garden from the tree, and a few flowers along the back fence.
        const across = side > 0 ? side - 0.34 : side + 0.34;
        flora.push({ x: x + 0.5 - dx * 0.4 + dz * across, z: z + 0.5 - dz * 0.4 + dx * across, role: 'shrub', roll: roll(x, z, 300), vary: roll(x, z, 301) });
        for (let k = 0; k < 3; k++) {
          const t = (side > 0 ? -0.04 : 0.04) + (k - 1) * 0.06;
          flora.push({ x: x + 0.5 - dx * 0.45 + dz * t, z: z + 0.5 - dz * 0.45 + dx * t, role: 'flower', roll: roll(x, z, 302), vary: roll(x, z, 303 + k) });
        }
      }
    }

    const sfConfig = resolveStreetFurniture(eraRules);
    if (sfConfig.hideModernProps) {
      hydrants.length = 0;
      bins.length = 0;
      stopBins.length = 0;
      stops.length = 0;
      newspaperBoxes.length = 0;
      sandwichBoards.length = 0;
      crates.length = 0;
      pallets.length = 0;
      bikeRacks.length = 0;
    }

    if (showTrees) {
      this.addTrees(trees, style);
      if (this.importedTrees.rebuild(trees, style)) this.hideProceduralTrees();
      this.flora.rebuild(flora, style);
    } else {
      this.importedTrees.rebuild([], style);
      this.flora.rebuild([], style);
    }
    this.addLamps(lamps, sfConfig.style);
    // Eras without a lamp model keep the simple lamps of their style.
    const lampModel = sfConfig.style === 'none' || (sfConfig.style !== 'modern' && !lampModelUrl) ? null : lampModelUrl ?? '';
    if (lampModel === null) {
      this.streetlights.rebuild([]);
    } else if (this.streetlights.rebuild(lamps, lampModel)) {
      this.hideProceduralStreetlights();
    }
    this.roads = roads;
    this.crowd.setGraph(SidewalkGraph.build(buildings, roads, gridSize, isWater));
    // A shelter that failed to load leaves its slot's bench and bin in place.
    this.stopSlots = { benches: stopBenches, bins: stopBins, keptBenches: benches, keptBins: bins };
    const stopsBuilt = this.busStops.rebuild(stops);
    const benchList = stopsBuilt ? benches : [...benches, ...stopBenches];
    const binList = stopsBuilt ? bins : [...bins, ...stopBins];
    const obstacles: Obstacle[] = [];
    const fixture = (x: number, z: number, w: number, d: number, top: number, knockKind?: PropKind) => {
      const base = groundAt(x, z) / CELL_SIZE;
      const disabled = knockKind ? () => this.knocked.isDown(knockKind, x, z) : undefined;
      obstacles.push({ x0: x - w / 2, z0: z - d / 2, x1: x + w / 2, z1: z + d / 2, base, top, disabled });
    };
    if (showTrees) {
      for (const tree of trees) fixture(tree.x, tree.z, 0.065 * tree.scale, 0.065 * tree.scale, 0.3 * tree.scale);
      for (const item of flora) {
        if (item.role === 'flower' || item.role === 'grass') continue;
        if (PARK_HEDGE && item.plant === PARK_HEDGE.id) {
          const len = HEDGE_LENGTH * 0.85, thick = 0.08;
          const ns = Math.abs(Math.sin(item.angle ?? 0)) > 0.5;
          fixture(item.x, item.z, ns ? thick : len, ns ? len : thick, 0.16);
        } else {
          fixture(item.x, item.z, 0.075, 0.075, 0.14);
        }
      }
    }
    const lampFoot = lampModel ? PACK_LAMP_FOOT : 0.034;
    for (const lamp of lamps) fixture(lamp.x, lamp.z, lampFoot, lampFoot, LAMP_HEIGHT, 'lamp');
    for (const hydrant of hydrants) fixture(hydrant.x, hydrant.z, 0.028, 0.028, 0.11, 'hydrant');
    for (const bin of binList) fixture(bin.x, bin.z, 0.036, 0.036, 0.11, 'bin');
    for (const bench of benchList) {
      const ew = Math.abs(bench.fx) > Math.abs(bench.fz);
      fixture(bench.x, bench.z, ew ? 0.04 : 0.12, ew ? 0.12 : 0.04, 0.11, 'bench');
    }
    for (const sign of signs) fixture(sign.x, sign.z, 0.018, 0.018, 0.3, 'sign');
    for (const stop of stopsBuilt ? stops : []) {
      const ew = Math.abs(stop.fx) > Math.abs(stop.fz);
      fixture(stop.x, stop.z, ew ? 0.07 : 0.15, ew ? 0.15 : 0.07, 0.25);
    }
    for (const box of newspaperBoxes) fixture(box.x, box.z, 0.05, 0.05, 0.11);
    for (const board of sandwichBoards) fixture(board.x, board.z, 0.05, 0.05, 0.11);
    for (const crate of crates) fixture(crate.x, crate.z, 0.08, 0.08, 0.11);
    for (const pallet of pallets) fixture(pallet.x, pallet.z, 0.1, 0.1, 0.11);
    // Only the grill stands in the way: a bike taken from it backs out with its front wheel in it.
    for (const rack of bikeRacks) {
      fixture(rack.x + rack.fx * BIKE_GRILL_AHEAD, rack.z + rack.fz * BIKE_GRILL_AHEAD,
        rack.fx ? BIKE_GRILL_DEPTH : BIKE_RACK_LENGTH, rack.fx ? BIKE_RACK_LENGTH : BIKE_GRILL_DEPTH, 0.1, 'bikeRack');
    }
    this.obstacles = obstacles;
    const historicalBenches = sfConfig.style !== 'modern';
    this.addStreetItems(showTrees ? trees.filter(tree => tree.pit) : [], hydrants, binList, benchList, signs, historicalBenches);
    if (historicalBenches) {
      this.benches.rebuild([]);
    } else if (this.benches.rebuild(benchList)) {
      this.hideProceduralBenches();
    }
    if (this.bins.rebuild(binList)) this.hideProceduralBins();
    if (this.hydrants.rebuild(hydrants)) this.hideProceduralHydrants();
    if (this.signs.rebuild(signs, signModelUrl ?? '', sfConfig.signLabelColor)) this.hideProceduralSigns();
    this.sidewalkProps.rebuild({ 'newspaper-box': newspaperBoxes, 'sandwich-board': sandwichBoards });
    this.bikeRacks.rebuild(bikeRacks);
    // Forma now supplies every street bin; NVIDIA still supplies logistics props.
    if (this.useNvidiaProps) this.nvidia.rebuild([], crates, pallets);
    this.setNight(this.nightAmount);
    if (this.distant) this.hideDetail();
    else if (this.overviewPropsHidden) this.hideOverviewProps();
  }

  private batch(geometry: THREE.BufferGeometry, material: THREE.Material, count: number, shadows = true): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.castShadow = shadows;
    mesh.receiveShadow = shadows;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return mesh;
  }

  private addTrees(trees: Tree[], style: CityStyle): void {
    const pines = trees.filter(tree => tree.roll < 0.28);
    const broad = trees.filter(tree => tree.roll >= 0.28);
    if (!trees.length) return;
    const t = new THREE.Object3D();
    const color = new THREE.Color();
    const leaf = () => new THREE.MeshStandardMaterial({ roughness: 0.86, flatShading: true, vertexColors: true });
    const trunks = this.batch(new THREE.CylinderGeometry(0.026, 0.042, 0.44, 6).translate(0, 0.22, 0),
      new THREE.MeshStandardMaterial({ color: 0x5c4028, roughness: 0.96 }), trees.length);
    trunks.name = 'procedural-tree';
    const place = (mesh: THREE.InstancedMesh, i: number, tree: Tree, stretch = 1) => {
      t.position.set(tree.x * CELL_SIZE, 0.03 + groundAt(tree.x, tree.z), tree.z * CELL_SIZE);
      t.rotation.y = tree.roll * 40;
      t.scale.set(tree.scale, tree.scale * stretch, tree.scale).multiplyScalar(CELL_SIZE);
      t.updateMatrix();
      mesh.setMatrixAt(i, t.matrix);
    };
    const tint = (colors: number[], tree: Tree) =>
      color.setHex(colors[Math.floor(tree.roll * 97) % colors.length]).multiplyScalar(0.88 + ((tree.roll * 31) % 1) * 0.24);
    trees.forEach((tree, i) => place(trunks, i, tree));
    if (pines.length) {
      const mesh = this.batch(createPineCrownGeometry(), leaf(), pines.length);
      mesh.name = 'procedural-tree';
      pines.forEach((tree, i) => {
        place(mesh, i, tree, 1.05);
        mesh.setColorAt(i, tint(style.pines, tree));
      });
    }
    if (broad.length) {
      const mesh = this.batch(createBroadleafCrownGeometry(), leaf(), broad.length);
      mesh.name = 'procedural-tree';
      broad.forEach((tree, i) => {
        place(mesh, i, tree, 0.96 + ((tree.roll * 17) % 1) * 0.22);
        mesh.setColorAt(i, tint(style.leaves, tree));
      });
    }
  }

  private addLamps(lamps: Array<{ x: number; z: number; dx: number; dz: number }>, style: CultureStreetFurnitureStyle = 'modern'): void {
    if (!lamps.length || style === 'none') return;
    if (style === 'lantern') {
      // Traditional stone/timber street lanterns (e.g. Edo Tōrō) with warm glowing paper boxes
      const stone = new THREE.MeshStandardMaterial({ color: 0x8a867e, roughness: 0.92 });
      const wood = new THREE.MeshStandardMaterial({ color: 0x4c3626, roughness: 0.85 });
      const paper = new THREE.MeshStandardMaterial({ color: 0xfff0cc, emissive: 0xffb347, emissiveIntensity: 1.25, roughness: 0.55 });
      const roof = new THREE.MeshStandardMaterial({ color: 0x3b3d42, roughness: 0.88 });
      const postH = LAMP_HEIGHT * 0.58;
      const bases = this.batch(new THREE.BoxGeometry(0.068, 0.045, 0.068), stone, lamps.length);
      const posts = this.batch(new THREE.CylinderGeometry(0.016, 0.022, postH, 6), wood, lamps.length);
      const boxes = this.batch(new THREE.BoxGeometry(0.056, 0.072, 0.056), paper, lamps.length, false);
      const caps = this.batch(new THREE.ConeGeometry(0.068, 0.042, 4).rotateY(Math.PI / 4), roof, lamps.length);
      bases.name = posts.name = boxes.name = caps.name = 'era-lantern';
      this.glow = new THREE.MeshBasicMaterial({
        color: 0xffc066, map: this.glowTexture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      });
      this.glow.onBeforeCompile = shader => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
          if (any(lessThan(vMapUv, vec2(0.0))) || any(greaterThan(vMapUv, vec2(1.0)))) discard;
          #include <map_fragment>`);
      };
      const pools = this.batch(new THREE.PlaneGeometry(1.75, 1.75).rotateX(-Math.PI / 2), this.glow, lamps.length, false);
      pools.name = 'streetlight-glow-pools';
      this.glowRanges = null;
      this.darkLamps.clear();
      const t = new THREE.Object3D();
      lamps.forEach(({ x, z }, i) => {
        const ground = kerbsideGroundAt(x, z);
        const wx = x * CELL_SIZE;
        const wz = z * CELL_SIZE;
        t.rotation.set(0, 0, 0);
        t.position.set(wx, ground + WALK_Y + 0.022, wz);
        t.updateMatrix();
        bases.setMatrixAt(i, t.matrix);
        t.position.set(wx, ground + WALK_Y + 0.045 + postH / 2, wz);
        t.updateMatrix();
        posts.setMatrixAt(i, t.matrix);
        t.position.set(wx, ground + WALK_Y + 0.045 + postH + 0.036, wz);
        t.updateMatrix();
        boxes.setMatrixAt(i, t.matrix);
        t.position.set(wx, ground + WALK_Y + 0.045 + postH + 0.09, wz);
        t.updateMatrix();
        caps.setMatrixAt(i, t.matrix);
        t.position.set(wx, ground + WALK_Y + 0.02, wz);
        t.updateMatrix();
        pools.setMatrixAt(i, t.matrix);
      });
      return;
    }
    if (style === 'roman') {
      // Roman bronze brazier / torch columns with warm firelight bowls
      const stone = new THREE.MeshStandardMaterial({ color: 0xd8cdb8, roughness: 0.88 });
      const bronze = new THREE.MeshStandardMaterial({ color: 0x7b5c34, roughness: 0.5, metalness: 0.45 });
      const ember = new THREE.MeshStandardMaterial({ color: 0xff8f2b, emissive: 0xff6d00, emissiveIntensity: 1.35, roughness: 0.4 });
      const colH = LAMP_HEIGHT * 0.68;
      const plinths = this.batch(new THREE.BoxGeometry(0.055, 0.055, 0.055), stone, lamps.length);
      const shafts = this.batch(new THREE.CylinderGeometry(0.014, 0.02, colH, 8), bronze, lamps.length);
      const bowls = this.batch(new THREE.CylinderGeometry(0.044, 0.02, 0.036, 10), bronze, lamps.length);
      const flames = this.batch(new THREE.SphereGeometry(0.028, 8, 6), ember, lamps.length, false);
      plinths.name = shafts.name = bowls.name = flames.name = 'roman-brazier';
      this.glow = new THREE.MeshBasicMaterial({
        color: 0xffa84c, map: this.glowTexture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      });
      this.glow.onBeforeCompile = shader => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
          if (any(lessThan(vMapUv, vec2(0.0))) || any(greaterThan(vMapUv, vec2(1.0)))) discard;
          #include <map_fragment>`);
      };
      const pools = this.batch(new THREE.PlaneGeometry(1.75, 1.75).rotateX(-Math.PI / 2), this.glow, lamps.length, false);
      pools.name = 'streetlight-glow-pools';
      this.glowRanges = null;
      this.darkLamps.clear();
      const t = new THREE.Object3D();
      lamps.forEach(({ x, z }, i) => {
        const ground = kerbsideGroundAt(x, z);
        const wx = x * CELL_SIZE;
        const wz = z * CELL_SIZE;
        t.rotation.set(0, 0, 0);
        t.position.set(wx, ground + WALK_Y + 0.028, wz);
        t.updateMatrix();
        plinths.setMatrixAt(i, t.matrix);
        t.position.set(wx, ground + WALK_Y + 0.055 + colH / 2, wz);
        t.updateMatrix();
        shafts.setMatrixAt(i, t.matrix);
        t.position.set(wx, ground + WALK_Y + 0.055 + colH + 0.016, wz);
        t.updateMatrix();
        bowls.setMatrixAt(i, t.matrix);
        t.position.set(wx, ground + WALK_Y + 0.055 + colH + 0.042, wz);
        t.updateMatrix();
        flames.setMatrixAt(i, t.matrix);
        t.position.set(wx, ground + WALK_Y + 0.02, wz);
        t.updateMatrix();
        pools.setMatrixAt(i, t.matrix);
      });
      return;
    }
    const metal = new THREE.MeshStandardMaterial({ color: 0x454a50, roughness: 0.7 });
    const posts = this.batch(new THREE.CylinderGeometry(0.011, 0.017, LAMP_HEIGHT, 5), metal, lamps.length);
    const heads = this.batch(new THREE.BoxGeometry(0.16, 0.02, 0.045), metal, lamps.length);
    posts.name = heads.name = 'procedural-streetlight';
    this.glow = new THREE.MeshBasicMaterial({
      color: 0xffc77a, map: this.glowTexture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.glow.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
        if (any(lessThan(vMapUv, vec2(0.0))) || any(greaterThan(vMapUv, vec2(1.0)))) discard;
        #include <map_fragment>`);
    };
    const pools = this.batch(new THREE.PlaneGeometry(1.9, 1.9).rotateX(-Math.PI / 2), this.glow, lamps.length, false);
    pools.name = 'streetlight-glow-pools';
    this.glowRanges = null;
    this.darkLamps.clear();
    const t = new THREE.Object3D();
    lamps.forEach(({ x, z, dx, dz }, i) => {
      // The whole lamp stands on the ground at its post.
      const ground = kerbsideGroundAt(x, z);
      t.rotation.y = dx ? 0 : Math.PI / 2;
      t.position.set(x * CELL_SIZE, ground + WALK_Y + LAMP_HEIGHT / 2, z * CELL_SIZE);
      t.updateMatrix();
      posts.setMatrixAt(i, t.matrix);
      t.position.set((x + dx * STREETLIGHT_HEAD_OFFSET) * CELL_SIZE, ground + WALK_Y + LAMP_HEIGHT, (z + dz * STREETLIGHT_HEAD_OFFSET) * CELL_SIZE);
      t.updateMatrix();
      heads.setMatrixAt(i, t.matrix);
      t.position.set((x + dx * STREETLIGHT_HEAD_OFFSET) * CELL_SIZE, ground + WALK_Y + 0.02, (z + dz * STREETLIGHT_HEAD_OFFSET) * CELL_SIZE);
      t.updateMatrix();
      pools.setMatrixAt(i, t.matrix);
    });
  }

  /** Tree pits, fire hydrants, litter bins, benches and street-name signs. */
  private addStreetItems(pits: Tree[], hydrants: Item[], bins: Item[], benches: Item[], signs: Item[], roman = false): void {
    const benchLegs = [...benches, ...benches];
    const t = new THREE.Object3D();
    const mat = (color: number, roughness = 0.75) => new THREE.MeshStandardMaterial({ color, roughness });
    const put = (mesh: THREE.InstancedMesh, i: number, item: { x: number; z: number; fx?: number; fz?: number }, y: number, along = 0, out = 0) => {
      const fx = item.fx ?? 0, fz = item.fz ?? 1;
      // Local +z faces the road, local +x runs along the street.
      t.rotation.y = Math.atan2(fx, fz);
      // Every part of an item stands on the ground at the item, so a bench stays level.
      t.position.set((item.x - fz * along + fx * out) * CELL_SIZE, y + groundAt(item.x, item.z), (item.z + fx * along + fz * out) * CELL_SIZE);
      t.updateMatrix();
      mesh.setMatrixAt(i, t.matrix);
    };
    const each = <T>(list: T[], geometry: THREE.BufferGeometry, material: THREE.Material, place: (mesh: THREE.InstancedMesh, item: T, i: number) => void, shadows = true) => {
      if (!list.length) return;
      const mesh = this.batch(geometry, material, list.length, shadows);
      if (list === bins) mesh.name = 'procedural-litter-bin';
      if (list === hydrants) mesh.name = 'procedural-fire-hydrant';
      if (list === signs) mesh.name = 'procedural-street-sign';
      if (list === benches || list === benchLegs) mesh.name = 'procedural-park-bench';
      list.forEach((item, i) => place(mesh, item, i));
    };

    each(pits, new THREE.PlaneGeometry(0.11, 0.11).rotateX(-Math.PI / 2), mat(0x4a3b2c, 1), (m, p, i) => put(m, i, p, WALK_Y + 0.004), false);

    const red = mat(0xb8322a, 0.5);
    each(hydrants, new THREE.CylinderGeometry(0.011, 0.013, 0.045, 8), red, (m, h, i) => put(m, i, h, WALK_Y + 0.0225));
    each(hydrants, new THREE.SphereGeometry(0.012, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), red, (m, h, i) => put(m, i, h, WALK_Y + 0.045));
    each(hydrants, new THREE.CylinderGeometry(0.005, 0.005, 0.034, 6).rotateZ(Math.PI / 2), mat(0x9a9ea3, 0.4), (m, h, i) => put(m, i, h, WALK_Y + 0.03));

    each(bins, new THREE.CylinderGeometry(0.016, 0.014, 0.05, 10), mat(0x2f4a3a, 0.6), (m, b, i) => put(m, i, b, WALK_Y + 0.025));
    each(bins, new THREE.CylinderGeometry(0.018, 0.018, 0.006, 10), mat(0x22362b, 0.6), (m, b, i) => put(m, i, b, WALK_Y + 0.053));

    const wood = mat(roman ? 0xd8cdb8 : 0x8a5a35, roman ? 0.88 : 0.8);
    const iron = mat(roman ? 0xb9ac96 : 0x2c2f33, roman ? 0.9 : 0.5);
    each(benches, new THREE.BoxGeometry(0.12, roman ? 0.012 : 0.007, 0.038), wood, (m, b, i) => put(m, i, b, WALK_Y + 0.03));
    if (!roman) {
      each(benches, new THREE.BoxGeometry(0.12, 0.028, 0.006), wood, (m, b, i) => put(m, i, b, WALK_Y + 0.05, 0, -0.017));
    }
    each(benchLegs, new THREE.BoxGeometry(roman ? 0.016 : 0.008, 0.03, 0.034), iron, (m, b, i) => put(m, i, b, WALK_Y + 0.015, i < benches.length ? -0.048 : 0.048));

    const green = mat(0x2e7a4c, 0.45);
    each(signs, new THREE.CylinderGeometry(0.007, 0.008, 0.3, 6), mat(0x50555b, 0.5), (m, s, i) => put(m, i, s, WALK_Y + 0.15));
    each(signs, new THREE.BoxGeometry(0.11, 0.022, 0.004), green, (m, s, i) => put(m, i, s, WALK_Y + 0.29));
    each(signs, new THREE.BoxGeometry(0.004, 0.022, 0.11), green, (m, s, i) => put(m, i, s, WALK_Y + 0.264));
  }

  /** Removes everything; a rebuild of the same town keeps its people walking. */
  clear(keepCrowd = false): void {
    this.obstacles = [];
    if (!keepCrowd) {
      this.crowd.clear();
      this.crowdView.hide();
      this.crowdView.clearBlood();
      this.knocked.clear();
    }
    // Show what distant/overview mode hid; a rebuild while distant/zoomed-out hides it again.
    for (const child of this.distantHidden) child.visible = true;
    this.distantHidden.clear();
    this.restoreOverviewProps();
    this.nvidia.clear();
    this.benches.clear();
    this.streetlights.clear();
    this.bins.clear();
    this.busStops.clear();
    this.hydrants.clear();
    this.signs.clear();
    this.sidewalkProps.clear();
    this.bikeRacks.clear(keepCrowd);
    this.importedTrees.clear();
    this.flora.clear();
    this.clearDetailPools();
    this.glow = null;
    this.glowRanges = null;
    this.darkLamps.clear();
    for (const child of [...this.group.children]) {
      if (child === this.knocked.group || child === this.knocked.water.group || child === this.nvidia.group || child === this.benches.group || child === this.streetlights.group || child === this.bins.group || child === this.busStops.group || child === this.hydrants.group || child === this.signs.group || child === this.sidewalkProps.group || child === this.bikeRacks.group || child === this.crowdView.group || child === this.importedTrees.group || child === this.flora.group) continue;
      this.group.remove(child);
      if (!(child instanceof THREE.InstancedMesh)) continue;
      child.geometry.dispose();
      (child.material as THREE.Material).dispose();
      child.dispose();
    }
  }
}

/** Half the width of a lamp's pool of light. */
const POOL_HALF = 1.9 / 2;

/**
 * The upward-facing triangles of `surface` under each lamp's pool of light,
 * with the pool's texture across them, and where each lamp's lie. The surface
 * is non-indexed; vertical kerbs get no light.
 */
function poolsOn(surface: THREE.BufferGeometry, lamps: ReadonlyArray<readonly [number, number]>) {
  const position = surface.getAttribute('position');
  const normal = surface.getAttribute('normal');
  const positions: number[] = [], uvs: number[] = [];
  const half = POOL_HALF;
  const ranges = lamps.map(([x, z]) => {
    const start = positions.length / 3;
    for (let i = 0; i < position.count; i += 3) {
      if (normal.getY(i) <= 0) continue;
      const ax = position.getX(i), bx = position.getX(i + 1), cx = position.getX(i + 2);
      const az = position.getZ(i), bz = position.getZ(i + 1), cz = position.getZ(i + 2);
      if (Math.max(ax, bx, cx) < x - half || Math.min(ax, bx, cx) > x + half
        || Math.max(az, bz, cz) < z - half || Math.min(az, bz, cz) > z + half) continue;
      for (let j = 0; j < 3; j++) {
        const px = position.getX(i + j), pz = position.getZ(i + j);
        positions.push(px, position.getY(i + j), pz);
        uvs.push((px - x) / (half * 2) + 0.5, (pz - z) / (half * 2) + 0.5);
      }
    }
    return { start, count: positions.length / 3 - start };
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return { geometry, ranges };
}
