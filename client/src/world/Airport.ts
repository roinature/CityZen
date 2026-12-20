import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// The Forma source spans 120 × 84 metres, mapped to the airport's 10 × 7 tiles.
export const METRES_TO_TILES = 1 / 12;
/** Stands the airport's grass, runway and taxiways above the concrete slab RoadSurface lays on every service lot. */
export const AIRPORT_LIFT = 0.02;
/** The group of parked aircraft in an airport model, hidden while AirTraffic flies them. */
const PARKED = 'parked-aircraft';
/** The stands in use, in the airport's metres, whose boarding bridges are out (see scripts/build-airport.mjs), and the paint of the plane at home on each. */
const STANDS = [
  { x: -38, z: 1, livery: 0x2452b8 },
  { x: 0, z: 2.6, livery: 0xc23a22 },
  { x: 38, z: 1, livery: 0x0f7a5c },
];
/** How brightly windows are lit, 0 to 1; shared by every airport and plane. */
const night = { value: 0 };
let template: THREE.Group | undefined;
/** In metres, nose to -z, wheels at y = 0: a `body`, and a `gear` hung from its top. */
let airliner: THREE.Group | undefined;
let pending: Promise<void> | undefined;

export const hasAirport = (): boolean => Boolean(template);

export function loadAirport(): Promise<void> {
  if (template) return Promise.resolve();
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const load = async (path: string) => {
      const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/${path}`);
      scene.updateMatrixWorld(true);
      return scene;
    };
    const [site, plane] = await Promise.all([load('airport/airport.glb'), load('airliner/airliner.glb')]);
    if (!plane.getObjectByName('body') || !plane.getObjectByName('gear')) throw new Error('Airliner is missing a part');
    const parts: THREE.Mesh[] = [];
    site.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      if (Array.isArray(child.material)) throw new Error('Expected one material per airport part');
      child.geometry.applyMatrix4(child.matrixWorld);
      parts.push(child);
    });
    if (!parts.length) throw new Error('Airport contains no meshes');
    const result = batchByMaterial(parts);
    for (const part of parts) part.geometry.dispose();
    airliner = plane;
    const parked = new THREE.Group();
    parked.name = PARKED;
    for (const { model, gate } of createAircraft()) {
      model.position.set(gate.x, 0, gate.z);
      model.traverse(child => { child.castShadow = true; });
      parked.add(model);
    }
    result.add(parked);
    template = result;
  }).catch(error => { pending = undefined; throw error; });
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

/** What lights each kind of glass from behind at night: the halls are bright, the tower's cab is kept dim to see out. */
const ROOM_LIGHT: Record<string, number> = { glass: 0xffc37a, cab_glass: 0x2f5a52 };

/** Light the airport's windows at night. */
function lightGlass(material: THREE.MeshStandardMaterial): void {
  const light = new THREE.Color(ROOM_LIGHT[material.name]);
  material.customProgramCacheKey = () => 'airport-glass';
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

/** Clones a material; three leaves shader patches behind, so paint and night lighting are put back on. */
function cloneMaterial(source: THREE.Material): THREE.Material {
  const material = source.clone();
  if (material.name in ROOM_LIGHT) lightGlass(material as THREE.MeshStandardMaterial);
  if (material.userData.livery !== undefined) paint(material, material.userData.livery);
  return material;
}

/** Light the terminals, towers and planes' cabins: 0 by day, 1 by night. */
export function setAirportNight(amount: number): void {
  night.value = amount;
}

/** The airport's aircraft, each with a material of its own; the geometry is shared, so don't dispose it. */
export function createAircraft(): { model: THREE.Group; gate: { x: number; z: number } }[] {
  if (!airliner) return [];
  return STANDS.map(({ x, z, livery }) => {
    const model = airliner!.clone();
    let material: THREE.Material | undefined;
    model.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      if (!material) paint(material = child.material.clone() as THREE.Material, livery);
      child.material = material;
    });
    return { model, gate: { x, z } };
  });
}

/** Show or hide the aircraft standing at an airport model's gates. */
export function showParkedAircraft(airport: THREE.Object3D, visible: boolean): void {
  const parked = airport.getObjectByName(PARKED);
  if (parked) parked.visible = visible;
}

export function createAirport(): THREE.Group {
  if (!template) throw new Error('Airport has not loaded');
  const group = template.clone();
  group.name = 'forma-airport';
  group.traverse(mesh => {
    if (!(mesh instanceof THREE.Mesh)) return;
    mesh.geometry = mesh.geometry.clone();
    mesh.material = cloneMaterial(mesh.material);
  });
  group.scale.setScalar(METRES_TO_TILES);
  group.position.y = AIRPORT_LIFT;
  return group;
}
