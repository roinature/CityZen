import * as THREE from 'three';
import {
  BuildingType, CELL_SIZE, clipTransportPolygon, freeformHalfWidth, getEffectiveSize,
  isRailTrack, transportBand, type PlacedBuilding, type Position,
} from '@cityzen/shared';
import { MeshBuilder } from './MeshBuilder.js';
import { drapeGeometry } from './drape.js';
import { getGround } from './ground.js';

/** The same continuous, footprint-clipped geometry is used for ghosts and completed routes. */
export function buildFreeformTransport(buildings: readonly PlacedBuilding[], preview?: boolean): THREE.Group {
  const group = new THREE.Group();
  group.name = 'freeform-transport';
  const mesh = new MeshBuilder();
  for (const b of buildings) {
    if (!b.freeformSegments) continue;
    const { w, d } = getEffectiveSize(b.type, b.orientation);
    const { x, z } = b.position;
    const rail = isRailTrack(b.type), dirt = b.type === BuildingType.ROAD_DIRT;
    const half = freeformHalfWidth(b.type);
    const polygon = (points: Position[], y: number, color: number) => {
      const clipped = clipTransportPolygon(points, x, z, w, d);
      if (clipped.length >= 3) mesh.polygon(clipped.map(p => [p.x, p.z] as const), y, color);
    };
    for (const s of b.freeformSegments) {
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
        const paved = !dirt && b.type !== BuildingType.ROAD_HIGHWAY;
        band(-half, half, .03, dirt ? 0x967858 : paved ? 0x9a9c9c : 0x4b5157);
        if (!dirt) band(-half + .095, half - .095, .033, 0x41474c);
        if (!dirt) {
          // Centre dashes follow the curve instead of the grid axes.
          const mid = s.distance + length / 2;
          if (Math.floor(mid / .3) % 2 === 0) band(-.012, .012, .036, 0xd9d3ab);
          if (b.type === BuildingType.ROAD_AVENUE || b.type === BuildingType.ROAD_HIGHWAY) {
            for (const side of [-1, 1]) band(side * half * .52 - .008, side * half * .52 + .008, .036, 0xd5d8d7);
          }
        }
      }
    }
  }
  const flat = mesh.build();
  flat.scale(CELL_SIZE, CELL_SIZE, CELL_SIZE);
  const geometry = drapeGeometry(flat, getGround());
  if (geometry !== flat) flat.dispose();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .88,
    ...(preview !== undefined ? { transparent: true, opacity: .65, depthWrite: false, color: preview ? 0x9effc3 : 0xff6b6b } : {}) });
  const surface = new THREE.Mesh(geometry, material);
  surface.receiveShadow = true;
  group.add(surface);
  return group;
}

export function disposeFreeformTransport(group: THREE.Group): void {
  group.traverse(child => {
    if (child instanceof THREE.Mesh) {
      child.geometry.dispose();
      for (const material of Array.isArray(child.material) ? child.material : [child.material]) material.dispose();
    }
  });
  group.clear();
}
