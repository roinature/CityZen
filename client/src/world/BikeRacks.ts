import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WALK_Y } from './RoadSurface.js';
import type { PropPlacement } from './NvidiaProps.js';
import { GIGANT_CELLS_PER_METRE, GIGANT_UNITS_PER_METRE, gigantRoadParts, loadGigantRoad } from './KawasakiNinja.js';
import { trackFurnitureLoad } from './furnitureLoads.js';
import { getGround, withGround } from './ground.js';
import { groundAt } from './ground.js';
import type { HeightField } from '@cityzen/shared';
import { InstancedKnock, PROP_RESPAWN_SECONDS, type KnockableSet, type PropItem, type PropKind } from './KnockableProps.js';

/** Wheel slots in one grill. */
export const BIKE_RACK_SLOTS = 5;
/** From one slot to the next, in metres. */
const SLOT_SPACING = 0.55;
/** The front axle, ahead of the bike's middle, in metres; the rear one is as far behind. */
const FRONT_AXLE = 0.5;
const WHEEL_RADIUS = 0.33;
const WHEELBASE = 2 * FRONT_AXLE;
/** Parked bikes are the size of the Gigant Road someone rides off on, which is sized to its rider. */
const PARKED_SCALE = GIGANT_CELLS_PER_METRE * CELL_SIZE;
/** How far a parked bike reaches either side of its middle, in cells: the length of a rack's bikes, wall to road. */
export const BIKE_RACK_REACH = (FRONT_AXLE + WHEEL_RADIUS) * PARKED_SCALE;
/** The rack's length along the street, in cells. */
export const BIKE_RACK_LENGTH = BIKE_RACK_SLOTS * SLOT_SPACING * PARKED_SCALE;
/** The grill's depth across the street, in cells, and how far its middle lies from the bikes' middles toward the wall. */
export const BIKE_GRILL_DEPTH = 0.46 * PARKED_SCALE;
export const BIKE_GRILL_AHEAD = FRONT_AXLE * PARKED_SCALE;
/** Put back in its rack, or cleared from where it was left, only this far (in cells) from the camera. */
const RESTOCK_UNSEEN = 3;

/** Frame paints, from a city bike's teal to a courier's orange. */
const PAINTS = [0x1f6f63, 0xb3302a, 0x24406e, 0xd9a72b, 0x26282b, 0xe2e2dc, 0xd36a2a, 0x7fb8a6, 0xc9708a, 0x5b7f3a];

/** A bike parked in a rack: its slot, how far it is turned in it, and its paint. */
export interface ParkedBike { slot: number; yaw: number; paint: number }
/** A grill along the sidewalk, facing (fx, fz) the way the bikes point their front wheels, and the bikes in it. */
export interface BikeRackPlacement extends PropPlacement { bikes: readonly ParkedBike[] }

/**
 * A bike standing in the street that someone can ride off on: in a rack, or left wherever its last
 * rider got off. `yaw` is a vehicle's heading: it points along (cos yaw, -sin yaw).
 */
export interface StreetBike { readonly id: string; readonly x: number; readonly z: number; readonly yaw: number; readonly paint: number }

/** The town's bikes as someone on foot sees them. */
export interface StreetBikes {
  /** The standing bike nearest (x, z), within `radius` cells. */
  nearest(x: number, z: number, radius: number): StreetBike | null;
  /** Takes the bike away to be ridden; null if it is gone or down. */
  take(id: string): StreetBike | null;
  /** Leaves a ridden bike standing where its rider got off, on ground `y` high (world units; the sidewalk's by default). */
  leave(x: number, z: number, yaw: number, paint: number, y?: number): void;
}

const UP = new THREE.Vector3(0, 1, 0);
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** A round tube from a to b, in metres. */
function tube(a: THREE.Vector3, b: THREE.Vector3, radius: number, sides = 6): THREE.BufferGeometry {
  const dir = b.clone().sub(a);
  const geometry = new THREE.CylinderGeometry(radius, radius, dir.length(), sides, 1, radius < 0.05); // Thin tubes need no ends
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize()));
  return geometry.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}

function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const geometry = mergeGeometries(parts);
  parts.forEach(part => part.dispose());
  if (!geometry) throw new Error('Could not merge bike geometry');
  return geometry;
}

/** A ring standing in the y-z plane (axle along x) about the origin, in metres. */
function ring(radius: number, thickness: number, radial: number, tubular: number): THREE.BufferGeometry {
  return new THREE.TorusGeometry(radius, thickness, radial, tubular).rotateY(Math.PI / 2);
}

/** One wheel about its own axle, in metres: its tyre, and its rim, spokes and hub. */
function wheelParts(): { rubber: THREE.BufferGeometry; metal: THREE.BufferGeometry } {
  const s = WHEEL_RADIUS - 0.05;
  return {
    rubber: ring(WHEEL_RADIUS - 0.02, 0.022, 5, 18),
    metal: merged([
      ring(WHEEL_RADIUS - 0.045, 0.01, 3, 18),
      // A few spokes, enough to read as a wheel and to show it turning.
      ...[0, 1, 2, 3].map(k => {
        const a = k * Math.PI / 4;
        return tube(v(0, -Math.sin(a) * s, -Math.cos(a) * s), v(0, Math.sin(a) * s, Math.cos(a) * s), 0.004, 3);
      }),
      tube(v(-0.05, 0, 0), v(0.05, 0, 0), 0.022),
    ]),
  };
}

/** Where a city bike's saddle is, in metres, front wheel toward +z, ground at y 0. */
const SADDLE = v(0, 0.93, -FRONT_AXLE + 0.27);

/** A city bike without its wheels, in metres, front wheel toward +z, ground at y 0: its frame, its rubber and its bright metal. */
function bodyParts(): { frame: THREE.BufferGeometry; rubber: THREE.BufferGeometry; metal: THREE.BufferGeometry } {
  const front = FRONT_AXLE, rear = -FRONT_AXLE, axle = WHEEL_RADIUS;
  const bb = v(0, 0.3, rear + 0.44), seat = v(0, 0.8, rear + 0.3), headTop = v(0, 0.82, front - 0.16), headLow = v(0, 0.66, front - 0.11);
  const bar = front - 0.2;
  const r = 0.018;
  return {
    frame: merged([
      tube(bb, seat, r), // seat tube
      tube(seat.clone().setY(0.76), headTop.clone().setY(0.78), r), // top tube
      tube(bb, headLow, r * 1.15), // down tube
      tube(headLow, headTop, r * 1.3), // head tube
      tube(bb, v(0, axle, rear), r * 0.7), // chainstay
      tube(seat.clone().setY(0.74), v(0, axle, rear), r * 0.7), // seatstay
      tube(headLow, v(0, axle, front), r * 0.8), // fork
      new THREE.BoxGeometry(0.1, 0.012, 0.32).translate(0, axle + WHEEL_RADIUS + 0.05, rear + 0.08), // carrier over the back wheel
    ]),
    rubber: merged([
      new THREE.BoxGeometry(0.14, 0.045, 0.26).translate(SADDLE.x, SADDLE.y, SADDLE.z),
      tube(v(-0.3, 0.97, bar), v(-0.22, 0.97, bar), 0.016), // grips
      tube(v(0.22, 0.97, bar), v(0.3, 0.97, bar), 0.016),
    ]),
    metal: merged([
      tube(bb.clone().setX(0.035), bb.clone().setX(0.05), 0.085, 12), // chainring
      tube(seat, v(0, SADDLE.y - 0.02, SADDLE.z), 0.012), // seat post
      tube(headTop, v(0, 0.97, bar), 0.014), // stem
      tube(v(-0.3, 0.97, bar), v(0.3, 0.97, bar), 0.011), // handlebar
    ]),
  };
}

/** A whole city bike in metres, centred between its wheels, front toward +z. */
function bikeGeometry(): { frame: THREE.BufferGeometry; rubber: THREE.BufferGeometry; metal: THREE.BufferGeometry } {
  const body = bodyParts();
  const wheels = [FRONT_AXLE, -FRONT_AXLE].map(z => {
    const w = wheelParts();
    w.rubber.translate(0, WHEEL_RADIUS, z);
    w.metal.translate(0, WHEEL_RADIUS, z);
    return w;
  });
  return {
    frame: body.frame,
    rubber: merged([body.rubber, ...wheels.map(w => w.rubber)]),
    metal: merged([body.metal, ...wheels.map(w => w.metal)]),
  };
}

/** A low galvanised grill, centred on its middle: two rails along the ground and a pair of hoops either side of each wheel slot. */
function grillGeometry(): THREE.BufferGeometry {
  const half = BIKE_RACK_SLOTS * SLOT_SPACING / 2;
  const parts: THREE.BufferGeometry[] = [];
  for (const z of [-0.2, 0.2]) parts.push(tube(v(-half, 0.02, z), v(half, 0.02, z), 0.018, 5));
  for (let s = 0; s < BIKE_RACK_SLOTS; s++) {
    const x = -half + SLOT_SPACING * (s + 0.5);
    for (const side of [-0.045, 0.045]) {
      parts.push(new THREE.TorusGeometry(0.2, 0.011, 4, 10, Math.PI).rotateY(Math.PI / 2).translate(x + side, 0.02, 0));
    }
  }
  return merged(parts);
}

/** Shared by every town's bikes: built once, never disposed. */
let shared: {
  grill: THREE.BufferGeometry; frame: THREE.BufferGeometry; rubber: THREE.BufferGeometry; metal: THREE.BufferGeometry;
  steel: THREE.MeshStandardMaterial; paint: THREE.MeshStandardMaterial; tyre: THREE.MeshStandardMaterial;
} | null = null;

function parts(): NonNullable<typeof shared> {
  return shared ??= {
    grill: grillGeometry(), ...bikeGeometry(),
    steel: new THREE.MeshStandardMaterial({ color: 0xa3a8ad, roughness: 0.38, metalness: 0.65 }),
    paint: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.25 }),
    tyre: new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.9 }),
  };
}

/** A bike's part to draw, in metres, front toward +z; `painted` takes the bike's paint. */
interface BikePart { geometry: THREE.BufferGeometry; material: THREE.Material; painted: boolean }

/** The stand-in city bike, drawn until the Gigant Road has loaded (or if it cannot). */
function cityBike(): BikePart[] {
  const { frame, rubber, metal, steel, paint, tyre } = parts();
  return [{ geometry: frame, material: paint, painted: true }, { geometry: rubber, material: tyre, painted: false }, { geometry: metal, material: steel, painted: false }];
}

/** Share of its triangles each part of a parked Gigant Road keeps: a few thousand in all, to park by the hundred. */
const PARKED_DETAIL = 0.2;
/**
 * Parts a parked Gigant Road goes without: decals too small to see from the sidewalk, the bar tape, and
 * the spokes and bolts, which are most of its triangles and turn to shards when simplified. A few
 * spokes of its own stand in for them.
 */
const PARKED_WITHOUT = /^(bolts|Sticky_tape|blackdecal2?|gigantDecal2|GigantLOGOdecal|GIGANTLOGO(\.001)?)$/;

/** The dealership's Gigant Road made light enough to park, once loaded: shared by every town, never disposed. */
let gigant: BikePart[] | null = null;
let gigantLoading: Promise<BikePart[]> | null = null;

function loadParkedGigant(): Promise<BikePart[]> {
  return gigantLoading ??= trackFurnitureLoad(Promise.all([loadGigantRoad(), import('meshoptimizer')]).then(async ([, { MeshoptSimplifier }]) => {
    await MeshoptSimplifier.ready;
    const source = gigantRoadParts();
    if (!source?.length) throw new Error('Gigant Road has no parts');
    // Model units to metres, and its nose from +x round to +z.
    const toMetres = new THREE.Matrix4().makeRotationY(-Math.PI / 2).multiply(new THREE.Matrix4().makeScale(1 / GIGANT_UNITS_PER_METRE, 1 / GIGANT_UNITS_PER_METRE, 1 / GIGANT_UNITS_PER_METRE));
    const kept: BikePart[] = source.filter(part => !PARKED_WITHOUT.test(part.material.name)).map(({ geometry, material }) => {
      const position = geometry.getAttribute('position');
      const out = new THREE.BufferGeometry();
      // Plain floats: the loaded attributes are quantized, and would not hold the larger size.
      for (const [name, attribute] of Object.entries(geometry.attributes)) {
        const values = new Float32Array(attribute.count * attribute.itemSize);
        for (let i = 0; i < attribute.count; i++) for (let c = 0; c < attribute.itemSize; c++) values[i * attribute.itemSize + c] = attribute.getComponent(i, c);
        out.setAttribute(name, new THREE.BufferAttribute(values, attribute.itemSize));
      }
      const index = geometry.index ? Uint32Array.from(geometry.index.array) : Uint32Array.from({ length: position.count }, (_, i) => i);
      const target = Math.max(3, Math.floor(index.length * PARKED_DETAIL / 3) * 3);
      const [simpler] = MeshoptSimplifier.simplify(index, out.getAttribute('position').array as Float32Array, 3, target, 0.03, ['LockBorder']);
      out.setIndex(new THREE.BufferAttribute(simpler, 1));
      out.applyMatrix4(toMetres);
      return { geometry: out, material: material.name === 'glossycolor' ? white(material) : material, painted: material.name === 'glossycolor' };
    });
    const spokes = mergeGeometries([FRONT_AXLE, -FRONT_AXLE].map(z => wheelParts().metal.translate(0, WHEEL_RADIUS, z)));
    if (spokes) kept.push({ geometry: spokes, material: parts().steel, painted: false });
    return gigant = kept;
  })).catch(error => { gigantLoading = null; throw error; });
}

/** The frame paint made white, for each instance's paint to colour. */
function white(material: THREE.Material): THREE.Material {
  const plain = material.clone();
  if ('color' in plain) (plain.color as THREE.Color).set(0xffffff);
  return plain;
}

/** A frame paint in one bike's colour, for a bike drawn on its own rather than instanced. */
const paints = new Map<string, THREE.Material>();
function painted(material: THREE.Material, hex: number): THREE.Material {
  const key = `${material.uuid}:${hex}`;
  let paint = paints.get(key);
  if (!paint) {
    paint = material.clone();
    if ('color' in paint) (paint.color as THREE.Color).setHex(hex);
    paints.set(key, paint);
  }
  return paint;
}

/** A bike left where its rider got off, on its stand. */
interface LooseBike { id: string; x: number; z: number; yaw: number; paint: number; group: THREE.Group; age: number }

/** Slots emptied by riding their bike away, by the bike's spot, until they are filled again. */
interface Taken { age: number }

const spotKey = (x: number, z: number) => `${x.toFixed(3)},${z.toFixed(3)}`;

/** One kind of instanced rack part, knocked over by cars one instance at a time. */
class Knockable implements KnockableSet {
  readonly group = new THREE.Group();
  readonly knocks = new InstancedKnock(this.group);
  placements: PropItem[] = [];
  /** Instances hidden for another reason than lying knocked over: ridden away. */
  hidden = new Set<number>();
  /** Each instance's paint, for the painted parts of the copy that takes the fall. */
  paint: number[] = [];

  constructor(readonly kind: PropKind, name: string) { this.group.name = name; }

  items(): readonly PropItem[] { return this.placements; }
  knockOut(i: number): THREE.Object3D | null {
    if (this.hidden.has(i)) return null;
    const copy = this.knocks.knockOut(i);
    // The copy's parts follow the meshes in order; those coloured per instance take this one's paint.
    copy?.children.forEach((part, k) => {
      const mesh = this.group.children[k];
      if (mesh?.userData.painted && part instanceof THREE.Mesh) part.material = painted(part.material as THREE.Material, this.paint[i]);
    });
    return copy;
  }
  standUp(i: number): void { if (!this.hidden.has(i)) this.knocks.standUp(i); }
  isDown(i: number): boolean { return this.knocks.isDown(i); }
}

/**
 * Wheel-slot bike grills with bikes parked in some of their slots, built from code and instanced. Cars
 * knock the bikes and grills over like the other street furniture, and someone on foot can ride a bike
 * away: its slot stays empty, and the bike stands where they leave it, until nobody is looking.
 */
export class BikeRacks implements StreetBikes {
  readonly group = new THREE.Group();
  readonly grills = new Knockable('bikeRack', 'bike-rack-grills');
  readonly bikes = new Knockable('bike', 'bike-rack-bikes');
  private taken = new Map<string, Taken>();
  private racks: readonly BikeRackPlacement[] = [];
  /** The ground of the town these stand in, kept for a build that finishes after the download. */
  private ground: HeightField | null = null;
  private loose: LooseBike[] = [];
  private looseGroup = new THREE.Group();
  private nextLoose = 0;

  constructor() {
    this.group.name = 'bike-racks';
    this.looseGroup.name = 'loose-bikes';
    this.group.add(this.grills.group, this.bikes.group, this.looseGroup);
  }

  rebuild(racks: readonly BikeRackPlacement[]): void {
    this.racks = racks;
    this.ground = getGround();
    this.build();
    // Parked as the dealership's Gigant Road once it has loaded; the stand-in city bike until then.
    if (!gigant && racks.length) {
      void loadParkedGigant().then(() => withGround(this.ground, () => this.build()))
        .catch(error => console.warn('Gigant Road unavailable; parking city bikes.', error));
    }
  }

  private build(): void {
    const racks = this.racks;
    this.clearRacks();
    if (!racks.length) return;
    const { grill, steel } = parts();
    const model = gigant ?? cityBike();
    const scale = new THREE.Vector3().setScalar(PARKED_SCALE);
    const rack = new THREE.Matrix4(), bike = new THREE.Matrix4(), local = new THREE.Matrix4(), turn = new THREE.Matrix4();
    const at = new THREE.Vector3(), quat = new THREE.Quaternion();
    // The rack's own frame: its middle is where the bikes' middles line up, +z toward the wall.
    const place = (p: PropPlacement) => rack.compose(
      at.set(p.x * CELL_SIZE, WALK_Y + groundAt(p.x, p.z), p.z * CELL_SIZE),
      quat.setFromAxisAngle(UP, Math.atan2(p.fx, p.fz)), scale,
    );
    const item = (m: THREE.Matrix4): PropItem => {
      const e = m.elements, l = Math.hypot(e[8], e[10]) || 1;
      return { x: e[12] / CELL_SIZE, z: e[14] / CELL_SIZE, fx: e[8] / l, fz: e[10] / l };
    };

    const grills = this.mesh(this.grills.group, 'bike-rack-grill', grill, steel, racks.length);
    racks.forEach((p, i) => {
      // The grill holds the front wheels, toward the wall.
      const at = place(p).multiply(local.makeTranslation(0, 0, FRONT_AXLE));
      grills.setMatrixAt(i, at);
      this.grills.placements.push(item(at));
    });

    const count = racks.reduce((n, p) => n + p.bikes.length, 0);
    if (count) {
      const meshes = model.map(part => {
        const mesh = this.mesh(this.bikes.group, `bike-rack-${part.material.name || 'part'}`, part.geometry, part.material, count);
        mesh.userData.painted = part.painted;
        return mesh;
      });
      const color = new THREE.Color();
      const half = BIKE_RACK_SLOTS * SLOT_SPACING / 2;
      let i = 0;
      for (const p of racks) {
        place(p);
        for (const parked of p.bikes) {
          // Turned about its front wheel, which the slot holds.
          local.makeTranslation(-half + SLOT_SPACING * (parked.slot + 0.5), 0, FRONT_AXLE)
            .multiply(turn.makeRotationY(parked.yaw))
            .multiply(turn.makeTranslation(0, 0, -FRONT_AXLE));
          bike.multiplyMatrices(rack, local);
          for (const mesh of meshes) {
            mesh.setMatrixAt(i, bike);
            if (mesh.userData.painted) mesh.setColorAt(i, color.setHex(parked.paint));
          }
          this.bikes.placements.push(item(bike));
          this.bikes.paint.push(parked.paint);
          i++;
        }
      }
    }
    for (const group of [this.grills.group, this.bikes.group]) {
      for (const mesh of group.children as THREE.InstancedMesh[]) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.computeBoundingSphere();
      }
    }
    // A bike ridden away before the rebuild is still gone from its slot.
    this.bikes.placements.forEach((p, i) => { if (this.taken.has(spotKey(p.x, p.z))) this.hide(i); });
  }

  /** Fills emptied slots and clears away left bikes, a while after, once the camera is far enough off. */
  update(dt: number, camera: THREE.Vector3 | null): void {
    const unseen = (x: number, z: number) => !camera || Math.hypot(camera.x / CELL_SIZE - x, camera.z / CELL_SIZE - z) > RESTOCK_UNSEEN;
    for (const [key, taken] of this.taken) {
      taken.age += dt;
      if (taken.age < PROP_RESPAWN_SECONDS) continue;
      const i = this.bikes.placements.findIndex(p => spotKey(p.x, p.z) === key);
      if (i >= 0 && !unseen(this.bikes.placements[i].x, this.bikes.placements[i].z)) continue;
      this.taken.delete(key);
      if (i >= 0) this.show(i);
    }
    for (let k = this.loose.length - 1; k >= 0; k--) {
      const bike = this.loose[k];
      bike.age += dt;
      if (bike.age < PROP_RESPAWN_SECONDS || !unseen(bike.x, bike.z)) continue;
      this.looseGroup.remove(bike.group);
      this.loose.splice(k, 1);
    }
  }

  nearest(x: number, z: number, radius: number): StreetBike | null {
    let best: StreetBike | null = null;
    let bestD = radius * radius;
    this.bikes.placements.forEach((p, i) => {
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d >= bestD || this.bikes.hidden.has(i) || this.bikes.isDown(i)) return;
      bestD = d;
      best = { id: `rack:${spotKey(p.x, p.z)}`, x: p.x, z: p.z, yaw: Math.atan2(-p.fz, p.fx), paint: this.bikes.paint[i] };
    });
    for (const bike of this.loose) {
      const d = (bike.x - x) ** 2 + (bike.z - z) ** 2;
      if (d >= bestD) continue;
      bestD = d;
      best = bike;
    }
    return best;
  }

  take(id: string): StreetBike | null {
    if (id.startsWith('rack:')) {
      const key = id.slice(5);
      const i = this.bikes.placements.findIndex(p => spotKey(p.x, p.z) === key);
      if (i < 0 || this.bikes.hidden.has(i) || this.bikes.isDown(i)) return null;
      const p = this.bikes.placements[i];
      this.taken.set(key, { age: 0 });
      this.hide(i);
      return { id, x: p.x, z: p.z, yaw: Math.atan2(-p.fz, p.fx), paint: this.bikes.paint[i] };
    }
    const k = this.loose.findIndex(bike => bike.id === id);
    if (k < 0) return null;
    const [bike] = this.loose.splice(k, 1);
    this.looseGroup.remove(bike.group);
    return bike;
  }

  leave(x: number, z: number, yaw: number, paint: number, y = groundAt(x, z) + WALK_Y): void {
    const group = new THREE.Group();
    group.name = 'loose-bike';
    for (const part of gigant ?? cityBike()) {
      const mesh = new THREE.Mesh(part.geometry, part.painted ? painted(part.material, paint) : part.material);
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
    group.position.set(x * CELL_SIZE, y, z * CELL_SIZE);
    // Front toward the way it was ridden, leaning a little onto its stand.
    group.rotation.set(0, Math.atan2(Math.cos(yaw), -Math.sin(yaw)), 0.08, 'YXZ');
    group.scale.setScalar(PARKED_SCALE);
    this.looseGroup.add(group);
    this.loose.push({ id: `loose:${this.nextLoose++}`, x, z, yaw, paint, group, age: 0 });
  }

  private hide(i: number): void {
    if (this.bikes.hidden.has(i)) return;
    // Hiding it is knocking it out without the loose copy that would take the fall.
    if (!this.bikes.isDown(i)) this.bikes.knocks.knockOut(i);
    this.bikes.hidden.add(i);
  }

  private show(i: number): void {
    if (!this.bikes.hidden.delete(i)) return;
    this.bikes.knocks.standUp(i);
  }

  private mesh(group: THREE.Group, name: string, geometry: THREE.BufferGeometry, material: THREE.Material, count: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }

  private clearRacks(): void {
    for (const set of [this.grills, this.bikes]) {
      set.knocks.reset();
      set.hidden.clear();
      set.placements = [];
      set.paint = [];
      for (const child of [...set.group.children]) {
        set.group.remove(child);
        (child as THREE.InstancedMesh).dispose(); // Geometry and materials are kept for the next rebuild.
      }
    }
  }

  /**
   * Takes the racks down. A rebuild of the same town (`keepBikes`) keeps the bikes ridden away from them
   * gone, and those left about the streets standing; otherwise every bike goes with them.
   */
  clear(keepBikes = false): void {
    this.clearRacks();
    if (keepBikes) return;
    this.taken.clear();
    this.looseGroup.clear();
    this.loose = [];
  }
}

/** Picks the paint of a parked bike from a roll in [0, 1). */
export function bikePaint(roll: number): number {
  return PAINTS[Math.floor(roll * PAINTS.length) % PAINTS.length];
}
