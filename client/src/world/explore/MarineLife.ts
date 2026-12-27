import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { BoatSpray } from './BoatSpray.js';
import { seabedAt, WATER_Y, type UnderwaterWorldSample } from './UnderwaterEnvironment.js';

/** Minimum water depth (world units) for coastal & reef fish schools. */
export const FISH_MIN_DEPTH = 0.30;
/** Maximum water depth (world units) where fish schools spawn. */
export const FISH_MAX_DEPTH = 2.65;
/** Vertical clearance kept between fish and the water surface. */
export const FISH_SURFACE_MARGIN = 0.10;
/** Vertical clearance kept between fish and the seabed. */
export const FISH_SEABED_MARGIN = 0.08;

/** Minimum water depth (world units) for dolphin pods (mid-to-deep open water). */
export const DOLPHIN_MIN_DEPTH = 1.15;
/** Vertical clearance kept between cruising dolphins and the water surface. */
export const DOLPHIN_SURFACE_MARGIN = 0.12;
/** Vertical clearance kept between dolphins and the seabed. */
export const DOLPHIN_SEABED_MARGIN = 0.22;

/** Minimum water depth (world units) for dangerous sharks — deep water only so beaches & reefs stay safe. */
export const SHARK_MIN_DEPTH = 1.80;
/** Vertical clearance kept between shark bodies and the water surface (dorsal fin can skim near surface). */
export const SHARK_SURFACE_MARGIN = 0.08;
/** Vertical clearance kept between sharks and the seabed. */
export const SHARK_SEABED_MARGIN = 0.24;

/** Horizontal distance (cells) at which a deep-water shark detects and pursues a deep-water swimmer. */
export const SHARK_DETECT_RANGE = 4.2;
/** Horizontal distance (cells) beyond which a pursuing shark breaks off chase. */
export const SHARK_LEASH_RANGE = 7.0;
/** 3D distance (cells, with vertical scaled to cell units) at which a shark bites the swimmer. */
export const SHARK_BITE_RANGE = 0.38;
/** Health damage dealt per shark bite (out of FULL_HEALTH = 100). */
export const SHARK_BITE_DAMAGE = 25;
/** Minimum seconds between consecutive shark bites. */
export const SHARK_BITE_COOLDOWN = 2.6;
/** Active simulation radius (cells) around the player. */
export const MARINE_ACTIVE_RADIUS = 10.5;

const FISH_SECTOR_SIZE = 3.5;
const DOLPHIN_SECTOR_SIZE = 8.0;
const SHARK_SECTOR_SIZE = 9.0;

const FISH_SCATTER_RANGE = 0.85;
const SHARK_PATROL_SPEED = 0.42;
const SHARK_CHASE_SPEED = 0.92;
const SHARK_RETREAT_SPEED = 0.68;
const SHARK_WARN_COOLDOWN = 14;

export type MarineSpeciesRole = 'fish' | 'dolphin' | 'shark';
export type SwimUndulationAxis = 'horizontal' | 'vertical';

export interface MarineSpeciesSpec {
  id: string;
  name: string;
  role: MarineSpeciesRole;
  file: string;
  description: string;
  triangles: number;
  swimAxis: SwimUndulationAxis;
  /** Length scale in world units (GLBs are normalized to length 1.0 along +X). */
  scaleMin: number;
  scaleMax: number;
  /** Lateral/vertical tail undulation amplitude in model-local units (length = 1.0). */
  swimAmp: number;
  /** Spatial wave cycles along body length. */
  waveNum: number;
}

export const MARINE_LIFE_MODELS: readonly MarineSpeciesSpec[] = [
  {
    id: 'clownfish',
    name: 'Reef clownfish',
    role: 'fish',
    file: 'models/marine-life/clownfish.glb',
    description: 'Vibrant orange and white striped reef clownfish that schools around shallow coastal kelp and corals. Quaternius CC0 Fish Pack, 686 triangles.',
    triangles: 686,
    swimAxis: 'horizontal',
    scaleMin: 0.056,
    scaleMax: 0.076,
    swimAmp: 0.095,
    waveNum: 4.8,
  },
  {
    id: 'blue-angelfish',
    name: 'Blue angelfish',
    role: 'fish',
    file: 'models/marine-life/blue-angelfish.glb',
    description: 'Cobalt-blue reef angelfish with sweeping dorsal and anal fins schooling through mid-depth reefs. Quaternius CC0 Fish Pack, 502 triangles.',
    triangles: 502,
    swimAxis: 'horizontal',
    scaleMin: 0.064,
    scaleMax: 0.088,
    swimAmp: 0.085,
    waveNum: 4.4,
  },
  {
    id: 'golden-butterflyfish',
    name: 'Golden butterflyfish',
    role: 'fish',
    file: 'models/marine-life/golden-butterflyfish.glb',
    description: 'Bright golden-yellow and coral-amber butterflyfish darting in cohesive schools over sandy seabeds. Quaternius CC0 Fish Pack, 502 triangles.',
    triangles: 502,
    swimAxis: 'horizontal',
    scaleMin: 0.060,
    scaleMax: 0.082,
    swimAmp: 0.088,
    waveNum: 4.5,
  },
  {
    id: 'coastal-mackerel',
    name: 'Coastal mackerel',
    role: 'fish',
    file: 'models/marine-life/coastal-mackerel.glb',
    description: 'Sleek countershaded silver mackerel cruising in fast schooling formations through open coastal water. Quaternius CC0 Fish Pack, 544 triangles.',
    triangles: 544,
    swimAxis: 'horizontal',
    scaleMin: 0.074,
    scaleMax: 0.104,
    swimAmp: 0.090,
    waveNum: 5.2,
  },
  {
    id: 'dolphin',
    name: 'Bottlenose dolphin',
    role: 'dolphin',
    file: 'models/marine-life/dolphin.glb',
    description: 'Peaceful bottlenose dolphin that cruises in mid-to-deep water pods and leaps in graceful breaching arcs above the waves. Quaternius CC0 Fish Pack, 440 triangles.',
    triangles: 440,
    swimAxis: 'vertical',
    scaleMin: 0.25,
    scaleMax: 0.31,
    swimAmp: 0.072,
    waveNum: 3.6,
  },
  {
    id: 'shark',
    name: 'Great white shark',
    role: 'shark',
    file: 'models/marine-life/shark.glb',
    description: 'Apex deep-water great white shark that patrols open ocean depths and hunts swimmers who venture beyond shallow reefs. Quaternius CC0 Fish Pack, 644 triangles.',
    triangles: 644,
    swimAxis: 'horizontal',
    scaleMin: 0.38,
    scaleMax: 0.47,
    swimAmp: 0.078,
    waveNum: 4.0,
  },
];

const FISH_SPECIES = MARINE_LIFE_MODELS.filter(s => s.role === 'fish');

export interface MarineWorldSample extends UnderwaterWorldSample {
  obstacles?: {
    hits(x: number, z: number, radius: number, y?: number, head?: number): boolean;
  } | null;
  onSplash?: ((strength: number) => void) | null;
}

export interface MarinePlayerSample {
  /** Player cell X coordinate. */
  x: number;
  /** Player cell Z coordinate. */
  z: number;
  /** Player world Y coordinate. */
  y: number;
  /** True only while actively swimming/diving in water (not on shore, pier, boat, car, or aircraft). */
  swimming: boolean;
}

export interface MarineSplashEvent {
  x: number;
  z: number;
  vx: number;
  vz: number;
  strength: number;
}

export interface MarineLifeStepResult {
  /** Health damage to apply to the explorer this frame (0 unless bitten). */
  biteDamage: number;
  /** Horizontal knockback impulse in cell units away from the biting shark. */
  knockbackX: number;
  knockbackZ: number;
  /** True when a shark freshly aggros and should alert the player. */
  sharkWarning: boolean;
  /** True on the frame a shark lands a bite. */
  sharkBite: boolean;
  /** Water surface splashes produced by breaching dolphins or lunging sharks. */
  splashes: MarineSplashEvent[];
}

export interface FishAgent {
  speciesId: string;
  sectorKey: string;
  homeX: number;
  homeZ: number;
  orbitRadius: number;
  orbitAngle: number;
  orbitSpeed: number;
  offsetX: number;
  offsetZ: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  scale: number;
  swimPhase: number;
  baseDepthFrac: number;
  bobPhase: number;
  scatterTimer: number;
  vary: number;
}

export interface DolphinAgent {
  speciesId: 'dolphin';
  sectorKey: string;
  podHomeX: number;
  podHomeZ: number;
  podRadius: number;
  podAngle: number;
  podSpeed: number;
  leadOffset: number;
  sideOffset: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  scale: number;
  swimPhase: number;
  breachCooldown: number;
  breachElapsed: number;
  breachDuration: number;
  breachPeakHeight: number;
  breachStartY: number;
  wasAboveWater: boolean;
  vary: number;
}

export type SharkState = 'patrol' | 'chase' | 'lunge' | 'retreat';

export interface SharkAgent {
  speciesId: 'shark';
  sectorKey: string;
  homeX: number;
  homeZ: number;
  patrolRadius: number;
  patrolAngle: number;
  patrolDir: 1 | -1;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  scale: number;
  swimPhase: number;
  state: SharkState;
  biteCooldown: number;
  lungeTimer: number;
  warnCooldown: number;
  vary: number;
}

/** Water column depth (world units) at cell (x, z); 0 on land. */
export function waterDepthAt(world: UnderwaterWorldSample, x: number, z: number): number {
  if (!world.isWater(x, z)) return 0;
  return Math.max(0, WATER_Y - seabedAt(world, x, z));
}

/** Deterministic integer-grid hash in [0, 1). */
function hash2(ix: number, iz: number, salt: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(salt, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function clampVertical(
  world: UnderwaterWorldSample,
  x: number,
  z: number,
  y: number,
  surfaceMargin: number,
  seabedMargin: number,
): number {
  const bed = seabedAt(world, x, z);
  const minY = bed + seabedMargin;
  const maxY = WATER_Y - surfaceMargin;
  if (minY >= maxY) return 0.5 * (bed + WATER_Y);
  return THREE.MathUtils.clamp(y, minY, maxY);
}

function isBlocked(world: MarineWorldSample, x: number, z: number, radius: number, y: number): boolean {
  if (!world.obstacles) return false;
  return world.obstacles.hits(x, z, radius, y, y + 0.14);
}

function angleLerp(current: number, target: number, t: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * Math.min(1, t);
}

/**
 * Pure simulation for schooling fish, breaching dolphin pods, and dangerous deep-water sharks.
 * Free of DOM/WebGL dependencies so all depth zoning, clamping, breaching, and shark AI can be
 * verified directly in unit tests.
 */
export class MarineLifeSimulation {
  readonly fish: FishAgent[] = [];
  readonly dolphins: DolphinAgent[] = [];
  readonly sharks: SharkAgent[] = [];

  private readonly fishSectors = new Set<string>();
  private readonly dolphinSectors = new Set<string>();
  private readonly sharkSectors = new Set<string>();
  private time = 0;

  reset(): void {
    this.fish.length = 0;
    this.dolphins.length = 0;
    this.sharks.length = 0;
    this.fishSectors.clear();
    this.dolphinSectors.clear();
    this.sharkSectors.clear();
    this.time = 0;
  }

  /** Shifts all active wildlife when ExploreMode rebases across region tiles. */
  shift(dx: number, dz: number): void {
    for (const f of this.fish) {
      f.x -= dx; f.z -= dz; f.homeX -= dx; f.homeZ -= dz;
    }
    for (const d of this.dolphins) {
      d.x -= dx; d.z -= dz; d.podHomeX -= dx; d.podHomeZ -= dz;
    }
    for (const s of this.sharks) {
      s.x -= dx; s.z -= dz; s.homeX -= dx; s.homeZ -= dz;
    }
    this.fishSectors.clear();
    this.dolphinSectors.clear();
    this.sharkSectors.clear();
  }

  /** Populates nearby water sectors and prunes distant ones around (px, pz). */
  syncSectors(world: MarineWorldSample, px: number, pz: number): void {
    const pruneR2 = (MARINE_ACTIVE_RADIUS + 4.5) * (MARINE_ACTIVE_RADIUS + 4.5);

    this.pruneAgents(this.fish, this.fishSectors, px, pz, pruneR2);
    this.pruneAgents(this.dolphins, this.dolphinSectors, px, pz, pruneR2);
    this.pruneAgents(this.sharks, this.sharkSectors, px, pz, pruneR2);

    this.spawnFishSectors(world, px, pz);
    this.spawnDolphinSectors(world, px, pz);
    this.spawnSharkSectors(world, px, pz);
  }

  private pruneAgents<T extends { x: number; z: number; sectorKey: string }>(
    list: T[],
    sectors: Set<string>,
    px: number,
    pz: number,
    maxR2: number,
  ): void {
    const keptSectors = new Set<string>();
    let write = 0;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      const dx = a.x - px;
      const dz = a.z - pz;
      if (dx * dx + dz * dz <= maxR2) {
        list[write++] = a;
        keptSectors.add(a.sectorKey);
      }
    }
    list.length = write;
    for (const key of sectors) {
      if (!keptSectors.has(key)) sectors.delete(key);
    }
  }

  private spawnFishSectors(world: MarineWorldSample, px: number, pz: number): void {
    const minIx = Math.floor((px - MARINE_ACTIVE_RADIUS) / FISH_SECTOR_SIZE);
    const maxIx = Math.floor((px + MARINE_ACTIVE_RADIUS) / FISH_SECTOR_SIZE);
    const minIz = Math.floor((pz - MARINE_ACTIVE_RADIUS) / FISH_SECTOR_SIZE);
    const maxIz = Math.floor((pz + MARINE_ACTIVE_RADIUS) / FISH_SECTOR_SIZE);

    for (let ix = minIx; ix <= maxIx; ix++) {
      for (let iz = minIz; iz <= maxIz; iz++) {
        const key = ix + ',' + iz;
        if (this.fishSectors.has(key)) continue;
        const cx = (ix + 0.25 + hash2(ix, iz, 11) * 0.5) * FISH_SECTOR_SIZE;
        const cz = (iz + 0.25 + hash2(ix, iz, 17) * 0.5) * FISH_SECTOR_SIZE;
        if ((cx - px) ** 2 + (cz - pz) ** 2 > MARINE_ACTIVE_RADIUS * MARINE_ACTIVE_RADIUS) continue;
        this.fishSectors.add(key);

        const depth = waterDepthAt(world, cx, cz);
        if (depth < FISH_MIN_DEPTH || depth > FISH_MAX_DEPTH) continue;
        if (hash2(ix, iz, 23) > 0.68) continue;

        const speciesIdx = Math.floor(hash2(ix, iz, 31) * FISH_SPECIES.length) % FISH_SPECIES.length;
        const spec = FISH_SPECIES[speciesIdx];
        const count = 6 + Math.floor(hash2(ix, iz, 37) * 6);
        const orbitRadius = 0.45 + hash2(ix, iz, 41) * 0.75;
        const orbitSpeed = (0.35 + hash2(ix, iz, 43) * 0.35) * (hash2(ix, iz, 47) < 0.5 ? 1 : -1);
        const baseAngle = hash2(ix, iz, 53) * Math.PI * 2;
        const baseDepthFrac = 0.28 + hash2(ix, iz, 59) * 0.48;

        for (let i = 0; i < count; i++) {
          const rOff = 0.08 + hash2(ix + i * 7, iz - i * 3, 61) * 0.34;
          const aOff = hash2(ix - i * 5, iz + i * 11, 67) * Math.PI * 2;
          const offsetX = Math.cos(aOff) * rOff;
          const offsetZ = Math.sin(aOff) * rOff;
          const fx = cx + Math.cos(baseAngle) * orbitRadius + offsetX;
          const fz = cz + Math.sin(baseAngle) * orbitRadius + offsetZ;
          const fDepth = waterDepthAt(world, fx, fz);
          if (fDepth < FISH_MIN_DEPTH) continue;
          const bed = seabedAt(world, fx, fz);
          const rawY = bed + fDepth * baseDepthFrac;
          const fy = clampVertical(world, fx, fz, rawY, FISH_SURFACE_MARGIN, FISH_SEABED_MARGIN);
          if (isBlocked(world, fx, fz, 0.08, fy)) continue;

          const scale = THREE.MathUtils.lerp(spec.scaleMin, spec.scaleMax, hash2(ix + i, iz, 71));
          const tangentX = -Math.sin(baseAngle) * Math.sign(orbitSpeed);
          const tangentZ = Math.cos(baseAngle) * Math.sign(orbitSpeed);
          this.fish.push({
            speciesId: spec.id,
            sectorKey: key,
            homeX: cx,
            homeZ: cz,
            orbitRadius,
            orbitAngle: baseAngle + (hash2(ix, iz + i, 73) - 0.5) * 0.25,
            orbitSpeed,
            offsetX,
            offsetZ,
            x: fx,
            y: fy,
            z: fz,
            vx: tangentX * 0.25,
            vy: 0,
            vz: tangentZ * 0.25,
            yaw: Math.atan2(-tangentZ, tangentX),
            pitch: 0,
            scale,
            swimPhase: hash2(ix + i * 3, iz + i * 5, 79) * Math.PI * 2,
            baseDepthFrac,
            bobPhase: hash2(ix + i, iz - i, 83) * Math.PI * 2,
            scatterTimer: 0,
            vary: hash2(ix + i * 13, iz, 89),
          });
        }
      }
    }
  }

  private spawnDolphinSectors(world: MarineWorldSample, px: number, pz: number): void {
    const minIx = Math.floor((px - MARINE_ACTIVE_RADIUS) / DOLPHIN_SECTOR_SIZE);
    const maxIx = Math.floor((px + MARINE_ACTIVE_RADIUS) / DOLPHIN_SECTOR_SIZE);
    const minIz = Math.floor((pz - MARINE_ACTIVE_RADIUS) / DOLPHIN_SECTOR_SIZE);
    const maxIz = Math.floor((pz + MARINE_ACTIVE_RADIUS) / DOLPHIN_SECTOR_SIZE);
    const spec = MARINE_LIFE_MODELS.find(s => s.id === 'dolphin')!;

    for (let ix = minIx; ix <= maxIx; ix++) {
      for (let iz = minIz; iz <= maxIz; iz++) {
        const key = ix + ',' + iz;
        if (this.dolphinSectors.has(key)) continue;
        const cx = (ix + 0.25 + hash2(ix, iz, 101) * 0.5) * DOLPHIN_SECTOR_SIZE;
        const cz = (iz + 0.25 + hash2(ix, iz, 103) * 0.5) * DOLPHIN_SECTOR_SIZE;
        if ((cx - px) ** 2 + (cz - pz) ** 2 > MARINE_ACTIVE_RADIUS * MARINE_ACTIVE_RADIUS) continue;
        this.dolphinSectors.add(key);

        if (waterDepthAt(world, cx, cz) < DOLPHIN_MIN_DEPTH) continue;
        if (hash2(ix, iz, 107) > 0.62) continue;

        const podSize = 2 + Math.floor(hash2(ix, iz, 109) * 3);
        const podRadius = 1.6 + hash2(ix, iz, 113) * 1.6;
        const podSpeed = (0.24 + hash2(ix, iz, 127) * 0.14) * (hash2(ix, iz, 131) < 0.5 ? 1 : -1);
        const baseAngle = hash2(ix, iz, 137) * Math.PI * 2;
        const baseBreachCooldown = 2.0 + hash2(ix, iz, 139) * 5.0;

        for (let i = 0; i < podSize; i++) {
          const leadOffset = -i * 0.26;
          const sideOffset = (i % 2 === 0 ? 1 : -1) * (0.14 + Math.floor(i / 2) * 0.16);
          const ang = baseAngle + leadOffset / Math.max(0.5, podRadius);
          const r = podRadius + sideOffset;
          const dx = cx + Math.cos(ang) * r;
          const dz = cz + Math.sin(ang) * r;
          if (waterDepthAt(world, dx, dz) < DOLPHIN_MIN_DEPTH * 0.9) continue;
          const dy = clampVertical(world, dx, dz, WATER_Y - 0.34 - i * 0.04, DOLPHIN_SURFACE_MARGIN, DOLPHIN_SEABED_MARGIN);
          if (isBlocked(world, dx, dz, 0.22, dy)) continue;

          const tx = -Math.sin(ang) * Math.sign(podSpeed);
          const tz = Math.cos(ang) * Math.sign(podSpeed);
          this.dolphins.push({
            speciesId: 'dolphin',
            sectorKey: key,
            podHomeX: cx,
            podHomeZ: cz,
            podRadius,
            podAngle: ang,
            podSpeed,
            leadOffset,
            sideOffset,
            x: dx,
            y: dy,
            z: dz,
            vx: tx * Math.abs(podSpeed) * r,
            vy: 0,
            vz: tz * Math.abs(podSpeed) * r,
            yaw: Math.atan2(-tz, tx),
            pitch: 0,
            scale: THREE.MathUtils.lerp(spec.scaleMin, spec.scaleMax, hash2(ix + i, iz, 149)),
            swimPhase: hash2(ix, iz + i, 151) * Math.PI * 2,
            breachCooldown: baseBreachCooldown + i * 0.35,
            breachElapsed: 0,
            breachDuration: 1.45 + hash2(ix + i, iz, 157) * 0.35,
            breachPeakHeight: 0.22 + hash2(ix, iz + i, 163) * 0.13,
            breachStartY: dy,
            wasAboveWater: false,
            vary: hash2(ix + i * 5, iz, 167),
          });
        }
      }
    }
  }

  private spawnSharkSectors(world: MarineWorldSample, px: number, pz: number): void {
    const minIx = Math.floor((px - MARINE_ACTIVE_RADIUS) / SHARK_SECTOR_SIZE);
    const maxIx = Math.floor((px + MARINE_ACTIVE_RADIUS) / SHARK_SECTOR_SIZE);
    const minIz = Math.floor((pz - MARINE_ACTIVE_RADIUS) / SHARK_SECTOR_SIZE);
    const maxIz = Math.floor((pz + MARINE_ACTIVE_RADIUS) / SHARK_SECTOR_SIZE);
    const spec = MARINE_LIFE_MODELS.find(s => s.id === 'shark')!;

    for (let ix = minIx; ix <= maxIx; ix++) {
      for (let iz = minIz; iz <= maxIz; iz++) {
        const key = ix + ',' + iz;
        if (this.sharkSectors.has(key)) continue;
        const cx = (ix + 0.25 + hash2(ix, iz, 211) * 0.5) * SHARK_SECTOR_SIZE;
        const cz = (iz + 0.25 + hash2(ix, iz, 223) * 0.5) * SHARK_SECTOR_SIZE;
        if ((cx - px) ** 2 + (cz - pz) ** 2 > MARINE_ACTIVE_RADIUS * MARINE_ACTIVE_RADIUS) continue;
        this.sharkSectors.add(key);

        if (waterDepthAt(world, cx, cz) < SHARK_MIN_DEPTH) continue;
        if (hash2(ix, iz, 227) > 0.72) continue;

        const count = hash2(ix, iz, 229) < 0.35 ? 2 : 1;
        for (let i = 0; i < count; i++) {
          const patrolRadius = 1.8 + hash2(ix + i, iz, 233) * 1.8;
          const patrolAngle = hash2(ix, iz + i, 239) * Math.PI * 2 + i * Math.PI;
          const patrolDir: 1 | -1 = hash2(ix + i, iz + i, 241) < 0.5 ? 1 : -1;
          let sx = cx + Math.cos(patrolAngle) * patrolRadius;
          let sz = cz + Math.sin(patrolAngle) * patrolRadius;
          if (waterDepthAt(world, sx, sz) < SHARK_MIN_DEPTH) {
            sx = cx;
            sz = cz;
          }
          const sy = clampVertical(world, sx, sz, WATER_Y - 0.55 - i * 0.22, SHARK_SURFACE_MARGIN, SHARK_SEABED_MARGIN);
          if (isBlocked(world, sx, sz, 0.3, sy)) continue;

          const tx = -Math.sin(patrolAngle) * patrolDir;
          const tz = Math.cos(patrolAngle) * patrolDir;
          this.sharks.push({
            speciesId: 'shark',
            sectorKey: key,
            homeX: cx,
            homeZ: cz,
            patrolRadius,
            patrolAngle,
            patrolDir,
            x: sx,
            y: sy,
            z: sz,
            vx: tx * SHARK_PATROL_SPEED,
            vy: 0,
            vz: tz * SHARK_PATROL_SPEED,
            yaw: Math.atan2(-tz, tx),
            pitch: 0,
            scale: THREE.MathUtils.lerp(spec.scaleMin, spec.scaleMax, hash2(ix + i, iz, 251)),
            swimPhase: hash2(ix + i * 7, iz, 257) * Math.PI * 2,
            state: 'patrol',
            biteCooldown: 0,
            lungeTimer: 0,
            warnCooldown: 0,
            vary: hash2(ix, iz + i * 11, 263),
          });
        }
      }
    }
  }

  /** Advances fish schools, dolphin pods, and deep-water sharks by dt seconds. */
  update(dt: number, world: MarineWorldSample, player: MarinePlayerSample): MarineLifeStepResult {
    const step = Math.min(Math.max(dt, 0), 0.1);
    this.time += step;
    this.syncSectors(world, player.x, player.z);

    const result: MarineLifeStepResult = {
      biteDamage: 0,
      knockbackX: 0,
      knockbackZ: 0,
      sharkWarning: false,
      sharkBite: false,
      splashes: [],
    };

    if (step <= 0) return result;

    this.updateFish(step, world, player);
    this.updateDolphins(step, world, result.splashes);
    this.updateSharks(step, world, player, result);

    return result;
  }

  private updateFish(dt: number, world: MarineWorldSample, player: MarinePlayerSample): void {
    for (const f of this.fish) {
      f.orbitAngle += f.orbitSpeed * dt;
      f.scatterTimer = Math.max(0, f.scatterTimer - dt);

      const targetX = f.homeX + Math.cos(f.orbitAngle) * f.orbitRadius + f.offsetX;
      const targetZ = f.homeZ + Math.sin(f.orbitAngle) * f.orbitRadius + f.offsetZ;
      const bed = seabedAt(world, f.x, f.z);
      const colDepth = Math.max(0, WATER_Y - bed);
      const bob = Math.sin(this.time * 1.9 + f.bobPhase) * 0.035;
      const targetY = clampVertical(
        world, f.x, f.z, bed + colDepth * f.baseDepthFrac + bob,
        FISH_SURFACE_MARGIN, FISH_SEABED_MARGIN,
      );

      let dvx = (targetX - f.x) * 1.45;
      let dvy = (targetY - f.y) * 1.8;
      let dvz = (targetZ - f.z) * 1.45;

      if (player.swimming) {
        const rx = f.x - player.x;
        const rz = f.z - player.z;
        const ry = (f.y - player.y) / CELL_SIZE;
        const d2 = rx * rx + rz * rz + ry * ry;
        if (d2 < FISH_SCATTER_RANGE * FISH_SCATTER_RANGE && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          const repel = (1 - d / FISH_SCATTER_RANGE) * 1.35;
          dvx += (rx / d) * repel;
          dvz += (rz / d) * repel;
          dvy += (ry / d) * repel * 0.5;
          f.scatterTimer = 0.65;
        }
      }

      const maxSpeed = f.scatterTimer > 0 ? 0.95 : 0.42;
      const spd = Math.hypot(dvx, dvy, dvz);
      if (spd > maxSpeed) {
        const s = maxSpeed / spd;
        dvx *= s; dvy *= s; dvz *= s;
      }

      const blend = Math.min(1, dt * 4.5);
      f.vx += (dvx - f.vx) * blend;
      f.vy += (dvy - f.vy) * blend;
      f.vz += (dvz - f.vz) * blend;

      const nx = f.x + f.vx * dt;
      const nz = f.z + f.vz * dt;
      const ny = clampVertical(world, nx, nz, f.y + f.vy * dt, FISH_SURFACE_MARGIN, FISH_SEABED_MARGIN);

      if (waterDepthAt(world, nx, nz) >= FISH_MIN_DEPTH && !isBlocked(world, nx, nz, 0.08, ny)) {
        f.x = nx;
        f.z = nz;
        f.y = ny;
      } else {
        f.vx = (f.homeX - f.x) * 0.4;
        f.vz = (f.homeZ - f.z) * 0.4;
        f.y = clampVertical(world, f.x, f.z, f.y, FISH_SURFACE_MARGIN, FISH_SEABED_MARGIN);
      }

      const vh = Math.hypot(f.vx, f.vz);
      if (vh > 0.02) {
        f.yaw = angleLerp(f.yaw, Math.atan2(-f.vz, f.vx), dt * 8);
        f.pitch = THREE.MathUtils.lerp(f.pitch, THREE.MathUtils.clamp(Math.atan2(f.vy, vh), -0.45, 0.45), Math.min(1, dt * 6));
      }
      const tailFreq = 7.5 + Math.hypot(f.vx, f.vz) * 11 + (f.scatterTimer > 0 ? 5.5 : 0);
      f.swimPhase += dt * tailFreq;
    }
  }

  private updateDolphins(dt: number, world: MarineWorldSample, splashes: MarineSplashEvent[]): void {
    for (const d of this.dolphins) {
      d.podAngle += d.podSpeed * dt;
      const r = d.podRadius + d.sideOffset;
      const targetX = d.podHomeX + Math.cos(d.podAngle) * r;
      const targetZ = d.podHomeZ + Math.sin(d.podAngle) * r;

      let dvx = (targetX - d.x) * 1.3;
      let dvz = (targetZ - d.z) * 1.3;
      const hSpd = Math.hypot(dvx, dvz);
      const cruiseSpeed = d.breachElapsed > 0 ? 0.95 : 0.62;
      if (hSpd > 1e-4) {
        dvx = (dvx / hSpd) * cruiseSpeed;
        dvz = (dvz / hSpd) * cruiseSpeed;
      }

      const blend = Math.min(1, dt * 3.5);
      d.vx += (dvx - d.vx) * blend;
      d.vz += (dvz - d.vz) * blend;

      let nx = d.x + d.vx * dt;
      let nz = d.z + d.vz * dt;
      if (waterDepthAt(world, nx, nz) < DOLPHIN_MIN_DEPTH * 0.85 || isBlocked(world, nx, nz, 0.24, Math.min(d.y, WATER_Y - 0.1))) {
        d.podSpeed = -d.podSpeed;
        const toHomeX = d.podHomeX - d.x;
        const toHomeZ = d.podHomeZ - d.z;
        const len = Math.hypot(toHomeX, toHomeZ) || 1;
        d.vx = (toHomeX / len) * 0.5;
        d.vz = (toHomeZ / len) * 0.5;
        nx = d.x + d.vx * dt;
        nz = d.z + d.vz * dt;
      }
      if (waterDepthAt(world, nx, nz) >= DOLPHIN_MIN_DEPTH * 0.75) {
        d.x = nx;
        d.z = nz;
      }

      if (d.breachElapsed > 0) {
        d.breachElapsed += dt;
        const t = Math.min(1, d.breachElapsed / d.breachDuration);
        const peakY = WATER_Y + d.breachPeakHeight;
        const arcHeight = peakY - d.breachStartY;
        const prevY = d.y;
        d.y = d.breachStartY + 4 * arcHeight * t * (1 - t);
        d.vy = (d.y - prevY) / Math.max(dt, 1e-4);

        const aboveNow = d.y > WATER_Y;
        if (aboveNow !== d.wasAboveWater) {
          d.wasAboveWater = aboveNow;
          splashes.push({ x: d.x, z: d.z, vx: d.vx, vz: d.vz, strength: aboveNow ? 0.55 : 0.85 });
        }

        if (d.breachElapsed >= d.breachDuration) {
          d.breachElapsed = 0;
          d.wasAboveWater = false;
          d.breachCooldown = 6.5 + hash2(Math.round(d.x * 10), Math.round(d.z * 10), Math.floor(this.time)) * 5.0;
          d.y = clampVertical(world, d.x, d.z, d.y, DOLPHIN_SURFACE_MARGIN, DOLPHIN_SEABED_MARGIN);
        }
      } else {
        d.breachCooldown -= dt;
        const cruiseY = clampVertical(
          world, d.x, d.z,
          WATER_Y - 0.34 + Math.sin(this.time * 1.4 + d.swimPhase * 0.3) * 0.08,
          DOLPHIN_SURFACE_MARGIN, DOLPHIN_SEABED_MARGIN,
        );
        const prevY = d.y;
        d.y = THREE.MathUtils.lerp(d.y, cruiseY, Math.min(1, dt * 3.0));
        d.vy = (d.y - prevY) / Math.max(dt, 1e-4);

        if (d.breachCooldown <= 0 && waterDepthAt(world, d.x, d.z) >= DOLPHIN_MIN_DEPTH) {
          d.breachElapsed = 0.001;
          d.breachStartY = Math.min(d.y, WATER_Y - 0.28);
          d.wasAboveWater = false;
        }
      }

      const vh = Math.hypot(d.vx, d.vz);
      if (vh > 0.02) {
        d.yaw = angleLerp(d.yaw, Math.atan2(-d.vz, d.vx), dt * 6);
        const targetPitch = THREE.MathUtils.clamp(Math.atan2(d.vy, Math.max(0.25, vh * CELL_SIZE)), -0.68, 0.68);
        d.pitch = THREE.MathUtils.lerp(d.pitch, targetPitch, Math.min(1, dt * 7));
      }
      const flukeFreq = d.breachElapsed > 0 ? 10.5 : 6.2;
      d.swimPhase += dt * flukeFreq;
    }
  }

  private updateSharks(
    dt: number,
    world: MarineWorldSample,
    player: MarinePlayerSample,
    result: MarineLifeStepResult,
  ): void {
    const playerDepth = player.swimming ? waterDepthAt(world, player.x, player.z) : 0;
    const playerInDeepWater = player.swimming && playerDepth >= SHARK_MIN_DEPTH;

    for (const s of this.sharks) {
      s.biteCooldown = Math.max(0, s.biteCooldown - dt);
      s.lungeTimer = Math.max(0, s.lungeTimer - dt);
      s.warnCooldown = Math.max(0, s.warnCooldown - dt);

      const dxP = player.x - s.x;
      const dzP = player.z - s.z;
      const horizDist = Math.hypot(dxP, dzP);
      const dyP = (player.y - s.y) / CELL_SIZE;
      const dist3D = Math.hypot(dxP, dzP, dyP);

      if (!playerInDeepWater) {
        if (s.state === 'chase' || s.state === 'lunge') {
          s.state = 'retreat';
        }
      } else if (s.state === 'patrol' || s.state === 'retreat') {
        if (horizDist <= SHARK_DETECT_RANGE) {
          s.state = 'chase';
          if (s.warnCooldown <= 0) {
            result.sharkWarning = true;
            s.warnCooldown = SHARK_WARN_COOLDOWN;
          }
        }
      } else if (s.state === 'chase') {
        if (horizDist > SHARK_LEASH_RANGE) {
          s.state = 'retreat';
        } else if (dist3D <= SHARK_BITE_RANGE && s.biteCooldown <= 0) {
          s.state = 'lunge';
          s.lungeTimer = 0.45;
          s.biteCooldown = SHARK_BITE_COOLDOWN;
          result.biteDamage += SHARK_BITE_DAMAGE;
          result.sharkBite = true;
          const kLen = horizDist > 1e-4 ? horizDist : 1;
          result.knockbackX += (dxP / kLen) * 0.35;
          result.knockbackZ += (dzP / kLen) * 0.35;
          if (player.y > WATER_Y - 0.35) {
            result.splashes.push({ x: player.x, z: player.z, vx: s.vx, vz: s.vz, strength: 0.9 });
          }
        }
      } else if (s.state === 'lunge') {
        if (s.lungeTimer <= 0) {
          s.state = playerInDeepWater && horizDist <= SHARK_LEASH_RANGE ? 'chase' : 'retreat';
        }
      }

      let targetX = s.homeX;
      let targetZ = s.homeZ;
      let targetY = WATER_Y - 0.52;
      let desiredSpeed = SHARK_PATROL_SPEED;

      if (s.state === 'chase' && playerInDeepWater) {
        if (s.biteCooldown > 0.6) {
          const orbitAng = Math.atan2(s.z - player.z, s.x - player.x) + s.patrolDir * 0.9;
          targetX = player.x + Math.cos(orbitAng) * 1.15;
          targetZ = player.z + Math.sin(orbitAng) * 1.15;
          targetY = player.y - 0.04;
          desiredSpeed = SHARK_CHASE_SPEED * 0.85;
        } else {
          targetX = player.x;
          targetZ = player.z;
          targetY = player.y - 0.03;
          desiredSpeed = SHARK_CHASE_SPEED;
        }
      } else if (s.state === 'lunge') {
        targetX = s.x + s.vx * 1.2;
        targetZ = s.z + s.vz * 1.2;
        targetY = player.y - 0.06;
        desiredSpeed = SHARK_CHASE_SPEED * 1.05;
      } else if (s.state === 'retreat') {
        targetX = s.homeX;
        targetZ = s.homeZ;
        targetY = WATER_Y - 0.62;
        desiredSpeed = SHARK_RETREAT_SPEED;
        if (Math.hypot(s.homeX - s.x, s.homeZ - s.z) < s.patrolRadius * 1.15) {
          s.state = 'patrol';
        }
      } else {
        s.patrolAngle += (SHARK_PATROL_SPEED / Math.max(1.2, s.patrolRadius)) * s.patrolDir * dt;
        targetX = s.homeX + Math.cos(s.patrolAngle) * s.patrolRadius;
        targetZ = s.homeZ + Math.sin(s.patrolAngle) * s.patrolRadius;
        targetY = WATER_Y - 0.48 + Math.sin(s.patrolAngle * 2) * 0.16;
        desiredSpeed = SHARK_PATROL_SPEED;
      }

      const toX = targetX - s.x;
      const toZ = targetZ - s.z;
      const toLen = Math.hypot(toX, toZ) || 1;
      const dvx = (toX / toLen) * desiredSpeed;
      const dvz = (toZ / toLen) * desiredSpeed;
      const clampedTargetY = clampVertical(world, s.x, s.z, targetY, SHARK_SURFACE_MARGIN, SHARK_SEABED_MARGIN);
      const dvy = (clampedTargetY - s.y) * 2.2;

      const turnRate = s.state === 'chase' ? 4.8 : 2.6;
      const blend = Math.min(1, dt * turnRate);
      s.vx += (dvx - s.vx) * blend;
      s.vy += (dvy - s.vy) * blend;
      s.vz += (dvz - s.vz) * blend;

      const nx = s.x + s.vx * dt;
      const nz = s.z + s.vz * dt;
      const ny = clampVertical(world, nx, nz, s.y + s.vy * dt, SHARK_SURFACE_MARGIN, SHARK_SEABED_MARGIN);

      if (waterDepthAt(world, nx, nz) >= SHARK_MIN_DEPTH && !isBlocked(world, nx, nz, 0.30, ny)) {
        s.x = nx;
        s.z = nz;
        s.y = ny;
      } else {
        s.patrolDir = s.patrolDir === 1 ? -1 : 1;
        const hx = s.homeX - s.x;
        const hz = s.homeZ - s.z;
        const hLen = Math.hypot(hx, hz) || 1;
        s.vx = (hx / hLen) * SHARK_RETREAT_SPEED;
        s.vz = (hz / hLen) * SHARK_RETREAT_SPEED;
        const rx = s.x + s.vx * dt;
        const rz = s.z + s.vz * dt;
        if (waterDepthAt(world, rx, rz) >= SHARK_MIN_DEPTH) {
          s.x = rx;
          s.z = rz;
        }
        s.y = clampVertical(world, s.x, s.z, s.y, SHARK_SURFACE_MARGIN, SHARK_SEABED_MARGIN);
      }

      const vh = Math.hypot(s.vx, s.vz);
      if (vh > 0.02) {
        s.yaw = angleLerp(s.yaw, Math.atan2(-s.vz, s.vx), dt * (s.state === 'chase' ? 7 : 4));
        const pitchTarget = THREE.MathUtils.clamp(Math.atan2(s.vy, Math.max(0.25, vh * CELL_SIZE)), -0.42, 0.42);
        s.pitch = THREE.MathUtils.lerp(s.pitch, pitchTarget, Math.min(1, dt * 5));
      }
      const tailFreq = s.state === 'chase' || s.state === 'lunge' ? 11.5 : 5.2;
      s.swimPhase += dt * tailFreq;
    }
  }
}

// ── Three.js Visual Loader & GPU Swimming Renderer ──────────────────────────

interface LoadedMarinePart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
}

const modelLoads = new Map<string, Promise<LoadedMarinePart[]>>();

function loadMarineModel(spec: MarineSpeciesSpec): Promise<LoadedMarinePart[]> {
  let pending = modelLoads.get(spec.id);
  if (!pending) {
    pending = import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
      const { scene } = await new GLTFLoader().loadAsync(import.meta.env.BASE_URL + spec.file);
      scene.updateMatrixWorld(true);
      const parts: LoadedMarinePart[] = [];
      scene.traverse(obj => {
        if (!(obj instanceof THREE.Mesh)) return;
        const geom = (obj.geometry as THREE.BufferGeometry).clone().applyMatrix4(obj.matrixWorld);
        const mat = obj.material as THREE.Material | THREE.Material[];
        parts.push({ geometry: geom, material: mat });
        obj.geometry.dispose();
      });
      if (!parts.length) throw new Error(spec.file + ' contains no mesh geometry');
      return parts;
    });
    pending.catch(() => modelLoads.delete(spec.id));
    modelLoads.set(spec.id, pending);
  }
  return pending;
}

/**
 * Patches a marine creature material with smooth GPU S-curve swimming undulation.
 * Models face +X (snout at +0.5, tail at -0.5) with dorsal up +Y.
 * Fish & sharks undulate horizontally (Z); dolphins undulate vertically (Y).
 */
function patchSwimMaterial(base: THREE.Material, spec: MarineSpeciesSpec): THREE.Material {
  const mat = base.clone();
  if ('fog' in mat) (mat as THREE.MeshStandardMaterial).fog = true;
  const amp = spec.swimAmp.toFixed(4);
  const wave = spec.waveNum.toFixed(3);
  const axis = spec.swimAxis === 'vertical' ? 'y' : 'z';
  const snippet = [
    '#include <begin_vertex>',
    '{',
    '  float uSwim = clamp(0.5 - transformed.x, 0.0, 1.0);',
    '  float envSwim = 0.04 + 0.96 * uSwim * uSwim;',
    '  #ifdef USE_INSTANCING',
    '    float phaseSwim = aSwimPhase;',
    '  #else',
    '    float phaseSwim = 0.0;',
    '  #endif',
    '  transformed.' + axis + ' += sin(phaseSwim - uSwim * ' + wave + ') * ' + amp + ' * envSwim;',
    '}',
  ].join('\n');

  mat.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute float aSwimPhase;\n' + shader.vertexShader.replace('#include <begin_vertex>', snippet);
  };
  mat.customProgramCacheKey = () => 'marine-swim-' + spec.id;
  mat.needsUpdate = true;
  return mat;
}

interface SpeciesVisual {
  spec: MarineSpeciesSpec;
  meshes: THREE.InstancedMesh[];
  materials: THREE.Material[];
  phaseAttrs: THREE.InstancedBufferAttribute[];
  capacity: number;
}

/**
 * Renders schooling fish, breaching dolphin pods, and dangerous deep-water sharks in Explore mode
 * using instanced GPU-animated meshes and water surface splashes.
 */
export class MarineLife {
  readonly group = new THREE.Group();
  readonly sim = new MarineLifeSimulation();
  private readonly spray = new BoatSpray();
  private readonly visuals = new Map<string, SpeciesVisual>();
  private loadingStarted = false;
  private disposed = false;
  private readonly dummy = new THREE.Object3D();
  private readonly color = new THREE.Color();

  constructor() {
    this.group.name = 'marine-life';
    this.dummy.rotation.order = 'YXZ';
    this.group.add(this.spray.points);
  }

  preload(): void {
    if (this.loadingStarted || this.disposed) return;
    if (typeof window === 'undefined') return;
    this.loadingStarted = true;
    for (const spec of MARINE_LIFE_MODELS) {
      loadMarineModel(spec).then(
        parts => this.registerModel(spec, parts),
        () => { /* Offline or missing model: skip silently. */ },
      );
    }
  }

  private registerModel(spec: MarineSpeciesSpec, parts: LoadedMarinePart[]): void {
    if (this.disposed) return;
    const initialCap = spec.role === 'fish' ? 64 : 16;
    const meshes: THREE.InstancedMesh[] = [];
    const materials: THREE.Material[] = [];
    const phaseAttrs: THREE.InstancedBufferAttribute[] = [];

    for (let p = 0; p < parts.length; p++) {
      const part = parts[p];
      const geom = part.geometry.clone();
      const phaseArr = new Float32Array(initialCap);
      const phaseAttr = new THREE.InstancedBufferAttribute(phaseArr, 1);
      phaseAttr.setUsage(THREE.DynamicDrawUsage);
      geom.setAttribute('aSwimPhase', phaseAttr);

      let meshMat: THREE.Material | THREE.Material[];
      if (Array.isArray(part.material)) {
        const cloned = part.material.map(m => patchSwimMaterial(m, spec));
        materials.push(...cloned);
        meshMat = cloned;
      } else {
        const cloned = patchSwimMaterial(part.material, spec);
        materials.push(cloned);
        meshMat = cloned;
      }

      const mesh = new THREE.InstancedMesh(geom, meshMat, initialCap);
      mesh.name = 'marine-' + spec.id + '-' + p;
      mesh.count = 0;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      meshes.push(mesh);
      phaseAttrs.push(phaseAttr);
    }

    this.visuals.set(spec.id, { spec, meshes, materials, phaseAttrs, capacity: initialCap });
  }

  private ensureCapacity(visual: SpeciesVisual, needed: number): void {
    if (needed <= visual.capacity) return;
    const nextCap = Math.max(needed, visual.capacity * 2);
    const nextMeshes: THREE.InstancedMesh[] = [];
    const nextPhaseAttrs: THREE.InstancedBufferAttribute[] = [];

    for (let i = 0; i < visual.meshes.length; i++) {
      const oldMesh = visual.meshes[i];
      const geom = oldMesh.geometry;
      const phaseAttr = new THREE.InstancedBufferAttribute(new Float32Array(nextCap), 1);
      phaseAttr.setUsage(THREE.DynamicDrawUsage);
      geom.setAttribute('aSwimPhase', phaseAttr);

      const nextMesh = new THREE.InstancedMesh(geom, oldMesh.material, nextCap);
      nextMesh.name = oldMesh.name;
      nextMesh.count = 0;
      nextMesh.castShadow = false;
      nextMesh.receiveShadow = true;
      nextMesh.frustumCulled = false;
      this.group.remove(oldMesh);
      oldMesh.dispose();
      this.group.add(nextMesh);
      nextMeshes.push(nextMesh);
      nextPhaseAttrs.push(phaseAttr);
    }

    visual.meshes = nextMeshes;
    visual.phaseAttrs = nextPhaseAttrs;
    visual.capacity = nextCap;
  }

  update(dt: number, world: MarineWorldSample, player: MarinePlayerSample): MarineLifeStepResult {
    this.preload();
    const res = this.sim.update(dt, world, player);

    for (const sp of res.splashes) {
      const wx = sp.x * CELL_SIZE;
      const wz = sp.z * CELL_SIZE;
      const vLen = Math.hypot(sp.vx, sp.vz) || 1;
      this.spray.burst(wx, WATER_Y + 0.012, wz, sp.vx / vLen, sp.vz / vLen, sp.strength);
      if (world.onSplash) {
        const d = Math.hypot(sp.x - player.x, sp.z - player.z);
        if (d < 5.5) world.onSplash(sp.strength * (1 - d / 5.5) * 0.65);
      }
    }
    this.spray.update(dt, () => WATER_Y);

    if (this.visuals.size === 0) return res;

    const buckets = new Map<string, Array<{ x: number; y: number; z: number; yaw: number; pitch: number; scale: number; swimPhase: number; vary: number }>>();
    for (const f of this.sim.fish) {
      let arr = buckets.get(f.speciesId);
      if (!arr) { arr = []; buckets.set(f.speciesId, arr); }
      arr.push(f);
    }
    if (this.sim.dolphins.length) buckets.set('dolphin', this.sim.dolphins);
    if (this.sim.sharks.length) buckets.set('shark', this.sim.sharks);

    for (const [id, visual] of this.visuals) {
      const list = buckets.get(id);
      if (!list || list.length === 0) {
        for (const m of visual.meshes) m.count = 0;
        continue;
      }
      this.ensureCapacity(visual, list.length);
      for (let i = 0; i < list.length; i++) {
        const a = list[i];
        this.dummy.position.set(a.x * CELL_SIZE, a.y, a.z * CELL_SIZE);
        this.dummy.rotation.set(0, a.yaw, a.pitch, 'YXZ');
        this.dummy.scale.setScalar(a.scale);
        this.dummy.updateMatrix();

        const shade = 0.90 + a.vary * 0.18;
        this.color.setRGB(shade, shade, shade);
        for (let m = 0; m < visual.meshes.length; m++) {
          visual.meshes[m].setMatrixAt(i, this.dummy.matrix);
          visual.meshes[m].setColorAt(i, this.color);
          visual.phaseAttrs[m].setX(i, a.swimPhase);
        }
      }
      for (let m = 0; m < visual.meshes.length; m++) {
        visual.meshes[m].count = list.length;
        visual.meshes[m].instanceMatrix.needsUpdate = true;
        const ic = visual.meshes[m].instanceColor;
        if (ic) ic.needsUpdate = true;
        visual.phaseAttrs[m].needsUpdate = true;
      }
    }

    return res;
  }

  shift(dx: number, dz: number): void {
    this.sim.shift(dx, dz);
  }

  reset(): void {
    this.sim.reset();
    for (const v of this.visuals.values()) {
      for (const m of v.meshes) m.count = 0;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.reset();
    this.spray.dispose();
    for (const v of this.visuals.values()) {
      for (const m of v.meshes) {
        this.group.remove(m);
        m.geometry.dispose();
        m.dispose();
      }
      for (const mat of v.materials) mat.dispose();
    }
    this.visuals.clear();
  }
}
