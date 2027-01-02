import type * as THREE from 'three';
import { CELL_METRES, UNITS_PER_METRE } from '@cityzen/shared';
import { walkingTankBody } from '../VehicleExtents.js';
import type { GroundTrack } from './GroundTrack.js';

const tankTracks = new WeakMap<THREE.Object3D, { sx: number; sz: number; track: GroundTrack }>();
/** Uses authored belt dimensions when present; other rigged tanks use their hull and tracks. */
export function tankGroundTrack(model: THREE.Object3D | undefined): GroundTrack | null {
  if (!model?.userData.vehicleGunRig && !model?.userData.groundTreadContacts) return null;
  const cached = tankTracks.get(model);
  if (cached && cached.sx === model.scale.x && cached.sz === model.scale.z) return cached.track;
  const authored = model.userData.groundTreadContacts as Array<{ ahead: number; right: number; width: number; pitch: number }> | undefined;
  let treads: NonNullable<GroundTrack['treads']>;
  if (authored?.length) treads = authored.map(p => ({ ahead: p.ahead * model.scale.x / UNITS_PER_METRE,
    right: p.right * model.scale.z / UNITS_PER_METRE, width: p.width * Math.abs(model.scale.z) / UNITS_PER_METRE,
    pitch: Math.max(.08, p.pitch * Math.abs(model.scale.x) / UNITS_PER_METRE) }));
  else {
    const hull = walkingTankBody(model), width = hull.halfWidth * CELL_METRES * .42;
    const gauge = hull.halfWidth * CELL_METRES - width / 2;
    treads = [-1, 1].map(side => ({ ahead: hull.offsetX * CELL_METRES, right: hull.offsetZ * CELL_METRES + side * gauge, width, pitch: .16 }));
  }
  const track: GroundTrack = { wheels: [], width: 0, treads };
  tankTracks.set(model, { sx: model.scale.x, sz: model.scale.z, track }); return track;
}
