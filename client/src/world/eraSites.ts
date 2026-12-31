import type { PlacedBuilding } from '@cityzen/shared';
import type { GridRect } from './CityBuildings.js';

/** A pack's zone model and the site it is made for, in cells. */
export interface EraModel {
  id: string;
  w: number;
  d: number;
}

/** The land one pack building stands on. */
export interface EraSite extends GridRect {
  model: EraModel;
  /** The tile whose zone the building is for. */
  owner: PlacedBuilding;
  /** The zoned tiles that belong to it; the rest of its land is open ground it has spread over. */
  tiles: PlacedBuilding[];
}

export interface EraGround {
  /** Empty land that nothing is built or zoned on. */
  open(x: number, z: number): boolean;
  paved(x: number, z: number): boolean;
  /** The same number from 0 to 1 every time for a cell. */
  roll(x: number, z: number): number;
}

/** A building may stand on a site smaller than its own, but not be drawn at less than this share of its size. */
const LEAST_SCALE = 0.6;
/** How far a site takes in strips beside it that are too narrow to build on. */
const MOST_SPAN = 6;
const TIGHT_SITES = [[3, 3], [3, 2], [2, 3], [2, 2]] as const;

/** The sites a model may stand on: its own, then smaller ones. */
function sitesFor({ w, d }: EraModel): Array<readonly [number, number]> {
  return [[w, d], ...TIGHT_SITES.filter(([tw, td]) => tw <= w && td <= d && (tw < w || td < d)
    && Math.min(tw / w, td / d) >= LEAST_SCALE)];
}

/**
 * Shares zoned tiles out among a pack's buildings, each on a site big enough to be drawn at about its own size.
 * It goes by how the land is zoned, not by what has grown on it, so nothing moves while a town fills up: a building
 * stands once any of its tiles has developed.
 */
export function planEraSites(tiles: readonly PlacedBuilding[], modelsFor: (tile: PlacedBuilding) => readonly EraModel[], ground: EraGround): EraSite[] {
  const at = (x: number, z: number) => `${x},${z}`;
  const free = new Map(tiles.map(tile => [at(tile.position.x, tile.position.z), tile]));
  const order = [...tiles].sort((a, b) => a.position.z - b.position.z || a.position.x - b.position.x);
  const spread = new Set<string>();
  const sites: EraSite[] = [];

  const cells = (rect: GridRect): Array<[number, number]> =>
    Array.from({ length: rect.w * rect.d }, (_, i) => [rect.x + i % rect.w, rect.z + Math.floor(i / rect.w)]);
  const freeFor = (tile: PlacedBuilding, x: number, z: number) => free.get(at(x, z))?.type === tile.type;
  const openAt = (x: number, z: number) => !spread.has(at(x, z)) && ground.open(x, z);
  const take = (rect: GridRect): PlacedBuilding[] => cells(rect).flatMap(([x, z]) => {
    const tile = free.get(at(x, z));
    if (!tile) spread.add(at(x, z));
    free.delete(at(x, z));
    return tile ? [tile] : [];
  });
  /** The models a tile may have, starting from its own pick. */
  const poolFor = (tile: PlacedBuilding): EraModel[] => {
    const models = modelsFor(tile), first = Math.floor(ground.roll(tile.position.x, tile.position.z) * models.length);
    return [...models.slice(first), ...models.slice(0, first)];
  };
  const run = (tile: PlacedBuilding, dx: number, dz: number) => {
    let length = 0;
    while (length <= MOST_SPAN && freeFor(tile, tile.position.x + dx * length, tile.position.z + dz * length)) length++;
    return length;
  };

  const onStreet = (rect: GridRect) => {
    for (let i = 0; i < rect.w; i++) if (ground.paved(rect.x + i, rect.z - 1) || ground.paved(rect.x + i, rect.z + rect.d)) return true;
    for (let i = 0; i < rect.d; i++) if (ground.paved(rect.x - 1, rect.z + i) || ground.paved(rect.x + rect.w, rect.z + i)) return true;
    return false;
  };
  /** The best place of this size that takes in a tile: at a street, with as much of its own zone as can be. */
  const placeRound = (tile: PlacedBuilding, w: number, d: number, usable: (x: number, z: number) => boolean): GridRect | undefined => {
    let best = -1, found: GridRect | undefined;
    for (let dx = 0; dx < w; dx++) for (let dz = 0; dz < d; dz++) {
      const rect = { x: tile.position.x - dx, z: tile.position.z - dz, w, d }, land = cells(rect);
      if (!land.every(([x, z]) => freeFor(tile, x, z) || usable(x, z))) continue;
      const score = land.filter(([x, z]) => freeFor(tile, x, z)).length + (onStreet(rect) ? 100 : 0);
      if (score > best) { best = score; found = rect; }
    }
    return found;
  };

  // A zone only one tile wide, with no open land to spread over, shares the land of the zones beside it: a corner
  // shop has homes over it. This comes first, while that land is still to be had.
  const seen = new Set<string>();
  for (const first of order) {
    if (seen.has(at(first.position.x, first.position.z))) continue;
    const zone = [first];
    seen.add(at(first.position.x, first.position.z));
    for (const { position: { x, z } } of zone) for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      const key = at(x + dx, z + dz), next = free.get(key);
      if (next?.type === first.type && !seen.has(key)) { seen.add(key); zone.push(next); }
    }
    const wide = zone.some(({ position: { x, z } }) => [[1, 0], [0, 1], [1, 1]].every(([dx, dz]) => freeFor(first, x + dx, z + dz)));
    if (wide) continue;
    for (const tile of zone) {
      if (!freeFor(tile, tile.position.x, tile.position.z)) continue;
      const pool = poolFor(tile);
      if (pool.some(model => sitesFor(model).some(([w, d]) => placeRound(tile, w, d, openAt)))) continue;
      // As little of the neighbours' land as will do.
      const options = pool.flatMap(model => sitesFor(model).map(([w, d]) => ({ model, w, d }))).sort((a, b) => a.w * a.d - b.w * b.d);
      for (const { model, w, d } of options) {
        const rect = placeRound(tile, w, d, (x, z) => free.has(at(x, z)) || openAt(x, z));
        if (!rect) continue;
        sites.push({ ...rect, model, owner: tile, tiles: take(rect) });
        break;
      }
    }
  }

  // Then whole sites, preferring those that leave no strip one tile wide behind them.
  for (const tile of order) {
    const { x, z } = tile.position;
    if (!freeFor(tile, x, z)) continue;
    const across = run(tile, 1, 0), down = run(tile, 0, 1);
    const fits = poolFor(tile).flatMap(model => sitesFor(model).map(([w, d]) => ({ x, z, w, d, model })))
      .filter(site => site.w <= across && site.d <= down && cells(site).every(([cx, cz]) => freeFor(tile, cx, cz)));
    const { model, ...rect } = fits.find(site => across - site.w !== 1 && down - site.d !== 1) ?? fits[0] ?? {};
    if (model) sites.push({ ...rect as GridRect, model, owner: tile, tiles: take(rect as GridRect) });
  }

  // A strip all along the side of a site becomes part of its yard.
  for (const site of sites) {
    const { owner } = site;
    const sides: Array<() => { strip: GridRect; grown: GridRect }> = [
      () => ({ strip: { x: site.x + site.w, z: site.z, w: 1, d: site.d }, grown: { x: site.x, z: site.z, w: site.w + 1, d: site.d } }),
      () => ({ strip: { x: site.x, z: site.z + site.d, w: site.w, d: 1 }, grown: { x: site.x, z: site.z, w: site.w, d: site.d + 1 } }),
      () => ({ strip: { x: site.x - 1, z: site.z, w: 1, d: site.d }, grown: { x: site.x - 1, z: site.z, w: site.w + 1, d: site.d } }),
      () => ({ strip: { x: site.x, z: site.z - 1, w: site.w, d: 1 }, grown: { x: site.x, z: site.z - 1, w: site.w, d: site.d + 1 } }),
    ];
    for (const side of sides) {
      const { strip, grown } = side();
      if (Math.max(grown.w, grown.d) > MOST_SPAN || !cells(strip).every(([x, z]) => freeFor(owner, x, z))) continue;
      site.tiles.push(...take(strip));
      Object.assign(site, grown);
    }
  }

  // What is left is too narrow by itself, so it spreads over open land beside it, towards a street if it can.
  for (const tile of order) {
    const { x, z } = tile.position;
    if (!freeFor(tile, x, z)) continue;
    for (const { model, w, d } of poolFor(tile).flatMap(model => sitesFor(model).map(([w, d]) => ({ model, w, d })))) {
      const rect = placeRound(tile, w, d, openAt);
      if (!rect) continue;
      sites.push({ ...rect, model, owner: tile, tiles: take(rect) });
      break;
    }
  }

  // Hemmed in on every side: part of the yard next door, of its own zone if it can be, or failing that the smallest building, on the one tile.
  const owners = new Map(sites.flatMap(site => cells(site).map(([x, z]) => [at(x, z), site] as const)));
  for (const tile of order) {
    const { x, z } = tile.position;
    if (!freeFor(tile, x, z)) continue;
    free.delete(at(x, z));
    const beside = [[1, 0], [0, 1], [-1, 0], [0, -1]].flatMap(([dx, dz]) => owners.get(at(x + dx, z + dz)) ?? []);
    let site = beside.find(next => next.owner.type === tile.type) ?? beside.find(next => next.w * next.d > 1);
    if (site) site.tiles.push(tile);
    else {
      const model = poolFor(tile).reduce((least, next) => next.w * next.d < least.w * least.d ? next : least);
      sites.push(site = { x, z, w: 1, d: 1, model, owner: tile, tiles: [tile] });
    }
    owners.set(at(x, z), site);
  }
  return sites;
}
