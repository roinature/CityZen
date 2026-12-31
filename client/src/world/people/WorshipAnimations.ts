import * as THREE from 'three';
import type { WorshipStyle } from '@cityzen/shared';
import { HUMAN_HEIGHT } from '../HumanScale.js';
import type { Walker } from './Crowd.js';

/** Maximum simultaneous worship props of any single kind. */
const MAX_WORSHIP_PROPS = 64;

/** Procedural body pose applied on top of a believer's idle stance while worshipping. */
export interface WorshipPose {
  /** Downward vertical shift in world units (positive = lower, e.g. kneeling or prostrating). */
  dropY: number;
  /** Forward pitch angle in radians around the believer's local X axis (positive = bow forward). */
  pitchX: number;
  /** Gentle side-to-side sway angle in radians around local Z axis. */
  rollZ: number;
  /** Subtle yaw oscillation in radians. */
  yawDelta: number;
  /** Vertical prop motion in world units. */
  propBob: number;
  /** Continuous rotation angle (radians) for spinning props like prayer wheels. */
  propSpin: number;
  /** Whether to prefer a gentle head-nod clip (`Yes`) when the figure has one. */
  preferNodClip: boolean;
}

/** Smooth 0..1 hermite interpolation. */
function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Computes the cultural worshipping body animation for a believer at `clock` seconds
 * with personal `phase` in [0, 1).
 */
export function computeWorshipPose(
  style: WorshipStyle,
  clock: number,
  phase: number,
  height: number = HUMAN_HEIGHT,
): WorshipPose {
  const offset = phase * Math.PI * 2;
  switch (style) {
    case 'shuckling': {
      // Rhythmic forward-and-back prayer sway (~1.35 Hz) with periodic deeper bow every ~9.5s.
      const sway = 0.5 + 0.5 * Math.sin(clock * 8.4 + offset);
      const deepCycle = ((clock / 9.5 + phase) % 1 + 1) % 1;
      const deepBow = smoothstep(0.0, 0.14, deepCycle) * (1 - smoothstep(0.24, 0.42, deepCycle));
      return {
        dropY: sway * height * 0.018 + deepBow * height * 0.04,
        pitchX: 0.04 + sway * 0.19 + deepBow * 0.34,
        rollZ: Math.sin(clock * 2.1 + offset) * 0.03,
        yawDelta: 0,
        propBob: sway * height * 0.012,
        propSpin: 0,
        preferNodClip: true,
      };
    }

    case 'bowing': {
      // Reverent standing bow (rei): stand -> deep 40° bow -> hold -> rise -> brief head nod.
      const cycle = ((clock / 6.6 + phase) % 1 + 1) % 1;
      const bow = smoothstep(0.12, 0.30, cycle) * (1 - smoothstep(0.48, 0.68, cycle));
      const nod = smoothstep(0.76, 0.82, cycle) * (1 - smoothstep(0.84, 0.92, cycle));
      return {
        dropY: bow * height * 0.06,
        pitchX: bow * 0.70 + nod * 0.14,
        rollZ: 0,
        yawDelta: 0,
        propBob: bow * height * 0.02,
        propSpin: 0,
        preferNodClip: nod > 0.2,
      };
    }

    case 'prostration': {
      // Full rhythmic prostration cycle (~8s): stand -> drop low & bow onto mat -> hold -> rise.
      const cycle = ((clock / 8.0 + phase) % 1 + 1) % 1;
      const down = smoothstep(0.14, 0.36, cycle) * (1 - smoothstep(0.62, 0.86, cycle));
      const reach = smoothstep(0.02, 0.10, cycle) * (1 - smoothstep(0.10, 0.18, cycle));
      return {
        dropY: down * height * 0.42,
        pitchX: down * 1.22 - reach * 0.06,
        rollZ: 0,
        yawDelta: 0,
        propBob: 0,
        propSpin: 0,
        preferNodClip: false,
      };
    }

    case 'prayer-wheel': {
      // Steady meditative sway while continuously spinning a handheld prayer wheel.
      const sway = Math.sin(clock * 2.2 + offset);
      return {
        dropY: (0.5 + 0.5 * Math.cos(clock * 4.4 + offset)) * height * 0.015,
        pitchX: 0.08 + 0.05 * Math.sin(clock * 2.8 + offset),
        rollZ: sway * 0.045,
        yawDelta: sway * 0.06,
        propBob: Math.sin(clock * 5.2 + offset) * height * 0.01,
        propSpin: clock * 7.5 + offset,
        preferNodClip: true,
      };
    }

    case 'kneeling': {
      // Quiet kneeling prayer with bowed head and slow rise/kneel cycle (~15s).
      const cycle = ((clock / 15.0 + phase) % 1 + 1) % 1;
      const kneel = smoothstep(0.0, 0.12, cycle) * (1 - smoothstep(0.84, 0.96, cycle));
      const breath = Math.sin(clock * 1.6 + offset);
      return {
        dropY: kneel * height * 0.26,
        pitchX: kneel * (0.22 + 0.04 * breath) + (1 - kneel) * 0.06,
        rollZ: breath * 0.018,
        yawDelta: 0,
        propBob: breath * height * 0.008,
        propSpin: 0,
        preferNodClip: false,
      };
    }

    case 'orans': {
      // Classical standing invocation: upright gaze toward pediment alternating with reverent bow.
      const cycle = ((clock / 7.5 + phase) % 1 + 1) % 1;
      const bow = smoothstep(0.50, 0.66, cycle) * (1 - smoothstep(0.76, 0.92, cycle));
      const lift = smoothstep(0.08, 0.24, cycle) * (1 - smoothstep(0.38, 0.50, cycle));
      return {
        dropY: bow * height * 0.03,
        pitchX: bow * 0.32 - lift * 0.07,
        rollZ: Math.sin(clock * 1.4 + offset) * 0.025,
        yawDelta: 0,
        propBob: lift * height * 0.045,
        propSpin: 0,
        preferNodClip: false,
      };
    }

    case 'chanting': {
      // Synchronized communal chant: small personal phase offset so the whole group moves together.
      const beat = clock * 3.4 + phase * 0.55;
      const pulse = 0.5 + 0.5 * Math.sin(beat);
      const sway = Math.sin(beat * 0.5);
      return {
        dropY: pulse * height * 0.065,
        pitchX: 0.06 + pulse * 0.16,
        rollZ: sway * 0.06,
        yawDelta: sway * 0.05,
        propBob: (1 - pulse) * height * 0.04,
        propSpin: 0,
        preferNodClip: true,
      };
    }

    case 'contemplation':
    default: {
      const breath = Math.sin(clock * 1.1 + offset);
      return {
        dropY: 0,
        pitchX: 0.18 + breath * 0.04,
        rollZ: breath * 0.015,
        yawDelta: 0,
        propBob: 0,
        propSpin: 0,
        preferNodClip: false,
      };
    }
  }
}

interface PropMeshes {
  /** Prayer mat laid flat on the ground in front of a prostrating believer. */
  mats: THREE.InstancedMesh[];
  /** Votive candle (wax + glowing flame) for kneeling prayer. */
  candles: THREE.InstancedMesh[];
  /** Handheld spinning golden prayer wheel (handle + drum). */
  wheels: THREE.InstancedMesh[];
  /** Classical offering bowl / incense holder (bowl + ember). */
  offerings: THREE.InstancedMesh[];
  /** Ceremonial torch (staff + flame) for chanting. */
  torches: THREE.InstancedMesh[];
  /** Prayer shawl drape for shuckling. */
  shawls: THREE.InstancedMesh[];
}

function makeInstanced(geometry: THREE.BufferGeometry, material: THREE.Material, name: string): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, MAX_WORSHIP_PROPS);
  mesh.name = name;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.count = 0;
  return mesh;
}

function createPropMeshes(): PropMeshes {
  const h = HUMAN_HEIGHT;

  // 1. Woven prayer mat on the ground ahead of the believer
  const matBase = makeInstanced(
    new THREE.BoxGeometry(h * 0.42, h * 0.014, h * 0.72).translate(0, h * 0.007, h * 0.36),
    new THREE.MeshStandardMaterial({ color: 0x8e2430, roughness: 0.92 }),
    'worship-mat-base',
  );
  const matTrim = makeInstanced(
    new THREE.BoxGeometry(h * 0.34, h * 0.016, h * 0.62).translate(0, h * 0.008, h * 0.36),
    new THREE.MeshStandardMaterial({ color: 0xd4a24c, roughness: 0.85 }),
    'worship-mat-trim',
  );

  // 2. Votive candle + warm flame
  const candleWax = makeInstanced(
    new THREE.CylinderGeometry(h * 0.018, h * 0.02, h * 0.14, 6).translate(0, h * 0.56, h * 0.24),
    new THREE.MeshStandardMaterial({ color: 0xf7f1e1, roughness: 0.7 }),
    'worship-candle-wax',
  );
  const candleFlame = makeInstanced(
    new THREE.ConeGeometry(h * 0.016, h * 0.048, 5).translate(0, h * 0.65, h * 0.24),
    new THREE.MeshBasicMaterial({ color: 0xffc857 }),
    'worship-candle-flame',
  );

  // 3. Handheld prayer wheel (wooden handle + spinning gold drum)
  const wheelHandle = makeInstanced(
    new THREE.CylinderGeometry(h * 0.012, h * 0.012, h * 0.14, 5).translate(-h * 0.16, h * 0.58, h * 0.16),
    new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.85 }),
    'worship-wheel-handle',
  );
  const wheelDrum = makeInstanced(
    new THREE.CylinderGeometry(h * 0.042, h * 0.042, h * 0.09, 8),
    new THREE.MeshStandardMaterial({ color: 0xd9a838, roughness: 0.35, metalness: 0.6 }),
    'worship-wheel-drum',
  );

  // 4. Classical bronze offering / incense bowl + glowing ember
  const bowl = makeInstanced(
    new THREE.CylinderGeometry(h * 0.085, h * 0.048, h * 0.055, 8).translate(0, h * 0.60, h * 0.24),
    new THREE.MeshStandardMaterial({ color: 0x9c7238, roughness: 0.45, metalness: 0.5 }),
    'worship-offering-bowl',
  );
  const ember = makeInstanced(
    new THREE.SphereGeometry(h * 0.032, 6, 5).translate(0, h * 0.64, h * 0.24),
    new THREE.MeshBasicMaterial({ color: 0xff8c38 }),
    'worship-offering-ember',
  );

  // 5. Ceremonial torch (staff + flame)
  const torchStaff = makeInstanced(
    new THREE.CylinderGeometry(h * 0.016, h * 0.014, h * 0.72, 6).translate(-h * 0.18, h * 0.68, h * 0.14),
    new THREE.MeshStandardMaterial({ color: 0x5c3d22, roughness: 0.9 }),
    'worship-torch-staff',
  );
  const torchFlame = makeInstanced(
    new THREE.ConeGeometry(h * 0.04, h * 0.11, 6).translate(-h * 0.18, h * 1.08, h * 0.14),
    new THREE.MeshBasicMaterial({ color: 0xff9f2e }),
    'worship-torch-flame',
  );

  // 6. Prayer shawl (tallit) shoulder drape
  const shawlCloth = makeInstanced(
    new THREE.BoxGeometry(h * 0.29, h * 0.16, h * 0.15).translate(0, h * 0.72, 0),
    new THREE.MeshStandardMaterial({ color: 0xf4f1e6, roughness: 0.85 }),
    'worship-shawl-cloth',
  );
  const shawlStripe = makeInstanced(
    new THREE.BoxGeometry(h * 0.30, h * 0.028, h * 0.156).translate(0, h * 0.67, 0),
    new THREE.MeshStandardMaterial({ color: 0x255399, roughness: 0.8 }),
    'worship-shawl-stripe',
  );

  return {
    mats: [matBase, matTrim],
    candles: [candleWax, candleFlame],
    wheels: [wheelHandle, wheelDrum],
    offerings: [bowl, ember],
    torches: [torchStaff, torchFlame],
    shawls: [shawlCloth, shawlStripe],
  };
}

/**
 * Draws instanced cultural worship props (prayer mats, candles, prayer wheels,
 * offering bowls, torches, prayer shawls) lazily once believers start worshipping.
 */
export class WorshipPropsRenderer {
  readonly group = new THREE.Group();
  private props: PropMeshes | null = null;
  private work = new THREE.Matrix4();
  private extra = new THREE.Matrix4();

  constructor() {
    this.group.name = 'crowd-worship-props';
  }

  update(
    clock: number,
    walkers: readonly Walker[],
    baseMatrixFor: (w: Walker) => THREE.Matrix4,
    posedMatrixFor: (w: Walker, pose: WorshipPose) => THREE.Matrix4,
  ): void {
    const anyWorship = walkers.some(w => w.worship && w.idle && w.presence >= 0.5);
    if (!this.props) {
      if (!anyWorship) return;
      this.props = createPropMeshes();
      const all = [
        ...this.props.mats,
        ...this.props.candles,
        ...this.props.wheels,
        ...this.props.offerings,
        ...this.props.torches,
        ...this.props.shawls,
      ];
      this.group.add(...all);
    }

    let nMat = 0, nCandle = 0, nWheel = 0, nOffering = 0, nTorch = 0, nShawl = 0;
    const h = HUMAN_HEIGHT;

    for (const w of walkers) {
      if (!w.worship || !w.idle || w.presence < 0.5) continue;
      const pose = computeWorshipPose(w.worship.style, clock, w.worship.phase, h);

      switch (w.worship.style) {
        case 'prostration': {
          if (nMat >= MAX_WORSHIP_PROPS) break;
          // Prayer mat stays flat on the ground ahead of the believer.
          const groundMat = baseMatrixFor(w);
          for (const m of this.props.mats) m.setMatrixAt(nMat, groundMat);
          nMat++;
          break;
        }
        case 'kneeling': {
          if (nCandle >= MAX_WORSHIP_PROPS) break;
          this.work.copy(baseMatrixFor(w));
          this.work.multiply(this.extra.makeTranslation(0, -pose.dropY + pose.propBob, 0));
          for (const m of this.props.candles) m.setMatrixAt(nCandle, this.work);
          nCandle++;
          break;
        }
        case 'prayer-wheel': {
          if (nWheel >= MAX_WORSHIP_PROPS) break;
          const mBase = posedMatrixFor(w, pose);
          this.props.wheels[0].setMatrixAt(nWheel, mBase);
          this.work.copy(mBase);
          this.work.multiply(this.extra.makeTranslation(-h * 0.16, h * 0.68 + pose.propBob, h * 0.16));
          this.work.multiply(this.extra.makeRotationY(pose.propSpin));
          this.props.wheels[1].setMatrixAt(nWheel, this.work);
          nWheel++;
          break;
        }
        case 'orans':
        case 'bowing': {
          if (nOffering >= MAX_WORSHIP_PROPS) break;
          this.work.copy(posedMatrixFor(w, pose));
          this.work.multiply(this.extra.makeTranslation(0, pose.propBob, 0));
          for (const m of this.props.offerings) m.setMatrixAt(nOffering, this.work);
          nOffering++;
          break;
        }
        case 'chanting': {
          if (nTorch >= MAX_WORSHIP_PROPS) break;
          this.work.copy(posedMatrixFor(w, pose));
          this.work.multiply(this.extra.makeTranslation(0, pose.propBob, 0));
          for (const m of this.props.torches) m.setMatrixAt(nTorch, this.work);
          nTorch++;
          break;
        }
        case 'shuckling': {
          if (nShawl >= MAX_WORSHIP_PROPS) break;
          const mPose = posedMatrixFor(w, pose);
          for (const m of this.props.shawls) m.setMatrixAt(nShawl, mPose);
          nShawl++;
          break;
        }
        case 'contemplation':
        default:
          break;
      }
    }

    const sync = (meshes: THREE.InstancedMesh[], count: number) => {
      for (const mesh of meshes) {
        mesh.count = count;
        if (count > 0) mesh.instanceMatrix.needsUpdate = true;
      }
    };
    sync(this.props.mats, nMat);
    sync(this.props.candles, nCandle);
    sync(this.props.wheels, nWheel);
    sync(this.props.offerings, nOffering);
    sync(this.props.torches, nTorch);
    sync(this.props.shawls, nShawl);
  }

  hide(): void {
    if (!this.props) return;
    for (const list of Object.values(this.props) as THREE.InstancedMesh[][]) {
      for (const mesh of list) mesh.count = 0;
    }
  }

  dispose(): void {
    if (!this.props) return;
    for (const list of Object.values(this.props) as THREE.InstancedMesh[][]) {
      for (const mesh of list) {
        mesh.removeFromParent();
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
        mesh.dispose();
      }
    }
    this.props = null;
  }
}
