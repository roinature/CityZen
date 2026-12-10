import type { FloorPlan } from './FloorPlan.js';
import { ART_GALLERY_PLAN } from './artGallery.js';
import { BUS_DEPOT_PLAN } from './busDepot.js';
import { CITY_HALL_PLAN } from './cityHall.js';
import { CLINIC_PLAN } from './clinic.js';
import { CONCERT_HALL_PLAN } from './concertHall.js';
import { COURTHOUSE_PLAN } from './courthouse.js';
import { ELEMENTARY_SCHOOL_PLAN } from './elementarySchool.js';
import { FIRE_HQ_PLAN } from './fireHq.js';
import { FIRE_STATION_PLAN } from './fireStation.js';
import { HIGH_SCHOOL_PLAN } from './highSchool.js';
import { HOSPITAL_PLAN } from './hospital.js';
import { JAIL_PLAN } from './jail.js';
import { LIBRARY_PLAN } from './library.js';
import { MUSEUM_PLAN } from './museum.js';
import { PARLIAMENT_PLAN } from './parliament.js';
import { POLICE_ACADEMY_PLAN } from './policeAcademy.js';
import { POLICE_HQ_PLAN } from './policeHq.js';
import { POLICE_STATION_PLAN } from './policeStation.js';
import { RESEARCH_CENTER_PLAN } from './researchCenter.js';
import { THEATER_PLAN } from './theater.js';
import { TRAIN_STATION_PLAN } from './trainStation.js';
import { UNIVERSITY_PLAN } from './university.js';
import { BuildingType } from '@cityzen/shared';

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
  [BuildingType.GOV_CITY_HALL]: CITY_HALL_PLAN,
  [BuildingType.GOV_COURTHOUSE]: COURTHOUSE_PLAN,
  [BuildingType.EDU_ELEMENTARY]: ELEMENTARY_SCHOOL_PLAN,
  [BuildingType.EDU_HIGH_SCHOOL]: HIGH_SCHOOL_PLAN,
  [BuildingType.GOV_PARLIAMENT]: PARLIAMENT_PLAN,
  [BuildingType.EDU_UNIVERSITY]: UNIVERSITY_PLAN,
  [BuildingType.ART_GALLERY]: ART_GALLERY_PLAN,
  [BuildingType.TRANS_BUS_DEPOT]: BUS_DEPOT_PLAN,
  [BuildingType.ART_CONCERT_HALL]: CONCERT_HALL_PLAN,
  [BuildingType.EDU_LIBRARY]: LIBRARY_PLAN,
  [BuildingType.TOUR_MUSEUM]: MUSEUM_PLAN,
  [BuildingType.HEALTH_RESEARCH_CENTER]: RESEARCH_CENTER_PLAN,
  [BuildingType.ART_THEATER]: THEATER_PLAN,
  [BuildingType.TRANS_TRAIN_STATION]: TRAIN_STATION_PLAN,
};
