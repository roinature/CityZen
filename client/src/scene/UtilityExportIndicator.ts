import * as THREE from 'three';
import {
  formatYearly,
  type CityState,
  type EdgeDirection,
  type UtilityExportDeal,
  type UtilityExportKind,
  type UtilityNeighbor,
  type WaterImport,
  type WorldState,
  CELL_SIZE,
  UTILITY_EXPORT_KINDS,
  findUtilityNeighbors,
  getOppositeDirection,
  getUtilityEdgeCells,
  waterCost,
} from '@cityzen/shared';
import { PIPE_HEIGHT, PIPE_RADIUS } from '../world/PipeLayout.js';
import { formatAmount } from '../ui/utilityFormat.js';
import type { ConnectionMarker } from '../ui/ConnectionMarkers.js';

const KIND_COLOR: Record<UtilityExportKind, number> = {
  power: 0xffd54f,
  water: 0x29b6f6,
  sewage: 0x26a69a,
  waste: 0xff8a65,
};
const KIND_LABEL: Record<UtilityExportKind, string> = {
  power: 'Power',
  water: 'Water',
  sewage: 'Sewage',
  waste: 'Waste',
};
const KIND_UNIT: Record<UtilityExportKind, string> = {
  power: 'MW',
  water: 'm³',
  sewage: 'm³',
  waste: 't',
};
/** How far outside the map edge each service's beacon stands, in cells, so they never overlap. */
const KIND_OFFSET: Record<UtilityExportKind, number> = {
  power: 0.7,
  water: 1.15,
  sewage: 1.6,
  waste: 2.05,
};
const KINDS = UTILITY_EXPORT_KINDS;
/** Services with their own map layer, whose labels show while that layer is open. */
const LAYER_KINDS: readonly UtilityExportKind[] = ['power', 'water', 'sewage'];
/** Turns a stub lying along +Z (south) to point out of each edge. */
const STUB_ROTATION: Record<EdgeDirection, number> = {
  south: 0,
  north: Math.PI,
  east: Math.PI / 2,
  west: -Math.PI / 2,
};
/** How far a crossing pipe or line is drawn into the neighbouring plot, in cells. */
const STUB_CELLS = 2.5;
/** Height of the cable on a power line stub, matching the crossarm of a pylon. */
const CABLE_HEIGHT = CELL_SIZE * 1.04;

/** Height of the ball on top of a beacon. */
const CAP_HEIGHT = CELL_SIZE * 0.78;

/** A connection point the player tapped: one service on one edge facing a neighbouring town. */
export interface ConnectionPointHit {
  kind: UtilityExportKind;
  direction: EdgeDirection;
}

/**
 * Marks where power lines, water pipes, sewer pipes and (for waste trucks)
 * roads cross the map edge toward a neighbouring town: the connection points
 * where supply contracts are signed.
 *  - A beacon in the service's colour stands just outside each crossing cell:
 *    glowing while a contract is delivering that service. The open layer's
 *    beacons show through buildings. Beacons can be tapped (see pick) to open
 *    the contracts for that point.
 *  - The pipe or line itself is drawn a little way into the neighbouring plot,
 *    for crossings of this town and for the neighbour's own crossings that
 *    reach this edge, so either side can see where to join up. Power lines
 *    always show; pipes run underground and show only on their own layer.
 *  - While the power, water or sewage layer is open, one marker per
 *    neighbouring town is handed to onMarkers, naming it and what it buys of
 *    that service. There are none on the surface view.
 */
export class UtilityExportIndicator {
  private group = new THREE.Group();
  private materials = new Map<string, THREE.MeshStandardMaterial>();
  private postGeometry: THREE.CylinderGeometry;
  private capGeometry: THREE.SphereGeometry;
  private pipeGeometry: THREE.CylinderGeometry;
  private cableGeometry: THREE.CylinderGeometry;
  private poleGeometry: THREE.CylinderGeometry;
  private poleMaterial: THREE.MeshStandardMaterial;
  /** Invisible, generous targets around each beacon, so a tap does not have to land on the thin post. */
  private hitGeometry: THREE.CylinderGeometry;
  private hitMaterial = new THREE.MeshBasicMaterial({ visible: false });
  private hitTargets: THREE.Mesh[] = [];
  private pickRay = new THREE.Raycaster();
  /** Live state of a neighbouring town, when the connection can provide it. */
  private getTown: (cityId: string) => CityState | null = () => null;
  /** Told what to mark on screen whenever that changes. */
  onMarkers: ((markers: ConnectionMarker[]) => void) | null = null;
  private lastKey = '';
  /** The service whose labels are shown, or null on the surface view. */
  private labelKind: UtilityExportKind | null = null;
  private last: { state: CityState; worldState: WorldState | null } | null = null;

  constructor(private scene: THREE.Scene) {
    this.group.name = 'utility-export-indicators';
    this.scene.add(this.group);
    this.postGeometry = new THREE.CylinderGeometry(CELL_SIZE * 0.06, CELL_SIZE * 0.08, CELL_SIZE * 0.7, 8);
    this.postGeometry.translate(0, CELL_SIZE * 0.35, 0);
    this.capGeometry = new THREE.SphereGeometry(CELL_SIZE * 0.2, 16, 12);
    this.capGeometry.translate(0, CAP_HEIGHT, 0);
    this.hitGeometry = new THREE.CylinderGeometry(CELL_SIZE * 0.22, CELL_SIZE * 0.22, CELL_SIZE * 1.1, 8);
    this.hitGeometry.translate(0, CELL_SIZE * 0.55, 0);
    // Stubs lie along +Z from the map edge; they are turned to face out of each edge.
    this.pipeGeometry = new THREE.CylinderGeometry(PIPE_RADIUS * CELL_SIZE, PIPE_RADIUS * CELL_SIZE, STUB_CELLS * CELL_SIZE, 10);
    this.pipeGeometry.rotateX(Math.PI / 2);
    this.pipeGeometry.translate(0, PIPE_HEIGHT * CELL_SIZE, STUB_CELLS * CELL_SIZE / 2);
    this.cableGeometry = new THREE.CylinderGeometry(CELL_SIZE * 0.018, CELL_SIZE * 0.018, STUB_CELLS * CELL_SIZE, 6);
    this.cableGeometry.rotateX(Math.PI / 2);
    this.cableGeometry.translate(0, CABLE_HEIGHT, STUB_CELLS * CELL_SIZE / 2);
    this.poleGeometry = new THREE.CylinderGeometry(CELL_SIZE * 0.022, CELL_SIZE * 0.042, CABLE_HEIGHT + CELL_SIZE * 0.04, 8);
    this.poleGeometry.translate(0, (CABLE_HEIGHT + CELL_SIZE * 0.04) / 2, STUB_CELLS * CELL_SIZE);
    this.poleMaterial = new THREE.MeshStandardMaterial({ color: 0x90a4ae, roughness: 0.6, metalness: 0.3 });
  }

  /** Where to read neighbouring towns from, so their crossings can be drawn too. */
  setTownSource(getTown: (cityId: string) => CityState | null): void {
    this.getTown = getTown;
  }

  /** Show labels for the open utility layer; any other layer hides them, and the Transport layer the beacons too. */
  setLayer(layer: string): void {
    this.group.visible = layer !== 'transport';
    const kind = (LAYER_KINDS as readonly string[]).includes(layer) ? layer as UtilityExportKind : null;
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

    // The neighbours' own lines and pipes that reach the edge they share with this town,
    // and which services they are selling across it.
    const incoming: Array<{ kind: UtilityExportKind; direction: EdgeDirection; along: number }> = [];
    const buying = new Set<string>();
    for (const neighbor of neighbors) {
      const town = this.getTown(neighbor.cityId);
      if (!town || town.grid.length !== gridSize) continue;
      const facing = getOppositeDirection(neighbor.direction);
      for (const c of getUtilityEdgeCells(town.buildings, gridSize)) {
        if (c.direction === facing) incoming.push({ kind: c.kind, direction: neighbor.direction, along: c.along });
      }
      for (const d of town.resources.utilityExports?.deals ?? []) {
        if (d.cityId === state.id) buying.add(`${d.kind}:${neighbor.direction}`);
      }
    }

    const key = JSON.stringify([
      gridSize,
      this.labelKind,
      neighbors.map(n => [n.direction, n.name]),
      cells.map(c => `${c.kind}${c.direction}${c.along}`),
      incoming.map(c => `${c.kind}${c.direction}${c.along}`),
      [...buying],
      state.resources.waterImports,
      deals.map(d => [d.kind, d.direction, d.amount, d.requested, d.contracted, d.income, d.penalty, d.status]),
    ]);
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.clearMeshes();

    const selling = new Set(deals.filter(d => d.amount > 0).map(d => `${d.kind}:${d.direction}`));

    // Pipe and line stubs running into the neighbouring plot, one per crossing cell.
    const stubbed = new Set<string>();
    for (const cell of [...cells, ...incoming]) {
      const id = `${cell.kind}:${cell.direction}:${cell.along}`;
      if (stubbed.has(id)) continue;
      stubbed.add(id);
      // Waste trucks use the road itself, which is already drawn crossing the edge.
      if (cell.kind === 'waste') continue;
      if (cell.kind !== 'power' && cell.kind !== this.labelKind) continue;
      const flowing = selling.has(`${cell.kind}:${cell.direction}`) || buying.has(`${cell.kind}:${cell.direction}`);
      this.addStub(cell.kind, cell.direction, cell.along, gridSize, flowing);
    }
    for (const cell of cells) {
      const active = selling.has(`${cell.kind}:${cell.direction}`);
      const { x, z } = this.outsidePoint(cell.direction, cell.along + 0.5, KIND_OFFSET[cell.kind], gridSize);
      const onTop = cell.kind === this.labelKind;
      const material = this.getMaterial(cell.kind, active, onTop);
      const post = new THREE.Mesh(this.postGeometry, material);
      const cap = new THREE.Mesh(this.capGeometry, material);
      post.position.set(x, 0, z);
      cap.position.set(x, 0, z);
      if (onTop) post.renderOrder = cap.renderOrder = 10;
      const hit = new THREE.Mesh(this.hitGeometry, this.hitMaterial);
      hit.position.set(x, 0, z);
      hit.userData.connectionPoint = { kind: cell.kind, direction: cell.direction } satisfies ConnectionPointHit;
      this.hitTargets.push(hit);
      this.group.add(post, cap, hit);
    }

    // One marker per town for the open layer's service, on the middle one of its crossings.
    const markers: ConnectionMarker[] = [];
    const kind = this.labelKind;
    if (kind) {
      for (const [direction, neighbor] of neighborByDir) {
        const alongs = cells.filter(c => c.direction === direction && c.kind === kind).map(c => c.along).sort((a, b) => a - b);
        if (alongs.length === 0) continue;
        const { x, z } = this.outsidePoint(direction, alongs[alongs.length >> 1] + 0.5, KIND_OFFSET[kind], gridSize);
        markers.push({
          kind,
          direction,
          color: `#${KIND_COLOR[kind].toString(16).padStart(6, '0')}`,
          anchor: new THREE.Vector3(x, CAP_HEIGHT, z),
          ...this.describe(neighbor.name, kind, deals.find(d => d.direction === direction && d.kind === kind),
            kind === 'water' ? state.resources.waterImports?.find(i => i.direction === direction) : undefined),
        });
      }
    }
    this.onMarkers?.(markers);
  }

  clear(): void {
    this.lastKey = '';
    this.last = null;
    this.clearMeshes();
    this.onMarkers?.([]);
  }

  /**
   * The connection point under a screen position, if any.
   * `ndc` is the pointer in normalised device coordinates (-1..1).
   */
  pick(ndc: THREE.Vector2, camera: THREE.Camera): ConnectionPointHit | null {
    if (!this.group.visible || this.hitTargets.length === 0) return null;
    this.group.updateMatrixWorld();
    this.pickRay.setFromCamera(ndc, camera);
    const hit = this.pickRay.intersectObjects(this.hitTargets, false)[0];
    return (hit?.object.userData.connectionPoint as ConnectionPointHit | undefined) ?? null;
  }

  dispose(): void {
    this.clear();
    for (const m of this.materials.values()) m.dispose();
    this.materials.clear();
    this.postGeometry.dispose();
    this.capGeometry.dispose();
    this.pipeGeometry.dispose();
    this.cableGeometry.dispose();
    this.poleGeometry.dispose();
    this.poleMaterial.dispose();
    this.hitGeometry.dispose();
    this.hitMaterial.dispose();
    this.scene.remove(this.group);
  }

  // --- Private ---

  /** A short run of pipe, or cable on a pole, from the edge cell out into the neighbouring plot. */
  private addStub(kind: UtilityExportKind, direction: EdgeDirection, along: number, gridSize: number, flowing: boolean): void {
    const { x, z } = this.outsidePoint(direction, along + 0.5, 0, gridSize);
    const rotation = STUB_ROTATION[direction];
    const material = this.getMaterial(kind, flowing);
    const parts = kind === 'power'
      ? [new THREE.Mesh(this.cableGeometry, material), new THREE.Mesh(this.poleGeometry, this.poleMaterial)]
      : [new THREE.Mesh(this.pipeGeometry, material)];
    for (const part of parts) {
      part.position.set(x, 0, z);
      part.rotation.y = rotation;
      this.group.add(part);
    }
  }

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

  private getMaterial(kind: UtilityExportKind, active: boolean, onTop = false): THREE.MeshStandardMaterial {
    const key = `${kind}:${active}:${onTop}`;
    let material = this.materials.get(key);
    if (!material) {
      material = new THREE.MeshStandardMaterial({
        color: KIND_COLOR[kind],
        emissive: KIND_COLOR[kind],
        emissiveIntensity: active ? 0.9 : 0.35,
        // Drawn with the see-through things, after the buildings it has to show over.
        transparent: onTop,
        depthTest: !onTop,
      });
      this.materials.set(key, material);
    }
    return material;
  }

  /** What a marker says about the trade with a town. */
  private describe(townName: string, kind: UtilityExportKind, deal: UtilityExportDeal | undefined, bought?: WaterImport): Pick<ConnectionMarker, 'title' | 'details'> {
    const details: ConnectionMarker['details'] = [];
    if (bought) {
      details.push({ text: `Buying ${formatAmount(bought.amount)} ${KIND_UNIT.water}`, tone: 'muted' });
      details.push({ text: `−${formatYearly(waterCost(bought.amount, bought.price))}`, tone: 'bad' });
    }
    if (deal) {
      details.push({ text: `Selling ${formatAmount(deal.amount)} / ${formatAmount(deal.contracted)} ${KIND_UNIT[kind]}`, tone: 'muted' });
      details.push({ text: `+${formatYearly(deal.income)}`, tone: 'good' });
      if (deal.penalty > 0) details.push({ text: `−${formatYearly(deal.penalty)} shortfall`, tone: 'bad' });
    }
    if (details.length > 0) return { title: `${KIND_LABEL[kind]} · ${townName}`, details };
    return { title: `Sell ${KIND_LABEL[kind].toLowerCase()} to ${townName}`, details: [{ text: 'No contract yet', tone: 'muted' }] };
  }

  private clearMeshes(): void {
    this.hitTargets = [];
    this.group.clear();
  }
}
