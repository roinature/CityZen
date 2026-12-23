import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { PlayerFigure } from './PlayerFigure.js';
import type { PlayerLook } from './PlayerWallet.js';
import type { Officer } from './Pursuit.js';

/** Navy tunic and trousers over a pale blue shirt, hair cut short, sidearm in hand. */
const UNIFORM: PlayerLook = {
  outfit: { jacket: 0x1b2a4a, shirt: 0x9fc0e6, trousers: 0x141c30 },
  hair: { crop: 0.7 },
  tattoos: [],
  clean: 1,
  gun: 'pistol',
};
/** Seconds an officer takes to go down. */
const FALL_SECONDS = 0.45;

interface Drawn { root: THREE.Group; figure: PlayerFigure; aim: number; fall: number; stride: number }

/** Draws the officers of a pursuit: the explorer's own kind of figure, in uniform. */
export class PoliceOfficers {
  readonly group = new THREE.Group();
  private drawn = new Map<Officer, Drawn>();

  constructor() {
    this.group.name = 'police-officers';
  }

  /** Poses each officer where the pursuit has them; `ground` gives the height under a point in cells. */
  update(dt: number, officers: readonly Officer[], ground: (x: number, z: number) => number, quarry: THREE.Vector3): void {
    for (const [officer, d] of this.drawn) {
      if (officers.includes(officer)) continue;
      this.remove(d);
      this.drawn.delete(officer);
    }
    for (const o of officers) {
      let d = this.drawn.get(o);
      if (!d) {
        const figure = new PlayerFigure();
        figure.avatar.setLook(UNIFORM);
        const root = new THREE.Group();
        root.add(figure.group);
        this.group.add(root);
        this.drawn.set(o, d = { root, figure, aim: 0, fall: 0, stride: 0 });
      }
      d.root.position.set(o.x * CELL_SIZE, ground(o.x, o.z), o.z * CELL_SIZE);
      d.root.rotation.y = o.yaw;
      if (o.state === 'down') {
        if (d.fall >= 1) continue;
        // Over backwards, to lie where they stood.
        d.fall = Math.min(1, d.fall + dt / FALL_SECONDS);
        d.figure.walk(dt, 0, null);
        d.figure.group.rotation.z = Math.PI / 2 * d.fall * d.fall;
        d.figure.group.position.y = 0.012 * d.fall;
        continue;
      }
      d.stride += o.moved * 21;
      d.figure.walk(dt, o.moved * CELL_SIZE, null, o.moved ? Math.sin(d.stride) * 0.6 : 0);
      d.aim = THREE.MathUtils.clamp(d.aim + (o.aiming ? dt : -dt) * 8, 0, 1);
      if (d.aim > 0) {
        d.root.updateWorldMatrix(true, false);
        const from = new THREE.Vector3(o.x * CELL_SIZE, d.root.position.y + 0.12, o.z * CELL_SIZE);
        const way = quarry.clone().sub(from);
        if (way.lengthSq() > 1e-8) d.figure.aimGun(way.normalize(), d.aim);
      }
    }
  }

  /** Where an officer's gun ends, in the world; a point at chest height until their figure has loaded. */
  muzzle(officer: Officer, out: THREE.Vector3): THREE.Vector3 {
    const d = this.drawn.get(officer);
    if (d && d.figure.muzzle(out)) return out;
    return out.set(officer.x * CELL_SIZE, (d?.root.position.y ?? 0) + 0.11, officer.z * CELL_SIZE);
  }

  private remove(d: Drawn): void {
    d.root.removeFromParent();
    d.figure.dispose();
  }

  clear(): void {
    for (const d of this.drawn.values()) this.remove(d);
    this.drawn.clear();
  }
}
