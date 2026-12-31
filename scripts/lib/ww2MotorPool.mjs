import { THREE, mat, addBox } from './dlcModelKit.mjs';

/** Open one-cell lot. Coordinates match ParkingLayout.ts and RoadSurface's bay paint. */
export function buildWw2MotorPool() {
  const lot = new THREE.Group();
  lot.name = 'ww2-motor-pool';
  const asphalt = mat(0x454944, { roughness: 0.98 });
  const paint = mat(0xd8d2be, { roughness: 0.95 });
  // The DLC loader adds 0.03 cell elevation; keep the pavement below the cars and road paint.
  addBox(lot, 0.92, 0.003, 0.92, asphalt);
  for (const row of [-0.25, 0.25]) {
    for (const x of [-0.45, -0.15, 0.15, 0.45]) {
      addBox(lot, 0.012, 0.0005, 0.4, paint, x, 0.003, row);
    }
  }
  // Real, boardable era cars are supplied by CarManager, rather than baked into the building.
  return lot;
}
