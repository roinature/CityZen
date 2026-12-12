import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { CELL_SIZE } from '@cityzen/shared';
import { HUMAN_HEIGHT } from '../HumanScale.js';
import { WALK_Y } from '../RoadSurface.js';
import { groundAt } from '../ground.js';
import { MAX_CROWD, WALK_SPEED, type Walker } from './Crowd.js';

/** The three Renderpeople citizens: Nathan walks, Sophia idles; everyone borrows those two motions. */
export const FIGURES = ['nathan', 'sophia', 'manuel'] as const;
/** Samples of the walk cycle baked per second of clip; the GPU blends between neighbours. */
const BAKE_FPS = 30;
const ROAD_Y = 0.02;

const PED_TOPS = [0xc0392b, 0x2e86c1, 0x27ae60, 0xf1c40f, 0x8e44ad, 0xe67e22, 0xecf0f1, 0x34495e];
const PED_BOTTOMS = [0x2c3e50, 0x1b2631, 0x5d4037, 0x34495e, 0x212f3d];
const PED_SKIN = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac];

interface Template { scene: THREE.Group; prefix: string; walk: THREE.AnimationClip; idle: THREE.AnimationClip }
/** One skinned frame of a person: a position and a normal array for each of its meshes. */
type Frame = Array<{ position: Float32Array; normal: Float32Array }>;

/**
 * One person, animated on the GPU. Every frame of the walk (and one standing
 * frame after them) is baked into two textures, a row per frame and a column
 * per vertex; each instance names the two rows it sits between and how far.
 */
interface Body {
  meshes: THREE.InstancedMesh[];
  /** Per instance: first row, second row, blend. */
  frame: THREE.InstancedBufferAttribute;
  /** Rows of the walk; the standing row comes after them. */
  walkFrames: number;
  /** Cells walked, at full scale, over one loop of the walk. */
  cycle: number;
  textures: THREE.DataTexture[];
}

let pending: Promise<Template[]> | undefined;

/** The joint names' common prefix, e.g. "rp_nathan_animated_003_walking_". */
function rigPrefix(scene: THREE.Object3D): string {
  let prefix = '';
  scene.traverse(o => { if (!prefix && o.name.endsWith('_root')) prefix = o.name.slice(0, -'root'.length); });
  return prefix;
}

/** A clip moved onto another rig of the same skeleton: rotations, plus the hips' bob, without root travel. */
function retarget(clip: THREE.AnimationClip, from: string, to: string): THREE.AnimationClip {
  const tracks = clip.tracks
    .filter(t => t.name.endsWith('.quaternion') || t.name === `${from}hip.position`)
    .map(t => {
      const copy = t.clone();
      copy.name = t.name.replace(from, to);
      return copy;
    });
  return new THREE.AnimationClip(`${clip.name}-${to}`, clip.duration, tracks);
}

function loadTemplates(): Promise<Template[]> {
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const loaded = await Promise.all(FIGURES.map(async name => {
      const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/renderpeople/${name}.glb`);
      if (!gltf.animations.length) throw new Error(`${name} has no animation`);
      return { scene: gltf.scene, prefix: rigPrefix(gltf.scene), clip: gltf.animations[0] };
    }));
    const [nathan, sophia] = loaded;
    return loaded.map(t => ({
      scene: t.scene,
      prefix: t.prefix,
      walk: retarget(nathan.clip, nathan.prefix, t.prefix),
      idle: retarget(sophia.clip, sophia.prefix, t.prefix),
    }));
  }).catch(error => { pending = undefined; throw error; });
}

/**
 * Skins the meshes of a posed rig into fresh arrays, feet on the ground and
 * centred, at `scale`. `scratch` holds unskinned copies to compute normals on.
 */
function skinFrame(sources: readonly THREE.SkinnedMesh[], scratch: readonly THREE.BufferGeometry[], scale: number): Frame {
  const point = new THREE.Vector3();
  const bounds = new THREE.Box3();
  const skinned = sources.map(source => {
    const original = source.geometry.getAttribute('position');
    const out = new Float32Array(original.count * 3);
    for (let i = 0; i < original.count; i++) {
      point.fromBufferAttribute(original, i);
      source.applyBoneTransform(i, point).applyMatrix4(source.matrixWorld);
      out[i * 3] = point.x;
      out[i * 3 + 1] = point.y;
      out[i * 3 + 2] = point.z;
      bounds.expandByPoint(point);
    }
    return out;
  });
  const cx = (bounds.min.x + bounds.max.x) / 2;
  const cz = (bounds.min.z + bounds.max.z) / 2;
  return skinned.map((position, m) => {
    for (let i = 0; i < position.length; i += 3) {
      position[i] = (position[i] - cx) * scale;
      position[i + 1] = (position[i + 1] - bounds.min.y) * scale;
      position[i + 2] = (position[i + 2] - cz) * scale;
    }
    const geometry = scratch[m];
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.computeVertexNormals();
    const normal = Float32Array.from(geometry.getAttribute('normal').array as Float32Array);
    return { position, normal };
  });
}

/** The frame whose figure takes the least room across the ground: standing with feet together. */
function narrowest(frames: readonly Frame[]): Frame {
  let best = frames[0];
  let bestArea = Infinity;
  for (const frame of frames) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const { position } of frame) {
      for (let i = 0; i < position.length; i += 3) {
        // Only the lower legs and feet, near the ground.
        if (position[i + 1] > HUMAN_HEIGHT * 0.3) continue;
        minX = Math.min(minX, position[i]); maxX = Math.max(maxX, position[i]);
        minZ = Math.min(minZ, position[i + 2]); maxZ = Math.max(maxZ, position[i + 2]);
      }
    }
    const area = (maxX - minX) * (maxZ - minZ);
    if (area < bestArea) { bestArea = area; best = frame; }
  }
  return best;
}


/** Packs one attribute of every frame into a half-float texture: a row per frame, a column per vertex. */
function frameTexture(frames: readonly Frame[], key: 'position' | 'normal', width: number): THREE.DataTexture {
  const data = new Uint16Array(width * frames.length * 4);
  frames.forEach((frame, row) => {
    let column = 0;
    for (const mesh of frame) {
      const values = mesh[key];
      for (let i = 0; i < values.length; i += 3, column++) {
        const o = (row * width + column) * 4;
        data[o] = THREE.DataUtils.toHalfFloat(values[i]);
        data[o + 1] = THREE.DataUtils.toHalfFloat(values[i + 1]);
        data[o + 2] = THREE.DataUtils.toHalfFloat(values[i + 2]);
      }
    }
  });
  const texture = new THREE.DataTexture(data, width, frames.length, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.minFilter = texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

/** Makes a material read its vertices from the baked frames instead of the geometry. */
function playFrames(material: THREE.Material, position: THREE.Texture, normal: THREE.Texture, offset: number): void {
  material.onBeforeCompile = shader => {
    shader.uniforms.crowdPosition = { value: position };
    shader.uniforms.crowdNormal = { value: normal };
    shader.uniforms.crowdOffset = { value: offset };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
uniform highp sampler2D crowdPosition;
uniform highp sampler2D crowdNormal;
uniform int crowdOffset;
attribute vec3 crowdFrame;
vec3 crowdFetch(highp sampler2D frames) {
  int column = gl_VertexID + crowdOffset;
  vec3 a = texelFetch(frames, ivec2(column, int(crowdFrame.x)), 0).xyz;
  vec3 b = texelFetch(frames, ivec2(column, int(crowdFrame.y)), 0).xyz;
  return mix(a, b, crowdFrame.z);
}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
objectNormal = normalize(crowdFetch(crowdNormal));`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
transformed = crowdFetch(crowdPosition);`);
  };
  material.customProgramCacheKey = () => 'crowd-frames';
}

/**
 * Draws the crowd. Each person's walk cycle is baked once into textures, and
 * the GPU poses every walker on its own: one instanced draw per mesh of each
 * person, whatever the size of the crowd, with each walker's feet kept in
 * step with the distance it covers. Simple blocky figures stand in until the
 * models load, or if they cannot.
 */
export class CrowdRenderer {
  readonly group = new THREE.Group();
  private templates?: Template[];
  private loading = false;
  private failed = false;
  private bodies: Body[] = [];
  private fallback: THREE.InstancedMesh[] = [];
  private transform = new THREE.Object3D();

  constructor() {
    this.group.name = 'crowd';
  }

  /** Draws the walkers; call every frame. */
  update(_dt: number, walkers: readonly Walker[]): void {
    if (!this.templates && !this.loading && !this.failed && walkers.length) this.load();
    if (this.templates) {
      if (!this.bodies.length) this.build();
      this.place(walkers);
    } else {
      this.placeFallback(walkers);
    }
  }

  private load(): void {
    this.loading = true;
    void loadTemplates().then(templates => {
      this.templates = templates;
      this.disposeFallback();
    }).catch(error => {
      this.failed = true;
      console.warn('Renderpeople unavailable; the crowd stays blocky.', error);
    }).finally(() => { this.loading = false; });
  }

  /** Bakes each person's walk cycle and a standing frame into textures, once. */
  private build(): void {
    for (const template of this.templates!) {
      const root = clone(template.scene);
      const sources: THREE.SkinnedMesh[] = [];
      root.traverse(child => { if (child instanceof THREE.SkinnedMesh) sources.push(child); });
      const mixer = new THREE.AnimationMixer(root);
      const scratch = sources.map(source => {
        const geometry = source.geometry.clone();
        geometry.deleteAttribute('skinIndex');
        geometry.deleteAttribute('skinWeight');
        return geometry;
      });
      let scale = 0;
      const bake = (clip: THREE.AnimationClip, count: number): Frame[] => {
        const action = mixer.clipAction(clip);
        action.play();
        const frames: Frame[] = [];
        for (let f = 0; f < count; f++) {
          mixer.setTime(clip.duration * f / count);
          root.updateMatrixWorld(true);
          if (!scale) scale = HUMAN_HEIGHT / new THREE.Box3().setFromObject(root, true).getSize(new THREE.Vector3()).y;
          frames.push(skinFrame(sources, scratch, scale));
        }
        action.stop();
        return frames;
      };
      const walkFrames = bake(template.walk, Math.max(16, Math.round(template.walk.duration * BAKE_FPS)));
      // Standing still: the moment of the idle clip with the feet closest together.
      const standing = narrowest(bake(template.idle, 16));
      mixer.uncacheRoot(root);
      for (const source of sources) source.skeleton.dispose();

      const frames = [...walkFrames, standing];
      const width = scratch.reduce((n, geometry) => n + geometry.getAttribute('position').count, 0);
      const position = frameTexture(frames, 'position', width);
      const normal = frameTexture(frames, 'normal', width);
      const frame = new THREE.InstancedBufferAttribute(new Float32Array(MAX_CROWD * 3), 3);
      frame.setUsage(THREE.DynamicDrawUsage);

      let offset = 0;
      const meshes = sources.map((source, i) => {
        const geometry = scratch[i];
        geometry.setAttribute('position', new THREE.BufferAttribute(standing[i].position, 3));
        geometry.setAttribute('normal', new THREE.BufferAttribute(standing[i].normal, 3));
        geometry.setAttribute('crowdFrame', frame);
        geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, HUMAN_HEIGHT / 2, 0), HUMAN_HEIGHT * 1.2);
        const material = (source.material as THREE.Material).clone();
        playFrames(material, position, normal, offset);
        const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
        playFrames(depth, position, normal, offset);
        const distance = new THREE.MeshDistanceMaterial();
        playFrames(distance, position, normal, offset);
        offset += geometry.getAttribute('position').count;
        const mesh = new THREE.InstancedMesh(geometry, material, MAX_CROWD);
        mesh.customDepthMaterial = depth;
        mesh.customDistanceMaterial = distance;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.name = `crowd-${template.prefix}${i}`;
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        mesh.count = 0;
        this.group.add(mesh);
        return mesh;
      });
      this.bodies.push({
        meshes, frame,
        walkFrames: walkFrames.length,
        // The walk clip is the pace WALK_SPEED was measured from.
        cycle: WALK_SPEED * template.walk.duration,
        textures: [position, normal],
      });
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
    const counts = new Array<number>(this.bodies.length).fill(0);
    for (const w of walkers) {
      // Inside the doorway: hidden behind the building anyway.
      if (w.presence < 0.15) continue;
      const body = this.bodies[w.variant];
      const n = counts[w.variant];
      if (!body || n >= MAX_CROWD) continue;
      const matrix = this.matrixFor(w);
      for (const mesh of body.meshes) mesh.setMatrixAt(n, matrix);
      const frames = body.frame.array as Float32Array;
      if (w.idle) {
        frames[n * 3] = frames[n * 3 + 1] = body.walkFrames;
        frames[n * 3 + 2] = 0;
      } else {
        const at = ((w.stride / body.cycle) % 1) * body.walkFrames;
        const a = Math.floor(at);
        frames[n * 3] = a;
        frames[n * 3 + 1] = (a + 1) % body.walkFrames;
        frames[n * 3 + 2] = at - a;
      }
      counts[w.variant]++;
    }
    this.bodies.forEach((body, i) => {
      for (const mesh of body.meshes) {
        mesh.count = counts[i];
        mesh.instanceMatrix.needsUpdate = true;
      }
      if (counts[i]) {
        body.frame.clearUpdateRanges();
        body.frame.addUpdateRange(0, counts[i] * 3);
        body.frame.needsUpdate = true;
      }
    });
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
    for (const body of this.bodies) for (const mesh of body.meshes) mesh.count = 0;
    for (const mesh of this.fallback) mesh.count = 0;
  }

  dispose(): void {
    this.disposeFallback();
    for (const body of this.bodies) {
      for (const mesh of body.meshes) {
        this.group.remove(mesh);
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
        mesh.customDepthMaterial?.dispose();
        mesh.customDistanceMaterial?.dispose();
        mesh.dispose();
      }
      for (const texture of body.textures) texture.dispose();
    }
    this.bodies = [];
  }
}
