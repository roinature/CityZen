import * as THREE from 'three';
import { createServiceVehicleMesh, resolveServiceVehicleForCulture } from './ServiceVehicles.js';
import { getActiveCulture } from '../cart/cultureRegistry.js';
import { bodyExtents } from './VehicleExtents.js';
import type { TripoBusId } from './TripoVehicles.js';

/** The parts of a depot's driveway a waiting bus needs, in cells. */
export interface StandbyDepot {
  id: string;
  /** Whether a bus waits here between departures. */
  standby: boolean;
  mouthX: number; mouthZ: number;
  bayX: number; bayZ: number;
}

/** A bus out on the road, as far as the waiting one must make way for it. */
export interface PassingBus { x: number; z: number; returningTo: string | null }

interface Standby {
  mesh: THREE.Group;
  /** How far it has rolled from the bay to its place on the forecourt, 0 to 1. */
  out: number;
}

/** Cells left between a waiting bus's nose and the edge of the lot, clear of the sidewalk. */
const NOSE_GAP = 0.06;
/** Forecourt lengths a second. */
const ROLL_SPEED = 0.9;
/** A bus coming home this near (cells) sends the waiting one back into the bay. */
const MAKE_WAY = 4.5;
/** Any bus this near the driveway keeps a new one from rolling out. */
const CLEAR = 1.7;

/**
 * The bus that waits on each depot's forecourt, whether or not the depot runs a line. It is only scenery until
 * a bus is sent out, which then sets off from its place as the same model (see take). In the modern city only:
 * other eras' depots keep to what their packs draw.
 */
export class StandbyBuses {
  private readonly buses = new Map<string, Standby>();
  private culture = '';
  private modern = false;
  private started = false;

  constructor(
    private readonly scene: THREE.Object3D,
    private readonly place: (mesh: THREE.Group, x: number, z: number, yaw: number) => void,
  ) {}

  update(dt: number, depots: ReadonlyMap<string, StandbyDepot>, passing: readonly PassingBus[]): void {
    const culture = getActiveCulture();
    if (culture.id !== this.culture) {
      this.clear();
      this.culture = culture.id;
      this.modern = resolveServiceVehicleForCulture('bus', culture).source === 'modern';
    }
    for (const id of [...this.buses.keys()]) if (!depots.get(id)?.standby) this.remove(id);
    if (!this.modern) return;
    for (const depot of depots.values()) {
      if (!depot.standby) continue;
      const near = (reach: number) => passing.some(b => Math.hypot(b.x - depot.mouthX, b.z - depot.mouthZ) < reach);
      let bus = this.buses.get(depot.id);
      if (!bus) {
        if (near(CLEAR)) continue;
        const { group } = createServiceVehicleMesh('bus');
        group.scale.setScalar(1);
        this.scene.add(group);
        // Depots seen for the first time already have theirs in place.
        this.buses.set(depot.id, bus = { mesh: group, out: this.started ? 0 : 1 });
      }
      const makeWay = passing.some(b => b.returningTo === depot.id && Math.hypot(b.x - depot.mouthX, b.z - depot.mouthZ) < MAKE_WAY);
      bus.out = Math.min(1, Math.max(0, bus.out + (makeWay ? -dt : dt) * ROLL_SPEED));
      if (makeWay && bus.out === 0) { this.remove(depot.id); continue; }
      const dx = depot.mouthX - depot.bayX, dz = depot.mouthZ - depot.bayZ, length = Math.hypot(dx, dz) || 1;
      const s = this.rolled(depot, bus);
      this.place(bus.mesh, depot.bayX + dx / length * s, depot.bayZ + dz / length * s, Math.atan2(-dz, dx));
    }
    this.started = true;
  }

  /** The waiting bus sets off: its model, and how far (cells) from the bay it starts. Null when none waits. */
  take(depot: StandbyDepot): { model: TripoBusId; from: number } | null {
    const bus = this.buses.get(depot.id);
    if (!bus) return null;
    const taken = { model: bus.mesh.userData.busModel as TripoBusId, from: this.rolled(depot, bus) };
    this.remove(depot.id);
    return taken;
  }

  clear(): void {
    for (const id of [...this.buses.keys()]) this.remove(id);
    this.started = false;
  }

  private rolled(depot: StandbyDepot, bus: Standby): number {
    const length = Math.hypot(depot.mouthX - depot.bayX, depot.mouthZ - depot.bayZ);
    return Math.max(0, length - bodyExtents(bus.mesh).halfLength - NOSE_GAP) * THREE.MathUtils.smoothstep(bus.out, 0, 1);
  }

  private remove(id: string): void {
    const bus = this.buses.get(id);
    if (!bus) return;
    this.buses.delete(id);
    this.scene.remove(bus.mesh);
    bus.mesh.userData.disposeVehicle?.();
  }
}
