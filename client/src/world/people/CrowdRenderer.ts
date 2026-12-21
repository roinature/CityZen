import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { HUMAN_HEIGHT } from '../HumanScale.js';
import { WALK_Y } from '../RoadSurface.js';
import { groundAt } from '../ground.js';
import type { Obstacle } from '../explore/ObstacleMap.js';
import { MAX_CROWD, type Walker } from './Crowd.js';
import {
  createFigure, disposeFigure, dress, loadPeople, outfitOf, pick, setFrame, traits, upload,
  type ClipData, type Figure, type People,
} from './PeopleFigures.js';

export { traits } from './PeopleFigures.js';

const ROAD_Y = 0.02;

/** Fallback colours for the blocky stand-ins. */
const PED_TOPS = [0xc0392b, 0x2e86c1, 0x27ae60, 0xf1c40f, 0x8e44ad, 0xe67e22, 0xecf0f1, 0x34495e];
const PED_BOTTOMS = [0x2c3e50, 0x1b2631, 0x5d4037, 0x34495e, 0x212f3d];
const PED_SKIN = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac];

/** How quickly a person's feet catch up with a step up or down, per second: a plinth's edge is climbed, not teleported onto. */
const STEP_RATE = 10;

/** Width of the soft shadow under a person's feet, at full scale. */
const FOOT_SHADOW = HUMAN_HEIGHT * 0.42;

/**
 * One instanced soft blob under everyone's feet. People walk every frame, so if
 * they cast sun shadows the cached shadow map would be redrawn every frame;
 * like cars, they carry a contact shadow instead.
 */
function createFootShadows(): THREE.InstancedMesh {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const context = canvas.getContext('2d')!;
  const gradient = context.createRadialGradient(16, 16, 2, 16, 16, 16);
  gradient.addColorStop(0, 'rgba(0,0,0,1)');
  gradient.addColorStop(0.5, 'rgba(0,0,0,0.7)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 32, 32);
  const mesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(FOOT_SHADOW, FOOT_SHADOW * 0.8).rotateX(-Math.PI / 2).translate(0, 0.003, 0),
    new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(canvas), color: 0x050814, transparent: true, opacity: 0.5,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }),
    MAX_CROWD,
  );
  mesh.name = 'crowd-foot-shadows';
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  mesh.count = 0;
  return mesh;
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
  private walks: ClipData[] = [];
  private idles: ClipData[] = [];
  private clock = 0;
  private fallback: THREE.InstancedMesh[] = [];
  private transform = new THREE.Object3D();
  private rolls = new Array<number>(11).fill(0);
  private feet = createFootShadows();
  /** Walkable decks people stand on, such as the plinths under buildings on sloping ground: their sidewalks run over them. */
  private decks: () => readonly Obstacle[] = () => [];
  private deckSource?: readonly Obstacle[];
  /** The walkable decks by cell ("x,z"), rebuilt whenever the buildings are. */
  private deckCells = new Map<string, Obstacle[]>();
  /** Each person's drawn height, eased towards the surface under them. */
  private heights = new WeakMap<Walker, number>();
  private dt = 0;

  constructor() {
    this.group.name = 'crowd';
    this.group.add(this.feet);
  }

  /** Where to find the walkable decks (plinths, ramps) people climb onto, in cells as the explorer's obstacles. */
  setDecks(source: () => readonly Obstacle[]): void {
    this.decks = source;
    this.deckSource = undefined;
  }

  /** Draws the walkers; call every frame. */
  update(dt: number, walkers: readonly Walker[]): void {
    this.clock += dt;
    this.dt = dt;
    this.indexDecks();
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
    void loadPeople(HUMAN_HEIGHT).then(people => {
      this.people = people;
      this.disposeFallback();
    }).catch(error => {
      this.failed = true;
      console.warn('Crowd figures unavailable; the crowd stays blocky.', error);
    }).finally(() => { this.loading = false; });
  }

  private build(): void {
    const people = this.people!;
    this.walks = people.data.clips.filter(c => c.walk);
    this.idles = people.data.clips.filter(c => !c.walk);
    people.data.figures.forEach((_, i) => {
      const figure = createFigure(people, i, MAX_CROWD);
      figure.mesh.name = figure.mesh.name.replace('person-', 'crowd-');
      figure.mesh.receiveShadow = true;
      figure.mesh.count = 0;
      this.group.add(figure.mesh);
      this.figures.push(figure);
    });
  }

  private indexDecks(): void {
    const source = this.decks();
    if (source === this.deckSource) return;
    this.deckSource = source;
    this.deckCells.clear();
    for (const o of source) {
      if (!o.walkable) continue;
      for (let x = Math.floor(o.x0); x <= Math.floor(o.x1); x++) {
        for (let z = Math.floor(o.z0); z <= Math.floor(o.z1); z++) {
          const key = `${x},${z}`;
          const list = this.deckCells.get(key);
          if (list) list.push(o);
          else this.deckCells.set(key, [o]);
        }
      }
    }
  }

  /** Height of whatever a person at (x, z) stands on: the sidewalk or road over the ground, or a deck above it. */
  private surfaceY(w: Walker): number {
    let y = (w.onRoad ? ROAD_Y : WALK_Y) + groundAt(w.x, w.z);
    if (w.onRoad) return y;
    for (const o of this.deckCells.get(`${Math.floor(w.x)},${Math.floor(w.z)}`) ?? []) {
      if (w.x < o.x0 || w.x > o.x1 || w.z < o.z0 || w.z > o.z1) continue;
      y = Math.max(y, ((o.base ?? 0) + o.top) * CELL_SIZE);
    }
    return y;
  }

  private matrixFor(w: Walker): THREE.Matrix4 {
    const t = this.transform;
    const target = this.surfaceY(w);
    const last = this.heights.get(w);
    const y = last === undefined ? target : last + (target - last) * Math.min(1, this.dt * STEP_RATE);
    this.heights.set(w, y);
    t.position.set(w.x * CELL_SIZE, y + 0.002, w.z * CELL_SIZE);
    t.rotation.set(0, Math.atan2(w.fx, w.fz), 0);
    t.scale.setScalar(w.scale);
    t.updateMatrix();
    return t.matrix;
  }

  private place(walkers: readonly Walker[]): void {
    const counts = new Array<number>(this.figures.length).fill(0);
    let shadows = 0;
    for (const w of walkers) {
      // Inside the doorway: hidden behind the building anyway.
      if (w.presence < 0.15) continue;
      const [rFigure, rWalk, rIdle, rSkin, rHair, rTop, rBottom, rShoes, rSleeve, rLegs, rTime] = traits(w.look, this.rolls);
      const f = Math.min(this.figures.length - 1, Math.floor(rFigure * this.figures.length));
      const figure = this.figures[f];
      const n = counts[f];
      if (n >= MAX_CROWD) continue;
      const matrix = this.matrixFor(w);
      figure.mesh.setMatrixAt(n, matrix);
      if (shadows < MAX_CROWD) this.feet.setMatrixAt(shadows++, matrix);

      if (w.idle) {
        const clip = pick(this.idles, rIdle);
        setFrame(figure.attributes.frame, n, clip, this.clock / clip.duration + rTime);
      } else {
        // Mostly the everyday walk; a few walk tall.
        const clip = rWalk < 0.7 ? this.walks[0] : pick(this.walks, rWalk);
        setFrame(figure.attributes.frame, n, clip, w.stride / ((clip.stride ?? 1.3) * this.people!.scale));
      }
      dress(figure, n, outfitOf([rSkin, rHair, rTop, rBottom, rShoes, rSleeve, rLegs]));
      counts[f]++;
    }
    this.figures.forEach((figure, i) => upload(figure, counts[i]));
    this.uploadFeet(shadows);
  }

  private uploadFeet(count: number): void {
    this.feet.count = count;
    this.feet.instanceMatrix.clearUpdateRanges();
    this.feet.instanceMatrix.addUpdateRange(0, count * 16);
    this.feet.instanceMatrix.needsUpdate = true;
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
        mesh.receiveShadow = true;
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
      this.feet.setMatrixAt(n, matrix);
      n++;
    }
    this.uploadFeet(n);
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
    this.feet.count = 0;
  }

  dispose(): void {
    this.disposeFallback();
    for (const figure of this.figures) disposeFigure(figure);
    this.figures = [];
    this.feet.removeFromParent();
    this.feet.geometry.dispose();
    const material = this.feet.material as THREE.MeshBasicMaterial;
    material.map?.dispose();
    material.dispose();
    this.feet.dispose();
  }
}
