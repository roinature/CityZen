import { packPartUrl, type PackPart } from './ExtraModels.js';
import * as THREE from 'three';
import {
  CELL_SIZE,
  BuildingType,
  type ArmyUnit,
  type CityState,
  type RealTimeCombatEvent,
  type RivalFacility,
  type UnitType,
} from '@cityzen/shared';
import { groundAt } from './ground.js';
import { EXPLORE_HUMAN_HEIGHT } from './HumanScale.js';
import { HORSE_HEIGHT } from './GrazingAnimals.js';
import { HORSE, HorseFigure, standing as standingHorsePose, type HorsePose } from './explore/HorseFigure.js';
import { gaitIndex } from './explore/HorseGait.js';
import { PlayerFigure } from './explore/PlayerFigure.js';
import { loadWeaponModel } from './explore/PlayerAppearance.js';
import type { PlayerLook } from './explore/PlayerWallet.js';
import { riderRig } from './KawasakiNinja.js';

interface UnitVisual {
  group: THREE.Group;
  body: THREE.Group;
  figure?: PlayerFigure;
  horse?: HorseFigure;
  horsePose?: HorsePose;
  ring: THREE.Mesh;
  hpBarBg: THREE.Mesh;
  hpBarFill: THREE.Mesh;
  vetPip: THREE.Mesh;
  type: UnitType;
  faction: 'player' | 'enemy';
  walkPhase: number;
  stride: number;
  prevX: number;
  prevZ: number;
  speedSmooth: number;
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
  arcHeight: number;
  elapsed: number;
  duration: number;
}

interface OrderPingVisual {
  mesh: THREE.Mesh;
  elapsed: number;
  duration: number;
}

const H = EXPLORE_HUMAN_HEIGHT;
const PLAYER_PRIMARY = 0x2563eb;
const PLAYER_GOLD = 0xf59e0b;
const ENEMY_PRIMARY = 0xdc2626;
const ENEMY_DARK = 0x3b1212;
const STEEL_COLOR = 0xcbd5e1;
const WOOD_COLOR = 0x7c5432;
const HORSE_PLAYER = 0x8b5a34;
const HORSE_ENEMY = 0x3a2c26;

const HP_BAR_W = 0.168;
const HP_BAR_H = 0.018;

const _seat = new THREE.Vector3();
const _stirrupL = new THREE.Vector3();
const _stirrupR = new THREE.Vector3();
const _gripL = new THREE.Vector3();
const _gripR = new THREE.Vector3();

function mat(color: number, roughness = 0.75, metalness = 0.1): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, flatShading: true });
}

/** Parts of the Medieval Europe pack; without it the stand-ins stay. */
const SWORD_MODEL = 'knightly-longsword';
const SPEAR_MODEL = 'infantry-spear';
const BALLISTA_MODEL = 'field-ballista';
/** Overall length of a ballista, in human heights. */
const BALLISTA_LENGTH = 2.1;

/** Puts a loaded model in place of what `holder` shows; the stand-in stays if it cannot be loaded. */
function swapInModel(holder: THREE.Group, part: PackPart, fit: (model: THREE.Group) => void): THREE.Group {
  const url = packPartUrl(part);
  if (url) void loadWeaponModel(url).then(template => {
    if (!template) return;
    const model = template.clone(true);
    model.traverse(node => { if (node instanceof THREE.Mesh) node.castShadow = true; });
    fit(model);
    holder.clear();
    holder.add(model);
  });
  return holder;
}

/** Hand weapons are modelled in metres with the blade along +X; the kit holds them upright, +Y. */
const heldWeapon = (standIn: THREE.Group, part: PackPart): THREE.Group => swapInModel(standIn.clone(), part, model => {
  model.rotation.z = Math.PI / 2;
  model.scale.setScalar(H / 1.8);
});

interface MedievalKitCache {
  helmCap: THREE.Group;
  helmKettle: THREE.Group;
  helmGreatPlayer: THREE.Group;
  helmGreatEnemy: THREE.Group;
  spear: THREE.Group;
  sword: THREE.Group;
  bow: THREE.Group;
  lancePlayer: THREE.Group;
  lanceEnemy: THREE.Group;
  shieldPlayer: THREE.Group;
  shieldEnemy: THREE.Group;
}

let cachedKit: MedievalKitCache | null = null;

function medievalKit(): MedievalKitCache {
  if (cachedKit) return cachedKit;
  const steel = new THREE.MeshStandardMaterial({ color: 0xbec7d5, roughness: 0.35, metalness: 0.75 });
  const darkIron = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.45, metalness: 0.65 });
  const leather = new THREE.MeshStandardMaterial({ color: 0x5c3d24, roughness: 0.85 });
  const wood = new THREE.MeshStandardMaterial({ color: WOOD_COLOR, roughness: 0.8 });
  const playerCloth = new THREE.MeshStandardMaterial({ color: PLAYER_PRIMARY, roughness: 0.7 });
  const enemyCloth = new THREE.MeshStandardMaterial({ color: ENEMY_PRIMARY, roughness: 0.7 });
  const goldTrim = new THREE.MeshStandardMaterial({ color: PLAYER_GOLD, roughness: 0.35, metalness: 0.7 });
  const darkTrim = new THREE.MeshStandardMaterial({ color: ENEMY_DARK, roughness: 0.55, metalness: 0.35 });

  // Simple leather/iron cap (militia)
  const helmCap = new THREE.Group();
  const capDome = new THREE.Mesh(new THREE.SphereGeometry(0.068 * H, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), leather);
  capDome.scale.set(1.12, 0.95, 1.0);
  helmCap.add(capDome);

  // Steel kettle / nasal helmet (footman, archers, scout)
  const helmKettle = new THREE.Group();
  const kettleDome = new THREE.Mesh(new THREE.SphereGeometry(0.07 * H, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), steel);
  kettleDome.scale.set(1.12, 1.0, 1.0);
  const kettleBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.088 * H, 0.098 * H, 0.012 * H, 16), darkIron);
  kettleBrim.position.y = -0.004 * H;
  kettleBrim.scale.set(1.12, 1, 1);
  helmKettle.add(kettleDome, kettleBrim);

  // Full medieval great helm with faction plume (man_at_arms, knight)
  const makeGreatHelm = (plumeMat: THREE.Material) => {
    const g = new THREE.Group();
    const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.072 * H, 0.074 * H, 0.125 * H, 14), steel);
    bucket.position.y = -0.025 * H;
    bucket.scale.set(1.12, 1, 1);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.016 * H, 0.014 * H, 0.1 * H), darkIron);
    visor.position.set(0.072 * H, -0.015 * H, 0);
    const plume = new THREE.Mesh(new THREE.BoxGeometry(0.11 * H, 0.055 * H, 0.022 * H), plumeMat);
    plume.position.set(-0.01 * H, 0.062 * H, 0);
    g.add(bucket, visor, plume);
    return g;
  };

  // Wooden spear with steel tip (militia)
  const spear = new THREE.Group();
  const spearShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.011 * H, 0.012 * H, 1.15 * H, 6), wood);
  spearShaft.position.y = 0.25 * H;
  const spearTip = new THREE.Mesh(new THREE.ConeGeometry(0.024 * H, 0.14 * H, 4), steel);
  spearTip.position.y = 0.88 * H;
  spear.add(spearShaft, spearTip);
  spear.rotation.z = -0.25;

  // Steel broadsword (footman, man_at_arms)
  const sword = new THREE.Group();
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.011 * H, 0.011 * H, 0.12 * H, 6), leather);
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.02 * H, 0.018 * H, 0.11 * H), darkIron);
  guard.position.y = 0.065 * H;
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.024 * H, 0.42 * H, 0.01 * H), steel);
  blade.position.y = 0.28 * H;
  sword.add(grip, guard, blade);
  sword.rotation.z = -0.45;

  // Wooden bow (bowman, longbowman)
  const bow = new THREE.Group();
  const arc = new THREE.Mesh(new THREE.TorusGeometry(0.28 * H, 0.012 * H, 6, 14, Math.PI * 0.92), wood);
  arc.rotation.z = -Math.PI * 0.46;
  arc.position.x = -0.14 * H;
  const bowString = new THREE.Mesh(new THREE.CylinderGeometry(0.003 * H, 0.003 * H, 0.54 * H, 4), steel);
  bowString.position.x = -0.12 * H;
  bow.add(arc, bowString);

  // Cavalry lance with small faction pennant (scout_rider, knight)
  const makeLance = (pennantMat: THREE.Material) => {
    const g = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.01 * H, 0.016 * H, 1.55 * H, 6), wood);
    shaft.rotation.z = -Math.PI / 2;
    shaft.position.x = 0.48 * H;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.024 * H, 0.16 * H, 4), steel);
    tip.rotation.z = -Math.PI / 2;
    tip.position.x = 1.32 * H;
    const pennant = new THREE.Mesh(new THREE.BoxGeometry(0.24 * H, 0.09 * H, 0.008 * H), pennantMat);
    pennant.position.set(1.06 * H, -0.055 * H, 0);
    g.add(shaft, tip, pennant);
    g.rotation.z = 0.18;
    return g;
  };

  // Heraldic heater shield
  const makeShield = (faceMat: THREE.Material) => {
    const g = new THREE.Group();
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.02 * H, 0.34 * H, 0.24 * H), faceMat);
    const rim = new THREE.Mesh(new THREE.BoxGeometry(0.014 * H, 0.36 * H, 0.26 * H), darkIron);
    rim.position.x = -0.005 * H;
    g.add(plate, rim);
    return g;
  };

  return cachedKit = {
    helmCap,
    helmKettle,
    helmGreatPlayer: makeGreatHelm(goldTrim),
    helmGreatEnemy: makeGreatHelm(darkTrim),
    spear,
    sword,
    bow,
    lancePlayer: makeLance(playerCloth),
    lanceEnemy: makeLance(enemyCloth),
    shieldPlayer: makeShield(playerCloth),
    shieldEnemy: makeShield(enemyCloth),
  };
}

function unitLook(type: UnitType, faction: 'player' | 'enemy'): PlayerLook {
  const isHeavy = type === 'knight' || type === 'man_at_arms';
  if (faction === 'player') {
    return {
      outfit: {
        jacket: isHeavy ? 0x64748b : 0x1d4ed8,
        shirt: 0x2563eb,
        trousers: isHeavy ? 0x334155 : 0x1e293b,
      },
      hair: { crop: 0.8 },
      tattoos: [],
      clean: 1,
      gun: null,
    };
  }
  return {
    outfit: {
      jacket: isHeavy ? 0x3f3f46 : 0x991b1b,
      shirt: 0xdc2626,
      trousers: 0x18181b,
    },
    hair: { crop: 0.8 },
    tattoos: [],
    clean: 1,
    gun: null,
  };
}

function dressUnitAvatar(figure: PlayerFigure, type: UnitType, faction: 'player' | 'enemy'): void {
  const kit = medievalKit();
  const avatar = figure.avatar;
  avatar.setLook(unitLook(type, faction));

  const isHeavy = type === 'knight' || type === 'man_at_arms';
  const isArcher = type === 'bowman' || type === 'longbowman';
  const isCavalry = type === 'scout_rider' || type === 'knight';

  // Helmet on head
  const helm = isHeavy
    ? (faction === 'player' ? kit.helmGreatPlayer : kit.helmGreatEnemy)
    : type === 'militia'
      ? kit.helmCap
      : kit.helmKettle;
  avatar.attach('Bip01_Head', helm.clone(), head => new THREE.Vector3(head.x + 0.015 * H, 0.935 * H, head.z));

  // Weapon in right hand
  if (isArcher) {
    avatar.attach('Bip01_L_Hand', kit.bow.clone(), hand => new THREE.Vector3(hand.x + 0.04 * H, hand.y, hand.z));
  } else if (isCavalry) {
    const lance = faction === 'player' ? kit.lancePlayer : kit.lanceEnemy;
    avatar.attach('Bip01_R_Hand', lance.clone(), hand => new THREE.Vector3(hand.x, hand.y, hand.z + 0.02 * H));
  } else if (type === 'militia') {
    avatar.attach('Bip01_R_Hand', heldWeapon(kit.spear, SPEAR_MODEL), hand => new THREE.Vector3(hand.x + 0.02 * H, hand.y, hand.z));
  } else {
    avatar.attach('Bip01_R_Hand', heldWeapon(kit.sword, SWORD_MODEL), hand => new THREE.Vector3(hand.x + 0.02 * H, hand.y, hand.z));
  }

  // Shield on left forearm (melee & cavalry)
  if (!isArcher) {
    const shield = faction === 'player' ? kit.shieldPlayer : kit.shieldEnemy;
    avatar.attach('Bip01_L_Forearm', shield.clone(), arm => new THREE.Vector3(arm.x + 0.03 * H, arm.y, arm.z - 0.045 * H));
  }
}

function buildSiegeOrCartMesh(type: 'battering_ram' | 'ballista' | 'harvester', faction: 'player' | 'enemy'): THREE.Group {
  const g = new THREE.Group();
  const teamColor = faction === 'player' ? PLAYER_PRIMARY : ENEMY_PRIMARY;
  // Scaled to explore human height (ram ~2.9m tall, cart ~1.6m tall)
  const s = H * 0.65;

  if (type === 'battering_ram') {
    const roof = new THREE.Mesh(new THREE.BoxGeometry(s * 2.1, s * 1.4, s * 3.1), mat(WOOD_COLOR));
    roof.position.y = s * 1.35;
    g.add(roof);
    const crest = new THREE.Mesh(new THREE.BoxGeometry(s * 1.5, s * 0.45, s * 3.2), mat(0x523720));
    crest.position.y = s * 2.2;
    g.add(crest);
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

  if (type === 'ballista') {
    // Rough stand-in until the model loads: a wheeled bed, a post and a bow across it.
    const engine = new THREE.Group();
    const bed = new THREE.Mesh(new THREE.BoxGeometry(H * 0.8, H * 0.22, H * 1.9), mat(WOOD_COLOR));
    bed.position.y = H * 0.35;
    const post = new THREE.Mesh(new THREE.BoxGeometry(H * 0.45, H * 0.6, H * 0.2), mat(0x523720));
    post.position.set(0, H * 0.75, H * 0.2);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(H * 0.2, H * 0.12, H * 1.2), mat(0x4a3520));
    stock.position.set(0, H * 1.1, H * 0.3);
    const bow = new THREE.Mesh(new THREE.BoxGeometry(H * 1.8, H * 0.08, H * 0.1), mat(0x3a2818));
    bow.position.set(0, H * 1.1, H * 0.7);
    engine.add(bed, post, stock, bow);
    g.add(swapInModel(engine, BALLISTA_MODEL, model => model.scale.setScalar(H * BALLISTA_LENGTH)));
    // Team pennant on the back corner.
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(H * 0.012, H * 0.012, H * 1.1, 6), mat(0x3a2818));
    pole.position.set(H * 0.34, H * 0.9, -H * 0.85);
    const pennant = new THREE.Mesh(new THREE.BoxGeometry(H * 0.02, H * 0.22, H * 0.42), mat(teamColor));
    pennant.position.set(H * 0.34, H * 1.32, -H * 0.63);
    g.add(pole, pennant);
    return g;
  }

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
        this.sampleGround(ev.fromX, ev.fromZ) + H * 0.78,
        ev.fromZ * CELL_SIZE,
      );
      const to = new THREE.Vector3(
        ev.toX * CELL_SIZE,
        this.sampleGround(ev.toX, ev.toZ) + H * 0.55,
        ev.toZ * CELL_SIZE,
      );
      const dist = from.distanceTo(to);
      const arcHeight = THREE.MathUtils.clamp(dist * 0.18, 0.12, 0.45);
      const mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.004, 0.004, H * 0.65, 5),
        new THREE.MeshBasicMaterial({ color: ev.faction === 'player' ? 0xfef08a : 0xfca5a5 }),
      );
      mesh.position.copy(from);
      this.group.add(mesh);
      this.arrows.push({ mesh, from, to, arcHeight, elapsed: 0, duration: 0.38 });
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

      const dx = u.x - vis.prevX;
      const dz = u.z - vis.prevZ;
      const movedCells = Math.hypot(dx, dz);
      vis.prevX = u.x;
      vis.prevZ = u.z;

      const orderMoving =
        u.order.kind === 'move' ||
        u.order.kind === 'attack_move' ||
        u.order.kind === 'follow_player' ||
        u.role === 'harvester';
      if (dt > 1e-4) {
        const instSpeed = movedCells / dt;
        const targetSpeed = instSpeed > 1e-3 ? instSpeed : orderMoving && !u.garrisonedBuildingId ? 0.35 : 0;
        const blend = 1 - Math.exp(-dt * 8);
        vis.speedSmooth += (targetSpeed - vis.speedSmooth) * blend;
      }

      if (vis.horse && vis.figure && vis.horsePose) {
        // Cavalry: pose explore-scale HorseFigure & seat PlayerFigure in the saddle
        const pose = vis.horsePose;
        pose.time += dt;
        const activeMove = vis.speedSmooth > 0.04 && !u.garrisonedBuildingId;
        if (activeMove) {
          pose.moving = Math.min(1, pose.moving + dt * 5);
          pose.speed = THREE.MathUtils.clamp(vis.speedSmooth, 0.25, 1.5);
          pose.phase += dt * (1.2 + pose.speed * 1.15);
        } else {
          pose.moving = Math.max(0, pose.moving - dt * 5);
          pose.speed = 0;
        }
        vis.horse.pose(pose);
        this.poseCavalryRider(vis.horse, vis.figure, pose);
        vis.body.position.y = 0;
      } else if (vis.figure) {
        // Infantry / Archers: explore-scale PlayerFigure walk cycle
        const movedWorld = u.garrisonedBuildingId ? 0 : vis.speedSmooth * CELL_SIZE * dt;
        vis.stride += movedWorld * 21;
        vis.figure.walk(dt, movedWorld, null, movedWorld > 1e-5 ? Math.sin(vis.stride) * 0.6 : 0);
        vis.body.position.y = 0;
      } else {
        // Siege / Harvester: subtle rolling rumble when moving
        if (vis.speedSmooth > 0.04 && !u.garrisonedBuildingId) {
          vis.walkPhase += dt * 10;
          vis.body.position.y = Math.abs(Math.sin(vis.walkPhase)) * 0.008;
        } else {
          vis.body.position.y = 0;
        }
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
        vis.hpBarFill.position.x = -(1 - hpRatio) * (HP_BAR_W * 0.5);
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
        this.disposeUnitVisual(vis);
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
      pos.y += Math.sin(t * Math.PI) * a.arcHeight;
      a.mesh.position.copy(pos);
      const nextT = Math.min(1, t + 0.05);
      const nextPos = new THREE.Vector3().lerpVectors(a.from, a.to, nextT);
      nextPos.y += Math.sin(nextT * Math.PI) * a.arcHeight;
      a.mesh.lookAt(nextPos);
      a.mesh.rotateX(Math.PI / 2);
    }
  }

  private poseCavalryRider(horse: HorseFigure, rider: PlayerFigure, pose: HorsePose): void {
    const seat = horse.seat(_seat);
    const index = gaitIndex(pose.speed);
    const trotting = pose.moving * Math.max(0, 1 - Math.abs(index - 1));
    const post = trotting * Math.max(0, Math.sin(pose.phase * Math.PI * 2)) * 0.013;
    const forward = THREE.MathUtils.smoothstep(index, 2, 3) * pose.moving;
    seat.y += post + forward * 0.006 - rider.hipHeight;
    seat.x += forward * 0.004;

    rider.group.position.copy(seat);
    rider.group.rotation.set(0, 0, 0);

    const feet: [THREE.Vector3, THREE.Vector3] = [
      horse.stirrup(-1, _stirrupL),
      horse.stirrup(1, _stirrupR),
    ];
    const hands: [THREE.Vector3, THREE.Vector3] = [
      horse.grip(-1, _gripL),
      horse.grip(1, _gripR),
    ];
    const rig = riderRig({ feet, hands }, seat, 0);
    rider.bikePose(
      1,
      0,
      -1,
      0,
      { ...rig, saddle: true },
      { stand: forward, wheelie: 0, stoppie: 0, airborne: 0, compress: 0 },
    );
    horse.hold(hands[0], hands[1]);
  }

  private createUnitVisual(u: ArmyUnit): UnitVisual {
    const group = new THREE.Group();
    const body = new THREE.Group();
    group.add(body);

    let figure: PlayerFigure | undefined;
    let horse: HorseFigure | undefined;
    let horsePose: HorsePose | undefined;

    if (u.type === 'battering_ram' || u.type === 'ballista' || u.type === 'harvester') {
      body.add(buildSiegeOrCartMesh(u.type, u.faction));
    } else if (u.type === 'scout_rider' || u.type === 'knight') {
      // HorseFigure & PlayerFigure face +X; rotate -PI/2 around Y so +X maps to +Z (u.heading convention)
      const facing = new THREE.Group();
      facing.rotation.y = -Math.PI / 2;
      const coat = u.faction === 'player' ? HORSE_PLAYER : HORSE_ENEMY;
      horse = new HorseFigure(coat, undefined, HORSE);
      horse.setSaddle(u.type === 'knight' ? 'royal' : 'english');
      figure = new PlayerFigure();
      dressUnitAvatar(figure, u.type, u.faction);
      facing.add(horse.group, figure.group);
      body.add(facing);
      horsePose = standingHorsePose();
      horse.pose(horsePose);
      this.poseCavalryRider(horse, figure, horsePose);
    } else {
      const facing = new THREE.Group();
      facing.rotation.y = -Math.PI / 2;
      figure = new PlayerFigure();
      dressUnitAvatar(figure, u.type, u.faction);
      facing.add(figure.group);
      body.add(facing);
    }

    // Team-colored base disc sized to explore human/horse footprints
    const discRadius =
      u.role === 'siege' ? H * 1.15 :
      u.role === 'harvester' ? H * 0.85 :
      u.role === 'cavalry' ? H * 0.72 :
      H * 0.42;
    const discGeo = new THREE.CircleGeometry(discRadius, 18);
    discGeo.rotateX(-Math.PI / 2);
    const disc = new THREE.Mesh(
      discGeo,
      new THREE.MeshBasicMaterial({
        color: u.faction === 'player' ? PLAYER_PRIMARY : ENEMY_PRIMARY,
        transparent: true,
        opacity: u.faction === 'enemy' ? 0.35 : 0.25,
        side: THREE.DoubleSide,
      }),
    );
    disc.position.y = 0.012;
    group.add(disc);

    const ringGeo = new THREE.RingGeometry(discRadius + 0.014, discRadius + 0.042, 22);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color: 0x4ade80, side: THREE.DoubleSide }),
    );
    ring.position.y = 0.018;
    ring.visible = false;
    group.add(ring);

    const hpY =
      u.role === 'cavalry' ? HORSE_HEIGHT + H * 0.72 :
      u.role === 'siege' ? H * 1.75 :
      u.role === 'harvester' ? H * 1.2 :
      H * 1.28;
    const hpBarBg = new THREE.Mesh(
      new THREE.PlaneGeometry(HP_BAR_W + 0.012, HP_BAR_H + 0.006),
      new THREE.MeshBasicMaterial({ color: 0x111827, side: THREE.DoubleSide }),
    );
    hpBarBg.position.set(0, hpY, 0);
    hpBarBg.visible = false;
    group.add(hpBarBg);

    const hpBarFill = new THREE.Mesh(
      new THREE.PlaneGeometry(HP_BAR_W, HP_BAR_H),
      new THREE.MeshBasicMaterial({ color: 0x22c55e, side: THREE.DoubleSide }),
    );
    hpBarFill.position.set(0, hpY, 0.004);
    hpBarFill.visible = false;
    group.add(hpBarFill);

    const vetPip = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.022),
      new THREE.MeshBasicMaterial({ color: 0xfacc15 }),
    );
    vetPip.position.set(0, hpY + 0.045, 0);
    vetPip.visible = false;
    group.add(vetPip);

    return {
      group,
      body,
      figure,
      horse,
      horsePose,
      ring,
      hpBarBg,
      hpBarFill,
      vetPip,
      type: u.type,
      faction: u.faction,
      walkPhase: Math.random() * Math.PI * 2,
      stride: 0,
      prevX: u.x,
      prevZ: u.z,
      speedSmooth: 0,
    };
  }

  private disposeUnitVisual(vis: UnitVisual): void {
    vis.figure?.dispose();
    vis.horse?.dispose();
    this.group.remove(vis.group);
  }

  private clearAll(): void {
    for (const vis of this.unitVisuals.values()) this.disposeUnitVisual(vis);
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
