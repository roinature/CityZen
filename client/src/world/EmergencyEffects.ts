import * as THREE from 'three';
import {
  BUILDING_DEFS,
  buildingFootprint,
  CELL_SIZE,
  getEffectiveSize,
  getZoneLevelDef,
  isZone,
  type CityEmergency,
  type CityEmergencyKind,
  type CityState,
  type PlacedBuilding,
  type ZoneType,
} from '@cityzen/shared';
import { drapeAt } from './drape.js';
import { getGround } from './ground.js';

interface Puff {
  mesh: THREE.Sprite | THREE.Mesh;
  kind?: 'flame' | 'smoke';
  phase: number;
  speed: number;
  radius: number;
  origin?: THREE.Vector3;
  height?: number;
}

interface VisualEntry {
  emergencyId: string;
  kind: CityEmergencyKind;
  group: THREE.Group;
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  beacon: THREE.Group;
  puffs: Puff[];
  baseY: number;
}

const KIND_COLOR: Record<CityEmergencyKind, number> = {
  fire: 0xff5722,
  robbery: 0x2979ff,
  medical: 0xff1744,
  sewage_overflow: 0x8bc34a,
};

function buildingTopY(b: PlacedBuilding): number {
  if (isZone(b.type)) {
    const level = b.developmentLevel ?? 0;
    if (level > 0) {
      const base = getZoneLevelDef(b.type as ZoneType, b.density, level).height;
      // CityBuildings scales the zone definition into a much shorter visible mass.
      // The old marker used the full definition height, leaving fire in midair.
      return (b.type === 'zone_residential' && b.density === 'low'
        ? 0.3 + level * 0.07 + 0.03
        : base * (b.density === 'medium' ? 0.36 : b.density === 'low' ? 0.26 : 0.42)) * CELL_SIZE;
    }
    return 0.2;
  }
  return (BUILDING_DEFS[b.type]?.height ?? 1.5) * 0.55 * CELL_SIZE;
}

function softTexture(stops: [number, string][], flame = false): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  if (flame) {
    // A tapered, translucent silhouette with a hot core and feathered edges.
    ctx.beginPath();
    ctx.moveTo(64, 8);
    ctx.bezierCurveTo(89, 61, 118, 121, 107, 179);
    ctx.bezierCurveTo(103, 225, 83, 250, 64, 252);
    ctx.bezierCurveTo(26, 251, 11, 213, 21, 168);
    ctx.bezierCurveTo(30, 111, 51, 78, 64, 8);
    ctx.closePath();
    ctx.clip();
  }
  const gradient = flame
    ? ctx.createRadialGradient(64, 205, 5, 64, 160, 125)
    : ctx.createRadialGradient(64, 128, 10, 64, 128, 68);
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

let sharedFlameTexture: THREE.CanvasTexture | null = null;
let sharedSmokeTexture: THREE.CanvasTexture | null = null;

function getFlameTexture(): THREE.CanvasTexture {
  return sharedFlameTexture ??= softTexture([
    [0, 'rgba(255,250,205,1)'],
    [0.24, 'rgba(255,209,57,0.98)'],
    [0.55, 'rgba(255,91,12,0.82)'],
    [0.82, 'rgba(180,35,6,0.38)'],
    [1, 'rgba(100,20,0,0)'],
  ], true);
}

function getSmokeTexture(): THREE.CanvasTexture {
  return sharedSmokeTexture ??= softTexture([
    [0, 'rgba(38,43,44,0.45)'],
    [0.5, 'rgba(55,57,57,0.27)'],
    [1, 'rgba(65,65,65,0)'],
  ]);
}

/**
 * 3D markers and effects on buildings experiencing active city emergencies:
 * - Fire: flickering flames + rising smoke plume + orange ground ring
 * - Robbery: pulsing red/blue police alert beacon + ground ring
 * - Medical: pulsing red/white medical cross + ground ring
 * - Sewage overflow: bubbling toxic green puddle + rising vapor puffs
 */
export class EmergencyEffects {
  readonly group = new THREE.Group();
  private entries = new Map<string, VisualEntry>();
  private time = 0;

  constructor() {
    this.group.name = 'city-emergencies';
  }

  clear(): void {
    for (const entry of this.entries.values()) {
      this.group.remove(entry.group);
      disposeGroup(entry.group);
    }
    this.entries.clear();
  }

  update(deltaTime: number, state: CityState | null): void {
    this.time += deltaTime;
    const emergencies = (state?.emergencies ?? []).filter(e => e.source !== 'blast');
    const activeIds = new Set(emergencies.map(e => e.id));

    // Remove finished incidents
    for (const [id, entry] of this.entries) {
      if (!activeIds.has(id)) {
        this.group.remove(entry.group);
        disposeGroup(entry.group);
        this.entries.delete(id);
      }
    }

    if (!state || !emergencies.length) return;

    // Spawn new incident visuals & animate active ones
    for (const em of emergencies) {
      let entry = this.entries.get(em.id);
      if (!entry) {
        const b = state.buildings.find(item => item.id === em.buildingId);
        if (!b) continue;
        entry = this.createVisual(em, b);
        this.entries.set(em.id, entry);
        this.group.add(entry.group);
      }
      this.animateEntry(entry, em, state.tick);
    }
  }

  private createVisual(em: CityEmergency, b: PlacedBuilding): VisualEntry {
    const { w, d } = getEffectiveSize(b.type, b.orientation);
    const cx = (b.position.x + w / 2) * CELL_SIZE;
    const cz = (b.position.z + d / 2) * CELL_SIZE;
    const topY = buildingTopY(b);
    const span = Math.max(w, d) * CELL_SIZE;

    // The building stands on its pad; so do its effects, with their pools draped over the ground.
    const ground = getGround();
    const baseY = ground?.padY(buildingFootprint(b)) ?? 0;
    const root = new THREE.Group();
    root.position.set(cx, baseY, cz);

    const color = KIND_COLOR[em.kind];

    // Pulsing ground alert ring
    const ringGeom = new THREE.RingGeometry(span * 0.48, span * 0.62, 28);
    ringGeom.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(drapeAt(ringGeom, ground, cx, cz, baseY), ringMat);
    ring.position.y = 0.05;
    root.add(ring);

    const beacon = new THREE.Group();
    beacon.position.y = topY + 0.45;
    root.add(beacon);

    const puffs: Puff[] = [];

    if (em.kind === 'fire') {
      const flameTexture = getFlameTexture();
      const smokeTexture = getSmokeTexture();
      const flameWarmMat = new THREE.SpriteMaterial({
        map: flameTexture,
        color: 0xffd17a,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const flameBrightMat = new THREE.SpriteMaterial({
        map: flameTexture,
        color: 0xffffff,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const fireWidth = Math.min(span * 0.55, 0.64);
      const roofY = Math.max(0.3, topY);
      // Put the bases inside the roof and against the upper walls. The sprites
      // extend out of the model instead of hovering over its plot center.
      for (let i = 0; i < 4; i++) {
        const angle = i * 2.39996;
        const distance = i < 2 ? fireWidth * 0.16 : fireWidth * 0.35;
        const height = fireWidth * (i % 2 === 0 ? 1.5 : 1.15);
        const origin = new THREE.Vector3(
          Math.cos(angle) * distance,
          roofY * (i < 2 ? 0.9 : 0.65),
          Math.sin(angle) * distance,
        );
        const flame = new THREE.Sprite(i % 2 === 0 ? flameWarmMat : flameBrightMat);
        flame.scale.set(fireWidth * 0.55, height, 1);
        flame.position.copy(origin).add(new THREE.Vector3(0, height * 0.43, 0));
        root.add(flame);
        puffs.push({ mesh: flame, kind: 'flame', phase: i * 1.7, speed: 6.2 + i * 0.27, radius: fireWidth, origin, height });
      }
      for (let i = 0; i < 3; i++) {
        const smoke = new THREE.Sprite(new THREE.SpriteMaterial({
          map: smokeTexture,
          transparent: true,
          opacity: 0.6,
          depthWrite: false,
        }));
        root.add(smoke);
        puffs.push({ mesh: smoke, kind: 'smoke', phase: i / 3, speed: 0.32, radius: roofY + fireWidth * 0.7 });
      }
    } else if (em.kind === 'robbery') {
      // Floating exclamation / siren diamond above roof
      const redMat = new THREE.MeshStandardMaterial({
        color: 0xff1744,
        emissive: 0xff1744,
        emissiveIntensity: 1.4,
      });
      const blueMat = new THREE.MeshStandardMaterial({
        color: 0x2979ff,
        emissive: 0x2979ff,
        emissiveIntensity: 1.4,
      });
      const left = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), redMat);
      left.position.x = -0.11;
      const right = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), blueMat);
      right.position.x = 0.11;
      beacon.add(left, right);
    } else if (em.kind === 'medical') {
      // Glowing 3D red/white medical cross
      const crossMat = new THREE.MeshStandardMaterial({
        color: 0xff1744,
        emissive: 0xd50000,
        emissiveIntensity: 1.3,
      });
      const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.38, 0.12), crossMat);
      const hBar = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.12, 0.12), crossMat);
      beacon.add(vBar, hBar);
    } else if (em.kind === 'sewage_overflow') {
      // Bubbling sludge pool around building base + green gas puffs
      const sludgeGeom = new THREE.CircleGeometry(span * 0.56, 20);
      sludgeGeom.rotateX(-Math.PI / 2);
      const sludgeMat = new THREE.MeshStandardMaterial({
        color: 0x558b2f,
        emissive: 0x33691e,
        emissiveIntensity: 0.45,
        roughness: 0.25,
        transparent: true,
        opacity: 0.82,
      });
      const sludge = new THREE.Mesh(drapeAt(sludgeGeom, ground, cx, cz, baseY), sludgeMat);
      sludge.position.y = 0.04;
      root.add(sludge);

      const bubbleMat = new THREE.MeshStandardMaterial({
        color: 0x9ccc65,
        emissive: 0x689f38,
        emissiveIntensity: 0.7,
        transparent: true,
        opacity: 0.75,
      });
      for (let i = 0; i < 4; i++) {
        const bubble = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), bubbleMat);
        root.add(bubble);
        puffs.push({ mesh: bubble, phase: i / 4, speed: 0.6, radius: span * 0.32 });
      }

      const drop = new THREE.Mesh(
        new THREE.ConeGeometry(0.15, 0.34, 8),
        new THREE.MeshStandardMaterial({ color: 0x7cb342, emissive: 0x558b2f, emissiveIntensity: 1.1 }),
      );
      beacon.add(drop);
    }

    return {
      emergencyId: em.id,
      kind: em.kind,
      group: root,
      ring,
      ringMat,
      beacon,
      puffs,
      baseY: topY,
    };
  }

  private animateEntry(entry: VisualEntry, em: CityEmergency, currentTick: number): void {
    const t = this.time;
    const totalWindow = Math.max(1, em.deadlineTick - em.startedAtTick);
    const elapsed = Math.max(0, currentTick - em.startedAtTick);
    const urgency = em.respondingAtTick ? 0.3 : Math.min(1, elapsed / totalWindow);

    // Pulse faster as deadline approaches
    const pulseRate = 3.5 + urgency * 7;
    const pulse = 0.5 + 0.5 * Math.sin(t * pulseRate);
    // Pulse sideways only: the ring is draped, and its heights must stay on the ground.
    const spread = 0.92 + 0.16 * pulse;
    entry.ring.scale.set(spread, 1, spread);
    entry.ringMat.opacity = em.respondingAtTick ? 0.35 + 0.2 * pulse : 0.45 + 0.45 * pulse;
    if (em.kind === 'robbery') {
      entry.ringMat.color.setHex(Math.floor(t * 6) % 2 === 0 ? 0xff1744 : 0x2979ff);
    }

    entry.beacon.position.y = entry.baseY + 0.45 + Math.sin(t * 3.2) * 0.1;
    entry.beacon.rotation.y = t * 2.2;

    if (entry.kind === 'fire') {
      for (const p of entry.puffs) {
        if (p.kind === 'flame') {
          const flicker = 0.85 + 0.18 * Math.sin(t * p.speed + p.phase)
            + 0.08 * Math.sin(t * p.speed * 1.83 + p.phase * 2);
          p.mesh.scale.set(p.radius * 0.55 * flicker, p.height! * flicker, 1);
          p.mesh.position.set(
            p.origin!.x + Math.sin(t * 3.1 + p.phase) * 0.025,
            p.origin!.y + p.height! * flicker * 0.43,
            p.origin!.z,
          );
        } else if (p.kind === 'smoke') {
          const cycle = (t * p.speed + p.phase) % 1;
          p.mesh.position.set(
            Math.sin(cycle * 5 + p.phase * 6) * 0.15 + cycle * 0.25,
            p.radius + cycle * 1.15,
            Math.cos(cycle * 4 + p.phase * 6) * 0.15,
          );
          p.mesh.scale.setScalar(0.26 + cycle * 0.7);
          (p.mesh as THREE.Sprite).material.opacity = 0.5 * Math.sin(Math.PI * cycle);
        }
      }
    } else if (entry.kind === 'sewage_overflow') {
      for (const p of entry.puffs) {
        const cycle = (t * p.speed + p.phase) % 1;
        const angle = p.phase * Math.PI * 2;
        p.mesh.position.set(
          Math.cos(angle) * p.radius,
          0.08 + cycle * 0.65,
          Math.sin(angle) * p.radius,
        );
        p.mesh.scale.setScalar(1 - cycle * 0.5);
      }
    }
  }
}

function disposeGroup(group: THREE.Group): void {
  const mats = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      if (Array.isArray(obj.material)) obj.material.forEach(m => mats.add(m));
      else mats.add(obj.material);
    } else if (obj instanceof THREE.Sprite) {
      mats.add(obj.material);
    }
  });
  for (const m of mats) {
    if ('map' in m && m.map instanceof THREE.Texture && m.map !== sharedFlameTexture && m.map !== sharedSmokeTexture) {
      textures.add(m.map);
    }
    m.dispose();
  }
  for (const texture of textures) texture.dispose();
}
