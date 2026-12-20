import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// The Forma source spans 120 × 84 metres, mapped to the airport's 10 × 7 tiles.
export const METRES_TO_TILES = 1 / 12;
/** Stands the airport's grass, runway and taxiways above the concrete slab RoadSurface lays on every service lot. */
export const AIRPORT_LIFT = 0.02;
/** The group of parked aircraft in an airport model, hidden while AirTraffic flies them. */
const PARKED = 'parked-aircraft';
let template: THREE.Group | undefined;
/** The aircraft apart from the airport: in metres, nose to -z, centred over the origin, with the gate each parks at. */
let aircraft: { model: THREE.Group; gate: { x: number; z: number } }[] = [];
let pending: Promise<void> | undefined;

export const hasAirport = (): boolean => Boolean(template);

export function loadAirport(): Promise<void> {
  if (template) return Promise.resolve();
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/airport/airport.glb`);
    scene.updateMatrixWorld(true);
    const site: THREE.Mesh[] = [];
    const planes = new Map<string, THREE.Mesh[]>();
    scene.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      if (Array.isArray(child.material)) throw new Error('Expected one material per airport part');
      child.geometry.applyMatrix4(child.matrixWorld);
      const plane = /^aircraft_\d+/.exec(child.name)?.[0];
      if (!plane) site.push(child);
      else planes.set(plane, [...planes.get(plane) ?? [], child]);
    });
    const result = batchByMaterial(site);
    const parked = batchByMaterial([...planes.values()].flat());
    parked.name = PARKED;
    result.add(parked);
    aircraft = [...planes.values()].map(parts => {
      const model = batchByMaterial(parts);
      const centre = new THREE.Box3().setFromObject(model).getCenter(new THREE.Vector3());
      for (const mesh of model.children as THREE.Mesh[]) {
        mesh.geometry.translate(-centre.x, 0, -centre.z);
        // Moving things cast no shadow map shadow: see ShadowCache.
        mesh.castShadow = false;
      }
      return { model, gate: { x: centre.x, z: centre.z } };
    });
    for (const part of [...site, ...[...planes.values()].flat()]) part.geometry.dispose();
    if (!result.children.length) throw new Error('Airport contains no meshes');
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

/** The airport's aircraft, each with materials of its own; the geometry is shared, so don't dispose it. */
export function createAircraft(): { model: THREE.Group; gate: { x: number; z: number } }[] {
  return aircraft.map(({ model, gate }) => {
    const copy = model.clone();
    for (const mesh of copy.children as THREE.Mesh[]) mesh.material = (mesh.material as THREE.Material).clone();
    return { model: copy, gate };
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
    mesh.material = mesh.material.clone();
  });
  group.scale.setScalar(METRES_TO_TILES);
  group.position.y = AIRPORT_LIFT;
  return group;
}
