import * as THREE from 'three';
import { createPickupTruck, loadPickupTruck } from './PickupTruck.js';
import { createVehicleDoorPivots } from './VehicleDoors.js';
import { CAR_SCALE } from './CarScale.js';

export const loadConstructionTruck = loadPickupTruck;

/** Contractor pickup; the procedural cab remains usable while the detailed pickup loads. */
export function createConstructionTruck(shadow: () => THREE.Mesh): THREE.Group {
  const detailed = createPickupTruck(0xe3ac25, shadow);
  if (detailed) { detailed.userData.vehicleModel = 'pickup'; return detailed; }
  const group = new THREE.Group(); group.name = 'construction-pickup';
  group.userData.vehicleModel = 'pickup';
  const doors = createVehicleDoorPivots(group, 'pickup');
  const part = (parent: THREE.Group, w: number, h: number, d: number, x: number, y: number, z: number, color: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: .65 }));
    mesh.position.set(x, y, z);
    if (parent !== group) mesh.position.sub(parent.position);
    parent.add(mesh);
  };
  part(group, .55, .045, .18, 0, .05, 0, 0xd4a128);
  part(group, .16, .045, .18, .19, .095, 0, 0xe4b332);
  part(group, .20, .012, .18, .025, .17, 0, 0xe4b332);
  part(group, .012, .065, .17, .13, .132, 0, 0x29414b);
  for (const side of [-1, 1] as const) {
    part(doors[side], .11, .065, .006, .073, .085, side * .09, 0xe4b332);
    part(doors[side], .11, .045, .006, .073, .139, side * .09, 0x29414b);
    part(group, .20, .055, .012, -.155, .095, side * .09, 0xe4b332);
    for (const x of [-.18, .18]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(.04, .04, .025, 12), new THREE.MeshStandardMaterial({ color: 0x24282c }));
      wheel.rotation.x = Math.PI / 2; wheel.position.set(x, .04, side * .10); group.add(wheel);
    }
  }
  part(group, .028, .016, .028, .025, .185, 0, 0xff9800);
  group.add(shadow()); group.scale.setScalar(CAR_SCALE);
  return group;
}
