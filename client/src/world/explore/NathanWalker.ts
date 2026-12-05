import * as THREE from 'three';
import { EXPLORE_HUMAN_HEIGHT } from '../HumanScale.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

const HEIGHT = EXPLORE_HUMAN_HEIGHT;
const ROOT = 'rp_nathan_animated_003_walking_root';
type Template = { scene: THREE.Group; walk: THREE.AnimationClip; idle: THREE.AnimationClip; distance: number; scale: number };
let pending: Promise<Template> | undefined;

function loadTemplate(): Promise<Template> {
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const { scene, animations } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/renderpeople/nathan.glb`);
    const walk = animations[0]?.clone();
    const root = scene.getObjectByName(ROOT);
    const track = walk?.tracks.find(t => t.name === `${ROOT}.position`);
    if (!walk || !root?.parent || !track) throw new Error('Nathan walking clip or root motion is missing');
    const mixer = new THREE.AnimationMixer(scene);
    mixer.clipAction(walk).play(); mixer.update(0); scene.updateMatrixWorld(true);
    const scale = HEIGHT / new THREE.Box3().setFromObject(scene, true).getSize(new THREE.Vector3()).y;
    const parentMatrix = root.parent.matrixWorld.clone();
    const inverse = parentMatrix.clone().invert();
    const start = new THREE.Vector3().fromArray(track.values, 0).applyMatrix4(parentMatrix);
    const end = new THREE.Vector3().fromArray(track.values, track.values.length - 3).applyMatrix4(parentMatrix);
    const distance = Math.hypot(end.x - start.x, end.z - start.z) * scale;
    if (distance < 0.001) throw new Error('Nathan walking clip has no measurable stride distance');
    // Preserve vertical movement while removing travel supplied by the controller.
    const point = new THREE.Vector3();
    for (let i = 0; i < track.values.length; i += 3) {
      point.fromArray(track.values, i).applyMatrix4(parentMatrix);
      point.x = start.x; point.z = start.z;
      point.applyMatrix4(inverse).toArray(track.values, i);
    }
    // Pick a balanced stance from the walk for stopping; the supplied model has no idle clip.
    const left = scene.getObjectByName('rp_nathan_animated_003_walking_foot_l')!;
    const right = scene.getObjectByName('rp_nathan_animated_003_walking_foot_r')!;
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    let idleTime = 0, score = Infinity;
    for (let i = 0; i < 60; i++) {
      const time = walk.duration * i / 60;
      mixer.setTime(time); scene.updateMatrixWorld(true);
      left.getWorldPosition(a); right.getWorldPosition(b);
      const candidate = Math.hypot(a.x - b.x, a.z - b.z) + Math.abs(a.y - b.y) * 3;
      if (candidate < score) { score = candidate; idleTime = time; }
    }
    const idle = new THREE.AnimationClip('Nathan standing', 1, walk.tracks.map(t => {
      const sampled = t.createInterpolant().evaluate(idleTime);
      const copy = t.clone();
      copy.times = new Float32Array([0, 1]);
      copy.values = new Float32Array([...sampled, ...sampled]);
      return copy;
    }));
    mixer.stopAllAction(); mixer.uncacheRoot(scene);
    return { scene, walk, idle, distance, scale };
  }).catch(error => { pending = undefined; throw error; });
}

/** A private skeleton with shared model resources; gait follows actual ground distance. */
export class NathanWalker {
  readonly group = new THREE.Group();
  private mixer?: THREE.AnimationMixer;
  private walk?: THREE.AnimationAction;
  private idle?: THREE.AnimationAction;
  private strideDistance = 1;
  private weight = 0;
  private disposed = false;

  constructor(onReady: () => void) {
    this.group.name = 'explore-nathan';
    void loadTemplate().then(template => {
      if (this.disposed) return;
      const model = clone(template.scene);
      model.traverse(child => {
        if (child instanceof THREE.Mesh) {
          child.castShadow = false; child.receiveShadow = true;
          // The source bounds contain translated root motion; let the renderer bound each pose.
          child.frustumCulled = false;
        }
      });
      const wrapper = new THREE.Group();
      wrapper.add(model);
      wrapper.scale.setScalar(template.scale);
      wrapper.rotation.y = Math.PI / 2; // Source +Z faces the controller's +X.
      this.mixer = new THREE.AnimationMixer(model);
      this.walk = this.mixer.clipAction(template.walk).play();
      this.idle = this.mixer.clipAction(template.idle).play();
      this.walk.setEffectiveWeight(0); this.idle.setEffectiveWeight(1);
      this.mixer.update(0); model.updateMatrixWorld(true);
      // Measure while detached: the player may already be translated and rotated
      // in the city when this asynchronous load completes. Bounds must stay local.
      // Ground and centre once, retaining the performance's natural vertical bob.
      const bounds = new THREE.Box3().setFromObject(wrapper, true);
      wrapper.position.set(-(bounds.min.x + bounds.max.x) / 2, -bounds.min.y, -(bounds.min.z + bounds.max.z) / 2);
      this.group.add(wrapper);
      this.strideDistance = template.distance;
      onReady();
    }).catch(error => console.warn('Nathan unavailable; keeping the original Explore character.', error));
  }

  update(dt: number, signedDistance: number, grounded: boolean): void {
    if (!this.mixer || !this.walk || !this.idle || dt <= 0) return;
    const moving = grounded && Math.abs(signedDistance) > 1e-7;
    this.weight = THREE.MathUtils.damp(this.weight, moving ? 1 : 0, 18, dt);
    this.walk.setEffectiveWeight(this.weight);
    this.idle.setEffectiveWeight(1 - this.weight);
    this.walk.setEffectiveTimeScale(grounded ? signedDistance / dt * this.walk.getClip().duration / this.strideDistance : 0);
    this.mixer.update(dt);
  }

  dispose(): void {
    this.disposed = true;
    this.mixer?.stopAllAction();
    if (this.mixer) this.mixer.uncacheRoot(this.mixer.getRoot());
    this.group.traverse(child => { if (child instanceof THREE.SkinnedMesh) child.skeleton.dispose(); });
    this.group.clear(); // Geometry, materials and textures belong to the shared template.
  }
}
