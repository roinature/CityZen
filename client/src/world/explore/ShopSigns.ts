import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import type { BuildingEntrance } from './ObstacleMap.js';
import { getShopInfo, onCultureClothingChanged, type ShopKind } from './PlayerWallet.js';

/** Size of a sign in cells, and how far its middle hangs above the pavement and out from the wall. */
const WIDTH = 0.2;
const HEIGHT = 0.05;
const LIFT = 0.235;
const OUT = 0.03;
/** Signs further than this from the explorer (in cells) are hidden. */
const DRAW_RADIUS_SQ = 14 * 14;

function signTexture(kind: ShopKind): THREE.Texture {
  const { name, icon, color } = getShopInfo(kind);
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(4, 4, 504, 120, 28);
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#ffffffd0';
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.font = '600 62px system-ui, sans-serif';
  ctx.fillText(icon, 28, 68);
  ctx.font = '700 46px system-ui, sans-serif';
  ctx.fillText(name, 118, 66, 370);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** A sign over every shop door of the town on screen, shown while exploring. */
export class ShopSigns {
  readonly group = new THREE.Group();
  private materials = new Map<ShopKind, THREE.SpriteMaterial>();
  private doors: readonly BuildingEntrance[] | null = null;
  private lastGroundY: ((x: number, z: number) => number) | null = null;
  private entries: Array<{ sprite: THREE.Sprite; x: number; z: number }> = [];
  private unsubCulture: () => void;

  constructor() {
    this.group.name = 'shop-signs';
    this.unsubCulture = onCultureClothingChanged(() => {
      for (const material of this.materials.values()) {
        material.map?.dispose();
        material.dispose();
      }
      this.materials.clear();
      const doors = this.doors;
      const groundY = this.lastGroundY;
      this.doors = null;
      if (doors && groundY) this.sync(doors, groundY);
    });
  }

  /** Hangs the signs again when the doors have changed; `groundY` gives the pavement's height at a door. */
  sync(doors: readonly BuildingEntrance[], groundY: (x: number, z: number) => number): void {
    if (doors === this.doors) return;
    this.doors = doors;
    this.lastGroundY = groundY;
    this.group.clear();
    this.entries = [];
    for (const door of doors) {
      const kind = door.shop!;
      let material = this.materials.get(kind);
      if (!material) {
        material = new THREE.SpriteMaterial({ map: signTexture(kind), transparent: true, fog: false });
        this.materials.set(kind, material);
      }
      const sprite = new THREE.Sprite(material);
      const x = door.x + door.fx * OUT, z = door.z + door.fz * OUT;
      sprite.position.set(x * CELL_SIZE, groundY(x, z) + LIFT * CELL_SIZE, z * CELL_SIZE);
      sprite.scale.set(WIDTH * CELL_SIZE, HEIGHT * CELL_SIZE, 1);
      this.group.add(sprite);
      this.entries.push({ sprite, x: door.x, z: door.z });
    }
  }

  /** Distance-cull signs around the explorer. */
  update(viewer: { x: number; z: number } | null): void {
    for (const entry of this.entries) {
      if (!viewer) {
        entry.sprite.visible = true;
        continue;
      }
      const dx = viewer.x - entry.x, dz = viewer.z - entry.z;
      entry.sprite.visible = dx * dx + dz * dz <= DRAW_RADIUS_SQ;
    }
  }

  dispose(): void {
    this.unsubCulture();
    this.group.removeFromParent();
    this.group.clear();
    this.entries = [];
    for (const material of this.materials.values()) {
      material.map?.dispose();
      material.dispose();
    }
    this.materials.clear();
    this.doors = null;
    this.lastGroundY = null;
  }
}
