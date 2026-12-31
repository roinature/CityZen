import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createGun, disposeGun, onGunModel } from '../world/explore/PlayerAppearance.js';
import type { GunShape } from '../world/explore/PlayerWallet.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const GAUGE_SIZE = 136;
const CENTER = GAUGE_SIZE / 2;

export const HEALTH_RING_R = 63;
export const OXYGEN_RING_R = 56.5;
export const ARMOR_RING_R = 50.5;

const THUMB_W = 160;
const THUMB_H = 112;

export interface ExploreWeaponDisplay {
  gun: GunShape | null;
  modelUrl?: string | null;
  label: string;
  icon: string;
  melee: boolean;
  mag: number;
  reserve: number;
  low: boolean;
  empty: boolean;
  reloading: boolean;
}

/** Computes the SVG stroke-dashoffset for a circular ring at a [0..1] fill fraction. */
export function ringDashOffset(fraction: number, radius: number): number {
  const clamped = Math.max(0, Math.min(1, fraction));
  const circumference = 2 * Math.PI * radius;
  return circumference * (1 - clamped);
}

/** Formats the tooltip summary for the unified explorer status gauge. */
export function formatStatusTitle(
  health: number,
  maxHealth: number,
  armorPct: number,
  oxygenPct: number,
  scuba: boolean,
  weapon: ExploreWeaponDisplay | null,
): string {
  const parts = [`Health ${health}/${maxHealth}`];
  if (armorPct > 0) parts.push(`Armor ${armorPct}%`);
  parts.push(`${scuba ? 'O₂ Tank' : 'Oxygen'} ${oxygenPct}%`);
  if (weapon) {
    if (!weapon.gun || weapon.melee) parts.push(weapon.label);
    else if (weapon.reloading) parts.push(`${weapon.label} (Reloading)`);
    else parts.push(`${weapon.label} (${weapon.mag} / ${weapon.reserve})`);
  }
  return parts.join(' · ');
}

interface CachedThumb {
  url: string;
  modelled: boolean;
}

const thumbnailCache = new Map<string, CachedThumb>();
const thumbKey = (shape: GunShape, modelUrl?: string | null): string => `${shape}|${modelUrl ?? ''}`;

/** Measures a gun's bounding box in its own local coordinate frame. */
function gunBox(gun: THREE.Object3D): THREE.Box3 {
  gun.updateWorldMatrix(true, true);
  const toGun = gun.matrixWorld.clone().invert();
  const box = new THREE.Box3();
  const m = new THREE.Matrix4();
  gun.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    node.geometry.computeBoundingBox();
    if (!node.geometry.boundingBox) return;
    box.union(node.geometry.boundingBox.clone().applyMatrix4(m.multiplyMatrices(toGun, node.matrixWorld)));
  });
  return box;
}

/**
 * Renders a crisp side-3/4 transparent PNG snapshot of the 3D weapon model using
 * Three.js, then immediately releases the offscreen renderer and WebGL context.
 * Returns null if WebGL is unavailable (e.g. headless test environments).
 */
function renderGunThumbnail(shape: GunShape, modelUrl?: string | null): CachedThumb | null {
  const cacheKey = thumbKey(shape, modelUrl);
  const cached = thumbnailCache.get(cacheKey);
  if (cached?.modelled) return cached;

  let renderer: THREE.WebGLRenderer | undefined;
  let pmrem: THREE.PMREMGenerator | undefined;
  let envRT: THREE.WebGLRenderTarget | undefined;
  let gun: THREE.Group | undefined;

  try {
    const canvas = document.createElement('canvas');
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'low-power',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(THUMB_W, THUMB_H, false);
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.25;

    const scene = new THREE.Scene();
    pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    envRT = pmrem.fromScene(roomEnv, 0.04);
    roomEnv.dispose();
    scene.environment = envRT.texture;

    const hemi = new THREE.HemisphereLight(0xf6f9ff, 0x2a3340, 1.15);
    scene.add(hemi);
    const key = new THREE.DirectionalLight(0xfff6ea, 1.8);
    key.position.set(1.6, 2.2, 2.8);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x8ec5ff, 0.85);
    rim.position.set(-2.0, 0.8, -1.8);
    scene.add(rim);

    gun = createGun(shape, modelUrl);
    const modelled = Boolean(gun.userData.model);
    const holder = new THREE.Group();
    holder.add(gun);

    const rawBox = gunBox(gun);
    const rawSize = rawBox.getSize(new THREE.Vector3());
    const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z, 0.001);
    const scale = 1.0 / maxDim;
    gun.scale.setScalar(scale);
    gun.updateMatrix();
    const scaledBox = gunBox(gun).applyMatrix4(gun.matrix);
    gun.position.sub(scaledBox.getCenter(new THREE.Vector3()));

    // Slight 3/4 tilt so barrel, slide/receiver, and grip read with clear 3D depth.
    holder.rotation.y = -0.22;
    holder.rotation.x = 0.08;
    holder.rotation.z = shape === 'bat' ? 0.36 : 0.12;
    scene.add(holder);

    // Fit orthographic camera tightly around the rotated 3D bounds.
    holder.updateWorldMatrix(true, true);
    const framed = new THREE.Box3().setFromObject(holder);
    const fSize = framed.getSize(new THREE.Vector3());
    const fCenter = framed.getCenter(new THREE.Vector3());
    const aspect = THUMB_W / THUMB_H;
    const pad = 1.18;
    const halfH = Math.max((fSize.y * pad) / 2, ((fSize.x * pad) / 2) / aspect, 0.05);
    const halfW = halfH * aspect;

    const camera = new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, 0.05, 10);
    camera.position.set(fCenter.x, fCenter.y, fCenter.z + 3);
    camera.lookAt(fCenter);

    renderer.render(scene, camera);
    const url = canvas.toDataURL('image/png');
    const entry: CachedThumb = { url, modelled };
    thumbnailCache.set(cacheKey, entry);
    return entry;
  } catch {
    return cached ?? null;
  } finally {
    if (gun) disposeGun(gun);
    envRT?.dispose();
    pmrem?.dispose();
    renderer?.dispose();
  }
}

function makeCircle(radius: number, className: string): SVGCircleElement {
  const c = document.createElementNS(SVG_NS, 'circle');
  c.setAttribute('cx', String(CENTER));
  c.setAttribute('cy', String(CENTER));
  c.setAttribute('r', String(radius));
  c.setAttribute('class', className);
  const circ = 2 * Math.PI * radius;
  c.style.strokeDasharray = `${circ.toFixed(2)}`;
  c.style.strokeDashoffset = '0';
  return c;
}

const FIST_SVG = `
<svg viewBox="0 0 36 36" width="32" height="32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M11 16V12.5a2 2 0 0 1 4 0V15" />
  <path d="M15 15V11a2 2 0 0 1 4 0v4" />
  <path d="M19 15v-3.5a2 2 0 0 1 4 0V16" />
  <path d="M23 16v-2a2 2 0 0 1 4 0v5.5c0 4.8-3.4 8.5-8.5 8.5h-2c-4.4 0-7.5-3.1-7.5-7.5v-3a2 2 0 0 1 3.6-1.2" />
  <path d="M11 17.5h4.5a2 2 0 0 1 0 4H12" />
</svg>`;

/**
 * Unified circular Explore HUD gauge:
 * - Outer ring: Health (life)
 * - Inner ring (1px gap): Oxygen (breath / O₂ tank)
 * - Third inner ring (1px gap, shown when equipped): Ballistic armor
 * - Center: 3D model of the equipped weapon (or fist icon when unarmed)
 * - Top of center (above weapon): Bullet count (`mag / reserve`)
 */
export class ExploreStatusGauge {
  readonly element: HTMLDivElement;

  private healthArc: SVGCircleElement;
  private armorArc: SVGCircleElement;
  private oxygenArc: SVGCircleElement;

  private ammoEl: HTMLDivElement;
  private ammoMagEl: HTMLSpanElement;
  private ammoReserveEl: HTMLSpanElement;

  private weaponImg: HTMLImageElement;
  private weaponFallback: HTMLSpanElement;
  private weaponLabelEl: HTMLSpanElement;

  private healthVal = 100;
  private maxHealthVal = 100;
  private armorPct = 0;
  private oxygenPct = 100;
  private scubaActive = false;
  private weaponState: ExploreWeaponDisplay | null = null;
  private weaponKey = '';
  private healthKey = '';
  private armorKey = '';
  private oxygenKey = '';
  private unsubscribeGunModel: () => void;

  constructor() {
    this.element = document.createElement('div');
    this.element.className = 'explore-status-gauge';
    this.element.setAttribute('role', 'region');
    this.element.setAttribute('aria-label', 'Explorer vitals and weapon');
    this.element.hidden = true;

    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${GAUGE_SIZE} ${GAUGE_SIZE}`);
    svg.setAttribute('class', 'explore-status-svg');
    svg.setAttribute('aria-hidden', 'true');

    const healthTrack = makeCircle(HEALTH_RING_R, 'esg-track esg-health-track');
    this.healthArc = makeCircle(HEALTH_RING_R, 'esg-arc esg-health-arc');

    const oxygenTrack = makeCircle(OXYGEN_RING_R, 'esg-track esg-oxygen-track');
    this.oxygenArc = makeCircle(OXYGEN_RING_R, 'esg-arc esg-oxygen-arc');

    const armorTrack = makeCircle(ARMOR_RING_R, 'esg-track esg-armor-track');
    this.armorArc = makeCircle(ARMOR_RING_R, 'esg-arc esg-armor-arc');
    this.armorArc.style.strokeDashoffset = `${ringDashOffset(0, ARMOR_RING_R).toFixed(2)}`;

    svg.append(healthTrack, this.healthArc, oxygenTrack, this.oxygenArc, armorTrack, this.armorArc);

    const center = document.createElement('div');
    center.className = 'explore-status-center';

    this.ammoEl = document.createElement('div');
    this.ammoEl.className = 'explore-status-ammo';
    this.ammoEl.hidden = true;
    this.ammoMagEl = document.createElement('span');
    this.ammoMagEl.className = 'explore-status-ammo-mag';
    this.ammoReserveEl = document.createElement('span');
    this.ammoReserveEl.className = 'explore-status-ammo-reserve';
    this.ammoEl.append(this.ammoMagEl, this.ammoReserveEl);

    const weaponBox = document.createElement('div');
    weaponBox.className = 'explore-status-weapon';
    this.weaponImg = document.createElement('img');
    this.weaponImg.className = 'explore-status-weapon-img';
    this.weaponImg.alt = '';
    this.weaponImg.hidden = true;
    this.weaponFallback = document.createElement('span');
    this.weaponFallback.className = 'explore-status-weapon-fallback';
    this.weaponFallback.innerHTML = FIST_SVG;
    weaponBox.append(this.weaponImg, this.weaponFallback);

    this.weaponLabelEl = document.createElement('span');
    this.weaponLabelEl.className = 'explore-status-label';
    this.weaponLabelEl.textContent = 'Fists';

    center.append(this.ammoEl, weaponBox, this.weaponLabelEl);
    this.element.append(svg, center);

    // When a GLB gun model finishes loading asynchronously, upgrade the cached thumbnail.
    this.unsubscribeGunModel = onGunModel((gun) => {
      const shape = gun.userData.shape as GunShape | undefined;
      if (!shape) return;
      const customUrl = (gun.userData.customModelUrl as string | undefined) ?? null;
      thumbnailCache.delete(thumbKey(shape, customUrl));
      if (this.weaponState?.gun === shape && (this.weaponState.modelUrl ?? null) === customUrl) {
        this.applyWeaponVisual(shape, this.weaponState.icon, customUrl);
      }
    });
  }

  setVisible(visible: boolean): void {
    this.element.hidden = !visible;
  }

  setHealth(health: number, maxHealth: number): void {
    const rounded = Math.max(0, Math.round(health));
    const low = rounded <= 30;
    const key = `${rounded}/${maxHealth}:${low ? 1 : 0}`;
    if (key === this.healthKey) return;
    this.healthKey = key;
    this.healthVal = rounded;
    this.maxHealthVal = maxHealth;
    const frac = maxHealth > 0 ? rounded / maxHealth : 0;
    this.healthArc.style.strokeDashoffset = `${ringDashOffset(frac, HEALTH_RING_R).toFixed(2)}`;
    this.element.classList.toggle('esg-health-low', low);
    this.syncTitle();
  }

  setArmor(armor: number, maxArmor: number): void {
    const frac = maxArmor > 0 ? Math.max(0, Math.min(1, armor / maxArmor)) : 0;
    const pct = Math.round(frac * 100);
    const key = String(pct);
    if (key === this.armorKey) return;
    this.armorKey = key;
    this.armorPct = pct;
    this.armorArc.style.strokeDashoffset = `${ringDashOffset(frac, ARMOR_RING_R).toFixed(2)}`;
    this.element.classList.toggle('esg-has-armor', pct > 0);
    this.syncTitle();
  }

  setOxygen(oxygen: number, low: boolean, scuba: boolean): void {
    const frac = Math.max(0, Math.min(1, oxygen));
    const pct = Math.round(frac * 100);
    const key = `${pct}:${low ? 1 : 0}:${scuba ? 1 : 0}`;
    if (key === this.oxygenKey) return;
    this.oxygenKey = key;
    this.oxygenPct = pct;
    this.scubaActive = scuba;
    this.oxygenArc.style.strokeDashoffset = `${ringDashOffset(frac, OXYGEN_RING_R).toFixed(2)}`;
    this.element.classList.toggle('esg-oxygen-low', low);
    this.element.classList.toggle('esg-oxygen-scuba', scuba);
    this.syncTitle();
  }

  setWeapon(state: ExploreWeaponDisplay): void {
    const key = `${state.gun ?? 'unarmed'}:${state.modelUrl ?? ''}:${state.label}:${state.melee ? 1 : 0}:${state.mag}/${state.reserve}:${state.low ? 1 : 0}:${state.empty ? 1 : 0}:${state.reloading ? 1 : 0}`;
    if (key === this.weaponKey) return;
    const prevVisualKey = this.weaponState ? `${this.weaponState.gun ?? ''}|${this.weaponState.modelUrl ?? ''}` : undefined;
    const nextVisualKey = `${state.gun ?? ''}|${state.modelUrl ?? ''}`;
    this.weaponKey = key;
    this.weaponState = state;

    this.weaponLabelEl.textContent = state.label;

    if (!state.gun || state.melee) {
      this.ammoEl.hidden = true;
      this.ammoEl.classList.remove('low', 'empty', 'reloading');
    } else {
      this.ammoEl.hidden = false;
      if (state.reloading) {
        this.ammoMagEl.textContent = 'REL';
        this.ammoReserveEl.textContent = '';
      } else {
        this.ammoMagEl.textContent = String(state.mag);
        this.ammoReserveEl.textContent = `/ ${state.reserve}`;
      }
      this.ammoEl.classList.toggle('low', !state.reloading && state.low);
      this.ammoEl.classList.toggle('empty', !state.reloading && state.empty);
      this.ammoEl.classList.toggle('reloading', state.reloading);
    }

    if (prevVisualKey !== nextVisualKey) {
      this.applyWeaponVisual(state.gun, state.icon, state.modelUrl);
    }

    this.syncTitle();
  }

  private applyWeaponVisual(gun: GunShape | null, fallbackIcon: string, modelUrl?: string | null): void {
    if (!gun) {
      this.weaponImg.hidden = true;
      this.weaponImg.removeAttribute('src');
      this.weaponFallback.innerHTML = FIST_SVG;
      this.weaponFallback.hidden = false;
      this.weaponFallback.classList.remove('is-emoji');
      return;
    }

    const thumb = renderGunThumbnail(gun, modelUrl);
    if (thumb) {
      this.weaponImg.src = thumb.url;
      this.weaponImg.hidden = false;
      this.weaponFallback.hidden = true;
    } else {
      this.weaponImg.hidden = true;
      this.weaponFallback.textContent = fallbackIcon;
      this.weaponFallback.classList.add('is-emoji');
      this.weaponFallback.hidden = false;
    }
  }

  private syncTitle(): void {
    this.element.title = formatStatusTitle(
      this.healthVal,
      this.maxHealthVal,
      this.armorPct,
      this.oxygenPct,
      this.scubaActive,
      this.weaponState,
    );
  }

  dispose(): void {
    this.unsubscribeGunModel();
  }
}
