import { buildHeightField, getSite, hasSiteRegion, isHomeTile, loadSiteRegion, type Grid, type HeightField, type TilePosition } from '@cityzen/shared';
import { drawSiteMap } from './SiteMap.js';
import { loadCountryside } from './Countryside.js';
import { applyGroundShader } from './GroundShader.js';
import { terrainScale } from './terrainScale.js';
import * as THREE from 'three';
import { BUILDING_DEFS, BuildingType, DEFAULT_GRID_SIZE, CELL_SIZE, getStarterEntranceX } from '@cityzen/shared';

// Cluster positions are relative to the plot. Gaps keep the boundary readable.
const TREE_GROVES = [
  { x: 0.29, z: 1.10, count: 11 },
  { x: 0.47, z: 1.13, count: 9 },
  { x: 0.68, z: 1.08, count: 12 },
  { x: 0.86, z: 1.16, count: 8 },
  { x: 1.08, z: 0.74, count: 10 },
  { x: 1.11, z: 0.33, count: 9 },
  { x: 0.75, z: -0.09, count: 10 },
  { x: 0.25, z: -0.12, count: 10 },
  { x: -0.09, z: 0.28, count: 10 },
  { x: -0.12, z: 0.72, count: 9 },
];

const LEAF_COLORS = [0x689351, 0x4f824b, 0x86a95b, 0x728f53];
const PINE_COLORS = [0x3c714e, 0x538459, 0x5d8c5a];

interface CountrysideTree {
  x: number;
  z: number;
  pine: boolean;
  angle: number;
  scale: number;
  color: number;
}

function addTreeGroves(scene: THREE.Scene, size: number, entranceX: number): void {
  const trees: CountrysideTree[] = [];
  let seed = 14771;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };

  for (const grove of TREE_GROVES) {
    for (let i = 0; i < grove.count * 4; i++) {
      const angle = random() * Math.PI * 2;
      const radius = Math.sqrt(random()) * CELL_SIZE;
      // Groves ring the town's neighbouring tiles, three plots across.
      const x = (0.5 + (grove.x - 0.5) * 3) * size + Math.cos(angle) * radius * 6;
      const z = (0.5 + (grove.z - 0.5) * 3) * size + Math.sin(angle) * radius * 5;
      // Keep trunks and overhanging crowns clear of the tiles and the road.
      if (x > -size - 1 && x < 2 * size + 1 && z > -size - 1 && z < 2 * size + 1) continue;
      if (z >= size && Math.abs(x - entranceX) < 2.4) continue;
      if (trees.some(tree => Math.hypot(tree.x - x, tree.z - z) < 0.6)) continue;
      const pine = random() < 0.37;
      const palette = pine ? PINE_COLORS : LEAF_COLORS;
      trees.push({
        x,
        z,
        pine,
        angle,
        scale: (0.34 + random() * 0.3) * CELL_SIZE,
        color: palette[Math.floor(random() * palette.length)],
      });
    }
  }

  const pineCount = trees.filter(tree => tree.pine).length;
  const canopyMaterial = new THREE.MeshLambertMaterial({ flatShading: true });
  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.085, 0.135, 1.15, 6),
    new THREE.MeshLambertMaterial({ color: 0x795a40 }),
    trees.length,
  );
  const broadleaves = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1), canopyMaterial, trees.length - pineCount);
  const pines = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 7), canopyMaterial, pineCount * 2);
  let leafIndex = 0;
  let pineIndex = 0;
  const transform = new THREE.Object3D();
  const color = new THREE.Color();

  trees.forEach((tree, index) => {
    const { x, z, scale } = tree;
    transform.position.set(x, scale * 0.54, z);
    transform.rotation.y = tree.angle;
    transform.scale.setScalar(scale);
    transform.updateMatrix();
    trunks.setMatrixAt(index, transform.matrix);

    color.setHex(tree.color);
    if (tree.pine) {
      for (const [height, width, depth] of [[1.48, 0.77, 1.62], [2.17, 0.58, 1.48]]) {
        transform.position.y = height * scale;
        transform.scale.set(width * scale, depth * scale, width * scale);
        transform.updateMatrix();
        pines.setMatrixAt(pineIndex, transform.matrix);
        pines.setColorAt(pineIndex, color);
        pineIndex++;
      }
    } else {
      transform.position.y = 1.58 * scale;
      transform.scale.set(0.91 * scale, 0.94 * scale, 0.82 * scale);
      transform.updateMatrix();
      broadleaves.setMatrixAt(leafIndex, transform.matrix);
      broadleaves.setColorAt(leafIndex, color);
      leafIndex++;
    }
  });

  const groves = new THREE.Group();
  groves.name = 'countryside-trees';
  for (const mesh of [trunks, broadleaves, pines]) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    groves.add(mesh);
  }
  scene.add(groves);
}

/** Lowest y of the plot's edge wall, just under the outskirts fallback plane. */
const SKIRT_BOTTOM = -0.32;
/** Steepest slope of the entrance road where it ramps off a raised plot. */
const ENTRANCE_RAMP_GRADE = 0.12;

interface EntranceRoad {
  group: THREE.Group;
  /** Ramp from `edgeY` at the plot edge down to the countryside. */
  setEdgeHeight(edgeY: number): void;
}

function createEntranceRoad(entranceX: number, startZ: number, endZ: number): EntranceRoad {
  const exterior = new THREE.Group();
  exterior.name = 'countryside-entrance-road';
  exterior.visible = false;

  const length = endZ - startZ;
  const segments = Math.floor(length / CELL_SIZE);
  const strip = (width: number) => {
    const geometry = new THREE.PlaneGeometry(width, length, 1, segments);
    geometry.rotateX(-Math.PI / 2);
    return geometry;
  };

  const verge = new THREE.Mesh(strip(CELL_SIZE * 1.44), new THREE.MeshLambertMaterial({ color: 0x82765d }));
  verge.position.set(entranceX, -0.03, startZ + length / 2);
  verge.receiveShadow = true;
  exterior.add(verge);

  const road = new THREE.Mesh(strip(CELL_SIZE), new THREE.MeshLambertMaterial({ color: BUILDING_DEFS[BuildingType.ROAD_STREET].color }));
  road.position.set(entranceX, 0.02, startZ + length / 2);
  road.receiveShadow = true;
  exterior.add(road);

  const mark = new THREE.PlaneGeometry(CELL_SIZE * 0.025, CELL_SIZE * 0.2);
  mark.rotateX(-Math.PI / 2);
  const markings = new THREE.InstancedMesh(mark, new THREE.MeshBasicMaterial({ color: 0xe8e7df }), segments * 3);
  const offset = new THREE.Matrix4();
  exterior.add(markings);

  let rampY = (_z: number) => 0;
  function place() {
    for (const strip of [verge, road]) {
      const position = strip.geometry.attributes.position;
      for (let i = 0; i < position.count; i++) position.setY(i, rampY(strip.position.z + position.getZ(i)));
      position.needsUpdate = true;
      strip.geometry.computeVertexNormals();
      strip.geometry.computeBoundingSphere();
    }
    let index = 0;
    for (let tile = 0; tile < segments; tile++) {
      for (const dash of [0.15, 0.5, 0.85]) {
        const z = startZ + (tile + dash) * CELL_SIZE;
        markings.setMatrixAt(index++, offset.makeTranslation(entranceX, 0.025 + rampY(z), z));
      }
    }
    markings.instanceMatrix.needsUpdate = true;
    markings.computeBoundingSphere();
  }
  place();

  return {
    group: exterior,
    setEdgeHeight(edgeY: number) {
      const rampLength = Math.min(length, Math.max(3 * CELL_SIZE, Math.abs(edgeY) / ENTRANCE_RAMP_GRADE));
      rampY = z => {
        const t = Math.min(1, Math.max(0, (z - startZ) / rampLength));
        return edgeY * (1 - t * t * (3 - 2 * t));
      };
      place();
    },
  };
}

/**
 * The wall of earth around a raised plot, from its edge down below the
 * countryside, so the town reads as a diorama rather than a floating sheet.
 */
function createPlotSkirt(size: number): { mesh: THREE.Mesh; update(field: HeightField): void } {
  const cells = DEFAULT_GRID_SIZE;
  const edgePoints: [number, number][] = [];
  for (let i = 0; i < cells; i++) edgePoints.push([(i * size) / cells, 0]);
  for (let i = 0; i < cells; i++) edgePoints.push([size, (i * size) / cells]);
  for (let i = 0; i < cells; i++) edgePoints.push([size - (i * size) / cells, size]);
  for (let i = 0; i <= cells; i++) edgePoints.push([0, size - (i * size) / cells]);

  const positions = new Float32Array(edgePoints.length * 2 * 3);
  const indices: number[] = [];
  for (let i = 0; i < edgePoints.length - 1; i++) {
    const a = i * 2;
    const b = a + 2;
    // The path runs north edge east, then south, west and back north, so this
    // winding faces each wall away from the plot.
    indices.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color: 0x7a6248 }));
  mesh.name = 'terrain-skirt';
  mesh.receiveShadow = true;
  mesh.visible = false;

  return {
    mesh,
    update(field: HeightField) {
      edgePoints.forEach(([x, z], i) => {
        positions.set([x, field.heightAt(x, z), z, x, SKIRT_BOTTOM, z], i * 6);
      });
      geometry.attributes.position.needsUpdate = true;
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
      mesh.visible = field.scale > 0;
    },
  };
}

/** Points around the plot edge, one per cell, for the boundary line. */
function plotEdgePoints(size: number, field: HeightField, lift: number): THREE.Vector3[] {
  const cells = DEFAULT_GRID_SIZE;
  const points: THREE.Vector3[] = [];
  const at = (x: number, z: number) => points.push(new THREE.Vector3(x, field.heightAt(x, z) + lift, z));
  for (let i = 0; i < cells; i++) at((i * size) / cells, 0);
  for (let i = 0; i < cells; i++) at(size, (i * size) / cells);
  for (let i = 0; i < cells; i++) at(size - (i * size) / cells, size);
  for (let i = 0; i < cells; i++) at(0, size - (i * size) / cells);
  return points;
}

/** Tileable speckled grass so the ground isn't a single flat colour. */
function createGrassTexture(base: string, speckles: string[]): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);

  // Deterministic pseudo-random so the ground looks the same every session
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };

  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = speckles[Math.floor(rand() * speckles.length)];
    ctx.globalAlpha = 0.25 + rand() * 0.35;
    const r = 1 + rand() * 3;
    ctx.fillRect(rand() * size, rand() * size, r, r);
  }
  ctx.globalAlpha = 1;

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function createTerrain(scene: THREE.Scene) {
  const size = DEFAULT_GRID_SIZE * CELL_SIZE;

  // Playable plot
  let grass: THREE.Texture = createGrassTexture('#93a873', ['#8ca26b', '#9aae7a', '#8fa46e', '#9db180']);
  grass.repeat.set(size / 8, size / 8);
  // One quad per cell, so the ground can follow the corner heights.
  const geometry = new THREE.PlaneGeometry(size, size, DEFAULT_GRID_SIZE, DEFAULT_GRID_SIZE);
  geometry.rotateX(-Math.PI / 2);
  const groundMaterial = new THREE.MeshStandardMaterial({ map: grass, roughness: 0.85, metalness: 0.05 });
  applyGroundShader(groundMaterial);
  const mesh = new THREE.Mesh(geometry, groundMaterial);
  mesh.position.set(size / 2, 0, size / 2);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  scene.add(mesh);

  // Surrounding countryside, so the city doesn't float in an empty void
  const outerSize = size * 40;
  const outerGrass = createGrassTexture('#8fa46f', ['#889d68', '#96aa76', '#8c9f6b']);
  outerGrass.repeat.set(outerSize / 8, outerSize / 8);
  const outerGeometry = new THREE.PlaneGeometry(outerSize, outerSize);
  outerGeometry.rotateX(-Math.PI / 2);
  const outerMaterial = new THREE.MeshLambertMaterial({ map: outerGrass });
  // Same seed and scales as the plot, so the noise runs on across the edge.
  applyGroundShader(outerMaterial);
  const outer = new THREE.Mesh(outerGeometry, outerMaterial);
  // Separate the fallback plane from the graded landscape to avoid z-fighting
  // in the level shoulder around the city and along the entrance road.
  outer.position.set(size / 2, -0.3, size / 2);
  outer.receiveShadow = true;
  outer.name = 'terrain-outskirts';
  scene.add(outer);

  // Plot boundary
  const border = new THREE.LineLoop(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color: 0xe3ebd4, transparent: true, opacity: 0.23 }),
  );
  border.name = 'terrain-border';
  scene.add(border);

  const skirt = createPlotSkirt(size);
  scene.add(skirt.mesh);

  const entranceX = (getStarterEntranceX(DEFAULT_GRID_SIZE) + 0.5) * CELL_SIZE;
  addTreeGroves(scene, size, entranceX);
  const entrance = createEntranceRoad(entranceX, size, size * 4);
  const entranceRoad = entrance.group;
  scene.add(entranceRoad);

  let heightField = buildHeightField(undefined, undefined, { scale: terrainScale() });
  let heightKey = '';
  const heightListeners: ((field: HeightField) => void)[] = [];

  /** Raise the plot, its boundary, edge wall and entrance road onto a town's ground. */
  function applyHeightField(field: HeightField) {
    heightField = field;
    const position = geometry.attributes.position;
    for (let i = 0; i < position.count; i++) {
      position.setY(i, field.heightAt(position.getX(i) + size / 2, position.getZ(i) + size / 2));
    }
    position.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();

    border.geometry.dispose();
    border.geometry = new THREE.BufferGeometry().setFromPoints(plotEdgePoints(size, field, 0.02));
    skirt.update(field);
    entrance.setEdgeHeight(field.heightAt(entranceX, size));
    heightListeners.forEach(listener => listener(field));
  }
  applyHeightField(heightField);

  let groundSite: string | undefined;
  let groundTile: TilePosition | undefined;
  /**
   * Build a town's ground once per tile and height setting, flat until a tile
   * beyond home has its terrain.
   */
  function updateHeightField(siteId: string | undefined, tile: TilePosition | undefined) {
    groundSite = siteId;
    groundTile = tile;
    const site = getSite(siteId);
    const ready = !site || isHomeTile(tile) || hasSiteRegion(site.id);
    const scale = terrainScale();
    // Edges match the neighbouring tiles once the region has loaded, so the ground is built again then.
    const key = `${site?.id ?? ''}@${tile?.tx ?? 0},${tile?.tz ?? 0}:${ready}:${site ? hasSiteRegion(site.id) : false}:${scale}`;
    if (key === heightKey) return;
    heightKey = key;
    applyHeightField(buildHeightField(ready ? siteId : undefined, tile, { scale }));
  }

  let activeSite: string | undefined;
  let activeGrid: Grid | undefined;
  let siteTexture: THREE.CanvasTexture | undefined;
  /** Paint the plot with its tile's land; a tile beyond home is redrawn once its terrain has loaded. */
  function setSite(siteId?: string, grid?: Grid, tile?: TilePosition) {
    const key = `${siteId ?? ''}@${tile?.tx ?? 0},${tile?.tz ?? 0}`;
    if (activeSite === key && !grid) return;
    activeSite = key;
    activeGrid = grid;
    siteTexture?.dispose();
    const site = getSite(siteId);
    siteTexture = site ? new THREE.CanvasTexture(drawSiteMap(site.id, grid, tile).canvas) : undefined;
    if (siteTexture) {
      siteTexture.colorSpace = THREE.SRGBColorSpace;
    }
    mesh.material.map = siteTexture ?? grass;
    mesh.material.needsUpdate = true;
    updateHeightField(siteId, tile);
    // Every town wants the terrain around it: a tile beyond home to be drawn at all, and any tile to meet its neighbours' ground.
    if (site && !hasSiteRegion(site.id)) {
      void loadSiteRegion(site.id).then(() => {
        if (activeSite === key) setSite(siteId, activeGrid, tile);
      }).catch(error => console.warn(isHomeTile(tile)
        ? 'Terrain around this town could not load; its edges may not meet the land around it.'
        : 'Terrain for this tile could not load; showing it flat.', error));
    }
  }
  const countrysideReady = loadCountryside(size, entranceX).then(({ group, grass: modelGrass }) => {
    scene.add(group);
    // Keep the procedural scenery as a loading/failure fallback only.
    const fallbackTrees = scene.getObjectByName('countryside-trees');
    if (fallbackTrees) {
      scene.remove(fallbackTrees);
      const materials = new Set<THREE.Material>();
      fallbackTrees.traverse(object => {
        if (!(object instanceof THREE.Mesh)) return;
        object.geometry.dispose();
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material);
        if (object instanceof THREE.InstancedMesh) object.dispose();
      });
      materials.forEach(material => material.dispose());
    }
    const previousGrass = grass;
    grass = modelGrass;
    mesh.material.map = siteTexture ?? grass;
    mesh.material.needsUpdate = true;
    previousGrass.dispose();
    return true;
  }).catch(error => {
    console.warn('Countryside model could not load; using procedural terrain.', error);
    return false;
  });
  return {
    entranceRoad,
    setSite,
    countrysideReady,
    /** The ground of the town on screen. */
    getHeightField: () => heightField,
    /** Raise the ground again after the terrain height setting changes; a no-op when it has not. */
    refreshHeightField: () => updateHeightField(groundSite, groundTile),
    /** Called with the new ground whenever the town on screen changes. */
    onHeightFieldChange(listener: (field: HeightField) => void) {
      heightListeners.push(listener);
      listener(heightField);
    },
  };
}
