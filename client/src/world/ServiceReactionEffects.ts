import * as THREE from 'three';
import {
  BUILDING_DEFS, BuildingType, CELL_SIZE, INFRA_CATEGORIES,
  getEffectiveSize, getServiceCenter, getServiceRadius, isUtilityConduit,
  type PlacedBuilding,
} from '@cityzen/shared';
import { groundAt } from './ground.js';

const SERVICE_TYPES = new Set<BuildingType>([
  ...INFRA_CATEGORIES.flatMap(category => category.types), BuildingType.PARK,
]);
const LIFETIME = 2.4;
const MAX_FACES = 240;

interface Face {
  sprite: THREE.Sprite;
  age: number;
  baseY: number;
  phase: number;
}

/** A placement cue, using simulation reach where available. Utility fallback is visual only. */
export function getServiceReaction(building: PlacedBuilding): { happy: boolean; radius: number } | null {
  if (!SERVICE_TYPES.has(building.type) || isUtilityConduit(building.type)) return null;
  const { w, d } = getEffectiveSize(building.type, building.orientation);
  return {
    happy: (BUILDING_DEFS[building.type].effects.happiness ?? 0) >= 0,
    radius: getServiceRadius(building) || Math.max(w, d) / 2 + 5,
  };
}

/** Camera-facing faces scattered across a newly built service's area, rising and fading once. */
export class ServiceReactionEffects {
  readonly group = new THREE.Group();
  private faces: Face[] = [];
  private textures = new Map<boolean, THREE.CanvasTexture>();

  constructor() {
    this.group.name = 'service-placement-reactions';
  }

  emit(building: PlacedBuilding, gridSize: number): void {
    const reaction = getServiceReaction(building);
    if (!reaction) return;
    const { happy, radius } = reaction;
    const center = getServiceCenter(building);
    const count = Math.min(48, Math.max(12, Math.ceil(radius * 2.5)));
    const texture = this.getTexture(happy);
    if (!texture) return;
    for (let i = 0; i < count; i++) {
      // A sunflower distribution spreads faces evenly through the disc, including its edge.
      const distance = radius * Math.sqrt((i + 0.5) / count);
      const angle = i * Math.PI * (3 - Math.sqrt(5));
      const x = center.x + Math.cos(angle) * distance;
      const z = center.z + Math.sin(angle) * distance;
      if (x < 0 || z < 0 || x >= gridSize || z >= gridSize) continue;
      if (this.faces.length >= MAX_FACES) this.remove(0);
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: texture, transparent: true, opacity: 0,
        depthWrite: false, depthTest: false, toneMapped: false,
      }));
      const baseY = groundAt(x, z) + (0.9 + (i % 3) * 0.2) * CELL_SIZE;
      sprite.name = happy ? 'happy-service-reaction' : 'sad-service-reaction';
      sprite.position.set(x * CELL_SIZE, baseY, z * CELL_SIZE);
      sprite.scale.setScalar(0.85 * CELL_SIZE);
      sprite.renderOrder = 30;
      this.group.add(sprite);
      this.faces.push({ sprite, baseY, age: -(i % 7) * 0.055, phase: angle });
    }
  }

  update(deltaTime: number): void {
    for (let i = this.faces.length - 1; i >= 0; i--) {
      const face = this.faces[i];
      face.age += deltaTime;
      if (face.age >= LIFETIME) {
        this.remove(i);
        continue;
      }
      const progress = Math.max(0, face.age / LIFETIME);
      face.sprite.position.y = face.baseY + progress * 3.2 * CELL_SIZE;
      face.sprite.material.opacity = Math.min(1, progress / 0.12) * (1 - progress) ** 1.4;
      face.sprite.material.rotation = Math.sin(progress * 4 + face.phase) * 0.09;
    }
  }

  clear(): void {
    while (this.faces.length) this.remove(this.faces.length - 1);
    for (const texture of this.textures.values()) texture.dispose();
    this.textures.clear();
  }

  private remove(index: number): void {
    const [{ sprite }] = this.faces.splice(index, 1);
    this.group.remove(sprite);
    sprite.material.dispose();
  }

  private getTexture(happy: boolean): THREE.CanvasTexture | null {
    const cached = this.textures.get(happy);
    if (cached) return cached;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = happy ? '#a5ed81' : '#ffae7e';
    ctx.strokeStyle = happy ? '#254e35' : '#6b302b';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(64, 64, 54, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = ctx.strokeStyle;
    for (const x of [45, 83]) {
      ctx.beginPath();
      ctx.arc(x, 49, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(38, happy ? 75 : 91);
    ctx.quadraticCurveTo(64, happy ? 109 : 59, 90, happy ? 75 : 91);
    ctx.stroke();
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    this.textures.set(happy, texture);
    return texture;
  }
}
