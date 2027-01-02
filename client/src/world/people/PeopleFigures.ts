import { packPartUrl, type PackPart } from '../ExtraModels.js';
import * as THREE from 'three';

/**
 * The crowd's people, skinned on the GPU from per-frame bone matrices. Two packs:
 * the CC0 Quaternius bodies (scripts/build-crowd-people.mjs), dressed per person
 * by the shader, and Microsoft Rocketbox adults and children
 * (scripts/build-crowd-rocketbox.*), who come in their own clothes.
 * Drawn by CrowdRenderer.
 */

/** Read when a file is loaded, not with the module: tests run this without Vite. */
const url = (pack: Pack, file: string): string => `${import.meta.env.BASE_URL}models/${pack}/${file}`;

/** Folders under models/ that hold people. */
export type Pack = 'people' | 'rocketbox-crowd';

/** What people wear and look like; each person draws from these by their `look`. */
export const SKIN = [0xf6d3b8, 0xeac2a0, 0xd9a47c, 0xc68a5e, 0xa66c44, 0x8a5434, 0x6b3e26, 0x4c2a1a];
const HAIR = [0x1c1410, 0x2e1f16, 0x4a3020, 0x6b4428, 0x8c5a2e, 0xa9763f, 0xc9a165, 0x9c3d1f, 0x8a8580, 0xd8d2c8];
const TOPS = [
  0xf2f0ea, 0xe8e2d0, 0x1d1f24, 0x3a4250, 0x274c77, 0x4f7cac, 0x9bb7d4, 0x7a1f2b, 0xb23a3a, 0xd9653b,
  0xe0b13c, 0x6a8d3a, 0x2f5d50, 0x6b4f8a, 0xd98cae, 0x8d8a83, 0x5b4636, 0xc7b299,
];
const BOTTOMS = [0x2b3442, 0x37465e, 0x4b6584, 0x1f2023, 0x3b3b3b, 0x6b6257, 0xa8957a, 0x4a3b2c, 0x2f3d2b, 0x5d2a2a];
/** Shoe greys, in linear light. */
const SHOES = [0.004, 0.01, 0.025, 0.1, 0.7];

/** What someone in the street does about the player: waves back, loses their temper, or runs. */
export type ActKind = 'greet' | 'angry' | 'flee';

interface FigureData {
  name: string; body: string; vertices: number;
  /** Its own texture, in packs that come dressed. */
  texture?: string;
  child?: boolean;
  index: number; indexType: 'u16' | 'u32'; indexCount: number;
  position: number; normal: number; uv: number; joints: number; weights: number;
}
export interface ClipData {
  name: string; walk: boolean; duration: number; frames: number; row: number;
  /** Metres covered by one loop, for walks. */
  stride?: number;
  /** Played once and held at its end, never looped or picked as an idle. */
  oneShot?: boolean;
  /** Played only when they react to the player, never as an everyday walk or idle. */
  act?: ActKind;
}
interface PeopleData {
  height: number; bones: number;
  /** The figures wear what their textures show, and are not coloured per person. */
  dressed?: boolean;
  bodies: Record<string, {
    bones: number; rows: number;
    /** This body's own clips, where the pack's are not shared. */
    clips?: ClipData[];
    landmarks?: { shoulder: number; wrist: number; neck: number; waist: number; hip: number; ankle: number };
    /** Still rows for riding in a car, hips at the origin (see SeatedCrowd). */
    seated?: Record<'driver' | 'passenger', number>;
  }>;
  /** Clips every body has, unless it brings its own. */
  clips: ClipData[];
  figures: FigureData[];
  textures: Record<string, string>;
}
export interface People {
  data: PeopleData;
  bin: ArrayBuffer;
  textures: Record<string, THREE.Texture>;
  /** Each body's bone matrices for every clip frame. */
  bones: Record<string, THREE.DataTexture>;
  /** Each figure's triangles for drawing it from a distance, where the pack has them. */
  low?: Uint16Array<ArrayBuffer>[];
  /** Units per metre at the crowd's scale: the reference body stands HUMAN_HEIGHT tall. */
  scale: number;
}

type LookSlot = 'skin' | 'top' | 'bottom' | 'hair';
/** One kind of person, drawn for everyone who looks like it in a single instanced draw. */
export interface Figure {
  mesh: THREE.InstancedMesh;
  /** Per instance: the pose and the look. */
  attributes: { frame: THREE.InstancedBufferAttribute } & Partial<Record<LookSlot, THREE.InstancedBufferAttribute>>;
  child: boolean;
  /** World units per metre of its clips' strides. */
  scale: number;
  walks: ClipData[];
  idles: ClipData[];
  /** Idles that go with a placard: no phone. */
  protestIdles: ClipData[];
  /** Gentle head-nod clip (e.g. `Yes`), used for bowing/shuckling prayer. */
  nod?: ClipData;
  /** Knocked down; children have none. */
  fall?: ClipData;
  /** Reactions to the player; a pack may lack some. */
  acts: Partial<Record<ActKind, ClipData>>;
}

/** How one person is dressed: colours as hex, lengths along the arm and leg (0 to 1). */
export interface Outfit {
  skin: number; hair: number; top: number; bottom: number;
  /** Linear grey of the shoes. */
  shoes: number;
  sleeve: number; legs: number;
}

const pending = new Map<Pack, Promise<People>>();

/** One body's bone matrices, a row to a frame and three texels to a bone. */
function boneTexture(matrices: Uint16Array<ArrayBuffer>, bones: number, rows: number): THREE.DataTexture {
  const texture = new THREE.DataTexture(matrices, bones * 3, rows, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.minFilter = texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

/** Loads a pack of baked people once; every caller shares the result. */
export function loadPeople(height: number, pack: Pack = 'people'): Promise<People> {
  const loading = pending.get(pack);
  if (loading) return loading;
  const people = (async () => {
    const [data, bin] = await Promise.all([
      fetch(url(pack, 'people.json')).then(r => { if (!r.ok) throw new Error(`people.json: ${r.status}`); return r.json() as Promise<PeopleData>; }),
      fetch(url(pack, 'people.bin')).then(r => { if (!r.ok) throw new Error(`people.bin: ${r.status}`); return r.arrayBuffer(); }),
    ]);
    const loader = new THREE.TextureLoader();
    const textures: Record<string, THREE.Texture> = {};
    await Promise.all(Object.entries(data.textures).map(async ([key, file]) => {
      const texture = await loader.loadAsync(url(pack, file));
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.flipY = false;
      textures[key] = texture;
    }));
    const bones: Record<string, THREE.DataTexture> = {};
    for (const [name, body] of Object.entries(data.bodies)) {
      bones[name] = boneTexture(new Uint16Array(bin, body.bones, data.bones * 3 * 4 * body.rows), data.bones, body.rows);
    }
    return { data, bin, textures, bones, scale: height / data.height };
  })().catch(error => { pending.delete(pack); throw error; });
  pending.set(pack, people);
  return people;
}

interface ClipPackData { rows: number; bodies: Record<string, number>; clips: ClipData[]; low: Array<{ index: number; indexCount: number }> }
const clipPacks = new Map<string, Promise<People>>();

function partUrl(id: PackPart): string {
  const found = packPartUrl(id);
  if (!found) throw new Error(`${id} is not in any mounted pack`);
  return found;
}

/** The Quaternius people with a pack's clips in place of their everyday ones, and light versions for a distance. */
function loadClipPack(pack: 'festival' | 'river', height: number): Promise<People> {
  const loading = clipPacks.get(pack);
  if (loading) return loading;
  const loaded = (async () => {
    const [people, data, bin] = await Promise.all([
      loadPeople(height),
      fetch(partUrl(`${pack}.json`)).then(r => { if (!r.ok) throw new Error(`${pack}.json: ${r.status}`); return r.json() as Promise<ClipPackData>; }),
      fetch(partUrl(`${pack}.bin`)).then(r => { if (!r.ok) throw new Error(`${pack}.bin: ${r.status}`); return r.arrayBuffer(); }),
    ]);
    const bones = Object.fromEntries(Object.entries(data.bodies).map(([name, at]) =>
      [name, boneTexture(new Uint16Array(bin, at, people.data.bones * 12 * data.rows), people.data.bones, data.rows)]));
    const low = data.low.map(({ index, indexCount }) => new Uint16Array(bin, index, indexCount));
    return { ...people, bones, low, data: { ...people.data, clips: data.clips } };
  })().catch(error => { clipPacks.delete(pack); throw error; });
  clipPacks.set(pack, loaded);
  return loaded;
}

export const loadFestivalPeople = (height: number): Promise<People> => loadClipPack('festival', height);
export const loadRiverPeople = (height: number): Promise<People> => loadClipPack('river', height);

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

export const pick = <T>(list: readonly T[], r: number): T => list[Math.min(list.length - 1, Math.floor(r * list.length))];

/** An outfit from six of a person's traits: skin, hair, top, bottom, shoes, sleeves, legs. */
export function outfitOf(
  r: readonly number[],
  palettes?: { tops?: readonly number[]; bottoms?: readonly number[] },
): Outfit {
  const [skin, hair, top, bottom, shoes, sleeve, legs] = r;
  const topList = palettes?.tops?.length ? palettes.tops : TOPS;
  const bottomList = palettes?.bottoms?.length ? palettes.bottoms : BOTTOMS;
  return {
    skin: pick(SKIN, skin), hair: pick(HAIR, hair), top: pick(topList, top), bottom: pick(bottomList, bottom), shoes: pick(SHOES, shoes),
    // Sleeves: vest, short or long; legs: shorts, cropped or full length.
    sleeve: sleeve < 0.12 ? 0.02 : sleeve < 0.6 ? 0.34 : 1,
    legs: legs < 0.2 ? 0.42 : legs < 0.3 ? 0.75 : 1,
  };
}

/**
 * Vertex shader: skin on the GPU from the baked bone matrices, between two
 * frames of a clip.
 * Attributes are tight (WebGL guarantees 16): the region rides in the normal's w.
 */
const SKINNING = /* glsl */`
uniform highp sampler2D crowdBones;
uniform float crowdScale;
attribute vec4 crowdNormal;
attribute vec4 crowdJoints;
attribute vec4 crowdWeights;
attribute vec3 crowdFrame;
mat4 crowdBoneAt(int bone, int row) {
  int x = bone * 3;
  vec4 a = texelFetch(crowdBones, ivec2(x, row), 0);
  vec4 b = texelFetch(crowdBones, ivec2(x + 1, row), 0);
  vec4 c = texelFetch(crowdBones, ivec2(x + 2, row), 0);
  return mat4(a.x, b.x, c.x, 0.0, a.y, b.y, c.y, 0.0, a.z, b.z, c.z, 0.0, a.w, b.w, c.w, 1.0);
}
mat4 crowdPose(int bone, vec3 frame) {
  return crowdBoneAt(bone, int(frame.x)) * (1.0 - frame.z) + crowdBoneAt(bone, int(frame.y)) * frame.z;
}
mat4 crowdBone(float joint) {
  return crowdPose(int(joint + 0.5), crowdFrame);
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
vCrowdKind = floor(crowdNormal.w * 127.0 + 0.5);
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
  material.defines = { ...material.defines, ...(colours && { CROWD_COLOURS: '' }) };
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
 * An instanced mesh of figure `index` for up to `capacity` people; `low` draws it light, for a distance.
 * Geometry and materials are the caller's to dispose; textures stay with the shared People.
 */
export function createFigure(people: People, index: number, capacity: number, fallClip?: string, low = false): Figure {
  const { data, bin, textures } = people;
  const figure = data.figures[index];
  const n = figure.vertices;
  const geometry = new THREE.BufferGeometry();
  const light = low ? people.low?.[index] : undefined;
  geometry.setIndex(new THREE.BufferAttribute(light ?? (figure.indexType === 'u16'
    ? new Uint16Array(bin, figure.index, figure.indexCount)
    : new Uint32Array(bin, figure.index, figure.indexCount)), 1));
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bin, figure.position, n * 3), 3));
  const normal = new THREE.BufferAttribute(new Int8Array(bin, figure.normal, n * 4), 4, true);
  geometry.setAttribute('crowdNormal', normal);
  // The shader reads only crowdNormal, but three shades a geometry without a `normal` flat.
  geometry.setAttribute('normal', normal);
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(bin, figure.uv, n * 2), 2));
  geometry.setAttribute('crowdJoints', new THREE.BufferAttribute(new Uint8Array(bin, figure.joints, n * 4), 4));
  geometry.setAttribute('crowdWeights', new THREE.BufferAttribute(new Uint8Array(bin, figure.weights, n * 4), 4, true));
  const instanced = (size: number) => {
    const attribute = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size);
    attribute.setUsage(THREE.DynamicDrawUsage);
    return attribute;
  };
  const attributes: Figure['attributes'] = {
    frame: instanced(3),
    ...(!data.dressed && { skin: instanced(4), top: instanced(4), bottom: instanced(4), hair: instanced(4) }),
  };
  const names: Record<string, string> = {
    frame: 'crowdFrame', skin: 'crowdSkin', top: 'crowdTop', bottom: 'crowdBottom', hair: 'crowdHair',
  };
  for (const [slot, attribute] of Object.entries(attributes)) geometry.setAttribute(names[slot], attribute);
  const height = data.height * people.scale;
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, height / 2, 0), height * 1.2);

  const bones = people.bones[figure.body];
  const l = data.bodies[figure.body].landmarks;
  const material = new THREE.MeshStandardMaterial({
    map: textures[figure.texture ?? figure.body], roughness: 0.82, metalness: 0, side: THREE.DoubleSide,
    // Dressed figures' hair is cut out of cards.
    alphaTest: data.dressed ? 0.4 : 0,
  });
  skinOnGpu(material, bones, people.scale, !data.dressed, l && {
    crowdHair1: { value: textures.hair1 },
    crowdHair2: { value: textures.hair2 },
    crowdLandmarks: { value: new THREE.Vector4(l.shoulder, l.wrist, l.neck, l.ankle) },
    crowdLandmarks2: { value: new THREE.Vector2(l.waist, l.hip) },
  });
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  skinOnGpu(depth, bones, people.scale, false);
  const distance = new THREE.MeshDistanceMaterial();
  skinOnGpu(distance, bones, people.scale, false);

  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.customDepthMaterial = depth;
  mesh.customDistanceMaterial = distance;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.name = `person-${figure.name}`;
  mesh.frustumCulled = false;
  const clips = data.bodies[figure.body].clips ?? data.clips;
  const idles = clips.filter(c => !c.walk && !c.oneShot && !c.act);
  const protestIdles = idles.filter(c => !/phone/i.test(c.name));
  return {
    mesh, attributes, child: Boolean(figure.child), scale: people.scale,
    walks: clips.filter(c => c.walk && !c.act), idles, protestIdles: protestIdles.length ? protestIdles : idles,
    nod: clips.find(c => c.name === 'Yes'),
    fall: clips.find(c => c.name === fallClip),
    acts: Object.fromEntries(clips.filter(c => c.act).map(c => [c.act, c])),
  };
}

/** Releases what createFigure made (not the shared textures). */
export function disposeFigure({ mesh }: Figure): void {
  mesh.removeFromParent();
  mesh.geometry.dispose();
  (mesh.material as THREE.Material).dispose();
  mesh.customDepthMaterial?.dispose();
  mesh.customDistanceMaterial?.dispose();
  mesh.dispose();
}

const color = new THREE.Color();

/** Dresses instance `n` of a figure; one that comes in its own clothes keeps them. */
export function dress(figure: Figure, n: number, outfit: Outfit): void {
  const put = (slot: LookSlot, hex: number, w: number) => {
    const array = figure.attributes[slot]?.array as Float32Array | undefined;
    if (!array) return;
    color.setHex(hex);
    array[n * 4] = color.r;
    array[n * 4 + 1] = color.g;
    array[n * 4 + 2] = color.b;
    array[n * 4 + 3] = w;
  };
  put('skin', outfit.skin, outfit.sleeve);
  put('top', outfit.top, outfit.legs);
  put('bottom', outfit.bottom, outfit.shoes);
  put('hair', outfit.hair, 0);
}

/** Poses instance `n` at `phase` (0 to 1, wrapping) through `clip`, into a frame attribute. */
export function setFrame(attribute: THREE.InstancedBufferAttribute, n: number, clip: ClipData, phase: number): void {
  const at = (((phase % 1) + 1) % 1) * clip.frames;
  const a = Math.min(clip.frames - 1, Math.floor(at));
  const array = attribute.array as Float32Array;
  const o = n * attribute.itemSize;
  array[o] = clip.row + a;
  array[o + 1] = clip.row + (a + 1) % clip.frames;
  array[o + 2] = at - a;
}

/** Uploads the first `count` instances' attributes. */
export function upload(figure: Figure, count: number): void {
  figure.mesh.count = count;
  figure.mesh.instanceMatrix.needsUpdate = true;
  if (!count) return;
  for (const attribute of Object.values(figure.attributes)) {
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, count * attribute.itemSize);
    attribute.needsUpdate = true;
  }
}
