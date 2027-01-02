import * as THREE from 'three';
import { UNITS_PER_METRE } from '@cityzen/shared';

const dimensions = (length: number, width: number, height: number) =>
  ({ w: length * UNITS_PER_METRE, d: width * UNITS_PER_METRE, h: height * UNITS_PER_METRE });

/** ISO external dimensions, in the same 12-metre cell scale as the explorer. */
export const FREIGHT_CONTAINER_20 = dimensions(6.058, 2.438, 2.591);
export const FREIGHT_CONTAINER_40 = dimensions(12.192, 2.438, 2.896);
export const FREIGHT_CONTAINER_45 = dimensions(13.716, 2.438, 2.896);

export function yardContainer(color: number, size = FREIGHT_CONTAINER_20): THREE.Group {
  const crate = new THREE.Group();
  crate.name = 'freight-container';
  const paint = new THREE.MeshStandardMaterial({ color, roughness: .74 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x465058, roughness: .62 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(size.w, size.h, size.d), paint);
  body.position.y = size.h / 2;
  // No shadow: ships, cranes and trucks carry it about, and a moving caster redraws the whole shadow map every frame.
  const ribs = new THREE.InstancedMesh(new THREE.BoxGeometry(.006, size.h * .89, size.d), paint, 22);
  for (let i = 0; i < ribs.count; i++) {
    ribs.setMatrixAt(i, new THREE.Matrix4().makeTranslation(size.w * (-.46 + i * .92 / 21), size.h / 2, 0));
  }
  const door = new THREE.Mesh(new THREE.BoxGeometry(.004, size.h * .9, size.d * .91), trim);
  door.position.set(size.w / 2 - .002, size.h / 2, 0);
  crate.add(body, ribs, door);
  return crate;
}

export function disposeFreightLoad(crate: THREE.Object3D): void {
  crate.removeFromParent();
  const materials = new Set<THREE.Material>();
  crate.traverse(part => {
    if (!(part instanceof THREE.Mesh)) return;
    if (part instanceof THREE.InstancedMesh) part.dispose();
    part.geometry.dispose();
    for (const material of Array.isArray(part.material) ? part.material : [part.material]) materials.add(material);
  });
  for (const material of materials) material.dispose();
}
