import type { DeckGround } from './bridgeDeck.js';
import { HOME_TILE, REGION_RADIUS, SCULPT_SUBDIVISIONS, applyTerrainSculpt, buildHeightField, getSite, hasSiteRegion, isHomeTile, loadSiteRegion, type Grid, type HeightField, type SiteId, type TerrainEdits, type TilePosition } from '@cityzen/shared';
import { REGION_GROUND_LIFT, entranceProfile, extendField, lowestPoint, outerWallGeometry, type GroundTile } from './regionGround.js';
import { landTexture } from './LandMap.js';
import { RegionCountryside } from './RegionCountryside.js';
import { onDistantTownCutouts } from './distantTownGround.js';
import { tileField } from './tileFields.js';
import { randomTree, seededRandom, treeMeshes, type CountryTree } from './countryTrees.js';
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

function addTreeGroves(parent: THREE.Object3D, size: number, entranceX: number): void {
  const trees: CountryTree[] = [];
  const random = seededRandom(14771);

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
      const tree = randomTree(random, x, 0, z);
      tree.angle = angle;
      trees.push(tree);
    }
  }
  parent.add(treeMeshes(trees, 'countryside-trees'));
}

/** How far below the countryside the wall around the raised ground reaches. */
const WALL_DEPTH = 0.32;

/** The town's whole region, raised: every tile but the town's own, offset from `home`. */
interface RaisedRegion {
  siteId: SiteId;
  home: TilePosition;
  tiles: GroundTile[];
}

interface EntranceRoad {
  group: THREE.Group;
  /** Lay the road on `heightAt`, the height of its ground at each point. */
  setProfile(heightAt: (x: number, z: number) => number): void;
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
  // The verge's middle columns run along the road's edges, so on a cross-slope it
  // folds exactly as the road does and stays beneath it; its shoulders stay level.
  const vergeWidth = CELL_SIZE * 1.44;
  const vergeStrip = () => {
    const geometry = new THREE.PlaneGeometry(vergeWidth, length, 3, segments);
    geometry.rotateX(-Math.PI / 2);
    const position = geometry.attributes.position;
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i);
      if (Math.abs(x) < vergeWidth / 2 - 1e-6) position.setX(i, Math.sign(x) * CELL_SIZE / 2);
    }
    return geometry;
  };

  // Just above a neighbouring tile's ground (2 cm below its field), and the road above that.
  const verge = new THREE.Mesh(vergeStrip(), new THREE.MeshLambertMaterial({ color: 0x82765d }));
  verge.position.set(entranceX, 0, startZ + length / 2);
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

  return {
    group: exterior,
    setProfile(heightAt) {
      for (const strip of [verge, road]) {
        const position = strip.geometry.attributes.position;
        for (let i = 0; i < position.count; i++) {
          const x = THREE.MathUtils.clamp(position.getX(i), -CELL_SIZE / 2, CELL_SIZE / 2);
          position.setY(i, heightAt(strip.position.x + x, strip.position.z + position.getZ(i)));
        }
        position.needsUpdate = true;
        strip.geometry.computeVertexNormals();
        strip.geometry.computeBoundingSphere();
      }
      let index = 0;
      for (let tile = 0; tile < segments; tile++) {
        for (const dash of [0.15, 0.5, 0.85]) {
          const z = startZ + (tile + dash) * CELL_SIZE;
          markings.setMatrixAt(index++, offset.makeTranslation(entranceX, 0.025 + heightAt(entranceX, z), z));
        }
      }
      markings.instanceMatrix.needsUpdate = true;
      markings.computeBoundingSphere();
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
  // Subdivided quads per cell so continuous terrain sculpting forms smooth sub-tile hills and basins.
  const plotSegs = DEFAULT_GRID_SIZE * SCULPT_SUBDIVISIONS;
  const geometry = new THREE.PlaneGeometry(size, size, plotSegs, plotSegs);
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
  // Everything around the raised ground, lowered together to stay beneath it.
  const surroundings = new THREE.Group();
  surroundings.name = 'terrain-surroundings';
  surroundings.add(outer);
  scene.add(surroundings);

  // Plot boundary
  const border = new THREE.LineLoop(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color: 0xe3ebd4, transparent: true, opacity: 0.23 }),
  );
  border.name = 'terrain-border';
  scene.add(border);

  const wall = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshLambertMaterial({ color: 0x7a6248 }));
  wall.name = 'terrain-skirt';
  wall.receiveShadow = true;
  scene.add(wall);

  const entranceX = (getStarterEntranceX(DEFAULT_GRID_SIZE) + 0.5) * CELL_SIZE;
  addTreeGroves(surroundings, size, entranceX);
  const entranceEnd = size * 4;
  const entrance = createEntranceRoad(entranceX, size, entranceEnd);
  const entranceRoad = entrance.group;
  scene.add(entranceRoad);

  const realCountryside = new RegionCountryside(scene);
  // Distant towns beyond the region open their own ground in the countryside.
  onDistantTownCutouts(() => realCountryside.refresh());

  let naturalField = buildHeightField(undefined, undefined, { scale: terrainScale() });
  let currentRegion: RaisedRegion | undefined;
  let activeEdits: TerrainEdits | undefined;
  let heightField = naturalField;
  let heightKey = '';
  const heightListeners: ((field: HeightField) => void)[] = [];

  /**
   * Raise the plot, its boundary and entrance road onto a town's ground. With
   * its `region` raised too, the real land around it replaces the decorative
   * countryside; without, the town and its raised neighbours stand walled,
   * above the countryside.
   */
  let activeCutoutsKey = '';
  let activeDeck: DeckGround | undefined;
  function rebuildTerrainMesh(field: HeightField, deck?: DeckGround) {
    activeDeck = deck;
    const tunnelCutouts = deck?.tunnelCutouts;
    const position = geometry.attributes.position;
    for (let i = 0; i < position.count; i++) {
      const x = (position.getX(i) + size / 2) / CELL_SIZE;
      const z = (position.getZ(i) + size / 2) / CELL_SIZE;
      position.setY(i, field.heightAt(x, z) + (deck?.tunnelApproachLiftAt?.(x, z) ?? 0));
    }
    position.needsUpdate = true;
    const cutoutsKey = tunnelCutouts && tunnelCutouts.size > 0 ? [...tunnelCutouts].sort().join(';') : '';
    if (cutoutsKey !== activeCutoutsKey) {
      activeCutoutsKey = cutoutsKey;
      const cols = plotSegs + 1;
      const indices: number[] = [];
      for (let sz = 0; sz < plotSegs; sz++) {
        const cz = Math.floor(sz / SCULPT_SUBDIVISIONS);
        for (let sx = 0; sx < plotSegs; sx++) {
          const cx = Math.floor(sx / SCULPT_SUBDIVISIONS);
          if (tunnelCutouts?.has(`${cx},${cz}`)) continue;
          const a = sz * cols + sx;
          const b = a + 1;
          const c = (sz + 1) * cols + sx;
          const d = c + 1;
          indices.push(a, c, b, b, c, d);
        }
      }
      geometry.setIndex(indices);
    }
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }

  function applyHeightField(baseField: HeightField, region?: RaisedRegion) {
    naturalField = baseField;
    currentRegion = region;
    const field = applyTerrainSculpt(baseField, activeEdits) ?? baseField;
    heightField = field;
    rebuildTerrainMesh(field);

    border.geometry.dispose();
    border.geometry = new THREE.BufferGeometry().setFromPoints(plotEdgePoints(size, field, 0.02));
    const tiles: GroundTile[] = [{ dx: 0, dz: 0, field, lift: 0 }, ...(region?.tiles ?? [])];
    if (region) {
      const apron = realCountryside.show(region.siteId, region.home, tiles);
      // Everything placed on the town's ground finds the land around it, too.
      heightField = extendField(field, tiles, apron);
      surroundings.visible = false;
      wall.visible = false;
      // Past the region the road runs on the ground beyond it, as high above it as on a neighbouring tile.
      entrance.setProfile(entranceProfile(tiles, entranceX, apron.horizon, entranceEnd, (x, z) => apron.heightAt(x, z) - REGION_GROUND_LIFT));
    } else {
      realCountryside.hide();
      surroundings.visible = true;
      // The countryside's level ground lies 6 cm below its base, so lowering it to the
      // lowest raised point keeps it out of sight beneath every tile.
      const base = Math.min(0, lowestPoint(tiles));
      surroundings.position.y = base;
      wall.geometry.dispose();
      wall.geometry = outerWallGeometry(tiles, base - WALL_DEPTH);
      wall.visible = field.scale > 0;
      entrance.setProfile(entranceProfile(tiles, entranceX, base, entranceEnd));
    }
    heightListeners.forEach(listener => listener(heightField));
  }
  applyHeightField(heightField);

  /**
   * Every other tile of the town's region, raised, once the region's terrain
   * has loaded: the eight RegionView draws next door and the countryside beyond.
   */
  function raisedRegion(siteId: SiteId | undefined, tile: TilePosition | undefined, scale: number): RaisedRegion | undefined {
    if (!siteId || scale === 0 || !hasSiteRegion(siteId)) return undefined;
    const home = tile ?? HOME_TILE;
    const tiles: GroundTile[] = [];
    for (let dz = -REGION_RADIUS; dz <= REGION_RADIUS; dz++) {
      for (let dx = -REGION_RADIUS; dx <= REGION_RADIUS; dx++) {
        if (dx || dz) tiles.push({ dx, dz, field: tileField(siteId, { tx: home.tx + dx, tz: home.tz + dz }, scale), lift: REGION_GROUND_LIFT });
      }
    }
    return { siteId, home, tiles };
  }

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
    applyHeightField(buildHeightField(ready ? siteId : undefined, tile, { scale }), raisedRegion(site?.id, tile, scale));
  }

  let activeSite: string | undefined;
  let activeGrid: Grid | undefined;
  let siteTexture: THREE.Texture | undefined;
  /** Paint the plot with its tile's land; a tile beyond home is redrawn once its terrain has loaded. */
  function setSite(siteId?: string, grid?: Grid, tile?: TilePosition) {
    const key = `${siteId ?? ''}@${tile?.tx ?? 0},${tile?.tz ?? 0}`;
    if (activeSite === key && !grid) return;
    activeSite = key;
    activeGrid = grid;
    siteTexture?.dispose();
    const site = getSite(siteId);
    siteTexture = site ? landTexture(site.id, grid, tile) : undefined;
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
  let treesVisible = true;
  /** Show or hide the trees of the decorative countryside, whichever version of it is loaded. */
  function setTreesVisible(visible: boolean) {
    treesVisible = visible;
    for (const name of ['countryside-trees', 'countryside-model-trees']) {
      const trees = surroundings.getObjectByName(name);
      if (trees) trees.visible = visible;
    }
  }
  const countrysideReady = loadCountryside(size, entranceX).then(({ group, grass: modelGrass }) => {
    surroundings.add(group);
    setTreesVisible(treesVisible);
    // Keep the procedural scenery as a loading/failure fallback only.
    const fallbackTrees = surroundings.getObjectByName('countryside-trees');
    if (fallbackTrees) {
      fallbackTrees.removeFromParent();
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
    setTreesVisible,
    /** Show or hide the plot's outline (hidden in street view, as the grid is). */
    setBorderVisible(visible: boolean) { border.visible = visible; },
    countrysideReady,
    /** The ground of the town on screen (including any player terrain sculpts). */
    getHeightField: () => heightField,
    /** The underlying natural site ground before player sculpting. */
    getNaturalHeightField: () => naturalField,
    /** Apply persisted player terrain sculpting edits onto the town's ground. */
    setTerrainEdits(edits: TerrainEdits | undefined) {
      activeEdits = edits;
      applyHeightField(naturalField, currentRegion);
    },
    /** Fast mesh-only preview during active brush sculpting. */
    previewTerrainField(field: HeightField) {
      rebuildTerrainMesh(field, activeDeck);
      border.geometry.dispose();
      border.geometry = new THREE.BufferGeometry().setFromPoints(plotEdgePoints(size, field, 0.02));
    },
    /** Raise the ground again after the terrain height setting changes; a no-op when it has not. */
    refreshHeightField: () => updateHeightField(groundSite, groundTile),
    /** Apply graded city terrain heights and cut open tunnel portal mouths in the plot mesh. */
    applyCityTerrain(graded: HeightField | null, deck?: DeckGround) {
      const target = graded ?? heightField;
      rebuildTerrainMesh(target, deck);
      border.geometry.dispose();
      border.geometry = new THREE.BufferGeometry().setFromPoints(plotEdgePoints(size, target, 0.02));
    },
    /** Called with the new ground whenever the town on screen changes. */
    onHeightFieldChange(listener: (field: HeightField) => void) {
      heightListeners.push(listener);
      listener(heightField);
    },
  };
}
