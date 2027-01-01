import * as THREE from 'three';
import type { VehicleGunRig } from '../VehicleGunRig.js';
import type { ExploreInput, CameraShot } from './types.js';

export type VehicleWeaponKind = 'cannon' | 'machine-gun';
export interface VehicleWeaponShot {
  kind: VehicleWeaponKind;
  muzzle: THREE.Vector3;
  direction: THREE.Vector3;
  owner: THREE.Object3D;
}
interface Profile {
  kind: VehicleWeaponKind;
  label: string;
  interval: number;
  zoom: number;
  pivot: [number, number, number];
  barrel: number;
  traverse: number;
}
const cannon: Profile = { kind: 'cannon', label: 'Tank cannon · shells', interval: 2.6, zoom: 2.5, pivot: [.12, .32, 0], barrel: .38, traverse: .24 };
const mounted: Profile = { kind: 'machine-gun', label: 'Mounted gun · bullets', interval: .095, zoom: 1.5, pivot: [.02, .37, 0], barrel: .16, traverse: Math.PI * .7 };

export function vehicleWeaponProfile(model: THREE.Object3D): Profile | null {
  const id = String(model.userData.dlcVehicleId ?? model.userData.vehicleModel ?? '').split(':').pop();
  if (id === 'military-vehicle') return { ...cannon, label: 'Assault gun · shells', pivot: [.155, .323, 0], barrel: .22, traverse: .18 };
  if (id === 'sherman-tank' || id === 'abrams-tank') return { ...cannon };
  if (model.userData.vehicleWeapon === 'cannon') return { ...cannon };
  if (model.userData.vehicleWeapon === 'machine-gun' || id === 'half-track') return { ...mounted };
  return null;
}

/** Vehicle-local gun controls; independent of the explorer's handheld gun and ammunition. */
export class VehicleWeapon {
  aiming = false;
  yaw = 0;
  pitch = 0;
  cooldown = 0;
  private kick = 0;
  private gun: THREE.Group | null = null;
  private rig: VehicleGunRig | undefined;
  readonly profile: Profile;

  constructor(readonly owner: THREE.Object3D, private root: THREE.Group, private length: number) {
    const profile = vehicleWeaponProfile(owner);
    if (!profile) throw new Error('This vehicle has no weapon');
    this.rig = owner.userData.vehicleGunRig;
    this.profile = this.rig ? { ...profile, traverse: this.rig.maxYaw } : profile;
    if (this.rig) { this.yaw = this.rig.turret.rotation.y; this.pitch = this.rig.barrel.rotation.z; }
    // A visible swivelling pedestal gun for machine-gun vehicles. Tank barrels are already modelled.
    if (profile.kind === 'machine-gun' && !this.rig) {
      const gun = new THREE.Group(); gun.name = 'vehicle-mounted-gun';
      gun.position.fromArray(profile.pivot).multiplyScalar(length);
      const steel = new THREE.MeshStandardMaterial({ color: 0x30372c, roughness: .6, metalness: .65 });
      const receiver = new THREE.Mesh(new THREE.BoxGeometry(length * .055, length * .023, length * .026), steel);
      receiver.position.x = length * .01; gun.add(receiver);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(length * .004, length * .006, length * .13, 12).rotateZ(Math.PI / 2), steel);
      barrel.position.x = length * .095; gun.add(barrel);
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(length * .009, length * .012, length * .12, 10), steel);
      stand.position.y = -length * .06; gun.add(stand);
      root.add(gun); this.gun = gun;
    }
  }
  get label(): string { return this.profile.label; }
  get zoom(): number { return this.profile.zoom; }
  get reloadProgress(): number { return 1 - this.cooldown / this.profile.interval; }

  update(dt: number, input: Pick<ExploreInput, 'aim' | 'fire' | 'lookX' | 'lookY'>): VehicleWeaponShot | null {
    this.cooldown = Math.max(0, this.cooldown - Math.max(0, dt));
    this.rig?.updateRecoil(Math.max(0, dt));
    this.kick *= Math.exp(-Math.max(0, dt) * 13);
    this.aiming = !!input.aim;
    if (this.aiming) {
      const yaw = this.yaw - input.lookX * .0025;
      this.yaw = this.profile.traverse >= Math.PI ? Math.atan2(Math.sin(yaw), Math.cos(yaw)) : THREE.MathUtils.clamp(yaw, -this.profile.traverse, this.profile.traverse);
      this.pitch = THREE.MathUtils.clamp(this.pitch - input.lookY * .0025, this.rig?.minPitch ?? -.14, this.rig?.maxPitch ?? .42);
    }
    this.rig?.aim(this.yaw, this.pitch);
    if (this.gun) this.gun.rotation.set(0, this.yaw, this.pitch);
    if (!input.fire || this.cooldown > 1e-6) return null;
    this.cooldown = this.profile.interval;
    // Snapshot the shot at the extended muzzle, before the visible tube kicks backwards.
    const pose = this.pose();
    if (this.profile.kind === 'cannon') this.rig?.kickRecoil();
    this.kick = this.profile.kind === 'cannon' ? .008 : .0015;
    return { kind: this.profile.kind, owner: this.owner, ...pose };
  }

  pose(): { muzzle: THREE.Vector3; direction: THREE.Vector3 } {
    this.root.updateWorldMatrix(true, true);
    if (this.rig) {
      const muzzle = this.rig.muzzle.getWorldPosition(new THREE.Vector3());
      const direction = new THREE.Vector3(1, 0, 0).transformDirection(this.rig.muzzle.matrixWorld);
      return { muzzle, direction };
    }
    const local = new THREE.Vector3(Math.cos(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.sin(this.yaw) * Math.cos(this.pitch));
    const muzzle = new THREE.Vector3().fromArray(this.profile.pivot).multiplyScalar(this.length).addScaledVector(local, this.profile.barrel * this.length);
    this.root.localToWorld(muzzle);
    const direction = local.transformDirection(this.root.matrixWorld);
    return { muzzle, direction };
  }

  sight(out: CameraShot): void {
    const { muzzle, direction } = this.pose();
    out.position.copy(muzzle).addScaledVector(direction, .015 - this.kick);
    out.look.copy(out.position).addScaledVector(direction, 10);
    out.rigid = true;
  }
  dispose(): void {
    this.rig?.resetRecoil();
    this.gun?.traverse(node => { if (node instanceof THREE.Mesh) { node.geometry.dispose(); (node.material as THREE.Material).dispose(); } });
    this.gun?.removeFromParent(); this.gun = null;
  }
}
