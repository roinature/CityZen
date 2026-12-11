import * as THREE from 'three';
import { HUMAN_HEIGHT } from './HumanScale.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { CELL_SIZE, type HeightField } from '@cityzen/shared';
import { WALK_Y } from './RoadSurface.js';
import { getGround, groundAt, withGround } from './ground.js';

export interface PersonPlacement { x: number; z: number; fx: number; fz: number; roll: number }
type Template = { scene: THREE.Group; clip: THREE.AnimationClip };
type Pose = { root: THREE.Object3D; source: THREE.SkinnedMesh; mixer: THREE.AnimationMixer; mesh: THREE.InstancedMesh; scale: number };
const NAMES = ['nathan', 'sophia', 'manuel'] as const;
const PHASES = 4;
const HEIGHT = HUMAN_HEIGHT;
let pending: Promise<Template[]> | undefined;

function loadTemplates(): Promise<Template[]> {
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    return Promise.all(NAMES.map(async name => {
      const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/renderpeople/${name}.glb`);
      if (!gltf.animations.length) throw new Error(`${name} has no animation`);
      return { scene: gltf.scene, clip: gltf.animations[0] };
    }));
  }).catch(error => { pending = undefined; throw error; });
}

/** Share twelve animated poses across the crowd, keeping draw calls and skinning work bounded. */
export class RenderPeople {
  readonly group = new THREE.Group();
  private templates?: Template[];
  private loading = false;
  private placements: readonly PersonPlacement[] = [];
  private poses: Pose[] = [];
  private frameTime = 0;

  /** The ground of the town these stand in, kept for a build that finishes after the download. */
  private ground: HeightField | null = null;

  constructor(private onReady: () => void) { this.group.name = 'renderpeople-npcs'; }

  rebuild(placements: readonly PersonPlacement[]): boolean {
    this.ground = getGround();
    this.clear();
    this.placements = placements;
    if (this.templates) this.build();
    else if (!this.loading && placements.length) {
      this.loading = true;
      void loadTemplates().then(templates => {
        this.templates = templates;
        withGround(this.ground, () => this.build()); // Use the latest city if it changed during the download.
        this.onReady();
      }).catch(error => console.warn('Renderpeople unavailable; keeping procedural NPCs.', error))
        .finally(() => { this.loading = false; });
    }
    return Boolean(this.templates);
  }

  private build(): void {
    if (!this.placements.length) return;
    const transform = new THREE.Object3D();
    for (let variant = 0; variant < NAMES.length; variant++) {
      for (let phase = 0; phase < PHASES; phase++) {
        const placements = this.placements.filter(p => Math.min(2, Math.floor(p.roll * 3)) === variant && Math.floor((p.roll * 97) % 1 * PHASES) === phase);
        if (!placements.length) continue;
        const { scene, clip } = this.templates![variant];
        const root = clone(scene);
        const mixer = new THREE.AnimationMixer(root);
        mixer.clipAction(clip).play();
        mixer.setTime(clip.duration * phase / PHASES);
        root.updateMatrixWorld(true);
        root.traverse(child => {
          if (!(child instanceof THREE.SkinnedMesh)) return;
          const geometry = child.geometry.clone();
          geometry.deleteAttribute('skinIndex');
          geometry.deleteAttribute('skinWeight');
          geometry.getAttribute('position').setUsage(THREE.DynamicDrawUsage);
          const mesh = new THREE.InstancedMesh(geometry, child.material, placements.length);
          mesh.name = `renderpeople-${NAMES[variant]}-${phase}`;
          mesh.castShadow = mesh.receiveShadow = true;
          const height = new THREE.Box3().setFromObject(root, true).getSize(new THREE.Vector3()).y;
          const pose: Pose = { root, source: child, mixer, mesh, scale: HEIGHT / height };
          this.poses.push(pose);
          this.applyPose(pose);
          placements.forEach((p, i) => {
            transform.position.set(p.x * CELL_SIZE, WALK_Y + 0.002 + groundAt(p.x, p.z), p.z * CELL_SIZE);
            transform.rotation.set(0, Math.atan2(p.fx, p.fz), 0);
            transform.scale.setScalar(0.9 + ((p.roll * 19) % 1) * 0.22);
            transform.updateMatrix();
            mesh.setMatrixAt(i, transform.matrix);
          });
          mesh.instanceMatrix.needsUpdate = true;
          // Animation changes the geometry bounds. Keep a conservative bound for every pose.
          geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, HEIGHT / 2, 0), HEIGHT * 1.2);
          mesh.computeBoundingSphere();
          this.group.add(mesh);
        });
      }
    }
  }

  private applyPose(pose: Pose): void {
    const { source, mesh, scale } = pose;
    const positions = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const original = source.geometry.getAttribute('position');
    const point = new THREE.Vector3();
    const bounds = new THREE.Box3();
    // Skin each shared pose once, instead of maintaining a skeleton for every citizen.
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(original, i);
      source.applyBoneTransform(i, point).applyMatrix4(source.matrixWorld);
      positions.setXYZ(i, point.x, point.y, point.z);
      bounds.expandByPoint(point);
    }
    const cx = (bounds.min.x + bounds.max.x) / 2;
    const cz = (bounds.min.z + bounds.max.z) / 2;
    for (let i = 0; i < positions.count; i++) {
      positions.setXYZ(i, (positions.getX(i) - cx) * scale, (positions.getY(i) - bounds.min.y) * scale, (positions.getZ(i) - cz) * scale);
    }
    positions.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
  }

  update(dt: number): void {
    this.frameTime += dt;
    if (this.frameTime < 1 / 15) return;
    const step = this.frameTime;
    this.frameTime = 0;
    for (const pose of this.poses) {
      pose.mixer.update(step);
      pose.root.updateMatrixWorld(true);
      this.applyPose(pose);
    }
  }

  clear(): void {
    for (const pose of this.poses) {
      pose.mixer.stopAllAction();
      pose.mixer.uncacheRoot(pose.root);
      pose.root.traverse(child => { if (child instanceof THREE.SkinnedMesh) child.skeleton.dispose(); });
      pose.mesh.geometry.dispose();
      pose.mesh.dispose();
    }
    this.poses = [];
    this.group.clear();
    this.placements = [];
    this.frameTime = 0;
  }
}
