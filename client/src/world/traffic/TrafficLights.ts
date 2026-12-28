import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { DX, DZ, isXAxis, rightOf, type Junction } from './RoadNetwork.js';
import { groundAt } from '../ground.js';
import { METRES_TO_WORLD } from '../PipeLayout.js';
import { hasTrafficSignals, type CultureEraRules } from '@cityzen/shared';
import { getActiveCulture, onActiveCultureChanged } from '../../cart/cultureRegistry.js';

export type Light = 'green' | 'yellow' | 'red';

const MIN_GREEN = 4;
const MAX_GREEN = 10;
const YELLOW = 1.6;
const ALL_RED = 0.9;

// Real-metre sizes on the same scale as the pipes and power poles: a 4.2 m signal
// post with a standard three-aspect head (300 mm lenses) bolted to its traffic side.
const M = METRES_TO_WORLD;
const POLE_HEIGHT = 4.2 * M;
const POLE_RADIUS_TOP = 0.08 * M;
const POLE_RADIUS_BASE = 0.1 * M;
const HEAD_W = 0.36 * M;
const HEAD_H = 1.0 * M;
const HEAD_D = 0.28 * M;
/** Centre of the head below the top of the post. */
const HEAD_DROP = 0.5 * M;
/** How far the head stands out from the post's centre, towards the traffic. */
const HEAD_OUT = 0.1 * M + HEAD_D / 2;
const LAMP_RADIUS = 0.11 * M;
const LAMP_SPACING = 0.31 * M;
const LAMP_COLORS: Record<Light, THREE.Color> = {
  red: new THREE.Color(0xff3b30),
  yellow: new THREE.Color(0xffc400),
  green: new THREE.Color(0x30d158),
};
const LAMP_OFF = new THREE.Color(0x2b2b2b);
const LAMP_ORDER: Light[] = ['red', 'yellow', 'green'];

/** Light shown to traffic entering a signalled junction on the given heading. */
export function signalFor(j: Junction, heading: number): Light {
  const axis = isXAxis(heading) ? 0 : 3;
  if (j.phase === axis) return 'green';
  if (j.phase === axis + 1) return 'yellow';
  return 'red';
}

/** Advance a signal's phase; extends green while traffic keeps coming and nobody waits across. */
function stepSignal(j: Junction, dt: number): boolean {
  j.timer += dt;
  const phase = j.phase;
  if (phase === 0 || phase === 3) {
    const here = j.queued[phase === 0 ? 0 : 1];
    const across = j.queued[phase === 0 ? 1 : 0];
    if (j.timer >= MIN_GREEN && across > 0 && (here === 0 || j.timer >= MAX_GREEN)) {
      j.phase++;
      j.timer = 0;
    }
  } else if (phase === 1 || phase === 4) {
    if (j.timer >= YELLOW) { j.phase++; j.timer = 0; }
  } else if (j.timer >= ALL_RED) {
    j.phase = (j.phase + 1) % 6;
    j.timer = 0;
  }
  return j.phase !== phase;
}

interface Head {
  junction: Junction;
  heading: number;
  lampIndex: number;
}

/** Signal timing plus the poles and lamps drawn at signalled junctions. */
export class TrafficLights {
  private group = new THREE.Group();
  private eraRules?: CultureEraRules;

  setEraRules(rules?: CultureEraRules): void {
    this.eraRules = rules;
    this.group.visible = hasTrafficSignals(rules);
  }
  private heads: Head[] = [];
  private lamps: THREE.InstancedMesh | null = null;
  private signals: Junction[] = [];

  constructor(private scene: THREE.Object3D) {
    this.group.name = 'traffic-lights';
    this.group.visible = hasTrafficSignals(getActiveCulture().rules);
    onActiveCultureChanged(active => {
      this.group.visible = hasTrafficSignals(active.rules);
    });
    scene.add(this.group);
  }

  rebuild(junctions: readonly Junction[]): void {
    this.clear();
    this.group.visible = hasTrafficSignals(this.eraRules ?? getActiveCulture().rules);
    this.signals = junctions.filter(j => j.control === 'signal');
    for (const j of this.signals) {
      for (let d = 0; d < 4; d++) {
        if (j.approaches & (1 << d)) this.heads.push({ junction: j, heading: d, lampIndex: this.heads.length * 3 });
      }
    }
    if (!this.heads.length) return;

    const count = this.heads.length;
    const poleMat = new THREE.MeshLambertMaterial({ color: 0x3d4247 });
    const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(POLE_RADIUS_TOP, POLE_RADIUS_BASE, POLE_HEIGHT, 6), poleMat, count);
    const housings = new THREE.InstancedMesh(new THREE.BoxGeometry(HEAD_W, HEAD_H, HEAD_D), poleMat, count);
    const lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(LAMP_RADIUS, 8, 6), new THREE.MeshBasicMaterial(), count * 3);
    poles.castShadow = true;
    housings.castShadow = true;

    const m = new THREE.Object3D();
    this.heads.forEach(({ junction: j, heading: d }, i) => {
      // The near-right corner of the junction as seen by approaching traffic.
      const r = rightOf(d);
      const entry = d === 0 ? j.minX : d === 2 ? j.maxX + 1 : d === 1 ? j.minZ : j.maxZ + 1;
      const side = r === 0 ? j.maxX + 1 : r === 2 ? j.minX : r === 1 ? j.maxZ + 1 : j.minZ;
      const cx = isXAxis(d) ? entry : side;
      const cz = isXAxis(d) ? side : entry;
      const px = (cx - DX[d] * 0.12 + DX[r] * 0.16) * CELL_SIZE;
      const pz = (cz - DZ[d] * 0.12 + DZ[r] * 0.16) * CELL_SIZE;

      const ground = groundAt(px / CELL_SIZE, pz / CELL_SIZE);
      m.rotation.set(0, 0, 0);
      m.position.set(px, ground + POLE_HEIGHT / 2, pz);
      m.updateMatrix();
      poles.setMatrixAt(i, m.matrix);

      const headY = ground + POLE_HEIGHT - HEAD_DROP;
      m.position.set(px - DX[d] * HEAD_OUT, headY, pz - DZ[d] * HEAD_OUT);
      m.rotation.set(0, isXAxis(d) ? Math.PI / 2 : 0, 0); // Its face towards the traffic.
      m.updateMatrix();
      housings.setMatrixAt(i, m.matrix);
      m.rotation.set(0, 0, 0);

      // Lamps face the oncoming cars, red on top, half proud of the head's face.
      const face = HEAD_OUT + HEAD_D / 2;
      for (let k = 0; k < 3; k++) {
        m.position.set(px - DX[d] * face, headY + (1 - k) * LAMP_SPACING, pz - DZ[d] * face);
        m.updateMatrix();
        lamps.setMatrixAt(i * 3 + k, m.matrix);
      }
    });

    this.group.add(poles, housings, lamps);
    this.lamps = lamps;
    this.paint();
  }

  update(dt: number): void {
    let changed = false;
    for (const j of this.signals) if (stepSignal(j, dt)) changed = true;
    if (changed) this.paint();
  }

  private paint(): void {
    const lamps = this.lamps;
    if (!lamps) return;
    for (const head of this.heads) {
      const light = signalFor(head.junction, head.heading);
      LAMP_ORDER.forEach((color, k) => {
        lamps.setColorAt(head.lampIndex + k, color === light ? LAMP_COLORS[color] : LAMP_OFF);
      });
    }
    if (lamps.instanceColor) lamps.instanceColor.needsUpdate = true;
  }

  clear(): void {
    for (const child of [...this.group.children]) {
      this.group.remove(child);
      if (child instanceof THREE.InstancedMesh) {
        child.geometry.dispose();
        (child.material as THREE.Material).dispose();
        child.dispose();
      }
    }
    this.heads = [];
    this.signals = [];
    this.lamps = null;
  }

  dispose(): void {
    this.clear();
    this.scene.remove(this.group);
  }
}
