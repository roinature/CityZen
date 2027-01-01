import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { damageVehicle } from '../CarDamage.js';
import { HUMAN_HEIGHT } from '../HumanScale.js';
import { bodyExtents } from '../VehicleExtents.js';
import { GUN_SPECS, scatter, traceShot, type ShotCar, type ShotPerson, type ShotScene, type Vec3 } from './Ballistics.js';
import type { ExploreWorld } from './ExploreWorld.js';
import { formatCash, type GunShape } from './PlayerWallet.js';

/** Someone out walking, as the crowd keeps them. */
export interface GunWalker {
  readonly x: number;
  readonly z: number;
  readonly scale: number;
  /** 0 inside a door, 1 out on the street. */
  readonly presence: number;
  /** Children are left out of every target list. */
  readonly child?: boolean;
}

/** The people a bullet can find, and what becomes of one it does. */
export interface GunTargets {
  people(): readonly GunWalker[];
  /** `walker` is hit by a bullet going the way of the unit vector (dx, dz). */
  shoot(walker: GunWalker, dx: number, dz: number, power: number): boolean;
}

/** A person's half width as a bullet meets them, in cells. */
const BODY_RADIUS = 0.024;
/** How much a bullet dents a car, as the change of speed of a knock that would do the same, at full power. */
const CAR_DENT = 0.14;
const TRACER_SECONDS = 0.07;
const FLASH_SECONDS = 0.05;
const PUFF_SECONDS = 0.4;
const CASH_PRIZE_CHANCE = 0.25;
const CASH_PRIZE_AMOUNTS = [25, 50, 75, 100];
const CASH_PRIZE_SECONDS = 1.25;
const CASH_PRIZE_RISE = 0.12;
const TRACERS = 24;
const PUFFS = 32;

interface Tracer { mesh: THREE.Mesh; material: THREE.MeshBasicMaterial; age: number }
interface Puff { sprite: THREE.Sprite; material: THREE.SpriteMaterial; age: number; size: number; rise: number; life?: number; velocity?: THREE.Vector3; opacity?: number }
interface CashPrize { sprite: THREE.Sprite; age: number; startY: number }

/** A soft round dot, for flashes, sparks and dust. */
function dotTexture(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const glow = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  glow.addColorStop(0, 'rgba(255,255,255,1)');
  glow.addColorStop(0.4, 'rgba(255,255,255,0.6)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

/**
 * The shots of the explorer's gun: finds what each bullet meets, and draws
 * its streak, the flash at the muzzle and what flies off where it lands.
 */
export class Gunfire {
  readonly group = new THREE.Group();
  targets: GunTargets | null = null;
  /** Told of each shot, for its sound: 0 a light pistol, 1 a shotgun. */
  onShot: ((weight: number) => void) | null = null;
  /** Told each time a bullet brings someone down. */
  onVictim: (() => void) | null = null;
  /** Credits a cash prize for a successful player shot. */
  onCashPrize: ((amount: number) => void) | null = null;
  private dot = dotTexture();
  private streak = new THREE.BoxGeometry(1, 1, 1).translate(0.5, 0, 0);
  private tracers: Tracer[] = [];
  private puffs: Puff[] = [];
  private cashPrizes: CashPrize[] = [];
  private nextTracer = 0;
  private nextPuff = 0;
  private flash: Puff;
  private vehicleLight = new THREE.PointLight(0xffc278, 0, .8, 2);
  private vehicleLightAge = Infinity;
  private heights = new WeakMap<THREE.Object3D, number>();

  constructor() {
    this.group.name = 'gunfire';
    this.vehicleLight.name = 'cannon-muzzle-light';
    this.group.add(this.vehicleLight);
    for (let i = 0; i < TRACERS; i++) {
      const material = new THREE.MeshBasicMaterial({ color: 0xffe9a8, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
      const mesh = new THREE.Mesh(this.streak, material);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.tracers.push({ mesh, material, age: Infinity });
      this.group.add(mesh);
    }
    const puff = (): Puff => {
      const material = new THREE.SpriteMaterial({ map: this.dot, transparent: true, opacity: 0, depthWrite: false });
      const sprite = new THREE.Sprite(material);
      sprite.visible = false;
      this.group.add(sprite);
      return { sprite, material, age: Infinity, size: 0, rise: 0 };
    };
    for (let i = 0; i < PUFFS; i++) this.puffs.push(puff());
    this.flash = puff();
    this.flash.material.blending = THREE.AdditiveBlending;
    this.flash.material.color.set(0xffc46b);
  }

  /** How tall a vehicle stands, in world units; measured once. */
  private heightOf(mesh: THREE.Object3D): number {
    let height = this.heights.get(mesh);
    if (height === undefined) {
      const box = new THREE.Box3().setFromObject(mesh);
      height = THREE.MathUtils.clamp(box.isEmpty() ? 0.13 : box.max.y - box.min.y, 0.08, 0.45);
      this.heights.set(mesh, height);
    }
    return height;
  }

  /**
   * Fires `gun` once. The bullets go along `direction` from `eye` (both in
   * world units; the camera's line through the crosshair), starting `from`
   * along it, past the one who shoots. Their streaks are drawn from `muzzle`.
   */
  /** Builds a Ballistics ShotScene centered on `origin` within `reach` cells for gunfire and laser sight raycasts. */
  buildScene(origin: Vec3, reach: number, world: ExploreWorld, exclude?: THREE.Object3D): {
    scene: ShotScene;
    traffic: ReturnType<ExploreWorld['traffic']['getCars']>;
    walkers: GunWalker[];
  } {
    const near = (x: number, z: number) => Math.abs(x - origin.x) < reach && Math.abs(z - origin.z) < reach;
    const traffic = world.traffic.getCars().filter(car => car.mesh !== exclude && near(car.x, car.z));
    const cars: ShotCar[] = traffic.map(car => ({
      x: car.x, z: car.z, yaw: car.yaw, ...bodyExtents(car.mesh),
      base: world.groundY(car.x, car.z), height: this.heightOf(car.mesh),
    }));
    const walkers = (this.targets?.people() ?? []).filter(w => w.presence >= 0.5 && near(w.x, w.z));
    const people: ShotPerson[] = walkers.map(w => ({
      x: w.x, z: w.z, base: world.groundY(w.x, w.z), height: HUMAN_HEIGHT * w.scale, radius: BODY_RADIUS,
    }));
    const scene: ShotScene = {
      ground: (x: number, z: number) => world.groundY(x, z),
      solid: (x: number, y: number, z: number) => world.obstacles.hits(x, z, 0.004, y, y),
      cars, people,
    };
    return { scene, traffic, walkers };
  }

  fire(gun: GunShape, muzzle: THREE.Vector3, eye: THREE.Vector3, direction: THREE.Vector3, from: number, world: ExploreWorld, spreadOverride?: number, vehicle?: { owner: THREE.Object3D; range: number; power: number }): void {
    const spec = vehicle ? { ...GUN_SPECS[gun], range: vehicle.range, power: vehicle.power } : GUN_SPECS[gun];
    const origin: Vec3 = { x: eye.x / CELL_SIZE, y: eye.y, z: eye.z / CELL_SIZE };
    const reach = from + spec.range + 1;
    const { scene, traffic, walkers } = this.buildScene(origin, reach, world, vehicle?.owner);
    const people = scene.people as ShotPerson[];
    const spread = spreadOverride ?? spec.spread;
    const end = new THREE.Vector3();
    for (let i = 0; i < spec.pellets; i++) {
      const way = scatter(direction, spread, Math.random);
      const hit = traceShot(origin, way, from, from + spec.range, scene);
      end.set((origin.x + way.x * hit.distance) * CELL_SIZE, origin.y + way.y * hit.distance, (origin.z + way.z * hit.distance) * CELL_SIZE);
      this.streakTo(muzzle, end);
      const flat = Math.hypot(way.x, way.z) || 1;
      if (hit.kind === 'person') {
        if (this.targets?.shoot(walkers[hit.index], way.x / flat, way.z / flat, spec.power)) {
          this.onVictim?.();
          this.tryCashPrize(people[hit.index]);
        }
        // Down already: the rest of a shotgun's pellets fly on past.
        people[hit.index].x = Infinity;
      } else if (hit.kind === 'car') {
        const car = traffic[hit.index];
        damageVehicle(car.mesh, end.x / CELL_SIZE, end.z / CELL_SIZE, way.x / flat, way.z / flat, CAR_DENT * spec.power, CELL_SIZE);
        this.puff(end, 0xffd27a, 0.018, 0, true);
      } else if (hit.kind !== 'none') {
        this.puff(end, hit.kind === 'ground' ? 0x8f8574 : 0xb9b4aa, 0.03, 0.05, false);
      }
    }
    const f = this.flash;
    f.age = 0;
    f.size = 0.02 + 0.02 * spec.power;
    f.sprite.position.copy(muzzle);
    f.material.rotation = Math.random() * Math.PI;
    this.onShot?.(gun === 'shotgun' ? 1 : gun === 'sniper' ? 0.9 : gun === 'rifle' || gun === 'hk416' ? 0.7 : gun === 'revolver' ? 0.5 : gun === 'smg' ? 0.2 : 0.1);
  }

  vehicleFlash(at: THREE.Vector3, size: number, direction = new THREE.Vector3(1, 0, 0)): void {
    const forward = direction.clone().normalize();
    const side = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
    // A short bright core followed by orange gas farther along the barrel axis.
    for (let i = 0; i < 3; i++) {
      this.puff(at.clone().addScaledVector(forward, i * .028), i === 0 ? 0xfff0bb : 0xffa33d, size * (1 - i * .22), 0, true, { life: .065 + i * .012 });
    }
    // Smoke detaches into world space, drifting out of the muzzle and rising after the flash fades.
    for (let i = 0; i < 7; i++) {
      const drift = forward.clone().multiplyScalar(.065 + i * .014).addScaledVector(side, (Math.random() - .5) * .035);
      const atSmoke = at.clone().addScaledVector(forward, .012 + i * .011).addScaledVector(side, (Math.random() - .5) * .02);
      this.puff(atSmoke, i < 3 ? 0x99998e : 0x777a72, .042 + i * .008, .045 + i * .006, false, { life: .85 + i * .07, velocity: drift, opacity: .48 });
    }
    this.vehicleLight.position.copy(at).addScaledVector(forward, .015);
    this.vehicleLight.intensity = 1;
    this.vehicleLightAge = 0;
  }

  /** Shell impact: a short flash, rising smoke and local blast damage, blocked by solid walls. */
  vehicleBlast(at: THREE.Vector3, world: ExploreWorld, owner: THREE.Object3D, struck?: THREE.Object3D): void {
    this.puff(at, 0xfff1ba, .38, 0, true);
    for (let i = 0; i < 14; i++) {
      const angle = i * Math.PI * 2 / 14;
      this.puff(at.clone().add(new THREE.Vector3(Math.cos(angle) * .06, .03, Math.sin(angle) * .06)), i < 5 ? 0xff7b21 : 0x514b43, .18 + Math.random() * .18, .16, i < 5, {
        life: i < 5 ? .24 : 1.8, opacity: i < 5 ? .9 : .6,
        velocity: new THREE.Vector3(Math.cos(angle) * .2, .12 + Math.random() * .16, Math.sin(angle) * .2),
      });
    }
    const radius = .75;
    const origin = { x: at.x / CELL_SIZE, y: at.y + .025, z: at.z / CELL_SIZE };
    const visible = (x: number, y: number, z: number) => {
      const delta = new THREE.Vector3(x - origin.x, y - origin.y, z - origin.z), length = delta.length();
      if (length < .04) return true;
      const hit = traceShot(origin, delta.normalize(), .015, Math.max(.015, length - .025), {
        ground: (x, z) => world.groundY(x, z), solid: (x, y, z) => world.obstacles.hits(x, z, .002, y, y), cars: [], people: [],
      });
      return hit.kind === 'none';
    };
    for (const car of world.traffic.getCars()) {
      if (car.mesh === owner) continue;
      const dx = car.x - origin.x, dz = car.z - origin.z, length = Math.hypot(dx, dz);
      const extents = bodyExtents(car.mesh);
      const edge = Math.max(0, length - Math.max(extents.halfLength, extents.halfWidth));
      const height = this.heightOf(car.mesh), base = world.groundY(car.x, car.z);
      const vertical = Math.max(base - at.y, 0, at.y - base - height) / CELL_SIZE;
      const distance = Math.hypot(edge, vertical);
      const direct = car.mesh === struck;
      if (!direct && (distance >= radius || !visible(car.x, base + height * .5, car.z))) continue;
      const power = direct ? 1 : 1 - distance / radius, ux = dx / (length || 1), uz = dz / (length || 1);
      damageVehicle(car.mesh, origin.x, origin.z, ux, uz, (direct ? 2.5 : 1.5) * power, CELL_SIZE);
      world.traffic.knock?.(car, ux * .65 * power, uz * .65 * power, .15 * power, 0, 0);
    }
    for (const person of this.targets?.people() ?? []) {
      if (person.presence < .5 || person.child) continue;
      const dx = person.x - origin.x, dz = person.z - origin.z, length = Math.hypot(dx, dz);
      if (length > radius || !visible(person.x, world.groundY(person.x, person.z) + HUMAN_HEIGHT * person.scale * .5, person.z)) continue;
      if (this.targets?.shoot(person, dx / (length || 1), dz / (length || 1), 1 - length / radius)) this.onVictim?.();
    }
    world.crowd?.startle(origin.x, origin.z, 5);
    world.onCrash?.(1);
  }

  /** Someone else's shot, from `muzzle` to `end` (world units): its streak, flash and bang. */
  shotFrom(muzzle: THREE.Vector3, end: THREE.Vector3, struck: boolean): void {
    this.streakTo(muzzle, end);
    this.puff(muzzle, 0xffc46b, 0.022, 0, true);
    if (!struck) this.puff(end, 0xb9b4aa, 0.03, 0.05, false);
    this.onShot?.(0.1);
  }

  /**
   * Executes a close-range melee strike (bare-hands punch or baseball bat swing)
   * from `(x, z)` along unit `(dirX, dirZ)`. Knocks back pedestrians/officers in
   * the forward arc and dents nearby cars; returns true if a target was struck.
   */
  melee(kind: 'fists' | 'bat', x: number, z: number, dirX: number, dirZ: number, world: ExploreWorld, power: number): boolean {
    const reach = kind === 'bat' ? 0.36 : 0.24;
    const minDot = kind === 'bat' ? 0.2 : 0.35;
    let struck = false;

    // Hit pedestrians & police officers in the forward strike arc.
    const walkers = (this.targets?.people() ?? []).filter(w => w.presence >= 0.5);
    let hits = 0;
    const maxHits = kind === 'bat' ? 3 : 1;
    for (const w of walkers) {
      if (hits >= maxHits) break;
      const dx = w.x - x, dz = w.z - z;
      const dist = Math.hypot(dx, dz);
      if (dist > reach || dist < 1e-6) continue;
      const dot = (dx * dirX + dz * dirZ) / dist;
      if (dot < minDot) continue;
      if (this.targets?.shoot(w, dx / dist, dz / dist, power)) {
        this.onVictim?.();
        struck = true;
        hits++;
        const impact = new THREE.Vector3(w.x * CELL_SIZE, world.groundY(w.x, w.z) + HUMAN_HEIGHT * w.scale * 0.65, w.z * CELL_SIZE);
        this.puff(impact, kind === 'bat' ? 0xffe0a8 : 0xe8e2d8, kind === 'bat' ? 0.045 : 0.03, 0.04, kind === 'bat');
      }
    }

    // Strike nearby parked/moving vehicles (dents hood/door with a thud).
    if (!struck) {
      for (const car of world.traffic.getCars()) {
        const dx = car.x - x, dz = car.z - z;
        const extents = bodyExtents(car.mesh);
        const carReach = reach + Math.max(extents.halfLength, extents.halfWidth);
        const dist = Math.hypot(dx, dz);
        if (dist > carReach || dist < 1e-6) continue;
        const dot = (dx * dirX + dz * dirZ) / dist;
        if (dot < minDot) continue;
        const hitX = x + dirX * Math.min(dist, reach);
        const hitZ = z + dirZ * Math.min(dist, reach);
        damageVehicle(car.mesh, hitX, hitZ, dirX, dirZ, CAR_DENT * power * (kind === 'bat' ? 1.35 : 0.6), CELL_SIZE);
        const impact = new THREE.Vector3(hitX * CELL_SIZE, world.groundY(hitX, hitZ) + 0.08, hitZ * CELL_SIZE);
        this.puff(impact, 0xffd27a, kind === 'bat' ? 0.032 : 0.02, 0.02, true);
        struck = true;
        break;
      }
    }

    if (struck) world.onCrash?.(kind === 'bat' ? 0.45 : 0.25);
    return struck;
  }

  private streakTo(from: THREE.Vector3, to: THREE.Vector3): void {
    const t = this.tracers[this.nextTracer];
    this.nextTracer = (this.nextTracer + 1) % TRACERS;
    const length = from.distanceTo(to);
    if (length < 1e-4) return;
    t.age = 0;
    t.mesh.position.copy(from);
    t.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), to.clone().sub(from).divideScalar(length));
    t.mesh.scale.set(length, 0.0022, 0.0022);
  }

  private puff(at: THREE.Vector3, color: number, size: number, rise: number, glow: boolean, options: { life?: number; velocity?: THREE.Vector3; opacity?: number } = {}): void {
    const p = this.puffs[this.nextPuff];
    this.nextPuff = (this.nextPuff + 1) % PUFFS;
    p.age = 0;
    p.size = size;
    p.rise = rise;
    p.life = options.life;
    p.velocity = options.velocity?.clone();
    p.opacity = options.opacity;
    p.sprite.position.copy(at);
    p.sprite.renderOrder = glow ? 2 : 0;
    p.material.color.set(color);
    p.material.blending = glow ? THREE.AdditiveBlending : THREE.NormalBlending;
    p.material.needsUpdate = true;
  }

  private tryCashPrize(person: ShotPerson): void {
    if (!this.onCashPrize || Math.random() >= CASH_PRIZE_CHANCE) return;
    const amount = CASH_PRIZE_AMOUNTS[Math.floor(Math.random() * CASH_PRIZE_AMOUNTS.length)];
    this.onCashPrize(amount);

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 80;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.font = 'bold 58px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 9;
    ctx.strokeStyle = '#123321';
    ctx.fillStyle = '#afff9e';
    const label = `+${formatCash(amount)}`;
    ctx.strokeText(label, 128, 42);
    ctx.fillText(label, 128, 42);

    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, toneMapped: false });
    const sprite = new THREE.Sprite(material);
    const startY = person.base + person.height + 0.015;
    sprite.position.set(person.x * CELL_SIZE, startY, person.z * CELL_SIZE);
    sprite.scale.set(0.16, 0.05, 1);
    this.group.add(sprite);
    this.cashPrizes.push({ sprite, age: 0, startY });
  }

  private removeCashPrize(index: number): void {
    const { sprite } = this.cashPrizes[index];
    sprite.removeFromParent();
    sprite.material.map?.dispose();
    sprite.material.dispose();
    this.cashPrizes.splice(index, 1);
  }

  update(dt: number): void {
    dt = Math.max(0, dt);
    if (this.vehicleLightAge !== Infinity) {
      this.vehicleLightAge += dt;
      const left = Math.max(0, 1 - this.vehicleLightAge / .065);
      this.vehicleLight.intensity = left * left;
      if (!left) this.vehicleLightAge = Infinity;
    }
    for (let i = this.cashPrizes.length - 1; i >= 0; i--) {
      const prize = this.cashPrizes[i];
      prize.age += dt;
      const progress = prize.age / CASH_PRIZE_SECONDS;
      if (progress >= 1) {
        this.removeCashPrize(i);
        continue;
      }
      prize.sprite.position.y = prize.startY + CASH_PRIZE_RISE * (1 - (1 - progress) ** 2);
      prize.sprite.material.opacity = Math.min(1, (1 - progress) / 0.4);
    }
    for (const t of this.tracers) {
      if (t.age === Infinity) continue;
      t.age += dt;
      const left = 1 - t.age / TRACER_SECONDS;
      t.mesh.visible = left > 0;
      t.material.opacity = Math.max(0, left) * 0.85;
      if (left <= 0) t.age = Infinity;
    }
    for (const p of this.puffs) {
      if (p.age === Infinity) continue;
      p.age += dt;
      const u = p.age / (p.life ?? (p.rise ? PUFF_SECONDS : PUFF_SECONDS * 0.4));
      p.sprite.visible = u < 1;
      p.sprite.scale.setScalar(p.size * (0.6 + 1.6 * u));
      p.sprite.position.y += p.rise * dt;
      if (p.velocity) p.sprite.position.addScaledVector(p.velocity, dt);
      p.material.opacity = Math.max(0, 1 - u) * (p.opacity ?? (p.rise ? 0.6 : 1));
      if (u >= 1) p.age = Infinity;
    }
    const f = this.flash;
    if (f.age !== Infinity) {
      f.age += dt;
      // Drawn for at least one frame, however long that frame took.
      const lit = f.age - dt < FLASH_SECONDS;
      f.sprite.visible = lit;
      f.sprite.scale.setScalar(f.size);
      f.material.opacity = lit ? 1 : 0;
      if (!lit) f.age = Infinity;
    }
  }

  /** Puts out whatever is still in the air, as when the trip ends. */
  clear(): void {
    this.vehicleLight.intensity = 0;
    this.vehicleLightAge = Infinity;
    for (let i = this.cashPrizes.length - 1; i >= 0; i--) this.removeCashPrize(i);
    for (const t of this.tracers) { t.age = Infinity; t.mesh.visible = false; }
    for (const p of [...this.puffs, this.flash]) { p.age = Infinity; p.sprite.visible = false; }
  }
}
