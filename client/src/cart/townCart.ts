import { strFromU8, strToU8 } from 'fflate';
import {
  BRIDGE_PAINTS, BRIDGE_STYLES, BuildingType, CITY_WALL_STYLES, TERRAIN_SAMPLE_METRES, DEFAULT_GRID_SIZE, INITIAL_RESOURCES, MAX_CITY_NAME_LENGTH, ZoneDensity,
  createEmptyGrid, getSite, isFarmUse, normalizeGeoAnchor, isHeading, isTileInRegion, resolveClimate,
  type CityState, type CityWallStyle, type PlacedBuilding, type ResourceState, type SerializedPerson,
} from '@cityzen/shared';
import { CART_LAUNCHER_URL, CartError, encodeCart, gunzip, gzip, readCartFile } from './cartFile.js';
import type { CartFrame } from './frame.js';
import { MAP_LEGEND, describeTown, type MapFile } from './townMap.js';
import { VIEWER_HTML } from './viewerPage.js';

const TOWNS_FILE = 'towns.json.gz';
const MAX_TOWNS_BYTES = 400 << 20;
/** A region is 25 tiles and there are some 50 sites; no real map comes near this. */
const MAX_TOWNS = 500;

/** A town and the people in it, on its way out of a world or into one. */
export interface TownRecord {
  city: CityState;
  /** With empty ids: they are given new ones when they move in. */
  residents: SerializedPerson[];
}

interface TownsFile {
  format: 'cityzen-towns';
  version: 1;
  exportedAt: number;
  towns: TownRecord[];
}

function slug(text: string): string {
  return text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
}

export function townCartName(towns: readonly { city: { name: string } }[]): string {
  return towns.length === 1 ? slug(towns[0].city.name) || 'town' : 'cityzen-map';
}

/** Leaves out who the player is: whoever gets the cart can read everything in it. */
function anonymous({ city, residents }: TownRecord): TownRecord {
  return { city: { ...city, ownerId: '', buildings: city.buildings.map(b => ({ ...b, placedBy: '' })) }, residents };
}

/** What a cart of towns is called, and their map. */
export interface TownCartLabel { id: string; title: string; map: MapFile }

export async function labelTownCart(towns: readonly TownRecord[], exportedAt = Date.now()): Promise<TownCartLabel> {
  if (!towns.length) throw new CartError('There is no town to export');
  const map: MapFile = {
    format: 'cityzen-map', version: 1, exportedAt, cellMetres: TERRAIN_SAMPLE_METRES, legend: MAP_LEGEND,
    towns: await Promise.all(towns.map(town => describeTown(town.city, town.residents.length))),
  };
  const title = towns.length === 1 ? towns[0].city.name : `CityZen map: ${towns.length} towns`;
  // The launcher tells carts apart by id, so exporting a town again replaces its cart.
  const id = `cityzen-${townCartName(towns)}-${slug(towns[0].city.id).slice(0, 8)}`.replace(/-+$/, '');
  return { id, title, map };
}

/** Packs towns into a cart. `drawCover` makes its picture, a PNG, and says which shell it drew around it. */
export async function packTownCart(
  towns: TownRecord[], drawCover: (label: TownCartLabel) => Promise<{ png: Uint8Array; frame?: CartFrame }>, exportedAt = Date.now(),
): Promise<Uint8Array> {
  const label = await labelTownCart(towns, exportedAt);
  const { id, title, map } = label;
  const file: TownsFile = { format: 'cityzen-towns', version: 1, exportedAt, towns: towns.map(anonymous) };
  const { png, frame } = await drawCover(label);
  return encodeCart(png, {
    id, title, author: 'CityZen', entry: 'index.html', width: 1100, height: 800,
    input: ['mouse', 'touch'], orientation: 'any', ...(frame ? { frame } : {}),
  }, {
    'index.html': strToU8(VIEWER_HTML),
    'map.json': strToU8(JSON.stringify(map)),
    [TOWNS_FILE]: await gzip(strToU8(JSON.stringify(file))),
  }, `This picture is a cart: it carries ${towns.length === 1 ? 'a CityZen town' : 'CityZen towns'}. To play, import it in CityZen `
    + `(Menu, Import Cart). To look at the map, add it at ${CART_LAUNCHER_URL}. `
    + 'Share it as a file: apps that re-encode pictures remove what it carries.');
}

/** The towns in a cart, checked: a cart can come from anyone. Throws a CartError the player can read. */
export async function readTownCart(png: Uint8Array): Promise<TownRecord[]> {
  const packed = await readCartFile(png, TOWNS_FILE, MAX_TOWNS_BYTES);
  if (!packed) throw new CartError('This cart has no CityZen town in it');
  let file: Partial<TownsFile> | null;
  try {
    // Names end up in the page, so nothing in the file may hold markup.
    file = JSON.parse(strFromU8(await gunzip(packed, MAX_TOWNS_BYTES)),
      (_key, value: unknown) => typeof value === 'string' ? value.replace(/[<>"`\x00-\x1f\x7f]/g, '') : value) as Partial<TownsFile> | null;
  } catch (err) {
    throw err instanceof CartError ? err : new CartError('The cart is damaged');
  }
  if (file?.format !== 'cityzen-towns' || !Array.isArray(file.towns)) throw new CartError('This cart has no CityZen town in it');
  if (file.version !== 1) throw new CartError('This cart was made by a newer version of CityZen');
  if (!file.towns.length || file.towns.length > MAX_TOWNS) throw new CartError('The cart is damaged');
  return file.towns.map(checkTown);
}

type Loose = Record<string, unknown>;
const isObject = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 100;
const list = (v: unknown): Loose[] => Array.isArray(v) ? v.filter(isObject) : [];
const number = (v: unknown, fallback: number, min = -Infinity, max = Infinity) => isNumber(v) ? Math.min(max, Math.max(min, v)) : fallback;
const inTown = (v: unknown): v is { x: number; z: number } => isObject(v)
  && [v.x, v.z].every(n => Number.isInteger(n) && (n as number) >= 0 && (n as number) < DEFAULT_GRID_SIZE);

const BUILDING_TYPES = new Set<unknown>(Object.values(BuildingType));
const DENSITIES = new Set<unknown>(Object.values(ZoneDensity));
const COUNTS = ['developmentLevel', 'developedAt', 'fleetSize', 'pumpLevel', 'upgradeLevel', 'bridgeLevel', 'retireAt'] as const;

function checkBuilding(raw: Loose): PlacedBuilding | null {
  const { position, farm, construction } = raw;
  if (!isId(raw.id) || !BUILDING_TYPES.has(raw.type) || !inTown(position)) return null;
  const building: PlacedBuilding = {
    id: raw.id, type: raw.type as BuildingType, position: { x: position.x, z: position.z },
    placedBy: '', placedAt: number(raw.placedAt, 0),
  };
  for (const key of COUNTS) if (isNumber(raw[key])) building[key] = raw[key];
  if (DENSITIES.has(raw.density)) building.density = raw.density as ZoneDensity;
  if (raw.orientation === 'NS' || raw.orientation === 'EW') building.orientation = raw.orientation;
  if (raw.flipped === true) building.flipped = true;
  if (isHeading(raw.heading)) building.heading = raw.heading;
  building.bridgeStyle = BRIDGE_STYLES.find(style => style === raw.bridgeStyle);
  building.bridgePaint = BRIDGE_PAINTS.find(paint => paint === raw.bridgePaint);
  if (!building.bridgeStyle) delete building.bridgeStyle;
  if (!building.bridgePaint) delete building.bridgePaint;
  if (isObject(farm) && isFarmUse(farm.use)
    && [farm.w, farm.d].every(n => Number.isInteger(n) && (n as number) > 0 && (n as number) <= DEFAULT_GRID_SIZE)) {
    building.farm = { use: farm.use, w: farm.w as number, d: farm.d as number };
  }
  if (isObject(construction) && isNumber(construction.start) && isNumber(construction.end)) {
    building.construction = { start: construction.start, end: construction.end };
    if (isNumber(construction.dx)) building.construction.dx = construction.dx;
    if (isNumber(construction.dz)) building.construction.dz = construction.dz;
    if (construction.queued === true) building.construction.queued = true;
  }
  return building;
}

function checkResources(raw: Loose): ResourceState {
  const base = INITIAL_RESOURCES;
  const demand = isObject(raw.demand) ? raw.demand : {};
  const rates = isObject(raw.taxRates) ? raw.taxRates : {};
  const taxRate = number(raw.taxRate, base.taxRate, 1, 25);
  return {
    money: number(raw.money, base.money),
    ...(raw.realMoney === true ? { realMoney: true as const } : {}),
    population: number(raw.population, 0, 0),
    happiness: number(raw.happiness, base.happiness, 0, 100),
    taxRate,
    taxRates: {
      residential: number(rates.residential, taxRate, 1, 25),
      commercial: number(rates.commercial, taxRate, 1, 25),
      industrial: number(rates.industrial, taxRate, 1, 25),
    },
    demand: {
      residential: number(demand.residential, 0, -1, 1),
      commercial: number(demand.commercial, 0, -1, 1),
      industrial: number(demand.industrial, 0, -1, 1),
    },
    claimedMilestones: Array.isArray(raw.claimedMilestones) ? raw.claimedMilestones.filter(isId) : [],
    loans: list(raw.loans).filter(l => isId(l.id)
      && [l.principal, l.interestRate, l.termDays, l.totalDue, l.remaining, l.paymentPerTick, l.takenAtTick].every(isNumber),
    ) as unknown as ResourceState['loans'],
    utilityContracts: list(raw.utilityContracts).filter(c => isId(c.id) && isId(c.cityId) && typeof c.cityName === 'string'
      && ['power', 'water', 'sewage', 'waste'].includes(c.kind as string) && [c.amount, c.price, c.signedAtTick].every(isNumber)
      && (c.entry === undefined || (isObject(c.entry) && isNumber(c.entry.along)
        && ['north', 'south', 'east', 'west'].includes(c.entry.direction as string))),
    ) as unknown as ResourceState['utilityContracts'],
  };
}

function checkTown(raw: unknown): TownRecord {
  const damaged = () => new CartError('The cart is damaged');
  if (!isObject(raw) || !isObject(raw.city)) throw damaged();
  const { city } = raw;
  const { grid, clock, tile, tick } = city;
  if (!isId(city.id) || !Array.isArray(city.buildings) || !isObject(city.resources) || !isObject(clock)
    || !Array.isArray(grid) || grid.length !== DEFAULT_GRID_SIZE
    || !grid.every(column => Array.isArray(column) && column.length === DEFAULT_GRID_SIZE && column.every(isObject))) throw damaged();
  const site = getSite(typeof city.siteId === 'string' ? city.siteId : null);
  if (city.siteId && !site) throw new CartError('This cart was made by a newer version of CityZen');

  const buildings = new Map<string, PlacedBuilding>();
  for (const item of list(city.buildings)) {
    const building = checkBuilding(item);
    if (building) buildings.set(building.id, building);
  }
  const cells = createEmptyGrid();
  const slot = (id: unknown) => typeof id === 'string' && buildings.has(id) ? id : null;
  cells.forEach((column, x) => column.forEach((cell, z) => {
    const saved = grid[x][z] as Loose;
    if (saved.terrain === 'water' || saved.terrain === 'steep') cell.terrain = saved.terrain;
    cell.buildingId = slot(saved.buildingId);
    for (const key of ['railId', 'powerLineId', 'waterPipeId', 'sewagePipeId'] as const) {
      const id = slot(saved[key]);
      if (id) cell[key] = id;
    }
  }));

  const checked: CityState = {
    id: city.id,
    name: (typeof city.name === 'string' ? city.name.trim().slice(0, MAX_CITY_NAME_LENGTH) : '') || 'Imported Town',
    ownerId: '',
    grid: cells,
    buildings: [...buildings.values()],
    resources: checkResources(city.resources),
    clock: {
      gameTimeMs: number(clock.gameTimeMs, 0, 0), speed: number(clock.speed, 1, 0),
      gameDay: number(clock.gameDay, 0, 0), gameYear: number(clock.gameYear, 1, 0),
    },
    tick: number(tick, 0, 0),
    createdAt: number(city.createdAt, Date.now()),
    updatedAt: Date.now(),
    busLines: list(city.busLines).filter(line => isId(line.id) && typeof line.name === 'string'
      && /^#[0-9a-f]{6}$/i.test(String(line.color)) && slot(line.startDepotId) && slot(line.endDepotId)
      && Array.isArray(line.stops) && line.stops.every(inTown) && Number.isInteger(line.buses) && (line.buses as number) >= 1 && (line.buses as number) <= 6,
    ).slice(0, 12) as unknown as CityState['busLines'],
  };
  if (site) checked.siteId = site.id;
  if (site && isObject(tile)) {
    const offset = { tx: Number(tile.tx), tz: Number(tile.tz) };
    if (!isTileInRegion(offset)) throw damaged();
    if (offset.tx || offset.tz) checked.tile = offset;
  }
  // The town itself checks these when it is set up; see LocalCityHost.importTowns.
  if (isObject(city.streetNaming)) checked.streetNaming = city.streetNaming as unknown as CityState['streetNaming'];
  if (isId(city.cultureId)) checked.cultureId = city.cultureId;
  const geo = normalizeGeoAnchor(city.geo);
  if (geo) checked.geo = geo;
  if (isNumber(city.startYear) && Math.abs(city.startYear) <= 100_000) checked.startYear = Math.trunc(city.startYear);
  if (isObject(city.eraRules)) {
    const r = city.eraRules as Record<string, unknown>;
    const eraRules: NonNullable<CityState['eraRules']> = {};
    for (const k of ['requiresPower', 'optionalPower', 'requiresWater', 'requiresSewage', 'roadVehicles', 'boats', 'railTraffic', 'airTraffic', 'billboards', 'aqueducts', 'waterWheels', 'pitchedRoofs', 'roadMarkings', 'trafficSignals'] as const) {
      if (typeof r[k] === 'boolean') eraRules[k] = r[k] as boolean;
    }
    if (CITY_WALL_STYLES.some(style => style === r.cityWalls)) eraRules.cityWalls = r.cityWalls as CityWallStyle;
    if (isObject(r.warfare) && typeof (r.warfare as Record<string, unknown>).enabled === 'boolean') {
      const wf = r.warfare as Record<string, unknown>;
      eraRules.warfare = {
        enabled: wf.enabled as boolean,
        ...(typeof wf.style === 'string' ? { style: wf.style as 'medieval' | 'classical' | 'feudal' | 'modern' } : {}),
        ...(typeof wf.enemyFactionName === 'string' ? { enemyFactionName: wf.enemyFactionName } : {}),
      };
    }
    if (isNumber(r.maxBuildingHeight) && r.maxBuildingHeight > 0 && r.maxBuildingHeight <= 20) {
      eraRules.maxBuildingHeight = r.maxBuildingHeight;
    }
    if (typeof r.streetFurniture === 'string' && ['modern', 'roman', 'lantern', 'none'].includes(r.streetFurniture)) {
      eraRules.streetFurniture = r.streetFurniture as 'modern' | 'roman' | 'lantern' | 'none';
    } else if (isObject(r.streetFurniture)) {
      const sf = r.streetFurniture as Record<string, unknown>;
      const style = typeof sf.style === 'string' && ['modern', 'roman', 'lantern', 'none'].includes(sf.style) ? sf.style as 'modern' | 'roman' | 'lantern' | 'none' : undefined;
      eraRules.streetFurniture = {
        ...(style ? { style } : {}),
        ...(typeof sf.hideModernProps === 'boolean' ? { hideModernProps: sf.hideModernProps } : {}),
        ...(typeof sf.lampModel === 'string' ? { lampModel: sf.lampModel } : {}),
        ...(typeof sf.benchModel === 'string' ? { benchModel: sf.benchModel } : {}),
        ...(typeof sf.signModel === 'string' ? { signModel: sf.signModel } : {}),
        ...(typeof sf.signLabelColor === 'string' ? { signLabelColor: sf.signLabelColor } : {}),
      };
    }
    if (Object.keys(eraRules).length) checked.eraRules = eraRules;
  }
  if (isObject(city.climate)) checked.climate = resolveClimate(city.climate);
  if (Array.isArray(city.disabledBuildings)) {
    const validTypes = new Set<string>(Object.values(BuildingType));
    const disabled = city.disabledBuildings.filter((t): t is BuildingType => typeof t === 'string' && validTypes.has(t));
    if (disabled.length) checked.disabledBuildings = [...new Set(disabled)];
  }

  const residents = (Array.isArray(raw.residents) ? raw.residents : []).filter((person): person is SerializedPerson =>
    Array.isArray(person) && isNumber(person[1]) && person[1] >= 0 && person[1] <= 150
    && [3, 4, 5, 6, 7, 8, 9].every(i => isNumber(person[i]) && person[i] >= 0 && person[i] <= 100) && isNumber(person[10]),
  ).map((p): SerializedPerson => ['', p[1], null, p[3], p[4], p[5], p[6], p[7], p[8], p[9], p[10], slot(p[11])]);
  return { city: checked, residents };
}
