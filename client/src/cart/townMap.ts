import {
  BuildingType, getSite, isRailTrack, isRoad, loadSiteRegion, isHomeTile, terrainCell, tileOf,
  type CityState,
} from '@cityzen/shared';
import { MAP_COLORS } from '../world/explore/MapPaint.js';

/** What each letter in a town's `cells` stands for. */
export const MAP_LEGEND = {
  '.': { label: 'Open land', color: MAP_COLORS.ground },
  '~': { label: 'Water', color: MAP_COLORS.water },
  '^': { label: 'Steep slope', color: MAP_COLORS.steep },
  '=': { label: 'Road', color: MAP_COLORS.road },
  '#': { label: 'Railway', color: MAP_COLORS.rail },
  R: { label: 'Homes', color: MAP_COLORS.residential },
  C: { label: 'Shops and offices', color: MAP_COLORS.commercial },
  I: { label: 'Industry', color: MAP_COLORS.industrial },
  A: { label: 'Farms', color: '#c9c25a' },
  P: { label: 'Parks', color: '#8fbf6f' },
  S: { label: 'Services', color: MAP_COLORS.service },
} as const;
type MapLetter = keyof typeof MAP_LEGEND;

export interface TownMap {
  name: string;
  /** Where on Earth, when the town is on an Earth site. */
  site?: { id: string; name: string; country: string; latitude: number; longitude: number };
  /** Offset from the site's home tile: tx grows east, tz south. */
  tile: { tx: number; tz: number };
  population: number;
  happiness: number;
  buildings: number;
  /** One string for each row from north to south, one MAP_LEGEND letter for each cell from west to east. */
  cells: string[];
  /** Metres above sea level, row by row like `cells`; null when the terrain is not known. */
  elevations: number[] | null;
}

/** `map.json` in a town cart: the map as open data, for the cart's own page and anything else that wants it. */
export interface MapFile {
  format: 'cityzen-map';
  version: 1;
  exportedAt: number;
  cellMetres: number;
  legend: typeof MAP_LEGEND;
  towns: TownMap[];
}

function letterFor(type: BuildingType): MapLetter {
  if (isRoad(type) || type === BuildingType.RAIL_CROSSING) return '=';
  if (isRailTrack(type)) return '#';
  switch (type) {
    case BuildingType.ZONE_RESIDENTIAL: return 'R';
    case BuildingType.ZONE_COMMERCIAL: return 'C';
    case BuildingType.ZONE_INDUSTRIAL: return 'I';
    case BuildingType.ZONE_AGRICULTURE: return 'A';
    case BuildingType.PARK: case BuildingType.ART_SCULPTURE_PARK: return 'P';
    default: return 'S';
  }
}

export async function describeTown(city: CityState, population: number): Promise<TownMap> {
  const types = new Map(city.buildings.map(b => [b.id, b.type]));
  const size = city.grid.length;
  const cells = Array.from({ length: size }, (_, z) => Array.from({ length: size }, (_, x): MapLetter => {
    const cell = city.grid[x][z];
    const type = types.get(cell.buildingId ?? cell.railId ?? '');
    if (type) return letterFor(type);
    return cell.terrain === 'water' ? '~' : cell.terrain === 'steep' ? '^' : '.';
  }).join(''));

  const site = getSite(city.siteId);
  const tile = tileOf(city);
  let elevations: number[] | null = null;
  if (site) {
    try {
      if (!isHomeTile(tile)) await loadSiteRegion(site.id);
      elevations = Array.from({ length: size * size }, (_, i) =>
        Math.round(terrainCell(site.id, tile.tx * size + i % size, tile.tz * size + Math.floor(i / size)).elevation));
    } catch (err) {
      console.warn('[cart] No terrain for', city.name, err);
    }
  }
  return {
    name: city.name,
    ...(site ? { site: { id: site.id, name: site.name, country: site.country, latitude: site.latitude, longitude: site.longitude } } : {}),
    tile: { tx: tile.tx, tz: tile.tz },
    population,
    happiness: Math.round(city.resources.happiness),
    buildings: city.buildings.length,
    cells,
    elevations,
  };
}
