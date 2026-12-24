import * as THREE from 'three';
import { getEffectiveSize, type PlacedBuilding } from '@cityzen/shared';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CityStyle } from './CityStyle.js';
import { DRIVEWAY_WIDTH, drivewayFacingToYaw, type DrivewayFacing, type LotInsets } from './DepotDriveway.js';
import { createPoliceCar, loadPoliceCar } from './PoliceCar.js';
import { POLICE_STATION_PLAN, POLICE_STATION_PARKING } from './floorplans/policeStation.js';

/** Top of the lot's paving, which everything here stands on. */
const GROUND = 0.03;
const NAVY = 0x1f3a5f, STEEL = 0x5f6a73, HEDGE = 0x4d7a45, STONE = 0xd9dde1;
/** Parking bays side by side along x, backing onto the custody wing and open to the street. */
const BAY_WIDTH = 0.275, BAY_DEPTH = 0.58, BAYS = 2;
/** The bay the patrol car stands in, counted from the garage. */
const UNIT_BAY = 1;
const BAY_X0 = POLICE_STATION_PARKING.x0 + 0.01, BAY_Z0 = POLICE_STATION_PARKING.z0 + 0.03;
/** Middle of the patrol car where it stands, from the centre of the lot with the street on +z. */
const UNIT_X = BAY_X0 + (UNIT_BAY + 0.5) * BAY_WIDTH, UNIT_Z = BAY_Z0 + 0.33;

/**
 * Where a station's patrol car stands in its parking court, as a vehicle is placed
 * (yaw 0 faces +x): reverse-parked, nose to the street the station faces.
 */
export function policeParkingSpot(b: PlacedBuilding, facing: DrivewayFacing): { x: number; z: number; yaw: number } {
  const { w, d } = getEffectiveSize(b.type, b.orientation);
  const turn = drivewayFacingToYaw(facing), cos = Math.cos(turn), sin = Math.sin(turn);
  return {
    x: b.position.x + w / 2 + UNIT_X * cos + UNIT_Z * sin,
    z: b.position.z + d / 2 - UNIT_X * sin + UNIT_Z * cos,
    yaw: turn - Math.PI / 2,
  };
}

let signTexture: THREE.CanvasTexture | undefined;

/** White "POLICE" lettering on navy; shared by every station and never disposed with one. */
function policeSign(): THREE.CanvasTexture | undefined {
  if (signTexture || typeof document === 'undefined') return signTexture;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 112;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#1f3a5f';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.strokeStyle = '#e9edf2';
    context.lineWidth = 5;
    context.strokeRect(7, 7, canvas.width - 14, canvas.height - 14);
    context.fillStyle = '#f4f6f8';
    context.font = '700 70px "Helvetica Neue", Arial, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    // Letter-spaced by hand: canvas letterSpacing is not available everywhere.
    const letters = [...'POLICE'], pitch = 68;
    letters.forEach((letter, i) => context.fillText(letter, canvas.width / 2 + (i - (letters.length - 1) / 2) * pitch, 60));
    signTexture = new THREE.CanvasTexture(canvas);
    signTexture.colorSpace = THREE.SRGBColorSpace;
    signTexture.anisotropy = 4;
  } catch {
    // Without a 2D canvas the board stays plain navy.
  }
  return signTexture;
}

/** Collects coloured boxes and posts, drawn together as one mesh. */
class Parts {
  private readonly parts: THREE.BufferGeometry[] = [];

  private add(geometry: THREE.BufferGeometry, color: number, x: number, y: number, z: number): void {
    const { r, g, b } = new THREE.Color(color);
    const count = geometry.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) colors.set([r, g, b], i * 3);
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.parts.push(geometry.translate(x, y, z));
  }

  /** A box by its edges on the ground and its foot and height. */
  slab(x0: number, z0: number, x1: number, z1: number, y: number, h: number, color: number): void {
    this.box((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, y, h, color);
  }

  /** A box centred on `x, z` with its foot at `y`. */
  box(x: number, z: number, w: number, d: number, y: number, h: number, color: number): void {
    this.add(new THREE.BoxGeometry(w, h, d), color, x, y + h / 2, z);
  }

  post(x: number, z: number, radius: number, y: number, h: number, color: number): void {
    this.add(new THREE.CylinderGeometry(radius, radius, h, 8), color, x, y + h / 2, z);
  }

  mesh(material: THREE.Material): THREE.Mesh | undefined {
    if (!this.parts.length) return undefined;
    const mesh = new THREE.Mesh(mergeGeometries(this.parts)!, material);
    for (const part of this.parts) part.dispose();
    return mesh;
  }
}

/**
 * Dresses a police station's lot in the garage bay's local frame (cells, street on +z):
 * a parking court beside the vehicle bay, the sign and blue lamps at the public door, a
 * flagpole, bollards and a radio mast on the roof. `parkedUnit` stands a patrol car in the
 * court for show; in a city the traffic system puts a real one there (see policeParkingSpot).
 */
export function addPoliceForecourt(
  group: THREE.Group, style: CityStyle, roofY: number, parkedUnit: boolean,
  insets: LotInsets = [0, 0, 0, 0],
): void {
  const solid = new Parts(), glow = new Parts();
  const [rightInset, leftInset, frontInset] = insets;
  // The merged visual mesh covers the whole court. Keep collision to the actual fixtures
  // plus walkable paving slabs so walkers stand cleanly on top of the raised court.
  const collisionBoxes: Array<{ x: number; z: number; w: number; d: number; top: number; walkable?: boolean }> = [];
  const block = (x: number, z: number, w: number, d: number, top: number) =>
    collisionBoxes.push({ x, z, w, d, top });
  const deck = (x0: number, z0: number, x1: number, z1: number, top: number) =>
    collisionBoxes.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0, top, walkable: true });
  const court = POLICE_STATION_PARKING;
  const door = POLICE_STATION_PLAN.streetDoor;
  const paintY = GROUND + 0.006;

  // Parking court: asphalt running on from the driveway apron, clipped to the plinth's edges
  // so it never overhangs a street-level sidewalk on sloped ground.
  const apronEdge = DRIVEWAY_WIDTH / 2;
  const bayX0 = BAY_X0, bayZ0 = BAY_Z0;
  const minX = -1 + Math.max(0, leftInset);
  const maxX = 1 - Math.max(0, rightInset);
  const maxZ = 1 - Math.max(0, frontInset);
  const courtX1 = Math.min(court.x1 - 0.03, maxX - 0.03);
  const courtZ1 = Math.min(court.z1, maxZ);
  if (courtX1 > court.x0 - 0.025 && courtZ1 > court.z0 + 0.015) {
    solid.slab(court.x0 - 0.025, court.z0 + 0.015, courtX1, courtZ1, GROUND - 0.006, 0.012, style.asphalt);
    deck(court.x0 - 0.025, court.z0 + 0.015, courtX1, courtZ1, paintY);
  }
  if (courtZ1 > 0.5) {
    solid.slab(apronEdge, 0.5, court.x0 - 0.025, courtZ1, GROUND - 0.006, 0.012, style.asphalt);
    deck(apronEdge, 0.5, court.x0 - 0.025, courtZ1, paintY);
  }
  const bayDepth = Math.min(BAY_DEPTH, Math.max(0.1, courtZ1 - bayZ0 - 0.02));
  const bayWidth = Math.min(BAY_WIDTH, (courtX1 - bayX0 - 0.01) / BAYS);
  for (let i = 0; i <= BAYS; i++) {
    solid.box(bayX0 + i * bayWidth, bayZ0 + bayDepth / 2, 0.014, bayDepth, paintY, 0.004, style.paint);
  }
  for (let i = 0; i < BAYS; i++) {
    const x = bayX0 + (i + 0.5) * bayWidth;
    solid.box(x, bayZ0 + 0.035, Math.min(0.17, bayWidth - 0.06), 0.024, paintY, 0.022, style.kerb);
  }
  // A dwarf wall on the neighbour's side, low enough to step over.
  const wallX1 = Math.min(court.x1 - 0.005, maxX - 0.005);
  const wallZ1 = Math.min(court.z1 - 0.005, maxZ - 0.005);
  if (wallX1 > courtX1 && wallZ1 > court.z0 + 0.015) {
    solid.slab(courtX1, court.z0 + 0.015, wallX1, wallZ1, GROUND, 0.075, STONE);
    solid.slab(courtX1 - 0.004, court.z0 + 0.011, wallX1 + 0.004, wallZ1 + 0.004, GROUND + 0.075, 0.012, style.kerb);
  }

  // Public entrance: sign board over the canopy, lamps either side, planters and bollards.
  const signY = GROUND + 0.34, signW = 0.36, signH = 0.078;
  solid.box(door.x, door.z + 0.009, signW + 0.012, 0.014, signY - 0.006, signH + 0.012, NAVY);
  for (const side of [-1, 1]) {
    const x = door.x + side * (door.width / 2 + 0.075);
    solid.box(x, door.z + 0.018, 0.012, 0.036, GROUND + 0.236, 0.008, STEEL);
    solid.box(x, door.z + 0.034, 0.034, 0.034, GROUND + 0.236, 0.008, NAVY);
    glow.box(x, door.z + 0.034, 0.028, 0.028, GROUND + 0.19, 0.046, 0x3d7dff);
    solid.box(x, door.z + 0.034, 0.034, 0.034, GROUND + 0.182, 0.008, NAVY);
    const planterX = Math.max(minX + 0.055, door.x + side * (door.width / 2 + 0.16));
    solid.box(planterX, door.z + 0.04, 0.1, 0.055, GROUND, 0.05, STONE);
    solid.box(planterX, door.z + 0.04, 0.086, 0.041, GROUND + 0.05, 0.045, HEDGE);
    block(planterX, door.z + 0.04, 0.1, 0.055, GROUND + 0.095);
  }
  const bollardZ = Math.min(0.94, maxZ - 0.04);
  for (let i = 0; i < 5; i++) {
    const x = -0.9 + i * 0.125;
    if (x < minX + 0.03) continue;
    solid.post(x, bollardZ, 0.013, GROUND, 0.075, STEEL);
    solid.post(x, bollardZ, 0.0135, GROUND + 0.05, 0.012, 0xf2c230);
    block(x, bollardZ, 0.027, 0.027, GROUND + 0.075);
  }

  // Flagpole at the street corner of the forecourt.
  const poleX = Math.max(-0.93, minX + 0.05), poleZ = Math.min(0.72, maxZ - 0.05), poleH = 0.95;
  solid.box(poleX, poleZ, 0.05, 0.05, GROUND, 0.02, style.kerb);
  solid.post(poleX, poleZ, 0.008, GROUND, poleH, 0xd5dade);
  solid.post(poleX, poleZ, 0.012, GROUND + poleH, 0.012, 0xc9a33b);
  solid.box(poleX + 0.09, poleZ, 0.16, 0.005, GROUND + poleH - 0.115, 0.1, NAVY);
  solid.box(poleX + 0.09, poleZ, 0.161, 0.006, GROUND + poleH - 0.075, 0.02, 0xf4f6f8);
  block(poleX, poleZ, 0.05, 0.05, GROUND + poleH);
  group.userData.collisionBoxes = collisionBoxes;

  // Radio mast and a whip aerial on the precinct roof.
  const mastX = 0.74, mastZ = -0.79, mastH = 0.5;
  solid.box(mastX, mastZ, 0.06, 0.06, roofY, 0.02, STEEL);
  solid.post(mastX, mastZ, 0.008, roofY, mastH, 0xc7ccd1);
  for (const [at, span] of [[0.24, 0.13], [0.34, 0.1], [0.43, 0.07]]) {
    solid.box(mastX, mastZ, span, 0.007, roofY + at, 0.007, 0xc7ccd1);
    for (const side of [-1, 1]) solid.box(mastX + side * span / 2, mastZ, 0.007, 0.007, roofY + at, 0.04, 0xc7ccd1);
  }
  glow.box(mastX, mastZ, 0.016, 0.016, roofY + mastH, 0.016, 0xff3b30);
  solid.post(mastX - 0.14, mastZ + 0.02, 0.004, roofY, 0.3, 0x3a4148);

  const body = solid.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true }));
  if (body) {
    body.name = 'police-forecourt';
    // Paving, paint and street furniture, none of it in a walker's or a car's way.
    body.userData.passable = true;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);
  }
  const lights = glow.mesh(new THREE.MeshBasicMaterial({ vertexColors: true }));
  if (lights) {
    lights.name = 'police-forecourt-lights';
    lights.userData.passable = true;
    group.add(lights);
  }

  const lettering = new THREE.Mesh(
    new THREE.PlaneGeometry(signW, signH),
    new THREE.MeshStandardMaterial({ color: policeSign() ? 0xffffff : NAVY, map: policeSign() ?? null, roughness: 0.6 }),
  );
  lettering.name = 'police-sign';
  lettering.userData.passable = true;
  lettering.position.set(door.x, signY + signH / 2, door.z + 0.0165);
  group.add(lettering);

  if (parkedUnit) {
    const slot = new THREE.Group();
    slot.name = 'parked-police-unit';
    // Reverse-parked, nose (+X in the model) to the street, tail short of the wheel stop.
    slot.position.set(UNIT_X, paintY, UNIT_Z);
    slot.rotation.y = -Math.PI / 2;
    group.add(slot);
    void loadPoliceCar().then(model => {
      const car = createPoliceCar(model);
      // The station owns copies, as it is disposed whole; the fleet's shared model survives.
      car.group.traverse(child => {
        if (!(child instanceof THREE.Mesh)) return;
        child.geometry = child.geometry.clone();
        child.material = Array.isArray(child.material)
          ? child.material.map(material => material.clone()) : child.material.clone();
        child.castShadow = true;
      });
      car.group.userData.disposeVehicle();
      slot.add(car.group);
    }).catch(() => { /* The bay stays empty without the model. */ });
  }
}
