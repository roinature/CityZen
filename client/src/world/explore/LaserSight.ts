import * as THREE from 'three';
import { traceShot, type ShotHit, type ShotScene, type Vec3 } from './Ballistics.js';

export type LaserColor = 'red' | 'green';

export const LASER_COLORS: Record<LaserColor, { core: number; glow: number; css: string }> = {
  red: { core: 0xff2b3a, glow: 0xff5566, css: '#ff3b4a' },
  green: { core: 0x22ff6e, glow: 0x6bff9c, css: '#28f070' },
};

export interface LaserBeamResult {
  origin: Vec3;
  end: Vec3;
  distance: number;
  hit: ShotHit;
}

/**
 * Pure raycast for the laser sight: projects from `origin` along unit `direction`
 * up to `maxRange` cells and stops accurately at the first wall, ground, car, or person.
 */
export function computeLaserBeam(
  origin: Vec3,
  direction: Vec3,
  maxRange: number,
  scene: ShotScene,
  from = 0.015,
): LaserBeamResult {
  const len = Math.hypot(direction.x, direction.y, direction.z);
  const dir: Vec3 = len > 1e-8
    ? { x: direction.x / len, y: direction.y / len, z: direction.z / len }
    : { x: 1, y: 0, z: 0 };
  const hit = traceShot(origin, dir, from, maxRange, scene);
  const distance = Math.max(0, hit.distance);
  return {
    origin,
    end: {
      x: origin.x + dir.x * distance,
      y: origin.y + dir.y * distance,
      z: origin.z + dir.z * distance,
    },
    distance,
    hit,
  };
}

function createDotTexture(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.28, 'rgba(255,255,255,0.92)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

/**
 * 3D laser sight renderer: projects an additive laser beam + outer glow sheath
 * from the equipped gun's muzzle/rail and renders a glowing target dot at impact.
 */
export class LaserSight3D {
  readonly group = new THREE.Group();
  private coreGeom = new THREE.CylinderGeometry(0.0009, 0.0009, 1, 6, 1, true).translate(0, 0.5, 0);
  private glowGeom = new THREE.CylinderGeometry(0.0026, 0.0026, 1, 6, 1, true).translate(0, 0.5, 0);
  private coreMat: THREE.MeshBasicMaterial;
  private glowMat: THREE.MeshBasicMaterial;
  private coreMesh: THREE.Mesh;
  private glowMesh: THREE.Mesh;
  private dotTex = createDotTexture();
  private dotMat: THREE.SpriteMaterial;
  private dotSprite: THREE.Sprite;
  private upAxis = new THREE.Vector3(0, 1, 0);
  private dirVec = new THREE.Vector3();
  private quat = new THREE.Quaternion();
  private currentColor: LaserColor = 'red';

  constructor() {
    this.group.name = 'laser-sight';
    this.group.visible = false;
    const palette = LASER_COLORS[this.currentColor];

    this.coreMat = new THREE.MeshBasicMaterial({
      color: palette.core,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.glowMat = new THREE.MeshBasicMaterial({
      color: palette.glow,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.coreMesh = new THREE.Mesh(this.coreGeom, this.coreMat);
    this.glowMesh = new THREE.Mesh(this.glowGeom, this.glowMat);
    this.coreMesh.frustumCulled = false;
    this.glowMesh.frustumCulled = false;

    this.dotMat = new THREE.SpriteMaterial({
      map: this.dotTex,
      color: palette.core,
      transparent: true,
      opacity: 0.98,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.dotSprite = new THREE.Sprite(this.dotMat);
    this.dotSprite.frustumCulled = false;

    this.group.add(this.glowMesh, this.coreMesh, this.dotSprite);
  }

  setColor(color: LaserColor): void {
    if (this.currentColor === color) return;
    this.currentColor = color;
    const palette = LASER_COLORS[color];
    this.coreMat.color.setHex(palette.core);
    this.glowMat.color.setHex(palette.glow);
    this.dotMat.color.setHex(palette.core);
  }

  /** Updates the 3D beam from world-space `start` to world-space `end`. */
  updateBeam(start: THREE.Vector3, end: THREE.Vector3, hitSurface: boolean, intensity = 1): void {
    this.dirVec.subVectors(end, start);
    const length = this.dirVec.length();
    if (length < 1e-4) {
      this.hide();
      return;
    }
    this.dirVec.divideScalar(length);
    this.quat.setFromUnitVectors(this.upAxis, this.dirVec);

    this.coreMesh.position.copy(start);
    this.coreMesh.quaternion.copy(this.quat);
    this.coreMesh.scale.set(1, length, 1);

    this.glowMesh.position.copy(start);
    this.glowMesh.quaternion.copy(this.quat);
    this.glowMesh.scale.set(1, length, 1);

    const alpha = Math.max(0.25, Math.min(1, intensity));
    this.coreMat.opacity = 0.9 * alpha;
    this.glowMat.opacity = 0.28 * alpha;

    this.dotSprite.visible = hitSurface;
    if (hitSurface) {
      // Pull slightly back from the surface along -dir to avoid z-fighting.
      this.dotSprite.position.copy(end).addScaledVector(this.dirVec, -0.004);
      const dotSize = THREE.MathUtils.clamp(0.016 + length * 0.0035, 0.016, 0.075);
      this.dotSprite.scale.setScalar(dotSize);
      this.dotMat.opacity = 0.98 * alpha;
    }
    this.group.visible = true;
  }

  hide(): void {
    this.group.visible = false;
  }

  dispose(): void {
    this.coreGeom.dispose();
    this.glowGeom.dispose();
    this.coreMat.dispose();
    this.glowMat.dispose();
    this.dotMat.dispose();
    this.dotTex.dispose();
  }
}
