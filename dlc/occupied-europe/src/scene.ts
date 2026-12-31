/**
 * Draws the mission with CityZen itself: its terrain, woods, railway, sky and post-processing,
 * its explore characters, trains and models. Reads the mission's state; never changes it.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { CELL_METRES, loadSiteRegion, setSiteRegionLoader, type CityState } from '@cityzen/shared';
import { SceneManager } from '../../../client/src/scene/SceneManager.js';
import { setupLighting } from '../../../client/src/scene/LightingSetup.js';
import { sunDirectionAt } from '../../../client/src/scene/DayCycle.js';
import { createTerrain } from '../../../client/src/world/Terrain.js';
import { CityRenderer } from '../../../client/src/world/CityRenderer.js';
import { RegionView } from '../../../client/src/world/RegionView.js';
import { groundAt, setGround } from '../../../client/src/world/ground.js';
import { createContactShadow } from '../../../client/src/world/CarManager.js';
import { createClass47Car, loadClass47 } from '../../../client/src/world/Class47Train.js';
import { FLORA, loadFlora } from '../../../client/src/world/Flora.js';
import { PersonAvatar, preloadExplorer } from '../../../client/src/world/explore/PersonAvatar.js';
import type { PlayerLook } from '../../../client/src/world/explore/PlayerWallet.js';
import {
  BUSHES, CAMP, CHARGE_CRATE, CHARGE_SPOT, FIRING_SPOT, GUARD_HUT, HUTS, LAMP, RAIL_Z, SITE, TILE,
  cellX, cellZ, clearLine, type Point,
} from './map.js';
import type { Guard, MissionEvent, MissionState, Train } from './mission.js';

/** World units per metre. */
const U = 1 / CELL_METRES;
/** A train car's length over couplings, in metres: CityZen's own spacing. */
const CAR = 0.72 * CELL_METRES;
const NIGHT_HOUR = 22;
const FIRE = 0.5;
const base = import.meta.env.BASE_URL;

const plain = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: 0.95 });

/** Fetches the mission's terrain. The town can't be laid out before it is here. */
export async function loadGround(): Promise<void> {
  setSiteRegionLoader(async id => {
    const response = await fetch(`${base}terrain/${id}.bin`);
    if (!response.ok) throw new Error(`Could not load terrain for ${id} (${response.status})`);
    return new Uint8Array(await response.arrayBuffer());
  });
  await loadSiteRegion(SITE);
}

/** Torchlight in the air: thins out with distance and towards the cone's outline, so it has no hard edge. */
const BEAM = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  vertexShader: `attribute vec3 color; varying float glow; varying vec3 facing; varying vec3 toEye;
    void main() { glow = color.r; vec4 at = modelViewMatrix * vec4(position, 1.0); facing = normalMatrix * normal; toEye = -at.xyz; gl_Position = projectionMatrix * at; }`,
  fragmentShader: `varying float glow; varying vec3 facing; varying vec3 toEye;
    void main() { float rim = abs(dot(normalize(facing), normalize(toEye))); gl_FragColor = vec4(1.0, 0.86, 0.6, 0.16 * glow * glow * rim * rim); }`,
});

/** One of the game's explore characters, playing a part in the mission. */
class Actor {
  readonly group = new THREE.Group();
  readonly avatar: PersonAvatar;
  private last: THREE.Vector2 | null = null;
  private crouch = 0;
  private aim = 0;
  private fall = 0;
  yaw = 0;

  constructor(look: PlayerLook) {
    this.avatar = new PersonAvatar(() => {});
    this.avatar.setLook(look);
    const shadow = createContactShadow();
    shadow.scale.set(0.16, 1, 0.24);
    this.group.add(this.avatar.group, shadow);
  }

  pose(dt: number, at: THREE.Vector3, yaw: number, state: { crouch: boolean; aim: boolean; down: boolean }, sight?: THREE.Vector3): void {
    const here = new THREE.Vector2(at.x, at.z), moved = this.last ? Math.min(0.2, here.distanceTo(this.last)) : 0;
    this.last = here;
    const ease = 1 - Math.exp(-11 * dt);
    let turn = (yaw - this.yaw) % (Math.PI * 2);
    if (turn > Math.PI) turn -= Math.PI * 2; else if (turn < -Math.PI) turn += Math.PI * 2;
    this.yaw += turn * ease;
    this.crouch += (Number(state.crouch) - this.crouch) * ease;
    this.aim += (Number(state.aim) - this.aim) * ease;
    this.group.position.copy(at);
    // The game's characters face +x.
    this.group.rotation.y = this.yaw - Math.PI / 2;
    if (state.down) {
      this.fall = Math.min(1, this.fall + dt / 2.2);
      this.avatar.carActionPose('death', this.fall);
      return;
    }
    if (this.fall) { this.fall = 0; this.avatar.carActionPose(null); }
    this.avatar.update(dt, moved, null, 1, 0, this.crouch, this.aim);
    if (sight) this.avatar.aimGun(sight, this.aim);
  }
  dispose(): void { this.avatar.dispose(); this.group.removeFromParent(); }
}

interface Burst { points: THREE.Points; velocity: Float32Array; age: number; life: number; gravity: number; opacity: number }

export class MissionScene {
  private readonly manager: SceneManager;
  private readonly lighting: ReturnType<typeof setupLighting>;
  private readonly terrain: ReturnType<typeof createTerrain>;
  private readonly city: CityRenderer;
  private readonly region: RegionView;
  private readonly loader: GLTFLoader;
  private readonly draco = new DRACOLoader().setDecoderPath(`${base}draco/`);
  private player!: Actor;
  private friends!: { mira: Actor; dovid: Actor };
  private guards = new Map<number, { actor: Actor; beam: THREE.Mesh }>();
  private torches: THREE.SpotLight[] = [];
  private fire = new THREE.PointLight(0xffa255, FIRE, 30 * U, 1.3);
  private flames: THREE.Mesh[] = [];
  private flash = new THREE.PointLight(0xffb066, 0, 170 * U, 1.3);
  private sticks = new THREE.Group();
  private charge = new THREE.Group();
  private wire!: THREE.Line;
  private trains = new Map<string, THREE.Group>();
  private grass: THREE.InstancedMesh[] = [];
  private grassAt = new THREE.Vector2(1e9, 0);
  private bursts: Burst[] = [];
  private tracers: { line: THREE.Line; age: number }[] = [];
  private smokeClock = 0;
  private wreckAge = 0;
  private shake = 0;
  private time = 0;
  private pull = 3.2;
  private heading = Math.PI;
  private stood: Point | null = null;
  private dot: THREE.Texture;

  constructor(canvas: HTMLCanvasElement, private town: CityState, private asset: (file: string) => string) {
    this.manager = new SceneManager(canvas);
    const scene = this.scene;
    this.lighting = setupLighting(scene, this.manager.renderer);
    this.terrain = createTerrain(scene);
    this.city = new CityRenderer(scene);
    this.city.onTerrainGraded = (graded, deck) => this.terrain.applyCityTerrain(graded, deck);
    this.terrain.onHeightFieldChange(field => { this.city.setGround(field); setGround(this.city.getDeckGround()); });
    this.region = new RegionView(scene);
    this.region.setHomeTown(this.city);
    this.region.setHomeGrid(() => town.grid);
    this.region.setOverview(false);
    this.loader = new GLTFLoader().setDRACOLoader(this.draco);
    const dots = document.createElement('canvas');
    dots.width = dots.height = 64;
    const g = dots.getContext('2d')!, fade = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    fade.addColorStop(0, '#fff'); fade.addColorStop(1, 'transparent');
    g.fillStyle = fade; g.fillRect(0, 0, 64, 64);
    this.dot = new THREE.CanvasTexture(dots);
  }

  private get scene(): THREE.Scene { return this.manager.scene; }
  get camera(): THREE.PerspectiveCamera { return this.manager.camera as THREE.PerspectiveCamera; }

  /** World position of a point of the mission, `up` metres above CityZen's ground. */
  at(p: Point, up = 0): THREE.Vector3 {
    const x = cellX(p.x), z = cellZ(p.z);
    return new THREE.Vector3(x, groundAt(x, z) + up * U, z);
  }

  async load(): Promise<void> {
    this.terrain.setSite(SITE, this.town.grid, TILE);
    this.terrain.setBorderVisible(false);
    this.region.setActive(this.town, null, () => null);
    this.city.syncState(this.town);
    this.city.update(0.016, true);
    setGround(this.city.getDeckGround());
    this.region.setHomeTerrainEdits(this.town.terrainEdits, this.city.getGradedGround() ?? this.terrain.getHeightField());
    this.lighting.setNight(true);
    this.manager.setDayNight(true);
    this.lighting.setSky(sunDirectionAt(NIGHT_HOUR), 1, 0);
    this.manager.setCloseUp(true);
    this.manager.setWeatherFog(0.35);

    await Promise.all([preloadExplorer(), loadClass47(), this.region.whenTreesReady(), this.props(), this.plantGrass()]);
    const rifle = this.asset('models/bolt-rifle.glb');
    const person = (jacket: number, shirt: number, trousers: number, extra: Partial<PlayerLook> = {}): PlayerLook => ({
      outfit: { jacket, shirt, trousers }, hair: {}, tattoos: [], clean: 0.5, gun: 'rifle', gunModel: rifle, ...extra,
    });
    this.guardLook = person(0x6b6c58, 0x6b6c58, 0x55564a, { accessories: ['ww2-helmet', 'field-pack'], accessoryColor: 0x4c4e42, clean: 1 });
    this.player = new Actor(person(0x5c4a36, 0x8a7f6a, 0x3a3630, { modelUrl: 'models/explorer/explorer-man.glb', accessories: ['field-pack'], accessoryColor: 0x4d4a33 }));
    this.friends = {
      mira: new Actor(person(0x3f4c58, 0x94604f, 0x35322f)),
      dovid: new Actor(person(0x4b4a36, 0x6b6552, 0x2f2d2a, { modelUrl: 'models/explorer/explorer-man.glb', accessories: ['garrison-cap'], accessoryColor: 0x33342c })),
    };
    this.scene.add(this.player.group, this.friends.mira.group, this.friends.dovid.group);
    for (let i = 0; i < 3; i++) {
      const torch = new THREE.SpotLight(0xffe2ad, 0, 32 * U, 0.42, 0.6, 1.1);
      this.torches.push(torch); this.scene.add(torch, torch.target);
    }
    // A bright moon: people and ground have to be readable without a torch.
    this.scene.add(this.flash, new THREE.HemisphereLight(0xa9c0ee, 0x4a5348, 1.5));
    this.buildCharge(); this.buildTrains();
  }
  private guardLook!: PlayerLook;

  /** A model standing on the ground, `size` metres along its longest side. */
  private async model(url: string, p: Point, size: number, yaw = 0, without: string[] = []): Promise<THREE.Group> {
    const { scene } = await this.loader.loadAsync(url);
    for (const name of without) scene.getObjectByName(name)?.removeFromParent();
    const box = new THREE.Box3().setFromObject(scene), span = box.getSize(new THREE.Vector3()), middle = box.getCenter(new THREE.Vector3());
    scene.position.set(-middle.x, -box.min.y, -middle.z);
    const group = new THREE.Group();
    group.add(scene);
    group.scale.setScalar(size * U / Math.max(span.x, span.y, span.z));
    group.position.copy(this.at(p)); group.rotation.y = yaw;
    group.traverse(o => { o.castShadow = o.receiveShadow = true; });
    this.scene.add(group);
    return group;
  }

  private async props(): Promise<void> {
    const cabin = this.asset('models/homestead-cabin.glb');
    await Promise.all([
      ...HUTS.map(hut => // The Wild West cabin, without its dirt yard and cactus.
        this.model(cabin, hut, 8.4, Math.atan2(CAMP.x - hut.x, CAMP.z - hut.z), ['cabin-ground', 'cabin-leaf'])),
      this.model(this.asset('models/ww2-munitions-shed.glb'), GUARD_HUT, 7, Math.PI),
      this.model(`${base}models/streetlight/streetlight.glb`, LAMP, 5.5),
      this.model(`${base}models/nvidia/storage-crate.glb`, CHARGE_CRATE, 1.1, 0.4),
      this.model(`${base}models/nvidia/storage-crate.glb`, { x: CHARGE_CRATE.x + 1.5, z: CHARGE_CRATE.z + 0.8 }, 1, 1.2),
      this.model(`${base}models/nvidia/wood-pallet.glb`, { x: -5, z: 121 }, 1.2, 0.3),
      this.model(`${base}models/nvidia/storage-crate.glb`, { x: GUARD_HUT.x - 5, z: GUARD_HUT.z - 1 }, 1.1, 0.2),
    ]);
    const lamp = new THREE.PointLight(0xffc877, 0.45, 28 * U, 1.4);
    lamp.position.copy(this.at(LAMP, 5));
    this.scene.add(lamp);
    const bark = plain(0x55402d), stone = plain(0x66655f), fire = this.at(CAMP);
    const log = (p: Point, up: number, length: number, r: number, turn: THREE.Euler) => {
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r * U * 0.85, r * U, length * U, 9), bark);
      mesh.position.copy(this.at(p, up)); mesh.rotation.copy(turn);
      mesh.castShadow = mesh.receiveShadow = true; this.scene.add(mesh);
    };
    for (let i = 0; i < 5; i++) log(CAMP, 0.16, 1.1, 0.09, new THREE.Euler(0, i * 1.26, 1.25, 'YXZ'));
    log({ x: -2.8, z: 126.8 }, 0.24, 2.2, 0.25, new THREE.Euler(0, 0.6, Math.PI / 2, 'YXZ'));
    log({ x: 1.8, z: 129.2 }, 0.24, 2.2, 0.25, new THREE.Euler(0, -0.4, Math.PI / 2, 'YXZ'));
    log({ x: FIRING_SPOT.x, z: FIRING_SPOT.z - 1.8 }, 0.32, 7, 0.4, new THREE.Euler(0, 0.25, Math.PI / 2, 'YXZ'));
    for (let i = 0; i < 9; i++) {
      const mesh = new THREE.Mesh(new THREE.DodecahedronGeometry(0.17 * U), stone);
      mesh.position.copy(this.at({ x: CAMP.x + Math.cos(i * 0.7) * 0.75, z: CAMP.z + Math.sin(i * 0.7) * 0.75 }, 0.08));
      this.scene.add(mesh);
    }
    for (let i = 0; i < 3; i++) {
      const flame = new THREE.Mesh(new THREE.ConeGeometry((0.24 - i * 0.05) * U, (0.95 - i * 0.15) * U, 7),
        new THREE.MeshBasicMaterial({ color: [0xff6a1f, 0xff9a33, 0xffd56b][i], transparent: true, opacity: 0.85, depthWrite: false }));
      flame.position.copy(this.at({ x: CAMP.x + (i - 1) * 0.12, z: CAMP.z }, 0.55));
      this.flames.push(flame); this.scene.add(flame);
    }
    this.fire.position.copy(fire).y += 1.4 * U;
    this.scene.add(this.fire);
  }

  /** The explosives on the crate, then under the rail with the wire run back. */
  private buildCharge(): void {
    const bundle = (into: THREE.Group) => {
      const paper = plain(0xa08b58);
      for (let i = -1; i <= 1; i++) {
        const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.05 * U, 0.05 * U, 0.4 * U, 8).rotateX(Math.PI / 2), paper);
        stick.position.x = i * 0.11 * U; into.add(stick);
      }
    };
    bundle(this.sticks); this.sticks.position.copy(this.at(CHARGE_CRATE, 0.5));
    bundle(this.charge); this.charge.position.copy(this.at(CHARGE_SPOT, 0.35));
    const run = Array.from({ length: 31 }, (_, i) => {
      const t = i / 30;
      return this.at({ x: CHARGE_SPOT.x + (FIRING_SPOT.x - CHARGE_SPOT.x) * t + Math.sin(t * 9) * 0.5, z: CHARGE_SPOT.z + (FIRING_SPOT.z - CHARGE_SPOT.z) * t }, 0.1);
    });
    this.wire = new THREE.Line(new THREE.BufferGeometry().setFromPoints(run), new THREE.LineBasicMaterial({ color: 0x9a8f78 }));
    this.scene.add(this.sticks, this.charge, this.wire);
  }

  /** CityZen's own locomotive and coaches; the supply train pulls loaded flat wagons behind the same engine. */
  private buildTrains(): void {
    const add = (train: THREE.Group, car: THREE.Object3D, i: number) => {
      const place = new THREE.Group();
      place.add(car); place.position.x = -(i + 0.5) * CAR * U; place.userData.home = place.position.x;
      train.add(place);
    };
    const passenger = new THREE.Group(), supply = new THREE.Group();
    // Dulls the bright peacetime livery. Glass and lamps glow, so they keep their own look.
    const soot = (car: THREE.Object3D, color: number) => car.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      const dull = (m: THREE.Material) => {
        if (!(m instanceof THREE.MeshStandardMaterial) || m.emissiveIntensity > 1 && m.emissive.getHex()) return m;
        const copy = m.clone(); copy.color.multiply(new THREE.Color(color)); return copy;
      };
      o.material = Array.isArray(o.material) ? o.material.map(dull) : dull(o.material);
    });
    for (let i = 0; i < 9; i++) {
      const car = createClass47Car(i, 99, true)!;
      for (const glass of car.windowMats) glass.emissiveIntensity = 1.6;
      soot(car.mesh, i ? 0x8a7d66 : 0x4a4640);
      add(passenger, car.mesh, i);
    }
    const engine = createClass47Car(0, 99, true)!.mesh;
    soot(engine, 0x4a4640);
    add(supply, engine, 0);
    const deck = plain(0x3b322a), iron = plain(0x1f2022), sheet = plain(0x474d3f), chest = plain(0x5a4d35);
    const part = (into: THREE.Group, material: THREE.Material, geometry: THREE.BufferGeometry, x: number, y: number, z = 0) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x * U, y * U, z * U); mesh.receiveShadow = true; into.add(mesh); return mesh;
    };
    for (let i = 1; i < 11; i++) {
      const wagon = new THREE.Group();
      part(wagon, deck, new THREE.BoxGeometry(7.9 * U, 0.3 * U, 2.3 * U), 0, 1.25);
      for (const x of [-2.6, 2.6]) for (const z of [-0.75, 0.75]) part(wagon, iron, new THREE.CylinderGeometry(0.42 * U, 0.42 * U, 0.14 * U, 14).rotateX(Math.PI / 2), x, 0.95, z);
      if (i % 2) part(wagon, sheet, new THREE.CylinderGeometry(1.1 * U, 1.1 * U, 6.6 * U, 8, 1, false, 0, Math.PI).rotateZ(Math.PI / 2), 0, 1.4);
      else for (let k = 0; k < 3; k++) part(wagon, chest, new THREE.BoxGeometry(1.9 * U, (1.1 + (k % 2) * 0.4) * U, 1.9 * U), -2.4 + k * 2.4, 2 + (k % 2) * 0.2);
      add(supply, wagon, i);
    }
    this.trains.set('passenger', passenger); this.trains.set('supply', supply);
    for (const train of this.trains.values()) { train.visible = false; this.scene.add(train); }
  }

  /** The game's silver grass, tall enough to hide in, grown around the camera as it goes. */
  private async plantGrass(): Promise<void> {
    const plant = FLORA.find(p => p.id === 'chinese-silver-grass')!;
    const { parts } = await loadFlora(plant);
    for (const part of parts) {
      const mesh = new THREE.InstancedMesh(part.geometry, part.material, 420);
      mesh.count = 0; mesh.frustumCulled = false; mesh.receiveShadow = true;
      this.grass.push(mesh); this.scene.add(mesh);
    }
  }
  private growGrass(p: Point): void {
    if (Math.hypot(p.x - this.grassAt.x, p.z - this.grassAt.y) < 6) return;
    this.grassAt.set(p.x, p.z);
    const near = BUSHES.map((b, i) => ({ b, i, d: Math.hypot(b.x - p.x, b.z - p.z) })).filter(o => o.d < 75).sort((a, b) => a.d - b.d);
    const place = new THREE.Object3D();
    let n = 0;
    for (const { b, i } of near) for (let k = 0; k < 4 && n < 420; k++, n++) {
      const a = k * 1.7 + i, off = k ? b.r * 0.62 : 0;
      place.position.copy(this.at({ x: b.x + Math.cos(a) * off, z: b.z + Math.sin(a) * off }));
      place.rotation.y = a; place.scale.setScalar(U * (0.72 + ((i + k) % 4) * 0.08)); place.updateMatrix();
      for (const mesh of this.grass) mesh.setMatrixAt(n, place.matrix);
    }
    for (const mesh of this.grass) { mesh.count = n; mesh.instanceMatrix.needsUpdate = true; }
  }

  private burst(at: THREE.Vector3, count: number, spread: number, life: number, color: number, size: number, rise: number, opacity: number, gravity = 0): void {
    const position = new Float32Array(count * 3), velocity = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      at.toArray(position, i * 3);
      const a = Math.random() * Math.PI * 2, s = Math.random() * spread * U;
      velocity.set([Math.cos(a) * s, rise * U * (0.4 + Math.random()), Math.sin(a) * s], i * 3);
    }
    const points = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(position, 3)),
      new THREE.PointsMaterial({ color, size: size * U, map: this.dot, transparent: true, opacity, depthWrite: false }));
    points.frustumCulled = false;
    this.scene.add(points);
    this.bursts.push({ points, velocity, age: 0, life, gravity: gravity * U, opacity });
  }

  handle(event: MissionEvent): void {
    if (event.type === 'explosion') {
      const at = this.at(CHARGE_SPOT, 1);
      this.burst(at, 160, 20, 1.6, 0xffa040, 0.9, 17, 1, 16);
      this.burst(at, 70, 7, 2.2, 0xff6a20, 4.5, 7, 0.75);
      this.burst(at, 80, 6, 8, 0x3b3a3a, 7, 4, 0.55);
      this.flash.position.copy(at).y += 3 * U; this.flash.intensity = 40;
      this.shake = 1;
    } else if (event.type === 'shot') {
      const from = this.at(event.from, 1.4), to = this.at(event.to, 1.25);
      if (!event.hostile && !this.player.avatar.muzzle(from)) this.at(event.from, 1.4);
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([from, to]), new THREE.LineBasicMaterial({ color: 0xffe0a0, transparent: true, opacity: 0.7 }));
      this.scene.add(line); this.tracers.push({ line, age: 0 });
      this.burst(from, 8, 1.2, 0.25, 0xffc060, 0.35, 0.8, 1);
      if (this.flash.intensity < 0.5) { this.flash.position.copy(from); this.flash.intensity = 0.4; }
      if (!event.hostile) { this.shake = Math.max(this.shake, 0.16); this.player.avatar.triggerRecoil(); }
    } else if (event.type === 'stone') {
      this.burst(this.at(event.to, 0.2), 10, 1.6, 0.8, 0x9a8c70, 0.3, 2, 0.8, 8);
    } else if (event.type === 'hurt') this.player.avatar.gesture('hit');
  }

  /** A point `reach` metres along the camera's view, in the mission's metres. */
  aimPoint(reach: number): Point {
    const to = this.camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(reach * U).add(this.camera.position);
    const zero = { x: cellX(0), z: cellZ(0) };
    return { x: (to.x - zero.x) / U, z: (to.z - zero.z) / U };
  }

  private showGuard(guard: Guard, state: MissionState, dt: number): boolean {
    let shown = this.guards.get(guard.id);
    if (!shown) {
      const cone = new THREE.ConeGeometry(3.4 * U, 11 * U, 20, 1, true).translate(0, -5.5 * U, 0);
      // Bright at the torch, nothing at the far end.
      const along = cone.attributes.position, fade = new Float32Array(along.count * 3);
      for (let i = 0; i < along.count; i++) fade.fill(1 + along.getY(i) / (11 * U), i * 3, i * 3 + 3);
      cone.setAttribute('color', new THREE.BufferAttribute(fade, 3)).rotateZ(Math.PI / 2 - 0.09);
      const beam = new THREE.Mesh(cone, BEAM);
      beam.position.set(0.3 * U, 1.25 * U, 0.15 * U);
      shown = { actor: new Actor(this.guardLook), beam };
      shown.actor.yaw = guard.yaw;
      shown.actor.group.add(beam);
      this.scene.add(shown.actor.group);
      this.guards.set(guard.id, shown);
    }
    const alert = guard.mode === 'alert', goal = guard.goal ?? state.player;
    const sight = alert ? this.at(goal, 1.2).sub(this.at(guard, 1.45)).normalize() : undefined;
    shown.actor.pose(dt, this.at(guard), guard.yaw, { crouch: guard.mode === 'stunned', aim: alert, down: guard.mode === 'down' }, sight);
    return shown.beam.visible = guard.mode !== 'down' && guard.mode !== 'stunned';
  }

  private showTrain(train: Train | null, dt: number): void {
    for (const [kind, group] of this.trains) group.visible = train?.kind === kind;
    if (!train) { this.wreckAge = 0; return; }
    const group = this.trains.get(train.kind)!, rail = this.at({ x: 0, z: RAIL_Z });
    group.position.set(cellX(train.front), rail.y, rail.z);
    this.wreckAge = train.derailed ? this.wreckAge + dt : 0;
    const t = Math.min(1, this.wreckAge / 1.8), ease = t * t * (3 - 2 * t);
    group.children.forEach((car, i) => {
      const side = i % 2 ? 1 : -1, amount = train.derailed ? ease * Math.max(0, 1 - i * 0.12) : 0;
      // Each car rides the ground beneath it.
      const x = group.position.x + car.userData.home;
      car.position.set(car.userData.home, groundAt(x, rail.z) - rail.y + amount * 0.25 * U, side * amount * 1.7 * U);
      car.rotation.set(side * amount * (i ? 0.7 : 0.95), side * amount * 0.26, 0);
    });
    this.smokeClock -= dt;
    if (this.smokeClock <= 0 && train.speed > 0.5) {
      this.smokeClock = 0.14;
      this.burst(new THREE.Vector3(cellX(train.front - 3), rail.y + 4 * U, rail.z), 3, 0.8, 2.6, 0x8d9296, 2, 1.2, 0.25);
    }
    if (train.derailed && Math.random() < dt * 14 && this.wreckAge < 40)
      this.burst(new THREE.Vector3(cellX(train.front - 4 - Math.random() * 30), rail.y + 2 * U, rail.z), 3, 1.2, 3, Math.random() < 0.5 ? 0xff7a2a : 0x3c3c3e, 2.4, 1, 0.6);
  }

  private effects(dt: number): void {
    this.flames.forEach((f, i) => f.scale.set(1 + Math.sin(this.time * 9 + i) * 0.12, 1 + Math.sin(this.time * 13 + i * 2) * 0.22, 1));
    this.fire.intensity = FIRE * (1 + Math.sin(this.time * 11) * 0.12 + Math.sin(this.time * 23) * 0.07);
    this.flash.intensity *= Math.exp(-(this.flash.intensity > 0.5 ? 4.5 : 22) * dt);
    this.bursts = this.bursts.filter(b => {
      b.age += dt;
      const at = b.points.geometry.attributes.position as THREE.BufferAttribute, drag = Math.exp(-1.1 * dt);
      for (let i = 0; i < at.count; i++) {
        b.velocity[i * 3 + 1] -= b.gravity * dt;
        at.setXYZ(i, at.getX(i) + b.velocity[i * 3] * dt, at.getY(i) + b.velocity[i * 3 + 1] * dt, at.getZ(i) + b.velocity[i * 3 + 2] * dt);
        for (let k = 0; k < 3; k++) b.velocity[i * 3 + k] *= drag;
      }
      at.needsUpdate = true;
      (b.points.material as THREE.PointsMaterial).opacity = b.opacity * Math.max(0, 1 - b.age / b.life);
      if (b.age < b.life) return true;
      b.points.removeFromParent(); b.points.geometry.dispose(); (b.points.material as THREE.Material).dispose();
      return false;
    });
    this.tracers = this.tracers.filter(t => {
      t.age += dt;
      (t.line.material as THREE.LineBasicMaterial).opacity = 0.7 * (1 - t.age / 0.12);
      if (t.age < 0.12) return true;
      t.line.removeFromParent(); t.line.geometry.dispose(); (t.line.material as THREE.Material).dispose();
      return false;
    });
  }

  draw(state: MissionState, dt: number, view: { yaw: number; pitch: number; aim: boolean; moving: boolean }): void {
    this.time += dt;
    const p = state.player, focus = { x: cellX(p.x), z: cellZ(p.z) };
    const raised = view.aim || p.cooldown > 0.7;
    // With the gun down, the body turns the way it walks rather than with the camera.
    if (raised) this.heading = p.yaw; else if (this.stood && Math.hypot(p.x - this.stood.x, p.z - this.stood.z) > 0.004) this.heading = Math.atan2(p.x - this.stood.x, p.z - this.stood.z);
    this.stood = { x: p.x, z: p.z };
    const look = new THREE.Vector3(Math.sin(p.yaw) * Math.cos(view.pitch), Math.sin(view.pitch), Math.cos(p.yaw) * Math.cos(view.pitch));
    this.player.pose(dt, this.at(p), this.heading, { crouch: p.crouch, aim: raised, down: p.health <= 0 }, look);
    this.player.avatar.setReloadProgress(p.reload > 0 ? 1 - p.reload / 2.4 : 0);
    for (const c of state.companions) {
      const actor = this.friends[c.id];
      actor.pose(dt, this.at(c), c.yaw, { crouch: c.crouch, aim: false, down: c.downFor !== null });
      // Never a face full of somebody's back.
      actor.group.visible = actor.group.position.distanceTo(this.camera.position) > 1.9 * U;
    }
    const ids = new Set(state.guards.map(g => g.id));
    for (const [id, shown] of this.guards) if (!ids.has(id)) { shown.actor.dispose(); this.guards.delete(id); }
    const lit = state.guards.filter(g => this.showGuard(g, state, dt))
      .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
    this.torches.forEach((torch, i) => {
      const g = lit[i];
      torch.intensity = g ? 1.6 : 0;
      if (!g) return;
      torch.position.copy(this.at({ x: g.x + Math.sin(g.yaw) * 0.6, z: g.z + Math.cos(g.yaw) * 0.6 }, 1.3));
      torch.target.position.copy(this.at({ x: g.x + Math.sin(g.yaw) * 11, z: g.z + Math.cos(g.yaw) * 11 }, 0.1));
    });
    this.sticks.visible = state.charge === 'crate';
    this.charge.visible = this.wire.visible = state.charge === 'laid';
    this.showTrain(state.train, dt);
    this.growGrass(p);
    this.effects(dt);

    // Over the right shoulder, closer when aiming or when a trunk is in the way.
    const fx = Math.sin(view.yaw), fz = Math.cos(view.yaw), side = view.aim ? 0.5 : 0.6, wish = view.aim ? 1.6 : 3.2;
    let room = wish;
    for (let d = 0.9; d <= wish; d += 0.5)
      if (!clearLine(p, { x: p.x - fx * d - fz * side, z: p.z - fz * d + fx * side })) { room = Math.max(0.8, d - 0.5); break; }
    this.pull += (room - this.pull) * (1 - Math.exp(-(room < this.pull ? 20 : 6) * dt));
    const level = Math.cos(view.pitch), back = this.pull * level;
    const spot = { x: p.x - fx * back - fz * side, z: p.z - fz * back + fx * side };
    const eye = this.at(spot), head = this.at(p, (p.crouch ? 1.25 : 1.72) + 0.1 - Math.sin(view.pitch) * this.pull);
    eye.y = Math.max(eye.y + 0.35 * U, head.y);
    const jolt = this.shake * this.shake * 0.5 * U;
    this.shake = Math.max(0, this.shake - dt * 1.1);
    const camera = this.camera;
    camera.position.set(eye.x + (Math.random() - 0.5) * jolt, eye.y + (Math.random() - 0.5) * jolt, eye.z);
    camera.up.set(0, 1, 0);
    camera.lookAt(camera.position.x + fx * level, camera.position.y + Math.sin(view.pitch), camera.position.z + fz * level);
    camera.fov += ((view.aim ? 40 : 60) - camera.fov) * (1 - Math.exp(-12 * dt));
    camera.updateProjectionMatrix();

    this.lighting.update(dt);
    this.manager.post.setNight(this.lighting.getNight());
    this.city.update(dt, true);
    setGround(this.city.getDeckGround());
    this.region.setDrawDistance(this.manager.getDrawDistance());
    this.region.update(dt, true, focus);
    this.city.setOverviewZoom(this.manager.getFrustumSize(), true);
    this.city.prepareDraw(camera);
    this.region.prepareDraw(camera, this.manager.renderer);
    this.manager.render();
  }

  get renderer(): THREE.WebGLRenderer { return this.manager.renderer; }

  dispose(): void {
    for (const { actor } of this.guards.values()) actor.dispose();
    this.draco.dispose();
    this.manager.renderer.dispose();
    this.manager.renderer.forceContextLoss();
  }
}
