import * as THREE from 'three';
import {
  CELL_SIZE,
  BuildingType,
  type ArmyUnit,
  type CityState,
  type EnemyCamp,
  type RealTimeCombatEvent,
  type RivalFacility,
  type UnitType,
} from '@cityzen/shared';
import { groundAt } from './ground.js';

interface UnitVisual {
  group: THREE.Group;
  body: THREE.Group;
  ring: THREE.Mesh;
  hpBarBg: THREE.Mesh;
  hpBarFill: THREE.Mesh;
  vetPip: THREE.Mesh;
  type: UnitType;
  faction: 'player' | 'enemy';
  walkPhase: number;
}

interface CampVisual {
  group: THREE.Group;
  hpBarFill: THREE.Mesh;
}

interface FacilityVisual {
  group: THREE.Group;
  intactGroup: THREE.Group;
  ruinsGroup: THREE.Group;
  hpBarBg: THREE.Mesh;
  hpBarFill: THREE.Mesh;
  barWidth: number;
}

interface ArrowVisual {
  mesh: THREE.Mesh;
  from: THREE.Vector3;
  to: THREE.Vector3;
  elapsed: number;
  duration: number;
}

interface OrderPingVisual {
  mesh: THREE.Mesh;
  elapsed: number;
  duration: number;
}

const PLAYER_PRIMARY = 0x2563eb;
const PLAYER_GOLD = 0xf59e0b;
const ENEMY_PRIMARY = 0xdc2626;
const ENEMY_DARK = 0x3b1212;
const STEEL_COLOR = 0xcbd5e1;
const WOOD_COLOR = 0x7c5432;
const HORSE_PLAYER = 0x7a4e2d;
const HORSE_ENEMY = 0x2e2522;

function mat(color: number, roughness = 0.75, metalness = 0.1): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, flatShading: true });
}

function buildUnitMesh(type: UnitType, faction: 'player' | 'enemy'): THREE.Group {
  const g = new THREE.Group();
  const teamColor = faction === 'player' ? PLAYER_PRIMARY : ENEMY_PRIMARY;
  const trimColor = faction === 'player' ? PLAYER_GOLD : ENEMY_DARK;
  const s = CELL_SIZE * 0.28; // Clearly visible miniature C&C scale relative to 1 cell

  if (type === 'battering_ram') {
    // Covered medieval timber siege ram on 4 heavy wheels
    const roof = new THREE.Mesh(new THREE.BoxGeometry(s * 2.1, s * 1.4, s * 3.1), mat(WOOD_COLOR));
    roof.position.y = s * 1.35;
    g.add(roof);
    const crest = new THREE.Mesh(new THREE.BoxGeometry(s * 1.5, s * 0.45, s * 3.2), mat(0x523720));
    crest.position.y = s * 2.2;
    g.add(crest);
    // Iron-capped battering beam protruding forward
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(s * 0.28, s * 0.28, s * 3.8, 8), mat(0x4a3520));
    beam.rotation.x = Math.PI / 2;
    beam.position.set(0, s * 0.95, s * 0.65);
    g.add(beam);
    const head = new THREE.Mesh(new THREE.BoxGeometry(s * 0.62, s * 0.62, s * 0.62), mat(STEEL_COLOR, 0.35, 0.75));
    head.position.set(0, s * 0.95, s * 2.55);
    g.add(head);
    const banner = new THREE.Mesh(new THREE.BoxGeometry(s * 2.15, s * 0.42, s * 1.2), mat(teamColor));
    banner.position.set(0, s * 1.55, 0);
    g.add(banner);
    const wheelGeo = new THREE.CylinderGeometry(s * 0.52, s * 0.52, s * 0.24, 10);
    wheelGeo.rotateZ(Math.PI / 2);
    for (const wx of [-s * 1.12, s * 1.12]) {
      for (const wz of [-s * 1.0, s * 1.0]) {
        const w = new THREE.Mesh(wheelGeo, mat(0x3a2818));
        w.position.set(wx, s * 0.52, wz);
        g.add(w);
      }
    }
    return g;
  }

  if (type === 'harvester') {
    // Wooden supply cart + sacks
    const bed = new THREE.Mesh(new THREE.BoxGeometry(s * 1.4, s * 0.55, s * 2.1), mat(WOOD_COLOR));
    bed.position.y = s * 0.65;
    g.add(bed);
    const load = new THREE.Mesh(new THREE.BoxGeometry(s * 1.15, s * 0.5, s * 1.5), mat(0xd4b06a));
    load.position.y = s * 1.1;
    g.add(load);
    const wheelGeo = new THREE.CylinderGeometry(s * 0.42, s * 0.42, s * 0.18, 10);
    wheelGeo.rotateZ(Math.PI / 2);
    for (const wx of [-s * 0.78, s * 0.78]) {
      for (const wz of [-s * 0.65, s * 0.65]) {
        const w = new THREE.Mesh(wheelGeo, mat(0x4a321d));
        w.position.set(wx, s * 0.42, wz);
        g.add(w);
      }
    }
    return g;
  }

  const isCavalry = type === 'scout_rider' || type === 'knight';
  const isKnight = type === 'knight' || type === 'man_at_arms';
  const isArcher = type === 'bowman' || type === 'longbowman';
  let riderY = 0;

  if (isCavalry) {
    // Stylized medieval warhorse
    const horseColor = faction === 'player' ? HORSE_PLAYER : HORSE_ENEMY;
    const torso = new THREE.Mesh(new THREE.BoxGeometry(s * 0.9, s * 0.85, s * 2.2), mat(horseColor));
    torso.position.y = s * 1.15;
    g.add(torso);
    const neck = new THREE.Mesh(new THREE.BoxGeometry(s * 0.5, s * 0.9, s * 0.55), mat(horseColor));
    neck.position.set(0, s * 1.65, s * 0.95);
    neck.rotation.x = 0.35;
    g.add(neck);
    const head = new THREE.Mesh(new THREE.BoxGeometry(s * 0.42, s * 0.42, s * 0.75), mat(horseColor));
    head.position.set(0, s * 2.0, s * 1.32);
    g.add(head);
    // Caparison / armor barding for Knights
    if (type === 'knight') {
      const barding = new THREE.Mesh(new THREE.BoxGeometry(s * 1.0, s * 0.65, s * 1.85), mat(teamColor, 0.5, 0.25));
      barding.position.y = s * 1.05;
      g.add(barding);
    }
    for (const lx of [-s * 0.3, s * 0.3]) {
      for (const lz of [-s * 0.75, s * 0.75]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(s * 0.22, s * 0.9, s * 0.22), mat(horseColor));
        leg.position.set(lx, s * 0.45, lz);
        g.add(leg);
      }
    }
    riderY = s * 1.45;
  }

  // Human torso + legs + head
  const armorColor = isKnight ? STEEL_COLOR : teamColor;
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(s * 0.72, s * 0.95, s * 0.48),
    mat(armorColor, isKnight ? 0.4 : 0.75, isKnight ? 0.65 : 0.1),
  );
  body.position.y = riderY + s * 1.05;
  g.add(body);

  // Heraldic surcoat sash
  const sash = new THREE.Mesh(new THREE.BoxGeometry(s * 0.75, s * 0.38, s * 0.51), mat(teamColor));
  sash.position.y = riderY + s * 0.9;
  g.add(sash);

  if (!isCavalry) {
    for (const lx of [-s * 0.18, s * 0.18]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(s * 0.24, s * 0.62, s * 0.26), mat(0x3a332b));
      leg.position.set(lx, s * 0.31, 0);
      g.add(leg);
    }
  }

  // Head & helmet
  const head = new THREE.Mesh(
    new THREE.BoxGeometry(s * 0.46, s * 0.46, s * 0.46),
    mat(isKnight || type === 'footman' ? STEEL_COLOR : 0xe8c4a0, 0.5, isKnight ? 0.6 : 0.05),
  );
  head.position.y = riderY + s * 1.78;
  g.add(head);

  // Rank plume/crest on Rank II/III units
  if (type === 'footman' || type === 'man_at_arms' || type === 'longbowman' || type === 'knight') {
    const plume = new THREE.Mesh(new THREE.BoxGeometry(s * 0.14, s * 0.36, s * 0.46), mat(trimColor));
    plume.position.set(0, riderY + s * 2.15, -s * 0.05);
    g.add(plume);
  }

  // Weapons & shields
  if (isArcher) {
    const bow = new THREE.Mesh(new THREE.BoxGeometry(s * 0.1, s * 1.35, s * 0.12), mat(WOOD_COLOR));
    bow.position.set(s * 0.48, riderY + s * 1.25, s * 0.35);
    g.add(bow);
  } else if (type === 'knight' || type === 'scout_rider') {
    // Cavalry lance
    const lance = new THREE.Mesh(new THREE.CylinderGeometry(s * 0.04, s * 0.07, s * 3.1, 6), mat(WOOD_COLOR));
    lance.rotation.x = Math.PI * 0.44;
    lance.position.set(s * 0.55, riderY + s * 1.35, s * 1.15);
    g.add(lance);
    const shield = new THREE.Mesh(new THREE.BoxGeometry(s * 0.12, s * 0.78, s * 0.62), mat(teamColor));
    shield.position.set(-s * 0.52, riderY + s * 1.1, s * 0.25);
    g.add(shield);
  } else {
    // Infantry spear / broadsword + shield
    const spearLen = type === 'militia' ? s * 2.4 : s * 1.65;
    const weapon = new THREE.Mesh(
      new THREE.CylinderGeometry(s * 0.045, s * 0.045, spearLen, 6),
      mat(type === 'militia' ? WOOD_COLOR : STEEL_COLOR, 0.4, 0.6),
    );
    weapon.rotation.x = 0.25;
    weapon.position.set(s * 0.48, riderY + s * 1.35, s * 0.32);
    g.add(weapon);

    const shield = new THREE.Mesh(new THREE.BoxGeometry(s * 0.12, s * 0.82, s * 0.64), mat(teamColor));
    shield.position.set(-s * 0.48, riderY + s * 1.02, s * 0.2);
    g.add(shield);
  }

  return g;
}

function buildEnemyCampMesh(): { group: THREE.Group; hpBarFill: THREE.Mesh } {
  const group = new THREE.Group();
  const r = CELL_SIZE * 1.15;

  // Timber palisade posts in a ring
  const postCount = 16;
  const postGeo = new THREE.CylinderGeometry(0.08, 0.11, 1.35, 6);
  const postMat = mat(0x5c3e24);
  for (let i = 0; i < postCount; i++) {
    if (i === 0 || i === 1) continue; // Gate opening
    const ang = (i / postCount) * Math.PI * 2;
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.set(Math.cos(ang) * r, 0.65, Math.sin(ang) * r);
    group.add(post);
  }

  // Dark warlord pavilion tent in center
  const tent = new THREE.Mesh(new THREE.ConeGeometry(CELL_SIZE * 0.62, 1.55, 6), mat(0x6b1d1d));
  tent.position.set(0, 0.78, 0);
  group.add(tent);

  // Tall war banner
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 2.8, 6), mat(0x3a2818));
  pole.position.set(0.6, 1.4, -0.4);
  group.add(pole);
  const flag = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.48, 0.05), mat(ENEMY_PRIMARY));
  flag.position.set(1.05, 2.45, -0.4);
  group.add(flag);

  // Floating camp HP bar
  const bg = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 0.24),
    new THREE.MeshBasicMaterial({ color: 0x111827, side: THREE.DoubleSide }),
  );
  bg.position.set(0, 3.2, 0);
  group.add(bg);

  const hpBarFill = new THREE.Mesh(
    new THREE.PlaneGeometry(2.5, 0.18),
    new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide }),
  );
  hpBarFill.position.set(0, 3.2, 0.02);
  group.add(hpBarFill);

  return { group, hpBarFill };
}

function buildRivalFacilityMesh(fac: RivalFacility): FacilityVisual {
  const group = new THREE.Group();
  const intactGroup = new THREE.Group();
  const ruinsGroup = new THREE.Group();
  const bw = fac.w * CELL_SIZE;
  const bd = fac.d * CELL_SIZE;

  const stoneMat = mat(0x52525b, 0.85, 0.08);
  const darkStoneMat = mat(0x3f3f46, 0.88, 0.1);
  const roofMat = mat(0x7f1d1d, 0.72, 0.05);
  const bannerMat = mat(ENEMY_PRIMARY, 0.6, 0.05);
  const timberMat = mat(0x5c3e24, 0.85, 0.05);

  let topY = 2.0;

  if (fac.kind === 'keep') {
    // Tall fortified medieval Stone Keep with 4 corner turrets & crimson war banner
    const base = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.92, 2.2, bd * 0.92), stoneMat);
    base.position.y = 1.1;
    intactGroup.add(base);
    const upper = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.62, 1.4, bd * 0.62), darkStoneMat);
    upper.position.y = 2.9;
    intactGroup.add(upper);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 3.3, 8), darkStoneMat);
        turret.position.set(sx * bw * 0.42, 1.65, sz * bd * 0.42);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.75, 8), roofMat);
        cap.position.set(sx * bw * 0.42, 3.65, sz * bd * 0.42);
        intactGroup.add(turret, cap);
      }
    }
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 2.2, 6), timberMat);
    pole.position.set(0, 4.7, 0);
    const flag = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.65, 0.06), bannerMat);
    flag.position.set(0.65, 5.4, 0);
    intactGroup.add(pole, flag);
    topY = 5.9;
  } else if (fac.kind === 'watchtower') {
    const tower = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.84, 2.4, bd * 0.84), stoneMat);
    tower.position.y = 1.2;
    const crown = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.98, 0.38, bd * 0.98), darkStoneMat);
    crown.position.y = 2.55;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 1.1, 6), timberMat);
    pole.position.set(0.25, 3.2, 0);
    const flag = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.32, 0.04), bannerMat);
    flag.position.set(0.58, 3.55, 0);
    intactGroup.add(tower, crown, pole, flag);
    topY = 3.9;
  } else if (fac.kind === 'wall') {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.96, 1.25, bd * 0.96), stoneMat);
    wall.position.y = 0.625;
    const merlon = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.98, 0.22, bd * 0.45), darkStoneMat);
    merlon.position.y = 1.35;
    intactGroup.add(wall, merlon);
    topY = 1.9;
  } else if (fac.kind === 'barracks' || fac.kind === 'archery_range') {
    const hall = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.88, 1.2, bd * 0.84), fac.kind === 'barracks' ? stoneMat : timberMat);
    hall.position.y = 0.6;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(bw, bd) * 0.62, 1.0, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 1.7;
    const crest = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.5, 0.32, 0.1), bannerMat);
    crest.position.set(0, 1.05, bd * 0.44);
    intactGroup.add(hall, roof, crest);
    topY = 2.6;
  } else if (fac.kind === 'mine') {
    const mound = new THREE.Mesh(new THREE.DodecahedronGeometry(0.75, 0), darkStoneMat);
    mound.position.set(0.25, 0.45, 0);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.72, 1.15, bd * 0.52), timberMat);
    frame.position.set(-0.25, 0.58, 0);
    intactGroup.add(mound, frame);
    topY = 2.0;
  } else {
    const body = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.82, 0.95, bd * 0.82), mat(0x78716c));
    body.position.y = 0.48;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(bw * 0.64, 0.85, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 1.38;
    intactGroup.add(body, roof);
    topY = 2.2;
  }

  // Charred rubble pile shown once destroyed
  const rubbleMat = mat(0x27272a, 0.95, 0.05);
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2 + 0.4;
    const chunk = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.35, 0.25 + (i % 2) * 0.12, bd * 0.32), rubbleMat);
    chunk.position.set(Math.cos(ang) * bw * 0.2, 0.14, Math.sin(ang) * bd * 0.2);
    chunk.rotation.y = ang;
    ruinsGroup.add(chunk);
  }
  ruinsGroup.visible = false;

  const barWidth = Math.max(1.2, bw * 0.88);
  const hpBarBg = new THREE.Mesh(
    new THREE.PlaneGeometry(barWidth + 0.1, 0.22),
    new THREE.MeshBasicMaterial({ color: 0x111827, side: THREE.DoubleSide }),
  );
  hpBarBg.position.set(0, topY, 0);

  const hpBarFill = new THREE.Mesh(
    new THREE.PlaneGeometry(barWidth, 0.16),
    new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide }),
  );
  hpBarFill.position.set(0, topY, 0.02);

  group.add(intactGroup, ruinsGroup, hpBarBg, hpBarFill);
  return { group, intactGroup, ruinsGroup, hpBarBg, hpBarFill, barWidth };
}

export class ArmyRenderer {
  readonly group = new THREE.Group();
  private readonly unitVisuals = new Map<string, UnitVisual>();
  private readonly campVisuals = new Map<string, CampVisual>();
  private readonly facilityVisuals = new Map<string, FacilityVisual>();
  private readonly arrows: ArrowVisual[] = [];
  private readonly orderPings: OrderPingVisual[] = [];
  private readonly rallyMarkers = new THREE.Group();
  private selectedUnitIds = new Set<string>();
  private worldGroundFn: ((cellX: number, cellZ: number) => number | null) | null = null;

  constructor(scene: THREE.Scene) {
    this.group.name = 'WarfareArmyGroup';
    this.group.add(this.rallyMarkers);
    scene.add(this.group);
  }

  /** Provide cross-tile ground height resolver (from RegionView) so troops & rival buildings sit on hills across tiles. */
  setWorldGroundResolver(fn: (cellX: number, cellZ: number) => number | null): void {
    this.worldGroundFn = fn;
  }

  private sampleGround(cellX: number, cellZ: number): number {
    const cross = this.worldGroundFn?.(cellX, cellZ);
    if (cross !== null && cross !== undefined) return cross;
    return groundAt(cellX, cellZ);
  }

  setSelectedUnits(ids: Iterable<string>): void {
    this.selectedUnitIds = new Set(ids);
  }

  /** Spawn an animated C&C ground ring where the player clicked an order or rally flag. */
  spawnOrderPing(x: number, z: number, kind: 'move' | 'attack' | 'rally'): void {
    const color = kind === 'attack' ? 0xef4444 : kind === 'rally' ? 0xfacc15 : 0x4ade80;
    const geo = new THREE.RingGeometry(0.28, 0.44, 24);
    geo.rotateX(-Math.PI / 2);
    const matRing = new THREE.MeshBasicMaterial({
      color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
    });
    const mesh = new THREE.Mesh(geo, matRing);
    mesh.position.set(x * CELL_SIZE, this.sampleGround(x, z) + 0.08, z * CELL_SIZE);
    this.group.add(mesh);
    this.orderPings.push({ mesh, elapsed: 0, duration: 0.65 });
  }

  spawnCombatEvents(events: readonly RealTimeCombatEvent[]): void {
    for (const ev of events) {
      if (ev.kind !== 'arrow') continue;
      const from = new THREE.Vector3(
        ev.fromX * CELL_SIZE,
        this.sampleGround(ev.fromX, ev.fromZ) + 0.85,
        ev.fromZ * CELL_SIZE,
      );
      const to = new THREE.Vector3(
        ev.toX * CELL_SIZE,
        this.sampleGround(ev.toX, ev.toZ) + 0.55,
        ev.toZ * CELL_SIZE,
      );
      const mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.025, 0.025, 0.65, 5),
        new THREE.MeshBasicMaterial({ color: ev.faction === 'player' ? 0xfef08a : 0xfca5a5 }),
      );
      mesh.position.copy(from);
      this.group.add(mesh);
      this.arrows.push({ mesh, from, to, elapsed: 0, duration: 0.38 });
    }
  }

  sync(city: CityState | null, dt: number, camera?: THREE.Camera): void {
    const warfare = city?.warfare;
    if (!city || !warfare) {
      this.clearAll();
      return;
    }

    // 1. Sync units
    const aliveIds = new Set<string>();
    const buildingsById = new Map(city.buildings.map(b => [b.id, b]));

    for (const u of warfare.units) {
      aliveIds.add(u.id);
      let vis = this.unitVisuals.get(u.id);
      if (!vis) {
        vis = this.createUnitVisual(u);
        this.unitVisuals.set(u.id, vis);
        this.group.add(vis.group);
      }

      const wx = u.x * CELL_SIZE;
      const wz = u.z * CELL_SIZE;
      let wy = this.sampleGround(u.x, u.z);

      // Stand atop wall parapet or watchtower when garrisoned!
      if (u.garrisonedBuildingId) {
        const gb = buildingsById.get(u.garrisonedBuildingId);
        if (gb) {
          wy += gb.type === BuildingType.MIL_WATCHTOWER ? CELL_SIZE * 1.48 : CELL_SIZE * 0.64;
        }
      }

      // Subtle marching bob when moving
      const moving = u.order.kind === 'move' || u.order.kind === 'attack_move' || u.order.kind === 'follow_player' || u.role === 'harvester';
      if (moving && !u.garrisonedBuildingId) {
        vis.walkPhase += dt * (u.role === 'cavalry' ? 14 : 10);
        vis.body.position.y = Math.abs(Math.sin(vis.walkPhase)) * 0.1;
      } else {
        vis.body.position.y = 0;
      }

      vis.group.position.set(wx, wy, wz);
      vis.body.rotation.y = u.heading;

      const selected = this.selectedUnitIds.has(u.id);
      vis.ring.visible = selected;

      const hpRatio = Math.max(0, Math.min(1, u.hp / Math.max(1, u.maxHp)));
      const showHp = selected || hpRatio < 0.99 || u.faction === 'enemy';
      vis.hpBarBg.visible = showHp;
      vis.hpBarFill.visible = showHp;
      if (showHp) {
        vis.hpBarFill.scale.x = Math.max(0.01, hpRatio);
        vis.hpBarFill.position.x = -(1 - hpRatio) * 0.36;
        const fillMat = vis.hpBarFill.material as THREE.MeshBasicMaterial;
        fillMat.color.setHex(
          u.faction === 'enemy' ? 0xef4444 : hpRatio > 0.5 ? 0x22c55e : hpRatio > 0.25 ? 0xf59e0b : 0xef4444,
        );
        if (camera) {
          vis.hpBarBg.quaternion.copy(camera.quaternion);
          vis.hpBarFill.quaternion.copy(camera.quaternion);
        }
      }

      vis.vetPip.visible = u.veterancy > 0;
      if (vis.vetPip.visible) {
        (vis.vetPip.material as THREE.MeshBasicMaterial).color.setHex(u.veterancy >= 2 ? 0xfacc15 : 0xe2e8f0);
      }
    }

    for (const [id, vis] of this.unitVisuals) {
      if (!aliveIds.has(id)) {
        this.group.remove(vis.group);
        this.unitVisuals.delete(id);
      }
    }

    // 2. Sync enemy camps
    const activeCampIds = new Set<string>();
    for (const camp of warfare.enemyCamps) {
      if (!camp.active) continue;
      activeCampIds.add(camp.id);
      let cvis = this.campVisuals.get(camp.id);
      if (!cvis) {
        cvis = buildEnemyCampMesh();
        this.campVisuals.set(camp.id, cvis);
        this.group.add(cvis.group);
      }
      cvis.group.position.set(camp.x * CELL_SIZE, this.sampleGround(camp.x, camp.z), camp.z * CELL_SIZE);
      const ratio = Math.max(0.01, camp.hp / Math.max(1, camp.maxHp));
      cvis.hpBarFill.scale.x = ratio;
      cvis.hpBarFill.position.x = -(1 - ratio) * 1.25;
      if (camera) {
        cvis.hpBarFill.quaternion.copy(camera.quaternion);
      }
    }

    for (const [id, cvis] of this.campVisuals) {
      if (!activeCampIds.has(id)) {
        this.group.remove(cvis.group);
        this.campVisuals.delete(id);
      }
    }

    // 2b. Sync AI Rival City facilities on its neighboring tile
    const activeFacIds = new Set<string>();
    const rival = warfare.rivalCity;
    if (rival && !rival.claimed) {
      for (const fac of rival.facilities) {
        activeFacIds.add(fac.id);
        let fvis = this.facilityVisuals.get(fac.id);
        if (!fvis) {
          fvis = buildRivalFacilityMesh(fac);
          this.facilityVisuals.set(fac.id, fvis);
          this.group.add(fvis.group);
        }
        const cx = fac.x + fac.w * 0.5;
        const cz = fac.z + fac.d * 0.5;
        fvis.group.position.set(cx * CELL_SIZE, this.sampleGround(cx, cz), cz * CELL_SIZE);
        fvis.intactGroup.visible = !fac.destroyed;
        fvis.ruinsGroup.visible = fac.destroyed;
        const showBar = !fac.destroyed && (fac.hp < fac.maxHp || fac.kind === 'keep' || fac.kind === 'barracks' || fac.kind === 'archery_range');
        fvis.hpBarBg.visible = showBar;
        fvis.hpBarFill.visible = showBar;
        if (showBar) {
          const ratio = Math.max(0.01, fac.hp / Math.max(1, fac.maxHp));
          fvis.hpBarFill.scale.x = ratio;
          fvis.hpBarFill.position.x = -(1 - ratio) * (fvis.barWidth * 0.5);
          if (camera) {
            fvis.hpBarBg.quaternion.copy(camera.quaternion);
            fvis.hpBarFill.quaternion.copy(camera.quaternion);
          }
        }
      }
    }
    for (const [id, fvis] of this.facilityVisuals) {
      if (!activeFacIds.has(id)) {
        this.group.remove(fvis.group);
        this.facilityVisuals.delete(id);
      }
    }

    // 3. Sync rally point flags (deduplicated when multiple buildings share one flag)
    while (this.rallyMarkers.children.length > 0) {
      this.rallyMarkers.remove(this.rallyMarkers.children[0]);
    }
    const seenRally = new Set<string>();
    for (const pt of Object.values(warfare.rallyPoints)) {
      const rKey = `${pt.x.toFixed(1)},${pt.z.toFixed(1)}`;
      if (seenRally.has(rKey)) continue;
      seenRally.add(rKey);
      const flagGroup = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 2.2, 6), mat(0xe2e8f0, 0.4, 0.5));
      pole.position.y = 1.1;
      const finial = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), mat(0xfacc15, 0.3, 0.6));
      finial.position.y = 2.24;
      const pennant = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.48, 0.05), mat(0x22c55e));
      pennant.position.set(0.48, 1.9, 0);
      const baseRingGeo = new THREE.RingGeometry(0.45, 0.62, 24);
      baseRingGeo.rotateX(-Math.PI / 2);
      const baseRing = new THREE.Mesh(
        baseRingGeo,
        new THREE.MeshBasicMaterial({ color: 0x4ade80, side: THREE.DoubleSide, transparent: true, opacity: 0.75 }),
      );
      baseRing.position.y = 0.07;
      flagGroup.add(pole, finial, pennant, baseRing);
      flagGroup.position.set(pt.x * CELL_SIZE, this.sampleGround(pt.x, pt.z), pt.z * CELL_SIZE);
      this.rallyMarkers.add(flagGroup);
    }

    // 4. Animate order pings
    for (let i = this.orderPings.length - 1; i >= 0; i--) {
      const p = this.orderPings[i];
      p.elapsed += dt;
      const t = p.elapsed / p.duration;
      if (t >= 1) {
        this.group.remove(p.mesh);
        this.orderPings.splice(i, 1);
        continue;
      }
      const scale = 0.7 + t * 1.45;
      p.mesh.scale.set(scale, 1, scale);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - t);
    }

    // 5. Animate arrows
    for (let i = this.arrows.length - 1; i >= 0; i--) {
      const a = this.arrows[i];
      a.elapsed += dt;
      const t = a.elapsed / a.duration;
      if (t >= 1) {
        this.group.remove(a.mesh);
        this.arrows.splice(i, 1);
        continue;
      }
      const pos = new THREE.Vector3().lerpVectors(a.from, a.to, t);
      pos.y += Math.sin(t * Math.PI) * 1.35;
      a.mesh.position.copy(pos);
      const nextT = Math.min(1, t + 0.05);
      const nextPos = new THREE.Vector3().lerpVectors(a.from, a.to, nextT);
      nextPos.y += Math.sin(nextT * Math.PI) * 1.35;
      a.mesh.lookAt(nextPos);
      a.mesh.rotateX(Math.PI / 2);
    }
  }

  private createUnitVisual(u: ArmyUnit): UnitVisual {
    const group = new THREE.Group();
    const body = buildUnitMesh(u.type, u.faction);
    group.add(body);

    // Subtle team-colored base disc so friendly (blue) and enemy (red) units pop from overhead view
    const discRadius = u.role === 'siege' ? 0.52 : u.role === 'cavalry' ? 0.44 : 0.34;
    const discGeo = new THREE.CircleGeometry(discRadius, 18);
    discGeo.rotateX(-Math.PI / 2);
    const disc = new THREE.Mesh(
      discGeo,
      new THREE.MeshBasicMaterial({
        color: u.faction === 'player' ? PLAYER_PRIMARY : ENEMY_PRIMARY,
        transparent: true,
        opacity: u.faction === 'enemy' ? 0.45 : 0.32,
        side: THREE.DoubleSide,
      }),
    );
    disc.position.y = 0.04;
    group.add(disc);

    const ringGeo = new THREE.RingGeometry(discRadius + 0.06, discRadius + 0.2, 22);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color: 0x4ade80, side: THREE.DoubleSide }),
    );
    ring.position.y = 0.07;
    ring.visible = false;
    group.add(ring);

    const hpY = u.role === 'cavalry' ? 1.55 : u.role === 'siege' ? 1.35 : 1.15;
    const hpBarBg = new THREE.Mesh(
      new THREE.PlaneGeometry(0.76, 0.1),
      new THREE.MeshBasicMaterial({ color: 0x111827, side: THREE.DoubleSide }),
    );
    hpBarBg.position.set(0, hpY, 0);
    hpBarBg.visible = false;
    group.add(hpBarBg);

    const hpBarFill = new THREE.Mesh(
      new THREE.PlaneGeometry(0.72, 0.075),
      new THREE.MeshBasicMaterial({ color: 0x22c55e, side: THREE.DoubleSide }),
    );
    hpBarFill.position.set(0, hpY, 0.01);
    hpBarFill.visible = false;
    group.add(hpBarFill);

    const vetPip = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.11),
      new THREE.MeshBasicMaterial({ color: 0xfacc15 }),
    );
    vetPip.position.set(0, hpY + 0.22, 0);
    vetPip.visible = false;
    group.add(vetPip);

    return {
      group,
      body,
      ring,
      hpBarBg,
      hpBarFill,
      vetPip,
      type: u.type,
      faction: u.faction,
      walkPhase: Math.random() * Math.PI * 2,
    };
  }

  private clearAll(): void {
    for (const vis of this.unitVisuals.values()) this.group.remove(vis.group);
    this.unitVisuals.clear();
    for (const cvis of this.campVisuals.values()) this.group.remove(cvis.group);
    this.campVisuals.clear();
    for (const fvis of this.facilityVisuals.values()) this.group.remove(fvis.group);
    this.facilityVisuals.clear();
    for (const a of this.arrows) this.group.remove(a.mesh);
    this.arrows.length = 0;
    for (const p of this.orderPings) this.group.remove(p.mesh);
    this.orderPings.length = 0;
    while (this.rallyMarkers.children.length > 0) this.rallyMarkers.remove(this.rallyMarkers.children[0]);
  }
}
