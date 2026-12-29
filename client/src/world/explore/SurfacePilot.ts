import * as THREE from 'three';
import { CELL_METRES, UNITS_PER_METRE } from '@cityzen/shared';
import { createDeformation, type Deformation, type GroundStamp } from '../../vendor/groundsjs/reactive/index.js';

type GroundKind = 'ground' | 'road' | 'lot' | 'water' | 'steep' | 'outside';
const FIELD_SIZE_METRES = 36;

/** A moving GroundsJS contact field with marks drawn on CityZen's existing ground. */
export class SurfacePilot {
  private field: Deformation | null = null;
  private fieldOrigin: { x: number; z: number } | null = null;
  private cityId = '';
  private marks: Record<string, GroundStamp[]> = {};
  private saveTimer: number | undefined;
  private lastCar: { x: number; z: number } | null = null;
  private footSide: -1 | 1 = -1;
  private rain = 0;
  private readonly visuals: GroundContactMarks;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly storage: Storage,
    private readonly worldId: string,
    private readonly surfaceAt: (x: number, z: number) => GroundKind,
    private readonly onSidewalk: (x: number, z: number) => boolean,
    private readonly terrainAt: (x: number, z: number) => number,
  ) {
    this.visuals = new GroundContactMarks(scene, terrainAt);
  }

  private storageKey(): string { return `cityzen_surface_pilot_${this.worldId}_${this.cityId}`; }
  private cellKey(x: number, z: number): string { return `${x},${z}`; }
  private eligible(x: number, z: number): boolean {
    return this.surfaceAt(x, z) === 'ground' && !this.onSidewalk(x, z);
  }

  private switchCity(cityId: string): void {
    if (cityId === this.cityId) return;
    this.flush();
    this.release();
    this.cityId = cityId;
    try {
      const parsed: unknown = JSON.parse(this.storage.getItem(this.storageKey()) ?? '{}');
      this.marks = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, GroundStamp[]> : {};
    } catch { this.marks = {}; }
    this.visuals.changed();
  }

  private flush(): void {
    if (this.saveTimer !== undefined) globalThis.clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    if (!this.cityId) return;
    try { this.storage.setItem(this.storageKey(), JSON.stringify(this.marks)); } catch { /* storage may be disabled */ }
  }

  private release(): void {
    this.field?.dispose();
    this.field = null;
    this.fieldOrigin = null;
    this.visuals.hide();
    this.lastCar = null;
  }

  private ensure(cityId: string, x: number, z: number): Deformation {
    this.switchCity(cityId);
    const mx = x * CELL_METRES, mz = z * CELL_METRES;
    const origin = this.fieldOrigin;
    if (this.field && origin && Math.hypot(mx - origin.x, mz - origin.z) < FIELD_SIZE_METRES * 2.5) {
      this.field.move(mx, mz);
      return this.field;
    }
    this.field?.dispose();
    const ground = createDeformation({
      material: 'mud', quality: 'low', size: FIELD_SIZE_METRES, centre: [mx, mz],
      depth: 0.055, relief: 0, seed: 815,
      height: (px, pz) => this.terrainAt(px / CELL_METRES, pz / CELL_METRES) * CELL_METRES + 0.12,
    });
    this.field = ground;
    this.fieldOrigin = { x: mx, z: mz };
    const reach = FIELD_SIZE_METRES * 0.43;
    for (let cx = Math.floor((mx - reach) / CELL_METRES); cx <= Math.floor((mx + reach) / CELL_METRES); cx++) {
      for (let cz = Math.floor((mz - reach) / CELL_METRES); cz <= Math.floor((mz + reach) / CELL_METRES); cz++) {
        for (const mark of this.marks[this.cellKey(cx, cz)] ?? []) {
          if (Math.abs(mark.x - mx) < reach && Math.abs(mark.z - mz) < reach) ground.stamp(mark);
        }
      }
    }
    return ground;
  }

  private stamp(cityId: string, x: number, z: number, mark: GroundStamp): void {
    if (!this.eligible(x, z)) return;
    const ground = this.ensure(cityId, x, z);
    ground.stamp(mark);
    const key = this.cellKey(Math.floor(x), Math.floor(z));
    const marks = this.marks[key] ?? (this.marks[key] = []);
    marks.push(mark);
    if (marks.length > 400) marks.splice(0, marks.length - 400);
    this.visuals.changed();
    if (this.saveTimer === undefined) this.saveTimer = globalThis.setTimeout(() => this.flush(), 1000);
  }

  footstep(cityId: string, x: number, z: number, yaw: number, strength: number): boolean {
    if (!this.eligible(x, z)) return false;
    this.footSide = this.footSide === -1 ? 1 : -1;
    const side = this.footSide;
    const rightX = Math.sin(yaw), rightZ = Math.cos(yaw);
    this.stamp(cityId, x, z, {
      kind: 'foot', x: x * CELL_METRES + rightX * side * 0.12,
      z: z * CELL_METRES + rightZ * side * 0.12,
      dx: Math.cos(yaw), dz: -Math.sin(yaw), side,
      width: 0.115, length: 0.27, pressure: Math.min(1, strength * 0.8),
    });
    return true;
  }

  /** Return support displacement in CityZen units; never changes building or road heights. */
  heightAt(x: number, z: number, base: number): number {
    if (!this.field || !this.eligible(x, z)) return base;
    const sample = this.field.surfaceAt(x * CELL_METRES, z * CELL_METRES);
    return base + (sample.height - sample.undisturbed) * UNITS_PER_METRE;
  }

  gripAt(x: number, z: number): number {
    if (!this.eligible(x, z)) return 1;
    const wetGrip = this.field?.surfaceAt(x * CELL_METRES, z * CELL_METRES).grip ?? 0.38;
    return THREE.MathUtils.lerp(0.82, wetGrip, this.rain);
  }

  update(dt: number, cityId: string | null, player: { x: number; z: number; yaw: number; kind: string } | null, rain: number): void {
    this.rain = THREE.MathUtils.clamp(rain, 0, 1);
    if (!cityId || !player || (player.kind !== 'walk' && player.kind !== 'drive')) { this.release(); return; }
    this.switchCity(cityId);
    const ground = this.ensure(cityId, player.x, player.z);
    if (player.kind === 'drive') {
      const last = this.lastCar;
      const moved = last ? Math.hypot(player.x - last.x, player.z - last.z) * CELL_METRES : 0;
      if (moved > 0.35 && moved < 6) {
        const fx = Math.cos(player.yaw), fz = -Math.sin(player.yaw);
        const rx = Math.sin(player.yaw), rz = Math.cos(player.yaw);
        for (const axle of [-1.15, 1.15]) for (const side of [-1, 1]) {
          const x = player.x * CELL_METRES + fx * axle + rx * side * 0.74;
          const z = player.z * CELL_METRES + fz * axle + rz * side * 0.74;
          this.stamp(cityId, x / CELL_METRES, z / CELL_METRES, {
            kind: 'tyre', x, z, fromX: x - (player.x - last!.x) * CELL_METRES,
            fromZ: z - (player.z - last!.z) * CELL_METRES,
            dx: fx, dz: fz, width: 0.24, length: 0.36, pressure: 0.8, travel: moved,
          });
        }
      }
      this.lastCar = { x: player.x, z: player.z };
    } else this.lastCar = null;
    ground.step(Math.min(dt, 0.1));
    this.visuals.update(player.x, player.z, this.marks, (x, z) => this.eligible(x, z));
  }

  dispose(): void { this.flush(); this.release(); this.visuals.dispose(); }
  save(): void { this.flush(); }
}

const MAX_VISIBLE = 1024;

function markTexture(tyre: boolean): THREE.DataTexture {
  const size = 64, data = new Uint8Array(size * size * 4);
  for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) {
    const u = (x + .5) / size * 2 - 1, v = (z + .5) / size * 2 - 1;
    const shape = tyre
      ? Math.max(0, 1 - Math.pow(Math.abs(u), 8)) * Math.max(0, 1 - Math.pow(Math.abs(v), 8)) * (.83 + .17 * Math.sin(v * 38))
      : Math.max(
        .8 * Math.exp(-2.1 * Math.pow(u / .72, 4) - 1.4 * Math.pow((v + .47) / .53, 4)),
        Math.exp(-1.8 * Math.pow(u / .85, 4) - 1.5 * Math.pow((v - .32) / .69, 4)),
      );
    const i = (z * size + x) * 4;
    data[i] = 59; data[i + 1] = 39; data[i + 2] = 25;
    data[i + 3] = Math.round(shape * (tyre ? 128 : 174));
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function markMesh(tyre: boolean): THREE.InstancedMesh {
  const geometry = new THREE.PlaneGeometry(1, 1);
  geometry.rotateX(-Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({
    map: markTexture(tyre), transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, MAX_VISIBLE);
  mesh.name = tyre ? 'grounds-tyre-marks' : 'grounds-foot-marks';
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return mesh;
}

/** Draws only contacts, without a replacement terrain tile or a hard edge. */
export class GroundContactMarks {
  private readonly feet = markMesh(false);
  private readonly tyres = markMesh(true);
  private readonly position = new THREE.Vector3();
  private readonly rotation = new THREE.Quaternion();
  private readonly yawRotation = new THREE.Quaternion();
  private readonly scale = new THREE.Vector3();
  private readonly matrix = new THREE.Matrix4();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly normal = new THREE.Vector3();
  private lastX = NaN;
  private lastZ = NaN;
  private dirty = true;

  constructor(private readonly scene: THREE.Scene, private readonly terrainAt: (x: number, z: number) => number) {
    scene.add(this.feet, this.tyres);
  }

  changed(): void { this.dirty = true; }
  hide(): void { this.feet.count = this.tyres.count = 0; this.dirty = true; }

  private place(mesh: THREE.InstancedMesh, index: number, mark: GroundStamp): void {
    const tyre = mark.kind === 'tyre';
    const fromX = tyre ? mark.fromX ?? mark.x : mark.x;
    const fromZ = tyre ? mark.fromZ ?? mark.z : mark.z;
    const x = (mark.x + fromX) * .5 * UNITS_PER_METRE;
    const z = (mark.z + fromZ) * .5 * UNITS_PER_METRE;
    const dx = tyre ? mark.x - fromX : mark.dx ?? 0;
    const dz = tyre ? mark.z - fromZ : mark.dz ?? -1;
    this.position.set(x, this.terrainAt(x, z) + .003, z);
    const reach = .02;
    this.normal.set(
      this.terrainAt(x - reach, z) - this.terrainAt(x + reach, z),
      2 * reach,
      this.terrainAt(x, z - reach) - this.terrainAt(x, z + reach),
    ).normalize();
    this.rotation.setFromUnitVectors(this.up, this.normal);
    this.yawRotation.setFromAxisAngle(this.up, Math.atan2(-dx, -dz));
    this.rotation.multiply(this.yawRotation);
    this.scale.set((mark.width ?? (tyre ? .24 : .115)) * UNITS_PER_METRE, 1,
      (tyre ? Math.max(.25, Math.hypot(mark.x - fromX, mark.z - fromZ) + .08) : mark.length ?? .27) * UNITS_PER_METRE);
    this.matrix.compose(this.position, this.rotation, this.scale);
    mesh.setMatrixAt(index, this.matrix);
  }

  update(x: number, z: number, marks: Record<string, GroundStamp[]>, eligible: (x: number, z: number) => boolean): void {
    if (!this.dirty && Math.hypot(x - this.lastX, z - this.lastZ) < .5) return;
    this.dirty = false; this.lastX = x; this.lastZ = z;
    let feet = 0, tyres = 0;
    const cx = Math.floor(x), cz = Math.floor(z);
    for (let ix = cx - 3; ix <= cx + 3; ix++) for (let iz = cz - 3; iz <= cz + 3; iz++) {
      for (const mark of marks[`${ix},${iz}`] ?? []) {
        const px = mark.x / CELL_METRES, pz = mark.z / CELL_METRES;
        if (Math.hypot(px - x, pz - z) > 3 || !eligible(px, pz)) continue;
        if (mark.kind === 'tyre') {
          if (tyres < MAX_VISIBLE) this.place(this.tyres, tyres++, mark);
        } else if (feet < MAX_VISIBLE) this.place(this.feet, feet++, mark);
      }
    }
    this.feet.count = feet; this.tyres.count = tyres;
    this.feet.instanceMatrix.needsUpdate = this.tyres.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    for (const mesh of [this.feet, this.tyres]) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      const material = mesh.material as THREE.MeshBasicMaterial;
      material.map?.dispose(); material.dispose();
    }
  }
}
