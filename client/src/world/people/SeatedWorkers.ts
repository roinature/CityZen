import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { CharacterCarPose } from '../explore/CharacterCarPose.js';
import type { WorkerRole } from './WorkerAssignments.js';
import { loadDriverModel, loadWorkerModel, type DriverRole, type SeatedModel } from './WorkerModels.js';

/** One piece of a seated worker: static geometry, hips at the origin, facing +X, in figure units. */
export interface SeatedPart { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial }
export type SeatedWorker = Record<'driver' | 'passenger', SeatedPart[]>;

/** Who can sit in a cab: a service crew, or a civilian driver. */
export type SeatedRole = WorkerRole | DriverRole;
const DRIVERS: ReadonlySet<SeatedRole> = new Set<DriverRole>(['taxi', 'bus', 'delivery']);

const seated = new Map<SeatedRole, SeatedWorker | 'failed'>();
const loading = new Set<SeatedRole>();

/**
 * The crew who ride a service vehicle, seated as they are when they climb back
 * aboard (or a cab, bus or lorry driver): their own rigged figure, posed once and baked into static meshes so
 * the fleet can share and batch them like any other car part. Undefined while
 * the model loads; 'failed' if it never will.
 */
export function seatedWorker(role: SeatedRole, height: number): SeatedWorker | 'failed' | undefined {
  const ready = seated.get(role);
  if (ready || loading.has(role)) return ready;
  loading.add(role);
  (DRIVERS.has(role) ? loadDriverModel(role as DriverRole) : loadWorkerModel(role as WorkerRole))
    .then(model => seated.set(role, { driver: bakeSeatedWorker(model, height, 'driver'), passenger: bakeSeatedWorker(model, height, 'passenger') }))
    .catch(error => {
      console.warn(`${role} model unavailable for vehicle crews`, error);
      seated.set(role, 'failed');
    })
    .finally(() => loading.delete(role));
  return undefined;
}

/** A driver's hands are on the wheel; a passenger's arms hang at their sides. */
const ARM_BONES = ['UpperArm', 'Forearm', 'Hand'].flatMap(name => [`Bip01L${name}`, `Bip01R${name}`]);

/** Pose a worker seated and bake their skinned meshes into static ones, `height` tall standing. */
export function bakeSeatedWorker(model: SeatedModel, height: number, role: 'driver' | 'passenger'): SeatedPart[] {
  const figure = clone(model.scene);
  figure.scale.setScalar(height / model.height);
  // The worker model faces +Z; the car pose and every car face +X.
  figure.rotation.y = Math.PI / 2;
  const frame = new THREE.Group();
  frame.add(figure);
  const mixer = new THREE.AnimationMixer(figure);
  mixer.clipAction(model.clips.idle).play();
  mixer.update(0);

  const bones = new Map<string, THREE.Bone>();
  figure.traverse(node => { if (node instanceof THREE.Bone) bones.set(node.name.replace(/[ _]/g, ''), node); });
  const arms = ARM_BONES.flatMap(name => bones.get(name) ?? []).map(bone => ({ bone, rotation: bone.quaternion.clone() }));
  new CharacterCarPose(frame).apply(1, 0);
  if (role === 'passenger') for (const { bone, rotation } of arms) bone.quaternion.copy(rotation);
  frame.updateMatrixWorld(true);

  const hips = bones.get('Bip01Pelvis')?.getWorldPosition(new THREE.Vector3()) ?? new THREE.Vector3();
  const parts: SeatedPart[] = [];
  figure.traverse(node => {
    if (!(node instanceof THREE.SkinnedMesh) || Array.isArray(node.material)) return;
    parts.push({ geometry: bakeSkinned(node, hips), material: node.material as THREE.MeshStandardMaterial });
  });
  mixer.stopAllAction();
  mixer.uncacheRoot(figure);
  return parts;
}

/** A skinned mesh's vertices as posed, in its root's frame, less `origin`. */
function bakeSkinned(mesh: THREE.SkinnedMesh, origin: THREE.Vector3): THREE.BufferGeometry {
  const source = mesh.geometry;
  const { bones, boneInverses } = mesh.skeleton;
  const boneMatrices = bones.map((bone, i) => new THREE.Matrix4().multiplyMatrices(bone.matrixWorld, boneInverses[i]));
  const after = new THREE.Matrix4().multiplyMatrices(mesh.matrixWorld, mesh.bindMatrixInverse);
  after.premultiply(new THREE.Matrix4().makeTranslation(-origin.x, -origin.y, -origin.z));
  const positionIn = source.getAttribute('position'), normalIn = source.getAttribute('normal');
  const skinIndex = source.getAttribute('skinIndex'), skinWeight = source.getAttribute('skinWeight');
  const count = positionIn.count;
  const positions = new Float32Array(count * 3), normals = new Float32Array(count * 3);
  const blend = new THREE.Matrix4(), full = new THREE.Matrix4(), normalMatrix = new THREE.Matrix3();
  const point = new THREE.Vector3(), normal = new THREE.Vector3();
  for (let v = 0; v < count; v++) {
    blend.elements.fill(0);
    for (let k = 0; k < 4; k++) {
      const weight = skinWeight.getComponent(v, k);
      if (!weight) continue;
      const bone = boneMatrices[skinIndex.getComponent(v, k)].elements;
      for (let e = 0; e < 16; e++) blend.elements[e] += bone[e] * weight;
    }
    full.multiplyMatrices(after, blend).multiply(mesh.bindMatrix);
    point.fromBufferAttribute(positionIn, v).applyMatrix4(full).toArray(positions, v * 3);
    if (normalIn) normal.fromBufferAttribute(normalIn, v).applyMatrix3(normalMatrix.getNormalMatrix(full)).normalize().toArray(normals, v * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  if (normalIn) geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  for (const name of ['uv', 'color'] as const) {
    const attribute = source.getAttribute(name);
    if (attribute) geometry.setAttribute(name, attribute.clone());
  }
  if (source.index) geometry.setIndex(source.index.clone());
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}
