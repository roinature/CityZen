import { BuildingType, ZoneDensity, type PlacedBuilding } from '@cityzen/shared';
import type { GridRect } from './CityBuildings.js';

/** An imported building that stands among the modern city's own (see scripts/lib/tripoCars.mjs). */
export interface ModernModel {
  id: string;
  name: string;
  description: string;
  /** Cells across its front, and back from it. */
  w: number;
  d: number;
  type: BuildingType;
  densities: readonly ZoneDensity[];
  /** Every lot of its site has to have grown this far before it replaces what stood there. */
  level: number;
  /** Cells between two of a kind, 10 unless given. */
  apart?: number;
}

const { ZONE_COMMERCIAL: SHOPS, ZONE_INDUSTRIAL: WORKS, ZONE_RESIDENTIAL: HOMES } = BuildingType;
const { LOW, MEDIUM, HIGH } = ZoneDensity;

export const MODERN_MODELS: readonly ModernModel[] = [
  { id: 'aurelis-tower', name: 'Aurelis Tower', description: 'A curved glass office tower with white balconies and a planted plaza.', w: 3, d: 3, type: SHOPS, densities: [HIGH], level: 3 },
  { id: 'banded-skyscraper', name: 'Banded skyscraper', description: 'A slim office tower banded in white and blue glass.', w: 2, d: 2, type: SHOPS, densities: [HIGH], level: 3 },
  { id: 'courtyard-offices', name: 'Courtyard offices', description: 'A five-storey office block round a courtyard, with plant and stair towers.', w: 4, d: 4, type: SHOPS, densities: [HIGH], level: 2 },
  { id: 'fire-escape-shops', name: 'Fire escape shops', description: 'An old brick walk-up over a row of busy shop fronts.', w: 2, d: 2, type: SHOPS, densities: [MEDIUM], level: 2 },
  { id: 'mansard-brick-block', name: 'Mansard brick block', description: 'A red brick Victorian block with shop windows, a mansard roof and tall chimneys.', w: 2, d: 2, type: SHOPS, densities: [MEDIUM], level: 2 },
  { id: 'red-roof-corner', name: 'Red roof corner', description: 'A cream corner building under a red tiled roof, with a small café terrace.', w: 3, d: 3, type: SHOPS, densities: [MEDIUM], level: 2 },
  { id: 'white-department-store', name: 'White department store', description: 'A narrow white store with wide windows over its shop fronts.', w: 2, d: 1, type: SHOPS, densities: [MEDIUM], level: 2 },
  { id: 'solar-warehouse', name: 'Solar warehouse', description: 'A long warehouse whose curved roof is covered in solar panels.', w: 4, d: 4, type: WORKS, densities: [MEDIUM, HIGH], level: 2 },
  { id: 'aggregate-plant', name: 'Aggregate plant', description: 'Crushers, silos and yellow conveyors on an open works yard.', w: 2, d: 2, type: WORKS, densities: [MEDIUM, HIGH], level: 2 },
  { id: 'light-industry-hall', name: 'Light industry hall', description: 'A two-storey workshop hall in blue and cream panels.', w: 3, d: 3, type: WORKS, densities: [LOW, MEDIUM], level: 2 },
  { id: 'haunted-mansion', name: 'Haunted mansion', description: 'A derelict mansion with a crooked spire. At most one to a neighbourhood.', w: 2, d: 2, type: HOMES, densities: [LOW], level: 2, apart: 40 },
];

const byId = new Map(MODERN_MODELS.map(model => [model.id, model]));
export const modernModel = (id: string): ModernModel | undefined => byId.get(id);
export const MODERN_MODEL_FOLDER = 'models/tripo-buildings';

export interface ModernSite extends GridRect {
  model: ModernModel;
  /** Index into SIDES: the street its front is on. */
  facing: number;
  /** Its lot in the corner at (x, z). */
  lot: PlacedBuilding;
  tiles: PlacedBuilding[];
}

export interface ModernGround {
  /** A lot the site may not take, whatever its zone. */
  taken(lot: PlacedBuilding): boolean;
  paved(x: number, z: number): boolean;
  /** The same number from 0 to 1 every time for a cell. */
  roll(x: number, z: number, salt: number): number;
}

/** The share of lots that a building may be measured out from. A site takes several, so more land than this is covered. */
const SHARE: Partial<Record<BuildingType, number>> = { [SHOPS]: 0.16, [WORKS]: 0.16, [HOMES]: 0.012 };
const APART = 10;
/** East, south, west and north, as in SIDES. */
const FRONTS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;

/**
 * The sites that imported buildings have among a modern town's zones; everything else is built as ever. Sites go by
 * how land is zoned, not by what has grown on it, and the longest zoned come first: neither growth nor new zones
 * move a building that stands. Until all of its lots are grown enough a site is only kept, not built on.
 */
export function planModernSites(zones: readonly PlacedBuilding[], ground: ModernGround): ModernSite[] {
  const at = (x: number, z: number) => `${x},${z}`;
  const free = new Map(zones.filter(lot => SHARE[lot.type] && !ground.taken(lot)).map(lot => [at(lot.position.x, lot.position.z), lot]));
  const offers: Array<ModernSite & { since: number; choice: number }> = [];
  for (const lot of free.values()) {
    const { x, z } = lot.position;
    if (ground.roll(x, z, 401) >= SHARE[lot.type]!) continue;
    const density = lot.density ?? MEDIUM;
    const models = MODERN_MODELS.filter(model => model.type === lot.type && model.densities.includes(density));
    const first = Math.floor(ground.roll(x, z, 402) * models.length), side = Math.floor(ground.roll(x, z, 403) * 4);
    for (let choice = 0; choice < models.length; choice++) {
      const model = models[(first + choice) % models.length];
      for (let turn = 0; turn < 4; turn++) {
        const facing = (side + turn) % 4, [fx, fz] = FRONTS[facing];
        const [w, d] = fx ? [model.d, model.w] : [model.w, model.d];
        const onStreet = Array.from({ length: model.w }, (_, i) => fx
          ? ground.paved(fx > 0 ? x + w : x - 1, z + i) : ground.paved(x + i, fz > 0 ? z + d : z - 1)).every(Boolean);
        if (!onStreet) continue;
        const tiles = Array.from({ length: w * d }, (_, i) => free.get(at(x + i % w, z + Math.floor(i / w))));
        if (!tiles.every((tile): tile is PlacedBuilding => tile?.type === lot.type && (tile.density ?? MEDIUM) === density)) continue;
        offers.push({ x, z, w, d, model, facing, lot, tiles, choice, since: Math.max(...tiles.map(tile => tile.placedAt)) });
        break;
      }
    }
  }
  offers.sort((a, b) => a.since - b.since || a.z - b.z || a.x - b.x || a.choice - b.choice);
  const used = new Set<PlacedBuilding>(), sites: ModernSite[] = [];
  for (const { since: _, choice: __, ...site } of offers) {
    if (site.tiles.some(tile => used.has(tile))) continue;
    const apart = site.model.apart ?? APART;
    if (sites.some(other => other.model === site.model && Math.max(Math.abs(other.x - site.x), Math.abs(other.z - site.z)) < apart)) continue;
    for (const tile of site.tiles) used.add(tile);
    sites.push(site);
  }
  return sites;
}

/** Whether a site has grown enough for its building. */
export const isModernSiteGrown = ({ model, tiles }: ModernSite): boolean => tiles.every(tile => (tile.developmentLevel ?? 0) >= model.level);
