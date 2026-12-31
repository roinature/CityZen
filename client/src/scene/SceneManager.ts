import * as THREE from 'three';
import { AdaptiveResolution } from './AdaptiveResolution.js';
import { PostProcessing } from './PostProcessing.js';
import { ShadowCache } from './ShadowCache.js';
import { streetDetail } from '../world/StreetTextures.js';
import { computeUnderwaterFogParams } from '../world/explore/UnderwaterEnvironment.js';

/** Vertical field of view of the perspective camera. */
const FOV = 40;
/** Seconds the camera takes to sink from the overview to the street, and to rise back out of it. */
const GLIDE_DOWN = 1.8;
const GLIDE_UP = 1.5;

/** Where a camera stands and which way it faces. */
export interface CameraPose {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
}

/** Slow at both ends, like the sun easing to the horizon and up from it. */
const easeInOut = (t: number) => t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;

export class SceneManager {
  scene: THREE.Scene;
  private orthographic: THREE.OrthographicCamera;
  /** Nearest the near plane may be while something is held up to the eye; null otherwise. */
  private eyepiece: number | null = null;
  private perspectiveCamera = new THREE.PerspectiveCamera(FOV, 1, 1, 3000);
  private perspective = true;
  private fog = new THREE.Fog(0xcfdbe6, 100, 400);
  private underwaterFog = new THREE.Fog(0x0b526c, 0.12, 3.8);
  /**
   * Haze too far off to see, for the orthographic view. With no fog at all, three.js would
   * compile every material's shader again, freezing the first switch to that view for seconds.
   */
  private readonly clearFog = new THREE.Fog(0xcfdbe6, 1e6, 2e6);
  renderer: THREE.WebGLRenderer;
  /** Glow, grading and antialiasing between the scene and the screen. */
  readonly post: PostProcessing;
  private drawingSize = new THREE.Vector2();
  /** Redraws the shadow maps only when a caster changes. */
  readonly shadows: ShadowCache;

  /** Draws the scene at fewer pixels while frames are slow; null keeps it at full resolution. */
  private adaptive: AdaptiveResolution | null = null;
  private resolutionScale = 1;

  private frustumSize = 50;
  /** Close-up mode for a camera riding along at street level. */
  private closeUp = false;
  /** How far the haze and near plane have come to the street's (1) from the overview's (0). */
  private closeness = 0;
  /** Weather fog density (0 clear .. 1 dense fog) and indoor fog softening flag. */
  private weatherFogDensity = 0;
  private weatherIndoors = false;
  private underwaterActive = false;
  private underwaterDepth = 0;
  private underwaterNight = 0;
  /**
   * A camera move under way between the overview and the street: each frame the view is
   * drawn part way from `from` to wherever the controllers put the camera, so it follows them.
   */
  private glide: { from: CameraPose; closeFrom: number; elapsed: number; duration: number } | null = null;
  private glideClock = 0;
  private readonly heldPose: CameraPose = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  /** At street level, draw photographed surfaces and ambient occlusion (StreetTextures, PostProcessing). */
  streetLook = true;

  constructor(private canvas: HTMLCanvasElement) {
    this.scene = new THREE.Scene();

    const aspect = canvas.clientWidth / canvas.clientHeight;
    this.orthographic = new THREE.OrthographicCamera(
      (-this.frustumSize * aspect) / 2,
      (this.frustumSize * aspect) / 2,
      this.frustumSize / 2,
      -this.frustumSize / 2,
      0.1,
      1000,
    );
    // Edges are smoothed in post-processing (FXAA), not by the canvas.
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    // A 2x screen drawn at 1.5 has 44% fewer pixels to fill and looks nearly as sharp, as the
    // edges are smoothed anyway; the interface over the canvas stays at the screen's own sharpness.
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.post = new PostProcessing(this.renderer);
    this.onResize();
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // Shadow maps are redrawn only when a caster changes. This runs after
    // three has updated every matrix and before it draws the shadow maps.
    const shadows = this.shadows = new ShadowCache(this.renderer, this.scene);
    this.scene.onBeforeRender = (_renderer, _scene, camera) => shadows.update(camera);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    // Initialize layers: 0 (Common), 1 (Day) enabled; 2 (Night) disabled
    this.setDayNight(false);

    new ResizeObserver(() => this.onResize()).observe(canvas);
  }

  private onResize(): void {
    this.updateProjection();
    this.renderer.setSize(this.canvas.clientWidth, this.canvas.clientHeight, false);
    this.renderer.getDrawingBufferSize(this.drawingSize);
    this.sizeScene();
  }

  /** The canvas keeps its size, and everything laid over it stays sharp: only the scene is drawn smaller. */
  private sizeScene(): void {
    this.post?.setSize(this.drawingSize.x * this.resolutionScale, this.drawingSize.y * this.resolutionScale);
  }

  /** Whether the scene's resolution may drop to keep the game smooth. */
  setAdaptiveResolution(on: boolean): void {
    if (on === !!this.adaptive) return;
    this.adaptive = on ? new AdaptiveResolution(this.renderer.getPixelRatio()) : null;
    this.setResolutionScale(1);
  }

  /** Share of full width and height the scene is being drawn at. */
  getResolutionScale(): number {
    return this.resolutionScale;
  }

  private setResolutionScale(scale: number): void {
    if (scale === this.resolutionScale) return;
    this.resolutionScale = scale;
    this.sizeScene();
  }

  get camera(): THREE.OrthographicCamera | THREE.PerspectiveCamera {
    return this.isPerspective() ? this.perspectiveCamera : this.orthographic;
  }

  /** Perspective throughout a glide: an orthographic view comes in, or goes out, at its end. */
  isPerspective(): boolean {
    return this.perspective || !!this.glide;
  }

  setPerspective(perspective: boolean): void {
    this.perspective = perspective;
    this.updateProjection();
  }

  /** How far the perspective camera stands back to frame the same ground as the orthographic one. */
  getViewDistance(): number {
    return this.frustumSize / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
  }

  private updateProjection(): void {
    const aspect = this.canvas.clientWidth / this.canvas.clientHeight;
    const { orthographic, perspectiveCamera } = this;
    orthographic.left = (-this.frustumSize * aspect) / 2;
    orthographic.right = (this.frustumSize * aspect) / 2;
    orthographic.top = this.frustumSize / 2;
    orthographic.bottom = -this.frustumSize / 2;
    // Zoomed out over a wide world, the ground far behind the view must stay in front of the far plane.
    const orthoDistance = 87 * Math.max(1, this.frustumSize / 90);
    orthographic.far = Math.max(1000, orthoDistance + this.frustumSize * 2);
    orthographic.updateProjectionMatrix();

    const distance = this.getViewDistance();
    // Haze starts beyond the city in overview, or softly across distant blocks at street level;
    // on the way between them it closes in, or lifts, as the camera sinks or rises.
    const k = this.closeness;
    const between = (street: number, overview: number) => Math.exp(THREE.MathUtils.lerp(Math.log(overview), Math.log(street), k));
    perspectiveCamera.aspect = aspect;
    perspectiveCamera.near = this.eyepiece ?? between(0.03, Math.max(0.03, distance * 0.04));
    perspectiveCamera.far = Math.max(3000, distance + this.frustumSize * 3 + 500);
    perspectiveCamera.updateProjectionMatrix();
    const baseNear = between(24, distance + 60);
    const baseFar = between(165, distance * 2 + 420);
    const fogD = this.weatherIndoors ? this.weatherFogDensity * 0.12 : this.weatherFogDensity;
    const denseNear = between(5.5, distance * 0.45);
    const denseFar = between(48, distance * 1.55 + 90);
    this.fog.near = THREE.MathUtils.lerp(baseNear, denseNear, fogD);
    this.fog.far = THREE.MathUtils.lerp(baseFar, denseFar, fogD);
    if (this.scene.background instanceof THREE.Color) this.fog.color = this.scene.background;
    if (this.underwaterActive && this.isPerspective()) {
      const uw = computeUnderwaterFogParams(this.underwaterDepth, this.underwaterNight, this.underwaterFog.color);
      this.underwaterFog.near = uw.near;
      this.underwaterFog.far = uw.far;
      this.scene.fog = this.underwaterFog;
    } else {
      this.scene.fog = this.isPerspective() ? this.fog : this.clearFog;
    }
  }

  /** Switches scene fog to dense blue-teal underwater fog while the camera is submerged. */
  setUnderwater(active: boolean, depth = 0, night = 0): void {
    const d = active ? Math.max(0, depth) : 0;
    const n = THREE.MathUtils.clamp(night, 0, 1);
    if (active === this.underwaterActive && Math.abs(d - this.underwaterDepth) < 0.004 && Math.abs(n - this.underwaterNight) < 0.004) return;
    this.underwaterActive = active;
    this.underwaterDepth = d;
    this.underwaterNight = n;
    this.updateProjection();
  }

  /** Brings the near plane in to `near` for a gun held up to the eye; null puts it back. */
  setEyepiece(near: number | null): void {
    if (near === this.eyepiece) return;
    this.eyepiece = near;
    this.updateProjection();
  }

  /** How far the camera has transitioned from overview (0) to street level (1). */
  getCloseness(): number {
    return this.closeness;
  }

  /** Modulates scene fog density for weather (0..1), softened automatically while indoors. */
  setWeatherFog(density: number, indoors = false): void {
    const d = Math.min(1, Math.max(0, density));
    if (Math.abs(d - this.weatherFogDensity) < 0.002 && indoors === this.weatherIndoors) return;
    this.weatherFogDensity = d;
    this.weatherIndoors = indoors;
    this.updateProjection();
  }

  /** How far anything can be seen through the haze at street level; Infinity otherwise. */
  getDrawDistance(): number {
    return this.closeness >= 1 && this.isPerspective() ? this.fog.far : Infinity;
  }

  /**
   * A perspective view from just behind a car, with a near plane to match. With `from`, the
   * camera glides there from that pose (or back up out of it) instead of cutting.
   */
  setCloseUp(closeUp: boolean, from?: CameraPose): void {
    this.closeUp = closeUp;
    if (closeUp) this.perspective = true;
    if (from) {
      this.glide = {
        from: { position: from.position.clone(), quaternion: from.quaternion.clone() },
        closeFrom: this.closeness, elapsed: 0, duration: closeUp ? GLIDE_DOWN : GLIDE_UP,
      };
      this.glideClock = performance.now();
    } else {
      this.glide = null;
      this.closeness = closeUp ? 1 : 0;
    }
    this.updateProjection();
  }

  /** Whether the camera is gliding between the overview and the street. */
  isGliding(): boolean {
    return !!this.glide;
  }

  getFrustumSize(): number {
    return this.frustumSize;
  }

  setFrustumSize(size: number): void {
    this.frustumSize = size;
    this.updateProjection();
  }

  /** Layer 1 is drawn by day and layer 2 by night. */
  setDayNight(isNight: boolean): void {
    for (const camera of [this.orthographic, this.perspectiveCamera]) {
      camera.layers.enable(0);
      camera.layers.enable(isNight ? 2 : 1);
      camera.layers.disable(isNight ? 1 : 2);
    }
  }

  /**
   * A square picture of the scene in perspective, off screen: the middle of the player's view,
   * or for an orthographic view the same ground from `overview`. `prepare` runs just before it
   * is drawn, to choose what this camera sees.
   */
  photograph(size: number, overview: CameraPose, prepare: (camera: THREE.PerspectiveCamera) => void): HTMLCanvasElement {
    const camera = new THREE.PerspectiveCamera().copy(this.perspectiveCamera);
    if (!this.isPerspective()) {
      camera.position.copy(overview.position);
      camera.quaternion.copy(overview.quaternion);
    }
    camera.aspect = 1;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const target = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false });
    const pixels = new Uint8Array(size * size * 4);
    const fog = this.scene.fog;
    try {
      this.scene.fog = this.fog;
      this.post.setSize(size, size);
      prepare(camera);
      this.post.render(this.scene, camera, target);
      this.renderer.readRenderTargetPixels(target, 0, 0, size, size, pixels);
    } finally {
      this.scene.fog = fog;
      this.sizeScene();
      target.dispose();
    }
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No canvas to put the picture on');
    const image = ctx.createImageData(size, size);
    // WebGL's rows run from the bottom up.
    const row = size * 4;
    for (let y = 0; y < size; y++) image.data.set(pixels.subarray((size - 1 - y) * row, (size - y) * row), y * row);
    for (let i = 3; i < image.data.length; i += 4) image.data[i] = 255;
    ctx.putImageData(image, 0, 0);
    return canvas;
  }

  render(): void {
    if (this.adaptive) this.setResolutionScale(this.adaptive.frame(performance.now() / 1000));
    const camera = this.camera;
    const glide = this.glide;
    let e = 1;
    if (glide) {
      const now = performance.now();
      // A stalled frame (a town loading) moves the glide on by no more than a tenth of a second.
      glide.elapsed += Math.min(0.1, (now - this.glideClock) / 1000);
      this.glideClock = now;
      const t = Math.min(1, glide.elapsed / glide.duration);
      e = easeInOut(t);
      this.closeness = THREE.MathUtils.lerp(glide.closeFrom, this.closeUp ? 1 : 0, e);
      if (t >= 1) {
        this.glide = null;
        this.updateProjection();
      } else {
        this.updateProjection();
        // Drawn part way there; the camera is put back after, for the controllers to carry on from.
        this.heldPose.position.copy(camera.position);
        this.heldPose.quaternion.copy(camera.quaternion);
        camera.position.lerpVectors(glide.from.position, this.heldPose.position, e);
        camera.quaternion.slerpQuaternions(glide.from.quaternion, this.heldPose.quaternion, e);
        camera.updateMatrixWorld();
      }
    }
    const street = this.streetLook && this.closeness > 0.5 && this.isPerspective();
    streetDetail.value = street ? 1 : 0;
    this.post.ambientOcclusion = street;
    // The camera the frame was placed with: an orthographic view the glide ends in is placed from the next frame.
    this.post.render(this.scene, camera);
    if (e < 1) {
      camera.position.copy(this.heldPose.position);
      camera.quaternion.copy(this.heldPose.quaternion);
      camera.updateMatrixWorld();
    }
  }
}
