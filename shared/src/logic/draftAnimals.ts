/**
 * Animal-drawn road vehicles (horse carriages, chariots, wagons, ox carts, camel wagons) and how they move.
 *
 * Speeds are in km/h here; the driving code converts with 1 cell/s = 36 km/h
 * (see DRIVING_METRES_PER_CELL in the client).
 */

/** The animal that draws a vehicle. */
export type DraftAnimal = 'horse' | 'ox' | 'camel';
const DRAFT_ANIMALS: readonly string[] = ['horse', 'ox', 'camel'] satisfies DraftAnimal[];
const isDraftAnimal = (name: string | undefined): name is DraftAnimal => DRAFT_ANIMALS.includes(name ?? '');
/** Build of an animal-drawn vehicle: light chariots and buggies, coaches and carriages, or heavy wagons and carts. */
export type DraftBuild = 'light' | 'coach' | 'heavy';

export interface DraftSpec {
  drawnBy: DraftAnimal;
  build: DraftBuild;
}

export interface DraftVehicleLike {
  id?: string;
  name?: string;
  description?: string;
  drawnBy?: string;
  draftBuild?: string;
}

/**
 * Every animal-drawn vehicle shipped in the culture DLC packs, keyed by its pack vehicle id.
 * Used when a pack (or an older packed cart) does not carry `drawnBy` itself.
 */
export const KNOWN_DRAFT_VEHICLES: Readonly<Record<string, DraftSpec>> = {
  // Age of Pyramids: horse-drawn carts and chariots, and the camel's wagon.
  'egyptian-chariot': { drawnBy: 'horse', build: 'light' },
  'stone-sledge': { drawnBy: 'horse', build: 'heavy' },
  'papyrus-cart': { drawnBy: 'horse', build: 'heavy' },
  'medjay-chariot': { drawnBy: 'horse', build: 'light' },
  'nile-water-cart': { drawnBy: 'horse', build: 'heavy' },
  'imhotep-litter': { drawnBy: 'horse', build: 'coach' },
  'reed-basket-cart': { drawnBy: 'horse', build: 'heavy' },
  'nile-passenger-cart': { drawnBy: 'horse', build: 'heavy' },
  'hired-chariot': { drawnBy: 'horse', build: 'light' },
  'camel-wagon': { drawnBy: 'camel', build: 'heavy' },
  // Ancient Greece.
  'olive-ox-cart': { drawnBy: 'ox', build: 'heavy' },
  'greek-chariot': { drawnBy: 'horse', build: 'light' },
  'hoplite-patrol-chariot': { drawnBy: 'horse', build: 'light' },
  'water-amphora-wagon': { drawnBy: 'ox', build: 'heavy' },
  'asclepius-healer-wagon': { drawnBy: 'ox', build: 'heavy' },
  'agora-handcart-omnibus': { drawnBy: 'ox', build: 'heavy' },
  'hire-chariot': { drawnBy: 'horse', build: 'light' },
  // Imperial Rome.
  'chariot': { drawnBy: 'horse', build: 'light' },
  'amphora-cart': { drawnBy: 'ox', build: 'heavy' },
  'patrician-carriage': { drawnBy: 'horse', build: 'coach' },
  'vigiles-wagon': { drawnBy: 'horse', build: 'heavy' },
  'praetorian-chariot': { drawnBy: 'horse', build: 'light' },
  'medicus-cart': { drawnBy: 'horse', build: 'coach' },
  'cloaca-cart': { drawnBy: 'ox', build: 'heavy' },
  'raeda-omnibus': { drawnBy: 'horse', build: 'coach' },
  'cisium-hire-cart': { drawnBy: 'horse', build: 'light' },
  // Edo Japan.
  'gissha-oxcart': { drawnBy: 'ox', build: 'coach' },
  // Medieval Europe.
  'ox-cart': { drawnBy: 'ox', build: 'heavy' },
  'noble-carriage': { drawnBy: 'horse', build: 'coach' },
  'hay-wagon': { drawnBy: 'ox', build: 'heavy' },
  'travelling-coach': { drawnBy: 'horse', build: 'coach' },
  'watch-patrol-cart': { drawnBy: 'horse', build: 'coach' },
  'water-barrel-cart': { drawnBy: 'ox', build: 'heavy' },
  'infirmary-wagon': { drawnBy: 'horse', build: 'coach' },
  'raker-refuse-cart': { drawnBy: 'ox', build: 'heavy' },
  'town-passenger-wagon': { drawnBy: 'horse', build: 'coach' },
  'hired-carriage': { drawnBy: 'horse', build: 'coach' },
  // Viking Norse.
  'norse-ox-cart': { drawnBy: 'ox', build: 'heavy' },
  'timber-sledge': { drawnBy: 'ox', build: 'heavy' },
  'merchant-wagon': { drawnBy: 'ox', build: 'heavy' },
  'huskarl-patrol-cart': { drawnBy: 'horse', build: 'coach' },
  'water-cask-wagon': { drawnBy: 'ox', build: 'heavy' },
  'healer-wagon': { drawnBy: 'ox', build: 'heavy' },
  'midden-cart': { drawnBy: 'ox', build: 'heavy' },
  'passenger-wagon': { drawnBy: 'ox', build: 'heavy' },
  'hired-wagon': { drawnBy: 'ox', build: 'heavy' },
  // Polynesian Island.
  'coconut-ox-cart': { drawnBy: 'ox', build: 'heavy' },
  'tapa-trade-wagon': { drawnBy: 'ox', build: 'heavy' },
  'guardian-patrol-cart': { drawnBy: 'ox', build: 'heavy' },
  'water-gourd-cart': { drawnBy: 'ox', build: 'heavy' },
  'healer-litter-cart': { drawnBy: 'ox', build: 'heavy' },
  'village-wagon': { drawnBy: 'ox', build: 'heavy' },
  // Wild West.
  'conestoga-wagon': { drawnBy: 'ox', build: 'heavy' },
  'concord-stagecoach': { drawnBy: 'horse', build: 'coach' },
  'buckboard-wagon': { drawnBy: 'horse', build: 'coach' },
  'overland-coach': { drawnBy: 'horse', build: 'coach' },
  'sheriff-buggy': { drawnBy: 'horse', build: 'light' },
  'water-tanker-wagon': { drawnBy: 'horse', build: 'heavy' },
  'ambulance-wagon': { drawnBy: 'horse', build: 'coach' },
  'night-soil-wagon': { drawnBy: 'ox', build: 'heavy' },
  'passenger-stagecoach': { drawnBy: 'horse', build: 'coach' },
  'hired-buckboard': { drawnBy: 'horse', build: 'coach' },
};

/** Human-drawn or carried vehicles: slow, but not animals. Never classified as drawn. */
const HUMAN_POWERED = /hand-?cart|handcart|palanquin|rickshaw|jinrikisha|litter carried|pulled by hand|pushed/i;
const OX_WORDS = /\box(en)?\b|ox-drawn|oxcart|bullock/i;
const CAMEL_WORDS = /\bcamels?\b/i;
const HORSE_WORDS = /horse|chariot|carriage|stagecoach|coach|buggy|wagon|cart|drawn by|pulled by/i;

const bareId = (id: string) => id.includes(':') ? id.slice(id.indexOf(':') + 1) : id;

function defaultBuild(animal: DraftAnimal, text: string): DraftBuild {
  if (/chariot|buggy/i.test(text)) return 'light';
  if (animal === 'ox') return 'heavy';
  if (/wagon|cart|sledge/i.test(text)) return 'heavy';
  return 'coach';
}

/**
 * Classifies a DLC vehicle as animal-drawn, or null for motor vehicles, bicycles and hand carts.
 * The explicit `drawnBy` field wins; otherwise the known pack ids; otherwise name/description keywords.
 */
export function draftSpecOf(vehicle: DraftVehicleLike | null | undefined): DraftSpec | null {
  if (!vehicle) return null;
  const text = `${vehicle.id ?? ''} ${vehicle.name ?? ''} ${vehicle.description ?? ''}`;
  if (isDraftAnimal(vehicle.drawnBy)) {
    const build = vehicle.draftBuild === 'light' || vehicle.draftBuild === 'coach' || vehicle.draftBuild === 'heavy'
      ? vehicle.draftBuild
      : (vehicle.id && KNOWN_DRAFT_VEHICLES[bareId(vehicle.id)]?.build) || defaultBuild(vehicle.drawnBy, text);
    return { drawnBy: vehicle.drawnBy, build };
  }
  if (vehicle.drawnBy === 'none' || vehicle.drawnBy === 'motor' || vehicle.drawnBy === 'human') return null;
  if (vehicle.id) {
    const known = KNOWN_DRAFT_VEHICLES[bareId(vehicle.id)];
    if (known) return known;
  }
  if (HUMAN_POWERED.test(text)) return null;
  if (OX_WORDS.test(text)) return { drawnBy: 'ox', build: defaultBuild('ox', text) };
  if (/drawn by|pulled by|camel-drawn/i.test(text) && CAMEL_WORDS.test(text)) return { drawnBy: 'camel', build: defaultBuild('camel', text) };
  if (/drawn by|pulled by|horse-drawn|ox-drawn/i.test(text) && HORSE_WORDS.test(text)) {
    return { drawnBy: 'horse', build: defaultBuild('horse', text) };
  }
  return null;
}

export type Gait = 'stand' | 'backing' | 'walk' | 'trot' | 'canter' | 'gallop';

export interface DraftProfile extends DraftSpec {
  /** Top of each gait, km/h. Oxen only walk. */
  walk: number;
  trot: number;
  canter: number;
  /** Short gallop burst, only with Shift held and stamina left; equals canter when the vehicle cannot gallop. */
  gallop: number;
  /** Backing-up top speed, km/h. */
  reverse: number;
  /** Pulling acceleration from a stand, km/h per second. */
  accel: number;
  /** Slowing when the reins are pulled / brake applied, km/h per second. */
  brake: number;
  /** Coasting slowdown with no reins, km/h per second (carriage mass keeps it rolling). */
  coast: number;
  /** Smallest turning radius, metres. */
  turnRadius: number;
  /** AI traffic cruising speed, km/h. */
  cruise: number;
  /** Strides per second at the fastest gait. */
  strideHz: number;
}

const PROFILES: Record<string, Omit<DraftProfile, keyof DraftSpec>> = {
  'horse:light': { walk: 6.5, trot: 15, canter: 24, gallop: 38, reverse: 3, accel: 6.5, brake: 9, coast: 1.6, turnRadius: 7, cruise: 15, strideHz: 2.6 },
  'horse:coach': { walk: 6, trot: 13.5, canter: 20, gallop: 26, reverse: 2.5, accel: 4.8, brake: 7.5, coast: 1.3, turnRadius: 10, cruise: 13, strideHz: 2.4 },
  'horse:heavy': { walk: 5.5, trot: 11, canter: 15, gallop: 15, reverse: 2.2, accel: 3.6, brake: 6.5, coast: 1.1, turnRadius: 11, cruise: 10, strideHz: 2.1 },
  // A camel sets off slowly and never hurries, but it holds its pace.
  'camel:light': { walk: 5.5, trot: 13, canter: 20, gallop: 28, reverse: 2.2, accel: 4.6, brake: 7, coast: 1.4, turnRadius: 8, cruise: 12, strideHz: 1.9 },
  'camel:coach': { walk: 5.2, trot: 11.5, canter: 16, gallop: 16, reverse: 2, accel: 3.6, brake: 6.2, coast: 1.2, turnRadius: 11, cruise: 10.5, strideHz: 1.8 },
  'camel:heavy': { walk: 5, trot: 10, canter: 12.5, gallop: 12.5, reverse: 1.8, accel: 2.9, brake: 5.6, coast: 1, turnRadius: 12, cruise: 8.5, strideHz: 1.7 },
  'ox:light': { walk: 4.5, trot: 4.5, canter: 4.5, gallop: 4.5, reverse: 1.6, accel: 2.2, brake: 4.5, coast: 0.9, turnRadius: 8, cruise: 4.2, strideHz: 1.1 },
  'ox:coach': { walk: 4.2, trot: 4.2, canter: 4.2, gallop: 4.2, reverse: 1.5, accel: 1.9, brake: 4, coast: 0.8, turnRadius: 10, cruise: 4, strideHz: 1.0 },
  'ox:heavy': { walk: 3.8, trot: 3.8, canter: 3.8, gallop: 3.8, reverse: 1.4, accel: 1.6, brake: 3.6, coast: 0.7, turnRadius: 11, cruise: 3.6, strideHz: 0.95 },
};

export function draftProfile(spec: DraftSpec): DraftProfile {
  return { ...spec, ...PROFILES[`${spec.drawnBy}:${spec.build}`] };
}

/** Gait for a speed in km/h (signed; negative is backing up). */
export function gaitForSpeed(profile: DraftProfile, kmh: number): Gait {
  const s = Math.abs(kmh);
  if (s < 0.4) return 'stand';
  if (kmh < 0) return 'backing';
  if (profile.drawnBy === 'ox' || s <= profile.walk + 0.3) return 'walk';
  if (s <= profile.trot + 0.3) return 'trot';
  if (s <= profile.canter + 0.3) return 'canter';
  return 'gallop';
}

export function gaitLabel(gait: Gait): string {
  return gait === 'stand' ? 'standing' : gait === 'backing' ? 'backing' : gait;
}

/** Share of top speed kept on rough ground: dirt roads and tracks, and open ground off the road. */
export function draftSurfaceFactor(profile: DraftProfile, onRoad: boolean, roadMultiplier: number): number {
  const dirt = onRoad && roadMultiplier <= 0.6;
  if (onRoad && !dirt) return 1;
  // Sand and dirt are what a camel's broad feet are made for.
  if (profile.drawnBy === 'camel') return onRoad ? 0.96 : 0.8;
  // Hooves and iron-shod wooden wheels cope with dirt better than they do with speed; oxen barely notice.
  if (!onRoad) return profile.drawnBy === 'ox' ? 0.7 : profile.build === 'heavy' ? 0.55 : 0.62;
  return profile.drawnBy === 'ox' ? 0.92 : 0.85;
}

/**
 * Share of top speed kept on a slope. `grade` is rise over run along the direction of travel
 * (positive uphill). Animals slow strongly uphill and are held back a little downhill.
 */
export function draftSlopeFactor(profile: DraftProfile, grade: number): number {
  const heavy = profile.build === 'heavy' || profile.drawnBy === 'ox';
  if (grade > 0) return Math.max(heavy ? 0.3 : 0.38, 1 - grade * (heavy ? 4.2 : 3.2));
  return Math.max(0.75, 1 + grade * 1.2);
}
