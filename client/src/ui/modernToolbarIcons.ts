import { BuildingType, ZoneDensity, type FarmUse } from '@cityzen/shared';

const base = import.meta.env?.BASE_URL ?? '/';
const icon = (name: string): string => `${base}toolbar/modern/${name}.webp`;

export const MODERN_CATEGORY_ICONS: Readonly<Record<string, string>> = {
  Roads: icon('city-street'),
  Rail: icon('train-station'),
  Zones: icon('zones'),
  Parks: icon('park'),
  Stunts: icon('stunt-loop'),
  // Modern towns have no walls; this only stands in where every building is listed.
  Walls: icon('monument'),
  Waterfront: icon('marina'),
  Services: icon('services'),
};

export const MODERN_SERVICE_ICONS: Readonly<Record<string, string>> = {
  energy: icon('substation'),
  water: icon('water-tower'),
  sewage: icon('sewage-treatment'),
  police: icon('police-station'),
  fire: icon('fire-station'),
  health: icon('hospital'),
  education: icon('elementary-school'),
  government: icon('city-hall'),
  tourism: icon('amusement-park'),
  transport: icon('bus-depot'),
  art_culture: icon('art-gallery'),
};

export const MODERN_BUILDING_ICONS: Readonly<Partial<Record<BuildingType, string>>> = {
  [BuildingType.ROAD_DIRT]: icon('country-road'),
  [BuildingType.ROAD_STREET]: icon('city-street'),
  [BuildingType.ROAD_AVENUE]: icon('boulevard'),
  [BuildingType.ROAD_HIGHWAY]: icon('highway'),
  [BuildingType.ROAD_ROUNDABOUT]: icon('roundabout'),
  [BuildingType.ROAD_ROUNDABOUT_DIRT]: icon('roundabout'),
  [BuildingType.ROAD_ROUNDABOUT_AVENUE]: icon('roundabout'),
  [BuildingType.ROAD_ROUNDABOUT_HIGHWAY]: icon('roundabout'),

  [BuildingType.RAIL_TRACK]: icon('rail'),
  [BuildingType.RAIL_ELECTRIFIED]: icon('electric-rail'),
  [BuildingType.RAIL_CROSSING]: icon('rail-crossing'),
  [BuildingType.RAIL_DEPOT]: icon('rail-depot'),
  [BuildingType.RAIL_FREIGHT_YARD]: icon('rail-freight'),

  [BuildingType.ZONE_RESIDENTIAL]: icon('neighborhood'),
  [BuildingType.ZONE_COMMERCIAL]: icon('shopping'),
  [BuildingType.ZONE_INDUSTRIAL]: icon('industry'),
  [BuildingType.ZONE_AGRICULTURE]: icon('farming'),
  [BuildingType.PARK]: icon('park'),
  [BuildingType.PARKING]: icon('parking'),
  [BuildingType.CITY_WALL]: icon('monument'),
  [BuildingType.AUTO_GARAGE]: icon('auto-garage'),
  [BuildingType.GAS_STATION]: icon('gas-station'),

  [BuildingType.STUNT_STRAIGHT]: icon('stunt-straight'),
  [BuildingType.STUNT_CLIMB]: icon('stunt-climb'),
  [BuildingType.STUNT_LANDING]: icon('stunt-landing'),
  [BuildingType.STUNT_TURN_LEFT]: icon('stunt-left'),
  [BuildingType.STUNT_TURN_RIGHT]: icon('stunt-right'),
  [BuildingType.STUNT_LOOP]: icon('stunt-loop'),
  [BuildingType.STUNT_CORKSCREW]: icon('stunt-corkscrew'),
  [BuildingType.STUNT_WALL_RIDE]: icon('stunt-wall'),
  [BuildingType.STUNT_RAMP]: icon('stunt-ramp'),

  [BuildingType.WATERFRONT_DOCK]: icon('dock'),
  [BuildingType.WATERFRONT_MARINA]: icon('marina'),
  [BuildingType.WATERFRONT_FERRY]: icon('ferry'),
  [BuildingType.WATERFRONT_PORT]: icon('port'),
  [BuildingType.TRANS_HARBOR]: icon('harbor'),

  [BuildingType.MIL_MINE]: icon('industry'),
  [BuildingType.MIL_GRANARY]: icon('farming'),
  [BuildingType.MIL_BARRACKS]: icon('police-hq'),
  [BuildingType.MIL_ARCHERY_RANGE]: icon('park'),
  [BuildingType.MIL_STABLES]: icon('farming'),
  [BuildingType.MIL_BLACKSMITH]: icon('auto-garage'),
  [BuildingType.MIL_WATCHTOWER]: icon('monument'),

  [BuildingType.UTILITY_POWER_LINE]: icon('power-line'),
  [BuildingType.ENERGY_SUBSTATION]: icon('substation'),
  [BuildingType.ENERGY_WIND_TURBINE]: icon('wind-power'),
  [BuildingType.ENERGY_SOLAR_FARM]: icon('solar-power'),
  [BuildingType.ENERGY_STEAM_DYNAMO]: icon('steam-dynamo'),
  [BuildingType.ENERGY_DIESEL_GENERATOR]: icon('diesel-generator'),
  [BuildingType.ENERGY_COAL_PLANT]: icon('coal-power'),
  [BuildingType.ENERGY_NUCLEAR_PLANT]: icon('nuclear-power'),
  [BuildingType.UTILITY_WATER_PIPE]: icon('water-pipe'),
  [BuildingType.UTILITY_WATER_CANAL]: icon('water-pipe'),
  [BuildingType.WATER_TOWER]: icon('water-tower'),
  [BuildingType.WATER_PUMP_STATION]: icon('water-pump'),
  [BuildingType.WATER_TREATMENT]: icon('water-treatment'),
  [BuildingType.UTILITY_SEWAGE_PIPE]: icon('sewer-pipe'),
  [BuildingType.SEWAGE_PUMP_STATION]: icon('sewage-pump'),
  [BuildingType.WATER_SEWAGE_PLANT]: icon('sewage-treatment'),

  [BuildingType.POLICE_STATION]: icon('police-station'),
  [BuildingType.POLICE_HQ]: icon('police-hq'),
  [BuildingType.POLICE_JAIL]: icon('police-jail'),
  [BuildingType.POLICE_ACADEMY]: icon('police-academy'),
  [BuildingType.FIRE_STATION]: icon('fire-station'),
  [BuildingType.FIRE_HQ]: icon('fire-hq'),
  [BuildingType.FIRE_HELICOPTER]: icon('fire-helicopter'),
  [BuildingType.FIRE_TRAINING]: icon('fire-training'),
  [BuildingType.HEALTH_CLINIC]: icon('clinic'),
  [BuildingType.HEALTH_HOSPITAL]: icon('hospital'),
  [BuildingType.HEALTH_RESEARCH_CENTER]: icon('health-lab'),
  [BuildingType.HEALTH_CEMETERY]: icon('cemetery'),
  [BuildingType.EDU_ELEMENTARY]: icon('elementary-school'),
  [BuildingType.EDU_HIGH_SCHOOL]: icon('high-school'),
  [BuildingType.EDU_UNIVERSITY]: icon('university'),
  [BuildingType.EDU_LIBRARY]: icon('library'),
  [BuildingType.GOV_CITY_HALL]: icon('city-hall'),
  [BuildingType.GOV_COURTHOUSE]: icon('courthouse'),
  [BuildingType.GOV_PARLIAMENT]: icon('parliament'),
  [BuildingType.GOV_MONUMENT]: icon('monument'),
  [BuildingType.TOUR_LANDMARK]: icon('landmark'),
  [BuildingType.TOUR_REICHSTAG]: icon('reichstag'),
  [BuildingType.TOUR_MUSEUM]: icon('museum'),
  [BuildingType.TOUR_STADIUM]: icon('stadium'),
  [BuildingType.TOUR_AMUSEMENT]: icon('amusement-park'),
  [BuildingType.TRANS_BUS_DEPOT]: icon('bus-depot'),
  [BuildingType.TRANS_TAXI_STATION]: icon('taxi-rank'),
  [BuildingType.TRANS_TRAIN_STATION]: icon('train-station'),
  [BuildingType.TRANS_SMALL_AIRPORT]: icon('small-airport'),
  [BuildingType.TRANS_AIRPORT]: icon('airport'),
  [BuildingType.ART_GALLERY]: icon('art-gallery'),
  [BuildingType.ART_THEATER]: icon('theater'),
  [BuildingType.ART_CONCERT_HALL]: icon('concert-hall'),
  [BuildingType.ART_SCULPTURE_PARK]: icon('sculpture-park'),
};

export const MODERN_TOOL_ICONS = {
  pointer: icon('pointer'),
  bulldoze: icon('bulldozer'),
  terrain: icon('terrain'),
  autoStunt: icon('auto-stunt'),
};

export const MODERN_LAYER_ICONS = {
  surface: icon('layer-surface'),
  power: icon('layer-power'),
  water: icon('layer-water'),
  sewage: icon('layer-sewage'),
  services: icon('layer-services'),
  transport: icon('layer-transport'),
  inspector: icon('layer-inspector'),
  happiness: icon('layer-happiness'),
} as const;

export const MODERN_DENSITY_ICONS: Readonly<Record<ZoneDensity, string>> = {
  [ZoneDensity.LOW]: icon('density-low'),
  [ZoneDensity.MEDIUM]: icon('density-medium'),
  [ZoneDensity.HIGH]: icon('density-high'),
};

export const MODERN_FARM_ICONS: Readonly<Record<FarmUse, string>> = {
  crops: icon('farming'),
  greenhouse: icon('greenhouse'),
  cattle: icon('cattle-barn'),
  horse: icon('horse-stable'),
  chicken: icon('chicken-house'),
};
