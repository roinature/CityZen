import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WALK_Y } from './RoadSurface.js';
import type { PropPlacement } from './NvidiaProps.js';
import { BUS_STOP_CELLS_PER_METRE } from './BusStops.js';
import { groundAt } from './ground.js';

/** Wheel slots in one grill. */
export const BIKE_RACK_SLOTS = 5;
/** From one slot to the next, in metres. */
const SLOT_SPACING = 0.55;
/** Where the front wheel's axle sits, ahead of the rack's origin, in metres. */
const FRONT_AXLE = 0.5;
const WHEEL_RADIUS = 0.33;
const WHEELBASE = 1.0;
/** How far the bikes reach either side of the rack's origin, toward the wall and toward the road, in cells. */
export const BIKE_RACK_REACH = (FRONT_AXLE + WHEEL_RADIUS) * BUS_STOP_CELLS_PER_METRE;
/** The rack's length along the street, in cells. */
export const BIKE_RACK_LENGTH = BIKE_RACK_SLOTS * SLOT_SPACING * BUS_STOP_CELLS_PER_METRE;

/** Frame paints, from a city bike's teal to a courier's orange. */
const PAINTS = [0x1f6f63, 0xb3302a, 0x24406e, 0xd9a72b, 0x26282b, 0xe2e2dc, 0xd36a2a, 0x7fb8a6, 0xc9708a, 0x5b7f3a];

/** A bike parked in a rack: its slot, how far it is turned in it, and its paint. */
export interface ParkedBike { slot: number; yaw: number; paint: number }
/** A grill along the sidewalk, facing (fx, fz) the way the bikes point their front wheels, and the bikes in it. */
export interface BikeRackPlacement extends PropPlacement { bikes: readonly ParkedBike[] }

const UP = new THREE.Vector3(0, 1, 0);

/** A round tube from a to b, in metres. */
function tube(a: THREE.Vector3, b: THREE.Vector3, radius: number, sides = 6): THREE.BufferGeometry {
  const dir = b.clone().sub(a);
  const geometry = new THREE.CylinderGeometry(radius, radius, dir.length(), sides, 1, radius < 0.05) // Thin tubes need no ends;
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize()));
  return geometry.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const geometry = mergeGeometries(parts);
  parts.forEach(part => part.dispose());
  if (!geometry) throw new Error('Could not merge bike rack geometry');
  return geometry;
}

/** A wheel standing in the y-z plane (axle along x), in metres. */
function ring(z: number, radius: number, thickness: number, radial: number, tubular: number): THREE.BufferGeometry {
  return new THREE.TorusGeometry(radius, thickness, radial, tubular).rotateY(Math.PI / 2).translate(0, WHEEL_RADIUS, z);
}

/** A city bike in metres, front wheel toward +z, ground at y 0: its frame, its rubber and its bright metal. */
function bikeGeometry(): { frame: THREE.BufferGeometry; rubber: THREE.BufferGeometry; metal: THREE.BufferGeometry } {
  const front = FRONT_AXLE, rear = FRONT_AXLE - WHEELBASE, axle = WHEEL_RADIUS;
  const bb = v(0, 0.3, rear + 0.44), seat = v(0, 0.8, rear + 0.3), headTop = v(0, 0.82, front - 0.16), headLow = v(0, 0.66, front - 0.11);
  const r = 0.018;
  const frame = merged([
    tube(bb, seat, r), // seat tube
    tube(seat.clone().setY(0.76), headTop.clone().setY(0.78), r), // top tube
    tube(bb, headLow, r * 1.15), // down tube
    tube(headLow, headTop, r * 1.3), // head tube
    tube(bb, v(0, axle, rear), r * 0.7), // chainstay
    tube(seat.clone().setY(0.74), v(0, axle, rear), r * 0.7), // seatstay
    tube(headLow, v(0, axle, front), r * 0.8), // fork
    new THREE.BoxGeometry(0.1, 0.012, 0.32).translate(0, axle + WHEEL_RADIUS + 0.05, rear + 0.08), // rear mudguard rack
  ]);
  const rubber = merged([
    ring(front, WHEEL_RADIUS - 0.02, 0.022, 5, 18),
    ring(rear, WHEEL_RADIUS - 0.02, 0.022, 5, 18),
    new THREE.BoxGeometry(0.14, 0.045, 0.26).translate(0, 0.93, rear + 0.27), // saddle
    tube(v(-0.3, 0.97, front - 0.2), v(-0.22, 0.97, front - 0.2), 0.016), // grips
    tube(v(0.22, 0.97, front - 0.2), v(0.3, 0.97, front - 0.2), 0.016),
  ]);
  const metal = merged([
    ring(front, WHEEL_RADIUS - 0.045, 0.01, 3, 18),
    ring(rear, WHEEL_RADIUS - 0.045, 0.01, 3, 18),
    // Spokes, a few to read as a wheel.
    ...[front, rear].flatMap(z => [0, 1, 2, 3].map(k => {
      const a = k * Math.PI / 4;
      const s = WHEEL_RADIUS - 0.05;
      return tube(v(0, axle - Math.sin(a) * s, z - Math.cos(a) * s), v(0, axle + Math.sin(a) * s, z + Math.cos(a) * s), 0.004, 3);
    })),
    tube(v(-0.05, axle, front), v(0.05, axle, front), 0.02),
    tube(v(-0.05, axle, rear), v(0.05, axle, rear), 0.025),
    tube(bb.clone().setX(0.035), bb.clone().setX(0.05), 0.085, 12), // chainring
    tube(seat, v(0, 0.91, rear + 0.27), 0.012), // seat post
    tube(headTop, v(0, 0.97, front - 0.2), 0.014), // stem
    tube(v(-0.3, 0.97, front - 0.2), v(0.3, 0.97, front - 0.2), 0.011), // handlebar
  ]);
  return { frame, rubber, metal };
}

/** A low galvanised grill: two rails along the ground and a pair of hoops either side of each wheel slot. */
function grillGeometry(): THREE.BufferGeometry {
  const half = BIKE_RACK_SLOTS * SLOT_SPACING / 2;
  const parts: THREE.BufferGeometry[] = [];
  for (const z of [FRONT_AXLE - 0.2, FRONT_AXLE + 0.2]) parts.push(tube(v(-half, 0.02, z), v(half, 0.02, z), 0.018, 5));
  for (let s = 0; s < BIKE_RACK_SLOTS; s++) {
    const x = -half + SLOT_SPACING * (s + 0.5);
    for (const side of [-0.045, 0.045]) {
      parts.push(new THREE.TorusGeometry(0.2, 0.011, 4, 10, Math.PI).rotateY(Math.PI / 2).translate(x + side, 0.02, FRONT_AXLE));
    }
  }
  return merged(parts);
}

/** Wheel-slot bike grills with bikes parked in some of their slots, built from code and instanced. */
export class BikeRacks {
  readonly group = new THREE.Group();
  private geometries: { grill: THREE.BufferGeometry; frame: THREE.BufferGeometry; rubber: THREE.BufferGeometry; metal: THREE.BufferGeometry } | null = null;
  private materials = {
    steel: new THREE.MeshStandardMaterial({ color: 0xa3a8ad, roughness: 0.38, metalness: 0.65 }),
    paint: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.25 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.9 }),
  };

  constructor() { this.group.name = 'bike-racks'; }

  rebuild(racks: readonly BikeRackPlacement[]): void {
    this.clear();
    if (!racks.length) return;
    this.geometries ??= { grill: grillGeometry(), ...bikeGeometry() };
    const { grill, frame, rubber, metal } = this.geometries;
    const scale = BUS_STOP_CELLS_PER_METRE * CELL_SIZE;
    const rack = new THREE.Matrix4(), bike = new THREE.Matrix4(), spin = new THREE.Matrix4();
    const place = (p: PropPlacement) => rack.compose(
      new THREE.Vector3(p.x * CELL_SIZE, WALK_Y + groundAt(p.x, p.z), p.z * CELL_SIZE),
      new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(p.fx, p.fz)),
      new THREE.Vector3(scale, scale, scale),
    );

    const grills = this.mesh('bike-rack-grill', grill, this.materials.steel, racks.length);
    racks.forEach((p, i) => grills.setMatrixAt(i, place(p)));

    const count = racks.reduce((n, p) => n + p.bikes.length, 0);
    if (!count) return;
    const frames = this.mesh('bike-rack-frames', frame, this.materials.paint, count);
    const tyres = this.mesh('bike-rack-rubber', rubber, this.materials.rubber, count);
    const brights = this.mesh('bike-rack-metal', metal, this.materials.steel, count);
    const color = new THREE.Color();
    let i = 0;
    const half = BIKE_RACK_SLOTS * SLOT_SPACING / 2;
    for (const p of racks) {
      place(p);
      for (const parked of p.bikes) {
        // Turned about its front wheel, which the slot holds.
        const x = -half + SLOT_SPACING * (parked.slot + 0.5);
        spin.makeTranslation(x, 0, FRONT_AXLE)
          .multiply(new THREE.Matrix4().makeRotationY(parked.yaw))
          .multiply(new THREE.Matrix4().makeTranslation(0, 0, -FRONT_AXLE));
        bike.multiplyMatrices(rack, spin);
        for (const mesh of [frames, tyres, brights]) mesh.setMatrixAt(i, bike);
        frames.setColorAt(i, color.setHex(parked.paint));
        i++;
      }
    }
    for (const mesh of this.group.children as THREE.InstancedMesh[]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }

  private mesh(name: string, geometry: THREE.BufferGeometry, material: THREE.Material, count: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }

  clear(): void {
    for (const child of [...this.group.children]) {
      this.group.remove(child);
      (child as THREE.InstancedMesh).dispose(); // Geometry and materials are kept for the next rebuild.
    }
  }
}

/** Picks the paint of a parked bike from a roll in [0, 1). */
export function bikePaint(roll: number): number {
  return PAINTS[Math.floor(roll * PAINTS.length) % PAINTS.length];
}
