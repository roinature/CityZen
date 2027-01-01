import * as THREE from 'three';
import { buildingFootprint, CELL_SIZE, type PlacedBuilding } from '@cityzen/shared';

/** Temporary poses only: restores shared instance matrices before every rebuild/frame. */
export class BuildingCollapse {
  private instances: Array<{ mesh: THREE.InstancedMesh; index: number; matrix: THREE.Matrix4 }> = [];
  private groups: Array<{ group: THREE.Group; position: THREE.Vector3; quaternion: THREE.Quaternion; scale: THREE.Vector3 }> = [];
  reset(): void {
    for (const { mesh, index, matrix } of this.instances) { mesh.setMatrixAt(index, matrix); mesh.instanceMatrix.needsUpdate = true; }
    for (const { group, position, quaternion, scale } of this.groups) { group.position.copy(position); group.quaternion.copy(quaternion); group.scale.copy(scale); }
    this.instances = []; this.groups = [];
  }
  apply(building: PlacedBuilding, progress: number, y: number, instances: Array<{ mesh: THREE.InstancedMesh; index: number }>, group?: THREE.Group): void {
    const f = buildingFootprint(building), p = THREE.MathUtils.smoothstep(progress, 0, 1);
    const x = (f.x + f.w / 2) * CELL_SIZE, z = (f.z + f.d / 2) * CELL_SIZE;
    const transform = new THREE.Matrix4().makeTranslation(x, y, z)
      .multiply(new THREE.Matrix4().makeRotationZ(Math.sin(p * Math.PI) * .12))
      .multiply(new THREE.Matrix4().makeScale(1 + p * .14, Math.max(.045, 1 - p * .955), 1 + p * .1))
      .multiply(new THREE.Matrix4().makeTranslation(-x, -y, -z));
    for (const { mesh, index } of instances) {
      const matrix = new THREE.Matrix4(); mesh.getMatrixAt(index, matrix); this.instances.push({ mesh, index, matrix });
      mesh.setMatrixAt(index, transform.clone().multiply(matrix)); mesh.instanceMatrix.needsUpdate = true;
    }
    if (group) {
      this.groups.push({ group, position: group.position.clone(), quaternion: group.quaternion.clone(), scale: group.scale.clone() });
      group.updateMatrix(); transform.clone().multiply(group.matrix).decompose(group.position, group.quaternion, group.scale);
    }
  }
}
