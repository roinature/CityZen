import { DEFAULT_CULTURE_ID, normalizeCultureId, type CultureConfig } from '../types/culture.js';

/**
 * Era-aware city service vehicles.
 *
 * Every service fleet (police, fire, ambulance, garbage, bus, taxi) used to fall back to the
 * modern motor vehicle whenever the active culture's pack had no vehicle tagged with that
 * service role. Most historical packs only tag police and fire, so ancient towns sent out
 * modern ambulances and garbage trucks.
 *
 * Resolution order for a culture and a role:
 *  1. the culture's own pack vehicle tagged with that service role;
 *  2. the modern built-in vehicle, only for the modern city and for motor eras
 *     (1920s, WW2, cyberpunk, abyssal...) whose pack lacks that role;
 *  3. otherwise, for a pre-industrial culture, a generic era stand-in (a hand cart or horse
 *     cart built in code), never a modern motor vehicle.
 */

export type ServiceVehicleRole = 'police' | 'fire' | 'ambulance' | 'garbage' | 'bus' | 'taxi' | 'construction';

export const SERVICE_VEHICLE_ROLES: readonly ServiceVehicleRole[] = ['police', 'fire', 'ambulance', 'garbage', 'bus', 'taxi', 'construction'];

/** The bits of a culture the resolver needs. */
export type EraCultureLike = Pick<CultureConfig, 'id' | 'startYear' | 'rules'> | null | undefined;

/** The bits of a registered DLC vehicle spec the resolver needs. */
export interface EraVehicleLike {
  id: string;
  cultureId?: string;
  serviceRole?: string;
  speedFactor?: number;
}

export type EraServiceVehicleChoice<T extends EraVehicleLike = EraVehicleLike> =
  | { source: 'pack'; spec: T; speedFactor: number; preIndustrial: boolean; motorized: boolean }
  | { source: 'modern'; speedFactor: 1; preIndustrial: false; motorized: true }
  | { source: 'fallback'; fallback: 'handcart' | 'motor'; speedFactor: number; preIndustrial: boolean; motorized: boolean };

/** Stand-in speeds relative to modern traffic, by role. */
const FALLBACK_SPEED: Record<'handcart' | 'motor', Record<ServiceVehicleRole, number>> = {
  handcart: { police: 0.6, fire: 0.55, ambulance: 0.5, garbage: 0.4, bus: 0.45, taxi: 0.55, construction: 0.4 },
  motor: { police: 1, fire: 0.85, ambulance: 0.9, garbage: 0.75, bus: 0.75, taxi: 0.9, construction: 0.8 },
};

/**
 * True for cultures before motor vehicles: no electricity requirement and a start year before
 * 1900 (or none). The modern city is never pre-industrial.
 */
export function isPreIndustrialCulture(culture: EraCultureLike): boolean {
  if (!culture) return false;
  if (normalizeCultureId(culture.id) === DEFAULT_CULTURE_ID) return false;
  if (culture.rules?.requiresPower === false) return true;
  return typeof culture.startYear === 'number' && culture.startYear < 1900;
}

/** True when the culture is a DLC era (anything but the modern default city). */
export function isEraCulture(culture: EraCultureLike): boolean {
  return Boolean(culture) && normalizeCultureId(culture!.id) !== DEFAULT_CULTURE_ID;
}

/** Picks the service vehicle a culture's fleet of `role` should use. */
export function resolveEraServiceVehicle<T extends EraVehicleLike>(
  role: ServiceVehicleRole,
  culture: EraCultureLike,
  specs: Iterable<T>,
): EraServiceVehicleChoice<T> {
  const preIndustrial = isPreIndustrialCulture(culture);
  const era = isEraCulture(culture);
  const cultureId = era ? normalizeCultureId(culture!.id) : undefined;
  let globalMatch: T | undefined;
  if (era) {
    for (const spec of specs) {
      if (spec.serviceRole !== role) continue;
      if (spec.cultureId && normalizeCultureId(spec.cultureId) === cultureId) {
        return { source: 'pack', spec, speedFactor: spec.speedFactor ?? 0.7, preIndustrial, motorized: !preIndustrial };
      }
      if (!spec.cultureId) globalMatch ??= spec;
    }
    // A service vehicle registered without a culture belongs to no era in particular; only a
    // motor era may borrow it. Pre-industrial towns never take an unscoped (possibly modern) one.
    if (globalMatch && !preIndustrial) {
      return { source: 'pack', spec: globalMatch, speedFactor: globalMatch.speedFactor ?? 0.7, preIndustrial, motorized: true };
    }
    if (preIndustrial) {
      return { source: 'fallback', fallback: 'handcart', speedFactor: FALLBACK_SPEED.handcart[role], preIndustrial: true, motorized: false };
    }
    // Motor-era DLC without its own model for this role: a plain era motor vehicle.
    return { source: 'fallback', fallback: 'motor', speedFactor: FALLBACK_SPEED.motor[role], preIndustrial: false, motorized: true };
  }
  return { source: 'modern', speedFactor: 1, preIndustrial: false, motorized: true };
}

/** Whether emergency responses may use electric sirens and flashing light bars in this culture. */
export function eraAllowsElectricSirens(culture: EraCultureLike): boolean {
  return !isPreIndustrialCulture(culture);
}
