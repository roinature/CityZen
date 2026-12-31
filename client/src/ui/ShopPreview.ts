import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EXPLORE_HUMAN_HEIGHT } from '../world/HumanScale.js';
import { PersonAvatar } from '../world/explore/PersonAvatar.js';
import { HorseFigure, standing } from '../world/explore/HorseFigure.js';
import { createGun, disposeGun, onGunModel } from '../world/explore/PlayerAppearance.js';
import type { BuiltinCarModelId, CarModelId, GunShape } from '../world/explore/PlayerWallet.js';
import { createDLCVehicleMesh, getDLCVehicleSpecById, loadDLCVehicleModel } from '../world/DLCVehicleModels.js';
import { TURN_STEP, type PreviewSubject, type ShopPreviewModel } from './ShopPreviewModel.js';

const H = EXPLORE_HUMAN_HEIGHT;

interface VehicleKit {
  load: () => Promise<void>;
  create: (paint: number) => THREE.Group | null;
}

/** The dealership's vehicles, loaded only when the dealership opens. */
const VEHICLES: Record<BuiltinCarModelId, () => Promise<VehicleKit>> = {
  civic: async () => { const m = await import('../world/Civic.js'); return { load: m.loadCivic, create: paint => m.createCivic(paint, shadowPlane) }; },
  fiesta: async () => { const m = await import('../world/Fiesta.js'); return { load: m.loadFiesta, create: paint => m.createFiesta(paint, shadowPlane) }; },
  mini: async () => { const m = await import('../world/MiniCountryman.js'); return { load: m.loadMiniCountryman, create: paint => m.createMiniCountryman(paint, shadowPlane) }; },
  kansai: async () => { const m = await import('../world/KansaiSpirit.js'); return { load: m.loadKansaiSpirit, create: paint => m.createKansaiSpirit(paint, shadowPlane) }; },
  cheetah: async () => { const m = await import('../world/Cheetah.js'); return { load: m.loadCheetah, create: paint => m.createCheetah(paint, shadowPlane) }; },
  kawasaki: async () => { const m = await import('../world/KawasakiNinja.js'); return { load: m.loadKawasakiNinja, create: () => m.createKawasakiNinja(shadowPlane) }; },
  ridgeback: async () => { const m = await import('../world/KawasakiNinja.js'); return { load: m.loadRidgeback, create: () => m.createRidgeback(shadowPlane) }; },
  longhaul: async () => { const m = await import('../world/KawasakiNinja.js'); return { load: m.loadLonghaul, create: () => m.createLonghaul(shadowPlane) }; },
  gigant: async () => { const m = await import('../world/KawasakiNinja.js'); return { load: m.loadGigantRoad, create: () => m.createGigantRoad(shadowPlane) }; },
};

let sharedShadow: THREE.PlaneGeometry | undefined;
const shadowGeometry = () => sharedShadow ??= new THREE.PlaneGeometry(1, 1);
function shadowPlane(): THREE.Mesh {
  return new THREE.Mesh(shadowGeometry(), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
}

/** A gun's bounds in its own frame, whatever its parents' transforms. */
function gunBox(gun: THREE.Object3D): THREE.Box3 {
  gun.updateWorldMatrix(true, true);
  const toGun = gun.matrixWorld.clone().invert();
  const box = new THREE.Box3(), m = new THREE.Matrix4();
  gun.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    node.geometry.computeBoundingBox();
    box.union(node.geometry.boundingBox!.clone().applyMatrix4(m.multiplyMatrices(toGun, node.matrixWorld)));
  });
  return box;
}

/** Camera framing: the vertical span shown, and how wide a span must fit across. */
interface Framing { bottom: number; top: number; width: number }

/**
 * A shop's showroom turntable: the explorer's own 3D figure dressed or styled
 * with the selected item, the selected gun, or the selected vehicle, standing
 * on a small studio pedestal. Drag (or use the arrows, or the wheel) to turn it
 * right round.
 *
 * It draws with its own renderer and animation loop while the shop is open,
 * and lets go of both, and of its WebGL context, when the shop closes.
 */
export class ShopPreview {
  readonly element: HTMLDivElement;
  private stage: HTMLDivElement;
  private renderer?: THREE.WebGLRenderer;
  private scene?: THREE.Scene;
  private environment?: THREE.Texture;
  private camera?: THREE.PerspectiveCamera;
  private turntable?: THREE.Group;
  private pedestal?: THREE.Group;
  private avatar?: PersonAvatar;
  private character?: THREE.Group;
  private gun?: THREE.Group;
  private gunKey: string | null = null;
  private vehicle?: THREE.Group;
  private vehicleKey = '';
  private vehicleTicket = 0;
  private horse?: HorseFigure;
  private subject: PreviewSubject = 'character';
  private focusX = 0;
  private framing: Framing = { bottom: -H * 0.1, top: H * 1.1, width: H * 0.84 };
  private owned: { geometry: THREE.BufferGeometry; material: THREE.Material }[] = [];
  private observer?: ResizeObserver;
  private frame = 0;
  private lastTime = 0;
  private drag: { pointer: number; x: number } | null = null;
  private listeners: (() => void)[] = [];
  private disposed = false;

  constructor(private model: ShopPreviewModel) {
    this.element = document.createElement('div');
    this.element.className = 'clothes-preview';
    this.stage = document.createElement('div');
    this.stage.className = 'clothes-stage';
    this.stage.tabIndex = 0;
    this.stage.setAttribute('role', 'img');
    this.stage.setAttribute('aria-label', '3D preview of the selected item. Drag, or use the left and right arrow keys, to turn it round.');

    const hint = document.createElement('span');
    hint.className = 'clothes-hint';
    hint.textContent = '↔ Drag to rotate 360°';
    hint.setAttribute('aria-hidden', 'true');
    const turn = (direction: number, label: string, text: string) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'clothes-turn';
      button.dataset.turn = direction < 0 ? 'left' : 'right';
      button.textContent = text;
      button.title = label;
      button.setAttribute('aria-label', label);
      button.addEventListener('click', () => this.model.turn(direction * TURN_STEP));
      return button;
    };
    this.stage.append(hint, turn(-1, 'Turn left', '‹'), turn(1, 'Turn right', '›'));
    this.element.append(this.stage);
  }

  /** Starts the stage and its loop; safe to call when it is already running. */
  start(): void {
    if (this.renderer) return;
    this.disposed = false;
    // The pistol, revolver, shotgun and rifle start as procedural stand-ins; re-centre and re-frame once their model arrives.
    this.listeners.push(onGunModel(gun => {
      const holder = this.gun;
      if (this.disposed || !holder || holder.userData.gun !== gun) return;
      this.layOutGun(gun, holder);
      if (this.subject === 'gun') { this.frameGun(); this.resize(); }
    }));
    try {
      this.createStage();
    } catch (error) {
      console.warn('Shop preview unavailable', error);
      this.stop();
      this.stage.classList.add('clothes-stage-unavailable');
      return;
    }
    this.stage.classList.remove('clothes-stage-unavailable');
    this.lastTime = performance.now();
    const loop = (now: number) => {
      this.frame = requestAnimationFrame(loop);
      this.draw(now);
    };
    this.frame = requestAnimationFrame(loop);
  }

  /** Stops the loop, drops listeners and frees the renderer and the models. */
  stop(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    for (const off of this.listeners.splice(0)) off();
    this.observer?.disconnect();
    this.observer = undefined;
    this.drag = null;
    this.avatar?.dispose();
    this.avatar = undefined;
    this.character = undefined;
    if (this.gun) disposeGun(this.gun);
    this.gun = undefined;
    this.gunKey = null;
    this.releaseVehicle();
    this.horse?.dispose();
    this.horse = undefined;
    for (const { geometry, material } of this.owned) { geometry.dispose(); material.dispose(); }
    this.owned = [];
    this.scene?.clear();
    this.environment?.dispose();
    this.environment = undefined;
    this.scene = this.camera = this.turntable = this.pedestal = undefined;
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.forceContextLoss();
      this.renderer.domElement.remove();
      this.renderer = undefined;
    }
  }

  /** Shows the selected item, as the model describes it. */
  show(): void {
    if (!this.turntable) return;
    const subject = this.model.subject;
    this.subject = subject;
    const item = this.model.selected;
    if (this.character) this.character.visible = subject === 'character';
    if (this.gun) this.gun.visible = subject === 'gun';
    if (this.vehicle) this.vehicle.visible = subject === 'vehicle';
    if (this.horse) this.horse.group.visible = subject === 'horse';
    if (subject === 'character') {
      this.avatar?.setLook(this.model.previewLook());
      this.frameCharacter(this.model.focus());
    } else if (subject === 'gun' && item.shop === 'guns') {
      this.showGun(this.model.previewGunShape(), this.model.previewGunModel());
    } else if (subject === 'vehicle' && item.shop === 'cars') {
      void this.showVehicle(item.car, item.paint);
    } else if (subject === 'horse' && item.shop === 'saddles') {
      this.showHorse().setSaddle(item.saddle);
    }
    this.resize();
  }

  private frameCharacter(focus: 'full' | 'head' | 'bust' | 'hands'): void {
    this.setPedestal(H * 0.36);
    this.focusX = 0;
    switch (focus) {
      case 'head': this.framing = { bottom: H * 0.7, top: H * 1.07, width: H * 0.42 }; break;
      case 'bust': this.framing = { bottom: H * 0.6, top: H * 1.07, width: H * 0.5 }; break;
      // Hands hang beside the hips; show from the waist down to the fingertips.
      // Hands hang beside the hips; frame from the waist down to the fingertips, both hands in view.
      case 'hands': this.framing = { bottom: H * 0.3, top: H * 0.66, width: H * 0.58 }; break;
      default: this.framing = { bottom: -H * 0.1, top: H * 1.1, width: H * 0.84 };
    }
  }

  /** A horse standing side on, to try the saddle on. */
  private showHorse(): HorseFigure {
    if (!this.horse) {
      this.horse = new HorseFigure();
      this.horse.pose(standing());
      this.turntable!.add(this.horse.group);
    }
    this.horse.group.visible = true;
    this.setPedestal(H * 0.95);
    this.focusX = 0;
    this.framing = { bottom: -H * 0.1, top: H * 1.4, width: H * 1.9 };
    return this.horse;
  }

  private showGun(shape: GunShape, modelUrl?: string | null): void {
    const key = `${shape}|${modelUrl ?? ''}`;
    if (this.gunKey !== key) {
      if (this.gun) disposeGun(this.gun);
      const gun = createGun(shape, modelUrl);
      const holder = new THREE.Group();
      holder.add(gun);
      this.layOutGun(gun, holder);
      this.turntable!.add(holder);
      this.gun = holder;
      this.gunKey = key;
      holder.userData.gun = gun;
    }
    this.gun!.visible = true;
    this.frameGun();
  }

  /** The gun is modelled in metres, lying along +X; centre it over the turntable, a little above it. */
  private layOutGun(gun: THREE.Group, holder: THREE.Group): void {
    gun.scale.setScalar(1);
    gun.position.set(0, 0, 0);
    // Measure in the gun's own frame: the holder is already raised and turned, and the turntable may be turned too.
    const raw = gunBox(gun).getSize(new THREE.Vector3());
    gun.scale.setScalar((H * 1.05) / Math.max(raw.x, raw.y, raw.z));
    const box = gunBox(gun).applyMatrix4(gun.matrix);
    gun.position.sub(box.getCenter(new THREE.Vector3()));
    const size = box.getSize(new THREE.Vector3());
    holder.position.y = H * 0.03 + size.y / 2;
    holder.rotation.y = -Math.PI * 0.1;
  }

  private frameGun(): void {
    const box = new THREE.Box3().setFromObject(this.gun!);
    const size = box.getSize(new THREE.Vector3());
    const span = Math.max(size.x, size.z);
    this.setPedestal(Math.max(H * 0.4, span * 0.5));
    const bottom = -H * 0.07;
    const top = Math.max(box.max.y + H * 0.12, H * 0.42);
    this.framing = { bottom, top, width: span * 1.2 };
  }

  private releaseVehicle(): void {
    this.vehicleTicket++;
    if (!this.vehicle) return;
    (this.vehicle.userData.disposeVehicle as (() => void) | undefined)?.();
    this.vehicle.removeFromParent();
    this.vehicle = undefined;
    this.vehicleKey = '';
  }

  private async showVehicle(car: CarModelId, paint: number): Promise<void> {
    const key = `${car}:${paint}`;
    if (this.vehicleKey === key && this.vehicle) {
      this.vehicle.visible = true;
      this.frameVehicle();
      return;
    }
    const ticket = ++this.vehicleTicket;
    try {
      let vehicle: THREE.Group | null = null;
      if (car in VEHICLES) {
        const kit = await VEHICLES[car as BuiltinCarModelId]();
        await kit.load();
        if (this.disposed || ticket !== this.vehicleTicket || !this.turntable) return;
        vehicle = kit.create(paint);
      } else {
        const dlcSpec = getDLCVehicleSpecById(car);
        if (dlcSpec) {
          await loadDLCVehicleModel(dlcSpec);
          if (this.disposed || ticket !== this.vehicleTicket || !this.turntable) return;
          vehicle = createDLCVehicleMesh(dlcSpec, shadowPlane);
        }
      }
      if (!vehicle || !this.turntable) return;
      this.releaseVehicle();
      this.vehicleTicket = ticket;
      // No rider on the showroom bike, and no road shadow under it.
      // Take out the road shadow (it would widen the bounds) and the bike's rider.
      const drop: THREE.Object3D[] = [];
      vehicle.traverse(node => {
        if (node.name === 'player-figure') drop.push(node);
        if (node instanceof THREE.Mesh && node.geometry === shadowGeometry()) drop.push(node);
      });
      for (const node of drop) node.removeFromParent();
      const holder = new THREE.Group();
      // Vehicles face +X; turn the nose towards the front-left of the camera.
      vehicle.rotation.y = Math.PI * 0.2;
      holder.add(vehicle);
      const box = new THREE.Box3().setFromObject(holder);
      const center = box.getCenter(new THREE.Vector3());
      vehicle.position.x -= center.x;
      vehicle.position.z -= center.z;
      vehicle.position.y -= box.min.y;
      holder.userData.disposeVehicle = vehicle.userData.disposeVehicle;
      this.turntable.add(holder);
      this.vehicle = holder;
      this.vehicleKey = key;
      this.frameVehicle();
      this.resize();
    } catch (error) {
      console.warn('Vehicle preview unavailable', error);
    }
  }

  private frameVehicle(): void {
    if (!this.vehicle) return;
    const size = new THREE.Box3().setFromObject(this.vehicle).getSize(new THREE.Vector3());
    const span = Math.max(size.x, size.z);
    this.setPedestal(span * 0.56);
    this.framing = { bottom: -size.y * 0.12, top: size.y * 1.12, width: Math.max(span * 1.12, span * 0.56 * 2 * 1.1) };
  }

  private setPedestal(radius: number): void {
    this.pedestal?.scale.setScalar(radius / (H * 0.36));
  }

  private on<K extends keyof HTMLElementEventMap>(target: HTMLElement, type: K, handler: (event: HTMLElementEventMap[K]) => void, options?: AddEventListenerOptions): void {
    target.addEventListener(type, handler as EventListener, options);
    this.listeners.push(() => target.removeEventListener(type, handler as EventListener, options));
  }

  private createStage(): void {
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer = renderer;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    renderer.setClearColor(0x000000, 0);
    const canvas = renderer.domElement;
    canvas.className = 'clothes-canvas';
    this.stage.prepend(canvas);

    const scene = this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.001, 50);

    // Studio lighting, a touch warm from the front and cool from behind.
    scene.add(new THREE.HemisphereLight(0xeaf6ee, 0x3a4a40, 2.2));
    const key = new THREE.DirectionalLight(0xfff1dc, 3.4); key.position.set(1.5, 3, 2.6); scene.add(key);
    const fill = new THREE.DirectionalLight(0xd6ecff, 1.1); fill.position.set(-2.2, 1.6, 1.8); scene.add(fill);
    const rim = new THREE.DirectionalLight(0xa7dfb8, 2.2); rim.position.set(-1.2, 2.6, -2.6); scene.add(rim);
    // A neutral room reflection, so dark metal (the guns) reads as metal rather than black.
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    this.environment = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    pmrem.dispose();
    scene.environment = this.environment;
    scene.environmentIntensity = 0.55;

    const turntable = this.turntable = new THREE.Group();
    scene.add(turntable);
    const own = <G extends THREE.BufferGeometry, M extends THREE.Material>(geometry: G, material: M) => {
      this.owned.push({ geometry, material });
      return new THREE.Mesh(geometry, material);
    };
    const radius = H * 0.36, height = H * 0.035;
    const pedestal = own(new THREE.CylinderGeometry(radius, radius * 1.06, height, 64),
      new THREE.MeshStandardMaterial({ color: 0x24392d, roughness: 0.55, metalness: 0.25 }));
    pedestal.position.y = -height / 2;
    const ring = own(new THREE.TorusGeometry(radius, height * 0.09, 8, 96),
      new THREE.MeshBasicMaterial({ color: 0x6fae86 }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.0005;
    const shadow = own(new THREE.CircleGeometry(radius * 0.62, 48),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.0008;
    this.pedestal = new THREE.Group();
    this.pedestal.add(pedestal, ring, shadow);
    turntable.add(this.pedestal);

    this.character = new THREE.Group();
    const avatar = this.avatar = new PersonAvatar(() => { this.fallback.visible = false; });
    // The character faces +X in its group; turn it to face the camera on +Z.
    avatar.group.rotation.y = -Math.PI / 2;
    this.character.add(this.fallback, avatar.group);
    turntable.add(this.character);

    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(this.stage);
    this.resize();

    this.on(this.stage, 'pointerdown', event => {
      if (event.button !== 0 || (event.target as HTMLElement).closest('.clothes-turn')) return;
      event.preventDefault();
      event.stopPropagation();
      this.drag = { pointer: event.pointerId, x: event.clientX };
      this.stage.setPointerCapture(event.pointerId);
      this.stage.classList.add('clothes-stage-dragging');
    });
    this.on(this.stage, 'pointermove', event => {
      if (!this.drag || this.drag.pointer !== event.pointerId) return;
      event.stopPropagation();
      this.model.drag(event.clientX - this.drag.x);
      this.drag.x = event.clientX;
    });
    const end = (event: PointerEvent) => {
      if (!this.drag || this.drag.pointer !== event.pointerId) return;
      this.drag = null;
      if (this.stage.hasPointerCapture(event.pointerId)) this.stage.releasePointerCapture(event.pointerId);
      this.stage.classList.remove('clothes-stage-dragging');
    };
    this.on(this.stage, 'pointerup', end);
    this.on(this.stage, 'pointercancel', end);
    this.on(this.stage, 'wheel', event => {
      event.preventDefault();
      event.stopPropagation();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? this.stage.clientWidth : 1;
      this.model.wheel((Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY) * unit);
    }, { passive: false });
    this.on(this.stage, 'keydown', event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      event.stopPropagation();
      this.model.turn((event.key === 'ArrowLeft' ? -1 : 1) * TURN_STEP);
    });
    // Keep the game's own pointer and key handling out of the shop.
    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'wheel', 'touchstart'] as const) {
      if (type === 'pointerdown' || type === 'wheel') continue;
      this.on(this.element, type, event => event.stopPropagation());
    }
  }

  private fallback = (() => {
    // Shown until the explorer model arrives: a plain standing figure.
    const group = new THREE.Group();
    const material = new THREE.MeshStandardMaterial({ color: 0x6b7a70, roughness: 0.8 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(H * 0.13, H * 0.5, 6, 16), material);
    body.position.y = H * 0.42;
    const head = new THREE.Mesh(new THREE.SphereGeometry(H * 0.075, 20, 14), material);
    head.position.y = H * 0.92;
    group.add(body, head);
    this.owned.push({ geometry: body.geometry, material }, { geometry: head.geometry, material });
    return group;
  })();

  private resize(): void {
    if (!this.renderer || !this.camera) return;
    const width = this.stage.clientWidth, height = this.stage.clientHeight;
    if (!width || !height) return;
    this.renderer.setSize(width, height, false);
    const camera = this.camera;
    camera.aspect = width / height;
    const { top, bottom } = this.framing;
    const halfV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const byHeight = (top - bottom) / 2 / halfV;
    const byWidth = this.framing.width / 2 / (halfV * camera.aspect);
    const distance = Math.max(byHeight, byWidth) * 1.08 + (top - bottom) * 0.3;
    const middle = (top + bottom) / 2;
    // Follow the hand as the turntable turns.
    const x = this.subject === 'character' ? this.focusX * Math.cos(this.model.rotation) : 0;
    camera.position.set(x, middle + (top - bottom) * 0.05, distance);
    camera.lookAt(x, middle, 0);
    camera.near = Math.max(0.001, distance / 100);
    camera.far = distance * 10 + 10;
    camera.updateProjectionMatrix();
  }

  private draw(now: number): void {
    if (!this.renderer || !this.scene || !this.camera || !this.turntable) return;
    const dt = Math.min(0.1, Math.max(0, (now - this.lastTime) / 1000));
    this.lastTime = now;
    // Standing relaxed, breathing: the idle clip.
    if (this.subject === 'character') this.avatar?.update(dt, 0, null);
    this.turntable.rotation.y = this.model.rotation;
    this.renderer.render(this.scene, this.camera);
  }
}
