import * as THREE from 'three';
import { evaluateBusNetwork, routeBusLine, type BusLine, type CityState, type Position } from '@cityzen/shared';
import { groundAt } from '../world/ground.js';

/** How high above the road the route ribbon floats, so it reads over cars. */
const RIBBON_Y = 0.32;
const RIBBON_RADIUS = 0.045;
const PIN_Y = 0.75;

/**
 * Draws bus lines on the map: a coloured ribbon along the route and a
 * numbered pin over each stop. Shown while a line is being drawn, and for
 * the lines of a selected Bus Depot.
 */
export class BusLineOverlay {
  readonly group = new THREE.Group();
  private labels = new Map<string, THREE.Texture>();

  constructor(scene: THREE.Object3D) {
    this.group.name = 'bus-lines';
    this.group.renderOrder = 10;
    scene.add(this.group);
  }

  /**
   * Shows `lines` (faded unless in `focus`) and, while editing, the `draft`
   * line on top. Pass no lines and no draft to hide the overlay.
   */
  show(state: CityState | null, lines: readonly BusLine[], focus: ReadonlySet<string>, draft?: BusLine | null): void {
    this.clear();
    if (!state) return;
    const report = lines.length ? evaluateBusNetwork(state) : null;
    for (const line of lines) {
      if (draft && line.id === draft.id) continue;
      const route = report?.routes.get(line.id);
      this.drawLine(line, route?.ok ? route.path : null, focus.has(line.id) ? 1 : 0.35);
    }
    if (draft) {
      const route = draft.stops.length ? routeBusLine(state, draft) : null;
      this.drawLine(draft, route?.ok ? route.path : null, 1);
    }
  }

  clear(): void {
    for (const child of [...this.group.children]) {
      this.group.remove(child);
      child.traverse(obj => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Sprite) {
          // Sprites share one geometry across three.js; only meshes own theirs.
          if (obj instanceof THREE.Mesh) obj.geometry.dispose();
          const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of materials) m.dispose();
        }
      });
    }
  }

  private drawLine(line: BusLine, path: readonly Position[] | null, opacity: number): void {
    const color = new THREE.Color(line.color);
    if (path && path.length > 1) {
      const points = path.map(p => new THREE.Vector3(p.x + 0.5, groundAt(p.x + 0.5, p.z + 0.5) + RIBBON_Y, p.z + 0.5));
      const curve = new THREE.CurvePath<THREE.Vector3>();
      for (let i = 1; i < points.length; i++) curve.add(new THREE.LineCurve3(points[i - 1], points[i]));
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, Math.max(8, points.length * 2), RIBBON_RADIUS, 6, false),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85 * opacity, depthWrite: false }),
      );
      tube.renderOrder = 10;
      this.group.add(tube);
    }
    line.stops.forEach((stop, i) => this.group.add(this.pin(stop, i + 1, line.color, opacity)));
  }

  /** A numbered disc floating over a stop, always facing the camera. */
  private pin(stop: Position, n: number, color: string, opacity: number): THREE.Sprite {
    const material = new THREE.SpriteMaterial({
      map: this.label(n, color),
      transparent: true,
      opacity,
      depthTest: false,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(material);
    const x = stop.x + 0.5, z = stop.z + 0.5;
    sprite.position.set(x, groundAt(x, z) + PIN_Y, z);
    sprite.scale.setScalar(0.55);
    sprite.renderOrder = 11;
    return sprite;
  }

  private label(n: number, color: string): THREE.Texture {
    const key = `${n}:${color}`;
    const cached = this.labels.get(key);
    if (cached) return cached;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    ctx.beginPath();
    ctx.arc(32, 32, 28, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(n), 32, 34);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    this.labels.set(key, texture);
    return texture;
  }
}
