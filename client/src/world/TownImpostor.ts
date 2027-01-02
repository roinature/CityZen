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
 * their roofs, and the hipped roofs of houses. A DLC town follows its era:
 * older eras have plain walls, those with pitched roofs have them on every
 * building, and its landmarks, in a fourth call, keep their own outlines. It is built once from what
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
    /** The pack's landmarks, merged and in place (see mergeLandmarks). Disposed of with the town. */
    landmarks?: THREE.BufferGeometry | null,
  ) {
    const era = palette && palette.tint > 0 ? palette : null;
    if (era?.pitchedRoofs) massing = massing.map(pitchRoof);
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
      const facadeMaterial = era?.plainWalls ? createPlainWallMaterial(night, era.windowGlow) : createFacadeMaterial(night);
      if (era && !era.plainWalls) tintNightWindows(facadeMaterial, era.windowGlow);
      const walls = this.add('impostor-walls', geometry, facadeMaterial, massing.length);
      massing.forEach((m, i) => {
        walls.setMatrixAt(i, place(m.x0, m.x1, m.z0, m.z1, m.base, m.wall, m.oriented));
        walls.setColorAt(i, color.setHex(era && !isField(m) ? tintImpostorColor(m.color, era.wall, era.tint) : m.color));
      });
      if (massing.some(m => m.parcelFrame)) setParcelFrontages(walls, massing.map(m => m.parcelFrame));
    }

    const flat = massing.filter(m => !m.hip && m.roof > 0);
    const boxes = flat.length + solids.length;
    if (boxes) {
      const mesh = this.add('impostor-boxes', flat.some(m=>m.parcelFrame) ? subdivideFrontage(unitBox()) : unitBox(), new THREE.MeshStandardMaterial({ roughness: 0.9 }), boxes);
      flat.forEach((m, i) => {
        mesh.setMatrixAt(i, place(m.x0, m.x1, m.z0, m.z1, m.base + m.wall, m.roof, m.oriented));
        mesh.setColorAt(i, color.setHex(era && !isField(m) ? tintImpostorColor(m.roofColor, era.roof, era.tint) : m.roofColor));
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

    if (landmarks) {
      const mesh = new THREE.Mesh(landmarks, new THREE.MeshStandardMaterial({ roughness: 0.9, vertexColors: true }));
      mesh.name = 'impostor-landmarks';
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
    }

    for (const mesh of this.group.children) {
      if (!(mesh instanceof THREE.InstancedMesh)) continue;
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
      const mesh = child as THREE.Mesh;
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.userData.parcelAtlas?.dispose(); mesh.customDepthMaterial?.dispose(); mesh.customDistanceMaterial?.dispose();
      if (mesh instanceof THREE.InstancedMesh) mesh.dispose();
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

/** A farm's field: coloured earth, which has neither walls nor a roof to take the era's colours. */
function isField(m: Massing): boolean {
  return m.wall + m.roof < 0.05;
}

/**
 * A flat-topped block under a pitched roof, as an era with pitched roofs has it up
 * close. It stands as tall as before, since an imported model's height counts its roof.
 */
function pitchRoof(m: Massing): Massing {
  // Fields, and works parts such as chimneys and tanks, which are nearly all roof.
  if (m.hip || m.wall <= 0.05) return m;
  const top = m.wall + m.roof;
  const [w, d] = m.oriented ? [m.oriented.hx * 2, m.oriented.hz * 2] : [m.x1 - m.x0, m.z1 - m.z0];
  const roof = Math.max(m.roof, Math.min(0.28, Math.min(w, d) * 0.32, top * 0.4));
  return { ...m, wall: top - roof, roof, hip: true };
}

/**
 * Walls of an era before glass and electric light: masonry or timber with a door and
 * a few small openings, some with lamplight in them at night.
 */
function createPlainWallMaterial(night: { value: number }, glow: number): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.92 });
  material.customProgramCacheKey = () => 'cityzen-plain-walls-v1';
  const varyings = `#include <common>
    varying vec3 vWall;
    varying vec3 vWallNormal;
    varying vec3 vWallSize;
    varying float vWallSeed;`;
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { uNight: night, uEraGlow: { value: new THREE.Color(glow) } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `${varyings}\nattribute vec3 facade;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vWallSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vWall = position * vWallSize;
        vWallNormal = normal;
        vWallSeed = facade.y;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `${varyings}
        uniform float uNight;
        uniform vec3 uEraGlow;
        float wallLamp;
        float wallHash(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        wallLamp = 0.0;
        if (abs(vWallNormal.y) < 0.5) {
          bool side = abs(vWallNormal.x) > 0.5;
          float span = side ? vWallSize.z : vWallSize.x;
          float along = (side ? vWall.z : vWall.x) + span * 0.5;
          float columns = max(1.0, floor(span / 0.3 + 0.25));
          float floors = max(1.0, floor(vWallSize.y / 0.3 + 0.2));
          vec2 at = vec2(along / span * columns, vWall.y / vWallSize.y * floors);
          vec2 cell = floor(at), f = fract(at);
          float roll = wallHash(cell + vWallSeed * 71.0 + (side ? 13.0 : 0.0));
          bool door = cell.y < 0.5 && cell.x == floor(columns * 0.5);
          bool opening = door
            ? f.x > 0.33 && f.x < 0.67 && f.y < 0.62
            : roll < 0.7 && f.x > 0.38 && f.x < 0.62 && f.y > 0.44 && f.y < 0.74;
          if (opening) {
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045, 0.032, 0.024), 0.82);
            if (fract(roll * 17.3) < 0.4) wallLamp = 0.34;
          }
          // Darker at the foot, as the facade shader has it.
          diffuseColor.rgb *= mix(0.66, 1.0, smoothstep(0.0, 0.26, vWall.y));
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += uEraGlow * wallLamp * uNight;`);
  };
  return material;
}

function unitBox(): THREE.BufferGeometry {
  return new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
}
