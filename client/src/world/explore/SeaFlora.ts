import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { FLORA, loadFlora, METRE, type FloraModel, type FloraPlant } from '../Flora.js';
import { seabedAt, WATER_Y, type UnderwaterWorldSample } from './UnderwaterEnvironment.js';

/** Minimum water depth (world units) for any seabed flora to grow. */
export const SEA_FLORA_MIN_DEPTH = 0.18;
/** Minimum water depth (world units) for tall Giant Kelp stalks. */
export const KELP_MIN_DEPTH = 0.65;
/** Vertical clearance kept between the tallest kelp tips and the water surface. */
export const KELP_SURFACE_MARGIN = 0.16;
/** Vertical clearance kept between bottom seaweeds/corals and the water surface. */
export const BOTTOM_SURFACE_MARGIN = 0.08;
/** Patch radius (in cells) around the swimmer populated with sea flora, matching UnderwaterSeabed. */
export const SEA_FLORA_RADIUS = 6.5;
/** Snap step (in cells) matching UnderwaterSeabed so flora updates cleanly as you swim. */
const SEA_FLORA_SNAP = 0.5;
/** Tuck holdfasts slightly into the sloped sandy seabed so bases never float. */
const SEABED_TUCK = 0.012;

export interface SeaFloraWorldSample extends UnderwaterWorldSample {
  obstacles?: {
    hits(x: number, z: number, radius: number, y?: number, head?: number): boolean;
  } | null;
}

export interface SeaFloraPlacement {
  plantId: string;
  role: 'marine' | 'reef';
  x: number;
  y: number;
  z: number;
  yaw: number;
  tiltX: number;
  tiltZ: number;
  /** World-space uniform scale applied to the plant's metre-unit GLB geometry. */
  scale: number;
  /** Resulting height in world units (strictly below waterDepth - margin). */
  worldHeight: number;
  /** Subtle per-instance brightness/tint variation (0..1). */
  vary: number;
}

interface SpeciesProfile {
  id: string;
  role: 'marine' | 'reef';
  /** Base visual scale relative to real-world METRE so underwater flora reads clearly. */
  scaleMin: number;
  scaleMax: number;
  /** Water depth range [min, max] where this species thrives. */
  depthMin: number;
  depthMax: number;
  /** Surface clearance kept below WATER_Y. */
  surfaceMargin: number;
  /** Maximum seabed slope/random tilt (radians). */
  maxTilt: number;
  /** Relative horizontal sway amplitude in plant-local metres (0 for rigid corals). */
  swayAmp: number;
  /** Reference height in plant-local metres for cantilever bending. */
  swayHeightRef: number;
}

const SPECIES_PROFILES: readonly SpeciesProfile[] = [
  {
    id: 'giant-kelp', role: 'marine',
    scaleMin: 2.8, scaleMax: 4.4,
    depthMin: KELP_MIN_DEPTH, depthMax: 10,
    surfaceMargin: KELP_SURFACE_MARGIN, maxTilt: 0.06,
    swayAmp: 0.42, swayHeightRef: 5.5,
  },
  {
    id: 'eelgrass', role: 'marine',
    scaleMin: 2.7, scaleMax: 4.2,
    depthMin: SEA_FLORA_MIN_DEPTH, depthMax: 2.4,
    surfaceMargin: BOTTOM_SURFACE_MARGIN, maxTilt: 0.08,
    swayAmp: 0.14, swayHeightRef: 0.8,
  },
  {
    id: 'sea-lettuce', role: 'marine',
    scaleMin: 3.0, scaleMax: 4.8,
    depthMin: SEA_FLORA_MIN_DEPTH, depthMax: 2.6,
    surfaceMargin: BOTTOM_SURFACE_MARGIN, maxTilt: 0.12,
    swayAmp: 0.06, swayHeightRef: 0.35,
  },
  {
    id: 'bladderwrack', role: 'marine',
    scaleMin: 2.2, scaleMax: 3.5,
    depthMin: SEA_FLORA_MIN_DEPTH, depthMax: 2.6,
    surfaceMargin: BOTTOM_SURFACE_MARGIN, maxTilt: 0.11,
    swayAmp: 0.08, swayHeightRef: 0.45,
  },
  {
    id: 'staghorn-coral', role: 'reef',
    scaleMin: 2.4, scaleMax: 3.6,
    depthMin: 0.55, depthMax: 10,
    surfaceMargin: BOTTOM_SURFACE_MARGIN, maxTilt: 0.09,
    swayAmp: 0, swayHeightRef: 1,
  },
  {
    id: 'brain-coral', role: 'reef',
    scaleMin: 2.4, scaleMax: 3.6,
    depthMin: 0.32, depthMax: 10,
    surfaceMargin: BOTTOM_SURFACE_MARGIN, maxTilt: 0.1,
    swayAmp: 0, swayHeightRef: 1,
  },
  {
    id: 'red-sea-fan', role: 'reef',
    scaleMin: 2.4, scaleMax: 3.6,
    depthMin: 0.65, depthMax: 10,
    surfaceMargin: BOTTOM_SURFACE_MARGIN, maxTilt: 0.07,
    swayAmp: 0, swayHeightRef: 1,
  },
  {
    id: 'blue-tube-sponge', role: 'reef',
    scaleMin: 2.5, scaleMax: 3.8,
    depthMin: 0.38, depthMax: 10,
    surfaceMargin: BOTTOM_SURFACE_MARGIN, maxTilt: 0.09,
    swayAmp: 0, swayHeightRef: 1,
  },
];

const PROFILE_BY_ID = new Map(SPECIES_PROFILES.map(p => [p.id, p]));
const PLANT_BY_ID = new Map(FLORA.map(p => [p.id, p]));

/** Deterministic 2D hash returning [0, 1). */
function hash2(ix: number, iz: number, salt: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(salt, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth 2D value noise in [0, 1] for natural organic flora meadows and reef patches. */
function clusterNoise(x: number, z: number, freq: number, salt: number): number {
  const px = x * freq;
  const pz = z * freq;
  const ix = Math.floor(px);
  const iz = Math.floor(pz);
  const fx = px - ix;
  const fz = pz - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, salt);
  const b = hash2(ix + 1, iz, salt);
  const c = hash2(ix, iz + 1, salt);
  const d = hash2(ix + 1, iz + 1, salt);
  return (a + (b - a) * ux) + ((c + (d - c) * ux) - (a + (b - a) * ux)) * uz;
}

function pickSpeciesId(wx: number, wz: number, depth: number, rPick: number): string | null {
  // Overlapping biome fields create distinct kelp groves, seagrass meadows, and coral reefs.
  const kelpPatch = clusterNoise(wx, wz, 0.24, 11);
  const reefPatch = clusterNoise(wx, wz, 0.28, 29);
  const meadowPatch = clusterNoise(wx, wz, 0.32, 47);

  // Shallow coastal zone: lush eelgrass, sea lettuce, bladderwrack, and occasional low brain coral/sponge.
  if (depth < 0.72) {
    if (reefPatch > 0.68 && depth >= 0.35 && rPick < 0.28) {
      return rPick < 0.16 ? 'brain-coral' : 'blue-tube-sponge';
    }
    if (meadowPatch > 0.34) {
      if (rPick < 0.44) return 'eelgrass';
      if (rPick < 0.73) return 'sea-lettuce';
      return 'bladderwrack';
    }
    return rPick < 0.5 ? 'sea-lettuce' : 'bladderwrack';
  }

  // Mid seabed: emerging kelp stalks, vibrant coral reef outcrops, and bottom seaweeds.
  if (depth < 1.35) {
    if (kelpPatch > 0.40 && rPick < 0.38) return 'giant-kelp';
    if (reefPatch > 0.54 && rPick < 0.68) {
      const t = (rPick - 0.34) / 0.34;
      if (t < 0.30) return 'staghorn-coral';
      if (t < 0.56) return 'brain-coral';
      if (t < 0.80) return 'red-sea-fan';
      return 'blue-tube-sponge';
    }
    if (rPick < 0.55) return 'eelgrass';
    if (rPick < 0.78) return 'bladderwrack';
    return 'sea-lettuce';
  }

  // Deep seabed: towering kelp forests, rich coral reefs, and bottom-clinging seaweeds.
  if (kelpPatch > 0.34 && rPick < 0.42) return 'giant-kelp';
  if (reefPatch > 0.48 && rPick < 0.78) {
    const t = Math.abs(rPick - 0.44) / 0.34;
    if (t < 0.30) return 'staghorn-coral';
    if (t < 0.56) return 'red-sea-fan';
    if (t < 0.80) return 'brain-coral';
    return 'blue-tube-sponge';
  }
  if (rPick < 0.62) return 'bladderwrack';
  if (rPick < 0.84) return 'sea-lettuce';
  return 'eelgrass';
}

/**
 * Deterministically plans seabed marine flora and reef coral placements within radius cells
 * of (centerX, centerZ). Guaranteed to place only on water cells, flush with seabedAt,
 * clear of solid obstacles (piers/harbors/bridge piers), and strictly below WATER_Y.
 */
export function planSeaFlora(
  world: SeaFloraWorldSample,
  centerX: number,
  centerZ: number,
  radius = SEA_FLORA_RADIUS,
): SeaFloraPlacement[] {
  const placements: SeaFloraPlacement[] = [];
  const minX = Math.floor(centerX - radius);
  const maxX = Math.ceil(centerX + radius);
  const minZ = Math.floor(centerZ - radius);
  const maxZ = Math.ceil(centerZ + radius);
  const r2 = radius * radius;

  for (let ix = minX; ix <= maxX; ix++) {
    for (let iz = minZ; iz <= maxZ; iz++) {
      // Leave open sandy channels between lush patches so the caustic seabed remains visible.
      const density = clusterNoise(ix + 0.5, iz + 0.5, 0.22, 73);
      if (density < 0.16) continue;

      const slots = density > 0.58 ? 5 : density > 0.36 ? 3 : 2;
      for (let slot = 0; slot < slots; slot++) {
        const salt = 101 + slot * 37;
        const wx = ix + 0.1 + hash2(ix, iz, salt) * 0.8;
        const wz = iz + 0.1 + hash2(ix, iz, salt + 1) * 0.8;
        const dx = wx - centerX;
        const dz = wz - centerZ;
        if (dx * dx + dz * dz > r2) continue;

        // Require water at the holdfast and slightly around it so flora stays off dry banks.
        if (!world.isWater(wx, wz)) continue;
        if (
          !world.isWater(wx + 0.14, wz) || !world.isWater(wx - 0.14, wz)
          || !world.isWater(wx, wz + 0.14) || !world.isWater(wx, wz - 0.14)
        ) continue;

        const seabedY = seabedAt(world, wx, wz);
        const waterDepth = WATER_Y - seabedY;
        if (waterDepth < SEA_FLORA_MIN_DEPTH) continue;

        // Skip bridge piers, harbor walls, and submerged dock pilings.
        if (world.obstacles?.hits(wx, wz, 0.1, seabedY, WATER_Y)) continue;

        const rPick = hash2(ix, iz, salt + 2);
        const plantId = pickSpeciesId(wx, wz, waterDepth, rPick);
        if (!plantId) continue;

        const profile = PROFILE_BY_ID.get(plantId);
        const plant = PLANT_BY_ID.get(plantId);
        if (!profile || !plant || plant.height <= 0) continue;
        if (waterDepth < profile.depthMin || waterDepth > profile.depthMax) continue;

        const rSize = hash2(ix, iz, salt + 3);
        const desiredScale = METRE * (profile.scaleMin + rSize * (profile.scaleMax - profile.scaleMin)) * CELL_SIZE;
        const maxAllowedHeight = waterDepth - profile.surfaceMargin;
        if (maxAllowedHeight <= 0.03) continue;

        const maxScale = maxAllowedHeight / plant.height;
        const scale = Math.min(desiredScale, maxScale);
        // Don't squash a tall species (like Giant Kelp) into an unnaturally tiny stub.
        if (scale < desiredScale * 0.35) continue;

        const worldHeight = scale * plant.height;
        const yaw = hash2(ix, iz, salt + 4) * Math.PI * 2;
        const tiltX = (hash2(ix, iz, salt + 5) * 2 - 1) * profile.maxTilt;
        const tiltZ = (hash2(ix, iz, salt + 6) * 2 - 1) * profile.maxTilt;
        const vary = hash2(ix, iz, salt + 7);

        placements.push({
          plantId,
          role: profile.role,
          x: wx,
          y: seabedY - SEABED_TUCK,
          z: wz,
          yaw,
          tiltX,
          tiltZ,
          scale,
          worldHeight,
          vary,
        });
      }
    }
  }

  return placements;
}

/**
 * Clones a shared Flora material for underwater rendering, ensuring fog response and
 * attaching a lightweight GPU vertex sway for flexible marine flora (anchored at y = 0).
 */
function createSeaMaterial(
  base: THREE.Material,
  profile: SpeciesProfile,
  timeUniform: { value: number },
): THREE.Material {
  const mat = base.clone();
  if ('fog' in mat) (mat as THREE.MeshStandardMaterial).fog = true;
  if (profile.role === 'marine') {
    mat.side = THREE.DoubleSide;
  }
  if (profile.swayAmp > 0) {
    const amp = profile.swayAmp.toFixed(4);
    const hRef = profile.swayHeightRef.toFixed(3);
    const swaySnippet = [
      '#include <begin_vertex>',
      '{',
      '  float seaH = max(0.0, transformed.y);',
      '  float seaBend = clamp(seaH / ' + hRef + ', 0.0, 1.25);',
      '  seaBend *= seaBend;',
      '  #ifdef USE_INSTANCING',
      '    float seaPhase = instanceMatrix[3].x * 1.45 + instanceMatrix[3].z * 1.15;',
      '  #else',
      '    float seaPhase = 0.0;',
      '  #endif',
      '  float swell = sin(uSeaTime * 1.15 + seaPhase + seaH * 0.55);',
      '  float flutter = cos(uSeaTime * 1.85 + seaPhase * 1.37 + seaH * 1.4);',
      '  transformed.x += (swell * 0.72 + flutter * 0.28) * ' + amp + ' * seaBend;',
      '  transformed.z += (cos(uSeaTime * 0.95 + seaPhase * 0.85 + seaH * 0.45) * 0.65 - flutter * 0.22) * ' + amp + ' * seaBend;',
      '}',
    ].join('\n');
    mat.onBeforeCompile = shader => {
      shader.uniforms.uSeaTime = timeUniform;
      shader.vertexShader = 'uniform float uSeaTime;\n' + shader.vertexShader.replace('#include <begin_vertex>', swaySnippet);
    };
    mat.customProgramCacheKey = () => 'sea-flora-sway-' + profile.id;
  }
  mat.needsUpdate = true;
  return mat;
}

interface SpeciesVisual {
  plant: FloraPlant;
  profile: SpeciesProfile;
  meshes: THREE.InstancedMesh[];
  materials: THREE.Material[];
  capacity: number;
}

/**
 * Populates the underwater seabed around the swimmer with ProcThreeTree marine flora
 * (Giant Kelp, Eelgrass, Sea Lettuce, Bladderwrack) and reef corals, with gentle
 * current sway on flexible plants and zero collision snagging.
 */
export class SeaFlora {
  readonly group = new THREE.Group();
  private readonly timeUniform = { value: 0 };
  private readonly visuals = new Map<string, SpeciesVisual>();
  private loadingStarted = false;
  private disposed = false;
  private dirty = true;
  private lastSnapX = NaN;
  private lastSnapZ = NaN;
  private readonly dummy = new THREE.Object3D();
  private readonly color = new THREE.Color();

  constructor() {
    this.group.name = 'underwater-sea-flora';
    this.group.visible = false;
  }

  /** Lazily loads the exported marine & reef GLB models once in browser environments. */
  preload(): void {
    if (this.loadingStarted || this.disposed) return;
    if (typeof window === 'undefined') return;
    this.loadingStarted = true;

    for (const profile of SPECIES_PROFILES) {
      const plant = PLANT_BY_ID.get(profile.id);
      if (!plant) continue;
      loadFlora(plant).then(
        model => this.registerModel(model, profile),
        () => { /* Offline or missing asset: skip silently without disrupting diving. */ },
      );
    }
  }

  private registerModel(model: FloraModel, profile: SpeciesProfile): void {
    if (this.disposed) return;
    const materials: THREE.Material[] = [];
    const meshes: THREE.InstancedMesh[] = [];
    const initialCap = 32;
    for (const part of model.parts) {
      const mat = createSeaMaterial(part.material, profile, this.timeUniform);
      materials.push(mat);
      const mesh = new THREE.InstancedMesh(part.geometry, mat, initialCap);
      mesh.name = 'sea-flora-' + model.plant.id + '-' + (part.foliage ? 'foliage' : 'body');
      mesh.count = 0;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      meshes.push(mesh);
    }
    this.visuals.set(profile.id, {
      plant: model.plant,
      profile,
      meshes,
      materials,
      capacity: initialCap,
    });
    this.dirty = true;
  }

  private ensureCapacity(visual: SpeciesVisual, needed: number): void {
    if (needed <= visual.capacity) return;
    const nextCap = Math.max(needed, visual.capacity * 2);
    const nextMeshes: THREE.InstancedMesh[] = [];
    for (let i = 0; i < visual.meshes.length; i++) {
      const oldMesh = visual.meshes[i];
      const nextMesh = new THREE.InstancedMesh(oldMesh.geometry, visual.materials[i], nextCap);
      nextMesh.name = oldMesh.name;
      nextMesh.count = 0;
      nextMesh.castShadow = false;
      nextMesh.receiveShadow = true;
      nextMesh.frustumCulled = false;
      this.group.remove(oldMesh);
      oldMesh.dispose();
      this.group.add(nextMesh);
      nextMeshes.push(nextMesh);
    }
    visual.meshes = nextMeshes;
    visual.capacity = nextCap;
  }

  update(dt: number, visible: boolean, world: SeaFloraWorldSample, x: number, z: number): void {
    this.group.visible = visible;
    if (!visible) return;
    this.preload();
    this.timeUniform.value += dt;

    if (this.visuals.size === 0) return;

    const snapX = Math.round(x / SEA_FLORA_SNAP) * SEA_FLORA_SNAP;
    const snapZ = Math.round(z / SEA_FLORA_SNAP) * SEA_FLORA_SNAP;
    if (!this.dirty && snapX === this.lastSnapX && snapZ === this.lastSnapZ) return;
    this.dirty = false;
    this.lastSnapX = snapX;
    this.lastSnapZ = snapZ;

    const placements = planSeaFlora(world, snapX, snapZ, SEA_FLORA_RADIUS);
    const bySpecies = new Map<string, SeaFloraPlacement[]>();
    for (const p of placements) {
      let bucket = bySpecies.get(p.plantId);
      if (!bucket) {
        bucket = [];
        bySpecies.set(p.plantId, bucket);
      }
      bucket.push(p);
    }

    for (const [id, visual] of this.visuals) {
      const list = bySpecies.get(id);
      if (!list || list.length === 0) {
        for (const mesh of visual.meshes) mesh.count = 0;
        continue;
      }
      this.ensureCapacity(visual, list.length);
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        this.dummy.position.set(p.x * CELL_SIZE, p.y, p.z * CELL_SIZE);
        this.dummy.rotation.set(p.tiltX, p.yaw, p.tiltZ);
        this.dummy.scale.setScalar(p.scale);
        this.dummy.updateMatrix();
        const shade = 0.88 + p.vary * 0.24;
        this.color.setRGB(shade, shade * (0.96 + p.vary * 0.06), shade * (0.94 + (1 - p.vary) * 0.08));
        for (const mesh of visual.meshes) {
          mesh.setMatrixAt(i, this.dummy.matrix);
          mesh.setColorAt(i, this.color);
        }
      }
      for (const mesh of visual.meshes) {
        mesh.count = list.length;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const visual of this.visuals.values()) {
      for (const mesh of visual.meshes) {
        this.group.remove(mesh);
        mesh.dispose();
      }
      for (const mat of visual.materials) {
        mat.dispose();
      }
    }
    this.visuals.clear();
  }
}
