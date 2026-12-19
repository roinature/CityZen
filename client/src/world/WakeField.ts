import * as THREE from 'three';

/*
 * What boats do to the water round them: bow waves, the V of the wake, churned
 * white water and the foam trail it leaves. Ported from the offshore study of
 * WateryJS (https://github.com/MaxLiebscher/WateryJS, MIT): its contact field
 * (a damped wave equation carrying films of foam and entrained air), steady bow
 * wave and Kelvin wedge.
 *
 * The original steps one hull on the CPU. Here the field is a square of sea
 * that follows the camera, stepped on the GPU, and any hull in it stirs the
 * same water, so wakes cross and wash against the shore. Its content stays put
 * in the world: the square moves by whole texels.
 *
 * Two textures come out of it. The state is (height, its rate, foam, air); the
 * picture is (height, foam, air, shade by a hull), the steady waves laid over
 * the state, and is what the sea samples. Lengths and heights are in cells.
 */

/** A vessel stirring the water this frame; `v` is its forward speed in cells per second. */
export interface WakeHull {
  id: number;
  x: number;
  z: number;
  yaw: number;
  halfLength: number;
  halfBeam: number;
  v: number;
}

const MAX_HULLS = 12;
/** A hull that moved further than this in one frame was put there, not sailed. */
const JUMP = 1;
const MAX_STEP = 1 / 50;
const MAX_STEPS = 5;

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main(){
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const HULLS = /* glsl */ `
  #define MAX_HULLS ${MAX_HULLS}
  uniform int  uHullCount;
  uniform vec4 uHull[MAX_HULLS];      // x, z, forward x, forward z
  uniform vec4 uHullSize[MAX_HULLS];  // half length, half beam, speed, curvature of the track

  // Position in a hull's frame: x ahead of midships, y to starboard.
  vec2 hullFrame(vec4 hull, vec2 p){
    vec2 d = p - hull.xy;
    return vec2(dot(d, hull.zw), dot(d, vec2(-hull.w, hull.z)));
  }
  // Half breadth at the waterline: full aft, drawn in to a sharp stem.
  float halfBreadth(float x, vec2 size){
    float u = clamp((x / size.x + 0.1) / 1.1, 0.0, 1.0);
    return size.y * sqrt(max(0.0, 1.0 - pow(u, 2.4)));
  }
`;

const STEP = /* glsl */ `
  precision highp float;
  uniform sampler2D uState;
  uniform sampler2D uCells;
  uniform vec2 uCellsOrigin;
  uniform vec2 uCellsSize;
  uniform vec2 uOrigin;     // world corner of the square
  uniform float uTexel;     // cells per texel
  uniform ivec2 uShift;     // texels the square moved since the last step
  uniform float uDt;
  uniform vec4 uHullWas[MAX_HULLS_N];
  ${HULLS}

  const float WAVE_SPEED = 0.42;
  const float DAMPING = 0.34;
  const float FOAM_LIFE = 6.5;
  const float AIR_LIFE = 3.2;

  vec4 stateAt(ivec2 t){
    t += uShift;
    ivec2 n = textureSize(uState, 0);
    if (t.x < 0 || t.y < 0 || t.x >= n.x || t.y >= n.y) return vec4(0.0);
    return texelFetch(uState, t, 0);
  }
  bool land(vec2 p){
    return texture2D(uCells, (p - uCellsOrigin) / uCellsSize).r < 0.5;
  }
  // Share of a point the hull covers, softened over a texel or so.
  float footprint(vec4 hull, vec2 size, vec2 p){
    vec2 l = hullFrame(hull, p);
    float soft = max(uTexel * 1.2, size.y * 0.25);
    float side = halfBreadth(l.x, size) - abs(l.y);
    return smoothstep(-soft, soft, side) * smoothstep(-soft, soft, size.x - abs(l.x));
  }

  void main(){
    ivec2 t = ivec2(gl_FragCoord.xy);
    vec2 p = uOrigin + gl_FragCoord.xy * uTexel;
    vec4 cell = texture2D(uCells, (p - uCellsOrigin) / uCellsSize);
    if (cell.r < 0.5) { gl_FragColor = vec4(0.0); return; }
    bool shore = cell.r < 1.0;

    vec4 c = stateAt(t);
    // Waves bounce off the land: a dry neighbour answers with our own height.
    vec4 l = shore && land(p - vec2(uTexel, 0.0)) ? c : stateAt(t - ivec2(1, 0));
    vec4 r = shore && land(p + vec2(uTexel, 0.0)) ? c : stateAt(t + ivec2(1, 0));
    vec4 d = shore && land(p - vec2(0.0, uTexel)) ? c : stateAt(t - ivec2(0, 1));
    vec4 u = shore && land(p + vec2(0.0, uTexel)) ? c : stateAt(t + ivec2(0, 1));
    vec4 lap = l + r + d + u - 4.0 * c;

    // The rim swallows waves instead of throwing them back.
    vec2 edge = min(vUvEdge, 1.0 - vUvEdge);
    float sponge = 3.2 * pow(1.0 - smoothstep(0.0, 0.09, min(edge.x, edge.y)), 2.0);

    float k = WAVE_SPEED / uTexel;
    float rate = c.y + uDt * (k * k * lap.x - (DAMPING + sponge) * c.y) + 0.06 * lap.y;
    float height = (c.x + uDt * rate) * (1.0 - uDt * sponge * 0.5);
    float foam = c.z + 0.035 * lap.z;
    float air = c.w + 0.06 * lap.w;

    for (int i = 0; i < MAX_HULLS; i++){
      if (i >= uHullCount) break;
      vec4 size = uHullSize[i];
      vec2 q = hullFrame(uHull[i], p);
      if (abs(q.x) > size.x * 1.5 + 0.1 || abs(q.y) > size.y * 2.0 + 0.15) continue;
      // Water the hull moves into is pushed up, and drops in behind it.
      float draft = size.y * 0.24;
      height += draft * (footprint(uHull[i], size.xy, p) - footprint(uHullWas[i], size.xy, p));

      float speed = abs(size.z);
      float go = smoothstep(0.1, 1.1, speed);
      float skin = max(uTexel * 1.5, size.y * 0.22);
      float out_ = abs(q.y) - halfBreadth(q.x, size.xy);
      // White water shouldered aside along the entrance, thinning towards midships.
      float bow = exp(-pow(out_ / skin, 2.0)) * smoothstep(-0.25, 0.75, q.x / size.x)
                * smoothstep(size.x * 1.04 + skin, size.x, q.x);
      // Turbulent water closing in behind the transom, and the churn of the screws.
      float aft = -q.x - size.x;
      float wash = smoothstep(-skin, skin, aft) * smoothstep(size.y * 1.6 + skin, 0.0, aft)
                 * smoothstep(size.y * 1.05, size.y * 0.45, abs(q.y));
      // The film fills towards a level rather than piling up, at a pace set by
      // how fast the hull passes: the patches between its threads stay open.
      float fill = 1.0 - exp(-uDt * (1.5 + 5.0 * speed / (size.y * 2.0)));
      float film = go * max(bow * 0.78, wash * 0.8) * (1.0 + 0.25 * smoothstep(1.2, 3.0, speed));
      foam += max(film - foam, 0.0) * fill;
      air  += max(go * max(bow * 0.45, wash * 1.1) - air, 0.0) * fill;
    }

    foam = min(foam, 1.0) * exp(-uDt / FOAM_LIFE);
    air  = min(air, 1.6) * exp(-uDt / AIR_LIFE);
    float range = 0.12;
    gl_FragColor = vec4(clamp(height, -range, range), rate, max(foam, 0.0), max(air, 0.0));
  }
`
  .replaceAll('MAX_HULLS_N', String(MAX_HULLS))
  .replaceAll('vUvEdge', '(gl_FragCoord.xy / vec2(textureSize(uState, 0)))');

const PICTURE = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D uState;
  uniform vec2 uOrigin;
  uniform float uSpan;
  ${HULLS}

  // One diverging arm of the Kelvin wedge: (height, foam, envelope). \`r\` is
  // astern of the shoulder and outwards, in hull lengths over 28.
  vec3 arm(vec2 r, float k){
    vec2 dir = vec2(0.9428, 0.3333);             // 19.47 degrees, whatever the speed
    float a = dot(r, dir);
    float c = dot(r, vec2(-dir.y, dir.x));
    float w = 0.9 + 0.11 * max(a, 0.0);
    float env = exp(-(c * c) / (w * w)) * smoothstep(-1.0, 4.0, a)
              * exp(-max(a, 0.0) / 52.0) / sqrt(1.0 + 0.12 * max(a, 0.0));
    float ph = k * 3.0 * dot(r, vec2(0.5774, 0.8165));
    float crest = smoothstep(0.2, 0.95, cos(ph) * 0.5 + 0.5);
    return vec3(env * cos(ph), env * crest * exp(-max(a, 0.0) / 30.0), env);
  }

  void main(){
    vec4 s = texture2D(uState, vUv);
    vec2 p = uOrigin + vUv * uSpan;
    float height = s.x, foam = s.z, air = s.w, shade = 0.0;

    for (int i = 0; i < MAX_HULLS; i++){
      if (i >= uHullCount) break;
      vec4 size = uHullSize[i];
      vec2 q = hullFrame(uHull[i], p);
      float len = size.x * 2.0;
      if (q.x > len * 1.2 || q.x < -len * 5.0) continue;

      float out_ = max(abs(q.y) - halfBreadth(clamp(q.x, -size.x, size.x), size.xy), 0.0);
      float off = length(vec2(out_, max(abs(q.x) - size.x, 0.0)));
      shade = max(shade, exp(-off / (size.y * 0.55)));

      float speed = max(size.z, 0.0);
      float go = smoothstep(0.08, 0.5, speed);
      if (go <= 0.0) continue;

      // Work in the original's metres, where a hull is 28 long.
      float m = len / 28.0;
      // Waves that keep up with the hull: longer the faster it goes.
      float wave = clamp(0.62 * speed * speed, 0.4, len * 1.6);
      float k = 6.2831853 / wave * m;
      float tall = 0.03 * wave;

      // Bend the wedge along the track of a turning hull.
      float astern = max(size.x - q.x, 0.0);
      float side = q.y + size.w * astern * astern * 0.5;
      float straight = exp(-abs(size.w) * astern * 0.9);
      vec2 r = vec2(size.x - q.x, 0.0) / m;
      float shoulder = size.y * 0.35;
      vec3 a1 = arm(vec2(r.x, (side - shoulder) / m), k);
      vec3 a2 = arm(vec2(r.x, (-side - shoulder) / m), k);
      float al = r.x;
      float lat = abs(side) / m;
      float inside = smoothstep(0.0, 6.0, al) * (1.0 - smoothstep(0.3, 0.36, lat / max(al, 0.001))) * exp(-max(al, 0.0) / 40.0);
      float across = 0.6 * inside * cos(k * al) / sqrt(1.0 + 0.1 * max(al, 0.0));
      height += tall * go * straight * (a1.x + a2.x + across);
      foam += (a1.y + a2.y) * 0.85 * go * straight;
      air += (a1.z + a2.z) * 0.2 * go * straight;

      // The crest piled up at the stem, the first trough along the side, the
      // hollow under the stern.
      float ahead = max(q.x - size.x, 0.0) / m;
      float behind = max(-size.x - q.x, 0.0) / m;
      float sideOff = out_ / m;
      float d = sqrt(sideOff * sideOff + ahead * ahead * 1.6);
      float bow = (1.05 * exp(-al / 4.5) + 0.42 * cos(k * al * 0.93 + 0.35) * exp(-al / 15.0)) * exp(-d / 2.3);
      float aft = (q.x + size.x) / m;
      float stern = -0.55 * exp(-aft * aft / 18.0) * exp(-sqrt(sideOff * sideOff + behind * behind * 0.4) / 3.2);
      height += min(tall * 1.6, size.y * 0.22) * go * (al < 0.0 ? exp(-ahead / 2.0) * exp(-sideOff / 2.3) * 1.43 : bow + stern);
    }

    // Nothing shows where the square ends.
    vec2 e = min(vUv, 1.0 - vUv);
    float edge = smoothstep(0.0, 0.07, min(e.x, e.y));
    gl_FragColor = vec4(height, min(foam, 1.6), min(air, 1.6), shade) * edge;
  }
`;

interface Pose { x: number; z: number; yaw: number }

export class WakeField {
  /** Cells the square spans, and texels across it. */
  readonly span: number;
  readonly texels: number;
  /** World corner of the square. */
  readonly origin = new THREE.Vector2();
  private states: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private picture: THREE.WebGLRenderTarget;
  private stepMaterial: THREE.ShaderMaterial;
  private pictureMaterial: THREE.ShaderMaterial;
  private quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private scene = new THREE.Scene();
  private camera = new THREE.Camera();
  private stirred = new Map<number, WakeHull>();
  private was = new Map<number, Pose>();
  private bend = new Map<number, number>();
  private corner: [number, number] | null = null;

  constructor(low = false) {
    this.span = low ? 20 : 24;
    this.texels = low ? 512 : 768;
    const target = () => new THREE.WebGLRenderTarget(this.texels, this.texels, {
      type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    });
    this.states = [target(), target()];
    this.picture = target();

    const vec4s = () => ({ value: Array.from({ length: MAX_HULLS }, () => new THREE.Vector4()) });
    const hulls = { uHullCount: { value: 0 }, uHull: vec4s(), uHullSize: vec4s() };
    const origin = { value: this.origin };
    const options = { vertexShader: VERTEX, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending };
    this.stepMaterial = new THREE.ShaderMaterial({
      ...options, fragmentShader: STEP,
      uniforms: {
        ...hulls, uHullWas: vec4s(), uOrigin: origin,
        uState: { value: null }, uCells: { value: null },
        uCellsOrigin: { value: new THREE.Vector2() }, uCellsSize: { value: new THREE.Vector2(1, 1) },
        uTexel: { value: this.span / this.texels }, uShift: { value: new THREE.Vector2() }, uDt: { value: 0 },
      },
    });
    this.pictureMaterial = new THREE.ShaderMaterial({
      ...options, fragmentShader: PICTURE,
      uniforms: { ...hulls, uOrigin: origin, uState: { value: null }, uSpan: { value: this.span } },
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.stepMaterial);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  /** What the sea samples: height, foam, air and shade. */
  get texture(): THREE.Texture {
    return this.picture.texture;
  }

  /** Adds a hull to the next update. */
  stir(hull: WakeHull): void {
    this.stirred.set(hull.id, hull);
  }

  /** Whether the water at a point is in the square, clear of its faded rim. */
  covers(x: number, z: number): boolean {
    if (!this.corner) return false;
    const margin = this.span * 0.07;
    const dx = x - this.origin.x, dz = z - this.origin.y;
    return dx > margin && dz > margin && dx < this.span - margin && dz < this.span - margin;
  }

  /** Still water again, for a new trip or another town. */
  reset(): void {
    this.corner = null;
    this.stirred.clear();
    this.was.clear();
    this.bend.clear();
  }

  /** Steps the water round (x, z). The cell map tells land from water (Ocean.setWater). */
  update(renderer: THREE.WebGLRenderer, dt: number, x: number, z: number,
    cells: { map: THREE.Texture; origin: THREE.Vector2; size: THREE.Vector2 }): void {
    const texel = this.span / this.texels;
    const fresh = !this.corner;
    const cx = Math.round((x - this.span / 2) / texel), cz = Math.round((z - this.span / 2) / texel);
    const shift = this.corner ? [cx - this.corner[0], cz - this.corner[1]] : [0, 0];
    this.corner = [cx, cz];
    this.origin.set(cx * texel, cz * texel);

    const hulls = [...this.stirred.values()]
      .map(hull => ({ hull, away: Math.hypot(hull.x - x, hull.z - z) - hull.halfLength }))
      .filter(h => h.away < this.span * 0.75)
      .sort((a, b) => a.away - b.away)
      .slice(0, MAX_HULLS)
      .map(h => h.hull);
    this.stirred.clear();

    const previousTarget = renderer.getRenderTarget();
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    try {
      if (fresh) {
        const colour = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
        renderer.setClearColor(0x000000, 0);
        for (const state of this.states) {
          renderer.setRenderTarget(state);
          renderer.clear(true, false, false);
        }
        renderer.setClearColor(colour, alpha);
      }

      const u = this.stepMaterial.uniforms;
      u.uCells.value = cells.map;
      u.uCellsOrigin.value.copy(cells.origin);
      u.uCellsSize.value.copy(cells.size);
      u.uHullCount.value = hulls.length;
      const steps = Math.min(MAX_STEPS, Math.max(1, Math.ceil(dt / MAX_STEP)));
      const from = hulls.map(hull => {
        const was = this.was.get(hull.id);
        return was && Math.hypot(was.x - hull.x, was.z - hull.z) < JUMP ? was : hull;
      });
      hulls.forEach((hull, i) => {
        // How tightly the track curves, eased so a twitch of the rudder doesn't whip the wedge.
        const turned = turn(from[i].yaw, hull.yaw);
        const run = Math.max(hull.v, 0.25) * Math.max(dt, 1e-3);
        const limit = 0.45 / hull.halfLength;
        const now = THREE.MathUtils.clamp(turned / run, -limit, limit);
        const before = this.bend.get(hull.id) ?? 0;
        const bend = before + (now - before) * (1 - Math.exp(-dt * 2.5));
        this.bend.set(hull.id, bend);
        u.uHullSize.value[i].set(hull.halfLength, hull.halfBeam, hull.v, bend);
      });
      u.uDt.value = Math.min(dt, MAX_STEPS * MAX_STEP) / steps;
      const place = (out: THREE.Vector4, a: Pose, b: Pose, t: number) => {
        const yaw = a.yaw + turn(a.yaw, b.yaw) * t;
        out.set(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, Math.cos(yaw), -Math.sin(yaw));
      };
      for (let s = 0; s < steps; s++) {
        u.uShift.value.set(s ? 0 : shift[0], s ? 0 : shift[1]);
        hulls.forEach((hull, i) => {
          place(u.uHullWas.value[i], from[i], hull, s / steps);
          place(u.uHull.value[i], from[i], hull, (s + 1) / steps);
        });
        u.uState.value = this.states[0].texture;
        this.pass(renderer, this.stepMaterial, this.states[1]);
        this.states.reverse();
      }

      this.pictureMaterial.uniforms.uState.value = this.states[0].texture;
      this.pass(renderer, this.pictureMaterial, this.picture);
    } finally {
      renderer.autoClear = autoClear;
      renderer.setRenderTarget(previousTarget);
    }

    this.was.clear();
    for (const { id, x, z, yaw } of hulls) this.was.set(id, { x, z, yaw });
    for (const id of this.bend.keys()) if (!this.was.has(id)) this.bend.delete(id);
  }

  private pass(renderer: THREE.WebGLRenderer, material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget): void {
    this.quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    for (const state of this.states) state.dispose();
    this.picture.dispose();
    this.stepMaterial.dispose();
    this.pictureMaterial.dispose();
    this.quad.geometry.dispose();
  }
}

/** Shortest way round from one heading to another. */
function turn(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}
