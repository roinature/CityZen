import * as THREE from 'three';
import { EXPLORE_HUMAN_HEIGHT } from '../HumanScale.js';

/** Duration of the parafoil canopy inflation animation once the player pulls the ripcord (Space). */
export const PARACHUTE_DEPLOY_SECONDS = 0.55;
/** Terminal vertical fall speed in freefall (cells/s). */
export const PARACHUTE_FREEFALL_TERMINAL = 1.65;
/** Horizontal tracking speed in freefall (cells/s). */
export const PARACHUTE_FREEFALL_TRACK_SPEED = 0.58;
/** Steady vertical descent speed under an open ram-air canopy (cells/s). */
export const PARACHUTE_DESCENT_SPEED = 0.34;
/** Forward horizontal glide speed under an open ram-air canopy (cells/s). */
export const PARACHUTE_GLIDE_SPEED = 0.66;
/** Minimum altitude above ground (cells) required to bail out of a flying plane. */
export const PARACHUTE_MIN_BAILOUT_ALTITUDE = 0.35;

/**
 * Builds one lofted, puffed ram-air airfoil cell with curved upper/lower camber,
 * a rounded open nose intake, and a tapered trailing edge.
 * Local axes: +X forward (nose), +Y up, +Z spanwise.
 */
function buildAirfoilCellGeometry(chord: number, width: number, thickness: number): THREE.BufferGeometry {
  // Normalized airfoil station u in [0..1] from nose (+chord/2) to tail (-chord/2).
  const stations = [
    { u: 0.00, top: 0.30, bot: -0.26 },
    { u: 0.06, top: 0.72, bot: -0.34 },
    { u: 0.16, top: 0.96, bot: -0.26 },
    { u: 0.30, top: 1.00, bot: -0.14 },
    { u: 0.50, top: 0.84, bot: -0.06 },
    { u: 0.72, top: 0.52, bot: -0.04 },
    { u: 0.90, top: 0.22, bot: -0.10 },
    { u: 1.00, top: 0.02, bot: -0.16 }, // Slight trailing-edge brake flare
  ];
  // 5 spanwise slices across the cell so the middle puffs up naturally between ribs!
  const slices = [-0.5, -0.32, 0, 0.32, 0.5];
  const puff = [0.76, 0.95, 1.06, 0.95, 0.76];

  const positions: number[] = [];
  const indices: number[] = [];
  const ringPts = stations.length * 2; // top stations 0..N-1 then bottom N-1..0

  for (let s = 0; s < slices.length; s++) {
    const z = slices[s] * width;
    const p = puff[s];
    for (let i = 0; i < stations.length; i++) {
      const st = stations[i];
      const x = (0.5 - st.u) * chord;
      positions.push(x, st.top * thickness * p, z);
    }
    for (let i = stations.length - 1; i >= 0; i--) {
      const st = stations[i];
      const x = (0.5 - st.u) * chord;
      positions.push(x, st.bot * thickness * p, z);
    }
  }

  for (let s = 0; s < slices.length - 1; s++) {
    const r0 = s * ringPts;
    const r1 = (s + 1) * ringPts;
    for (let k = 0; k < ringPts; k++) {
      const kn = (k + 1) % ringPts;
      const a = r0 + k, b = r0 + kn, c = r1 + kn, d = r1 + k;
      indices.push(a, b, c, a, c, d);
    }
  }

  // Close left/right rib walls so there are zero holes between cells.
  for (const [sliceIdx, flip] of [[0, true], [slices.length - 1, false]] as const) {
    const base = sliceIdx * ringPts;
    for (let i = 0; i < stations.length - 1; i++) {
      const t0 = base + i;
      const t1 = base + i + 1;
      const b1 = base + ringPts - 2 - i;
      const b0 = base + ringPts - 1 - i;
      if (flip) indices.push(t0, b0, b1, t0, b1, t1);
      else indices.push(t0, t1, b1, t0, b1, b0);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * High-detail 9-cell curved ram-air skydiving parafoil wing with open nose air intakes,
 * anhedral arch, wingtip stabilizers, cascaded A/B/C/D suspension lines, shoulder risers,
 * yellow steering toggles, and a back-mounted skydiving container rig.
 */
export class ParachuteCanopy {
  readonly group = new THREE.Group();
  readonly rigGroup = new THREE.Group();
  private canopyPivot = new THREE.Group();
  private packFlap: THREE.Mesh;
  private geometries: THREE.BufferGeometry[] = [];
  private materials: THREE.Material[] = [];

  constructor() {
    this.group.name = 'parachute-canopy';
    const H = EXPLORE_HUMAN_HEIGHT;

    // 1. Skydiving backpack container rig + harness straps (worn on player's back in both freefall & canopy).
    this.rigGroup.name = 'skydiving-rig';
    const packMat = new THREE.MeshStandardMaterial({ color: 0x1d2430, roughness: 0.72, metalness: 0.08 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xd93829, roughness: 0.6 });
    const strapMat = new THREE.MeshStandardMaterial({ color: 0x2a313d, roughness: 0.85 });
    const toggleMat = new THREE.MeshStandardMaterial({ color: 0xf4c430, roughness: 0.45 });
    this.materials.push(packMat, trimMat, strapMat, toggleMat);

    const containerGeom = new THREE.BoxGeometry(H * 0.085, H * 0.25, H * 0.155);
    const flapGeom = new THREE.BoxGeometry(H * 0.025, H * 0.18, H * 0.125);
    const strapGeom = new THREE.BoxGeometry(H * 0.14, H * 0.24, H * 0.028);
    this.geometries.push(containerGeom, flapGeom, strapGeom);

    const container = new THREE.Mesh(containerGeom, packMat);
    container.position.set(-H * 0.095, H * 0.66, 0);
    container.castShadow = true;
    this.packFlap = new THREE.Mesh(flapGeom, trimMat);
    this.packFlap.position.set(-H * 0.135, H * 0.66, 0);
    this.rigGroup.add(container, this.packFlap);

    for (const side of [-1, 1]) {
      const strap = new THREE.Mesh(strapGeom, strapMat);
      strap.position.set(-H * 0.02, H * 0.68, side * H * 0.10);
      this.rigGroup.add(strap);
    }
    this.rigGroup.visible = false;
    this.group.add(this.rigGroup);

    // 2. Curved 9-cell ram-air parafoil canopy anchored above the shoulders.
    this.canopyPivot.position.set(0, H * 0.86, 0);
    this.group.add(this.canopyPivot);

    const canopyY = H * 2.15;
    const span = H * 3.1;
    const chord = H * 1.18;
    const thickness = H * 0.22;
    const archDrop = H * 0.52;

    const palette = [
      0x172b4d, // Left tip: deep navy
      0xd93829, // Crimson
      0xf5f7fa, // White
      0xd93829, // Crimson
      0xf5f7fa, // Center: crisp white
      0xd93829, // Crimson
      0xf5f7fa, // White
      0xd93829, // Crimson
      0x172b4d, // Right tip: deep navy
    ];
    const cellCount = palette.length;
    const cellWidth = span / cellCount;
    const cellGeom = buildAirfoilCellGeometry(chord, cellWidth * 1.01, thickness);
    const intakeGeom = new THREE.BoxGeometry(H * 0.04, thickness * 0.62, cellWidth * 0.72);
    const stabGeom = new THREE.BoxGeometry(chord * 0.72, H * 0.16, H * 0.02);
    const riserGeom = new THREE.BoxGeometry(H * 0.032, H * 0.42, H * 0.022);
    const toggleGeom = new THREE.TorusGeometry(H * 0.032, H * 0.009, 6, 12);
    this.geometries.push(cellGeom, intakeGeom, stabGeom, riserGeom, toggleGeom);

    const intakeMat = new THREE.MeshStandardMaterial({ color: 0x0c1118, roughness: 0.95 });
    const stabMat = new THREE.MeshStandardMaterial({ color: 0x172b4d, roughness: 0.62, side: THREE.DoubleSide });
    this.materials.push(intakeMat, stabMat);

    const matByColor = new Map<number, THREE.MeshStandardMaterial>();
    const getMat = (color: number) => {
      let m = matByColor.get(color);
      if (!m) {
        m = new THREE.MeshStandardMaterial({ color, roughness: 0.52, metalness: 0.04, side: THREE.DoubleSide });
        matByColor.set(color, m);
        this.materials.push(m);
      }
      return m;
    };

    const linePoints: number[] = [];
    const riserTopY = H * 0.42;
    const riserZ = H * 0.14;

    for (let i = 0; i < cellCount; i++) {
      const t = ((i + 0.5) / cellCount) * 2 - 1; // -1..+1
      // Elliptical chord taper toward the wingtips for a modern skydiving canopy silhouette.
      const chordScale = 1 - 0.18 * t * t;
      const z = t * (span * 0.5);
      const y = canopyY - archDrop * t * t;
      const tiltX = -Math.atan2(2 * archDrop * t, span * 0.5);

      const cell = new THREE.Mesh(cellGeom, getMat(palette[i]));
      cell.position.set(0, y, z);
      cell.scale.set(chordScale, 1 - 0.15 * t * t, 1);
      cell.rotation.x = tiltX;
      cell.castShadow = true;
      this.canopyPivot.add(cell);

      // Dark recessed nose air-intake vent on the leading edge of each ram-air cell.
      const intake = new THREE.Mesh(intakeGeom, intakeMat);
      intake.position.set(chord * 0.48 * chordScale, y + thickness * 0.04, z);
      intake.rotation.x = tiltX;
      this.canopyPivot.add(intake);

      // Cascaded A/B/C/D suspension lines converging from each cell's underside into the left/right risers.
      const side = z < 0 ? -1 : 1;
      const rz = side * riserZ;
      for (const [xFrac, riserX] of [[0.34, 0.04], [0.06, 0.02], [-0.22, -0.02], [-0.42, -0.04]] as const) {
        const ax = chord * xFrac * chordScale;
        const ay = y - thickness * 0.18;
        const midX = THREE.MathUtils.lerp(H * riserX, ax, 0.52);
        const midY = THREE.MathUtils.lerp(riserTopY, ay, 0.52);
        const midZ = THREE.MathUtils.lerp(rz, z, 0.48);
        linePoints.push(
          H * riserX, riserTopY, rz, midX, midY, midZ,
          midX, midY, midZ, ax, ay, z,
        );
      }
    }

    // Wingtip stabilizer fins hanging cleanly off both tips.
    for (const side of [-1, 1]) {
      const tipY = canopyY - archDrop - H * 0.06;
      const stab = new THREE.Mesh(stabGeom, stabMat);
      stab.position.set(-H * 0.05, tipY, side * (span * 0.5 + H * 0.01));
      stab.rotation.x = -side * 0.18;
      stab.castShadow = true;
      this.canopyPivot.add(stab);
    }

    // Left & right webbing risers + yellow steering toggles at hand height.
    for (const side of [-1, 1]) {
      for (const rx of [-0.03, 0.03]) {
        const riser = new THREE.Mesh(riserGeom, strapMat);
        riser.position.set(H * rx, riserTopY * 0.5, side * riserZ);
        this.canopyPivot.add(riser);
      }
      const toggle = new THREE.Mesh(toggleGeom, toggleMat);
      toggle.position.set(H * 0.03, H * 0.18, side * (riserZ + H * 0.02));
      toggle.rotation.y = Math.PI / 2;
      this.canopyPivot.add(toggle);
    }

    const lineMat = new THREE.LineBasicMaterial({ color: 0x242a34, transparent: true, opacity: 0.85 });
    this.materials.push(lineMat);
    const linesGeom = new THREE.BufferGeometry();
    linesGeom.setAttribute('position', new THREE.Float32BufferAttribute(linePoints, 3));
    this.geometries.push(linesGeom);
    this.canopyPivot.add(new THREE.LineSegments(linesGeom, lineMat));

    this.canopyPivot.visible = false;
    this.group.visible = false;
  }

  /**
   * Update skydiving rig & canopy inflation.
   * @param active True during freefall or under canopy.
   * @param deploy 0 (freefall, packed in rig) to 1 (fully inflated ram-air parafoil).
   * @param swayRoll Bank angle in radians.
   * @param swayPitch Pitch angle in radians.
   * @param freefallTilt Horizontal body pitch when in freefall so the backpack stays on the player's back.
   */
  update(active: boolean, deploy: number, swayRoll: number, swayPitch: number, freefallTilt = 0): void {
    this.group.visible = active;
    this.rigGroup.visible = active;
    if (!active) {
      this.canopyPivot.visible = false;
      return;
    }

    // Rotate the backpack rig with the explorer's body during horizontal freefall!
    this.rigGroup.rotation.z = freefallTilt;
    this.rigGroup.position.set(
      freefallTilt !== 0 ? EXPLORE_HUMAN_HEIGHT * 0.42 : 0,
      freefallTilt !== 0 ? EXPLORE_HUMAN_HEIGHT * 0.50 : 0,
      0,
    );
    // Pack flap sits flush while closed in freefall and opens once the canopy deploys.
    this.packFlap.visible = deploy < 0.15;

    if (deploy <= 0.001) {
      this.canopyPivot.visible = false;
      return;
    }
    this.canopyPivot.visible = true;
    const clamped = Math.max(0, Math.min(1, deploy));
    const pop = clamped < 0.82
      ? (clamped / 0.82) * 1.06
      : 1.06 - 0.06 * ((clamped - 0.82) / 0.18);
    const sx = Math.max(0.08, pop);
    const sy = 0.25 + 0.75 * Math.min(1, clamped * 1.25);
    this.canopyPivot.scale.set(sx, sy, sx);
    this.canopyPivot.rotation.x = swayRoll;
    this.canopyPivot.rotation.z = swayPitch;
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}
