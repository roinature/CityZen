import { HUMAN_HEIGHT } from './HumanScale.js';

// Match the pumping station's 0.46 m mains and 1.12 m header centreline.
export const METRES_TO_WORLD = HUMAN_HEIGHT / 1.75;
export const PIPE_RADIUS = 0.46 * METRES_TO_WORLD;
export const PIPE_HEIGHT = 1.12 * METRES_TO_WORLD;

export interface PipePoint { x: number; z: number }

/** Local route from an adjacent tile to a station header, clear of the pump trains.
 * The model is Z-up in the source; exported world Z is minus source Y.
 */
export function pumpingStationConnection(start: PipePoint): PipePoint[] {
  const rim = 0.96;
  const port = { x: 6.8 * METRES_TO_WORLD, z: (start.z >= 0 ? 9.3 : -8.1) * METRES_TO_WORLD };
  // Walk the shortest way around the service perimeter to the east-side headers.
  const perimeter = 8 * rim;
  const parameter = ({ x, z }: PipePoint): number => {
    if (x >= rim) return z + rim;
    if (z >= rim) return 2 * rim + rim - x;
    if (x <= -rim) return 4 * rim + rim - z;
    return 6 * rim + x + rim;
  };
  const at = (t: number): PipePoint => {
    t = ((t % perimeter) + perimeter) % perimeter;
    if (t < 2 * rim) return { x: rim, z: t - rim };
    if (t < 4 * rim) return { x: 3 * rim - t, z: rim };
    if (t < 6 * rim) return { x: -rim, z: 5 * rim - t };
    return { x: t - 7 * rim, z: -rim };
  };
  const entry = { x: Math.max(-rim, Math.min(rim, start.x)), z: Math.max(-rim, Math.min(rim, start.z)) };
  const from = parameter(entry);
  let to = parameter({ x: rim, z: port.z });
  while (to < from) to += perimeter;
  if (to - from > perimeter / 2) to -= perimeter;
  const corners: number[] = [];
  for (let k = -4; k <= 8; k++) {
    const t = k * 2 * rim;
    if (t > Math.min(from, to) && t < Math.max(from, to)) corners.push(t);
  }
  corners.sort((a, b) => to >= from ? a - b : b - a);
  return [start, entry, ...corners.map(at), { x: rim, z: port.z }, port]
    .filter((point, index, points) => index === 0 || Math.hypot(point.x - points[index - 1].x, point.z - points[index - 1].z) > 1e-6);
}
