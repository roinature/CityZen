import * as THREE from 'three';
import { CELL_METRES, UNITS_PER_METRE } from '@cityzen/shared';
import { createReactiveGround, type GroundStamp, type ReactiveGround } from '../../vendor/groundsjs/reactive/index.js';

type GroundKind = 'ground' | 'road' | 'lot' | 'water' | 'steep' | 'outside';
type Patch = { cityId: string; x: number; z: number; ground: ReactiveGround; root: THREE.Group };

/** A bounded, local pilot: one detailed mud cell follows the explorer. City terrain stays authoritative. */
export class SurfacePilot {
  private patch: Patch | null = null;
  private cityId = '';
  private marks: Record<string, GroundStamp[]> = {};
  private saveTimer: number | undefined;
  private lastCar: { x: number; z: number } | null = null;
  private footSide: -1 | 1 = -1;
  private rain = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly storage: Storage,
    private readonly worldId: string,
    private readonly surfaceAt: (x: number, z: number) => GroundKind,
    private readonly onSidewalk: (x: number, z: number) => boolean,
    private readonly terrainAt: (x: number, z: number) => number,
  ) {}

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
  }

  private flush(): void {
    if (this.saveTimer !== undefined) globalThis.clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    if (!this.cityId) return;
    try { this.storage.setItem(this.storageKey(), JSON.stringify(this.marks)); } catch { /* storage may be disabled */ }
  }

  private release(): void {
    this.patch?.ground.dispose();
    this.patch?.root.removeFromParent();
    this.patch = null;
    this.lastCar = null;
  }

  private ensure(cityId: string, x: number, z: number): ReactiveGround | null {
    this.switchCity(cityId);
    const cx = Math.floor(x), cz = Math.floor(z);
    if (!this.eligible(x, z)) return null;
    if (this.patch?.x === cx && this.patch.z === cz) return this.patch.ground;
    this.release();
    const centreX = (cx + 0.5) * CELL_METRES, centreZ = (cz + 0.5) * CELL_METRES;
    const ground = createReactiveGround({
      material: 'mud', quality: 'low', size: CELL_METRES, centre: [centreX, centreZ],
      depth: 0.055, relief: 0, seed: 815,
      height: (mx, mz) => this.terrainAt(mx / CELL_METRES, mz / CELL_METRES) * CELL_METRES + 0.12,
    });
    // The library draws a wide distant apron. Clip it to this one unbuilt cell.
    // Its chart is in metres while CityZen renders each 12 m cell as one unit.
    const material = ground.mesh.material;
    material.uniforms.cityBounds = { value: new THREE.Vector4(cx * CELL_METRES + 0.03, cz * CELL_METRES + 0.03, (cx + 1) * CELL_METRES - 0.03, (cz + 1) * CELL_METRES - 0.03) };
    material.uniforms.cityRain = { value: this.rain };
    material.fragmentShader = material.fragmentShader
      .replace('uniform int soil, debugView;', 'uniform int soil, debugView;\nuniform vec4 cityBounds;\nuniform float cityRain;')
      .replace('vec3 eye = normalize(cameraPosition - vAt);', 'vec3 eye = normalize(cameraPosition * 12. - vAt);')
      .replace('vec2 p = vAt.xz;', 'vec2 p = vAt.xz;\n  if (p.x < cityBounds.x || p.y < cityBounds.y || p.x > cityBounds.z || p.y > cityBounds.w) discard;')
      .replace('colour *= 1. - .21 * scuff;', 'colour *= (1. - .21 * scuff) * (1. - .22 * cityRain);');
    material.needsUpdate = true;
    const root = new THREE.Group();
    root.scale.setScalar(UNITS_PER_METRE);
    root.add(ground.group);
    this.scene.add(root);
    this.patch = { cityId, x: cx, z: cz, ground, root };
    for (const mark of this.marks[this.cellKey(cx, cz)] ?? []) ground.stamp(mark);
    ground.update();
    return ground;
  }

  private stamp(cityId: string, x: number, z: number, mark: GroundStamp): void {
    const ground = this.ensure(cityId, x, z);
    if (!ground || !ground.stamp(mark)) return;
    const key = this.cellKey(Math.floor(x), Math.floor(z));
    const marks = this.marks[key] ?? (this.marks[key] = []);
    marks.push(mark);
    if (marks.length > 400) marks.splice(0, marks.length - 400);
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
    const patch = this.patch;
    if (!patch || Math.floor(x) !== patch.x || Math.floor(z) !== patch.z || !this.eligible(x, z)) return base;
    const sample = patch.ground.surfaceAt(x * CELL_METRES, z * CELL_METRES);
    return base + (sample.height - sample.undisturbed) * UNITS_PER_METRE;
  }

  gripAt(x: number, z: number): number {
    const patch = this.patch;
    if (!patch || Math.floor(x) !== patch.x || Math.floor(z) !== patch.z || !this.eligible(x, z)) return 1;
    const wetGrip = patch.ground.surfaceAt(x * CELL_METRES, z * CELL_METRES).grip;
    return THREE.MathUtils.lerp(0.82, wetGrip, this.rain);
  }

  update(dt: number, cityId: string | null, player: { x: number; z: number; yaw: number; kind: string } | null, rain: number, sun: THREE.Vector3): void {
    this.rain = THREE.MathUtils.clamp(rain, 0, 1);
    if (!cityId || !player) { this.release(); return; }
    this.switchCity(cityId);
    if (this.eligible(player.x, player.z)) this.ensure(cityId, player.x, player.z);
    else if (this.patch && Math.hypot(player.x - this.patch.x - 0.5, player.z - this.patch.z - 0.5) > 1.5) this.release();
    const ground = this.patch?.ground;
    if (!ground) return;
    ground.setSun(sun);
    ground.mesh.material.uniforms.cityRain.value = this.rain;
    if (player.kind === 'drive' && this.eligible(player.x, player.z)) {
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
    ground.update();
  }

  dispose(): void { this.flush(); this.release(); }
  save(): void { this.flush(); }
}
