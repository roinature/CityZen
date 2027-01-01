import * as THREE from 'three';
import { VehicleFire } from './VehicleFire.js';

/**
 * Crash damage for vehicle models: dents pressed into the bodywork where it
 * was hit, scuffed paint, engine smoke, and fire/detonation at critical damage.
 *
 * Imported models share geometry and most materials between every car of a
 * kind, so a car's parts are copied the first time it is damaged and the
 * copies are freed by disposeVehicleDamage(). Damage is a 0..1 total kept on
 * the model, so it stays with the car whoever drives or parks it.
 */

interface DamageState {
  total: number;
  /** Geometry and materials copied for this car alone. */
  owned: Array<THREE.BufferGeometry | THREE.Material>;
  /** Each dented part and what it was before its first damage, for repairs. */
  originals: Array<{ mesh: THREE.Mesh; geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[] }>;
  /** Each painted part's original colour and roughness, for scuffing. */
  paints: Array<{ material: THREE.MeshStandardMaterial; color: THREE.Color; roughness: number }>;
  smoke: THREE.Group | null;
  smokeTime: number;
  fire: VehicleFire | null;
  burnTime: number;
  exploded: boolean;
}

/** Deepest single dent, and the radius it spreads over, in world units. */
const MAX_DENT = 0.035;
const DENT_RADIUS = 0.09;
/** Damage added per cell/s of velocity change in one impact. */
const DAMAGE_PER_DELTA_V = 0.3;
/** Smoke starts rising from the engine bay above this much damage. */
export const SMOKE_DAMAGE = 0.6;
/** Critical damage ignites an unoccupied/traffic vehicle; it then burns toward a single detonation. */
export const FIRE_DAMAGE = .75;
export const VEHICLE_BURN_SECONDS = 3.5;
export function vehicleBurning(model: THREE.Object3D): boolean { return !!model.userData.damage?.fire && !model.userData.damage.exploded; }
export function vehicleDestroyed(model: THREE.Object3D): boolean { return model.userData.damage?.exploded === true; }
export function vehicleUnsafe(model: THREE.Object3D): boolean { return vehicleDestroyed(model) || vehicleDamage(model) >= FIRE_DAMAGE; }
const SCUFF = new THREE.Color(0x2b2b2b);
const PUFFS = 8;

const isBodywork = (o: THREE.Object3D): o is THREE.Mesh =>
  o instanceof THREE.Mesh && o.name !== 'contact-shadow' && !o.name.startsWith('wheel-surface') && !o.userData.damageSmoke && !o.userData.occupant;

function stateOf(model: THREE.Object3D): DamageState {
  return model.userData.damage ??= { total: 0, owned: [], originals: [], paints: [], smoke: null, smokeTime: 0, fire: null, burnTime: 0, exploded: false } satisfies DamageState;
}

/** A single knock slower than this (cells/s of velocity change, about 13 km/h) is only a scrape: no damage at all. */
export const SCRAPE_DELTA_V = 0.35;
/** How much harder knocking (cells/s, summed) the bumpers soak up before the body dents. */
const BUMP_RESERVE = 1.5;
/** The most of one hit the reserve takes (about 30 km/h): a big crash still dents. */
const BUMP_RESERVE_PER_HIT = 0.8;
/** How fast the reserve comes back, per second without a knock: full again in about half a minute. */
const BUMP_RESERVE_REFILL = 0.05;
/** Share of the old damage rate a hit does once past the reserve. */
const DRIVER_DAMAGE_SHARE = 0.6;

/**
 * Bumpers for the car the player drives: scrapes and light knocks leave no
 * mark, and a reserve that refills with time soaks up the first harder ones.
 * Returns the velocity change (cells/s) left to dent the car with; 0 if none.
 * `now` is in seconds.
 */
export function absorbBump(model: THREE.Object3D, deltaV: number, now = performance.now() / 1000): number {
  if (deltaV < SCRAPE_DELTA_V || model.userData.armoured) return 0;
  const bumps: { left: number; at: number } = model.userData.bumps ??= { left: BUMP_RESERVE, at: now };
  bumps.left = Math.min(BUMP_RESERVE, bumps.left + Math.max(0, now - bumps.at) * BUMP_RESERVE_REFILL);
  bumps.at = now;
  const hit = deltaV - SCRAPE_DELTA_V;
  const soaked = Math.min(bumps.left, hit, BUMP_RESERVE_PER_HIT);
  bumps.left -= soaked;
  return (hit - soaked) * DRIVER_DAMAGE_SHARE;
}

/** Total damage of a vehicle model, 0 (pristine) to 1 (wrecked). */
export function vehicleDamage(model: THREE.Object3D | undefined): number {
  return (model?.userData.damage as DamageState | undefined)?.total ?? 0;
}

/** Remove a temporary material override from both the live car and its repair snapshot. */
export function restoreVehicleMaterial(model: THREE.Object3D, temporary: THREE.Material, original: THREE.Material): void {
  const replace = (material: THREE.Material | THREE.Material[]) => Array.isArray(material)
    ? material.map(value => value === temporary ? original : value)
    : material === temporary ? original : material;
  model.traverse(node => {
    if (node instanceof THREE.Mesh) node.material = replace(node.material);
  });
  const state = model.userData.damage as DamageState | undefined;
  for (const part of state?.originals ?? []) part.material = replace(part.material);
}

/** Copies a car's shared parts so denting it leaves the rest of the fleet intact. */
function ownParts(model: THREE.Object3D, state: DamageState): void {
  if (model.userData.damageOwned) return;
  model.userData.damageOwned = true;
  model.traverse(o => {
    if (!isBodywork(o)) return;
    state.originals.push({ mesh: o, geometry: o.geometry, material: o.material });
    o.geometry = o.geometry.clone();
    state.owned.push(o.geometry);
    const materials = Array.isArray(o.material) ? o.material : [o.material];
    const copies = materials.map(m => {
      const copy = m.clone();
      state.owned.push(copy);
      if (copy instanceof THREE.MeshStandardMaterial && !copy.transparent) {
        state.paints.push({ material: copy, color: copy.color.clone(), roughness: copy.roughness });
      }
      return copy;
    });
    o.material = Array.isArray(o.material) ? copies : copies[0];
  });
}

const world = new THREE.Vector3();
const local = new THREE.Vector3();
const push = new THREE.Vector3();
const inverse = new THREE.Matrix4();

/**
 * Dents a vehicle where it was hit.
 * @param x, z  impact point in cells (world plane)
 * @param dirX, dirZ  unit direction of the blow, pointing into the car
 * @param deltaV  the car's change of velocity in the impact, cells/s
 * @returns the car's new damage total
 */
export function damageVehicle(model: THREE.Object3D, x: number, z: number, dirX: number, dirZ: number, deltaV: number, cellSize = 1): number {
  const state = stateOf(model);
  if (deltaV <= 0 || state.exploded) return state.total;
  ownParts(model, state);
  state.total = Math.min(1, state.total + deltaV * DAMAGE_PER_DELTA_V);
  const depth = Math.min(MAX_DENT, deltaV * 0.025);
  model.updateMatrixWorld(true);
  model.traverse(o => {
    if (!isBodywork(o)) return;
    const position = o.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!position) return;
    inverse.copy(o.matrixWorld).invert();
    const scale = o.getWorldScale(world).x || 1;
    // The blow lands at body height, so dents form along the bumpers and doors.
    world.set(x * cellSize, 0, z * cellSize);
    local.copy(world).applyMatrix4(inverse);
    push.set(dirX, 0, dirZ).transformDirection(inverse);
    const radius = DENT_RADIUS / scale;
    const amount = depth / scale;
    let changed = false;
    for (let i = 0; i < position.count; i++) {
      const dx = position.getX(i) - local.x, dz = position.getZ(i) - local.z;
      const d = Math.hypot(dx, dz);
      if (d >= radius) continue;
      // Smooth crater, a little rough so panels crumple rather than bend.
      const falloff = (1 - d / radius) ** 2 * (0.75 + 0.25 * Math.sin(i * 12.9898));
      position.setXYZ(i,
        position.getX(i) + push.x * amount * falloff,
        position.getY(i) - amount * 0.25 * falloff,
        position.getZ(i) + push.z * amount * falloff);
      changed = true;
    }
    if (!changed) return;
    position.needsUpdate = true;
    o.geometry.computeVertexNormals();
    o.geometry.computeBoundingSphere();
  });
  scuff(state);
  return state.total;
}

/** Scratched, dulled paint in proportion to the damage. */
function scuff(state: DamageState): void {
  for (const { material, color, roughness } of state.paints) {
    material.color.copy(color).lerp(SCUFF, state.exploded ? .92 : state.total * 0.35);
    material.roughness = Math.min(1, roughness + state.total * 0.4);
  }
}

/**
 * Works `amount` of damage off a car: dents ease back out, paint recovers and
 * the smoke stops. A fully repaired car gets its original shared parts back.
 * @returns the damage left
 */
export function repairVehicle(model: THREE.Object3D, amount: number): number {
  const state = model.userData.damage as DamageState | undefined;
  if (!state || state.total <= 0) return 0;
  if (state.exploded || amount <= 0) return state.total;
  if (amount >= state.total - 1e-3) {
    restore(model, state);
    return 0;
  }
  // Dent depth tracks the damage total, so both shrink by the same share.
  const share = amount / state.total;
  state.total -= amount;
  for (const { mesh, geometry } of state.originals) {
    const now = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const was = geometry.getAttribute('position') as THREE.BufferAttribute;
    if (!now || !was || now.count !== was.count) continue;
    const a = now.array as Float32Array, b = was.array as ArrayLike<number>;
    for (let i = 0; i < a.length; i++) a[i] += (b[i] - a[i]) * share;
    now.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
  }
  scuff(state);
  if (state.total < FIRE_DAMAGE) { state.fire?.dispose(); state.fire = null; state.burnTime = 0; }
  if (state.total < SMOKE_DAMAGE) clearSmoke(state);
  return state.total;
}

/** Puts back the car's original shared parts and frees its damaged copies. */
function restore(model: THREE.Object3D, state: DamageState): void {
  for (const { mesh, geometry, material } of state.originals) {
    mesh.geometry = geometry;
    mesh.material = material;
  }
  for (const item of state.owned) item.dispose();
  clearSmoke(state);
  state.fire?.dispose();
  model.userData.damage = undefined;
  model.userData.damageOwned = false;
}

function clearSmoke(state: DamageState): void {
  if (!state.smoke) return;
  for (const child of state.smoke.children) ((child as THREE.Sprite).material as THREE.Material).dispose();
  (state.smoke.userData.texture as THREE.Texture).dispose();
  state.smoke.removeFromParent();
  state.smoke = null;
}

function createSmoke(model: THREE.Object3D): THREE.Group {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(16, 16, 2, 16, 16, 16);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const texture = new THREE.CanvasTexture(canvas);
  const group = new THREE.Group();
  group.userData.damageSmoke = true;
  group.userData.texture = texture;
  for (let i = 0; i < PUFFS; i++) {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, color: 0x3a3a3a, transparent: true, depthWrite: false, opacity: 0 }));
    sprite.userData.damageSmoke = true;
    group.add(sprite);
  }
  // Over the engine, at the front of the bonnet (models face +X).
  const box = new THREE.Box3();
  model.traverse(o => { if (isBodywork(o)) { o.geometry.boundingBox ?? o.geometry.computeBoundingBox(); box.union(o.geometry.boundingBox!); } });
  if (!box.isEmpty()) group.position.set(box.max.x * 0.6, box.max.y * 0.8, 0);
  model.add(group);
  return group;
}

/** Advances damage effects. Returns true only on the frame of detonation. Driving controllers can suppress ignition. */
export function updateVehicleDamage(model: THREE.Object3D, dt: number, allowFire = true): boolean {
  const state = model.userData.damage as DamageState | undefined;
  if (!state || dt <= 0 || !Number.isFinite(dt)) return false;
  let detonated = false;
  if (allowFire && !state.exploded && state.total >= FIRE_DAMAGE) {
    state.fire ??= new VehicleFire(model);
    state.burnTime += dt;
    if (state.burnTime >= VEHICLE_BURN_SECONDS || (state.total >= 1 && state.burnTime >= .65)) {
      state.exploded = true; state.total = 1; state.fire.detonate(); scuff(state); detonated = true;
    }
  }
  if (state.fire) {
    clearSmoke(state);
    if (state.fire.update(dt)) { state.fire.dispose(); state.fire = null; }
    return detonated;
  }
  if (state.exploded || state.total < SMOKE_DAMAGE) return false;
  state.smoke ??= createSmoke(model);
  state.smokeTime += dt;
  const heavy = (state.total - SMOKE_DAMAGE) / (1 - SMOKE_DAMAGE);
  // Puffs are in the car's (unscaled) model space; counter its scale so smoke keeps a world size.
  const scale = 1 / (model.scale.x || 1);
  state.smoke.children.forEach((child, i) => {
    const sprite = child as THREE.Sprite;
    const life = (state.smokeTime * 0.7 + i / PUFFS) % 1;
    sprite.position.set(-life * 0.12 * scale, life * 0.3 * scale, Math.sin(i * 2.4) * 0.03 * scale);
    sprite.scale.setScalar((0.05 + life * 0.18) * scale);
    (sprite.material as THREE.SpriteMaterial).opacity = (1 - life) * (0.25 + 0.45 * heavy);
    (sprite.material as THREE.SpriteMaterial).color.setScalar(0.25 - heavy * 0.15);
  });
  return false;
}

/** Frees everything damage copied or created for this car. */
export function disposeVehicleDamage(model: THREE.Object3D): void {
  const state = model.userData.damage as DamageState | undefined;
  if (!state) return;
  for (const item of state.owned) item.dispose();
  clearSmoke(state);
  state.fire?.dispose();
  model.userData.damage = undefined;
}
