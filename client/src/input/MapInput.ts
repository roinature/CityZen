import type { CameraController } from '../scene/CameraController.js';
import type { BuildMode } from './BuildMode.js';
import type { TerrainEditorController } from './TerrainEditorController.js';

const TAP_SLOP = 8;
/** Maximum time between two taps to count as a double-click / double-tap. */
const DOUBLE_TAP_MS = 320;
/** Maximum distance (px) between two taps to count as a double-click / double-tap. */
const DOUBLE_TAP_SLOP = 16;
/** How long to wait for the release after a move reports that no button is held. */
const RELEASE_GRACE_MS = 120;
/** Radians turned by dragging the height of the map. */
const ORBIT_SPEED = Math.PI * 1.2;

/** Takes over the view while building from a trip: drags turn the trip's camera instead of panning the map. */
export interface MapLook {
  /** Pixels dragged across the view. */
  lookBy(dx: number, dy: number): void;
  /** Above 1 moves the camera farther away. */
  zoomBy(factor: number): void;
}

export class MapInput {
  private pointers = new Map<number, PointerEvent>();
  private start: PointerEvent | null = null;
  private moved = false;
  private cameraOnly = false;
  private drawing = false;
  private sculpting = false;
  /** Optional continuous terrain & tree editor controller. */
  terrainEditor: TerrainEditorController | null = null;
  private orbiting = false;
  /** A one-finger touch drag is sliding a pending placement instead of panning. */
  private adjusting = false;
  /** Set once a move says the button is up but its pointerup has not arrived. */
  private releaseTimer: ReturnType<typeof setTimeout> | null = null;
  /** Most recent primary single tap on the map, for double-click / double-tap detection. */
  private lastTap: { time: number; x: number; y: number } | null = null;
  /** When set, a left-click tap on the map goes here instead of the build tools. */
  onTap: ((clientX: number, clientY: number) => void) | null = null;
  /** When set, a primary double-click / double-tap in pointer mode goes here. */
  onDoubleTap: ((clientX: number, clientY: number) => void) | null = null;
  /** Off while the player is exploring the city: the map is not being edited or panned. */
  enabled = true;
  /** When set, camera gestures go here instead of to the city camera. */
  look: MapLook | null = null;

  constructor(
    private canvas: HTMLCanvasElement,
    private camera: CameraController,
    private build: BuildMode,
    private dismissPicker: () => boolean,
  ) {
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointercancel', this.onCancel);
    canvas.addEventListener('lostpointercapture', this.onCaptureLost);
    // Webviews can deliver release outside the canvas even after capture was requested.
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onCancel);
    canvas.addEventListener('pointerleave', () => {
      if (!this.start) {
        this.build.clearHover();  // keeps a pending touch placement
        this.terrainEditor?.clearHover();
      }
    });
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    canvas.addEventListener('wheel', (event) => {
      event.preventDefault();
      // A trip zooms its own camera from its own wheel handler.
      if (!this.enabled || this.look) return;
      this.camera.zoomByWheel(event.deltaMode === 1 ? event.deltaY * 33 : event.deltaY);
    }, { passive: false });
    window.addEventListener('blur', () => this.cancel());
  }

  cancel(): void {
    const pointerIds = [...this.pointers.keys()];
    this.pointers.clear();
    for (const id of pointerIds) {
      if (this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id);
    }
    this.reset();
  }

  /** Ends a gesture whose pointerup never came: a stroke is built up to where it was last held. */
  private finishMissedRelease(): void {
    const last = this.start && this.pointers.get(this.start.pointerId);
    if (this.sculpting) this.terrainEditor?.finishStroke();
    if (this.drawing && last) this.build.finishDraw(last.clientX, last.clientY);
    this.cancel();
  }

  private clearReleaseTimer(): void {
    if (this.releaseTimer !== null) clearTimeout(this.releaseTimer);
    this.releaseTimer = null;
  }

  private reset(): void {
    this.clearReleaseTimer();
    this.start = null;
    this.orbiting = false;
    this.drawing = false;
    if (this.sculpting) this.terrainEditor?.finishStroke();
    this.sculpting = false;
    if (this.adjusting) this.build.touchDragEnd();
    this.adjusting = false;
    this.canvas.classList.remove('panning');
    this.build.cancelInteraction();
    this.build.clearHover();
  }

  private onDown = (event: PointerEvent): void => {
    if (!this.enabled) return;
    if (event.button < 0 || event.button > 2) return;
    // A fresh mouse/pen press means the previous one was released, even if we never heard.
    if (this.start && event.pointerType !== 'touch' && this.start.pointerId === event.pointerId) this.finishMissedRelease();
    if (this.start && (event.pointerType !== 'touch' || this.start.pointerType !== 'touch')) return;
    if (event.button === 1) event.preventDefault();
    this.pointers.set(event.pointerId, event);
    this.canvas.setPointerCapture(event.pointerId);

    if (this.start) {
      // A second finger: pan/zoom/twist only. A pending touch placement stays put.
      this.cameraOnly = true;
      this.drawing = false;
      if (this.sculpting) this.terrainEditor?.finishStroke();
      this.sculpting = false;
      if (this.adjusting) this.build.touchDragEnd();
      this.adjusting = false;
      this.build.cancelInteraction();
      this.build.clearHover();
      return;
    }

    // A mouse or pen takes over from an unconfirmed touch placement.
    if (event.pointerType !== 'touch') this.build.cancelTouch();

    this.start = event;
    this.cameraOnly = false;
    this.moved = false;
    if (this.dismissPicker()) {
      // The gesture that closes the picker can still pan, but cannot edit the city.
      this.cameraOnly = true;
      return;
    }
    // Right or middle drag orbits; so does a left drag with a modifier, for trackpads.
    this.orbiting = event.pointerType !== 'touch'
      && (event.button !== 0 || event.shiftKey || event.altKey || event.ctrlKey);
    if (this.terrainEditor?.isActive()) {
      if (!this.orbiting && event.button === 0) {
        this.sculpting = this.terrainEditor.startStroke(event.clientX, event.clientY);
      }
      return;
    }
    // Touch draws in two steps (tap, then drag and confirm), driven from onUp/onMove.
    this.drawing = !this.orbiting && event.button === 0 && event.pointerType !== 'touch' && this.build.canDraw();
    if (this.drawing) {
      // No cell under the pointer: fall back to normal handling instead of a dead drag.
      this.drawing = this.build.startDraw(event.clientX, event.clientY);
    } else if (event.button === 0) this.build.hover(event.clientX, event.clientY);
  };

  private onMove = (event: PointerEvent): void => {
    if (!this.enabled) return;
    // No button held mid-gesture: the release is either lost or still on its way. WebKit
    // reports the buttons held now, not when the move happened, so a drag move queued
    // behind a quick release gets here first. Freeze the gesture and give pointerup a
    // moment to supply the real end point; hover must not keep drawing or panning.
    if (this.start && event.pointerType !== 'touch' && this.pointers.has(event.pointerId)) {
      if (event.buttons === 0) {
        this.releaseTimer ??= setTimeout(() => this.finishMissedRelease(), RELEASE_GRACE_MS);
        return;
      }
      this.clearReleaseTimer();
    }
    if (!this.start) {
      if (this.terrainEditor?.isActive()) {
        if (event.pointerType !== 'touch') this.terrainEditor.hover(event.clientX, event.clientY);
        return;
      }
      if (event.pointerType !== 'touch') this.build.hover(event.clientX, event.clientY);
      return;
    }

    const previous = this.pointers.get(event.pointerId);
    if (!previous) return;
    const [first, second] = this.pointers.values();
    this.pointers.set(event.pointerId, event);
    if (second) {
      const nextFirst = first.pointerId === event.pointerId ? event : first;
      const nextSecond = second.pointerId === event.pointerId ? event : second;
      const distance = Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY);
      const angle = Math.atan2(second.clientY - first.clientY, second.clientX - first.clientX);
      const nextAngle = Math.atan2(nextSecond.clientY - nextFirst.clientY, nextSecond.clientX - nextFirst.clientX);
      // Twisting two fingers turns the map with them.
      const twist = Math.atan2(Math.sin(nextAngle - angle), Math.cos(nextAngle - angle));
      if (distance > 30 && !this.look) this.camera.orbit(twist, 0);
      const nextDistance = Math.hypot(nextFirst.clientX - nextSecond.clientX, nextFirst.clientY - nextSecond.clientY);
      this.moveCamera(
        (first.clientX + second.clientX) / 2, (first.clientY + second.clientY) / 2,
        (nextFirst.clientX + nextSecond.clientX) / 2, (nextFirst.clientY + nextSecond.clientY) / 2,
        distance > 1 && nextDistance > 1 ? distance / nextDistance : 1,
      );
      return;
    }

    if (this.sculpting && this.terrainEditor?.isActive()) {
      this.terrainEditor.hover(event.clientX, event.clientY);
      return;
    }
    if (this.drawing) {
      // Keep tracking even over UI/off-canvas (grid position is clamped while dragging).
      this.build.hover(event.clientX, event.clientY);
      return;
    }

    const wasMoving = this.moved || this.cameraOnly;
    this.moved ||= this.exceedsTapSlop(event);
    if (!this.adjusting && this.moved && !this.cameraOnly && event.pointerType === 'touch'
      && this.build.hasTouchPending()) {
      this.adjusting = true;
      this.build.touchDragBegin(this.start.clientX, this.start.clientY);
    }
    if (this.adjusting) {
      this.build.touchDragMove(event.clientX, event.clientY);
      return;
    }
    if (this.orbiting) {
      if (!this.moved) return;
      const from = wasMoving ? previous : this.start;
      const scale = ORBIT_SPEED / this.canvas.clientHeight;
      this.canvas.classList.add('panning');
      this.build.clearHover();
      if (this.look) this.look.lookBy(event.clientX - from.clientX, event.clientY - from.clientY);
      else this.camera.orbit((from.clientX - event.clientX) * scale, (event.clientY - from.clientY) * scale * 0.6);
    } else if (this.cameraOnly || (this.moved && (
      event.pointerType === 'touch' || this.build.getToolMode() === 'pointer' || this.build.isMoving()
    ))) {
      const from = wasMoving ? previous : this.start;
      this.moveCamera(from.clientX, from.clientY, event.clientX, event.clientY);
    } else if (event.pointerType !== 'touch') {
      if (this.isOnMap(event)) this.build.hover(event.clientX, event.clientY);
      else this.build.clearHover();
    }
  };

  private onUp = (event: PointerEvent): void => {
    if (!this.pointers.delete(event.pointerId)) return;
    if (this.pointers.size > 0) return;
    const onMap = this.isOnMap(event);
    if (this.sculpting) {
      this.terrainEditor?.finishStroke();
      this.sculpting = false;
      this.lastTap = null;
    } else if (this.drawing) {
      // Commit even if released over a panel or past the map edge.
      this.build.finishDraw(event.clientX, event.clientY);
      this.lastTap = null;
    } else if (this.terrainEditor?.isActive()) {
      // No-op on right-click release in terrain editor (avoid accidental demolish).
      this.lastTap = null;
    } else if (onMap && !this.cameraOnly && !this.moved && !this.exceedsTapSlop(event)) {
      if (event.button === 0 && this.onTap) {
        this.lastTap = null;
        this.onTap(event.clientX, event.clientY);
      } else if (event.button === 0 && event.pointerType === 'touch' && this.build.touchTap(event.clientX, event.clientY)) {
        // Placed or moved the pending stroke/ghost; it waits for confirmation.
        this.lastTap = null;
      } else if (event.button === 0) {
        const now = performance.now();
        const isDouble = this.onDoubleTap !== null
          && this.build.getToolMode() === 'pointer'
          && !this.build.isMoving()
          && this.lastTap !== null
          && now - this.lastTap.time <= DOUBLE_TAP_MS
          && Math.hypot(event.clientX - this.lastTap.x, event.clientY - this.lastTap.y) <= DOUBLE_TAP_SLOP;
        if (isDouble) {
          this.lastTap = null;
          this.onDoubleTap!(event.clientX, event.clientY);
        } else {
          this.lastTap = this.build.getToolMode() === 'pointer' && !this.build.isMoving()
            ? { time: now, x: event.clientX, y: event.clientY }
            : null;
          this.build.tap(event.clientX, event.clientY);
        }
      }
      if (event.button === 2) {
        this.lastTap = null;
        if (this.build.isMoving()) this.build.cancelMove(true);
        else this.build.demolishAt(event.clientX, event.clientY);
      }
    } else {
      this.lastTap = null;
    }
    this.reset();
    if (onMap && event.pointerType !== 'touch') {
      if (this.terrainEditor?.isActive()) this.terrainEditor.hover(event.clientX, event.clientY);
      else this.build.hover(event.clientX, event.clientY);
    }
  };

  private onCancel = (event: PointerEvent): void => {
    if (this.pointers.has(event.pointerId)) this.cancel();
  };

  /**
   * Capture is normally given up after pointerup, when the pointer is no longer tracked.
   * Losing it mid-gesture means a webview took the release without reporting it: finish
   * the stroke as a missed release instead of throwing it away. A move that still holds
   * the button, or the real pointerup, arriving within the grace period carries on as usual.
   */
  private onCaptureLost = (event: PointerEvent): void => {
    if (!this.pointers.has(event.pointerId)) return;
    if (!this.start || this.start.pointerType === 'touch') {
      this.cancel();
      return;
    }
    this.releaseTimer ??= setTimeout(() => this.finishMissedRelease(), RELEASE_GRACE_MS);
  };

  private exceedsTapSlop(event: PointerEvent): boolean {
    return !!this.start &&
      Math.hypot(event.clientX - this.start.clientX, event.clientY - this.start.clientY) > TAP_SLOP;
  }

  private isOnMap(event: PointerEvent): boolean {
    return document.elementFromPoint(event.clientX, event.clientY) === this.canvas;
  }

  private moveCamera(fromX: number, fromY: number, toX: number, toY: number, zoomFactor = 1): void {
    const bounds = this.canvas.getBoundingClientRect();
    const centerX = bounds.left + bounds.width / 2;
    const centerY = bounds.top + bounds.height / 2;
    this.canvas.classList.add('panning');
    if (this.look) {
      this.look.lookBy(toX - fromX, toY - fromY);
      if (zoomFactor !== 1) this.look.zoomBy(zoomFactor);
      return;
    }
    this.camera.moveMap(fromX - centerX, fromY - centerY, toX - centerX, toY - centerY, bounds.height, zoomFactor);
  }
}
