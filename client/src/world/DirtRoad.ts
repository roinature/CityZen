import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { DIRT_ROAD, PACKED_UNIT } from './DirtRoadModule.js';

const bytes = (data: string) => Uint8Array.from(atob(data), c => c.charCodeAt(0));

/**
 * The gallery's stretch of dirt road, modelled in dirt-road.pipe: one cell, running along x.
 * The city draws its own dirt roads (RoadSurface). The caller owns the geometry and material.
 */
export function createDirtRoadModel(): THREE.Group {
  const packed = new Int16Array(bytes(DIRT_ROAD.positions).buffer);
  const srgb = bytes(DIRT_ROAD.colors);
  const colors = new Float32Array(srgb.length);
  const color = new THREE.Color();
  for (let i = 0; i < srgb.length; i += 3) {
    color.setRGB(srgb[i] / 255, srgb[i + 1] / 255, srgb[i + 2] / 255, THREE.SRGBColorSpace).toArray(colors, i);
  }
  const welded = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.BufferAttribute(Float32Array.from(packed, v => v / PACKED_UNIT), 3))
    .setAttribute('color', new THREE.BufferAttribute(colors, 3))
    .setIndex(new THREE.BufferAttribute(new Uint16Array(bytes(DIRT_ROAD.indices).buffer), 1));
  // Soft over the ruts, sharp on the stones and the cut ends.
  const mesh = new THREE.Mesh(toCreasedNormals(welded, 0.75), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
  mesh.castShadow = mesh.receiveShadow = true;
  const group = new THREE.Group();
  group.add(mesh);
  return group;
}
