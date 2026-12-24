import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// The Forma source spans 120 × 84 metres, mapped to the airport's 10 × 7 tiles.
export const METRES_TO_TILES = 1 / 12;
/** Stands the airport's grass, runway and taxiways above the concrete slab RoadSurface lays on every service lot. */
export const AIRPORT_LIFT = 0.02;
/** The group of parked aircraft in an airport model, hidden while AirTraffic flies them. */
const PARKED = 'parked-aircraft';
/** The aircraft types: `airliner`, the original, and `jetliner`, a twin-jet with winglets. */
export type AircraftKind = 'airliner' | 'jetliner';
/**
 * The stands, in the airport's metres, whose boarding bridges are out from upgrade level `from` on (see
 * scripts/build-airport.mjs), and the type and paint of the plane at home on each.
 */
const STANDS: { x: number; z: number; livery: number; from: number; kind: AircraftKind }[] = [
  { x: -38, z: 1, livery: 0x2452b8, from: 0, kind: 'airliner' },
  { x: 0, z: 2.6, livery: 0xc23a22, from: 0, kind: 'jetliner' },
  { x: 38, z: 1, livery: 0x0f7a5c, from: 0, kind: 'airliner' },
  { x: 19, z: 1, livery: 0xd07a10, from: 1, kind: 'jetliner' },
  { x: -19, z: 1, livery: 0x6a35a0, from: 1, kind: 'airliner' },
];
/** How brightly windows are lit, 0 to 1; shared by every airport and plane. */
const night = { value: 0 };
const MAX_LEVEL = 3;
/** The airport's meshes, with the upgrade levels that show each. */
let site: { mesh: THREE.Mesh; from: number; to: number }[] = [];
/** The whole airport at each level, put together the first time one is needed. */
const templates = new Map<number, THREE.Group>();
/** In metres, nose to -z, wheels at y = 0: a `body`, and a `gear` hung from its top, one mesh. */
const aircraft = new Map<AircraftKind, THREE.Group>();
/** The catering truck that calls at parked planes: in metres, facing +x, wheels on the apron. */
let truck: THREE.Group | undefined;
let pending: Promise<void> | undefined;

export const hasAirport = (): boolean => site.length > 0;

export function loadAirport(): Promise<void> {
  if (hasAirport()) return Promise.resolve();
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const load = async (path: string) => {
      const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/${path}`);
      scene.updateMatrixWorld(true);
      return scene;
    };
    const [airport, plane, jet] = await Promise.all([load('airport/airport.glb'), load('airliner/airliner.glb'), load('jetliner/jetliner.glb')]);
    for (const model of [plane, jet]) {
      if (!model.getObjectByName('body') || !(model.getObjectByName('gear') instanceof THREE.Mesh)) throw new Error('Aircraft is missing a part');
    }
    const parts: typeof site = [], truckParts: THREE.Mesh[] = [];
    airport.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      if (Array.isArray(child.material)) throw new Error('Expected one material per airport part');
      const source = child.geometry;
      child.geometry = inMetres(source, child.matrixWorld);
      source.dispose();
      const levels = /^at(\d)to(\d)_/.exec(child.name);
      if (levels) parts.push({ mesh: child, from: Number(levels[1]), to: Number(levels[2]) });
      else if (child.name.startsWith('truck_')) truckParts.push(child);
      else throw new Error(`Unknown airport part ${child.name}`);
    });
    if (!parts.length || !truckParts.length) throw new Error('Airport is missing a part');
    // Moving things cast no shadow map shadow: see ShadowCache.
    truck = batchByMaterial(truckParts);
    for (const mesh of truck.children) mesh.castShadow = false;
    aircraft.set('airliner', plane).set('jetliner', jet);
    site = parts;
  }).catch(error => { pending = undefined; throw error; });
}

/** The file's positions and normals are packed into small integers: unpacked, so they can be moved and merged. */
function inMetres(source: THREE.BufferGeometry, matrix: THREE.Matrix4): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  for (const name of ['position', 'normal']) {
    const packed = source.getAttribute(name), values = new Float32Array(packed.count * 3);
    for (let i = 0; i < packed.count; i++) for (let k = 0; k < 3; k++) values[i * 3 + k] = packed.getComponent(i, k);
    geometry.setAttribute(name, new THREE.BufferAttribute(values, 3));
  }
  geometry.setIndex(source.index);
  return geometry.applyMatrix4(matrix);
}

/** The airport at an upgrade level, its planes at their gates. */
function templateFor(level: number): THREE.Group {
  const shown = THREE.MathUtils.clamp(Math.floor(level), 0, MAX_LEVEL);
  let template = templates.get(shown);
  if (template) return template;
  template = batchByMaterial(site.filter(({ from, to }) => shown >= from && shown <= to).map(({ mesh }) => mesh));
  const parked = new THREE.Group();
  parked.name = PARKED;
  for (const { model, gate } of createAircraft(shown)) {
    model.position.set(gate.x, 0, gate.z);
    model.traverse(child => { child.castShadow = true; });
    parked.add(model);
  }
  template.add(parked);
  templates.set(shown, template);
  return template;
}

/** One mesh per material. */
function batchByMaterial(parts: readonly THREE.Mesh[]): THREE.Group {
  const batches = new Map<THREE.Material, THREE.BufferGeometry[]>();
  for (const { material, geometry } of parts) {
    const key = material as THREE.Material;
    batches.set(key, [...batches.get(key) ?? [], geometry]);
  }
  const group = new THREE.Group();
  for (const [material, geometries] of batches) {
    const geometry = mergeGeometries(geometries);
    if (!geometry) throw new Error('Could not batch airport geometry');
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

/**
 * Repaint the airliner's blue tail and engines, and light its cabin windows at
 * night. The windows are found by where they are in the texture.
 */
function paint(material: THREE.Material, livery: number): void {
  material.userData.livery = livery;
  material.customProgramCacheKey = () => 'airliner';
  material.onBeforeCompile = shader => {
    shader.uniforms.livery = { value: new THREE.Color(livery) };
    shader.uniforms.cabinNight = night;
    shader.fragmentShader = 'uniform vec3 livery; uniform float cabinNight;\n' + shader.fragmentShader
      .replace('#include <map_fragment>', `
        #include <map_fragment>
        float painted = smoothstep(0.1, 0.35, diffuseColor.b - diffuseColor.r);
        float dark = 1. - smoothstep(0.1, 0.25, diffuseColor.r);
        float cabin = (1. - painted) * dark * step(0.35, vMapUv.x) * step(vMapUv.x, 0.82) * step(0.9, vMapUv.y) * step(vMapUv.y, 0.926);
        // The lighter blues of the engines and the tail's rings stay lighter.
        diffuseColor.rgb = mix(diffuseColor.rgb, livery * (1. + 4. * diffuseColor.r), painted);
      `)
      .replace('#include <emissivemap_fragment>', `
        #include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(1., 0.72, 0.38) * cabin * cabinNight;
      `);
  };
}

/** The colour each kind of lamp and window shines at night: the halls are bright, the tower's cab is kept dim to see out. */
const ROOM_LIGHT: Record<string, number> = {
  glass: 0xffc37a, cab_glass: 0x2f5a52, lamp_white: 0xfff0d0, lamp_blue: 0x3060ff, lamp_green: 0x20ff60, lamp_red: 0xff2818,
};

/** Light the airport's windows and lamps at night. */
function lightUp(material: THREE.MeshStandardMaterial): void {
  const light = new THREE.Color(ROOM_LIGHT[material.name]);
  material.customProgramCacheKey = () => 'airport-light';
  material.onBeforeCompile = shader => {
    shader.uniforms.roomLight = { value: light };
    shader.uniforms.airportNight = night;
    shader.fragmentShader = 'uniform vec3 roomLight; uniform float airportNight;\n' + shader.fragmentShader
      .replace('#include <emissivemap_fragment>', `
        #include <emissivemap_fragment>
        totalEmissiveRadiance += roomLight * airportNight * 0.8;
      `);
  };
}

/** What each paved surface adds to its plain colour; `p` is in metres: x along the runway, y towards it from the terminal. */
const WEAR: Record<string, string> = {
  // Rubber where wheels come down, in a track either side of the middle, and rolled in along the rest.
  runway: `
    float landing = smoothstep(17., 5., abs(abs(p.x) - 28.));
    float track = exp(-pow((abs(p.y - 30.) - 1.1) / .55, 2.));
    float streaks = .35 + .65 * grain(vec2(p.x * .12, p.y * 5.));
    wear *= 1. - .62 * landing * track * streaks - .16 * track * grain(vec2(p.x * .05, p.y * 2.));
    wear *= 1. - .25 * seam(p.x, 12.) * fine;`,
  // Level 2's pair: planes land on the outer one, and only roll along the inner.
  runway_twin: `
    float outer = step(30.15, p.y);
    float landing = smoothstep(17., 5., abs(abs(p.x) - 28.)) * outer;
    float track = exp(-pow((abs(p.y - mix(26., 34.3, outer)) - 1.1) / .5, 2.));
    float streaks = .35 + .65 * grain(vec2(p.x * .12, p.y * 5.));
    wear *= 1. - .62 * landing * track * streaks - .2 * track * grain(vec2(p.x * .05, p.y * 2.));
    wear *= 1. - .25 * seam(p.x, 12.) * fine;`,
  taxi: `
    float track = exp(-pow((abs(p.y - 18.5) - .9) / .5, 2.));
    wear *= 1. - .22 * track * (.5 + .5 * grain(vec2(p.x * .1, p.y * 4.)));
    wear *= 1. - .25 * seam(p.x, 8.) * fine;`,
  // Concrete slabs, each poured a shade apart, with oil under the engines at the stands.
  apron: `
    vec2 slab = floor(p / 5.5);
    wear *= .95 + .09 * hash(slab);
    wear *= 1. - .3 * max(seam(p.x, 5.5), seam(p.y, 5.5)) * fine;
    float bay = abs(p.x - clamp(round(p.x / 19.), -2., 2.) * 19.);
    float oil = exp(-pow((bay - 2.7) / .9, 2.) - pow((p.y - .5) / 2.2, 2.)) + .6 * exp(-pow(bay / .8, 2.) - pow((p.y + 3.5) / 1.6, 2.));
    wear *= 1. - .42 * oil * smoothstep(.3, .7, grain(p * .9));`,
};

/** Wear the paving in, and light the apron under its floodlights at night. */
function wearIn(material: THREE.MeshStandardMaterial): void {
  const { name } = material;
  material.customProgramCacheKey = () => `airport-${name}`;
  material.onBeforeCompile = shader => {
    shader.uniforms.airportNight = night;
    shader.vertexShader = 'varying vec2 sitePosition;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nsitePosition = position.xz;');
    shader.fragmentShader = `
      varying vec2 sitePosition; uniform float airportNight;
      float hash(vec2 p) { p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.31); }
      float grain(vec2 p) {
        vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      float seam(float at, float every) { float d = abs(fract(at / every + .5) - .5) * every; return 1. - smoothstep(.03, .03 + max(.04, fwidth(at)), d); }
    ` + shader.fragmentShader
      .replace('#include <color_fragment>', `
        #include <color_fragment>
        vec2 p = sitePosition;
        // Seams and grit are lost from far off, before they can shimmer.
        float fine = 1. - smoothstep(.1, .6, fwidth(p.x) + fwidth(p.y));
        float wear = .9 + .14 * grain(p * .16) + .08 * grain(p * .7) + .07 * (grain(p * 6.) - .5) * fine;
        ${WEAR[name]}
        diffuseColor.rgb *= wear;
      `)
      .replace('#include <emissivemap_fragment>', `
        #include <emissivemap_fragment>
        ${name === 'apron' ? `float pool = 0.;
        for (int i = 0; i < 4; i++) {
          vec2 d = (p - vec2(i == 0 ? -48. : i == 1 ? -28. : i == 2 ? 28. : 47.5, -11.)) / vec2(13., 11.);
          pool += exp(-dot(d, d));
        }
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .86, .62) * pool * airportNight * .55;` : ''}
      `);
  };
}

/** A catering truck, with materials of its own; the geometry is shared, so don't dispose it. */
export function createTruck(): THREE.Group | null {
  if (!truck) return null;
  const copy = truck.clone();
  for (const mesh of copy.children as THREE.Mesh[]) mesh.material = cloneMaterial(mesh.material as THREE.Material);
  return copy;
}

/** Clones a material; three leaves shader patches behind, so paint, wear and night lighting are put back on. */
function cloneMaterial(source: THREE.Material): THREE.Material {
  const material = source.clone();
  if (material.name in ROOM_LIGHT) lightUp(material as THREE.MeshStandardMaterial);
  if (material.name in WEAR) wearIn(material as THREE.MeshStandardMaterial);
  if (material.userData.livery !== undefined) paint(material, material.userData.livery);
  return material;
}

/** Light the terminals, towers and planes' cabins: 0 by day, 1 by night. */
export function setAirportNight(amount: number): void {
  night.value = amount;
}

/** How many stands are in use at an upgrade level. */
export const standCount = (level: number): number => STANDS.filter(stand => stand.from <= level).length;

/** Scaled ground-support fuel truck height above the apron (metres), matching scripts/build-airport.mjs. */
export const AIRPORT_FUEL_TRUCK_HEIGHT_M = 1.64;
/** Scaled airliner / jetliner dimensions in airport metres (wingspan, tail height, length). */
export const AIRPORT_AIRCRAFT_DIMENSIONS_M: Record<AircraftKind, { span: number; height: number; length: number }> = {
  airliner: { span: 14.957, height: 5.545, length: 16.0 },
  jetliner: { span: 14.518, height: 5.034, length: 16.001 },
};

/** Axis-aligned collision box in the airport model's local metres (Y up, terminal at -Z, runway at +Z). */
export interface AirportCollisionPart {
  name: string;
  min: readonly [number, number, number];
  max: readonly [number, number, number];
  walkable?: boolean;
}

/**
 * Precise collision layout for the airport at a given upgrade level:
 * the entire apron, taxiways, runways, and front curb are walkable surfaces,
 * while solid collision is restricted to actual buildings, tower, bridge piers,
 * and individual ground support vehicles so the player can walk freely onto the tarmac.
 */
export function airportCollisionParts(level = 0): AirportCollisionPart[] {
  const shown = Math.max(0, Math.min(MAX_LEVEL, Math.floor(level)));
  const parts: AirportCollisionPart[] = [
    // Walkable paved surfaces (apron, taxiway, runway, front curb/road) — Forma Y maps to Three -Z.
    { name: 'apron', min: [-55.5, 0, -18.5], max: [55.5, 0.2, 14.5], walkable: true },
    { name: 'taxiway', min: [-53, 0, 15.75], max: [53, 0.18, 21.25], walkable: true },
    { name: 'runway', min: [-57, 0, 22.5], max: [57, 0.19, 38], walkable: true },
    { name: 'front_road', min: [-56, 0, -42], max: [56, 0.155, -37.2], walkable: true },
    // Passenger terminal wings and central departures hall.
    { name: 'terminal_wings', min: [-44.65, 0.2, -35.4], max: [43.45, 7.5, -19.8] },
    { name: 'departures_hall', min: [-11.35, 0.2, -36.4], max: [11.35, 9.8, -13.2] },
    // Control tower on the east side.
    { name: 'control_tower', min: [45.5, 0.2, -32.5], max: [55.5, 22.2, -22.5] },
    // Boarding bridge rotunda columns (elevated tunnels stay passable underneath).
    ...[-38, -19, 0, 19, 38].map((x, i) => {
      const z = x === 0 ? -11.6 : -18;
      return { name: `bridge_pier_${i}`, min: [x - 6.3, 0.2, z - 1.3] as const, max: [x - 3.7, 4.4, z + 1.3] as const };
    }),
    // Individual parked fuel trucks (yaw ±90° so length runs along Z, width along X).
    { name: 'fuel_0', min: [50.1, 0.2, -10.2], max: [51.5, 0.2 + AIRPORT_FUEL_TRUCK_HEIGHT_M, -5.8] },
    { name: 'fuel_1', min: [50.1, 0.2, -2.2], max: [51.5, 0.2 + AIRPORT_FUEL_TRUCK_HEIGHT_M, 2.2] },
    { name: 'fuel_2', min: [-51.2, 0.2, -13.2], max: [-49.8, 0.2 + AIRPORT_FUEL_TRUCK_HEIGHT_M, -8.8] },
    // Individual parked baggage trains.
    { name: 'baggage_1', min: [-10.0, 0.2, -8.9], max: [-9.0, 1.6, -1.2] },
    { name: 'baggage_2', min: [-51.0, 0.2, -4.8], max: [-50.0, 1.6, 0.9] },
  ];
  if (shown === 0) {
    parts.push(
      { name: 'baggage_0', min: [22.6, 0.2, -12.0], max: [30.4, 1.6, -11.0] },
      { name: 'tow_0', min: [23.8, 0.2, -3.5], max: [25.2, 1.55, -0.6] },
      { name: 'stairs_0', min: [-25.0, 0.2, -5.5], max: [-24.0, 1.75, -2.5] },
    );
  } else {
    parts.push(
      { name: 'cargo_hall', min: [-59.0, 0.2, -34.8], max: [-47.4, 8.1, -20.8] },
      { name: 'cargo_containers', min: [-55.2, 0.2, -12.4], max: [-52.8, 7.6, 12.4] },
      { name: 'baggage_0', min: [28.0, 0.2, -8.9], max: [29.0, 1.6, -1.2] },
      { name: 'tow_0', min: [-29.2, 0.2, -4.5], max: [-27.8, 1.55, -1.6] },
    );
  }
  return parts;
}

/** Clones a single aircraft of the given kind and livery, with materials of its own; null before loadAirport(). */
export function createAircraftModel(kind: AircraftKind, livery: number): THREE.Group | null {
  const sourceModel = aircraft.get(kind);
  if (!sourceModel) return null;
  const model = sourceModel.clone();
  const own = new Map<THREE.Material, THREE.Material>();
  model.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    const source = child.material as THREE.Material;
    let material = own.get(source);
    if (!material) {
      material = source.clone();
      // The airliner's one textured material is repainted; the jetliner has a material for its tail.
      if (kind === 'airliner') paint(material, livery);
      else if (material.name === 'jetliner-livery') (material as THREE.MeshStandardMaterial).color.setHex(livery);
      own.set(source, material);
    }
    child.material = material;
  });
  return model;
}

/** The aircraft of an airport at an upgrade level, those of lower levels first, each with materials of its own; the geometry is shared, so don't dispose it. */
export function createAircraft(level: number): { model: THREE.Group; kind: AircraftKind; livery: number; gate: { x: number; z: number } }[] {
  if (!aircraft.size) return [];
  return STANDS.filter(stand => stand.from <= level).map(({ x, z, livery, kind }) => {
    const model = createAircraftModel(kind, livery)!;
    return { model, kind, livery, gate: { x, z } };
  });
}

/** Show or hide the aircraft standing at an airport model's gates. */
export function showParkedAircraft(airport: THREE.Object3D, visible: boolean): void {
  const parked = airport.getObjectByName(PARKED);
  if (parked) parked.visible = visible;
}

export function createAirport(level = 0): THREE.Group {
  if (!hasAirport()) throw new Error('Airport has not loaded');
  const group = templateFor(level).clone();
  group.name = 'forma-airport';
  group.traverse(mesh => {
    if (!(mesh instanceof THREE.Mesh)) return;
    mesh.geometry = mesh.geometry.clone();
    mesh.material = cloneMaterial(mesh.material);
  });
  group.userData.collisionParts = airportCollisionParts(level);
  group.scale.setScalar(METRES_TO_TILES);
  group.position.y = AIRPORT_LIFT;
  return group;
}
