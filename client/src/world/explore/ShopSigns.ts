import * as THREE from 'three';
import { CELL_SIZE, type CultureShopSignStyle } from '@cityzen/shared';
import type { BuildingEntrance } from './ObstacleMap.js';
import {
  getShopInfo,
  getShopSignConfig,
  onCultureClothingChanged,
  type ResolvedShopSignConfig,
  type ShopKind,
} from './PlayerWallet.js';

/** Size of a sign in cells, and how far its middle hangs above the pavement and out from the wall. */
const WIDTH = 0.2;
const HEIGHT = 0.05;
const LIFT = 0.235;
const OUT = 0.03;
/** Signs further than this from the explorer (in cells) are hidden. */
const DRAW_RADIUS_SQ = 14 * 14;

interface SignTheme {
  bg: string;
  border: string;
  innerBorder?: string;
  text: string;
  font: string;
  radius: number;
  rivets?: string;
  glow?: string;
  notched?: boolean;
  stepped?: boolean;
  accentBar?: string;
  uppercase?: boolean;
}

function themeFor(style: CultureShopSignStyle, cfg: ResolvedShopSignConfig): SignTheme {
  const bg = cfg.background;
  switch (style) {
    case 'papyrus':
      return {
        bg,
        border: cfg.borderColor ?? '#d4a64a',
        innerBorder: '#8c6420',
        text: cfg.textColor ?? '#fff7e0',
        font: '700 44px Georgia, "Times New Roman", serif',
        radius: 10,
        notched: true,
      };
    case 'marble':
      return {
        bg,
        border: cfg.borderColor ?? '#e4d8c0',
        innerBorder: '#b8a582',
        text: cfg.textColor ?? '#fffaf0',
        font: '700 42px Georgia, "Times New Roman", serif',
        radius: 6,
        rivets: '#e8d8b5',
        uppercase: true,
      };
    case 'terracotta':
      return {
        bg,
        border: cfg.borderColor ?? '#e6b86a',
        innerBorder: '#5a2414',
        text: cfg.textColor ?? '#fff4dc',
        font: '700 42px Georgia, "Times New Roman", serif',
        radius: 8,
        accentBar: '#e6b86a',
      };
    case 'noren':
      return {
        bg,
        border: cfg.borderColor ?? '#c99b49',
        innerBorder: '#1a1512',
        text: cfg.textColor ?? '#f6eedc',
        font: '700 44px Georgia, "Hiragino Mincho ProN", serif',
        radius: 4,
        accentBar: '#b83227',
      };
    case 'timber':
      return {
        bg,
        border: cfg.borderColor ?? '#3b281c',
        innerBorder: '#c8a363',
        text: cfg.textColor ?? '#f8ebd2',
        font: '700 44px Georgia, "Times New Roman", serif',
        radius: 14,
        rivets: '#8c8c90',
      };
    case 'wood-carved':
      return {
        bg,
        border: cfg.borderColor ?? '#d8b982',
        innerBorder: '#47301e',
        text: cfg.textColor ?? '#fff6e4',
        font: '700 44px Georgia, serif',
        radius: 12,
        notched: true,
      };
    case 'saloon':
      return {
        bg,
        border: cfg.borderColor ?? '#d9a45b',
        innerBorder: '#3a2214',
        text: cfg.textColor ?? '#fff3d6',
        font: '800 42px Georgia, "Rockwell", serif',
        radius: 8,
        rivets: '#d4a64a',
        uppercase: true,
      };
    case 'art-deco':
      return {
        bg,
        border: cfg.borderColor ?? '#e2be67',
        innerBorder: '#a68232',
        text: cfg.textColor ?? '#f8e9be',
        font: '700 42px "Futura", "Trebuchet MS", system-ui, sans-serif',
        radius: 4,
        stepped: true,
        uppercase: true,
      };
    case 'wartime':
      return {
        bg,
        border: cfg.borderColor ?? '#d8d2be',
        innerBorder: '#2a2e25',
        text: cfg.textColor ?? '#f2eee0',
        font: '800 42px "Arial Narrow", system-ui, sans-serif',
        radius: 6,
        rivets: '#b8b4a4',
        uppercase: true,
      };
    case 'neon':
      return {
        bg: '#10121e',
        border: cfg.borderColor ?? bg,
        innerBorder: '#ffffffcc',
        text: cfg.textColor ?? '#f6f2ff',
        font: '700 44px "Orbitron", system-ui, sans-serif',
        radius: 16,
        glow: cfg.borderColor ?? bg,
        uppercase: true,
      };
    case 'coral':
      return {
        bg,
        border: cfg.borderColor ?? '#48e5d8',
        innerBorder: '#0b2c3b',
        text: cfg.textColor ?? '#e6fffe',
        font: '700 44px system-ui, sans-serif',
        radius: 22,
        glow: cfg.borderColor ?? '#48e5d8',
      };
    case 'modern':
    default:
      return {
        bg,
        border: cfg.borderColor ?? '#ffffffd0',
        text: cfg.textColor ?? '#ffffff',
        font: '700 46px system-ui, sans-serif',
        radius: 28,
      };
  }
}

function drawSignShape(ctx: CanvasRenderingContext2D, theme: SignTheme): void {
  const x = 6, y = 6, w = 500, h = 116;
  ctx.beginPath();
  if (theme.notched) {
    const n = 16;
    ctx.moveTo(x + n, y);
    ctx.lineTo(x + w - n, y);
    ctx.lineTo(x + w, y + n);
    ctx.lineTo(x + w, y + h - n);
    ctx.lineTo(x + w - n, y + h);
    ctx.lineTo(x + n, y + h);
    ctx.lineTo(x, y + h - n);
    ctx.lineTo(x, y + n);
    ctx.closePath();
  } else if (theme.stepped) {
    const s = 12;
    ctx.moveTo(x + s, y);
    ctx.lineTo(x + w - s, y);
    ctx.lineTo(x + w - s, y + s);
    ctx.lineTo(x + w, y + s);
    ctx.lineTo(x + w, y + h - s);
    ctx.lineTo(x + w - s, y + h - s);
    ctx.lineTo(x + w - s, y + h);
    ctx.lineTo(x + s, y + h);
    ctx.lineTo(x + s, y + h - s);
    ctx.lineTo(x, y + h - s);
    ctx.lineTo(x, y + s);
    ctx.lineTo(x + s, y + s);
    ctx.closePath();
  } else {
    ctx.roundRect(x, y, w, h, theme.radius);
  }
}

function drawSignCanvas(kind: ShopKind): HTMLCanvasElement {
  const { name, icon } = getShopInfo(kind);
  const cfg = getShopSignConfig(kind);
  const theme = themeFor(cfg.style, cfg);
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  if (theme.glow) {
    ctx.save();
    ctx.shadowColor = theme.glow;
    ctx.shadowBlur = 14;
    drawSignShape(ctx, theme);
    ctx.fillStyle = theme.bg;
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = theme.border;
    ctx.stroke();
    ctx.restore();
  } else {
    drawSignShape(ctx, theme);
    ctx.fillStyle = theme.bg;
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = theme.border;
    ctx.stroke();
  }

  if (theme.innerBorder) {
    ctx.save();
    ctx.strokeStyle = theme.innerBorder;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(14, 14, 484, 100, Math.max(2, theme.radius - 6));
    ctx.stroke();
    ctx.restore();
  }

  if (theme.accentBar) {
    ctx.fillStyle = theme.accentBar;
    ctx.fillRect(18, 20, 10, 88);
  }

  if (theme.rivets) {
    ctx.fillStyle = theme.rivets;
    for (const [rx, ry] of [[24, 24], [488, 24], [24, 104], [488, 104]] as const) {
      ctx.beginPath();
      ctx.arc(rx, ry, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const label = theme.uppercase ? name.toUpperCase() : name;
  ctx.fillStyle = theme.text;
  ctx.textBaseline = 'middle';
  if (theme.glow) {
    ctx.shadowColor = theme.glow;
    ctx.shadowBlur = 10;
  }
  const iconX = theme.accentBar ? 38 : 28;
  const textX = theme.accentBar ? 124 : 114;
  ctx.font = '600 58px system-ui, sans-serif';
  ctx.fillText(icon, iconX, 66);
  ctx.font = theme.font;
  ctx.fillText(label, textX, 66, 486 - textX);
  return canvas;
}

function signTexture(kind: ShopKind): THREE.Texture {
  const cfg = getShopSignConfig(kind);
  const canvas = drawSignCanvas(kind);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  if (cfg.imageUrl && typeof Image !== 'undefined') {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      texture.needsUpdate = true;
    };
    img.src = cfg.imageUrl;
  }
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
