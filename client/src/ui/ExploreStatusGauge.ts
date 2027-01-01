import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createGun, disposeGun, onGunModel } from '../world/explore/PlayerAppearance.js';
import type { GunShape } from '../world/explore/PlayerWallet.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const GAUGE_VIEWBOX = 200;
const CENTER = GAUGE_VIEWBOX / 2;

export const HEALTH_RING_R = 88;
export const OXYGEN_RING_R = 74.5;
export const ARMOR_RING_R = 61;

/** Horizontal half-gap (in viewBox units) from 12 o'clock to each ring's stroke endpoint so all three caps align around the top icons. */
const TOP_ICON_HALF_GAP = 15.75;

const THUMB_W = 160;
const THUMB_H = 112;

let nextSvgId = 1;

interface RingGeometry {
  radius: number;
  startDeg: number;
  sweepDeg: number;
  arcLength: number;
  circumference: number;
}

function ringGeometry(radius: number): RingGeometry {
  const circumference = 2 * Math.PI * radius;
  const startDeg = (TOP_ICON_HALF_GAP / radius) * (180 / Math.PI);
  const sweepDeg = 360 - 2 * startDeg;
  const arcLength = circumference * (sweepDeg / 360);
  return { radius, startDeg, sweepDeg, arcLength, circumference };
}

const HEALTH_GEO = ringGeometry(HEALTH_RING_R);
const OXYGEN_GEO = ringGeometry(OXYGEN_RING_R);
const ARMOR_GEO = ringGeometry(ARMOR_RING_R);

export interface ExploreWeaponDisplay {
  vehicle?: boolean;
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

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function makeArcCircle(geo: RingGeometry, className: string): SVGCircleElement {
  const c = svgEl('circle', {
    cx: CENTER,
    cy: CENTER,
    r: geo.radius,
    class: className,
    transform: `rotate(${(geo.startDeg - 90).toFixed(2)} ${CENTER} ${CENTER})`,
  });
  c.style.strokeDasharray = `${geo.arcLength.toFixed(2)} ${geo.circumference.toFixed(2)}`;
  c.style.strokeDashoffset = '0';
  return c;
}

function updateArc(
  arc: SVGCircleElement,
  tip: SVGCircleElement,
  geo: RingGeometry,
  fraction: number,
): void {
  const f = Math.max(0, Math.min(1, fraction));
  if (f <= 0.001) {
    arc.style.strokeDashoffset = geo.arcLength.toFixed(2);
    arc.style.visibility = 'hidden';
    tip.style.visibility = 'hidden';
    return;
  }
  arc.style.visibility = '';
  arc.style.strokeDashoffset = (geo.arcLength * (1 - f)).toFixed(2);
  const angleRad = ((geo.startDeg + f * geo.sweepDeg - 90) * Math.PI) / 180;
  tip.setAttribute('cx', (CENTER + geo.radius * Math.cos(angleRad)).toFixed(2));
  tip.setAttribute('cy', (CENTER + geo.radius * Math.sin(angleRad)).toFixed(2));
  tip.style.visibility = f > 0.02 ? '' : 'hidden';
}

function buildDialTicks(): SVGGElement {
  const group = svgEl('g', { class: 'esg-dial-ticks' });
  const outerR = 45.6;
  for (let i = 1; i < 60; i++) {
    const deg = i * 6;
    // Leave clear space right around the 12 o'clock bezel notch.
    if (deg < 10 || deg > 350) continue;
    const major = i % 5 === 0;
    const innerR = major ? 40.2 : 43.2;
    const rad = ((deg - 90) * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    group.appendChild(
      svgEl('line', {
        x1: (CENTER + innerR * cos).toFixed(2),
        y1: (CENTER + innerR * sin).toFixed(2),
        x2: (CENTER + outerR * cos).toFixed(2),
        y2: (CENTER + outerR * sin).toFixed(2),
        class: major ? 'esg-dial-tick-major' : 'esg-dial-tick-minor',
      }),
    );
  }
  return group;
}

const FIST_SVG = `
<svg viewBox="0 0 36 36" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M11 16V12.5a2 2 0 0 1 4 0V15" />
  <path d="M15 15V11a2 2 0 0 1 4 0v4" />
  <path d="M19 15v-3.5a2 2 0 0 1 4 0V16" />
  <path d="M23 16v-2a2 2 0 0 1 4 0v5.5c0 4.8-3.4 8.5-8.5 8.5h-2c-4.4 0-7.5-3.1-7.5-7.5v-3a2 2 0 0 1 3.6-1.2" />
  <path d="M11 17.5h4.5a2 2 0 0 1 0 4H12" />
</svg>`;

/**
 * Unified circular Explore HUD gauge:
 * - Outer ring: Health (life) with 12 o'clock heart icon
 * - Middle ring: Oxygen (breath / O₂ tank) with 12 o'clock O₂ mark
 * - Inner ring: Ballistic armor with 12 o'clock shield icon
 * - Center notched watch dial: Ammo readout, 3D weapon render (or fist), and weapon label
 */
export class ExploreStatusGauge {
  readonly element: HTMLDivElement;

  private healthArc: SVGCircleElement;
  private healthTip: SVGCircleElement;
  private oxygenArc: SVGCircleElement;
  private oxygenTip: SVGCircleElement;
  private armorArc: SVGCircleElement;
  private armorTip: SVGCircleElement;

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

    const uid = `esg-${nextSvgId++}`;
    const svg = svgEl('svg', {
      viewBox: `0 0 ${GAUGE_VIEWBOX} ${GAUGE_VIEWBOX}`,
      class: 'explore-status-svg',
      'aria-hidden': 'true',
    });

    const defs = svgEl('defs');

    const dialGrad = svgEl('radialGradient', { id: `${uid}-dial`, cx: '45%', cy: '35%', r: '65%' });
    dialGrad.append(
      svgEl('stop', { offset: '0%', 'stop-color': '#23362b' }),
      svgEl('stop', { offset: '62%', 'stop-color': '#14221a' }),
      svgEl('stop', { offset: '100%', 'stop-color': '#0c1510' }),
    );

    const bezelGrad = svgEl('linearGradient', { id: `${uid}-bezel`, x1: '15%', y1: '5%', x2: '85%', y2: '95%' });
    bezelGrad.append(
      svgEl('stop', { offset: '0%', 'stop-color': '#8aa08e' }),
      svgEl('stop', { offset: '38%', 'stop-color': '#4c5f51' }),
      svgEl('stop', { offset: '72%', 'stop-color': '#27352d' }),
      svgEl('stop', { offset: '100%', 'stop-color': '#657a6b' }),
    );

    const sheenGrad = svgEl('linearGradient', { id: `${uid}-sheen`, x1: '20%', y1: '0%', x2: '75%', y2: '85%' });
    sheenGrad.append(
      svgEl('stop', { offset: '0%', 'stop-color': '#ffffff', 'stop-opacity': '0.09' }),
      svgEl('stop', { offset: '52%', 'stop-color': '#ffffff', 'stop-opacity': '0.02' }),
      svgEl('stop', { offset: '100%', 'stop-color': '#ffffff', 'stop-opacity': '0' }),
    );

    const dialClip = svgEl('clipPath', { id: `${uid}-dial-clip` });
    dialClip.appendChild(svgEl('circle', { cx: CENTER, cy: CENTER, r: 47.6 }));

    defs.append(dialGrad, bezelGrad, sheenGrad, dialClip);
    svg.appendChild(defs);

    // Recessed dark tracks + subtle bevels for all three rings
    const healthBevel = makeArcCircle(HEALTH_GEO, 'esg-track-bevel esg-health-bevel');
    const healthTrack = makeArcCircle(HEALTH_GEO, 'esg-track esg-health-track');
    this.healthArc = makeArcCircle(HEALTH_GEO, 'esg-arc esg-health-arc');
    this.healthTip = svgEl('circle', { r: 2.3, class: 'esg-tip esg-health-tip' });

    const oxygenBevel = makeArcCircle(OXYGEN_GEO, 'esg-track-bevel esg-oxygen-bevel');
    const oxygenTrack = makeArcCircle(OXYGEN_GEO, 'esg-track esg-oxygen-track');
    this.oxygenArc = makeArcCircle(OXYGEN_GEO, 'esg-arc esg-oxygen-arc');
    this.oxygenTip = svgEl('circle', { r: 2.2, class: 'esg-tip esg-oxygen-tip' });

    const armorBevel = makeArcCircle(ARMOR_GEO, 'esg-track-bevel esg-armor-bevel');
    const armorTrack = makeArcCircle(ARMOR_GEO, 'esg-track esg-armor-track');
    this.armorArc = makeArcCircle(ARMOR_GEO, 'esg-arc esg-armor-arc');
    this.armorTip = svgEl('circle', { r: 2.1, class: 'esg-tip esg-armor-tip' });

    updateArc(this.healthArc, this.healthTip, HEALTH_GEO, 1);
    updateArc(this.oxygenArc, this.oxygenTip, OXYGEN_GEO, 1);
    updateArc(this.armorArc, this.armorTip, ARMOR_GEO, 0);

    // 12 o'clock micro-icons aligned with each ring
    const heartIcon = svgEl('path', {
      class: 'esg-icon-health',
      d: 'M100 16.4l-0.6-0.55C96.9 13.65 95.3 12.2 95.3 10.45 95.3 9.05 96.4 8 97.8 8c0.8 0 1.6 0.38 2.2 1.02 0.6-0.64 1.4-1.02 2.2-1.02 1.4 0 2.5 1.05 2.5 2.45 0 1.75-1.6 3.2-4.1 5.4L100 16.4z',
    });

    const oxygenIcon = svgEl('text', {
      x: CENTER,
      y: 28.4,
      class: 'esg-icon-oxygen',
    });
    oxygenIcon.textContent = 'O';
    const o2Sub = svgEl('tspan', { dy: 2.1, 'font-size': 6.4 });
    o2Sub.textContent = '2';
    oxygenIcon.appendChild(o2Sub);

    const shieldIcon = svgEl('path', {
      class: 'esg-icon-armor',
      d: 'M100 34.4l4.1 1.6v3.1c0 2.55-1.72 4.72-4.1 5.5-2.38-0.78-4.1-2.95-4.1-5.5V36l4.1-1.6z',
    });

    // Center recessed dial face, glass sheen, watch ticks, and notched metallic bezel
    const dialBg = svgEl('circle', {
      cx: CENTER,
      cy: CENTER,
      r: 48.2,
      fill: `url(#${uid}-dial)`,
    });
    const dialSheen = svgEl('ellipse', {
      cx: 112,
      cy: 76,
      rx: 38,
      ry: 24,
      transform: 'rotate(-24 112 76)',
      fill: `url(#${uid}-sheen)`,
      'clip-path': `url(#${uid}-dial-clip)`,
    });
    const dialTicks = buildDialTicks();
    const dialBezel = svgEl('path', {
      class: 'esg-dial-bezel',
      stroke: `url(#${uid}-bezel)`,
      d: 'M 102.5 50.56 A 49.5 49.5 0 1 1 97.5 50.56 L 97.5 54.6 A 2.5 2.5 0 0 0 102.5 54.6 Z',
    });

    svg.append(
      healthBevel,
      healthTrack,
      this.healthArc,
      this.healthTip,
      oxygenBevel,
      oxygenTrack,
      this.oxygenArc,
      this.oxygenTip,
      armorBevel,
      armorTrack,
      this.armorArc,
      this.armorTip,
      heartIcon,
      oxygenIcon,
      shieldIcon,
      dialBg,
      dialSheen,
      dialTicks,
      dialBezel,
    );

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
    updateArc(this.healthArc, this.healthTip, HEALTH_GEO, frac);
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
    updateArc(this.armorArc, this.armorTip, ARMOR_GEO, frac);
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
    updateArc(this.oxygenArc, this.oxygenTip, OXYGEN_GEO, frac);
    this.element.classList.toggle('esg-oxygen-low', low);
    this.element.classList.toggle('esg-oxygen-scuba', scuba);
    this.syncTitle();
  }

  setWeapon(state: ExploreWeaponDisplay): void {
    const key = `${state.vehicle ? 'vehicle' : 'handheld'}:${state.gun ?? 'unarmed'}:${state.modelUrl ?? ''}:${state.label}:${state.melee ? 1 : 0}:${state.mag}/${state.reserve}:${state.low ? 1 : 0}:${state.empty ? 1 : 0}:${state.reloading ? 1 : 0}`;
    if (key === this.weaponKey) return;
    const prevVisualKey = this.weaponState ? `${this.weaponState.gun ?? ''}|${this.weaponState.modelUrl ?? ''}|${this.weaponState.vehicle ?? false}|${this.weaponState.icon}` : undefined;
    const nextVisualKey = `${state.gun ?? ''}|${state.modelUrl ?? ''}|${state.vehicle ?? false}|${state.icon}`;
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
      this.applyWeaponVisual(state.gun, state.icon, state.modelUrl, state.vehicle);
    }

    this.syncTitle();
  }

  private applyWeaponVisual(gun: GunShape | null, fallbackIcon: string, modelUrl?: string | null, vehicle = false): void {
    if (!gun) {
      this.weaponImg.hidden = true;
      this.weaponImg.removeAttribute('src');
      if (vehicle) this.weaponFallback.textContent = fallbackIcon;
      else this.weaponFallback.innerHTML = FIST_SVG;
      this.weaponFallback.hidden = false;
      this.weaponFallback.classList.toggle('is-emoji', vehicle);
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
