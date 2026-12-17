import * as THREE from 'three';
import type { EdgeDirection, UtilityExportKind } from '@cityzen/shared';
import { LAYER_ICONS } from './ToolbarIcons.js';
import type { Box } from './TownLabels.js';

/** One connection point to mark: where a service crosses the map edge toward a town. */
export interface ConnectionMarker {
  kind: UtilityExportKind;
  direction: EdgeDirection;
  title: string;
  /** Lines under the title, each with how it should read. */
  details: Array<{ text: string; tone: 'muted' | 'good' | 'bad' }>;
  /** CSS colour of the service. */
  color: string;
  /** Top of the beacon, in world units. */
  anchor: THREE.Vector3;
}

/** Shortest distance between a beacon and the marker above it, in pixels. */
export const STEM = 34;
const GAP = 8;
/** How far a marker's middle stays inside the screen, clear of the tool rails and bars. */
const KEEP_CLEAR = { side: 170, top: 100, bottom: 80 };

/** Middle height for a marker over `foot`, raised until it covers none of `obstacles`. */
export function raiseClear(x: number, foot: number, width: number, height: number, obstacles: readonly Box[]): number {
  let y = foot - STEM - height / 2;
  // Lowest first, so each step up can only meet the ones above.
  for (const other of [...obstacles].sort((a, b) => b.y - a.y)) {
    const beside = Math.abs(other.x - x) < (other.width + width) / 2 + GAP;
    const apart = (other.height + height) / 2 + GAP;
    if (beside && Math.abs(other.y - y) < apart) y = other.y - apart;
  }
  return y;
}

interface Entry {
  marker: ConnectionMarker;
  button: HTMLButtonElement;
  stem: HTMLSpanElement;
  title: HTMLElement;
  details: HTMLSpanElement;
  /** Size on screen, measured only when the text changes; 0 until measured. */
  width: number;
  height: number;
}

/**
 * While a utility layer is open, a button over each connection point of that
 * service, joined to it by a stem. Clicking it opens the contracts there, so
 * the point can be used even when buildings stand in front of its beacon.
 */
export class ConnectionMarkers {
  private container = document.createElement('div');
  private entries = new Map<string, Entry>();
  private compact = false;
  private point = new THREE.Vector3();
  private feet = new Map<Entry, { x: number; y: number }>();

  constructor(parent: HTMLElement, private onOpen: (marker: ConnectionMarker) => void) {
    this.container.className = 'connection-markers';
    parent.append(this.container);
  }

  setMarkers(markers: readonly ConnectionMarker[]): void {
    const keep = new Set(markers.map(m => `${m.kind}:${m.direction}`));
    for (const [key, entry] of this.entries) {
      if (keep.has(key)) continue;
      entry.button.remove();
      entry.stem.remove();
      this.entries.delete(key);
    }
    for (const marker of markers) {
      const key = `${marker.kind}:${marker.direction}`;
      let entry = this.entries.get(key);
      if (!entry) this.entries.set(key, entry = this.createEntry(marker));
      entry.marker = marker;
      entry.title.textContent = marker.title;
      entry.details.replaceChildren(...marker.details.map(line => {
        const span = document.createElement('span');
        span.className = `is-${line.tone}`;
        span.textContent = line.text;
        return span;
      }));
      entry.button.setAttribute('aria-label', [marker.title, ...marker.details.map(d => d.text)].join(', '));
      entry.button.title = 'Open contracts';
      entry.width = 0;
    }
  }

  setHidden(hidden: boolean): void {
    if (this.container.hidden !== hidden) this.container.hidden = hidden;
  }

  /** Zoomed out, only the icons show, leaving room for the towns' own labels. */
  setCompact(compact: boolean): void {
    if (compact === this.compact) return;
    this.compact = compact;
    this.container.classList.toggle('is-compact', compact);
    for (const entry of this.entries.values()) entry.width = 0;
  }

  /** Work out where on screen each beacon is now, in pixels; those out of view are left out. */
  locate(camera: THREE.Camera, canvas: HTMLCanvasElement): Array<{ x: number; y: number }> {
    this.feet.clear();
    if (this.container.hidden || this.entries.size === 0) return [];
    const rect = canvas.getBoundingClientRect();
    for (const entry of this.entries.values()) {
      this.point.copy(entry.marker.anchor).project(camera);
      if (Math.abs(this.point.x) > 1 || Math.abs(this.point.y) > 1 || Math.abs(this.point.z) > 1) continue;
      this.feet.set(entry, {
        x: rect.left + (this.point.x + 1) / 2 * rect.width,
        y: rect.top + (1 - this.point.y) / 2 * rect.height,
      });
    }
    return [...this.feet.values()];
  }

  /** Keep each marker over its beacon, as last located, clear of `obstacles`. */
  update(canvas: HTMLCanvasElement, obstacles: readonly Box[]): void {
    if (this.container.hidden || this.entries.size === 0) return;
    const rect = canvas.getBoundingClientRect();
    const taken = [...obstacles];
    for (const entry of this.entries.values()) {
      const foot = this.feet.get(entry);
      entry.button.hidden = entry.stem.hidden = !foot;
      if (!foot) continue;
      if (!entry.width) {
        entry.width = entry.button.offsetWidth;
        entry.height = entry.button.offsetHeight;
      }
      const { x: footX, y: footY } = foot;
      const x = Math.min(rect.right - KEEP_CLEAR.side, Math.max(rect.left + KEEP_CLEAR.side, footX));
      const raised = raiseClear(x, footY, entry.width, entry.height, taken);
      const y = Math.min(rect.bottom - KEEP_CLEAR.bottom, Math.max(rect.top + KEEP_CLEAR.top, raised));
      taken.push({ x, y, width: entry.width, height: entry.height });
      entry.button.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
      // From the marker's middle, behind it, to the beacon.
      const length = Math.hypot(footX - x, footY - y);
      const angle = Math.atan2(footY - y, footX - x) - Math.PI / 2;
      entry.stem.style.height = `${length}px`;
      entry.stem.style.transform = `translate(${x}px, ${y}px) rotate(${angle}rad)`;
    }
  }

  private createEntry(marker: ConnectionMarker): Entry {
    const stem = document.createElement('span');
    stem.className = 'connection-stem';
    stem.style.setProperty('--service', marker.color);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'hud-button connection-marker';
    button.style.setProperty('--service', marker.color);
    const icon = document.createElement('span');
    icon.className = 'connection-marker-icon';
    icon.innerHTML = marker.kind === 'waste' ? '' : LAYER_ICONS[marker.kind];
    const text = document.createElement('span');
    text.className = 'connection-marker-text';
    const title = document.createElement('strong');
    const details = document.createElement('span');
    details.className = 'connection-marker-details';
    text.append(title, details);
    button.append(icon, text);
    // Stems go first, so every one passes behind every marker.
    this.container.prepend(stem);
    this.container.append(button);
    const entry: Entry = { marker, button, stem, title, details, width: 0, height: 0 };
    button.addEventListener('click', () => this.onOpen(entry.marker));
    return entry;
  }
}
