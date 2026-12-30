import * as THREE from 'three';
import { CELL_SIZE, DEFAULT_GRID_SIZE, getSite, type SiteId } from '@cityzen/shared';
import { ObstacleMap, type Obstacle } from './explore/ObstacleMap.js';
import { plantGeometry } from './DetailLevels.js';
import { FLORA, loadFlora } from './Flora.js';
import { landClimate } from './landClimate.js';
import { bananaParts, coconutPalmParts } from './tropicalPlants.js';
import { SIMPLE_TREE_HEIGHT, disposeTreeMeshes, treeMeshes, type CountryTree } from './countryTrees.js';

/**
 * The woods of the countryside: tens of thousands of trees on screen at once.
 * Each is a picture of its species turned to the camera, two triangles, and
 * the few hundred around the camera are the models themselves. The pictures are
 * taken from those same models when they load, from three heights, so a wood
 * looks alike from the street and from the air.
 */

interface TreeKind {
  plant: string;
  pine: boolean;
  /** How much lighter its leaves are drawn than its own textures, which are made for single trees close up. */
  gain: number;
  /** How tall it stands beside the other trees; 1 when not given. */
  height?: number;
}

const LEAFY: TreeKind[] = [
  { plant: 'small-leaved-lime', pine: false, gain: 1.55 },
  { plant: 'field-maple', pine: false, gain: 1.55 },
  { plant: 'silver-birch', pine: false, gain: 1.55 },
  { plant: 'chinese-pistache', pine: false, gain: 1.55 },
  { plant: 'pine', pine: true, gain: 0.85 },
];
const MEDITERRANEAN: TreeKind[] = [
  { plant: 'chinese-pistache', pine: false, gain: 1.55 },
  { plant: 'field-maple', pine: false, gain: 1.55 },
  { plant: 'mediterranean-olive', pine: false, gain: 1.55 },
  { plant: 'pine', pine: true, gain: 0.85 },
  { plant: 'italian-cypress', pine: true, gain: 1.55 },
];
// Lit more than the green land's trees: beside pale sand they would look black.
/** Date palms, with low scrub between them. */
const OASIS: TreeKind[] = [
  { plant: 'canary-island-date-palm', pine: false, gain: 2.7, height: 1.15 },
  { plant: 'canary-island-date-palm', pine: false, gain: 2.7, height: 0.9 },
  { plant: 'mediterranean-olive', pine: false, gain: 2.4, height: 0.6 },
  { plant: 'rosemary', pine: false, gain: 3, height: 0.22 },
  { plant: 'oleander', pine: false, gain: 2.6, height: 0.35 },
];
/** Tall cacti, which grow wild only in the Americas. */
const CACTI: TreeKind[] = [
  { plant: 'saguaro', pine: false, gain: 1, height: 1 },
  { plant: 'saguaro', pine: false, gain: 1, height: 0.7 },
  { plant: 'rosemary', pine: false, gain: 3, height: 0.22 },
  { plant: 'mediterranean-olive', pine: false, gain: 2.4, height: 0.5 },
];
/** Low, wind-bitten trees and scrub of the high mountains. */
const HIGHLAND: TreeKind[] = [
  { plant: 'silver-birch', pine: false, gain: 1.8, height: 0.65 },
  { plant: 'rosemary', pine: false, gain: 2.4, height: 0.2 },
  { plant: 'common-box', pine: false, gain: 1.9, height: 0.25 },
  { plant: 'pine', pine: true, gain: 0.9, height: 0.8 },
];
/** Rainforest over banana and scrub. The kinds that keep together, and line the beaches, are the coconut palms. */
const JUNGLE: TreeKind[] = [
  { plant: 'oriental-plane', pine: false, gain: 1.35, height: 1.15 },
  { plant: 'small-leaved-lime', pine: false, gain: 1.25, height: 1.05 },
  { plant: 'chinese-pistache', pine: false, gain: 1.15, height: 0.9 },
  { plant: 'banana', pine: false, gain: 0.8, height: 0.42 },
  { plant: 'coconut-palm', pine: true, gain: 0.9, height: 1.15 },
  { plant: 'coconut-palm', pine: true, gain: 0.9, height: 0.85 },
];
/** Stunted pines under snow, and scrub that barely clears it. */
const TUNDRA: TreeKind[] = [
  { plant: 'snowy-pine', pine: true, gain: 1.15, height: 0.75 },
  { plant: 'snowy-pine', pine: true, gain: 1.15, height: 0.5 },
  { plant: 'silver-birch', pine: false, gain: 0.8, height: 0.3 },
  { plant: 'common-box', pine: false, gain: 0.7, height: 0.13 },
];
const MEDITERRANEAN_COUNTRIES: ReadonlySet<string> = new Set([
  'Israel', 'Spain', 'Greece', 'Italy', 'Turkey', 'Morocco', 'Egypt', 'United Arab Emirates',
]);

function kindsFor(siteId?: SiteId): TreeKind[] {
  const site = siteId ? getSite(siteId) : undefined;
  if (landClimate().preset === 'tropical') return JUNGLE;
  if (landClimate().preset === 'polar') return TUNDRA;
  if (landClimate().preset === 'alpine') return HIGHLAND;
  if (landClimate().preset === 'desert') return site?.continent.endsWith('America') ? CACTI : OASIS;
  return MEDITERRANEAN_COUNTRIES.has(site?.country ?? '') ? MEDITERRANEAN : LEAFY;
}

interface WoodPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  foliage: boolean;
  /** Light enough to draw as it is from any distance, and spoiled by being simplified. */
  whole?: boolean;
}

/** A species one unit tall, standing on the origin. */
interface WoodModel {
  kind: TreeKind;
  /** The parts at each level of detail. */
  levels: WoodPart[][];
  /** Radius of a ball about (0, 0.5, 0) that holds the tree. */
  radius: number;
}

/** A spray of needles on an alpha mask: the twig runs up the middle, from its foot at v = 0. */
function needleTexture(snowy: boolean): THREE.DataTexture {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  // Green even where nothing is drawn, so smaller copies don't darken at the edges.
  for (let i = 0; i < data.length; i += 4) data.set([78, 112, 62, 0], i);
  let seed = 4711;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const stroke = (x: number, y: number, angle: number, length: number, width: number, color: readonly number[]) => {
    for (let t = 0; t < length; t += 0.5) {
      const thick = Math.max(0.6, width * (1 - t / length));
      for (let w = -thick; w <= thick; w += 0.5) {
        const px = Math.round(x + Math.sin(angle) * t + Math.cos(angle) * w);
        const py = Math.round(y + Math.cos(angle) * t - Math.sin(angle) * w);
        if (px < 0 || py < 0 || px >= size || py >= size) continue;
        data.set([color[0], color[1], color[2], 255], (py * size + px) * 4);
      }
    }
  };
  const bark = [84, 66, 46];
  const needles = (x: number, y: number, angle: number, length: number) => {
    for (let t = 0; t < length; t += 1.6) {
      for (const side of [-1, 1]) {
        const light = 0.75 + random() * 0.6;
        // Snow lies thickest towards the tip of a bough, where nothing shelters it.
        const needle = snowy && random() < 0.35 + 0.5 * (y + t) / size ? [168, 178, 186] : [78, 112, 62];
        stroke(x + Math.sin(angle) * t, y + Math.cos(angle) * t, angle + side * (0.55 + random() * 0.5), 11 + random() * 9, 1.1, needle.map(part => Math.min(255, part * light)));
      }
    }
  };
  needles(size / 2, 0, 0, size - 20);
  for (let y = 12; y < size - 30; y += 15) {
    for (const side of [-1, 1]) {
      // Twigs are longest low on the bough, which makes it a leaf shape.
      const length = (size / 2 - 14) * Math.min(1, 0.45 + y / 90) * (1 - (y / size) ** 1.8) * (0.8 + random() * 0.3);
      const angle = side * (0.85 + random() * 0.2);
      stroke(size / 2, y, angle, length, 1.2, bark);
      needles(size / 2, y, angle, length);
    }
  }
  stroke(size / 2, 0, 0, size - 24, 2.4, bark);
  const texture = new THREE.DataTexture(data, size, size);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** A pine, which the models lack: whorls of drooping needle sprays around a trunk. */
function pineParts(snowy = false): WoodPart[] {
  const random = (i: number) => Math.abs(Math.sin(i * 127.1) * 43758.5) % 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const WHORLS = 24;
  for (let w = 0; w < WHORLS; w++) {
    const t = w / (WHORLS - 1);
    const boughs = Math.round(8 - t * 3);
    const reach = 0.235 * (1 - t) ** 0.85 + 0.03;
    for (let b = 0; b < boughs; b++) {
      const angle = ((b + (w % 2) * 0.5 + (random(w * 31 + b) - 0.5) * 0.6) / boughs) * Math.PI * 2;
      const length = reach * (0.8 + random(w * 17 + b * 3) * 0.35);
      const half = length * (0.42 + t * 0.2);
      const y = 0.13 + t * 0.83 + (random(w * 5 + b * 11) - 0.5) * 0.03;
      const droop = length * (0.6 - t * 0.5);
      const tilt = (random(w * 3 + b * 13) - 0.5) * 0.6;
      // Three points across and two along, folded down either side of the twig.
      const at = (out: number, across: number) => {
        const side = across * half;
        positions.push(
          Math.cos(angle) * out * length - Math.sin(angle) * side,
          y - droop * out * out - Math.abs(side) * 0.45 + side * tilt,
          Math.sin(angle) * out * length + Math.cos(angle) * side,
        );
        uvs.push(0.5 + across * 0.5, out);
      };
      for (const [from, to] of [[0, 0.5], [0.5, 1]]) {
        for (const side of [-1, 1]) {
          at(from, 0); at(to, 0); at(to, side);
          at(from, 0); at(to, side); at(from, side);
        }
      }
    }
  }
  const boughs = new THREE.BufferGeometry();
  boughs.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  boughs.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  boughs.computeVertexNormals();
  const needles = new THREE.MeshStandardMaterial({ map: needleTexture(snowy), alphaTest: 0.4, roughness: 0.9, side: THREE.DoubleSide });
  return [
    { geometry: boughs, material: needles, foliage: true },
    { geometry: new THREE.CylinderGeometry(0.006, 0.02, 0.95, 7).translate(0, 0.475, 0), material: new THREE.MeshStandardMaterial({ color: 0x5c4434, roughness: 1 }), foliage: false },
  ];
}

/** A saguaro, which the models lack: a ribbed column with arms that reach out and turn up. */
function saguaroParts(): WoodPart[] {
  const material = new THREE.MeshStandardMaterial({ color: 0x9bb87c, roughness: 0.95 });
  /** A ribbed tube along a curve, closed by a dome. */
  const limb = (points: THREE.Vector3[], radius: number): WoodPart => {
    const rings = 22, around = 14;
    const curve = new THREE.CatmullRomCurve3(points);
    const geometry = new THREE.TubeGeometry(curve, rings, radius, around);
    const position = geometry.getAttribute('position');
    const middle = new THREE.Vector3();
    const point = new THREE.Vector3();
    for (let ring = 0; ring <= rings; ring++) {
      const t = ring / rings;
      curve.getPointAt(t, middle);
      const dome = t > 0.88 ? Math.sqrt(Math.max(0, 1 - ((t - 0.88) / 0.12) ** 2)) : 1;
      for (let i = 0; i <= around; i++) {
        const at = ring * (around + 1) + i;
        point.fromBufferAttribute(position, at).sub(middle).multiplyScalar(dome * (i % 2 ? 0.86 : 1)).add(middle);
        position.setXYZ(at, point.x, point.y, point.z);
      }
    }
    geometry.computeVertexNormals();
    return { geometry, material, foliage: false, whole: true };
  };
  const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  return [
    limb([at(0, 0, 0), at(0, 0.5, 0), at(0.01, 1, 0)], 0.055),
    limb([at(0.03, 0.4, 0), at(0.15, 0.42, 0.01), at(0.19, 0.55, 0.02), at(0.19, 0.8, 0.02)], 0.038),
    limb([at(-0.03, 0.52, 0), at(-0.13, 0.54, -0.02), at(-0.165, 0.64, -0.03), at(-0.165, 0.84, -0.03)], 0.034),
  ];
}

/** Foliage that takes the light as one rounded crown: each leaf lit by its own face leaves half of them black. */
function crownMaterial(source: THREE.Material): THREE.Material {
  const material = source.clone() as THREE.MeshStandardMaterial;
  material.normalMap = null;
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>',
      THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'));
  };
  material.customProgramCacheKey = () => 'cityzen-crown-v1';
  return material;
}

/** Turn a crown's normals outward from its middle and up, keeping a little of each leaf's own. */
function roundNormals(geometry: THREE.BufferGeometry): void {
  const position = geometry.getAttribute('position');
  const own = geometry.getAttribute('normal');
  const normals = new Float32Array(position.count * 3);
  const out = new THREE.Vector3();
  const leaf = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    out.fromBufferAttribute(position, i);
    // The underside counts as side, not as facing the ground, or it would be black.
    out.y = Math.max(0, out.y - 0.5);
    out.normalize();
    leaf.fromBufferAttribute(own, i);
    if (leaf.dot(out) < 0) leaf.negate();
    out.addScaledVector(leaf, 0.4);
    out.y += 0.45;
    out.normalize().toArray(normals, i * 3);
  }
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
}

async function loadParts(plant: string): Promise<WoodPart[]> {
  if (plant === 'pine') return pineParts();
  if (plant === 'snowy-pine') return pineParts(true);
  if (plant === 'coconut-palm') return coconutPalmParts();
  if (plant === 'banana') return bananaParts();
  if (plant === 'saguaro') return saguaroParts();
  const flora = FLORA.find(entry => entry.id === plant);
  if (!flora) throw new Error(`No Flora plant is called ${plant}`);
  return (await loadFlora(flora)).parts.map(part => ({ ...part, geometry: part.geometry.clone() }));
}

const models = new Map<string, Promise<Omit<WoodModel, 'kind'>>>();

/** A species, fetched once and shared by every wood. */
async function loadModel(kind: TreeKind): Promise<WoodModel> {
  let pending = models.get(kind.plant);
  if (!pending) {
    // Kinds may share a plant at different sizes, so what is kept is the plant's and not the kind's.
    pending = loadParts(kind.plant).then(source => {
      const parts = source.map(part => part.foliage ? { ...part, material: crownMaterial(part.material) } : part);
      const bounds = new THREE.Box3();
      for (const { geometry } of parts) {
        geometry.computeBoundingBox();
        bounds.union(geometry.boundingBox!);
      }
      const size = bounds.getSize(new THREE.Vector3());
      const center = bounds.getCenter(new THREE.Vector3());
      const fit = new THREE.Matrix4().makeScale(1 / size.y, 1 / size.y, 1 / size.y)
        .multiply(new THREE.Matrix4().makeTranslation(-center.x, -bounds.min.y, -center.z));
      let radius = 0.5;
      const point = new THREE.Vector3();
      for (const { geometry } of parts) {
        geometry.applyMatrix4(fit);
        geometry.computeBoundingBox();
        const position = geometry.getAttribute('position');
        for (let i = 0; i < position.count; i++) {
          point.fromBufferAttribute(position, i);
          radius = Math.max(radius, Math.hypot(point.x, point.y - 0.5, point.z));
        }
      }
      for (const { geometry, foliage } of parts) if (foliage) roundNormals(geometry);
      const leaves = parts.reduce((sum, { geometry, foliage }) => sum
        + (foliage ? (geometry.index?.count ?? geometry.getAttribute('position').count) / 3 : 0), 0);
      const extent = Math.max(size.x, size.y, size.z) / size.y;
      const levels = [0, 1, 2].map(level => parts.flatMap(part => {
        const geometry = plantGeometry(part.geometry, part.foliage, leaves, extent, part.whole ? 0 : level);
        return geometry ? [{ ...part, geometry }] : [];
      }));
      return { levels, radius };
    });
    pending.catch(() => models.delete(kind.plant));
    models.set(kind.plant, pending);
  }
  return { kind, ...await pending };
}

/** Heights of the camera, in radians above level, the pictures are taken from. */
const VIEW_ANGLES = [0.12, 0.62, 1.12];
const PICTURE_SIZE = 256;

/** Photographs each species (across) from each height (up). */
function takePictures(renderer: THREE.WebGLRenderer, species: readonly WoodModel[]): THREE.WebGLRenderTarget {
  const target = new THREE.WebGLRenderTarget(PICTURE_SIZE * species.length, PICTURE_SIZE * VIEW_ANGLES.length, {
    type: THREE.HalfFloatType, generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 4, samples: 4,
  });
  const scene = new THREE.Scene();
  // Soft light from above, so crowns are dark beneath; the sun and the hour are added when the wood is drawn.
  scene.add(new THREE.HemisphereLight(0xffffff, 0x6c7358, 2.5));
  const above = new THREE.DirectionalLight(0xffffff, 1.1);
  above.position.set(0.3, 1, 0.5);
  scene.add(above);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  const before = {
    target: renderer.getRenderTarget(), color: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha(),
    autoClear: renderer.autoClear, shadows: renderer.shadowMap.enabled,
  };
  renderer.shadowMap.enabled = false;
  renderer.autoClear = false;
  // Clear, but green, so a leaf's edge blends to leaf and not to black.
  renderer.setClearColor(new THREE.Color(0.07, 0.12, 0.035), 0);
  renderer.setRenderTarget(target);
  renderer.clear();
  species.forEach((model, column) => {
    const tree = new THREE.Group();
    for (const part of model.levels[0]) tree.add(new THREE.Mesh(part.geometry, part.material));
    scene.add(tree);
    VIEW_ANGLES.forEach((angle, row) => {
      camera.left = camera.bottom = -model.radius;
      camera.right = camera.top = model.radius;
      camera.updateProjectionMatrix();
      camera.position.set(0, 0.5 + Math.sin(angle) * 5, Math.cos(angle) * 5);
      camera.lookAt(0, 0.5, 0);
      target.viewport.set(column * PICTURE_SIZE, row * PICTURE_SIZE, PICTURE_SIZE, PICTURE_SIZE);
      target.scissor.copy(target.viewport);
      target.scissorTest = true;
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
    });
    scene.remove(tree);
  });
  target.scissorTest = false;
  target.viewport.set(0, 0, target.width, target.height);
  renderer.setRenderTarget(before.target);
  renderer.setClearColor(before.color, before.alpha);
  renderer.autoClear = before.autoClear;
  renderer.shadowMap.enabled = before.shadows;
  return target;
}

/** Lambert, so woods take the sun, the night and the haze as everything else does. */
function pictureMaterial(uniforms: Record<string, THREE.IUniform>, columns: number): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ alphaTest: 0.4 });
  material.alphaToCoverage = true;
  material.customProgramCacheKey = () => `cityzen-woods-v1-${columns}`;
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 aPlace; // x, y, z, height
        attribute vec3 aLook;  // species, shade, warmth
        uniform float uRadius[${columns}];
        uniform float uGain[${columns}];
        uniform vec3 uEye;
        uniform float uNear;
        varying vec2 vPicture;
        varying vec2 vTint;
        varying float vGain;
        vec3 woodsRight; vec3 woodsUp; vec3 woodsOut;`)
      .replace('#include <beginnormal_vertex>', `
        vec3 woodsMiddle = (modelMatrix * vec4(aPlace.xyz + vec3(0.0, aPlace.w * 0.5, 0.0), 1.0)).xyz;
        woodsOut = isOrthographic
          ? vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2])
          : normalize(cameraPosition - woodsMiddle);
        vec2 woodsFlat = woodsOut.xz / max(length(woodsOut.xz), 1e-4);
        woodsRight = vec3(woodsFlat.y, 0.0, -woodsFlat.x);
        woodsUp = cross(woodsOut, woodsRight);
        // Rounded like a crown, and tipped to the sky as most leaves are.
        vec3 objectNormal = normalize(woodsRight * position.x * 0.7 + woodsUp * position.y * 0.5 + woodsOut * 0.45 + vec3(0.0, 0.75, 0.0));`)
      .replace('#include <begin_vertex>', `
        int woodsKind = int(aLook.x + 0.5);
        float woodsRadius = uRadius[woodsKind] * aPlace.w;
        float woodsShown = distance(aPlace.xyz + (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz, uEye) < uNear ? 0.0 : 1.0;
        vec3 transformed = aPlace.xyz + vec3(0.0, aPlace.w * 0.5, 0.0)
          + (woodsRight * position.x + woodsUp * position.y) * woodsRadius * woodsShown;
        float woodsAngle = asin(clamp(woodsOut.y, -1.0, 1.0));
        float woodsRow = woodsAngle < ${((VIEW_ANGLES[0] + VIEW_ANGLES[1]) / 2).toFixed(3)} ? 0.0 : woodsAngle < ${((VIEW_ANGLES[1] + VIEW_ANGLES[2]) / 2).toFixed(3)} ? 1.0 : 2.0;
        // Half the trees are mirrored, so a species is not one shape over and over.
        float woodsFlip = aLook.z > 0.5 ? -1.0 : 1.0;
        vPicture = (vec2(aLook.x, woodsRow) + vec2(position.x * woodsFlip, position.y) * 0.496 + 0.5) / vec2(${columns}.0, ${VIEW_ANGLES.length}.0);
        vTint = aLook.yz;
        vGain = uGain[woodsKind];`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uPictures;
        varying vec2 vPicture;
        varying vec2 vTint;
        varying float vGain;`)
      .replace('#include <map_fragment>', `
        vec4 woodsPicture = texture2D(uPictures, vPicture);
        // Smaller copies average leaves with gaps: without this, woods thin out with distance.
        vec2 woodsTexels = fwidth(vPicture) * vec2(textureSize(uPictures, 0));
        float woodsMip = max(0.0, log2(max(woodsTexels.x, woodsTexels.y)));
        diffuseColor.rgb = woodsPicture.rgb * vGain * (0.78 + vTint.x * 0.42) * mix(vec3(0.95, 1.0, 0.92), vec3(1.1, 1.02, 0.85), vTint.y);
        diffuseColor.a = min(1.0, woodsPicture.a * (1.0 + woodsMip * 0.28));`);
  };
  return material;
}

/** The same shades for the models near the camera as the pictures have further off. */
function tint(tree: CountryTree, color: THREE.Color): THREE.Color {
  const light = 0.78 + (tree.shade ?? 0.5) * 0.42;
  const warm = warmth(tree);
  return color.setRGB(light * (0.95 + warm * 0.15), light * (1 + warm * 0.02), light * (0.92 - warm * 0.07));
}
const warmth = (tree: CountryTree) => (tree.angle * 7.3) % 1;

/** Cells from the camera within which trees are models, and where each level of their detail ends. */
const NEAR = 7.5 * CELL_SIZE;
const LEVEL_ENDS = [2 * CELL_SIZE, 4.5 * CELL_SIZE, NEAR];
/** The models are chosen again once the camera has gone this far, and this many seconds have passed. */
const EYE_STEP = 0.7 * CELL_SIZE;
const EYE_SECONDS = 0.15;
/** Should the models not load, one tree in so many is drawn as a simple shape. */
const SIMPLE_EVERY = 8;

/** Trunk obstacle box for a countryside tree, in tile-local cell coordinates. */
export function countryTreeObstacle(tree: CountryTree): Obstacle {
  const cx = tree.x / CELL_SIZE;
  const cz = tree.z / CELL_SIZE;
  const scale = tree.scale / CELL_SIZE;
  const half = Math.max(0.018, 0.08 * scale);
  const top = Math.max(0.24, 0.9 * scale);
  return { x0: cx - half, z0: cz - half, x1: cx + half, z1: cz + half, base: tree.y / CELL_SIZE, top };
}

interface Plot {
  group: THREE.Group;
  trees: CountryTree[];
  obstacles?: ObstacleMap | null;
  /** Species of each tree: an index into `species`. */
  kinds: Uint8Array;
  pictures: THREE.Mesh | null;
  simple: THREE.Group | null;
}

interface NearMesh {
  mesh: THREE.InstancedMesh;
  count: number;
}

export class Woods {
  readonly group = new THREE.Group();
  private plots = new Map<string, Plot>();
  private near = new THREE.Group();
  private kinds: TreeKind[] = [];
  private species: WoodModel[] = [];
  private failed = false;
  private target: THREE.WebGLRenderTarget | null = null;
  private material: THREE.MeshLambertMaterial | null = null;
  private quad = new THREE.PlaneGeometry(2, 2);
  private uniforms: Record<string, THREE.IUniform> = {
    uPictures: { value: null }, uRadius: { value: [] }, uGain: { value: [] }, uEye: { value: new THREE.Vector3(1e9, 0, 0) }, uNear: { value: NEAR },
  };
  /** By species, level and part. */
  private nearMeshes: NearMesh[][][] = [];
  private eye = new THREE.Vector3();
  private tmpEye = new THREE.Vector3();
  private chosenAt = -Infinity;
  private stale = true;
  private overview = false;
  /** The download of the site's tree species, while it lasts. */
  private request: Promise<void> = Promise.resolve();

  constructor() {
    this.group.name = 'region-trees';
    this.near.name = 'near-trees';
    this.group.add(this.near);
  }

  /** The trees to draw for a site; fetches them the first time. */
  setSite(siteId?: SiteId): void {
    const kinds = kindsFor(siteId);
    if (kinds === this.kinds) return;
    this.clear();
    this.releaseSpecies();
    this.kinds = kinds;
    // Node, in tests, has no models to fetch.
    if (typeof window === 'undefined') return;
    this.request = Promise.allSettled(kinds.map(loadModel)).then(results => {
      if (this.kinds !== kinds) return;
      this.species = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
      this.failed = !this.species.some(model => !model.kind.pine);
      for (const result of results) if (result.status === 'rejected') console.warn('A woodland tree could not be loaded.', result.reason);
      for (const plot of this.plots.values()) this.draw(plot);
      this.stale = true;
    });
  }

  /** Resolves once the site's tree species have arrived (or failed). */
  whenReady(): Promise<void> {
    return this.request;
  }

  /** Plant a tile's trees, placed from its north-west corner, in place of any there. */
  setPlot(key: string, trees: CountryTree[]): void {
    const at = this.plots.get(key)?.group.position.clone();
    this.removePlot(key);
    const plot: Plot = { group: new THREE.Group(), trees, kinds: new Uint8Array(0), pictures: null, simple: null };
    plot.group.name = `woods-${key}`;
    if (at) plot.group.position.copy(at);
    this.plots.set(key, plot);
    this.group.add(plot.group);
    this.draw(plot);
    this.stale = true;
  }

  /** Put a tile's trees at a world position. */
  movePlot(key: string, x: number, z: number): void {
    const plot = this.plots.get(key);
    if (!plot || (plot.group.position.x === x && plot.group.position.z === z)) return;
    plot.group.position.set(x, 0, z);
    this.stale = true;
  }

  showPlot(key: string, visible: boolean): void {
    const plot = this.plots.get(key);
    if (!plot || plot.group.visible === visible) return;
    plot.group.visible = visible;
    this.stale = true;
  }

  removePlot(key: string): void {
    const plot = this.plots.get(key);
    if (!plot) return;
    this.undraw(plot);
    plot.group.removeFromParent();
    this.plots.delete(key);
    this.stale = true;
  }

  keys(): string[] {
    return [...this.plots.keys()];
  }

  /** Trunk obstacles for a visible plot, in tile-local cell coordinates. */
  getPlotObstacles(key: string): Obstacle[] {
    if (!this.group.visible) return [];
    const plot = this.plots.get(key);
    if (!plot || !plot.group.visible || !plot.trees.length) return [];
    return plot.trees.map(countryTreeObstacle);
  }

  /** Cached spatial obstacle map for a visible plot's tree trunks. */
  getPlotObstacleMap(key: string, gridSize = DEFAULT_GRID_SIZE): ObstacleMap | null {
    if (!this.group.visible) return null;
    const plot = this.plots.get(key);
    if (!plot || !plot.group.visible || !plot.trees.length) return null;
    if (plot.obstacles === undefined) {
      plot.obstacles = new ObstacleMap(gridSize, plot.trees.map(countryTreeObstacle));
    }
    return plot.obstacles;
  }

  /** Every tree on a visible tile, in world units. */
  * trees(): Generator<{ x: number; y: number; z: number }> {
    for (const { group, trees } of this.plots.values()) {
      if (!group.visible) continue;
      for (const tree of trees) yield { x: tree.x + group.position.x, y: tree.y, z: tree.z + group.position.z };
    }
  }

  clear(): void {
    for (const key of this.keys()) this.removePlot(key);
  }

  /** Call before drawing each frame: takes the pictures the first time, and puts models around the camera. */
  prepareDraw(camera: THREE.Camera, renderer: THREE.WebGLRenderer, overview = false, now = performance.now() / 1000): void {
    if (!this.species.length || this.failed || !this.group.visible) return;
    if (!this.target) {
      this.target = takePictures(renderer, this.species);
      this.uniforms.uPictures.value = this.target.texture;
    }
    if (overview) {
      if (!this.overview) {
        this.overview = true;
        this.uniforms.uNear.value = 0;
        this.near.visible = false;
      }
      return;
    }
    if (this.overview) {
      this.overview = false;
      this.uniforms.uNear.value = NEAR;
      this.near.visible = true;
      this.stale = true;
    }
    camera.updateMatrixWorld();
    const eye = this.tmpEye.setFromMatrixPosition(camera.matrixWorld);
    if (!this.stale && (now - this.chosenAt < EYE_SECONDS || eye.distanceTo(this.eye) < EYE_STEP)) return;
    this.stale = false;
    this.chosenAt = now;
    this.eye.copy(eye);
    (this.uniforms.uEye.value as THREE.Vector3).copy(eye);
    this.chooseNear(eye);
  }

  private chooseNear(eye: THREE.Vector3): void {
    const chosen: { tree: CountryTree; ox: number; oz: number }[][][] = this.species.map(model => model.levels.map(() => []));
    for (const { group, trees, kinds } of this.plots.values()) {
      if (!group.visible) continue;
      const { x: ox, z: oz } = group.position;
      const ex = eye.x - ox, ez = eye.z - oz;
      trees.forEach((tree, i) => {
        const dx = tree.x - ex, dz = tree.z - ez;
        if (dx > NEAR || dx < -NEAR || dz > NEAR || dz < -NEAR) return;
        const away = Math.hypot(dx, tree.y - eye.y, dz);
        if (away >= NEAR) return;
        const level = LEVEL_ENDS.findIndex(end => away < end);
        chosen[kinds[i]][level].push({ tree, ox, oz });
      });
    }
    const place = new THREE.Object3D();
    const color = new THREE.Color();
    this.species.forEach((model, s) => model.levels.forEach((parts, level) => {
      const at = chosen[s][level];
      const meshes = this.nearMeshesFor(s, level, parts, at.length);
      at.forEach(({ tree, ox, oz }, i) => {
        place.position.set(tree.x + ox, tree.y, tree.z + oz);
        place.rotation.y = tree.angle;
        place.scale.setScalar(heightOf(tree) * (model.kind.height ?? 1));
        place.updateMatrix();
        tint(tree, color).multiplyScalar(model.kind.gain);
        meshes.forEach(({ mesh }, p) => {
          mesh.setMatrixAt(i, place.matrix);
          if (parts[p].foliage) mesh.setColorAt(i, color);
        });
      });
      for (const { mesh } of meshes) {
        mesh.count = at.length;
        mesh.visible = at.length > 0;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }));
  }

  /** The instanced meshes of a species at a level, with room for `count` trees. */
  private nearMeshesFor(s: number, level: number, parts: readonly WoodPart[], count: number): NearMesh[] {
    const levels = this.nearMeshes[s] ??= [];
    const existing = levels[level];
    if (existing && (!existing.length || existing[0].count >= count)) return existing;
    for (const { mesh } of existing ?? []) {
      mesh.removeFromParent();
      mesh.dispose();
    }
    const room = Math.max(32, Math.ceil(count * 1.5));
    return levels[level] = parts.map(({ geometry, material }) => {
      const mesh = new THREE.InstancedMesh(geometry, material, room);
      mesh.name = `near-${this.species[s].kind.plant}-${level}`;
      mesh.castShadow = level === 0;
      mesh.receiveShadow = true;
      mesh.userData.lodStableShadow = true;
      // They move with the camera, so their bounds would have to be measured each time.
      mesh.frustumCulled = false;
      this.near.add(mesh);
      return { mesh, count: room };
    });
  }

  private draw(plot: Plot): void {
    this.undraw(plot);
    if (!plot.trees.length) return;
    if (this.failed) {
      plot.simple = treeMeshes(plot.trees.filter((_, i) => i % SIMPLE_EVERY === 0), 'simple-woods', false);
      plot.group.add(plot.simple);
      return;
    }
    if (!this.species.length) return;
    const leafy = this.species.flatMap((model, i) => model.kind.pine ? [] : [i]);
    const pines = this.species.flatMap((model, i) => model.kind.pine ? [i] : []);
    const { trees } = plot;
    const places = new Float32Array(trees.length * 4);
    const looks = new Float32Array(trees.length * 3);
    plot.kinds = new Uint8Array(trees.length);
    const box = new THREE.Box3();
    const point = new THREE.Vector3();
    trees.forEach((tree, i) => {
      const among = tree.pine && pines.length ? pines : leafy;
      const kind = plot.kinds[i] = among[Math.min(among.length - 1, Math.floor((tree.roll ?? 0) * among.length))];
      places.set([tree.x, tree.y, tree.z, heightOf(tree) * (this.species[kind].kind.height ?? 1)], i * 4);
      looks.set([kind, tree.shade ?? 0.5, warmth(tree)], i * 3);
      box.expandByPoint(point.set(tree.x, tree.y, tree.z));
    });
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = this.quad.index;
    for (const name of ['position', 'normal', 'uv']) geometry.setAttribute(name, this.quad.getAttribute(name));
    geometry.setAttribute('aPlace', new THREE.InstancedBufferAttribute(places, 4));
    geometry.setAttribute('aLook', new THREE.InstancedBufferAttribute(looks, 3));
    geometry.instanceCount = trees.length;
    geometry.boundingBox = box.expandByScalar(CELL_SIZE * 1.5);
    geometry.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    if (!this.material) {
      this.uniforms.uRadius.value = this.species.map(model => model.radius);
      this.uniforms.uGain.value = this.species.map(model => model.kind.gain);
      this.material = pictureMaterial(this.uniforms, this.species.length);
    }
    plot.pictures = new THREE.Mesh(geometry, this.material);
    plot.pictures.name = 'wood-pictures';
    plot.pictures.receiveShadow = true;
    // A picture has no thickness to click or stand on.
    plot.pictures.raycast = () => {};
    plot.group.add(plot.pictures);
  }

  private undraw(plot: Plot): void {
    if (plot.pictures) {
      plot.pictures.removeFromParent();
      plot.pictures.geometry.dispose();
      plot.pictures = null;
    }
    if (plot.simple) {
      plot.simple.removeFromParent();
      disposeTreeMeshes(plot.simple);
      plot.simple = null;
    }
  }

  /** Let go of what was made for one set of species. Their geometry and materials stay, shared. */
  private releaseSpecies(): void {
    for (const levels of this.nearMeshes) for (const meshes of levels ?? []) for (const { mesh } of meshes ?? []) {
      mesh.removeFromParent();
      mesh.dispose();
    }
    this.nearMeshes = [];
    this.species = [];
    this.failed = false;
    this.target?.dispose();
    this.target = null;
    this.material?.dispose();
    this.material = null;
  }
}

const heightOf = (tree: CountryTree) => tree.scale * SIMPLE_TREE_HEIGHT;
