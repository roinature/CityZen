import { HUMAN_HEIGHT } from './HumanScale.js';

/** Passenger cars leave room in a half-cell lane, making streets feel full-sized.
 * Shared by traffic, imported models, and the player. A model's own scale (see
 * carScaleFor) replaces this where it has one; this stays the reference that seat and
 * cabin tables are written against. */
export const CAR_SCALE = 0.65;

/** Street world units per metre: HUMAN_HEIGHT is a 1.70 m adult, so one unit is ~12 m. */
export const UNITS_PER_METRE = HUMAN_HEIGHT / 1.70;

/**
 * Real bumper-to-bumper lengths, in metres, of the vehicles the street models depict.
 * Every car GLB is baked to the same length, so this is what keeps a Mini smaller than a
 * Silverado; height and width follow from each model's own proportions.
 */
export const CAR_LENGTH_M = {
  pickup: 5.84,  // 2016 Chevrolet Silverado crew cab: 1.88 m tall
  police: 5.10,  // full-size patrol sedan
  taxi: 5.10,    // full-size sedan cab
  cheetah: 4.50, // mid-engined supercar: ~1.1 m tall
  mini: 4.30,    // Mini Countryman JCW (F60): 1.56 m tall
  civic: 3.97,   // 1989 Honda Civic DX hatchback: 1.33 m tall
  fiesta: 3.95,  // 2009 Ford Fiesta: 1.48 m tall
  kansai: 3.50,  // tall, flat-fronted microvan: ~1.85 m tall
} as const;

/** Instance scale that makes a model `bakedLength` long (in its loader's units) its real length. */
export function carScaleFor(model: keyof typeof CAR_LENGTH_M, bakedLength: number): number {
  return CAR_LENGTH_M[model] * UNITS_PER_METRE / bakedLength;
}

/** ServiceVehicles scales every service vehicle wrapper by this. */
const SERVICE_WRAPPER_SCALE = 0.9;
/** Loader scale baked into police-car.glb (0.571 long as shipped), under the service wrapper. */
export const POLICE_CAR_SCALE = carScaleFor('police', 0.571) / SERVICE_WRAPPER_SCALE;
/** Loader scale baked into the unit-length taxi.glb, under the service wrapper. */
export const TAXI_SCALE = carScaleFor('taxi', 1) / SERVICE_WRAPPER_SCALE;
