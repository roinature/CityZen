/** Draws the partisan mission: a cold forest night, in metres. Reads the mission's state; never changes it. */
import * as THREE from 'three';
import {
  BUSHES, CAMP, CHARGE_CRATE, CHARGE_SPOT, FIRING_SPOT, GUARD_HUT, HUTS, LAMP, RAIL_TOP, RAIL_Z, TREES,
  clearLine, heightAt, roadZ, seeded, trailDistance, type Point,
} from './map.js';
import type { Guard, MissionEvent, MissionState, Train } from './mission.js';

const SKY = 0x1b2836;
const standard = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.92, ...extra });

function box(parent: THREE.Object3D, material: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
function round(parent: THREE.Object3D, material: THREE.Material, top: number, bottom: number, h: number, x: number, y: number, z: number, sides = 10): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, h, sides), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

interface Dress { coat: number; trousers: number; hat: 'cap' | 'scarf' | 'helmet'; hatColor: number; pack?: number }

/** A person of simple shapes, 1.75 m tall, facing +z. */
class Figure {
  readonly group = new THREE.Group();
  private body = new THREE.Group();
  private hips: THREE.Group[] = [];
  private knees: THREE.Group[] = [];
  private arms: THREE.Group[] = [];
  private phase = 0;
  private low = 0;
  private fallen = 0;

  constructor(dress: Dress) {
    const coat = standard(dress.coat), trousers = standard(dress.trousers), skin = standard(0xc79a78);
    const boots = standard(0x1f1b18), hat = standard(dress.hatColor), wood = standard(0x553a22), steel = standard(0x35393d, { metalness: 0.6, roughness: 0.5 });
    for (const side of [-1, 1]) {
      const hip = new THREE.Group(), knee = new THREE.Group();
      hip.position.set(side * 0.11, 0.88, 0);
      round(hip, trousers, 0.09, 0.075, 0.44, 0, -0.22, 0);
      knee.position.y = -0.44;
      round(knee, boots, 0.075, 0.06, 0.4, 0, -0.2, 0);
      box(knee, boots, 0.11, 0.09, 0.27, 0, -0.395, 0.06);
      hip.add(knee); this.group.add(hip);
      this.hips.push(hip); this.knees.push(knee);
      const arm = new THREE.Group();
      arm.position.set(side * 0.25, 0.5, 0);
      round(arm, coat, 0.07, 0.06, 0.32, 0, -0.14, 0);
      const fore = new THREE.Group();
      fore.position.y = -0.29; fore.rotation.x = -0.9;
      round(fore, coat, 0.06, 0.05, 0.27, 0, -0.12, 0);
      box(fore, skin, 0.075, 0.1, 0.075, 0, -0.29, 0);
      arm.add(fore); this.body.add(arm); this.arms.push(arm);
    }
    this.body.position.y = 0.88;
    round(this.body, coat, 0.2, 0.22, 0.58, 0, 0.29, 0).scale.z = 0.72;
    round(this.body, coat, 0.21, 0.29, 0.34, 0, -0.12, 0).scale.z = 0.8;
    round(this.body, standard(0x2a211a), 0.215, 0.215, 0.05, 0, 0.06, 0).scale.z = 0.76;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 10), skin);
    head.position.y = 0.73; head.scale.y = 1.15; head.castShadow = true;
    this.body.add(head);
    if (dress.hat === 'helmet') {
      const shell = new THREE.Mesh(new THREE.SphereGeometry(0.155, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), hat);
      shell.position.y = 0.755; shell.scale.z = 1.12; shell.castShadow = true;
      this.body.add(shell);
    } else if (dress.hat === 'cap') {
      round(this.body, hat, 0.135, 0.125, 0.07, 0, 0.835, 0);
      box(this.body, hat, 0.15, 0.02, 0.1, 0, 0.81, 0.13);
    } else {
      const scarf = new THREE.Mesh(new THREE.SphereGeometry(0.135, 14, 10), hat);
      scarf.position.set(0, 0.745, -0.03); scarf.scale.y = 1.12; this.body.add(scarf);
      round(this.body, hat, 0.1, 0.14, 0.1, 0, 0.61, 0);
    }
    if (dress.pack !== undefined) box(this.body, standard(dress.pack), 0.32, 0.36, 0.16, 0, 0.34, -0.23);
    const rifle = new THREE.Group();
    box(rifle, wood, 0.045, 0.075, 0.72, 0, 0, 0.1);
    round(rifle, steel, 0.014, 0.014, 0.5, 0, 0.02, 0.62, 6).rotation.x = Math.PI / 2;
    rifle.position.set(0.02, 0.22, 0.3); rifle.rotation.set(0.12, -0.55, 0);
    this.rifle = rifle;
    this.body.add(rifle);
    this.group.add(this.body);
  }
  private rifle: THREE.Group;

  pose(dt: number, speed: number, crouch: boolean, aim: boolean, fallen: boolean): void {
    this.phase += speed * dt * 2.3;
    const ease = 1 - Math.exp(-10 * dt);
    this.low += ((crouch ? 1 : 0) - this.low) * ease;
    this.fallen += ((fallen ? 1 : 0) - this.fallen) * (1 - Math.exp(-7 * dt));
    const swing = Math.sin(this.phase) * Math.min(0.75, speed * 0.17), low = this.low;
    [1, -1].forEach((side, i) => {
      const s = swing * side;
      this.hips[i].rotation.x = -s - low * 1.15;
      this.knees[i].rotation.x = Math.max(0, -Math.cos(this.phase) * side) * Math.min(0.9, speed * 0.2) + low * 1.75;
      this.hips[i].position.y = 0.88 - low * 0.3;
      this.arms[i].rotation.set(aim ? -0.95 : -0.35 + s * 0.25, 0, i ? -0.18 : 0.18);
    });
    this.body.position.y = 0.88 - low * 0.3 + Math.abs(Math.cos(this.phase)) * Math.min(0.04, speed * 0.01);
    this.body.rotation.x = low * 0.42 + Math.min(0.14, speed * 0.025);
    this.rifle.rotation.set(aim ? -low * 0.42 : 0.12, aim ? 0 : -0.55, 0);
    this.rifle.position.set(aim ? 0.13 : 0.02, aim ? 0.56 : 0.22, aim ? 0.28 : 0.3);
    this.group.rotation.x = -this.fallen * Math.PI / 2;
    this.lift = this.fallen * 0.2;
  }
  lift = 0;

  place(p: Point, yaw: number): void {
    this.group.position.set(p.x, heightAt(p.x, p.z) + this.lift, p.z);
    this.group.rotation.order = 'YXZ';
    this.group.rotation.y = yaw;
  }
}

const GUARD_DRESS: Dress = { coat: 0x59625c, trousers: 0x474d4c, hat: 'helmet', hatColor: 0x3d4440 };

/** One flash of flying sparks and smoke. */
interface Burst { points: THREE.Points; velocity: Float32Array; age: number; life: number; gravity: number }

export class MissionScene {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.1, 340);
  readonly renderer: THREE.WebGLRenderer;
  private player = new Figure({ coat: 0x5b4632, trousers: 0x35322c, hat: 'cap', hatColor: 0x3a3028, pack: 0x4d4a33 });
  private friends = {
    mira: new Figure({ coat: 0x44505a, trousers: 0x2f2c2a, hat: 'scarf', hatColor: 0x7d3b34 }),
    dovid: new Figure({ coat: 0x4b4a36, trousers: 0x33302a, hat: 'cap', hatColor: 0x26292c, pack: 0x3b3a2b }),
  };
  private guards = new Map<number, { figure: Figure; beam: THREE.Mesh; firing: number }>();
  private torches: THREE.SpotLight[] = [];
  private moon = new THREE.DirectionalLight(0xa9c4e6, 1.9);
  private fire = new THREE.PointLight(0xffa766, 15, 24, 1.6);
  private flames: THREE.Mesh[] = [];
  private flash = new THREE.PointLight(0xffb066, 0, 150, 1.3);
  private crate = new THREE.Group();
  private charge = new THREE.Group();
  private wire: THREE.Line;
  private trains = new Map<string, THREE.Group>();
  private wreckAge = 0;
  private bursts: Burst[] = [];
  private tracers: { line: THREE.Line; age: number }[] = [];
  private smokeClock = 0;
  private shake = 0;
  private time = 0;
  private eye = new THREE.Vector3();
  private pull = 3.3;
  private dot: THREE.Texture;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(1.5, devicePixelRatio));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;
    this.scene.background = new THREE.Color(SKY);
    this.scene.fog = new THREE.Fog(SKY, 14, 125);
    this.scene.add(new THREE.HemisphereLight(0x8fabc9, 0x4a4638, 1.9));
    this.moon.castShadow = true;
    this.moon.shadow.mapSize.set(2048, 2048);
    Object.assign(this.moon.shadow.camera, { left: -38, right: 38, top: 38, bottom: -38, near: 1, far: 130 });
    this.moon.shadow.bias = -0.0008; this.moon.shadow.normalBias = 0.05;
    this.scene.add(this.moon, this.moon.target, this.flash);

    const dots = document.createElement('canvas');
    dots.width = dots.height = 64;
    const g = dots.getContext('2d')!, fade = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    fade.addColorStop(0, '#fff'); fade.addColorStop(1, 'transparent');
    g.fillStyle = fade; g.fillRect(0, 0, 64, 64);
    this.dot = new THREE.CanvasTexture(dots);

    this.ground(); this.forest(); this.railway(); this.camp(); this.sky();
    for (let i = 0; i < 4; i++) {
      const torch = new THREE.SpotLight(0xffe2ad, 0, 30, 0.42, 0.6, 1.1);
      this.torches.push(torch);
      this.scene.add(torch, torch.target);
    }
    this.scene.add(this.player.group, this.friends.mira.group, this.friends.dovid.group);

    for (let i = -1; i <= 1; i++) box(this.charge, standard(0x8d7a4e), 0.1, 0.1, 0.36, i * 0.12, 0.05, 0);
    this.charge.position.set(CHARGE_SPOT.x, heightAt(CHARGE_SPOT.x, CHARGE_SPOT.z) + 0.1, CHARGE_SPOT.z);
    const run: THREE.Vector3[] = [];
    for (let i = 0; i <= 30; i++) {
      const t = i / 30, x = CHARGE_SPOT.x + (FIRING_SPOT.x - CHARGE_SPOT.x) * t + Math.sin(t * 9) * 0.5, z = CHARGE_SPOT.z + (FIRING_SPOT.z - CHARGE_SPOT.z) * t;
      run.push(new THREE.Vector3(x, heightAt(x, z) + 0.05, z));
    }
    this.wire = new THREE.Line(new THREE.BufferGeometry().setFromPoints(run), new THREE.LineBasicMaterial({ color: 0x9a8f78 }));
    this.scene.add(this.charge, this.wire);
    this.trains.set('passenger', this.passengerTrain());
    this.trains.set('supply', this.supplyTrain());
    for (const t of this.trains.values()) { t.visible = false; this.scene.add(t); }
  }

  resize(): void {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  private ground(): void {
    const geometry = new THREE.PlaneGeometry(400, 400, 220, 220).rotateX(-Math.PI / 2);
    const at = geometry.attributes.position as THREE.BufferAttribute, colors = new Float32Array(at.count * 3);
    const random = seeded(5), moss = new THREE.Color(0x4a5238), leaf = new THREE.Color(0x5d4d35), path = new THREE.Color(0x75654b), gravel = new THREE.Color(0x6a6964), frost = new THREE.Color(0x8b979c);
    const c = new THREE.Color();
    for (let i = 0; i < at.count; i++) {
      const x = at.getX(i), z = at.getZ(i);
      at.setY(i, heightAt(x, z));
      c.copy(moss).lerp(leaf, random() * 0.8);
      const patch = Math.sin(x * 0.17) * Math.sin(z * 0.13 + 2);
      if (patch > 0.35) c.lerp(frost, (patch - 0.35) * 0.7);
      if (trailDistance({ x, z }) < 1.8) c.lerp(path, 0.75);
      if (Math.abs(z - roadZ(x)) < 3) c.lerp(path, 0.95);
      if (Math.abs(z - RAIL_Z) < 3) c.copy(gravel);
      if (Math.hypot(x - CAMP.x, z - CAMP.z) < 9) c.lerp(path, 0.6);
      c.toArray(colors, i * 3);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, standard(0xffffff, { vertexColors: true, roughness: 1 }));
    mesh.receiveShadow = true;
    this.scene.add(mesh);
  }

  private forest(): void {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), tint = new THREE.Color();
    const instanced = (geometry: THREE.BufferGeometry, material: THREE.Material, count: number) => {
      const mesh = new THREE.InstancedMesh(geometry, material, count);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      return mesh;
    };
    const pines = TREES.filter(t => !t.bare), bare = TREES.filter(t => t.bare);
    const trunks = instanced(new THREE.CylinderGeometry(0.45, 1, 1, 7).translate(0, 0.5, 0), standard(0x5a4636), TREES.length);
    TREES.forEach((t, i) => {
      m.compose(new THREE.Vector3(t.x, heightAt(t.x, t.z) - 0.1, t.z), q.setFromAxisAngle(up, t.turn), new THREE.Vector3(t.r, t.height * 0.93, t.r));
      trunks.setMatrixAt(i, m);
      trunks.setColorAt(i, tint.set(t.bare ? 0xc9c6bb : 0xffffff));
    });
    // Three ragged skirts of needles to a pine.
    const skirt = new THREE.ConeGeometry(1, 1, 9, 1, true);
    const rim = skirt.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < rim.count; i++) if (rim.getY(i) < 0) {
      const k = i % 2 ? 0.76 : 1.08;
      rim.setXYZ(i, rim.getX(i) * k, rim.getY(i) - (i % 2 ? 0 : 0.08), rim.getZ(i) * k);
    }
    skirt.computeVertexNormals();
    const needles = instanced(skirt, standard(0x3c5642, { side: THREE.DoubleSide }), pines.length * 3);
    pines.forEach((t, i) => {
      for (let k = 0; k < 3; k++) {
        const y = t.height * (0.46 + k * 0.2), wide = t.height * (0.21 - k * 0.05), tall = t.height * 0.32;
        m.compose(new THREE.Vector3(t.x, heightAt(t.x, t.z) + y, t.z), q.setFromAxisAngle(up, t.turn + k), new THREE.Vector3(wide, tall, wide));
        needles.setMatrixAt(i * 3 + k, m);
        needles.setColorAt(i * 3 + k, tint.setHSL(0.36, 0.15, 0.7 + ((i * 7) % 10) * 0.03));
      }
    });
    const twigs = instanced(new THREE.CylinderGeometry(0.15, 1, 1, 4).translate(0, 0.5, 0), standard(0x8d8a80), bare.length * 6);
    bare.forEach((t, i) => {
      for (let k = 0; k < 6; k++) {
        q.setFromEuler(new THREE.Euler(0.75, t.turn + k * 2.2, 0, 'YXZ'));
        m.compose(new THREE.Vector3(t.x, heightAt(t.x, t.z) + t.height * (0.38 + k * 0.09), t.z), q, new THREE.Vector3(0.07, t.height * 0.24, 0.07));
        twigs.setMatrixAt(i * 6 + k, m);
      }
    });
    const leaves = instanced(new THREE.IcosahedronGeometry(1, 1), standard(0x59613a, { flatShading: true }), BUSHES.length * 3);
    BUSHES.forEach((b, i) => {
      for (let k = 0; k < 3; k++) {
        const a = k * 2.1 + i, off = b.r * 0.42;
        const x = b.x + Math.cos(a) * off, z = b.z + Math.sin(a) * off;
        m.compose(new THREE.Vector3(x, heightAt(x, z) + 0.4, z), q.setFromAxisAngle(up, a), new THREE.Vector3(b.r * 0.62, 0.62 + (k % 2) * 0.14, b.r * 0.62));
        leaves.setMatrixAt(i * 3 + k, m);
        leaves.setColorAt(i * 3 + k, tint.setHSL(0.14 + (i % 5) * 0.02, 0.25, 0.78));
      }
    });
    // Low tufts, only for looks.
    const random = seeded(12), tufts = instanced(new THREE.ConeGeometry(0.035, 0.34, 3).translate(0, 0.14, 0), standard(0x7d7a56), 3500);
    tufts.castShadow = false;
    for (let i = 0; i < 3500; i++) {
      const x = (random() * 2 - 1) * 110, z = -80 + random() * 215, bare = Math.abs(z - roadZ(x)) < 3 || trailDistance({ x, z }) < 1.4 || Math.hypot(x, z - CAMP.z) < 9;
      m.compose(new THREE.Vector3(x, heightAt(x, z), z), q.setFromAxisAngle(up, random() * 6), new THREE.Vector3().setScalar(bare ? 0 : 0.5 + random()));
      tufts.setMatrixAt(i, m);
    }
  }

  private railway(): void {
    const y = heightAt(0, RAIL_Z), wood = standard(0x40342a), steel = standard(0x9aa3ab, { metalness: 0.8, roughness: 0.35 });
    const sleepers = new THREE.InstancedMesh(new THREE.BoxGeometry(0.24, 0.14, 2.5), wood, 560), m = new THREE.Matrix4();
    for (let i = 0; i < 560; i++) sleepers.setMatrixAt(i, m.makeTranslation(-196 + i * 0.7, y + 0.06, RAIL_Z));
    sleepers.receiveShadow = true; sleepers.frustumCulled = false;
    this.scene.add(sleepers);
    for (const side of [-0.75, 0.75]) box(this.scene, steel, 392, 0.14, 0.08, 0, y + 0.2, RAIL_Z + side).castShadow = false;
    const poles = standard(0x4d3e30);
    for (let x = -150; x <= 150; x += 30) {
      round(this.scene, poles, 0.09, 0.13, 6.5, x, 3.2, RAIL_Z - 6, 6);
      box(this.scene, poles, 0.1, 0.1, 1.5, x, 6, RAIL_Z - 6);
    }
    const hut = new THREE.Group(), planks = standard(0x6a563f), hy = heightAt(GUARD_HUT.x, GUARD_HUT.z);
    box(hut, planks, 3.6, 2.5, 3, 0, 1.25, 0);
    box(hut, standard(0x33302c), 4.2, 0.18, 3.7, 0, 2.6, 0).rotation.x = 0.12;
    box(hut, standard(0x2b2119), 0.9, 1.9, 0.08, -0.7, 0.95, -1.53);
    box(hut, new THREE.MeshBasicMaterial({ color: 0xffc56b }), 0.7, 0.55, 0.08, 0.8, 1.5, -1.53);
    hut.position.set(GUARD_HUT.x, hy, GUARD_HUT.z);
    this.scene.add(hut);
    const ly = heightAt(LAMP.x, LAMP.z);
    round(this.scene, poles, 0.07, 0.1, 4.6, LAMP.x, ly + 2.3, LAMP.z, 6);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffdf9e }));
    bulb.position.set(LAMP.x, ly + 4.6, LAMP.z);
    const lamp = new THREE.PointLight(0xffc877, 40, 26, 1.5);
    lamp.position.copy(bulb.position);
    this.scene.add(bulb, lamp);
    const log = round(this.scene, standard(0x574434), 0.36, 0.45, 7, FIRING_SPOT.x, heightAt(FIRING_SPOT.x, FIRING_SPOT.z - 1.8) + 0.35, FIRING_SPOT.z - 1.8);
    log.rotation.set(0, 0.25, Math.PI / 2, 'YXZ');
  }

  private camp(): void {
    const y = heightAt(CAMP.x, CAMP.z), wood = standard(0x5f4a35), earth = standard(0x4d5136), dark = standard(0x1b1613);
    for (const hut of HUTS) {
      // A zemlyanka: a roofed dugout banked over with earth.
      const g = new THREE.Group();
      const mound = new THREE.Mesh(new THREE.SphereGeometry(3.2, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), earth);
      mound.scale.y = 0.58; mound.castShadow = mound.receiveShadow = true;
      g.add(mound);
      box(g, dark, 1.1, 1.3, 0.3, 0, 0.65, 2.95);
      for (const x of [-0.7, 0.7]) round(g, wood, 0.11, 0.13, 1.6, x, 0.8, 3.1, 7);
      const beam = round(g, wood, 0.12, 0.12, 1.9, 0, 1.55, 3.1, 7); beam.rotation.z = Math.PI / 2;
      round(g, standard(0x2c2c2c), 0.08, 0.08, 1, 1, 1.9, -0.6, 7);
      g.position.set(hut.x, heightAt(hut.x, hut.z) - 0.05, hut.z);
      g.rotation.y = Math.atan2(CAMP.x - hut.x, CAMP.z - hut.z);
      this.scene.add(g);
    }
    for (let i = 0; i < 5; i++) {
      const log = round(this.scene, wood, 0.09, 0.09, 1.1, CAMP.x, y + 0.14, CAMP.z, 7);
      log.rotation.set(0, i * 1.26, 1.25, 'YXZ');
    }
    for (let i = 0; i < 9; i++) {
      const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.17), standard(0x66655f));
      stone.position.set(CAMP.x + Math.cos(i * 0.7) * 0.75, y + 0.08, CAMP.z + Math.sin(i * 0.7) * 0.75);
      this.scene.add(stone);
    }
    for (let i = 0; i < 3; i++) {
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.24 - i * 0.05, 0.9 - i * 0.15, 7), new THREE.MeshBasicMaterial({ color: [0xff6a1f, 0xff9a33, 0xffd56b][i], transparent: true, opacity: 0.85 }));
      flame.position.set(CAMP.x + (i - 1) * 0.12, y + 0.55, CAMP.z);
      this.flames.push(flame); this.scene.add(flame);
    }
    this.fire.position.set(CAMP.x, y + 1.3, CAMP.z);
    this.scene.add(this.fire);
    for (const [x, z, turn] of [[-2.6, 126.5, 0.6], [1.6, 129, -0.4]]) {
      const seat = round(this.scene, wood, 0.22, 0.24, 2.1, x, y + 0.22, z); seat.rotation.set(0, turn, Math.PI / 2, 'YXZ');
    }
    box(this.crate, standard(0x6f6240), 1, 0.5, 0.6, 0, 0.25, 0);
    box(this.crate, standard(0x4f452c), 1.04, 0.07, 0.64, 0, 0.36, 0);
    for (let i = -1; i <= 1; i++) box(this.crate, standard(0xa08b58), 0.12, 0.1, 0.36, i * 0.14, 0.56, 0);
    this.crate.position.set(CHARGE_CRATE.x, heightAt(CHARGE_CRATE.x, CHARGE_CRATE.z), CHARGE_CRATE.z);
    this.crate.rotation.y = 0.4;
    this.scene.add(this.crate);
  }

  private sky(): void {
    const random = seeded(9), at: number[] = [];
    for (let i = 0; i < 700; i++) {
      const a = random() * Math.PI * 2, h = 0.12 + random() * 1.3;
      at.push(Math.cos(a) * Math.cos(h) * 300, Math.sin(h) * 300, Math.sin(a) * Math.cos(h) * 300);
    }
    const stars = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3)),
      new THREE.PointsMaterial({ color: 0xcfdcf0, size: 1.3, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.8 }));
    const moon = new THREE.Mesh(new THREE.CircleGeometry(9, 32), new THREE.MeshBasicMaterial({ color: 0xe9eef5, fog: false }));
    moon.position.set(-140, 150, -210); moon.lookAt(0, 0, 0);
    this.stars.add(stars, moon);
    this.scene.add(this.stars);
  }
  private stars = new THREE.Group();

  private engine(parent: THREE.Group): void {
    const iron = standard(0x24272b, { metalness: 0.5, roughness: 0.55 }), red = standard(0x5c2a24);
    const car = new THREE.Group();
    box(car, iron, 10.5, 0.4, 2.4, -5.6, 1.2, 0);
    round(car, iron, 0.95, 0.95, 7, -4.2, 2.35, 0, 18).rotation.z = Math.PI / 2;
    box(car, iron, 2.6, 2.7, 2.7, -9, 2.6, 0); box(car, iron, 3, 0.15, 3, -9, 4, 0);
    round(car, iron, 0.28, 0.2, 0.9, -1.5, 3.65, 0); round(car, iron, 0.33, 0.33, 0.5, -4.2, 3.4, 0);
    for (let i = 0; i < 5; i++) for (const z of [-0.85, 0.85]) round(car, red, 0.6, 0.6, 0.12, -2.4 - i * 1.45, 0.75, z, 18).rotation.x = Math.PI / 2;
    const light = new THREE.Mesh(new THREE.CircleGeometry(0.2, 14), new THREE.MeshBasicMaterial({ color: 0xffedbd }));
    light.position.set(-0.65, 2.5, 0); light.rotation.y = Math.PI / 2;
    car.add(light);
    const tender = new THREE.Group();
    box(tender, iron, 6, 1.9, 2.6, -3, 2.1, 0); box(tender, standard(0x0f0f10), 5.4, 0.4, 2.1, -3, 3.15, 0);
    this.wheels(tender, 6);
    parent.add(car, tender);
  }
  private wheels(car: THREE.Group, length: number): void {
    const iron = standard(0x1d1e20);
    for (const x of [-1.2, -2.4, -length + 1.2, -length + 2.4]) for (const z of [-0.8, 0.8]) round(car, iron, 0.45, 0.45, 0.12, x, 0.6, z, 14).rotation.x = Math.PI / 2;
    box(car, iron, length - 0.3, 0.25, 2.3, -length / 2, 1.05, 0);
  }
  /** Sets each car behind the last; a train's own origin is its front, and it runs towards +x. */
  private couple(train: THREE.Group, lengths: number[]): THREE.Group {
    let x = 0;
    train.children.forEach((car, i) => { car.position.x = x; car.userData.home = x; x -= lengths[i]; });
    return train;
  }
  private passengerTrain(): THREE.Group {
    const train = new THREE.Group(), body = standard(0x3f5143), roof = standard(0x3a3b3c), glow = new THREE.MeshBasicMaterial({ color: 0xffd58a });
    this.engine(train);
    for (let k = 0; k < 4; k++) {
      const car = new THREE.Group();
      box(car, body, 14.5, 2.5, 2.7, -7.4, 2.45, 0); box(car, roof, 14.7, 0.3, 2.4, -7.4, 3.85, 0);
      for (let i = 0; i < 8; i++) box(car, glow, 1, 0.85, 2.76, -1.5 - i * 1.7, 2.85, 0).castShadow = false;
      this.wheels(car, 14.8); train.add(car);
    }
    return this.couple(train, [11.2, 6.6, 15.1, 15.1, 15.1, 15.1]);
  }
  private supplyTrain(): THREE.Group {
    const train = new THREE.Group(), planks = standard(0x4a3b30), sheet = standard(0x4b5145), box1 = standard(0x5e5136);
    this.engine(train);
    for (let k = 0; k < 7; k++) {
      const car = new THREE.Group();
      this.wheels(car, 10.8);
      if (k % 2) for (let i = 0; i < 4; i++) box(car, box1, 1.9, 1.3 + (i % 2) * 0.4, 2, -1.7 - i * 2.4, 1.9, 0);
      else {
        box(car, planks, 10.4, 0.5, 2.5, -5.4, 1.4, 0);
        const cover = round(car, sheet, 1.25, 1.25, 8.4, -5.4, 1.65, 0, 8); cover.rotation.z = Math.PI / 2;
      }
      train.add(car);
    }
    return this.couple(train, [11.2, 6.6, 11.2, 11.2, 11.2, 11.2, 11.2, 11.2, 11.2]);
  }

  private showTrain(train: Train | null, dt: number): void {
    for (const [kind, group] of this.trains) group.visible = train?.kind === kind;
    if (!train) { this.wreckAge = 0; return; }
    const group = this.trains.get(train.kind)!, y = heightAt(0, RAIL_Z) + 0.25;
    group.position.set(train.front, y, RAIL_Z);
    this.wreckAge = train.derailed ? this.wreckAge + dt : 0;
    const t = Math.min(1, this.wreckAge / 1.8), ease = t * t * (3 - 2 * t);
    group.children.forEach((car, i) => {
      const side = i % 2 ? 1 : -1, amount = train.derailed ? ease * Math.max(0, 1 - i * 0.13) : 0;
      car.position.set(car.userData.home, -amount * 0.5, side * amount * 1.6);
      car.rotation.set(side * amount * (i ? 0.75 : 1.05), side * amount * 0.26, 0);
    });
    this.smokeClock -= dt;
    if (this.smokeClock <= 0 && train.speed > 0.5) {
      this.smokeClock = 0.14;
      this.burst(new THREE.Vector3(train.front - 1.5, y + 4.3, RAIL_Z), 3, 0.8, 3.2, 0xaab0b5, 2.6, 1.2, 0.35);
    }
    if (train.derailed && Math.random() < dt * 14 && this.wreckAge < 40)
      this.burst(new THREE.Vector3(train.front - 6 - Math.random() * 30, y + 2, RAIL_Z), 3, 1.2, 3, Math.random() < 0.5 ? 0xff7a2a : 0x3c3c3e, 2.4, 1, 0.6);
  }

  private burst(at: THREE.Vector3, count: number, spread: number, life: number, color: number, size: number, rise: number, opacity: number, gravity = 0): void {
    const position = new Float32Array(count * 3), velocity = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      at.toArray(position, i * 3);
      const a = Math.random() * Math.PI * 2, s = Math.random() * spread;
      velocity.set([Math.cos(a) * s, rise * (0.4 + Math.random()), Math.sin(a) * s], i * 3);
    }
    const points = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(position, 3)),
      new THREE.PointsMaterial({ color, size, map: this.dot, transparent: true, opacity, depthWrite: false }));
    points.frustumCulled = false;
    this.scene.add(points);
    this.bursts.push({ points, velocity, age: 0, life, gravity });
  }

  handle(event: MissionEvent): void {
    if (event.type === 'explosion') {
      const at = new THREE.Vector3(CHARGE_SPOT.x, RAIL_TOP + 0.6, CHARGE_SPOT.z);
      this.burst(at, 160, 20, 1.6, 0xffa040, 0.9, 17, 1, 16);
      this.burst(at, 70, 7, 2.2, 0xff6a20, 4.5, 7, 0.75);
      this.burst(at, 80, 6, 8, 0x3b3a3a, 7, 4, 0.55);
      this.flash.position.copy(at).setY(4); this.flash.intensity = 5200;
      this.shake = 1;
    } else if (event.type === 'shot') {
      const y = (p: Point) => heightAt(p.x, p.z) + 1.35;
      const from = new THREE.Vector3(event.from.x, y(event.from), event.from.z), to = new THREE.Vector3(event.to.x, y(event.to) - 0.1, event.to.z);
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([from, to]), new THREE.LineBasicMaterial({ color: 0xffe0a0, transparent: true, opacity: 0.7 }));
      this.scene.add(line); this.tracers.push({ line, age: 0 });
      this.burst(from.clone().lerp(to, Math.min(0.3, 1 / Math.max(1, from.distanceTo(to)))), 8, 1.2, 0.25, 0xffc060, 0.35, 0.8, 1);
      if (this.flash.intensity < 60) { this.flash.position.copy(from); this.flash.intensity = 50; }
      if (event.hostile) for (const [, g] of this.guards) if (g.figure.group.position.distanceTo(from) < 2) g.firing = 0.5;
      if (!event.hostile) this.shake = Math.max(this.shake, 0.16);
    } else if (event.type === 'stone') {
      this.burst(new THREE.Vector3(event.to.x, heightAt(event.to.x, event.to.z) + 0.2, event.to.z), 10, 1.6, 0.8, 0x9a8c70, 0.3, 2, 0.8, 8);
    }
  }

  private showGuard(guard: Guard, dt: number, floating: number): { at: THREE.Vector3; lit: boolean } {
    let shown = this.guards.get(guard.id);
    if (!shown) {
      const cone = new THREE.ConeGeometry(3.4, 11, 20, 1, true).translate(0, -5.5, 0);
      // Bright at the torch, nothing at the far end.
      const along = cone.attributes.position, fade = new Float32Array(along.count * 3);
      for (let i = 0; i < along.count; i++) fade.fill(1 + along.getY(i) / 11, i * 3, i * 3 + 3);
      cone.setAttribute('color', new THREE.BufferAttribute(fade, 3)).rotateX(-Math.PI / 2 + 0.09);
      const beam = new THREE.Mesh(cone,
        new THREE.MeshBasicMaterial({ color: 0xffe2a8, vertexColors: true, fog: false, transparent: true, opacity: 0.055, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
      beam.position.set(0.2, 1.2, 0.35);
      shown = { figure: new Figure(GUARD_DRESS), beam, firing: 0 };
      shown.figure.group.add(beam);
      this.scene.add(shown.figure.group);
      this.guards.set(guard.id, shown);
    }
    shown.firing = Math.max(0, shown.firing - floating);
    shown.figure.pose(dt, guard.moving, guard.mode === 'stunned', guard.mode === 'alert', guard.mode === 'down');
    shown.figure.place(guard, guard.yaw);
    const lit = guard.mode !== 'down' && guard.mode !== 'stunned';
    shown.beam.visible = lit;
    return { at: shown.figure.group.position, lit };
  }

  /** The camera behind the shoulder, and the point it looks at, `reach` metres off. */
  aimPoint(reach: number): THREE.Vector3 {
    return this.camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(reach).add(this.camera.position);
  }

  draw(state: MissionState, dt: number, view: { yaw: number; pitch: number; aim: boolean; moving: boolean }): void {
    this.time += dt;
    const p = state.player;
    this.player.pose(dt, p.moving, p.crouch, view.aim || p.cooldown > 0.7, false);
    // Off the aim, the body turns the way it walks rather than with the camera.
    this.player.place(p, p.yaw);
    for (const c of state.companions) {
      const figure = this.friends[c.id];
      figure.pose(dt, c.moving, c.crouch, false, c.downFor !== null);
      figure.place(c, c.yaw);
      // Never a face full of somebody's hat.
      figure.group.visible = Math.hypot(c.x - this.eye.x, c.z - this.eye.z) > 1.1;
    }
    const ids = new Set(state.guards.map(g => g.id));
    for (const [id, shown] of this.guards) if (!ids.has(id)) { shown.figure.group.removeFromParent(); this.guards.delete(id); }
    const lamps = state.guards.map(g => ({ g, ...this.showGuard(g, dt, dt) })).filter(l => l.lit)
      .sort((a, b) => Math.hypot(a.g.x - p.x, a.g.z - p.z) - Math.hypot(b.g.x - p.x, b.g.z - p.z));
    this.torches.forEach((torch, i) => {
      const l = lamps[i];
      torch.intensity = l ? 60 : 0;
      if (!l) return;
      torch.position.copy(l.at).add(new THREE.Vector3(Math.sin(l.g.yaw) * 0.6, 1.3, Math.cos(l.g.yaw) * 0.6));
      torch.target.position.copy(l.at).add(new THREE.Vector3(Math.sin(l.g.yaw) * 11, 0.1, Math.cos(l.g.yaw) * 11));
    });

    this.crate.children.slice(2).forEach(stick => { stick.visible = state.charge === 'crate'; });
    this.charge.visible = state.charge === 'laid';
    this.wire.visible = state.charge === 'laid';
    this.showTrain(state.train, dt);

    this.flames.forEach((f, i) => { f.scale.set(1 + Math.sin(this.time * 9 + i) * 0.12, 1 + Math.sin(this.time * 13 + i * 2) * 0.22, 1); });
    this.fire.intensity = 15 + Math.sin(this.time * 11) * 2 + Math.sin(this.time * 23);
    this.flash.intensity *= Math.exp(-(this.flash.intensity > 60 ? 4.5 : 22) * dt);
    this.bursts = this.bursts.filter(b => {
      b.age += dt;
      const at = b.points.geometry.attributes.position as THREE.BufferAttribute, drag = Math.exp(-1.1 * dt);
      for (let i = 0; i < at.count; i++) {
        b.velocity[i * 3 + 1] -= b.gravity * dt;
        at.setXYZ(i, at.getX(i) + b.velocity[i * 3] * dt, Math.max(0.1, at.getY(i) + b.velocity[i * 3 + 1] * dt), at.getZ(i) + b.velocity[i * 3 + 2] * dt);
        for (let k = 0; k < 3; k++) b.velocity[i * 3 + k] *= drag;
      }
      at.needsUpdate = true;
      const material = b.points.material as THREE.PointsMaterial;
      material.userData.full ??= material.opacity;
      material.opacity = material.userData.full * Math.max(0, 1 - b.age / b.life);
      if (b.age < b.life) return true;
      b.points.removeFromParent(); b.points.geometry.dispose(); material.dispose();
      return false;
    });
    this.tracers = this.tracers.filter(t => {
      t.age += dt;
      (t.line.material as THREE.LineBasicMaterial).opacity = 0.7 * (1 - t.age / 0.12);
      if (t.age < 0.12) return true;
      t.line.removeFromParent(); t.line.geometry.dispose(); (t.line.material as THREE.Material).dispose();
      return false;
    });

    // The camera: over the right shoulder, closer when aiming or when a trunk is in the way.
    const fx = Math.sin(view.yaw), fz = Math.cos(view.yaw), side = view.aim ? 0.5 : 0.62;
    const head = heightAt(p.x, p.z) + (p.crouch ? 1.2 : 1.68);
    const wish = view.aim ? 1.5 : 3.4;
    let room = wish;
    for (let d = 0.9; d <= wish; d += 0.5) {
      const behind = { x: p.x - fx * d - fz * side, z: p.z - fz * d + fx * side };
      if (!clearLine(p, behind)) { room = Math.max(0.8, d - 0.5); break; }
    }
    this.pull += (room - this.pull) * (1 - Math.exp(-(room < this.pull ? 20 : 6) * dt));
    const level = Math.cos(view.pitch), back = this.pull * level;
    const x = p.x - fx * back - fz * side, z = p.z - fz * back + fx * side;
    const y = Math.max(heightAt(x, z) + 0.35, head + 0.12 - Math.sin(view.pitch) * this.pull);
    this.eye.set(x, y, z);
    const jolt = this.shake * this.shake;
    this.shake = Math.max(0, this.shake - dt * 1.1);
    this.camera.position.copy(this.eye).add(new THREE.Vector3((Math.random() - 0.5) * jolt * 0.5, (Math.random() - 0.5) * jolt * 0.5, 0));
    this.camera.lookAt(this.camera.position.x + fx * level, this.camera.position.y + Math.sin(view.pitch), this.camera.position.z + fz * level);
    const fov = view.aim ? 42 : 62;
    if (Math.abs(this.camera.fov - fov) > 0.05) { this.camera.fov += (fov - this.camera.fov) * (1 - Math.exp(-12 * dt)); this.camera.updateProjectionMatrix(); }
    this.stars.position.copy(this.camera.position);
    this.moon.position.set(p.x - 36, 58, p.z - 40);
    this.moon.target.position.set(p.x, 0, p.z);
    this.renderer.render(this.scene, this.camera);
  }
}
