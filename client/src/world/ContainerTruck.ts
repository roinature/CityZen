import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { createWheelPivot } from './VehicleWheels.js';
import { disposeFreightLoad, yardContainer } from './FreightContainers.js';

export function createContainerTruck(shadow?: THREE.Mesh): { mesh: THREE.Group; bed: THREE.Group } {
  const mesh = new THREE.Group();
  mesh.name = 'port-container-truck';
  mesh.scale.setScalar(CELL_SIZE);
  mesh.userData.trafficScale = CELL_SIZE;
  const paint = new THREE.MeshStandardMaterial({ color: 0x274e66, roughness: .53 });
  const frame = new THREE.MeshStandardMaterial({ color: 0x31383d, roughness: .69 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x92999b, roughness: .54, metalness: .25 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x314b56, roughness: .26, metalness: .16 });
  const tire = new THREE.MeshStandardMaterial({ color: 0x222528, roughness: .9 });
  const light = new THREE.MeshStandardMaterial({ color: 0xeee0aa });
  const red = new THREE.MeshStandardMaterial({ color: 0x872b24 });
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, m: THREE.Material) => {
    const part = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    part.position.set(x, y, z);
    part.castShadow = true;
    mesh.add(part);
  };

  box(-.035, .085, 0, .76, .046, .178, frame);
  box(-.15, .125, 0, .565, .026, .206, trim);
  box(.255, .166, 0, .232, .163, .204, paint);
  box(.253, .262, 0, .218, .055, .204, paint);
  box(.366, .241, 0, .01, .057, .174, glass);
  box(.366, .153, 0, .012, .061, .14, frame);
  box(.374, .104, 0, .025, .031, .221, trim);
  for (const side of [-1, 1]) {
    box(.275, .238, side * .104, .126, .066, .012, glass);
    box(.303, .229, side * .126, .032, .044, .023, frame);
    box(.376, .133, side * .082, .014, .024, .04, light);
    box(-.417, .096, side * .08, .022, .022, .04, red);
    for (const x of [-.302, -.179, .253]) {
      const wheel = createWheelPivot(mesh, x, .048, side * .095, .048, x > 0);
      const rubber = new THREE.Mesh(new THREE.CylinderGeometry(.048, .048, .033, 14).rotateX(Math.PI / 2), tire);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(.025, .025, .005, 10).rotateX(Math.PI / 2), trim);
      hub.position.z = side * .018;
      wheel.spinner.add(rubber, hub);
    }
  }
  if (shadow) {
    shadow.scale.set(1.4, 1, .78);
    mesh.add(shadow);
  }
  const bed = new THREE.Group();
  bed.name = 'container-truck-bed';
  bed.position.set(-.16, .139, 0);
  mesh.add(bed);
  return { mesh, bed };
}


/** Exchange containers at a warehouse door. The returned crate is distinct from the delivered load. */
export function warehouseExchange(root: THREE.Object3D, bed: THREE.Group, inbound: THREE.Object3D, store: THREE.Vector3,
  onDelivered: () => void): { step(dt: number): boolean; cancel(): void } {
  const deck = root.worldToLocal(bed.getWorldPosition(new THREE.Vector3()));
  const door = root.worldToLocal(store);
  const outbound = yardContainer(0x765346);
  root.attach(inbound);
  outbound.rotation.copy(inbound.rotation);
  let elapsed = 0, delivered = false, finished = false;
  return {
    step(dt) {
      if (finished) return true;
      elapsed += dt;
      if (!delivered) {
        const t = Math.min(1, elapsed / 2);
        inbound.position.lerpVectors(deck, door, t);
        if (t < 1) return false;
        disposeFreightLoad(inbound);
        onDelivered();
        delivered = true;
        outbound.position.copy(door);
        root.add(outbound);
      }
      const t = Math.min(1, (elapsed - 2) / 2);
      outbound.position.lerpVectors(door, deck, t);
      if (t < 1) return false;
      bed.add(outbound);
      outbound.position.set(0, 0, 0);
      outbound.rotation.set(0, 0, 0);
      finished = true;
      return true;
    },
    cancel() {
      if (finished) return;
      if (!delivered && inbound.parent === root) disposeFreightLoad(inbound);
      disposeFreightLoad(outbound);
      finished = true;
    },
  };
}
