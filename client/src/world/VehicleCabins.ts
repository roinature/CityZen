import type * as THREE from 'three';

export interface VehicleCabin {
  /** Hinge in baked geometry coordinates, before the instance's scale. */
  hinge: readonly [number, number, number];
  /** Exterior handle, in the same baked coordinates as the hinge. */
  handle: readonly [number, number, number];
  /** Seat and doorway in world units at the fleet's ordinary 0.65 scale. */
  seat: readonly [number, number, number];
  doorway: readonly [number, number];
  /** Where to stand to step in, like `doorway`, when just outside the seat is taken by a wheel or a raised door. */
  stand?: readonly [number, number];
  glass: string;
  recline: number;
  lift?: boolean;
  /** Door-handle centres and rear hinge in baked geometry coordinates. */
  frontCenter?: number;
  rear?: { hinge: readonly [number, number, number]; handle: readonly [number, number, number]; center: number };
}

export const VEHICLE_CABINS: Record<'civic' | 'cheetah' | 'mini' | 'fiesta' | 'kansai' | 'pickup', VehicleCabin> = {
  civic: {
    handle: [-.108 * .52, .207 * .52, .18 * .52],
    hinge: [.196 * .52, .075 * .52, .19 * .52], seat: [-.0085, .033, .0304],
    doorway: [.015, .105], glass: 'civic-glass', recline: 0,
  },
  cheetah: {
    handle: [-.038 * .53, .164 * .53, .185 * .53],
    hinge: [.205 * .53, .164 * .53, .19 * .53], seat: [.035, .016, .0345],
    doorway: [.012, .112], stand: [-.004, .082], glass: 'cheetah-glass', recline: 1.4, lift: true,
  },
  fiesta: {
    handle: [-.110 * .52, .210 * .52, .195 * .52],
    hinge: [.198 * .52, .215 * .52, .195 * .52], seat: [-.008, .031, .0345],
    doorway: [.020, .112], glass: 'fiesta-vidrios', recline: 0, frontCenter: .025 * .52,
  },
  kansai: {
    handle: [.185 * .52, .300 * .52, .210 * .52],
    hinge: [.414 * .52, .270 * .52, .210 * .52], seat: [.081, .074, .039],
    doorway: [.105, .118], stand: [.097, .096], glass: 'kansai-glass', recline: 0, frontCenter: .29 * .52,
  },
  pickup: {
    handle: [.048 * .55, .202 * .55, .165 * .55],
    hinge: [.231 * .55, .218 * .55, .160 * .55], seat: [.050, .035, .0285],
    doorway: [.057, .105], glass: 'pickup-glass', recline: .45, frontCenter: .13 * .55,
    rear: { hinge: [.035 * .55, .218 * .55, .160 * .55], handle: [-.073 * .55, .202 * .55, .165 * .55], center: -.020 * .55 },
  },
  mini: {
    handle: [-.023 * .52, .215 * .52, .19 * .52],
    hinge: [.183 * .52, .255 * .52, .19 * .52], seat: [.012, .0415, .0338],
    doorway: [.025, .108], glass: 'mini-glass', recline: 0, frontCenter: .055 * .52,
    rear: { hinge: [-.053 * .52, .255 * .52, .19 * .52], handle: [-.245 * .52, .215 * .52, .19 * .52], center: -.165 * .52 },
  },
};

export function vehicleCabin(root: THREE.Object3D | undefined): VehicleCabin | undefined {
  return VEHICLE_CABINS[root?.userData.vehicleModel as keyof typeof VEHICLE_CABINS];
}
