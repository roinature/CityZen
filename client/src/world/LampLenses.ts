import * as THREE from 'three';

/**
 * Where a model's lamp glass is, on its left side (the right is its mirror image), in the
 * vehicle's own units with the nose at +x. The body's own surface inside the outline is what
 * lights up, so a lit lamp has the shape and the curve of the lamp that was modelled.
 */
export interface LensSpec {
  /** Materials the lens may be made of; any, if left out. */
  material?: RegExp;
  /** Nothing nearer the middle of the vehicle than this is part of the lamp. */
  fromX: number;
  /** One convex outline for each lamp unit, seen from the front: [distance from the middle, height]. */
  outlines: ReadonlyArray<ReadonlyArray<readonly [number, number]>>;
  /** One lamp on the middle, its outline given on both sides of it. */
  single?: boolean;
  /** For a lamp modelled without its glass: how far forward a pane filling the outline sits, at two distances from the middle. */
  pane?: readonly [readonly [z: number, x: number], readonly [z: number, x: number]];
}

const box = (z0: number, z1: number, y0: number, y1: number): Array<[number, number]> => [[z0, y0], [z1, y0], [z1, y1], [z0, y1]];

export const HEADLIGHT_LENSES: Record<string, LensSpec> = {
  'police-car': { material: /^police-headlight$/, fromX: 0.2, outlines: [box(0.045, 0.08, 0.056, 0.07)] },
  'yellow-cab': { material: /^taxi-lens-clear$/, fromX: 0.2, outlines: [box(0.035, 0.072, 0.052, 0.067)] },
  // Painted on: the two clear lamps under the coloured ones.
  'fire-truck': { fromX: 0.295, outlines: [box(0.0393, 0.0535, 0.0672, 0.0732), box(0.0553, 0.0697, 0.0672, 0.0732)] },
  'ambulance': { material: /^ambulance-headlight$/, fromX: 0.28, outlines: [box(0.07, 0.106, 0.091, 0.117)] },
  'garbage-truck': { material: /^garbage-headlight$/, fromX: 0.28, outlines: [box(0.08, 0.116, 0.088, 0.108)] },
  // No glass of its own over the reflector and projector: a pane between them and the amber strip.
  'chevrolet-pickup': { fromX: 0.225, pane: [[0.0578, 0.2605], [0.0818, 0.244]], outlines: [[[0.0578, 0.1005], [0.0795, 0.1005], [0.0818, 0.1035], [0.0805, 0.1083], [0.0578, 0.1083]]] },
  'generic-supercar-cheetah': { material: /^cheetah-glass$/, fromX: 0.2, outlines: [box(0.057, 0.102, 0.048, 0.072)] },
  'mini-countryman-jcw': { material: /^mini-glass$/, fromX: 0.2, outlines: [box(0.064, 0.1, 0.095, 0.12)] },
  'honda-civic-dx': { material: /^civic-lamp$/, fromX: 0.22, outlines: [box(0.042, 0.0912, 0.069, 0.085)] },
  'ford-fiesta-zetec-s': { material: /^fiesta-vidrios$/, fromX: 0.155, outlines: [box(0.049, 0.099, 0.075, 0.107)] },
  'kansai-spirit-30-tdi': { material: /^kansai-glass$/, fromX: 0.245, outlines: [box(0.072, 0.101, 0.071, 0.1)] },
  // No lamps modelled: a slanted pair on the fairing, following its folds.
  'kawasaki-ninja-zx10r-2007': { material: /fairings/, fromX: 0.08, outlines: [[[0.004, 0.0945], [0.012, 0.0955], [0.0235, 0.1035], [0.0225, 0.106], [0.01, 0.1015], [0.004, 0.0985]]] },
  'daf-xf-2013': {
    material: /^daf-(glass|metal|light)$/, fromX: 0.155,
    outlines: [[[0.0445, 0.04], [0.056, 0.0405], [0.062, 0.042], [0.066, 0.046], [0.068, 0.058], [0.062, 0.058], [0.0505, 0.0525]]],
  },
  'ridgeback-1200': { material: /^ridgeback-headlight$/, fromX: 0.07, single: true, outlines: [box(-0.0088, 0.0088, 0.0996, 0.112)] },
  // The whole width of the glass: the main lamp and the wing each side of it.
  'longhaul-121': { material: /^longhaul-headlight$/, fromX: 0.07, single: true, outlines: [box(-0.037, 0.037, 0.103, 0.1175)] },
};

export const TAIL_LENSES: Record<string, LensSpec> = {
  'police-car': { material: /^police-taillight$/, fromX: -0.2, outlines: [box(0.037, 0.0745, 0.066, 0.082), box(0.0745, 0.09, 0.066, 0.082)] },
  'yellow-cab': { material: /^taxi-lens-red$/, fromX: -0.2, outlines: [box(0.046, 0.074, 0.059, 0.079)] },
  // Painted on: the red lamp above the amber one.
  'fire-truck': { fromX: -0.29, outlines: [box(0.0733, 0.0833, 0.0615, 0.0675)] },
  'ambulance': { material: /^ambulance-taillight$/, fromX: -0.28, outlines: [box(0.112, 0.126, 0.119, 0.141)] },
  'garbage-truck': { material: /^garbage-taillight$/, fromX: -0.33, outlines: [box(0.096, 0.12, 0.091, 0.109)] },
  'chevrolet-pickup': { material: /^pickup-tail-lights$/, fromX: -0.235, outlines: [box(0.071, 0.089, 0.076, 0.115)] },
  'generic-supercar-cheetah': { material: /^cheetah-tail-lights$/, fromX: -0.23, outlines: [box(0.053, 0.105, 0.074, 0.089)] },
  'mini-countryman-jcw': { material: /^mini-red$/, fromX: -0.22, outlines: [box(0.07, 0.094, 0.097, 0.137)] },
  // Between the amber signal and the white reversing lamp.
  'honda-civic-dx': { material: /^civic-red$/, fromX: -0.23, outlines: [box(0.0595, 0.0875, 0.083, 0.101)] },
  // Above and below the clear lamp, which signals.
  'ford-fiesta-zetec-s': { material: /^fiesta-FIESTA_luz/, fromX: -0.18, outlines: [box(0.067, 0.097, 0.1255, 0.157), box(0.067, 0.097, 0.108, 0.1155)] },
  // The lower two of three panes; the top one is the turn signal.
  'kansai-spirit-30-tdi': { material: /^kansai-glass$/, fromX: -0.23, outlines: [box(0.08, 0.097, 0.0805, 0.0955), box(0.08, 0.097, 0.0955, 0.1115)] },
  'kawasaki-ninja-zx10r-2007': {
    fromX: -0.1, single: true,
    outlines: [[[-0.0055, 0.1165], [-0.003, 0.1135], [0.003, 0.1135], [0.0055, 0.1165], [0.003, 0.1188], [-0.003, 0.1188]]],
  },
  // On the trailer, in the space of its pivot at the hitch.
  'daf-xf-2013': { material: /^daf-red$/, fromX: -0.71, outlines: [box(0.04, 0.0675, -0.029, -0.019)] },
  'ridgeback-1200': { material: /^ridgeback-taillight$/, fromX: -0.12, single: true, outlines: [box(-0.0064, 0.0064, 0.061, 0.066)] },
  'longhaul-121': { material: /^longhaul-taillight$/, fromX: -0.12, outlines: [box(0.0168, 0.0199, 0.0415, 0.066)] },
};

/** Turn signals. Where a model has no lamp of its own for them, the outer part of its head or tail lamp flashes. */
export const FRONT_SIGNAL_LENSES: Record<string, LensSpec> = {
  'police-car': { material: /^police-amber$/, fromX: 0.19, outlines: [box(0.076, 0.093, 0.058, 0.07)] },
  'yellow-cab': { material: /^taxi-lens-amber$/, fromX: 0.2, outlines: [box(0.068, 0.081, 0.053, 0.066)] },
  'fire-truck': { fromX: 0.295, outlines: [box(0.0553, 0.0697, 0.0672, 0.0732)] },
  'ambulance': { material: /^ambulance-amber$/, fromX: 0.28, outlines: [box(0.086, 0.106, 0.076, 0.092)] },
  'garbage-truck': { material: /^garbage-amber-lens$/, fromX: 0.28, outlines: [box(0.117, 0.131, 0.088, 0.108)] },
  // The lower of its two amber strips.
  'chevrolet-pickup': { material: /^pickup-badge$/, fromX: 0.23, outlines: [box(0.058, 0.087, 0.081, 0.0885)] },
  'generic-supercar-cheetah': { material: /^cheetah-glass$/, fromX: 0.2, outlines: [box(0.089, 0.102, 0.048, 0.072)] },
  'mini-countryman-jcw': { material: /^mini-glass$/, fromX: 0.2, outlines: [box(0.0885, 0.1, 0.095, 0.12)] },
  // The corner lamp, and the one in the bumper.
  'honda-civic-dx': { material: /^civic-amber$/, fromX: 0.2, outlines: [box(0.096, 0.106, 0.069, 0.086), box(0.077, 0.089, 0.049, 0.059)] },
  'ford-fiesta-zetec-s': { material: /^fiesta-vidrios$/, fromX: 0.155, outlines: [box(0.083, 0.099, 0.075, 0.107)] },
  'kansai-spirit-30-tdi': { material: /^kansai-glass$/, fromX: 0.245, outlines: [box(0.091, 0.101, 0.071, 0.1)] },
  'kawasaki-ninja-zx10r-2007': { material: /fairings/, fromX: 0.05, outlines: [[[0.0245, 0.1005], [0.0295, 0.103], [0.029, 0.1055], [0.025, 0.1045]]] },
  // The small lamp in the bumper.
  'daf-xf-2013': { material: /^daf-(glass|metal|light)$/, fromX: 0.15, outlines: [[[0.0437, 0.0271], [0.0593, 0.0278], [0.0618, 0.0336], [0.048, 0.031]]] },
  'ridgeback-1200': { material: /^ridgeback-amber$/, fromX: 0.05, outlines: [box(0.0175, 0.0225, 0.1005, 0.105)] },
  'longhaul-121': { material: /^longhaul-amber$/, fromX: 0.07, outlines: [box(0.0105, 0.0148, 0.0700, 0.0805)] },
};

export const REAR_SIGNAL_LENSES: Record<string, LensSpec> = {
  'police-car': { material: /^police-taillight$/, fromX: -0.2, outlines: [box(0.0745, 0.09, 0.066, 0.082)] },
  'yellow-cab': { material: /^taxi-lens-red$/, fromX: -0.2, outlines: [box(0.0605, 0.074, 0.059, 0.079)] },
  'fire-truck': { fromX: -0.29, outlines: [box(0.0733, 0.0833, 0.0528, 0.0588)] },
  'ambulance': { material: /^ambulance-amber$/, fromX: -0.28, outlines: [box(0.112, 0.126, 0.103, 0.119)] },
  'garbage-truck': { material: /^garbage-taillight$/, fromX: -0.33, outlines: [box(0.108, 0.12, 0.091, 0.109)] },
  'chevrolet-pickup': { material: /^pickup-tail-lights$/, fromX: -0.235, outlines: [box(0.071, 0.089, 0.1015, 0.115)] },
  'generic-supercar-cheetah': { material: /^cheetah-tail-lights$/, fromX: -0.23, outlines: [box(0.089, 0.105, 0.074, 0.089)] },
  'mini-countryman-jcw': { material: /^mini-red$/, fromX: -0.22, outlines: [box(0.07, 0.094, 0.122, 0.137)] },
  'honda-civic-dx': { material: /^civic-amber$/, fromX: -0.22, outlines: [box(0.0865, 0.106, 0.083, 0.101)] },
  'ford-fiesta-zetec-s': { material: /^fiesta-FIESTA_luz/, fromX: -0.18, outlines: [box(0.067, 0.0945, 0.116, 0.1255)] },
  'kansai-spirit-30-tdi': { material: /^kansai-glass$/, fromX: -0.23, outlines: [box(0.08, 0.097, 0.1115, 0.127)] },
  // On the ends of the bar beside its tail lamp.
  'kawasaki-ninja-zx10r-2007': { fromX: -0.08, outlines: [box(0.012, 0.0225, 0.1125, 0.1185)] },
  'daf-xf-2013': { material: /^daf-red$/, fromX: -0.71, outlines: [box(0.058, 0.0675, -0.029, -0.019)] },
  'ridgeback-1200': { material: /^ridgeback-amber$/, fromX: -0.11, outlines: [box(0.0165, 0.021, 0.066, 0.0705)] },
  'longhaul-121': { material: /^longhaul-amber$/, fromX: -0.12, outlines: [box(0.0143, 0.0165, 0.0448, 0.0626)] },
};

/** How far a surface must face its end of the vehicle to count: the rims and backs of a lamp do not shine. */
const FACING = 0.12;

/** The part of a polygon on the inner side of an outline's edge from `a` to `b`. */
function clipEdge(polygon: THREE.Vector3[], side: number, a: readonly [number, number], b: readonly [number, number], turn: number): THREE.Vector3[] {
  const inside = (p: THREE.Vector3) => turn * ((b[0] - a[0]) * (p.y - a[1]) - (b[1] - a[1]) * (p.z * side - a[0]));
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const p = polygon[i], q = polygon[(i + 1) % polygon.length];
    const dp = inside(p), dq = inside(q);
    if (dp >= 0) out.push(p);
    if ((dp >= 0) !== (dq >= 0)) out.push(p.clone().lerp(q, dp / (dp - dq)));
  }
  return out;
}

/**
 * The lit surface of the lamps at a vehicle's front (`dir` 1) or rear (-1), in its own units, or null if its body has none there
 * (as before its model has loaded); only those on one `side` (-1 left, 1 right), if given. `lens` runs from -1 to 1 across and up each lamp unit.
 */
export function lensGeometry(vehicle: THREE.Object3D, parts: readonly THREE.Mesh[], spec: LensSpec, dir: 1 | -1, only?: 1 | -1): THREE.BufferGeometry | null {
  vehicle.updateMatrixWorld(true);
  const inverse = vehicle.matrixWorld.clone().invert();
  const relative = new THREE.Matrix4();
  const normal = new THREE.Vector3(), edge = new THREE.Vector3();
  const pieces = spec.outlines.flatMap(outline => (spec.single ? [1] : only ? [only] : [-1, 1]).map(side => ({
    outline, side, points: [] as THREE.Vector3[],
    turn: Math.sign(outline.reduce((sum, [z, y], i) => { const [nz, ny] = outline[(i + 1) % outline.length]; return sum + z * ny - nz * y; }, 0)),
  })));
  if (spec.pane) {
    const [[z0, x0], [z1, x1]] = spec.pane;
    for (const { outline, side, points } of pieces) {
      const corners = outline.map(([z, y]) => new THREE.Vector3(x0 + (x1 - x0) * (z - z0) / (z1 - z0), y, z * side));
      for (let k = 1; k + 1 < corners.length; k++) {
        const triangle = [corners[0], corners[k], corners[k + 1]];
        normal.subVectors(triangle[1], triangle[0]).cross(edge.subVectors(triangle[2], triangle[0]));
        points.push(...(normal.x * dir > 0 ? triangle : triangle.reverse()));
      }
    }
  } else for (const part of parts) {
    const materials = Array.isArray(part.material) ? part.material : [part.material];
    const { index, groups, attributes: { position } } = part.geometry;
    relative.multiplyMatrices(inverse, part.matrixWorld);
    const count = index?.count ?? position.count;
    for (const group of materials.length > 1 ? groups : [{ start: 0, count, materialIndex: 0 }]) {
      if (spec.material && !spec.material.test(materials[group.materialIndex ?? 0]?.name ?? '')) continue;
      for (let i = group.start; i + 2 < Math.min(count, group.start + group.count); i += 3) {
        const triangle = [0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(position, index ? index.getX(i + k) : i + k).applyMatrix4(relative));
        if (triangle.some(p => (p.x - spec.fromX) * dir < 0)) continue;
        normal.subVectors(triangle[1], triangle[0]).cross(edge.subVectors(triangle[2], triangle[0])).normalize();
        if (!(normal.x * dir > FACING)) continue;
        for (const { outline, side, points, turn } of pieces) {
          let polygon = triangle;
          for (let k = 0; k < outline.length && polygon.length; k++) polygon = clipEdge(polygon, side, outline[k], outline[(k + 1) % outline.length], turn);
          for (let k = 1; k + 1 < polygon.length; k++) points.push(polygon[0], polygon[k], polygon[k + 1]);
        }
      }
    }
  }
  const positions: number[] = [], lens: number[] = [];
  const bounds = new THREE.Box3(), size = new THREE.Vector3(), middle = new THREE.Vector3();
  for (const { points } of pieces) {
    bounds.setFromPoints(points).getSize(size);
    bounds.getCenter(middle);
    for (const p of points) {
      positions.push(p.x, p.y, p.z);
      lens.push(2 * (p.z - middle.z) / Math.max(size.z, 1e-6), 2 * (p.y - middle.y) / Math.max(size.y, 1e-6));
    }
  }
  if (!positions.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('lens', new THREE.Float32BufferAttribute(lens, 2));
  return geometry;
}

/** A lamp for vehicles without a lens of their own: a slightly domed pane with round corners, one unit across and high, facing forward (`dir` 1) or back. */
export function paneGeometry(dir: 1 | -1): THREE.BufferGeometry {
  const RIM = 20;
  const positions: number[] = [], lens: number[] = [];
  // Rounded between a circle and a square.
  const rim = (i: number) => [Math.cos, Math.sin].map(f => { const v = f(i / RIM * Math.PI * 2); return Math.sign(v) * Math.sqrt(Math.abs(v)); });
  const point = (z: number, y: number, x: number) => { positions.push(x, y / 2, z / 2); lens.push(z, y); };
  for (let i = 0; i < RIM; i++) {
    const [az, ay] = rim(i), [bz, by] = rim(i + 1);
    point(0, 0, 0.5);
    point(bz, by, 0);
    point(az, ay, 0);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('lens', new THREE.Float32BufferAttribute(lens, 2));
  return dir > 0 ? geometry : geometry.rotateY(Math.PI);
}

/**
 * A lit lens: a bright core fading towards the rim, where the lamp behind shows through. The
 * instance colour's strength is how far the lamp is on. A headlight's core is white and its glass
 * fades in with it; a tail lamp is always lit, so its red covers the glass and only the core is hotter.
 * A turn signal covers whatever lamp it shares.
 */
export function lensMaterial(kind: 'head' | 'tail' | 'signal'): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true, depthWrite: false });
  material.customProgramCacheKey = () => `cityzen-lamp-lens-${kind}`;
  material.onBeforeCompile = shader => {
    shader.vertexShader = `attribute vec2 lens; varying vec2 vLens;\n` + shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vLens = lens;')
      // The light lies on the body itself: draw it a touch nearer the camera, more so far off,
      // where bodies are drawn simplified. Along the line of sight, so it does not shift on screen.
      .replace('#include <project_vertex>', `#include <project_vertex>
        mvPosition.xyz -= normalize(mvPosition.xyz) * min(0.0004 + 0.0012 * dot(mvPosition.xyz, mvPosition.xyz), 0.02);
        gl_Position = projectionMatrix * mvPosition;`);
    shader.fragmentShader = `varying vec2 vLens;\n` + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        float on = max(vColor.r, max(vColor.g, vColor.b));
        float r2 = dot(vLens, vLens);
        float core = exp(-3.2 * r2);
        ${kind === 'head' ? `diffuseColor.rgb = mix(vColor.rgb, vec3(on), 0.6 * core) * (0.62 + 0.9 * core);
        diffuseColor.a = clamp(on * (0.6 + 0.6 * core), 0.0, 1.0);` : kind === 'signal' ? `diffuseColor.rgb = vColor.rgb * (0.8 + 0.7 * core);
        diffuseColor.a = 0.92 + 0.08 * core;` : `diffuseColor.rgb = mix(vColor.rgb, vec3(on), 0.25 * core * on * on) * (0.7 + 0.8 * core);
        diffuseColor.a = 0.8 + 0.2 * core;`}`);
  };
  return material;
}
