/** Police officers on foot after the explorer: how they run, shoot and make an arrest. Distances in cells, speeds in cells/s. */

/** Faster than a walk (0.19), slower than a run (0.55): running gets away, walking does not. */
export const OFFICER_SPEED = 0.42;
/** From this many stars the officers shoot; below it they only run in to make the arrest. */
export const SHOOT_STARS = 2;
/** How far off they open fire, and the seconds between one officer's shots. */
const FIRE_RANGE = 4;
const FIRE_SECONDS: readonly [number, number] = [1.1, 1.7];
/** Health a bullet takes, of 100. */
const BULLET_DAMAGE = 12;
/** How near an officer gets before stopping, how near makes an arrest, and the seconds it takes. */
const STAND_OFF = 0.16;
const ARREST_REACH = 0.24;
const ARREST_SECONDS = 1.2;
/** Faster than this the explorer cannot be grabbed. */
const ARREST_SPEED = 0.3;
/** Seconds an officer who was shot lies there, and seconds one called off takes to be gone. */
const DOWN_SECONDS = 30;
const LEAVE_SECONDS = 20;
/** Seconds after the last hit before health comes back, and how fast (per second). */
const HEAL_AFTER = 6;
const HEAL_RATE = 4;
export const FULL_HEALTH = 100;
export const MAX_ARMOR = 100;
/** Most officers out at once. */
export const MAX_OFFICERS = 6;
/** Minimum center-to-center spacing between pursuing officers, in cells. */
const OFFICER_MIN_SEP = 0.10;
/** Officer body radius for vehicle impacts, in cells. */
const OFFICER_HIT_RADIUS = 0.035;
/** Minimum vehicle speed (cells/s) to knock down a pursuing officer. */
const OFFICER_HIT_SPEED = 0.11;

export interface Officer {
  readonly id: number;
  x: number;
  z: number;
  /** Facing, as the travellers' yaw: 0 along +x, turning towards -z. */
  yaw: number;
  /** Shown standing (for a bullet to find) and full size. */
  readonly scale: number;
  presence: number;
  state: 'chase' | 'leave' | 'down';
  /** Cells covered in the last step, for the gait. */
  moved: number;
  /** The gun is up: the explorer is in range and in sight. */
  aiming: boolean;
  /** Seconds until the next shot, and seconds in this state. */
  cooldown: number;
  age: number;
  /** Which side they go round an obstacle by: 1 or -1. */
  detour: number;
  detouring: boolean;
  /** Where they got out, to go back to. */
  homeX: number;
  homeZ: number;
}

export interface PursuitWorld {
  /** Whether someone on foot cannot stand here. */
  blocked(x: number, z: number): boolean;
  /** Whether nothing stands between two points at chest height. */
  sight(ax: number, az: number, bx: number, bz: number): boolean;
}

export interface Quarry {
  x: number;
  z: number;
  speed: number;
  stars: number;
  /** Out where the police can get at them: not indoors, in the air or out on the water. */
  reachable: boolean;
  /** Share of a bullet's harm that gets through: 1 on foot, less inside a car. */
  exposure: number;
}

export interface PursuitTick {
  /** Shots fired in this step: who fired, and whether it hit. */
  shots: { officer: Officer; hit: boolean }[];
  arrested: boolean;
  /** Health ran out just now. */
  wasted: boolean;
}

export class Pursuit {
  readonly officers: Officer[] = [];
  health = FULL_HEALTH;
  armor = 0;
  private ids = 0;
  private held = 0;
  private sinceHit = Infinity;

  constructor(private random: () => number = Math.random) {}

  /** Officers on their feet and after the explorer. */
  get chasing(): number {
    return this.officers.filter(o => o.state === 'chase').length;
  }

  /** An officer gets out at (x, z). Null when enough are out already. */
  spawn(x: number, z: number, yaw: number): Officer | null {
    if (this.officers.filter(o => o.state !== 'down').length >= MAX_OFFICERS) return null;
    const officer: Officer = {
      id: ++this.ids, x, z, yaw, scale: 1.1, presence: 1, state: 'chase', moved: 0, aiming: false,
      cooldown: FIRE_SECONDS[0] * (0.5 + this.random()), age: 0, detour: this.random() < 0.5 ? 1 : -1, detouring: false, homeX: x, homeZ: z,
    };
    this.officers.push(officer);
    return officer;
  }

  /** Restores health from a usable item (medkit, bandage, energy drink). Returns actual HP restored. */
  heal(amount: number): number {
    if (!(amount > 0)) return 0;
    const before = this.health;
    this.health = Math.min(FULL_HEALTH, before + amount);
    return this.health - before;
  }

  /** Apply damage directly to health. Returns true on the hit that empties the meter. */
  damage(amount: number): boolean {
    if (!(amount > 0) || this.health <= 0) return false;
    this.health = Math.max(0, this.health - amount);
    this.sinceHit = 0;
    return this.health === 0;
  }

  /** Adds ballistic armor from a Kevlar vest. Returns actual armor added. */
  addArmor(amount: number): number {
    if (!(amount > 0)) return 0;
    const before = this.armor;
    this.armor = Math.min(MAX_ARMOR, before + amount);
    return this.armor - before;
  }

  /** A driven vehicle strikes any active officers overlapping its box(es), knocking them down. */
  hitByVehicle(
    boxes: readonly { x: number; z: number; yaw: number; halfLength: number; halfWidth: number }[],
    vx: number,
    vz: number,
    world?: PursuitWorld,
  ): Officer[] {
    const speed = Math.hypot(vx, vz);
    if (speed < OFFICER_HIT_SPEED || !boxes.length) return [];
    const dirX = vx / speed, dirZ = vz / speed;
    const struck: Officer[] = [];
    for (const o of this.officers) {
      if (o.state === 'down') continue;
      let hit = false;
      for (const box of boxes) {
        const c = Math.cos(box.yaw), s = Math.sin(box.yaw);
        const dx = o.x - box.x, dz = o.z - box.z;
        const along = dx * c - dz * s;
        const across = dx * s + dz * c;
        if (Math.abs(along) <= box.halfLength + OFFICER_HIT_RADIUS && Math.abs(across) <= box.halfWidth + OFFICER_HIT_RADIUS) {
          hit = true;
          break;
        }
      }
      if (!hit) continue;
      o.state = 'down';
      o.presence = 0;
      o.age = o.moved = 0;
      o.aiming = false;
      const push = Math.min(0.24, 0.08 + speed * 0.16);
      for (let step = 1; step <= 4; step++) {
        const tx = o.x + dirX * (push / 4), tz = o.z + dirZ * (push / 4);
        if (world?.blocked(tx, tz)) break;
        o.x = tx;
        o.z = tz;
      }
      struck.push(o);
    }
    return struck;
  }

  /** Keeps active officers from stacking on top of each other. */
  private separateOfficers(world: PursuitWorld): void {
    const active = this.officers.filter(o => o.state !== 'down');
    if (active.length < 2) return;
    for (let i = 0; i < active.length; i++) {
      const a = active[i];
      for (let j = i + 1; j < active.length; j++) {
        const b = active[j];
        const dx = b.x - a.x, dz = b.z - a.z;
        const dist = Math.hypot(dx, dz);
        if (dist >= OFFICER_MIN_SEP) continue;
        const angle = dist > 1e-6 ? Math.atan2(dz, dx) : ((a.id * 2.39996 + b.id) % (Math.PI * 2));
        const nx = dist > 1e-6 ? dx / dist : Math.cos(angle);
        const nz = dist > 1e-6 ? dz / dist : Math.sin(angle);
        const push = (OFFICER_MIN_SEP - dist) * 0.5;
        const ax = a.x - nx * push, az = a.z - nz * push;
        const bx = b.x + nx * push, bz = b.z + nz * push;
        if (!world.blocked(ax, az)) { a.x = ax; a.z = az; }
        if (!world.blocked(bx, bz)) { b.x = bx; b.z = bz; }
      }
    }
  }

  /** A bullet brings this officer down. False if they were down already, or are not one of ours. */
  shoot(officer: unknown): boolean {
    const o = this.officers.find(candidate => candidate === officer);
    if (!o || o.state === 'down') return false;
    o.state = 'down';
    o.presence = 0;
    o.age = o.moved = 0;
    o.aiming = false;
    return true;
  }

  /** Back to full health with nobody about, as when a trip ends. */
  reset(): void {
    this.officers.length = 0;
    this.health = FULL_HEALTH;
    this.armor = 0;
    this.held = 0;
    this.sinceHit = Infinity;
  }

  /** Patched up: full health again, and whoever is out is called off. */
  recover(): void {
    this.health = FULL_HEALTH;
    this.held = 0;
    this.sinceHit = Infinity;
  }

  update(dt: number, quarry: Quarry, world: PursuitWorld): PursuitTick {
    const tick: PursuitTick = { shots: [], arrested: false, wasted: false };
    this.sinceHit += dt;
    if (!quarry.stars && this.sinceHit > HEAL_AFTER) this.health = Math.min(FULL_HEALTH, this.health + HEAL_RATE * dt);
    let grabbing = false;
    for (let i = this.officers.length - 1; i >= 0; i--) {
      const o = this.officers[i];
      o.age += dt;
      o.moved = 0;
      if (o.state === 'down') {
        if (o.age > DOWN_SECONDS) this.officers.splice(i, 1);
        continue;
      }
      if (o.state === 'chase' && !quarry.stars) {
        o.state = 'leave';
        o.age = 0;
        o.aiming = false;
      } else if (o.state === 'leave' && quarry.stars) {
        o.state = 'chase';
        o.age = 0;
      }
      if (o.state === 'leave') {
        const left = Math.hypot(o.homeX - o.x, o.homeZ - o.z);
        if (left < 0.05 || o.age > LEAVE_SECONDS) {
          this.officers.splice(i, 1);
          continue;
        }
        this.step(o, o.homeX, o.homeZ, OFFICER_SPEED * 0.6 * dt, world);
        continue;
      }
      const dx = quarry.x - o.x, dz = quarry.z - o.z;
      const distance = Math.hypot(dx, dz);
      const seen = quarry.reachable && distance <= FIRE_RANGE && world.sight(o.x, o.z, quarry.x, quarry.z);
      // Indoors or in the air there is nobody to run at: they wait where they are, watching.
      if (quarry.reachable && distance > STAND_OFF) this.step(o, quarry.x, quarry.z, Math.min(distance - STAND_OFF, OFFICER_SPEED * dt), world);
      if (seen || !o.moved) o.yaw = Math.atan2(-dz, dx);
      o.aiming = seen && quarry.stars >= SHOOT_STARS;
      o.cooldown -= dt;
      if (o.aiming && o.cooldown <= 0) {
        o.cooldown = FIRE_SECONDS[0] + (FIRE_SECONDS[1] - FIRE_SECONDS[0]) * this.random();
        // Harder to hit far off, and harder still on the run.
        const chance = Math.max(0.08, Math.min(0.75, 0.75 - 0.12 * distance - 0.4 * Math.min(1, Math.abs(quarry.speed) / 0.55)));
        const hit = this.random() < chance;
        tick.shots.push({ officer: o, hit });
        if (hit && this.health > 0) {
          let dmg = BULLET_DAMAGE * quarry.exposure;
          if (this.armor > 0) {
            const absorbed = Math.min(this.armor, dmg * 0.5);
            this.armor = Math.max(0, this.armor - absorbed);
            dmg -= absorbed;
          }
          if (this.damage(dmg)) tick.wasted = true;
        }
      }
      if (quarry.reachable && distance <= ARREST_REACH && Math.abs(quarry.speed) <= ARREST_SPEED) grabbing = true;
    }
    this.separateOfficers(world);
    this.held = grabbing ? this.held + dt : 0;
    if (this.held >= ARREST_SECONDS && !tick.wasted) {
      tick.arrested = true;
      this.held = 0;
    }
    return tick;
  }

  /** Moves an officer up to `reach` towards a point, sliding along whatever is in the way. */
  private step(o: Officer, tx: number, tz: number, reach: number, world: PursuitWorld): void {
    const dx = tx - o.x, dz = tz - o.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 1e-6 || reach <= 0) return;
    const sx = dx / distance * reach, sz = dz / distance * reach;
    const x0 = o.x, z0 = o.z;
    const tryStep = (mx: number, mz: number): boolean => {
      if ((!mx && !mz) || world.blocked(o.x + mx, o.z + mz)) return false;
      o.x += mx;
      o.z += mz;
      return true;
    };
    // Straight at it; else along whichever axis still gains ground; else sideways
    // along the obstacle, keeping to one side of it until the way is clear.
    if (tryStep(sx, sz)) {
      o.detouring = false;
    } else {
      // Sideways to the way they want to go, on the side they have chosen.
      // Along the grid, as the buildings stand.
      const side = () => Math.abs(sx) >= Math.abs(sz) ? { x: 0, z: reach * o.detour } : { x: reach * o.detour, z: 0 };
      // Once going round, no step may undo the ground gained sideways.
      const allowed = (mx: number, mz: number) => !o.detouring || mx * side().x + mz * side().z >= 0;
      const gain = (mx: number, mz: number) => Math.hypot(mx, mz) > 0 && allowed(mx, mz) && tryStep(mx, mz);
      const gained = (Math.abs(sx) > reach * 0.3 && gain(Math.sign(sx) * reach, 0))
        || (Math.abs(sz) > reach * 0.3 && gain(0, Math.sign(sz) * reach));
      if (!gained) {
        o.detouring = true;
        if (!tryStep(side().x, side().z)) {
          o.detour = -o.detour;
          tryStep(side().x, side().z);
        }
      }
    }
    o.moved = Math.hypot(o.x - x0, o.z - z0);
    if (o.moved > 1e-6) o.yaw = Math.atan2(-(o.z - z0), o.x - x0);
  }
}
