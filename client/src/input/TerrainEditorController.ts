import {
  DEFAULT_GRID_SIZE,
  SCULPT_SUBDIVISIONS,
  applyCircleBrush,
  clearTreesInCircle,
  createSculptGrid,
  encodeSculptDeltas,
  hasAnyTerrainEdits,
  plantTreesInCircle,
  wrapHeightFieldWithSculptGrid,
  type CityState,
  type HeightField,
  type TerrainEditorMode,
  type TerrainEdits,
} from '@cityzen/shared';
import type * as THREE from 'three';
import type { GridRaycaster } from './Raycaster.js';
import type { TerrainBrushMarker } from '../world/TerrainBrushMarker.js';

export const BRUSH_SIZE_PRESETS = [
  { id: 'XS', label: 'XS', radius: 1.5 },
  { id: 'S', label: 'S', radius: 2.8 },
  { id: 'M', label: 'M', radius: 4.5 },
  { id: 'L', label: 'L', radius: 7.0 },
  { id: 'XL', label: 'XL', radius: 10.5 },
] as const;

export const MIN_BRUSH_RADIUS = 1.2;
export const MAX_BRUSH_RADIUS = 12.0;
const MAX_UNDO_STEPS = 20;
const TREE_DRAG_INTERVAL_S = 0.14;

export interface TerrainEditorHooks {
  getCityState: () => CityState | null;
  getCamera: () => THREE.Camera;
  getNaturalHeightField: () => HeightField | null;
  getNativeTrees: () => readonly { x: number; z: number }[];
  onPreviewField: (field: HeightField, edits: TerrainEdits | undefined) => void;
  onCommitEdits: (edits: TerrainEdits | undefined) => void;
  onStateChange?: () => void;
}

function cloneEdits(edits: TerrainEdits | undefined): TerrainEdits | undefined {
  if (!edits || !hasAnyTerrainEdits(edits)) return undefined;
  return {
    subdivisions: edits.subdivisions,
    deltas: edits.deltas ? [...edits.deltas] : undefined,
    trees: edits.trees ? edits.trees.map(t => ({ ...t })) : undefined,
    clearedTreeZones: edits.clearedTreeZones ? edits.clearedTreeZones.map(z => ({ ...z })) : undefined,
  };
}

/**
 * Interactive continuous Terrain & Tree Editor controller.
 * Supports single-click and continuous click-and-drag sculpting with smooth
 * radial falloff, tree planting/clearing inside the same resizable circle marker,
 * undo history, and reset.
 */
export class TerrainEditorController {
  private active = false;
  private mode: TerrainEditorMode = 'raise';
  private radius = 4.5;
  private strength = 1.0;

  private hoveredPoint: { x: number; z: number } | null = null;
  private painting = false;
  private strokeDirty = false;
  private sculptGrid: Float32Array | null = null;
  private workingEdits: TerrainEdits | undefined;
  private treePaintCooldown = 0;

  private undoStack: (TerrainEdits | undefined)[] = [];

  constructor(
    private raycaster: GridRaycaster,
    private marker: TerrainBrushMarker,
    private hooks: TerrainEditorHooks,
  ) {}

  isActive(): boolean {
    return this.active;
  }

  getMode(): TerrainEditorMode {
    return this.mode;
  }

  getRadius(): number {
    return this.radius;
  }

  getStrength(): number {
    return this.strength;
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  setActive(active: boolean): void {
    if (this.active === active) return;
    this.active = active;
    if (!active) {
      this.finishStroke();
      this.hoveredPoint = null;
      this.marker.hide();
    } else {
      this.syncFromCity();
    }
    this.hooks.onStateChange?.();
  }

  setMode(mode: TerrainEditorMode): void {
    this.mode = mode;
    if (this.hoveredPoint && this.active) {
      this.marker.update(this.hoveredPoint.x, this.hoveredPoint.z, this.radius, this.mode);
    }
    this.hooks.onStateChange?.();
  }

  setRadius(radius: number): void {
    this.radius = Math.max(MIN_BRUSH_RADIUS, Math.min(MAX_BRUSH_RADIUS, Math.round(radius * 10) / 10));
    if (this.hoveredPoint && this.active) {
      this.marker.update(this.hoveredPoint.x, this.hoveredPoint.z, this.radius, this.mode);
    }
    this.hooks.onStateChange?.();
  }

  stepRadius(direction: -1 | 1): void {
    const step = this.radius < 3 ? 0.5 : this.radius < 7 ? 1.0 : 1.5;
    this.setRadius(this.radius + direction * step);
  }

  setStrength(strength: number): void {
    this.strength = Math.max(0.25, Math.min(2.0, Math.round(strength * 20) / 20));
    this.hooks.onStateChange?.();
  }

  /** Reset undo stack when switching cities. */
  resetForCity(): void {
    this.finishStroke();
    this.undoStack = [];
    this.syncFromCity();
    this.hooks.onStateChange?.();
  }

  private syncFromCity(): void {
    const city = this.hooks.getCityState();
    this.workingEdits = cloneEdits(city?.terrainEdits);
    this.sculptGrid = createSculptGrid(this.workingEdits, city?.grid.length ?? DEFAULT_GRID_SIZE, SCULPT_SUBDIVISIONS);
  }

  private pushUndoSnapshot(): void {
    const city = this.hooks.getCityState();
    this.undoStack.push(cloneEdits(city?.terrainEdits));
    if (this.undoStack.length > MAX_UNDO_STEPS) {
      this.undoStack.shift();
    }
  }

  hover(screenX: number, screenY: number): void {
    if (!this.active) return;
    const pt = this.raycaster.getWorldPosition(screenX, screenY, this.hooks.getCamera());
    const city = this.hooks.getCityState();
    const limit = city?.grid.length ?? DEFAULT_GRID_SIZE;
    if (!pt || pt.x < 0 || pt.z < 0 || pt.x > limit || pt.z > limit) {
      if (!this.painting) {
        this.hoveredPoint = null;
        this.marker.hide();
      }
      return;
    }
    this.hoveredPoint = pt;
    this.marker.update(pt.x, pt.z, this.radius, this.mode);
  }

  clearHover(): void {
    if (this.painting) return;
    this.hoveredPoint = null;
    this.marker.hide();
  }

  /** Begin a left-click / drag sculpt or tree brush stroke. Returns true if stroke started on the map. */
  startStroke(screenX: number, screenY: number): boolean {
    if (!this.active) return false;
    this.hover(screenX, screenY);
    if (!this.hoveredPoint) return false;
    this.syncFromCity();
    this.pushUndoSnapshot();
    this.painting = true;
    this.strokeDirty = false;
    this.treePaintCooldown = 0;

    // Immediate impulse on pointerdown so single clicks feel crisp and responsive.
    this.applyAtPoint(this.hoveredPoint.x, this.hoveredPoint.z, 0.16, true);
    return true;
  }

  /** Called every animation frame while active to drive smooth continuous drag sculpting. */
  tick(dt: number): void {
    if (!this.active || !this.painting || !this.hoveredPoint) return;
    const clampedDt = Math.min(0.05, Math.max(0.001, dt));
    if (this.mode === 'plant' || this.mode === 'clear') {
      this.treePaintCooldown -= clampedDt;
      if (this.treePaintCooldown <= 0) {
        this.treePaintCooldown = TREE_DRAG_INTERVAL_S;
        this.applyAtPoint(this.hoveredPoint.x, this.hoveredPoint.z, clampedDt, false);
      }
      return;
    }
    this.applyAtPoint(this.hoveredPoint.x, this.hoveredPoint.z, clampedDt, false);
  }

  finishStroke(): void {
    if (!this.painting) return;
    this.painting = false;
    if (!this.strokeDirty) {
      // Nothing changed; pop the unused undo snapshot.
      this.undoStack.pop();
      return;
    }
    const finalEdits = this.buildEncodedEdits();
    this.hooks.onCommitEdits(finalEdits);
    this.hooks.onStateChange?.();
  }

  undo(): boolean {
    if (!this.undoStack.length) return false;
    const prev = this.undoStack.pop();
    this.workingEdits = cloneEdits(prev);
    const city = this.hooks.getCityState();
    this.sculptGrid = createSculptGrid(this.workingEdits, city?.grid.length ?? DEFAULT_GRID_SIZE, SCULPT_SUBDIVISIONS);
    this.hooks.onCommitEdits(this.workingEdits);
    this.marker.refreshHeight();
    this.hooks.onStateChange?.();
    return true;
  }

  resetAll(): void {
    const city = this.hooks.getCityState();
    if (!hasAnyTerrainEdits(city?.terrainEdits)) return;
    this.pushUndoSnapshot();
    this.workingEdits = undefined;
    this.sculptGrid = createSculptGrid(undefined, city?.grid.length ?? DEFAULT_GRID_SIZE, SCULPT_SUBDIVISIONS);
    this.hooks.onCommitEdits(undefined);
    this.marker.refreshHeight();
    this.hooks.onStateChange?.();
  }

  private buildEncodedEdits(): TerrainEdits | undefined {
    const deltas = this.sculptGrid ? encodeSculptDeltas(this.sculptGrid) : [];
    const trees = this.workingEdits?.trees?.length ? this.workingEdits.trees : undefined;
    const clearedTreeZones = this.workingEdits?.clearedTreeZones?.length ? this.workingEdits.clearedTreeZones : undefined;
    if (deltas.length === 0 && !trees && !clearedTreeZones) return undefined;
    return {
      subdivisions: deltas.length > 0 ? SCULPT_SUBDIVISIONS : undefined,
      deltas: deltas.length > 0 ? deltas : undefined,
      trees,
      clearedTreeZones,
    };
  }

  private applyAtPoint(x: number, z: number, dt: number, isInitialClick: boolean): void {
    const city = this.hooks.getCityState();
    if (!city) return;
    const natural = this.hooks.getNaturalHeightField();
    if (!this.sculptGrid) {
      this.sculptGrid = createSculptGrid(this.workingEdits, city.grid.length, SCULPT_SUBDIVISIONS);
    }

    if (this.mode === 'raise' || this.mode === 'lower' || this.mode === 'smooth') {
      const rate = this.mode === 'smooth' ? this.strength * 3.2 : this.strength * 1.9;
      const changed = applyCircleBrush(this.sculptGrid, {
        x,
        z,
        radius: this.radius,
        mode: this.mode,
        strength: rate,
        dt,
        baseField: natural,
        gridSize: city.grid.length,
        subdivisions: SCULPT_SUBDIVISIONS,
        lockBorder: true,
      });
      if (!changed) return;
      this.strokeDirty = true;
      const previewField = wrapHeightFieldWithSculptGrid(natural, this.sculptGrid, city.grid.length, SCULPT_SUBDIVISIONS);
      const previewEdits = this.buildEncodedEdits();
      this.hooks.onPreviewField(previewField, previewEdits);
      this.marker.refreshHeight();
      return;
    }

    const liveField = wrapHeightFieldWithSculptGrid(natural, this.sculptGrid, city.grid.length, SCULPT_SUBDIVISIONS);
    const heightAt = (px: number, pz: number) => liveField.heightAt(px, pz);

    if (this.mode === 'plant') {
      const area = Math.PI * this.radius * this.radius;
      const count = isInitialClick
        ? Math.max(2, Math.min(28, Math.round(area * 0.16 * this.strength)))
        : Math.max(1, Math.min(12, Math.round(area * 0.06 * this.strength)));
      const res = plantTreesInCircle(this.workingEdits, {
        x,
        z,
        radius: this.radius,
        count,
        grid: city.grid,
        heightAt,
        existingNativeTrees: this.hooks.getNativeTrees(),
      });
      if (res.added > 0) {
        this.workingEdits = res.edits;
        this.strokeDirty = true;
        this.hooks.onPreviewField(liveField, this.buildEncodedEdits());
      }
      return;
    }

    if (this.mode === 'clear') {
      const res = clearTreesInCircle(this.workingEdits, {
        x,
        z,
        radius: this.radius,
      });
      this.workingEdits = res.edits;
      this.strokeDirty = true;
      this.hooks.onPreviewField(liveField, this.buildEncodedEdits());
    }
  }
}
