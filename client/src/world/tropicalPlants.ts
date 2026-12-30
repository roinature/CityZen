import * as THREE from 'three';

/** Plants of the tropics that the models lack, built about one unit tall and standing on the origin. */
export interface PlantPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  foliage: boolean;
}

type RGB = readonly [number, number, number];

/** A leaf on an alpha mask, its midrib up the middle from its foot at v = 0: a feather of leaflets, or one broad blade. */
function leafTexture(feathered: boolean): THREE.DataTexture {
  const size = 256;
  const green: RGB = feathered ? [92, 128, 52] : [84, 132, 52];
  const rib: RGB = feathered ? [140, 134, 74] : [140, 164, 88];
  const data = new Uint8Array(size * size * 4);
  // Green even where nothing is drawn, so smaller copies don't darken at the edges.
  for (let i = 0; i < data.length; i += 4) data.set([...green, 0], i);
  let seed = 2027;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const put = (x: number, y: number, color: RGB, light: number) => {
    const px = Math.round(x), py = Math.round(y);
    if (px < 0 || py < 0 || px >= size || py >= size) return;
    data.set([...color.map(part => Math.min(255, part * light)), 255], (py * size + px) * 4);
  };
  const middle = size / 2;
  // How far the leaf reaches either side of its rib, from its foot to its tip.
  const reach = (v: number) => (middle - 4) * (feathered
    ? Math.min(1, 0.35 + v * 3) * (1 - v ** 3) ** 0.7
    : Math.min(1, v * 5) ** 0.6 * (1 - v ** 4) ** 0.6);
  if (feathered) {
    for (let y = 8; y < size - 6; y += 6) {
      for (const side of [-1, 1]) {
        const length = reach(y / size) * (0.88 + random() * 0.12);
        const light = 0.75 + random() * 0.5;
        for (let t = 0; t < length; t += 0.5) {
          const thick = 2.3 * (1 - (t / length) ** 3);
          for (let w = -thick; w <= thick; w += 0.5) put(middle + side * t, y + t * 0.45 + w, green, light);
        }
      }
    }
  } else {
    for (let y = 2; y < size - 2; y++) {
      for (const side of [-1, 1]) {
        const length = reach(y / size);
        for (let t = 0; t < length; t++) {
          // Ribs run out from the middle, and the wind has torn the blade along some of them.
          const along = y - t * 0.3;
          const torn = Math.sin(Math.floor(along / 13) * 12.9 + side) > 0.35 && ((along % 13) + 13) % 13 < 2.4 && t > length * 0.35;
          if (!torn) put(middle + side * t, y, green, 0.9 + 0.16 * Math.sin(along * 1.1));
        }
      }
    }
  }
  for (let y = 0; y < size - 8; y++) for (let w = -2; w <= 2; w++) put(middle + w, y, rib, 1);
  const texture = new THREE.DataTexture(data, size, size);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

interface Leaf {
  /** Where it springs from. */
  from: THREE.Vector3;
  /** Which way it points, seen from above. */
  turn: number;
  /** Radians above level at its foot, and how far it bends down by its tip. */
  rise: number;
  bend: number;
  length: number;
  width: number;
}

/** Leaves that arch over along their length, folded down either side of the rib. */
function leavesGeometry(leaves: readonly Leaf[]): THREE.BufferGeometry {
  const steps = 6;
  const positions: number[] = [];
  const uvs: number[] = [];
  for (const { from, turn, rise, bend, length, width } of leaves) {
    const spine: Array<[number, number]> = [[0, 0]];
    for (let i = 0; i < steps; i++) {
      const angle = rise - bend * ((i + 0.5) / steps) ** 1.2;
      const [out, up] = spine[i];
      spine.push([out + Math.cos(angle) * length / steps, up + Math.sin(angle) * length / steps]);
    }
    const at = (step: number, side: number) => {
      const [out, up] = spine[step];
      positions.push(
        from.x + Math.cos(turn) * out - Math.sin(turn) * side * width / 2,
        from.y + up - Math.abs(side) * width * 0.22,
        from.z + Math.sin(turn) * out + Math.cos(turn) * side * width / 2,
      );
      uvs.push(0.5 + side * 0.5, step / steps);
    };
    for (let i = 0; i < steps; i++) {
      for (const side of [-1, 1]) {
        at(i, 0); at(i + 1, 0); at(i + 1, side);
        at(i, 0); at(i + 1, side); at(i, side);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  return geometry;
}

const leafMaterial = (feathered: boolean) =>
  new THREE.MeshStandardMaterial({ map: leafTexture(feathered), alphaTest: 0.4, roughness: 0.75, side: THREE.DoubleSide });
/** A steady value in [0, 1) for each number. */
const vary = (n: number) => Math.abs(Math.sin(n * 91.7) * 4375.5) % 1;

/** A coconut palm: a slim trunk that leans and straightens, under a crown of arching fronds. */
export function coconutPalmParts(): PlantPart[] {
  const top = new THREE.Vector3(0.12, 0.84, 0);
  const trunk = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.055, 0.22, 0), new THREE.Vector3(0.1, 0.52, 0), top,
  ]), 14, 0.016, 7);
  // Swollen at the foot.
  const position = trunk.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    const swell = 1 + 0.9 * Math.max(0, 1 - position.getY(i) / 0.1);
    position.setX(i, position.getX(i) * swell);
    position.setZ(i, position.getZ(i) * swell);
  }
  const fronds = Array.from({ length: 19 }, (_, i): Leaf => {
    // Young fronds stand up in the middle, old ones hang below.
    const age = i / 18;
    return {
      from: top, turn: i * 2.39996, rise: 1.15 - age * 1.35 + (vary(i) - 0.5) * 0.2, bend: 1.5 + vary(i + 40) * 0.4,
      length: 0.36 + vary(i + 80) * 0.07, width: 0.15,
    };
  });
  const nuts = new THREE.IcosahedronGeometry(0.03, 1).scale(1.3, 1, 1.3).translate(top.x, top.y - 0.025, top.z);
  return [
    { geometry: leavesGeometry(fronds), material: leafMaterial(true), foliage: true },
    { geometry: trunk, material: new THREE.MeshStandardMaterial({ color: 0x8c7d68, roughness: 1 }), foliage: false },
    { geometry: nuts, material: new THREE.MeshStandardMaterial({ color: 0x7c7a3a, roughness: 0.9 }), foliage: false },
  ];
}

/** A clump of banana plants: broad torn blades arching from short green stems. */
export function bananaParts(): PlantPart[] {
  const stems = [[0, 0, 1], [0.24, 0.1, 0.75], [-0.14, 0.22, 0.62]] as const;
  const leaves: Leaf[] = [];
  const parts: PlantPart[] = [];
  const bark = new THREE.MeshStandardMaterial({ color: 0x8a9455, roughness: 0.9 });
  stems.forEach(([x, z, size], stem) => {
    const height = 0.42 * size;
    parts.push({
      geometry: new THREE.CylinderGeometry(0.03 * size, 0.05 * size, height, 7).translate(x, height / 2, z), material: bark, foliage: false,
    });
    for (let i = 0; i < 8; i++) {
      leaves.push({
        from: new THREE.Vector3(x, height * 0.96, z), turn: i * 2.39996 + stem, rise: 1.35 - i * 0.12, bend: 0.75 + vary(i + stem * 9) * 0.45,
        length: (0.6 + vary(i + stem * 5) * 0.12) * size, width: 0.15 * size,
      });
    }
  });
  return [{ geometry: leavesGeometry(leaves), material: leafMaterial(false), foliage: true }, ...parts];
}
