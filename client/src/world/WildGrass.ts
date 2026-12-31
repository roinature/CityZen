import * as THREE from 'three';
import { CELL_SIZE, DEFAULT_GRID_SIZE, getSite, hasSiteRegion, type Grid, type HeightField, type TilePosition } from '@cityzen/shared';
import { InstanceDetail } from './DetailLevels.js';
import { getGround, groundAt, withGround } from './ground.js';
import { HUMAN_HEIGHT } from './HumanScale.js';
import { landClimate, landClimateKey, landGround } from './landClimate.js';
import { LAND_MAP_SIZE, landPixels } from './LandMap.js';

/*
 * Tufts of wild grass on the open ground of a town: every cell that is plain
 * land with nothing built, zoned or laid on it. They are for the views near
 * the ground. A tuft is about a metre across and a cell about twelve, so from
 * the city camera the ground's own shading (GroundShader) is the grass, and
 * tufts too small to make out are not drawn at all.
 *
 * The model is public/models/wild-grass (scripts/build-wild-grass.mjs).
 */

/** A tuft's place in grid cells, and 0–1 for its own turn, size and shade. */
export interface GrassTuft {
  x: number;
  z: number;
  vary: number;
}

/** Most tufts on a cell, where the grass grows thickest. */
const MOST_ON_CELL = 20;
/** Most tufts in a town, however much of it is open: thinned evenly beyond this. */
export const MOST_TUFTS = 36000;
/** Cells across one patch of thick or thin grass. */
const MEADOW_CELLS = 5;
/** Clear of whatever stands on the next cell: about half a tuft. */
const EDGE = 0.06;
/** A street's sidewalk is taken from the cells along it (RoadSurface's SIDEWALK). */
const SIDEWALK_EDGE = 0.26 + EDGE;

/** 0–1 from a cell and a counter, the same every time. */
function roll(x: number, z: number, n: number): number {
  let h = Math.imul(x + 374761393, 668265263) ^ Math.imul(z + 1274126177, 2246822519) ^ Math.imul(n + 1, 3266489917);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** 0–1, changing smoothly over a few cells: where the grass grows thick. */
function meadow(x: number, z: number): number {
  const fx = x / MEADOW_CELLS, fz = z / MEADOW_CELLS;
  const x0 = Math.floor(fx), z0 = Math.floor(fz);
  const tx = fx - x0, tz = fz - z0;
  const sx = tx * tx * (3 - 2 * tx), sz = tz * tz * (3 - 2 * tz);
  const top = roll(x0, z0, 900) * (1 - sx) + roll(x0 + 1, z0, 900) * sx;
  const bottom = roll(x0, z0 + 1, 900) * (1 - sx) + roll(x0 + 1, z0 + 1, 900) * sx;
  return top * (1 - sz) + bottom * sz;
}

/**
 * Where tufts grow: on plain land with no building, zone, road or track, clear
 * of the sidewalk of a road alongside and of whatever else is next door.
 * Thick in some places and bare in others, and the same for the same town.
 */
export function scatterGrass(grid: Grid, isRoad: (x: number, z: number) => boolean, most = MOST_TUFTS, covered?: ReadonlySet<string>): GrassTuft[] {
  const open = (x: number, z: number) => {
    const cell = grid[x]?.[z];
    return !!cell && !cell.terrain && !cell.buildingId && !cell.railId && !covered?.has(`${x},${z}`);
  };
  const tufts: GrassTuft[] = [];
  for (let x = 0; x < grid.length; x++) {
    for (let z = 0; z < grid[x].length; z++) {
      if (!open(x, z)) continue;
      // How far to keep from each of the eight cells around, 0 where that one is open too.
      const edges: Array<[number, number, number]> = [];
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          if ((dx || dz) && !open(x + dx, z + dz)) edges.push([dx, dz, isRoad(x + dx, z + dz) ? SIDEWALK_EDGE : EDGE]);
        }
      }
      const thick = Math.min(1, Math.max(0, (meadow(x + 0.5, z + 0.5) - 0.22) / 0.5));
      const count = Math.floor(thick * thick * MOST_ON_CELL + roll(x, z, 0));
      for (let k = 0; k < count; k++) {
        const px = roll(x, z, 1 + k * 3), pz = roll(x, z, 2 + k * 3);
        const near = (d: number, p: number, margin: number) => d === 0 || (d > 0 ? p > 1 - margin : p < margin);
        if (edges.some(([dx, dz, margin]) => near(dx, px, margin) && near(dz, pz, margin))) continue;
        tufts.push({ x: x + px, z: z + pz, vary: roll(x, z, 3 + k * 3) });
      }
    }
  }
  if (tufts.length <= most) return tufts;
  const keep = most / tufts.length;
  return tufts.filter((_, i) => Math.floor((i + 1) * keep) > Math.floor(i * keep));
}

/** World units per metre, from the height of the city's people (about 1.75 m). */
const METRE = HUMAN_HEIGHT / 1.75;
/** A tuft's height in the model, in metres: what its level of detail goes by. */
const TUFT_METRES = 0.9;
/** Share of the view's height a tuft spans when it changes to its simple model, and when it is no longer drawn. */
const CHANGE_AT = [0.045, 0.01];
/** A tuft is the colour of the ground under it, a little greener: its tips match the ground and its foot is darker. */
const GREENER = new THREE.Color(0.9, 1.05, 0.72);
/** The same for dry grass, which has no green to bring out. */
const DRIER = new THREE.Color(1.02, 0.94, 0.66);
/** The ground's green where the town has no site to paint it. */
const PLAIN = new THREE.Color('#4f7a26');
/** How much a tuft's shade differs from the next one's. */
const SHADES = 0.24;

/** Which town's land the tufts stand on. */
export interface GrassLand {
  siteId?: string;
  tile?: TilePosition;
}

/** Sets `color` to the ground's at a point in cells; false where the ground is sand or rock, not grass. */
type GroundColor = (x: number, z: number, color: THREE.Color) => boolean;

/** Whether ground of a colour has grass on it, rather than being sand, rock or snow. */
function grassy(r: number, g: number, b: number): boolean {
  const { preset } = landClimate();
  if (preset === 'polar') return false;
  if (preset !== 'alpine') return g > r;
  const ground = landGround();
  const off = ([gr, gg, gb]: readonly [number, number, number]) => (r - gr) ** 2 + (g - gg) ** 2 + (b - gb) ** 2;
  const grass = Math.min(off(ground.meadow), off(ground.lush), off(ground.dry));
  return grass < Math.min(off(ground.rock), off(ground.sand), off(ground.snow), off(ground.sea));
}

let painted: { key: string; pixels: Uint8Array } | undefined;

/** The colours Terrain paints the town's ground (LandMap), kept from one rebuild to the next. */
function groundColor(land: GrassLand): GroundColor {
  const site = getSite(land.siteId);
  if (!site) {
    const [r, g, b] = landGround().meadow;
    const plain = g > r ? PLAIN.clone() : new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
    return (_x, _z, color) => grassy(r, g, b) && !!color.copy(plain);
  }
  // The site's own terrain, not the grid's: the same picture whatever is built, and only open land is asked about.
  const key = `${site.id}@${land.tile?.tx ?? 0},${land.tile?.tz ?? 0}:${hasSiteRegion(site.id)}:${landClimateKey()}`;
  if (painted?.key !== key) painted = { key, pixels: landPixels(site.id, undefined, land.tile) };
  const { pixels } = painted;
  const perCell = LAND_MAP_SIZE / DEFAULT_GRID_SIZE;
  return (x, z, color) => {
    const px = Math.min(LAND_MAP_SIZE - 1, Math.max(0, Math.floor(x * perCell)));
    const pz = Math.min(LAND_MAP_SIZE - 1, Math.max(0, Math.floor(z * perCell)));
    const at = (pz * LAND_MAP_SIZE + px) * 4;
    color.setRGB(pixels[at] / 255, pixels[at + 1] / 255, pixels[at + 2] / 255, THREE.SRGBColorSpace);
    return grassy(pixels[at], pixels[at + 1], pixels[at + 2]);
  };
}

interface TuftModel {
  near: THREE.BufferGeometry;
  far: THREE.BufferGeometry;
}

let models: Promise<TuftModel[]> | undefined;

/** The tufts, each as drawn near and far. Shared by every town: never dispose them. */
function loadTufts(): Promise<TuftModel[]> {
  if (!models) {
    models = import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
      const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/wild-grass/wild-grass.glb`);
      const byName = new Map<string, THREE.BufferGeometry>();
      scene.traverse(object => {
        if (object instanceof THREE.Mesh) byName.set(object.name, object.geometry as THREE.BufferGeometry);
      });
      const found: TuftModel[] = [];
      for (let n = 1; byName.has(`tuft-${n}-near`); n++) {
        found.push({ near: byName.get(`tuft-${n}-near`)!, far: byName.get(`tuft-${n}-far`) ?? byName.get(`tuft-${n}-near`)! });
      }
      if (!found.length) throw new Error('wild-grass.glb contains no tufts');
      return found;
    });
    // A failed download can be retried by the next town that asks for it.
    models.catch(() => { models = undefined; });
  }
  return models;
}

/** Wild grass on a town's open ground, drawn only as near as it can be made out. */
export class WildGrass {
  readonly group = new THREE.Group();
  private detail = new InstanceDetail(TUFT_METRES * METRE * CELL_SIZE);
  private sources: THREE.InstancedMesh[] = [];
  private material = new THREE.MeshLambertMaterial({ vertexColors: true });
  private ground: HeightField | null = null;
  /** Counts rebuilds, so a download that finishes after the next rebuild is ignored. */
  private generation = 0;

  constructor() {
    this.group.name = 'wild-grass';
  }

  /** Call before drawing each frame. */
  prepareDraw(camera: THREE.Camera): void {
    if (this.sources.length) this.detail.update(camera);
  }

  rebuild(grid: Grid, isRoad: (x: number, z: number) => boolean, land: GrassLand = {}, covered?: ReadonlySet<string>): void {
    this.clear();
    this.ground = getGround();
    const generation = this.generation;
    const tufts = scatterGrass(grid, isRoad, undefined, covered);
    if (!tufts.length) return;
    void loadTufts().then(found => {
      if (generation !== this.generation) return;
      withGround(this.ground, () => this.build(found, tufts, groundColor(land)));
    }).catch(error => console.warn('Wild grass unavailable.', error));
  }

  private build(found: readonly TuftModel[], tufts: readonly GrassTuft[], colorAt: GroundColor): void {
    const transform = new THREE.Object3D();
    const color = new THREE.Color();
    // Grass, not the sand of a beach or the rock of a slope.
    const grown = tufts.filter(tuft => colorAt(tuft.x, tuft.z, color));
    found.forEach((model, n) => {
      const mine = grown.filter(tuft => Math.floor(tuft.vary * 977) % found.length === n);
      if (!mine.length) return;
      const mesh = new THREE.InstancedMesh(model.near, this.material, mine.length);
      mesh.name = `wild-grass-${n + 1}`;
      mesh.receiveShadow = true;
      mine.forEach((tuft, i) => {
        const size = 0.7 + ((tuft.vary * 53) % 1) * 0.75;
        const scale = METRE * CELL_SIZE * size;
        // Just into the ground, so a tuft on a slope has no foot in the air.
        transform.position.set(tuft.x * CELL_SIZE, groundAt(tuft.x, tuft.z) - 0.04 * scale, tuft.z * CELL_SIZE);
        transform.rotation.set(0, ((tuft.vary * 71) % 1) * Math.PI * 2, 0);
        transform.scale.set(scale, scale * (0.75 + ((tuft.vary * 29) % 1) * 0.5), scale);
        transform.updateMatrix();
        mesh.setMatrixAt(i, transform.matrix);
        colorAt(tuft.x, tuft.z, color);
        mesh.setColorAt(i, color.multiply(color.g > color.r ? GREENER : DRIER).multiplyScalar(1 - SHADES / 2 + ((tuft.vary * 97) % 1) * SHADES));
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
      // Drawn through the detail levels alone: all of them at once, close up, is far too much.
      mesh.visible = false;
      this.group.add(mesh);
      this.detail.add(mesh, [model.far, null], undefined, CHANGE_AT);
      this.sources.push(mesh);
    });
  }

  clear(): void {
    this.generation++;
    for (const mesh of this.sources) {
      // Geometry belongs to the shared tufts.
      this.detail.forget(mesh);
      mesh.removeFromParent();
      mesh.dispose();
    }
    this.sources = [];
  }
}
