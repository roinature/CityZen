import {clipLine} from './FreeformNetwork.js';
import * as THREE from 'three';
import {
  BuildingType, CELL_SIZE, transportTopology, clipTransportPolygon, freeformHalfWidth, getEffectiveSize,
  isRailTrack, transportBand, type FreeformSegment, type PlacedBuilding, type Position,
} from '@cityzen/shared';
import { MeshBuilder } from './MeshBuilder.js';
import { drapeGeometry } from './drape.js';
import { getGround } from './ground.js';
import { createRoadSurfaceMaterial, ROAD_Y, WALK_Y } from './RoadSurface.js';
import { CITY_STYLES, type CityStyle } from './CityStyle.js';
import { planRoadTransitions } from './RoadTransitions.js';

function slice(s: FreeformSegment, a: number, b: number): FreeformSegment {
  const point = (p: Position, q: Position, t: number) => ({ x: p.x + (q.x - p.x) * t, z: p.z + (q.z - p.z) * t });
  return { a: point(s.a, s.b, a), b: point(s.a, s.b, b), n0: point(s.n0, s.n1, a), n1: point(s.n0, s.n1, b),
    distance: s.distance + Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z) * a };
}

/** Exact arc-length dashes/slab joints, independent of saved segment and cell boundaries. */
function repeat(s: FreeformSegment, period: number, on: number, draw: (part: FreeformSegment) => void): void {
  const length = Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z);
  if (length < 1e-8) return;
  for (let start = Math.floor(s.distance / period) * period; start < s.distance + length; start += period) {
    const a = Math.max(0, (start - s.distance) / length), b = Math.min(1, (start + on - s.distance) / length);
    if (b > a) draw(slice(s, a, b));
  }
}

/** Physical carriageway, gutters, stone kerbs and paving, using the city's shared road finish. */
export function buildFreeformTransport(buildings: readonly PlacedBuilding[], preview?: boolean, style: CityStyle = CITY_STYLES.classic): THREE.Group {
  const group = new THREE.Group(); group.name = 'freeform-transport';
  const mesh = new MeshBuilder(), detail = new MeshBuilder();
  const transitions = planRoadTransitions(buildings);
  const topology=transportTopology(buildings);
  const junctions=topology.junctions.filter(j=>!j.rails);
  const crossings=topology.crossings.filter(c=>c.native);
  for (const b of buildings) {
    if (!b.freeformSegments) continue;
    const { w, d } = getEffectiveSize(b.type, b.orientation), { x, z } = b.position;
    const rail = isRailTrack(b.type), dirt = b.type === BuildingType.ROAD_DIRT;
    const half = freeformHalfWidth(b.type);
    const bodyHalf = dirt || b.type === BuildingType.ROAD_HIGHWAY ? half : half - .095;
    let active: FreeformSegment | undefined;
    const polygon = (points: Position[], y: number, color: number, target = mesh) => {
      const clipped = clipTransportPolygon(points, x, z, w, d);
      if (clipped.length < 3) return;
      if (!rail && !dirt && active && y >= ROAD_Y && y < ROAD_Y + .009) {
        const s = active, dx = s.b.x - s.a.x, dz = s.b.z - s.a.z;
        target.polygon3D(clipped.map(p => {
          const t = Math.max(0, Math.min(1, ((p.x - s.a.x) * dx + (p.z - s.a.z) * dz) / (dx * dx + dz * dz || 1)));
          const nx = s.n0.x * (1 - t) + s.n1.x * t, nz = s.n0.z * (1 - t) + s.n1.z * t;
          const across = (p.x - s.a.x - dx * t) * nx + (p.z - s.a.z - dz * t) * nz;
          const flat=junctions.some(j=>Math.hypot(p.x-j.point.x,p.z-j.point.z)<Math.max(...j.arms.map(a=>a.half))+.18)
            || crossings.some(c=>Math.hypot(p.x-c.point.x,p.z-c.point.z)<c.road.half+c.rail.half+.2);
          const crown = flat?0:.003 * Math.max(0, 1 - Math.abs(across) / bodyHalf);
          return [p.x, y + crown, p.z] as const;
        }), color);
      } else target.polygon(clipped.map(p => [p.x, p.z] as const), y, color);
    };
    const edgeWall = (s: FreeformSegment, offset: number, y0: number, y1: number, color: number) => {
      const a = { x: s.a.x + s.n0.x * offset, z: s.a.z + s.n0.z * offset };
      const c = { x: s.b.x + s.n1.x * offset, z: s.b.z + s.n1.z * offset };
      let lo = 0, hi = 1;
      for (const [start, delta, min, max] of [[a.x, c.x - a.x, x, x + w], [a.z, c.z - a.z, z, z + d]]) {
        if (Math.abs(delta) < 1e-9) { if (start < min || start > max) return; continue; }
        const t0 = (min - start) / delta, t1 = (max - start) / delta;
        lo = Math.max(lo, Math.min(t0, t1)); hi = Math.min(hi, Math.max(t0, t1));
      }
      if (hi > lo) mesh.wall([a.x + (c.x - a.x) * lo, a.z + (c.z - a.z) * lo],
        [a.x + (c.x - a.x) * hi, a.z + (c.z - a.z) * hi], y0, y1, color);
    };
    const local=b.freeformSegments.flatMap(source=>{
      const c=clipLine(source.a,source.b,x-half,z-half,w+2*half,d+2*half);if(!c)return [];
      const dx=source.b.x-source.a.x,dz=source.b.z-source.a.z,ll=dx*dx+dz*dz;
      const a=((c[0].x-source.a.x)*dx+(c[0].z-source.a.z)*dz)/ll,end=((c[1].x-source.a.x)*dx+(c[1].z-source.a.z)*dz)/ll;
      const n=Math.max(1,Math.ceil((end-a)*Math.sqrt(ll)/.15));
      return Array.from({length:n},(_,i)=>slice(source,a+(end-a)*i/n,a+(end-a)*(i+1)/n));
    });
    for (const s of local) {
      active = s;
      const length = Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z);
      const band = (low: number, high: number, y: number, color: number) => polygon(transportBand(s, low, high), y, color);
      if (rail) {
        band(-half, half, .026, b.type === BuildingType.RAIL_ELECTRIFIED ? 0x7b7872 : 0x6f695f);
        // Sleepers use distance along the stroke, so their spacing survives footprint seams.
        for (let at = Math.ceil(s.distance / .19) * .19; at < s.distance + length; at += .19) {
          const t = (at - s.distance) / length;
          const cx = s.a.x + (s.b.x - s.a.x) * t, cz = s.a.z + (s.b.z - s.a.z) * t;
          const nx = s.n0.x * (1 - t) + s.n1.x * t, nz = s.n0.z * (1 - t) + s.n1.z * t;
          for (const track of [-.2, .2]) {
            polygon([[-.13, -.022], [.13, -.022], [.13, .022], [-.13, .022]].map(([across, along]) => ({
              x: cx + nx * (track + across) + nz * along,
              z: cz + nz * (track + across) - nx * along,
            })), .035, b.type === BuildingType.RAIL_ELECTRIFIED ? 0xa2a7ad : 0x5d432c);
          }
        }
        for (const track of [-.2, .2]) for (const offset of [-.075, .075]) band(track + offset - .014, track + offset + .014, .047, 0xb9c2c9);
      } else {
        const highway = b.type === BuildingType.ROAD_HIGHWAY, paved = !dirt && !highway;
        const carriage = dirt || highway ? half : half - .095;
        // Two joined slopes form the crowned carriageway; the gutters remain at the low edge.
        band(-carriage, 0, ROAD_Y, dirt ? style.dirt : style.asphalt);
        band(0, carriage, ROAD_Y, dirt ? style.dirt : style.asphalt);
        for (const side of [-1, 1]) {
          if (paved) {
            const edgePoint = { x: (s.a.x + s.b.x) / 2 + (s.n0.x + s.n1.x) / 2 * carriage * side,
              z: (s.a.z + s.b.z) / 2 + (s.n0.z + s.n1.z) / 2 * carriage * side };
            const tx=(s.b.x-s.a.x)/(length||1),tz=(s.b.z-s.a.z)/(length||1);
            const open = transitions.some(t => !t.endpoint && Math.hypot(edgePoint.x - t.end.x, edgePoint.z - t.end.z) < t.endHalf + .13)
              || junctions.some(j=>j.arms.some(a=>{
                if(Math.abs(a.x*tx+a.z*tz)>.95)return false;
                const dx=edgePoint.x-j.point.x,dz=edgePoint.z-j.point.z;
                return Math.hypot(dx,dz)<a.half+half+.2&&dx*a.x+dz*a.z>-.05&&Math.abs(dx*a.z-dz*a.x)<a.half+.06;
              }))
              || crossings.some(c=>{const dx=edgePoint.x-c.point.x,dz=edgePoint.z-c.point.z;return Math.hypot(dx,dz)<c.road.half+c.rail.half+.4&&Math.abs(dx*c.rail.z-dz*c.rail.x)<c.rail.half+.05;});
            if (!open) {
              band(side * carriage, side * (carriage + .018), ROAD_Y + .001, 0x51565d);
              band(side * (carriage + .018), side * half, WALK_Y, style.walk);
              band(side * (carriage + .018), side * (carriage + .042), WALK_Y + .002, style.kerb);
              edgeWall(s, side * (carriage + .018), ROAD_Y, WALK_Y, style.kerb);
              edgeWall(s, side * half, .005, WALK_Y, style.kerb);
              repeat(s, .28, .004, part => polygon(transportBand(part, side * (carriage + .019), side * half), WALK_Y + .003, 0x737b83, detail));
            } else band(side * carriage, side * half, ROAD_Y, style.asphalt);
          } else if (highway) band(side * (half - .028), side * (half - .014), ROAD_Y + .003, style.paint);
        }
        if (!dirt) {
          // Leave the actual junction mouth clear of markings and ironwork.
          const midpoint = { x: (s.a.x + s.b.x) / 2, z: (s.a.z + s.b.z) / 2 };
          const junction = transitions.some(t => !t.endpoint && Math.hypot(midpoint.x - t.end.x, midpoint.z - t.end.z) < t.startHalf + .15)
            || junctions.some(j=>Math.hypot(midpoint.x-j.point.x,midpoint.z-j.point.z)<Math.max(...j.arms.map(a=>a.half))+.15)
            || crossings.some(c=>{const dx=midpoint.x-c.point.x,dz=midpoint.z-c.point.z;return Math.hypot(dx,dz)<c.road.half+c.rail.half+.3&&Math.abs(dx*c.rail.z-dz*c.rail.x)<c.rail.half+.08;});
          if (!junction) {
            repeat(s, .56, .24, part => polygon(transportBand(part, -.009, .009), ROAD_Y + .0008, style.centreLine, detail));
            if (b.type === BuildingType.ROAD_AVENUE || highway) for (const side of [-1, 1]) {
              repeat(s, .56, .26, part => polygon(transportBand(part, side * half * .53 - .006, side * half * .53 + .006), ROAD_Y + .0008, style.paint, detail));
            }
            for (const side of [-1, 1]) for (const tyre of [-.045, .045]) {
              const offset = side * .25 + tyre;
              polygon(transportBand(s, offset - .012, offset + .012), ROAD_Y + .0003, 0x31353b, detail);
            }
            repeat(s, 6.2, .085, part => {
              const cx = (part.a.x + part.b.x) / 2, cz = (part.a.z + part.b.z) / 2;
              const ring = Array.from({ length: 12 }, (_, i) => ({ x: cx + Math.cos(i * Math.PI / 6) * .038, z: cz + Math.sin(i * Math.PI / 6) * .038 }));
              polygon(ring, ROAD_Y + .005, 0x4d545c, detail);
            });
          }
        }
      }
    }
  }
  // Swept joins replace the last square tile and meet the actual curve direction.
  for (const plan of transitions) {
    const tile = buildings.find(b => b.id === plan.tileId)!;
    const dirt = tile.type === BuildingType.ROAD_DIRT;
    let along = 0;
    for (let i = 1; i < plan.points.length; i++) {
      const a = plan.points[i - 1], b = plan.points[i], length = Math.hypot(b.x - a.x, b.z - a.z);
      const normal = (k: number) => { const p = plan.points[Math.max(0, k - 1)], q = plan.points[Math.min(plan.points.length - 1, k + 1)], n = Math.hypot(q.x - p.x, q.z - p.z) || 1; return { x: -(q.z - p.z) / n, z: (q.x - p.x) / n }; };
      const n0 = normal(i - 1), n1 = normal(i);
      const h0 = plan.startHalf + (plan.endHalf - plan.startHalf) * (i - 1) / (plan.points.length - 1);
      const h1 = plan.startHalf + (plan.endHalf - plan.startHalf) * i / (plan.points.length - 1);
      const quad = (l: number, r: number, y: number, color: number, builder = mesh) => {
        const points = [[a.x + n0.x * h0 * l, a.z + n0.z * h0 * l], [b.x + n1.x * h1 * l, b.z + n1.z * h1 * l],
          [b.x + n1.x * h1 * r, b.z + n1.z * h1 * r], [a.x + n0.x * h0 * r, a.z + n0.z * h0 * r]] as const;
        if (!dirt && y < ROAD_Y + .009) builder.polygon3D(points.map((p, k) => [p[0], y + .003 * Math.max(0, 1 - Math.abs(k < 2 ? l : r)), p[1]] as const), color);
        else builder.polygon(points, y, color);
      };
      quad(-1, 0, ROAD_Y + .0002, dirt ? style.dirt : style.asphalt);
      quad(0, 1, ROAD_Y + .0002, dirt ? style.dirt : style.asphalt);
      if (!dirt) {
        for (const side of [-1, 1]) {
          const openEnd = !plan.endpoint && i > plan.points.length - 7;
          if (openEnd) continue;
          const width = .26 + (.095 - .26) * (i - .5) / (plan.points.length - 1);
          quad(side, side * (1 + width / ((h0 + h1) / 2)), WALK_Y, style.walk);
          mesh.wall([a.x + n0.x * h0 * side, a.z + n0.z * h0 * side], [b.x + n1.x * h1 * side, b.z + n1.z * h1 * side], ROAD_Y, WALK_Y, style.kerb);
        }
        if (plan.endpoint && Math.floor(along / .28) % 2 === 0) quad(-.018, .018, ROAD_Y + .0008, style.centreLine, detail);
      }
      along += length;
    }
  }
  const add = (builder: MeshBuilder, name: string, detailed = false) => {
    const flat = builder.build(); if (!flat.attributes.position.count) { flat.dispose(); return; }
    flat.scale(CELL_SIZE, CELL_SIZE, CELL_SIZE);
    const geometry = drapeGeometry(flat, getGround()); if (geometry !== flat) flat.dispose();
    const material = createRoadSurfaceMaterial();
    if (preview !== undefined) { material.transparent = true; material.opacity = .65; material.depthWrite = false; material.color.setHex(preview ? 0x9effc3 : 0xff6b6b); }
    const surface = new THREE.Mesh(geometry, material); surface.name = name; surface.receiveShadow = true; surface.castShadow = !detailed;
    group.add(surface);
  };
  add(mesh, 'freeform-road-and-kerbs'); add(detail, 'freeform-road-details', true);
  return group;
}

export function disposeFreeformTransport(group: THREE.Group): void {
  group.traverse(child => { if (child instanceof THREE.Mesh) { child.geometry.dispose();
    for (const material of Array.isArray(child.material) ? child.material : [child.material]) material.dispose();
  } });
  group.clear();
}
