import { MODERN_MODELS } from '../world/modernSites.js';
import { TRIPO_VESSELS } from '../world/TripoVessels.js';
import { WIND_TURBINES } from '../world/WindTurbines.js';
import { DOCKYARD_CRANE } from '../world/FreightPortAssets.js';
import { STREET_MODELS } from '../world/StreetModels.js';
import { TRIPO_VEHICLES } from '../world/TripoVehicles.js';
import { isInBaseGame } from '../world/ExtraModels.js';
import * as THREE from 'three';
import {
  formatMoney, BUILDING_DEFS, BuildingType, ZONE_LEVELS, ZoneDensity, isZone, type PlacedBuilding, type ZoneType } from '@cityzen/shared';
import { BuildingFactory } from '../world/BuildingFactory.js';
import { FREIGHT_PORT_ASSETS } from '../world/FreightPortAssets.js';
import { isBuildingModelReady, loadBuildingModel } from '../world/ImportedBuildings.js';
import { CityBuildings, type CityBuildingsOptions } from '../world/CityBuildings.js';
import { hasServiceModel } from '../world/ServiceModels.js';
import { BASE_GAME_ONLY } from '../world/ResidentialModels.js';
import { indexRoads, SIDEWALK, WALK_Y } from '../world/RoadSurface.js';
import { CITY_STYLES } from '../world/CityStyle.js';
import { createBoatMesh } from '../world/BoatManager.js';
import { loadCargoShip } from '../world/CargoShip.js';
import { PASSENGER_FERRY_FILE } from '../world/PassengerFerry.js';
import { SAILBOAT_FILE } from '../world/Sailboat.js';
import { VESSEL_MODELS } from '../world/VesselModels.js';
import { createServiceVehicleMesh, type ServiceKind } from '../world/ServiceVehicles.js';
import { createGurney, loadGurney } from '../world/Ambulance.js';
import { createTrashCart, createVacuumWand, loadTrashCart, loadVacuumWand } from '../world/GarbageTruck.js';
import { createLootBag, loadLootBag } from '../world/PoliceCar.js';
import { FlyTraveller } from '../world/explore/FlyTraveller.js';
import { loadAqueductKit } from '../world/Aqueduct.js';
import { loadWallKit } from '../world/WallKit.js';
import { FLORA, FLORA_SOURCE, type FloraRole } from '../world/Flora.js';
import { ANIMAL_CATALOG, createAnimalPreview } from '../world/GrazingAnimals.js';
import { MARINE_LIFE_MODELS } from '../world/explore/MarineLife.js';
import { PASCAL_ITEMS } from '../world/explore/PascalItemCatalog.js';
import { formatFlow, formatPower } from './utilityFormat.js';

/**
 * The base game's own buildings, whichever culture is played: DLC models have entries of their own.
 * Without the hidden zone overlay, which would count towards a model's size and triangles.
 */
const BASE_GAME_CITY: CityBuildingsOptions = {
  style: CITY_STYLES.classic, skyline: 1, cultureId: BASE_GAME_ONLY, eraRules: {}, zoneTints: false,
};

interface GalleryObject { object: THREE.Object3D; dispose?: () => void }

export interface GalleryModel {
  id: string;
  name: string;
  category: 'Vehicles' | 'Rail' | 'Aircraft' | 'Boats' | 'Buildings' | 'Infrastructure' | 'Interiors' | 'Props' | 'Weapons' | 'People' | 'Flora' | 'Animals' | 'Wildlife' | 'DLC';
  description: string;
  file?: string;
  /** Direct URL for externally mounted assets (e.g. pngcart DLCs). */
  url?: string;
  /** DLC cart ID that owns this entry, when mounted via pngcart. */
  dlcId?: string;
  /** That cart's readable name, for the gallery's DLC filter. */
  dlcTitle?: string;
  /** The model's path inside that cart. */
  dlcFile?: string;
  /** For a model without `file`: the GLB it loads or the code that builds it, from the repository root. */
  source?: string;
  /** The credits file, when it is not ATTRIBUTION.txt beside the model. */
  credit?: string;
  create?: () => GalleryObject | Promise<GalleryObject>;
  /** Readies the loaded file for the stage. The first of its animations plays. */
  prepare?: (scene: THREE.Object3D) => { object: THREE.Object3D; animations: THREE.AnimationClip[] };
}

// Those that a pack brings are added when it is mounted (see DLCManager).
const imported: Array<[string, string, GalleryModel['category'], string]> = [
  ...TRIPO_VEHICLES.filter(spec => isInBaseGame(spec.id)).map(spec => [`tripo-vehicles/${spec.id}`, spec.name, 'aircraft' in spec ? 'Aircraft' : 'Vehicles', `User-supplied Tripo model. ${'aircraft' in spec ? 'Cruises above city airports.' : 'tank' in spec ? 'Stands in the yard of a modern barracks: walk up to it in Explore and drive it away.' : 'bus' in spec ? 'Runs from the bus depots and on bus lines.' : 'long' in spec ? 'Available in city traffic.' : 'Available in city traffic and parking lots.'}`] as [string, string, GalleryModel['category'], string]),
  ...MODERN_MODELS.filter(model => isInBaseGame(model.id)).map(model => [`tripo-buildings/${model.id}`, model.name, 'Buildings', `${model.description} User-supplied Tripo model that stands here and there in modern towns.`] as [string, string, GalleryModel['category'], string]),
  ...STREET_MODELS.map(model => [`tripo-street/${model.id}`, model.name, model.id.endsWith('roller') ? 'Vehicles' : 'Props', `${model.description} User-supplied Tripo model.`] as [string, string, GalleryModel['category'], string]),
  ...TRIPO_VESSELS.filter(vessel => isInBaseGame(vessel.id)).map(vessel => [`tripo-vessels/${vessel.id}`, vessel.name, 'Boats', `${vessel.description} User-supplied Tripo model.`] as [string, string, GalleryModel['category'], string]),
  ...WIND_TURBINES.map(turbine => [`tripo-turbines/${turbine.id}`, turbine.name, 'Infrastructure', `${turbine.description} User-supplied Tripo model.`] as [string, string, GalleryModel['category'], string]),
  [`freight-port/${DOCKYARD_CRANE[0]}`, ...DOCKYARD_CRANE.slice(1)] as [string, string, GalleryModel['category'], string],
  ['explorer/explorer', 'Explorer', 'People', 'The character you walk as in Explore, from the Microsoft Rocketbox avatar library.'],
  ['workers/construction', 'Construction worker', 'People', 'Microsoft Rocketbox crew assigned to active construction sites.'],
  ['workers/fire', 'Firefighter', 'People', 'Microsoft Rocketbox crew deployed when a fire engine reaches an incident.'],
  ['workers/police', 'Police officer', 'People', 'Microsoft Rocketbox crew deployed when police reach a robbery.'],
  ['workers/medical', 'Medical worker', 'People', 'Microsoft Rocketbox crew deployed when an ambulance reaches an incident.'],
  ['workers/farm', 'Farmhand', 'People', 'Microsoft Rocketbox gardener who works the fields, sheds and pastures of every working farm.'],
  ['renderpeople/nathan', 'Nathan · walking', 'People', 'Renderpeople animated citizen scan.'],
  ['renderpeople/sophia', 'Sophia · idling', 'People', 'Renderpeople animated citizen scan.'],
  ['renderpeople/manuel', 'Manuel · dancing', 'People', 'Renderpeople animated citizen scan.'],
  ['canal-ward/canal-ward', 'Canal Ward · W043', 'Buildings', 'A white and olive canal neighborhood used as a medium-density residential variant.'],
  ['crimson-relay/crimson-relay', 'Crimson Relay · W045', 'Buildings', 'A white and crimson landmark above a glazed podium, used as a medium-density residential variant.'],
  ['brick-block/brick-block', 'Brick corner block', 'Buildings', 'Four storeys of red brick over a row of shop windows with green awnings, meeting the street corner at a chamfered door. Stacked from the PolyPixel street kit and used as a medium-density residential variant.'],
  ['stone-stable/stone-stable', 'Stone stable', 'Buildings', 'A flat-roofed limestone stable with arched stalls under a reed awning, an upper room and stairs to the roof. It stands on the cattle and horse farms of the Egyptian, Israelite and Islamic packs.'],
  ['chevrolet-pickup/pickup', 'Chevrolet pickup', 'Vehicles', 'A classic pickup truck from the city traffic fleet, with an open cargo bed and vintage bodywork.'],
  ['tractor/tractor', 'Farm tractor', 'Vehicles', 'Parked in the yard of every working crop farm: walk up to it in Explore and drive it away.'],
  ['daf-xf/daf-xf-2013', 'DAF XF 2013', 'Vehicles', 'A full-size tractor-trailer from the everyday city traffic fleet, with an orange DAF XF cab and matching box trailer.'],
  ['kansai-spirit/kansai-spirit', 'Kansai Spirit 3.0 TDI', 'Vehicles', 'A tall passenger van from the everyday city traffic fleet, with two-tone bodywork and a sliding side door.'],

  ['glock-17/glock-17', 'Glock 17', 'Weapons', 'The 9 mm pistol sold in the gun shop and carried by the player: matte black polymer frame, satin gunmetal slide and white-dot iron sights.'],
  ['korth-revolver/korth-revolver', 'Korth revolver', 'Weapons', 'The revolver sold in the gun shop and carried by the player: a Korth Super Sport with a polished stainless steel frame, long compensated barrel, adjustable sights and a dark walnut grip.'],
  ['uzi/uzi', 'Uzi', 'Weapons', 'The submachine gun sold in the gun shop and carried by the player: a compact Uzi with its folding stock extended, a suppressor, a vertical foregrip and dark parkerized steel.'],
  ['ak-74/ak-74', 'AK-74', 'Weapons', 'The rifle sold in the gun shop and carried by the player: a classic AK-74 with laminated wood furniture, parkerized steel receiver and an orange bakelite magazine.'],
  ['shotgun/shotgun', 'Pump shotgun', 'Weapons', 'The pump shotgun sold in the gun shop and carried by the player: an Ithaca Model 37 with a blued steel barrel and receiver, a walnut stock and a ribbed walnut pump forend.'],
  ['awm-sniper/awm-sniper', 'Accuracy International AWM', 'Weapons', 'The sniper rifle sold in the gun shop and carried by the player: an olive-drab polymer thumbhole chassis and stock, parkerized steel barrel, receiver and muzzle brake, and a matte black sniper scope with blue-green coated lenses mounted on the top rail.'],
  ['hk-416/hk-416', 'HK416', 'Weapons', 'The HK416 sold in the gun shop and carried by the player: a tactical 5.56 carbine with a railed handguard, flash hider, telescoping stock and 30-round magazine.'],
  ['m4-carbine/m4-carbine', 'M4 carbine', 'Weapons', 'Sold in the gun shop beside the HK416 and handled like it: a black 5.56 carbine with a railed handguard, a fixed front sight and a telescoping stock.'],
  ['walnut-pump-shotgun/walnut-pump-shotgun', 'Walnut pump shotgun', 'Weapons', 'Sold in the gun shop: a pump shotgun with a blued steel barrel and receiver, a ribbed walnut forend and a full walnut stock.'],
  ['glock-19/glock-19', 'Glock 19', 'Weapons', 'Sold in the gun shop: a 9 mm pistol with a shorter frame than the Glock 17.'],
  ['combat-shotgun/combat-shotgun', 'Combat shotgun', 'Weapons', 'Sold in the gun shop: a black 12-gauge with a pistol grip, a skeleton stock, a top rail and ghost-ring sights.'],
  ['breacher-shotgun/breacher-shotgun', 'Breacher shotgun', 'Weapons', 'Sold in the gun shop: a short pump shotgun with a toothed muzzle and four red shells carried on the receiver.'],
  ['shotgun-shells/shotgun-shells', 'Shotgun shells', 'Weapons', 'The ammo pack on the gun shop turntable: a block of blue 12-gauge shells with brass heads.'],
  ['knightly-longsword/knightly-longsword', 'Knightly longsword', 'Weapons', 'Carried by Footmen and Men-at-Arms in medieval warfare and sold by the medieval armourer: a long straight blade with an engraved base, a flared crossguard and a leather grip.'],
  ['infantry-spear/infantry-spear', 'Infantry spear', 'Weapons', 'Carried by the Town Militia in medieval warfare and sold by the medieval armourer: a leaf-shaped iron head on an ash shaft.'],
  ['field-ballista/field-ballista', 'Field ballista', 'Weapons', 'The wheeled siege engine built at the Blacksmith in medieval warfare: a great bow on a timber carriage, with a windlass to draw it.'],
  ['kawasaki-ninja/kawasaki-ninja', '2007 Kawasaki Ninja ZX-10R', 'Vehicles', 'A Kawasaki-green sport motorcycle with black trim, alloy details and a helmeted rider in matching riding gear.'],

  ['kawasaki-ninja/kawasaki-ninja', 'Kawasaki Ninja', 'Vehicles', 'A Kawasaki-green sport motorcycle with black seat and lower fairing, alloy wheels and forks, shown without a rider; in traffic an explorer rides it.'],
  ['ridgeback/ridgeback', 'Ridgeback 1200', 'Vehicles', 'An original V-twin cruiser in copper with a cream spine, a sprung tan saddle, split-spoke cast wheels and stacked upswept exhausts, sold at the car dealership.'],
  ['longhaul/longhaul', 'Longhaul 121', 'Vehicles', 'An original V-twin touring bagger in lime and gloss black with teal-pinned lightning bolts, a shark-nosed fairing, a tinted screen, a touchscreen dash and hard panniers, sold at the car dealership.'],
  ['gigant-road/gigant-road', 'Gigant Road', 'Vehicles', 'A lightweight road bicycle with a teal and black frame, drop handlebars, disc brakes and spoked wheels, sold at the car dealership.'],

  ['fiesta/fiesta', '2009 Ford Fiesta Zetec S', 'Vehicles', 'A sporty three-door hatchback from the everyday city traffic fleet.'],
  ['tree/english-oak', 'English oak', 'Props', 'A broad English oak with textured bark, simplified for instancing. One of the street and park trees; its leaves take the city style\'s foliage colors.'],
  ['civic/civic', 'Honda Civic', 'Vehicles', 'A compact hatchback that travels the city streets as part of the everyday traffic fleet.'],
  ['cheetah/cheetah', 'Cheetah', 'Vehicles', 'A low-slung sports car from the city traffic fleet. Inspect its sculpted body and wide stance.'],
  ['mini-countryman/mini-countryman', 'MINI Countryman', 'Vehicles', 'A compact crossover from the city traffic fleet, combining a tall cabin with distinctive MINI styling.'],
  ['transperth/motor-cab', 'Transperth motor cab', 'Rail', 'The powered cab car of the Transperth A-series electric passenger train.'],
  ['transperth/trailer-cab', 'Transperth trailer cab', 'Rail', 'The unpowered cab car paired with the Transperth A-series motor car in the passenger fleet.'],
  ['class47/locomotive', 'Class 47 locomotive', 'Rail', 'A British diesel locomotive from the passenger train fleet. Inspect the long body, cab ends and bogies.'],
  ['class47/coach', 'Class 47 passenger coach', 'Rail', 'The passenger carriage coupled behind the Class 47 locomotive.'],
  ['glink/glink-tram', 'G:link tram', 'Rail', 'An articulated light rail vehicle from the city passenger fleet. Its joined sections carry passengers through the rail network.'],
  ['tripo-vehicles/vintage-tram', 'Vintage tram', 'Rail', 'A two-car tram in period advertising livery with a trolley pole, supplied by the user. Runs on electrified track and bends at its joint.'],
  ['old-tram/old-tram', 'Old tram', 'Rail', 'A vintage tram from the passenger fleet, with traditional bodywork and rooftop electrical equipment.'],
  ['pubg-helicopter/helicopter', 'PUBG helicopter', 'Aircraft', 'A flyable helicopter with a detailed cabin and independent main and tail rotors. Select it in Explore mode.'],
  ['pubg-helicopter/helipad', 'PUBG helipad', 'Infrastructure', 'The standalone raised landing platform used at the city Helicopter Pad facility.'],
  ['airliner/airliner', 'Airliner', 'Aircraft', 'The twin-engine passenger jet that lands at and takes off from city airports. Model: "Airplane" by Poly by Google, CC BY 3.0.'],
  ['jetliner/jetliner', 'Jetliner', 'Aircraft', 'A twin-jet with winglets that shares the city airports\' gates with the airliner; its tail takes each gate\'s livery.'],
  ['seahawk/seahawk', 'SH-60B Seahawk', 'Aircraft', 'The detailed helicopter available in Explore mode. Inspect the cabin, landing gear, main rotor and tail rotor.'],
  ['nvidia/litter-bin', 'Litter bin (legacy)', 'Props', 'The previous street bin, retained in the collection. City streets now use the matching wood-and-charcoal trash bin.'],
  ['nvidia/storage-crate', 'Storage crate', 'Props', 'An industrial storage prop used around logistics and service areas.'],
  ['nvidia/wood-pallet', 'Wood pallet', 'Props', 'A wooden cargo pallet used to dress industrial and logistics areas.'],
  ['street-bench/street-bench', 'Street bench', 'Props', 'A 1.8-metre street bench with hardwood slats on two black cast-iron side frames, used beside parks and shops.'],
  ['streetlight/streetlight', 'Streetlight', 'Props', 'A stylized charcoal streetlight with a honey-wood collar and warm lamp panel, matching the city park benches. Lights the streets after dark.'],
  ['trash-bin/trash-bin', 'Trash bin', 'Props', 'A stylized open-top street bin with honey-wood slats, a charcoal metal frame and a recessed liner, matching the city benches and streetlights.'],
  ['bus-stop/bus-stop', 'Bus stop', 'Props', 'A single-bay street shelter with a teal roof, frosted frit-pattern glass, an aluminium slat bench, a stop pole and a litter bin, reconstructed from a reference photo with img2threejs. Appears beside shop fronts.'],
  ['tripo-bus-stops/glass-shelter', 'Glass bus shelter', 'Props', 'A dark-framed shelter with glazed sides and a wooden bench, supplied by the user. Stands at some of the city bus stops.'],
  ['tripo-bus-stops/japanese-shelter', 'Japanese bus shelter', 'Props', 'A flat-roofed shelter with a timetable board and slatted bench, supplied by the user. Stands at some of the city bus stops.'],
  ['tripo-bus-stops/retro-shelter', 'Retro bus shelter', 'Props', 'A rounded olive and cream shelter with orange trim, supplied by the user. Stands at some of the city bus stops.'],
  ['fire-hydrant/fire-hydrant', 'Fire hydrant', 'Props', 'A stylized red fire hydrant with charcoal outlet caps and warm brass fittings, matching the city street furniture. Its main outlet faces the road.'],
  ['polypixel-street/newspaper-box', 'Newspaper box', 'Props', 'A weathered blue coin-operated newspaper box from the PolyPixel street kit. Stands at the kerb outside shops.'],
  ['polypixel-street/sandwich-board', 'Sandwich board', 'Props', 'A folding wooden chalkboard from the PolyPixel street kit, set out on the sidewalk by shop fronts.'],
  ['polypixel-street/bus-shelter', 'Bus shelter (PolyPixel)', 'Props', 'A green steel and glass shelter with a slatted bench, from the PolyPixel street kit. Kept in the collection; city bus stops use the teal shelter.'],
  ['polypixel-street/fire-hydrant', 'Fire hydrant (PolyPixel)', 'Props', 'A detailed cast-iron hydrant from the PolyPixel street kit. Kept in the collection; city streets use the stylized red hydrant.'],
  ['polypixel-street/street-tree', 'Street tree (PolyPixel)', 'Props', 'A slender seven-metre street tree with leaf cards, from the PolyPixel street kit. Kept in the collection; streets and parks plant the oak and the generated flora.'],
  ['polypixel-street/manhole-cover', 'Manhole cover', 'Props', 'A cast-iron cover from the PolyPixel street kit. Kept in the collection; the road surface draws its own ironwork.'],
  ['polypixel-street/sewer-grate', 'Sewer grate', 'Props', 'A kerbside storm drain inlet from the PolyPixel street kit. Kept in the collection; the road surface draws its own drains.'],
  ['street-sign/street-sign', 'Street sign', 'Props', 'A junction sign with green blades and a charcoal pole with a honey-wood collar. Live lettering displays the actual street names assigned in Street Atelier.'],
];

function withoutContactShadows(object: THREE.Object3D): THREE.Object3D {
  const shadows: THREE.Mesh[] = [];
  object.traverse(child => {
    if (child instanceof THREE.Mesh && child.name === 'contact-shadow') shadows.push(child);
  });
  for (const shadow of shadows) {
    shadow.removeFromParent(); shadow.geometry.dispose();
    // The texture belongs to the traffic system and is shared with the live city.
    (shadow.material as THREE.Material).dispose();
  }
  return object;
}

const WORLD = 'client/src/world';
const MODELS = 'client/public/models';
const CARGO_SHIP = `${MODELS}/cargo-ship/cargo-ship.glb`;

/** Buildings drawn from a GLB, or by a module of their own. */
const BUILDING_SOURCES: Partial<Record<BuildingType, string>> = {
  [BuildingType.TRANS_AIRPORT]: `${MODELS}/airport/airport.glb`,
  [BuildingType.FIRE_HELICOPTER]: `${MODELS}/pubg-helicopter/helipad.glb`,
  [BuildingType.TOUR_STADIUM]: `${WORLD}/Stadium.ts`,
  [BuildingType.TRANS_HARBOR]: `${WORLD}/MaritimeModels.ts`,
  [BuildingType.WATERFRONT_DOCK]: `${WORLD}/MaritimeModels.ts`,
  [BuildingType.WATERFRONT_MARINA]: `${WORLD}/MaritimeModels.ts`,
  [BuildingType.WATERFRONT_FERRY]: `${WORLD}/MaritimeModels.ts`,
  [BuildingType.WATERFRONT_PORT]: `${WORLD}/MaritimeModels.ts`,
  [BuildingType.STUNT_RAMP]: `${WORLD}/StuntRamps.ts`,
  [BuildingType.CITY_WALL]: `${WORLD}/CityWalls.ts`,
};

/** Follows BuildingFactory.createGalleryModel. */
function buildingSource(type: BuildingType): string {
  const own = BUILDING_SOURCES[type];
  if (own) return own;
  if (type.startsWith('stunt_')) return `${WORLD}/StuntTrack.ts`;
  if (/^(road_|rail_track|rail_electrified|rail_crossing|utility_|park$|parking$)/.test(type)) return `${WORLD}/BuildingFactory.ts`;
  return `${WORLD}/${hasServiceModel(type) ? 'ServiceModels' : 'CityBuildings'}.ts`;
}

export function createGalleryCatalog(): GalleryModel[] {
  const factory = new BuildingFactory();
  const models: GalleryModel[] = imported.map(([file, name, category, description]) => ({
    id: file, name, category, description, file: `models/${file}.glb`,
  }));
  for (const [id, name, category, description] of FREIGHT_PORT_ASSETS) {
    models.push({ id: `freight-port/${id}`, name, category, description, file: `models/freight-port/${id}.glb` });
  }
  const floraUse: Record<FloraRole, string> = {
    tree: 'Planted along streets and in parks', shrub: 'Planted in park corners and back gardens',
    topiary: 'Clipped into park corners and hedges', flower: 'Planted in park flower beds and garden borders',
    grass: 'Planted in tufts around park shrubs',
    marine: 'Sways along the seabed in coastal and deep water',
    reef: 'Grows in colourful coral clusters on the ocean floor',
  };
  for (const plant of FLORA) {
    const styles = plant.styles.length ? ` in ${plant.styles.join(' and ')} cities` : '';
    models.push({
      id: `flora/${plant.id}`, name: plant.name, category: 'Flora', file: plant.file,
      description: `${plant.botanicalName}, about ${plant.height < 3 ? plant.height.toFixed(1) : Math.round(plant.height)} m tall. ${floraUse[plant.role]}${styles}. Generated by ${FLORA_SOURCE}, ${plant.triangles.toLocaleString()} triangles.`,
    });
  }
  for (const { kind, file, title, about } of ANIMAL_CATALOG) {
    models.push({
      id: `animals/${kind}`, name: title, category: 'Animals', description: about, file,
      credit: `${file.slice(0, file.lastIndexOf('/'))}/README.md`,
      prepare: scene => createAnimalPreview(kind, scene),
    });
  }
  for (const creature of MARINE_LIFE_MODELS) {
    models.push({
      id: 'marine-life/' + creature.id,
      name: creature.name,
      category: 'Wildlife',
      file: creature.file,
      description: creature.description,
    });
  }
  for (const { id, name, description, source, sites } of [
    { id: 'new-york-corner', name: 'New York corner apartments', source: `${WORLD}/NewYorkCorner.ts`, sites: [0, 9, 5],
      description: 'Street-level shops wrap the corner below projecting bay windows and iron fire escapes. Additional floors extend the same facade.' },
    { id: 'chinese-corner', name: 'Chinese corner apartments', source: `${WORLD}/ChineseCorner.ts`, sites: [8, 10, 6],
      description: 'Glazed balconies, striped awnings and rooftop signs rise above corner shops as each building develops.' },
  ]) models.push({
    id, name, category: 'Buildings', description, source,
    create: () => {
      const object = new THREE.Group();
      const cities = sites.map((x, i) => {
        const city = new CityBuildings();
        const lots: PlacedBuilding[] = [];
        const address = { placedAt: 0, placedBy: 'gallery' };
        for (let dx = 0; dx < 2; dx++) {
          for (let z = 0; z < 2; z++) lots.push({
            ...address, id: `lot-${dx}-${z}`, type: BuildingType.ZONE_RESIDENTIAL,
            density: ZoneDensity.HIGH, developmentLevel: i + 1, position: { x: x + dx, z },
          });
          lots.push({ ...address, id: `street-${dx}`, type: BuildingType.ROAD_STREET, position: { x: x + dx, z: 2 } });
          lots.push({ ...address, id: `avenue-${dx}`, type: BuildingType.ROAD_STREET, position: { x: x + 2, z: dx } });
        }
        city.rebuild(lots, indexRoads(lots), BASE_GAME_CITY);
        city.update(1);
        city.group.position.x = i * 1.86 - x;
        object.add(city.group);
        return city;
      });
      const sidewalk = new THREE.Mesh(new THREE.BoxGeometry(5.76, 0.035, 2.1), new THREE.MeshStandardMaterial({ color: 0xa4a29d }));
      sidewalk.position.set(2.86, -0.025, 1.01);
      sidewalk.receiveShadow = true;
      object.add(sidewalk);
      return { object, dispose: () => {
        cities.forEach(city => city.clear());
        disposeGalleryObject(object);
      } };
    },
  });
  models.push({
    id: 'courtyard-apartments', name: 'Modern courtyard apartments', category: 'Buildings', source: `${WORLD}/CourtyardApartments.ts`,
    description: 'A street wing fronts a planted garden. New wings frame the courtyard as the site develops, and a penthouse steps back above the street.',
    create: () => {
      const object = new THREE.Group();
      const cities = [0, 3, 4].map((x, i) => {
        const city = new CityBuildings();
        const lots: PlacedBuilding[] = [];
        const address = { placedAt: 0, placedBy: 'gallery' };
        for (let dx = 0; dx < 2; dx++) {
          for (let z = 0; z < 2; z++) lots.push({
            ...address, id: `lot-${dx}-${z}`, type: BuildingType.ZONE_RESIDENTIAL,
            density: ZoneDensity.MEDIUM, developmentLevel: i + 1, position: { x: x + dx, z },
          });
          lots.push({ ...address, id: `road-${dx}`, type: BuildingType.ROAD_STREET, position: { x: x + dx, z: 2 } });
        }
        city.rebuild(lots, indexRoads(lots), BASE_GAME_CITY);
        city.update(1);
        // Turn the garden opening toward the gallery's starting camera.
        city.group.rotation.y = Math.PI;
        city.group.position.set(i * 2.06 + x + 2, 0, 2);
        object.add(city.group);
        return city;
      });
      const pad = new THREE.Mesh(new THREE.BoxGeometry(6.12, 0.04, 2.2), new THREE.MeshStandardMaterial({ color: 0xa9aaa1 }));
      pad.position.set(3.06, -0.02, 1.02);
      pad.receiveShadow = true;
      object.add(pad);
      return { object, dispose: () => {
        cities.forEach(city => city.clear());
        disposeGalleryObject(object);
      } };
    },
  });
  models.push({
    id: 'garden-cottages', name: 'Garden cottages', category: 'Buildings', source: `${WORLD}/GardenCottage.ts`,
    description: 'Entry porch, veranda and pergola cottages. As each develops, it adds a side wing and then an attic dormer.',
    create: () => {
      const object = new THREE.Group();
      const builders = [[11, 1], [0, 1], [2, 1]].map(([x, z], i) => {
        const address = { placedAt: 0, placedBy: 'gallery' };
        const lots: PlacedBuilding[] = [
          { ...address, id: 'cottage', type: BuildingType.ZONE_RESIDENTIAL,
            density: ZoneDensity.LOW, position: { x, z }, developmentLevel: i + 1 },
          { ...address, id: 'street', type: BuildingType.ROAD_STREET, position: { x, z: z + 1 } },
        ];
        const city = new CityBuildings();
        city.rebuild(lots, indexRoads(lots), BASE_GAME_CITY);
        city.update(1);
        city.group.position.set(i - x, 0, -z);
        object.add(city.group);
        return city;
      });
      const garden = new THREE.Mesh(new THREE.BoxGeometry(3, 0.024, 1.12),
        new THREE.MeshStandardMaterial({ color: 0x778961 }));
      garden.receiveShadow = true;
      garden.position.set(1.5, 0.012, 0.52);
      object.add(garden);
      return { object, dispose: () => {
        builders.forEach(city => city.clear());
        disposeGalleryObject(object);
      } };
    },
  });
  models.push({
    id: 'brick-rowhouse-street', name: 'Brick rowhouse street', category: 'Buildings', source: `${WORLD}/BrickRowhouse.ts`,
    description: 'Zone adjoining low-density homes along a paved street. Each address has its own bays, entrance and roofline. A third floor and a setback studio or dormered mansard appear as the home develops.',
    create: () => {
      const city = new CityBuildings();
      const lots: PlacedBuilding[] = [];
      const stages = [1, 2, 3, 3, 1];
      stages.forEach((developmentLevel, x) => {
        const address = { placedAt: 0, placedBy: 'gallery' };
        lots.push({ ...address, id: 'home-' + x, type: BuildingType.ZONE_RESIDENTIAL,
          density: ZoneDensity.LOW, position: { x, z: 0 }, developmentLevel });
        lots.push({ ...address, id: 'street-' + x, type: BuildingType.ROAD_STREET, position: { x, z: 1 } });
      });
      city.rebuild(lots, indexRoads(lots), BASE_GAME_CITY);
      city.update(1);
      const street = new THREE.Group();
      function paving(z: number, depth: number, height: number, color: number) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(stages.length, height, depth), new THREE.MeshStandardMaterial({ color }));
        mesh.position.set(stages.length / 2, height / 2, z);
        mesh.receiveShadow = true;
        street.add(mesh);
      }
      paving(0.5, 1, 0.018, 0x8a8874);
      paving(1.28, 0.56, 0.012, 0x4b4b4c);
      paving(1 - SIDEWALK / 2, SIDEWALK, WALK_Y, 0xb2ada6);
      const object = new THREE.Group();
      object.add(street, city.group);
      return { object, dispose: () => { city.clear(); disposeGalleryObject(street); } };
    },
  });
  for (const [kind, name, source, description] of [
    ['police', 'Police cruiser', `${MODELS}/police-car/police-car.glb`, 'Police interceptor sedan with push bumper, LED lightbar, prisoner cage backseat, and articulated front and rear doors.'],
    ['fire', 'Fire engine', `${MODELS}/fire-truck/fire-truck.glb`, 'Travels from a fire station to emergencies around the city.'],
    ['ambulance', 'Ambulance', `${MODELS}/ambulance/ambulance.glb`, 'Emergency medical vehicle with hollow patient bay, swinging rear double doors, and wheeled gurney.'],
    ['garbage', 'Garbage truck', `${MODELS}/garbage-truck/garbage-truck.glb`, 'Cab-over sanitation truck with hollow rear compactor hopper, cycling packer blade, and side sewage vacuum ports.'],
    ['bus', 'City bus', `${WORLD}/ServiceVehicles.ts`, 'Carries passengers along the city road network. Each bus is one of nine models.'],
  ] as const) {
    models.push({ id: kind, name, category: 'Vehicles', description, source, create: () => {
      const object = withoutContactShadows(createServiceVehicleMesh(kind as ServiceKind).group);
      return { object, dispose: kind === 'police' || kind === 'fire' || kind === 'ambulance' || kind === 'garbage' || kind === 'bus' ? () => object.userData.disposeVehicle() : undefined };
    } });
  }
  models.push({ id: 'ambulance-gurney', name: 'Ambulance gurney', category: 'Vehicles', source: `${MODELS}/ambulance/gurney.glb`, description: 'Articulated wheeled ambulance stretcher with folding undercarriage legs and restraint straps.', create: async () => {
    const template = await loadGurney().catch(() => undefined);
    const { group, dispose } = createGurney(template);
    return { object: group, dispose };
  } });
  models.push({ id: 'garbage-trash-cart', name: 'Sanitation trash cart', category: 'Vehicles', source: `${MODELS}/garbage-truck/trash-cart.glb`, description: 'Wheeled curbside municipal trash cart with hinged lid and garbage bags for rear-hopper dumping.', create: async () => {
    const template = await loadTrashCart().catch(() => undefined);
    const { group, dispose } = createTrashCart(template);
    return { object: group, dispose };
  } });
  models.push({ id: 'police-loot-bag', name: 'Robbery loot bag', category: 'Vehicles', source: `${MODELS}/police-car/loot-bag.glb`, description: 'Bulging canvas heist sack stuffed with cash and gold coins recovered during police robbery arrests.', create: async () => {
    const template = await loadLootBag();
    const object = createLootBag(template);
    return { object };
  } });
  models.push({ id: 'garbage-vacuum-wand', name: 'Sewage vacuum wand', category: 'Vehicles', source: `${MODELS}/garbage-truck/vacuum-wand.glb`, description: 'Heavy-duty sanitation suction wand with flared intake nozzle and quick-connect hose coupling.', create: async () => {
    const template = await loadVacuumWand().catch(() => undefined);
    const { group, dispose } = createVacuumWand(template);
    return { object: group, dispose };
  } });
  for (const [kind, name, description] of [
    ['cargo', 'Cargo ship', 'A container vessel with full-size ISO cargo that brings trade to the city port.'],
    ['ferry', 'Car ferry', 'A double-ended ferry for cars and foot passengers that calls at waterfront ferry terminals.'],
    ['sailboat', 'Sailboat', 'A sailing vessel that visits the marina and cruises local waters.'],
    ['yacht', 'Yacht', 'A leisure vessel that cruises the waterfront and visits the marina.'],
    ['fishing', 'Fishing boat', 'A working boat serving the city fishing docks.'],
  ] as const) {
    const create = async () => {
      if (kind === 'cargo') await loadCargoShip().catch(() => {});
      const { group, wake } = createBoatMesh(kind);
      group.remove(wake); wake.geometry.dispose(); (wake.material as THREE.Material).dispose();
      return { object: group };
    };
    models.push({ id: kind, name, category: 'Boats', description, create,
      source: kind === 'cargo' ? CARGO_SHIP : `${WORLD}/BoatManager.ts`,
      ...(kind === 'ferry' && { file: PASSENGER_FERRY_FILE }),
      ...(kind === 'sailboat' && { file: SAILBOAT_FILE }) });
    if (kind === 'cargo') models.push({ id: 'cargo-ship/cargo-ship', name: 'Cargo Ship 09 · Variant B',
      category: 'Boats', description, credit: 'models/cargo-ship/ATTRIBUTION.txt', source: CARGO_SHIP, create });
  }
  for (const model of VESSEL_MODELS) {
    models.push({ id: model.id, name: model.name, category: 'Boats', description: model.description,
      file: `models/boats/${model.id}.glb` });
  }
  models.push({ id: 'scout', name: 'Light helicopter', category: 'Aircraft', source: `${WORLD}/explore/FlyTraveller.ts`, description: 'The original CityZen scout helicopter available in Explore mode, with a compact cabin and landing skids.', create: () => {
    const traveller = new FlyTraveller('scout');
    // The last child is the flight-only contact shadow.
    traveller.object.children.at(-1)!.visible = false;
    return { object: traveller.object, dispose: () => traveller.dispose() };
  } });
  for (const def of Object.values(BUILDING_DEFS)) {
    if (isZone(def.type)) {
      for (const density of Object.values(ZoneDensity)) {
        ZONE_LEVELS[def.type as ZoneType][density].forEach((level, i) => {
          models.push({ id: `${def.type}-${density}-${i + 1}`, name: `${def.label.replace(' Zone', '')} · ${density} · level ${i + 1}`, category: 'Buildings', source: `${WORLD}/CityBuildings.ts`,
            description: `${density[0].toUpperCase() + density.slice(1)} density development at growth level ${i + 1}. ${level.populationCapacity} resident capacity and ${level.jobs} jobs.`,
            create: async () => {
              const buildings = new CityBuildings();
              buildings.rebuild([{ id: 'gallery', type: def.type, position: { x: 4, z: 4 }, placedBy: 'gallery', placedAt: 0, density, developmentLevel: i + 1 }], new Map(), BASE_GAME_CITY);
              await buildings.whenDrawn();
              buildings.update(1);
              return { object: buildings.group, dispose: () => buildings.clear() };
            },
          });
        });
      }
      continue;
    }
    const infrastructure = /^(road_|rail_track|rail_electrified|rail_crossing|city_wall|utility_)/.test(def.type);
    const effects: string[] = [];
    if (def.effects.jobs) effects.push(`${def.effects.jobs} jobs`);
    if (def.effects.powerGenerationMW) effects.push(`${formatPower(def.effects.powerGenerationMW)} generation`);
    if (def.effects.waterSupplyM3) effects.push(`${formatFlow(def.effects.waterSupplyM3)} water supply`);
    if (def.effects.sewageCapacityM3) effects.push(`${formatFlow(def.effects.sewageCapacityM3)} sewage capacity`);
    if (def.effects.happiness) effects.push(`${def.effects.happiness > 0 ? '+' : ''}${def.effects.happiness} happiness`);
    models.push({ id: def.type, name: def.label, category: infrastructure ? 'Infrastructure' : 'Buildings', source: buildingSource(def.type),
      // Worked out when shown: the era's money may have changed since.
      get description() { return `${def.label} occupies ${def.size.w} × ${def.size.d} city cells and costs ${formatMoney(def.cost)} to build.${effects.length ? ` Provides ${effects.join(', ')}.` : ''}`; },
      ...(def.type === BuildingType.WATER_PUMP_STATION
        ? { file: 'models/pumping-station/pumping-station.glb' }
        : def.type === BuildingType.TOUR_REICHSTAG
          ? { file: 'models/reichstag/reichstag.glb', credit: 'models/reichstag/ATTRIBUTION.txt' }
        : def.type === BuildingType.GAS_STATION
          ? { file: 'models/tripo-buildings/gas-station.glb' }
        : def.type === BuildingType.ENERGY_NUCLEAR_PLANT
          ? { file: 'models/nuclear-plant/nuclear-plant.glb' }
          : def.type === BuildingType.UTILITY_WATER_PIPE
          // An aqueduct in some eras, whose DLC may bring its own model.
          ? { create: () => loadAqueductKit().then(() => ({ object: factory.createGalleryModel(def.type) })) }
          : def.type === BuildingType.CITY_WALL
          ? { create: () => loadWallKit().then(() => ({ object: factory.createGalleryModel(def.type) })) }
          : { create: () => isBuildingModelReady(def.type)
            ? { object: factory.createGalleryModel(def.type) }
            : loadBuildingModel(def.type).then(() => ({ object: factory.createGalleryModel(def.type) })) }),
    });
  }
  const pascalUse = {
    furniture: 'A furnishing', kitchen: 'A kitchen piece', bathroom: 'A bathroom fitting', appliance: 'An appliance',
    outdoor: 'An outdoor piece', structure: 'A building fitting',
  } as const;
  for (const [id, name, kind] of PASCAL_ITEMS) models.push({
    id: `pascal-items/${id}`, name, category: kind === 'outdoor' ? 'Props' : 'Interiors',
    description: `${pascalUse[kind]} from the Pascal Editor catalogue. Pieces placed with Edit Design appear in the building when you walk in.`,
    file: `models/pascal-items/${id}/model.glb`, credit: 'models/pascal-items/ATTRIBUTION.txt',
  });
  return models;
}

/** Gallery objects own their resources; never call this on a live city's shared templates. */
export function disposeGalleryObject(object: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  object.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    geometries.add(child.geometry);
    if (child instanceof THREE.InstancedMesh) child.dispose();
    if (child instanceof THREE.SkinnedMesh) child.skeleton.dispose();
    for (const material of Array.isArray(child.material) ? child.material : [child.material]) {
      materials.add(material);
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) textures.add(value);
    }
  });
  textures.forEach(texture => texture.dispose());
  materials.forEach(material => material.dispose());
  geometries.forEach(geometry => geometry.dispose());
}
