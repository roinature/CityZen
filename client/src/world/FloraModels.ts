import * as THREE from 'three';
import { CELL_SIZE, type HeightField } from '@cityzen/shared';
import type { CityStyle } from './CityStyle.js';
import { FLORA, floraFor, loadFlora, METRE, styleIdOf, type FloraModel, type FloraRole } from './Flora.js';
import { PlantDetail } from './DetailLevels.js';
import { getGround, groundAt, withGround } from './ground.js';

/** A small plant in a park or garden, in grid cells. */
export interface FloraPlacement {
  x: number;
  z: number;
  role: Exclude<FloraRole, 'tree'>;
  /** 0–1: picks the species among the role's plants for the city style. */
  roll: number;
  /** 0–1: the plant's own turn, size and shade, so a bed of one species isn't a row of copies. */
  vary: number;
  /** A specific Flora plant id instead of a choice by role and roll (a park's hedges). */
  plant?: string;
  /** Heading in radians, for plants with a direction (a hedge along a boundary). Random when omitted. */
  angle?: number;
}

/** Height of the lawn a park or garden plant stands on. */
const LAWN_Y = 0.026;
/** Small plants read better a little larger than life from the city camera. */
const SMALL_PLANT_SCALE = 1.25;
const CASTS_SHADOW: ReadonlySet<FloraRole> = new Set(['shrub', 'topiary']);

/** Shrubs, topiary, flowers and grasses from the Flora set, instanced per species. */
export class FloraModels {
  private detail = new PlantDetail('flora');
  readonly group = this.detail.group;
  private ground: HeightField | null = null;
  /** Counts rebuilds, so a download that finishes after the next rebuild is ignored. */
  private generation = 0;
  /** The downloads of the plants of the latest rebuild. */
  private pending: Promise<unknown>[] = [];

  /** Call before drawing each frame: draws each plant as detailed as it looks from the camera. */
  prepareDraw(camera: THREE.Camera): void {
    this.detail.update(camera);
  }

  rebuild(placements: readonly FloraPlacement[], style: CityStyle): void {
    this.clear();
    this.ground = getGround();
    const generation = ++this.generation;
    const id = styleIdOf(style);

    // Each placement's species, chosen from its role's plants for this style.
    const bySpecies = new Map<string, { plant: ReturnType<typeof floraFor>[number]; at: FloraPlacement[] }>();
    for (const p of placements) {
      const choices = p.plant ? FLORA.filter(plant => plant.id === p.plant) : floraFor(p.role, id);
      if (!choices.length) continue;
      const plant = choices[Math.min(choices.length - 1, Math.floor(p.roll * choices.length))];
      const entry = bySpecies.get(plant.id) ?? { plant, at: [] };
      entry.at.push(p);
      bySpecies.set(plant.id, entry);
    }
    this.pending = [...bySpecies.values()].map(({ plant, at }) => loadFlora(plant).then(model => {
      if (generation !== this.generation) return;
      withGround(this.ground, () => this.build(model, at));
    }).catch(error => console.warn(`Flora plant ${plant.name} unavailable.`, error)));
  }

  /** Resolves once the plants of the latest rebuild are drawn (or have failed). */
  async whenReady(): Promise<void> {
    await Promise.all(this.pending);
  }

  private build(model: FloraModel, at: readonly FloraPlacement[]): void {
    const transform = new THREE.Object3D();
    const color = new THREE.Color();
    const shadow = CASTS_SHADOW.has(model.plant.role);
    const meshes = model.parts.map(part => {
      const mesh = new THREE.InstancedMesh(part.geometry, part.material, at.length);
      mesh.name = `flora-${model.plant.id}-${part.foliage ? 'foliage' : 'wood'}`;
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      at.forEach((p, i) => {
        const size = p.angle === undefined ? 0.85 + p.vary * 0.3 : 1;
        transform.position.set(p.x * CELL_SIZE, LAWN_Y + groundAt(p.x, p.z), p.z * CELL_SIZE);
        transform.rotation.set(0, p.angle ?? ((p.vary * 71) % 1) * Math.PI * 2, 0);
        transform.scale.setScalar(METRE * SMALL_PLANT_SCALE * size * CELL_SIZE);
        transform.updateMatrix();
        mesh.setMatrixAt(i, transform.matrix);
        if (part.foliage) mesh.setColorAt(i, color.setScalar(0.9 + ((p.vary * 97) % 1) * 0.16));
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      return { mesh, foliage: part.foliage };
    });
    this.detail.add(meshes);
  }

  clear(): void {
    this.generation++;
    // Geometry and materials belong to the shared Flora cache.
    this.detail.clear();
  }
}
