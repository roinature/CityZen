import * as THREE from 'three';

/**
 * Wind turbines from the user's Tripo files, prepared by scripts/import-tripo-cars.mjs (TRIPO_MACHINES).
 * Each file is one fused mesh a unit tall with its blades to +Z. The blades are cut free here, so that they turn.
 */
export interface WindTurbine {
  id: string;
  name: string;
  description: string;
  /** Height in cells to the tip of the highest blade, as it stands in the file. */
  height: number;
  /** Middle of the tower's foot. */
  foot: readonly [number, number];
  /** Middle of the circle through the three blade tips, its axis and its radius. */
  hub: readonly [number, number, number];
  axis: readonly [number, number, number];
  radius: number;
  /** Direction of each blade from the hub, in degrees. */
  blades: readonly number[];
  /** Where the rotor ends and the nacelle begins, along the axis: at the hub and at the tips. */
  cut: readonly [number, number];
}

/** In order of the turbine's upgrades. */
export const WIND_TURBINES: readonly WindTurbine[] = [
  { id: 'striped-turbine', name: 'Striped wind turbine', description: 'A concrete tower with red bands and a door at the top of its steps.', height: 2.9,
    foot: [0.05, -0.017], hub: [0.0698, 0.6657, 0.0352], axis: [0.0195, 0.0326, 0.9993], radius: 0.422, blades: [167, 50, -57], cut: [0.03, -0.04] },
  { id: 'red-tip-turbine', name: 'Red-tipped wind turbine', description: 'A steel tower with red blade tips. Stands where a turbine has had its first upgrade.', height: 3.5,
    foot: [-0.022, 0.003], hub: [-0.0181, 0.649, 0.0605], axis: [0.0737, 0.0481, 0.9961], radius: 0.353, blades: [-140, -30, 96], cut: [-0.025, -0.035] },
  { id: 'slim-turbine', name: 'Slim wind turbine', description: 'A tall grey turbine with long blades. Stands where a turbine has had its later upgrades.', height: 3.7,
    foot: [-0.065, -0.047], hub: [-0.0261, 0.6782, 0.0955], axis: [0.2381, 0.162, 0.9576], radius: 0.459, blades: [135.5, 30.4, -107], cut: [-0.034, -0.06] },
];
export const windTurbineForLevel = (level = 0): WindTurbine => WIND_TURBINES[Math.min(level, WIND_TURBINES.length - 1)];

const HUB_RADIUS = 0.07;
const BLADE_SPREAD = 24;
/** Ahead of the hub's middle by this there is nothing but blades, which are wider than the spread at their roots. */
const AHEAD = 0.01;

/** Whether a point of the model belongs to the blades and their hub. */
export function isOnRotor({ hub, axis, radius, blades, cut }: WindTurbine, x: number, y: number, z: number): boolean {
  const dx = x - hub[0], dy = y - hub[1], dz = z - hub[2];
  const along = dx * axis[0] + dy * axis[1] + dz * axis[2], out = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - along * along));
  if (along < THREE.MathUtils.lerp(cut[0], cut[1], Math.min(1, out / radius)) || out > radius * 1.1) return false;
  if (out < HUB_RADIUS || along > AHEAD) return true;
  const angle = Math.atan2(dy, dx) * THREE.MathUtils.RAD2DEG;
  return blades.some(blade => Math.abs(((angle - blade + 540) % 360) - 180) < BLADE_SPREAD);
}

/** The tower standing on the middle of its lot, and the rotor about its own middle, turning about +Z. */
export function splitTurbine(geometry: THREE.BufferGeometry, turbine: WindTurbine): { tower: THREE.BufferGeometry; rotor: THREE.BufferGeometry } {
  const position = geometry.getAttribute('position'), index = geometry.getIndex()!;
  const sides: [number[], number[]] = [[], []];
  for (let i = 0; i < index.count; i += 3) {
    const face = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    const middle = (axis: 'getX' | 'getY' | 'getZ') => (position[axis](face[0]) + position[axis](face[1]) + position[axis](face[2])) / 3;
    sides[isOnRotor(turbine, middle('getX'), middle('getY'), middle('getZ')) ? 1 : 0].push(...face);
  }
  const [tower, rotor] = sides.map(faces => {
    // Only the vertices it uses, or the bounds of each part would be those of both.
    const used = new Map<number, number>();
    const compact = faces.map(vertex => { if (!used.has(vertex)) used.set(vertex, used.size); return used.get(vertex)!; });
    const part = new THREE.BufferGeometry();
    for (const [name, source] of Object.entries(geometry.attributes)) {
      const values = new Float32Array(used.size * source.itemSize);
      for (const [from, to] of used) for (let k = 0; k < source.itemSize; k++) values[to * source.itemSize + k] = source.getComponent(from, k);
      part.setAttribute(name, new THREE.BufferAttribute(values, source.itemSize));
    }
    return part.setIndex(compact);
  });
  tower.translate(-turbine.foot[0], 0, -turbine.foot[1]).scale(turbine.height, turbine.height, turbine.height);
  rotor.translate(-turbine.hub[0], -turbine.hub[1], -turbine.hub[2]).applyQuaternion(tilt(turbine).invert()).scale(turbine.height, turbine.height, turbine.height);
  return { tower, rotor };
}
const tilt = ({ axis }: WindTurbine) => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...axis).normalize());

const templates = new Map<string, { tower: THREE.BufferGeometry; rotor: THREE.BufferGeometry; material: THREE.Material }>();
let pending: Promise<void> | undefined;

export const hasWindTurbines = (): boolean => templates.size === WIND_TURBINES.length;

/** All three at once: they are small, and an upgrade changes one for the next. */
export function loadWindTurbines(): Promise<void> {
  if (hasWindTurbines()) return Promise.resolve();
  return pending ??= Promise.all([
    import('three/addons/loaders/GLTFLoader.js'),
    import('three/addons/libs/meshopt_decoder.module.js'),
  ]).then(async ([{ GLTFLoader }, { MeshoptDecoder }]) => {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    await Promise.all(WIND_TURBINES.map(async turbine => {
      const { scene } = await loader.loadAsync(`${import.meta.env.BASE_URL}models/tripo-turbines/${turbine.id}.glb`);
      scene.updateMatrixWorld(true);
      scene.traverse(child => {
        if (!(child instanceof THREE.Mesh)) return;
        templates.set(turbine.id, { ...splitTurbine(child.geometry.applyMatrix4(child.matrixWorld), turbine), material: child.material });
        child.geometry.dispose();
      });
      if (!templates.has(turbine.id)) throw new Error(`${turbine.id} contains no mesh`);
    }));
  }).catch(error => { pending = undefined; throw error; });
}

/** In cells, its foot at the origin. CityRenderer turns the part named 'rotor'. Geometry and materials follow the city building disposal contract. */
export function createWindTurbine(level?: number): THREE.Group {
  const turbine = windTurbineForLevel(level), template = templates.get(turbine.id);
  if (!template) throw new Error('Wind turbines have not loaded');
  const group = new THREE.Group();
  group.name = turbine.id;
  group.userData.collisionBoxes = [{ x: 0, z: 0, w: 0.3, d: 0.3, top: turbine.hub[1] * turbine.height }];
  const tower = new THREE.Mesh(template.tower.clone(), template.material.clone());
  tower.castShadow = tower.receiveShadow = true;
  // No shadow: a spinning caster would force the shadow map to redraw every frame.
  const rotor = new THREE.Mesh(template.rotor.clone(), template.material.clone());
  rotor.name = 'rotor';
  rotor.position.set(turbine.hub[0] - turbine.foot[0], turbine.hub[1], turbine.hub[2] - turbine.foot[1]).multiplyScalar(turbine.height);
  // Euler XYZ turns about Z first, so spinning that angle turns it about its tilted axis.
  rotor.quaternion.copy(tilt(turbine));
  // The box above stands in for both.
  tower.userData.passable = rotor.userData.passable = true;
  group.add(tower, rotor);
  return group;
}
