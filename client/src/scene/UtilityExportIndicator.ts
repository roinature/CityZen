import * as THREE from 'three';
import {
  type CityState,
  type EdgeDirection,
  type UtilityExportDeal,
  type UtilityExportKind,
  type UtilityNeighbor,
  type WorldState,
  CELL_SIZE,
  findUtilityNeighbors,
  getUtilityEdgeCells,
} from '@cityzen/shared';

const KIND_COLOR: Record<UtilityExportKind, number> = {
  power: 0xffd54f,
  water: 0x29b6f6,
  sewage: 0x26a69a,
};
const KIND_LABEL: Record<UtilityExportKind, string> = {
  power: 'Power',
  water: 'Water',
  sewage: 'Sewage',
};
const KIND_UNIT: Record<UtilityExportKind, string> = {
  power: 'MW',
  water: 'm³',
  sewage: 'm³',
};
/** How far outside the map edge each service's beacon stands, in cells, so they never overlap. */
const KIND_OFFSET: Record<UtilityExportKind, number> = {
  power: 0.7,
  water: 1.15,
  sewage: 1.6,
};
const KINDS: readonly UtilityExportKind[] = ['power', 'water', 'sewage'];

/**
 * Marks where power lines, water pipes and sewer pipes cross the map edge
 * toward a neighbouring town.
 *  - A beacon in the service's colour stands just outside each crossing cell:
 *    bright while that service is being sold, faded when the line is connected
 *    but there is no spare capacity to sell.
 *  - While the power, water or sewage layer is open, a floating label per
 *    neighbouring town names it and shows what it buys of that service and
 *    the income per tick. Labels are hidden on the surface view.
 */
export class UtilityExportIndicator {
  private group = new THREE.Group();
  private materials = new Map<string, THREE.MeshStandardMaterial>();
  private postGeometry: THREE.CylinderGeometry;
  private capGeometry: THREE.SphereGeometry;
  private lastKey = '';
  /** The service whose labels are shown, or null on the surface view. */
  private labelKind: UtilityExportKind | null = null;
  private last: { state: CityState; worldState: WorldState | null } | null = null;

  constructor(private scene: THREE.Scene) {
    this.group.name = 'utility-export-indicators';
    this.scene.add(this.group);
    this.postGeometry = new THREE.CylinderGeometry(CELL_SIZE * 0.06, CELL_SIZE * 0.08, CELL_SIZE * 0.7, 8);
    this.postGeometry.translate(0, CELL_SIZE * 0.35, 0);
    this.capGeometry = new THREE.SphereGeometry(CELL_SIZE * 0.16, 12, 8);
    this.capGeometry.translate(0, CELL_SIZE * 0.78, 0);
  }

  /** Show labels for the open utility layer; any other layer hides them. */
  setLayer(layer: string): void {
    const kind = (KINDS as readonly string[]).includes(layer) ? layer as UtilityExportKind : null;
    if (kind === this.labelKind) return;
    this.labelKind = kind;
    if (this.last) this.update(this.last.state, this.last.worldState);
  }

  update(state: CityState, worldState: WorldState | null): void {
    this.last = { state, worldState };
    const gridSize = state.grid.length;
    const neighbors = worldState ? findUtilityNeighbors(state.id, worldState.cities) : [];
    const neighborByDir = new Map<EdgeDirection, UtilityNeighbor>(neighbors.map(n => [n.direction, n]));
    const cells = getUtilityEdgeCells(state.buildings, gridSize).filter(c => neighborByDir.has(c.direction));
    const deals = state.resources.utilityExports?.deals ?? [];

    const key = JSON.stringify([
      gridSize,
      this.labelKind,
      neighbors.map(n => [n.direction, n.name]),
      cells.map(c => `${c.kind}${c.direction}${c.along}`),
      deals.map(d => [d.kind, d.direction, d.amount, d.neighborDemand, d.income]),
    ]);
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.clearMeshes();
    if (cells.length === 0) return;

    const selling = new Set(deals.map(d => `${d.kind}:${d.direction}`));
    for (const cell of cells) {
      const active = selling.has(`${cell.kind}:${cell.direction}`);
      const { x, z } = this.outsidePoint(cell.direction, cell.along + 0.5, KIND_OFFSET[cell.kind], gridSize);
      const material = this.getMaterial(cell.kind, active);
      const post = new THREE.Mesh(this.postGeometry, material);
      const cap = new THREE.Mesh(this.capGeometry, material);
      post.position.set(x, 0, z);
      cap.position.set(x, 0, z);
      this.group.add(post, cap);
    }

    // One label per town for the open layer's service, centred on its crossings.
    const labelKind = this.labelKind;
    if (!labelKind) return;
    for (const [direction, neighbor] of neighborByDir) {
      const edgeCells = cells.filter(c => c.direction === direction && c.kind === labelKind);
      if (edgeCells.length === 0) continue;
      const alongs = edgeCells.map(c => c.along);
      const mid = (Math.min(...alongs) + Math.max(...alongs) + 1) / 2;
      const deal = deals.find(d => d.direction === direction && d.kind === labelKind);
      const label = this.createLabel(neighbor.name, labelKind, deal);
      const { x, z } = this.outsidePoint(direction, mid, 3, gridSize);
      label.position.set(x, CELL_SIZE * 2.2, z);
      this.group.add(label);
    }
  }

  clear(): void {
    this.lastKey = '';
    this.clearMeshes();
  }

  dispose(): void {
    this.clear();
    for (const m of this.materials.values()) m.dispose();
    this.materials.clear();
    this.postGeometry.dispose();
    this.capGeometry.dispose();
    this.scene.remove(this.group);
  }

  // --- Private ---

  /** A point `outward` cells beyond the given edge, `along` cells along it (grid: x east, z south). */
  private outsidePoint(direction: EdgeDirection, along: number, outward: number, gridSize: number): { x: number; z: number } {
    const size = gridSize * CELL_SIZE;
    const a = along * CELL_SIZE;
    const o = outward * CELL_SIZE;
    switch (direction) {
      case 'north': return { x: a, z: -o };
      case 'south': return { x: a, z: size + o };
      case 'west': return { x: -o, z: a };
      case 'east': return { x: size + o, z: a };
    }
  }

  private getMaterial(kind: UtilityExportKind, active: boolean): THREE.MeshStandardMaterial {
    const key = `${kind}:${active}`;
    let material = this.materials.get(key);
    if (!material) {
      material = new THREE.MeshStandardMaterial({
        color: KIND_COLOR[kind],
        emissive: KIND_COLOR[kind],
        emissiveIntensity: active ? 0.9 : 0.05,
        transparent: !active,
        opacity: active ? 1 : 0.4,
      });
      this.materials.set(key, material);
    }
    return material;
  }

  private createLabel(townName: string, kind: UtilityExportKind, deal: UtilityExportDeal | undefined): THREE.Sprite {
    const color = `#${KIND_COLOR[kind].toString(16).padStart(6, '0')}`;
    const lines: Array<{ text: string; color: string }> = [{ text: `→ ${townName}`, color: '#ffffff' }];
    if (deal) {
      lines.push({ text: `${KIND_LABEL[kind]}: ${deal.amount} / ${deal.neighborDemand} ${KIND_UNIT[kind]}`, color });
      lines.push({ text: `+$${deal.income.toFixed(2)}/tick`, color: '#a5d6a7' });
    } else {
      lines.push({ text: `${KIND_LABEL[kind]}: no spare capacity`, color: '#9e9e9e' });
    }

    const font = '600 26px system-ui, sans-serif';
    const lineH = 34;
    const pad = 14;
    const measure = document.createElement('canvas').getContext('2d')!;
    measure.font = font;
    const width = Math.ceil(Math.max(...lines.map(l => measure.measureText(l.text).width)) + pad * 2);
    const height = lines.length * lineH + pad * 2 - 8;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'rgba(18, 22, 30, 0.82)';
    ctx.beginPath();
    ctx.roundRect(0, 0, width, height, 12);
    ctx.fill();
    ctx.font = font;
    ctx.textBaseline = 'top';
    lines.forEach((line, i) => {
      ctx.fillStyle = line.color;
      ctx.fillText(line.text, pad, pad + i * lineH);
    });

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true }));
    const worldPerPx = (CELL_SIZE * 1.6) / lineH;
    sprite.scale.set(width * worldPerPx, height * worldPerPx, 1);
    sprite.renderOrder = 10;
    return sprite;
  }

  private clearMeshes(): void {
    for (const child of [...this.group.children]) {
      this.group.remove(child);
      if (child instanceof THREE.Sprite) {
        child.material.map?.dispose();
        child.material.dispose();
      }
    }
  }
}
