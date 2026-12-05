import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { INTERIOR_FRONT } from './PascalInterior.js';
import type { BuildingEntrance } from './ObstacleMap.js';
import { makeInteriorPlan, type InteriorBox, type InteriorPlan, type InteriorProp } from './InteriorPlans.js';

const PASCAL_FURNITURE: Readonly<Record<string, string>> = {
  'double-bed': 'bedDouble',
  'single-bed': 'bedSingle',
  'bedside-table': 'cabinetBed',
  sofa: 'loungeSofa',
  'coffee-table': 'tableCoffee',
  'tv-stand': 'cabinetTelevision',
  'dining-table': 'tableRound',
  'dining-chair': 'chair',
  kitchen: 'kitchenSink',
  stove: 'kitchenStove',
  fridge: 'kitchenFridge',
  'shower-square': 'shower',
  toilet: 'toilet',
  'bathroom-sink': 'bathroomSink',
};

const models = new Map<string, Promise<THREE.Group>>();
function loadFurniture(name: string): Promise<THREE.Group> {
  let pending = models.get(name);
  if (!pending) {
    pending = import('three/addons/loaders/GLTFLoader.js')
      .then(({ GLTFLoader }) => new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/kenney-furniture/${name}.glb`))
      .then(gltf => gltf.scene);
    models.set(name, pending);
    // A temporary download failure can be retried on the next visit.
    void pending.catch(() => models.delete(name));
  }
  return pending;
}

/** Furnished residential plans below terrain, isolated from city geometry. */
export class BuildingInterior {
  readonly group = new THREE.Group();
  readonly floor = -20;
  private solids: InteriorBox[] = [];
  private generation = 0;
  private plan: InteriorPlan | null = null;
  private storey = 0;
  private lift: { x: number; z: number } | null = null;
  /** Resolves after this visit's furniture has loaded (fallbacks remain on failure). */
  ready: Promise<void> = Promise.resolve();
  entrance: BuildingEntrance | null = null;

  constructor() {
    this.group.name = 'building-interior';
    this.group.visible = false;
  }

  private box(name: string, x: number, y: number, z: number, w: number, h: number, d: number, color: number): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w * CELL_SIZE, h * CELL_SIZE, d * CELL_SIZE),
      new THREE.MeshBasicMaterial({ color }));
    mesh.name = name;
    mesh.position.set(x * CELL_SIZE, (y + h / 2) * CELL_SIZE, z * CELL_SIZE);
    this.group.add(mesh);
    return mesh;
  }

  private clear(): void {
    this.group.traverse(child => {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        for (const material of materials) material.dispose();
      }
    });
    this.group.clear();
    this.solids = [];
  }

  private async furnish(prop: InteriorProp, generation: number, fallback: THREE.Mesh): Promise<void> {
    try {
      const source = await loadFurniture(prop.model);
      if (generation !== this.generation) return;
      const model = source.clone(true);
      model.rotation.y = prop.yaw ?? 0;
      model.updateMatrixWorld(true);
      const bounds = new THREE.Box3().setFromObject(model);
      const size = bounds.getSize(new THREE.Vector3());
      const center = bounds.getCenter(new THREE.Vector3());
      const scale = Math.min(prop.w / size.x, prop.d / size.z, prop.h / size.y) * CELL_SIZE;
      model.scale.setScalar(scale);
      model.position.set(prop.x * CELL_SIZE - center.x * scale, (prop.y ?? 0) * CELL_SIZE - bounds.min.y * scale,
        prop.z * CELL_SIZE - center.z * scale);
      model.name = `kenney-${prop.model}`;
      // Each visit owns its geometry/material copies; the shared source survives disposal.
      model.traverse(child => {
        if (child instanceof THREE.Mesh) {
          child.geometry = child.geometry.clone();
          child.material = Array.isArray(child.material)
            ? child.material.map(material => material.clone()) : child.material.clone();
        }
      });
      fallback.removeFromParent();
      fallback.geometry.dispose();
      (fallback.material as THREE.Material).dispose();
      this.group.add(model);
    } catch (error) {
      if (generation === this.generation) console.warn(`Interior furniture ${prop.model} unavailable; retaining fallback.`, error);
    }
  }

  enter(entrance: BuildingEntrance, storeyId?: string): void {
    const generation = ++this.generation;
    this.clear();
    this.entrance = entrance;
    const floors = entrance.liveBuilding?.floors ?? [];
    this.storey = Math.max(0, floors.findIndex(floor => floor.id === storeyId));
    const current = floors[this.storey];
    const stacked = floors.length > 1;
    const plan = this.plan = makeInteriorPlan(entrance.key, entrance.label, entrance.interiorPlanId, current, stacked);
    this.group.userData.plan = plan.id;
    this.group.userData.storey = current?.id;
    const { pascal } = plan;
    const height = pascal?.height ?? 0.34;
    const width = plan.halfWidth * 2;
    const depth = INTERIOR_FRONT - plan.back;
    const middle = (plan.back + INTERIOR_FRONT) / 2;
    this.box('oak-floor', 0, -0.025, middle, width, 0.025, depth, 0xb68b61);
    for (let z = plan.back; z < INTERIOR_FRONT; z += 0.1)
      this.box('floorboard', 0, 0.0002, z, width, 0.001, 0.003, 0x98734f);
    if (!stacked && plan.back < -0.25) this.box('bathroom-tiles', (plan.halfWidth + 0.2) / 2, 0.001, (plan.back - 0.25) / 2, plan.halfWidth - 0.2, 0.002, -0.25 - plan.back, 0xb6c7c5);
    this.box('ceiling', 0, height, middle, width + 0.08, 0.025, depth + 0.08, 0xf4eee1);
    const paint = (side: string, fallback: number) =>
      current?.facades.find(facade => facade.side === side)?.interiorColor ?? fallback;
    this.box('back-wall', 0, 0, plan.back - 0.02, width + 0.08, height, 0.04, paint('back', plan.accent));
    this.box('front-wall', 0, 0, INTERIOR_FRONT + 0.02, width + 0.08, height, 0.04, paint('front', 0xe7dfce));
    this.box('side-wall', -plan.halfWidth - 0.02, 0, middle, 0.04, height, depth, paint('left', 0xe7dfce));
    this.box('side-wall', plan.halfWidth + 0.02, 0, middle, 0.04, height, depth, paint('right', 0xe7dfce));
    for (const wall of plan.walls) {
      this.box('partition', wall.x, wall.y ?? 0, wall.z, wall.w, wall.h ?? height, wall.d, wall.color ?? 0xe7dfce);
      if (!wall.y) this.solids.push(wall);
    }
    const door = pascal?.door ?? { x: 0, w: 0.19, h: 0.27, color: undefined };
    if (this.storey === 0) {
      this.box('exit-frame', door.x, 0, INTERIOR_FRONT - 0.008, door.w + 0.04, door.h + 0.02, 0.02, 0xf9f1df);
      this.box('exit-door', door.x, 0, INTERIOR_FRONT - 0.022, door.w, door.h, 0.012, door.color ?? plan.accent);
      this.box('door-handle', door.x - door.w * 0.35, door.h * 0.44, INTERIOR_FRONT - 0.035, 0.012, 0.012, 0.018, 0xe8be67);
    }
    const backWindows = pascal?.backWindows ?? [-plan.halfWidth / 2, plan.halfWidth / 2]
      .map(x => ({ x, y: 0.15, w: 0.32, h: 0.13, color: undefined }));
    const addWindows = (windows: typeof backWindows, z: number, inward: number) => {
      for (const { x, y, w, h, color } of windows) {
        this.box('window-frame', x, y - 0.01, z + inward * 0.008, w + 0.04, h + 0.03, 0.02, color ?? 0xf9f1df);
        this.box('daylight-window', x, y, z + inward * 0.02, w, h, 0.01, 0xadd9e5);
      }
    };
    addWindows(backWindows, plan.back, 1);
    if (pascal) {
      addWindows(pascal.frontWindows, INTERIOR_FRONT, -1);
      for (const [side, sign] of [['left', -1], ['right', 1]] as const) {
        const facade = pascal.facades.find(value => value.side === side);
        for (const window of facade?.openings ?? []) {
          if (window.type !== 'window') continue;
          this.box('window-frame', sign * (plan.halfWidth - 0.008), window.y - 0.01, middle + window.x,
            0.02, window.h + 0.03, window.w + 0.04, window.color ?? 0xf9f1df);
          this.box('daylight-window', sign * (plan.halfWidth - 0.02), window.y, middle + window.x,
            0.01, window.h, window.w, 0xadd9e5);
        }
      }
    }
    // Imported materials retain Kenney's colours and receive light indoors.
    this.group.add(new THREE.AmbientLight(0xffffff, 1.8));
    const light = new THREE.PointLight(0xffedcf, 0.5, 4 * CELL_SIZE, 1);
    light.position.set(0, (height - 0.05) * CELL_SIZE, middle * CELL_SIZE);
    this.group.add(light);
    const furniture = plan.props.map(prop => {
      if (prop.solid !== false) this.solids.push(prop);
      const fallback = this.box(`fallback-${prop.model}`, prop.x, prop.y ?? 0, prop.z, prop.w, prop.h, prop.d, plan.accent);
      return this.furnish(prop, generation, fallback);
    });
    for (const item of current?.items ?? []) {
      const model = item.assetId ? PASCAL_FURNITURE[item.assetId] : undefined;
      const mesh = this.box(model ? `fallback-${model}` : item.name,
        item.x, item.y, item.z, item.w, item.h, item.d, 0xab8b6a);
      mesh.rotation.y = item.yaw;
      const sin = Math.abs(Math.sin(item.yaw)), cos = Math.abs(Math.cos(item.yaw));
      const footprint = { ...item, w: item.w * cos + item.d * sin, d: item.w * sin + item.d * cos };
      this.solids.push(footprint);
      if (model) furniture.push(this.furnish({ ...footprint, model }, generation, mesh));
    }
    this.ready = Promise.all(furniture).then(() => {});
    this.lift = stacked ? this.placeLift(height) : null;
    this.group.position.set(entrance.x * CELL_SIZE, this.floor, entrance.z * CELL_SIZE);
    this.group.visible = true;
  }

  leave(): void {
    ++this.generation;
    this.entrance = null;
    this.group.visible = false;
  }

  blocked(x: number, z: number, radius: number): boolean {
    if (!this.entrance || !this.plan) return true;
    x -= this.entrance.x; z -= this.entrance.z;
    if (Math.abs(x) + radius > this.plan.halfWidth || z - radius < this.plan.back || z + radius > INTERIOR_FRONT) return true;
    return this.solids.some(o => {
      const dx = Math.max(Math.abs(x - o.x) - o.w / 2, 0);
      const dz = Math.max(Math.abs(z - o.z) - o.d / 2, 0);
      return dx * dx + dz * dz < radius * radius;
    });
  }

  entryPosition(): { x: number; z: number } {
    const entrance = this.entrance!;
    const x = entrance.x + (this.plan?.pascal?.door?.x ?? 0);
    for (const z of [0.38, 0.45, 0.5, 0.55, 0.6]) {
      if (!this.blocked(x, entrance.z + z, 0.04)) return { x, z: entrance.z + z };
    }
    return { x: entrance.x, z: entrance.z + 0.38 };
  }

  atExit(x: number, z: number): boolean {
    const doorX = this.plan?.pascal?.door?.x ?? 0;
    return this.storey === 0 && !!this.entrance && Math.hypot(x - this.entrance.x - doorX, z - this.entrance.z - 0.65) < 0.3;
  }

  get storeyId(): string | undefined {
    return this.entrance?.liveBuilding?.floors[this.storey]?.id;
  }

  get storeyName(): string | undefined {
    const floors = this.entrance?.liveBuilding?.floors;
    return floors && floors.length > 1 ? floors[this.storey]?.name : undefined;
  }

  liftDestination(x: number, z: number): string | undefined {
    const index = this.liftIndex(x, z);
    return index === undefined ? undefined : this.entrance?.liveBuilding?.floors[index].name;
  }

  takeLift(x: number, z: number): { x: number; z: number } | undefined {
    const next = this.liftIndex(x, z);
    const entrance = this.entrance;
    if (!entrance?.liveBuilding || next === undefined) return;
    this.enter(entrance, entrance.liveBuilding.floors[next].id);
    return this.landingPosition();
  }

  landingPosition(): { x: number; z: number } {
    const entrance = this.entrance!;
    return this.lift ? { x: entrance.x + this.lift.x, z: entrance.z + this.lift.z - 0.1 } : this.entryPosition();
  }

  private liftIndex(x: number, z: number): number | undefined {
    const entrance = this.entrance;
    if (!entrance?.liveBuilding || !this.lift) return;
    const dx = x - entrance.x - this.lift.x;
    const dz = z - entrance.z - this.lift.z;
    const down = this.storey > 0 ? Math.hypot(dx + 0.085, dz) : Infinity;
    const up = this.storey < entrance.liveBuilding.floors.length - 1 ? Math.hypot(dx - 0.085, dz) : Infinity;
    if (Math.min(down, up) >= 0.145) return;
    return this.storey + (down < up ? -1 : 1);
  }

  private placeLift(height: number): { x: number; z: number } | null {
    const entrance = this.entrance!;
    const plan = this.plan!;
    const exitX = this.storey === 0 ? plan.pascal?.door?.x : undefined;
    // On the ground floor the lift must be in the same walkable area as the street entrance.
    const street = exitX === undefined ? null : this.entryPosition();
    const step = 0.08;
    const reachable = new Set<string>();
    if (street && !this.blocked(street.x, street.z, 0.05)) {
      const queue = [[0, 0]];
      reachable.add('0,0');
      for (let i = 0; i < queue.length; i++) {
        const [x, z] = queue[i];
        for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
          const nx = x + dx, nz = z + dz;
          const key = `${nx},${nz}`;
          if (reachable.has(key) || this.blocked(street.x + nx * step, street.z + nz * step, 0.055)) continue;
          reachable.add(key);
          queue.push([nx, nz]);
        }
      }
    }
    // Find room to stand next to either control. Start near the front of the floor.
    const preferred = [0.42, -0.42, 0, 0.65, -0.65];
    const positions = new Set(preferred);
    for (let x = -plan.halfWidth + 0.17; x < plan.halfWidth - 0.16; x += 0.16) positions.add(x);
    for (let z = INTERIOR_FRONT - 0.035; z >= plan.back + 0.16; z -= 0.16) {
      for (const x of positions) {
        if (exitX !== undefined && Math.hypot(x - exitX, z - INTERIOR_FRONT) < 0.4) continue;
        const clear = [-0.085, 0, 0.085].every(dx =>
          !this.blocked(entrance.x + x + dx, entrance.z + z - 0.1, 0.07));
        if (!clear) continue;
        if (street) {
          const sx = Math.round((entrance.x + x - street.x) / step);
          const sz = Math.round((entrance.z + z - 0.1 - street.z) / step);
          if (!reachable.has(`${sx},${sz}`)) continue;
        }
        const y = Math.min(0.18, height * 0.65);
        this.box('lift-panel', x, y - 0.045, z, 0.245, 0.09, 0.015, 0x35414c);
        for (const direction of [-1, 1]) {
          const next = this.storey + direction;
          if (!entrance.liveBuilding?.floors[next]) continue;
          const arrow = new THREE.Mesh(new THREE.CircleGeometry(0.024 * CELL_SIZE, 3, direction > 0 ? Math.PI / 2 : -Math.PI / 2),
            new THREE.MeshBasicMaterial({ color: 0xf3e2a4, side: THREE.DoubleSide }));
          arrow.name = direction > 0 ? 'lift-up' : 'lift-down';
          arrow.position.set((x + direction * 0.085) * CELL_SIZE, y * CELL_SIZE, (z - 0.009) * CELL_SIZE);
          this.group.add(arrow);
        }
        return { x, z };
      }
    }
    return null;
  }

  dispose(): void {
    ++this.generation;
    this.entrance = null;
    this.group.removeFromParent();
    this.clear();
  }
}
