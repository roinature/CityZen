import * as THREE from 'three';
import {
  BuildingType,
  CELL_SIZE,
  isFortificationBuilding,
  issueUnitsOrder,
  setRallyPoint,
  type ArmyUnit,
  type CityState,
} from '@cityzen/shared';
import { groundAt } from '../world/ground.js';

const RALLY_BUILDING_TYPES = new Set<BuildingType>([
  BuildingType.MIL_BARRACKS,
  BuildingType.MIL_ARCHERY_RANGE,
  BuildingType.MIL_STABLES,
  BuildingType.MIL_BLACKSMITH,
  BuildingType.MIL_GRANARY,
]);

export interface CommandModeCallbacks {
  getCityState: () => CityState | null;
  getCamera: () => THREE.Camera;
  getCanvas: () => HTMLCanvasElement;
  getWorldGround?: (cellX: number, cellZ: number) => number | null;
  /** Return false when another tool (build, bulldoze, terrain, explore, etc.) owns pointer input. */
  canHandleInput?: () => boolean;
  onSelectionChange: (unitIds: string[]) => void;
  onOrderIssued?: (summary: string) => void;
  onOrderPing?: (x: number, z: number, kind: 'move' | 'attack' | 'rally') => void;
}

/**
 * Classic C&C / Red Alert overhead RTS point-and-click controller:
 * - Left-click or drag-box select friendly units
 * - Right-click ground to move, enemy unit/camp to attack, or wall/watchtower to garrison
 * - `A` + left-click for Attack-Move; `S` to Hold Position; Ctrl+1..9 / 1..9 control groups
 */
export class CommandMode {
  private active = false;
  private attackMovePending = false;
  private rallyBuildingId: string | null = null;
  private selectedIds: string[] = [];
  private readonly controlGroups = new Map<number, string[]>();

  private dragging = false;
  private dragStart = { x: 0, y: 0 };
  private readonly marquee: HTMLDivElement;

  private readonly raycaster = new THREE.Raycaster();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  constructor(private readonly cb: CommandModeCallbacks) {
    this.marquee = document.createElement('div');
    this.marquee.style.cssText =
      'position:fixed;border:1.5px solid #4ade80;background:rgba(74,222,128,0.16);pointer-events:none;z-index:120;display:none;border-radius:2px;';
    document.body.appendChild(this.marquee);

    const canvas = this.cb.getCanvas();
    canvas.addEventListener('pointerdown', this.onPointerDown, true);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('keydown', this.onKeyDown);
  }

  isActive(): boolean {
    return this.active;
  }

  setActive(next: boolean): void {
    this.active = next;
    this.attackMovePending = false;
    this.rallyBuildingId = null;
    this.dragging = false;
    this.marquee.style.display = 'none';
    this.cb.getCanvas().style.cursor = next ? 'crosshair' : '';
    if (!next) {
      this.selectedIds = [];
      this.cb.onSelectionChange([]);
    }
  }

  beginSetRallyPoint(buildingId: string): void {
    this.active = true;
    this.attackMovePending = false;
    this.rallyBuildingId = buildingId;
    this.cb.getCanvas().style.cursor = 'copy';
  }

  isSettingRallyPoint(): boolean {
    return this.rallyBuildingId !== null;
  }

  clearSelection(): void {
    this.selectedIds = [];
    this.attackMovePending = false;
    this.cb.onSelectionChange([]);
  }

  getSelectedUnitIds(): string[] {
    return [...this.selectedIds];
  }

  selectAllCombatUnits(): void {
    const city = this.cb.getCityState();
    if (!city?.warfare) return;
    this.selectedIds = city.warfare.units
      .filter(u => u.faction === 'player' && u.role !== 'harvester')
      .map(u => u.id);
    this.cb.onSelectionChange(this.selectedIds);
  }

  setAttackMovePending(): void {
    if (this.selectedIds.length === 0) return;
    this.attackMovePending = true;
    this.cb.getCanvas().style.cursor = 'crosshair';
  }

  private screenToCell(clientX: number, clientY: number): { x: number; z: number } | null {
    const canvas = this.cb.getCanvas();
    const rect = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.cb.getCamera());
    const hit = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.groundPlane, hit)) return null;
    return { x: hit.x / CELL_SIZE, z: hit.z / CELL_SIZE };
  }

  private sampleGround(cellX: number, cellZ: number): number {
    const cross = this.cb.getWorldGround?.(cellX, cellZ);
    if (cross !== null && cross !== undefined) return cross;
    return groundAt(cellX, cellZ);
  }

  private canAcceptInput(): boolean {
    return this.active && (this.cb.canHandleInput ? this.cb.canHandleInput() : true);
  }

  private unitToScreen(u: ArmyUnit): { x: number; y: number } {
    const canvas = this.cb.getCanvas();
    const rect = canvas.getBoundingClientRect();
    const pos = new THREE.Vector3(u.x * CELL_SIZE, this.sampleGround(u.x, u.z) + 0.1, u.z * CELL_SIZE);
    pos.project(this.cb.getCamera());
    return {
      x: rect.left + (pos.x * 0.5 + 0.5) * rect.width,
      y: rect.top + (-pos.y * 0.5 + 0.5) * rect.height,
    };
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (!this.canAcceptInput()) return;
    const city = this.cb.getCityState();
    if (!city?.warfare) return;

    // Right-click issues RTS order
    if (e.button === 2) {
      e.preventDefault();
      e.stopPropagation();
      this.handleOrderClick(city, e.clientX, e.clientY, false);
      return;
    }

    if (e.button !== 0) return;

    // Rally point placement
    if (this.rallyBuildingId) {
      e.preventDefault();
      e.stopPropagation();
      const cell = this.screenToCell(e.clientX, e.clientY);
      if (cell) {
        if (this.rallyBuildingId === '__all__') {
          const prodBuildings = city.buildings.filter(b => RALLY_BUILDING_TYPES.has(b.type));
          if (prodBuildings.length > 0) {
            for (const b of prodBuildings) setRallyPoint(city, b.id, cell.x, cell.z);
          } else {
            setRallyPoint(city, '__all__', cell.x, cell.z);
          }
        } else {
          setRallyPoint(city, this.rallyBuildingId, cell.x, cell.z);
        }
        this.cb.onOrderPing?.(cell.x, cell.z, 'rally');
        this.cb.onOrderIssued?.('🚩 Rally flag planted — new soldiers will muster here!');
      }
      this.rallyBuildingId = null;
      this.cb.getCanvas().style.cursor = 'crosshair';
      return;
    }

    // Attack-Move target click
    if (this.attackMovePending) {
      e.preventDefault();
      e.stopPropagation();
      this.handleOrderClick(city, e.clientX, e.clientY, true);
      this.attackMovePending = false;
      return;
    }

    // Start box selection
    e.preventDefault();
    e.stopPropagation();
    this.dragging = true;
    this.dragStart = { x: e.clientX, y: e.clientY };
    this.marquee.style.left = `${e.clientX}px`;
    this.marquee.style.top = `${e.clientY}px`;
    this.marquee.style.width = '0px';
    this.marquee.style.height = '0px';
    this.marquee.style.display = 'block';
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.dragging) return;
    const x0 = Math.min(this.dragStart.x, e.clientX);
    const y0 = Math.min(this.dragStart.y, e.clientY);
    const w = Math.abs(e.clientX - this.dragStart.x);
    const h = Math.abs(e.clientY - this.dragStart.y);
    this.marquee.style.left = `${x0}px`;
    this.marquee.style.top = `${y0}px`;
    this.marquee.style.width = `${w}px`;
    this.marquee.style.height = `${h}px`;
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (!this.dragging) return;
    this.dragging = false;
    this.marquee.style.display = 'none';

    const city = this.cb.getCityState();
    if (!city?.warfare) return;

    const dx = Math.abs(e.clientX - this.dragStart.x);
    const dy = Math.abs(e.clientY - this.dragStart.y);
    const friendly = city.warfare.units.filter(u => u.faction === 'player');

    if (dx < 8 && dy < 8) {
      // Classic C&C "Select and Point":
      // 1. Clicking a friendly soldier selects (or shift-adds) them
      let best: ArmyUnit | null = null;
      let bestDist = 36;
      for (const u of friendly) {
        const sc = this.unitToScreen(u);
        const d = Math.hypot(sc.x - e.clientX, sc.y - e.clientY);
        if (d < bestDist) {
          bestDist = d;
          best = u;
        }
      }
      if (best) {
        this.selectedIds = e.shiftKey
          ? [...new Set([...this.selectedIds, best.id])]
          : [best.id];
      } else if (this.selectedIds.length > 0 && !e.shiftKey) {
        // 2. With soldiers selected, left-clicking an enemy, camp, wall, or ground sends them there!
        this.handleOrderClick(city, e.clientX, e.clientY, true);
        return;
      } else if (!e.shiftKey) {
        this.selectedIds = [];
      }
    } else {
      // Marquee box selection
      const x0 = Math.min(this.dragStart.x, e.clientX);
      const x1 = Math.max(this.dragStart.x, e.clientX);
      const y0 = Math.min(this.dragStart.y, e.clientY);
      const y1 = Math.max(this.dragStart.y, e.clientY);
      const inBox = friendly.filter(u => {
        const sc = this.unitToScreen(u);
        return sc.x >= x0 && sc.x <= x1 && sc.y >= y0 && sc.y <= y1;
      });
      this.selectedIds = inBox.map(u => u.id);
    }
    this.cb.onSelectionChange(this.selectedIds);
  };

  private onContextMenu = (e: MouseEvent): void => {
    if (this.canAcceptInput()) e.preventDefault();
  };

  private handleOrderClick(city: CityState, clientX: number, clientY: number, forceAttackMove: boolean): void {
    if (this.selectedIds.length === 0 || !city.warfare) return;
    const cell = this.screenToCell(clientX, clientY);
    if (!cell) return;

    // 1. Check enemy unit under cursor
    let targetEnemy: ArmyUnit | null = null;
    let bestEnemyDist = 42;
    for (const u of city.warfare.units) {
      if (u.faction !== 'enemy') continue;
      const sc = this.unitToScreen(u);
      const d = Math.hypot(sc.x - clientX, sc.y - clientY);
      if (d < bestEnemyDist) {
        bestEnemyDist = d;
        targetEnemy = u;
      }
    }
    if (targetEnemy) {
      issueUnitsOrder(city, this.selectedIds, { kind: 'attack_unit', targetId: targetEnemy.id });
      this.cb.onOrderPing?.(targetEnemy.x, targetEnemy.z, 'attack');
      this.cb.onOrderIssued?.('⚔ Attacking enemy unit!');
      return;
    }

    // 2. Check AI Rival City facility near clicked cell (Keep, Barracks, Tower, Wall, Mine)
    const rival = city.warfare.rivalCity;
    if (rival && rival.status === 'active') {
      const fac = rival.facilities.find(f => {
        if (f.destroyed) return false;
        const fx = f.x + f.w * 0.5;
        const fz = f.z + f.d * 0.5;
        const hitR = Math.max(f.w, f.d) * 0.75 + 0.9;
        return Math.hypot(fx - cell.x, fz - cell.z) <= hitR;
      });
      if (fac) {
        issueUnitsOrder(city, this.selectedIds, { kind: 'attack_facility', facilityId: fac.id });
        this.cb.onOrderPing?.(fac.x + fac.w * 0.5, fac.z + fac.d * 0.5, 'attack');
        this.cb.onOrderIssued?.(`⚔ Attacking ${fac.label}!`);
        return;
      }
    }

    // 2b. Check enemy camp near clicked cell
    const camp = city.warfare.enemyCamps.find(c => c.active && Math.hypot(c.x - cell.x, c.z - cell.z) < 2.6);
    if (camp) {
      issueUnitsOrder(city, this.selectedIds, { kind: 'attack_camp', campId: camp.id });
      this.cb.onOrderPing?.(camp.x, camp.z, 'attack');
      this.cb.onOrderIssued?.(`⚔ Assaulting ${camp.name}!`);
      return;
    }

    // 3. Check friendly wall/watchtower to garrison
    const gx = Math.floor(cell.x);
    const gz = Math.floor(cell.z);
    const fort = city.buildings.find(
      b => isFortificationBuilding(b.type) && b.position.x === gx && b.position.z === gz,
    );
    if (fort && !forceAttackMove) {
      issueUnitsOrder(city, this.selectedIds, { kind: 'garrison', buildingId: fort.id });
      this.cb.onOrderPing?.(fort.position.x + 0.5, fort.position.z + 0.5, 'move');
      this.cb.onOrderIssued?.('🏹 Garrisoning fortification');
      return;
    }

    // 4. Move or Attack-Move to ground
    issueUnitsOrder(city, this.selectedIds, {
      kind: forceAttackMove ? 'attack_move' : 'move',
      x: cell.x,
      z: cell.z,
    });
    this.cb.onOrderPing?.(cell.x, cell.z, 'move');
    this.cb.onOrderIssued?.(forceAttackMove ? '⚔ Marching to engage!' : 'Moving squad');
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (!this.canAcceptInput()) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    const city = this.cb.getCityState();
    if (!city?.warfare) return;

    if (e.key === 'Escape') {
      this.setActive(false);
      return;
    }
    if ((e.key === 'a' || e.key === 'A') && this.selectedIds.length > 0) {
      this.setAttackMovePending();
      return;
    }
    if ((e.key === 's' || e.key === 'S') && this.selectedIds.length > 0) {
      issueUnitsOrder(city, this.selectedIds, { kind: 'hold' });
      this.cb.onOrderIssued?.('Holding position');
      return;
    }
    // Control groups 1..9
    if (e.key >= '1' && e.key <= '9') {
      const slot = Number(e.key);
      if (e.ctrlKey || e.metaKey) {
        this.controlGroups.set(slot, [...this.selectedIds]);
        this.cb.onOrderIssued?.(`Assigned Squad ${slot}`);
      } else {
        const group = this.controlGroups.get(slot);
        if (group?.length) {
          const alive = new Set(city.warfare.units.filter(u => u.faction === 'player').map(u => u.id));
          this.selectedIds = group.filter(id => alive.has(id));
          this.cb.onSelectionChange(this.selectedIds);
        }
      }
    }
  };
}
