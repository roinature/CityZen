import * as THREE from 'three';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

/**
 * The picture after the scene is drawn. The scene goes into a half-float
 * buffer, so lit windows and headlights can be brighter than white; the glow
 * feeds on exactly those. Then one pass adds the glow, tone maps (ACES, with the
 * renderer's exposure), and grades: a touch more contrast and colour, warm
 * lights and cool shadows, darker corners, and fine grain against banding in
 * skies and night gradients. A last pass smooths the edges (FXAA) on the way to
 * the screen: far cheaper than multisampling a half-float buffer, which costs
 * memory and bandwidth for every sample of every pixel.
 *
 * The glow: the bright parts at half size, halved again and again (each step a
 * wider, softer copy), then added back together on the way up. Adapted from
 * manhattan-free-roam (MIT, see THIRD_PARTY_NOTICES.md).
 *
 * At street level (ambientOcclusion) the scene also darkens where surfaces
 * meet and in what is tucked under or behind something: kerbs, the ground under
 * cars, window and door recesses. It is worked out from the depth buffer alone,
 * at half size, then smoothed without blurring across edges (see AO, AO_BLUR).
 *
 * With effects off the scene is only tone mapped and smoothed.
 */

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }`;

/** How many times the bright parts are halved, and how much of each size goes into the glow. */
const LEVELS = 7;
const WEIGHTS = [0, 0.5, 0.4, 0.4, 0.4, 0.5, 0.5];

// What is brighter than the threshold, at half size. Each of the four pixels is
// judged on its own, so a single bright lamp is not lost among dark neighbours.
const BRIGHT = /* glsl */ `
  uniform sampler2D tMap;
  uniform vec2 uTexel;
  uniform float uThreshold, uKnee;
  varying vec2 vUv;
  vec3 bright(vec2 at) {
    vec3 c = max(texture2D(tMap, at).rgb, 0.0);
    return c * smoothstep(uThreshold, uThreshold + uKnee, dot(c, vec3(0.2126, 0.7152, 0.0722)));
  }
  void main() {
    vec2 o = uTexel * 0.5;
    vec3 c = bright(vUv + vec2(-o.x, -o.y)) + bright(vUv + vec2(o.x, -o.y))
      + bright(vUv + vec2(-o.x, o.y)) + bright(vUv + o);
    gl_FragColor = vec4(min(c * 0.25, vec3(16.0)), 1.0);
  }`;

// To half size through a wide, soft, thirteen-tap filter, so nothing flickers as it moves.
const SHRINK = /* glsl */ `
  uniform sampler2D tMap;
  uniform vec2 uTexel;
  varying vec2 vUv;
  vec3 at(float x, float y) { return texture2D(tMap, vUv + vec2(x, y) * uTexel).rgb; }
  void main() {
    vec3 c = at(0.0, 0.0) * 0.125;
    c += (at(-1.0, -1.0) + at(1.0, -1.0) + at(-1.0, 1.0) + at(1.0, 1.0)) * 0.125;
    c += (at(-2.0, 0.0) + at(2.0, 0.0) + at(0.0, -2.0) + at(0.0, 2.0)) * 0.0625;
    c += (at(-2.0, -2.0) + at(2.0, -2.0) + at(-2.0, 2.0) + at(2.0, 2.0)) * 0.03125;
    gl_FragColor = vec4(c, 1.0);
  }`;

// Back up one size, smoothly, laid over what is already there (of which uKeep is kept: see the blending).
const GROW = /* glsl */ `
  uniform sampler2D tMap;
  uniform vec2 uTexel;
  uniform float uGain, uKeep;
  varying vec2 vUv;
  vec3 at(float x, float y) { return texture2D(tMap, vUv + vec2(x, y) * uTexel).rgb; }
  void main() {
    vec3 c = at(0.0, 0.0) * 0.25;
    c += (at(-1.0, 0.0) + at(1.0, 0.0) + at(0.0, -1.0) + at(0.0, 1.0)) * 0.125;
    c += (at(-1.0, -1.0) + at(1.0, -1.0) + at(-1.0, 1.0) + at(1.0, 1.0)) * 0.0625;
    gl_FragColor = vec4(c * uGain, uKeep);
  }`;

// How open each pixel is to the sky, 1 open .. 0 shut in, from depth only: eight
// points around it on a turning spiral (turned differently each pixel,
// the blur below evens it out), each counting against it as far as it stands
// above the pixel's surface and near it. Fades out with distance, where the
// haze takes over and the effect would be too fine to see. Its distance goes out
// alongside (green), so the blur need not read the depth buffer again.
const AO = /* glsl */ `
  uniform sampler2D tDepth;
  uniform mat4 uProj, uInvProj;
  uniform vec2 uTexel;
  uniform float uRadius, uFade, uStrength;
  varying vec2 vUv;
  vec3 viewAt(vec2 uv) {
    vec4 p = uInvProj * vec4(vec3(uv, texture2D(tDepth, uv).r) * 2.0 - 1.0, 1.0);
    return p.xyz / p.w;
  }
  void main() {
    if (texture2D(tDepth, vUv).r >= 1.0) { gl_FragColor = vec4(1.0, 1e4, 0.0, 1.0); return; }
    vec3 p = viewAt(vUv);
    // the surface's normal, from whichever neighbour on each side is on the same surface
    vec2 tx = vec2(uTexel.x, 0.0), ty = vec2(0.0, uTexel.y);
    vec3 r = viewAt(vUv + tx) - p, l = p - viewAt(vUv - tx);
    vec3 u = viewAt(vUv + ty) - p, d = p - viewAt(vUv - ty);
    vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
    if (dot(n, p) > 0.0) n = -n;
    vec2 reach = vec2(uProj[0][0], uProj[1][1]) * 0.5 * uRadius / -p.z;
    float fade = 1.0 - smoothstep(uFade * 0.6, uFade, -p.z);
    if (reach.y < uTexel.y || fade <= 0.0) { gl_FragColor = vec4(1.0, -p.z, 0.0, 1.0); return; }
    reach = min(reach, vec2(0.12));
    float turn = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float shut = 0.0;
    const int SAMPLES = 8;
    for (int i = 0; i < SAMPLES; i++) {
      float t = (float(i) + 0.5) / float(SAMPLES);
      float a = turn + t * 6.2832 * 2.0;
      vec3 v = viewAt(vUv + vec2(cos(a), sin(a)) * reach * t) - p;
      float len = length(v);
      shut += max(dot(n, v) / max(len, 1e-4) - 0.1, 0.0) * (1.0 - smoothstep(uRadius * 0.5, uRadius, len));
    }
    float ao = clamp(1.0 - uStrength * shut / float(SAMPLES), 0.0, 1.0);
    gl_FragColor = vec4(mix(1.0, ao, fade), -p.z, 0.0, 1.0);
  }`;

// Seven taps along one axis, each weighed by how near its distance is to this pixel's, so shade does not bleed across edges.
const AO_BLUR = /* glsl */ `
  uniform sampler2D tAo;
  uniform vec2 uStep;
  varying vec2 vUv;
  void main() {
    vec2 here = texture2D(tAo, vUv).rg;
    float sum = 0.0, weight = 0.0;
    for (int i = -3; i <= 3; i++) {
      vec2 there = texture2D(tAo, vUv + uStep * float(i)).rg;
      float w = exp(-abs(there.g - here.g) / (0.02 * here.g)) * (1.0 - abs(float(i)) / 4.0);
      sum += there.r * w;
      weight += w;
    }
    gl_FragColor = vec4(sum / weight, here.g, 0.0, 1.0);
  }`;

// The finished picture, in display colours, for the edge smoothing to read.
// three tone maps only what is drawn to the screen, so this pass calls its ACES
// itself (the renderer's toneMappingExposure still applies); the grade after it
// works on display colours.
const FINISH = /* glsl */ `
  #include <tonemapping_pars_fragment>
  uniform sampler2D tScene, tGlow, tAo;
  uniform float uStrength, uGrade, uNight, uTime, uAspect, uAo;
  varying vec2 vUv;
  void main() {
    vec3 c = max(texture2D(tScene, vUv).rgb, 0.0);
    if (uAo > 0.0) c *= texture2D(tAo, vUv).r;
    c += texture2D(tGlow, vUv).rgb * uStrength;
    c = clamp(sRGBTransferOETF(vec4(ACESFilmicToneMapping(c), 1.0)).rgb, 0.0, 1.0);
    if (uGrade > 0.0) {
      vec3 graded = c;
      // a little more colour, and a gentle S-curve for contrast
      float l = dot(graded, vec3(0.2126, 0.7152, 0.0722));
      graded = clamp(mix(vec3(l), graded, 1.08), 0.0, 1.0);
      graded = mix(graded, graded * graded * (3.0 - 2.0 * graded), 0.16);
      // warm the lights, cool the shadows (crisp late-afternoon urban contrast)
      vec3 cool = mix(vec3(0.955, 0.98, 1.055), vec3(0.96, 0.985, 1.06), uNight);
      graded *= mix(cool, vec3(1.035, 1.005, 0.96), smoothstep(0.12, 0.72, l));
      // the corners fall off a little, as through a lens
      vec2 d = (vUv - 0.5) * vec2(uAspect, 1.0);
      graded *= 1.0 - (0.16 + 0.1 * uNight) * smoothstep(0.4, 1.1, length(d));
      // fine grain hides banding
      float g = fract(sin(dot(vUv * 1000.0 + fract(uTime) * 61.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      graded += g * 0.008;
      c = mix(c, graded, uGrade);
    }
    gl_FragColor = vec4(c, 1.0);
  }`;

export class PostProcessing {
  /** Glow, grade, vignette and grain. Off: only antialiasing and tone mapping. */
  enabled = true;
  /** Shade where surfaces meet (see AO): for the street-level view. Drawn only through a perspective camera. */
  ambientOcclusion = false;

  private size = new THREE.Vector2();
  private sceneTarget: THREE.WebGLRenderTarget | null = null;
  /** The finished picture in display colours, before its edges are smoothed. */
  private finished: THREE.WebGLRenderTarget | null = null;
  private levels: THREE.WebGLRenderTarget[] = [];
  /** Ambient occlusion at half size, and the same after its first blur. */
  private aoTargets: THREE.WebGLRenderTarget[] = [];
  private night = 0;

  private quad: THREE.Mesh;
  private quadScene = new THREE.Scene();
  private quadCamera = new THREE.Camera();
  private bright: THREE.ShaderMaterial;
  private shrink: THREE.ShaderMaterial;
  private grow: THREE.ShaderMaterial;
  private finish: THREE.ShaderMaterial;
  private smooth: THREE.ShaderMaterial;
  private ao: THREE.ShaderMaterial;
  private aoBlur: THREE.ShaderMaterial;

  constructor(private renderer: THREE.WebGLRenderer) {
    const material = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, options: THREE.ShaderMaterialParameters = {}) =>
      new THREE.ShaderMaterial({
        vertexShader: VERTEX, fragmentShader, uniforms,
        depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending, ...options,
      });
    const texel = () => ({ value: new THREE.Vector2() });
    this.bright = material(BRIGHT, { tMap: { value: null }, uTexel: texel(), uThreshold: { value: 1 }, uKnee: { value: 0.2 } });
    this.shrink = material(SHRINK, { tMap: { value: null }, uTexel: texel() });
    // what is drawn + what was there × the alpha that is drawn
    this.grow = material(GROW, { tMap: { value: null }, uTexel: texel(), uGain: { value: 1 }, uKeep: { value: 1 } }, {
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    this.finish = material(FINISH, {
      tScene: { value: null }, tGlow: { value: null }, tAo: { value: null }, uAo: { value: 0 },
      uStrength: { value: 0 }, uGrade: { value: 1 }, uNight: { value: 0 }, uTime: { value: 0 }, uAspect: { value: 1 },
    });
    this.smooth = material(FXAAShader.fragmentShader, { tDiffuse: { value: null }, resolution: texel() });
    this.ao = material(AO, {
      tDepth: { value: null }, uProj: { value: new THREE.Matrix4() }, uInvProj: { value: new THREE.Matrix4() }, uTexel: texel(),
      // A metre or so around each point; gone by where the street-level haze begins.
      uRadius: { value: 0.1 }, uFade: { value: 30 }, uStrength: { value: 4 },
    });
    this.aoBlur = material(AO_BLUR, { tAo: { value: null }, uStep: texel() });

    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.finish);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  /** Size to draw the scene at, in real pixels. The canvas may be larger: the picture is stretched to fill it. */
  setSize(width: number, height: number): void {
    width = Math.max(2, Math.round(width));
    height = Math.max(2, Math.round(height));
    if (this.sceneTarget && width === this.size.x && height === this.size.y) return;
    this.size.set(width, height);
    this.dispose();
    this.sceneTarget = this.sceneTargetFor(false);
    const half = (n: number) => Math.max(1, Math.round(n / 2));
    // Shade and distance, so half float.
    for (let i = 0; i < 2; i++) this.aoTargets.push(new THREE.WebGLRenderTarget(half(width), half(height), { type: THREE.HalfFloatType, depthBuffer: false }));
    this.finished = new THREE.WebGLRenderTarget(width, height, { depthBuffer: false });
    for (let i = 0, w = width, h = height; i < LEVELS; i++) {
      w = Math.max(1, Math.round(w / 2));
      h = Math.max(1, Math.round(h / 2));
      this.levels.push(new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false }));
    }
  }

  /**
   * The buffer the scene is drawn into. Its depth is kept as a texture only
   * while the ambient occlusion reads it: on tiled GPUs (Apple's, phones') a depth
   * buffer nothing reads after the frame never leaves the chip, and one that is
   * read has to be written out to memory every frame.
   */
  private sceneTargetFor(depth: boolean): THREE.WebGLRenderTarget {
    const { x, y } = this.size;
    return new THREE.WebGLRenderTarget(x, y, {
      type: THREE.HalfFloatType, depthBuffer: true,
      // full float, as the street-level camera sees from 3 cm to kilometres (left out, not
      // undefined, when there is none: three's setter would trip over undefined)
      ...(depth ? { depthTexture: new THREE.DepthTexture(x, y, THREE.FloatType) } : {}),
    });
  }

  /** 0 by day .. 1 by night: the glow is gentle by day and generous at night. */
  setNight(night: number): void {
    this.night = night;
  }

  /** Draws to the screen, or into `output`: a target the size set by setSize. */
  render(scene: THREE.Scene, camera: THREE.Camera, output: THREE.WebGLRenderTarget | null = null): void {
    const { renderer } = this;
    if (!this.sceneTarget) {
      renderer.getDrawingBufferSize(this.size);
      this.setSize(this.size.x, this.size.y);
    }
    const ao = this.ambientOcclusion && camera instanceof THREE.PerspectiveCamera;
    if (!!this.sceneTarget!.depthTexture !== ao) {
      this.sceneTarget!.depthTexture?.dispose();
      this.sceneTarget!.dispose();
      this.sceneTarget = this.sceneTargetFor(ao);
    }
    const sceneTarget = this.sceneTarget!;
    renderer.setRenderTarget(sceneTarget);
    renderer.render(scene, camera);

    // The passes below each replace or add to all of their target, so nothing is cleared first.
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    try {
      const glow = this.enabled;
      if (glow) this.renderGlow(sceneTarget.texture);
      if (ao) this.renderAo(sceneTarget.depthTexture!, camera);
      const u = this.finish.uniforms;
      u.uAo.value = ao ? 1 : 0;
      u.tAo.value = this.aoTargets[0].texture;
      u.tScene.value = sceneTarget.texture;
      u.tGlow.value = this.levels[0].texture;
      u.uStrength.value = glow ? 0.16 + 0.18 * this.night : 0;
      u.uGrade.value = glow ? 1 : 0;
      u.uNight.value = this.night;
      u.uTime.value = (performance.now() / 1000) % 1000;
      u.uAspect.value = this.size.x / this.size.y;
      this.pass(this.finish, this.finished);
      const s = this.smooth.uniforms;
      s.tDiffuse.value = this.finished!.texture;
      s.resolution.value.set(1 / this.size.x, 1 / this.size.y);
      this.pass(this.smooth, output);
    } finally {
      renderer.autoClear = autoClear;
      renderer.setRenderTarget(null);
    }
  }

  dispose(): void {
    this.sceneTarget?.depthTexture?.dispose();
    this.sceneTarget?.dispose();
    this.finished?.dispose();
    for (const target of [...this.levels, ...this.aoTargets]) target.dispose();
    this.sceneTarget = null;
    this.finished = null;
    this.levels = [];
    this.aoTargets = [];
  }

  private renderAo(depth: THREE.Texture, camera: THREE.PerspectiveCamera): void {
    const [shade, across] = this.aoTargets;
    const a = this.ao.uniforms;
    a.tDepth.value = depth;
    a.uProj.value.copy(camera.projectionMatrix);
    a.uInvProj.value.copy(camera.projectionMatrixInverse);
    a.uTexel.value.set(1 / shade.width, 1 / shade.height);
    this.pass(this.ao, shade);
    const b = this.aoBlur.uniforms;
    b.tAo.value = shade.texture;
    b.uStep.value.set(1 / shade.width, 0);
    this.pass(this.aoBlur, across);
    b.tAo.value = across.texture;
    b.uStep.value.set(0, 1 / shade.height);
    this.pass(this.aoBlur, shade);
  }

  private renderGlow(scene: THREE.Texture): void {
    const { levels } = this;
    const b = this.bright.uniforms;
    b.tMap.value = scene;
    b.uTexel.value.set(1 / this.size.x, 1 / this.size.y);
    // By day only sun on pale roofs and glass; at night lamps, headlights and bright highlights.
    b.uThreshold.value = 0.95 - 0.28 * this.night;
    b.uKnee.value = 0.25 - 0.05 * this.night;
    this.pass(this.bright, levels[0]);

    for (let i = 1; i < LEVELS; i++) {
      this.shrink.uniforms.tMap.value = levels[i - 1].texture;
      this.shrink.uniforms.uTexel.value.set(1 / levels[i - 1].width, 1 / levels[i - 1].height);
      this.pass(this.shrink, levels[i]);
    }
    for (let i = LEVELS - 2; i >= 0; i--) {
      const g = this.grow.uniforms;
      g.tMap.value = levels[i + 1].texture;
      g.uTexel.value.set(1 / levels[i + 1].width, 1 / levels[i + 1].height);
      g.uGain.value = i === LEVELS - 2 ? WEIGHTS[LEVELS - 1] : 1;
      g.uKeep.value = WEIGHTS[i];
      this.pass(this.grow, levels[i]);
    }
  }

  private pass(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quadScene, this.quadCamera);
  }
}
