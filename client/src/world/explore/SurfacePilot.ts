import * as THREE from 'three';
import { CELL_METRES, UNITS_PER_METRE } from '@cityzen/shared';
import { createDeformation, type Deformation, type GroundStamp } from '../../vendor/groundsjs/reactive/index.js';
import { CAR_TRACK, type GroundTrack, type HoofShape } from './GroundTrack.js';

type GroundKind = 'ground' | 'road' | 'lot' | 'water' | 'steep' | 'outside';
const FIELD_SIZE_METRES = 36;
/** Metres rolled between two tyre contacts, and the furthest one step may go before it counts as a jump elsewhere. */
const ROLL_METRES = 0.5, JUMP_METRES = 6;
/** Metres between the hoofprints of one draft animal: four to a walking stride. */
const DRAFT_STEP_METRES = 0.45;

/** A contact as saved: hoofprints say which shape they are drawn with. */
type Mark = GroundStamp & { print?: HoofShape | 'tread'; surface?: 'paved' };

/** A moving GroundsJS contact field with marks drawn on CityZen's existing ground. */
export class SurfacePilot {
  private field: Deformation | null = null;
  private fieldOrigin: { x: number; z: number } | null = null;
  private cityId = '';
  private marks: Record<string, Mark[]> = {};
  private saveTimer: number | undefined;
  private lastCar: { x: number; z: number; yaw: number; treads?: GroundTrack['treads'] } | null = null;
  private treadTravel: number[] = [];
  private footSide: -1 | 1 = -1;
  /** Metres the team has walked since its last hoofprint, and how many it has left. */
  private teamWalked = 0;
  private teamSteps = 0;
  private rain = 0;
  private readonly visuals: GroundContactMarks;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly storage: Storage,
    private readonly worldId: string,
    private readonly surfaceAt: (x: number, z: number) => GroundKind,
    private readonly onSidewalk: (x: number, z: number) => boolean,
    private readonly terrainAt: (x: number, z: number) => number,
    contactAt: (x: number, z: number) => number = terrainAt,
  ) {
    this.visuals = new GroundContactMarks(scene, (x, z) => this.eligible(x, z) ? terrainAt(x, z) : contactAt(x, z));
  }

  private storageKey(): string { return `cityzen_surface_pilot_${this.worldId}_${this.cityId}`; }
  private cellKey(x: number, z: number): string { return `${x},${z}`; }
  private eligible(x: number, z: number): boolean {
    return this.surfaceAt(x, z) === 'ground' && !this.onSidewalk(x, z);
  }

  private markEligible(x: number, z: number, mark: Mark): boolean {
    if (this.eligible(x, z)) return true;
    const surface = this.surfaceAt(x, z);
    return mark.print === 'tread' && (surface === 'road' || surface === 'lot') && !this.onSidewalk(x, z);
  }

  private switchCity(cityId: string): void {
    if (cityId === this.cityId) return;
    this.flush();
    this.release();
    this.cityId = cityId;
    try {
      const parsed: unknown = JSON.parse(this.storage.getItem(this.storageKey()) ?? '{}');
      this.marks = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, Mark[]> : {};
    } catch { this.marks = {}; }
    this.visuals.changed();
  }

  private flush(): void {
    if (this.saveTimer !== undefined) globalThis.clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    if (!this.cityId) return;
    try { this.storage.setItem(this.storageKey(), JSON.stringify(this.marks)); } catch { /* storage may be disabled */ }
  }

  private release(): void {
    this.field?.dispose();
    this.field = null;
    this.fieldOrigin = null;
    this.visuals.hide();
    this.lastCar = null; this.treadTravel = [];
  }

  private ensure(cityId: string, x: number, z: number): Deformation {
    this.switchCity(cityId);
    const mx = x * CELL_METRES, mz = z * CELL_METRES;
    const origin = this.fieldOrigin;
    if (this.field && origin && Math.hypot(mx - origin.x, mz - origin.z) < FIELD_SIZE_METRES * 2.5) {
      this.field.move(mx, mz);
      return this.field;
    }
    this.field?.dispose();
    const ground = createDeformation({
      material: 'mud', quality: 'low', size: FIELD_SIZE_METRES, centre: [mx, mz],
      depth: 0.055, relief: 0, seed: 815,
      height: (px, pz) => this.terrainAt(px / CELL_METRES, pz / CELL_METRES) * CELL_METRES + 0.12,
    });
    this.field = ground;
    this.fieldOrigin = { x: mx, z: mz };
    const reach = FIELD_SIZE_METRES * 0.43;
    for (let cx = Math.floor((mx - reach) / CELL_METRES); cx <= Math.floor((mx + reach) / CELL_METRES); cx++) {
      for (let cz = Math.floor((mz - reach) / CELL_METRES); cz <= Math.floor((mz + reach) / CELL_METRES); cz++) {
        for (const mark of this.marks[this.cellKey(cx, cz)] ?? []) {
          if (mark.surface !== 'paved' && Math.abs(mark.x - mx) < reach && Math.abs(mark.z - mz) < reach) ground.stamp(mark);
        }
      }
    }
    return ground;
  }

  private stamp(cityId: string, x: number, z: number, mark: Mark): void {
    if (!this.markEligible(x, z, mark)) return;
    this.switchCity(cityId);
    if (this.eligible(x, z)) this.ensure(cityId, x, z).stamp(mark);
    else mark.surface = 'paved';
    const key = this.cellKey(Math.floor(x), Math.floor(z));
    const marks = this.marks[key] ?? (this.marks[key] = []);
    marks.push(mark);
    if (marks.length > 400) marks.splice(0, marks.length - 400);
    this.visuals.changed();
    if (this.saveTimer === undefined) this.saveTimer = globalThis.setTimeout(() => this.flush(), 1000);
  }

  footstep(cityId: string, x: number, z: number, yaw: number, strength: number): boolean {
    if (!this.eligible(x, z)) return false;
    this.footSide = this.footSide === -1 ? 1 : -1;
    const side = this.footSide;
    const rightX = Math.sin(yaw), rightZ = Math.cos(yaw);
    this.stamp(cityId, x, z, {
      kind: 'foot', x: x * CELL_METRES + rightX * side * 0.12,
      z: z * CELL_METRES + rightZ * side * 0.12,
      dx: Math.cos(yaw), dz: -Math.sin(yaw), side,
      width: 0.115, length: 0.27, pressure: Math.min(1, strength * 0.8),
    });
    return true;
  }

  /** One hoof coming down at (x, z), in cells; `size` is its length in metres. */
  hoofprint(cityId: string, x: number, z: number, yaw: number, shape: HoofShape, size: number, strength: number): void {
    this.stamp(cityId, x, z, {
      kind: 'body', print: shape, x: x * CELL_METRES, z: z * CELL_METRES,
      dx: Math.cos(yaw), dz: -Math.sin(yaw), width: size * 0.92, length: size, pressure: Math.min(1, strength),
    });
  }

  /** The wheels, and any team in front of them, as the vehicle rolls from `last` to `at`. */
  private roll(cityId: string, last: { x: number; z: number }, at: { x: number; z: number; yaw: number }, moved: number, track: GroundTrack): void {
    const fx = Math.cos(at.yaw), fz = -Math.sin(at.yaw), rx = Math.sin(at.yaw), rz = Math.cos(at.yaw);
    const stepX = (at.x - last.x) * CELL_METRES, stepZ = (at.z - last.z) * CELL_METRES;
    for (const { ahead, right } of track.wheels) {
      const x = at.x * CELL_METRES + fx * ahead + rx * right;
      const z = at.z * CELL_METRES + fz * ahead + rz * right;
      this.stamp(cityId, x / CELL_METRES, z / CELL_METRES, {
        kind: 'tyre', x, z, fromX: x - stepX, fromZ: z - stepZ,
        dx: fx, dz: fz, width: track.width, length: 0.36, pressure: 0.8, travel: moved,
      });
    }
    const { team } = track;
    if (!team) return;
    this.teamWalked += moved;
    while (this.teamWalked >= DRAFT_STEP_METRES) {
      this.teamWalked -= DRAFT_STEP_METRES;
      const side = this.teamSteps++ % 2 ? 1 : -1;
      const back = this.teamWalked / moved;
      team.animals.forEach(({ ahead, right }, i) => {
        // Side by side, but out of step with each other.
        const along = ahead + (i % 2) * DRAFT_STEP_METRES / 2, across = right + side * 0.16;
        const x = at.x * CELL_METRES - stepX * back + fx * along + rx * across;
        const z = at.z * CELL_METRES - stepZ * back + fz * along + rz * across;
        this.hoofprint(cityId, x / CELL_METRES, z / CELL_METRES, at.yaw, team.shape, team.size, 0.9);
      });
    }
  }

  /** Each belt measures its own arc length, including reversing and rotation about the hull. */
  private rollTreads(cityId: string, last: { x: number; z: number; yaw: number }, at: { x: number; z: number; yaw: number }, treads: NonNullable<GroundTrack['treads']>): void {
    const turn = Math.atan2(Math.sin(at.yaw - last.yaw), Math.cos(at.yaw - last.yaw));
    const steps = Math.max(1, Math.ceil(Math.abs(turn) / .08), Math.ceil(Math.hypot(at.x - last.x, at.z - last.z) * CELL_METRES / .25));
    const pose = (f: number) => ({ x: (last.x + (at.x - last.x) * f) * CELL_METRES, z: (last.z + (at.z - last.z) * f) * CELL_METRES, yaw: last.yaw + turn * f });
    const contact = (p: ReturnType<typeof pose>, belt: typeof treads[number]) => ({ x: p.x + Math.cos(p.yaw) * belt.ahead + Math.sin(p.yaw) * belt.right,
      z: p.z - Math.sin(p.yaw) * belt.ahead + Math.cos(p.yaw) * belt.right });
    for (let step = 1; step <= steps; step++) {
      const a = pose((step - 1) / steps), b = pose(step / steps);
      treads.forEach((belt, index) => {
        const p = contact(a, belt), q = contact(b, belt), distance = Math.hypot(q.x - p.x, q.z - p.z);
        if (distance < 1e-8) return;
        const pitch = Math.max(.06, belt.pitch), carried = this.treadTravel[index] ?? 0;
        for (let next = pitch - carried; next <= distance + 1e-8; next += pitch) {
          const f = Math.min(1, next / distance), yaw = a.yaw + (b.yaw - a.yaw) * f;
          const x = p.x + (q.x - p.x) * f, z = p.z + (q.z - p.z) * f;
          this.stamp(cityId, x / CELL_METRES, z / CELL_METRES, { kind: 'tyre', print: 'tread', x, z,
            dx: Math.cos(yaw), dz: -Math.sin(yaw), width: belt.width, length: pitch * .9, pressure: .98, travel: pitch });
        }
        const remainder = (carried + distance) % pitch;
        this.treadTravel[index] = remainder < 1e-8 || pitch - remainder < 1e-8 ? 0 : remainder;
      });
    }
  }

  /** Return support displacement in CityZen units; never changes building or road heights. */
  heightAt(x: number, z: number, base: number): number {
    if (!this.field || !this.eligible(x, z)) return base;
    const sample = this.field.surfaceAt(x * CELL_METRES, z * CELL_METRES);
    return base + (sample.height - sample.undisturbed) * UNITS_PER_METRE;
  }

  gripAt(x: number, z: number): number {
    if (!this.eligible(x, z)) return 1;
    const wetGrip = this.field?.surfaceAt(x * CELL_METRES, z * CELL_METRES).grip ?? 0.38;
    return THREE.MathUtils.lerp(0.82, wetGrip, this.rain);
  }

  /** `track` is what a driven vehicle presses into the ground: a car's four wheels if unset, nothing (in the air) if null. */
  update(dt: number, cityId: string | null, player: { x: number; z: number; yaw: number; kind: string; track?: GroundTrack | null } | null, rain: number): void {
    this.rain = THREE.MathUtils.clamp(rain, 0, 1);
    if (!cityId || !player || (player.kind !== 'walk' && player.kind !== 'drive' && player.kind !== 'horse')) { this.release(); return; }
    this.switchCity(cityId);
    const ground = this.ensure(cityId, player.x, player.z);
    const track = player.track === undefined ? CAR_TRACK : player.track;
    if (player.kind === 'drive' && track) {
      const last = this.lastCar;
      const moved = last ? Math.hypot(player.x - last.x, player.z - last.z) * CELL_METRES : Infinity;
      if (track.treads?.length) {
        if (last && last.treads === track.treads && moved < JUMP_METRES) this.rollTreads(cityId, last, player, track.treads);
        else this.treadTravel = [];
        this.lastCar = { x: player.x, z: player.z, yaw: player.yaw, treads: track.treads };
      } else {
        if (last && !last.treads && moved >= ROLL_METRES && moved < JUMP_METRES) this.roll(cityId, last, player, moved, track);
        // A slow vehicle covers the distance over several frames.
        if (moved >= ROLL_METRES || last?.treads) this.lastCar = { x: player.x, z: player.z, yaw: player.yaw };
      }
    } else { this.lastCar = null; this.treadTravel = []; }
    ground.step(Math.min(dt, 0.1));
    this.visuals.update(player.x, player.z, this.marks, (x, z, mark) => this.markEligible(x, z, mark));
  }

  dispose(): void { this.flush(); this.release(); this.visuals.dispose(); }
  save(): void { this.flush(); }
}

const MAX_VISIBLE = 1024;

type MarkShape = 'foot' | 'tyre' | 'tread' | 'tread-road' | HoofShape;
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

/** How deep each shape presses at (u, v), both -1 to 1, with v forward. */
const treadShoe = (u: number, v: number) => {
  const edge = clamp01((1 - Math.abs(u)) * 12) * clamp01((1 - Math.abs(v)) * 10);
  const grouser = Math.exp(-Math.pow((v - .08 * Math.abs(u)) / .17, 4));
  const shoe = .2 + .4 * Math.exp(-Math.pow((Math.abs(u) - .82) / .15, 4));
  return edge * Math.max(shoe, grouser);
};
const SHAPES: Record<MarkShape, (u: number, v: number) => number> = {
  tread: treadShoe,
  'tread-road': treadShoe,
  foot: (u, v) => Math.max(
    .8 * Math.exp(-2.1 * Math.pow(u / .72, 4) - 1.4 * Math.pow((v + .47) / .53, 4)),
    Math.exp(-1.8 * Math.pow(u / .85, 4) - 1.5 * Math.pow((v - .32) / .69, 4)),
  ),
  tyre: (u, v) => Math.max(0, 1 - Math.pow(Math.abs(u), 8)) * Math.max(0, 1 - Math.pow(Math.abs(v), 8)) * (.83 + .17 * Math.sin(v * 38)),
  // A horseshoe, open at the heel, around a shallower sole.
  hoof: (u, v) => {
    const r = Math.hypot(u, v), inside = clamp01((.96 - r) * 9);
    const rim = clamp01((r - .5) * 7);
    const heel = clamp01((-v - .35) * 6) * clamp01((.42 - Math.abs(u)) * 7);
    return inside * (.3 + .7 * rim) * (1 - .9 * heel);
  },
  // Two toes with a gap between them, narrowing to the front.
  cloven: (u, v) => clamp01((.96 - Math.hypot((Math.abs(u) - .46 + .12 * v) / .42, v)) * 5),
};

function markTexture(kind: MarkShape): THREE.DataTexture {
  const size = 64, data = new Uint8Array(size * size * 4);
  for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) {
    const shape = SHAPES[kind]((x + .5) / size * 2 - 1, (z + .5) / size * 2 - 1);
    const i = (z * size + x) * 4;
    const paved = kind === 'tread-road';
    data[i] = paved ? 48 : 59; data[i + 1] = paved ? 49 : 39; data[i + 2] = paved ? 46 : 25;
    data[i + 3] = Math.round(shape * (paved ? 78 : kind === 'tyre' ? 128 : 174));
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function markMesh(kind: MarkShape): THREE.InstancedMesh {
  const geometry = new THREE.PlaneGeometry(1, 1);
  geometry.rotateX(-Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({
    map: markTexture(kind), transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, MAX_VISIBLE);
  mesh.name = `grounds-${kind}-marks`;
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return mesh;
}

/** Draws only contacts, without a replacement terrain tile or a hard edge. */
export class GroundContactMarks {
  private readonly meshes: Record<MarkShape, THREE.InstancedMesh> = {
    foot: markMesh('foot'), tyre: markMesh('tyre'), tread: markMesh('tread'), 'tread-road': markMesh('tread-road'), hoof: markMesh('hoof'), cloven: markMesh('cloven'),
  };
  private readonly position = new THREE.Vector3();
  private readonly rotation = new THREE.Quaternion();
  private readonly yawRotation = new THREE.Quaternion();
  private readonly scale = new THREE.Vector3();
  private readonly matrix = new THREE.Matrix4();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly normal = new THREE.Vector3();
  private lastX = NaN;
  private lastZ = NaN;
  private dirty = true;

  constructor(private readonly scene: THREE.Scene, private readonly terrainAt: (x: number, z: number) => number) {
    scene.add(...Object.values(this.meshes));
  }

  changed(): void { this.dirty = true; }
  hide(): void { for (const mesh of Object.values(this.meshes)) mesh.count = 0; this.dirty = true; }

  private place(mesh: THREE.InstancedMesh, index: number, mark: Mark): void {
    const tyre = mark.kind === 'tyre' && mark.print !== 'tread';
    const fromX = tyre ? mark.fromX ?? mark.x : mark.x;
    const fromZ = tyre ? mark.fromZ ?? mark.z : mark.z;
    const x = (mark.x + fromX) * .5 * UNITS_PER_METRE;
    const z = (mark.z + fromZ) * .5 * UNITS_PER_METRE;
    const dx = tyre ? mark.x - fromX : mark.dx ?? 0;
    const dz = tyre ? mark.z - fromZ : mark.dz ?? -1;
    this.position.set(x, this.terrainAt(x, z) + .003, z);
    const reach = .02;
    this.normal.set(
      this.terrainAt(x - reach, z) - this.terrainAt(x + reach, z),
      2 * reach,
      this.terrainAt(x, z - reach) - this.terrainAt(x, z + reach),
    ).normalize();
    this.rotation.setFromUnitVectors(this.up, this.normal);
    this.yawRotation.setFromAxisAngle(this.up, Math.atan2(-dx, -dz));
    this.rotation.multiply(this.yawRotation);
    this.scale.set((mark.width ?? (tyre ? .24 : .115)) * UNITS_PER_METRE, 1,
      (tyre ? Math.max(.25, Math.hypot(mark.x - fromX, mark.z - fromZ) + .08) : mark.length ?? .27) * UNITS_PER_METRE);
    this.matrix.compose(this.position, this.rotation, this.scale);
    mesh.setMatrixAt(index, this.matrix);
  }

  update(x: number, z: number, marks: Record<string, Mark[]>, eligible: (x: number, z: number, mark: Mark) => boolean): void {
    if (!this.dirty && Math.hypot(x - this.lastX, z - this.lastZ) < .5) return;
    this.dirty = false; this.lastX = x; this.lastZ = z;
    for (const mesh of Object.values(this.meshes)) mesh.count = 0;
    const cx = Math.floor(x), cz = Math.floor(z);
    for (let ix = cx - 3; ix <= cx + 3; ix++) for (let iz = cz - 3; iz <= cz + 3; iz++) {
      for (const mark of marks[`${ix},${iz}`] ?? []) {
        const px = mark.x / CELL_METRES, pz = mark.z / CELL_METRES;
        if (Math.hypot(px - x, pz - z) > 3 || !eligible(px, pz, mark)) continue;
        const mesh = this.meshes[mark.print === 'tread' && mark.surface === 'paved' ? 'tread-road' : mark.print ?? (mark.kind === 'tyre' ? 'tyre' : 'foot')];
        if (mesh.count < MAX_VISIBLE) this.place(mesh, mesh.count++, mark);
      }
    }
    for (const mesh of Object.values(this.meshes)) mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    for (const mesh of Object.values(this.meshes)) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      const material = mesh.material as THREE.MeshBasicMaterial;
      material.map?.dispose(); material.dispose();
    }
  }
}
