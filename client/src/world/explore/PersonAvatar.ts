import * as THREE from 'three';
import { EXPLORE_HUMAN_HEIGHT } from '../HumanScale.js';

/**
 * Gaits from slowest to fastest. `hurry` is how far past its recorded pace a
 * gait is played before the next one starts to blend in.
 */
const GAITS = [{ clip: 'walk', hurry: 1.35 }, { clip: 'jog', hurry: 1 }, { clip: 'run', hurry: 1 }] as const;
const IDLE = 'idle';

interface Explorer { scene: THREE.Object3D; clips: THREE.AnimationClip[]; /** World units per metre. */ unit: number }
interface Gait { action: THREE.AnimationAction; /** World units per loop. */ stride: number; /** World units per second up to which this gait plays alone. */ speed: number }

let pending: Promise<Explorer> | undefined;

/** Loads the character once; every avatar clones it and shares its geometry and textures. */
function loadExplorer(): Promise<Explorer> {
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const { scene, animations } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/explorer/explorer.glb`);
    return { scene, clips: animations, unit: EXPLORE_HUMAN_HEIGHT / (scene.userData.height as number) };
  }).catch(error => { pending = undefined; throw error; });
}

/**
 * The explore character (Microsoft Rocketbox, baked by scripts/build-explorer.py),
 * with three poses blended: the two gaits nearest its speed, and standing.
 * Feet stay planted: the gait advances with the ground covered.
 */
export class PersonAvatar {
  readonly group = new THREE.Group();
  private figure?: THREE.Object3D;
  private mixer?: THREE.AnimationMixer;
  private gaits: Gait[] = [];
  private idle?: THREE.AnimationAction;
  private phase = 0;
  private idleTime = 0;
  /** 0 standing, 1 on the move. */
  private moving = 0;
  /** Fractional index into the gaits. */
  private gait = 0;
  private disposed = false;

  constructor(onReady: () => void) {
    this.group.name = 'explore-person';
    void Promise.all([loadExplorer(), import('three/addons/utils/SkeletonUtils.js')]).then(([explorer, { clone }]) => {
      if (this.disposed) return;
      const figure = clone(explorer.scene);
      const mixer = new THREE.AnimationMixer(figure);
      const play = (name: string) => {
        const clip = THREE.AnimationClip.findByName(explorer.clips, name);
        if (!clip) throw new Error(`The explore character has no ${name} clip`);
        return mixer.clipAction(clip).play();
      };
      this.gaits = GAITS.map(({ clip, hurry }) => {
        const action = play(clip);
        const stride = (explorer.scene.userData[`stride_${clip}`] as number) * explorer.unit;
        return { action, stride, speed: stride / action.getClip().duration * hurry };
      });
      this.idle = play(IDLE);

      figure.traverse(child => {
        if (!(child instanceof THREE.Mesh)) return;
        child.castShadow = false; // The traveller draws a contact shadow.
        child.receiveShadow = true;
        child.frustumCulled = false;
      });
      figure.scale.setScalar(explorer.unit);
      figure.rotation.y = Math.PI / 2; // The figure faces +Z; the controller walks along +X.
      this.group.add(figure);
      this.figure = figure;
      this.mixer = mixer;
      this.pose();
      onReady();
    }).catch(error => console.warn('Explore figure unavailable; keeping the original Explore character.', error));
  }

  update(dt: number, signedDistance: number, grounded: boolean): void {
    if (!this.figure || dt <= 0) return;
    const moving = grounded && Math.abs(signedDistance) > 1e-7;
    this.moving = THREE.MathUtils.damp(this.moving, moving ? 1 : 0, 12, dt);
    if (moving) this.gait = THREE.MathUtils.damp(this.gait, this.gaitFor(Math.abs(signedDistance) / dt), 8, dt);
    if (grounded) this.phase += signedDistance / this.strideAt(this.gait);
    this.idleTime += dt;
    this.pose();
  }

  /** Where `speed` falls among the gaits' own paces, as a fractional index. */
  private gaitFor(speed: number): number {
    const g = this.gaits;
    if (speed <= g[0].speed) return 0;
    for (let i = 0; i < g.length - 1; i++) {
      if (speed <= g[i + 1].speed) return i + (speed - g[i].speed) / (g[i + 1].speed - g[i].speed);
    }
    return g.length - 1;
  }

  private strideAt(gait: number): number {
    const i = Math.floor(gait), t = gait - i;
    const a = this.gaits[i], b = this.gaits[Math.min(i + 1, this.gaits.length - 1)];
    return a.stride + (b.stride - a.stride) * t;
  }

  private pose(): void {
    const loop = THREE.MathUtils.euclideanModulo(this.phase, 1);
    this.gaits.forEach(({ action }, i) => {
      action.time = loop * action.getClip().duration;
      action.setEffectiveWeight(Math.max(0, 1 - Math.abs(this.gait - i)) * this.moving);
    });
    this.idle!.time = this.idleTime % this.idle!.getClip().duration;
    this.idle!.setEffectiveWeight(1 - this.moving);
    this.mixer!.update(0);
  }

  dispose(): void {
    this.disposed = true;
    if (this.figure) {
      this.mixer!.stopAllAction();
      this.mixer!.uncacheRoot(this.figure);
      // Geometry and materials stay with the shared character.
      this.figure.traverse(child => { if (child instanceof THREE.SkinnedMesh) child.skeleton.dispose(); });
    }
    this.figure = undefined;
    this.group.clear();
  }
}
