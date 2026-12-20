import * as THREE from 'three';
import { CELL_SIZE, getSite, type SiteId } from '@cityzen/shared';
import { plantGeometry } from './DetailLevels.js';
import { FLORA, loadFlora } from './Flora.js';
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
}

const LEAFY: TreeKind[] = [
  { plant: 'small-leaved-lime', pine: false, gain: 1.8 },
  { plant: 'field-maple', pine: false, gain: 1.8 },
  { plant: 'silver-birch', pine: false, gain: 1.8 },
  { plant: 'chinese-pistache', pine: false, gain: 1.8 },
  { plant: 'pine', pine: true, gain: 1.4 },
];
const MEDITERRANEAN: TreeKind[] = [
  { plant: 'chinese-pistache', pine: false, gain: 1.8 },
  { plant: 'field-maple', pine: false, gain: 1.8 },
  { plant: 'mediterranean-olive', pine: false, gain: 1.8 },
  { plant: 'pine', pine: true, gain: 1.4 },
  { plant: 'italian-cypress', pine: true, gain: 1.8 },
];
const MEDITERRANEAN_COUNTRIES: ReadonlySet<string> = new Set([
  'Israel', 'Spain', 'Greece', 'Italy', 'Turkey', 'Morocco', 'Egypt', 'United Arab Emirates',
]);

function kindsFor(siteId: SiteId): TreeKind[] {
  return MEDITERRANEAN_COUNTRIES.has(getSite(siteId)?.country ?? '') ? MEDITERRANEAN : LEAFY;
}

interface WoodPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  foliage: boolean;
}

/** A species one unit tall, standing on the origin. */
interface WoodModel {
  kind: TreeKind;
  /** The parts at each level of detail. */
  levels: WoodPart[][];
  /** Radius of a ball about (0, 0.5, 0) that holds the tree. */
  radius: number;
}

/** A pine the models lack: whorls of drooping boughs around a trunk. */
function pineParts(): WoodPart[] {
  const random = (i: number) => Math.abs(Math.sin(i * 127.1) * 43758.5) % 1;
  const positions: number[] = [];
  const colors: number[] = [];
  const WHORLS = 13, BOUGHS = 11;
  const put = (x: number, y: number, z: number, light: number) => {
    positions.push(x, y, z);
    colors.push(0.12 * light, 0.23 * light, 0.1 * light);
  };
  for (let w = 0; w < WHORLS; w++) {
    const t = w / (WHORLS - 1);
    const y = 0.16 + t * 0.7;
    const reach = 0.215 * (1 - t) ** 0.8 + 0.022;
    const top = y + 0.1 + 0.05 * (1 - t);
    for (let b = 0; b < BOUGHS; b++) {
      const angle = ((b + (w % 2) * 0.5 + (random(w * 31 + b) - 0.5) * 0.5) / BOUGHS) * Math.PI * 2;
      const length = reach * (0.72 + random(w * 17 + b * 3) * 0.42);
      const half = (Math.PI / BOUGHS) * 1.15;
      const at = (a: number, out: number, height: number, light: number) => put(Math.cos(a) * out, height, Math.sin(a) * out, light);
      const tip = y - 0.03 - random(w + b * 7) * 0.025;
      // Each bough is a ridge, lighter at its tip, dark where it meets the trunk.
      at(angle + half, length * 0.5, y + 0.012, 0.6); at(angle, length, tip, 1.5); at(angle, 0, top, 0.5);
      at(angle, 0, top, 0.5); at(angle, length, tip, 1.5); at(angle - half, length * 0.5, y + 0.012, 0.6);
    }
  }
  const boughs = new THREE.BufferGeometry();
  boughs.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  boughs.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  boughs.computeVertexNormals();
  return [
    { geometry: boughs, material: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }), foliage: true },
    { geometry: new THREE.CylinderGeometry(0.008, 0.022, 0.9, 6).translate(0, 0.45, 0), material: new THREE.MeshStandardMaterial({ color: 0x5c4434, roughness: 1 }), foliage: false },
  ];
}

async function loadParts(plant: string): Promise<WoodPart[]> {
  if (plant === 'pine') return pineParts();
  const flora = FLORA.find(entry => entry.id === plant);
  if (!flora) throw new Error(`No Flora plant is called ${plant}`);
  return (await loadFlora(flora)).parts.map(part => ({ ...part, geometry: part.geometry.clone() }));
}

const models = new Map<string, Promise<WoodModel>>();

/** A species, fetched once and shared by every wood. */
function loadModel(kind: TreeKind): Promise<WoodModel> {
  let pending = models.get(kind.plant);
  if (!pending) {
    pending = loadParts(kind.plant).then(parts => {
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
      const leaves = parts.reduce((sum, { geometry, foliage }) => sum
        + (foliage ? (geometry.index?.count ?? geometry.getAttribute('position').count) / 3 : 0), 0);
      const extent = Math.max(size.x, size.y, size.z) / size.y;
      const levels = [0, 1, 2].map(level => parts.flatMap(part => {
        const geometry = kind.plant === 'pine' ? part.geometry : plantGeometry(part.geometry, part.foliage, leaves, extent, level);
        return geometry ? [{ ...part, geometry }] : [];
      }));
      return { kind, levels, radius };
    });
    pending.catch(() => models.delete(kind.plant));
    models.set(kind.plant, pending);
  }
  return pending;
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
const NEAR = 13 * CELL_SIZE;
const LEVEL_ENDS = [3.5 * CELL_SIZE, 7 * CELL_SIZE, NEAR];
/** The models are chosen again once the camera has gone this far, and this many seconds have passed. */
const EYE_STEP = 0.7 * CELL_SIZE;
const EYE_SECONDS = 0.15;
/** Should the models not load, one tree in so many is drawn as a simple shape. */
const SIMPLE_EVERY = 8;

interface Plot {
  group: THREE.Group;
  trees: CountryTree[];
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
  private chosenAt = -Infinity;
  private stale = true;

  constructor() {
    this.group.name = 'region-trees';
    this.near.name = 'near-trees';
    this.group.add(this.near);
  }

  /** The trees to draw for a site; fetches them the first time. */
  setSite(siteId: SiteId): void {
    const kinds = kindsFor(siteId);
    if (kinds === this.kinds) return;
    this.clear();
    this.releaseSpecies();
    this.kinds = kinds;
    // Node, in tests, has no models to fetch.
    if (typeof window === 'undefined') return;
    void Promise.allSettled(kinds.map(loadModel)).then(results => {
      if (this.kinds !== kinds) return;
      this.species = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
      this.failed = !this.species.some(model => !model.kind.pine);
      for (const result of results) if (result.status === 'rejected') console.warn('A woodland tree could not be loaded.', result.reason);
      for (const plot of this.plots.values()) this.draw(plot);
      this.stale = true;
    });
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
  prepareDraw(camera: THREE.Camera, renderer: THREE.WebGLRenderer, now = performance.now() / 1000): void {
    if (!this.species.length || this.failed || !this.group.visible) return;
    if (!this.target) {
      this.target = takePictures(renderer, this.species);
      this.uniforms.uPictures.value = this.target.texture;
    }
    camera.updateMatrixWorld();
    const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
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
        place.scale.setScalar(heightOf(tree));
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
      mesh.castShadow = level < 2;
      mesh.receiveShadow = true;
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
      places.set([tree.x, tree.y, tree.z, heightOf(tree)], i * 4);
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
