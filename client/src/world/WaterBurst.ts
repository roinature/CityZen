import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';

/**
 * Water gushing from a broken fire hydrant: a jet that climbs a few metres,
 * breaks into spray and rains back down, with mist drifting off it and a
 * puddle spreading on the ground around it. It runs until the hydrant is
 * put back.
 */

/** Most droplets and mist puffs in the air at once, over every burst. */
const MAX_DROPS = 5000;
const MAX_MIST = 600;
/** Gravity, cells/s², at the 10 m a cell cars drive by. */
const GRAVITY = 0.981;
/** How fast the jet leaves the pipe, cells/s: about 4 m up. */
const JET_SPEED = 0.9;
/** Droplets and mist puffs a second, per burst. */
const DROP_RATE = 900;
const MIST_RATE = 80;
/** Where the jet leaves the broken stump, above the foot, in cells. */
const STUMP = 0.025;
/** How wide the puddle gets, in cells, and how long it takes, in seconds. */
const PUDDLE_SIZE = 0.2;
const PUDDLE_SECONDS = 25;
/** Rings and spokes of the puddle, which follows the ground (the kerb). */
const RINGS = 5;
const SPOKES = 28;

interface Burst {
  key: string;
  /** Where it stands, in cells, and the height of its foot, in world units. */
  x: number;
  z: number;
  base: number;
  /** The way the broken jet leans (unit), and how far. */
  lx: number;
  lz: number;
  lean: number;
  age: number;
  /** Droplets and puffs owed from the last frame. */
  dropDebt: number;
  mistDebt: number;
  puddle: THREE.Mesh;
}

/** A soft round spot, built in memory so no canvas is needed. */
function spot(size: number, edge: number): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2);
      const a = r >= 1 ? 0 : r < edge ? 1 : 1 - (r - edge) / (1 - edge);
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(255 * a * a);
    }
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.needsUpdate = true;
  return texture;
}

/** One kind of particle: positions, velocities, colour with alpha, and the time each has left. */
class Particles {
  readonly points: THREE.Points;
  readonly pos: Float32Array;
  readonly vel: Float32Array;
  readonly col: Float32Array;
  readonly life: Float32Array;
  readonly span: Float32Array;
  readonly floor: Float32Array;
  count = 0;

  constructor(readonly max: number, material: THREE.PointsMaterial) {
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.life = new Float32Array(max);
    this.span = new Float32Array(max);
    this.floor = new Float32Array(max);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    geometry.setDrawRange(0, 0);
    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
  }

  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, floor: number): void {
    if (this.count >= this.max) return;
    const i = this.count++;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.life[i] = this.span[i] = life;
    this.floor[i] = floor;
  }

  /** Drops particle `i`, moving the last one into its place. */
  kill(i: number): void {
    const last = --this.count;
    if (i === last) return;
    this.pos.copyWithin(i * 3, last * 3, last * 3 + 3);
    this.vel.copyWithin(i * 3, last * 3, last * 3 + 3);
    this.life[i] = this.life[last];
    this.span[i] = this.span[last];
    this.floor[i] = this.floor[last];
  }

  upload(): void {
    const geometry = this.points.geometry;
    geometry.setDrawRange(0, this.count);
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.color.needsUpdate = true;
  }

  clear(): void {
    this.count = 0;
    this.upload();
  }
}

/** Every hydrant gushing in a town. */
export class WaterBursts {
  readonly group = new THREE.Group();
  private bursts: Burst[] = [];
  private drops: Particles;
  private mist: Particles;
  private puddleMaterial: THREE.MeshStandardMaterial;

  /** `ground` is the height (world units) of the ground at a point (in cells). */
  constructor(private ground: (x: number, z: number) => number) {
    this.group.name = 'water-bursts';
    this.drops = new Particles(MAX_DROPS, new THREE.PointsMaterial({
      size: 0.013 * CELL_SIZE, map: spot(16, 0.35), vertexColors: true, transparent: true,
      depthWrite: false, color: 0xc4dcea, sizeAttenuation: true,
    }));
    this.mist = new Particles(MAX_MIST, new THREE.PointsMaterial({
      size: 0.06 * CELL_SIZE, map: spot(32, 0), vertexColors: true, transparent: true,
      depthWrite: false, color: 0xeef6fb, sizeAttenuation: true,
    }));
    this.puddleMaterial = new THREE.MeshStandardMaterial({
      color: 0x2c3a44, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.55,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.group.add(this.drops.points, this.mist.points);
  }

  /** A hydrant broke at (x, z), cells, its foot at `base`; the jet leans a little along (dx, dz). */
  start(key: string, x: number, z: number, base: number, dx: number, dz: number): void {
    if (this.bursts.some(b => b.key === key)) return;
    const index: number[] = [];
    // The middle, then rings of spokes.
    for (let s = 0; s < SPOKES; s++) index.push(0, 1 + ((s + 1) % SPOKES), 1 + s);
    for (let r = 1; r < RINGS; r++) {
      for (let s = 0; s < SPOKES; s++) {
        const a = 1 + (r - 1) * SPOKES + s, b = 1 + (r - 1) * SPOKES + (s + 1) % SPOKES;
        const c = a + SPOKES, d = b + SPOKES;
        index.push(a, b, d, a, d, c);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array((1 + RINGS * SPOKES) * 3), 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array((1 + RINGS * SPOKES) * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geometry.setIndex(index);
    const puddle = new THREE.Mesh(geometry, this.puddleMaterial);
    puddle.receiveShadow = true;
    puddle.frustumCulled = false;
    puddle.renderOrder = 1;
    this.group.add(puddle);
    this.bursts.push({
      key, x, z, base, lx: dx, lz: dz, lean: 0.05 + 0.1 * Math.random(), age: 0, dropDebt: 0, mistDebt: 0, puddle,
    });
  }

  /** The hydrant was put back: the water stops. */
  stop(key: string): void {
    const i = this.bursts.findIndex(b => b.key === key);
    if (i < 0) return;
    const [b] = this.bursts.splice(i, 1);
    this.group.remove(b.puddle);
    b.puddle.geometry.dispose();
  }

  isGushing(key: string): boolean {
    return this.bursts.some(b => b.key === key);
  }

  /** Distance, in cells, from (x, z) to the nearest gushing hydrant; Infinity if none. */
  nearest(x: number, z: number): number {
    let best = Infinity;
    for (const b of this.bursts) best = Math.min(best, Math.hypot(b.x - x, b.z - z));
    return best;
  }

  update(dt: number): void {
    for (const b of this.bursts) {
      b.age += dt;
      this.emit(b, dt);
      this.spread(b);
    }
    this.fly(dt);
  }

  private emit(b: Burst, dt: number): void {
    const ox = b.x * CELL_SIZE, oz = b.z * CELL_SIZE, oy = b.base + STUMP * CELL_SIZE;
    // It surges in the first moments, then gushes steadily, throbbing a little.
    const surge = 1 + 0.25 * Math.exp(-b.age * 1.5) + 0.06 * Math.sin(b.age * 9) + 0.04 * Math.sin(b.age * 23);
    const speed = JET_SPEED * surge * CELL_SIZE;
    b.dropDebt += DROP_RATE * dt;
    for (; b.dropDebt >= 1; b.dropDebt--) {
      // Most of it climbs in the column; some sprays wide off the broken pipe.
      const wide = Math.random() < 0.2;
      const up = speed * (wide ? 0.45 + 0.35 * Math.random() : 0.85 + 0.15 * Math.random());
      const a = Math.random() * Math.PI * 2;
      const out = speed * (wide ? 0.2 + 0.25 * Math.random() : 0.04 * Math.random() + 0.02);
      const vx = Math.cos(a) * out + b.lx * b.lean * speed;
      const vz = Math.sin(a) * out + b.lz * b.lean * speed;
      this.drops.spawn(ox, oy, oz, vx, up, vz, 4, b.base);
    }
    b.mistDebt += MIST_RATE * dt;
    for (; b.mistDebt >= 1; b.mistDebt--) {
      // Spray off the top of the jet and off the splash at its foot.
      const h = Math.random() < 0.6 ? 0.25 + 0.2 * Math.random() : 0.02 * Math.random();
      const a = Math.random() * Math.PI * 2, r = (0.02 + 0.05 * Math.random()) * CELL_SIZE;
      this.mist.spawn(
        ox + Math.cos(a) * r + b.lx * b.lean * h * CELL_SIZE, b.base + h * CELL_SIZE, oz + Math.sin(a) * r + b.lz * b.lean * h * CELL_SIZE,
        Math.cos(a) * 0.04 * CELL_SIZE, 0.02 * CELL_SIZE, Math.sin(a) * 0.04 * CELL_SIZE,
        1.2 + Math.random() * 1.2, b.base,
      );
    }
  }

  private fly(dt: number): void {
    const g = GRAVITY * CELL_SIZE;
    const d = this.drops;
    for (let i = d.count - 1; i >= 0; i--) {
      const k = i * 3;
      d.vel[k + 1] -= g * dt;
      // A little air drag, so the spray hangs at the top.
      const drag = 1 - 0.35 * dt;
      d.vel[k] *= drag;
      d.vel[k + 2] *= drag;
      d.pos[k] += d.vel[k] * dt;
      d.pos[k + 1] += d.vel[k + 1] * dt;
      d.pos[k + 2] += d.vel[k + 2] * dt;
      d.life[i] -= dt;
      if (d.pos[k + 1] <= d.floor[i] || d.life[i] <= 0) {
        // Some of what lands splashes back up as a little spray.
        if (d.pos[k + 1] <= d.floor[i] && Math.random() < 0.06) {
          const a = Math.random() * Math.PI * 2;
          this.mist.spawn(d.pos[k], d.floor[i] + 0.005 * CELL_SIZE, d.pos[k + 2], Math.cos(a) * 0.05 * CELL_SIZE, 0.04 * CELL_SIZE, Math.sin(a) * 0.05 * CELL_SIZE, 0.6, d.floor[i]);
        }
        d.kill(i);
        continue;
      }
      const c = i * 4;
      // Fresh water in the column is clear and bright; the falling spray thins out.
      const falling = d.vel[k + 1] < 0;
      d.col[c] = d.col[c + 1] = d.col[c + 2] = 1;
      d.col[c + 3] = falling ? 0.6 : 0.95;
    }
    const m = this.mist;
    for (let i = m.count - 1; i >= 0; i--) {
      const k = i * 3;
      m.life[i] -= dt;
      if (m.life[i] <= 0) {
        m.kill(i);
        continue;
      }
      m.pos[k] += m.vel[k] * dt;
      m.pos[k + 1] = Math.max(m.floor[i], m.pos[k + 1] + m.vel[k + 1] * dt);
      m.pos[k + 2] += m.vel[k + 2] * dt;
      const t = m.life[i] / m.span[i];
      const c = i * 4;
      m.col[c] = m.col[c + 1] = m.col[c + 2] = 1;
      // Fades in quickly, then thins away.
      m.col[c + 3] = 0.35 * Math.min(1, (1 - t) * 6) * t;
    }
    d.upload();
    m.upload();
  }

  /** The puddle widens, following the ground (down the kerb onto the road). */
  private spread(b: Burst): void {
    const radius = PUDDLE_SIZE * Math.min(1, Math.sqrt(0.02 + b.age / PUDDLE_SECONDS));
    const pos = b.puddle.geometry.attributes.position as THREE.BufferAttribute;
    const lift = 0.002 * CELL_SIZE;
    pos.setXYZ(0, b.x * CELL_SIZE, this.ground(b.x, b.z) + lift, b.z * CELL_SIZE);
    for (let r = 1; r <= RINGS; r++) {
      for (let s = 0; s < SPOKES; s++) {
        const a = (s / SPOKES) * Math.PI * 2;
        // A ragged edge, not a perfect disc.
        const wobble = r === RINGS ? 0.8 + 0.2 * Math.sin(a * 3 + b.lean * 40) * Math.cos(a * 5) : 1;
        const rr = (radius * r) / RINGS * wobble;
        const x = b.x + Math.cos(a) * rr, z = b.z + Math.sin(a) * rr;
        pos.setXYZ(1 + (r - 1) * SPOKES + s, x * CELL_SIZE, this.ground(x, z) + lift, z * CELL_SIZE);
      }
    }
    pos.needsUpdate = true;
  }

  /** Every hydrant stops (the town was cleared). */
  clear(): void {
    for (const b of [...this.bursts]) this.stop(b.key);
    this.drops.clear();
    this.mist.clear();
  }
}
