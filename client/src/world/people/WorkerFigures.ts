import * as THREE from 'three';
import { CELL_SIZE, type CityState } from '@cityzen/shared';
import { groundAt } from '../ground.js';
import { HUMAN_HEIGHT } from '../HumanScale.js';
import { WALK_Y } from '../RoadSurface.js';
import { MAX_WORKERS, workerAssignments, vehicleCrewAssignments, type WorkerAssignment, type WorkerRole } from './WorkerAssignments.js';
import { advanceWorker, BOARDING_SECONDS, recallWorker, workerMotion, workerPosition, type WorkerMotion } from './WorkerMotion.js';
import { WorkerEquipment } from './WorkerEquipment.js';
import type { EmergencyCrewControl, EmergencyCrewVehicle } from './EmergencyCrewControl.js';
import { CharacterCarPose } from '../explore/CharacterCarPose.js';
import { poseAmbulanceRearDoors, poseEmergencyVehicleDoor, poseGarbageHopper, posePoliceFrontDoor, posePoliceRearDoor } from './EmergencyVehicleDoors.js';
import { AmbulanceGurneySequence, type GurneyWorkerPose } from './AmbulanceGurneySequence.js';
import { GarbageCrewSequence, type GarbageWorkerPose } from './GarbageCrewSequence.js';
import { PoliceCrewSequence, type PoliceWorkerPose } from './PoliceCrewSequence.js';

interface WorkerModel { scene: THREE.Group; clips: Record<'idle' | 'walk' | 'work', THREE.AnimationClip>; height: number; stride: number }
interface Worker extends WorkerMotion {
  group: THREE.Group; mixer?: THREE.AnimationMixer; figure?: THREE.Object3D;
  actions?: Record<'idle' | 'walk' | 'work', THREE.AnimationAction>;
  stride?: number;
  equipment?: WorkerEquipment;
  carPose?: CharacterCarPose;
}
const models = new Map<WorkerRole, Promise<WorkerModel>>();

function load(role: WorkerRole): Promise<WorkerModel> {
  let pending = models.get(role);
  if (!pending) {
    pending = import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
      const { scene, animations } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/workers/${role}.glb`);
      const clips = Object.fromEntries(['idle', 'walk', 'work'].map(name => [name, THREE.AnimationClip.findByName(animations, name)])) as WorkerModel['clips'];
      const height = Number(scene.userData.height);
      const stride = Number(scene.userData.stride_walk) * HUMAN_HEIGHT / height / CELL_SIZE;
      if (Object.values(clips).some(clip => !clip) || !Number.isFinite(height) || height <= 0
        || !Number.isFinite(stride) || stride <= 0) throw new Error(`Invalid ${role} worker asset`);
      return { scene, clips, height, stride };
    }).catch(error => { models.delete(role); throw error; });
    models.set(role, pending);
  }
  return pending;
}

/** Small, bounded crews; geometry and textures are shared across towns and workers. */
export class WorkerFigures {
  readonly group = new THREE.Group();
  private workers = new Map<string, Worker>();
  private state: CityState | null = null;
  private tick = -1;
  private gameTime = -1;
  private transportOnly = false;
  private incidentKey = '';
  private crews = new Map<string, { vehicle: EmergencyCrewVehicle; ids: string[]; recalling: boolean; gurney?: AmbulanceGurneySequence; garbage?: GarbageCrewSequence; police?: PoliceCrewSequence }>();

  constructor(private vehicleMode = false) { this.group.name = 'city-workers'; }

  /** The traffic controller holds the actual vehicle until this crew is back inside it. */
  vehicleControl(): EmergencyCrewControl {
    this.vehicleMode = true;
    this.tick = -1;
    return {
      deploy: vehicle => {
        if (this.crews.has(vehicle.incidentId)) return true;
        if (!this.state) return false;
        const assignments = vehicleCrewAssignments(this.state, vehicle);
        if (!assignments.length) return false;
        for (const [id, worker] of this.workers) {
          if (this.workers.size + assignments.length <= MAX_WORKERS) break;
          if (!worker.assignment.vehicle) this.remove(id, worker);
        }
        if (this.workers.size + assignments.length > MAX_WORKERS) return false;
        const gurney = vehicle.kind === 'ambulance' ? new AmbulanceGurneySequence(vehicle, assignments, this.group) : undefined;
        const garbage = vehicle.kind === 'garbage' ? new GarbageCrewSequence(vehicle, assignments, this.group) : undefined;
        const police = vehicle.kind === 'police' ? new PoliceCrewSequence(vehicle, assignments, this.group) : undefined;
        this.crews.set(vehicle.incidentId, { vehicle, ids: assignments.map(a => a.id), recalling: false, gurney, garbage, police });
        for (const assignment of assignments) this.create(assignment);
        return true;
      },
      working: id => {
        const crew = this.crews.get(id);
        if (!crew) return true;
        if (crew.gurney) return crew.gurney.isWorking();
        if (crew.garbage) return crew.garbage.isWorking();
        if (crew.police) return crew.police.isWorking();
        return crew.ids.every(id => this.workers.get(id)?.phase === 'working' || !this.workers.has(id));
      },
      recall: id => {
        const crew = this.crews.get(id);
        if (!crew) return;
        crew.recalling = true;
        if (crew.gurney || crew.garbage || crew.police) {
          crew.gurney?.recall();
          crew.garbage?.recall();
          crew.police?.recall();
          for (const wid of crew.ids) {
            const worker = this.workers.get(wid);
            if (worker && !worker.figure) this.remove(wid, worker);
          }
          return;
        }
        for (const id of crew.ids) {
          const worker = this.workers.get(id);
          if (worker && !worker.figure) this.remove(id, worker);
          else if (worker) recallWorker(worker);
        }
      },
      aboard: id => this.crews.get(id)?.ids.every(id => !this.workers.has(id)) ?? true,
      release: id => {
        const crew = this.crews.get(id);
        if (crew) for (const id of crew.ids) { const worker = this.workers.get(id); if (worker) this.remove(id, worker); }
        if (crew) {
          crew.gurney?.dispose();
          crew.garbage?.dispose();
          crew.police?.dispose();
          for (const side of [-1, 1]) poseEmergencyVehicleDoor(crew.vehicle, side, 0);
          if (crew.vehicle.kind === 'ambulance') poseAmbulanceRearDoors(crew.vehicle.mesh, 0);
          if (crew.vehicle.kind === 'garbage') poseGarbageHopper(crew.vehicle.mesh, 0, 0);
          if (crew.vehicle.kind === 'police') {
            posePoliceFrontDoor(crew.vehicle.mesh, -1, 0);
            posePoliceFrontDoor(crew.vehicle.mesh, 1, 0);
            posePoliceRearDoor(crew.vehicle.mesh, -1, 0);
            posePoliceRearDoor(crew.vehicle.mesh, 1, 0);
          }
        }
        this.crews.delete(id);
      },
    };
  }

  update(dt: number, state: CityState | null, transportOnly = false): void {
    if (!state) { this.clear(); return; }
    if (this.state && state.id !== this.state.id) this.clear();
    // Arrival/resolution messages can mutate incidents between clock ticks, including while paused.
    const incidentKey = (state?.emergencies ?? []).map(e => `${e.id}:${e.buildingId}:${e.respondingAtTick}`).join('|');
    if (state !== this.state || state?.tick !== this.tick || state?.clock?.gameTimeMs !== this.gameTime
      || transportOnly !== this.transportOnly || incidentKey !== this.incidentKey) {
      const viewChanged = transportOnly !== this.transportOnly;
      this.state = state;
      this.tick = state?.tick ?? -1;
      this.gameTime = state?.clock?.gameTimeMs ?? -1;
      this.transportOnly = transportOnly;
      this.incidentKey = incidentKey;
      const vehicleIds = [...this.crews.values()].flatMap(crew => crew.ids).filter(id => this.workers.has(id));
      const sites = new Set([...this.crews.values()].map(crew => crew.vehicle.siteId).filter(Boolean));
      const assignments = workerAssignments(state, transportOnly, !this.vehicleMode, !this.vehicleMode)
        .filter(a => ![...sites].some(id => a.id.startsWith(`construction:${id}:`)))
        .slice(0, MAX_WORKERS - vehicleIds.length);
      const ids = new Set(assignments.map(a => a.id));
      for (const id of vehicleIds) ids.add(id);
      for (const [id, worker] of this.workers) if (!ids.has(id)) {
        if (viewChanged || !worker.figure) this.remove(id, worker);
        else recallWorker(worker);
      }
      for (const assignment of assignments) {
        // Active jobs take priority over crews already walking out.
        if (!this.workers.has(assignment.id) && this.workers.size >= MAX_WORKERS) {
          const leaving = [...this.workers].find(([, worker]) => worker.phase === 'leaving');
          if (leaving) this.remove(...leaving);
        }
        const worker = this.workers.get(assignment.id) ?? this.create(assignment);
        worker.assignment = assignment;
        if (worker.phase === 'leaving') worker.phase = 'approaching';
      }
    }
    const elapsed = Math.max(0, dt) * (state.clock?.speed ?? 1);
    const seqPoses = new Map<string, GurneyWorkerPose | GarbageWorkerPose | PoliceWorkerPose>();
    const suppressEquipIds = new Set<string>();
    for (const crew of this.crews.values()) {
      const seq = crew.gurney ?? crew.garbage ?? crew.police;
      if (!seq) continue;
      const crewWorkers = crew.ids.map(wid => this.workers.get(wid)).filter((w): w is Worker => !!w);
      const anyFigure = crewWorkers.some(w => !!w.figure);
      if (!anyFigure) continue;
      const allDisembarked = crewWorkers.length > 0 && crewWorkers.every(w => w.phase !== 'disembarking');
      const anyDisembarking = crewWorkers.some(w => w.phase === 'disembarking' && w.transition >= 0);
      const poses = seq.update(elapsed, allDisembarked, anyDisembarking, crewWorkers.length);
      if (poses) {
        for (let i = 0; i < crewWorkers.length; i++) {
          seqPoses.set(crewWorkers[i].assignment.id, poses[i]);
          if (crew.garbage) suppressEquipIds.add(crewWorkers[i].assignment.id);
        }
      } else if (seq.stage === 'boarding') {
        for (const w of crewWorkers) {
          if (w.phase !== 'boarding' && w.phase !== 'finished') {
            w.phase = 'boarding';
            w.transition = 0;
            w.distance = 0;
          }
        }
      }
    }
    for (const [id, worker] of this.workers) {
      const gPose = seqPoses.get(id);
      const suppressEquipment = suppressEquipIds.has(id);
      const distance = gPose ? gPose.distanceDelta : (worker.figure ? advanceWorker(worker, elapsed) : 0);
      if (gPose) worker.phase = gPose.phase;
      if (worker.phase === 'finished') { this.remove(id, worker); continue; }
      const at = gPose ?? workerPosition(worker);
      const boarding = worker.phase === 'disembarking' || worker.phase === 'boarding';
      const transition = Math.max(0, Math.min(1, worker.transition / BOARDING_SECONDS));
      const seated = boarding ? worker.phase === 'boarding' ? transition : 1 - transition : 0;
      const seatLift = worker.assignment.role === 'police' || worker.assignment.role === 'construction' ? -.04 : .02;
      worker.group.visible = !(transportOnly && worker.assignment.vehicle
        && (worker.assignment.role !== 'construction' || !worker.assignment.transportWork)) && worker.transition >= 0;
      worker.group.position.set(at.x * CELL_SIZE,
        groundAt(at.x, at.z) + (at.lift ?? (worker.assignment.sidewalk && !boarding ? WALK_Y : 0)) + seated * seatLift, at.z * CELL_SIZE);
      const turn = THREE.MathUtils.euclideanModulo(at.yaw - worker.group.rotation.y + Math.PI, Math.PI * 2) - Math.PI;
      worker.group.rotation.y += turn * (1 - Math.exp(-elapsed * 12));
      worker.group.userData.phase = worker.phase;
      if (worker.actions) {
        const { idle, walk, work } = worker.actions;
        const moving = worker.phase === 'approaching' || worker.phase === 'leaving';
        walk.weight = THREE.MathUtils.damp(walk.weight, moving ? 1 : 0, 12, elapsed);
        work.weight = THREE.MathUtils.damp(work.weight, worker.phase === 'working' ? 1 : 0, 10, elapsed);
        idle.weight = Math.max(0, 1 - walk.weight - work.weight);
        walk.time = (walk.time + distance / worker.stride! * walk.getClip().duration) % walk.getClip().duration;
        worker.mixer!.update(elapsed);
        if (boarding) worker.carPose?.apply(seated, Math.sin(transition * Math.PI) * .4);
        worker.equipment?.update(!suppressEquipment && worker.phase === 'working' && work.weight > .5, work.time);
      }
    }
    for (const crew of this.crews.values()) {
      for (const side of [-1, 1]) {
        let open = 0;
        for (const id of crew.ids) {
          const worker = this.workers.get(id);
          if (!worker || worker.assignment.vehicle?.side !== side || worker.transition < 0) continue;
          if (worker.phase === 'disembarking' || worker.phase === 'boarding') {
            const p = Math.max(0, Math.min(1, worker.transition / BOARDING_SECONDS));
            open = Math.max(open, Math.min(1, p * 5, (1 - p) * 5));
          }
        }
        poseEmergencyVehicleDoor(crew.vehicle, side, open);
      }
    }
  }

  private create(assignment: WorkerAssignment): Worker {
    const worker: Worker = { ...workerMotion(assignment), group: new THREE.Group() };
    const at = workerPosition(worker);
    worker.group.position.set(at.x * CELL_SIZE, groundAt(at.x, at.z) + (at.lift ?? 0), at.z * CELL_SIZE);
    worker.group.visible = false;
    worker.group.rotation.y = workerPosition(worker).yaw;
    worker.group.name = assignment.id;
    worker.group.userData.role = assignment.role;
    this.workers.set(assignment.id, worker);
    this.group.add(worker.group);
    void Promise.all([load(assignment.role), import('three/addons/utils/SkeletonUtils.js')]).then(([model, { clone }]) => {
      // A job may finish, or the town may close, while its asset is loading.
      if (this.workers.get(assignment.id) !== worker) return;
      const figure = clone(model.scene);
      figure.scale.setScalar(HUMAN_HEIGHT / model.height);
      figure.traverse(object => {
        if (object instanceof THREE.Mesh) {
          object.receiveShadow = true;
          object.castShadow = false;
          object.frustumCulled = false;
        }
      });
      worker.figure = figure;
      worker.mixer = new THREE.AnimationMixer(figure);
      worker.actions = Object.fromEntries(Object.entries(model.clips).map(([name, clip]) => [name, worker.mixer!.clipAction(clip).play()])) as Worker['actions'];
      const { idle, walk, work } = worker.actions!;
      idle.weight = assignment.vehicle ? 1 : 0;
      work.weight = 0;
      walk.weight = assignment.vehicle ? 0 : 1;
      walk.paused = true; // Its phase follows distance, not wall-clock time.
      worker.stride = model.stride;
      // Independent breathing phases, stable across reloads.
      const hash = [...assignment.id].reduce((value, char) => (Math.imul(value, 31) + char.charCodeAt(0)) >>> 0, 0);
      idle.time = hash % 1000 / 1000 * model.clips.idle.duration;
      work.time = hash % 1000 / 1000 * model.clips.work.duration;
      worker.mixer.update(0);
      // Car-pose helper uses +X forward; the worker model uses +Z.
      const frame = new THREE.Group(); frame.rotation.y = -Math.PI / 2;
      figure.rotation.y = Math.PI / 2; frame.add(figure); worker.group.add(frame);
      worker.carPose = new CharacterCarPose(frame);
      worker.equipment = new WorkerEquipment(assignment.role, worker.group, figure);
    }).catch(error => {
      console.warn(`${assignment.role} worker model unavailable`, error);
      // A failed model must never strand a responding vehicle waiting for an invisible crew.
      if (this.workers.get(assignment.id) === worker) this.remove(assignment.id, worker);
    });
    return worker;
  }

  private remove(id: string, worker: Worker): void {
    worker.equipment?.dispose();
    worker.mixer?.stopAllAction();
    if (worker.figure) {
      worker.mixer?.uncacheRoot(worker.figure);
      worker.figure.traverse(object => { if (object instanceof THREE.SkinnedMesh) object.skeleton.dispose(); });
    }
    worker.group.removeFromParent();
    this.workers.delete(id);
  }

  clear(): void {
    for (const crew of this.crews.values()) {
      crew.gurney?.dispose();
      crew.garbage?.dispose();
      for (const side of [-1, 1]) poseEmergencyVehicleDoor(crew.vehicle, side, 0);
      if (crew.vehicle.kind === 'ambulance') poseAmbulanceRearDoors(crew.vehicle.mesh, 0);
      if (crew.vehicle.kind === 'garbage') poseGarbageHopper(crew.vehicle.mesh, 0, 0);
    }
    for (const [id, worker] of this.workers) this.remove(id, worker);
    this.state = null;
    this.tick = this.gameTime = -1;
    this.incidentKey = '';
    this.crews.clear();
  }
}
