import * as THREE from 'three';

export type GunPartKind = 'turret' | 'barrel';
export interface GunPart { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[]; part: GunPartKind }
export interface GunRigSpec {
  turret: THREE.Vector3;
  barrel: THREE.Vector3;
  muzzle: THREE.Vector3;
  maxYaw: number;
  minPitch: number;
  maxPitch: number;
}
export interface VehicleGunRig {
  turret: THREE.Group;
  barrel: THREE.Group;
  muzzle: THREE.Object3D;
  recoil: THREE.Group;
  readonly recoilStroke: number;
  kickRecoil(): void;
  updateRecoil(dt: number): void;
  resetRecoil(): void;
  maxYaw: number;
  minPitch: number;
  maxPitch: number;
  aim(yaw: number, pitch: number): void;
}

export function gunPartOf(node: THREE.Object3D): GunPartKind | undefined {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.name === 'weapon-barrel') return 'barrel';
    if (parent.name === 'weapon-turret') return 'turret';
  }
  return undefined;
}
export function gunRigSpecOf(scene: THREE.Object3D): GunRigSpec | undefined {
  const turret = scene.getObjectByName('weapon-turret'), barrel = scene.getObjectByName('weapon-barrel'), muzzle = scene.getObjectByName('weapon-muzzle');
  if (!turret || !barrel || !muzzle) return undefined;
  return {
    turret: turret.getWorldPosition(new THREE.Vector3()), barrel: barrel.getWorldPosition(new THREE.Vector3()), muzzle: muzzle.getWorldPosition(new THREE.Vector3()),
    maxYaw: turret.userData.maxYaw ?? Math.PI, minPitch: barrel.userData.minPitch ?? -.14, maxPitch: barrel.userData.maxPitch ?? .42,
  };
}

/** Normalize the shared parts once, into their independent turret/barrel pivot frames. */
export function prepareGunParts(parts: readonly GunPart[], spec: GunRigSpec, offset: THREE.Vector3): void {
  spec.turret.sub(offset); spec.barrel.sub(offset); spec.muzzle.sub(offset);
  for (const part of parts) {
    const origin = part.part === 'turret' ? spec.turret : spec.barrel;
    part.geometry.translate(-origin.x, -origin.y, -origin.z);
    part.geometry.computeBoundingBox(); part.geometry.computeBoundingSphere();
  }
}

/** Pose groups belong to the instance; all tank instances may share the original textured geometry. */
export function installVehicleGunRig(root: THREE.Group, parts: readonly GunPart[], spec: GunRigSpec | undefined): void {
  if (!spec) return;
  const turret = new THREE.Group(); turret.name = 'weapon-turret'; turret.position.copy(spec.turret); root.add(turret);
  const barrel = new THREE.Group(); barrel.name = 'weapon-barrel'; barrel.position.copy(spec.barrel).sub(spec.turret); turret.add(barrel);
  const recoil = new THREE.Group(); recoil.name = 'weapon-recoil'; barrel.add(recoil);
  const muzzle = new THREE.Object3D(); muzzle.name = 'weapon-muzzle'; muzzle.position.copy(spec.muzzle).sub(spec.barrel); recoil.add(muzzle);
  // Authored models use different native units. Scale the stroke to the barrel and mount height.
  const unit = Math.max(spec.muzzle.y * 3, spec.muzzle.distanceTo(spec.barrel));
  const recoilStroke = THREE.MathUtils.clamp(spec.muzzle.distanceTo(spec.barrel) * .16, unit * .02, unit * .06);
  const returnSeconds = .62;
  let recoilAge = returnSeconds;
  const changed = () => {
    root.userData.vehiclePoseVersion = (root.userData.vehiclePoseVersion ?? 0) + 1;
    root.updateWorldMatrix(true, true);
  };
  const setRecoil = (offset: number) => {
    if (recoil.position.x === offset) return;
    recoil.position.x = offset;
    changed();
  };
  for (const part of parts) {
    const mesh = new THREE.Mesh(part.geometry, part.material); mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.sharedGeometry = mesh.userData.sharedMaterial = true;
    (part.part === 'turret' ? turret : recoil).add(mesh);
  }
  const rig: VehicleGunRig = {
    turret, barrel, muzzle, recoil, recoilStroke,
    kickRecoil() { recoilAge = 0; setRecoil(-recoilStroke); },
    updateRecoil(dt) {
      if (recoilAge >= returnSeconds || dt <= 0) return;
      recoilAge = Math.min(returnSeconds, recoilAge + dt);
      const u = recoilAge / returnSeconds, eased = u * u * (3 - 2 * u);
      setRecoil(recoilAge === returnSeconds ? 0 : -recoilStroke * (1 - eased));
    },
    resetRecoil() { recoilAge = returnSeconds; setRecoil(0); },
    maxYaw: spec.maxYaw, minPitch: spec.minPitch, maxPitch: spec.maxPitch,
    aim(yaw, pitch) {
      turret.rotation.y = spec.maxYaw >= Math.PI ? Math.atan2(Math.sin(yaw), Math.cos(yaw)) : THREE.MathUtils.clamp(yaw, -spec.maxYaw, spec.maxYaw);
      barrel.rotation.z = THREE.MathUtils.clamp(pitch, spec.minPitch, spec.maxPitch);
      changed();
    },
  };
  root.userData.vehicleGunRig = rig;
}
