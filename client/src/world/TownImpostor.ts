import { setParcelFrontages } from './ParcelFrontage.js';
import { subdivideFrontage } from './StreetFrontage.js';
import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { createFacadeMaterial, type Massing } from './CityBuildings.js';
import type { Obstacle } from './explore/ObstacleMap.js';
import { tintImpostorColor, type ImpostorPalette } from './eraWorld.js';

export { resolveImpostorPalette, type ImpostorPalette } from './eraWorld.js';

/** How deep a plinth reaches below its deck, enough to meet the ground on a slope. */
const PLINTH_DEPTH = 1.5;

/**
 * A town as seen from afar, in three draw calls: its buildings as plain
 * masses with the real facade shader (so windows still light up at night),
 * their roofs, and the hipped roofs of houses. It is built once from what
 * the full town drew, and does nothing per frame; CityRenderer shows it in
 * place of the buildings, models and street life while the town is distant.
 */
export class TownImpostor {
  readonly group = new THREE.Group();

  /**
   * `massing`: the buildings (see CityBuildings.getMassing). `solids`: other
   * things drawn as plain concrete boxes, like service models and plinths.
   * `night` is the buildings' own uniform, so the windows light up in step.
   */
  constructor(
    massing: readonly Massing[],
    solids: readonly Obstacle[],
    night: { value: number },
    concrete: number,
    /**
     * The town's own era palette (see resolveImpostorPalette). When given and tinted,
     * the distant town takes its era's wall, roof and accent colours, so mixed-era
     * worlds show each neighbour's culture on the horizon.
     */
    palette?: ImpostorPalette | null,
  ) {
    const era = palette && palette.tint > 0 ? palette : null;
    this.group.name = 'town-impostor';
    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();
    const place = (x0: number, x1: number, z0: number, z1: number, y: number, h: number, oriented?: Obstacle['oriented']) => {
      if (oriented) return matrix.makeRotationY(oriented.yaw)
        .scale(new THREE.Vector3(oriented.hx * 2 * CELL_SIZE, h * CELL_SIZE, oriented.hz * 2 * CELL_SIZE))
        .setPosition(oriented.cx * CELL_SIZE, y * CELL_SIZE, oriented.cz * CELL_SIZE);
      return matrix.makeScale((x1 - x0) * CELL_SIZE, h * CELL_SIZE, (z1 - z0) * CELL_SIZE)
        .setPosition((x0 + x1) / 2 * CELL_SIZE, y * CELL_SIZE, (z0 + z1) / 2 * CELL_SIZE);
    };

    if (massing.length) {
      const geometry = massing.some(m => m.parcelFrame) ? subdivideFrontage(unitBox()) : unitBox();
      const facade = new Float32Array(massing.length * 3);
      massing.forEach((m, i) => facade.set([m.kind, m.seed, m.facade], i * 3));
      geometry.setAttribute('facade', new THREE.InstancedBufferAttribute(facade, 3));
      const facadeMaterial = createFacadeMaterial(night);
      if (era) tintNightWindows(facadeMaterial, era.windowGlow);
      const walls = this.add('impostor-walls', geometry, facadeMaterial, massing.length);
      massing.forEach((m, i) => {
        walls.setMatrixAt(i, place(m.x0, m.x1, m.z0, m.z1, m.base, m.wall, m.oriented));
        walls.setColorAt(i, color.setHex(era ? tintImpostorColor(m.color, era.wall, era.tint) : m.color));
      });
      if (massing.some(m => m.parcelFrame)) setParcelFrontages(walls, massing.map(m => m.parcelFrame));
    }

    const flat = massing.filter(m => !m.hip && m.roof > 0);
    const boxes = flat.length + solids.length;
    if (boxes) {
      const mesh = this.add('impostor-boxes', flat.some(m=>m.parcelFrame) ? subdivideFrontage(unitBox()) : unitBox(), new THREE.MeshStandardMaterial({ roughness: 0.9 }), boxes);
      flat.forEach((m, i) => {
        mesh.setMatrixAt(i, place(m.x0, m.x1, m.z0, m.z1, m.base + m.wall, m.roof, m.oriented));
        mesh.setColorAt(i, color.setHex(era ? tintImpostorColor(m.roofColor, era.roof, era.tint) : m.roofColor));
      });
      solids.forEach((o, i) => {
        const base = o.walkable ? o.top - PLINTH_DEPTH : o.base ?? 0;
        mesh.setMatrixAt(flat.length + i, place(o.x0, o.x1, o.z0, o.z1, base, o.walkable ? PLINTH_DEPTH : o.top, o.oriented));
        mesh.setColorAt(flat.length + i, color.setHex(era && !o.walkable ? tintImpostorColor(concrete, era.concrete, era.tint) : concrete));
      });
      if(flat.some(m=>m.parcelFrame)) setParcelFrontages(mesh, [...flat.map(m=>m.parcelFrame), ...solids.map(()=>undefined)]);
    }

    const hips = massing.filter(m => m.hip);
    if (hips.length) {
      let geometry: THREE.BufferGeometry = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1).rotateY(Math.PI / 4).translate(0, 0.5, 0);
      if(hips.some(m=>m.parcelFrame)) geometry = subdivideFrontage(geometry);
      const mesh = this.add('impostor-hips', geometry, new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), hips.length);
      hips.forEach((m, i) => {
        mesh.setMatrixAt(i, place(m.x0, m.x1, m.z0, m.z1, m.base + m.wall, m.roof, m.oriented));
        mesh.setColorAt(i, color.setHex(era ? tintImpostorColor(m.roofColor, era.roof, era.tint) : m.roofColor));
      });
      if(hips.some(m=>m.parcelFrame)) setParcelFrontages(mesh, hips.map(m=>m.parcelFrame));
    }

    for (const child of this.group.children) {
      const mesh = child as THREE.InstancedMesh;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }

  private add(name: string, geometry: THREE.BufferGeometry, material: THREE.Material, count: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const child of this.group.children) {
      const mesh = child as THREE.InstancedMesh;
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.userData.parcelAtlas?.dispose(); mesh.customDepthMaterial?.dispose(); mesh.customDistanceMaterial?.dispose();
      mesh.dispose();
    }
    this.group.clear();
  }
}

/**
 * Colours the facade shader's night window glow for an era. The glow keeps its own
 * brightness and takes the era's hue, so a neon town's windows glow its accent colour
 * and an underwater colony's glow cyan, while the shared facade shader stays as it is.
 */
function tintNightWindows(material: THREE.MeshStandardMaterial, glow: number): void {
  const base = material.onBeforeCompile;
  const baseKey = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    base.call(material, shader, renderer);
    shader.uniforms.uEraGlow = { value: new THREE.Color(glow) };
    shader.fragmentShader = shader.fragmentShader
      .replace('uniform float uNight;', 'uniform float uNight;\nuniform vec3 uEraGlow;')
      .replace(
        'totalEmissiveRadiance += facadeLit * uNight;',
        'float eraLit = dot(facadeLit, vec3(0.2126, 0.7152, 0.0722));\n'
        + '        totalEmissiveRadiance += mix(facadeLit, uEraGlow * eraLit * 1.35, 0.8) * uNight;',
      );
  };
  material.customProgramCacheKey = () => `${baseKey()}|era-glow`;
}

function unitBox(): THREE.BufferGeometry {
  return new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
}
