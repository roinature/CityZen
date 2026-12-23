import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { EXPLORE_HUMAN_HEIGHT } from '../HumanScale.js';
import type { PersonAvatar } from './PersonAvatar.js';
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
const H = EXPLORE_HUMAN_HEIGHT;
let kit: { cap: THREE.Group; badge: THREE.Mesh } | null = null;

/** A peaked cap and a chest badge, in world units facing +X; built once and copied for each officer. */
function policeKit(): { cap: THREE.Group; badge: THREE.Mesh } {
  if (kit) return kit;
  const navy = new THREE.MeshStandardMaterial({ color: 0x16213d, roughness: 0.75 });
  const black = new THREE.MeshStandardMaterial({ color: 0x0b0d12, roughness: 0.35 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xe2b33c, roughness: 0.3, metalness: 0.8 });
  const cap = new THREE.Group();
  const part = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, tilt = 0) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x * H, y * H, 0);
    mesh.rotation.z = tilt;
    cap.add(mesh);
  };
  // Band round the head, a crown wider than it and higher at the front, the peak, and the cap badge.
  part(new THREE.CylinderGeometry(0.063 * H, 0.063 * H, 0.022 * H, 20), black, 0, 0.011);
  part(new THREE.CylinderGeometry(0.08 * H, 0.065 * H, 0.024 * H, 20), navy, 0.002, 0.034, 0.12);
  part(new THREE.CylinderGeometry(0.06 * H, 0.06 * H, 0.004 * H, 20, 1, false, 0, Math.PI), black, 0.032, 0.004, -0.2);
  part(new THREE.BoxGeometry(0.004 * H, 0.016 * H, 0.014 * H), gold, 0.068, 0.03, 0.12);
  // A head is longer front to back than it is wide.
  cap.scale.x = 1.18;
  // A shield on the left of the chest.
  const badge = new THREE.Mesh(new THREE.CylinderGeometry(0.014 * H, 0.009 * H, 0.004 * H, 5).rotateZ(Math.PI / 2).rotateX(Math.PI / 2), gold);
  // Fixing it to the head sets the outer group's own scale: the stretch is kept inside.
  const fitted = new THREE.Group();
  fitted.add(cap);
  return kit = { cap: fitted, badge };
}

/** Puts an avatar in police uniform: the look, the cap and the badge. */
export function dressOfficer(avatar: PersonAvatar): void {
  avatar.setLook(UNIFORM);
  const { cap, badge } = policeKit();
  // The head bone sits at the base of the skull: the cap goes on the crown, the height the figure stands.
  avatar.attach('Bip01_Head', cap.clone(), head => new THREE.Vector3(head.x + CAP_FORWARD * H, CAP_HEIGHT * H, head.z));
  avatar.attach('Bip01_Spine2', badge.clone(), chest => new THREE.Vector3(chest.x + BADGE_FORWARD * H, BADGE_HEIGHT * H, chest.z - BADGE_LEFT * H));
}

/** Where the kit sits, as shares of the figure's height. */
const CAP_FORWARD = 0.022;
const CAP_HEIGHT = 0.943;
const BADGE_FORWARD = 0.078;
const BADGE_HEIGHT = 0.77;
const BADGE_LEFT = 0.05;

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
        dressOfficer(figure.avatar);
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
