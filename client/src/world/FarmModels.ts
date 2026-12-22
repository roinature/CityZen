import * as THREE from 'three';
import { BuildingType, CELL_SIZE, FARM_USES, getFarmEntrance, type CropSeason, type Grid, type HeightField, type PlacedBuilding, type Position } from '@cityzen/shared';

import { CAR_SCALE } from './CarScale.js';
import type { Massing } from './CityBuildings.js';
import { COW_HEIGHT, HORSE_HEIGHT, GrazingAnimals, loadLargeAnimal, type LargeAnimalKind, type LargeAnimalModel } from './GrazingAnimals.js';
import { seededRandom } from './countryTrees.js';
import { angleDelta } from './explore/types.js';
import type { Obstacle } from './explore/ObstacleMap.js';

interface Box {
  x: number; y: number; z: number;
  w: number; h: number; d: number;
  color: string;
  tilt?: number;
  stride?: number;
}

interface Enclosure {
  x: number;
  z: number;
  w: number;
  d: number;
}

interface Animal extends Position {
  parts: Box[];
  heading: number;
  speed: number;
  wait: number;
  target: Position;
  random: () => number;
  travelled: number;
  stride: number;
  walkBlend: number;
  grazeBlend: number;
}

interface AnimalGroup {
  enclosure: Enclosure;
  kind: AnimalKind;
  animals: Animal[];
}

interface AnimalPose extends Position {
  y: number;
  yaw: number;
  cos: number;
  sin: number;
  stride: number;
}

const FIELD_LOOKS: Record<CropSeason, { soil: string; rows: readonly string[]; height: number; width: number }> = {
  spring: { soil: '#70503a', rows: ['#6f8a46', '#82924f', '#648647', '#97a35b'], height: 0.016, width: 0.075 },
  summer: { soil: '#795e40', rows: ['#627f3a', '#789330', '#85a342', '#6f8934'], height: 0.057, width: 0.15 },
  autumn: { soil: '#80613e', rows: ['#b89840', '#c6a54d', '#a78b42', '#d4b05a'], height: 0.050, width: 0.14 },
  winter: { soil: '#675748', rows: ['#776453', '#7b6854', '#706050', '#7f6b58'], height: 0.008, width: 0.105 },
};

// Cattle use the traffic scale. Chickens are roughly one fifth as long.
const CHICKEN_SCALE = CAR_SCALE * 0.19;
const FENCE_SCALE = CAR_SCALE * 0.85;
const MOVEMENT = {
  cattle: { scale: CAR_SCALE, clearance: 2.4 * COW_HEIGHT / CELL_SIZE, speed: 0.075, speedRange: 0.075, turn: 1.8, pause: 1, pauseRange: 6, startPause: 4, step: 0.13, stride: 0.021 },
  horse: { scale: CAR_SCALE, clearance: 1.85 * HORSE_HEIGHT / CELL_SIZE, speed: 0.10, speedRange: 0.075, turn: 1.65, pause: 1, pauseRange: 6, startPause: 4, step: 0.16, stride: 0.024 },
  chicken: { scale: CHICKEN_SCALE, clearance: 0.42 * CHICKEN_SCALE, speed: 0.05, speedRange: 0.065, turn: 5, pause: 0.35, pauseRange: 2, startPause: 1.6, step: 0.033, stride: 0.006 },
} as const;
type AnimalKind = keyof typeof MOVEMENT;

const names = ['farm-ground', 'farm-structures', 'farm-silos', 'farm-silo-roofs', 'farm-glass', 'farm-animals', 'farm-cows', 'farm-horses'];
const transform = new THREE.Object3D();
const tint = new THREE.Color();

function writeBox(mesh: THREE.InstancedMesh, index: number, b: Box, pose?: AnimalPose): void {
  let { x, y, z } = b;
  if (pose) {
    const step = pose.stride * (b.stride ?? 0);
    const forward = x + step;
    x = pose.x + forward * pose.cos + z * pose.sin;
    z = pose.z - forward * pose.sin + z * pose.cos;
    y += pose.y + Math.max(0, step) * 0.45;
  }
  transform.position.set(x * CELL_SIZE, y * CELL_SIZE, z * CELL_SIZE);
  transform.scale.set(b.w * CELL_SIZE, b.h * CELL_SIZE, b.d * CELL_SIZE);
  transform.rotation.set(b.tilt ?? 0, pose?.yaw ?? 0, 0);
  transform.updateMatrix();
  mesh.setMatrixAt(index, transform.matrix);
}

function boxBatch(
  name: string, boxes: readonly Box[], opacity = 1, geometry: THREE.BufferGeometry = new THREE.BoxGeometry(1, 1, 1),
): THREE.InstancedMesh {
  const material = new THREE.MeshStandardMaterial({ roughness: opacity < 1 ? 0.27 : 0.85, opacity, transparent: opacity < 1, depthWrite: opacity === 1 });
  if (opacity < 1) material.userData.glassOpacity = opacity;
  const mesh = new THREE.InstancedMesh(geometry, material, boxes.length);
  mesh.name = name;
  mesh.castShadow = opacity === 1 && name !== 'farm-animals';
  mesh.receiveShadow = true;
  boxes.forEach((box, i) => {
    writeBox(mesh, i, box);
    mesh.setColorAt(i, tint.set(box.color));
  });
  mesh.computeBoundingSphere();
  return mesh;
}

function livestock(kind: AnimalKind, i: number): Box[] {
  const cow = kind === 'cattle';
  const { scale } = MOVEMENT[kind];
  const pale = cow ? '#e6dfc9' : i % 2 ? '#b67a52' : '#eee5cc';
  const dark = cow ? '#39312c' : pale;
  const parts: Box[] = [];
  const add = (x: number, y: number, z: number, w: number, h: number, d: number, color: string, stride?: number) =>
    parts.push({ x: x * scale, y: y * scale, z: z * scale, w: w * scale, h: h * scale, d: d * scale, color, stride });
  if (kind === 'horse') {
    const bay = '#a05c38';
    const mane = '#3f2a24';
    add(0, 0.164, 0, 0.285, 0.105, 0.112, bay);
    add(0.107, 0.202, 0, 0.083, 0.14, 0.069, bay);
    add(0.117, 0.234, 0, 0.036, 0.099, 0.029, mane);
    add(0.157, 0.249, 0, 0.115, 0.062, 0.061, bay);
    add(0.212, 0.238, 0, 0.046, 0.041, 0.049, '#634536');
    for (const z of [-0.018, 0.018]) add(0.137, 0.291, z, 0.019, 0.034, 0.014, mane);
    add(-0.151, 0.13, 0, 0.034, 0.145, 0.031, mane);
    for (const x of [-0.09, 0.097]) {
      for (const z of [-0.036, 0.036]) add(x, 0.062, z, 0.035, 0.124, 0.03, mane, Math.sign(x * z));
    }
    return parts;
  }
  add(0, 0.13, 0, 0.26, 0.13, 0.13, pale);
  add(0.15, 0.14, 0, 0.10, 0.10, 0.09, dark);
  if (cow) add(-0.045, 0.18, 0, 0.075, 0.035, 0.134, dark);
  else add(0.185, 0.20, 0, 0.055, 0.06, 0.055, '#bb493a');
  for (const x of cow ? [-0.085, 0.085] : [0]) {
    for (const z of [-0.042, 0.042]) {
      add(x, 0.043, z, 0.027, 0.086, 0.027, dark, Math.sign((cow ? x : 1) * z));
    }
  }
  return parts;
}

function randomEnclosurePoint(enclosure: Enclosure, inset: number, random: () => number): Position {
  return {
    x: enclosure.x + inset + random() * (enclosure.w - 2 * inset),
    z: enclosure.z + inset + random() * (enclosure.d - 2 * inset),
  };
}

function createAnimalGroup(enclosure: Enclosure, kind: AnimalKind, count: number): AnimalGroup {
  const movement = MOVEMENT[kind];
  const inset = movement.clearance;
  const random = seededRandom(enclosure.x * 73856093 + enclosure.z * 19349663);
  const animals: Animal[] = [];
  for (let i = 0; i < count; i++) {
    let position = randomEnclosurePoint(enclosure, inset, random);
    let bestSpacing = 0;
    // Sample open spots to scatter animals across the enclosure.
    for (let j = 0; animals.length && j < 12; j++) {
      const candidate = randomEnclosurePoint(enclosure, inset, random);
      const spacing = Math.min(...animals.map(animal => Math.hypot(animal.x - candidate.x, animal.z - candidate.z)));
      if (spacing <= bestSpacing) continue;
      position = candidate;
      bestSpacing = spacing;
    }
    const individual = seededRandom(random() * 2147483646);
    animals.push({
      ...position, parts: livestock(kind, i),
      heading: individual() * 2 * Math.PI, speed: movement.speed + movement.speedRange * individual(),
      wait: movement.startPause * individual(), target: randomEnclosurePoint(enclosure, inset, individual),
      random: individual, travelled: 0, stride: 0, walkBlend: 0, grazeBlend: 0,
    });
  }
  return { enclosure, kind, animals };
}

function walkAnimal(animal: Animal, group: AnimalGroup, dt: number): void {
  animal.stride = 0;
  if (animal.wait > 0) {
    animal.wait -= dt;
    return;
  }
  const movement = MOVEMENT[group.kind];
  const clearance = movement.clearance;
  const dx = animal.target.x - animal.x;
  const dz = animal.target.z - animal.z;
  const distance = Math.hypot(dx, dz);
  if (distance < 0.2 * movement.step) {
    animal.wait = movement.pause + movement.pauseRange * animal.random();
    animal.target = randomEnclosurePoint(group.enclosure, clearance, animal.random);
    return;
  }
  const wantedHeading = Math.atan2(-dz, dx);
  const turn = movement.turn * dt;
  animal.heading += THREE.MathUtils.clamp(angleDelta(animal.heading, wantedHeading), -turn, turn);
  const step = Math.min(distance, animal.speed * dt) * Math.max(0, Math.cos(angleDelta(animal.heading, wantedHeading)));
  if (step <= 0) return;
  const x = animal.x + dx / distance * step;
  const z = animal.z + dz / distance * step;
  if (group.animals.some(other => other !== animal && Math.hypot(other.x - x, other.z - z) < clearance)) {
    animal.target = randomEnclosurePoint(group.enclosure, clearance, animal.random);
    animal.wait = 0.3 + animal.random();
    return;
  }
  animal.x = x;
  animal.z = z;
  animal.travelled += step;
  animal.stride = Math.sin(animal.travelled * 2 * Math.PI / movement.step) * movement.stride;
}

export class FarmModels {
  readonly massing: Massing[] = [];
  readonly obstacles: Obstacle[] = [];
  private key = '';
  private ground?: HeightField | null;
  private animalGroups = new Map<string, AnimalGroup>();
  private animalMesh?: THREE.InstancedMesh;
  private grazingMeshes = new Map<LargeAnimalKind, GrazingAnimals>();
  private grazingModels = new Map<LargeAnimalKind, LargeAnimalModel>();
  private requestedModels = new Set<LargeAnimalKind>();
  private elapsed = 0;
  private lastAnimalUpdate = 0;

  constructor(private readonly parent: THREE.Group, private readonly onAnimalModelReady?: () => void) {}

  clear(): void {
    for (const batch of this.grazingMeshes.values()) batch.dispose();
    this.grazingMeshes.clear();
    for (const child of this.parent.children.filter(child => names.includes(child.name)) as THREE.Mesh[]) {
      child.removeFromParent();
      child.geometry.dispose();
      (child.material as THREE.Material).dispose();
      if (child instanceof THREE.InstancedMesh) child.dispose();
    }
    this.animalGroups = new Map();
    this.massing.length = 0;
    this.obstacles.length = 0;
    this.animalMesh = undefined;
    this.key = '';
  }

  update(dt: number): void {
    if (!this.animalMesh && !this.grazingMeshes.size) return;
    this.elapsed += dt;
    const step = this.elapsed - this.lastAnimalUpdate;
    if (step < 1 / 20) return;
    this.lastAnimalUpdate = this.elapsed;
    for (const group of this.animalGroups.values()) {
      for (const animal of group.animals) {
        const previousDistance = animal.travelled;
        walkAnimal(animal, group, Math.min(step, 0.1));
        if (group.kind !== 'chicken') {
          const walking = animal.travelled > previousDistance ? 1 : 0;
          const grazing = animal.wait > 1.1 ? 1 : 0;
          animal.walkBlend = THREE.MathUtils.lerp(animal.walkBlend, walking, 1 - Math.exp(-step * 9));
          animal.grazeBlend = THREE.MathUtils.lerp(animal.grazeBlend, grazing, 1 - Math.exp(-step * 2.8));
        }
      }
    }
    this.drawAnimals();
  }

  private drawAnimals(): void {
    const mesh = this.animalMesh;
    let index = 0;
    const indices = { cattle: 0, horse: 0 };
    const pose: AnimalPose = { x: 0, z: 0, y: 0, yaw: 0, cos: 1, sin: 0, stride: 0 };
    for (const group of this.animalGroups.values()) {
      for (const animal of group.animals) {
        pose.x = animal.x;
        pose.z = animal.z;
        pose.y = (this.ground?.heightAt(animal.x, animal.z) ?? 0) / CELL_SIZE;
        if (group.kind !== 'chicken') {
          const batch = this.grazingMeshes.get(group.kind);
          if (batch) {
            batch.setPose(indices[group.kind]++, pose.x, pose.y, pose.z, animal.heading,
              animal.travelled, animal.walkBlend, animal.grazeBlend);
            continue;
          }
        }
        if (!mesh) continue;
        pose.yaw = animal.heading;
        pose.cos = Math.cos(animal.heading);
        pose.sin = Math.sin(animal.heading);
        pose.stride = animal.stride;
        for (const part of animal.parts) writeBox(mesh, index++, part, pose);
      }
    }
    if (mesh) mesh.instanceMatrix.needsUpdate = true;
    for (const batch of this.grazingMeshes.values()) batch.finishUpdate();
  }

  rebuild(
    buildings: readonly PlacedBuilding[], grid: Grid | undefined, ground?: HeightField | null, season: CropSeason = 'spring',
  ): void {
    const farms = buildings.filter(b => b.type === BuildingType.ZONE_AGRICULTURE && b.farm);
    const byId = new Map(grid && farms.length ? buildings.map(b => [b.id, b]) : []);
    const sites = farms.map(b => ({
      b, farm: b.farm!,
      entrance: grid ? getFarmEntrance(grid, byId, b.position, b.farm!) : undefined,
    }));
    const key = JSON.stringify(sites.map(({ b, farm, entrance }) => [
      b.id, b.position, farm, b.developmentLevel, entrance, farm.use === 'crops' ? season : null,
    ]));
    if (key === this.key && ground === this.ground) return;
    const previousGroups = this.animalGroups;
    this.clear();
    this.key = key;
    this.ground = ground;
    if (!farms.length) return;

    const vertices: number[] = [];
    const colors: number[] = [];
    const solid: Box[] = [];
    const glass: Box[] = [];
    const silos: Box[] = [];
    const siloRoofs: Box[] = [];
    const heightAt = (x: number, z: number) => (ground?.heightAt(x, z) ?? 0) / CELL_SIZE;
    const surface = (x: number, z: number, w: number, d: number, color: string, lift = 0.004) => {
      tint.set(color);
      const nx = Math.ceil(w * 3), nz = Math.ceil(d * 3);
      const vertex = (px: number, pz: number) => {
        vertices.push(px * CELL_SIZE, (heightAt(px, pz) + lift) * CELL_SIZE, pz * CELL_SIZE);
        colors.push(tint.r, tint.g, tint.b);
      };
      for (let iz = 0; iz < nz; iz++) {
        const z0 = z + iz * d / nz, z1 = z + (iz + 1) * d / nz;
        for (let ix = 0; ix < nx; ix++) {
          const x0 = x + ix * w / nx, x1 = x + (ix + 1) * w / nx;
          vertex(x0, z0); vertex(x0, z1); vertex(x1, z0);
          vertex(x1, z0); vertex(x0, z1); vertex(x1, z1);
        }
      }
    };
    const shed = (x: number, z: number, w: number, d: number, h: number, walls: string, roof: string, glazed = false) => {
      const base = (ground?.padY({ x: x - w / 2, z: z - d / 2, w, d }) ?? 0) / CELL_SIZE;
      const foundation = Math.max(0.02, base - heightAt(x, z));
      solid.push({ x, z, y: base - foundation / 2, w, d, h: foundation, color: glazed ? '#6c7453' : '#9b8b78' });
      const body = { x, z, y: base + h / 2, w, d, h, color: walls };
      (glazed ? glass : solid).push(body);
      const rise = d * 0.24;
      const bounds = { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, base };
      this.obstacles.push({ ...bounds, top: h + rise });
      this.massing.push({
        ...bounds, wall: h, roof: rise, hip: false,
        color: tint.set(walls).getHex(), roofColor: tint.set(roof).getHex(), kind: 3, seed: 0, facade: 0,
      });
      for (const sign of [-1, 1]) {
        const panel = {
          x, z: z + sign * d / 4, y: base + h + rise / 2,
          w: w + 0.06, d: Math.hypot(d / 2, rise) + 0.025, h: 0.026,
          tilt: sign * Math.atan2(rise, d / 2), color: roof,
        };
        (glazed ? glass : solid).push(panel);
      }
      solid.push({ x, z, y: base + h + rise, w: w + 0.065, d: 0.03, h: 0.035, color: glazed ? '#dae5d0' : roof });
      if (glazed) {
        for (let xx = x - w / 2; xx <= x + w / 2 + 0.01; xx += w / Math.ceil(w / 0.35)) {
          for (const dz of [-d / 2, d / 2]) solid.push({
            x: xx, z: z + dz, y: base + h / 2, w: 0.022, h, d: 0.022, color: '#daebdd',
          });
        }
      } else {
        solid.push({ x, z: z + d / 2 + 0.013, y: base + h * 0.35, w: w * 0.32, d: 0.025, h: h * 0.70, color: '#ded1b4' });
        for (const offset of [-0.29, 0.29]) solid.push({
          x: x + w * offset, z: z + d / 2 + 0.015, y: base + h * 0.64, w: w * 0.11, d: 0.024, h: h * 0.20, color: '#333c40',
        });
      }
    };
    const fence = (x: number, z: number, w: number, d: number) => {
      const postHeight = 0.21 * FENCE_SCALE;
      const postWidth = 0.04 * FENCE_SCALE;
      const railWidth = 0.022 * FENCE_SCALE;
      const rail = (sx: number, sz: number, length: number, alongX: boolean) => {
        const steps = Math.ceil(length / (0.65 * CAR_SCALE));
        for (let i = 0; i < steps; i++) {
          const offset = i * length / steps;
          const span = length / steps;
          const px = sx + (alongX ? offset : 0), pz = sz + (alongX ? 0 : offset);
          const cx = px + (alongX ? span / 2 : 0), cz = pz + (alongX ? 0 : span / 2);
          solid.push({
            x: px, z: pz, y: heightAt(px, pz) + postHeight / 2,
            w: postWidth, h: postHeight, d: postWidth, color: '#ad9472',
          });
          for (const y of [0.075, 0.145]) solid.push({
            x: cx, z: cz, y: heightAt(cx, cz) + y * FENCE_SCALE, w: alongX ? span : railWidth,
            h: 0.025 * FENCE_SCALE, d: alongX ? railWidth : span, color: '#c5ad80',
          });
        }
      };
      rail(x, z, w, true); rail(x, z + d, w, true);
      rail(x, z, d, false); rail(x + w, z, d, false);
    };
    const populateEnclosure = (id: string, enclosure: Enclosure, kind: AnimalKind, count: number) => {
      const previous = previousGroups.get(id);
      const sameEnclosure = previous && previous.kind === kind && previous.animals.length === count
        && previous.enclosure.x === enclosure.x && previous.enclosure.z === enclosure.z
        && previous.enclosure.w === enclosure.w && previous.enclosure.d === enclosure.d;
      this.animalGroups.set(id, sameEnclosure ? previous : createAnimalGroup(enclosure, kind, count));
    };
    for (const { b, farm, entrance } of sites) {
      const { x, z } = b.position;
      const { w, d, use } = farm;
      const active = !!b.developmentLevel;
      const look = FIELD_LOOKS[season];
      const soil = use === 'crops' ? look.soil : (use === 'cattle' || use === 'horse') ? '#768c45' : '#796045';
      surface(x + 0.04, z + 0.04, w - 0.08, d - 0.08, active ? soil : '#a09563');
      const fieldColors = use === 'crops' ? look.rows : [FARM_USES[use].color];
      for (const [i, color] of fieldColors.entries()) {
        const depth = d / fieldColors.length;
        const cz = z + (i + 0.5) * depth;
        this.massing.push({
          x0: x + 0.08, x1: x + w - 0.08, z0: cz - depth / 2 + 0.04, z1: cz + depth / 2 - 0.04,
          base: heightAt(x + w / 2, cz), wall: 0.012, roof: 0.012, hip: false,
          color: tint.set(color).getHex(), roofColor: tint.getHex(), kind: 3, seed: 0, facade: 0,
        });
      }
      if (!active) continue;

      if (use === 'crops') {
        const horizontal = w >= d;
        const short = horizontal ? d : w;
        const rows = Math.floor((short - 0.65) / 0.23);
        const shades = look.rows;
        for (let i = 0; i < rows; i++) {
          const at = 0.30 + i * 0.23;
          const color = shades[(i + Math.floor(i / 5) + x + z) % shades.length];
          const [rx, rz, rw, rd] = horizontal ? [x + 0.35, z + at, w - 0.70, look.width]
            : [x + at, z + 0.35, look.width, d - 0.70];
          surface(rx, rz, rw, rd, color, look.height + 0.003 * (i % 3));
        }
        shed(x + 0.40, z + 0.40, 0.60, 0.48, 0.20, '#986a48', '#666762');
      } else if (use === 'greenhouse') {
        const rows = Math.max(2, Math.floor((d - 0.45) / 0.9));
        const rowDepth = (d - 0.65) / rows;
        for (let i = 0; i < rows; i++) {
          const cz = z + 0.325 + (i + 0.5) * rowDepth;
          surface(x + 0.45, cz - rowDepth * 0.24, w - 0.9, rowDepth * 0.48, '#799b46', 0.021);
          shed(x + w / 2, cz, w - 0.70, rowDepth * 0.7, 0.24, '#a1cbc7', '#b1dbd5', true);
        }
      } else if (use === 'cattle' || use === 'horse') {
        const horse = use === 'horse';
        shed(x + w * 0.26, z + 0.72, w * 0.41, 0.96, 0.45, horse ? '#90674b' : '#a04336', horse ? '#564038' : '#623a33');
        surface(x + 0.21, z + 1.55, w - 0.42, d - 1.80, '#829951', 0.013);
        const pasture = { x: x + 0.23, z: z + 1.57, w: w - 0.46, d: d - 1.82 };
        fence(pasture.x, pasture.z, pasture.w, pasture.d);
        const count = horse ? Math.min(14, Math.max(3, Math.floor(w * d / 7))) : Math.min(20, Math.max(4, Math.floor(w * d / 4)));
        populateEnclosure(b.id, pasture, use, count);
      } else {
        const rows = Math.max(1, Math.floor((d - 0.30) / 1.5));
        const rowDepth = (d - 0.45) / rows;
        for (let i = 0; i < rows; i++) {
          const cz = z + 0.35 + i * rowDepth;
          shed(x + w / 2, cz + 0.25, w - 0.8, 0.51, 0.24, '#e6d7b0', '#78635b');
          const sx = x + w - 0.23, sz = cz + 0.26;
          const sy = heightAt(sx, sz);
          silos.push({ x: sx, z: sz, y: sy + 0.16, w: 0.22, d: 0.22, h: 0.32, color: '#acaea7' });
          siloRoofs.push({ x: sx, z: sz, y: sy + 0.37, w: 0.24, d: 0.24, h: 0.10, color: '#848c8a' });
          const yard = Math.min(0.58, rowDepth - 0.66);
          surface(x + 0.46, cz + 0.58, w - 0.92, yard, '#ab956d', 0.012);
          fence(x + 0.46, cz + 0.58, w - 0.92, yard);
          populateEnclosure(`${b.id}/${i}`, { x: x + 0.46, z: cz + 0.58, w: w - 0.92, d: yard },
            'chicken', Math.min(9, w + 2));
        }
      }
      if (entrance) {
        const { x: gx, z: gz, dx, dz } = entrance;
        surface(gx - (dx > 0 ? 0.42 : dx === 0 ? 0.25 : 0), gz - (dz > 0 ? 0.42 : dz === 0 ? 0.25 : 0),
          dx ? 0.42 : 0.50, dz ? 0.42 : 0.50, '#c2a77e', 0.045);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    const land = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
    land.name = 'farm-ground';
    land.receiveShadow = true;
    this.parent.add(land);
    if (solid.length) this.parent.add(boxBatch('farm-structures', solid));
    if (glass.length) this.parent.add(boxBatch('farm-glass', glass, 0.60));
    if (silos.length) {
      this.parent.add(boxBatch('farm-silos', silos, 1, new THREE.CylinderGeometry(0.5, 0.5, 1, 10)));
      this.parent.add(boxBatch('farm-silo-roofs', siloRoofs, 1, new THREE.ConeGeometry(0.5, 1, 10)));
    }
    this.rebuildAnimalMeshes();
    if (typeof window === 'undefined') return;
    for (const { kind } of this.animalGroups.values()) {
      if (kind === 'chicken' || this.requestedModels.has(kind)) continue;
      this.requestedModels.add(kind);
      void loadLargeAnimal(kind).then(model => {
        if (!model) return;
        this.grazingModels.set(kind, model);
        if (![...this.animalGroups.values()].some(group => group.kind === kind)) return;
        this.rebuildAnimalMeshes();
        this.onAnimalModelReady?.();
      });
    }
  }

  private rebuildAnimalMeshes(): void {
    const old = this.animalMesh;
    const opacity = old ? (old.material as THREE.Material).opacity : 1;
    if (old) {
      old.removeFromParent();
      old.geometry.dispose();
      (old.material as THREE.Material).dispose();
      old.dispose();
      this.animalMesh = undefined;
    }
    for (const batch of this.grazingMeshes.values()) batch.dispose();
    this.grazingMeshes.clear();

    const groups = [...this.animalGroups.values()];
    for (const [kind, model] of this.grazingModels) {
      const count = groups.reduce((sum, group) => sum + (group.kind === kind ? group.animals.length : 0), 0);
      if (!count) continue;
      const batch = new GrazingAnimals(kind, model, count, opacity);
      this.grazingMeshes.set(kind, batch);
      this.parent.add(batch.mesh);
    }
    const boxes = groups.filter(group => group.kind === 'chicken' || !this.grazingModels.has(group.kind))
      .flatMap(group => group.animals.flatMap(animal => animal.parts));
    if (boxes.length) {
      this.animalMesh = boxBatch('farm-animals', boxes, opacity);
      this.animalMesh.frustumCulled = false;
      this.parent.add(this.animalMesh);
    }
    this.drawAnimals();
  }
}

export function isFarmModel(name: string): boolean {
  return names.includes(name);
}
