import type * as THREE from 'three';
import {
  formatMoney, BuildingType, carServiceCost, type CarService } from '@cityzen/shared';
import { repairVehicle, vehicleDamage } from '../CarDamage.js';
import type { ExploreWorld } from './ExploreWorld.js';

/**
 * Forecourt services for the player's car: repairs at an Auto Repair Garage
 * and fuel at a Gas Station. Each works the same way: stop on the forecourt,
 * the city treasury pays, then the work happens over a few seconds. What has
 * been paid for but not yet done is kept on the car as credit, so driving off
 * halfway and coming back costs nothing extra.
 */

// ── Fuel ─────────────────────────────────────────────────────

/** A vehicle its rider pedals, which has no tank. */
export function isPedalled(model: THREE.Object3D | undefined): boolean {
  return !!model?.userData.pedalled;
}

/** Fraction of a tank, 0..1; a car never fuelled by the player is full, and a bicycle always is. */
export function vehicleFuel(model: THREE.Object3D | undefined): number {
  return isPedalled(model) ? 1 : model?.userData.fuel ?? 1;
}

/** Below this the hint line warns the driver. */
export const LOW_FUEL = 0.15;
/** A full tank lasts about 12 km of steady driving (1 cell is 10 m). */
const FUEL_PER_CELL = 1 / 1200;
/** Coasting and idling burn a fraction of what the throttle does. */
const COASTING_BURN = 0.3;

/** Burns fuel for `distance` cells travelled, more on the throttle. */
export function burnFuel(model: THREE.Object3D | undefined, distance: number, throttle: boolean): void {
  if (!model || distance <= 0 || isPedalled(model)) return;
  const fuel = vehicleFuel(model) - distance * FUEL_PER_CELL * (throttle ? 1 : COASTING_BURN);
  model.userData.fuel = Math.max(0, fuel);
}

// ── Services ─────────────────────────────────────────────────

interface ServiceSpec {
  service: CarService;
  building: BuildingType;
  /** How much is still to do, 0..1 (damage, or room in the tank). */
  need(model: THREE.Object3D): number;
  /** Does `amount` of the work; returns what is left to do. */
  apply(model: THREE.Object3D, amount: number): number;
  /** Work done per second. */
  rate: number;
  stop(need: number, price: string): string;
  finish: string;
  working(progress: number): string;
  done: string;
}

const SERVICES: readonly ServiceSpec[] = [
  {
    service: 'repair',
    building: BuildingType.AUTO_GARAGE,
    need: vehicleDamage,
    apply: repairVehicle,
    // A wreck is good as new in four seconds.
    rate: 0.25,
    stop: (need, price) => `Garage · stop here to repair (${Math.round(need * 100)}% damage) · ${price}`,
    finish: 'Garage · stop here to finish your paid repair',
    working: progress => `Repairing… ${Math.round(progress * 100)}% · stay put`,
    done: 'Garage · your car is good as new',
  },
  {
    service: 'fuel',
    building: BuildingType.GAS_STATION,
    need: model => 1 - vehicleFuel(model),
    apply: (model, amount) => {
      model.userData.fuel = Math.min(1, vehicleFuel(model) + amount);
      return 1 - model.userData.fuel;
    },
    // Empty to full in three seconds.
    rate: 0.34,
    stop: (need, price) => `Gas station · stop here to fill up (tank ${Math.round((1 - need) * 100)}%) · ${price}`,
    finish: 'Gas station · stop here to finish filling up',
    working: progress => `Refuelling… tank ${Math.round(progress * 100)}% · stay put`,
    done: 'Gas station · tank full',
  },
];

/** Below this speed (cells/s) the car counts as stopped on a forecourt. */
const STOPPED = 0.05;
/** Work is applied at this interval rather than every frame (repairs reshape meshes). */
const TICK = 0.1;
/** After a refused payment (say, an empty treasury), ask again this often. */
const RETRY_SECONDS = 3;

type Status = 'none' | 'stop' | 'paying' | 'unpaid' | 'working' | 'done';
const creditKey = (service: CarService) => `${service}Credit`;

/** Tracks the forecourt the car is on, paying for and doing its work. */
export class ServiceStop {
  private spec: ServiceSpec | null = null;
  private status: Status = 'none';
  private clock = 0;
  private tick = 0;
  private pending = false;
  private bill = 0;
  private error = '';
  private retryAt = 0;

  update(world: ExploreWorld, x: number, z: number, speed: number, model: THREE.Object3D | undefined, dt: number): void {
    this.clock += dt;
    const type = world.typeAt?.(x, z);
    const spec = SERVICES.find(s => s.building === type) ?? null;
    if (spec !== this.spec) {
      this.spec = spec;
      this.status = 'none';
      this.tick = 0;
      this.retryAt = 0;
    }
    if (!spec || !model) {
      this.status = 'none';
      return;
    }
    const need = spec.need(model);
    if (need <= 0) {
      model.userData[creditKey(spec.service)] = 0;
      if (this.status !== 'none') this.status = 'done';
      return;
    }
    if (Math.abs(speed) > STOPPED) {
      this.status = 'stop';
      this.tick = 0;
      return;
    }
    const credit: number = model.userData[creditKey(spec.service)] ?? 0;
    if (credit < need - 1e-6) {
      this.requestPayment(world, spec, x, z, model, need - credit);
      this.tick = 0;
      return;
    }
    this.status = 'working';
    this.tick += dt;
    if (this.tick < TICK) return;
    const left = spec.apply(model, spec.rate * this.tick);
    model.userData[creditKey(spec.service)] = Math.max(0, credit - (need - left));
    this.tick = 0;
    if (left <= 0) this.status = 'done';
  }

  /** Asks the city to pay for `amount` of work; one request at a time. */
  private requestPayment(world: ExploreWorld, spec: ServiceSpec, x: number, z: number, model: THREE.Object3D, amount: number): void {
    if (this.pending) {
      this.status = 'paying';
      return;
    }
    if (this.status === 'unpaid' && this.clock < this.retryAt) return;
    const key = creditKey(spec.service);
    const sellerId = world.buildingIdAt?.(x, z);
    const town = world.townAt?.(x, z);
    const pay = world.payService;
    // Offline sandbox with no treasury to charge: it's on the house.
    if (!pay || !sellerId || !town) {
      model.userData[key] = (model.userData[key] ?? 0) + amount;
      return;
    }
    this.status = 'paying';
    this.pending = true;
    this.bill = carServiceCost(spec.service, amount);
    const refused = (error: string) => {
      this.error = error;
      // Only show it if the car is still on this forecourt.
      if (this.spec === spec) this.status = 'unpaid';
      this.retryAt = this.clock + RETRY_SECONDS;
    };
    // The garage's own town is paid, wherever the trip began.
    pay(spec.service, sellerId, amount, town.cityId).then(result => {
      if (result.success) model.userData[key] = (model.userData[key] ?? 0) + amount;
      else refused(result.error ?? 'The bill could not be paid');
    }, () => refused('Could not reach the city treasury')).finally(() => { this.pending = false; });
  }

  /** The hint line while on a forecourt, or null elsewhere. */
  prompt(model: THREE.Object3D | undefined): string | null {
    const spec = this.spec;
    if (!spec || !model) return null;
    const need = spec.need(model);
    const owed = Math.max(0, need - (model.userData[creditKey(spec.service)] ?? 0));
    switch (this.status) {
      case 'stop': return owed > 0 ? spec.stop(need, formatMoney(carServiceCost(spec.service, owed))) : spec.finish;
      case 'paying': return `${spec.service === 'fuel' ? 'Gas station' : 'Garage'} · paying ${formatMoney(this.bill)} from the treasury…`;
      case 'unpaid': return `${spec.service === 'fuel' ? 'Gas station' : 'Garage'} · ${this.error}`;
      case 'working': return spec.working(1 - need);
      case 'done': return spec.done;
      default: return null;
    }
  }
}
