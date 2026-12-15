import * as THREE from 'three';

/** Opacity for imported glass whose file doesn't say how clear it is. */
const DEFAULT_GLASS_OPACITY = 0.6;

/**
 * Turns an imported model's refracting glass into ordinary see-through glass.
 *
 * While any material with `transmission` is in view, three.js draws every
 * opaque object in the scene a second time for the glass to refract. One such
 * window doubles the cost of the whole city, so models must not bring any in.
 */
export function simplifyGlass(material: THREE.Material): void {
  const glass = material as THREE.MeshPhysicalMaterial;
  if (!glass.isMeshPhysicalMaterial || !(glass.transmission > 0)) return;
  const authored: unknown = glass.userData.pascalGlassOpacity;
  const opacity = typeof authored === 'number' ? authored
    : glass.opacity < 1 ? glass.opacity : DEFAULT_GLASS_OPACITY;
  glass.transmission = 0;
  glass.transmissionMap = null;
  glass.transparent = true;
  glass.opacity = opacity;
  glass.depthWrite = false;
  glass.userData.glassOpacity = opacity;
  glass.needsUpdate = true;
}

/** How opaque a material is when nothing fades it: less than 1 for glass. */
export function ownOpacity(material: THREE.Material): number {
  const opacity: unknown = material.userData.glassOpacity;
  return typeof opacity === 'number' ? opacity : 1;
}
