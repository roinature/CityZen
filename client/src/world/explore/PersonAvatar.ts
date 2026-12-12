import * as THREE from 'three';
import { EXPLORE_HUMAN_HEIGHT, HUMAN_HEIGHT } from '../HumanScale.js';
import {
  createFigure, disposeFigure, dress, loadPeople, setFrame, upload,
  type ClipData, type Figure, type Outfit,
} from '../people/PeopleFigures.js';

/** The explorer: one of the crowd's figures, in fixed clothes. */
const FIGURE = 'man-parted';
const OUTFIT: Outfit = { skin: 0xd9a47c, hair: 0x2e1f16, top: 0x2f6fb0, bottom: 0x37465e, shoes: 0.01, sleeve: 0.34, legs: 1 };
/** Gaits from slowest to fastest; the avatar blends the two either side of its speed. */
const GAITS = ['Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop'];
const IDLE = 'Idle_Loop';

interface Gait { clip: ClipData; /** World units per loop. */ stride: number; /** World units per second at the clip's own pace. */ speed: number }

/**
 * The explore character, drawn like the sidewalk crowd (GPU-skinned Quaternius
 * figure) with three poses blended: the two gaits nearest its speed, and
 * standing. Feet stay planted: the gait advances with the ground covered.
 */
export class PersonAvatar {
  readonly group = new THREE.Group();
  private figure?: Figure;
  private gaits: Gait[] = [];
  private idle?: ClipData;
  private phase = 0;
  private idleTime = 0;
  /** 0 standing, 1 on the move. */
  private moving = 0;
  /** Fractional index into the gaits. */
  private gait = 0;
  private disposed = false;

  constructor(onReady: () => void) {
    this.group.name = 'explore-person';
    void loadPeople(HUMAN_HEIGHT).then(people => {
      if (this.disposed) return;
      const index = people.data.figures.findIndex(f => f.name === FIGURE);
      const clip = (name: string) => people.data.clips.find(c => c.name === name);
      const unit = people.scale * EXPLORE_HUMAN_HEIGHT / HUMAN_HEIGHT; // world units per metre
      this.gaits = GAITS.map(clip).filter((c): c is ClipData => Boolean(c?.stride)).map(c => ({
        clip: c, stride: c.stride! * unit, speed: c.stride! / c.duration * unit,
      }));
      this.idle = clip(IDLE);
      if (index < 0 || !this.gaits.length || !this.idle) throw new Error('The explore figure or its clips are missing');

      const figure = createFigure(people, index, 1, true);
      figure.mesh.castShadow = false; // The traveller draws a contact shadow.
      figure.mesh.receiveShadow = true;
      figure.mesh.setMatrixAt(0, new THREE.Matrix4());
      dress(figure, 0, OUTFIT);
      const wrapper = new THREE.Group();
      wrapper.scale.setScalar(EXPLORE_HUMAN_HEIGHT / HUMAN_HEIGHT);
      wrapper.rotation.y = Math.PI / 2; // The figure faces +Z; the controller walks along +X.
      wrapper.add(figure.mesh);
      this.group.add(wrapper);
      this.figure = figure;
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
    const figure = this.figure!;
    const i = Math.floor(this.gait), t = this.gait - i;
    const j = Math.min(i + 1, this.gaits.length - 1);
    setFrame(figure.attributes.frame, 0, this.gaits[i].clip, this.phase);
    setFrame(figure.attributes.frame2!, 0, this.gaits[j].clip, this.phase, t * this.moving);
    setFrame(figure.attributes.frame3!, 0, this.idle!, this.idleTime / this.idle!.duration, 1 - this.moving);
    upload(figure, 1);
  }

  dispose(): void {
    this.disposed = true;
    if (this.figure) disposeFigure(this.figure);
    this.figure = undefined;
    this.group.clear();
  }
}
