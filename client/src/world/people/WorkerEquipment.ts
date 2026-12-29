import * as THREE from 'three';
import type { WorkerRole } from './WorkerAssignments.js';
import type { EraHandTool } from '@cityzen/shared';

/** Job props follow the animated hands; only the firefighter owns a water effect. */
export class WorkerEquipment {
  readonly group = new THREE.Group();
  private tool = new THREE.Group();
  private hand?: THREE.Object3D;
  private otherHand?: THREE.Object3D;
  private stream?: THREE.Line;
  private hose?: THREE.Line;
  private point = new THREE.Vector3();
  private other = new THREE.Vector3();

  constructor(private role: WorkerRole, private root: THREE.Group, figure: THREE.Object3D, eraTool?: EraHandTool) {
    const bone = (part: string) => figure.getObjectByName(`Bip01_${part}`);
    this.hand = bone('R_Hand');
    this.otherHand = bone('L_Hand');
    this.group.name = `worker-${role}-equipment`;
    this.group.visible = false;
    this.group.add(this.tool);
    root.add(this.group);
    const part = (w: number, h: number, d: number, color: number, x = 0, y = 0, z = 0) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: .7 }));
      mesh.position.set(x, y, z); this.tool.add(mesh); return mesh;
    };
    if (role === 'construction' && eraTool === 'axe') {
      // A felling axe: long haft and a broad iron head.
      part(.0028, .05, .0028, 0x8a6239, 0, .018);
      part(.006, .016, .003, 0x6c747a, .004, .04);
    } else if (role === 'construction' && eraTool === 'adze') {
      part(.0025, .04, .0025, 0x9d7a45, 0, .014);
      part(.004, .014, .004, 0x5f666c, .002, .034, .004);
    } else if (role === 'construction' && eraTool === 'mallet') {
      // Wooden mason's mallet.
      part(.0025, .026, .0025, 0xa07d4c, 0, .009);
      part(.016, .008, .008, 0x8a6239, 0, .024);
    } else if (role === 'construction' && eraTool === 'rope') {
      // A coil of hauling rope.
      const coil = new THREE.Mesh(new THREE.TorusGeometry(.009, .0025, 6, 12), new THREE.MeshStandardMaterial({ color: 0xb59a62, roughness: .95 }));
      coil.rotation.x = Math.PI / 2; coil.position.y = .004; this.tool.add(coil);
    } else if (role === 'construction') {
      part(.0025, .025, .0025, 0x9d6939, 0, .008);
      part(.013, .005, .005, 0x65717b, 0, .022);
    } else if (role === 'farm') {
      // A hoe, held near the top of its handle.
      part(.0022, .085, .0022, 0xa07d4c, 0, .03);
      part(.013, .0025, .007, 0x6c747a, 0, .0725, .003);
    } else if (role === 'police') {
      part(.006, .012, .004, 0x18232a);
      part(.001, .009, .001, 0x15191b, .002, .010);
    } else if (role === 'medical') {
      part(.025, .016, .013, 0xf6f5ed, 0, .009);
      part(.009, .002, .001, 0xcb2c35, 0, .009, .007);
      part(.002, .009, .001, 0xcb2c35, 0, .009, .007);
      part(.012, .003, .005, 0x394750, 0, .019);
    } else {
      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(.0025, .004, .025, 8),
        new THREE.MeshStandardMaterial({ color: 0xc2a15b, metalness: .5, roughness: .4 }));
      nozzle.rotation.x = Math.PI / 2; this.tool.add(nozzle);
      this.stream = new THREE.Line(new THREE.BufferGeometry().setFromPoints(
        Array.from({ length: 17 }, (_, i) => new THREE.Vector3(0, .05 * i / 16 - .03 * (i / 16) ** 2, .013 + .22 * i / 16))),
      new THREE.LineBasicMaterial({ color: 0xb9ecff, transparent: true, opacity: .8 }));
      this.tool.add(this.stream);
      this.hose = new THREE.Line(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 13 }, () => new THREE.Vector3())),
        new THREE.LineBasicMaterial({ color: 0xbc743b }));
      this.group.add(this.hose);
    }
  }

  update(active: boolean, time: number): void {
    this.group.visible = active;
    if (!active) return;
    this.root.updateWorldMatrix(true, true);
    if (this.role === 'medical') {
      this.tool.position.set(.027, 0, .065);
      return;
    }
    let hand = this.hand;
    if (this.role === 'police' && this.hand && this.otherHand) {
      // Rocketbox's phone/radio clip raises its left hand. Follow whichever is higher.
      hand = this.hand.getWorldPosition(this.point).y > this.otherHand.getWorldPosition(this.other).y ? this.hand : this.otherHand;
    }
    if (!hand) return;
    this.root.worldToLocal(hand.getWorldPosition(this.point));
    if (this.role === 'fire' && this.otherHand) {
      this.root.worldToLocal(this.otherHand.getWorldPosition(this.other));
      this.point.lerp(this.other, .5);
    }
    this.tool.position.copy(this.point);
    if (this.role === 'fire') {
      this.tool.rotation.y = Math.sin(time * Math.PI / 2) * .12;
      (this.stream!.material as THREE.LineBasicMaterial).opacity = .65 + .2 * Math.sin(time * 22);
      const positions = this.hose!.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < positions.count; i++) {
        const t = i / (positions.count - 1);
        positions.setXYZ(i, this.point.x * t + .012 * Math.sin(t * Math.PI),
          .002 + (this.point.y - .002) * t * t, -.07 + (this.point.z + .07) * t);
      }
      positions.needsUpdate = true;
      this.hose!.geometry.computeBoundingSphere();
    } else if (this.role === 'construction') {
      this.tool.rotation.x = -.6 + Math.sin(time * 6) * .4;
    } else if (this.role === 'farm') {
      // The blade reaches the soil ahead of the feet and is drawn back.
      this.tool.rotation.x = 2.45 + Math.sin(time * 3.2) * .22;
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse(object => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Line) {
        object.geometry.dispose();
        for (const material of [object.material].flat()) material.dispose();
      }
    });
  }
}
