import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import type { BuildingEntrance } from './ObstacleMap.js';
import { shopOpensAt, type ShopKind } from './PlayerWallet.js';

/** Door opening, in cells: as wide as an interior's street door, and clear of the sign above. */
const WIDTH = 0.17;
const HEIGHT = 0.2;
const FRAME = 0.01;
/** How far the door point stands out from the wall (CityBuildings' entranceDepth), and the door from the wall. */
const DOOR_OUT = 0.028;
const PROUD = 0.012;
/** The doors slide open for someone this close (cells), at this rate (1/s). */
const SENSE = 0.42;
const SLIDE_RATE = 4;
/** Shops further than this from the explorer (in cells) are hidden to save draw calls. */
const DRAW_RADIUS = 12;
const DRAW_RADIUS_SQ = DRAW_RADIUS * DRAW_RADIUS;
/** The plaque on the glass, in cells. */
const PLAQUE_W = 0.07;
const PLAQUE_H = 0.028;

const frameMaterial = new THREE.MeshStandardMaterial({ color: 0x2b2f33, roughness: 0.45, metalness: 0.6 });
const glassMaterial = new THREE.MeshStandardMaterial({
  color: 0xa9cfdc, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.38, depthWrite: false,
});
const panelGeometry = new THREE.BoxGeometry(WIDTH / 2 * CELL_SIZE, (HEIGHT - FRAME) * CELL_SIZE, 0.006 * CELL_SIZE);
const railGeometry = new THREE.BoxGeometry(WIDTH / 2 * CELL_SIZE, 0.008 * CELL_SIZE, 0.008 * CELL_SIZE);
const postGeometry = new THREE.BoxGeometry(FRAME * CELL_SIZE, HEIGHT * CELL_SIZE, 0.014 * CELL_SIZE);
const headGeometry = new THREE.BoxGeometry((WIDTH + 2 * FRAME) * CELL_SIZE, FRAME * CELL_SIZE, 0.014 * CELL_SIZE);
/** The lit shop seen through the doorway, just behind the doors. */
const insideMaterial = new THREE.MeshBasicMaterial({ color: 0x4a3f33 });
const insideGeometry = new THREE.PlaneGeometry(WIDTH * CELL_SIZE, (HEIGHT - FRAME) * CELL_SIZE);
const plaqueGeometry = new THREE.PlaneGeometry(PLAQUE_W * CELL_SIZE, PLAQUE_H * CELL_SIZE);

function plaqueTexture(text: string, sub: string | null, color: string): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 102;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(3, 3, 250, 96, 16);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${sub ? 40 : 54}px system-ui, sans-serif`;
  ctx.fillText(text, 128, sub ? 36 : 53, 230);
  if (sub) {
    ctx.font = '600 28px system-ui, sans-serif';
    ctx.fillText(sub, 128, 76, 230);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

interface Door {
  root: THREE.Group;
  entrance: BuildingEntrance;
  kind: ShopKind;
  left: THREE.Group;
  right: THREE.Group;
  plaque: THREE.Mesh;
  /** 0 shut to 1 wide open. */
  open: number;
  shownOpen: boolean | null;
}

/**
 * Automatic sliding doors on every shopfront of the town on screen. They part
 * for the explorer on foot while the shop keeps its hours, and stay shut, with
 * a CLOSED plaque, after.
 */
export class ShopDoors {
  readonly group = new THREE.Group();
  private doors: Door[] = [];
  private source: readonly BuildingEntrance[] | null = null;
  private plaques = new Map<string, THREE.MeshBasicMaterial>();

  constructor() {
    this.group.name = 'shop-doors';
  }

  /** Builds the doors again when the shops have changed; `groundY` gives the pavement's height at a door. */
  sync(doors: readonly BuildingEntrance[], groundY: (x: number, z: number) => number): void {
    if (doors === this.source) return;
    this.source = doors;
    this.group.clear();
    this.doors = doors.map(entrance => {
      const root = new THREE.Group();
      const x = entrance.x - entrance.fx * (DOOR_OUT - PROUD), z = entrance.z - entrance.fz * (DOOR_OUT - PROUD);
      root.position.set(x * CELL_SIZE, groundY(entrance.x, entrance.z), z * CELL_SIZE);
      // Local +z points out to the street, local x along the wall.
      root.rotation.y = Math.atan2(entrance.fx, entrance.fz);
      const post = (side: number) => {
        const mesh = new THREE.Mesh(postGeometry, frameMaterial);
        mesh.position.set(side * (WIDTH + FRAME) / 2 * CELL_SIZE, HEIGHT / 2 * CELL_SIZE, 0);
        root.add(mesh);
      };
      post(-1);
      post(1);
      const head = new THREE.Mesh(headGeometry, frameMaterial);
      head.position.y = (HEIGHT - FRAME / 2) * CELL_SIZE;
      root.add(head);
      const inside = new THREE.Mesh(insideGeometry, insideMaterial);
      inside.position.set(0, (HEIGHT - FRAME) / 2 * CELL_SIZE, -0.008 * CELL_SIZE);
      root.add(inside);
      const leaf = () => {
        const group = new THREE.Group();
        const glass = new THREE.Mesh(panelGeometry, glassMaterial);
        glass.position.y = (HEIGHT - FRAME) / 2 * CELL_SIZE;
        group.add(glass);
        for (const y of [0.004, 0.1, HEIGHT - FRAME - 0.004]) {
          const rail = new THREE.Mesh(railGeometry, frameMaterial);
          rail.position.y = y * CELL_SIZE;
          group.add(rail);
        }
        root.add(group);
        return group;
      };
      const left = leaf(), right = leaf();
      const plaque = new THREE.Mesh(plaqueGeometry);
      plaque.position.set(0, 0.135 * CELL_SIZE, 0.009 * CELL_SIZE);
      root.add(plaque);
      this.group.add(root);
      const door: Door = { root, entrance, kind: entrance.shop!, left, right, plaque, open: 0, shownOpen: null };
      this.pose(door);
      return door;
    });
  }

  /**
   * Each frame: `isOpen` says whether a shop keeps its doors open now; `walker`
   * is where the explorer stands on the street, null when not on foot outside.
   * `viewer` is the explorer's position (on foot or in a vehicle) for distance culling.
   */
  update(
    dt: number,
    isOpen: (kind: ShopKind) => boolean,
    walker: { x: number; z: number } | null,
    viewer: { x: number; z: number } | null = walker,
  ): void {
    for (const door of this.doors) {
      const { x, z } = door.entrance;
      if (viewer) {
        const dx = viewer.x - x, dz = viewer.z - z;
        const visible = dx * dx + dz * dz <= DRAW_RADIUS_SQ;
        door.root.visible = visible;
        if (!visible) continue;
      } else {
        door.root.visible = true;
      }
      const open = isOpen(door.kind);
      if (open !== door.shownOpen) {
        door.shownOpen = open;
        door.plaque.material = this.plaque(door.kind, open);
      }
      const near = !!walker && Math.hypot(walker.x - x, walker.z - z) < SENSE;
      const target = open && near ? 1 : 0;
      if (target === door.open) continue;
      door.open = target > door.open ? Math.min(1, door.open + dt * SLIDE_RATE) : Math.max(0, door.open - dt * SLIDE_RATE);
      this.pose(door);
    }
  }

  /** Immediately parts a shop's sliding doors (e.g. as the player walks out during a cutscene). */
  openDoor(entrance: BuildingEntrance): void {
    const door = this.doors.find(d => d.entrance.key === entrance.key);
    if (!door) return;
    door.open = 1;
    this.pose(door);
  }

  private pose(door: Door): void {
    // Each leaf slides out past its post, easing at both ends.
    const t = door.open * door.open * (3 - 2 * door.open);
    const shift = (WIDTH / 4 + t * WIDTH * 0.46) * CELL_SIZE;
    // The leaves run in two tracks, one just behind the other.
    door.left.position.set(-shift, 0, 0.0035 * CELL_SIZE);
    door.right.position.set(shift, 0, -0.0035 * CELL_SIZE);
    door.plaque.visible = t < 0.05;
  }

  private plaque(kind: ShopKind, open: boolean): THREE.MeshBasicMaterial {
    const opens = shopOpensAt(kind);
    const key = `${open ? 'open' : 'closed'}-${opens}`;
    let material = this.plaques.get(key);
    if (!material) {
      const texture = open ? plaqueTexture('OPEN', opens ? null : '24 hours', '#2f8f4e')
        : plaqueTexture('CLOSED', opens ? `opens ${opens}` : null, '#b3312c');
      material = new THREE.MeshBasicMaterial({ map: texture, transparent: true });
      this.plaques.set(key, material);
    }
    return material;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.clear();
    for (const material of this.plaques.values()) {
      material.map?.dispose();
      material.dispose();
    }
    this.plaques.clear();
    this.doors = [];
    this.source = null;
  }
}
