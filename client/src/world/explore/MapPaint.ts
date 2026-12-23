import { BuildingType, isRailTrack, isRoad, type Grid } from '@cityzen/shared';

/** Pixels per cell in a tile's cached picture. */
export const MAP_PX_PER_CELL = 4;

export const MAP_COLORS = {
  outside: '#2b3a30',
  ground: '#b9cc98',
  road: '#4d5157',
  rail: '#7d6f5f',
  residential: '#79b46a',
  commercial: '#5b8fd4',
  industrial: '#d4ae4a',
  service: '#c98d6b',
  water: '#5c9fd2',
  steep: '#a88f63',
};

/** The colour of the GPS route, on the minimap and the full map. */
export const ROUTE_COLOR = '#b46cff';
export const WAYPOINT_COLOR = '#ff4fa3';

/** Paints one tile's cells into `img`, one pixel block per cell. */
export function paintTileImage(img: HTMLCanvasElement, grid: Grid, typeOf: (id: string) => BuildingType | undefined): void {
  const size = grid.length;
  img.width = img.height = size * MAP_PX_PER_CELL;
  const ctx = img.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = MAP_COLORS.ground;
  ctx.fillRect(0, 0, img.width, img.height);
  for (let x = 0; x < size; x++) {
    for (let z = 0; z < size; z++) {
      const cell = grid[x][z];
      let color: string | null = null;
      if (cell.terrain) color = MAP_COLORS[cell.terrain];
      else if (cell.buildingId || cell.railId) {
        const type = typeOf((cell.buildingId ?? cell.railId)!);
        if (!type) continue;
        if (isRoad(type) || type === BuildingType.RAIL_CROSSING) color = MAP_COLORS.road;
        else if (isRailTrack(type)) color = MAP_COLORS.rail;
        else if (type === BuildingType.ZONE_RESIDENTIAL) color = MAP_COLORS.residential;
        else if (type === BuildingType.ZONE_COMMERCIAL) color = MAP_COLORS.commercial;
        else if (type === BuildingType.ZONE_INDUSTRIAL) color = MAP_COLORS.industrial;
        // Parks are open ground, not a place to go to.
        else if (type === BuildingType.PARK || type === BuildingType.ART_SCULPTURE_PARK) color = MAP_COLORS.ground;
        else color = MAP_COLORS.service;
      }
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(x * MAP_PX_PER_CELL, z * MAP_PX_PER_CELL, MAP_PX_PER_CELL, MAP_PX_PER_CELL);
    }
  }
}

/** A place's marker, at (x, y) in canvas pixels. */
export interface PlaceMark { x: number; y: number; color: string; icon: string }

/**
 * Draws places as round badges with their icon, `radius` pixels across the
 * middle. Where badges would pile up the earlier one in the list keeps its
 * icon and the others shrink to dots.
 */
export function drawPlaces(ctx: CanvasRenderingContext2D, places: readonly PlaceMark[], radius: number): void {
  const badges: PlaceMark[] = [], dots: PlaceMark[] = [];
  const apart = radius * 1.7;
  for (const place of places) {
    (badges.some(b => Math.hypot(b.x - place.x, b.y - place.y) < apart) ? dots : badges).push(place);
  }
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${Math.round(radius * 1.15)}px system-ui, sans-serif`;
  ctx.strokeStyle = '#ffffff';
  const disc = (place: PlaceMark, r: number, edge: number) => {
    ctx.beginPath();
    ctx.arc(place.x, place.y, r, 0, Math.PI * 2);
    ctx.fillStyle = place.color;
    ctx.fill();
    ctx.lineWidth = edge;
    ctx.stroke();
  };
  for (const dot of dots) disc(dot, 2.5, 0.75);
  for (const badge of badges) {
    disc(badge, radius, 1.5);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(badge.icon, badge.x, badge.y + 0.5);
  }
  ctx.restore();
}

/** A waypoint pin, its point at (x, y) in canvas pixels. */
export function drawPin(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(-size * 0.15, -size * 0.45, -size * 0.6, -size * 0.6, -size * 0.6, -size);
  ctx.arc(0, -size, size * 0.6, Math.PI, 0);
  ctx.bezierCurveTo(size * 0.6, -size * 0.6, size * 0.15, -size * 0.45, 0, 0);
  ctx.closePath();
  ctx.fillStyle = WAYPOINT_COLOR;
  ctx.strokeStyle = '#1b1b1b';
  ctx.lineWidth = 1.5;
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, -size, size * 0.24, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();
}

/** The player's arrow at (x, y), pointing `angle` radians clockwise from up. */
export function drawPlayerArrow(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, scale = 1): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);
  ctx.fillStyle = '#ff6d3a';
  ctx.strokeStyle = '#1b1b1b';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, -8);
  ctx.lineTo(6, 6);
  ctx.lineTo(0, 3);
  ctx.lineTo(-6, 6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}
