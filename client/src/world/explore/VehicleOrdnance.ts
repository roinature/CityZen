import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { traceShot } from './Ballistics.js';
import type { ExploreWorld } from './ExploreWorld.js';
import type { Gunfire } from './Gunfire.js';
import type { VehicleWeaponShot } from './VehicleWeapon.js';

interface Shell { mesh: THREE.Mesh; velocity: THREE.Vector3; owner: THREE.Object3D; age: number; distance: number; world: ExploreWorld }
const SPEED = 17 * CELL_SIZE;
const GRAVITY = .82 * CELL_SIZE;
const RANGE = 55 * CELL_SIZE;

/** Moving, collision-tested cannon shells; mounted guns use the existing bullet path. */
export class VehicleOrdnance {
  readonly group = new THREE.Group();
  private shells: Shell[] = [];
  private geometry = new THREE.SphereGeometry(.006 * CELL_SIZE, 8, 6);
  private material = new THREE.MeshBasicMaterial({ color: 0xffcd72 });
  constructor(private gunfire: Gunfire) { this.group.name = 'vehicle-ordnance'; }

  fire(shot: VehicleWeaponShot, world: ExploreWorld): void {
    if (shot.kind === 'machine-gun') {
      this.gunfire.fire('rifle', shot.muzzle, shot.muzzle, shot.direction, .002, world, .003, { owner: shot.owner, range: 35, power: .85 });
    } else {
      if (this.shells.length >= 12) this.remove(0);
      const mesh = new THREE.Mesh(this.geometry, this.material); mesh.position.copy(shot.muzzle); this.group.add(mesh);
      this.shells.push({ mesh, velocity: shot.direction.clone().multiplyScalar(SPEED), owner: shot.owner, age: 0, distance: 0, world });
      this.gunfire.vehicleFlash(shot.muzzle, .10, shot.direction);
      this.gunfire.onShot?.(1);
    }
    world.crowd?.startle(shot.muzzle.x / CELL_SIZE, shot.muzzle.z / CELL_SIZE, shot.kind === 'cannon' ? 5 : 2);
  }

  update(dt: number): void {
    dt = Math.max(0, Math.min(dt, .25));
    if (!dt) return;
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const shell = this.shells[i];
      const steps = Math.max(1, Math.ceil(dt * 120)), step = dt / steps;
      let gone = false;
      for (let n = 0; n < steps; n++) {
        const start = shell.mesh.position.clone();
        const delta = shell.velocity.clone().multiplyScalar(step); delta.y -= .5 * GRAVITY * step * step;
        shell.velocity.y -= GRAVITY * step;
        const length = delta.length(), direction = delta.clone().normalize();
        const origin = { x: start.x / CELL_SIZE, y: start.y, z: start.z / CELL_SIZE };
        const { scene, traffic } = this.gunfire.buildScene(origin, 2, shell.world, shell.owner);
        const hit = traceShot(origin, direction, 0, length / CELL_SIZE, scene);
        if (hit.kind !== 'none') {
          const impact = start.clone().addScaledVector(direction, Math.max(0, hit.distance * CELL_SIZE - .025 * CELL_SIZE));
          this.gunfire.vehicleBlast(impact, shell.world, shell.owner, hit.kind === 'car' ? traffic[hit.index]?.mesh : undefined);
          const inside = start.clone().addScaledVector(direction, (hit.distance + .04) * CELL_SIZE);
          shell.world.blastAt?.(impact.x / CELL_SIZE, impact.y, impact.z / CELL_SIZE, inside.x / CELL_SIZE, inside.z / CELL_SIZE);
          this.remove(i); gone = true; break;
        }
        shell.mesh.position.add(delta); shell.age += step; shell.distance += length;
        if (shell.age > 5 || shell.distance > RANGE) { this.remove(i); gone = true; break; }
      }
      if (!gone) shell.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), shell.velocity.clone().normalize());
    }
  }
  private remove(index: number): void { this.shells[index].mesh.removeFromParent(); this.shells.splice(index, 1); }
  clear(): void { while (this.shells.length) this.remove(this.shells.length - 1); }
}
