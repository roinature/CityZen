import * as THREE from 'three';
import { CELL_SIZE, findUnconnectedRoadCells, isRoadDrivable, isUnderConstruction, getEffectiveSize, roadCellKey, type CityState } from '@cityzen/shared';
import { groundAt } from '../world/ground.js';

/** Just over the sidewalks, and under the cars. */
const LIFT = 0.045;
/** Quads along each side of a cell, so the marking follows sloping ground. */
const STEPS = 2;

/** Marks every cell of an unconnected road: a red tint with a no-entry sign. */
export class UnconnectedRoadOverlay {
  readonly group = new THREE.Group();
  private material: THREE.MeshBasicMaterial | null = null;
  private cells: number[] = [];
  private size = 0;

  constructor(scene: THREE.Object3D) {
    this.group.name = 'unconnected-roads';
    scene.add(this.group);
  }

  /** Pass the full layout: a link still being built already counts as a connection. */
  update(state: CityState): void {
    const size = state.grid.length;
    const unconnected = findUnconnectedRoadCells(state.buildings, size);
    const cells: number[] = [];
    if (unconnected.size) {
      for (const b of state.buildings) {
        if (!isRoadDrivable(b.type) || isUnderConstruction(b, state.clock?.gameTimeMs ?? 0)) continue;
        const { w, d } = getEffectiveSize(b.type, b.orientation);
        for (let x = b.position.x; x < b.position.x + w; x++) {
          for (let z = b.position.z; z < b.position.z + d; z++) {
            const key = roadCellKey(x, z, size);
            // Each cell once, even where a crossing shares it with a road.
            if (unconnected.delete(key)) cells.push(key);
          }
        }
      }
    }
    if (size === this.size && cells.length === this.cells.length && cells.every((c, i) => c === this.cells[i])) return;
    this.cells = cells;
    this.size = size;
    this.draw();
  }

  /** Lay the markings again, once the town's ground has changed. */
  refresh(): void {
    this.draw();
  }

  clear(): void {
    this.cells = [];
    this.draw();
  }

  private draw(): void {
    for (const child of [...this.group.children]) {
      this.group.remove(child);
      (child as THREE.Mesh).geometry.dispose();
    }
    if (!this.cells.length) return;

    const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
    for (const cell of this.cells) {
      const cx = Math.floor(cell / this.size), cz = cell % this.size;
      const base = positions.length / 3;
      for (let i = 0; i <= STEPS; i++) {
        for (let j = 0; j <= STEPS; j++) {
          const x = cx + i / STEPS, z = cz + j / STEPS;
          positions.push(x * CELL_SIZE, groundAt(x, z) + LIFT, z * CELL_SIZE);
          uvs.push(i / STEPS, 1 - j / STEPS);
        }
      }
      for (let i = 0; i < STEPS; i++) {
        for (let j = 0; j < STEPS; j++) {
          const a = base + i * (STEPS + 1) + j, b = a + STEPS + 1;
          indices.push(a, a + 1, b, a + 1, b + 1, b);
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    this.material ??= new THREE.MeshBasicMaterial({
      map: signTexture(),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.group.add(new THREE.Mesh(geometry, this.material));
  }
}

function signTexture(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgba(229, 57, 53, 0.35)';
  ctx.fillRect(0, 0, 128, 128);
  const disc = (radius: number, color: string) => {
    ctx.beginPath();
    ctx.arc(64, 64, radius, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  };
  disc(36, '#ffffff');
  disc(31, '#d32f2f');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(43, 57, 42, 14);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
