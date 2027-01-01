import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { DX, DZ, isXAxis, rightOf, type Junction } from './RoadNetwork.js';
import { getGround, groundAt, withGround } from '../ground.js';
import { InstanceDetail } from '../DetailLevels.js';
import { loadStreetModel, streetModel } from '../StreetModels.js';
import { SIGNALS, farSignal, figureGeometry, lampGeometry, type SignalId } from './signalModels.js';
import { METRES_TO_WORLD } from '../PipeLayout.js';
import { eraConstructionLook, hasTrafficSignals, type CultureEraRules } from '@cityzen/shared';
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

/** Seconds into a green that people still step out onto a signalled crossing. */
const PEDESTRIAN_START_WINDOW = 3;

/** What a signalled junction shows people crossing along the x axis, or along z. */
export function walkSignal(j: Junction, walkAlongX: boolean): 'walk' | 'wait' {
  return j.phase === (walkAlongX ? 0 : 3) && j.timer < PEDESTRIAN_START_WINDOW ? 'walk' : 'wait';
}

/** An approach to a signalled junction. */
interface Head {
  junction: Junction;
  heading: number;
}

/** One lamp of a drawn mesh, and when it is lit. */
interface Lamp {
  mesh: THREE.InstancedMesh;
  index: number;
  color: Light;
  lit(): boolean;
}

/** Share of the view's height a signal spans when it changes to its plain copy. */
const PLAIN_AT = [0.07];
/** A mast arm is larger than life, to hang over its lane. */
const SIGNAL_SCALE: Record<SignalId, number> = { 'signal-arm': 1.25, 'signal-post': 1, 'signal-walk': 1 };
const SIGNAL_IDS = Object.keys(SIGNAL_SCALE) as SignalId[];

/** The corner where the road of an approach meets the junction, on its right or its left. The junction may be wider than the road. */
function cornerOf({ junction: j, heading: d }: Head, side: 'right' | 'left'): [x: number, z: number] {
  const r = (rightOf(d) + (side === 'left' ? 2 : 0)) % 4;
  const entry = d === 0 ? j.minX : d === 2 ? j.maxX + 1 : d === 1 ? j.minZ : j.maxZ + 1;
  const [first, last] = j.mouths?.[d] ?? (isXAxis(d) ? [j.minZ, j.maxZ] : [j.minX, j.maxX]);
  const edge = r < 2 ? last + 1 : first;
  return isXAxis(d) ? [entry, edge] : [edge, entry];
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
  private lamps: Lamp[] = [];
  private signals: Junction[] = [];
  private detail = new InstanceDetail(4.4 * M);
  private poles: THREE.InstancedMesh[] = [];
  /** The ground of this town, kept for models that load while another is on screen. */
  private ground = getGround();
  private loading = false;
  private modern = false;
  private disposed = false;
  private stopListening: () => void;

  constructor(private scene: THREE.Object3D) {
    this.group.name = 'traffic-lights';
    this.group.visible = hasTrafficSignals(getActiveCulture().rules);
    this.stopListening = onActiveCultureChanged(active => {
      this.group.visible = hasTrafficSignals(active.rules);
      if (this.heads.length && this.isModern() !== this.modern) withGround(this.ground, () => this.draw());
    });
    scene.add(this.group);
  }

  private isModern(): boolean {
    return eraConstructionLook(getActiveCulture()).site === 'modern';
  }

  rebuild(junctions: readonly Junction[]): void {
    this.clear();
    this.ground = getGround();
    this.group.visible = hasTrafficSignals(this.eraRules ?? getActiveCulture().rules);
    this.signals = junctions.filter(j => j.control === 'signal');
    for (const j of this.signals) {
      for (let d = 0; d < 4; d++) {
        if (j.approaches & (1 << d)) this.heads.push({ junction: j, heading: d });
      }
    }
    if (this.heads.length) this.draw();
  }

  private draw(): void {
    this.erase();
    this.modern = this.isModern();
    if (this.modern && SIGNAL_IDS.every(streetModel)) this.drawModels();
    else {
      this.drawPlain();
      if (this.modern && !this.loading) {
        this.loading = true;
        Promise.all(SIGNAL_IDS.map(loadStreetModel)).then(() => {
          // Draws the latest junctions, even if the roads changed while loading.
          if (!this.disposed && this.heads.length) withGround(this.ground, () => this.draw());
        }).catch(error => console.warn('Traffic light models unavailable; keeping the plain ones.', error))
          .finally(() => { this.loading = false; });
      }
    }
    this.paint();
  }

  /** The user's signal models, with working lamps over the painted ones. */
  private drawModels(): void {
    const placed: Record<SignalId, Array<Head & { x: number; z: number; to: number }>> = { 'signal-arm': [], 'signal-post': [], 'signal-walk': [] };
    for (const head of this.heads) {
      const { junction: j, heading: d } = head, r = rightOf(d);
      const large = j.maxX > j.minX || j.maxZ > j.minZ;
      const [x, z] = cornerOf(head, 'right'), [lx, lz] = cornerOf(head, 'left');
      // Back from the corner itself, where the post with the street names stands.
      placed[large ? 'signal-arm' : 'signal-post'].push({ ...head, to: d, x: x - DX[d] * 0.24 + DX[r] * 0.12, z: z - DZ[d] * 0.24 + DZ[r] * 0.12 });
      // On the far side for people crossing from the right, and facing them.
      placed['signal-walk'].push({ ...head, to: (r + 2) % 4, x: lx - DX[d] * 0.24 - DX[r] * 0.1, z: lz - DZ[d] * 0.24 - DZ[r] * 0.1 });
    }
    const root = new THREE.Object3D(), local = new THREE.Object3D(), matrix = new THREE.Matrix4();
    const meshFor = (geometry: THREE.BufferGeometry, count: number, vertexColors = false) => {
      const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial({ vertexColors }), count);
      this.group.add(mesh);
      return mesh;
    };
    for (const id of SIGNAL_IDS) {
      const at = placed[id];
      if (!at.length) continue;
      const spec = SIGNALS[id], { geometry, material } = streetModel(id)!;
      const poles = new THREE.InstancedMesh(geometry, material, at.length);
      poles.name = id;
      poles.castShadow = true;
      poles.userData.shared = true;
      const lenses = spec.lenses.length ? meshFor(lampGeometry(), at.length * spec.lenses.length) : null;
      const figures = spec.figures.map(figure => meshFor(figureGeometry(figure.walking), at.length, true));
      at.forEach(({ junction, x, z, to }, i) => {
        // Turned to face whoever it is for, with its pole, not its middle, on the spot.
        root.position.set(x * CELL_SIZE, groundAt(x, z), z * CELL_SIZE);
        root.rotation.y = Math.atan2(-DX[to], -DZ[to]);
        root.scale.setScalar(SIGNAL_SCALE[id] * M);
        root.updateMatrix();
        root.matrix.multiply(matrix.makeTranslation(-spec.pole[0], 0, -spec.pole[1]));
        poles.setMatrixAt(i, root.matrix);
        spec.lenses.forEach(({ x: lx, y, z: lz, radius, color }, k) => {
          local.position.set(lx, y, lz);
          local.scale.set(radius, radius, 0.03);
          local.updateMatrix();
          const index = i * spec.lenses.length + k;
          lenses!.setMatrixAt(index, matrix.multiplyMatrices(root.matrix, local.matrix));
          this.lamps.push({ mesh: lenses!, index, color, lit: () => signalFor(junction, to) === color });
        });
        spec.figures.forEach(({ x: lx, y, z: lz, w, h, walking }, k) => {
          local.position.set(lx, y, lz);
          local.scale.set(w, h, 1);
          local.updateMatrix();
          figures[k].setMatrixAt(i, matrix.multiplyMatrices(root.matrix, local.matrix));
          this.lamps.push({ mesh: figures[k], index: i, color: walking ? 'green' : 'red',
            lit: () => (walkSignal(junction, isXAxis(to)) === 'walk') === walking });
        });
      });
      this.group.add(poles);
      this.poles.push(poles);
      this.detail.add(poles, [farSignal(id, geometry)], spec.height * SIGNAL_SCALE[id] * M, PLAIN_AT);
    }
  }

  private drawPlain(): void {
    const count = this.heads.length;
    const poleMat = new THREE.MeshLambertMaterial({ color: 0x3d4247 });
    const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(POLE_RADIUS_TOP, POLE_RADIUS_BASE, POLE_HEIGHT, 6), poleMat, count);
    const housings = new THREE.InstancedMesh(new THREE.BoxGeometry(HEAD_W, HEAD_H, HEAD_D), poleMat, count);
    const lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(LAMP_RADIUS, 8, 6), new THREE.MeshBasicMaterial(), count * 3);
    poles.castShadow = true;
    housings.castShadow = true;

    const m = new THREE.Object3D();
    this.heads.forEach((head, i) => {
      // The near-right corner of the junction as seen by approaching traffic.
      const { junction, heading: d } = head, r = rightOf(d);
      const [cx, cz] = cornerOf(head, 'right');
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
        const color = LAMP_ORDER[k];
        this.lamps.push({ mesh: lamps, index: i * 3 + k, color, lit: () => signalFor(junction, d) === color });
      }
    });

    this.group.add(poles, housings, lamps);
  }

  update(dt: number): void {
    let changed = false;
    for (const j of this.signals) {
      const walking = j.timer < PEDESTRIAN_START_WINDOW;
      if (stepSignal(j, dt) || walking !== j.timer < PEDESTRIAN_START_WINDOW) changed = true;
    }
    if (changed) this.paint();
  }

  /** Call before drawing each frame. */
  prepareDraw(camera: THREE.Camera): void {
    if (this.group.visible) this.detail.update(camera);
  }

  private paint(): void {
    for (const { mesh, index, color, lit } of this.lamps) {
      mesh.setColorAt(index, lit() ? LAMP_COLORS[color] : LAMP_OFF);
      mesh.instanceColor!.needsUpdate = true;
    }
  }

  /** Take the drawn signals away, keeping the junctions. */
  private erase(): void {
    for (const poles of this.poles) this.detail.forget(poles);
    this.poles = [];
    for (const child of [...this.group.children]) {
      this.group.remove(child);
      if (!(child instanceof THREE.InstancedMesh)) continue;
      // The imported models belong to their loader.
      if (!child.userData.shared) {
        child.geometry.dispose();
        (child.material as THREE.Material).dispose();
      }
      child.dispose();
    }
    this.lamps = [];
  }

  clear(): void {
    this.erase();
    this.heads = [];
    this.signals = [];
  }

  dispose(): void {
    this.disposed = true;
    this.stopListening();
    this.clear();
    this.scene.remove(this.group);
  }
}
