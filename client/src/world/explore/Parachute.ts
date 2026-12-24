import * as THREE from 'three';
import { EXPLORE_HUMAN_HEIGHT } from '../HumanScale.js';

/** Brief freefall drop right after bailing out of a plane, before the canopy pops open. */
export const PARACHUTE_FREEFALL_SECONDS = 0.45;
/** Duration of the canopy inflation pop animation. */
export const PARACHUTE_DEPLOY_SECONDS = 0.45;
/** Steady vertical descent speed under an open canopy (cells/s). */
export const PARACHUTE_DESCENT_SPEED = 0.36;
/** Forward horizontal glide speed under an open canopy (cells/s). */
export const PARACHUTE_GLIDE_SPEED = 0.62;
/** Minimum altitude above ground (cells) required to bail out with a parachute. */
export const PARACHUTE_MIN_BAILOUT_ALTITUDE = 0.35;

/**
 * 3D segmented ram-air/dome parachute canopy + suspension lines attached above
 * the explorer's shoulders while descending from a plane.
 */
export class ParachuteCanopy {
  readonly group = new THREE.Group();
  private pivot = new THREE.Group();
  private geometries: THREE.BufferGeometry[] = [];
  private materials: THREE.Material[] = [];

  constructor() {
    this.group.name = 'parachute-canopy';
    // Anchor at the explorer's shoulders so canopy tilts naturally above the harness.
    this.pivot.position.y = EXPLORE_HUMAN_HEIGHT * 0.84;
    this.group.add(this.pivot);

    const canopyY = EXPLORE_HUMAN_HEIGHT * 1.95;
    const span = EXPLORE_HUMAN_HEIGHT * 2.5;
    const chord = EXPLORE_HUMAN_HEIGHT * 1.05;
    const archDrop = EXPLORE_HUMAN_HEIGHT * 0.42;

    const palette = [0xe85a1b, 0xf7f7f5, 0x1e3f6e, 0xf7f7f5, 0xe85a1b, 0xf7f7f5, 0x1e3f6e];
    const cellCount = palette.length;
    const cellMat = new Map<number, THREE.MeshStandardMaterial>();
    const getMat = (color: number) => {
      let m = cellMat.get(color);
      if (!m) {
        m = new THREE.MeshStandardMaterial({ color, roughness: 0.68, metalness: 0.02, side: THREE.DoubleSide });
        cellMat.set(color, m);
        this.materials.push(m);
      }
      return m;
    };

    const panelGeom = new THREE.BoxGeometry(chord, EXPLORE_HUMAN_HEIGHT * 0.15, span / cellCount * 1.04);
    this.geometries.push(panelGeom);

    for (let i = 0; i < cellCount; i++) {
      const t = (i + 0.5) / cellCount * 2 - 1;
      const z = t * (span * 0.5);
      const y = canopyY - archDrop * t * t;
      const tiltX = -Math.atan2(2 * archDrop * t, span * 0.5);
      const cell = new THREE.Mesh(panelGeom, getMat(palette[i]));
      cell.position.set(0, y, z);
      cell.rotation.x = tiltX;
      cell.castShadow = true;
      this.pivot.add(cell);
    }

    // Suspension lines converging from canopy tips & center cells down to left/right risers.
    const lineMat = new THREE.LineBasicMaterial({ color: 0x262b33 });
    this.materials.push(lineMat);
    const linePoints: number[] = [];
    const anchorOffsets = [-0.92, -0.52, -0.15, 0.15, 0.52, 0.92];
    for (const t of anchorOffsets) {
      const z = t * (span * 0.5);
      const y = canopyY - archDrop * t * t - EXPLORE_HUMAN_HEIGHT * 0.06;
      const riserZ = Math.sign(t) * EXPLORE_HUMAN_HEIGHT * 0.14;
      for (const xOff of [-chord * 0.36, chord * 0.36]) {
        linePoints.push(0, 0, riserZ, xOff, y, z);
      }
    }
    const linesGeom = new THREE.BufferGeometry();
    linesGeom.setAttribute('position', new THREE.Float32BufferAttribute(linePoints, 3));
    this.geometries.push(linesGeom);
    this.pivot.add(new THREE.LineSegments(linesGeom, lineMat));

    this.group.visible = false;
  }

  /**
   * Update canopy inflation and sway.
   * @param deploy 0 (packed) to 1 (fully open).
   * @param swayRoll Bank angle in radians.
   * @param swayPitch Pitch angle in radians.
   */
  update(deploy: number, swayRoll: number, swayPitch: number): void {
    if (deploy <= 0.001) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;
    const clamped = Math.max(0, Math.min(1, deploy));
    const pop = clamped < 0.8
      ? (clamped / 0.8) * 1.07
      : 1.07 - 0.07 * ((clamped - 0.8) / 0.2);
    const s = Math.max(0.05, pop);
    this.pivot.scale.set(s, 0.35 + 0.65 * Math.min(1, clamped * 1.2), s);
    this.pivot.rotation.x = swayRoll;
    this.pivot.rotation.z = swayPitch;
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}
