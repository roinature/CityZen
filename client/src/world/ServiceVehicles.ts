import * as THREE from 'three';
import { createWheelPivot } from './VehicleWheels.js';
import { disposeEmergencyVehicleDoors } from './people/EmergencyVehicleDoors.js';
import {
  BuildingType,
  SERVICE_BUILDING_FLEETS,
  type CityEmergencyKind,
  type ServiceFleetKind,
} from '@cityzen/shared';
import { createContactShadow } from './CarManager.js';
import { createPoliceCar, loadPoliceCar } from './PoliceCar.js';
import { createFireTruck, loadFireTruck } from './FireTruck.js';
import { createAmbulance, loadAmbulance } from './Ambulance.js';
import { createGarbageTruck, loadGarbageTruck } from './GarbageTruck.js';
import { createTaxiBody, loadTaxi } from './Taxi.js';
import { hasExtraModel } from './ExtraModels.js';
import { TRIPO_BUSES, createTripoBus, loadTripoVehicle, type TripoBusId } from './TripoVehicles.js';
import { forgetExtents } from './VehicleExtents.js';
import {
  createDLCServiceVehicleBody,
  createDLCVehicleMesh,
  getRegisteredDLCVehicleSpecs,
  loadDLCVehicleModel,
  type DLCVehicleSpec,
} from './DLCVehicleModels.js';
import { getActiveCulture, resolveTownCulture } from '../cart/cultureRegistry.js';
import { detachCarOccupants } from './CarOccupants.js';
import { createConstructionTruck } from './ConstructionTruck.js';
import { CAR_SCALE } from './CarScale.js';
import {
  resolveEraServiceVehicle,
  type CultureConfig,
  type EraServiceVehicleChoice,
  type ServiceVehicleRole,
} from '@cityzen/shared';

/**
 * City service vehicles: what each service building sends out, how many,
 * and what they look like. Models face +x, about half a cell long, like
 * ordinary traffic.
 */

export type ServiceKind = ServiceFleetKind;

export const EMERGENCY_SERVICE_KIND: Record<CityEmergencyKind, ServiceKind> = {
  robbery: 'police',
  fire: 'fire',
  medical: 'ambulance',
  sewage_overflow: 'garbage',
};

export interface ServiceProfile {
  /** Stops per trip before heading back to base. */
  stops: [number, number];
  /** Seconds spent at each stop. */
  dwell: [number, number];
  /** Seconds a returned vehicle rests at base before the next trip. */
  rest: [number, number];
  /** Lights flash on the way out. */
  emergency: boolean;
  /** Speed factor on the way out. */
  speed: number;
}

export const SERVICE_PROFILES: Record<ServiceKind, ServiceProfile> = {
  police: { stops: [1, 3], dwell: [2, 4], rest: [4, 12], emergency: true, speed: 1.15 },
  fire: { stops: [1, 1], dwell: [6, 10], rest: [8, 20], emergency: true, speed: 1.15 },
  ambulance: { stops: [1, 1], dwell: [3.5, 5.5], rest: [6, 16], emergency: true, speed: 1.15 },
  garbage: { stops: [3, 5], dwell: [2.2, 3.4], rest: [6, 14], emergency: false, speed: 0.85 },
  bus: { stops: [3, 5], dwell: [1.5, 2.5], rest: [3, 8], emergency: false, speed: 0.95 },
  // A fare: drive to the pickup, wait for the passenger, drive them to the drop-off, back to the rank.
  taxi: { stops: [2, 2], dwell: [1.5, 3], rest: [2, 6], emergency: false, speed: 1.05 },
};

/** Which buildings run a fleet, of what, and how many vehicles by default. */
export const SERVICE_FLEETS: Partial<Record<BuildingType, { kind: ServiceKind; fleet: number }>> = Object.fromEntries(
  Object.entries(SERVICE_BUILDING_FLEETS).map(([type, cfg]) => [type, { kind: cfg!.kind, fleet: cfg!.defaultFleet }]),
) as Partial<Record<BuildingType, { kind: ServiceKind; fleet: number }>>;

export interface ServiceVehicleMesh {
  group: THREE.Group;
  /** Emissive light-bar materials, toggled while responding. */
  flashers: THREE.MeshStandardMaterial[];
}

const mat = (color: number, metalness = 0.3, roughness = 0.55) =>
  new THREE.MeshStandardMaterial({ color, metalness, roughness });

function box(group: THREE.Group, w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y + h / 2, z);
  group.add(mesh);
  return mesh;
}

function wheels(group: THREE.Group, xs: number[], halfWidth: number, r = 0.05): void {
  const tyre = mat(0x1a1a1a, 0.1, 0.9);
  const hub = mat(0xbdbdbd, 0.8, 0.3);
  for (const x of xs) {
    for (const side of [1, -1]) {
      const pivot = createWheelPivot(group, x, r, side * halfWidth, r, x === Math.max(...xs));
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.04, 12), tyre);
      wheel.rotation.x = Math.PI / 2;
      pivot.spinner.add(wheel);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.55, r * 0.55, 0.01, 8), hub);
      cap.rotation.x = Math.PI / 2;
      cap.position.z = side * 0.02;
      pivot.spinner.add(cap);
    }
  }
}

function lights(group: THREE.Group, front: number, back: number, y: number, halfWidth: number): void {
  const head = new THREE.MeshStandardMaterial({ color: 0xffffee, emissive: 0xffffaa, emissiveIntensity: 0.5 });
  const tail = new THREE.MeshStandardMaterial({ color: 0xff2222, emissive: 0xff0000, emissiveIntensity: 0.4 });
  for (const side of [1, -1]) {
    box(group, 0.02, 0.03, 0.05, head, front, y, side * (halfWidth - 0.04));
    box(group, 0.02, 0.03, 0.05, tail, back, y, side * (halfWidth - 0.04));
  }
}

function flasher(color: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.15, roughness: 0.3 });
}

/** Light bar across the roof: alternating flasher materials. */
function lightBar(group: THREE.Group, x: number, y: number, colors: [number, number], width = 0.16): THREE.MeshStandardMaterial[] {
  const a = flasher(colors[0]);
  const b = flasher(colors[1]);
  box(group, 0.05, 0.012, width + 0.02, mat(0x222222), x, y);
  box(group, 0.045, 0.03, width / 2, a, x, y + 0.012, width / 4);
  box(group, 0.045, 0.03, width / 2, b, x, y + 0.012, -width / 4);
  return [a, b];
}

function windows(group: THREE.Group, glass: THREE.Material, x: number, y: number, len: number, h: number, halfWidth: number): void {
  box(group, len, h, 0.005, glass, x, y, halfWidth + 0.003);
  box(group, len, h, 0.005, glass, x, y, -halfWidth - 0.003);
}

function glassMat(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: 0x223344, metalness: 0.8, roughness: 0.15, name: 'service-glass' });
}

function police(group: THREE.Group): THREE.MeshStandardMaterial[] {
  const white = mat(0xf5f5f5, 0.5, 0.4);
  const navy = mat(0x1a237e, 0.5, 0.4);
  const glass = glassMat();
  box(group, 0.54, 0.07, 0.26, navy, 0, 0.04);
  box(group, 0.54, 0.06, 0.262, white, 0, 0.11);
  box(group, 0.24, 0.1, 0.22, white, -0.03, 0.17);
  box(group, 0.012, 0.075, 0.2, glass, 0.092, 0.18);
  box(group, 0.012, 0.07, 0.2, glass, -0.152, 0.18);
  windows(group, glass, -0.03, 0.185, 0.2, 0.065, 0.11);
  wheels(group, [0.16, -0.16], 0.13);
  lights(group, 0.27, -0.27, 0.09, 0.13);
  return lightBar(group, -0.03, 0.27, [0xff1744, 0x2979ff]);
}

function ambulance(group: THREE.Group): THREE.MeshStandardMaterial[] {
  const white = mat(0xfafafa, 0.3, 0.5);
  const red = mat(0xd50000, 0.3, 0.5);
  const glass = glassMat();
  // Cab
  box(group, 0.16, 0.16, 0.25, white, 0.2, 0.04);
  box(group, 0.012, 0.07, 0.21, glass, 0.282, 0.12);
  windows(group, glass, 0.21, 0.13, 0.1, 0.06, 0.125);
  // Patient box
  box(group, 0.38, 0.26, 0.28, white, -0.07, 0.04);
  box(group, 0.382, 0.035, 0.284, red, -0.07, 0.15);
  box(group, 0.005, 0.1, 0.03, red, -0.262, 0.17);
  box(group, 0.005, 0.03, 0.1, red, -0.262, 0.205);
  wheels(group, [0.17, -0.16], 0.135);
  lights(group, 0.282, -0.262, 0.08, 0.13);
  const front = lightBar(group, 0.11, 0.3, [0xff1744, 0xffffff], 0.22);
  const back = lightBar(group, -0.24, 0.3, [0xffffff, 0xff1744], 0.22);
  return [...front, ...back];
}

function fireTruck(group: THREE.Group): THREE.MeshStandardMaterial[] {
  const red = mat(0xc62828, 0.4, 0.45);
  const chrome = mat(0xcfd8dc, 0.9, 0.25);
  const glass = glassMat();
  // Cab
  box(group, 0.17, 0.19, 0.27, red, 0.21, 0.04);
  box(group, 0.012, 0.08, 0.23, glass, 0.297, 0.14);
  windows(group, glass, 0.22, 0.15, 0.11, 0.07, 0.135);
  box(group, 0.012, 0.04, 0.2, chrome, 0.3, 0.05);
  // Body with lockers
  box(group, 0.44, 0.17, 0.28, red, -0.1, 0.04);
  box(group, 0.4, 0.012, 0.284, chrome, -0.1, 0.12);
  // Ladder
  const ladder = mat(0xe0e0e0, 0.7, 0.3);
  for (const z of [0.05, -0.05]) box(group, 0.5, 0.015, 0.012, ladder, -0.06, 0.225, z);
  for (let x = -0.29; x <= 0.17; x += 0.06) box(group, 0.01, 0.012, 0.1, ladder, x, 0.225);
  wheels(group, [0.2, -0.12, -0.24], 0.14, 0.055);
  lights(group, 0.297, -0.322, 0.08, 0.14);
  return lightBar(group, 0.2, 0.23, [0xff1744, 0xff6d00], 0.22);
}

function garbageTruck(group: THREE.Group): THREE.MeshStandardMaterial[] {
  const cab = mat(0xeeeeee, 0.3, 0.5);
  const green = mat(0x2e7d32, 0.2, 0.6);
  const dark = mat(0x37474f, 0.4, 0.6);
  const glass = glassMat();
  box(group, 0.16, 0.18, 0.26, cab, 0.21, 0.04);
  box(group, 0.012, 0.08, 0.22, glass, 0.292, 0.13);
  windows(group, glass, 0.22, 0.14, 0.1, 0.07, 0.13);
  // Compactor body, tapering hopper at the back
  box(group, 0.38, 0.24, 0.28, green, -0.07, 0.04);
  box(group, 0.08, 0.2, 0.27, dark, -0.29, 0.05);
  box(group, 0.382, 0.02, 0.284, mat(0xfdd835), -0.07, 0.12);
  wheels(group, [0.2, -0.12, -0.22], 0.135, 0.055);
  lights(group, 0.292, -0.332, 0.08, 0.13);
  // Amber work beacon: blinks slowly whenever the truck is out.
  const amber = flasher(0xffab00);
  box(group, 0.04, 0.03, 0.04, amber, 0.2, 0.22);
  return [amber];
}

function bus(group: THREE.Group): THREE.MeshStandardMaterial[] {
  const body = mat(0x1e88e5, 0.4, 0.45);
  const roof = mat(0xeceff1, 0.3, 0.5);
  const glass = glassMat();
  box(group, 0.7, 0.2, 0.27, body, 0, 0.045);
  box(group, 0.68, 0.035, 0.25, roof, 0, 0.245);
  // Window band along both sides and front/back screens
  windows(group, glass, 0.01, 0.15, 0.62, 0.075, 0.135);
  box(group, 0.012, 0.11, 0.23, glass, 0.352, 0.12);
  box(group, 0.012, 0.07, 0.2, glass, -0.352, 0.16);
  // Destination sign: a plain amber strip until the bus is given a line (see setBusLineSign).
  // One above the front screen, a narrower one above the rear window.
  for (const [end, width] of [[1, 0.16], [-1, 0.11]] as const) {
    box(group, 0.008, 0.032, width, new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6 }), end * 0.356, 0.207);
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(width - 0.004, 0.028),
      new THREE.MeshStandardMaterial({ color: 0xffa000, emissive: 0xff8f00, emissiveIntensity: 0.6 }),
    );
    sign.rotation.y = end * Math.PI / 2;
    sign.position.set(end * 0.3605, 0.223, 0);
    sign.name = 'bus-line-sign';
    group.add(sign);
  }
  wheels(group, [0.22, -0.22], 0.135, 0.05);
  lights(group, 0.352, -0.352, 0.075, 0.135);
  return [];
}

const signTextures = new Map<string, THREE.CanvasTexture>();

/** What a line's sign shows: its number ("Line 7" → "7"), or its name when it has none. */
function signText(name: string): string {
  return name.match(/\d+/)?.[0] ?? name.trim();
}

/** An LED-style sign: amber text on black, with the line's colour at either end. Shared per text and colour. */
function signTexture(text: string, color: string): THREE.CanvasTexture {
  const key = `${color}|${text}`;
  let texture = signTextures.get(key);
  if (texture) return texture;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 92;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0b0b0b';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 26, canvas.height);
  ctx.fillRect(canvas.width - 26, 0, 26, canvas.height);
  ctx.fillStyle = '#ffb300';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let size = 78;
  ctx.font = `bold ${size}px sans-serif`;
  while (size > 30 && ctx.measureText(text).width > canvas.width - 80) ctx.font = `bold ${(size -= 4)}px sans-serif`;
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 4, canvas.width - 80);
  texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  signTextures.set(key, texture);
  return texture;
}

/** Shows a bus line's number on the bus's front and rear destination signs. */
export function setBusLineSign(group: THREE.Group, line: { name: string; color: string }): void {
  group.userData.busLine = line; // For the detailed body, if it is still loading.
  const map = signTexture(signText(line.name), line.color);
  group.traverse(sign => {
    if (sign.name !== 'bus-line-sign' || !(sign instanceof THREE.Mesh)) return;
    sign.visible = true;
    const material = sign.material as THREE.MeshStandardMaterial;
    material.color.set(0xffffff);
    material.map = map;
    material.emissive.set(0xffffff);
    material.emissiveMap = map;
    material.emissiveIntensity = 0.5;
    material.needsUpdate = true;
  });
}

/** Procedural stand-in shown until the yellow cab model has loaded. */
function taxi(group: THREE.Group): THREE.MeshStandardMaterial[] {
  const yellow = mat(0xf6c324, 0.3, 0.35);
  const glass = glassMat();
  box(group, 0.54, 0.1, 0.25, yellow, 0, 0.04);
  box(group, 0.22, 0.09, 0.21, yellow, -0.04, 0.14);
  box(group, 0.012, 0.07, 0.19, glass, 0.072, 0.15);
  box(group, 0.012, 0.065, 0.19, glass, -0.152, 0.15);
  windows(group, glass, -0.04, 0.155, 0.19, 0.06, 0.106);
  box(group, 0.05, 0.035, 0.11, mat(0xf3f0e6, 0.1, 0.5), -0.04, 0.23);
  wheels(group, [0.165, -0.125], 0.125);
  lights(group, 0.27, -0.27, 0.08, 0.12);
  return [];
}

const BUILDERS: Record<ServiceKind, (g: THREE.Group) => THREE.MeshStandardMaterial[]> = {
  police, ambulance, fire: fireTruck, garbage: garbageTruck, bus, taxi,
};


/** Role colours for the generic stand-ins. */
const ERA_ROLE_ACCENT: Record<ServiceVehicleRole, number> = {
  police: 0x1e3a6e, fire: 0xa8321f, ambulance: 0xf1ece0, garbage: 0x8a7444, bus: 0x7a5a36, taxi: 0xb08a3e, construction: 0x8a6a3a,
};

/**
 * Generic pre-industrial service vehicle: a wooden hand cart with a draught horse, role cargo
 * (stretcher and canopy, water barrels, a banner, refuse baskets) - used when a pre-industrial
 * pack defines no vehicle for the role. Faces +X, wheels on Y = 0.
 */
function createEraHandcartFallback(kind: ServiceVehicleRole): THREE.Group {
  const g = new THREE.Group();
  g.name = `era-handcart-${kind}`;
  const wood = mat(0x7a5130, 0.05, 0.88);
  const dark = mat(0x4a2f1c, 0.05, 0.9);
  const accent = mat(ERA_ROLE_ACCENT[kind], 0.05, 0.8);
  const linen = mat(0xf0e7d4, 0.02, 0.92);
  // Cart bed and side boards
  box(g, 0.34, 0.025, 0.2, wood, -0.06, 0.075);
  for (const side of [-1, 1]) box(g, 0.34, 0.06, 0.012, dark, -0.06, 0.1, side * 0.1);
  box(g, 0.012, 0.06, 0.2, dark, -0.23, 0.1);
  box(g, 0.012, 0.05, 0.2, dark, 0.11, 0.1);
  // Two big wooden wheels
  const wheel = mat(0x5a3a20, 0.05, 0.85);
  for (const side of [-1, 1]) {
    const pivot = createWheelPivot(g, -0.06, 0.075, side * 0.115, 0.075, false);
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.014, 12), wheel);
    w.rotation.x = Math.PI / 2;
    pivot.spinner.add(w);
  }
  // Shafts and a horse
  for (const side of [-1, 1]) box(g, 0.2, 0.012, 0.012, dark, 0.2, 0.07, side * 0.06);
  const coat = mat(0x6b4428, 0.02, 0.85);
  box(g, 0.2, 0.09, 0.08, coat, 0.33, 0.09);
  box(g, 0.05, 0.1, 0.05, coat, 0.44, 0.13);
  box(g, 0.06, 0.04, 0.04, coat, 0.48, 0.19);
  for (const [lx, lz] of [[0.26, 0.025], [0.26, -0.025], [0.4, 0.025], [0.4, -0.025]] as const) box(g, 0.018, 0.09, 0.018, coat, lx, 0, lz);
  // Role cargo
  if (kind === 'ambulance') {
    box(g, 0.26, 0.015, 0.1, linen, -0.06, 0.1);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, 0.01, 0.14, 0.01, dark, -0.06 + sx * 0.13, 0.1, sz * 0.085);
    box(g, 0.3, 0.015, 0.2, linen, -0.06, 0.24);
    box(g, 0.06, 0.004, 0.018, mat(0xb3261e, 0.05, 0.7), -0.06, 0.255);
    box(g, 0.018, 0.004, 0.06, mat(0xb3261e, 0.05, 0.7), -0.06, 0.255);
  } else if (kind === 'fire') {
    const barrel = mat(0x6b4528, 0.05, 0.85);
    for (const [bx, bz] of [[-0.13, 0.045], [-0.13, -0.045], [0.0, 0]] as const) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.036, 0.09, 10), barrel);
      b.position.set(bx, 0.145, bz);
      g.add(b);
    }
  } else if (kind === 'police') {
    box(g, 0.01, 0.26, 0.01, dark, -0.2, 0.1);
    box(g, 0.006, 0.09, 0.12, accent, -0.2, 0.26, -0.06);
  } else if (kind === 'construction') {
    for (let i = 0; i < 3; i++) box(g, 0.28, 0.025, 0.04, wood, -0.06, 0.1 + i * 0.025, (i - 1) * 0.045);
    box(g, 0.1, 0.07, 0.1, mat(0xb8b0a0, 0.02, 0.9), -0.12, 0.175);
  } else if (kind === 'garbage') {
    const reed = mat(0xcab068, 0.02, 0.95);
    for (const [bx, bz] of [[-0.14, 0.04], [-0.14, -0.045], [0.0, 0]] as const) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.035, 0.07, 9), reed);
      b.position.set(bx, 0.135, bz);
      g.add(b);
    }
  } else {
    box(g, 0.28, 0.012, 0.18, accent, -0.06, 0.1);
    box(g, 0.3, 0.012, 0.2, linen, -0.06, 0.22);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, 0.01, 0.11, 0.01, dark, -0.06 + sx * 0.13, 0.11, sz * 0.085);
  }
  return g;
}

/**
 * Generic motor-era service vehicle for a motorised DLC era whose pack lacks the role: a plain
 * boxy van in the role colour. Never used for pre-industrial cultures.
 */
function createEraMotorFallback(kind: ServiceVehicleRole): THREE.Group {
  const g = new THREE.Group();
  g.name = `era-motor-${kind}`;
  const body = mat(kind === 'ambulance' ? 0xf1efe8 : ERA_ROLE_ACCENT[kind], 0.3, 0.5);
  const glass = glassMat();
  box(g, 0.56, 0.2, 0.26, body, -0.02, 0.045);
  box(g, 0.14, 0.1, 0.24, body, 0.2, 0.1);
  box(g, 0.012, 0.07, 0.2, glass, 0.272, 0.12);
  wheels(g, [0.17, -0.17], 0.13);
  return g;
}


/**
 * The vehicle that brings a construction crew to a site, matching the town's era: the modern
 * contractor pickup only in the modern city, otherwise the era's pack vehicle tagged
 * `construction` (or an era stand-in, never a motor vehicle in a pre-industrial town).
 */
export function createConstructionVehicleMesh(): THREE.Group {
  const culture = getActiveCulture();
  const choice = resolveServiceVehicleForCulture('construction', culture);
  if (choice.source === 'modern') {
    const truck = createConstructionTruck(createContactShadow);
    truck.userData.eraServiceSource = 'modern';
    truck.userData.serviceSpeedFactor = 1;
    return truck;
  }
  let group: THREE.Group | null = null;
  if (choice.source === 'pack') {
    const spec = choice.spec;
    group = createDLCVehicleMesh(spec, createContactShadow);
    if (!group) {
      // Stand-in cart until the era model has loaded; swap the body in when it arrives.
      group = new THREE.Group();
      const placeholder = choice.preIndustrial ? createEraHandcartFallback('construction') : createEraMotorFallback('construction');
      placeholder.scale.setScalar(CAR_SCALE);
      group.add(placeholder);
      group.add(createContactShadow());
      if (typeof window !== 'undefined') {
        const target = group;
        void loadDLCVehicleModel(spec).then(ok => {
          const loaded = ok ? createDLCVehicleMesh(spec, createContactShadow) : null;
          if (!loaded) return;
          for (const child of [...target.children]) target.remove(child);
          target.scale.setScalar(1);
          for (const child of [...loaded.children]) target.add(child);
          target.scale.copy(loaded.scale);
          target.userData.trafficScale = loaded.userData.trafficScale;
          target.userData.isDlcVehicle = true;
          target.userData.dlcVehicleId = spec.id;
          if (spec.draft) target.userData.draft = spec.draft;
          detachCarOccupants(target);
        });
      }
    }
    group.userData.eraServiceVehicleId = spec.id;
  } else {
    group = new THREE.Group();
    const body = choice.fallback === 'handcart' ? createEraHandcartFallback('construction') : createEraMotorFallback('construction');
    body.scale.setScalar(CAR_SCALE);
    group.add(body);
    group.add(createContactShadow());
    group.name = `era-construction-${choice.fallback}`;
    group.userData.eraServiceVehicleId = group.name;
  }
  group.userData.eraServiceSource = choice.source;
  group.userData.serviceCultureId = culture.id;
  group.userData.serviceSpeedFactor = choice.speedFactor;
  // Not a pickup: no pickup doors, cab seats or pickup engine profile.
  group.userData.vehicleModel = undefined;
  return group;
}

/**
 * Which vehicle a service fleet of `kind` uses in a culture (the active town's culture by default).
 * Mixed-era worlds show one town at a time, and the active culture follows the town on screen.
 */
export function resolveServiceVehicleForCulture(
  kind: ServiceVehicleRole,
  culture: CultureConfig = getActiveCulture(),
): EraServiceVehicleChoice<DLCVehicleSpec> {
  return resolveEraServiceVehicle(kind, culture, getRegisteredDLCVehicleSpecs());
}

/** Resolves a town's service vehicle from its saved culture id (falls back to Modern if the pack is not mounted). */
export function resolveServiceVehicleForTown(kind: ServiceVehicleRole, townCultureId: string | null | undefined) {
  return resolveServiceVehicleForCulture(kind, resolveTownCulture(townCultureId));
}

export interface CreateServiceVehicleOptions {
  /** Culture to match; defaults to the active town culture. */
  culture?: CultureConfig;
  /** Which of the modern city's buses; any of them by default. */
  busModel?: TripoBusId;
}

export function createServiceVehicleMesh(kind: ServiceKind, options: CreateServiceVehicleOptions = {}): ServiceVehicleMesh {
  // Construction crews have their own era vehicle (see createConstructionVehicleMesh).
  if ((kind as string) === 'construction') {
    const group = createConstructionVehicleMesh();
    return { group, flashers: [] };
  }
  const culture = options.culture ?? getActiveCulture();
  const choice = resolveServiceVehicleForCulture(kind, culture);
  const group = new THREE.Group();
  group.userData.vehicleModel = kind === 'police' || kind === 'fire' || kind === 'taxi' || kind === 'ambulance' || kind === 'garbage' ? kind : 'default';
  group.userData.serviceCultureId = culture.id;
  group.userData.serviceSpeedFactor = choice.speedFactor;
  group.userData.eraServiceSource = choice.source;
  const shadow = createContactShadow();
  // Longer vehicles get a longer shadow.
  if (kind === 'bus' || kind === 'fire') shadow.scale.x = 1.3;
  else if (kind !== 'police') shadow.scale.x = 1.12;
  group.add(shadow);
  if (choice.source === 'pack') {
    const dlcServiceSpec = choice.spec;
    group.userData.eraServiceVehicleId = dlcServiceSpec.id;
    group.scale.setScalar(0.9);
    const flashers: THREE.MeshStandardMaterial[] = [];
    let disposed = false;
    let body: THREE.Group | null = createDLCServiceVehicleBody(dlcServiceSpec);
    if (body) {
      group.add(body);
    } else {
      // Lightweight timber cart stand-in while the DLC service GLB loads
      const placeholder = new THREE.Group();
      box(placeholder, 0.36, 0.12, 0.2, mat(0x6b4528, 0.1, 0.9), -0.04, 0.06);
      group.add(placeholder);
      if (typeof window !== 'undefined') {
        void loadDLCVehicleModel(dlcServiceSpec).then(ok => {
          if (!ok || disposed) return;
          group.remove(placeholder);
          body = createDLCServiceVehicleBody(dlcServiceSpec);
          if (body) group.add(body);
          detachCarOccupants(group);
        });
      }
    }
    group.name = `dlc-service-${kind}`;
    group.userData.hasLights = Boolean(dlcServiceSpec.hasLights);
    group.userData.dlcVehicleId = dlcServiceSpec.id;
    if (dlcServiceSpec.draft) group.userData.draft = dlcServiceSpec.draft;
    group.userData.disposeVehicle = () => {
      if (disposed) return;
      disposed = true;
      shadow.geometry.dispose();
      (shadow.material as THREE.Material).dispose();
    };
    return { group, flashers };
  }
  if (choice.source === 'fallback') {
    // The era's pack has no vehicle for this role: a generic era stand-in, never a modern motor vehicle
    // in a pre-industrial town.
    const body = choice.fallback === 'handcart' ? createEraHandcartFallback(kind) : createEraMotorFallback(kind);
    group.add(body);
    group.scale.setScalar(0.9);
    group.name = `era-service-${choice.fallback}-${kind}`;
    group.userData.eraServiceVehicleId = group.name;
    let disposed = false;
    group.userData.disposeVehicle = () => {
      if (disposed) return;
      disposed = true;
      body.traverse(node => {
        if (!(node instanceof THREE.Mesh)) return;
        node.geometry.dispose();
        for (const material of Array.isArray(node.material) ? node.material : [node.material]) material.dispose();
      });
      shadow.geometry.dispose();
      (shadow.material as THREE.Material).dispose();
    };
    return { group, flashers: [] };
  }
  const flashers = BUILDERS[kind](group);
  group.scale.setScalar(0.9);
  {
    let disposed = false;
    let imported: THREE.Group | undefined;
    const disposeBody = () => {
      disposeEmergencyVehicleDoors(group);
      const geometries = new Set<THREE.BufferGeometry>();
      const materials = new Set<THREE.Material>();
      for (const child of [...group.children]) {
        // The people inside are shared by the whole fleet (see CarOccupants), and stay aboard.
        if (child === shadow || child.userData.sharedOccupants) continue;
        group.remove(child);
        child.traverse(node => {
          if (!(node instanceof THREE.Mesh)) return;
          geometries.add(node.geometry);
          for (const material of Array.isArray(node.material) ? node.material : [node.material]) materials.add(material);
        });
      }
      geometries.forEach(geometry => geometry.dispose());
      materials.forEach(material => material.dispose());
    };
    group.userData.disposeVehicle = () => {
      if (disposed) return;
      disposed = true;
      if (imported) imported.userData.disposeVehicle();
      else disposeBody();
      shadow.geometry.dispose(); (shadow.material as THREE.Material).dispose();
    };
    const buses = TRIPO_BUSES.filter(spec => hasExtraModel(spec.id));
    const busModel = buses.find(spec => spec.id === options.busModel) ?? buses[Math.floor(Math.random() * buses.length)];
    if (kind === 'bus') group.userData.busModel = busModel.id;
    const load = () => kind === 'police' ? loadPoliceCar().then(createPoliceCar)
      : kind === 'fire' ? loadFireTruck().then(createFireTruck)
      : kind === 'ambulance' ? loadAmbulance().then(createAmbulance)
      : kind === 'garbage' ? loadGarbageTruck().then(createGarbageTruck)
      : kind === 'bus' ? loadTripoVehicle(busModel.id).then(() => ({ group: createTripoBus(busModel.id)!, flashers: [] as THREE.MeshStandardMaterial[] }))
      : loadTaxi().then(() => ({ group: createTaxiBody()!, flashers: [] as THREE.MeshStandardMaterial[] }));
    if (typeof window !== 'undefined') group.userData.bodyReady = load().then(replacement => {
      if (disposed) { replacement.group.userData.disposeVehicle(); return; }
      disposeBody();
      group.userData.vehicleWheels = [];
      imported = replacement.group;
      group.add(imported);
      group.name = kind === 'police' ? 'police-car' : kind === 'fire' ? 'fire-truck' : kind === 'ambulance' ? 'ambulance' : kind === 'garbage' ? 'garbage-truck' : kind === 'bus' ? busModel.id : 'yellow-cab';
      if (kind === 'bus') {
        // Its windows are painted on, so the stand-in's driver would sit unseen behind them.
        detachCarOccupants(group);
        group.userData.vehicleModel = 'bus';
        // Longer than an ordinary car: traffic keeps its distance by this body's own size.
        group.userData.trafficScale = 1;
        forgetExtents(group);
        shadow.scale.x = 1.86 * imported.scale.x;
        if (group.userData.busLine) setBusLineSign(group, group.userData.busLine);
      }
      // The traffic system retains this array while the GLB is loading.
      flashers.splice(0, flashers.length, ...replacement.flashers);
    }).catch(error => console.warn(`${kind} model unavailable; keeping procedural service vehicle.`, error));
  }
  return { group, flashers };
}
