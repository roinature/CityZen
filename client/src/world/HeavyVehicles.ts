import type * as THREE from 'three';
import { getDLCVehicleSpecById, type DLCServiceVehicleRole } from './DLCVehicleModels.js';

/** Handling classes of vehicles too heavy to drive like a car. */
export type HeavyModel = 'abrams-tank' | 'battle-tank' | 'half-track' | 'lorry' | 'daf' | 'bus' | 'fire' | 'ambulance' | 'tractor';

/** Vehicles known by id, without their pack's scope. */
const BY_ID = new Map<string, HeavyModel>([
  ['abrams-tank', 'abrams-tank'], ['sherman-tank', 'battle-tank'], ['military-vehicle', 'battle-tank'],
  ['half-track', 'half-track'], ['deuce-truck', 'lorry'], ['cargo-hauler', 'lorry'], ['garbage', 'lorry'],
  ['daf', 'daf'], ['bus', 'bus'], ['fire', 'fire'], ['ambulance', 'ambulance'], ['tractor', 'tractor'],
]);
const BY_ROLE: Partial<Record<DLCServiceVehicleRole, HeavyModel>> = {
  bus: 'bus', fire: 'fire', ambulance: 'ambulance', garbage: 'lorry', construction: 'lorry',
};

/** In traffic: share of the usual pull-away, and of the road's speed where nothing else already slows the vehicle. */
export const HEAVY_TRAFFIC: Record<HeavyModel, { accel: number; pace: number }> = {
  'abrams-tank': { accel: 0.35, pace: 0.6 },
  // Pack vehicles already drive at their own `speedFactor`, and service fleets at their profile's speed.
  'battle-tank': { accel: 0.3, pace: 1 },
  'half-track': { accel: 0.45, pace: 1 },
  lorry: { accel: 0.55, pace: 1 },
  daf: { accel: 0.45, pace: 0.85 },
  bus: { accel: 0.55, pace: 1 },
  fire: { accel: 0.7, pace: 1 },
  ambulance: { accel: 0.85, pace: 1 },
  tractor: { accel: 0.5, pace: 1 },
};

/** The heavy handling class of a vehicle id (scoped or not); null for cars and animal-drawn vehicles. */
export function heavyModelOfId(id: string | undefined): HeavyModel | null {
  if (!id) return null;
  const known = BY_ID.get(id.slice(id.lastIndexOf(':') + 1));
  if (known) return known;
  const spec = getDLCVehicleSpecById(id);
  if (!spec || spec.draft || spec.drawnBy === 'human') return null;
  if (spec.weapon === 'cannon') return 'battle-tank';
  if (spec.weapon === 'machine-gun') return 'half-track';
  return (spec.serviceRole && BY_ROLE[spec.serviceRole]) ?? null;
}

export function heavyModelOf(mesh: THREE.Object3D): HeavyModel | null {
  const { dlcVehicleId, vehicleModel } = mesh.userData as { dlcVehicleId?: string; vehicleModel?: string };
  return heavyModelOfId(dlcVehicleId) ?? heavyModelOfId(vehicleModel);
}
