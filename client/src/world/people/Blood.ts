import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { HUMAN_HEIGHT } from '../HumanScale.js';
import type { CrowdHit, Fallen } from './Crowd.js';

/** Most droplets in the air at once, and blood marks on the ground. */
const MAX_DROPS = 700;
const MAX_SPLATS = 600;
/** Gravity on a droplet, in cells/s² (the 10 m a cell cars drive by). */
const GRAVITY = 0.981;
/** A droplet's radius, in cells. */
const DROP_SIZE = 0.0016;
/** Seconds a mark stays on the ground, the last of them fading out. */
const SPLAT_SECONDS = 160;
const SPLAT_FADE = 40;
/** How wide a pool spreads under someone lying still, in cells, and how long it takes, in seconds. */
const POOL_SIZE = 0.11;
const POOL_SECONDS = 16;
/** A body skidding over the ground leaves a smear mark every this many cells. */
const SMEAR_STEP = 0.01;
/** Droplets a second shed by a body in flight. */
const TRAIL_RATE = 14;
/** Where the torso lies, from the feet, as a share of the body's height: the pool spreads from there. */
const TORSO = 0.47;

interface Drop { x: number; y: number; z: number; vx: number; vy: number; vz: number; size: number }
interface Splat {
  x: number; y: number; z: number;
  /** Turn about the up axis, and stretch along it (1 round, more a streak). */
  angle: number; stretch: number;
  /** Full width, how much of it is spread so far, and how fast it spreads (per second). */
  size: number; grown: number; growth: number;
  age: number;
  /** Which of the four shapes in the atlas. */
  shape: number;
}

/** Four irregular blood marks, one to each quarter of the texture: splashes with spatter, and a pool. */
function bloodAtlas(): THREE.CanvasTexture {
  const S = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S * 2;
  const c = canvas.getContext('2d')!;
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const blob = (x: number, y: number, r: number, alpha: number) => {
    const g = c.createRadialGradient(x, y, r * 0.2, x, y, r);
    g.addColorStop(0, `rgba(92,4,6,${alpha})`);
    g.addColorStop(0.7, `rgba(120,8,10,${alpha})`);
    g.addColorStop(1, 'rgba(120,8,10,0)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  };
  for (let k = 0; k < 4; k++) {
    const ox = (k % 2) * S, oy = Math.floor(k / 2) * S;
    const cx = ox + S / 2, cy = oy + S / 2;
    c.save();
    c.beginPath();
    c.rect(ox, oy, S, S);
    c.clip();
    if (k === 3) {
      // A pool: lobes run together round a dark middle.
      for (let i = 0; i < 14; i++) {
        const a = rand() * Math.PI * 2, d = rand() * S * 0.2;
        blob(cx + Math.cos(a) * d, cy + Math.sin(a) * d, S * (0.14 + rand() * 0.14), 0.95);
      }
      blob(cx, cy, S * 0.3, 1);
    } else {
      // A splash: a core, a few runs out from it, and spatter round.
      blob(cx, cy, S * (0.16 + k * 0.03), 1);
      for (let i = 0; i < 6 + k * 2; i++) {
        const a = rand() * Math.PI * 2, d = S * (0.08 + rand() * 0.14);
        blob(cx + Math.cos(a) * d, cy + Math.sin(a) * d, S * (0.05 + rand() * 0.08), 0.95);
      }
      for (let i = 0; i < 18; i++) {
        const a = rand() * Math.PI * 2, d = S * (0.22 + rand() * 0.24);
        blob(cx + Math.cos(a) * d, cy + Math.sin(a) * d, S * (0.01 + rand() * 0.025), 0.9);
      }
    }
    c.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Blood where people are knocked down: a spray of droplets from the hit, more
 * shed while they fly, a smear where they skid, and a pool spreading under
 * them as they lie. The marks dry away in time.
 */
export class Blood {
  readonly group = new THREE.Group();
  private drops: Drop[] = [];
  private splats: Splat[] = [];
  private next = 0;
  private dropMesh: THREE.InstancedMesh;
  private splatMesh: THREE.InstancedMesh;
  /** Per mark: atlas offset (u, v) and opacity. */
  private splatInfo: THREE.InstancedBufferAttribute;
  /** What each knocked down person has left so far: their pool, the last smear, and trail droplets owed. */
  private marks = new WeakMap<Fallen, { pool?: Splat; sx: number; sz: number; owed: number }>();
  private transform = new THREE.Object3D();

  /** `ground` is the height (in world units) of whatever lies at a point (in cells). */
  constructor(private ground: (x: number, z: number) => number) {
    this.group.name = 'blood';
    this.dropMesh = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 0),
      new THREE.MeshStandardMaterial({ color: 0x5a0306, roughness: 0.25, metalness: 0 }),
      MAX_DROPS,
    );
    this.dropMesh.name = 'blood-drops';
    this.dropMesh.frustumCulled = false;
    this.dropMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.dropMesh.count = 0;

    const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.splatInfo = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPLATS * 3), 3);
    this.splatInfo.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('splatInfo', this.splatInfo);
    const material = new THREE.MeshStandardMaterial({
      transparent: true, depthWrite: false, roughness: 0.22, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    });
    material.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 splatInfo;\nvarying float vSplatAlpha;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv = vMapUv * 0.5 + splatInfo.xy;\n#endif\nvSplatAlpha = splatInfo.z;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vSplatAlpha;')
        .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a *= vSplatAlpha;');
    };
    material.customProgramCacheKey = () => 'blood-splats';
    this.splatMesh = new THREE.InstancedMesh(geometry, material, MAX_SPLATS);
    this.splatMesh.name = 'blood-splats';
    this.splatMesh.frustumCulled = false;
    this.splatMesh.receiveShadow = true;
    this.splatMesh.renderOrder = -1;
    this.splatMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.splatMesh.count = 0;
    this.group.add(this.splatMesh, this.dropMesh);
  }

  update(dt: number, hits: readonly CrowdHit[], fallen: readonly Fallen[]): void {
    for (const hit of hits) this.spray(hit);
    for (const f of fallen) this.bleed(f, dt);
    this.moveDrops(dt);
    this.draw(dt);
  }

  /** The burst off a hit: thrown on the way the person went, and up. */
  private spray(hit: CrowdHit): void {
    const n = Math.round(14 + 36 * hit.strength);
    const y = this.ground(hit.x, hit.z) / CELL_SIZE + HUMAN_HEIGHT * 0.55;
    for (let i = 0; i < n; i++) {
      const push = hit.speed * (0.25 + Math.random() * 0.9);
      const spread = 0.08 + hit.strength * 0.25;
      this.drop(
        hit.x, y + (Math.random() - 0.5) * HUMAN_HEIGHT * 0.4, hit.z,
        hit.dx * push + (Math.random() - 0.5) * spread,
        0.1 + Math.random() * (0.25 + hit.strength * 0.5),
        hit.dz * push + (Math.random() - 0.5) * spread,
      );
    }
    // A splash where they stood.
    this.splat(hit.x + hit.dx * 0.02, hit.z + hit.dz * 0.02, 0.05 + 0.04 * hit.strength, Math.atan2(hit.dz, hit.dx), 1.6, Math.floor(Math.random() * 3));
  }

  private drop(x: number, y: number, z: number, vx: number, vy: number, vz: number): void {
    if (this.drops.length >= MAX_DROPS) this.drops.shift();
    this.drops.push({ x, y, z, vx, vy, vz, size: DROP_SIZE * (0.5 + Math.random()) });
  }

  /** Drops shed in flight, a smear while skidding, and the pool once they lie still. */
  private bleed(f: Fallen, dt: number): void {
    let mark = this.marks.get(f);
    if (!mark) this.marks.set(f, mark = { sx: f.x, sz: f.z, owed: 0 });
    const dx = -f.fx, dz = -f.fz;
    if (f.y > 0) {
      mark.owed += dt * TRAIL_RATE;
      const y = this.ground(f.x, f.z) / CELL_SIZE + f.y + HUMAN_HEIGHT * 0.5 * f.scale;
      for (; mark.owed >= 1; mark.owed--) {
        this.drop(f.x, y, f.z, f.vx * 0.6 + (Math.random() - 0.5) * 0.1, f.vy * 0.5 + Math.random() * 0.1, f.vz * 0.6 + (Math.random() - 0.5) * 0.1);
      }
      mark.sx = f.x;
      mark.sz = f.z;
      return;
    }
    const moved = Math.hypot(f.x - mark.sx, f.z - mark.sz);
    if (moved >= SMEAR_STEP) {
      // Smeared the way they slid, centred on where the body drags.
      const along = HUMAN_HEIGHT * TORSO * f.scale * Math.min(1, f.fall / 1.2);
      this.splat(f.x + dx * along, f.z + dz * along, 0.025 + Math.random() * 0.015, Math.atan2(f.z - mark.sz, f.x - mark.sx), 2.4, Math.floor(Math.random() * 3), 0.6);
      mark.sx = f.x;
      mark.sz = f.z;
    }
    if (!mark.pool && f.still >= 0) {
      const along = HUMAN_HEIGHT * TORSO * f.scale;
      mark.pool = this.splat(f.x + dx * along, f.z + dz * along, POOL_SIZE * (0.75 + Math.random() * 0.5), Math.random() * Math.PI * 2, 1.25, 3, 1 / POOL_SECONDS);
      mark.pool.grown = 0.05;
    }
  }

  /** A mark on the ground; `growth` per second spreads it from small to full size (≥ 1 puts it down at once). */
  private splat(x: number, z: number, size: number, angle: number, stretch: number, shape: number, growth = 12): Splat {
    const s: Splat = {
      x, z, y: this.ground(x, z) / CELL_SIZE, angle, stretch, size, grown: 0.35, growth, age: 0, shape,
    };
    if (this.splats.length < MAX_SPLATS) this.splats.push(s);
    else this.splats[this.next = (this.next + 1) % MAX_SPLATS] = s;
    return s;
  }

  private moveDrops(dt: number): void {
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.vy -= GRAVITY * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      const floor = this.ground(d.x, d.z) / CELL_SIZE;
      if (d.y > floor) continue;
      // Landed: a spot, stretched the way it was going.
      const v = Math.hypot(d.vx, d.vz);
      this.splat(d.x, d.z, d.size * (4 + Math.random() * 4), Math.atan2(d.vz, d.vx), 1 + Math.min(2, v * 3), Math.floor(Math.random() * 3));
      this.drops.splice(i, 1);
    }
  }

  private draw(dt: number): void {
    const t = this.transform;
    for (let i = 0; i < this.drops.length; i++) {
      const d = this.drops[i];
      t.position.set(d.x * CELL_SIZE, d.y * CELL_SIZE, d.z * CELL_SIZE);
      t.rotation.set(0, 0, 0);
      // Drawn out along their fall.
      t.scale.set(d.size, d.size * (1 + Math.min(1.5, Math.abs(d.vy) * 3)), d.size).multiplyScalar(CELL_SIZE);
      t.updateMatrix();
      this.dropMesh.setMatrixAt(i, t.matrix);
    }
    this.dropMesh.count = this.drops.length;
    this.dropMesh.instanceMatrix.needsUpdate = true;

    const info = this.splatInfo.array as Float32Array;
    let n = 0;
    for (let i = 0; i < this.splats.length; i++) {
      const s = this.splats[i];
      s.age += dt;
      if (s.age > SPLAT_SECONDS) continue;
      s.grown = Math.min(1, s.grown + s.growth * dt);
      // Spreads quickly at first, then creeps.
      const spread = 1 - (1 - s.grown) ** 2;
      const size = s.size * spread * CELL_SIZE;
      t.position.set(s.x * CELL_SIZE, s.y * CELL_SIZE + 0.0015, s.z * CELL_SIZE);
      t.rotation.set(0, -s.angle, 0);
      t.scale.set(size * s.stretch, 1, size);
      t.updateMatrix();
      this.splatMesh.setMatrixAt(n, t.matrix);
      info[n * 3] = (s.shape % 2) * 0.5;
      // The canvas is drawn top down; textures read bottom up.
      info[n * 3 + 1] = s.shape < 2 ? 0.5 : 0;
      info[n * 3 + 2] = Math.min(1, (SPLAT_SECONDS - s.age) / SPLAT_FADE) * 0.92;
      n++;
    }
    if (n < this.splats.length) {
      // Dried away: forget them.
      this.splats = this.splats.filter(s => s.age <= SPLAT_SECONDS);
      this.next = this.splats.length - 1;
    }
    const material = this.splatMesh.material as THREE.MeshStandardMaterial;
    if (n && !material.map) {
      // Painted on first use: no canvas until there is blood to show.
      material.map = bloodAtlas();
      material.needsUpdate = true;
    }
    this.splatMesh.count = n;
    this.splatMesh.instanceMatrix.needsUpdate = true;
    this.splatInfo.clearUpdateRanges();
    this.splatInfo.addUpdateRange(0, n * 3);
    this.splatInfo.needsUpdate = true;
  }

  /** Hides it all (the town went distant). */
  hide(): void {
    this.dropMesh.count = 0;
    this.splatMesh.count = 0;
  }

  clear(): void {
    this.drops = [];
    this.splats = [];
    this.next = 0;
    this.hide();
  }

  dispose(): void {
    this.dropMesh.geometry.dispose();
    (this.dropMesh.material as THREE.Material).dispose();
    this.dropMesh.dispose();
    this.splatMesh.geometry.dispose();
    const material = this.splatMesh.material as THREE.MeshStandardMaterial;
    material.map?.dispose();
    material.dispose();
    this.splatMesh.dispose();
  }
}
