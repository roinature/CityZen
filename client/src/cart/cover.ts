import { drawFrame, type CartFrame, type FrameStyle } from './frame.js';
import type { TownCartLabel } from './townCart.js';
import { MAP_LEGEND, type MapFile } from './townMap.js';

const SIZE = 768;
const BAND = 104;
const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/**
 * Draws a cart's picture: `photo`, a square one of a town in 3D, or without one the towns' map (that of
 * the region with the most towns). It goes in a cartridge shell that bears the towns' name, or without a
 * shell has the name written over it.
 */
export function drawTownCover(
  label: TownCartLabel, photo: HTMLCanvasElement | null, style: FrameStyle | null,
): { canvas: HTMLCanvasElement; frame?: CartFrame } {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No canvas to draw the cover on');
  if (photo) ctx.drawImage(photo, 0, 0, SIZE, SIZE);
  else drawMap(ctx, label.map, style ? SIZE : SIZE - BAND);
  if (style) return drawFrame(canvas, style, label);
  drawCaption(ctx, label, !!photo);
  return { canvas };
}

export async function toPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Could not draw the cover');
  return new Uint8Array(await blob.arrayBuffer());
}

function drawCaption(ctx: CanvasRenderingContext2D, { map, title }: TownCartLabel, overPhoto: boolean): void {
  if (overPhoto) {
    const shade = ctx.createLinearGradient(0, SIZE - 2 * BAND, 0, SIZE);
    shade.addColorStop(0, 'rgba(10, 18, 14, 0)');
    shade.addColorStop(0.55, 'rgba(10, 18, 14, 0.66)');
    shade.addColorStop(1, 'rgba(10, 18, 14, 0.88)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, SIZE - 2 * BAND, SIZE, 2 * BAND);
  }

  const people = map.towns.reduce((sum, t) => sum + t.population, 0);
  const place = map.towns.length === 1 && map.towns[0].site ? `${map.towns[0].site.name}, ${map.towns[0].site.country} · ` : '';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f2f7f3';
  let size = 42;
  do ctx.font = `700 ${size}px ${FONT}`; while (ctx.measureText(title).width > SIZE - 56 && --size > 18);
  ctx.fillText(title, 28, SIZE - BAND + 40, SIZE - 56);
  ctx.fillStyle = overPhoto ? '#d3e0d8' : '#9db5a6';
  ctx.font = `500 22px ${FONT}`;
  ctx.fillText(`${place}${people.toLocaleString()} residents · CityZen`, 28, SIZE - BAND + 78, SIZE - 56);
}

/** Draws the map over the top `height` pixels. */
function drawMap(ctx: CanvasRenderingContext2D, map: MapFile, height: number): void {
  ctx.fillStyle = '#16221c';
  ctx.fillRect(0, 0, SIZE, SIZE);

  const regions = new Map<string, MapFile['towns']>();
  map.towns.forEach((town, i) => {
    const key = town.site?.id ?? `#${i}`;
    regions.set(key, [...regions.get(key) ?? [], town]);
  });
  const towns = [...regions.values()].sort((a, b) => b.length - a.length)[0];
  const west = Math.min(...towns.map(t => t.tile.tx)), east = Math.max(...towns.map(t => t.tile.tx));
  const north = Math.min(...towns.map(t => t.tile.tz)), south = Math.max(...towns.map(t => t.tile.tz));
  const across = Math.max(east - west, south - north) + 1;
  // One town fills the width, with its north and south edges cropped; several are shown whole.
  const tile = across === 1 ? SIZE : height / across;
  const left = (SIZE - tile * (east - west + 1)) / 2;
  const top = (height - tile * (south - north + 1)) / 2;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, SIZE, height);
  ctx.clip();
  for (const town of towns) {
    const cell = tile / town.cells.length;
    const x0 = left + (town.tile.tx - west) * tile, y0 = top + (town.tile.tz - north) * tile;
    town.cells.forEach((row, z) => [...row].forEach((letter, x) => {
      ctx.fillStyle = MAP_LEGEND[letter as keyof typeof MAP_LEGEND].color;
      // Whole pixels, so that no seams show between cells.
      const px = Math.round(x0 + x * cell), py = Math.round(y0 + z * cell);
      ctx.fillRect(px, py, Math.round(x0 + (x + 1) * cell) - px, Math.round(y0 + (z + 1) * cell) - py);
    }));
  }
  ctx.restore();
}
