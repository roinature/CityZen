import * as THREE from 'three';
import { CARGO_BAY_NAMES, FREIGHT_LOAD_HEIGHT } from './CargoShip.js';
import { addFreightPortAsset } from './FreightPortAssets.js';

export interface FreightCrane {
  side: number;
  homeZ: number;
  positionHook(x: number, z: number, height: number): void;
}

export interface CargoVisit {
  /** Returns true once the crane and reach stacker have cleared the berth. */
  step(dt: number): boolean;
  cancel(): void;
}

interface Move {
  seconds: number;
  apply(progress: number): void;
}

const WIDTH = .101;
const LENGTH = .505;
export const FREIGHT_HANDOFF_X = 1.51;
const STASH_X = .96;
const STACKER_REACH = .46;
const up = new THREE.Vector3(0, 1, 0);
const eased = (t: number) => t * t * (3 - 2 * t);
const operations = new WeakMap<THREE.Group, FreightPortOperations>();

export function freightPortOperations(model: THREE.Group): FreightPortOperations | undefined {
  return operations.get(model);
}

function yardContainer(color: number): THREE.Group {
  const crate = new THREE.Group();
  crate.name = 'freight-container';
  const paint = new THREE.MeshStandardMaterial({ color, roughness: .74 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x465058, roughness: .62 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(LENGTH, FREIGHT_LOAD_HEIGHT, WIDTH), paint);
  body.position.y = FREIGHT_LOAD_HEIGHT / 2;
  body.castShadow = true;
  const ribs = new THREE.InstancedMesh(new THREE.BoxGeometry(.006, .083, WIDTH + .003), paint, 22);
  for (let i = 0; i < ribs.count; i++) {
    ribs.setMatrixAt(i, new THREE.Matrix4().makeTranslation(-.23 + i * .022, .049, 0));
  }
  const door = new THREE.Mesh(new THREE.BoxGeometry(.004, .081, .094), trim);
  door.position.set(LENGTH / 2, .049, 0);
  crate.add(body, ribs, door);
  return crate;
}

class ReachStacker {
  readonly chassis = new THREE.Group();
  private readonly boom: THREE.Mesh;
  private readonly spreader: THREE.Mesh;

  constructor(port: THREE.Group, side: number, top: number) {
    this.chassis.name = side < 0 ? 'working-reach-stacker-west' : 'working-reach-stacker-east';
    addFreightPortAsset(this.chassis, side < 0 ? 'reach-stacker-chassis-1' : 'reach-stacker-chassis-2', [{ x: 0, y: 0, z: 0 }]);
    this.chassis.children[0]?.scale.set(1, 1, .86);
    this.chassis.position.set(side * FREIGHT_HANDOFF_X, top, 0);
    this.chassis.rotation.y = Math.PI / 2;
    port.add(this.chassis);

    const steel = new THREE.MeshStandardMaterial({ color: 0x4a5154, roughness: .64 });
    this.boom = new THREE.Mesh(new THREE.BoxGeometry(.065, 1, .058), steel);
    this.boom.name = 'reach-stacker-boom';
    this.spreader = new THREE.Mesh(new THREE.BoxGeometry(.46, .022, .095), steel);
    this.spreader.name = 'reach-stacker-spreader';
    port.add(this.boom, this.spreader);
  }

  position(z: number, grip: THREE.Vector3): void {
    const base = this.chassis.position;
    base.z = z;
    this.spreader.position.copy(grip);
    const pivot = new THREE.Vector3(base.x, base.y + .245, z + .12);
    const beam = grip.clone().sub(pivot);
    this.boom.position.copy(pivot).addScaledVector(beam, .5);
    this.boom.scale.y = beam.length();
    this.boom.quaternion.setFromUnitVectors(up, beam.normalize());
  }
}

interface YardLane {
  cranes: readonly FreightCrane[];
  stacker: ReachStacker;
  side: number;
  /** The import becomes the next outbound box. This keeps yard inventory balanced across visits. */
  outbound: THREE.Object3D;
  storage: readonly [THREE.Vector3, THREE.Vector3];
  storageIndex: 0 | 1;
  nextBay: number;
  visit?: CargoVisit;
}

export class FreightPortOperations {
  private readonly lanes: YardLane[];
  private disposed = false;

  constructor(private port: THREE.Group, cranes: readonly FreightCrane[], private top: number) {
    this.lanes = [-1, 1].map(side => {
      const storage = [
        new THREE.Vector3(side * STASH_X, top, -.9),
        new THREE.Vector3(side * STASH_X, top, -.47),
      ] as const;
      const outbound = yardContainer(side < 0 ? 0x315e77 : 0x587548);
      outbound.position.copy(storage[0]);
      port.add(outbound);
      const stacker = new ReachStacker(port, side, top);
      stacker.position(.62, new THREE.Vector3(side * FREIGHT_HANDOFF_X, top + .26, .62 - STACKER_REACH));
      return { cranes: cranes.filter(crane => crane.side === side), stacker, side, outbound, storage, storageIndex: 0, nextBay: 0 };
    });
    operations.set(port, this);
  }

  startVisit(ship: THREE.Group): CargoVisit | undefined {
    if (this.disposed) return undefined;
    const side = Math.sign(this.port.worldToLocal(ship.getWorldPosition(new THREE.Vector3())).x);
    const lane = this.lanes.find(candidate => candidate.side === side);
    if (!lane || lane.visit) return undefined;
    const bay = ship.getObjectByName(CARGO_BAY_NAMES[lane.nextBay]);
    const incoming = bay?.children[0];
    if (!bay || !incoming) return undefined;
    const crane = lane.cranes[lane.nextBay];
    const outgoing = lane.outbound;
    const shipSlot = this.port.worldToLocal(bay.getWorldPosition(new THREE.Vector3()));
    const handoff = new THREE.Vector3(side * FREIGHT_HANDOFF_X, this.top, shipSlot.z);
    const storageIndex = lane.storageIndex === 0 ? 1 : 0;
    const queue: Move[] = [];

    this.craneTransfer(queue, crane, incoming, shipSlot, handoff, () => this.port.attach(incoming));
    this.yardTransfer(queue, lane, incoming, handoff, lane.storage[storageIndex]);
    this.yardTransfer(queue, lane, outgoing, lane.storage[lane.storageIndex], handoff);
    this.craneTransfer(queue, crane, outgoing, handoff, shipSlot, undefined, () => this.storeOnShip(bay, outgoing));

    let index = 0, elapsed = 0, finished = false;
    const visit: CargoVisit = {
      step: dt => {
        if (finished) return true;
        while (index < queue.length) {
          const move = queue[index];
          const spend = Math.min(dt, move.seconds - elapsed);
          elapsed += spend;
          dt -= spend;
          move.apply(move.seconds ? eased(elapsed / move.seconds) : 1);
          if (elapsed < move.seconds) return false;
          index++;
          elapsed = 0;
        }
        lane.storageIndex = storageIndex;
        lane.outbound = incoming;
        lane.nextBay = (lane.nextBay + 1) % CARGO_BAY_NAMES.length;
        this.release(lane, crane);
        finished = true;
        return true;
      },
      cancel: () => {
        if (finished) return;
        this.storeOnShip(bay, incoming);
        this.port.add(outgoing);
        outgoing.position.copy(lane.storage[lane.storageIndex]);
        this.release(lane, crane);
        finished = true;
      },
    };
    lane.visit = visit;
    return visit;
  }

  dispose(): void {
    this.disposed = true;
    for (const lane of this.lanes) lane.visit?.cancel();
    operations.delete(this.port);
  }

  private storeOnShip(bay: THREE.Object3D, container: THREE.Object3D): void {
    bay.add(container);
    container.position.set(0, 0, 0);
    container.rotation.set(0, 0, 0);
    container.scale.setScalar(1);
  }

  private release(lane: YardLane, crane: FreightCrane): void {
    crane.positionHook(lane.side * FREIGHT_HANDOFF_X, crane.homeZ, this.top + .92);
    lane.visit = undefined;
  }

  private craneTransfer(queue: Move[], crane: FreightCrane, cargo: THREE.Object3D, from: THREE.Vector3,
    to: THREE.Vector3, pickup?: () => void, drop?: () => void): void {
    const safe = this.top + .88;
    const highFrom = new THREE.Vector3(from.x, safe, from.z);
    const highTo = new THREE.Vector3(to.x, safe, to.z);
    const hook = (point: THREE.Vector3) => crane.positionHook(point.x, point.z, point.y + FREIGHT_LOAD_HEIGHT);
    const carry = (point: THREE.Vector3) => { hook(point); cargo.position.copy(point); };
    const move = (a: THREE.Vector3, b: THREE.Vector3, apply: (point: THREE.Vector3) => void) =>
      queue.push(this.move(a, b, apply, .67));

    move(new THREE.Vector3(crane.side * FREIGHT_HANDOFF_X, safe, crane.homeZ), highFrom, hook);
    move(highFrom, from, hook);
    if (pickup) queue.push({ seconds: 0, apply: pickup });
    move(from, highFrom, carry);
    move(highFrom, highTo, carry);
    move(highTo, to, carry);
    if (drop) queue.push({ seconds: 0, apply: drop });
    move(to, highTo, hook);
  }

  private yardTransfer(queue: Move[], lane: YardLane, cargo: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3): void {
    const x = lane.side * FREIGHT_HANDOFF_X;
    const high = this.top + .21;
    const home = new THREE.Vector3(x, high, .12);
    const raise = (p: THREE.Vector3) => new THREE.Vector3(x, high, p.z);
    const grip = (point: THREE.Vector3) => lane.stacker.position(point.z + STACKER_REACH,
      new THREE.Vector3(point.x, point.y + FREIGHT_LOAD_HEIGHT, point.z));
    const carry = (point: THREE.Vector3) => { grip(point); cargo.position.copy(point); };
    const move = (a: THREE.Vector3, b: THREE.Vector3, apply: (point: THREE.Vector3) => void) =>
      queue.push(this.move(a, b, apply, 1.12));

    move(home, raise(from), grip);
    move(raise(from), from, grip);
    move(from, raise(from), carry);
    move(raise(from), raise(to), carry);
    move(raise(to), to, carry);
    move(to, raise(to), grip);
    move(raise(to), home, grip);
  }

  private move(from: THREE.Vector3, to: THREE.Vector3, apply: (point: THREE.Vector3) => void, speed: number): Move {
    const point = new THREE.Vector3();
    return { seconds: from.distanceTo(to) / speed, apply: t => apply(point.lerpVectors(from, to, t)) };
  }
}
