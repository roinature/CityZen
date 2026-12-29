import * as THREE from 'three';

/** The camel was modelled looking over its left shoulder. This is how far round its head is, and the upright of its neck. */
const TURNED = 43.4 * Math.PI / 180;
const POLL_X = 0.355, POLL_Z = -0.012;

/**
 * The camel looking straight ahead, for riding and driving, where the reins run to both sides of its head.
 * Its shape keys, if it has any, turn with it. Imported by scripts/build-egypt-carts.mjs too.
 */
export function straightenCamel(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const smooth = THREE.MathUtils.smoothstep;
  const geometry = source.clone();
  const base = source.getAttribute('position'), position = geometry.getAttribute('position');
  const directions = [geometry.getAttribute('normal'), ...geometry.morphAttributes.position ?? []].filter(Boolean);
  for (let i = 0; i < base.count; i++) {
    const x = base.getX(i), y = base.getY(i), z = base.getZ(i);
    const ahead = smooth(x, 0.24, 0.33);
    if (!ahead) continue;
    // The neck twists on its way up to the head.
    const angle = TURNED * ahead * smooth(y, 0.52, 0.68);
    const cos = Math.cos(angle), sin = Math.sin(angle), dx = x - POLL_X, dz = z - POLL_Z;
    position.setXYZ(i, POLL_X + dx * cos - dz * sin, y, dx * sin + dz * cos + POLL_Z * (1 - ahead));
    for (const direction of directions) {
      const u = direction.getX(i), w = direction.getZ(i);
      direction.setXYZ(i, u * cos - w * sin, direction.getY(i), u * sin + w * cos);
    }
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}
