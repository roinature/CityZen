import * as THREE from 'three';
import type { CultureConfig } from '@cityzen/shared';
import { getActiveCulture, onActiveCultureChanged } from '../../cart/cultureRegistry.js';
import { CELL_SIZE } from '@cityzen/shared';
import { HUMAN_HEIGHT } from '../HumanScale.js';
import { WALK_Y } from '../RoadSurface.js';
import { groundAt } from '../ground.js';
import type { Obstacle } from '../explore/ObstacleMap.js';
import { CHILD_SCALE, FALL_CLIP, MAX_CROWD, type CrowdHit, type Fallen, type Walker } from './Crowd.js';
import { Blood } from './Blood.js';
import {
  createFigure, disposeFigure, dress, loadPeople, outfitOf, pick, setFrame, traits, upload,
  type Figure, type People,
} from './PeopleFigures.js';
import { computeWorshipPose, WorshipPropsRenderer, type WorshipPose } from './WorshipAnimations.js';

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

/** Placard boards: card and paint colours a demonstrator's sign is made from. */
const PLACARD_COLOURS = [0xf7f3e8, 0xf7f3e8, 0xfff3a8, 0xffd2c4, 0xcfe8ff, 0xd8f2cf];
/** Most placards drawn at once. */
const MAX_PLACARDS = 64;

/** Hand-lettered slogans: a few thick strokes that read as writing from the street, with no words to get wrong. */
function createPlacardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#ffffff';
  c.fillRect(0, 0, 128, 64);
  c.lineCap = 'round';
  c.lineWidth = 7;
  const inks = ['#c0392b', '#1b2631', '#1f5fa8'];
  let seed = 3;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let row = 0; row < 2; row++) {
    c.strokeStyle = inks[row % inks.length];
    let x = 12 + rand() * 6;
    const y = 20 + row * 24;
    while (x < 110) {
      const w = 10 + rand() * 18;
      c.beginPath();
      c.moveTo(x, y + (rand() - 0.5) * 3);
      c.lineTo(Math.min(116, x + w), y + (rand() - 0.5) * 3);
      c.stroke();
      x += w + 7;
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Demonstrators' signs on poles, held up above the head at their right side: the stick and the board, instanced. */
function createPlacards(): THREE.InstancedMesh[] {
  const h = HUMAN_HEIGHT;
  const stick = new THREE.BoxGeometry(h * 0.025, h * 0.85, h * 0.025).translate(-h * 0.17, h * 0.78, h * 0.1);
  const board = new THREE.BoxGeometry(h * 0.46, h * 0.3, h * 0.015).translate(-h * 0.17, h * 1.18, h * 0.115);
  const meshes = [
    new THREE.InstancedMesh(stick, new THREE.MeshStandardMaterial({ color: 0x8a6a45, roughness: 0.9 }), MAX_PLACARDS),
    new THREE.InstancedMesh(board, new THREE.MeshStandardMaterial({ map: createPlacardTexture(), roughness: 0.85 }), MAX_PLACARDS),
  ];
  const colour = new THREE.Color();
  for (let i = 0; i < MAX_PLACARDS; i++) meshes[1].setColorAt(i, colour.setHex(PLACARD_COLOURS[0]));
  for (const mesh of meshes) {
    mesh.name = 'crowd-placards';
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.count = 0;
  }
  return meshes;
}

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
 * Draws the crowd: Quaternius' CC0 people and Microsoft Rocketbox's adults and
 * children, skinned on the GPU. Every walk and idle frame's bone matrices sit in
 * one texture per body; each person picks a figure, a walk, an idle and their
 * clothes from their `look`, walks in step with the ground they cover, and costs
 * no CPU skinning however many are out.
 * Simple blocky figures stand in until the people load, or if they cannot.
 */
export class CrowdRenderer {
  readonly group = new THREE.Group();
  private townCitizenColors?: CultureConfig['citizenColors'];

  setCitizenColors(colors?: CultureConfig['citizenColors']): void {
    this.townCitizenColors = colors;
    this.applyFallbackColors();
  }
  private packs?: People[];
  private loading = false;
  private failed = false;
  private figures: Figure[] = [];
  /** Indices into `figures` of the grown-ups, tintable grown-ups (for era palettes), and children. */
  private adults: number[] = [];
  private tintableAdults: number[] = [];
  private children: number[] = [];
  private clock = 0;
  private fallback: THREE.InstancedMesh[] = [];
  private transform = new THREE.Object3D();
  private rolls = new Array<number>(11).fill(0);
  private feet = createFootShadows();
  /** Made when the first demonstrator turns up. */
  private placards: THREE.InstancedMesh[] | null = null;
  private worshipProps = new WorshipPropsRenderer();
  private bob = new THREE.Matrix4();
  private worshipTransform = new THREE.Matrix4();
  private worshipRot = new THREE.Matrix4();
  private colour = new THREE.Color();
  /** Walkable decks people stand on, such as the plinths under buildings on sloping ground: their sidewalks run over them. */
  private decks: () => readonly Obstacle[] = () => [];
  private deckSource?: readonly Obstacle[];
  /** The walkable decks by cell ("x,z"), rebuilt whenever the buildings are. */
  private deckCells = new Map<string, Obstacle[]>();
  /** Each person's drawn height, eased towards the surface under them. */
  private heights = new WeakMap<Walker, number>();
  private dt = 0;
  /** Whether a point (in cells) is on a road's carriageway, a kerb below the sidewalk. */
  private carriageway: (x: number, z: number) => boolean = () => false;
  private blood = new Blood((x, z) => this.surfaceAt(x, z, this.carriageway(x, z)));
  private spin = new THREE.Matrix4();
  private axis = new THREE.Vector3();

  constructor() {
    this.group.name = 'crowd';
    this.group.add(this.feet, this.blood.group, this.worshipProps.group);
  }

  setCarriageway(test: (x: number, z: number) => boolean): void {
    this.carriageway = test;
  }

  /** Where to find the walkable decks (plinths, ramps) people climb onto, in cells as the explorer's obstacles. */
  setDecks(source: () => readonly Obstacle[]): void {
    this.decks = source;
    this.deckSource = undefined;
  }

  /** Draws the walkers, the people knocked down and their blood; call every frame. */
  update(dt: number, walkers: readonly Walker[], fallen: readonly Fallen[] = [], hits: readonly CrowdHit[] = []): void {
    this.clock += dt;
    this.dt = dt;
    this.indexDecks();
    if (!this.packs && !this.loading && !this.failed && walkers.length) this.load();
    if (this.packs) {
      if (!this.figures.length) this.build();
      this.place(walkers, fallen);
    } else {
      this.placeFallback(walkers, fallen);
    }
    this.placePlacards(walkers);
    this.worshipProps.update(
      this.clock,
      walkers,
      w => this.matrixFor(w, false),
      (w, pose) => this.applyWorshipPose(this.matrixFor(w, false), pose),
    );
    this.blood.update(dt, hits, fallen);
  }

  private load(): void {
    this.loading = true;
    // Together, so nobody changes into someone else when the second pack arrives.
    const more = loadPeople(HUMAN_HEIGHT, 'rocketbox-crowd').catch(error => {
      console.warn('Rocketbox crowd figures unavailable; the crowd goes without them.', error);
      return null;
    });
    void Promise.all([loadPeople(HUMAN_HEIGHT), more]).then(([people, rocketbox]) => {
      this.packs = rocketbox ? [people, rocketbox] : [people];
      this.disposeFallback();
    }).catch(error => {
      this.failed = true;
      console.warn('Crowd figures unavailable; the crowd stays blocky.', error);
    }).finally(() => { this.loading = false; });
  }

  private build(): void {
    this.adults = [];
    this.tintableAdults = [];
    this.children = [];
    for (const people of this.packs!) {
      people.data.figures.forEach((_, i) => {
        const figure = createFigure(people, i, MAX_CROWD, FALL_CLIP);
        figure.mesh.name = figure.mesh.name.replace('person-', 'crowd-');
        figure.mesh.receiveShadow = true;
        figure.mesh.count = 0;
        this.group.add(figure.mesh);
        if (figure.child) {
          this.children.push(this.figures.length);
        } else {
          this.adults.push(this.figures.length);
          if (!people.data.dressed) this.tintableAdults.push(this.figures.length);
        }
        this.figures.push(figure);
      });
    }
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
  private surfaceAt(x: number, z: number, onRoad: boolean): number {
    let y = (onRoad ? ROAD_Y : WALK_Y) + groundAt(x, z);
    if (onRoad) return y;
    for (const o of this.deckCells.get(`${Math.floor(x)},${Math.floor(z)}`) ?? []) {
      if (x < o.x0 || x > o.x1 || z < o.z0 || z > o.z1) continue;
      y = Math.max(y, ((o.base ?? 0) + o.top) * CELL_SIZE);
    }
    return y;
  }

  /**
   * Someone knocked down: facing back at the car, somersaulting about their
   * hips while they fly, at whatever height the throw has them.
   */
  private fallenMatrix(f: Fallen, tilt = 0): THREE.Matrix4 {
    const t = this.transform;
    t.position.set(f.x * CELL_SIZE, this.surfaceAt(f.x, f.z, f.onRoad) + f.y * CELL_SIZE + 0.002, f.z * CELL_SIZE);
    t.rotation.set(0, Math.atan2(f.fx, f.fz), 0);
    t.scale.setScalar(f.scale);
    t.updateMatrix();
    // Over backwards, the way they were thrown: about up × throw.
    this.axis.set(-f.fz, 0, f.fx).normalize();
    const { x, y, z } = t.position;
    if (tilt) this.pivot(t.matrix, x, y, z, tilt);
    if (f.tumble) this.pivot(t.matrix, x, y + HUMAN_HEIGHT * 0.5 * f.scale * CELL_SIZE, z, f.tumble);
    return t.matrix;
  }

  /** Turns `matrix` by `angle` about `this.axis` through the point (x, y, z). */
  private pivot(matrix: THREE.Matrix4, x: number, y: number, z: number, angle: number): void {
    matrix.premultiply(this.spin.makeTranslation(-x, -y, -z))
      .premultiply(this.spin.makeRotationAxis(this.axis, angle))
      .premultiply(this.spin.makeTranslation(x, y, z));
  }

  /** The soft shadow under someone knocked down: on the ground below them, under their middle once they lie. */
  private fallenShadow(f: Fallen): THREE.Matrix4 {
    const t = this.transform;
    const lying = Math.max(0, Math.min(1, (f.fall - 0.6) / 0.6));
    const along = HUMAN_HEIGHT * 0.4 * f.scale * lying;
    const x = f.x - f.fx * along, z = f.z - f.fz * along;
    t.position.set(x * CELL_SIZE, this.surfaceAt(x, z, f.onRoad) + 0.002, z * CELL_SIZE);
    t.rotation.set(0, Math.atan2(f.fx, f.fz), 0);
    const fade = 1 / (1 + f.y * 12);
    t.scale.set(f.scale * (1 + 0.2 * lying) * fade, 1, f.scale * (1 + 1.4 * lying) * fade);
    t.updateMatrix();
    return t.matrix;
  }

  /** Where to draw a person; `ease` steps their height on towards the surface (once a frame). */
  private matrixFor(w: Walker, ease = true): THREE.Matrix4 {
    const t = this.transform;
    const target = this.surfaceAt(w.x, w.z, w.onRoad);
    const last = this.heights.get(w);
    const y = last === undefined ? target : ease ? last + (target - last) * Math.min(1, this.dt * STEP_RATE) : last;
    if (ease) this.heights.set(w, y);
    t.position.set(w.x * CELL_SIZE, y + 0.002, w.z * CELL_SIZE);
    t.rotation.set(0, Math.atan2(w.fx, w.fz), 0);
    // The children's figures are child-sized already; a stand-in for one is shrunk.
    t.scale.setScalar(w.child && !this.children.length ? w.scale * CHILD_SCALE : w.scale);
    t.updateMatrix();
    return t.matrix;
  }

  /** Applies a cultural worship pose (kneel/prostration drop, bow pitch, gentle sway) to a walker's matrix. */
  private applyWorshipPose(base: THREE.Matrix4, pose: WorshipPose): THREE.Matrix4 {
    this.worshipTransform.copy(base);
    if (pose.dropY) this.worshipTransform.multiply(this.worshipRot.makeTranslation(0, -pose.dropY, 0));
    if (pose.yawDelta) this.worshipTransform.multiply(this.worshipRot.makeRotationY(pose.yawDelta));
    if (pose.pitchX) this.worshipTransform.multiply(this.worshipRot.makeRotationX(pose.pitchX));
    if (pose.rollZ) this.worshipTransform.multiply(this.worshipRot.makeRotationZ(pose.rollZ));
    return this.worshipTransform;
  }

  private place(walkers: readonly Walker[], fallen: readonly Fallen[]): void {
    const counts = new Array<number>(this.figures.length).fill(0);
    const customColors = this.townCitizenColors ?? getActiveCulture().citizenColors;
    const toHex = (c: number | string) => typeof c === 'number' ? c : this.colour.set(c).getHex();
    const eraPalettes = customColors
      ? {
          tops: customColors.tops?.length ? customColors.tops.map(toHex) : undefined,
          bottoms: customColors.bottoms?.length ? customColors.bottoms.map(toHex) : undefined,
        }
      : undefined;
    // In historical/themed eras with custom citizenColors, use tintable figures so modern Rocketbox suits/jeans don't appear.
    const adultPool = eraPalettes && this.tintableAdults.length ? this.tintableAdults : this.adults;
    let shadows = 0;
    for (const w of walkers) {
      // Inside the doorway: hidden behind the building anyway.
      if (w.presence < 0.15) continue;
      const [rFigure, rWalk, rIdle, rSkin, rHair, rTop, rBottom, rShoes, rSleeve, rLegs, rTime] = traits(w.look, this.rolls);
      const f = pick(w.child && this.children.length && !eraPalettes ? this.children : adultPool, rFigure);
      const figure = this.figures[f];
      const n = counts[f];
      if (n >= MAX_CROWD) continue;
      const baseMatrix = this.matrixFor(w);
      const worshipPose = w.worship && w.idle
        ? computeWorshipPose(w.worship.style, this.clock, w.worship.phase, HUMAN_HEIGHT)
        : null;
      const matrix = worshipPose ? this.applyWorshipPose(baseMatrix, worshipPose) : baseMatrix;
      figure.mesh.setMatrixAt(n, matrix);
      if (shadows < MAX_CROWD) this.feet.setMatrixAt(shadows++, baseMatrix);

      const act = w.act && figure.acts[w.act.kind];
      if (w.act && act?.oneShot && w.idle && w.act.age >= 0 && w.act.age < act.duration) {
        setFrame(figure.attributes.frame, n, act, Math.min(w.act.age / act.duration, (act.frames - 1) / act.frames));
      } else if (w.idle) {
        const clip = worshipPose?.preferNodClip && figure.nod
          ? figure.nod
          : pick(w.placard === undefined && !worshipPose ? figure.idles : figure.protestIdles, rIdle);
        setFrame(figure.attributes.frame, n, clip, this.clock / clip.duration + rTime);
      } else {
        // Mostly the everyday walk; a few walk tall.
        const clip = w.act?.kind === 'flee' && act ? act : rWalk < 0.7 ? figure.walks[0] : pick(figure.walks, rWalk);
        setFrame(figure.attributes.frame, n, clip, w.stride / ((clip.stride ?? 1.3) * figure.scale));
      }
      dress(figure, n, outfitOf([rSkin, rHair, rTop, rBottom, rShoes, rSleeve, rLegs], eraPalettes));
      counts[f]++;
    }
    for (const p of fallen) {
      const [rFigure, , , rSkin, rHair, rTop, rBottom, rShoes, rSleeve, rLegs] = traits(p.look, this.rolls);
      // Only ever a grown-up: children cannot be knocked down.
      const f = pick(adultPool, rFigure);
      const figure = this.figures[f];
      const clip = figure.fall;
      const n = counts[f];
      if (!clip || n >= MAX_CROWD) continue;
      figure.mesh.setMatrixAt(n, this.fallenMatrix(p));
      if (shadows < MAX_CROWD) this.feet.setMatrixAt(shadows++, this.fallenShadow(p));
      // Played once, held on its last frame: never wrapped back to standing.
      setFrame(figure.attributes.frame, n, clip, Math.min(p.fall / clip.duration, (clip.frames - 1) / clip.frames));
      dress(figure, n, outfitOf([rSkin, rHair, rTop, rBottom, rShoes, rSleeve, rLegs], eraPalettes));
      counts[f]++;
    }
    this.figures.forEach((figure, i) => upload(figure, counts[i]));
    this.uploadFeet(shadows);
  }

  /** Signs for whoever is out demonstrating, pumped up and down while they stand and chant. Call after placing the people. */
  private placePlacards(walkers: readonly Walker[]): void {
    if (!this.placards) {
      if (!walkers.some(w => w.placard !== undefined)) return;
      this.placards = createPlacards();
      this.group.add(...this.placards);
    }
    const [stick, board] = this.placards;
    let n = 0;
    for (const w of walkers) {
      if (w.placard === undefined || w.presence < 0.5 || n >= MAX_PLACARDS) continue;
      const matrix = this.matrixFor(w, false);
      if (w.idle) {
        const beat = Math.max(0, Math.sin(this.clock * 4.2 + w.placard * 40));
        matrix.multiply(this.bob.makeTranslation(0, beat * beat * HUMAN_HEIGHT * 0.07, 0));
      }
      stick.setMatrixAt(n, matrix);
      board.setMatrixAt(n, matrix);
      board.setColorAt(n, this.colour.setHex(PLACARD_COLOURS[Math.floor(w.placard * PLACARD_COLOURS.length)]));
      n++;
    }
    for (const mesh of this.placards) {
      mesh.count = n;
      if (!n) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  private uploadFeet(count: number): void {
    this.feet.count = count;
    this.feet.instanceMatrix.clearUpdateRanges();
    this.feet.instanceMatrix.addUpdateRange(0, count * 16);
    this.feet.instanceMatrix.needsUpdate = true;
  }

  private activePaletteKey = '';

  private resolveClothingPalettes(): { tops: readonly (number | string)[]; bottoms: readonly (number | string)[]; key: string } {
    const custom = this.townCitizenColors ?? getActiveCulture().citizenColors;
    const tops = custom?.tops?.length ? custom.tops : PED_TOPS;
    const bottoms = custom?.bottoms?.length ? custom.bottoms : PED_BOTTOMS;
    const key = custom ? JSON.stringify(custom) : 'modern';
    return { tops, bottoms, key };
  }

  private applyFallbackColors(): void {
    if (this.fallback.length < 2) return;
    const { tops, bottoms, key } = this.resolveClothingPalettes();
    this.activePaletteKey = key;
    const color = new THREE.Color();
    for (let part = 0; part < 2; part++) {
      const mesh = this.fallback[part];
      const palette = part === 0 ? bottoms : tops;
      for (let i = 0; i < MAX_CROWD; i++) {
        const entry = palette[(i * (7 + part * 4)) % palette.length];
        mesh.setColorAt(i, typeof entry === 'number' ? color.setHex(entry) : color.set(entry));
      }
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  private placeFallback(walkers: readonly Walker[], fallen: readonly Fallen[]): void {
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
        if (part === 2) {
          for (let i = 0; i < MAX_CROWD; i++) mesh.setColorAt(i, color.setHex(PED_SKIN[(i * (7 + part * 4)) % PED_SKIN.length]));
        }
        this.fallback.push(mesh);
        this.group.add(mesh);
      }
      this.applyFallbackColors();
      onActiveCultureChanged(() => this.applyFallbackColors());
    } else if (this.resolveClothingPalettes().key !== this.activePaletteKey) {
      this.applyFallbackColors();
    }
    let n = 0;
    for (const w of walkers) {
      if (w.presence < 0.15 || n >= MAX_CROWD) continue;
      const baseMatrix = this.matrixFor(w);
      const worshipPose = w.worship && w.idle
        ? computeWorshipPose(w.worship.style, this.clock, w.worship.phase, HUMAN_HEIGHT)
        : null;
      const matrix = worshipPose ? this.applyWorshipPose(baseMatrix, worshipPose) : baseMatrix;
      for (const mesh of this.fallback) mesh.setMatrixAt(n, matrix);
      this.feet.setMatrixAt(n, baseMatrix);
      n++;
    }
    for (const f of fallen) {
      if (n >= MAX_CROWD) break;
      // No fall clip for the blocks: tipped over flat instead.
      const matrix = this.fallenMatrix(f, Math.PI / 2 * Math.max(0, Math.min(1, (f.fall - 0.6) / 0.6)));
      for (const mesh of this.fallback) mesh.setMatrixAt(n, matrix);
      this.feet.setMatrixAt(n, this.fallenShadow(f));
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
    for (const mesh of this.placards ?? []) mesh.count = 0;
    this.worshipProps.hide();
    this.feet.count = 0;
    this.blood.hide();
  }

  /** Washes the blood away (the town was cleared). */
  clearBlood(): void {
    this.blood.clear();
  }

  dispose(): void {
    this.disposeFallback();
    this.blood.dispose();
    for (const figure of this.figures) disposeFigure(figure);
    this.figures = [];
    this.feet.removeFromParent();
    this.feet.geometry.dispose();
    const material = this.feet.material as THREE.MeshBasicMaterial;
    material.map?.dispose();
    material.dispose();
    this.feet.dispose();
    for (const mesh of this.placards ?? []) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      const material = mesh.material as THREE.MeshStandardMaterial;
      material.map?.dispose();
      material.dispose();
      mesh.dispose();
    }
    this.placards = null;
    this.worshipProps.dispose();
  }
}
