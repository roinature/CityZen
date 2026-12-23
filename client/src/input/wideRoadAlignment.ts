import {
  isRoundabout,
  BUILDING_DEFS,
  BuildingType,
  DEFAULT_GRID_SIZE,
  canPlaceBuilding,
  clamp,
  getEffectiveSize,
  isRailTrack,
  isRoad,
  upgradesRoad,
  type CityState,
  type PlacedBuilding,
  type Position,
  type RoadOrientation,
} from '@cityzen/shared';

export interface WideRoadPlacement {
  pos: Position;
  orientation: RoadOrientation;
  /**
   * Match strength against existing roads:
   * - 3: direct collinear continuation (or on top) of an existing wide road
   * - 2: collinear wide road across a perpendicular crossing, or roundabout face
   * - 1: perpendicular road side (T-branch / L-corner) or 1x1 street neighbor
   * - 0: open ground (no adjacent road)
   */
  tier: 0 | 1 | 2 | 3;
}

/**
 * Where the pointer is, in grid cells but not rounded down (world position / CELL_SIZE): it
 * says which half of a cell it is over, and so which way a road built over a narrower one widens.
 */
export interface CursorPoint {
  x: number;
  z: number;
}

export interface WideRoadStroke {
  positions: Position[];
  orientation: RoadOrientation;
}

interface AxisCandidate {
  tier: 0 | 1 | 2 | 3;
  sameType: boolean;
  /** Reference road whose cross-axis span should anchor lateral alignment. */
  ref?: PlacedBuilding;
  /** Direction (-1 or +1) along this axis where a perpendicular road touches `rawPos` (for L-corner/T-branch contact scoring). */
  perpContactDir?: -1 | 1;
  /** `ref` is a smaller road under the pointer, running along this axis, that this road will be built over. */
  upgrade?: boolean;
}

/** True for directional multi-tile roads whose cross-section is wider than 1 cell (e.g. Avenue 1x2, Highway 1x3). */
export function isWideRoadType(type: BuildingType): boolean {
  if (!isRoad(type)) return false;
  const def = BUILDING_DEFS[type];
  return def.size.w !== def.size.d;
}

function getSurfaceBuildingAt(state: CityState, x: number, z: number): PlacedBuilding | undefined {
  const cell = state.grid[x]?.[z];
  const id = cell?.buildingId ?? cell?.railId;
  if (!id) return undefined;
  return state.buildings.find(b => b.id === id);
}

function getRoadAt(state: CityState, x: number, z: number): PlacedBuilding | undefined {
  const b = getSurfaceBuildingAt(state, x, z);
  return b && isRoad(b.type) ? b : undefined;
}

function candidateScore(c: AxisCandidate): number {
  return c.tier * 2 + (c.sameType ? 1 : 0);
}

function pickBetterCandidate(a: AxisCandidate, b: AxisCandidate): AxisCandidate {
  return candidateScore(b) > candidateScore(a) ? b : a;
}

/**
 * Evaluates how strongly `rawPos` continues or connects to built roads along `axis`.
 */
function evaluateAxis(
  state: CityState,
  rawPos: Position,
  type: BuildingType,
  axis: RoadOrientation,
): AxisCandidate {
  const { x: hx, z: hz } = rawPos;
  let best: AxisCandidate = { tier: 0, sameType: false };

  const under = getRoadAt(state, hx, hz);
  if (under && upgradesRoad(type, under.type) && runsAlong(state, under, axis)) {
    best = pickBetterCandidate(best, { tier: 3, sameType: false, ref: under, upgrade: true });
  }
  if (under && isWideRoadType(under.type) && (under.orientation ?? 'EW') === axis) {
    best = pickBetterCandidate(best, {
      tier: 3,
      sameType: under.type === type,
      ref: under,
    });
  }

  for (const dir of [-1, 1] as const) {
    const nx = axis === 'EW' ? hx + dir : hx;
    const nz = axis === 'NS' ? hz + dir : hz;
    const surface = getSurfaceBuildingAt(state, nx, nz);
    if (!surface) continue;

    if (isRoad(surface.type)) {
      const surfOrient: RoadOrientation = surface.orientation ?? 'EW';
      if (isWideRoadType(surface.type) && surfOrient === axis) {
        best = pickBetterCandidate(best, {
          tier: 3,
          sameType: surface.type === type,
          ref: surface,
        });
        continue;
      }

      if (isRoundabout(surface.type)) {
        best = pickBetterCandidate(best, {
          tier: 2,
          sameType: false,
          ref: surface,
        });
        continue;
      }

      // `surface` is a perpendicular wide road or a 1x1 street/dirt road:
      // check right across it in case the user is continuing a collinear wide road across an intersection.
      const { w: sw, d: sd } = getEffectiveSize(surface.type, surface.orientation);
      const beyondX = axis === 'EW' ? (dir < 0 ? surface.position.x - 1 : surface.position.x + sw) : hx;
      const beyondZ = axis === 'NS' ? (dir < 0 ? surface.position.z - 1 : surface.position.z + sd) : hz;
      const beyond = getRoadAt(state, beyondX, beyondZ);
      if (beyond && isWideRoadType(beyond.type) && (beyond.orientation ?? 'EW') === axis) {
        best = pickBetterCandidate(best, {
          tier: 2,
          sameType: beyond.type === type,
          ref: beyond,
        });
        continue;
      }

      best = pickBetterCandidate(best, {
        tier: 1,
        sameType: false,
        ref: isWideRoadType(surface.type) ? undefined : surface,
        perpContactDir: isWideRoadType(surface.type) ? dir : undefined,
      });
    } else if (isRailTrack(surface.type) && (surface.orientation ?? 'EW') !== axis) {
      // Continuing a wide road straight across a perpendicular rail line / level crossing
      const beyondX = axis === 'EW' ? nx + dir : hx;
      const beyondZ = axis === 'NS' ? nz + dir : hz;
      const beyond = getRoadAt(state, beyondX, beyondZ);
      if (beyond && isWideRoadType(beyond.type) && (beyond.orientation ?? 'EW') === axis) {
        best = pickBetterCandidate(best, {
          tier: 2,
          sameType: beyond.type === type,
          ref: beyond,
        });
      }
    }
  }

  return best;
}

/** Whether `road` runs along `axis`: a wide road laid that way, or a 1x1 road with road next to it along it. */
function runsAlong(state: CityState, road: PlacedBuilding, axis: RoadOrientation): boolean {
  if (isWideRoadType(road.type)) return (road.orientation ?? 'EW') === axis;
  const { x, z } = road.position;
  return axis === 'EW'
    ? Boolean(getRoadAt(state, x - 1, z) || getRoadAt(state, x + 1, z))
    : Boolean(getRoadAt(state, x, z - 1) || getRoadAt(state, x, z + 1));
}

function isFootprintPlaceable(
  state: CityState,
  pos: Position,
  type: BuildingType,
  orientation: RoadOrientation,
): boolean {
  return canPlaceBuilding(
    state.grid,
    pos,
    type,
    state.resources,
    true,
    state.buildings,
    undefined,
    orientation,
  ).valid;
}

/**
 * Computes the aligned cross-axis coordinate (`x` for `'NS'`, `z` for `'EW'`) for a wide road
 * of `width` cells at `rawPos`.
 */
function resolveAlignedPosForAxis(
  state: CityState,
  rawPos: Position,
  type: BuildingType,
  orientation: RoadOrientation,
  cand: AxisCandidate,
  cursor?: CursorPoint,
): Position {
  const gridSize = state.grid.length || DEFAULT_GRID_SIZE;
  const { w, d } = getEffectiveSize(type, orientation);
  const maxX = Math.max(0, gridSize - w);
  const maxZ = Math.max(0, gridSize - d);

  const isNS = orientation === 'NS';
  const width = isNS ? w : d;
  const rawCross = isNS ? rawPos.x : rawPos.z;
  const fixedAlong = isNS ? clamp(rawPos.z, 0, maxZ) : clamp(rawPos.x, 0, maxX);
  const maxCross = isNS ? maxX : maxZ;

  const makePos = (cross: number): Position =>
    isNS ? { x: cross, z: fixedAlong } : { x: fixedAlong, z: cross };

  // Case 0: Upgrading a narrower road (a street under an avenue, an avenue under a highway):
  // cover all of it and widen into the land beside it, evenly when the extra width splits evenly,
  // otherwise toward the side of the old road the pointer is on.
  if (cand.ref && upgradesRoad(type, cand.ref.type) && (cand.upgrade || isWideRoadType(cand.ref.type))) {
    const { w: rw, d: rd } = getEffectiveSize(cand.ref.type, cand.ref.orientation);
    const refStart = isNS ? cand.ref.position.x : cand.ref.position.z;
    const refSpan = isNS ? rw : rd;
    const lo = Math.max(0, refStart + refSpan - width);
    const hi = Math.min(maxCross, refStart);
    if (lo > hi) return makePos(clamp(refStart, 0, maxCross));
    const slack = width - refSpan;
    const pointer = cursor ? (isNS ? cursor.x : cursor.z) : rawCross + 0.5;
    const preferred = slack % 2 === 0
      ? clamp(refStart - slack / 2, lo, hi)
      : pointer < refStart + refSpan / 2 ? lo : hi;
    const order = [preferred];
    for (let c = lo; c <= hi; c++) if (c !== preferred) order.push(c);
    order.sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred));
    return makePos(order.find(c => isFootprintPlaceable(state, makePos(c), type, orientation)) ?? preferred);
  }

  // Case 1: Aligning to a wide road or roundabout (`tier >= 2` with `cand.ref`)
  if (cand.ref && (isWideRoadType(cand.ref.type) || isRoundabout(cand.ref.type))) {
    const { w: rw, d: rd } = getEffectiveSize(cand.ref.type, cand.ref.orientation);
    const refStart = isNS ? cand.ref.position.x : cand.ref.position.z;
    const refSpan = isNS ? rw : rd;

    if (refSpan === width) {
      // Exact width match (e.g. Avenue -> Avenue, Highway -> Highway): lock flush to `refStart`.
      return makePos(clamp(refStart, 0, maxCross));
    }

    if (refSpan > width) {
      // Narrower road joining wider road / roundabout: stay within `ref`'s span while covering `rawCross`.
      const lo = Math.max(0, refStart, rawCross - width + 1);
      const hi = Math.min(maxCross, refStart + refSpan - width, rawCross);
      const centered = clamp(
        Math.round(refStart + (refSpan - width) / 2),
        lo <= hi ? lo : 0,
        lo <= hi ? hi : maxCross,
      );
      if (isFootprintPlaceable(state, makePos(centered), type, orientation) || lo > hi) {
        return makePos(centered);
      }
      for (let c = lo; c <= hi; c++) {
        if (isFootprintPlaceable(state, makePos(c), type, orientation)) return makePos(c);
      }
      return makePos(centered);
    }

    // Wider road joining narrower wide road (e.g. 3-wide Highway continuing 2-wide Avenue):
    // require covering the entire narrower road `[refStart, refStart + refSpan - 1]`.
    const lo = Math.max(0, refStart + refSpan - width);
    const hi = Math.min(maxCross, refStart);
    const preferred = clamp(rawCross <= refStart ? hi : lo, lo <= hi ? lo : 0, lo <= hi ? hi : maxCross);
    if (isFootprintPlaceable(state, makePos(preferred), type, orientation) || lo > hi) {
      return makePos(preferred);
    }
    for (let c = lo; c <= hi; c++) {
      if (isFootprintPlaceable(state, makePos(c), type, orientation)) return makePos(c);
    }
    return makePos(preferred);
  }

  // Case 2: Tier 1 — joining a perpendicular wide road (T-branch / L-corner) or a 1x1 street
  if (cand.tier === 1) {
    const lo = Math.max(0, rawCross - width + 1);
    const hi = Math.min(maxCross, rawCross);
    const defaultCross = cand.ref
      ? clamp(Math.ceil((isNS ? cand.ref.position.x : cand.ref.position.z) + (1 - width) / 2), lo, hi)
      : clamp(rawCross, 0, maxCross);

    if (lo <= hi) {
      const contactContacts = (cross: number): number => {
        if (!cand.perpContactDir) return 0;
        let contacts = 0;
        for (let i = 0; i < width; i++) {
          const cx = isNS ? cross + i : fixedAlong + cand.perpContactDir;
          const cz = isNS ? fixedAlong + cand.perpContactDir : cross + i;
          if (getRoadAt(state, cx, cz)) contacts++;
        }
        return contacts;
      };

      let bestCross = defaultCross;
      let bestPlaceable = isFootprintPlaceable(state, makePos(defaultCross), type, orientation);
      let bestContacts = contactContacts(defaultCross);

      for (let c = lo; c <= hi; c++) {
        if (c === defaultCross) continue;
        const placeable = isFootprintPlaceable(state, makePos(c), type, orientation);
        const contacts = contactContacts(c);
        const better = (placeable && !bestPlaceable)
          || (placeable === bestPlaceable && contacts > bestContacts);
        if (better) {
          bestCross = c;
          bestPlaceable = placeable;
          bestContacts = contacts;
        }
      }
      return makePos(bestCross);
    }

    return makePos(defaultCross);
  }

  // Case 3: Tier 0 — open ground, no adjacent roads
  return makePos(clamp(rawCross, 0, maxCross));
}

/**
 * Resolves both orientation and grid anchor position for a wide road (`ROAD_AVENUE`, `ROAD_HIGHWAY`)
 * hovered or placed at `rawPos`, snapping flush to any built road being completed.
 */
export function resolveWideRoadPlacement(
  state: CityState,
  rawPos: Position,
  type: BuildingType,
  preferredOrientation: RoadOrientation,
  forcedOrientation?: RoadOrientation,
  cursor?: CursorPoint,
): WideRoadPlacement {
  if (forcedOrientation) {
    const cand = evaluateAxis(state, rawPos, type, forcedOrientation);
    return {
      pos: resolveAlignedPosForAxis(state, rawPos, type, forcedOrientation, cand, cursor),
      orientation: forcedOrientation,
      tier: cand.tier,
    };
  }

  const nsCand = evaluateAxis(state, rawPos, type, 'NS');
  const ewCand = evaluateAxis(state, rawPos, type, 'EW');
  const nsScore = candidateScore(nsCand);
  const ewScore = candidateScore(ewCand);

  let chosenOrientation: RoadOrientation;
  if (nsScore > ewScore) {
    chosenOrientation = 'NS';
  } else if (ewScore > nsScore) {
    chosenOrientation = 'EW';
  } else if (nsScore === 0) {
    chosenOrientation = preferredOrientation;
  } else {
    const nsPos = resolveAlignedPosForAxis(state, rawPos, type, 'NS', nsCand, cursor);
    const ewPos = resolveAlignedPosForAxis(state, rawPos, type, 'EW', ewCand, cursor);
    const nsOk = isFootprintPlaceable(state, nsPos, type, 'NS');
    const ewOk = isFootprintPlaceable(state, ewPos, type, 'EW');
    if (nsOk && !ewOk) chosenOrientation = 'NS';
    else if (ewOk && !nsOk) chosenOrientation = 'EW';
    else chosenOrientation = preferredOrientation;
  }

  const chosenCand = chosenOrientation === 'NS' ? nsCand : ewCand;
  return {
    pos: resolveAlignedPosForAxis(state, rawPos, type, chosenOrientation, chosenCand, cursor),
    orientation: chosenOrientation,
    tier: chosenCand.tier,
  };
}

/**
 * Computes the aligned straight-line stroke for dragging (or clicking) a wide road from `rawStart` to `rawEnd`.
 * Aligns laterally to a built road at `rawStart`, or to a built road at `rawEnd` when dragging from open ground into an existing road.
 */
export function computeWideRoadStroke(
  state: CityState,
  rawStart: Position,
  rawEnd: Position,
  type: BuildingType,
  preferredOrientation: RoadOrientation,
  manualOrientation?: RoadOrientation | null,
  startCursor?: CursorPoint,
  endCursor?: CursorPoint,
): WideRoadStroke {
  const rawDx = rawEnd.x - rawStart.x;
  const rawDz = rawEnd.z - rawStart.z;

  if (rawDx === 0 && rawDz === 0) {
    const single = resolveWideRoadPlacement(
      state,
      rawStart,
      type,
      preferredOrientation,
      manualOrientation ?? undefined,
      endCursor ?? startCursor,
    );
    return { positions: [single.pos], orientation: single.orientation };
  }

  const startHover = resolveWideRoadPlacement(
    state,
    rawStart,
    type,
    preferredOrientation,
    manualOrientation ?? undefined,
    startCursor,
  );
  const orientation: RoadOrientation = Math.abs(rawDx) > Math.abs(rawDz)
    ? 'EW'
    : Math.abs(rawDz) > Math.abs(rawDx)
      ? 'NS'
      : startHover.orientation;

  const startAligned = resolveWideRoadPlacement(state, rawStart, type, preferredOrientation, orientation, startCursor);
  const endAligned = resolveWideRoadPlacement(state, rawEnd, type, preferredOrientation, orientation, endCursor);

  // Prefer the start road's lateral alignment; if the stroke began in open ground (`tier < 2`)
  // and terminates at a collinear built road (`tier >= 2`), snap the stroke to complete that road.
  const lateralAnchor = startAligned.tier >= 2
    ? startAligned.pos
    : endAligned.tier >= 2
      ? endAligned.pos
      : startAligned.pos;

  const gridSize = state.grid.length || DEFAULT_GRID_SIZE;
  const { w, d } = getEffectiveSize(type, orientation);
  const maxX = Math.max(0, gridSize - w);
  const maxZ = Math.max(0, gridSize - d);
  const positions: Position[] = [];

  if (orientation === 'EW') {
    const z = clamp(lateralAnchor.z, 0, maxZ);
    const sx = clamp(rawStart.x, 0, maxX);
    const ex = clamp(rawEnd.x, 0, maxX);
    const dir = ex >= sx ? 1 : -1;
    const steps = Math.floor(Math.abs(ex - sx) / w);
    for (let i = 0; i <= steps; i++) {
      positions.push({ x: sx + i * w * dir, z });
    }
  } else {
    const x = clamp(lateralAnchor.x, 0, maxX);
    const sz = clamp(rawStart.z, 0, maxZ);
    const ez = clamp(rawEnd.z, 0, maxZ);
    const dir = ez >= sz ? 1 : -1;
    const steps = Math.floor(Math.abs(ez - sz) / d);
    for (let i = 0; i <= steps; i++) {
      positions.push({ x, z: sz + i * d * dir });
    }
  }

  return { positions, orientation };
}
