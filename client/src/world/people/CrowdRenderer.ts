import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { CELL_SIZE } from '@cityzen/shared';
import { HUMAN_HEIGHT } from '../HumanScale.js';
import { WALK_Y } from '../RoadSurface.js';
import { groundAt } from '../ground.js';
import { MAX_CROWD, type Walker } from './Crowd.js';

/** The three Renderpeople citizens: Nathan walks, Sophia idles; everyone borrows those two motions. */
const NAMES = ['nathan', 'sophia', 'manuel'] as const;
const WALK_PHASES = 4;
/** Walk phases plus one standing pose. */
const POSES = WALK_PHASES + 1;
const ROAD_Y = 0.02;
/** Shared poses are re-skinned this often. */
const POSE_FPS = 15;

const PED_TOPS = [0xc0392b, 0x2e86c1, 0x27ae60, 0xf1c40f, 0x8e44ad, 0xe67e22, 0xecf0f1, 0x34495e];
const PED_BOTTOMS = [0x2c3e50, 0x1b2631, 0x5d4037, 0x34495e, 0x212f3d];
const PED_SKIN = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac];

interface Template { scene: THREE.Group; prefix: string; walk: THREE.AnimationClip; idle: THREE.AnimationClip }
/** One skinned frame of a person: a position and a normal array for each of its meshes. */
type Frame = Array<{ position: Float32Array; normal: Float32Array }>;
interface Pose { meshes: THREE.InstancedMesh[]; frames: Frame[]; offset: number; shown: number }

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
    const loaded = await Promise.all(NAMES.map(async name => {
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

/**
 * Draws the crowd. Each person's walk cycle is baked once into frames; a
 * handful of shared poses (three people, four phases of the walk and one
 * standing pose) copy the current frame and are instanced at every walker,
 * so the cost does not grow with the crowd. Simple blocky
 * figures stand in until the models load, or if they cannot.
 */
export class CrowdRenderer {
  readonly group = new THREE.Group();
  private templates?: Template[];
  private loading = false;
  private failed = false;
  private poses: Pose[] = [];
  private clock = 0;
  private fallback: THREE.InstancedMesh[] = [];
  private transform = new THREE.Object3D();

  constructor() {
    this.group.name = 'crowd';
  }

  /** Draws the walkers; call every frame. */
  update(dt: number, walkers: readonly Walker[]): void {
    if (!this.templates && !this.loading && !this.failed && walkers.length) this.load();
    if (this.templates) {
      if (!this.poses.length) this.build();
      this.place(walkers);
      this.animate(dt);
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

  /** Bakes each person's walk cycle once (and one standing frame); poses then only copy frames. */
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
      const bake = (clip: THREE.AnimationClip, count: number): Frame[] => {
        const action = mixer.clipAction(clip);
        action.play();
        const frames: Frame[] = [];
        let scale = 0;
        for (let f = 0; f < count; f++) {
          mixer.setTime(clip.duration * f / count);
          root.updateMatrixWorld(true);
          if (!scale) scale = HUMAN_HEIGHT / new THREE.Box3().setFromObject(root, true).getSize(new THREE.Vector3()).y;
          frames.push(skinFrame(sources, scratch, scale));
        }
        action.stop();
        return frames;
      };
      const walkFrames = bake(template.walk, Math.max(8, Math.round(template.walk.duration * POSE_FPS)));
      // Standing still: the moment of the idle clip with the feet closest together.
      const idleFrames = [narrowest(bake(template.idle, 16))];
      mixer.uncacheRoot(root);
      for (const source of sources) source.skeleton.dispose();

      for (let p = 0; p < POSES; p++) {
        const idle = p === WALK_PHASES;
        const frames = idle ? idleFrames : walkFrames;
        const meshes = sources.map((source, i) => {
          const geometry = scratch[i].clone();
          (geometry.getAttribute('position') as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
          (geometry.getAttribute('normal') as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
          geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, HUMAN_HEIGHT / 2, 0), HUMAN_HEIGHT * 1.2);
          const mesh = new THREE.InstancedMesh(geometry, source.material, MAX_CROWD);
          mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          mesh.name = `crowd-${template.prefix}${idle ? 'idle' : p}`;
          mesh.castShadow = mesh.receiveShadow = true;
          mesh.frustumCulled = false;
          mesh.count = 0;
          this.group.add(mesh);
          return mesh;
        });
        const pose: Pose = { meshes, frames, offset: idle ? 0 : Math.round(frames.length * p / WALK_PHASES), shown: -1 };
        this.show(pose, 0);
        this.poses.push(pose);
      }
      for (const geometry of scratch) geometry.dispose();
    }
  }

  private show(pose: Pose, frame: number): void {
    const index = (frame + pose.offset) % pose.frames.length;
    if (index === pose.shown) return;
    pose.shown = index;
    pose.meshes.forEach((mesh, i) => {
      const { position, normal } = pose.frames[index][i];
      const pa = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      const na = mesh.geometry.getAttribute('normal') as THREE.BufferAttribute;
      (pa.array as Float32Array).set(position);
      (na.array as Float32Array).set(normal);
      pa.needsUpdate = true;
      na.needsUpdate = true;
    });
  }

  private animate(dt: number): void {
    this.clock += dt;
    const frame = Math.floor(this.clock * POSE_FPS);
    for (const pose of this.poses) {
      if (pose.meshes[0]?.count) this.show(pose, frame);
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
    const counts = new Array<number>(this.poses.length).fill(0);
    for (const w of walkers) {
      // Inside the doorway: hidden behind the building anyway.
      if (w.presence < 0.15) continue;
      const index = w.variant * POSES + (w.idle ? WALK_PHASES : w.phase);
      const pose = this.poses[index];
      if (!pose || counts[index] >= MAX_CROWD) continue;
      const matrix = this.matrixFor(w);
      for (const mesh of pose.meshes) mesh.setMatrixAt(counts[index], matrix);
      counts[index]++;
    }
    this.poses.forEach((pose, i) => {
      for (const mesh of pose.meshes) {
        mesh.count = counts[i];
        mesh.instanceMatrix.needsUpdate = true;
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
    for (const pose of this.poses) for (const mesh of pose.meshes) mesh.count = 0;
    for (const mesh of this.fallback) mesh.count = 0;
  }

  dispose(): void {
    this.disposeFallback();
    for (const pose of this.poses) {
      for (const mesh of pose.meshes) {
        this.group.remove(mesh);
        mesh.geometry.dispose();
        mesh.dispose();
      }
    }
    this.poses = [];
  }
}
