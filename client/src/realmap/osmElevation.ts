/**
 * Fetches elevation once from Mapzen Terrain Tiles (Terrarium PNG on AWS S3, free, no API key)
 * and samples it onto CityZen's terrain sculpt lattice (supporting rotated import frames).
 * Attribution: "Elevation: USGS and NOAA via Mapzen Terrain Tiles".
 */
import { DEFAULT_GRID_SIZE, SCULPT_SUBDIVISIONS, sculptSideCount } from '@cityzen/shared';
import type { GeoBounds } from './realMapModel.js';
import { measureBounds } from './osmToCity.js';

export const MAPZEN_TERRARIUM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const ELEVATION_ZOOM = 14;
const TILE_SIZE = 256;
const TILE_TIMEOUT_MS = 12_000;
const METRES_PER_DEG_LAT = 111_320;

/** Decodes a Mapzen Terrarium RGB triplet into metres above sea level. */
export function decodeTerrariumMetres(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

/** Converts (lat, lon) to fractional Web Mercator tile coordinates at zoom z. */
export function latLonToTileFrac(lat: number, lon: number, z: number): { tx: number; ty: number } {
  const n = 2 ** z;
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const latRad = (clampedLat * Math.PI) / 180;
  const tx = ((lon + 180) / 360) * n;
  const ty = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return { tx, ty };
}

async function decodePngRgba(blob: Blob): Promise<Uint8ClampedArray | null> {
  if (typeof createImageBitmap === 'function' && typeof OffscreenCanvas === 'function') {
    const bmp = await createImageBitmap(blob);
    try {
      const canvas = new OffscreenCanvas(bmp.width, bmp.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(bmp, 0, 0);
      return ctx.getImageData(0, 0, bmp.width, bmp.height).data;
    } finally {
      bmp.close();
    }
  }
  if (typeof document === 'undefined' || typeof URL === 'undefined') return null;
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    return ctx.getImageData(0, 0, img.width, img.height).data;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function fetchTileRgba(z: number, x: number, y: number, signal?: AbortSignal): Promise<Uint8ClampedArray | null> {
  const url = MAPZEN_TERRARIUM_URL
    .replace('{z}', String(z))
    .replace('{x}', String(x))
    .replace('{y}', String(y));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TILE_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const res = await fetch(url, { mode: 'cors', signal: controller.signal });
    if (!res.ok) return null;
    const blob = await res.blob();
    return await decodePngRgba(blob);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

export type ElevationTileMap = Map<string, Uint8ClampedArray>;

/**
 * Fetches Mapzen Terrarium tiles covering bounds (with enough margin for any ±45° rotation).
 */
export async function fetchElevationTiles(
  bounds: GeoBounds,
  signal?: AbortSignal,
): Promise<ElevationTileMap | null> {
  const m = measureBounds(bounds);
  // Margin by sqrt(2) so a rotated square still lands inside the fetched tiles
  const spanM = Math.max(m.widthMetres, m.heightMetres, 1) * Math.SQRT2;
  const cosLat = Math.max(0.05, Math.cos((m.centerLat * Math.PI) / 180));
  const halfLat = spanM / (2 * METRES_PER_DEG_LAT);
  const halfLon = spanM / (2 * METRES_PER_DEG_LAT * cosLat);

  const tl = latLonToTileFrac(m.centerLat + halfLat, m.centerLon - halfLon, ELEVATION_ZOOM);
  const br = latLonToTileFrac(m.centerLat - halfLat, m.centerLon + halfLon, ELEVATION_ZOOM);
  const minTx = Math.floor(tl.tx);
  const maxTx = Math.floor(br.tx);
  const minTy = Math.floor(tl.ty);
  const maxTy = Math.floor(br.ty);

  if ((maxTx - minTx + 1) * (maxTy - minTy + 1) > 9) return null;

  const tileCoords: Array<{ x: number; y: number; key: string }> = [];
  for (let ty = minTy; ty <= maxTy; ty++) {
    for (let tx = minTx; tx <= maxTx; tx++) {
      tileCoords.push({ x: tx, y: ty, key: `${tx},${ty}` });
    }
  }

  const loaded = await Promise.all(
    tileCoords.map(async t => ({ key: t.key, rgba: await fetchTileRgba(ELEVATION_ZOOM, t.x, t.y, signal) })),
  );
  const tiles: ElevationTileMap = new Map();
  for (const item of loaded) {
    if (item.rgba && item.rgba.length >= TILE_SIZE * TILE_SIZE * 4) {
      tiles.set(item.key, item.rgba);
    }
  }
  return tiles.size > 0 ? tiles : null;
}

/**
 * Samples fetched Mapzen tiles onto CityZen's (64 * SCULPT_SUBDIVISIONS + 1)^2 lattice,
 * rotated by rotationDeg to match osmToCity's dominant-bearing projection.
 */
export function sampleElevationLattice(
  tiles: ElevationTileMap | null,
  bounds: GeoBounds,
  rotationDeg = 0,
  gridSize = DEFAULT_GRID_SIZE,
): Float32Array | null {
  if (!tiles || tiles.size === 0) return null;
  const n = Math.max(1, Math.round(gridSize));
  const side = sculptSideCount(n, SCULPT_SUBDIVISIONS);
  const m = measureBounds(bounds);
  const spanM = Math.max(m.widthMetres, m.heightMetres, 1);
  const halfM = spanM / 2;
  const cosLat = Math.max(0.05, Math.cos((m.centerLat * Math.PI) / 180));
  const rad = (rotationDeg * Math.PI) / 180;
  const cosR = Math.cos(rad);
  const sinR = Math.sin(rad);

  const out = new Float32Array(side * side);
  out.fill(NaN);

  for (let iz = 0; iz < side; iz++) {
    // iz = 0 is -halfM (North in rotated grid), iz = side - 1 is +halfM (South in rotated grid)
    const rz = -halfM + (iz / (side - 1)) * spanM;
    for (let ix = 0; ix < side; ix++) {
      const rx = -halfM + (ix / (side - 1)) * spanM;
      // Inverse of projector rotation (-rad) is +rad:
      const dxM = rx * cosR - rz * sinR;
      const dzM = rx * sinR + rz * cosR;
      const lat = m.centerLat - dzM / METRES_PER_DEG_LAT;
      const lon = m.centerLon + dxM / (METRES_PER_DEG_LAT * cosLat);
      const { tx, ty } = latLonToTileFrac(lat, lon, ELEVATION_ZOOM);
      const tileX = Math.floor(tx);
      const tileY = Math.floor(ty);
      const rgba = tiles.get(`${tileX},${tileY}`);
      if (!rgba) continue;
      const px = Math.min(TILE_SIZE - 1, Math.max(0, Math.floor((tx - tileX) * TILE_SIZE)));
      const py = Math.min(TILE_SIZE - 1, Math.max(0, Math.floor((ty - tileY) * TILE_SIZE)));
      const off = (py * TILE_SIZE + px) * 4;
      out[iz * side + ix] = decodeTerrariumMetres(rgba[off], rgba[off + 1], rgba[off + 2]);
    }
  }

  return out;
}

/** Convenience wrapper that fetches and samples in one step. */
export async function fetchElevationLattice(
  bounds: GeoBounds,
  signal?: AbortSignal,
  rotationDeg = 0,
  gridSize = DEFAULT_GRID_SIZE,
): Promise<Float32Array | null> {
  const tiles = await fetchElevationTiles(bounds, signal);
  return sampleElevationLattice(tiles, bounds, rotationDeg, gridSize);
}
