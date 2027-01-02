/**
 * Turns an era from scripts/eras into the culture of a DLC's pack.json.
 *
 * An era names each building once, with its label, its description and the function that builds its model. The labels,
 * icons, toolbar groups and list of buildings that do not exist in the era all follow from that.
 */

/** Civic buildings an era may have. Any that it does not model are disabled. */
const CIVIC = [
  'gov_parliament', 'gov_city_hall', 'gov_courthouse', 'gov_monument', 'tour_museum', 'tour_landmark', 'tour_stadium',
  'art_theater', 'art_gallery', 'art_sculpture_park', 'park', 'edu_university', 'edu_elementary', 'edu_library',
  'health_hospital', 'health_clinic', 'health_cemetery', 'police_station', 'police_hq', 'police_jail', 'fire_station',
  'fire_hq', 'trans_harbor', 'waterfront_dock', 'waterfront_ferry', 'water_pump_station', 'water_tower',
];

/** Buildings that no era before industry has, unless it models one. */
const MODERN = [
  'road_highway', 'road_roundabout', 'road_roundabout_dirt', 'road_roundabout_avenue', 'road_roundabout_highway',
  'rail_track', 'rail_electrified', 'rail_crossing', 'rail_depot', 'rail_freight_yard', 'parking', 'auto_garage',
  'gas_station', 'stunt_ramp', 'stunt_straight', 'stunt_climb', 'stunt_landing', 'stunt_turn_left', 'stunt_turn_right',
  'stunt_loop', 'stunt_corkscrew', 'stunt_wall_ride', 'utility_power_line', 'energy_substation', 'energy_wind_turbine',
  'energy_solar_farm', 'energy_coal_plant', 'energy_nuclear_plant', 'fire_helicopter', 'trans_bus_depot',
  'trans_taxi_station', 'trans_train_station', 'trans_small_airport', 'trans_airport', 'health_research_center',
  'tour_amusement', 'waterfront_marina', 'waterfront_port', 'water_treatment', 'sewage_pump_station',
  'water_sewage_plant', 'police_academy', 'fire_training', 'edu_high_school', 'art_concert_hall',
];

const icon = id => `icons/${id}.webp`;
const model = id => `models/${id}.glb`;
const WATERWORKS = { water_pump_station: 'pump', water_tower: 'tower' };

/** Every model of an era by file name, as [id, build]. One with `supplied` has no build: its GLB is imported (scripts/lib/tripoCars.mjs and tripoTemples.mjs). The town wall is only drawn for its icon. */
export function modelsOf(era) {
  return [
    ...[...Object.values(era.civic), ...era.homes, ...era.shops, ...era.workshops, ...era.vehicles, ...era.boats, era.lamp].map(e => [e.id, e.build]),
    // Made by scripts/build-wall-kits.mjs.
    ...(era.wallModel ? [[era.wallModel]] : []),
  ];
}

/** The culture, given each vehicle's measured length in metres. */
export function cultureOf(era, lengths) {
  const zone = (e, zoneType, i) => ({
    id: e.id, name: e.name, description: e.description, file: model(e.id), kind: 'zone', zoneType,
    densities: e.densities ?? (i ? ['medium', 'high'] : ['low', 'medium']), footprint: { w: e.lot ?? (i ? 3 : 2), d: e.lot ?? (i ? 3 : 2) },
  });
  const overrides = {};
  for (const [type, e] of Object.entries(era.civic)) overrides[type] = { label: e.name, description: e.description, icon: icon(e.id), ...(e.upgrades && { upgrades: e.upgrades }), ...(e.landing && { landing: e.landing }), ...(e.mapIcon && { mapIcon: e.mapIcon }) };
  for (const [type, [label, description, picture]] of Object.entries(era.labels)) overrides[type] = { label, description, icon: icon(picture) };
  const waterworks = Object.fromEntries(Object.entries(era.civic).filter(([type]) => WATERWORKS[type]).map(([type, e]) => [WATERWORKS[type], model(e.id)]));
  return {
    id: era.id,
    ...era.identity,
    rules: {
      cityWalls: era.walls, requiresPower: false, requiresWater: true, requiresSewage: false, roadVehicles: true, boats: true,
      railTraffic: false, airTraffic: false, billboards: false, aqueducts: false, waterWheels: false, roadMarkings: false,
      trafficSignals: false, streetFurniture: { style: 'lantern', lampModel: model(era.lamp.id), hideModernProps: true },
      maxBuildingHeight: era.maxBuildingHeight, pitchedRoofs: era.pitchedRoofs,
    },
    ...(era.wallModel && { wallModel: model(era.wallModel) }),
    waterworksModels: waterworks,
    disabledBuildings: [...MODERN, ...CIVIC].filter(type => !era.civic[type]),
    buildingOverrides: overrides,
    toolbar: {
      categories: Object.fromEntries(Object.entries(era.toolbar.categories).map(([k, [label, picture]]) => [k, { label, icon: icon(picture) }])),
      services: era.toolbar.services.map(([id, label, picture, types]) => ({ id: `${era.prefix}-${id}`, label, icon: icon(picture), types })),
      layers: { water: era.toolbar.water },
    },
    exclusiveResidentialModels: true,
    exclusiveVehicles: true,
    exclusiveBoats: true,
    buildings: [
      ...era.homes.map(e => ({ id: e.id, name: e.name, description: e.description, file: model(e.id), footprint: { w: e.lot ?? 3, d: e.lot ?? 3 }, kind: 'residential', ...(e.densities && { densities: e.densities }) })),
      ...Object.entries(era.civic).filter(([type]) => !WATERWORKS[type])
        .map(([buildingType, e]) => ({ id: e.id, name: e.name, description: e.description, file: model(e.id), kind: 'building', buildingType })),
      ...era.shops.map((e, i) => zone(e, 'commercial', i)),
      ...era.workshops.map((e, i) => zone(e, 'industrial', i)),
    ],
    vehicles: era.vehicles.map(({ build, id, name, description, ...rest }) => ({ id, name, description, file: model(id), lengthMeters: lengths[id], hasLights: false, ...rest })),
    boats: era.boats.map(({ id, name, description, roles, build: _, ...rest }) => ({ id, name, description, file: model(id), roles, ...rest })),
    ...era.life,
    facts: era.facts.map(([id, title, yearLabel, category, summary, body, sourceUrl, relatedBuildings, start]) => {
      const relatedMissionIds = era.missions.filter(m => m.factIds.includes(id)).map(m => m.id);
      return { id, title, yearLabel, category, summary, body, sourceUrl, relatedBuildings, ...(relatedMissionIds.length ? { relatedMissionIds } : {}), ...(start ? { unlockOnStart: true } : {}) };
    }),
    missions: era.missions,
    storyEvents: era.storyEvents,
    scenarios: era.scenarios,
  };
}
