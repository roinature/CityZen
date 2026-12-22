import * as THREE from 'three';
import { BuildingType, CELL_SIZE, FARM_USES, getFarmEntrance, type CropSeason, type Grid, type HeightField, type PlacedBuilding } from '@cityzen/shared';

import { CAR_SCALE } from './CarScale.js';
import type { Massing } from './CityBuildings.js';
import type { Obstacle } from './explore/ObstacleMap.js';

interface Box {
  x: number; y: number; z: number;
  w: number; h: number; d: number;
  color: string;
  tilt?: number;
}

interface Animal {
  x: number;
  z: number;
  scale: number;
  parts: Box[];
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

const names = ['farm-ground', 'farm-structures', 'farm-silos', 'farm-silo-roofs', 'farm-glass', 'farm-animals'];
const transform = new THREE.Object3D();
const tint = new THREE.Color();

function writeBox(mesh: THREE.InstancedMesh, index: number, b: Box, dx = 0, dy = 0, dz = 0): void {
  transform.position.set((b.x + dx) * CELL_SIZE, (b.y + dy) * CELL_SIZE, (b.z + dz) * CELL_SIZE);
  transform.scale.set(b.w * CELL_SIZE, b.h * CELL_SIZE, b.d * CELL_SIZE);
  transform.rotation.x = b.tilt ?? 0;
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

export class FarmModels {
  readonly massing: Massing[] = [];
  readonly obstacles: Obstacle[] = [];
  private key = '';
  private ground?: HeightField | null;
  private animals: Animal[] = [];
  private animalMesh?: THREE.InstancedMesh;
  private elapsed = 0;
  private lastAnimalUpdate = 0;

  constructor(private readonly parent: THREE.Group) {}

  clear(): void {
    for (const child of this.parent.children.filter(child => names.includes(child.name)) as THREE.Mesh[]) {
      child.removeFromParent();
      child.geometry.dispose();
      (child.material as THREE.Material).dispose();
      if (child instanceof THREE.InstancedMesh) child.dispose();
    }
    this.animals = [];
    this.massing.length = 0;
    this.obstacles.length = 0;
    this.animalMesh = undefined;
    this.key = '';
  }

  update(dt: number): void {
    if (!this.animalMesh) return;
    this.elapsed += dt;
    if (this.elapsed - this.lastAnimalUpdate < 1 / 20) return;
    this.lastAnimalUpdate = this.elapsed;
    let index = 0;
    for (const [i, animal] of this.animals.entries()) {
      const phase = this.elapsed * 0.35 + i * 2.4;
      const dx = Math.sin(phase) * 0.13 * animal.scale;
      const dz = Math.cos(phase * 0.7) * 0.10 * animal.scale;
      const dy = ((this.ground?.heightAt(animal.x + dx, animal.z + dz) ?? 0)
        - (this.ground?.heightAt(animal.x, animal.z) ?? 0)) / CELL_SIZE;
      for (const part of animal.parts) writeBox(this.animalMesh, index++, part, dx, dy, dz);
    }
    this.animalMesh.instanceMatrix.needsUpdate = true;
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
    const animal = (x: number, z: number, cow: boolean, i: number) => {
      const y = heightAt(x, z);
      const scale = cow ? CAR_SCALE : CHICKEN_SCALE;
      const pale = cow ? '#e6dfc9' : i % 2 ? '#b67a52' : '#eee5cc';
      const dark = cow ? '#39312c' : pale;
      const parts: Box[] = [];
      const add = (dx: number, dy: number, dz: number, w: number, h: number, d: number, color: string) =>
        parts.push({ x: x + dx * scale, y: y + dy * scale, z: z + dz * scale, w: w * scale, h: h * scale, d: d * scale, color });
      add(0, 0.13, 0, 0.26, 0.13, 0.13, pale);
      add(0.15, 0.14, 0, 0.10, 0.10, 0.09, dark);
      if (cow) add(-0.045, 0.18, 0, 0.075, 0.035, 0.134, dark);
      else add(0.185, 0.20, 0, 0.055, 0.06, 0.055, '#bb493a');
      for (const dx of [-0.085, 0.085]) for (const dz of [-0.042, 0.042]) add(dx, 0.043, dz, 0.027, 0.086, 0.027, dark);
      this.animals.push({ x, z, scale, parts });
    };

    for (const { b, farm, entrance } of sites) {
      const { x, z } = b.position;
      const { w, d, use } = farm;
      const active = !!b.developmentLevel;
      const look = FIELD_LOOKS[season];
      const soil = use === 'crops' ? look.soil : use === 'cattle' ? '#768c45' : '#796045';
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
      } else if (use === 'cattle') {
        shed(x + w * 0.26, z + 0.72, w * 0.41, 0.96, 0.45, '#a04336', '#623a33');
        surface(x + 0.21, z + 1.55, w - 0.42, d - 1.80, '#829951', 0.013);
        fence(x + 0.23, z + 1.57, w - 0.46, d - 1.82);
        const count = Math.min(20, Math.max(4, Math.floor(w * d / 4)));
        for (let i = 0; i < count; i++) {
          animal(x + 0.6 + ((i * 0.618) % 1) * (w - 1.2), z + 1.95 + ((i * 0.381) % 1) * (d - 2.5), true, i);
        }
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
          for (let j = 0; j < Math.min(9, w + 2); j++) {
            animal(x + 0.70 + ((j * 0.618) % 1) * (w - 1.4), cz + 0.77 + 0.13 * (j % 2), false, j);
          }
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
    if (this.animals.length) {
      this.animalMesh = boxBatch('farm-animals', this.animals.flatMap(a => a.parts));
      this.animalMesh.frustumCulled = false;
      this.parent.add(this.animalMesh);
    }
  }
}

export function isFarmModel(name: string): boolean {
  return names.includes(name);
}
