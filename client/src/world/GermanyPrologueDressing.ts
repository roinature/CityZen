import * as THREE from 'three';
import {
  BuildingType,
  CELL_SIZE,
  buildingFootprint,
  isRoad,
  type CityState,
  type HeightField,
  type PlacedBuilding,
} from '@cityzen/shared';
import { groundAt } from './ground.js';
import {
  createArmbandTexture,
  createBannerTexture,
  createBoycottPlacardTexture,
  createLitfassPosterTexture,
  createStationSignTexture,
  createWindowDaubTexture,
  getHistoricalSymbolsSetting,
  resolveHistoricalSymbolAssets,
  resolveProloguePhase,
  type HistoricalSymbolAssets,
  type HistoricalSymbolsSetting,
} from './historicalSymbols.js';

export {
  GERMANY_PROLOGUE_SCENARIO_ID,
  GERMANY_PROLOGUE_BOYCOTT_EVENT_ID,
  GERMANY_PROLOGUE_KRISTALLNACHT_EVENT_ID,
  resolveProloguePhase,
  type ProloguePhase,
} from './historicalSymbols.js';

export interface SAFigureRig {
  group: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
}

interface PatrolWalker {
  rig: SAFigureRig;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  y: number;
  t: number;
  dir: 1 | -1;
  speed: number;
  stridePhase: number;
}

export interface PrologueMaterialSet {
  verticalBanner: THREE.MeshStandardMaterial;
  flagBanner: THREE.MeshStandardMaterial;
  armband: THREE.MeshStandardMaterial;
  placard: THREE.MeshStandardMaterial;
  windowDaub: THREE.MeshStandardMaterial;
  litfassPoster: THREE.MeshStandardMaterial;
  stationSign: THREE.MeshStandardMaterial;
  darkWood: THREE.MeshStandardMaterial;
  lightWood: THREE.MeshStandardMaterial;
  darkIron: THREE.MeshStandardMaterial;
  stone: THREE.MeshStandardMaterial;
  greenCap: THREE.MeshStandardMaterial;
  brownShirt: THREE.MeshStandardMaterial;
  breeches: THREE.MeshStandardMaterial;
  boots: THREE.MeshStandardMaterial;
  skin: THREE.MeshStandardMaterial;
  glassShard: THREE.MeshStandardMaterial;
  charredBrick: THREE.MeshStandardMaterial;
  soot: THREE.MeshStandardMaterial;
  ember: THREE.MeshBasicMaterial;
  textures: THREE.Texture[];
}

export function createPrologueMaterials(assets: HistoricalSymbolAssets): PrologueMaterialSet {
  const vTex = createBannerTexture(assets, true);
  const hTex = createBannerTexture(assets, false);
  const armTex = createArmbandTexture(assets);
  const placardTex = createBoycottPlacardTexture(assets);
  const daubTex = createWindowDaubTexture(assets);
  const litfassTex = createLitfassPosterTexture(assets);
  const signTex = createStationSignTexture();

  return {
    verticalBanner: new THREE.MeshStandardMaterial({ map: vTex, roughness: 0.78, side: THREE.DoubleSide }),
    flagBanner: new THREE.MeshStandardMaterial({ map: hTex, roughness: 0.78, side: THREE.DoubleSide }),
    armband: new THREE.MeshStandardMaterial({ map: armTex, roughness: 0.7 }),
    placard: new THREE.MeshStandardMaterial({ map: placardTex, roughness: 0.85, side: THREE.DoubleSide }),
    windowDaub: new THREE.MeshStandardMaterial({
      map: daubTex,
      transparent: true,
      opacity: 0.92,
      roughness: 0.5,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
    litfassPoster: new THREE.MeshStandardMaterial({ map: litfassTex, roughness: 0.86 }),
    stationSign: new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.45, metalness: 0.15 }),
    darkWood: new THREE.MeshStandardMaterial({ color: 0x3b2a1c, roughness: 0.9 }),
    lightWood: new THREE.MeshStandardMaterial({ color: 0x9b7a52, roughness: 0.88 }),
    darkIron: new THREE.MeshStandardMaterial({ color: 0x24282c, roughness: 0.55, metalness: 0.65 }),
    stone: new THREE.MeshStandardMaterial({ color: 0x7c786e, roughness: 0.92 }),
    greenCap: new THREE.MeshStandardMaterial({ color: 0x2d4338, roughness: 0.65, metalness: 0.25 }),
    brownShirt: new THREE.MeshStandardMaterial({ color: 0x8b6238, roughness: 0.84 }),
    breeches: new THREE.MeshStandardMaterial({ color: 0x5c4327, roughness: 0.88 }),
    boots: new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.45 }),
    skin: new THREE.MeshStandardMaterial({ color: 0xe2bea0, roughness: 0.75 }),
    glassShard: new THREE.MeshStandardMaterial({
      color: 0xcbe4f2,
      roughness: 0.12,
      metalness: 0.25,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
    }),
    charredBrick: new THREE.MeshStandardMaterial({ color: 0x362b26, roughness: 0.95 }),
    soot: new THREE.MeshStandardMaterial({ color: 0x181615, roughness: 0.98 }),
    ember: new THREE.MeshBasicMaterial({ color: 0xe85a1c }),
    textures: [vTex, hTex, armTex, placardTex, daubTex, litfassTex, signTex],
  };
}

export function disposePrologueMaterials(mats: PrologueMaterialSet): void {
  for (const tex of mats.textures) tex.dispose();
  const entries = Object.values(mats);
  for (const val of entries) {
    if (val instanceof THREE.Material) val.dispose();
  }
}

/** Long vertical hanging banner mounted on public/government building facades. */
export function buildVerticalBanner(mats: PrologueMaterialSet, width = 1.05, height = 3.2): THREE.Group {
  const g = new THREE.Group();
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, width + 0.22, 8), mats.darkWood);
  bar.rotation.z = Math.PI / 2;
  bar.position.y = height / 2 + 0.04;
  g.add(bar);

  const cloth = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mats.verticalBanner);
  cloth.castShadow = true;
  g.add(cloth);
  return g;
}

/** Lamppost bracketed street banner. */
export function buildLamppostBanner(mats: PrologueMaterialSet): THREE.Group {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 4.6, 8), mats.darkIron);
  pole.position.y = 2.3;
  pole.castShadow = true;
  g.add(pole);

  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.06, 0.06), mats.darkIron);
  arm.position.set(0.45, 4.05, 0);
  g.add(arm);

  const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 2.15), mats.verticalBanner);
  cloth.position.set(0.48, 2.95, 0);
  cloth.castShadow = true;
  g.add(cloth);

  const globe = new THREE.Mesh(
    new THREE.SphereGeometry(0.2, 8, 8),
    new THREE.MeshStandardMaterial({ color: 0xf6eed8, emissive: 0x3a2f18, roughness: 0.35 }),
  );
  globe.position.y = 4.72;
  g.add(globe);
  return g;
}

/** Procedural 1930s SA patrol / picket figure in brown shirt, kepi, Sam Browne belt, and armband. */
export function buildSAFigure(mats: PrologueMaterialSet, withPlacard = false): SAFigureRig {
  const group = new THREE.Group();

  // Legs (breeches + jackboots)
  const makeLeg = (x: number) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.78, 0.2), mats.breeches);
    leg.position.set(x, 0.42, 0);
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.38, 0.24), mats.boots);
    boot.position.set(0, -0.22, 0.02);
    leg.add(boot);
    leg.castShadow = true;
    group.add(leg);
    return leg;
  };
  const leftLeg = makeLeg(-0.13);
  const rightLeg = makeLeg(0.13);

  // Torso (brown shirt)
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.62, 0.24), mats.brownShirt);
  torso.position.y = 1.1;
  torso.castShadow = true;
  group.add(torso);

  // Waist belt & diagonal Sam Browne strap
  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.08, 0.26), mats.boots);
  belt.position.y = 0.84;
  group.add(belt);
  const strap = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.64, 0.27), mats.boots);
  strap.position.set(0, 1.12, 0);
  strap.rotation.z = -0.52;
  group.add(strap);

  // Head + brown SA kepi cap
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 10), mats.skin);
  head.position.y = 1.56;
  head.castShadow = true;
  group.add(head);

  const kepi = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.16, 0.14, 10), mats.brownShirt);
  kepi.position.set(0, 1.69, 0);
  group.add(kepi);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.03, 0.16), mats.boots);
  visor.position.set(0, 1.63, 0.14);
  group.add(visor);

  // Arms (left upper arm carries the red armband routed through resolver)
  const makeArm = (x: number, hasArmband: boolean) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 1.36, 0);
    const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.54, 0.16), mats.brownShirt);
    sleeve.position.y = -0.24;
    sleeve.castShadow = true;
    pivot.add(sleeve);
    if (hasArmband) {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.14, 10), mats.armband);
      band.position.y = -0.14;
      pivot.add(band);
    }
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.11), mats.skin);
    hand.position.y = -0.54;
    pivot.add(hand);
    group.add(pivot);
    return pivot;
  };
  const leftArm = makeArm(-0.31, true);
  const rightArm = makeArm(0.31, false);

  if (withPlacard) {
    rightArm.rotation.x = -0.95;
    leftArm.rotation.x = -0.45;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.1, 6), mats.darkWood);
    pole.position.set(0.32, 1.05, 0.34);
    pole.castShadow = true;
    group.add(pole);

    const board = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.15, 0.05), mats.placard);
    board.position.set(0.32, 1.95, 0.34);
    board.castShadow = true;
    group.add(board);
  }

  return { group, leftLeg, rightLeg, leftArm, rightArm };
}

/** 1930s German cylindrical Litfaßsäule advertising column. */
export function buildLitfassColumn(mats: PrologueMaterialSet): THREE.Group {
  const g = new THREE.Group();
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.74, 0.45, 14), mats.stone);
  plinth.position.y = 0.225;
  plinth.castShadow = true;
  g.add(plinth);

  const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 2.35, 18), mats.litfassPoster);
  drum.position.y = 1.62;
  drum.castShadow = true;
  g.add(drum);

  const cornice = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.62, 0.16, 14), mats.greenCap);
  cornice.position.y = 2.86;
  g.add(cornice);

  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.64, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), mats.greenCap);
  dome.position.y = 2.94;
  dome.castShadow = true;
  g.add(dome);
  return g;
}

/** Daubed shopfront window panel ("JUDE" + Star of David, or neutral "GESPERRT" + X). */
export function buildWindowDaubPanel(mats: PrologueMaterialSet, width = 2.2, height = 1.5): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mats.windowDaub);
  return mesh;
}

/** Crossed timber planks nailed over shattered shopfronts after Kristallnacht. */
export function buildBoardedWindow(mats: PrologueMaterialSet, width = 2.2, height = 1.5): THREE.Group {
  const g = new THREE.Group();
  const plankCount = 3;
  for (let i = 0; i < plankCount; i++) {
    const plank = new THREE.Mesh(new THREE.BoxGeometry(width + 0.12, 0.24, 0.06), mats.lightWood);
    plank.position.set(0, -height * 0.32 + i * (height * 0.32), 0.03);
    plank.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.06;
    plank.castShadow = true;
    g.add(plank);
  }
  const diag = new THREE.Mesh(new THREE.BoxGeometry(width * 1.12, 0.2, 0.07), mats.darkWood);
  diag.position.z = 0.06;
  diag.rotation.z = 0.42;
  g.add(diag);
  return g;
}

/** Shattered glass shards glinting on the pavement outside shops after Kristallnacht. */
export function buildBrokenGlassDecal(mats: PrologueMaterialSet, seed = 1): THREE.Group {
  const g = new THREE.Group();
  let s = seed * 16807 % 2147483647;
  const rand = () => { s = (s * 48271) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < 16; i++) {
    const w = 0.16 + rand() * 0.26;
    const h = 0.1 + rand() * 0.2;
    const shard = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mats.glassShard);
    shard.rotation.x = -Math.PI / 2;
    shard.rotation.z = rand() * Math.PI * 2;
    shard.position.set((rand() - 0.5) * 2.8, 0.04 + (i % 3) * 0.004, (rand() - 0.5) * 1.4);
    g.add(shard);
  }
  return g;
}

/** Burned synagogue shell representing Bornplatz synagogue after 9–10 Nov 1938. */
export function buildBurnedSynagogueShell(mats: PrologueMaterialSet): { group: THREE.Group; embers: THREE.Mesh[] } {
  const g = new THREE.Group();
  const embers: THREE.Mesh[] = [];

  // Stone base / ash floor
  const base = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.35, 6.2), mats.soot);
  base.position.y = 0.175;
  base.receiveShadow = true;
  g.add(base);

  // Four jagged charred brick walls
  const frontLeft = new THREE.Mesh(new THREE.BoxGeometry(2.4, 4.4, 0.45), mats.charredBrick);
  frontLeft.position.set(-2.4, 2.2, 2.85);
  frontLeft.castShadow = true;
  g.add(frontLeft);

  const frontRight = new THREE.Mesh(new THREE.BoxGeometry(2.4, 3.8, 0.45), mats.charredBrick);
  frontRight.position.set(2.4, 1.9, 2.85);
  frontRight.castShadow = true;
  g.add(frontRight);

  const frontLintel = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.1, 0.45), mats.charredBrick);
  frontLintel.position.set(0, 3.55, 2.85);
  g.add(frontLintel);

  const backWall = new THREE.Mesh(new THREE.BoxGeometry(7.2, 4.1, 0.45), mats.charredBrick);
  backWall.position.set(0, 2.05, -2.85);
  backWall.castShadow = true;
  g.add(backWall);

  const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.45, 3.6, 5.7), mats.charredBrick);
  leftWall.position.set(-3.55, 1.8, 0);
  leftWall.castShadow = true;
  g.add(leftWall);

  const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.45, 3.2, 5.7), mats.charredBrick);
  rightWall.position.set(3.55, 1.6, 0);
  rightWall.castShadow = true;
  g.add(rightWall);

  // Soot streaks above arched portal
  const sootMark = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.4, 0.48), mats.soot);
  sootMark.position.set(0, 3.7, 2.86);
  g.add(sootMark);

  // Collapsed charred roof beams
  for (let i = 0; i < 4; i++) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.22, 0.24), mats.soot);
    beam.position.set((i - 1.5) * 0.45, 1.45 + (i % 2) * 0.35, -1.6 + i * 1.1);
    beam.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.24;
    beam.rotation.y = 0.12 * (i - 1.5);
    beam.castShadow = true;
    g.add(beam);
  }

  // Interior rubble & glowing embers
  for (let i = 0; i < 6; i++) {
    const rubble = new THREE.Mesh(new THREE.DodecahedronGeometry(0.35 + (i % 3) * 0.12, 0), mats.charredBrick);
    rubble.position.set(-2.1 + i * 0.85, 0.45, -1.2 + ((i * 1.3) % 2.4));
    g.add(rubble);
  }
  for (let i = 0; i < 5; i++) {
    const ember = new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 6), mats.ember);
    ember.position.set(-1.4 + i * 0.7, 0.42, -0.6 + (i % 2) * 1.1);
    g.add(ember);
    embers.push(ember);
  }

  return { group: g, embers };
}

/** Deutsche Reichsbahn enamelled station nameboard. */
export function buildReichsbahnStationSign(mats: PrologueMaterialSet): THREE.Group {
  const g = new THREE.Group();
  const board = new THREE.Mesh(new THREE.BoxGeometry(4.6, 1.15, 0.14), mats.stationSign);
  board.position.y = 4.2;
  board.castShadow = true;
  g.add(board);

  for (const x of [-1.9, 1.9]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 4.2, 8), mats.darkIron);
    post.position.set(x, 2.1, 0);
    post.castShadow = true;
    g.add(post);
  }
  return g;
}

const PUBLIC_BANNER_TYPES = new Set<BuildingType>([
  BuildingType.GOV_CITY_HALL,
  BuildingType.POLICE_STATION,
  BuildingType.EDU_ELEMENTARY,
  BuildingType.TOUR_MUSEUM,
  BuildingType.TRANS_TRAIN_STATION,
]);

/**
 * Renders conditional 1933–1938 Hamburg (Grindel) historical set dressing for the
 * Early Israel departure prologue, reacting live to event progression and the
 * `historicalSymbols` setting.
 */
export class GermanyPrologueDressing {
  readonly group = new THREE.Group();
  private symbolSetting: HistoricalSymbolsSetting = getHistoricalSymbolsSetting();
  private materials: PrologueMaterialSet | null = null;
  private lastKey = '';
  private lastState: CityState | null = null;
  private lastGround: HeightField | null = null;
  private walkers: PatrolWalker[] = [];
  private embers: THREE.Mesh[] = [];
  private emberTime = 0;

  setHistoricalSymbols(setting: HistoricalSymbolsSetting): void {
    if (this.symbolSetting === setting) return;
    this.symbolSetting = setting;
    this.lastKey = '';
    if (this.lastState) {
      this.sync(this.lastState, this.lastGround);
    }
  }

  sync(state: CityState, ground: HeightField | null = null): void {
    this.lastState = state;
    this.lastGround = ground;
    const phase = resolveProloguePhase(state);
    const assets = resolveHistoricalSymbolAssets(this.symbolSetting);

    if (!phase.active) {
      if (this.lastKey !== 'inactive') {
        this.clear();
        this.lastKey = 'inactive';
      }
      return;
    }

    const buildingSig = state.buildings
      .filter(b =>
        isRoad(b.type) ||
        PUBLIC_BANNER_TYPES.has(b.type) ||
        b.type === BuildingType.ZONE_COMMERCIAL,
      )
      .map(b => b.type + ':' + b.position.x + ',' + b.position.z)
      .sort()
      .join('|');
    const key = [assets.mode, Number(phase.boycott), Number(phase.kristallnacht), buildingSig].join(':');
    if (key === this.lastKey) return;
    this.lastKey = key;

    this.clear();
    const mats = createPrologueMaterials(assets);
    this.materials = mats;

    const sampleY = (wx: number, wz: number) => groundAt(wx, wz);

    // Index road cells
    const roads: PlacedBuilding[] = [];
    const roadSet = new Set<string>();
    const occupied = new Set<string>();
    for (const b of state.buildings) {
      const fp = buildingFootprint(b);
      for (let dx = 0; dx < fp.w; dx++) {
        for (let dz = 0; dz < fp.d; dz++) {
          occupied.add((b.position.x + dx) + ',' + (b.position.z + dz));
        }
      }
      if (isRoad(b.type)) {
        roads.push(b);
        roadSet.add(b.position.x + ',' + b.position.z);
      }
    }

    // 1. Banners on public/civic buildings + Reichsbahn sign on train stations
    for (const b of state.buildings) {
      if (!PUBLIC_BANNER_TYPES.has(b.type)) continue;
      const fp = buildingFootprint(b);
      const cx = (b.position.x + fp.w / 2) * CELL_SIZE;
      const cz = (b.position.z + fp.d / 2) * CELL_SIZE;
      const y = sampleY(cx, cz);
      const frontZ = cz + (fp.d * CELL_SIZE) / 2 + 0.15;

      for (const offset of [-fp.w * CELL_SIZE * 0.28, fp.w * CELL_SIZE * 0.28]) {
        const banner = buildVerticalBanner(mats, 1.05, 3.3);
        banner.position.set(cx + offset, y + 3.2, frontZ);
        this.group.add(banner);
      }

      if (b.type === BuildingType.TRANS_TRAIN_STATION) {
        const sign = buildReichsbahnStationSign(mats);
        sign.position.set(cx, y, frontZ + 0.45);
        this.group.add(sign);
      }
    }

    // 2. Lamppost banners & Litfaßsäule columns along streets
    let litfassCount = 0;
    let lampCount = 0;
    for (let i = 0; i < roads.length; i++) {
      const r = roads[i];
      const wx = (r.position.x + 0.5) * CELL_SIZE;
      const wz = (r.position.z + 0.5) * CELL_SIZE;
      const y = sampleY(wx, wz);

      if (i % 3 === 0 && lampCount < 14) {
        const lamp = buildLamppostBanner(mats);
        lamp.position.set(wx + CELL_SIZE * 0.36, y, wz - CELL_SIZE * 0.36);
        this.group.add(lamp);
        lampCount++;
      }

      const neighbors =
        Number(roadSet.has((r.position.x + 1) + ',' + r.position.z)) +
        Number(roadSet.has((r.position.x - 1) + ',' + r.position.z)) +
        Number(roadSet.has(r.position.x + ',' + (r.position.z + 1))) +
        Number(roadSet.has(r.position.x + ',' + (r.position.z - 1)));
      if ((neighbors >= 3 || i % 7 === 1) && litfassCount < 6) {
        const col = buildLitfassColumn(mats);
        col.position.set(wx - CELL_SIZE * 0.38, y, wz + CELL_SIZE * 0.38);
        this.group.add(col);
        litfassCount++;
      }
    }

    // 3. Ambient SA patrol NPCs walking along straight road sidewalks
    let patrolCount = 0;
    for (let i = 0; i < roads.length && patrolCount < 6; i += 2) {
      const r = roads[i];
      const hasEast = roadSet.has((r.position.x + 1) + ',' + r.position.z);
      const hasSouth = roadSet.has(r.position.x + ',' + (r.position.z + 1));
      if (!hasEast && !hasSouth) continue;
      const ax = (r.position.x + 0.15) * CELL_SIZE;
      const az = (r.position.z + 0.85) * CELL_SIZE;
      const bx = hasEast ? (r.position.x + 1.85) * CELL_SIZE : ax;
      const bz = hasEast ? az : (r.position.z + 1.85) * CELL_SIZE;
      const y = sampleY(ax, az);
      const rig = buildSAFigure(mats, false);
      rig.group.position.set(ax, y, az);
      this.group.add(rig.group);
      this.walkers.push({
        rig,
        ax,
        az,
        bx,
        bz,
        y,
        t: (patrolCount * 0.27) % 1,
        dir: patrolCount % 2 === 0 ? 1 : -1,
        speed: 0.14 + (patrolCount % 3) * 0.02,
        stridePhase: patrolCount * 1.4,
      });
      patrolCount++;
    }

    // 4. Boycott & Kristallnacht dressing on commercial shops
    if (phase.boycott || phase.kristallnacht) {
      const shops = state.buildings.filter(b => b.type === BuildingType.ZONE_COMMERCIAL).slice(0, 10);
      shops.forEach((shop, idx) => {
        const cx = (shop.position.x + 0.5) * CELL_SIZE;
        const cz = (shop.position.z + 0.5) * CELL_SIZE;
        const y = sampleY(cx, cz);
        const frontZ = cz + CELL_SIZE * 0.44;

        if (phase.boycott) {
          // SA picket standing outside shop holding boycott placard
          const picket = buildSAFigure(mats, true);
          picket.group.position.set(cx + (idx % 2 === 0 ? -1.4 : 1.4), y, frontZ + 0.7);
          this.group.add(picket.group);

          // Daubed shopfront window ("JUDE" + Star of David, or neutral substitute)
          const daub = buildWindowDaubPanel(mats, 2.3, 1.45);
          daub.position.set(cx, y + 1.45, frontZ + 0.06);
          this.group.add(daub);
        }

        if (phase.kristallnacht) {
          const glass = buildBrokenGlassDecal(mats, idx + 1);
          glass.position.set(cx, y, frontZ + 0.85);
          this.group.add(glass);

          const boards = buildBoardedWindow(mats, 2.35, 1.5);
          boards.position.set(cx, y + 1.45, frontZ + 0.12);
          this.group.add(boards);
        }
      });
    }

    // 5. Burned synagogue shell after Kristallnacht
    if (phase.kristallnacht) {
      const gridSize = state.grid.length || 32;
      const anchor =
        state.buildings.find(b => b.type === BuildingType.TOUR_MUSEUM || b.type === BuildingType.EDU_ELEMENTARY) ??
        roads[0];
      const baseX = anchor ? anchor.position.x : Math.floor(gridSize / 2);
      const baseZ = anchor ? anchor.position.z : Math.floor(gridSize / 2);
      let placeX = baseX + 2;
      let placeZ = baseZ;
      outer: for (let rad = 1; rad <= 6; rad++) {
        for (let dx = -rad; dx <= rad; dx++) {
          for (let dz = -rad; dz <= rad; dz++) {
            const gx = baseX + dx;
            const gz = baseZ + dz;
            if (gx < 1 || gz < 1 || gx >= gridSize - 1 || gz >= gridSize - 1) continue;
            if (state.grid[gx]?.[gz]?.terrain === 'water') continue;
            if (!occupied.has(`${gx},${gz}`)) {
              placeX = gx;
              placeZ = gz;
              break outer;
            }
          }
        }
      }
      const sx = (placeX + 0.5) * CELL_SIZE;
      const sz = (placeZ + 0.5) * CELL_SIZE;
      const sy = sampleY(sx, sz);
      const { group: ruin, embers } = buildBurnedSynagogueShell(mats);
      ruin.position.set(sx, sy, sz);
      this.group.add(ruin);
      this.embers = embers;
    }
  }

  update(dt: number): void {
    if (!this.walkers.length && !this.embers.length) return;
    const clamped = Math.min(Math.max(dt, 0), 0.1);
    for (const w of this.walkers) {
      w.t += clamped * w.speed * w.dir;
      if (w.t >= 1) { w.t = 1; w.dir = -1; }
      else if (w.t <= 0) { w.t = 0; w.dir = 1; }
      const x = w.ax + (w.bx - w.ax) * w.t;
      const z = w.az + (w.bz - w.az) * w.t;
      w.rig.group.position.set(x, w.y, z);
      const dx = (w.bx - w.ax) * w.dir;
      const dz = (w.bz - w.az) * w.dir;
      w.rig.group.rotation.y = Math.atan2(dx, dz);

      w.stridePhase += clamped * 7.2;
      const swing = Math.sin(w.stridePhase) * 0.42;
      w.rig.leftLeg.rotation.x = swing;
      w.rig.rightLeg.rotation.x = -swing;
      w.rig.leftArm.rotation.x = -swing * 0.65;
      w.rig.rightArm.rotation.x = swing * 0.65;
    }

    if (this.embers.length) {
      this.emberTime += clamped * 3.5;
      this.embers.forEach((e, idx) => {
        const s = 0.75 + 0.35 * Math.sin(this.emberTime + idx * 1.7);
        e.scale.setScalar(s);
      });
    }
  }

  clear(): void {
    for (const child of [...this.group.children]) {
      child.traverse(obj => {
        if (obj instanceof THREE.Mesh) obj.geometry?.dispose();
      });
      this.group.remove(child);
    }
    if (this.materials) {
      disposePrologueMaterials(this.materials);
      this.materials = null;
    }
    this.walkers = [];
    this.embers = [];
  }

  dispose(): void {
    this.clear();
    this.lastState = null;
    this.lastGround = null;
    this.lastKey = '';
  }
}
