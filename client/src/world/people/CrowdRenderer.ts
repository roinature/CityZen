import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { HUMAN_HEIGHT } from '../HumanScale.js';
import { WALK_Y } from '../RoadSurface.js';
import { groundAt } from '../ground.js';
import { MAX_CROWD, type Walker } from './Crowd.js';

const ROAD_Y = 0.02;
const BASE = `${import.meta.env.BASE_URL}models/people/`;

/** Fallback colours for the blocky stand-ins. */
const PED_TOPS = [0xc0392b, 0x2e86c1, 0x27ae60, 0xf1c40f, 0x8e44ad, 0xe67e22, 0xecf0f1, 0x34495e];
const PED_BOTTOMS = [0x2c3e50, 0x1b2631, 0x5d4037, 0x34495e, 0x212f3d];
const PED_SKIN = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac];

/** What people wear and look like; each person draws from these by their `look`. */
const SKIN = [0xf6d3b8, 0xeac2a0, 0xd9a47c, 0xc68a5e, 0xa66c44, 0x8a5434, 0x6b3e26, 0x4c2a1a];
const HAIR = [0x1c1410, 0x2e1f16, 0x4a3020, 0x6b4428, 0x8c5a2e, 0xa9763f, 0xc9a165, 0x9c3d1f, 0x8a8580, 0xd8d2c8];
const TOPS = [
  0xf2f0ea, 0xe8e2d0, 0x1d1f24, 0x3a4250, 0x274c77, 0x4f7cac, 0x9bb7d4, 0x7a1f2b, 0xb23a3a, 0xd9653b,
  0xe0b13c, 0x6a8d3a, 0x2f5d50, 0x6b4f8a, 0xd98cae, 0x8d8a83, 0x5b4636, 0xc7b299,
];
const BOTTOMS = [0x2b3442, 0x37465e, 0x4b6584, 0x1f2023, 0x3b3b3b, 0x6b6257, 0xa8957a, 0x4a3b2c, 0x2f3d2b, 0x5d2a2a];
/** Shoe greys, in linear light. */
const SHOES = [0.004, 0.01, 0.025, 0.1, 0.7];

/** The baked crowd, as written by scripts/build-crowd-people.mjs. */
interface FigureData {
  name: string; body: string; vertices: number;
  index: number; indexType: 'u16' | 'u32'; indexCount: number;
  position: number; normal: number; uv: number; joints: number; weights: number; region: number;
}
interface ClipData { name: string; walk: boolean; duration: number; frames: number; row: number; stride?: number }
interface PeopleData {
  height: number; bones: number;
  bodies: Record<string, {
    bones: number; rows: number; texture: string; height: number;
    landmarks: { shoulder: number; wrist: number; neck: number; waist: number; hip: number; ankle: number };
  }>;
  clips: ClipData[];
  figures: FigureData[];
  textures: Record<string, string>;
}
interface People { data: PeopleData; bin: ArrayBuffer; textures: Record<string, THREE.Texture> }

/** One kind of person, drawn for everyone who looks like it in a single instanced draw. */
interface Figure {
  mesh: THREE.InstancedMesh;
  attributes: Record<'frame' | 'skin' | 'top' | 'bottom' | 'hair', THREE.InstancedBufferAttribute>;
}

let pending: Promise<People> | undefined;

function loadPeople(): Promise<People> {
  return pending ??= (async () => {
    const [data, bin] = await Promise.all([
      fetch(`${BASE}people.json`).then(r => { if (!r.ok) throw new Error(`people.json: ${r.status}`); return r.json() as Promise<PeopleData>; }),
      fetch(`${BASE}people.bin`).then(r => { if (!r.ok) throw new Error(`people.bin: ${r.status}`); return r.arrayBuffer(); }),
    ]);
    const loader = new THREE.TextureLoader();
    const textures: Record<string, THREE.Texture> = {};
    await Promise.all(Object.entries(data.textures).map(async ([key, file]) => {
      const texture = await loader.loadAsync(BASE + file);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.flipY = false;
      textures[key] = texture;
    }));
    return { data, bin, textures };
  })().catch(error => { pending = undefined; throw error; });
}

/** A few independent numbers in [0, 1) from one person's look. */
export function traits(look: number, out: number[]): number[] {
  let h = Math.floor(look * 4294967296) >>> 0;
  for (let i = 0; i < out.length; i++) {
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
    h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
    h = (h ^ (h >>> 15)) >>> 0;
    out[i] = h / 4294967296;
  }
  return out;
}

const pick = <T>(list: readonly T[], r: number): T => list[Math.min(list.length - 1, Math.floor(r * list.length))];

/** Vertex shader: skin on the GPU from the baked bone matrices, blending two frames. */
const SKINNING = /* glsl */`
uniform highp sampler2D crowdBones;
uniform float crowdScale;
attribute vec4 crowdNormal;
attribute vec4 crowdJoints;
attribute vec4 crowdWeights;
attribute vec4 crowdRegion;
attribute vec3 crowdFrame;
mat4 crowdBoneAt(int bone, int row) {
  int x = bone * 3;
  vec4 a = texelFetch(crowdBones, ivec2(x, row), 0);
  vec4 b = texelFetch(crowdBones, ivec2(x + 1, row), 0);
  vec4 c = texelFetch(crowdBones, ivec2(x + 2, row), 0);
  return mat4(a.x, b.x, c.x, 0.0, a.y, b.y, c.y, 0.0, a.z, b.z, c.z, 0.0, a.w, b.w, c.w, 1.0);
}
mat4 crowdBone(float joint) {
  int j = int(joint + 0.5);
  return crowdBoneAt(j, int(crowdFrame.x)) * (1.0 - crowdFrame.z) + crowdBoneAt(j, int(crowdFrame.y)) * crowdFrame.z;
}
#ifdef CROWD_COLOURS
attribute vec4 crowdSkin;   // rgb, sleeve length
attribute vec4 crowdTop;    // rgb, trouser length
attribute vec4 crowdBottom; // rgb, shoe grey
attribute vec4 crowdHair;
varying vec4 vCrowdSkin;
varying vec4 vCrowdTop;
varying vec4 vCrowdBottom;
varying vec3 vCrowdHair;
varying vec3 vCrowdRest;
varying float vCrowdKind;
#endif
`;

const SKIN_MATRIX = /* glsl */`
mat4 crowdSkinMatrix = crowdBone(crowdJoints.x) * crowdWeights.x + crowdBone(crowdJoints.y) * crowdWeights.y
  + crowdBone(crowdJoints.z) * crowdWeights.z + crowdBone(crowdJoints.w) * crowdWeights.w;
#ifdef CROWD_COLOURS
vCrowdSkin = crowdSkin;
vCrowdTop = crowdTop;
vCrowdBottom = crowdBottom;
vCrowdHair = crowdHair.rgb;
vCrowdRest = position;
vCrowdKind = crowdRegion.x;
#endif
`;

const COLOURING = /* glsl */`
uniform sampler2D crowdHair1;
uniform sampler2D crowdHair2;
uniform vec4 crowdLandmarks;  // shoulder x, wrist x, neck y, ankle y (rest pose, metres)
uniform vec2 crowdLandmarks2; // waist y, hip y
varying vec4 vCrowdSkin;
varying vec4 vCrowdTop;
varying vec4 vCrowdBottom;
varying vec3 vCrowdHair;
varying vec3 vCrowdRest;
varying float vCrowdKind;
`;

/**
 * Dresses each pixel by where it sits on the body at rest (arms out to the
 * sides), so hems, cuffs and collars are straight whatever the triangles, then
 * tints the texture's light and shade with the person's colours: one texture
 * serves everyone. Clothes take the colour flat; skin and hair keep the detail.
 */
const TINT = /* glsl */`
{
  vec3 p = vCrowdRest;
  float x = abs(p.x);
  float shoulder = crowdLandmarks.x, wrist = crowdLandmarks.y, neck = crowdLandmarks.z, ankle = crowdLandmarks.w;
  float waist = crowdLandmarks2.x, hip = crowdLandmarks2.y;
  vec3 tint = vCrowdSkin.rgb;
  float detail = 1.0;
  vec4 texel; vec4 mean;
  if (vCrowdKind > 6.5) { texel = texture2D(crowdHair2, vMapUv); mean = textureLod(crowdHair2, vec2(0.5), 12.0); tint = vCrowdHair; }
  else if (vCrowdKind > 5.5) { texel = texture2D(crowdHair1, vMapUv); mean = textureLod(crowdHair1, vec2(0.5), 12.0); tint = vCrowdHair; }
  else {
    texel = texture2D(map, vMapUv); mean = textureLod(map, vec2(0.5), 12.0);
    if (p.y < ankle + 0.05) { tint = vec3(vCrowdBottom.w); detail = 0.0; }
    else if (x > shoulder + 0.02 && p.y > waist + 0.2) {
      if ((x - shoulder) / (wrist - shoulder) < vCrowdSkin.w) { tint = vCrowdTop.rgb; detail = 0.0; }
    }
    // A crew neck: over the shoulders, open round the neck.
    else if ((p.y > neck + 0.01 && x < 0.13) || (p.y > neck - 0.035 && x < 0.085)) {}
    else if (p.y > waist) { tint = vCrowdTop.rgb; detail = 0.0; }
    else if (p.y > hip || (hip - p.y) / (hip - ankle) < vCrowdTop.w) { tint = vCrowdBottom.rgb; detail = 0.0; }
  }
  const vec3 luma = vec3(0.2126, 0.7152, 0.0722);
  float shade = clamp(dot(texel.rgb, luma) / max(dot(mean.rgb, luma), 1e-3), 0.25, 1.8);
  diffuseColor.rgb *= tint * mix(1.0, shade, detail);
}
`;

/** Makes a material pose its vertices from the bone texture, and colour them if `colours`. */
function skinOnGpu(material: THREE.Material, bones: THREE.Texture, scale: number, colours: boolean, extra: Record<string, THREE.IUniform> = {}): void {
  if (colours) material.defines = { ...material.defines, CROWD_COLOURS: '' };
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { crowdBones: { value: bones }, crowdScale: { value: scale }, ...extra });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${SKINNING}`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>\n${SKIN_MATRIX}`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(mat3(crowdSkinMatrix) * crowdNormal.xyz);')
      .replace('#include <begin_vertex>', 'vec3 transformed = (crowdSkinMatrix * vec4(position, 1.0)).xyz * crowdScale;');
    if (colours) {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${COLOURING}`)
        .replace('#include <map_fragment>', TINT);
    }
  };
  material.customProgramCacheKey = () => `crowd-gpu-skin-${colours}`;
}

/**
 * Draws the crowd: Quaternius' CC0 people, skinned on the GPU. Every walk and
 * idle frame's bone matrices sit in one texture per body; each person picks a
 * figure, a walk, an idle and their clothes from their `look`, walks in step
 * with the ground they cover, and costs no CPU skinning however many are out.
 * Simple blocky figures stand in until the people load, or if they cannot.
 */
export class CrowdRenderer {
  readonly group = new THREE.Group();
  private people?: People;
  private loading = false;
  private failed = false;
  private figures: Figure[] = [];
  private bodyTextures: THREE.DataTexture[] = [];
  private walks: ClipData[] = [];
  private idles: ClipData[] = [];
  private scale = 1;
  private clock = 0;
  private fallback: THREE.InstancedMesh[] = [];
  private transform = new THREE.Object3D();
  private color = new THREE.Color();
  private rolls = new Array<number>(11).fill(0);

  constructor() {
    this.group.name = 'crowd';
  }

  /** Draws the walkers; call every frame. */
  update(dt: number, walkers: readonly Walker[]): void {
    this.clock += dt;
    if (!this.people && !this.loading && !this.failed && walkers.length) this.load();
    if (this.people) {
      if (!this.figures.length) this.build();
      this.place(walkers);
    } else {
      this.placeFallback(walkers);
    }
  }

  private load(): void {
    this.loading = true;
    void loadPeople().then(people => {
      this.people = people;
      this.disposeFallback();
    }).catch(error => {
      this.failed = true;
      console.warn('Crowd figures unavailable; the crowd stays blocky.', error);
    }).finally(() => { this.loading = false; });
  }

  private build(): void {
    const { data, bin, textures } = this.people!;
    this.scale = HUMAN_HEIGHT / data.height;
    this.walks = data.clips.filter(c => c.walk);
    this.idles = data.clips.filter(c => !c.walk);
    const bones = new Map<string, THREE.DataTexture>();
    for (const [name, body] of Object.entries(data.bodies)) {
      const texture = new THREE.DataTexture(
        new Uint16Array(bin, body.bones, data.bones * 3 * 4 * body.rows), data.bones * 3, body.rows, THREE.RGBAFormat, THREE.HalfFloatType);
      texture.minFilter = texture.magFilter = THREE.NearestFilter;
      texture.generateMipmaps = false;
      texture.needsUpdate = true;
      bones.set(name, texture);
      this.bodyTextures.push(texture);
    }
    const hair = { crowdHair1: { value: textures.hair1 }, crowdHair2: { value: textures.hair2 } };

    for (const figure of data.figures) {
      const n = figure.vertices;
      const geometry = new THREE.BufferGeometry();
      geometry.setIndex(new THREE.BufferAttribute(figure.indexType === 'u16'
        ? new Uint16Array(bin, figure.index, figure.indexCount)
        : new Uint32Array(bin, figure.index, figure.indexCount), 1));
      geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bin, figure.position, n * 3), 3));
      geometry.setAttribute('crowdNormal', new THREE.BufferAttribute(new Int8Array(bin, figure.normal, n * 4), 4, true));
      geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(bin, figure.uv, n * 2), 2));
      geometry.setAttribute('crowdJoints', new THREE.BufferAttribute(new Uint8Array(bin, figure.joints, n * 4), 4));
      geometry.setAttribute('crowdWeights', new THREE.BufferAttribute(new Uint8Array(bin, figure.weights, n * 4), 4, true));
      geometry.setAttribute('crowdRegion', new THREE.BufferAttribute(new Uint8Array(bin, figure.region, n * 4), 4));
      const instanced = (size: number) => {
        const attribute = new THREE.InstancedBufferAttribute(new Float32Array(MAX_CROWD * size), size);
        attribute.setUsage(THREE.DynamicDrawUsage);
        return attribute;
      };
      const attributes = { frame: instanced(3), skin: instanced(4), top: instanced(4), bottom: instanced(4), hair: instanced(4) };
      geometry.setAttribute('crowdFrame', attributes.frame);
      geometry.setAttribute('crowdSkin', attributes.skin);
      geometry.setAttribute('crowdTop', attributes.top);
      geometry.setAttribute('crowdBottom', attributes.bottom);
      geometry.setAttribute('crowdHair', attributes.hair);
      geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, HUMAN_HEIGHT / 2, 0), HUMAN_HEIGHT * 1.2);

      const boneTexture = bones.get(figure.body)!;
      const l = data.bodies[figure.body].landmarks;
      const material = new THREE.MeshStandardMaterial({ map: textures[figure.body], roughness: 0.82, metalness: 0, side: THREE.DoubleSide });
      skinOnGpu(material, boneTexture, this.scale, true, {
        ...hair,
        crowdLandmarks: { value: new THREE.Vector4(l.shoulder, l.wrist, l.neck, l.ankle) },
        crowdLandmarks2: { value: new THREE.Vector2(l.waist, l.hip) },
      });
      const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
      skinOnGpu(depth, boneTexture, this.scale, false);
      const distance = new THREE.MeshDistanceMaterial();
      skinOnGpu(distance, boneTexture, this.scale, false);

      const mesh = new THREE.InstancedMesh(geometry, material, MAX_CROWD);
      mesh.customDepthMaterial = depth;
      mesh.customDistanceMaterial = distance;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.name = `crowd-${figure.name}`;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.group.add(mesh);
      this.figures.push({ mesh, attributes });
    }
  }

  private matrixFor(w: Walker): THREE.Matrix4 {
    const t = this.transform;
    t.position.set(w.x * CELL_SIZE, (w.onRoad ? ROAD_Y : WALK_Y) + 0.002 + groundAt(w.x, w.z), w.z * CELL_SIZE);
    t.rotation.set(0, Math.atan2(w.fx, w.fz), 0);
    t.scale.setScalar(w.scale);
    t.updateMatrix();
    return t.matrix;
  }

  private place(walkers: readonly Walker[]): void {
    const counts = new Array<number>(this.figures.length).fill(0);
    for (const w of walkers) {
      // Inside the doorway: hidden behind the building anyway.
      if (w.presence < 0.15) continue;
      const [rFigure, rWalk, rIdle, rSkin, rHair, rTop, rBottom, rShoes, rSleeve, rLegs, rTime] = traits(w.look, this.rolls);
      const f = Math.min(this.figures.length - 1, Math.floor(rFigure * this.figures.length));
      const figure = this.figures[f];
      const n = counts[f];
      if (n >= MAX_CROWD) continue;
      figure.mesh.setMatrixAt(n, this.matrixFor(w));

      let at: number;
      let clip: ClipData;
      if (w.idle) {
        clip = pick(this.idles, rIdle);
        at = (((this.clock / clip.duration) + rTime) % 1) * clip.frames;
      } else {
        // Mostly the everyday walk; a few walk tall.
        clip = rWalk < 0.7 ? this.walks[0] : pick(this.walks, rWalk);
        at = ((w.stride / ((clip.stride ?? 1.3) * this.scale)) % 1) * clip.frames;
      }
      const a = Math.floor(at);
      const frame = figure.attributes.frame.array as Float32Array;
      frame[n * 3] = clip.row + a;
      frame[n * 3 + 1] = clip.row + (a + 1) % clip.frames;
      frame[n * 3 + 2] = at - a;

      // Sleeves: vest, short or long; legs: shorts, cropped or full length.
      const sleeve = rSleeve < 0.12 ? 0.02 : rSleeve < 0.6 ? 0.34 : 1;
      const legs = rLegs < 0.2 ? 0.42 : rLegs < 0.3 ? 0.75 : 1;
      this.write(figure.attributes.skin, n, pick(SKIN, rSkin), sleeve);
      this.write(figure.attributes.top, n, pick(TOPS, rTop), legs);
      this.write(figure.attributes.bottom, n, pick(BOTTOMS, rBottom), pick(SHOES, rShoes));
      this.write(figure.attributes.hair, n, pick(HAIR, rHair), 0);
      counts[f]++;
    }
    this.figures.forEach((figure, i) => {
      figure.mesh.count = counts[i];
      figure.mesh.instanceMatrix.needsUpdate = true;
      if (!counts[i]) return;
      for (const attribute of Object.values(figure.attributes)) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, counts[i] * attribute.itemSize);
        attribute.needsUpdate = true;
      }
    });
  }

  private write(attribute: THREE.InstancedBufferAttribute, n: number, hex: number, w: number): void {
    const c = this.color.setHex(hex);
    const array = attribute.array as Float32Array;
    array[n * 4] = c.r;
    array[n * 4 + 1] = c.g;
    array[n * 4 + 2] = c.b;
    array[n * 4 + 3] = w;
  }

  private placeFallback(walkers: readonly Walker[]): void {
    if (!this.fallback.length) {
      const mat = () => new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.02 });
      const parts: Array<[THREE.BufferGeometry, number]> = [
        [new THREE.BoxGeometry(0.028, 0.056, 0.022).translate(0, 0.028, 0), 0],
        [new THREE.BoxGeometry(0.036, 0.054, 0.024).translate(0, 0.082, 0), 1],
        [new THREE.SphereGeometry(0.017, 8, 6).translate(0, 0.125, 0), 2],
      ];
      const color = new THREE.Color();
      for (const [geometry, part] of parts) {
        const mesh = new THREE.InstancedMesh(geometry, mat(), MAX_CROWD);
        mesh.name = 'crowd-fallback';
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        const palette = part === 0 ? PED_BOTTOMS : part === 1 ? PED_TOPS : PED_SKIN;
        for (let i = 0; i < MAX_CROWD; i++) mesh.setColorAt(i, color.setHex(palette[(i * (7 + part * 4)) % palette.length]));
        this.fallback.push(mesh);
        this.group.add(mesh);
      }
    }
    let n = 0;
    for (const w of walkers) {
      if (w.presence < 0.15 || n >= MAX_CROWD) continue;
      const matrix = this.matrixFor(w);
      for (const mesh of this.fallback) mesh.setMatrixAt(n, matrix);
      n++;
    }
    for (const mesh of this.fallback) {
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  private disposeFallback(): void {
    for (const mesh of this.fallback) {
      this.group.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    }
    this.fallback = [];
  }

  /** Hides everyone (the town went distant, or was cleared). */
  hide(): void {
    for (const figure of this.figures) figure.mesh.count = 0;
    for (const mesh of this.fallback) mesh.count = 0;
  }

  dispose(): void {
    this.disposeFallback();
    for (const { mesh } of this.figures) {
      this.group.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.customDepthMaterial?.dispose();
      mesh.customDistanceMaterial?.dispose();
      mesh.dispose();
    }
    for (const texture of this.bodyTextures) texture.dispose();
    this.figures = [];
    this.bodyTextures = [];
  }
}
