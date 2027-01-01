import { resolveTownCulture as resolveTownCultureSafe } from '../cart/cultureRegistry.js';
import * as THREE from 'three';
import {
  CELL_SIZE, DEFAULT_GRID_SIZE, REGION_RADIUS, buildingFootprint, isRoad, isRailTrack,
  type Footprint, type PlacedBuilding,
} from '@cityzen/shared';
import { groundAt, groundPitch } from './ground.js';
import { isTransportType } from './transportView.js';
import { CAR_SCALE, UNITS_PER_METRE } from './CarScale.js';
import { ROLLERS, ROLLER_METRES, loadStreetModel, streetModel } from './StreetModels.js';
import type { Obstacle } from './explore/ObstacleMap.js';
import { eraConstructionLook } from '@cityzen/shared';

interface Site {
  building: PlacedBuilding;
  rect: Footprint;
  start: number;
  end: number;
  dx: number;
  dz: number;
  height: number;
  standing: number;
  base: number;
  prop: THREE.Group;
  frame: THREE.Group;
  floors: THREE.Mesh[];
}

interface SiteBounds {
  rect: Footprint;
  height: number;
  base: number;
  standing?: number;
}

const cube = new THREE.BoxGeometry();
const drum = new THREE.CylinderGeometry(1, 1, 1, 16).rotateX(Math.PI / 2);
const steel = new THREE.MeshStandardMaterial({ color: 0x616b6b });
const timber = new THREE.MeshStandardMaterial({ color: 0xb0885f });
const yellow = new THREE.MeshStandardMaterial({ color: 0xe4a824 });
const glass = new THREE.MeshStandardMaterial({ color: 0x335364 });
const concrete = new THREE.MeshStandardMaterial({ color: 0xb8b6ac });
const barrier = new THREE.MeshStandardMaterial({ color: 0xd8792e });
type EraSiteStyle = ReturnType<typeof eraConstructionLook>['site'];
const poleWood = new THREE.MeshStandardMaterial({ color: 0x8a6239 });
const darkWood = new THREE.MeshStandardMaterial({ color: 0x5a3d24 });
const plank = new THREE.MeshStandardMaterial({ color: 0xc09a6a });
const bambooPole = new THREE.MeshStandardMaterial({ color: 0xc8b46a });
const ropeMat = new THREE.MeshStandardMaterial({ color: 0xb59a62 });
const stone = new THREE.MeshStandardMaterial({ color: 0xb8b0a0 });
const cyberBody = new THREE.MeshStandardMaterial({ color: 0x1d2330, metalness: 0.6, roughness: 0.35 });
const cyberGlow = new THREE.MeshStandardMaterial({ color: 0x0b3a44, emissive: 0x27e8ff, emissiveIntensity: 1.1 });
const reefBody = new THREE.MeshStandardMaterial({ color: 0x2d6f7a, metalness: 0.4, roughness: 0.4 });

interface SitePalette { pole: THREE.Material; deck: THREE.Material; foot: THREE.Material; rail: THREE.Material; timber: boolean }
function paletteFor(style: EraSiteStyle): SitePalette {
  switch (style) {
    case 'timber': return { pole: poleWood, deck: plank, foot: stone, rail: ropeMat, timber: true };
    case 'edo': return { pole: darkWood, deck: plank, foot: stone, rail: ropeMat, timber: true };
    case 'bamboo': return { pole: bambooPole, deck: plank, foot: stone, rail: ropeMat, timber: true };
    case 'frontier': return { pole: poleWood, deck: plank, foot: darkWood, rail: plank, timber: true };
    case 'cyber': return { pole: cyberBody, deck: steel, foot: cyberGlow, rail: cyberGlow, timber: false };
    case 'reef': return { pole: reefBody, deck: steel, foot: reefBody, rail: reefBody, timber: false };
    // 1920s and wartime sites used timber scaffolds and wooden hoarding.
    case 'deco': case 'wartime': return { pole: poleWood, deck: plank, foot: darkWood, rail: plank, timber: true };
    default: return { pole: steel, deck: concrete, foot: barrier, rail: barrier, timber: false };
  }
}
// Compact, single-operator machines, fitted to the pickup and pedestrian scale.
const WORK_VEHICLE_SCALE = CAR_SCALE * .8;

function part(group: THREE.Group, material: THREE.Material, x: number, y: number, z: number,
  w: number, h: number, d: number, geometry: THREE.BufferGeometry = cube): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.scale.set(w, h, d);
  mesh.position.set(x, y, z);
  group.add(mesh);
  return mesh;
}

function roller(style: EraSiteStyle = 'modern'): THREE.Group {
  if (PRE_MOTOR_SITES.includes(style)) return stoneRoller();
  const group = new THREE.Group();
  group.scale.setScalar(WORK_VEHICLE_SCALE);
  for (const x of [-0.17, 0.17]) part(group, steel, x, 0.09, 0, 0.09, 0.09, 0.31, drum);
  part(group, yellow, 0, 0.19, 0, 0.43, 0.10, 0.26);
  part(group, glass, -0.09, 0.30, 0, 0.15, 0.16, 0.21);
  part(group, yellow, -0.09, 0.39, 0, 0.21, 0.03, 0.27);
  return group;
}

/** One of the imported rollers, always the same at a place; the plain one works until it has loaded. */
function modernRoller(x: number, z: number): THREE.Group {
  const id = ROLLERS[THREE.MathUtils.euclideanModulo(x * 7 + z * 13, ROLLERS.length)];
  const group = new THREE.Group();
  const show = () => {
    const { geometry, material } = streetModel(id)!;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = id;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.scale.setScalar(ROLLER_METRES * UNITS_PER_METRE);
    group.clear();
    group.add(mesh);
  };
  if (streetModel(id)) show();
  else {
    group.add(roller());
    loadStreetModel(id).then(show, error => console.warn(`Road roller ${id} unavailable; keeping the plain one.`, error));
  }
  return group;
}

/** Rail-mounted work car with a stack of sleepers and a front lifting gantry. */
function trackLayer(style: EraSiteStyle = 'modern'): THREE.Group {
  if (PRE_MOTOR_SITES.includes(style)) return timberTrackWagon();
  const group = new THREE.Group();
  group.scale.setScalar(WORK_VEHICLE_SCALE);
  for (const x of [-0.24, 0.24]) for (const z of [-0.12, 0.12]) {
    part(group, steel, x, 0.07, z, 0.07, 0.07, 0.05, drum);
  }
  part(group, yellow, 0, 0.15, 0, 0.75, 0.10, 0.32);
  part(group, glass, -0.24, 0.26, 0, 0.17, 0.18, 0.25);
  part(group, yellow, -0.24, 0.36, 0, 0.21, 0.035, 0.29);
  for (let i = 0; i < 3; i++) part(group, timber, 0.02, 0.22 + i * 0.045, 0, 0.18, 0.035, 0.34);
  for (const z of [-0.13, 0.13]) part(group, yellow, 0.25, 0.32, z, 0.04, 0.29, 0.04);
  part(group, yellow, 0.35, 0.47, 0, 0.28, 0.04, 0.30);
  part(group, steel, 0.45, 0.35, 0, 0.018, 0.23, 0.018);
  part(group, timber, 0.45, 0.23, 0, 0.07, 0.045, 0.36);
  return group;
}


const PRE_MOTOR_SITES: readonly EraSiteStyle[] = ['timber', 'edo', 'bamboo', 'frontier'];

/** Pre-motor road work: a stone roller drum in a wooden frame, drawn by animals or pulled by hand. */
function stoneRoller(): THREE.Group {
  const group = new THREE.Group();
  group.scale.setScalar(WORK_VEHICLE_SCALE);
  part(group, stone, 0, 0.12, 0, 0.12, 0.12, 0.42, drum);
  for (const z of [-0.24, 0.24]) part(group, poleWood, 0, 0.14, z, 0.36, 0.05, 0.04);
  part(group, poleWood, -0.2, 0.14, 0, 0.04, 0.05, 0.52);
  part(group, poleWood, 0.34, 0.1, 0, 0.34, 0.03, 0.04);
  return group;
}

/** Pre-motor rail work: a wooden flat wagon stacked with sleepers. */
function timberTrackWagon(): THREE.Group {
  const group = new THREE.Group();
  group.scale.setScalar(WORK_VEHICLE_SCALE);
  for (const x of [-0.22, 0.22]) for (const z of [-0.13, 0.13]) part(group, darkWood, x, 0.06, z, 0.06, 0.06, 0.04, drum);
  part(group, poleWood, 0, 0.14, 0, 0.72, 0.06, 0.34);
  for (let i = 0; i < 3; i++) part(group, plank, 0, 0.2 + i * 0.045, 0, 0.5, 0.04, 0.3);
  return group;
}

/** Timber treadwheel crane beside ancient and medieval scaffolds: mast, jib and a large wheel. */
function treadwheelCrane(prop: THREE.Group, w: number, d: number, rise: number): void {
  const x = w / 2 + 0.12, z = d / 2 - 0.05;
  const h = Math.max(0.5, rise * 0.9);
  part(prop, darkWood, x, h / 2, z, 0.035, h, 0.035);
  const jib = part(prop, poleWood, x - 0.16, h - 0.05, z, 0.36, 0.025, 0.025);
  jib.rotation.z = 0.35;
  part(prop, ropeMat, x - 0.32, h - 0.2, z, 0.008, 0.22, 0.008);
  const wheel = part(prop, poleWood, x + 0.02, 0.2, z + 0.07, 0.19, 0.19, 0.05, drum);
  wheel.rotation.y = Math.PI / 2;
}

function scaffold(site: Site, style: EraSiteStyle = 'modern'): void {
  const pal = paletteFor(style);
  const { prop, frame, rect, height, standing, floors } = site;
  const w = rect.w * 0.92, d = rect.d * 0.92;
  const rise = Math.max(0.18, height - standing);
  frame.position.y = standing;
  prop.add(frame);
  const levels = Math.max(1, Math.min(12, Math.ceil(rise / 0.38)));
  for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) {
    part(frame, pal.pole, x, rise / 2, z, 0.025, rise, 0.025);
    if (standing) part(prop, pal.pole, x, standing / 2, z, 0.025, standing, 0.025);
    part(prop, pal.rail, x, 0.075, z, 0.045, 0.15, 0.045);
  }
  for (const z of [-d / 2, d / 2]) {
    for (const x of [-w * 0.34, w * 0.34]) part(prop, pal.rail, x, 0.09, z, w * 0.32, 0.075, 0.022);
  }
  for (let n = 1; n <= levels; n++) {
    const y = rise * n / levels;
    for (const z of [-d / 2, d / 2]) {
      part(frame, pal.timber ? pal.deck : timber, 0, y, z, w, 0.027, 0.076);
      const step = rise / levels;
      const brace = part(frame, pal.pole, 0, y - step / 2, z, Math.hypot(w, step), 0.018, 0.018);
      brace.rotation.z = Math.atan2(step, w) * (n % 2 ? 1 : -1);
    }
    for (const x of [-w / 2, w / 2]) part(frame, pal.pole, x, y, 0, 0.025, 0.025, d);
    floors.push(part(frame, pal.deck, 0, y - 0.035, 0, w * 0.84, 0.034, d * 0.84));
  }
  if (style === 'timber' || style === 'edo') treadwheelCrane(prop, w, d, rise);
}

type Layer = 'surface' | 'rail' | 'bridge';

const SIZE = DEFAULT_GRID_SIZE;
const SPAN = REGION_RADIUS * 2 + 1;
const LAYER_VALUES = 2 * SIZE * SIZE * 4;

/**
 * The work going on in every town of the region: one texture layer per town, by
 * its tile. Towns draw with the same materials (street props, imported models),
 * so a material is patched once and finds the mask of whichever town it is
 * drawing from the position. Tiles repeat every SPAN, which no region exceeds.
 */
const works = {
  origin: { value: new THREE.Vector3() },
  mask: { value: null as THREE.DataArrayTexture | null },
  owners: new Map<number, ConstructionSites>(),
  patches: new Map<THREE.Material, { users: Set<ConstructionSites>; restore: () => void }>(),
};

function writeLayer(layer: number, pixels: Float32Array | null): void {
  const mask = works.mask.value ??= new THREE.DataArrayTexture(
    new Float32Array(LAYER_VALUES * SPAN * SPAN), SIZE, SIZE * 2, SPAN * SPAN);
  mask.format = THREE.RGBAFormat;
  mask.type = THREE.FloatType;
  const data = mask.image.data as Float32Array;
  if (pixels) data.set(pixels, layer * LAYER_VALUES);
  else data.fill(0, layer * LAYER_VALUES, (layer + 1) * LAYER_VALUES);
  mask.addLayerUpdate(layer);
  mask.needsUpdate = true;
}

function patch(mat: THREE.Material, layer: Layer): Set<ConstructionSites> {
  const users = new Set<ConstructionSites>();
  const compile = mat.onBeforeCompile;
  const cacheKey = mat.customProgramCacheKey;
  const key = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => key + '-construction-' + layer;
  mat.onBeforeCompile = (shader: THREE.WebGLProgramParametersWithUniforms, renderer: THREE.WebGLRenderer) => {
    compile.call(mat, shader, renderer);
    shader.uniforms.workOrigin = works.origin;
    shader.uniforms.workMask = works.mask;
    shader.vertexShader = 'uniform vec3 workOrigin; varying vec3 workPosition;\n' + shader.vertexShader.replace('#include <project_vertex>', `
      #include <project_vertex>
      vec4 workVertex = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        workVertex = instanceMatrix * workVertex;
      #endif
      workPosition = (modelMatrix * workVertex).xyz - workOrigin;
    `);
    shader.fragmentShader = 'uniform sampler2DArray workMask; varying vec3 workPosition;\n' +
      shader.fragmentShader.replace('#include <clipping_planes_fragment>', `
        #include <clipping_planes_fragment>
        vec2 workTile = floor(workPosition.xz / ${SIZE}.);
        vec2 workAt = workPosition.xz - workTile * ${SIZE}.;
        ivec2 workSlot = ivec2(mod(workTile, ${SPAN}.));
        ivec3 workCell = ivec3(min(ivec2(workAt), ivec2(${SIZE - 1})), workSlot.y * ${SPAN} + workSlot.x);
        vec4 work = texelFetch(workMask, workCell, 0);
        ${layer === 'surface' ? '' : `
        vec4 rail = texelFetch(workMask, workCell + ivec3(0, ${SIZE}, 0), 0);
        if (rail.a == 1. && dot(rail.xy, workAt) > rail.z) discard;`}
        ${layer === 'rail' ? '' : 'if (work.a == 1. && dot(work.xy, workAt) > work.z) discard;'}
        if (work.a == 2. && workPosition.y > work.z) discard;
      `);
  };
  mat.needsUpdate = true;
  const restore = () => {
    mat.onBeforeCompile = compile;
    mat.customProgramCacheKey = cacheKey;
    mat.removeEventListener('dispose', restore);
    mat.needsUpdate = true;
    works.patches.delete(mat);
  };
  mat.addEventListener('dispose', restore);
  works.patches.set(mat, { users, restore });
  return users;
}

/** A tile mask clips the existing batched meshes without rebuilding the city as work advances. */
export class ConstructionSites {
  readonly group = new THREE.Group();
  /** Show only work on roads, railways and transport buildings. */
  transportOnly = false;
  private sites = new Map<string, Site>();
  private rev = 0;
  /** The town's construction-site style, from its culture. */
  private siteStyle: EraSiteStyle = 'modern';
  private siteCulture: string | null = null;


  /** Dress this town's sites for its culture: wooden scaffolds and cranes before motor eras. */
  setCulture(cultureId: string | null | undefined): void {
    const id = cultureId ?? null;
    if (id === this.siteCulture) return;
    this.siteCulture = id;
    const style = eraConstructionLook(resolveTownCultureSafe(id)).site;
    if (style === this.siteStyle) return;
    this.siteStyle = style;
    // Rebuild the props in the new style on the next sync.
    for (const site of this.sites.values()) this.group.remove(site.prop);
    this.sites.clear();
    this.rev++;
  }

  /** Increments whenever active construction sites change, for obstacle-map invalidation. */
  get revision(): number {
    return this.rev;
  }

  /** Solid perimeter obstacles for active building construction sites (scaffolding & barriers). */
  getObstacles(): Obstacle[] {
    const out: Obstacle[] = [];
    for (const site of this.sites.values()) {
      if (isRoad(site.building.type) || isRailTrack(site.building.type)) continue;
      const { rect, height, base } = site;
      const w = rect.w * 0.92, d = rect.d * 0.92;
      const cx = rect.x + rect.w / 2, cz = rect.z + rect.d / 2;
      out.push({
        x0: cx - w / 2, z0: cz - d / 2, x1: cx + w / 2, z1: cz + d / 2,
        base: base / CELL_SIZE, top: Math.max(0.22, height),
      });
    }
    return out;
  }
  private pixels?: Float32Array;
  /** Where this town's work is in the shared mask; -1 while it has none. */
  private slot = -1;
  private depth = {
    surface: new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }),
    rail: new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }),
    bridge: new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }),
  };
  private casters = new Set<THREE.Mesh>();

  /** Synchronize the active sites and pick one scaffold per rendered footprint. */
  start(buildings: readonly PlacedBuilding[],
    bounds: (b: PlacedBuilding) => SiteBounds): void {
    const lots = new Map<string, { building: PlacedBuilding; bounds: SiteBounds }>();
    for (const building of buildings) {
      if (!building.construction) continue;
      const segment = isRailTrack(building.type) || isRoad(building.type);
      const size = segment ? { rect: buildingFootprint(building), height: 0, base: 0 } : bounds(building);
      const { x, z, w, d } = size.rect;
      const key = segment ? building.id : `${x},${z},${w},${d}`;
      const current = lots.get(key)?.building.construction;
      // Multi-tile complexes share a scaffold until the last part of the job is done.
      const end = building.construction.crewDeadline ?? building.construction.end;
      if (current && (current.crewDeadline ?? current.end) >= end) continue;
      lots.set(key, { building, bounds: size });
    }
    let changed = false;
    for (const [key, site] of this.sites) {
      if (lots.has(key)) continue;
      this.group.remove(site.prop);
      this.sites.delete(key);
      changed = true;
    }
    for (const [key, lot] of lots) {
      const { building, bounds: { rect, height, base } } = lot;
      const standing = Math.min(height, lot.bounds.standing ?? 0);
      const { start, end, dx = 0, dz = 0 } = building.construction!;
      const old = this.sites.get(key);
      if (old && old.height === height && old.base === base && old.standing === standing) {
        Object.assign(old, { building, start, end, dx, dz });
        continue;
      }
      if (old) this.group.remove(old.prop);
      const rail = isRailTrack(building.type);
      const segment = rail || isRoad(building.type);
      const site: Site = { building, rect, height, base, standing, dx, dz, start, end,
        prop: rail ? trackLayer(this.siteStyle) : !segment ? new THREE.Group() : this.siteStyle === 'modern' ? modernRoller(rect.x, rect.z) : roller(this.siteStyle), frame: new THREE.Group(), floors: [] };
      if (!segment) scaffold(site, this.siteStyle);
      this.group.add(site.prop);
      this.sites.set(key, site);
      changed = true;
    }
    if (changed) this.rev++;
    if (this.sites.size) this.pixels ??= new Float32Array(LAYER_VALUES);
    this.place();
  }

  /** Call when the town has been moved: its work goes to the mask of the tile it now stands on. */
  place(): void {
    if (!this.pixels) return;
    const at = this.group.getWorldPosition(new THREE.Vector3()).divideScalar(CELL_SIZE);
    const tx = Math.round(at.x / SIZE), tz = Math.round(at.z / SIZE);
    works.origin.value.set(at.x - tx * SIZE, at.y, at.z - tz * SIZE);
    const slot = THREE.MathUtils.euclideanModulo(tz, SPAN) * SPAN + THREE.MathUtils.euclideanModulo(tx, SPAN);
    if (slot === this.slot) return;
    this.leaveSlot();
    this.slot = slot;
    works.owners.set(slot, this);
    writeLayer(slot, this.pixels);
  }

  /** Empty this town's layer, unless a town that moved here has already taken it. */
  private leaveSlot(): void {
    if (works.owners.get(this.slot) === this) {
      works.owners.delete(this.slot);
      writeLayer(this.slot, null);
    }
    this.slot = -1;
  }

  bind(root: THREE.Object3D, layer: Layer = 'surface'): void {
    this.place();
    if (!this.pixels) return;
    root.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      const materials: THREE.Material[] = ([] as THREE.Material[]).concat(object.material);
      if (object.castShadow && !object.customDepthMaterial) {
        object.customDepthMaterial = this.depth[layer];
        this.casters.add(object);
      }
      if (object.customDepthMaterial) materials.push(object.customDepthMaterial);
      for (const mat of materials) {
        if (mat instanceof THREE.ShaderMaterial) continue;
        (works.patches.get(mat)?.users ?? patch(mat, layer)).add(this);
      }
    });
  }

  reconcile(buildings: readonly PlacedBuilding[]): void {
    if (!this.sites.size) return;
    const live = new Map(buildings.map(b => [b.id, b]));
    for (const [key, site] of this.sites) {
      const old = site.building, b = live.get(old.id);
      if (!b || b.position.x !== old.position.x || b.position.z !== old.position.z || b.orientation !== old.orientation) {
        this.group.remove(site.prop);
        this.sites.delete(key);
      } else if (b.construction) {
        site.building = b;
        site.start = b.construction.start;
        site.end = b.construction.end;
      }
    }
  }

  update(now: number, confirmed: number): void {
    const { pixels } = this;
    if (!pixels) return;
    pixels.fill(0);
    for (const [id, site] of this.sites) {
      const { dx, dz, rect, prop, frame, height, standing, base } = site;
      const pending = !!site.building.construction?.crewPending;
      const p = pending ? 0 : THREE.MathUtils.clamp((now - site.start) / (site.end - site.start), 0, 0.999);
      if (!pending && confirmed >= site.end) {
        this.group.remove(prop);
        this.sites.delete(id);
        continue;
      }
      const segment = dx !== 0 || dz !== 0;
      const x = rect.x + rect.w * (0.5 + dx * (p - 0.5));
      const z = rect.z + rect.d * (0.5 + dz * (p - 0.5));
      const facade = THREE.MathUtils.smoothstep(p, 0.26, 0.93);
      const cutoff = segment ? x * dx + z * dz
        : THREE.MathUtils.lerp(base + (standing || -0.02), base + height + 0.05, facade);
      // Rollers and track layers come with the crew: none waits on a segment the crew has not reached.
      prop.visible = (!segment || confirmed >= site.start && !pending)
        && (!this.transportOnly || isTransportType(site.building.type));
      prop.position.set(x, segment ? groundAt(x, z) + 0.04 : base, z);
      if (segment) {
        const yaw = Math.atan2(-dz, dx);
        prop.rotation.set(0, yaw, groundPitch(x, z, yaw, 0.15));
      } else {
        frame.scale.y = THREE.MathUtils.lerp(0.18, 1, THREE.MathUtils.smoothstep(p, 0.02, 0.55))
          * (1 - THREE.MathUtils.smoothstep(p, 0.9, 1));
        site.floors.forEach((floor, i) => {
          const start = 0.08 + 0.60 * (i + 1) / site.floors.length;
          floor.visible = p >= start && cutoff - base - standing < floor.position.y * frame.scale.y;
          floor.scale.x = rect.w * 0.92 * 0.84 * THREE.MathUtils.clamp((p - start) * 14, 0, 1);
        });
        prop.scale.y = 1 - THREE.MathUtils.smoothstep(p, 0.96, 1);
      }
      // The upper half holds track progress independently of the street at a level crossing.
      const rowOffset = isRailTrack(site.building.type) ? SIZE : 0;
      for (let j = rect.z; j < rect.z + rect.d; j++) for (let i = rect.x; i < rect.x + rect.w; i++) {
        pixels.set([dx, dz, cutoff, segment ? 1 : 2], 4 * ((j + rowOffset) * SIZE + i));
      }
    }
    if (this.sites.size) writeLayer(this.slot, pixels);
    else this.releaseMask();
  }

  private releaseMask(): void {
    // Once no town builds with a material, draw it with its own program again.
    for (const [material, { users, restore }] of works.patches) {
      if (!users.delete(this) || users.size) continue;
      restore();
      material.dispose();
    }
    for (const mesh of this.casters) mesh.customDepthMaterial = undefined;
    this.casters.clear();
    this.leaveSlot();
    this.pixels = undefined;
    if (works.owners.size) return;
    works.mask.value?.dispose();
    works.mask.value = null;
  }

  clear(): void {
    if (this.sites.size) this.rev++;
    this.group.clear();
    this.sites.clear();
    this.releaseMask();
  }
}
