import { BuildingType } from '@cityzen/shared';
import { CLINIC_PLAN } from './clinic.js';
import type { FloorPlan } from './FloorPlan.js';
import { FIRE_HQ_PLAN } from './fireHq.js';
import { FIRE_STATION_PLAN } from './fireStation.js';
import { HOSPITAL_PLAN } from './hospital.js';
import { JAIL_PLAN } from './jail.js';
import { POLICE_ACADEMY_PLAN } from './policeAcademy.js';
import { POLICE_HQ_PLAN } from './policeHq.js';
import { POLICE_STATION_PLAN } from './policeStation.js';

/** Buildings described by a floor plan; the rest keep their hand-placed massing. */
export const FLOOR_PLANS: Partial<Record<BuildingType, FloorPlan>> = {
  [BuildingType.FIRE_STATION]: FIRE_STATION_PLAN,
  [BuildingType.FIRE_HQ]: FIRE_HQ_PLAN,
  [BuildingType.POLICE_STATION]: POLICE_STATION_PLAN,
  [BuildingType.POLICE_HQ]: POLICE_HQ_PLAN,
  [BuildingType.POLICE_JAIL]: JAIL_PLAN,
  [BuildingType.POLICE_ACADEMY]: POLICE_ACADEMY_PLAN,
  [BuildingType.HEALTH_CLINIC]: CLINIC_PLAN,
  [BuildingType.HEALTH_HOSPITAL]: HOSPITAL_PLAN,
};
