import * as THREE from 'three';
import { CELL_SIZE, DEFAULT_GRID_SIZE, REGION_RADIUS, clamp, getEffectiveSize, type CityState } from '@cityzen/shared';
import type { CameraPose, SceneManager } from './SceneManager.js';
import { groundAt } from '../world/ground.js';

const START_ANGLE = Math.PI / 4;
const MIN_PITCH = THREE.MathUtils.degToRad(7);
const MAX_PITCH = THREE.MathUtils.degToRad(88);
/** An orthographic view tilted lower than this would reach under the ground. */
const MIN_ORTHOGRAPHIC_PITCH = THREE.MathUtils.degToRad(29);
/** Radians per second while a rotation key is held. */
const KEY_ORBIT_SPEED = 1.6;
/** How quickly the point in view rises and falls with the ground, per second. */
const GROUND_FOLLOW_SPEED = 6;
/** Tallest view, in world units: as wide as the whole region, so every town fits on screen. */
const MAX_VIEW_HEIGHT = (2 * REGION_RADIUS + 1) * DEFAULT_GRID_SIZE * CELL_SIZE;
/** How far past the town, or past the outermost town of the world, the view can pan, in towns. */
const PAN_MARGIN = 0.75;
/** Room around the whole world when zoomed all the way out, so its edge towns and labels fit. */
const WORLD_FIT_MARGIN = 1.25;
/** The camera never comes closer than this above the ground beneath it. */
const CAMERA_CLEARANCE = 0.4 * CELL_SIZE;

export type CameraView = 'hero' | 'isometric' | 'top' | 'street';

/** Where the view may pan, in world units of the town on screen. */
export interface PanBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** A town of the world, as tiles away from the town on screen (+dx east, +dz south). */
export interface TownOffset {
  dx: number;
  dz: number;
}

/**
 * How far the view can pan: around the town on screen, and out to every other
 * town of the world, with a margin past the outermost ones so each can be
 * centred on screen.
 */
export function mapPanBounds(plotSize: number, towns: readonly TownOffset[]): PanBounds {
  let minDx = 0, maxDx = 0, minDz = 0, maxDz = 0;
  for (const { dx, dz } of towns) {
    if (!Number.isFinite(dx) || !Number.isFinite(dz)) continue;
    minDx = Math.min(minDx, dx);
    maxDx = Math.max(maxDx, dx);
    minDz = Math.min(minDz, dz);
    maxDz = Math.max(maxDz, dz);
  }
  const margin = plotSize * PAN_MARGIN;
  return {
    minX: minDx * plotSize - margin,
    maxX: (maxDx + 1) * plotSize + margin,
    minZ: minDz * plotSize - margin,
    maxZ: (maxDz + 1) * plotSize + margin,
  };
}

/** Elevation above the horizon, in degrees, and projection of each view. */
export const CAMERA_VIEWS: Record<CameraView, { label: string; pitch: number; perspective: boolean; maxZoom?: number }> = {
  hero: { label: 'Skyline', pitch: 27, perspective: true },
  isometric: { label: 'Isometric', pitch: 35.26, perspective: false },
  top: { label: 'Top down', pitch: 84, perspective: true },
  street: { label: 'Street', pitch: 14, perspective: true, maxZoom: 12 },
};

export class CameraController {
  private sceneManager: SceneManager;
  private keys = new Set<string>();
  private panSpeed = 30;
  private minZoom = 0.5;
  private maxZoom = MAX_VIEW_HEIGHT;
  private openingZoom = 50;
  private targetZoom: number;
  private readonly zoomAnimSpeed = 12;

  // Camera target (the point the camera looks at)
  private target = new THREE.Vector3(DEFAULT_GRID_SIZE * CELL_SIZE / 2, 0, DEFAULT_GRID_SIZE * CELL_SIZE / 2);
  private plotSize = DEFAULT_GRID_SIZE * CELL_SIZE;
  /** The world's towns, as tiles away from the town on screen. */
  private worldTowns: TownOffset[] = [];
  // Camera offset from target (computed from rotation)
  private offset = new THREE.Vector3(50, 50, 50);

  // Rotation around Y axis (radians). PI/4 = initial isometric view
  private rotationAngle = START_ANGLE;
  private targetRotation = START_ANGLE;
  private readonly rotationAnimSpeed = 11;
  private view: CameraView = 'hero';
  private pitch = THREE.MathUtils.degToRad(CAMERA_VIEWS.hero.pitch);
  private targetPitch = this.pitch;
  private zoomBeforeStreet = 0;

  constructor(sceneManager: SceneManager) {
    this.sceneManager = sceneManager;
    this.targetZoom = sceneManager.getFrustumSize();

    window.addEventListener('keydown', (e) => {
      if (e.target instanceof Element && e.target.closest('input, select, textarea, [contenteditable="true"]')) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  /**
   * Centre the view on a city and zoom so it fills the screen. `keep` holds the current
   * angle, or the angle and the zoom, instead of starting afresh.
   */
  frameCity(city: CityState, keep: 'nothing' | 'angle' | 'angle-and-zoom' = 'nothing'): void {
    this.plotSize = city.grid.length * CELL_SIZE;
    this.maxZoom = Math.max(MAX_VIEW_HEIGHT, this.plotSize * 3.5);
    this.keys.clear();
    if (keep === 'nothing') {
      this.rotationAngle = START_ANGLE;
      this.targetRotation = START_ANGLE;
    }

    // The city's extent across the screen and away from the viewer, as seen from this angle.
    let across = 0, away = 0;
    if (city.buildings.length === 0) {
      // Frame the centre of the empty plot so the player can start anywhere.
      this.target.set(this.plotSize / 2, 0, this.plotSize / 2);
      this.target.y = this.groundUnder(this.target);
    } else {
      let minX = this.plotSize, minZ = this.plotSize, maxX = 0, maxZ = 0;
      for (const building of city.buildings) {
        const { x, z } = building.position;
        const { w, d } = getEffectiveSize(building.type, building.orientation, building.farm);
        minX = Math.min(minX, x * CELL_SIZE);
        minZ = Math.min(minZ, z * CELL_SIZE);
        maxX = Math.max(maxX, (x + w) * CELL_SIZE);
        maxZ = Math.max(maxZ, (z + d) * CELL_SIZE);
      }
      this.target.set((minX + maxX) / 2, 0, (minZ + maxZ) / 2);
      this.target.y = this.groundUnder(this.target);
      const sin = Math.abs(Math.sin(this.targetRotation)), cos = Math.abs(Math.cos(this.targetRotation));
      across = (maxX - minX) * cos + (maxZ - minZ) * sin;
      away = (maxX - minX) * sin + (maxZ - minZ) * cos;
    }

    const aspect = window.innerWidth / window.innerHeight;
    const groundTilt = Math.sin(this.targetPitch);
    // Reserve room for the status bar, dock, and the tops of buildings.
    // Looking steeply down, distance shrinks the far side less, so it needs more.
    const margin = 0.7 + 0.4 * groundTilt;
    this.openingZoom = Math.max(30, away * groundTilt * margin + 6, (across + 4) / aspect);
    if (keep === 'angle-and-zoom') {
      this.targetZoom = Math.min(this.targetZoom, this.getZoomOutLimit());
    } else {
      const { maxZoom } = CAMERA_VIEWS[this.view];
      this.zoomBeforeStreet = this.openingZoom;
      this.targetZoom = maxZoom ? Math.min(maxZoom, this.openingZoom) : this.openingZoom;
    }
    // Coming from a neighbouring town the zoom glides to the new one; otherwise it starts there.
    if (keep !== 'angle') this.sceneManager.setFrustumSize(this.targetZoom);
    this.update(0);
  }

  update(deltaTime: number): void {
    // Smooth zoom toward the target frustum size
    const currentZoom = this.sceneManager.getFrustumSize();
    const zoomDiff = this.targetZoom - currentZoom;
    if (Math.abs(zoomDiff) > 0.001) {
      const t = Math.min(1, this.zoomAnimSpeed * deltaTime);
      this.sceneManager.setFrustumSize(currentZoom + zoomDiff * t);
    } else if (zoomDiff !== 0) {
      this.sceneManager.setFrustumSize(this.targetZoom);
    }

    const held = (plus: string, minus: string) => Number(this.keys.has(plus)) - Number(this.keys.has(minus));
    const turn = held('KeyE', 'KeyQ');
    const tilt = held('KeyR', 'KeyF');
    if (turn || tilt) this.orbit(turn * KEY_ORBIT_SPEED * deltaTime, tilt * KEY_ORBIT_SPEED * 0.5 * deltaTime);

    // Ease towards the target angles, so a drag glides to a stop
    const ease = 1 - Math.exp(-this.rotationAnimSpeed * deltaTime);
    this.rotationAngle += (this.targetRotation - this.rotationAngle) * ease;
    this.pitch += (this.targetPitch - this.pitch) * ease;
    if (Math.abs(this.targetRotation - this.rotationAngle) < 1e-4) this.rotationAngle = this.targetRotation;
    if (Math.abs(this.targetPitch - this.pitch) < 1e-4) this.pitch = this.targetPitch;

    // The orthographic camera only has to stay above the ground across the
    // whole viewport; the perspective one frames the city by standing back.
    const distance = this.sceneManager.isPerspective()
      ? this.sceneManager.getViewDistance()
      : 87 * Math.max(1, this.sceneManager.getFrustumSize() / 90);
    const flat = distance * Math.cos(this.pitch);
    this.offset.set(flat * Math.sin(this.rotationAngle), distance * Math.sin(this.pitch), flat * Math.cos(this.rotationAngle));

    // Pan directions relative to current camera rotation
    const forward = new THREE.Vector3(
      -Math.sin(this.rotationAngle), 0, -Math.cos(this.rotationAngle),
    );
    const right = new THREE.Vector3(
      Math.cos(this.rotationAngle), 0, -Math.sin(this.rotationAngle),
    );

    // Slow down close to the ground.
    const speed = this.panSpeed * deltaTime * Math.min(1, this.sceneManager.getFrustumSize() / 30);
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) {
      this.target.addScaledVector(forward, speed);
    }
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) {
      this.target.addScaledVector(forward, -speed);
    }
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) {
      this.target.addScaledVector(right, -speed);
    }
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) {
      this.target.addScaledVector(right, speed);
    }

    // Keep the view on the town, or anywhere across the world's other towns.
    const bounds = mapPanBounds(this.plotSize, this.worldTowns);
    this.target.x = clamp(this.target.x, bounds.minX, bounds.maxX);
    this.target.z = clamp(this.target.z, bounds.minZ, bounds.maxZ);

    // Look at the ground, not at sea level: ease up and down with it, so
    // panning across a ridge glides rather than jolts.
    const groundY = this.groundUnder(this.target);
    this.target.y += (groundY - this.target.y) * (deltaTime > 0 ? 1 - Math.exp(-GROUND_FOLLOW_SPEED * deltaTime) : 1);

    // Update camera position and lookAt
    const camera = this.sceneManager.camera;
    camera.position.copy(this.target).add(this.offset);
    // A low view over hills could otherwise stand inside the slope in front of it.
    const clearance = Math.min(CAMERA_CLEARANCE, Math.max(0.1, distance * 0.14));
    const floor = this.groundUnder(camera.position) + clearance;
    if (camera.position.y < floor) camera.position.y = floor;
    camera.lookAt(this.target);
    camera.updateMatrixWorld();
  }

  /**
   * The towns of the world, as tiles away from the town on screen, so the view
   * can pan to all of them. Call again when the world loads, towns are founded,
   * or the town on screen changes.
   */
  setWorldTowns(towns: readonly TownOffset[]): void {
    this.worldTowns = towns.map(({ dx, dz }) => ({ dx, dz }));
  }

  /** Where the view can pan right now. */
  getPanBounds(): PanBounds {
    return mapPanBounds(this.plotSize, this.worldTowns);
  }

  setPanSpeed(speed: number): void {
    this.panSpeed = speed;
  }

  setView(view: CameraView): void {
    if (view === this.view) return;
    const { pitch, perspective, maxZoom } = CAMERA_VIEWS[view];
    if (maxZoom) this.zoomBeforeStreet = this.targetZoom;
    else if (CAMERA_VIEWS[this.view].maxZoom) this.targetZoom = this.zoomBeforeStreet;
    if (maxZoom) this.targetZoom = Math.min(this.targetZoom, maxZoom);
    this.view = view;
    this.targetPitch = THREE.MathUtils.degToRad(pitch);
    this.sceneManager.setPerspective(perspective);
  }

  /** Centre the view on a ground point, keeping the angle and zoom. */
  lookAt(x: number, z: number): void {
    this.target.set(x, 0, z);
    this.target.y = this.groundUnder(this.target);
    this.update(0);
  }

  /** Ground height at a world point; outside the plot the nearest edge holds. */
  private groundUnder(point: THREE.Vector3): number {
    return groundAt(point.x / CELL_SIZE, point.z / CELL_SIZE);
  }

  /**
   * Where the overview's camera stands, as a perspective camera framing the same ground
   * even when the view is orthographic: where a glide down to the street sets off from.
   */
  overviewPose(): CameraPose {
    const distance = this.sceneManager.getViewDistance();
    const position = this.offset.clone().setLength(distance).add(this.target);
    const clearance = Math.min(CAMERA_CLEARANCE, Math.max(0.1, distance * 0.14));
    position.y = Math.max(position.y, this.groundUnder(position) + clearance);
    const quaternion = new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().lookAt(position, this.target, THREE.Object3D.DEFAULT_UP));
    return { position, quaternion };
  }

  getTarget(): THREE.Vector3 {
    return this.target;
  }

  isPerspectiveView(): boolean {
    return CAMERA_VIEWS[this.view].perspective;
  }

  getRotationAngle(): number {
    return this.rotationAngle;
  }

  /** Turn around the point in view and tilt towards (+) or away from the top-down view, in radians. */
  orbit(turn: number, tilt: number): void {
    this.targetRotation += turn;
    const lowest = this.sceneManager.isPerspective() ? MIN_PITCH : MIN_ORTHOGRAPHIC_PITCH;
    this.targetPitch = clamp(this.targetPitch + tilt, lowest, MAX_PITCH);
  }

  rotate(direction: -1 | 1): void {
    this.targetRotation += direction * Math.PI / 2;
  }

  // Map equal slider steps to equal changes in magnification.
  getZoomPercent(): number {
    const limit = this.getZoomOutLimit();
    return clamp(Math.round(100 * Math.log(limit / this.targetZoom) / Math.log(limit / this.minZoom)), 0, 100);
  }

  setZoomPercent(percent: number): void {
    const limit = this.getZoomOutLimit();
    this.targetZoom = limit * Math.pow(this.minZoom / limit, clamp(percent, 0, 100) / 100);
  }

  private getZoomOutLimit(): number {
    return Math.max(this.maxZoom, this.openingZoom, this.worldZoomOut());
  }

  /**
   * Zoomed out far enough to frame every town of the world, whichever way the
   * view is turned; the usual limit for a world of one town or a small one.
   */
  private worldZoomOut(): number {
    if (this.worldTowns.length < 2) return 0;
    let minDx = 0, maxDx = 0, minDz = 0, maxDz = 0;
    for (const { dx, dz } of this.worldTowns) {
      if (!Number.isFinite(dx) || !Number.isFinite(dz)) continue;
      minDx = Math.min(minDx, dx);
      maxDx = Math.max(maxDx, dx);
      minDz = Math.min(minDz, dz);
      maxDz = Math.max(maxDz, dz);
    }
    // Turned any way, the world's diagonal is the most it can span across the screen.
    const diagonal = Math.hypot(maxDx - minDx + 1, maxDz - minDz + 1) * this.plotSize;
    const aspect = Math.max(0.5, window.innerWidth / Math.max(1, window.innerHeight));
    return Math.max(diagonal, diagonal / aspect) * WORLD_FIT_MARGIN;
  }

  zoomByWheel(pixels: number): void {
    const factor = Math.exp(clamp(pixels, -200, 200) * 0.0015);
    this.targetZoom = clamp(this.targetZoom * factor, this.minZoom, this.getZoomOutLimit());
  }

  /** Move the ground under the old gesture center to the new one, keeping it under the fingers during zoom. */
  moveMap(
    fromX: number, fromY: number, toX: number, toY: number,
    viewportHeight: number, zoomFactor = 1,
  ): void {
    const zoom = this.sceneManager.getFrustumSize();
    const nextZoom = zoomFactor === 1 ? zoom : clamp(zoom * zoomFactor, this.minZoom, this.getZoomOutLimit());
    // Near the horizon a small drag would otherwise cross the whole map.
    const groundTilt = Math.max(0.25, Math.sin(this.pitch));
    const right = (fromX * zoom - toX * nextZoom) / viewportHeight;
    const forward = (toY * nextZoom - fromY * zoom) / (viewportHeight * groundTilt);
    const sin = Math.sin(this.rotationAngle);
    const cos = Math.cos(this.rotationAngle);
    this.target.x += right * cos - forward * sin;
    this.target.z -= right * sin + forward * cos;
    if (zoomFactor !== 1) {
      this.targetZoom = nextZoom;
      this.sceneManager.setFrustumSize(nextZoom);
    }
    this.update(0);
  }
}
