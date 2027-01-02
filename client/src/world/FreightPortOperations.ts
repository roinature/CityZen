import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { CARGO_BAY_NAMES } from './CargoShip.js';
import { FREIGHT_CONTAINER_20, yardContainer } from './FreightContainers.js';
import { addFreightPortAsset } from './FreightPortAssets.js';
import { FREIGHT_CRANE_LIFT } from './MaritimeLayout.js';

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

export interface FreightTruckJob {
  readonly active: boolean;
  pickup(bed: THREE.Group, dt: number): boolean;
  acceptDelivery(bed: THREE.Group): THREE.Object3D | undefined;
  finishDelivery(): void;
  dropoff(bed: THREE.Group, dt: number): boolean;
  cancel(): void;
}

export interface PortTruckBay {
  x: number;
  z: number;
  /** Along the port's shore-facing apron, in either direction. */
  dx: number;
  dz: number;
}

interface Move {
  seconds: number;
  apply(progress: number): void;
}

export const FREIGHT_HANDOFF_X = 1.51;
const STASH_X = .96;
const STACKER_REACH = .46;
const STACKER_HOME_Z = -.68;
const up = new THREE.Vector3(0, 1, 0);
const eased = (t: number) => t * t * (3 - 2 * t);
const operations = new WeakMap<THREE.Group, FreightPortOperations>();

export function freightPortOperations(model: THREE.Group): FreightPortOperations | undefined {
  return operations.get(model);
}


class ReachStacker {
  readonly chassis = new THREE.Group();
  private readonly boom: THREE.Mesh;
  private readonly spreader: THREE.Mesh;

  constructor(port: THREE.Group, side: number, top: number) {
    this.chassis.name = side < 0 ? 'working-reach-stacker-west' : 'working-reach-stacker-east';
    addFreightPortAsset(this.chassis, side < 0 ? 'reach-stacker-chassis-1' : 'reach-stacker-chassis-2', [{ x: 0, y: 0, z: 0 }]);
    this.chassis.children[0]?.scale.set(1, 1, .86);
    // No shadow: it drives about, and a moving caster redraws the whole shadow map every frame.
    this.chassis.traverse(part => { part.castShadow = false; });
    this.chassis.position.set(side * FREIGHT_HANDOFF_X, top, 0);
    this.chassis.rotation.y = Math.PI / 2;
    port.add(this.chassis);

    const steel = new THREE.MeshStandardMaterial({ color: 0x4a5154, roughness: .64 });
    this.boom = new THREE.Mesh(new THREE.BoxGeometry(.065, 1, .058), steel);
    this.boom.name = 'reach-stacker-boom';
    this.spreader = new THREE.Mesh(new THREE.BoxGeometry(.46, .022, FREIGHT_CONTAINER_20.d * .91), steel);
    this.spreader.name = 'reach-stacker-spreader';
    port.add(this.boom, this.spreader);
  }

  position(z: number, grip: THREE.Vector3, x = this.chassis.position.x, yaw = Math.PI / 2): void {
    const base = this.chassis.position;
    base.set(x, base.y, z);
    this.chassis.rotation.y = yaw;
    this.spreader.position.copy(grip);
    const pivot = new THREE.Vector3(base.x - Math.cos(yaw) * .12, base.y + .245, z + Math.sin(yaw) * .12);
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
  pendingImport?: boolean;
  truck?: FreightTruckJob;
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
      stacker.position(STACKER_HOME_Z + STACKER_REACH, new THREE.Vector3(side * FREIGHT_HANDOFF_X, top + .26, STACKER_HOME_Z));
      return { cranes: cranes.filter(crane => crane.side === side), stacker, side, outbound, storage, storageIndex: 0, nextBay: 0 };
    });
    operations.set(port, this);
  }

  startVisit(ship: THREE.Group): CargoVisit | undefined {
    if (this.disposed) return undefined;
    const side = Math.sign(this.port.worldToLocal(ship.getWorldPosition(new THREE.Vector3())).x);
    const lane = this.lanes.find(candidate => candidate.side === side);
    if (!lane || lane.visit || lane.truck) return undefined;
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
        lane.pendingImport = true;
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

  truckBay(): PortTruckBay {
    const stop = this.port.localToWorld(new THREE.Vector3(.66, this.top, 1.24));
    const heading = this.port.localToWorld(new THREE.Vector3(1.66, this.top, 1.24)).sub(stop);
    return { x: stop.x / CELL_SIZE, z: stop.z / CELL_SIZE, dx: Math.round(heading.x / CELL_SIZE), dz: Math.round(heading.z / CELL_SIZE) };
  }

  waitingForRoadCargo(ship: THREE.Group): boolean {
    const side = Math.sign(this.port.worldToLocal(ship.getWorldPosition(new THREE.Vector3())).x);
    return !!this.lanes.find(lane => lane.side === side)?.truck;
  }

  hasTruckLoad(): boolean {
    return !this.disposed && !this.lanes.some(lane => lane.truck)
      && this.lanes.some(lane => lane.pendingImport && !lane.visit);
  }

  reserveTruck(): FreightTruckJob | undefined {
    if (!this.hasTruckLoad()) return undefined;
    const lane = this.lanes.find(candidate => candidate.pendingImport && !candidate.visit)!;
    const cargo = lane.outbound;
    const storage = lane.storage[lane.storageIndex];
    let stage: 'pickup' | 'road' | 'return' | 'done' = 'pickup';
    let animate: ((dt: number) => boolean) | undefined;
    let returning: THREE.Object3D | undefined;
    let truckBed: THREE.Group | undefined;
    const finish = () => {
      lane.truck = undefined;
      stage = 'done';
    };
    const job: FreightTruckJob = {
      get active() { return stage !== 'done'; },
      pickup: (bed, dt) => {
        if (stage !== 'pickup') return stage === 'road';
        const target = this.port.worldToLocal(bed.getWorldPosition(new THREE.Vector3()));
        animate ??= this.truckTransfer(lane, cargo, storage, target, true);
        if (!animate(dt)) return false;
        stage = 'road';
        truckBed = bed;
        animate = undefined;
        this.storeOnShip(bed, cargo);
        return true;
      },
      acceptDelivery: bed => {
        if (stage !== 'road' || cargo.parent !== bed) return undefined;
        return cargo;
      },
      finishDelivery: () => { if (stage === 'road') stage = 'return'; },
      dropoff: (bed, dt) => {
        if (stage !== 'return') return false;
        if (!returning) {
          returning = bed.children[0];
          if (!returning) return false;
          const from = this.port.worldToLocal(bed.getWorldPosition(new THREE.Vector3()));
          this.port.attach(returning);
          animate = this.truckTransfer(lane, returning, from, storage, false);
        }
        if (!animate!(dt)) return false;
        lane.outbound = returning;
        lane.pendingImport = false;
        finish();
        return true;
      },
      cancel: () => {
        if (stage === 'done') return;
        if (stage === 'return') {
          const replacement = returning ?? truckBed?.children[0];
          if (replacement) {
            lane.outbound = replacement;
            this.port.add(replacement);
            lane.outbound.position.copy(storage);
            lane.outbound.rotation.set(0, 0, 0);
          } else {
            lane.outbound = yardContainer(0x596674);
            lane.outbound.position.copy(storage);
            this.port.add(lane.outbound);
          }
          lane.pendingImport = false;
        } else {
          this.port.attach(cargo);
          cargo.position.copy(storage);
        }
        finish();
      },
    };
    lane.truck = job;
    return job;
  }

  /** The stacker crosses the apron clear of the control tower and services the rear of the flatbed. */
  private truckTransfer(lane: YardLane, cargo: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3, outbound: boolean) {
    const laneX = lane.side * FREIGHT_HANDOFF_X;
    const high = this.top + .21;
    const store = outbound ? from : to;
    const truck = outbound ? to : from;
    const sea = Math.PI / 2, shore = -sea;
    const lanePoint = (z: number) => new THREE.Vector3(laneX, high, z);
    const staging = new THREE.Vector3(truck.x, high, STACKER_HOME_Z);
    const approach = new THREE.Vector3(truck.x, high, truck.z - .29);
    const points = [
      { grip: lanePoint(STACKER_HOME_Z), x: laneX, z: STACKER_HOME_Z + STACKER_REACH, yaw: sea },
      { grip: lanePoint(store.z), x: laneX, z: store.z + STACKER_REACH, yaw: sea },
      { grip: store, x: laneX, z: store.z + STACKER_REACH, yaw: sea },
      { grip: lanePoint(store.z), x: laneX, z: store.z + STACKER_REACH, yaw: sea },
      { grip: lanePoint(STACKER_HOME_Z), x: laneX, z: STACKER_HOME_Z + STACKER_REACH, yaw: sea },
      { grip: staging, x: truck.x, z: STACKER_HOME_Z + STACKER_REACH, yaw: sea },
      { grip: approach, x: truck.x, z: approach.z - STACKER_REACH, yaw: shore },
      { grip: truck, x: truck.x, z: truck.z - STACKER_REACH, yaw: shore },
    ];
    if (!outbound) points.reverse();
    let leg = 1, elapsed = 0;
    const at = new THREE.Vector3(), hook = new THREE.Vector3();
    return (dt: number) => {
      while (leg < points.length) {
        const a = points[leg - 1], b = points[leg];
        const duration = Math.max(a.grip.distanceTo(b.grip), Math.hypot(b.x - a.x, b.z - a.z)) / .92;
        const spend = Math.min(dt, duration - elapsed);
        elapsed += spend;
        dt -= spend;
        const t = duration ? eased(elapsed / duration) : 1;
        at.lerpVectors(a.grip, b.grip, t);
        hook.copy(at);
        hook.y += FREIGHT_CONTAINER_20.h;
        lane.stacker.position(THREE.MathUtils.lerp(a.z, b.z, t), hook,
          THREE.MathUtils.lerp(a.x, b.x, t), THREE.MathUtils.lerp(a.yaw, b.yaw, t));
        if (outbound ? leg >= 3 : leg <= 5) cargo.position.copy(at);
        if (elapsed < duration) return false;
        leg++;
        elapsed = 0;
      }
      return true;
    };
  }

  dispose(): void {
    this.disposed = true;
    for (const lane of this.lanes) {
      lane.visit?.cancel();
      lane.truck?.cancel();
    }
    operations.delete(this.port);
  }

  private storeOnShip(bay: THREE.Object3D, container: THREE.Object3D): void {
    bay.add(container);
    container.position.set(0, 0, 0);
    container.rotation.set(0, 0, 0);
    container.scale.setScalar(1);
  }

  private release(lane: YardLane, crane: FreightCrane): void {
    crane.positionHook(lane.side * FREIGHT_HANDOFF_X, crane.homeZ, this.top + FREIGHT_CRANE_LIFT - .18);
    lane.visit = undefined;
  }

  private craneTransfer(queue: Move[], crane: FreightCrane, cargo: THREE.Object3D, from: THREE.Vector3,
    to: THREE.Vector3, pickup?: () => void, drop?: () => void): void {
    const safe = this.top + FREIGHT_CRANE_LIFT;
    const highFrom = new THREE.Vector3(from.x, safe, from.z);
    const highTo = new THREE.Vector3(to.x, safe, to.z);
    const hook = (point: THREE.Vector3) => crane.positionHook(point.x, point.z, point.y + FREIGHT_CONTAINER_20.h);
    const carry = (point: THREE.Vector3) => { hook(point); cargo.position.copy(point); };
    let fromYaw = 0;
    const move = (a: THREE.Vector3, b: THREE.Vector3, apply: (point: THREE.Vector3) => void) =>
      queue.push(this.move(a, b, apply, .67));

    move(new THREE.Vector3(crane.side * FREIGHT_HANDOFF_X, safe, crane.homeZ), highFrom, hook);
    move(highFrom, from, hook);
    queue.push({ seconds: 0, apply: () => { pickup?.(); fromYaw = cargo.rotation.y; } });
    move(from, highFrom, carry);
    queue.push(this.move(highFrom, highTo, (point, progress) => {
      carry(point);
      cargo.rotation.y = THREE.MathUtils.lerp(fromYaw, drop ? -Math.PI / 2 : 0, progress);
    }, .67));
    move(highTo, to, carry);
    if (drop) queue.push({ seconds: 0, apply: drop });
    move(to, highTo, hook);
  }

  private yardTransfer(queue: Move[], lane: YardLane, cargo: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3): void {
    const x = lane.side * FREIGHT_HANDOFF_X;
    const high = this.top + .21;
    const home = new THREE.Vector3(x, high, STACKER_HOME_Z);
    const raise = (p: THREE.Vector3) => new THREE.Vector3(x, high, p.z);
    const grip = (point: THREE.Vector3) => lane.stacker.position(point.z + STACKER_REACH,
      new THREE.Vector3(point.x, point.y + FREIGHT_CONTAINER_20.h, point.z), x);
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

  private move(from: THREE.Vector3, to: THREE.Vector3, apply: (point: THREE.Vector3, progress: number) => void, speed: number): Move {
    const point = new THREE.Vector3();
    return { seconds: from.distanceTo(to) / speed, apply: t => apply(point.lerpVectors(from, to, t), t) };
  }
}
