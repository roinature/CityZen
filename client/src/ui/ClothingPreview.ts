import * as THREE from 'three';
import { EXPLORE_HUMAN_HEIGHT } from '../world/HumanScale.js';
import { PersonAvatar } from '../world/explore/PersonAvatar.js';
import type { PlayerLook } from '../world/explore/PlayerWallet.js';
import { TURN_STEP, type ClothingStoreModel } from './ClothingStoreModel.js';

/**
 * The clothing store's fitting mirror: the explorer's own 3D figure, full
 * length, standing on a small studio pedestal and dressed in the outfit tried
 * on. Drag (or use the arrows, or the wheel) to turn it right round.
 *
 * It draws with its own renderer and animation loop while the shop is open,
 * and lets go of both, and of its WebGL context, when the shop closes.
 */
export class ClothingPreview {
  readonly element: HTMLDivElement;
  private stage: HTMLDivElement;
  private renderer?: THREE.WebGLRenderer;
  private scene?: THREE.Scene;
  private camera?: THREE.PerspectiveCamera;
  private turntable?: THREE.Group;
  private avatar?: PersonAvatar;
  private owned: { geometry: THREE.BufferGeometry; material: THREE.Material }[] = [];
  private observer?: ResizeObserver;
  private frame = 0;
  private lastTime = 0;
  private drag: { pointer: number; x: number } | null = null;
  private listeners: (() => void)[] = [];

  constructor(private model: ClothingStoreModel) {
    this.element = document.createElement('div');
    this.element.className = 'clothes-preview';
    this.stage = document.createElement('div');
    this.stage.className = 'clothes-stage';
    this.stage.tabIndex = 0;
    this.stage.setAttribute('role', 'img');
    this.stage.setAttribute('aria-label', 'Your character in the selected outfit. Drag, or use the left and right arrow keys, to turn it round.');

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
    try {
      this.createStage();
    } catch (error) {
      console.warn('Clothing preview unavailable', error);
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

  /** Stops the loop, drops listeners and frees the renderer and the figure. */
  stop(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    for (const off of this.listeners.splice(0)) off();
    this.observer?.disconnect();
    this.observer = undefined;
    this.drag = null;
    this.avatar?.dispose();
    this.avatar = undefined;
    for (const { geometry, material } of this.owned) { geometry.dispose(); material.dispose(); }
    this.owned = [];
    this.scene?.clear();
    this.scene = this.camera = this.turntable = undefined;
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.forceContextLoss();
      this.renderer.domElement.remove();
      this.renderer = undefined;
    }
  }

  /** Dresses the figure in the selected outfit. */
  setLook(look: PlayerLook): void {
    this.avatar?.setLook(look);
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
    const camera = this.camera = new THREE.PerspectiveCamera(30, 1, 0.01, 20);

    // Studio lighting, a touch warm from the front and cool from behind.
    scene.add(new THREE.HemisphereLight(0xeaf6ee, 0x3a4a40, 2.2));
    const key = new THREE.DirectionalLight(0xfff1dc, 3.4); key.position.set(1.5, 3, 2.6); scene.add(key);
    const fill = new THREE.DirectionalLight(0xd6ecff, 1.1); fill.position.set(-2.2, 1.6, 1.8); scene.add(fill);
    const rim = new THREE.DirectionalLight(0xa7dfb8, 2.2); rim.position.set(-1.2, 2.6, -2.6); scene.add(rim);

    const turntable = this.turntable = new THREE.Group();
    scene.add(turntable);
    const own = <G extends THREE.BufferGeometry, M extends THREE.Material>(geometry: G, material: M) => {
      this.owned.push({ geometry, material });
      return new THREE.Mesh(geometry, material);
    };
    const radius = EXPLORE_HUMAN_HEIGHT * 0.36, height = EXPLORE_HUMAN_HEIGHT * 0.035;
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
    turntable.add(pedestal, ring, shadow);

    const avatar = this.avatar = new PersonAvatar(() => { this.fallback.visible = false; });
    // The character faces +X in its group; turn it to face the camera on +Z.
    avatar.group.rotation.y = -Math.PI / 2;
    turntable.add(this.fallback, avatar.group);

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
    // Keep the game's own pointer and key handling out of the fitting room.
    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'wheel', 'touchstart'] as const) {
      if (type === 'pointerdown' || type === 'wheel') continue;
      this.on(this.element, type, event => event.stopPropagation());
    }
  }

  private fallback = (() => {
    // Shown until the explorer model arrives: a plain standing figure.
    const group = new THREE.Group();
    const material = new THREE.MeshStandardMaterial({ color: 0x6b7a70, roughness: 0.8 });
    const h = EXPLORE_HUMAN_HEIGHT;
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(h * 0.13, h * 0.5, 6, 16), material);
    body.position.y = h * 0.42;
    const head = new THREE.Mesh(new THREE.SphereGeometry(h * 0.075, 20, 14), material);
    head.position.y = h * 0.92;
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
    // Frame the whole figure, head to shoes and pedestal, with a little air.
    const top = EXPLORE_HUMAN_HEIGHT * 1.1, bottom = -EXPLORE_HUMAN_HEIGHT * 0.1;
    const halfV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const byHeight = (top - bottom) / 2 / halfV;
    const byWidth = EXPLORE_HUMAN_HEIGHT * 0.42 / (halfV * camera.aspect);
    const distance = Math.max(byHeight, byWidth) + EXPLORE_HUMAN_HEIGHT * 0.4;
    camera.position.set(0, (top + bottom) / 2 + EXPLORE_HUMAN_HEIGHT * 0.06, distance);
    camera.lookAt(0, (top + bottom) / 2, 0);
    camera.updateProjectionMatrix();
  }

  private draw(now: number): void {
    if (!this.renderer || !this.scene || !this.camera || !this.turntable) return;
    const dt = Math.min(0.1, Math.max(0, (now - this.lastTime) / 1000));
    this.lastTime = now;
    // Standing relaxed, breathing: the idle clip.
    this.avatar?.update(dt, 0, null);
    this.turntable.rotation.y = this.model.rotation;
    this.renderer.render(this.scene, this.camera);
  }
}
