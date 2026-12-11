import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export type ProceduralModelOptions = {
  wireframe?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
  textureSize?: number;
  textureAnisotropy?: number;
  qualityPriority?: 'reference-fidelity' | 'balanced';
};

export type ProceduralModelRuntime = {
  nodes: Record<string, THREE.Object3D>;
  meshes: Record<string, THREE.Mesh>;
  sockets: Record<string, THREE.Object3D>;
  colliders: Record<string, unknown>;
  destructionGroups: Record<string, THREE.Object3D[]>;
};

type SculptMaterialSpec = Record<string, any>;

function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function readLayerNumber(value: unknown, keys: string[], fallback: number): number {
  if (typeof value === 'number') return value;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of keys) {
      if (typeof record[key] === 'number') return record[key] as number;
    }
  }
  return fallback;
}

function hexToRgb(hex: string): [number, number, number] {
  const normalized = /^#[0-9a-f]{3}$/i.test(hex)
    ? '#' + hex.slice(1).split('').map((part) => part + part).join('')
    : hex;
  const value = /^#[0-9a-f]{6}$/i.test(normalized) ? Number.parseInt(normalized.slice(1), 16) : 0x8a7a5f;
  return [clampAlbedoChannel((value >> 16) & 255), clampAlbedoChannel((value >> 8) & 255), clampAlbedoChannel(value & 255)];
}

function materialPalette(spec: SculptMaterialSpec): string[] {
  const palette = spec.colorVariation?.palette;
  if (Array.isArray(palette) && palette.length > 0) return palette.filter((value) => typeof value === 'string');
  const secondary = spec.albedo?.secondary;
  const colors = [spec.baseColor ?? spec.color ?? spec.albedo?.dominant, ...(Array.isArray(secondary) ? secondary : [])];
  return colors.filter((value): value is string => typeof value === 'string' && value.startsWith('#'));
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function clampAlbedoChannel(value: number): number {
  return Math.max(30, Math.min(240, Math.round(value)));
}

function clampPbrF0(value: number): number {
  return Math.max(0.02, Math.min(1, value));
}

function clampPbrIor(value: number): number {
  return Math.max(1, Math.min(2.5, value));
}

function clampPbrMetalness(value: number): number {
  return value >= 0.5 ? 1 : 0;
}

function clampedAlbedoColor(spec: SculptMaterialSpec): THREE.Color {
  const source = typeof spec.baseColor === 'string' ? spec.baseColor : '#8A7A5F';
  // setStyle with an explicit SRGBColorSpace, NOT the numeric constructor.
  //
  // `new THREE.Color(r, g, b)` treats its arguments as LINEAR working-space components,
  // while an authored `baseColor` hex is sRGB. Feeding one to the other skipped the
  // transfer function and lifted every dark albedo: #2e2a28, authored as a near-black
  // vinyl, rendered at roughly sRGB 0.46 — a mid grey. The error is largest exactly where
  // it matters most, because the transfer curve is steepest near black.
  return new THREE.Color().setStyle(source, THREE.SRGBColorSpace);
}

function smoothCurve(value: number): number {
  return value * value * (3 - 2 * value);
}

function periodicHash(x: number, y: number, seed: number, periodX: number, periodY: number): number {
  const wrappedX = ((x % periodX) + periodX) % periodX;
  const wrappedY = ((y % periodY) + periodY) % periodY;
  let value = Math.imul(wrappedX + seed * 17, 374761393) ^ Math.imul(wrappedY + seed * 31, 668265263);
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967295;
}

function periodicValueNoise(u: number, v: number, seed: number, periodX: number, periodY: number): number {
  const x = u * periodX;
  const y = v * periodY;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = smoothCurve(x - x0);
  const ty = smoothCurve(y - y0);
  const a = periodicHash(x0, y0, seed, periodX, periodY);
  const b = periodicHash(x0 + 1, y0, seed, periodX, periodY);
  const c = periodicHash(x0, y0 + 1, seed, periodX, periodY);
  const d = periodicHash(x0 + 1, y0 + 1, seed, periodX, periodY);
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(a, b, tx), THREE.MathUtils.lerp(c, d, tx), ty);
}

type SurfaceBand = {
  frequency: number;
  amplitude: number;
  stretchX: number;
  stretchY: number;
  ridge: boolean;
};

function surfaceBands(spec: SculptMaterialSpec): SurfaceBand[] {
  const source = Array.isArray(spec.surfaceFrequencyBands) ? spec.surfaceFrequencyBands : [];
  const parsed = source.flatMap((item: unknown) => {
    if (!item || typeof item !== 'object') return [];
    const band = item as Record<string, unknown>;
    const frequency = typeof band.frequency === 'number' ? band.frequency : 0;
    const amplitude = typeof band.amplitude === 'number' ? band.amplitude : 0;
    if (frequency <= 0 || amplitude <= 0) return [];
    const stretch = Array.isArray(band.stretch) ? band.stretch : [1, 1];
    const description = `${String(band.pattern ?? '')} ${String(band.role ?? '')}`.toLowerCase();
    return [{
      frequency,
      amplitude,
      stretchX: typeof stretch[0] === 'number' ? Math.max(0.1, stretch[0]) : 1,
      stretchY: typeof stretch[1] === 'number' ? Math.max(0.1, stretch[1]) : 1,
      ridge: /(ridge|groove|grain|fiber|striated|crack)/.test(description),
    }];
  });
  return parsed.length > 0 ? parsed : [
    { frequency: 2, amplitude: 0.42, stretchX: 1, stretchY: 1, ridge: false },
    { frequency: 12, amplitude: 0.22, stretchX: 1, stretchY: 1, ridge: false },
    { frequency: 56, amplitude: 0.08, stretchX: 1, stretchY: 1, ridge: false },
  ];
}

function sampleSurface(u: number, v: number, bands: SurfaceBand[], seed: number): number {
  let value = 0;
  let weight = 0;
  for (let index = 0; index < bands.length; index += 1) {
    const band = bands[index];
    const periodX = Math.max(1, Math.round(band.frequency * band.stretchX));
    const periodY = Math.max(1, Math.round(band.frequency * band.stretchY));
    let sample = periodicValueNoise(u, v, seed + index * 1013, periodX, periodY);
    if (band.ridge) sample = 1 - Math.abs(sample * 2 - 1);
    value += sample * band.amplitude;
    weight += band.amplitude;
  }
  return weight > 0 ? clamp01(value / weight) : 0.5;
}

function mixPalette(colors: [number, number, number][], value: number): [number, number, number] {
  if (colors.length === 1) return colors[0];
  const scaled = clamp01(value) * (colors.length - 1);
  const index = Math.min(colors.length - 2, Math.floor(scaled));
  const mix = scaled - index;
  const a = colors[index];
  const b = colors[index + 1];
  return [
    Math.round(THREE.MathUtils.lerp(a[0], b[0], mix)),
    Math.round(THREE.MathUtils.lerp(a[1], b[1], mix)),
    Math.round(THREE.MathUtils.lerp(a[2], b[2], mix)),
  ];
}

type ColorGradientStop = { offset: number; color: string };
type ColorGradientSpec = {
  type: 'linear' | 'radial';
  axis: [number, number];
  stops: ColorGradientStop[];
};

function parseRgba(value: string): [number, number, number] {
  const match = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(value);
  if (!match) return [138, 122, 95];
  return [clampAlbedoChannel(Number(match[1])), clampAlbedoChannel(Number(match[2])), clampAlbedoChannel(Number(match[3]))];
}

// Analytical per-pixel gradient sample. The extraction schema's colorGradient carries
// exact rgba(...) stop colors (see extract_part_color_recipe.py), so this samples the
// same trend directly in JS math rather than round-tripping through a Canvas 2D
// createLinearGradient/createRadialGradient object — same visual result, and it composes
// directly with the existing noise/height-correlated colorVariation blend below.
function sampleColorGradient(gradient: ColorGradientSpec, u: number, v: number): [number, number, number] {
  const stops = gradient.stops.length >= 2 ? gradient.stops : [{ offset: 0, color: 'rgba(138,122,95,1)' }, { offset: 1, color: 'rgba(138,122,95,1)' }];
  let t: number;
  if (gradient.type === 'radial') {
    const [cx, cy] = gradient.axis;
    const dx = u - cx;
    const dy = v - cy;
    const maxRadius = Math.max(0.001, Math.hypot(Math.max(cx, 1 - cx), Math.max(cy, 1 - cy)));
    t = clamp01(Math.hypot(dx, dy) / maxRadius);
  } else {
    const [ax, ay] = gradient.axis;
    const projection = (u - 0.5) * ax + (v - 0.5) * ay;
    const maxProjection = 0.5 * (Math.abs(ax) + Math.abs(ay)) || 0.5;
    t = clamp01(projection / maxProjection + 0.5);
  }
  const scaled = t * (stops.length - 1);
  const index = Math.min(stops.length - 2, Math.max(0, Math.floor(scaled)));
  const mix = scaled - index;
  const a = parseRgba(stops[index].color);
  const b = parseRgba(stops[index + 1].color);
  return [
    THREE.MathUtils.lerp(a[0], b[0], mix),
    THREE.MathUtils.lerp(a[1], b[1], mix),
    THREE.MathUtils.lerp(a[2], b[2], mix),
  ];
}

function writePixel(data: Uint8ClampedArray, offset: number, red: number, green: number, blue: number): void {
  data[offset] = Math.max(0, Math.min(255, Math.round(red)));
  data[offset + 1] = Math.max(0, Math.min(255, Math.round(green)));
  data[offset + 2] = Math.max(0, Math.min(255, Math.round(blue)));
  data[offset + 3] = 255;
}

function makeCanvas(size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  return canvas;
}

function createMapTexture(
  canvas: HTMLCanvasElement,
  colorSpace: THREE.ColorSpace,
  spec: SculptMaterialSpec,
  options: ProceduralModelOptions,
): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  const projection = spec.textureProjection && typeof spec.textureProjection === 'object' ? spec.textureProjection : {};
  const repeat = Array.isArray(projection.repeat) ? projection.repeat : [2, 2];
  texture.colorSpace = colorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(
    typeof repeat[0] === 'number' ? repeat[0] : 2,
    typeof repeat[1] === 'number' ? repeat[1] : 2,
  );
  texture.anisotropy = Math.max(1, Math.round(options.textureAnisotropy ?? projection.anisotropy ?? 8));
  texture.needsUpdate = true;
  return texture;
}

type ProceduralTextureSet = {
  albedo: THREE.Texture;
  roughness: THREE.Texture;
  height: THREE.Texture;
  normal: THREE.Texture;
  ao: THREE.Texture;
  source: 'reference-pixel-extraction' | 'procedural';
};

function referenceMapUrl(spec: SculptMaterialSpec, channel: string): string | null {
  const reference = spec.referencePbr;
  if (!reference || typeof reference !== 'object') return null;
  if (reference.usable === false) return null;
  const confidence = typeof reference.confidence === 'number'
    ? reference.confidence
    : (typeof reference.estimatedFidelity === 'number' ? reference.estimatedFidelity : 0);
  const threshold = typeof reference.targetThreshold === 'number' ? reference.targetThreshold : 0.7;
  if (confidence < threshold) return null;
  const maps = reference.maps;
  if (!maps || typeof maps !== 'object') return null;
  const map = (maps as Record<string, unknown>)[channel];
  if (!map || typeof map !== 'object') return null;
  const record = map as Record<string, unknown>;
  const url = typeof record.url === 'string' && record.url.trim() ? record.url : record.path;
  return typeof url === 'string' && url.trim() ? url : null;
}

function createLoadedMapTexture(
  url: string,
  colorSpace: THREE.ColorSpace,
  spec: SculptMaterialSpec,
  options: ProceduralModelOptions,
): THREE.Texture {
  const texture = new THREE.TextureLoader().load(url);
  const projection = spec.textureProjection && typeof spec.textureProjection === 'object' ? spec.textureProjection : {};
  const repeat = Array.isArray(projection.repeat) ? projection.repeat : [1, 1];
  texture.colorSpace = colorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(
    typeof repeat[0] === 'number' ? repeat[0] : 1,
    typeof repeat[1] === 'number' ? repeat[1] : 1,
  );
  texture.anisotropy = Math.max(1, Math.round(options.textureAnisotropy ?? projection.anisotropy ?? 8));
  texture.needsUpdate = true;
  return texture;
}

function makeReferenceTextureSet(spec: SculptMaterialSpec, options: ProceduralModelOptions): ProceduralTextureSet | null {
  const albedo = referenceMapUrl(spec, 'albedo');
  const roughness = referenceMapUrl(spec, 'roughness');
  const height = referenceMapUrl(spec, 'height');
  const normal = referenceMapUrl(spec, 'normal');
  const ao = referenceMapUrl(spec, 'ao');
  if (!albedo || !roughness || !height || !normal || !ao) return null;
  return {
    albedo: createLoadedMapTexture(albedo, THREE.SRGBColorSpace, spec, options),
    roughness: createLoadedMapTexture(roughness, THREE.NoColorSpace, spec, options),
    height: createLoadedMapTexture(height, THREE.NoColorSpace, spec, options),
    normal: createLoadedMapTexture(normal, THREE.NoColorSpace, spec, options),
    ao: createLoadedMapTexture(ao, THREE.NoColorSpace, spec, options),
    source: 'reference-pixel-extraction',
  };
}

function makeProceduralTextureSet(
  id: string,
  spec: SculptMaterialSpec,
  options: ProceduralModelOptions,
): ProceduralTextureSet | null {
  if (typeof document === 'undefined') return null;
  const qualityFirst = (options.qualityPriority ?? 'reference-fidelity') === 'reference-fidelity';
  const requested = options.textureSize ?? spec.textureResolution;
  const requestedSize = typeof requested === 'number' && Number.isFinite(requested)
    ? requested
    : (qualityFirst ? 1024 : 512);
  const size = Math.max(256, Math.min(2048, 2 ** Math.round(Math.log2(requestedSize))));
  const canvases = {
    albedo: makeCanvas(size),
    roughness: makeCanvas(size),
    height: makeCanvas(size),
    normal: makeCanvas(size),
    ao: makeCanvas(size),
  };
  const contexts = {
    albedo: canvases.albedo.getContext('2d'),
    roughness: canvases.roughness.getContext('2d'),
    height: canvases.height.getContext('2d'),
    normal: canvases.normal.getContext('2d'),
    ao: canvases.ao.getContext('2d'),
  };
  if (!contexts.albedo || !contexts.roughness || !contexts.height || !contexts.normal || !contexts.ao) return null;
  const images = {
    albedo: contexts.albedo.createImageData(size, size),
    roughness: contexts.roughness.createImageData(size, size),
    height: contexts.height.createImageData(size, size),
    normal: contexts.normal.createImageData(size, size),
    ao: contexts.ao.createImageData(size, size),
  };
  const seed = hashString(id);
  const bands = surfaceBands(spec);
  const heightField = new Float32Array(size * size);
  const roughnessField = new Float32Array(size * size);
  const palette = materialPalette(spec);
  const fallback = typeof spec.baseColor === 'string' ? spec.baseColor : '#8A7A5F';
  const colors = (palette.length >= 2 ? palette : [fallback, '#6E614B', '#A08F70']).map(hexToRgb);
  const baseRoughness = clamp01(readLayerNumber(spec.roughness, ['base'], 0.76));
  const roughnessVariation = clamp01(readLayerNumber(spec.roughness, ['variation'], 0.18));
  const colorAmplitude = clamp01(readLayerNumber(spec.colorVariation, ['amplitude', 'variation'], 0.18));
  const heightCorrelation = clamp01(readLayerNumber(spec.colorVariation, ['heightCorrelation'], 0.3));
  const colorGradient: ColorGradientSpec | undefined = spec.colorGradient;
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const index = y * size + x;
      const height = sampleSurface(u, v, bands, seed + 101);
      const roughNoise = sampleSurface(u, v, bands, seed + 7001);
      const colorNoise = sampleSurface(u, v, bands, seed + 15013);
      heightField[index] = height;
      roughnessField[index] = clamp01(baseRoughness + (roughNoise - 0.5) * roughnessVariation * 2);
      let color: [number, number, number];
      if (colorGradient) {
        // Evidence-derived spatial gradient (Plan 1.3 Workstream C) takes priority
        // over the noise-based palette blend below — it is a measured trend, not a guess.
        color = sampleColorGradient(colorGradient, u, v);
      } else {
        const paletteValue = clamp01(
          0.5 + (colorNoise - 0.5) * colorAmplitude * 2 + (height - 0.5) * heightCorrelation
        );
        color = mixPalette(colors, paletteValue);
      }
      writePixel(images.albedo.data, index * 4, color[0], color[1], color[2]);
    }
  }
  const normalStrength = Math.max(0.05, readLayerNumber(spec.normal, ['strength', 'amplitude'], 0.35));
  const aoStrength = clamp01(readLayerNumber(spec.ambientOcclusion, ['cavityStrength', 'strength'], 0.35));
  for (let y = 0; y < size; y += 1) {
    const up = ((y - 1 + size) % size) * size;
    const down = ((y + 1) % size) * size;
    for (let x = 0; x < size; x += 1) {
      const left = (x - 1 + size) % size;
      const right = (x + 1) % size;
      const index = y * size + x;
      const center = heightField[index];
      const dx = (heightField[y * size + right] - heightField[y * size + left]) * normalStrength * 6;
      const dy = (heightField[down + x] - heightField[up + x]) * normalStrength * 6;
      const inverseLength = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const normalX = -dx * inverseLength;
      const normalY = -dy * inverseLength;
      const normalZ = inverseLength;
      const neighborAverage = (
        heightField[y * size + left] + heightField[y * size + right]
        + heightField[up + x] + heightField[down + x]
      ) * 0.25;
      const cavity = Math.max(0, neighborAverage - center);
      const ao = clamp01(1 - aoStrength * (cavity * 12 + (1 - center) * 0.16));
      const offset = index * 4;
      const heightByte = center * 255;
      const roughnessByte = roughnessField[index] * 255;
      writePixel(images.height.data, offset, heightByte, heightByte, heightByte);
      writePixel(images.roughness.data, offset, roughnessByte, roughnessByte, roughnessByte);
      writePixel(
        images.normal.data, offset,
        (normalX * 0.5 + 0.5) * 255,
        (normalY * 0.5 + 0.5) * 255,
        (normalZ * 0.5 + 0.5) * 255,
      );
      writePixel(images.ao.data, offset, ao * 255, ao * 255, ao * 255);
    }
  }
  contexts.albedo.putImageData(images.albedo, 0, 0);
  contexts.roughness.putImageData(images.roughness, 0, 0);
  contexts.height.putImageData(images.height, 0, 0);
  contexts.normal.putImageData(images.normal, 0, 0);
  contexts.ao.putImageData(images.ao, 0, 0);
  return {
    albedo: createMapTexture(canvases.albedo, THREE.SRGBColorSpace, spec, options),
    roughness: createMapTexture(canvases.roughness, THREE.NoColorSpace, spec, options),
    height: createMapTexture(canvases.height, THREE.NoColorSpace, spec, options),
    normal: createMapTexture(canvases.normal, THREE.NoColorSpace, spec, options),
    ao: createMapTexture(canvases.ao, THREE.NoColorSpace, spec, options),
    source: 'procedural',
  };
}

function createSculptMaterial(id: string, spec: SculptMaterialSpec, options: ProceduralModelOptions, denseComponent = false): THREE.MeshPhysicalMaterial {
  // A material that declares -- with evidence -- that its subject carries no texture
  // detail gets NO texture set. Synthesising one anyway is not a harmless default: the
  // branch below then forces color to white and roughness to 1 and reads both from the
  // generated maps, so the authored albedo and the reference-derived roughness are both
  // discarded, and the model gains mottling the reference does not have. Measured on the
  // tuxedo cat, whose black fur rendered as speckled grey-and-white from a palette that
  // only ever described two flat regions.
  const textureless = (spec.textureless as { declared?: boolean } | undefined)?.declared === true;
  const textures = textureless
    ? null
    : makeReferenceTextureSet(spec, options) ?? makeProceduralTextureSet(id, spec, options);
  const material = new THREE.MeshPhysicalMaterial({
    color: textures ? 0xffffff : clampedAlbedoColor(spec),
    roughness: textures ? 1 : clamp01(readLayerNumber(spec.roughness, ['base'], 0.76)),
    metalness: clampPbrMetalness(readLayerNumber(spec.metalness, ['base'], 0.0)),
    clearcoat: clamp01(readLayerNumber(spec.clearcoat, ['base', 'amount'], 0)),
    clearcoatRoughness: clamp01(readLayerNumber(spec.clearcoatRoughness, ['base'], 0.25)),
    transmission: clamp01(readLayerNumber(spec.transmission, ['base', 'amount'], 0)),
    ior: clampPbrIor(readLayerNumber(spec.ior, ['base', 'value'], 1.5)),
    thickness: Math.max(0, readLayerNumber(spec.thickness, ['base', 'amount'], 0)),
    attenuationDistance: Math.max(0.001, readLayerNumber(spec.attenuationDistance, ['base', 'value'], Infinity)),
    attenuationColor: new THREE.Color(typeof spec.attenuationColor === 'string' ? spec.attenuationColor : '#ffffff'),
    sheen: clamp01(readLayerNumber(spec.sheen, ['base', 'amount'], 0)),
    sheenColor: new THREE.Color(typeof spec.sheenColor === 'string' ? spec.sheenColor : '#ffffff'),
    sheenRoughness: clamp01(readLayerNumber(spec.sheenRoughness, ['base'], 1.0)),
    iridescence: clamp01(readLayerNumber(spec.iridescence, ['base', 'amount'], 0)),
    iridescenceIOR: clampPbrIor(readLayerNumber(spec.iridescenceIOR, ['base', 'value'], 1.3)),
    anisotropy: clamp01(readLayerNumber(spec.anisotropy, ['base', 'amount'], 0)),
    anisotropyRotation: readLayerNumber(spec.anisotropy, ['rotation'], 0),
    specularIntensity: clampPbrF0(readLayerNumber(spec.specularF0 ?? spec.f0 ?? spec.specularIntensity, ['base', 'value'], 1.0)),
    specularColor: new THREE.Color(typeof spec.specularColor === 'string' ? spec.specularColor : '#ffffff'),
    emissive: new THREE.Color(typeof spec.emissive === 'string' ? spec.emissive : '#000000'),
    emissiveIntensity: Math.max(0, readLayerNumber(spec.emissiveIntensity, ['base'], 1.0)),
    opacity: clamp01(readLayerNumber(spec.opacity, ['base'], 1)),
    transparent: readLayerNumber(spec.transmission, ['base', 'amount'], 0) > 0 || readLayerNumber(spec.opacity, ['base'], 1) < 1,
    alphaTest: Math.max(0, readLayerNumber(spec.alpha, ['cutoff', 'alphaTest'], 0)),
    wireframe: options.wireframe ?? false,
    side: spec.doubleSided === true ? THREE.DoubleSide : THREE.FrontSide,
    flatShading: spec.flatShading === true,
  });
  if (textures) {
    material.map = textures.albedo;
    material.roughnessMap = textures.roughness;
    material.normalMap = textures.normal;
    material.normalScale.setScalar(Math.max(0.05, readLayerNumber(spec.normal, ['strength', 'amplitude'], 0.35)));
    material.aoMap = textures.ao;
    material.aoMap.channel = 0;
    material.aoMapIntensity = readLayerNumber(spec.ambientOcclusion, ['cavityStrength', 'strength'], 0.35);
    const denseMesh = denseComponent || spec.denseMesh === true || spec.geometryDensity === 'dense' || spec.topologyClass === 'dense';
    const bumpScale = Math.max(0, readLayerNumber(spec.bump, ['amplitude', 'strength'], 0));
    const effectiveBumpScale = denseMesh ? Math.max(0.05, bumpScale) : bumpScale;
    if (effectiveBumpScale > 0) {
      material.bumpMap = textures.height;
      material.bumpScale = effectiveBumpScale;
    }
    const displacementScale = Math.max(0, readLayerNumber(spec.displacement, ['amplitude', 'strength'], 0));
    const effectiveDisplacementScale = denseMesh ? Math.max(0.005, displacementScale) : displacementScale;
    if (effectiveDisplacementScale > 0) {
      material.displacementMap = textures.height;
      material.displacementScale = effectiveDisplacementScale;
      material.displacementBias = -effectiveDisplacementScale * 0.5;
    }
  }
  material.envMapIntensity = readLayerNumber(spec, ['envMapIntensity'], 0.8);
  material.userData.sculptMaterial = spec;
  material.userData.proceduralMapsIndependent = true;
  material.userData.pbrConstraints = { albedoRange: [30, 240], binaryMetalness: true, f0Range: [0.02, 1], iorRange: [1, 2.5] };
  material.userData.pbrTextureSource = textures?.source ?? 'flat-fallback';
  material.userData.referencePbr = spec.referencePbr ?? null;
  material.userData.referenceMaterialId = spec.referenceMaterialId ?? spec.materialReference?.profileId ?? null;
  material.userData.materialEvidence = spec.materialEvidence ?? null;
  material.userData.validationViews = spec.materialReference?.validationViews ?? [];
  material.needsUpdate = true;
  return material;
}

type AttachmentEndpoint = {
  start: THREE.Vector3;
  midpoint: THREE.Vector3;
  quaternion: THREE.Quaternion;
  length: number;
  baseRadius: number;
  endRadius: number;
};

function readVector3(value: unknown, fallback: [number, number, number]): THREE.Vector3 {
  if (Array.isArray(value) && value.length === 3 && value.every((item) => typeof item === 'number')) {
    return new THREE.Vector3(value[0], value[1], value[2]);
  }
  return new THREE.Vector3(fallback[0], fallback[1], fallback[2]);
}

function readNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function makeAttachmentEndpoint(attachment: unknown): AttachmentEndpoint | null {
  if (!attachment || typeof attachment !== 'object') return null;
  const record = attachment as Record<string, unknown>;
  const start = readVector3(record.localStart, [0, 0, 0]);
  const end = readVector3(record.localEnd, [0, 1, 0]);
  const delta = end.clone().sub(start);
  const length = delta.length();
  if (length <= 0.0001) return null;
  const direction = delta.clone().normalize();
  const quaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
  const baseRadius = Math.max(0.005, readNumber(record.baseRadius, 0.06));
  const endRadius = Math.max(0.003, readNumber(record.endRadius, baseRadius * 0.55));
  return {
    start,
    midpoint: delta.multiplyScalar(0.5),
    quaternion,
    length,
    baseRadius,
    endRadius,
  };
}

// Generated from ObjectSculptSpec target: Bus Stop Shelter
// Sculpt build pass: optimization-pass
// This factory is intentionally pass-gated. Finish browser screenshot review before unlocking deeper passes.
export function createBusStopShelterModel(options: ProceduralModelOptions = {}): THREE.Group {
  const root = new THREE.Group();
  root.name = "Bus Stop Shelter";
  root.userData.reconstructionEvidence = {"itemFamily": null, "subtype": null, "componentAdapter": null, "route": null, "exactnessTier": null, "referenceCamera": {"solved": false, "fovDegrees": 40.0, "aspect": 1.0, "orientation": {"yaw": 0.0, "pitch": 0.0, "roll": 0.0}, "positionHint": [0.0, 0.0, 3.0], "note": "For likeness work, solve the reference camera (forge/stage1_intake/solve_camera_pose.py) so the review render aligns with the photo and the reference can be projected. Confirm by overlay review."}, "approximationNotes": []};
  root.userData.materialPipeline = {};
  root.userData.materialReferenceRegistry = null;

  const materialMap: Record<string, THREE.Material> = {};
  materialMap["roof-teal"] = createSculptMaterial(
    "roof-teal",
    {"id": "roof-teal", "name": "Powder-coated teal roof", "type": "standard", "shaderModel": "MeshStandardMaterial / PBR approximation", "baseColor": "#4F7A70", "color": "#4F7A70", "albedo": {"dominant": "#4F7A70", "secondary": ["#3F655C", "#4F7A70"], "samplingNotes": "Reference-derived from foreground pixels; de-lit to reduce baked shadows/highlights."}, "colorVariation": {"palette": ["#61553A", "#89A8AA", "#383828", "#0F1009", "#716F67"], "pattern": "reference-derived pixel palette", "amplitude": 0.264, "heightCorrelation": 0.42}, "textureResolution": 1024, "textureProjection": {"mode": "uv", "repeat": [2.0, 2.0], "anisotropy": 8, "texelDensityIntent": "Preserve stable world/object-scale detail; do not stretch micro detail with component scale."}, "surfaceFrequencyBands": [{"id": "macro", "frequency": 2.0, "amplitude": 0.5, "role": "reference-derived broad albedo and height breakup"}, {"id": "meso", "frequency": 14.0, "amplitude": 0.35, "role": "reference-derived cracks, ridges, pores, grain, or leaf clusters"}, {"id": "micro", "frequency": 72.0, "amplitude": 0.14, "role": "reference-derived micro highlight breakup under grazing light"}], "roughness": {"base": 0.701, "variation": 0.107, "map": "independent-procedural-field", "localResponse": "reference-derived roughness estimate; cavities and textured zones trend rougher, bright highlights trend smoother"}, "metalness": {"base": 0.55, "variation": 0.1}, "normal": {"pattern": "derived-from-independent-height-field", "strength": 0.226, "space": "tangent"}, "bump": {"pattern": "procedural-micro-relief", "amplitude": 0.027}, "displacement": {"pattern": "none", "amplitude": 0.0, "scale": 1.0, "silhouetteAffects": false}, "ambientOcclusion": {"cavityStrength": 0.38, "contactShadowBias": 0.35, "notes": "Reference-derived cavity estimate from local height minima; verify against grazing-light screenshot."}, "wear": {"edgeWear": 0.0, "scratches": [], "chips": []}, "dirt": {"amount": {"base": 0.12}, "cavityBias": {"base": 0.1}, "color": "#2F2A22"}, "localOverrides": [{"id": "roof-edge-dirt", "region": "roof-edge-dirt", "description": "rain-streak dirt along the front fascia lip and roof edge", "evidenceRefs": ["full-object"]}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}], "shaderNotes": ["Prefer MeshPhysicalMaterial when clearcoat, sheen, transmission, or thin-surface response is observed; otherwise use MeshStandardMaterial-compatible PBR channels.", "Generate albedo, roughness, height/normal, and AO independently; never alias albedo into roughness.", "Use normal/bump/displacement only when they map to observed surface relief.", "Use displacement geometry when the observed relief changes the close-up silhouette; texture-only relief is insufficient there.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps."], "notes": "Replace with image-derived color, roughness, noise, and edge-wear notes.", "referencePbr": {"version": "1.0", "sourceImage": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/crops/roof-teal.png", "extractor": "stage1_intake/extract_pbr_evidence.py", "method": "single-image pixel evidence with de-lighting estimate; not photogrammetry", "usable": true, "verdict": "pass", "confidence": 0.86, "estimatedFidelity": 0.86, "targetThreshold": 0.7, "hardLimit": "A single image cannot uniquely recover true albedo/roughness/normal/AO; maps are reference-derived estimates.", "maps": {"albedo": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/roof-teal/roof-teal_albedo.png", "url": "roof-teal_albedo.png", "channel": "albedo", "source": "reference-pixel-extraction"}, "roughness": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/roof-teal/roof-teal_roughness.png", "url": "roof-teal_roughness.png", "channel": "roughness", "source": "reference-pixel-extraction"}, "height": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/roof-teal/roof-teal_height.png", "url": "roof-teal_height.png", "channel": "height", "source": "reference-pixel-extraction"}, "normal": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/roof-teal/roof-teal_normal.png", "url": "roof-teal_normal.png", "channel": "normal", "source": "reference-pixel-extraction"}, "ao": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/roof-teal/roof-teal_ao.png", "url": "roof-teal_ao.png", "channel": "ao", "source": "reference-pixel-extraction"}}, "diagnostics": {"sourceWidth": 805, "sourceHeight": 70, "mapSize": 1024, "cropBBoxPixels": {"x": 0, "y": 0, "width": 805, "height": 70}, "mask": {"backgroundColor": "#848D8C", "backgroundNoise": 138.51, "transparentPixelFraction": 0.0, "foregroundCoverage": 0.8314}, "mapStats": {"valueRange": 0.6279, "heightP90Gradient": 0.0595, "roughnessBase": 0.701, "roughnessVariation": 0.107, "normalStrength": 0.226, "blurRadius": 21}, "palette": ["#61553A", "#89A8AA", "#383828", "#0F1009", "#716F67"]}, "warnings": ["single-image inverse rendering cannot prove true physical PBR; confidence is capped"]}},
    options
  );
  materialMap["post-cream"] = createSculptMaterial(
    "post-cream",
    {"id": "post-cream", "name": "Cream powder-coated frame", "type": "standard", "shaderModel": "MeshStandardMaterial / PBR approximation", "baseColor": "#E9E1C6", "color": "#E9E1C6", "albedo": {"dominant": "#E9E1C6", "secondary": ["#D2C9AB", "#E9E1C6"], "samplingNotes": "Reference-derived from foreground pixels; de-lit to reduce baked shadows/highlights."}, "colorVariation": {"palette": ["#38332C", "#555546", "#707466", "#120D0C", "#8E9D91"], "pattern": "reference-derived pixel palette", "amplitude": 0.244, "heightCorrelation": 0.42}, "textureResolution": 1024, "textureProjection": {"mode": "uv", "repeat": [2.0, 2.0], "anisotropy": 8, "texelDensityIntent": "Preserve stable world/object-scale detail; do not stretch micro detail with component scale."}, "surfaceFrequencyBands": [{"id": "macro", "frequency": 2.0, "amplitude": 0.483, "role": "reference-derived broad albedo and height breakup"}, {"id": "meso", "frequency": 14.0, "amplitude": 0.275, "role": "reference-derived cracks, ridges, pores, grain, or leaf clusters"}, {"id": "micro", "frequency": 72.0, "amplitude": 0.126, "role": "reference-derived micro highlight breakup under grazing light"}], "roughness": {"base": 0.68, "variation": 0.05, "map": "independent-procedural-field", "localResponse": "reference-derived roughness estimate; cavities and textured zones trend rougher, bright highlights trend smoother"}, "metalness": {"base": 0.35, "variation": 0.1}, "normal": {"pattern": "derived-from-independent-height-field", "strength": 0.191, "space": "tangent"}, "bump": {"pattern": "procedural-micro-relief", "amplitude": 0.013}, "displacement": {"pattern": "none", "amplitude": 0.0, "scale": 1.0, "silhouetteAffects": false}, "ambientOcclusion": {"cavityStrength": 0.38, "contactShadowBias": 0.35, "notes": "Reference-derived cavity estimate from local height minima; verify against grazing-light screenshot."}, "wear": {"edgeWear": 0.0, "scratches": [], "chips": []}, "dirt": {"amount": {"base": 0.2}, "cavityBias": {"base": 0.1}, "color": "#2F2A22"}, "localOverrides": [{"id": "post-base-grime", "region": "post-base-grime", "description": "ground-level grime band on the lower 20 cm of each post", "evidenceRefs": ["full-object"]}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}], "shaderNotes": ["Prefer MeshPhysicalMaterial when clearcoat, sheen, transmission, or thin-surface response is observed; otherwise use MeshStandardMaterial-compatible PBR channels.", "Generate albedo, roughness, height/normal, and AO independently; never alias albedo into roughness.", "Use normal/bump/displacement only when they map to observed surface relief.", "Use displacement geometry when the observed relief changes the close-up silhouette; texture-only relief is insufficient there.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps."], "notes": "Replace with image-derived color, roughness, noise, and edge-wear notes.", "referencePbr": {"version": "1.0", "sourceImage": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/crops/post-cream.png", "extractor": "stage1_intake/extract_pbr_evidence.py", "method": "single-image pixel evidence with de-lighting estimate; not photogrammetry", "usable": true, "verdict": "pass", "confidence": 0.86, "estimatedFidelity": 0.86, "targetThreshold": 0.7, "hardLimit": "A single image cannot uniquely recover true albedo/roughness/normal/AO; maps are reference-derived estimates.", "maps": {"albedo": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/post-cream/post-cream_albedo.png", "url": "post-cream_albedo.png", "channel": "albedo", "source": "reference-pixel-extraction"}, "roughness": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/post-cream/post-cream_roughness.png", "url": "post-cream_roughness.png", "channel": "roughness", "source": "reference-pixel-extraction"}, "height": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/post-cream/post-cream_height.png", "url": "post-cream_height.png", "channel": "height", "source": "reference-pixel-extraction"}, "normal": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/post-cream/post-cream_normal.png", "url": "post-cream_normal.png", "channel": "normal", "source": "reference-pixel-extraction"}, "ao": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/post-cream/post-cream_ao.png", "url": "post-cream_ao.png", "channel": "ao", "source": "reference-pixel-extraction"}}, "diagnostics": {"sourceWidth": 45, "sourceHeight": 480, "mapSize": 1024, "cropBBoxPixels": {"x": 0, "y": 0, "width": 45, "height": 462}, "mask": {"backgroundColor": "#7C827F", "backgroundNoise": 206.245, "transparentPixelFraction": 0.0, "foregroundCoverage": 0.132}, "mapStats": {"valueRange": 0.5809, "heightP90Gradient": 0.02977, "roughnessBase": 0.68, "roughnessVariation": 0.05, "normalStrength": 0.191, "blurRadius": 21}, "palette": ["#38332C", "#555546", "#707466", "#120D0C", "#8E9D91"]}, "warnings": ["single-image inverse rendering cannot prove true physical PBR; confidence is capped"]}},
    options
  );
  materialMap["glass-frit"] = createSculptMaterial(
    "glass-frit",
    {"id": "glass-frit", "name": "Frosted frit-pattern glazing", "type": "standard", "shaderModel": "MeshStandardMaterial / PBR approximation", "baseColor": "#B8CDD0", "color": "#B8CDD0", "albedo": {"dominant": "#8197A2", "secondary": ["#EDF3F4", "#45555C"], "samplingNotes": "Reference-derived from foreground pixels; de-lit to reduce baked shadows/highlights.", "map": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/glass-frit-3/glass-frit-3_albedo.png", "url": "glass-frit-3_albedo.png", "channel": "albedo", "source": "reference-pixel-extraction"}}, "colorVariation": {"palette": ["#8299A2", "#23323C", "#45555C", "#A4BABF", "#7A6E76"], "pattern": "reference-derived pixel palette", "amplitude": 0.234, "heightCorrelation": 0.42}, "textureResolution": 1024, "textureProjection": {"mode": "uv", "repeat": [1.0, 1.0], "anisotropy": 8, "texelDensityIntent": "Preserve stable world/object-scale detail; do not stretch micro detail with component scale."}, "surfaceFrequencyBands": [{"id": "macro", "frequency": 2.0, "amplitude": 0.475, "role": "reference-derived broad albedo and height breakup"}, {"id": "meso", "frequency": 14.0, "amplitude": 0.35, "role": "reference-derived cracks, ridges, pores, grain, or leaf clusters"}, {"id": "micro", "frequency": 72.0, "amplitude": 0.14, "role": "reference-derived micro highlight breakup under grazing light"}], "roughness": {"base": 0.737, "variation": 0.188, "map": "independent-procedural-field", "localResponse": "reference-derived roughness estimate; cavities and textured zones trend rougher, bright highlights trend smoother"}, "metalness": {"base": 0.0, "variation": 0.0}, "normal": {"pattern": "derived-from-independent-height-field", "strength": 0.285, "space": "tangent"}, "bump": {"pattern": "procedural-micro-relief", "amplitude": 0.049}, "displacement": {"pattern": "none", "amplitude": 0.0, "scale": 1.0, "silhouetteAffects": false}, "ambientOcclusion": {"cavityStrength": 0.38, "contactShadowBias": 0.35, "notes": "Reference-derived cavity estimate from local height minima; verify against grazing-light screenshot."}, "wear": {"edgeWear": 0.0, "scratches": [], "chips": []}, "dirt": {"amount": {"base": 0.05}, "cavityBias": {"base": 0.1}, "color": "#2F2A22"}, "localOverrides": [{"id": "frit-pattern", "region": "frit-pattern", "description": "white diagonal-chevron frit pattern covering ~55% of each panel; clear gaps between bands", "evidenceRefs": ["full-object"]}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}], "shaderNotes": ["Prefer MeshPhysicalMaterial when clearcoat, sheen, transmission, or thin-surface response is observed; otherwise use MeshStandardMaterial-compatible PBR channels.", "Generate albedo, roughness, height/normal, and AO independently; never alias albedo into roughness.", "Use normal/bump/displacement only when they map to observed surface relief.", "Use displacement geometry when the observed relief changes the close-up silhouette; texture-only relief is insufficient there.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps."], "notes": "Frosted glass: frit pattern is an albedo/alpha mask, not geometry.", "opacity": 0.55, "transmission": 0.6, "referencePbr": {"version": "1.0", "sourceImage": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/crops/glass-frit-3.png", "extractor": "stage1_intake/extract_pbr_evidence.py", "method": "single-image pixel evidence with de-lighting estimate; not photogrammetry", "usable": true, "verdict": "pass", "confidence": 0.86, "estimatedFidelity": 0.86, "targetThreshold": 0.7, "hardLimit": "A single image cannot uniquely recover true albedo/roughness/normal/AO; maps are reference-derived estimates.", "maps": {"albedo": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/glass-frit-3/glass-frit-3_albedo.png", "url": "glass-frit-3_albedo.png", "channel": "albedo", "source": "reference-pixel-extraction"}, "roughness": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/glass-frit-3/glass-frit-3_roughness.png", "url": "glass-frit-3_roughness.png", "channel": "roughness", "source": "reference-pixel-extraction"}, "height": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/glass-frit-3/glass-frit-3_height.png", "url": "glass-frit-3_height.png", "channel": "height", "source": "reference-pixel-extraction"}, "normal": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/glass-frit-3/glass-frit-3_normal.png", "url": "glass-frit-3_normal.png", "channel": "normal", "source": "reference-pixel-extraction"}, "ao": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/glass-frit-3/glass-frit-3_ao.png", "url": "glass-frit-3_ao.png", "channel": "ao", "source": "reference-pixel-extraction"}}, "diagnostics": {"sourceWidth": 203, "sourceHeight": 255, "mapSize": 1024, "cropBBoxPixels": {"x": 0, "y": 0, "width": 203, "height": 255}, "mask": {"backgroundColor": "#76634E", "backgroundNoise": 68.162, "transparentPixelFraction": 0.0, "foregroundCoverage": 0.8333}, "mapStats": {"valueRange": 0.4687, "heightP90Gradient": 0.10654, "roughnessBase": 0.734, "roughnessVariation": 0.184, "normalStrength": 0.281, "blurRadius": 21}, "palette": ["#8197A2", "#283842", "#505C62", "#A6BAC2", "#CA596B"]}, "warnings": ["single-image inverse rendering cannot prove true physical PBR; confidence is capped"]}},
    options
  );
  materialMap["alu-bench"] = createSculptMaterial(
    "alu-bench",
    {"id": "alu-bench", "name": "Brushed aluminium slats", "type": "standard", "shaderModel": "MeshStandardMaterial / PBR approximation", "baseColor": "#C9CDCF", "color": "#C9CDCF", "albedo": {"dominant": "#C9CDCF", "secondary": ["#A3A8AB", "#C9CDCF"], "samplingNotes": "Reference-derived from foreground pixels; de-lit to reduce baked shadows/highlights."}, "colorVariation": {"palette": ["#F6F7FB", "#7E8484", "#DFE1E5", "#B0B5B8", "#4D5050"], "pattern": "reference-derived pixel palette", "amplitude": 0.293, "heightCorrelation": 0.42}, "textureResolution": 1024, "textureProjection": {"mode": "uv", "repeat": [2.0, 2.0], "anisotropy": 8, "texelDensityIntent": "Preserve stable world/object-scale detail; do not stretch micro detail with component scale."}, "surfaceFrequencyBands": [{"id": "macro", "frequency": 2.0, "amplitude": 0.52, "role": "reference-derived broad albedo and height breakup"}, {"id": "meso", "frequency": 14.0, "amplitude": 0.35, "role": "reference-derived cracks, ridges, pores, grain, or leaf clusters"}, {"id": "micro", "frequency": 72.0, "amplitude": 0.14, "role": "reference-derived micro highlight breakup under grazing light"}], "roughness": {"base": 0.736, "variation": 0.147, "map": "independent-procedural-field", "localResponse": "reference-derived roughness estimate; cavities and textured zones trend rougher, bright highlights trend smoother"}, "metalness": {"base": 0.85, "variation": 0.1}, "normal": {"pattern": "derived-from-independent-height-field", "strength": 0.245, "space": "tangent"}, "bump": {"pattern": "procedural-micro-relief", "amplitude": 0.034}, "displacement": {"pattern": "none", "amplitude": 0.0, "scale": 1.0, "silhouetteAffects": false}, "ambientOcclusion": {"cavityStrength": 0.38, "contactShadowBias": 0.35, "notes": "Reference-derived cavity estimate from local height minima; verify against grazing-light screenshot."}, "wear": {"edgeWear": 0.0, "scratches": [], "chips": []}, "dirt": {"amount": {"base": 0.1}, "cavityBias": {"base": 0.1}, "color": "#2F2A22"}, "localOverrides": [{"id": "slat-wear", "region": "slat-wear", "description": "brushed highlights along slat top edges, slight dulling at seat centre", "evidenceRefs": ["full-object"]}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}], "shaderNotes": ["Prefer MeshPhysicalMaterial when clearcoat, sheen, transmission, or thin-surface response is observed; otherwise use MeshStandardMaterial-compatible PBR channels.", "Generate albedo, roughness, height/normal, and AO independently; never alias albedo into roughness.", "Use normal/bump/displacement only when they map to observed surface relief.", "Use displacement geometry when the observed relief changes the close-up silhouette; texture-only relief is insufficient there.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps."], "notes": "Replace with image-derived color, roughness, noise, and edge-wear notes.", "referencePbr": {"version": "1.0", "sourceImage": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/crops/alu-bench.png", "extractor": "stage1_intake/extract_pbr_evidence.py", "method": "single-image pixel evidence with de-lighting estimate; not photogrammetry", "usable": true, "verdict": "pass", "confidence": 0.794, "estimatedFidelity": 0.794, "targetThreshold": 0.7, "hardLimit": "A single image cannot uniquely recover true albedo/roughness/normal/AO; maps are reference-derived estimates.", "maps": {"albedo": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/alu-bench/alu-bench_albedo.png", "url": "alu-bench_albedo.png", "channel": "albedo", "source": "reference-pixel-extraction"}, "roughness": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/alu-bench/alu-bench_roughness.png", "url": "alu-bench_roughness.png", "channel": "roughness", "source": "reference-pixel-extraction"}, "height": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/alu-bench/alu-bench_height.png", "url": "alu-bench_height.png", "channel": "height", "source": "reference-pixel-extraction"}, "normal": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/alu-bench/alu-bench_normal.png", "url": "alu-bench_normal.png", "channel": "normal", "source": "reference-pixel-extraction"}, "ao": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/alu-bench/alu-bench_ao.png", "url": "alu-bench_ao.png", "channel": "ao", "source": "reference-pixel-extraction"}}, "diagnostics": {"sourceWidth": 450, "sourceHeight": 80, "mapSize": 1024, "cropBBoxPixels": {"x": 0, "y": 0, "width": 450, "height": 80}, "mask": {"backgroundColor": "#8E8F7B", "backgroundNoise": 145.155, "transparentPixelFraction": 0.0, "foregroundCoverage": 1.0}, "mapStats": {"valueRange": 0.6986, "heightP90Gradient": 0.07546, "roughnessBase": 0.736, "roughnessVariation": 0.147, "normalStrength": 0.245, "blurRadius": 21}, "palette": ["#F6F7FB", "#7E8484", "#DFE1E5", "#B0B5B8", "#4D5050"]}, "warnings": ["foreground mask is tiny; material extraction is likely unreliable", "image is not clearly isolated from background; using most pixels as material evidence", "object/background separation is weak", "single-image inverse rendering cannot prove true physical PBR; confidence is capped"]}},
    options
  );
  materialMap["pole-grey"] = createSculptMaterial(
    "pole-grey",
    {"id": "pole-grey", "name": "Grey painted stop pole", "type": "standard", "shaderModel": "MeshStandardMaterial / PBR approximation", "baseColor": "#7F8B93", "color": "#7F8B93", "albedo": {"dominant": "#7F8B93", "secondary": ["#69747B", "#7F8B93"], "samplingNotes": "Reference-derived from foreground pixels; de-lit to reduce baked shadows/highlights."}, "colorVariation": {"palette": ["#2D3229", "#646D78", "#0F1309", "#8E98A2", "#53563E"], "pattern": "reference-derived pixel palette", "amplitude": 0.245, "heightCorrelation": 0.42}, "textureResolution": 1024, "textureProjection": {"mode": "uv", "repeat": [2.0, 2.0], "anisotropy": 8, "texelDensityIntent": "Preserve stable world/object-scale detail; do not stretch micro detail with component scale."}, "surfaceFrequencyBands": [{"id": "macro", "frequency": 2.0, "amplitude": 0.484, "role": "reference-derived broad albedo and height breakup"}, {"id": "meso", "frequency": 14.0, "amplitude": 0.35, "role": "reference-derived cracks, ridges, pores, grain, or leaf clusters"}, {"id": "micro", "frequency": 72.0, "amplitude": 0.14, "role": "reference-derived micro highlight breakup under grazing light"}], "roughness": {"base": 0.703, "variation": 0.125, "map": "independent-procedural-field", "localResponse": "reference-derived roughness estimate; cavities and textured zones trend rougher, bright highlights trend smoother"}, "metalness": {"base": 0.5, "variation": 0.1}, "normal": {"pattern": "derived-from-independent-height-field", "strength": 0.235, "space": "tangent"}, "bump": {"pattern": "procedural-micro-relief", "amplitude": 0.03}, "displacement": {"pattern": "none", "amplitude": 0.0, "scale": 1.0, "silhouetteAffects": false}, "ambientOcclusion": {"cavityStrength": 0.38, "contactShadowBias": 0.35, "notes": "Reference-derived cavity estimate from local height minima; verify against grazing-light screenshot."}, "wear": {"edgeWear": 0.0, "scratches": [], "chips": []}, "dirt": {"amount": {"base": 0.1}, "cavityBias": {"base": 0.1}, "color": "#2F2A22"}, "localOverrides": [{"id": "pole-scuffs", "region": "pole-scuffs", "description": "scuffed paint and rust-free scratches under 1.2 m", "evidenceRefs": ["full-object"]}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}], "shaderNotes": ["Prefer MeshPhysicalMaterial when clearcoat, sheen, transmission, or thin-surface response is observed; otherwise use MeshStandardMaterial-compatible PBR channels.", "Generate albedo, roughness, height/normal, and AO independently; never alias albedo into roughness.", "Use normal/bump/displacement only when they map to observed surface relief.", "Use displacement geometry when the observed relief changes the close-up silhouette; texture-only relief is insufficient there.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps."], "notes": "Replace with image-derived color, roughness, noise, and edge-wear notes.", "referencePbr": {"version": "1.0", "sourceImage": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/crops/pole-grey.png", "extractor": "stage1_intake/extract_pbr_evidence.py", "method": "single-image pixel evidence with de-lighting estimate; not photogrammetry", "usable": true, "verdict": "pass", "confidence": 0.86, "estimatedFidelity": 0.86, "targetThreshold": 0.7, "hardLimit": "A single image cannot uniquely recover true albedo/roughness/normal/AO; maps are reference-derived estimates.", "maps": {"albedo": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/pole-grey/pole-grey_albedo.png", "url": "pole-grey_albedo.png", "channel": "albedo", "source": "reference-pixel-extraction"}, "roughness": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/pole-grey/pole-grey_roughness.png", "url": "pole-grey_roughness.png", "channel": "roughness", "source": "reference-pixel-extraction"}, "height": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/pole-grey/pole-grey_height.png", "url": "pole-grey_height.png", "channel": "height", "source": "reference-pixel-extraction"}, "normal": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/pole-grey/pole-grey_normal.png", "url": "pole-grey_normal.png", "channel": "normal", "source": "reference-pixel-extraction"}, "ao": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/pole-grey/pole-grey_ao.png", "url": "pole-grey_ao.png", "channel": "ao", "source": "reference-pixel-extraction"}}, "diagnostics": {"sourceWidth": 38, "sourceHeight": 580, "mapSize": 1024, "cropBBoxPixels": {"x": 0, "y": 0, "width": 38, "height": 580}, "mask": {"backgroundColor": "#777261", "backgroundNoise": 94.731, "transparentPixelFraction": 0.0, "foregroundCoverage": 0.4679}, "mapStats": {"valueRange": 0.5833, "heightP90Gradient": 0.06723, "roughnessBase": 0.703, "roughnessVariation": 0.125, "normalStrength": 0.235, "blurRadius": 21}, "palette": ["#2D3229", "#646D78", "#0F1309", "#8E98A2", "#53563E"]}, "warnings": ["single-image inverse rendering cannot prove true physical PBR; confidence is capped"]}},
    options
  );
  materialMap["sign-blue"] = createSculptMaterial(
    "sign-blue",
    {"id": "sign-blue", "name": "Blue stop sign plate", "type": "standard", "shaderModel": "MeshStandardMaterial / PBR approximation", "baseColor": "#2F5C9E", "color": "#2F5C9E", "albedo": {"dominant": "#2F5C9E", "secondary": ["#244A82", "#2F5C9E"], "samplingNotes": "Reference-derived from foreground pixels; de-lit to reduce baked shadows/highlights."}, "colorVariation": {"palette": ["#102450", "#4B5667", "#0E140E", "#8C97AA", "#3C4018"], "pattern": "reference-derived pixel palette", "amplitude": 0.246, "heightCorrelation": 0.42}, "textureResolution": 1024, "textureProjection": {"mode": "uv", "repeat": [2.0, 2.0], "anisotropy": 8, "texelDensityIntent": "Preserve stable world/object-scale detail; do not stretch micro detail with component scale."}, "surfaceFrequencyBands": [{"id": "macro", "frequency": 2.0, "amplitude": 0.485, "role": "reference-derived broad albedo and height breakup"}, {"id": "meso", "frequency": 14.0, "amplitude": 0.348, "role": "reference-derived cracks, ridges, pores, grain, or leaf clusters"}, {"id": "micro", "frequency": 72.0, "amplitude": 0.14, "role": "reference-derived micro highlight breakup under grazing light"}], "roughness": {"base": 0.707, "variation": 0.086, "map": "independent-procedural-field", "localResponse": "reference-derived roughness estimate; cavities and textured zones trend rougher, bright highlights trend smoother"}, "metalness": {"base": 0.0, "variation": 0.0}, "normal": {"pattern": "derived-from-independent-height-field", "strength": 0.212, "space": "tangent"}, "bump": {"pattern": "procedural-micro-relief", "amplitude": 0.021}, "displacement": {"pattern": "none", "amplitude": 0.0, "scale": 1.0, "silhouetteAffects": false}, "ambientOcclusion": {"cavityStrength": 0.38, "contactShadowBias": 0.35, "notes": "Reference-derived cavity estimate from local height minima; verify against grazing-light screenshot."}, "wear": {"edgeWear": 0.0, "scratches": [], "chips": []}, "dirt": {"amount": {"base": 0.05}, "cavityBias": {"base": 0.1}, "color": "#2F2A22"}, "localOverrides": [{"id": "sign-fade", "region": "sign-fade", "description": "UV-faded upper edge of blue plate", "evidenceRefs": ["full-object"]}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}], "shaderNotes": ["Prefer MeshPhysicalMaterial when clearcoat, sheen, transmission, or thin-surface response is observed; otherwise use MeshStandardMaterial-compatible PBR channels.", "Generate albedo, roughness, height/normal, and AO independently; never alias albedo into roughness.", "Use normal/bump/displacement only when they map to observed surface relief.", "Use displacement geometry when the observed relief changes the close-up silhouette; texture-only relief is insufficient there.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps."], "notes": "Replace with image-derived color, roughness, noise, and edge-wear notes.", "referencePbr": {"version": "1.0", "sourceImage": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/crops/sign-blue.png", "extractor": "stage1_intake/extract_pbr_evidence.py", "method": "single-image pixel evidence with de-lighting estimate; not photogrammetry", "usable": true, "verdict": "pass", "confidence": 0.86, "estimatedFidelity": 0.86, "targetThreshold": 0.7, "hardLimit": "A single image cannot uniquely recover true albedo/roughness/normal/AO; maps are reference-derived estimates.", "maps": {"albedo": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/sign-blue/sign-blue_albedo.png", "url": "sign-blue_albedo.png", "channel": "albedo", "source": "reference-pixel-extraction"}, "roughness": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/sign-blue/sign-blue_roughness.png", "url": "sign-blue_roughness.png", "channel": "roughness", "source": "reference-pixel-extraction"}, "height": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/sign-blue/sign-blue_height.png", "url": "sign-blue_height.png", "channel": "height", "source": "reference-pixel-extraction"}, "normal": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/sign-blue/sign-blue_normal.png", "url": "sign-blue_normal.png", "channel": "normal", "source": "reference-pixel-extraction"}, "ao": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/sign-blue/sign-blue_ao.png", "url": "sign-blue_ao.png", "channel": "ao", "source": "reference-pixel-extraction"}}, "diagnostics": {"sourceWidth": 28, "sourceHeight": 60, "mapSize": 1024, "cropBBoxPixels": {"x": 0, "y": 0, "width": 28, "height": 60}, "mask": {"backgroundColor": "#776F4C", "backgroundNoise": 155.419, "transparentPixelFraction": 0.0, "foregroundCoverage": 0.8851}, "mapStats": {"valueRange": 0.5863, "heightP90Gradient": 0.04722, "roughnessBase": 0.707, "roughnessVariation": 0.086, "normalStrength": 0.212, "blurRadius": 21}, "palette": ["#102450", "#4B5667", "#0E140E", "#8C97AA", "#3C4018"]}, "warnings": ["single-image inverse rendering cannot prove true physical PBR; confidence is capped"]}},
    options
  );
  materialMap["bin-green"] = createSculptMaterial(
    "bin-green",
    {"id": "bin-green", "name": "Green moulded bin", "type": "standard", "shaderModel": "MeshStandardMaterial / PBR approximation", "baseColor": "#1F6B4A", "color": "#1F6B4A", "albedo": {"dominant": "#1F6B4A", "secondary": ["#184F37", "#1F6B4A"], "samplingNotes": "Reference-derived from foreground pixels; de-lit to reduce baked shadows/highlights."}, "colorVariation": {"palette": ["#184044", "#09292D", "#050D0E", "#3F636C", "#C6A22E"], "pattern": "reference-derived pixel palette", "amplitude": 0.187, "heightCorrelation": 0.42}, "textureResolution": 1024, "textureProjection": {"mode": "uv", "repeat": [2.0, 2.0], "anisotropy": 8, "texelDensityIntent": "Preserve stable world/object-scale detail; do not stretch micro detail with component scale."}, "surfaceFrequencyBands": [{"id": "macro", "frequency": 2.0, "amplitude": 0.436, "role": "reference-derived broad albedo and height breakup"}, {"id": "meso", "frequency": 14.0, "amplitude": 0.35, "role": "reference-derived cracks, ridges, pores, grain, or leaf clusters"}, {"id": "micro", "frequency": 72.0, "amplitude": 0.14, "role": "reference-derived micro highlight breakup under grazing light"}], "roughness": {"base": 0.719, "variation": 0.123, "map": "independent-procedural-field", "localResponse": "reference-derived roughness estimate; cavities and textured zones trend rougher, bright highlights trend smoother"}, "metalness": {"base": 0.0, "variation": 0.0}, "normal": {"pattern": "derived-from-independent-height-field", "strength": 0.238, "space": "tangent"}, "bump": {"pattern": "procedural-micro-relief", "amplitude": 0.031}, "displacement": {"pattern": "none", "amplitude": 0.0, "scale": 1.0, "silhouetteAffects": false}, "ambientOcclusion": {"cavityStrength": 0.38, "contactShadowBias": 0.35, "notes": "Reference-derived cavity estimate from local height minima; verify against grazing-light screenshot."}, "wear": {"edgeWear": 0.0, "scratches": [], "chips": []}, "dirt": {"amount": {"base": 0.15}, "cavityBias": {"base": 0.1}, "color": "#2F2A22"}, "localOverrides": [{"id": "bin-grime", "region": "bin-grime", "description": "lid and rim dirt, yellow label stripe", "evidenceRefs": ["full-object"]}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}], "shaderNotes": ["Prefer MeshPhysicalMaterial when clearcoat, sheen, transmission, or thin-surface response is observed; otherwise use MeshStandardMaterial-compatible PBR channels.", "Generate albedo, roughness, height/normal, and AO independently; never alias albedo into roughness.", "Use normal/bump/displacement only when they map to observed surface relief.", "Use displacement geometry when the observed relief changes the close-up silhouette; texture-only relief is insufficient there.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps."], "notes": "Replace with image-derived color, roughness, noise, and edge-wear notes.", "referencePbr": {"version": "1.0", "sourceImage": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/crops/bin-green.png", "extractor": "stage1_intake/extract_pbr_evidence.py", "method": "single-image pixel evidence with de-lighting estimate; not photogrammetry", "usable": true, "verdict": "pass", "confidence": 0.82, "estimatedFidelity": 0.82, "targetThreshold": 0.7, "hardLimit": "A single image cannot uniquely recover true albedo/roughness/normal/AO; maps are reference-derived estimates.", "maps": {"albedo": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/bin-green/bin-green_albedo.png", "url": "bin-green_albedo.png", "channel": "albedo", "source": "reference-pixel-extraction"}, "roughness": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/bin-green/bin-green_roughness.png", "url": "bin-green_roughness.png", "channel": "roughness", "source": "reference-pixel-extraction"}, "height": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/bin-green/bin-green_height.png", "url": "bin-green_height.png", "channel": "height", "source": "reference-pixel-extraction"}, "normal": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/bin-green/bin-green_normal.png", "url": "bin-green_normal.png", "channel": "normal", "source": "reference-pixel-extraction"}, "ao": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/bin-green/bin-green_ao.png", "url": "bin-green_ao.png", "channel": "ao", "source": "reference-pixel-extraction"}}, "diagnostics": {"sourceWidth": 60, "sourceHeight": 86, "mapSize": 1024, "cropBBoxPixels": {"x": 0, "y": 0, "width": 60, "height": 86}, "mask": {"backgroundColor": "#2A373D", "backgroundNoise": 58.017, "transparentPixelFraction": 0.0, "foregroundCoverage": 0.9721}, "mapStats": {"valueRange": 0.4451, "heightP90Gradient": 0.06946, "roughnessBase": 0.719, "roughnessVariation": 0.123, "normalStrength": 0.238, "blurRadius": 21}, "palette": ["#184044", "#09292D", "#050D0E", "#3F636C", "#C6A22E"]}, "warnings": ["image is not clearly isolated from background; using most pixels as material evidence", "object/background separation is weak", "single-image inverse rendering cannot prove true physical PBR; confidence is capped"]}},
    options
  );
  materialMap["pavement"] = createSculptMaterial(
    "pavement",
    {"id": "pavement", "name": "Grey asphalt pavement", "type": "standard", "shaderModel": "MeshStandardMaterial / PBR approximation", "baseColor": "#55585A", "color": "#55585A", "albedo": {"dominant": "#55585A", "secondary": ["#585B5D", "#6E7173"], "samplingNotes": "Reference-derived from foreground pixels; de-lit to reduce baked shadows/highlights."}, "colorVariation": {"palette": ["#9B9698", "#8E888B", "#A6A1A3", "#7A7478", "#DCD6CF"], "pattern": "reference-derived pixel palette", "amplitude": 0.136, "heightCorrelation": 0.42}, "textureResolution": 1024, "textureProjection": {"mode": "uv", "repeat": [2.0, 2.0], "anisotropy": 8, "texelDensityIntent": "Preserve stable world/object-scale detail; do not stretch micro detail with component scale."}, "surfaceFrequencyBands": [{"id": "macro", "frequency": 2.0, "amplitude": 0.394, "role": "reference-derived broad albedo and height breakup"}, {"id": "meso", "frequency": 14.0, "amplitude": 0.35, "role": "reference-derived cracks, ridges, pores, grain, or leaf clusters"}, {"id": "micro", "frequency": 72.0, "amplitude": 0.14, "role": "reference-derived micro highlight breakup under grazing light"}], "roughness": {"base": 0.73, "variation": 0.093, "map": "independent-procedural-field", "localResponse": "reference-derived roughness estimate; cavities and textured zones trend rougher, bright highlights trend smoother"}, "metalness": {"base": 0.0, "variation": 0.0}, "normal": {"pattern": "derived-from-independent-height-field", "strength": 0.22, "space": "tangent"}, "bump": {"pattern": "procedural-micro-relief", "amplitude": 0.024}, "displacement": {"pattern": "none", "amplitude": 0.0, "scale": 1.0, "silhouetteAffects": false}, "ambientOcclusion": {"cavityStrength": 0.38, "contactShadowBias": 0.35, "notes": "Reference-derived cavity estimate from local height minima; verify against grazing-light screenshot."}, "wear": {"edgeWear": 0.0, "scratches": [], "chips": []}, "dirt": {"amount": {"base": 0.15}, "cavityBias": {"base": 0.1}, "color": "#2F2A22"}, "localOverrides": [{"id": "leaf-litter", "region": "leaf-litter", "description": "scattered yellow leaves and tyre-dust darkening near the kerb edge", "evidenceRefs": ["full-object"]}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}], "shaderNotes": ["Prefer MeshPhysicalMaterial when clearcoat, sheen, transmission, or thin-surface response is observed; otherwise use MeshStandardMaterial-compatible PBR channels.", "Generate albedo, roughness, height/normal, and AO independently; never alias albedo into roughness.", "Use normal/bump/displacement only when they map to observed surface relief.", "Use displacement geometry when the observed relief changes the close-up silhouette; texture-only relief is insufficient there.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps."], "notes": "Replace with image-derived color, roughness, noise, and edge-wear notes.", "referencePbr": {"version": "1.0", "sourceImage": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/crops/pavement.png", "extractor": "stage1_intake/extract_pbr_evidence.py", "method": "single-image pixel evidence with de-lighting estimate; not photogrammetry", "usable": true, "verdict": "pass", "confidence": 0.755, "estimatedFidelity": 0.755, "targetThreshold": 0.7, "hardLimit": "A single image cannot uniquely recover true albedo/roughness/normal/AO; maps are reference-derived estimates.", "maps": {"albedo": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/pavement/pavement_albedo.png", "url": "pavement_albedo.png", "channel": "albedo", "source": "reference-pixel-extraction"}, "roughness": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/pavement/pavement_roughness.png", "url": "pavement_roughness.png", "channel": "roughness", "source": "reference-pixel-extraction"}, "height": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/pavement/pavement_height.png", "url": "pavement_height.png", "channel": "height", "source": "reference-pixel-extraction"}, "normal": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/pavement/pavement_normal.png", "url": "pavement_normal.png", "channel": "normal", "source": "reference-pixel-extraction"}, "ao": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/pavement/pavement_ao.png", "url": "pavement_ao.png", "channel": "ao", "source": "reference-pixel-extraction"}}, "diagnostics": {"sourceWidth": 700, "sourceHeight": 90, "mapSize": 1024, "cropBBoxPixels": {"x": 0, "y": 0, "width": 700, "height": 90}, "mask": {"backgroundColor": "#A39B9A", "backgroundNoise": 88.414, "transparentPixelFraction": 0.0, "foregroundCoverage": 1.0}, "mapStats": {"valueRange": 0.3243, "heightP90Gradient": 0.05444, "roughnessBase": 0.73, "roughnessVariation": 0.093, "normalStrength": 0.22, "blurRadius": 21}, "palette": ["#9B9698", "#8E888B", "#A6A1A3", "#7A7478", "#DCD6CF"]}, "warnings": ["foreground mask is tiny; material extraction is likely unreliable", "image is not clearly isolated from background; using most pixels as material evidence", "object/background separation is weak", "single-image inverse rendering cannot prove true physical PBR; confidence is capped"]}},
    options
  );
  materialMap["glass-frit-1"] = createSculptMaterial(
    "glass-frit-1",
    {"id": "glass-frit-1", "name": "Frosted frit glass 1", "type": "standard", "shaderModel": "MeshStandardMaterial / PBR approximation", "baseColor": "#B8CDD0", "color": "#B8CDD0", "albedo": {"dominant": "#839BA2", "secondary": ["#EDF3F4", "#45555C"], "samplingNotes": "Reference-derived from foreground pixels; de-lit to reduce baked shadows/highlights.", "map": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/glass-frit-1/glass-frit-1_albedo.png", "url": "glass-frit-1_albedo.png", "channel": "albedo", "source": "reference-pixel-extraction"}}, "colorVariation": {"palette": ["#839BA2", "#697C83", "#47585D", "#253538", "#9DB3B8"], "pattern": "reference-derived pixel palette", "amplitude": 0.219, "heightCorrelation": 0.42}, "textureResolution": 1024, "textureProjection": {"mode": "uv", "repeat": [1.0, 1.0], "anisotropy": 8, "texelDensityIntent": "Preserve stable world/object-scale detail; do not stretch micro detail with component scale."}, "surfaceFrequencyBands": [{"id": "macro", "frequency": 2.0, "amplitude": 0.462, "role": "reference-derived broad albedo and height breakup"}, {"id": "meso", "frequency": 14.0, "amplitude": 0.35, "role": "reference-derived cracks, ridges, pores, grain, or leaf clusters"}, {"id": "micro", "frequency": 72.0, "amplitude": 0.14, "role": "reference-derived micro highlight breakup under grazing light"}], "roughness": {"base": 0.726, "variation": 0.159, "map": "independent-procedural-field", "localResponse": "reference-derived roughness estimate; cavities and textured zones trend rougher, bright highlights trend smoother"}, "metalness": {"base": 0.0, "variation": 0.0}, "normal": {"pattern": "derived-from-independent-height-field", "strength": 0.257, "space": "tangent"}, "bump": {"pattern": "procedural-micro-relief", "amplitude": 0.039}, "displacement": {"pattern": "none", "amplitude": 0.0, "scale": 1.0, "silhouetteAffects": false}, "ambientOcclusion": {"cavityStrength": 0.38, "contactShadowBias": 0.35, "notes": "Reference-derived cavity estimate from local height minima; verify against grazing-light screenshot."}, "wear": {"edgeWear": 0.0, "scratches": [], "chips": []}, "dirt": {"amount": {"base": 0.05}, "cavityBias": {"base": 0.1}, "color": "#2F2A22"}, "localOverrides": [{"id": "frit-pattern", "region": "frit-pattern", "description": "white diagonal-chevron frit pattern covering ~55% of each panel; clear gaps between bands", "evidenceRefs": ["full-object"]}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}], "shaderNotes": ["Prefer MeshPhysicalMaterial when clearcoat, sheen, transmission, or thin-surface response is observed; otherwise use MeshStandardMaterial-compatible PBR channels.", "Generate albedo, roughness, height/normal, and AO independently; never alias albedo into roughness.", "Use normal/bump/displacement only when they map to observed surface relief.", "Use displacement geometry when the observed relief changes the close-up silhouette; texture-only relief is insufficient there.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps."], "notes": "Frosted glass: frit pattern is an albedo/alpha mask, not geometry.", "opacity": 0.55, "transmission": 0.6, "referencePbr": {"version": "1.0", "sourceImage": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/crops/glass-frit-1.png", "extractor": "stage1_intake/extract_pbr_evidence.py", "method": "single-image pixel evidence with de-lighting estimate; not photogrammetry", "usable": true, "verdict": "pass", "confidence": 0.86, "estimatedFidelity": 0.86, "targetThreshold": 0.7, "hardLimit": "A single image cannot uniquely recover true albedo/roughness/normal/AO; maps are reference-derived estimates.", "maps": {"albedo": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/glass-frit-1/glass-frit-1_albedo.png", "url": "glass-frit-1_albedo.png", "channel": "albedo", "source": "reference-pixel-extraction"}, "roughness": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/glass-frit-1/glass-frit-1_roughness.png", "url": "glass-frit-1_roughness.png", "channel": "roughness", "source": "reference-pixel-extraction"}, "height": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/glass-frit-1/glass-frit-1_height.png", "url": "glass-frit-1_height.png", "channel": "height", "source": "reference-pixel-extraction"}, "normal": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/glass-frit-1/glass-frit-1_normal.png", "url": "glass-frit-1_normal.png", "channel": "normal", "source": "reference-pixel-extraction"}, "ao": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/glass-frit-1/glass-frit-1_ao.png", "url": "glass-frit-1_ao.png", "channel": "ao", "source": "reference-pixel-extraction"}}, "diagnostics": {"sourceWidth": 205, "sourceHeight": 255, "mapSize": 1024, "cropBBoxPixels": {"x": 0, "y": 0, "width": 205, "height": 255}, "mask": {"backgroundColor": "#525C58", "backgroundNoise": 57.463, "transparentPixelFraction": 0.0, "foregroundCoverage": 0.8233}, "mapStats": {"valueRange": 0.5207, "heightP90Gradient": 0.08604, "roughnessBase": 0.726, "roughnessVariation": 0.159, "normalStrength": 0.257, "blurRadius": 21}, "palette": ["#839BA2", "#697C83", "#47585D", "#253538", "#9DB3B8"]}, "warnings": ["single-image inverse rendering cannot prove true physical PBR; confidence is capped"]}},
    options
  );
  materialMap["glass-frit-2"] = createSculptMaterial(
    "glass-frit-2",
    {"id": "glass-frit-2", "name": "Frosted frit glass 2", "type": "standard", "shaderModel": "MeshStandardMaterial / PBR approximation", "baseColor": "#B8CDD0", "color": "#B8CDD0", "albedo": {"dominant": "#88A2AC", "secondary": ["#EDF3F4", "#45555C"], "samplingNotes": "Reference-derived from foreground pixels; de-lit to reduce baked shadows/highlights.", "map": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/glass-frit-2/glass-frit-2_albedo.png", "url": "glass-frit-2_albedo.png", "channel": "albedo", "source": "reference-pixel-extraction"}}, "colorVariation": {"palette": ["#88A2AC", "#21323F", "#768A96", "#485860", "#9D4B5F"], "pattern": "reference-derived pixel palette", "amplitude": 0.205, "heightCorrelation": 0.42}, "textureResolution": 1024, "textureProjection": {"mode": "uv", "repeat": [1.0, 1.0], "anisotropy": 8, "texelDensityIntent": "Preserve stable world/object-scale detail; do not stretch micro detail with component scale."}, "surfaceFrequencyBands": [{"id": "macro", "frequency": 2.0, "amplitude": 0.451, "role": "reference-derived broad albedo and height breakup"}, {"id": "meso", "frequency": 14.0, "amplitude": 0.35, "role": "reference-derived cracks, ridges, pores, grain, or leaf clusters"}, {"id": "micro", "frequency": 72.0, "amplitude": 0.14, "role": "reference-derived micro highlight breakup under grazing light"}], "roughness": {"base": 0.732, "variation": 0.163, "map": "independent-procedural-field", "localResponse": "reference-derived roughness estimate; cavities and textured zones trend rougher, bright highlights trend smoother"}, "metalness": {"base": 0.0, "variation": 0.0}, "normal": {"pattern": "derived-from-independent-height-field", "strength": 0.256, "space": "tangent"}, "bump": {"pattern": "procedural-micro-relief", "amplitude": 0.038}, "displacement": {"pattern": "none", "amplitude": 0.0, "scale": 1.0, "silhouetteAffects": false}, "ambientOcclusion": {"cavityStrength": 0.38, "contactShadowBias": 0.35, "notes": "Reference-derived cavity estimate from local height minima; verify against grazing-light screenshot."}, "wear": {"edgeWear": 0.0, "scratches": [], "chips": []}, "dirt": {"amount": {"base": 0.05}, "cavityBias": {"base": 0.1}, "color": "#2F2A22"}, "localOverrides": [{"id": "frit-pattern", "region": "frit-pattern", "description": "white diagonal-chevron frit pattern covering ~55% of each panel; clear gaps between bands", "evidenceRefs": ["full-object"]}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}], "shaderNotes": ["Prefer MeshPhysicalMaterial when clearcoat, sheen, transmission, or thin-surface response is observed; otherwise use MeshStandardMaterial-compatible PBR channels.", "Generate albedo, roughness, height/normal, and AO independently; never alias albedo into roughness.", "Use normal/bump/displacement only when they map to observed surface relief.", "Use displacement geometry when the observed relief changes the close-up silhouette; texture-only relief is insufficient there.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps."], "notes": "Frosted glass: frit pattern is an albedo/alpha mask, not geometry.", "opacity": 0.55, "transmission": 0.6, "referencePbr": {"version": "1.0", "sourceImage": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/crops/glass-frit-2.png", "extractor": "stage1_intake/extract_pbr_evidence.py", "method": "single-image pixel evidence with de-lighting estimate; not photogrammetry", "usable": true, "verdict": "pass", "confidence": 0.86, "estimatedFidelity": 0.86, "targetThreshold": 0.7, "hardLimit": "A single image cannot uniquely recover true albedo/roughness/normal/AO; maps are reference-derived estimates.", "maps": {"albedo": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/glass-frit-2/glass-frit-2_albedo.png", "url": "glass-frit-2_albedo.png", "channel": "albedo", "source": "reference-pixel-extraction"}, "roughness": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/glass-frit-2/glass-frit-2_roughness.png", "url": "glass-frit-2_roughness.png", "channel": "roughness", "source": "reference-pixel-extraction"}, "height": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/glass-frit-2/glass-frit-2_height.png", "url": "glass-frit-2_height.png", "channel": "height", "source": "reference-pixel-extraction"}, "normal": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/glass-frit-2/glass-frit-2_normal.png", "url": "glass-frit-2_normal.png", "channel": "normal", "source": "reference-pixel-extraction"}, "ao": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/glass-frit-2/glass-frit-2_ao.png", "url": "glass-frit-2_ao.png", "channel": "ao", "source": "reference-pixel-extraction"}}, "diagnostics": {"sourceWidth": 215, "sourceHeight": 255, "mapSize": 1024, "cropBBoxPixels": {"x": 0, "y": 0, "width": 215, "height": 255}, "mask": {"backgroundColor": "#54605D", "backgroundNoise": 87.47, "transparentPixelFraction": 0.0, "foregroundCoverage": 0.8177}, "mapStats": {"valueRange": 0.4874, "heightP90Gradient": 0.08477, "roughnessBase": 0.732, "roughnessVariation": 0.163, "normalStrength": 0.256, "blurRadius": 21}, "palette": ["#88A2AC", "#21323F", "#768A96", "#485860", "#9D4B5F"]}, "warnings": ["single-image inverse rendering cannot prove true physical PBR; confidence is capped"]}},
    options
  );
  materialMap["glass-frit-3"] = createSculptMaterial(
    "glass-frit-3",
    {"id": "glass-frit-3", "name": "Frosted frit glass 3", "type": "standard", "shaderModel": "MeshStandardMaterial / PBR approximation", "baseColor": "#B8CDD0", "color": "#B8CDD0", "albedo": {"dominant": "#8197A2", "secondary": ["#EDF3F4", "#45555C"], "samplingNotes": "Reference-derived from foreground pixels; de-lit to reduce baked shadows/highlights.", "map": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/glass-frit-3/glass-frit-3_albedo.png", "url": "glass-frit-3_albedo.png", "channel": "albedo", "source": "reference-pixel-extraction"}}, "colorVariation": {"palette": ["#8197A2", "#283842", "#505C62", "#A6BAC2", "#CA596B"], "pattern": "reference-derived pixel palette", "amplitude": 0.197, "heightCorrelation": 0.42}, "textureResolution": 1024, "textureProjection": {"mode": "uv", "repeat": [1.0, 1.0], "anisotropy": 8, "texelDensityIntent": "Preserve stable world/object-scale detail; do not stretch micro detail with component scale."}, "surfaceFrequencyBands": [{"id": "macro", "frequency": 2.0, "amplitude": 0.444, "role": "reference-derived broad albedo and height breakup"}, {"id": "meso", "frequency": 14.0, "amplitude": 0.35, "role": "reference-derived cracks, ridges, pores, grain, or leaf clusters"}, {"id": "micro", "frequency": 72.0, "amplitude": 0.14, "role": "reference-derived micro highlight breakup under grazing light"}], "roughness": {"base": 0.734, "variation": 0.184, "map": "independent-procedural-field", "localResponse": "reference-derived roughness estimate; cavities and textured zones trend rougher, bright highlights trend smoother"}, "metalness": {"base": 0.0, "variation": 0.0}, "normal": {"pattern": "derived-from-independent-height-field", "strength": 0.281, "space": "tangent"}, "bump": {"pattern": "procedural-micro-relief", "amplitude": 0.048}, "displacement": {"pattern": "none", "amplitude": 0.0, "scale": 1.0, "silhouetteAffects": false}, "ambientOcclusion": {"cavityStrength": 0.38, "contactShadowBias": 0.35, "notes": "Reference-derived cavity estimate from local height minima; verify against grazing-light screenshot."}, "wear": {"edgeWear": 0.0, "scratches": [], "chips": []}, "dirt": {"amount": {"base": 0.05}, "cavityBias": {"base": 0.1}, "color": "#2F2A22"}, "localOverrides": [{"id": "frit-pattern", "region": "frit-pattern", "description": "white diagonal-chevron frit pattern covering ~55% of each panel; clear gaps between bands", "evidenceRefs": ["full-object"]}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}, {"id": "reference-pbr-pixel-evidence", "type": "material-map-evidence", "evidenceRefs": ["full-object"], "channels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "notes": "Use generated maps as material evidence, then refine after browser screenshot comparison."}], "shaderNotes": ["Prefer MeshPhysicalMaterial when clearcoat, sheen, transmission, or thin-surface response is observed; otherwise use MeshStandardMaterial-compatible PBR channels.", "Generate albedo, roughness, height/normal, and AO independently; never alias albedo into roughness.", "Use normal/bump/displacement only when they map to observed surface relief.", "Use displacement geometry when the observed relief changes the close-up silhouette; texture-only relief is insufficient there.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps.", "Reference-derived maps are estimates from image pixels; verify with neutral, grazing, and reference-matched renders.", "Do not treat baked image shadows as final albedo; rerun extraction with a tighter material crop if highlights/shadows pollute the maps."], "notes": "Frosted glass: frit pattern is an albedo/alpha mask, not geometry.", "opacity": 0.55, "transmission": 0.6, "referencePbr": {"version": "1.0", "sourceImage": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/crops/glass-frit-3.png", "extractor": "stage1_intake/extract_pbr_evidence.py", "method": "single-image pixel evidence with de-lighting estimate; not photogrammetry", "usable": true, "verdict": "pass", "confidence": 0.86, "estimatedFidelity": 0.86, "targetThreshold": 0.7, "hardLimit": "A single image cannot uniquely recover true albedo/roughness/normal/AO; maps are reference-derived estimates.", "maps": {"albedo": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/glass-frit-3/glass-frit-3_albedo.png", "url": "glass-frit-3_albedo.png", "channel": "albedo", "source": "reference-pixel-extraction"}, "roughness": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/glass-frit-3/glass-frit-3_roughness.png", "url": "glass-frit-3_roughness.png", "channel": "roughness", "source": "reference-pixel-extraction"}, "height": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/glass-frit-3/glass-frit-3_height.png", "url": "glass-frit-3_height.png", "channel": "height", "source": "reference-pixel-extraction"}, "normal": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/glass-frit-3/glass-frit-3_normal.png", "url": "glass-frit-3_normal.png", "channel": "normal", "source": "reference-pixel-extraction"}, "ao": {"path": "/private/tmp/claude-501/s/992966613087/scratchpad/busstop-work/img2threejs-busstop/pbr/glass-frit-3/glass-frit-3_ao.png", "url": "glass-frit-3_ao.png", "channel": "ao", "source": "reference-pixel-extraction"}}, "diagnostics": {"sourceWidth": 203, "sourceHeight": 255, "mapSize": 1024, "cropBBoxPixels": {"x": 0, "y": 0, "width": 203, "height": 255}, "mask": {"backgroundColor": "#76634E", "backgroundNoise": 68.162, "transparentPixelFraction": 0.0, "foregroundCoverage": 0.8333}, "mapStats": {"valueRange": 0.4687, "heightP90Gradient": 0.10654, "roughnessBase": 0.734, "roughnessVariation": 0.184, "normalStrength": 0.281, "blurRadius": 21}, "palette": ["#8197A2", "#283842", "#505C62", "#A6BAC2", "#CA596B"]}, "warnings": ["single-image inverse rendering cannot prove true physical PBR; confidence is capped"]}},
    options
  );

  const nodes: Record<string, THREE.Object3D> = { root };
  const meshes: Record<string, THREE.Mesh> = {};
  const sockets: Record<string, THREE.Object3D> = {};
  const colliders: Record<string, unknown> = {};
  const destructionGroups: Record<string, THREE.Object3D[]> = {};

  const endpoint_root_0 = makeAttachmentEndpoint(null);
  const node_root_0 = new THREE.Group();
  node_root_0.name = "Bus Stop Shelter__pivot";
  node_root_0.scale.set(1, 1, 1);
  if (endpoint_root_0) {
    node_root_0.position.copy(endpoint_root_0.start);
    node_root_0.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_root_0.position.set(0.0, 0.025, 0.1);
    node_root_0.rotation.set(0.0, 0.0, 0.0);
  }
  node_root_0.userData.sculptComponent = {"id": "root", "name": "Bus Stop Shelter", "level": "macro", "role": "body", "importance": 1.0, "confidence": 0.5, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Root is the pavement slab the shelter stands on: a flat slab, so every child is anchored to a real part (the generator renders every node).", "geometryDescriptor": {"topologyIntent": "group root; no visible geometry of its own beyond collider proxy", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": null, "attachment": null, "dimensions": {"width": 6.0, "height": 0.05, "depth": 2.4, "units": "m", "confidence": 0.6}, "transform": {"position": [0, 0.025, 0.1], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "root", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.5}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [{"id": "root-origin", "localPosition": [0, 0, 0]}, {"id": "roof-seat", "localPosition": [0, 2.1, 0]}, {"id": "front-left-foot", "localPosition": [-1.55, 0, 0.5]}, {"id": "front-right-foot", "localPosition": [1.55, 0, 0.5]}, {"id": "back-wall-line", "localPosition": [0, 0.25, -0.5]}, {"id": "bench-seat", "localPosition": [-0.5, 0.45, -0.1]}], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Replace with sphere/capsule/compound proxy when the object shape demands it."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "root", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "base"}}, "material": "pavement", "materialLayers": ["pavement"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.9, "microRoughness": 0.5, "bumpAmplitude": 0.01, "normalPattern": "asphalt aggregate grain", "displacementPattern": "none", "occlusionPattern": "dark tyre dust near kerb", "edgeWearPattern": "worn kerb edge", "notes": "scattered yellow leaves"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(123, 126, 128, 1.0)", "secondaryAlbedo": "rgba(101, 104, 106, 1.0)", "materialClass": "stone", "materialClassConfidence": 0.6, "colorGradient": {"type": "linear", "stops": [{"position": 0, "color": "rgba(123, 126, 128, 1.0)"}, {"position": 1, "color": "rgba(101, 104, 106, 1.0)"}]}}};
  node_root_0.userData.actionProfile = {"animationRole": "root", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.5}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [{"id": "root-origin", "localPosition": [0, 0, 0]}, {"id": "roof-seat", "localPosition": [0, 2.1, 0]}, {"id": "front-left-foot", "localPosition": [-1.55, 0, 0.5]}, {"id": "front-right-foot", "localPosition": [1.55, 0, 0.5]}, {"id": "back-wall-line", "localPosition": [0, 0.25, -0.5]}, {"id": "bench-seat", "localPosition": [-0.5, 0.45, -0.1]}], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Replace with sphere/capsule/compound proxy when the object shape demands it."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "root", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "base"}};
  (nodes["root"] ?? root).add(node_root_0);
  nodes["root"] = node_root_0;
  const mesh_root_0Geometry = endpoint_root_0
    ? new THREE.CylinderGeometry(endpoint_root_0.endRadius, endpoint_root_0.baseRadius, endpoint_root_0.length, 16, 6)
    : new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
  if (!endpoint_root_0) {
    mesh_root_0Geometry.scale(6.0, 0.05, 2.4);
  }
  const mesh_root_0 = new THREE.Mesh(
    mesh_root_0Geometry,
    materialMap["pavement"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_root_0.name = "Bus Stop Shelter";
  if (endpoint_root_0) {
    mesh_root_0.position.copy(endpoint_root_0.midpoint);
    mesh_root_0.quaternion.copy(endpoint_root_0.quaternion);
  }
  mesh_root_0.castShadow = options.castShadow ?? true;
  mesh_root_0.receiveShadow = options.receiveShadow ?? true;
  mesh_root_0.userData.sculptComponent = {"id": "root", "name": "Bus Stop Shelter", "level": "macro", "role": "body", "importance": 1.0, "confidence": 0.5, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Root is the pavement slab the shelter stands on: a flat slab, so every child is anchored to a real part (the generator renders every node).", "geometryDescriptor": {"topologyIntent": "group root; no visible geometry of its own beyond collider proxy", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": null, "attachment": null, "dimensions": {"width": 6.0, "height": 0.05, "depth": 2.4, "units": "m", "confidence": 0.6}, "transform": {"position": [0, 0.025, 0.1], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "root", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.5}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [{"id": "root-origin", "localPosition": [0, 0, 0]}, {"id": "roof-seat", "localPosition": [0, 2.1, 0]}, {"id": "front-left-foot", "localPosition": [-1.55, 0, 0.5]}, {"id": "front-right-foot", "localPosition": [1.55, 0, 0.5]}, {"id": "back-wall-line", "localPosition": [0, 0.25, -0.5]}, {"id": "bench-seat", "localPosition": [-0.5, 0.45, -0.1]}], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Replace with sphere/capsule/compound proxy when the object shape demands it."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "root", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "base"}}, "material": "pavement", "materialLayers": ["pavement"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.9, "microRoughness": 0.5, "bumpAmplitude": 0.01, "normalPattern": "asphalt aggregate grain", "displacementPattern": "none", "occlusionPattern": "dark tyre dust near kerb", "edgeWearPattern": "worn kerb edge", "notes": "scattered yellow leaves"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(123, 126, 128, 1.0)", "secondaryAlbedo": "rgba(101, 104, 106, 1.0)", "materialClass": "stone", "materialClassConfidence": 0.6, "colorGradient": {"type": "linear", "stops": [{"position": 0, "color": "rgba(123, 126, 128, 1.0)"}, {"position": 1, "color": "rgba(101, 104, 106, 1.0)"}]}}};
  node_root_0.add(mesh_root_0);
  meshes["root"] = mesh_root_0;
  colliders["root"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Replace with sphere/capsule/compound proxy when the object shape demands it."};
  destructionGroups["root"] ??= [];
  destructionGroups["root"].push(node_root_0);
  const socket_root_root_origin_0 = new THREE.Object3D();
  socket_root_root_origin_0.name = "root-origin";
  socket_root_root_origin_0.position.set(0.0, 0.0, 0.0);
  socket_root_root_origin_0.rotation.set(0, 0, 0);
  socket_root_root_origin_0.userData.socket = {"id": "root-origin", "localPosition": [0, 0, 0]};
  node_root_0.add(socket_root_root_origin_0);
  sockets["root:root-origin"] = socket_root_root_origin_0;
  const socket_root_roof_seat_1 = new THREE.Object3D();
  socket_root_roof_seat_1.name = "roof-seat";
  socket_root_roof_seat_1.position.set(0.0, 2.1, 0.0);
  socket_root_roof_seat_1.rotation.set(0, 0, 0);
  socket_root_roof_seat_1.userData.socket = {"id": "roof-seat", "localPosition": [0, 2.1, 0]};
  node_root_0.add(socket_root_roof_seat_1);
  sockets["root:roof-seat"] = socket_root_roof_seat_1;
  const socket_root_front_left_foot_2 = new THREE.Object3D();
  socket_root_front_left_foot_2.name = "front-left-foot";
  socket_root_front_left_foot_2.position.set(-1.55, 0.0, 0.5);
  socket_root_front_left_foot_2.rotation.set(0, 0, 0);
  socket_root_front_left_foot_2.userData.socket = {"id": "front-left-foot", "localPosition": [-1.55, 0, 0.5]};
  node_root_0.add(socket_root_front_left_foot_2);
  sockets["root:front-left-foot"] = socket_root_front_left_foot_2;
  const socket_root_front_right_foot_3 = new THREE.Object3D();
  socket_root_front_right_foot_3.name = "front-right-foot";
  socket_root_front_right_foot_3.position.set(1.55, 0.0, 0.5);
  socket_root_front_right_foot_3.rotation.set(0, 0, 0);
  socket_root_front_right_foot_3.userData.socket = {"id": "front-right-foot", "localPosition": [1.55, 0, 0.5]};
  node_root_0.add(socket_root_front_right_foot_3);
  sockets["root:front-right-foot"] = socket_root_front_right_foot_3;
  const socket_root_back_wall_line_4 = new THREE.Object3D();
  socket_root_back_wall_line_4.name = "back-wall-line";
  socket_root_back_wall_line_4.position.set(0.0, 0.25, -0.5);
  socket_root_back_wall_line_4.rotation.set(0, 0, 0);
  socket_root_back_wall_line_4.userData.socket = {"id": "back-wall-line", "localPosition": [0, 0.25, -0.5]};
  node_root_0.add(socket_root_back_wall_line_4);
  sockets["root:back-wall-line"] = socket_root_back_wall_line_4;
  const socket_root_bench_seat_5 = new THREE.Object3D();
  socket_root_bench_seat_5.name = "bench-seat";
  socket_root_bench_seat_5.position.set(-0.5, 0.45, -0.1);
  socket_root_bench_seat_5.rotation.set(0, 0, 0);
  socket_root_bench_seat_5.userData.socket = {"id": "bench-seat", "localPosition": [-0.5, 0.45, -0.1]};
  node_root_0.add(socket_root_bench_seat_5);
  sockets["root:bench-seat"] = socket_root_bench_seat_5;

  const endpoint_roof_assembly_1 = makeAttachmentEndpoint(null);
  const node_roof_assembly_1 = new THREE.Group();
  node_roof_assembly_1.name = "Roof assembly__pivot";
  node_roof_assembly_1.scale.set(1, 1, 1);
  if (endpoint_roof_assembly_1) {
    node_roof_assembly_1.position.copy(endpoint_roof_assembly_1.start);
    node_roof_assembly_1.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_roof_assembly_1.position.set(0.0, 2.17, -0.05);
    node_roof_assembly_1.rotation.set(0.0, 0.0, 0.0);
  }
  node_roof_assembly_1.userData.sculptComponent = {"id": "roof-assembly", "name": "Roof assembly", "level": "macro", "role": "roof", "importance": 0.9, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Thin flat slab with overhang; the fascia is a separate child.", "geometryDescriptor": {"topologyIntent": "Thin flat slab with overhang; the fascia is a separate child.", "edgeTreatment": {"type": "bevel", "bevelRadius": 0.01, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": {"parentId": "root", "parentSocket": "roof-seat", "localStart": [0, 2.135, -0.05], "localEnd": [0, 2.205, -0.05], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 3.5, "height": 0.07, "depth": 1.25, "units": "m", "confidence": 0.65}, "transform": {"position": [0, 2.17, -0.05], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "roof", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "roof-assembly", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "roof-teal"}}, "material": "roof-teal", "materialLayers": ["roof-teal"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.45, "microRoughness": 0.2, "bumpAmplitude": 0.01, "normalPattern": "fine powder-coat orange-peel", "displacementPattern": "none", "occlusionPattern": "dark crease where roof meets fascia", "edgeWearPattern": "paint thinning along front lip", "notes": "rain streaks running down from the lip"}, "evidenceRefs": ["full-object"], "details": ["flat shallow roof", "cream fascia band"], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(94, 127, 120, 1.0)", "secondaryAlbedo": "rgba(74, 102, 96, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(94, 127, 120, 1.0)"}, {"position": 1.0, "color": "rgba(74, 102, 96, 1.0)"}]}}};
  node_roof_assembly_1.userData.actionProfile = {"animationRole": "roof", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "roof-assembly", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "roof-teal"}};
  (nodes["root"] ?? root).add(node_roof_assembly_1);
  nodes["roof-assembly"] = node_roof_assembly_1;
  const mesh_roof_assembly_1Geometry = endpoint_roof_assembly_1
    ? new THREE.CylinderGeometry(endpoint_roof_assembly_1.endRadius, endpoint_roof_assembly_1.baseRadius, endpoint_roof_assembly_1.length, 16, 6)
    : new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
  if (!endpoint_roof_assembly_1) {
    mesh_roof_assembly_1Geometry.scale(3.5, 0.07, 1.25);
  }
  const mesh_roof_assembly_1 = new THREE.Mesh(
    mesh_roof_assembly_1Geometry,
    materialMap["roof-teal"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_roof_assembly_1.name = "Roof assembly";
  if (endpoint_roof_assembly_1) {
    mesh_roof_assembly_1.position.copy(endpoint_roof_assembly_1.midpoint);
    mesh_roof_assembly_1.quaternion.copy(endpoint_roof_assembly_1.quaternion);
  }
  mesh_roof_assembly_1.castShadow = options.castShadow ?? true;
  mesh_roof_assembly_1.receiveShadow = options.receiveShadow ?? true;
  mesh_roof_assembly_1.userData.sculptComponent = {"id": "roof-assembly", "name": "Roof assembly", "level": "macro", "role": "roof", "importance": 0.9, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Thin flat slab with overhang; the fascia is a separate child.", "geometryDescriptor": {"topologyIntent": "Thin flat slab with overhang; the fascia is a separate child.", "edgeTreatment": {"type": "bevel", "bevelRadius": 0.01, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": {"parentId": "root", "parentSocket": "roof-seat", "localStart": [0, 2.135, -0.05], "localEnd": [0, 2.205, -0.05], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 3.5, "height": 0.07, "depth": 1.25, "units": "m", "confidence": 0.65}, "transform": {"position": [0, 2.17, -0.05], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "roof", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "roof-assembly", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "roof-teal"}}, "material": "roof-teal", "materialLayers": ["roof-teal"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.45, "microRoughness": 0.2, "bumpAmplitude": 0.01, "normalPattern": "fine powder-coat orange-peel", "displacementPattern": "none", "occlusionPattern": "dark crease where roof meets fascia", "edgeWearPattern": "paint thinning along front lip", "notes": "rain streaks running down from the lip"}, "evidenceRefs": ["full-object"], "details": ["flat shallow roof", "cream fascia band"], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(94, 127, 120, 1.0)", "secondaryAlbedo": "rgba(74, 102, 96, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(94, 127, 120, 1.0)"}, {"position": 1.0, "color": "rgba(74, 102, 96, 1.0)"}]}}};
  node_roof_assembly_1.add(mesh_roof_assembly_1);
  meshes["roof-assembly"] = mesh_roof_assembly_1;
  colliders["roof-assembly"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."};
  destructionGroups["roof-assembly"] ??= [];
  destructionGroups["roof-assembly"].push(node_roof_assembly_1);

  const endpoint_post_frame_2 = makeAttachmentEndpoint(null);
  const node_post_frame_2 = new THREE.Group();
  node_post_frame_2.name = "Front sill rail__pivot";
  node_post_frame_2.scale.set(1, 1, 1);
  if (endpoint_post_frame_2) {
    node_post_frame_2.position.copy(endpoint_post_frame_2.start);
    node_post_frame_2.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_post_frame_2.position.set(0.0, 0.275, 0.4);
    node_post_frame_2.rotation.set(0.0, 0.0, 0.0);
  }
  node_post_frame_2.userData.sculptComponent = {"id": "post-frame", "name": "Front sill rail", "level": "macro", "role": "structure", "importance": 0.9, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Front sill rail tying the posts together; posts and mullions hang from it.", "geometryDescriptor": {"topologyIntent": "Front sill rail tying the posts together; posts and mullions hang from it.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": {"parentId": "root", "parentSocket": "root-origin", "localStart": [-1.6, 0.275, 0.4], "localEnd": [1.6, 0.275, 0.4], "contactType": "embed", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 3.2, "height": 0.1, "depth": 0.12, "units": "m", "confidence": 0.65}, "transform": {"position": [0, 0.275, 0.4], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "structure", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "post-frame", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}}, "material": "post-cream", "materialLayers": ["post-cream"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.5, "microRoughness": 0.2, "bumpAmplitude": 0.008, "normalPattern": "smooth powder-coat with faint orange-peel", "displacementPattern": "none", "occlusionPattern": "grime band on lower 20 cm", "edgeWearPattern": "chipped edges at post feet", "notes": "scuffs where people lean"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(230, 223, 200, 1.0)", "secondaryAlbedo": "rgba(207, 199, 172, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(230, 223, 200, 1.0)"}, {"position": 1.0, "color": "rgba(207, 199, 172, 1.0)"}]}}};
  node_post_frame_2.userData.actionProfile = {"animationRole": "structure", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "post-frame", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}};
  (nodes["root"] ?? root).add(node_post_frame_2);
  nodes["post-frame"] = node_post_frame_2;
  const mesh_post_frame_2Geometry = endpoint_post_frame_2
    ? new THREE.CylinderGeometry(endpoint_post_frame_2.endRadius, endpoint_post_frame_2.baseRadius, endpoint_post_frame_2.length, 16, 6)
    : new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
  if (!endpoint_post_frame_2) {
    mesh_post_frame_2Geometry.scale(3.2, 0.1, 0.12);
  }
  const mesh_post_frame_2 = new THREE.Mesh(
    mesh_post_frame_2Geometry,
    materialMap["post-cream"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_post_frame_2.name = "Front sill rail";
  if (endpoint_post_frame_2) {
    mesh_post_frame_2.position.copy(endpoint_post_frame_2.midpoint);
    mesh_post_frame_2.quaternion.copy(endpoint_post_frame_2.quaternion);
  }
  mesh_post_frame_2.castShadow = options.castShadow ?? true;
  mesh_post_frame_2.receiveShadow = options.receiveShadow ?? true;
  mesh_post_frame_2.userData.sculptComponent = {"id": "post-frame", "name": "Front sill rail", "level": "macro", "role": "structure", "importance": 0.9, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Front sill rail tying the posts together; posts and mullions hang from it.", "geometryDescriptor": {"topologyIntent": "Front sill rail tying the posts together; posts and mullions hang from it.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": {"parentId": "root", "parentSocket": "root-origin", "localStart": [-1.6, 0.275, 0.4], "localEnd": [1.6, 0.275, 0.4], "contactType": "embed", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 3.2, "height": 0.1, "depth": 0.12, "units": "m", "confidence": 0.65}, "transform": {"position": [0, 0.275, 0.4], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "structure", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "post-frame", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}}, "material": "post-cream", "materialLayers": ["post-cream"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.5, "microRoughness": 0.2, "bumpAmplitude": 0.008, "normalPattern": "smooth powder-coat with faint orange-peel", "displacementPattern": "none", "occlusionPattern": "grime band on lower 20 cm", "edgeWearPattern": "chipped edges at post feet", "notes": "scuffs where people lean"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(230, 223, 200, 1.0)", "secondaryAlbedo": "rgba(207, 199, 172, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(230, 223, 200, 1.0)"}, {"position": 1.0, "color": "rgba(207, 199, 172, 1.0)"}]}}};
  node_post_frame_2.add(mesh_post_frame_2);
  meshes["post-frame"] = mesh_post_frame_2;
  colliders["post-frame"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."};
  destructionGroups["post-frame"] ??= [];
  destructionGroups["post-frame"].push(node_post_frame_2);

  const endpoint_glass_back_2_3 = makeAttachmentEndpoint(null);
  const node_glass_back_2_3 = new THREE.Group();
  node_glass_back_2_3.name = "Centre back glass panel__pivot";
  node_glass_back_2_3.scale.set(1, 1, 1);
  if (endpoint_glass_back_2_3) {
    node_glass_back_2_3.position.copy(endpoint_glass_back_2_3.start);
    node_glass_back_2_3.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_glass_back_2_3.position.set(0.0, 1.055, -0.6);
    node_glass_back_2_3.rotation.set(0.0, 0.0, 0.0);
  }
  node_glass_back_2_3.userData.sculptComponent = {"id": "glass-back-2", "name": "Centre back glass panel", "level": "macro", "role": "enclosure", "importance": 0.9, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Each glass pane is a separate thin sheet held in the frame; the frit pattern lives in the material, not in geometry.", "geometryDescriptor": {"topologyIntent": "Each glass pane is a separate thin sheet held in the frame; the frit pattern lives in the material, not in geometry.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": {"parentId": "root", "parentSocket": "back-wall-line", "localStart": [-0.5, 0.225, -0.6], "localEnd": [0.5, 1.885, -0.6], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 1.0, "height": 1.66, "depth": 0.012, "units": "m", "confidence": 0.65}, "transform": {"position": [0, 1.055, -0.6], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "enclosure", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "glass-back-2", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "glass-frit-2"}}, "material": "glass-frit-2", "materialLayers": ["glass-frit-2"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "frit-chevrons-2", "type": "surface-pattern", "description": "white diagonal-chevron frit bands, alpha mask in material"}], "surfaceDetail": {"macroRoughness": 0.25, "microRoughness": 0.1, "bumpAmplitude": 0.002, "normalPattern": "almost flat with faint dust specks", "displacementPattern": "none", "occlusionPattern": "darker contact line at frame rebate", "edgeWearPattern": "none", "notes": "frit pattern is an albedo mask; dust film lowers clarity near the bottom"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(184, 205, 208, 1.0)", "secondaryAlbedo": "rgba(237, 243, 244, 1.0)", "materialClass": "glass", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(169, 192, 196, 1.0)"}, {"position": 1.0, "color": "rgba(237, 243, 244, 1.0)"}]}}};
  node_glass_back_2_3.userData.actionProfile = {"animationRole": "enclosure", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "glass-back-2", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "glass-frit-2"}};
  (nodes["root"] ?? root).add(node_glass_back_2_3);
  nodes["glass-back-2"] = node_glass_back_2_3;
  const mesh_glass_back_2_3Geometry = endpoint_glass_back_2_3
    ? new THREE.CylinderGeometry(endpoint_glass_back_2_3.endRadius, endpoint_glass_back_2_3.baseRadius, endpoint_glass_back_2_3.length, 16, 6)
    : new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
  if (!endpoint_glass_back_2_3) {
    mesh_glass_back_2_3Geometry.scale(1.0, 1.66, 0.012);
  }
  const mesh_glass_back_2_3 = new THREE.Mesh(
    mesh_glass_back_2_3Geometry,
    materialMap["glass-frit-2"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_glass_back_2_3.name = "Centre back glass panel";
  if (endpoint_glass_back_2_3) {
    mesh_glass_back_2_3.position.copy(endpoint_glass_back_2_3.midpoint);
    mesh_glass_back_2_3.quaternion.copy(endpoint_glass_back_2_3.quaternion);
  }
  mesh_glass_back_2_3.castShadow = options.castShadow ?? true;
  mesh_glass_back_2_3.receiveShadow = options.receiveShadow ?? true;
  mesh_glass_back_2_3.userData.sculptComponent = {"id": "glass-back-2", "name": "Centre back glass panel", "level": "macro", "role": "enclosure", "importance": 0.9, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Each glass pane is a separate thin sheet held in the frame; the frit pattern lives in the material, not in geometry.", "geometryDescriptor": {"topologyIntent": "Each glass pane is a separate thin sheet held in the frame; the frit pattern lives in the material, not in geometry.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": {"parentId": "root", "parentSocket": "back-wall-line", "localStart": [-0.5, 0.225, -0.6], "localEnd": [0.5, 1.885, -0.6], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 1.0, "height": 1.66, "depth": 0.012, "units": "m", "confidence": 0.65}, "transform": {"position": [0, 1.055, -0.6], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "enclosure", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "glass-back-2", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "glass-frit-2"}}, "material": "glass-frit-2", "materialLayers": ["glass-frit-2"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "frit-chevrons-2", "type": "surface-pattern", "description": "white diagonal-chevron frit bands, alpha mask in material"}], "surfaceDetail": {"macroRoughness": 0.25, "microRoughness": 0.1, "bumpAmplitude": 0.002, "normalPattern": "almost flat with faint dust specks", "displacementPattern": "none", "occlusionPattern": "darker contact line at frame rebate", "edgeWearPattern": "none", "notes": "frit pattern is an albedo mask; dust film lowers clarity near the bottom"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(184, 205, 208, 1.0)", "secondaryAlbedo": "rgba(237, 243, 244, 1.0)", "materialClass": "glass", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(169, 192, 196, 1.0)"}, {"position": 1.0, "color": "rgba(237, 243, 244, 1.0)"}]}}};
  node_glass_back_2_3.add(mesh_glass_back_2_3);
  meshes["glass-back-2"] = mesh_glass_back_2_3;
  colliders["glass-back-2"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."};
  destructionGroups["glass-back-2"] ??= [];
  destructionGroups["glass-back-2"].push(node_glass_back_2_3);

  const endpoint_bench_4 = makeAttachmentEndpoint(null);
  const node_bench_4 = new THREE.Group();
  node_bench_4.name = "Bench cross rail__pivot";
  node_bench_4.scale.set(1, 1, 1);
  if (endpoint_bench_4) {
    node_bench_4.position.copy(endpoint_bench_4.start);
    node_bench_4.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_bench_4.position.set(-0.54, 0.335, -0.3);
    node_bench_4.rotation.set(0.0, 0.0, 0.0);
  }
  node_bench_4.userData.sculptComponent = {"id": "bench", "name": "Bench cross rail", "level": "macro", "role": "seat", "importance": 0.8, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Cream cross rail carrying the slats and brackets.", "geometryDescriptor": {"topologyIntent": "Cream cross rail carrying the slats and brackets.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": {"parentId": "root", "parentSocket": "bench-seat", "localStart": [-1.6, 0.375, -0.55], "localEnd": [0.5, 0.875, -0.15], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 2.1, "height": 0.04, "depth": 0.06, "units": "m", "confidence": 0.65}, "transform": {"position": [-0.54, 0.335, -0.3], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}}, "material": "post-cream", "materialLayers": ["post-cream"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.5, "microRoughness": 0.2, "bumpAmplitude": 0.008, "normalPattern": "smooth powder-coat with faint orange-peel", "displacementPattern": "none", "occlusionPattern": "grime band on lower 20 cm", "edgeWearPattern": "chipped edges at post feet", "notes": "scuffs where people lean"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(230, 223, 200, 1.0)", "secondaryAlbedo": "rgba(207, 199, 172, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(230, 223, 200, 1.0)"}, {"position": 1.0, "color": "rgba(207, 199, 172, 1.0)"}]}}};
  node_bench_4.userData.actionProfile = {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}};
  (nodes["root"] ?? root).add(node_bench_4);
  nodes["bench"] = node_bench_4;
  const mesh_bench_4Geometry = endpoint_bench_4
    ? new THREE.CylinderGeometry(endpoint_bench_4.endRadius, endpoint_bench_4.baseRadius, endpoint_bench_4.length, 16, 6)
    : new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
  if (!endpoint_bench_4) {
    mesh_bench_4Geometry.scale(2.1, 0.04, 0.06);
  }
  const mesh_bench_4 = new THREE.Mesh(
    mesh_bench_4Geometry,
    materialMap["post-cream"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_bench_4.name = "Bench cross rail";
  if (endpoint_bench_4) {
    mesh_bench_4.position.copy(endpoint_bench_4.midpoint);
    mesh_bench_4.quaternion.copy(endpoint_bench_4.quaternion);
  }
  mesh_bench_4.castShadow = options.castShadow ?? true;
  mesh_bench_4.receiveShadow = options.receiveShadow ?? true;
  mesh_bench_4.userData.sculptComponent = {"id": "bench", "name": "Bench cross rail", "level": "macro", "role": "seat", "importance": 0.8, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Cream cross rail carrying the slats and brackets.", "geometryDescriptor": {"topologyIntent": "Cream cross rail carrying the slats and brackets.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": {"parentId": "root", "parentSocket": "bench-seat", "localStart": [-1.6, 0.375, -0.55], "localEnd": [0.5, 0.875, -0.15], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 2.1, "height": 0.04, "depth": 0.06, "units": "m", "confidence": 0.65}, "transform": {"position": [-0.54, 0.335, -0.3], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}}, "material": "post-cream", "materialLayers": ["post-cream"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.5, "microRoughness": 0.2, "bumpAmplitude": 0.008, "normalPattern": "smooth powder-coat with faint orange-peel", "displacementPattern": "none", "occlusionPattern": "grime band on lower 20 cm", "edgeWearPattern": "chipped edges at post feet", "notes": "scuffs where people lean"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(230, 223, 200, 1.0)", "secondaryAlbedo": "rgba(207, 199, 172, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(230, 223, 200, 1.0)"}, {"position": 1.0, "color": "rgba(207, 199, 172, 1.0)"}]}}};
  node_bench_4.add(mesh_bench_4);
  meshes["bench"] = mesh_bench_4;
  colliders["bench"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."};
  destructionGroups["bench"] ??= [];
  destructionGroups["bench"].push(node_bench_4);

  const attachment_stop_pole_5 = {"parentId": "root", "parentSocket": "root-origin", "localStart": [-2.05, -0.025, 0.45], "localEnd": [-2.05, 2.275, 0.45], "contactType": "embed", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]};
  const endpoint_stop_pole_5 = makeAttachmentEndpoint(attachment_stop_pole_5);
  const node_stop_pole_5 = new THREE.Group();
  node_stop_pole_5.name = "Bus stop pole__pivot";
  node_stop_pole_5.scale.set(1, 1, 1);
  if (endpoint_stop_pole_5) {
    node_stop_pole_5.position.copy(endpoint_stop_pole_5.start);
    node_stop_pole_5.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_stop_pole_5.position.set(-2.05, 1.125, 0.45);
    node_stop_pole_5.rotation.set(0.0, 0.0, 0.0);
  }
  node_stop_pole_5.userData.sculptComponent = {"id": "stop-pole", "name": "Bus stop pole", "level": "macro", "role": "signage", "importance": 0.7, "confidence": 0.7, "primitive": "cylinder", "topologyClass": "assembled-solid", "topologyRationale": "Round-section pole, tube-like but straight: cylinder primitive.", "geometryDescriptor": {"topologyIntent": "Round-section pole, tube-like but straight: cylinder primitive.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": {"parentId": "root", "parentSocket": "root-origin", "localStart": [-2.05, -0.025, 0.45], "localEnd": [-2.05, 2.275, 0.45], "contactType": "embed", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.08, "height": 2.3, "depth": 0.08, "units": "m", "confidence": 0.65}, "transform": {"position": [-2.05, 1.125, 0.45], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "signage", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "stop-pole", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "pole-grey"}}, "material": "pole-grey", "materialLayers": ["pole-grey"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.5, "microRoughness": 0.2, "bumpAmplitude": 0.004, "normalPattern": "smooth painted tube", "displacementPattern": "none", "occlusionPattern": "darker where plate clamps", "edgeWearPattern": "scuffs below 1.2 m", "notes": "vertical scratches"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(127, 139, 147, 1.0)", "secondaryAlbedo": "rgba(105, 116, 123, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(127, 139, 147, 1.0)"}, {"position": 1.0, "color": "rgba(105, 116, 123, 1.0)"}]}}};
  node_stop_pole_5.userData.actionProfile = {"animationRole": "signage", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "stop-pole", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "pole-grey"}};
  (nodes["root"] ?? root).add(node_stop_pole_5);
  nodes["stop-pole"] = node_stop_pole_5;
  const mesh_stop_pole_5Geometry = endpoint_stop_pole_5
    ? new THREE.CylinderGeometry(endpoint_stop_pole_5.endRadius, endpoint_stop_pole_5.baseRadius, endpoint_stop_pole_5.length, 16, 6)
    : new THREE.CylinderGeometry(0.5, 0.5, 1, 24, 8);
  if (!endpoint_stop_pole_5) {
    mesh_stop_pole_5Geometry.scale(0.08, 2.3, 0.08);
  }
  const mesh_stop_pole_5 = new THREE.Mesh(
    mesh_stop_pole_5Geometry,
    materialMap["pole-grey"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_stop_pole_5.name = "Bus stop pole";
  if (endpoint_stop_pole_5) {
    mesh_stop_pole_5.position.copy(endpoint_stop_pole_5.midpoint);
    mesh_stop_pole_5.quaternion.copy(endpoint_stop_pole_5.quaternion);
  }
  mesh_stop_pole_5.castShadow = options.castShadow ?? true;
  mesh_stop_pole_5.receiveShadow = options.receiveShadow ?? true;
  mesh_stop_pole_5.userData.sculptComponent = {"id": "stop-pole", "name": "Bus stop pole", "level": "macro", "role": "signage", "importance": 0.7, "confidence": 0.7, "primitive": "cylinder", "topologyClass": "assembled-solid", "topologyRationale": "Round-section pole, tube-like but straight: cylinder primitive.", "geometryDescriptor": {"topologyIntent": "Round-section pole, tube-like but straight: cylinder primitive.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": {"parentId": "root", "parentSocket": "root-origin", "localStart": [-2.05, -0.025, 0.45], "localEnd": [-2.05, 2.275, 0.45], "contactType": "embed", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.08, "height": 2.3, "depth": 0.08, "units": "m", "confidence": 0.65}, "transform": {"position": [-2.05, 1.125, 0.45], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "signage", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "stop-pole", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "pole-grey"}}, "material": "pole-grey", "materialLayers": ["pole-grey"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.5, "microRoughness": 0.2, "bumpAmplitude": 0.004, "normalPattern": "smooth painted tube", "displacementPattern": "none", "occlusionPattern": "darker where plate clamps", "edgeWearPattern": "scuffs below 1.2 m", "notes": "vertical scratches"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(127, 139, 147, 1.0)", "secondaryAlbedo": "rgba(105, 116, 123, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(127, 139, 147, 1.0)"}, {"position": 1.0, "color": "rgba(105, 116, 123, 1.0)"}]}}};
  node_stop_pole_5.add(mesh_stop_pole_5);
  meshes["stop-pole"] = mesh_stop_pole_5;
  colliders["stop-pole"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."};
  destructionGroups["stop-pole"] ??= [];
  destructionGroups["stop-pole"].push(node_stop_pole_5);

  const endpoint_roof_fascia_6 = makeAttachmentEndpoint(null);
  const node_roof_fascia_6 = new THREE.Group();
  node_roof_fascia_6.name = "Front fascia band__pivot";
  node_roof_fascia_6.scale.set(1, 1, 1);
  if (endpoint_roof_fascia_6) {
    node_roof_fascia_6.position.copy(endpoint_roof_fascia_6.start);
    node_roof_fascia_6.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_roof_fascia_6.position.set(0.0, -0.165, 0.5);
    node_roof_fascia_6.rotation.set(0.0, 0.0, 0.0);
  }
  node_roof_fascia_6.userData.sculptComponent = {"id": "roof-fascia", "name": "Front fascia band", "level": "meso", "role": "trim", "importance": 0.7, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Flat rectangular trim band under the roof lip.", "geometryDescriptor": {"topologyIntent": "Flat rectangular trim band under the roof lip.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "roof-assembly", "attachment": {"parentId": "roof-assembly", "parentSocket": "roof-seat", "localStart": [-1.6, -0.275, 0.48], "localEnd": [1.6, -0.055, 0.52], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 3.2, "height": 0.22, "depth": 0.04, "units": "m", "confidence": 0.65}, "transform": {"position": [0, -0.165, 0.5], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "trim", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "roof-fascia", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}}, "material": "post-cream", "materialLayers": ["post-cream"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "fascia-stickers", "type": "decal", "description": "two small rectangular logo stickers on fascia"}], "surfaceDetail": {"macroRoughness": 0.5, "microRoughness": 0.2, "bumpAmplitude": 0.008, "normalPattern": "smooth powder-coat with faint orange-peel", "displacementPattern": "none", "occlusionPattern": "grime band on lower 20 cm", "edgeWearPattern": "chipped edges at post feet", "notes": "scuffs where people lean"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(230, 223, 200, 1.0)", "secondaryAlbedo": "rgba(207, 199, 172, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(230, 223, 200, 1.0)"}, {"position": 1.0, "color": "rgba(207, 199, 172, 1.0)"}]}}};
  node_roof_fascia_6.userData.actionProfile = {"animationRole": "trim", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "roof-fascia", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}};
  (nodes["roof-assembly"] ?? root).add(node_roof_fascia_6);
  nodes["roof-fascia"] = node_roof_fascia_6;
  const mesh_roof_fascia_6Geometry = endpoint_roof_fascia_6
    ? new THREE.CylinderGeometry(endpoint_roof_fascia_6.endRadius, endpoint_roof_fascia_6.baseRadius, endpoint_roof_fascia_6.length, 16, 6)
    : new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
  if (!endpoint_roof_fascia_6) {
    mesh_roof_fascia_6Geometry.scale(3.2, 0.22, 0.04);
  }
  const mesh_roof_fascia_6 = new THREE.Mesh(
    mesh_roof_fascia_6Geometry,
    materialMap["post-cream"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_roof_fascia_6.name = "Front fascia band";
  if (endpoint_roof_fascia_6) {
    mesh_roof_fascia_6.position.copy(endpoint_roof_fascia_6.midpoint);
    mesh_roof_fascia_6.quaternion.copy(endpoint_roof_fascia_6.quaternion);
  }
  mesh_roof_fascia_6.castShadow = options.castShadow ?? true;
  mesh_roof_fascia_6.receiveShadow = options.receiveShadow ?? true;
  mesh_roof_fascia_6.userData.sculptComponent = {"id": "roof-fascia", "name": "Front fascia band", "level": "meso", "role": "trim", "importance": 0.7, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Flat rectangular trim band under the roof lip.", "geometryDescriptor": {"topologyIntent": "Flat rectangular trim band under the roof lip.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "roof-assembly", "attachment": {"parentId": "roof-assembly", "parentSocket": "roof-seat", "localStart": [-1.6, -0.275, 0.48], "localEnd": [1.6, -0.055, 0.52], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 3.2, "height": 0.22, "depth": 0.04, "units": "m", "confidence": 0.65}, "transform": {"position": [0, -0.165, 0.5], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "trim", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "roof-fascia", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}}, "material": "post-cream", "materialLayers": ["post-cream"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "fascia-stickers", "type": "decal", "description": "two small rectangular logo stickers on fascia"}], "surfaceDetail": {"macroRoughness": 0.5, "microRoughness": 0.2, "bumpAmplitude": 0.008, "normalPattern": "smooth powder-coat with faint orange-peel", "displacementPattern": "none", "occlusionPattern": "grime band on lower 20 cm", "edgeWearPattern": "chipped edges at post feet", "notes": "scuffs where people lean"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(230, 223, 200, 1.0)", "secondaryAlbedo": "rgba(207, 199, 172, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(230, 223, 200, 1.0)"}, {"position": 1.0, "color": "rgba(207, 199, 172, 1.0)"}]}}};
  node_roof_fascia_6.add(mesh_roof_fascia_6);
  meshes["roof-fascia"] = mesh_roof_fascia_6;
  colliders["roof-fascia"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."};
  destructionGroups["roof-fascia"] ??= [];
  destructionGroups["roof-fascia"].push(node_roof_fascia_6);

  const endpoint_post_left_7 = makeAttachmentEndpoint(null);
  const node_post_left_7 = new THREE.Group();
  node_post_left_7.name = "Front post (left)__pivot";
  node_post_left_7.scale.set(1, 1, 1);
  if (endpoint_post_left_7) {
    node_post_left_7.position.copy(endpoint_post_left_7.start);
    node_post_left_7.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_post_left_7.position.set(-1.55, 0.75, 0.0);
    node_post_left_7.rotation.set(0.0, 0.0, 0.0);
  }
  node_post_left_7.userData.sculptComponent = {"id": "post-left", "name": "Front post (left)", "level": "meso", "role": "structure", "importance": 0.8, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Square-section post.", "geometryDescriptor": {"topologyIntent": "Square-section post.", "edgeTreatment": {"type": "bevel", "bevelRadius": 0.008, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "post-frame", "attachment": {"parentId": "post-frame", "parentSocket": "front-left-foot", "localStart": [-1.55, -0.3, 0.0], "localEnd": [-1.55, 1.8, 0.0], "contactType": "embed", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.1, "height": 2.1, "depth": 0.14, "units": "m", "confidence": 0.65}, "transform": {"position": [-1.55, 0.75, 0.0], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "structure", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "post-left", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}}, "material": "post-cream", "materialLayers": ["post-cream"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.5, "microRoughness": 0.2, "bumpAmplitude": 0.008, "normalPattern": "smooth powder-coat with faint orange-peel", "displacementPattern": "none", "occlusionPattern": "grime band on lower 20 cm", "edgeWearPattern": "chipped edges at post feet", "notes": "scuffs where people lean"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(230, 223, 200, 1.0)", "secondaryAlbedo": "rgba(207, 199, 172, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(230, 223, 200, 1.0)"}, {"position": 1.0, "color": "rgba(207, 199, 172, 1.0)"}]}}};
  node_post_left_7.userData.actionProfile = {"animationRole": "structure", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "post-left", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}};
  (nodes["post-frame"] ?? root).add(node_post_left_7);
  nodes["post-left"] = node_post_left_7;
  const mesh_post_left_7Geometry = endpoint_post_left_7
    ? new THREE.CylinderGeometry(endpoint_post_left_7.endRadius, endpoint_post_left_7.baseRadius, endpoint_post_left_7.length, 16, 6)
    : new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
  if (!endpoint_post_left_7) {
    mesh_post_left_7Geometry.scale(0.1, 2.1, 0.14);
  }
  const mesh_post_left_7 = new THREE.Mesh(
    mesh_post_left_7Geometry,
    materialMap["post-cream"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_post_left_7.name = "Front post (left)";
  if (endpoint_post_left_7) {
    mesh_post_left_7.position.copy(endpoint_post_left_7.midpoint);
    mesh_post_left_7.quaternion.copy(endpoint_post_left_7.quaternion);
  }
  mesh_post_left_7.castShadow = options.castShadow ?? true;
  mesh_post_left_7.receiveShadow = options.receiveShadow ?? true;
  mesh_post_left_7.userData.sculptComponent = {"id": "post-left", "name": "Front post (left)", "level": "meso", "role": "structure", "importance": 0.8, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Square-section post.", "geometryDescriptor": {"topologyIntent": "Square-section post.", "edgeTreatment": {"type": "bevel", "bevelRadius": 0.008, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "post-frame", "attachment": {"parentId": "post-frame", "parentSocket": "front-left-foot", "localStart": [-1.55, -0.3, 0.0], "localEnd": [-1.55, 1.8, 0.0], "contactType": "embed", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.1, "height": 2.1, "depth": 0.14, "units": "m", "confidence": 0.65}, "transform": {"position": [-1.55, 0.75, 0.0], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "structure", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "post-left", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}}, "material": "post-cream", "materialLayers": ["post-cream"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.5, "microRoughness": 0.2, "bumpAmplitude": 0.008, "normalPattern": "smooth powder-coat with faint orange-peel", "displacementPattern": "none", "occlusionPattern": "grime band on lower 20 cm", "edgeWearPattern": "chipped edges at post feet", "notes": "scuffs where people lean"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(230, 223, 200, 1.0)", "secondaryAlbedo": "rgba(207, 199, 172, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(230, 223, 200, 1.0)"}, {"position": 1.0, "color": "rgba(207, 199, 172, 1.0)"}]}}};
  node_post_left_7.add(mesh_post_left_7);
  meshes["post-left"] = mesh_post_left_7;
  colliders["post-left"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."};
  destructionGroups["post-left"] ??= [];
  destructionGroups["post-left"].push(node_post_left_7);

  const endpoint_post_right_8 = makeAttachmentEndpoint(null);
  const node_post_right_8 = new THREE.Group();
  node_post_right_8.name = "Front post (right)__pivot";
  node_post_right_8.scale.set(1, 1, 1);
  if (endpoint_post_right_8) {
    node_post_right_8.position.copy(endpoint_post_right_8.start);
    node_post_right_8.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_post_right_8.position.set(1.55, 0.75, 0.0);
    node_post_right_8.rotation.set(0.0, 0.0, 0.0);
  }
  node_post_right_8.userData.sculptComponent = {"id": "post-right", "name": "Front post (right)", "level": "meso", "role": "structure", "importance": 0.8, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Square-section post.", "geometryDescriptor": {"topologyIntent": "Square-section post.", "edgeTreatment": {"type": "bevel", "bevelRadius": 0.008, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "post-frame", "attachment": {"parentId": "post-frame", "parentSocket": "front-right-foot", "localStart": [1.55, -0.3, 0.0], "localEnd": [1.55, 1.8, 0.0], "contactType": "embed", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.16, "height": 2.1, "depth": 0.24, "units": "m", "confidence": 0.65}, "transform": {"position": [1.55, 0.75, 0.0], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "structure", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "post-right", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}}, "material": "post-cream", "materialLayers": ["post-cream"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "right-post-fin", "type": "geometry", "description": "deeper flat cream strip at the right front post that also frames the side glass pane"}], "surfaceDetail": {"macroRoughness": 0.5, "microRoughness": 0.2, "bumpAmplitude": 0.008, "normalPattern": "smooth powder-coat with faint orange-peel", "displacementPattern": "none", "occlusionPattern": "grime band on lower 20 cm", "edgeWearPattern": "chipped edges at post feet", "notes": "scuffs where people lean"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "form", "colorMaterialRecipe": {"dominantAlbedo": "rgba(230, 223, 200, 1.0)", "secondaryAlbedo": "rgba(207, 199, 172, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(230, 223, 200, 1.0)"}, {"position": 1.0, "color": "rgba(207, 199, 172, 1.0)"}]}}};
  node_post_right_8.userData.actionProfile = {"animationRole": "structure", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "post-right", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}};
  (nodes["post-frame"] ?? root).add(node_post_right_8);
  nodes["post-right"] = node_post_right_8;
  const mesh_post_right_8Geometry = endpoint_post_right_8
    ? new THREE.CylinderGeometry(endpoint_post_right_8.endRadius, endpoint_post_right_8.baseRadius, endpoint_post_right_8.length, 16, 6)
    : new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
  if (!endpoint_post_right_8) {
    mesh_post_right_8Geometry.scale(0.16, 2.1, 0.24);
  }
  const mesh_post_right_8 = new THREE.Mesh(
    mesh_post_right_8Geometry,
    materialMap["post-cream"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_post_right_8.name = "Front post (right)";
  if (endpoint_post_right_8) {
    mesh_post_right_8.position.copy(endpoint_post_right_8.midpoint);
    mesh_post_right_8.quaternion.copy(endpoint_post_right_8.quaternion);
  }
  mesh_post_right_8.castShadow = options.castShadow ?? true;
  mesh_post_right_8.receiveShadow = options.receiveShadow ?? true;
  mesh_post_right_8.userData.sculptComponent = {"id": "post-right", "name": "Front post (right)", "level": "meso", "role": "structure", "importance": 0.8, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Square-section post.", "geometryDescriptor": {"topologyIntent": "Square-section post.", "edgeTreatment": {"type": "bevel", "bevelRadius": 0.008, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "post-frame", "attachment": {"parentId": "post-frame", "parentSocket": "front-right-foot", "localStart": [1.55, -0.3, 0.0], "localEnd": [1.55, 1.8, 0.0], "contactType": "embed", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.16, "height": 2.1, "depth": 0.24, "units": "m", "confidence": 0.65}, "transform": {"position": [1.55, 0.75, 0.0], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "structure", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "post-right", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}}, "material": "post-cream", "materialLayers": ["post-cream"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "right-post-fin", "type": "geometry", "description": "deeper flat cream strip at the right front post that also frames the side glass pane"}], "surfaceDetail": {"macroRoughness": 0.5, "microRoughness": 0.2, "bumpAmplitude": 0.008, "normalPattern": "smooth powder-coat with faint orange-peel", "displacementPattern": "none", "occlusionPattern": "grime band on lower 20 cm", "edgeWearPattern": "chipped edges at post feet", "notes": "scuffs where people lean"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "form", "colorMaterialRecipe": {"dominantAlbedo": "rgba(230, 223, 200, 1.0)", "secondaryAlbedo": "rgba(207, 199, 172, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(230, 223, 200, 1.0)"}, {"position": 1.0, "color": "rgba(207, 199, 172, 1.0)"}]}}};
  node_post_right_8.add(mesh_post_right_8);
  meshes["post-right"] = mesh_post_right_8;
  colliders["post-right"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."};
  destructionGroups["post-right"] ??= [];
  destructionGroups["post-right"].push(node_post_right_8);

  const endpoint_mullion_1_9 = makeAttachmentEndpoint(null);
  const node_mullion_1_9 = new THREE.Group();
  node_mullion_1_9.name = "Back-wall mullion 1__pivot";
  node_mullion_1_9.scale.set(1, 1, 1);
  if (endpoint_mullion_1_9) {
    node_mullion_1_9.position.copy(endpoint_mullion_1_9.start);
    node_mullion_1_9.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_mullion_1_9.position.set(-0.52, 0.78, -1.0);
    node_mullion_1_9.rotation.set(0.0, 0.0, 0.0);
  }
  node_mullion_1_9.userData.sculptComponent = {"id": "mullion-1", "name": "Back-wall mullion 1", "level": "meso", "role": "structure", "importance": 0.5, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Slim vertical bar between glass sheets.", "geometryDescriptor": {"topologyIntent": "Slim vertical bar between glass sheets.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "post-frame", "attachment": {"parentId": "post-frame", "parentSocket": "back-wall-line", "localStart": [-0.52, -0.05, -1.0], "localEnd": [-0.52, 1.61, -1.0], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.04, "height": 1.66, "depth": 0.05, "units": "m", "confidence": 0.65}, "transform": {"position": [-0.52, 0.78, -1.0], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "structure", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "mullion-1", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}}, "material": "post-cream", "materialLayers": ["post-cream"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.5, "microRoughness": 0.2, "bumpAmplitude": 0.008, "normalPattern": "smooth powder-coat with faint orange-peel", "displacementPattern": "none", "occlusionPattern": "grime band on lower 20 cm", "edgeWearPattern": "chipped edges at post feet", "notes": "scuffs where people lean"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(230, 223, 200, 1.0)", "secondaryAlbedo": "rgba(207, 199, 172, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(230, 223, 200, 1.0)"}, {"position": 1.0, "color": "rgba(207, 199, 172, 1.0)"}]}}};
  node_mullion_1_9.userData.actionProfile = {"animationRole": "structure", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "mullion-1", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}};
  (nodes["post-frame"] ?? root).add(node_mullion_1_9);
  nodes["mullion-1"] = node_mullion_1_9;
  const mesh_mullion_1_9Geometry = endpoint_mullion_1_9
    ? new THREE.CylinderGeometry(endpoint_mullion_1_9.endRadius, endpoint_mullion_1_9.baseRadius, endpoint_mullion_1_9.length, 16, 6)
    : new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
  if (!endpoint_mullion_1_9) {
    mesh_mullion_1_9Geometry.scale(0.04, 1.66, 0.05);
  }
  const mesh_mullion_1_9 = new THREE.Mesh(
    mesh_mullion_1_9Geometry,
    materialMap["post-cream"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_mullion_1_9.name = "Back-wall mullion 1";
  if (endpoint_mullion_1_9) {
    mesh_mullion_1_9.position.copy(endpoint_mullion_1_9.midpoint);
    mesh_mullion_1_9.quaternion.copy(endpoint_mullion_1_9.quaternion);
  }
  mesh_mullion_1_9.castShadow = options.castShadow ?? true;
  mesh_mullion_1_9.receiveShadow = options.receiveShadow ?? true;
  mesh_mullion_1_9.userData.sculptComponent = {"id": "mullion-1", "name": "Back-wall mullion 1", "level": "meso", "role": "structure", "importance": 0.5, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Slim vertical bar between glass sheets.", "geometryDescriptor": {"topologyIntent": "Slim vertical bar between glass sheets.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "post-frame", "attachment": {"parentId": "post-frame", "parentSocket": "back-wall-line", "localStart": [-0.52, -0.05, -1.0], "localEnd": [-0.52, 1.61, -1.0], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.04, "height": 1.66, "depth": 0.05, "units": "m", "confidence": 0.65}, "transform": {"position": [-0.52, 0.78, -1.0], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "structure", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "mullion-1", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}}, "material": "post-cream", "materialLayers": ["post-cream"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.5, "microRoughness": 0.2, "bumpAmplitude": 0.008, "normalPattern": "smooth powder-coat with faint orange-peel", "displacementPattern": "none", "occlusionPattern": "grime band on lower 20 cm", "edgeWearPattern": "chipped edges at post feet", "notes": "scuffs where people lean"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(230, 223, 200, 1.0)", "secondaryAlbedo": "rgba(207, 199, 172, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(230, 223, 200, 1.0)"}, {"position": 1.0, "color": "rgba(207, 199, 172, 1.0)"}]}}};
  node_mullion_1_9.add(mesh_mullion_1_9);
  meshes["mullion-1"] = mesh_mullion_1_9;
  colliders["mullion-1"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."};
  destructionGroups["mullion-1"] ??= [];
  destructionGroups["mullion-1"].push(node_mullion_1_9);

  const endpoint_mullion_2_10 = makeAttachmentEndpoint(null);
  const node_mullion_2_10 = new THREE.Group();
  node_mullion_2_10.name = "Back-wall mullion 2__pivot";
  node_mullion_2_10.scale.set(1, 1, 1);
  if (endpoint_mullion_2_10) {
    node_mullion_2_10.position.copy(endpoint_mullion_2_10.start);
    node_mullion_2_10.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_mullion_2_10.position.set(0.52, 0.78, -1.0);
    node_mullion_2_10.rotation.set(0.0, 0.0, 0.0);
  }
  node_mullion_2_10.userData.sculptComponent = {"id": "mullion-2", "name": "Back-wall mullion 2", "level": "meso", "role": "structure", "importance": 0.5, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Slim vertical bar between glass sheets.", "geometryDescriptor": {"topologyIntent": "Slim vertical bar between glass sheets.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "post-frame", "attachment": {"parentId": "post-frame", "parentSocket": "back-wall-line", "localStart": [0.52, -0.05, -1.0], "localEnd": [0.52, 1.61, -1.0], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.04, "height": 1.66, "depth": 0.05, "units": "m", "confidence": 0.65}, "transform": {"position": [0.52, 0.78, -1.0], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "structure", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "mullion-2", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}}, "material": "post-cream", "materialLayers": ["post-cream"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.5, "microRoughness": 0.2, "bumpAmplitude": 0.008, "normalPattern": "smooth powder-coat with faint orange-peel", "displacementPattern": "none", "occlusionPattern": "grime band on lower 20 cm", "edgeWearPattern": "chipped edges at post feet", "notes": "scuffs where people lean"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(230, 223, 200, 1.0)", "secondaryAlbedo": "rgba(207, 199, 172, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(230, 223, 200, 1.0)"}, {"position": 1.0, "color": "rgba(207, 199, 172, 1.0)"}]}}};
  node_mullion_2_10.userData.actionProfile = {"animationRole": "structure", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "mullion-2", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}};
  (nodes["post-frame"] ?? root).add(node_mullion_2_10);
  nodes["mullion-2"] = node_mullion_2_10;
  const mesh_mullion_2_10Geometry = endpoint_mullion_2_10
    ? new THREE.CylinderGeometry(endpoint_mullion_2_10.endRadius, endpoint_mullion_2_10.baseRadius, endpoint_mullion_2_10.length, 16, 6)
    : new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
  if (!endpoint_mullion_2_10) {
    mesh_mullion_2_10Geometry.scale(0.04, 1.66, 0.05);
  }
  const mesh_mullion_2_10 = new THREE.Mesh(
    mesh_mullion_2_10Geometry,
    materialMap["post-cream"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_mullion_2_10.name = "Back-wall mullion 2";
  if (endpoint_mullion_2_10) {
    mesh_mullion_2_10.position.copy(endpoint_mullion_2_10.midpoint);
    mesh_mullion_2_10.quaternion.copy(endpoint_mullion_2_10.quaternion);
  }
  mesh_mullion_2_10.castShadow = options.castShadow ?? true;
  mesh_mullion_2_10.receiveShadow = options.receiveShadow ?? true;
  mesh_mullion_2_10.userData.sculptComponent = {"id": "mullion-2", "name": "Back-wall mullion 2", "level": "meso", "role": "structure", "importance": 0.5, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Slim vertical bar between glass sheets.", "geometryDescriptor": {"topologyIntent": "Slim vertical bar between glass sheets.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "post-frame", "attachment": {"parentId": "post-frame", "parentSocket": "back-wall-line", "localStart": [0.52, -0.05, -1.0], "localEnd": [0.52, 1.61, -1.0], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.04, "height": 1.66, "depth": 0.05, "units": "m", "confidence": 0.65}, "transform": {"position": [0.52, 0.78, -1.0], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "structure", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "mullion-2", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}}, "material": "post-cream", "materialLayers": ["post-cream"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.5, "microRoughness": 0.2, "bumpAmplitude": 0.008, "normalPattern": "smooth powder-coat with faint orange-peel", "displacementPattern": "none", "occlusionPattern": "grime band on lower 20 cm", "edgeWearPattern": "chipped edges at post feet", "notes": "scuffs where people lean"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(230, 223, 200, 1.0)", "secondaryAlbedo": "rgba(207, 199, 172, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(230, 223, 200, 1.0)"}, {"position": 1.0, "color": "rgba(207, 199, 172, 1.0)"}]}}};
  node_mullion_2_10.add(mesh_mullion_2_10);
  meshes["mullion-2"] = mesh_mullion_2_10;
  colliders["mullion-2"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."};
  destructionGroups["mullion-2"] ??= [];
  destructionGroups["mullion-2"].push(node_mullion_2_10);

  const endpoint_glass_back_1_11 = makeAttachmentEndpoint(null);
  const node_glass_back_1_11 = new THREE.Group();
  node_glass_back_1_11.name = "Back glass panel 1__pivot";
  node_glass_back_1_11.scale.set(1, 1, 1);
  if (endpoint_glass_back_1_11) {
    node_glass_back_1_11.position.copy(endpoint_glass_back_1_11.start);
    node_glass_back_1_11.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_glass_back_1_11.position.set(-1.04, 0.0, 0.0);
    node_glass_back_1_11.rotation.set(0.0, 0.0, 0.0);
  }
  node_glass_back_1_11.userData.sculptComponent = {"id": "glass-back-1", "name": "Back glass panel 1", "level": "meso", "role": "enclosure", "importance": 0.8, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Each glass pane is a separate thin sheet held in the frame; the frit pattern lives in the material, not in geometry.", "geometryDescriptor": {"topologyIntent": "Each glass pane is a separate thin sheet held in the frame; the frit pattern lives in the material, not in geometry.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "glass-back-2", "attachment": {"parentId": "glass-back-2", "parentSocket": "back-wall-line", "localStart": [-1.54, -0.83, 0.0], "localEnd": [-0.54, 0.83, 0.0], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 1.0, "height": 1.66, "depth": 0.012, "units": "m", "confidence": 0.65}, "transform": {"position": [-1.04, 0.0, 0.0], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "enclosure", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "glass-back-1", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "glass-frit-1"}}, "material": "glass-frit-1", "materialLayers": ["glass-frit-1"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "frit-chevrons-1", "type": "surface-pattern", "description": "white diagonal-chevron frit bands, alpha mask in material"}], "surfaceDetail": {"macroRoughness": 0.25, "microRoughness": 0.1, "bumpAmplitude": 0.002, "normalPattern": "almost flat with faint dust specks", "displacementPattern": "none", "occlusionPattern": "darker contact line at frame rebate", "edgeWearPattern": "none", "notes": "frit pattern is an albedo mask; dust film lowers clarity near the bottom"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(184, 205, 208, 1.0)", "secondaryAlbedo": "rgba(237, 243, 244, 1.0)", "materialClass": "glass", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(169, 192, 196, 1.0)"}, {"position": 1.0, "color": "rgba(237, 243, 244, 1.0)"}]}}};
  node_glass_back_1_11.userData.actionProfile = {"animationRole": "enclosure", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "glass-back-1", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "glass-frit-1"}};
  (nodes["glass-back-2"] ?? root).add(node_glass_back_1_11);
  nodes["glass-back-1"] = node_glass_back_1_11;
  const mesh_glass_back_1_11Geometry = endpoint_glass_back_1_11
    ? new THREE.CylinderGeometry(endpoint_glass_back_1_11.endRadius, endpoint_glass_back_1_11.baseRadius, endpoint_glass_back_1_11.length, 16, 6)
    : new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
  if (!endpoint_glass_back_1_11) {
    mesh_glass_back_1_11Geometry.scale(1.0, 1.66, 0.012);
  }
  const mesh_glass_back_1_11 = new THREE.Mesh(
    mesh_glass_back_1_11Geometry,
    materialMap["glass-frit-1"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_glass_back_1_11.name = "Back glass panel 1";
  if (endpoint_glass_back_1_11) {
    mesh_glass_back_1_11.position.copy(endpoint_glass_back_1_11.midpoint);
    mesh_glass_back_1_11.quaternion.copy(endpoint_glass_back_1_11.quaternion);
  }
  mesh_glass_back_1_11.castShadow = options.castShadow ?? true;
  mesh_glass_back_1_11.receiveShadow = options.receiveShadow ?? true;
  mesh_glass_back_1_11.userData.sculptComponent = {"id": "glass-back-1", "name": "Back glass panel 1", "level": "meso", "role": "enclosure", "importance": 0.8, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Each glass pane is a separate thin sheet held in the frame; the frit pattern lives in the material, not in geometry.", "geometryDescriptor": {"topologyIntent": "Each glass pane is a separate thin sheet held in the frame; the frit pattern lives in the material, not in geometry.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "glass-back-2", "attachment": {"parentId": "glass-back-2", "parentSocket": "back-wall-line", "localStart": [-1.54, -0.83, 0.0], "localEnd": [-0.54, 0.83, 0.0], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 1.0, "height": 1.66, "depth": 0.012, "units": "m", "confidence": 0.65}, "transform": {"position": [-1.04, 0.0, 0.0], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "enclosure", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "glass-back-1", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "glass-frit-1"}}, "material": "glass-frit-1", "materialLayers": ["glass-frit-1"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "frit-chevrons-1", "type": "surface-pattern", "description": "white diagonal-chevron frit bands, alpha mask in material"}], "surfaceDetail": {"macroRoughness": 0.25, "microRoughness": 0.1, "bumpAmplitude": 0.002, "normalPattern": "almost flat with faint dust specks", "displacementPattern": "none", "occlusionPattern": "darker contact line at frame rebate", "edgeWearPattern": "none", "notes": "frit pattern is an albedo mask; dust film lowers clarity near the bottom"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(184, 205, 208, 1.0)", "secondaryAlbedo": "rgba(237, 243, 244, 1.0)", "materialClass": "glass", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(169, 192, 196, 1.0)"}, {"position": 1.0, "color": "rgba(237, 243, 244, 1.0)"}]}}};
  node_glass_back_1_11.add(mesh_glass_back_1_11);
  meshes["glass-back-1"] = mesh_glass_back_1_11;
  colliders["glass-back-1"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."};
  destructionGroups["glass-back-1"] ??= [];
  destructionGroups["glass-back-1"].push(node_glass_back_1_11);

  const endpoint_glass_back_3_12 = makeAttachmentEndpoint(null);
  const node_glass_back_3_12 = new THREE.Group();
  node_glass_back_3_12.name = "Back glass panel 3__pivot";
  node_glass_back_3_12.scale.set(1, 1, 1);
  if (endpoint_glass_back_3_12) {
    node_glass_back_3_12.position.copy(endpoint_glass_back_3_12.start);
    node_glass_back_3_12.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_glass_back_3_12.position.set(1.04, 0.0, 0.0);
    node_glass_back_3_12.rotation.set(0.0, 0.0, 0.0);
  }
  node_glass_back_3_12.userData.sculptComponent = {"id": "glass-back-3", "name": "Back glass panel 3", "level": "meso", "role": "enclosure", "importance": 0.8, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Each glass pane is a separate thin sheet held in the frame; the frit pattern lives in the material, not in geometry.", "geometryDescriptor": {"topologyIntent": "Each glass pane is a separate thin sheet held in the frame; the frit pattern lives in the material, not in geometry.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "glass-back-2", "attachment": {"parentId": "glass-back-2", "parentSocket": "back-wall-line", "localStart": [0.54, -0.83, 0.0], "localEnd": [1.54, 0.83, 0.0], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 1.0, "height": 1.66, "depth": 0.012, "units": "m", "confidence": 0.65}, "transform": {"position": [1.04, 0.0, 0.0], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "enclosure", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "glass-back-3", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "glass-frit-3"}}, "material": "glass-frit-3", "materialLayers": ["glass-frit-3"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "frit-chevrons-3", "type": "surface-pattern", "description": "white diagonal-chevron frit bands, alpha mask in material"}], "surfaceDetail": {"macroRoughness": 0.25, "microRoughness": 0.1, "bumpAmplitude": 0.002, "normalPattern": "almost flat with faint dust specks", "displacementPattern": "none", "occlusionPattern": "darker contact line at frame rebate", "edgeWearPattern": "none", "notes": "frit pattern is an albedo mask; dust film lowers clarity near the bottom"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(184, 205, 208, 1.0)", "secondaryAlbedo": "rgba(237, 243, 244, 1.0)", "materialClass": "glass", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(169, 192, 196, 1.0)"}, {"position": 1.0, "color": "rgba(237, 243, 244, 1.0)"}]}}};
  node_glass_back_3_12.userData.actionProfile = {"animationRole": "enclosure", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "glass-back-3", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "glass-frit-3"}};
  (nodes["glass-back-2"] ?? root).add(node_glass_back_3_12);
  nodes["glass-back-3"] = node_glass_back_3_12;
  const mesh_glass_back_3_12Geometry = endpoint_glass_back_3_12
    ? new THREE.CylinderGeometry(endpoint_glass_back_3_12.endRadius, endpoint_glass_back_3_12.baseRadius, endpoint_glass_back_3_12.length, 16, 6)
    : new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
  if (!endpoint_glass_back_3_12) {
    mesh_glass_back_3_12Geometry.scale(1.0, 1.66, 0.012);
  }
  const mesh_glass_back_3_12 = new THREE.Mesh(
    mesh_glass_back_3_12Geometry,
    materialMap["glass-frit-3"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_glass_back_3_12.name = "Back glass panel 3";
  if (endpoint_glass_back_3_12) {
    mesh_glass_back_3_12.position.copy(endpoint_glass_back_3_12.midpoint);
    mesh_glass_back_3_12.quaternion.copy(endpoint_glass_back_3_12.quaternion);
  }
  mesh_glass_back_3_12.castShadow = options.castShadow ?? true;
  mesh_glass_back_3_12.receiveShadow = options.receiveShadow ?? true;
  mesh_glass_back_3_12.userData.sculptComponent = {"id": "glass-back-3", "name": "Back glass panel 3", "level": "meso", "role": "enclosure", "importance": 0.8, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Each glass pane is a separate thin sheet held in the frame; the frit pattern lives in the material, not in geometry.", "geometryDescriptor": {"topologyIntent": "Each glass pane is a separate thin sheet held in the frame; the frit pattern lives in the material, not in geometry.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "glass-back-2", "attachment": {"parentId": "glass-back-2", "parentSocket": "back-wall-line", "localStart": [0.54, -0.83, 0.0], "localEnd": [1.54, 0.83, 0.0], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 1.0, "height": 1.66, "depth": 0.012, "units": "m", "confidence": 0.65}, "transform": {"position": [1.04, 0.0, 0.0], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "enclosure", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "glass-back-3", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "glass-frit-3"}}, "material": "glass-frit-3", "materialLayers": ["glass-frit-3"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "frit-chevrons-3", "type": "surface-pattern", "description": "white diagonal-chevron frit bands, alpha mask in material"}], "surfaceDetail": {"macroRoughness": 0.25, "microRoughness": 0.1, "bumpAmplitude": 0.002, "normalPattern": "almost flat with faint dust specks", "displacementPattern": "none", "occlusionPattern": "darker contact line at frame rebate", "edgeWearPattern": "none", "notes": "frit pattern is an albedo mask; dust film lowers clarity near the bottom"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(184, 205, 208, 1.0)", "secondaryAlbedo": "rgba(237, 243, 244, 1.0)", "materialClass": "glass", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(169, 192, 196, 1.0)"}, {"position": 1.0, "color": "rgba(237, 243, 244, 1.0)"}]}}};
  node_glass_back_3_12.add(mesh_glass_back_3_12);
  meshes["glass-back-3"] = mesh_glass_back_3_12;
  colliders["glass-back-3"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."};
  destructionGroups["glass-back-3"] ??= [];
  destructionGroups["glass-back-3"].push(node_glass_back_3_12);

  const endpoint_glass_side_13 = makeAttachmentEndpoint(null);
  const node_glass_side_13 = new THREE.Group();
  node_glass_side_13.name = "Right side glass pane__pivot";
  node_glass_side_13.scale.set(1, 1, 1);
  if (endpoint_glass_side_13) {
    node_glass_side_13.position.copy(endpoint_glass_side_13.start);
    node_glass_side_13.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_glass_side_13.position.set(1.52, 0.0, 0.5);
    node_glass_side_13.rotation.set(0.0, 0.0, 0.0);
  }
  node_glass_side_13.userData.sculptComponent = {"id": "glass-side", "name": "Right side glass pane", "level": "meso", "role": "enclosure", "importance": 0.5, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Each glass pane is a separate thin sheet held in the frame; the frit pattern lives in the material, not in geometry.", "geometryDescriptor": {"topologyIntent": "Each glass pane is a separate thin sheet held in the frame; the frit pattern lives in the material, not in geometry.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "glass-back-2", "attachment": {"parentId": "glass-back-2", "parentSocket": "front-right-foot", "localStart": [1.52, -0.83, 0.0], "localEnd": [1.52, 0.83, 1.0], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.012, "height": 1.66, "depth": 1.0, "units": "m", "confidence": 0.65}, "transform": {"position": [1.52, 0.0, 0.5], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "enclosure", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "glass-side", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "glass-frit"}}, "material": "glass-frit", "materialLayers": ["glass-frit"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.25, "microRoughness": 0.1, "bumpAmplitude": 0.002, "normalPattern": "almost flat with faint dust specks", "displacementPattern": "none", "occlusionPattern": "darker contact line at frame rebate", "edgeWearPattern": "none", "notes": "frit pattern is an albedo mask; dust film lowers clarity near the bottom"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(169, 192, 196, 1.0)", "secondaryAlbedo": "rgba(237, 243, 244, 1.0)", "materialClass": "glass", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(169, 192, 196, 1.0)"}, {"position": 1.0, "color": "rgba(237, 243, 244, 1.0)"}]}}};
  node_glass_side_13.userData.actionProfile = {"animationRole": "enclosure", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "glass-side", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "glass-frit"}};
  (nodes["glass-back-2"] ?? root).add(node_glass_side_13);
  nodes["glass-side"] = node_glass_side_13;
  const mesh_glass_side_13Geometry = endpoint_glass_side_13
    ? new THREE.CylinderGeometry(endpoint_glass_side_13.endRadius, endpoint_glass_side_13.baseRadius, endpoint_glass_side_13.length, 16, 6)
    : new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
  if (!endpoint_glass_side_13) {
    mesh_glass_side_13Geometry.scale(0.012, 1.66, 1.0);
  }
  const mesh_glass_side_13 = new THREE.Mesh(
    mesh_glass_side_13Geometry,
    materialMap["glass-frit"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_glass_side_13.name = "Right side glass pane";
  if (endpoint_glass_side_13) {
    mesh_glass_side_13.position.copy(endpoint_glass_side_13.midpoint);
    mesh_glass_side_13.quaternion.copy(endpoint_glass_side_13.quaternion);
  }
  mesh_glass_side_13.castShadow = options.castShadow ?? true;
  mesh_glass_side_13.receiveShadow = options.receiveShadow ?? true;
  mesh_glass_side_13.userData.sculptComponent = {"id": "glass-side", "name": "Right side glass pane", "level": "meso", "role": "enclosure", "importance": 0.5, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Each glass pane is a separate thin sheet held in the frame; the frit pattern lives in the material, not in geometry.", "geometryDescriptor": {"topologyIntent": "Each glass pane is a separate thin sheet held in the frame; the frit pattern lives in the material, not in geometry.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "glass-back-2", "attachment": {"parentId": "glass-back-2", "parentSocket": "front-right-foot", "localStart": [1.52, -0.83, 0.0], "localEnd": [1.52, 0.83, 1.0], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.012, "height": 1.66, "depth": 1.0, "units": "m", "confidence": 0.65}, "transform": {"position": [1.52, 0.0, 0.5], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "enclosure", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "glass-side", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "glass-frit"}}, "material": "glass-frit", "materialLayers": ["glass-frit"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.25, "microRoughness": 0.1, "bumpAmplitude": 0.002, "normalPattern": "almost flat with faint dust specks", "displacementPattern": "none", "occlusionPattern": "darker contact line at frame rebate", "edgeWearPattern": "none", "notes": "frit pattern is an albedo mask; dust film lowers clarity near the bottom"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(169, 192, 196, 1.0)", "secondaryAlbedo": "rgba(237, 243, 244, 1.0)", "materialClass": "glass", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(169, 192, 196, 1.0)"}, {"position": 1.0, "color": "rgba(237, 243, 244, 1.0)"}]}}};
  node_glass_side_13.add(mesh_glass_side_13);
  meshes["glass-side"] = mesh_glass_side_13;
  colliders["glass-side"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."};
  destructionGroups["glass-side"] ??= [];
  destructionGroups["glass-side"].push(node_glass_side_13);

  const endpoint_bench_back_slat_1_14 = makeAttachmentEndpoint(null);
  const node_bench_back_slat_1_14 = new THREE.Group();
  node_bench_back_slat_1_14.name = "Bench back slat 1__pivot";
  node_bench_back_slat_1_14.scale.set(1, 1, 1);
  if (endpoint_bench_back_slat_1_14) {
    node_bench_back_slat_1_14.position.copy(endpoint_bench_back_slat_1_14.start);
    node_bench_back_slat_1_14.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_bench_back_slat_1_14.position.set(0.0, 0.26, -0.2);
    node_bench_back_slat_1_14.rotation.set(0.0, 0.0, 0.0);
  }
  node_bench_back_slat_1_14.userData.sculptComponent = {"id": "bench-back-slat-1", "name": "Bench back slat 1", "level": "meso", "role": "seat", "importance": 0.4, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Flat aluminium strip.", "geometryDescriptor": {"topologyIntent": "Flat aluminium strip.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "bench", "attachment": {"parentId": "bench", "parentSocket": "bench-seat", "localStart": [-1.05, 0.26, -0.2], "localEnd": [1.05, 0.26, -0.2], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 2.1, "height": 0.07, "depth": 0.02, "units": "m", "confidence": 0.65}, "transform": {"position": [0.0, 0.26, -0.2], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench-back-slat-1", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "alu-bench"}}, "material": "alu-bench", "materialLayers": ["alu-bench"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.35, "microRoughness": 0.25, "bumpAmplitude": 0.004, "normalPattern": "longitudinal brushed grain along slats", "displacementPattern": "none", "occlusionPattern": "shadow in slat gaps", "edgeWearPattern": "polished top edges from use", "notes": "dulling at seat centre"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(201, 205, 207, 1.0)", "secondaryAlbedo": "rgba(158, 163, 166, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(201, 205, 207, 1.0)"}, {"position": 1.0, "color": "rgba(158, 163, 166, 1.0)"}]}}};
  node_bench_back_slat_1_14.userData.actionProfile = {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench-back-slat-1", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "alu-bench"}};
  (nodes["bench"] ?? root).add(node_bench_back_slat_1_14);
  nodes["bench-back-slat-1"] = node_bench_back_slat_1_14;
  const mesh_bench_back_slat_1_14Geometry = endpoint_bench_back_slat_1_14
    ? new THREE.CylinderGeometry(endpoint_bench_back_slat_1_14.endRadius, endpoint_bench_back_slat_1_14.baseRadius, endpoint_bench_back_slat_1_14.length, 16, 6)
    : new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
  if (!endpoint_bench_back_slat_1_14) {
    mesh_bench_back_slat_1_14Geometry.scale(2.1, 0.07, 0.02);
  }
  const mesh_bench_back_slat_1_14 = new THREE.Mesh(
    mesh_bench_back_slat_1_14Geometry,
    materialMap["alu-bench"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_bench_back_slat_1_14.name = "Bench back slat 1";
  if (endpoint_bench_back_slat_1_14) {
    mesh_bench_back_slat_1_14.position.copy(endpoint_bench_back_slat_1_14.midpoint);
    mesh_bench_back_slat_1_14.quaternion.copy(endpoint_bench_back_slat_1_14.quaternion);
  }
  mesh_bench_back_slat_1_14.castShadow = options.castShadow ?? true;
  mesh_bench_back_slat_1_14.receiveShadow = options.receiveShadow ?? true;
  mesh_bench_back_slat_1_14.userData.sculptComponent = {"id": "bench-back-slat-1", "name": "Bench back slat 1", "level": "meso", "role": "seat", "importance": 0.4, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Flat aluminium strip.", "geometryDescriptor": {"topologyIntent": "Flat aluminium strip.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "bench", "attachment": {"parentId": "bench", "parentSocket": "bench-seat", "localStart": [-1.05, 0.26, -0.2], "localEnd": [1.05, 0.26, -0.2], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 2.1, "height": 0.07, "depth": 0.02, "units": "m", "confidence": 0.65}, "transform": {"position": [0.0, 0.26, -0.2], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench-back-slat-1", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "alu-bench"}}, "material": "alu-bench", "materialLayers": ["alu-bench"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.35, "microRoughness": 0.25, "bumpAmplitude": 0.004, "normalPattern": "longitudinal brushed grain along slats", "displacementPattern": "none", "occlusionPattern": "shadow in slat gaps", "edgeWearPattern": "polished top edges from use", "notes": "dulling at seat centre"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(201, 205, 207, 1.0)", "secondaryAlbedo": "rgba(158, 163, 166, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(201, 205, 207, 1.0)"}, {"position": 1.0, "color": "rgba(158, 163, 166, 1.0)"}]}}};
  node_bench_back_slat_1_14.add(mesh_bench_back_slat_1_14);
  meshes["bench-back-slat-1"] = mesh_bench_back_slat_1_14;
  colliders["bench-back-slat-1"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."};
  destructionGroups["bench-back-slat-1"] ??= [];
  destructionGroups["bench-back-slat-1"].push(node_bench_back_slat_1_14);

  const endpoint_bench_back_slat_2_15 = makeAttachmentEndpoint(null);
  const node_bench_back_slat_2_15 = new THREE.Group();
  node_bench_back_slat_2_15.name = "Bench back slat 2__pivot";
  node_bench_back_slat_2_15.scale.set(1, 1, 1);
  if (endpoint_bench_back_slat_2_15) {
    node_bench_back_slat_2_15.position.copy(endpoint_bench_back_slat_2_15.start);
    node_bench_back_slat_2_15.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_bench_back_slat_2_15.position.set(0.0, 0.36, -0.2);
    node_bench_back_slat_2_15.rotation.set(0.0, 0.0, 0.0);
  }
  node_bench_back_slat_2_15.userData.sculptComponent = {"id": "bench-back-slat-2", "name": "Bench back slat 2", "level": "meso", "role": "seat", "importance": 0.4, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Flat aluminium strip.", "geometryDescriptor": {"topologyIntent": "Flat aluminium strip.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "bench", "attachment": {"parentId": "bench", "parentSocket": "bench-seat", "localStart": [-1.05, 0.36, -0.2], "localEnd": [1.05, 0.36, -0.2], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 2.1, "height": 0.07, "depth": 0.02, "units": "m", "confidence": 0.65}, "transform": {"position": [0.0, 0.36, -0.2], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench-back-slat-2", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "alu-bench"}}, "material": "alu-bench", "materialLayers": ["alu-bench"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.35, "microRoughness": 0.25, "bumpAmplitude": 0.004, "normalPattern": "longitudinal brushed grain along slats", "displacementPattern": "none", "occlusionPattern": "shadow in slat gaps", "edgeWearPattern": "polished top edges from use", "notes": "dulling at seat centre"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(201, 205, 207, 1.0)", "secondaryAlbedo": "rgba(158, 163, 166, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(201, 205, 207, 1.0)"}, {"position": 1.0, "color": "rgba(158, 163, 166, 1.0)"}]}}};
  node_bench_back_slat_2_15.userData.actionProfile = {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench-back-slat-2", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "alu-bench"}};
  (nodes["bench"] ?? root).add(node_bench_back_slat_2_15);
  nodes["bench-back-slat-2"] = node_bench_back_slat_2_15;
  const mesh_bench_back_slat_2_15Geometry = endpoint_bench_back_slat_2_15
    ? new THREE.CylinderGeometry(endpoint_bench_back_slat_2_15.endRadius, endpoint_bench_back_slat_2_15.baseRadius, endpoint_bench_back_slat_2_15.length, 16, 6)
    : new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
  if (!endpoint_bench_back_slat_2_15) {
    mesh_bench_back_slat_2_15Geometry.scale(2.1, 0.07, 0.02);
  }
  const mesh_bench_back_slat_2_15 = new THREE.Mesh(
    mesh_bench_back_slat_2_15Geometry,
    materialMap["alu-bench"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_bench_back_slat_2_15.name = "Bench back slat 2";
  if (endpoint_bench_back_slat_2_15) {
    mesh_bench_back_slat_2_15.position.copy(endpoint_bench_back_slat_2_15.midpoint);
    mesh_bench_back_slat_2_15.quaternion.copy(endpoint_bench_back_slat_2_15.quaternion);
  }
  mesh_bench_back_slat_2_15.castShadow = options.castShadow ?? true;
  mesh_bench_back_slat_2_15.receiveShadow = options.receiveShadow ?? true;
  mesh_bench_back_slat_2_15.userData.sculptComponent = {"id": "bench-back-slat-2", "name": "Bench back slat 2", "level": "meso", "role": "seat", "importance": 0.4, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Flat aluminium strip.", "geometryDescriptor": {"topologyIntent": "Flat aluminium strip.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "bench", "attachment": {"parentId": "bench", "parentSocket": "bench-seat", "localStart": [-1.05, 0.36, -0.2], "localEnd": [1.05, 0.36, -0.2], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 2.1, "height": 0.07, "depth": 0.02, "units": "m", "confidence": 0.65}, "transform": {"position": [0.0, 0.36, -0.2], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench-back-slat-2", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "alu-bench"}}, "material": "alu-bench", "materialLayers": ["alu-bench"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.35, "microRoughness": 0.25, "bumpAmplitude": 0.004, "normalPattern": "longitudinal brushed grain along slats", "displacementPattern": "none", "occlusionPattern": "shadow in slat gaps", "edgeWearPattern": "polished top edges from use", "notes": "dulling at seat centre"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(201, 205, 207, 1.0)", "secondaryAlbedo": "rgba(158, 163, 166, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(201, 205, 207, 1.0)"}, {"position": 1.0, "color": "rgba(158, 163, 166, 1.0)"}]}}};
  node_bench_back_slat_2_15.add(mesh_bench_back_slat_2_15);
  meshes["bench-back-slat-2"] = mesh_bench_back_slat_2_15;
  colliders["bench-back-slat-2"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."};
  destructionGroups["bench-back-slat-2"] ??= [];
  destructionGroups["bench-back-slat-2"].push(node_bench_back_slat_2_15);

  const endpoint_bench_back_slat_3_16 = makeAttachmentEndpoint(null);
  const node_bench_back_slat_3_16 = new THREE.Group();
  node_bench_back_slat_3_16.name = "Bench back slat 3__pivot";
  node_bench_back_slat_3_16.scale.set(1, 1, 1);
  if (endpoint_bench_back_slat_3_16) {
    node_bench_back_slat_3_16.position.copy(endpoint_bench_back_slat_3_16.start);
    node_bench_back_slat_3_16.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_bench_back_slat_3_16.position.set(0.0, 0.46, -0.2);
    node_bench_back_slat_3_16.rotation.set(0.0, 0.0, 0.0);
  }
  node_bench_back_slat_3_16.userData.sculptComponent = {"id": "bench-back-slat-3", "name": "Bench back slat 3", "level": "meso", "role": "seat", "importance": 0.4, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Flat aluminium strip.", "geometryDescriptor": {"topologyIntent": "Flat aluminium strip.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "bench", "attachment": {"parentId": "bench", "parentSocket": "bench-seat", "localStart": [-1.05, 0.46, -0.2], "localEnd": [1.05, 0.46, -0.2], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 2.1, "height": 0.07, "depth": 0.02, "units": "m", "confidence": 0.65}, "transform": {"position": [0.0, 0.46, -0.2], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench-back-slat-3", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "alu-bench"}}, "material": "alu-bench", "materialLayers": ["alu-bench"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.35, "microRoughness": 0.25, "bumpAmplitude": 0.004, "normalPattern": "longitudinal brushed grain along slats", "displacementPattern": "none", "occlusionPattern": "shadow in slat gaps", "edgeWearPattern": "polished top edges from use", "notes": "dulling at seat centre"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(201, 205, 207, 1.0)", "secondaryAlbedo": "rgba(158, 163, 166, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(201, 205, 207, 1.0)"}, {"position": 1.0, "color": "rgba(158, 163, 166, 1.0)"}]}}};
  node_bench_back_slat_3_16.userData.actionProfile = {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench-back-slat-3", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "alu-bench"}};
  (nodes["bench"] ?? root).add(node_bench_back_slat_3_16);
  nodes["bench-back-slat-3"] = node_bench_back_slat_3_16;
  const mesh_bench_back_slat_3_16Geometry = endpoint_bench_back_slat_3_16
    ? new THREE.CylinderGeometry(endpoint_bench_back_slat_3_16.endRadius, endpoint_bench_back_slat_3_16.baseRadius, endpoint_bench_back_slat_3_16.length, 16, 6)
    : new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
  if (!endpoint_bench_back_slat_3_16) {
    mesh_bench_back_slat_3_16Geometry.scale(2.1, 0.07, 0.02);
  }
  const mesh_bench_back_slat_3_16 = new THREE.Mesh(
    mesh_bench_back_slat_3_16Geometry,
    materialMap["alu-bench"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_bench_back_slat_3_16.name = "Bench back slat 3";
  if (endpoint_bench_back_slat_3_16) {
    mesh_bench_back_slat_3_16.position.copy(endpoint_bench_back_slat_3_16.midpoint);
    mesh_bench_back_slat_3_16.quaternion.copy(endpoint_bench_back_slat_3_16.quaternion);
  }
  mesh_bench_back_slat_3_16.castShadow = options.castShadow ?? true;
  mesh_bench_back_slat_3_16.receiveShadow = options.receiveShadow ?? true;
  mesh_bench_back_slat_3_16.userData.sculptComponent = {"id": "bench-back-slat-3", "name": "Bench back slat 3", "level": "meso", "role": "seat", "importance": 0.4, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Flat aluminium strip.", "geometryDescriptor": {"topologyIntent": "Flat aluminium strip.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "bench", "attachment": {"parentId": "bench", "parentSocket": "bench-seat", "localStart": [-1.05, 0.46, -0.2], "localEnd": [1.05, 0.46, -0.2], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 2.1, "height": 0.07, "depth": 0.02, "units": "m", "confidence": 0.65}, "transform": {"position": [0.0, 0.46, -0.2], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench-back-slat-3", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "alu-bench"}}, "material": "alu-bench", "materialLayers": ["alu-bench"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.35, "microRoughness": 0.25, "bumpAmplitude": 0.004, "normalPattern": "longitudinal brushed grain along slats", "displacementPattern": "none", "occlusionPattern": "shadow in slat gaps", "edgeWearPattern": "polished top edges from use", "notes": "dulling at seat centre"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(201, 205, 207, 1.0)", "secondaryAlbedo": "rgba(158, 163, 166, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(201, 205, 207, 1.0)"}, {"position": 1.0, "color": "rgba(158, 163, 166, 1.0)"}]}}};
  node_bench_back_slat_3_16.add(mesh_bench_back_slat_3_16);
  meshes["bench-back-slat-3"] = mesh_bench_back_slat_3_16;
  colliders["bench-back-slat-3"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."};
  destructionGroups["bench-back-slat-3"] ??= [];
  destructionGroups["bench-back-slat-3"].push(node_bench_back_slat_3_16);

  const endpoint_bench_seat_slat_1_17 = makeAttachmentEndpoint(null);
  const node_bench_seat_slat_1_17 = new THREE.Group();
  node_bench_seat_slat_1_17.name = "Bench seat slat 1__pivot";
  node_bench_seat_slat_1_17.scale.set(1, 1, 1);
  if (endpoint_bench_seat_slat_1_17) {
    node_bench_seat_slat_1_17.position.copy(endpoint_bench_seat_slat_1_17.start);
    node_bench_seat_slat_1_17.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_bench_seat_slat_1_17.position.set(0.0, 0.08, -0.12);
    node_bench_seat_slat_1_17.rotation.set(0.0, 0.0, 0.0);
  }
  node_bench_seat_slat_1_17.userData.sculptComponent = {"id": "bench-seat-slat-1", "name": "Bench seat slat 1", "level": "meso", "role": "seat", "importance": 0.4, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Flat aluminium strip.", "geometryDescriptor": {"topologyIntent": "Flat aluminium strip.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "bench", "attachment": {"parentId": "bench", "parentSocket": "bench-seat", "localStart": [-1.05, 0.08, -0.12], "localEnd": [1.05, 0.08, -0.12], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 2.1, "height": 0.02, "depth": 0.07, "units": "m", "confidence": 0.65}, "transform": {"position": [0.0, 0.08, -0.12], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench-seat-slat-1", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "alu-bench"}}, "material": "alu-bench", "materialLayers": ["alu-bench"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.35, "microRoughness": 0.25, "bumpAmplitude": 0.004, "normalPattern": "longitudinal brushed grain along slats", "displacementPattern": "none", "occlusionPattern": "shadow in slat gaps", "edgeWearPattern": "polished top edges from use", "notes": "dulling at seat centre"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(201, 205, 207, 1.0)", "secondaryAlbedo": "rgba(158, 163, 166, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(201, 205, 207, 1.0)"}, {"position": 1.0, "color": "rgba(158, 163, 166, 1.0)"}]}}};
  node_bench_seat_slat_1_17.userData.actionProfile = {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench-seat-slat-1", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "alu-bench"}};
  (nodes["bench"] ?? root).add(node_bench_seat_slat_1_17);
  nodes["bench-seat-slat-1"] = node_bench_seat_slat_1_17;
  const mesh_bench_seat_slat_1_17Geometry = endpoint_bench_seat_slat_1_17
    ? new THREE.CylinderGeometry(endpoint_bench_seat_slat_1_17.endRadius, endpoint_bench_seat_slat_1_17.baseRadius, endpoint_bench_seat_slat_1_17.length, 16, 6)
    : new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
  if (!endpoint_bench_seat_slat_1_17) {
    mesh_bench_seat_slat_1_17Geometry.scale(2.1, 0.02, 0.07);
  }
  const mesh_bench_seat_slat_1_17 = new THREE.Mesh(
    mesh_bench_seat_slat_1_17Geometry,
    materialMap["alu-bench"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_bench_seat_slat_1_17.name = "Bench seat slat 1";
  if (endpoint_bench_seat_slat_1_17) {
    mesh_bench_seat_slat_1_17.position.copy(endpoint_bench_seat_slat_1_17.midpoint);
    mesh_bench_seat_slat_1_17.quaternion.copy(endpoint_bench_seat_slat_1_17.quaternion);
  }
  mesh_bench_seat_slat_1_17.castShadow = options.castShadow ?? true;
  mesh_bench_seat_slat_1_17.receiveShadow = options.receiveShadow ?? true;
  mesh_bench_seat_slat_1_17.userData.sculptComponent = {"id": "bench-seat-slat-1", "name": "Bench seat slat 1", "level": "meso", "role": "seat", "importance": 0.4, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Flat aluminium strip.", "geometryDescriptor": {"topologyIntent": "Flat aluminium strip.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "bench", "attachment": {"parentId": "bench", "parentSocket": "bench-seat", "localStart": [-1.05, 0.08, -0.12], "localEnd": [1.05, 0.08, -0.12], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 2.1, "height": 0.02, "depth": 0.07, "units": "m", "confidence": 0.65}, "transform": {"position": [0.0, 0.08, -0.12], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench-seat-slat-1", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "alu-bench"}}, "material": "alu-bench", "materialLayers": ["alu-bench"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.35, "microRoughness": 0.25, "bumpAmplitude": 0.004, "normalPattern": "longitudinal brushed grain along slats", "displacementPattern": "none", "occlusionPattern": "shadow in slat gaps", "edgeWearPattern": "polished top edges from use", "notes": "dulling at seat centre"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(201, 205, 207, 1.0)", "secondaryAlbedo": "rgba(158, 163, 166, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(201, 205, 207, 1.0)"}, {"position": 1.0, "color": "rgba(158, 163, 166, 1.0)"}]}}};
  node_bench_seat_slat_1_17.add(mesh_bench_seat_slat_1_17);
  meshes["bench-seat-slat-1"] = mesh_bench_seat_slat_1_17;
  colliders["bench-seat-slat-1"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."};
  destructionGroups["bench-seat-slat-1"] ??= [];
  destructionGroups["bench-seat-slat-1"].push(node_bench_seat_slat_1_17);

  const endpoint_bench_seat_slat_2_18 = makeAttachmentEndpoint(null);
  const node_bench_seat_slat_2_18 = new THREE.Group();
  node_bench_seat_slat_2_18.name = "Bench seat slat 2__pivot";
  node_bench_seat_slat_2_18.scale.set(1, 1, 1);
  if (endpoint_bench_seat_slat_2_18) {
    node_bench_seat_slat_2_18.position.copy(endpoint_bench_seat_slat_2_18.start);
    node_bench_seat_slat_2_18.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_bench_seat_slat_2_18.position.set(0.0, 0.08, 0.0);
    node_bench_seat_slat_2_18.rotation.set(0.0, 0.0, 0.0);
  }
  node_bench_seat_slat_2_18.userData.sculptComponent = {"id": "bench-seat-slat-2", "name": "Bench seat slat 2", "level": "meso", "role": "seat", "importance": 0.4, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Flat aluminium strip.", "geometryDescriptor": {"topologyIntent": "Flat aluminium strip.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "bench", "attachment": {"parentId": "bench", "parentSocket": "bench-seat", "localStart": [-1.05, 0.08, 0.0], "localEnd": [1.05, 0.08, 0.0], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 2.1, "height": 0.02, "depth": 0.07, "units": "m", "confidence": 0.65}, "transform": {"position": [0.0, 0.08, 0.0], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench-seat-slat-2", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "alu-bench"}}, "material": "alu-bench", "materialLayers": ["alu-bench"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.35, "microRoughness": 0.25, "bumpAmplitude": 0.004, "normalPattern": "longitudinal brushed grain along slats", "displacementPattern": "none", "occlusionPattern": "shadow in slat gaps", "edgeWearPattern": "polished top edges from use", "notes": "dulling at seat centre"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(201, 205, 207, 1.0)", "secondaryAlbedo": "rgba(158, 163, 166, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(201, 205, 207, 1.0)"}, {"position": 1.0, "color": "rgba(158, 163, 166, 1.0)"}]}}};
  node_bench_seat_slat_2_18.userData.actionProfile = {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench-seat-slat-2", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "alu-bench"}};
  (nodes["bench"] ?? root).add(node_bench_seat_slat_2_18);
  nodes["bench-seat-slat-2"] = node_bench_seat_slat_2_18;
  const mesh_bench_seat_slat_2_18Geometry = endpoint_bench_seat_slat_2_18
    ? new THREE.CylinderGeometry(endpoint_bench_seat_slat_2_18.endRadius, endpoint_bench_seat_slat_2_18.baseRadius, endpoint_bench_seat_slat_2_18.length, 16, 6)
    : new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
  if (!endpoint_bench_seat_slat_2_18) {
    mesh_bench_seat_slat_2_18Geometry.scale(2.1, 0.02, 0.07);
  }
  const mesh_bench_seat_slat_2_18 = new THREE.Mesh(
    mesh_bench_seat_slat_2_18Geometry,
    materialMap["alu-bench"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_bench_seat_slat_2_18.name = "Bench seat slat 2";
  if (endpoint_bench_seat_slat_2_18) {
    mesh_bench_seat_slat_2_18.position.copy(endpoint_bench_seat_slat_2_18.midpoint);
    mesh_bench_seat_slat_2_18.quaternion.copy(endpoint_bench_seat_slat_2_18.quaternion);
  }
  mesh_bench_seat_slat_2_18.castShadow = options.castShadow ?? true;
  mesh_bench_seat_slat_2_18.receiveShadow = options.receiveShadow ?? true;
  mesh_bench_seat_slat_2_18.userData.sculptComponent = {"id": "bench-seat-slat-2", "name": "Bench seat slat 2", "level": "meso", "role": "seat", "importance": 0.4, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Flat aluminium strip.", "geometryDescriptor": {"topologyIntent": "Flat aluminium strip.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "bench", "attachment": {"parentId": "bench", "parentSocket": "bench-seat", "localStart": [-1.05, 0.08, 0.0], "localEnd": [1.05, 0.08, 0.0], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 2.1, "height": 0.02, "depth": 0.07, "units": "m", "confidence": 0.65}, "transform": {"position": [0.0, 0.08, 0.0], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench-seat-slat-2", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "alu-bench"}}, "material": "alu-bench", "materialLayers": ["alu-bench"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.35, "microRoughness": 0.25, "bumpAmplitude": 0.004, "normalPattern": "longitudinal brushed grain along slats", "displacementPattern": "none", "occlusionPattern": "shadow in slat gaps", "edgeWearPattern": "polished top edges from use", "notes": "dulling at seat centre"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(201, 205, 207, 1.0)", "secondaryAlbedo": "rgba(158, 163, 166, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(201, 205, 207, 1.0)"}, {"position": 1.0, "color": "rgba(158, 163, 166, 1.0)"}]}}};
  node_bench_seat_slat_2_18.add(mesh_bench_seat_slat_2_18);
  meshes["bench-seat-slat-2"] = mesh_bench_seat_slat_2_18;
  colliders["bench-seat-slat-2"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."};
  destructionGroups["bench-seat-slat-2"] ??= [];
  destructionGroups["bench-seat-slat-2"].push(node_bench_seat_slat_2_18);

  const endpoint_bench_seat_slat_3_19 = makeAttachmentEndpoint(null);
  const node_bench_seat_slat_3_19 = new THREE.Group();
  node_bench_seat_slat_3_19.name = "Bench seat slat 3__pivot";
  node_bench_seat_slat_3_19.scale.set(1, 1, 1);
  if (endpoint_bench_seat_slat_3_19) {
    node_bench_seat_slat_3_19.position.copy(endpoint_bench_seat_slat_3_19.start);
    node_bench_seat_slat_3_19.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_bench_seat_slat_3_19.position.set(0.0, 0.08, 0.12);
    node_bench_seat_slat_3_19.rotation.set(0.0, 0.0, 0.0);
  }
  node_bench_seat_slat_3_19.userData.sculptComponent = {"id": "bench-seat-slat-3", "name": "Bench seat slat 3", "level": "meso", "role": "seat", "importance": 0.4, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Flat aluminium strip.", "geometryDescriptor": {"topologyIntent": "Flat aluminium strip.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "bench", "attachment": {"parentId": "bench", "parentSocket": "bench-seat", "localStart": [-1.05, 0.08, 0.12], "localEnd": [1.05, 0.08, 0.12], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 2.1, "height": 0.02, "depth": 0.07, "units": "m", "confidence": 0.65}, "transform": {"position": [0.0, 0.08, 0.12], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench-seat-slat-3", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "alu-bench"}}, "material": "alu-bench", "materialLayers": ["alu-bench"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.35, "microRoughness": 0.25, "bumpAmplitude": 0.004, "normalPattern": "longitudinal brushed grain along slats", "displacementPattern": "none", "occlusionPattern": "shadow in slat gaps", "edgeWearPattern": "polished top edges from use", "notes": "dulling at seat centre"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(201, 205, 207, 1.0)", "secondaryAlbedo": "rgba(158, 163, 166, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(201, 205, 207, 1.0)"}, {"position": 1.0, "color": "rgba(158, 163, 166, 1.0)"}]}}};
  node_bench_seat_slat_3_19.userData.actionProfile = {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench-seat-slat-3", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "alu-bench"}};
  (nodes["bench"] ?? root).add(node_bench_seat_slat_3_19);
  nodes["bench-seat-slat-3"] = node_bench_seat_slat_3_19;
  const mesh_bench_seat_slat_3_19Geometry = endpoint_bench_seat_slat_3_19
    ? new THREE.CylinderGeometry(endpoint_bench_seat_slat_3_19.endRadius, endpoint_bench_seat_slat_3_19.baseRadius, endpoint_bench_seat_slat_3_19.length, 16, 6)
    : new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
  if (!endpoint_bench_seat_slat_3_19) {
    mesh_bench_seat_slat_3_19Geometry.scale(2.1, 0.02, 0.07);
  }
  const mesh_bench_seat_slat_3_19 = new THREE.Mesh(
    mesh_bench_seat_slat_3_19Geometry,
    materialMap["alu-bench"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_bench_seat_slat_3_19.name = "Bench seat slat 3";
  if (endpoint_bench_seat_slat_3_19) {
    mesh_bench_seat_slat_3_19.position.copy(endpoint_bench_seat_slat_3_19.midpoint);
    mesh_bench_seat_slat_3_19.quaternion.copy(endpoint_bench_seat_slat_3_19.quaternion);
  }
  mesh_bench_seat_slat_3_19.castShadow = options.castShadow ?? true;
  mesh_bench_seat_slat_3_19.receiveShadow = options.receiveShadow ?? true;
  mesh_bench_seat_slat_3_19.userData.sculptComponent = {"id": "bench-seat-slat-3", "name": "Bench seat slat 3", "level": "meso", "role": "seat", "importance": 0.4, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Flat aluminium strip.", "geometryDescriptor": {"topologyIntent": "Flat aluminium strip.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "bench", "attachment": {"parentId": "bench", "parentSocket": "bench-seat", "localStart": [-1.05, 0.08, 0.12], "localEnd": [1.05, 0.08, 0.12], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 2.1, "height": 0.02, "depth": 0.07, "units": "m", "confidence": 0.65}, "transform": {"position": [0.0, 0.08, 0.12], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench-seat-slat-3", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "alu-bench"}}, "material": "alu-bench", "materialLayers": ["alu-bench"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.35, "microRoughness": 0.25, "bumpAmplitude": 0.004, "normalPattern": "longitudinal brushed grain along slats", "displacementPattern": "none", "occlusionPattern": "shadow in slat gaps", "edgeWearPattern": "polished top edges from use", "notes": "dulling at seat centre"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(201, 205, 207, 1.0)", "secondaryAlbedo": "rgba(158, 163, 166, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(201, 205, 207, 1.0)"}, {"position": 1.0, "color": "rgba(158, 163, 166, 1.0)"}]}}};
  node_bench_seat_slat_3_19.add(mesh_bench_seat_slat_3_19);
  meshes["bench-seat-slat-3"] = mesh_bench_seat_slat_3_19;
  colliders["bench-seat-slat-3"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."};
  destructionGroups["bench-seat-slat-3"] ??= [];
  destructionGroups["bench-seat-slat-3"].push(node_bench_seat_slat_3_19);

  const endpoint_bench_bracket_a_20 = makeAttachmentEndpoint(null);
  const node_bench_bracket_a_20 = new THREE.Group();
  node_bench_bracket_a_20.name = "Bench bracket A (outer)__pivot";
  node_bench_bracket_a_20.scale.set(1, 1, 1);
  if (endpoint_bench_bracket_a_20) {
    node_bench_bracket_a_20.position.copy(endpoint_bench_bracket_a_20.start);
    node_bench_bracket_a_20.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_bench_bracket_a_20.position.set(-0.81, -0.11, 0.0);
    node_bench_bracket_a_20.rotation.set(0.0, 0.0, 0.0);
  }
  node_bench_bracket_a_20.userData.sculptComponent = {"id": "bench-bracket-a", "name": "Bench bracket A (outer)", "level": "meso", "role": "seat", "importance": 0.3, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Steel bracket plate.", "geometryDescriptor": {"topologyIntent": "Steel bracket plate.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "bench", "attachment": {"parentId": "bench", "parentSocket": "bench-seat", "localStart": [-0.81, -0.31, -0.2], "localEnd": [-0.81, 0.09, 0.2], "contactType": "embed", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.04, "height": 0.4, "depth": 0.4, "units": "m", "confidence": 0.65}, "transform": {"position": [-0.81, -0.11, 0.0], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench-bracket-a", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}}, "material": "post-cream", "materialLayers": ["post-cream"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.5, "microRoughness": 0.2, "bumpAmplitude": 0.008, "normalPattern": "smooth powder-coat with faint orange-peel", "displacementPattern": "none", "occlusionPattern": "grime band on lower 20 cm", "edgeWearPattern": "chipped edges at post feet", "notes": "scuffs where people lean"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(230, 223, 200, 1.0)", "secondaryAlbedo": "rgba(207, 199, 172, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(230, 223, 200, 1.0)"}, {"position": 1.0, "color": "rgba(207, 199, 172, 1.0)"}]}}};
  node_bench_bracket_a_20.userData.actionProfile = {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench-bracket-a", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}};
  (nodes["bench"] ?? root).add(node_bench_bracket_a_20);
  nodes["bench-bracket-a"] = node_bench_bracket_a_20;
  const mesh_bench_bracket_a_20Geometry = endpoint_bench_bracket_a_20
    ? new THREE.CylinderGeometry(endpoint_bench_bracket_a_20.endRadius, endpoint_bench_bracket_a_20.baseRadius, endpoint_bench_bracket_a_20.length, 16, 6)
    : new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
  if (!endpoint_bench_bracket_a_20) {
    mesh_bench_bracket_a_20Geometry.scale(0.04, 0.4, 0.4);
  }
  const mesh_bench_bracket_a_20 = new THREE.Mesh(
    mesh_bench_bracket_a_20Geometry,
    materialMap["post-cream"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_bench_bracket_a_20.name = "Bench bracket A (outer)";
  if (endpoint_bench_bracket_a_20) {
    mesh_bench_bracket_a_20.position.copy(endpoint_bench_bracket_a_20.midpoint);
    mesh_bench_bracket_a_20.quaternion.copy(endpoint_bench_bracket_a_20.quaternion);
  }
  mesh_bench_bracket_a_20.castShadow = options.castShadow ?? true;
  mesh_bench_bracket_a_20.receiveShadow = options.receiveShadow ?? true;
  mesh_bench_bracket_a_20.userData.sculptComponent = {"id": "bench-bracket-a", "name": "Bench bracket A (outer)", "level": "meso", "role": "seat", "importance": 0.3, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Steel bracket plate.", "geometryDescriptor": {"topologyIntent": "Steel bracket plate.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "bench", "attachment": {"parentId": "bench", "parentSocket": "bench-seat", "localStart": [-0.81, -0.31, -0.2], "localEnd": [-0.81, 0.09, 0.2], "contactType": "embed", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.04, "height": 0.4, "depth": 0.4, "units": "m", "confidence": 0.65}, "transform": {"position": [-0.81, -0.11, 0.0], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench-bracket-a", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}}, "material": "post-cream", "materialLayers": ["post-cream"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.5, "microRoughness": 0.2, "bumpAmplitude": 0.008, "normalPattern": "smooth powder-coat with faint orange-peel", "displacementPattern": "none", "occlusionPattern": "grime band on lower 20 cm", "edgeWearPattern": "chipped edges at post feet", "notes": "scuffs where people lean"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(230, 223, 200, 1.0)", "secondaryAlbedo": "rgba(207, 199, 172, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(230, 223, 200, 1.0)"}, {"position": 1.0, "color": "rgba(207, 199, 172, 1.0)"}]}}};
  node_bench_bracket_a_20.add(mesh_bench_bracket_a_20);
  meshes["bench-bracket-a"] = mesh_bench_bracket_a_20;
  colliders["bench-bracket-a"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."};
  destructionGroups["bench-bracket-a"] ??= [];
  destructionGroups["bench-bracket-a"].push(node_bench_bracket_a_20);

  const endpoint_bench_bracket_b_21 = makeAttachmentEndpoint(null);
  const node_bench_bracket_b_21 = new THREE.Group();
  node_bench_bracket_b_21.name = "Bench bracket B (inner)__pivot";
  node_bench_bracket_b_21.scale.set(1, 1, 1);
  if (endpoint_bench_bracket_b_21) {
    node_bench_bracket_b_21.position.copy(endpoint_bench_bracket_b_21.start);
    node_bench_bracket_b_21.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_bench_bracket_b_21.position.set(0.29, -0.11, 0.0);
    node_bench_bracket_b_21.rotation.set(0.0, 0.0, 0.0);
  }
  node_bench_bracket_b_21.userData.sculptComponent = {"id": "bench-bracket-b", "name": "Bench bracket B (inner)", "level": "meso", "role": "seat", "importance": 0.3, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Steel bracket plate.", "geometryDescriptor": {"topologyIntent": "Steel bracket plate.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "bench", "attachment": {"parentId": "bench", "parentSocket": "bench-seat", "localStart": [0.29, -0.31, -0.2], "localEnd": [0.29, 0.09, 0.2], "contactType": "embed", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.04, "height": 0.4, "depth": 0.4, "units": "m", "confidence": 0.65}, "transform": {"position": [0.29, -0.11, 0.0], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench-bracket-b", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}}, "material": "post-cream", "materialLayers": ["post-cream"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.5, "microRoughness": 0.2, "bumpAmplitude": 0.008, "normalPattern": "smooth powder-coat with faint orange-peel", "displacementPattern": "none", "occlusionPattern": "grime band on lower 20 cm", "edgeWearPattern": "chipped edges at post feet", "notes": "scuffs where people lean"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(230, 223, 200, 1.0)", "secondaryAlbedo": "rgba(207, 199, 172, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(230, 223, 200, 1.0)"}, {"position": 1.0, "color": "rgba(207, 199, 172, 1.0)"}]}}};
  node_bench_bracket_b_21.userData.actionProfile = {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench-bracket-b", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}};
  (nodes["bench"] ?? root).add(node_bench_bracket_b_21);
  nodes["bench-bracket-b"] = node_bench_bracket_b_21;
  const mesh_bench_bracket_b_21Geometry = endpoint_bench_bracket_b_21
    ? new THREE.CylinderGeometry(endpoint_bench_bracket_b_21.endRadius, endpoint_bench_bracket_b_21.baseRadius, endpoint_bench_bracket_b_21.length, 16, 6)
    : new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
  if (!endpoint_bench_bracket_b_21) {
    mesh_bench_bracket_b_21Geometry.scale(0.04, 0.4, 0.4);
  }
  const mesh_bench_bracket_b_21 = new THREE.Mesh(
    mesh_bench_bracket_b_21Geometry,
    materialMap["post-cream"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_bench_bracket_b_21.name = "Bench bracket B (inner)";
  if (endpoint_bench_bracket_b_21) {
    mesh_bench_bracket_b_21.position.copy(endpoint_bench_bracket_b_21.midpoint);
    mesh_bench_bracket_b_21.quaternion.copy(endpoint_bench_bracket_b_21.quaternion);
  }
  mesh_bench_bracket_b_21.castShadow = options.castShadow ?? true;
  mesh_bench_bracket_b_21.receiveShadow = options.receiveShadow ?? true;
  mesh_bench_bracket_b_21.userData.sculptComponent = {"id": "bench-bracket-b", "name": "Bench bracket B (inner)", "level": "meso", "role": "seat", "importance": 0.3, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Steel bracket plate.", "geometryDescriptor": {"topologyIntent": "Steel bracket plate.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "bench", "attachment": {"parentId": "bench", "parentSocket": "bench-seat", "localStart": [0.29, -0.31, -0.2], "localEnd": [0.29, 0.09, 0.2], "contactType": "embed", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.04, "height": 0.4, "depth": 0.4, "units": "m", "confidence": 0.65}, "transform": {"position": [0.29, -0.11, 0.0], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench-bracket-b", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}}, "material": "post-cream", "materialLayers": ["post-cream"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.5, "microRoughness": 0.2, "bumpAmplitude": 0.008, "normalPattern": "smooth powder-coat with faint orange-peel", "displacementPattern": "none", "occlusionPattern": "grime band on lower 20 cm", "edgeWearPattern": "chipped edges at post feet", "notes": "scuffs where people lean"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(230, 223, 200, 1.0)", "secondaryAlbedo": "rgba(207, 199, 172, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(230, 223, 200, 1.0)"}, {"position": 1.0, "color": "rgba(207, 199, 172, 1.0)"}]}}};
  node_bench_bracket_b_21.add(mesh_bench_bracket_b_21);
  meshes["bench-bracket-b"] = mesh_bench_bracket_b_21;
  colliders["bench-bracket-b"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."};
  destructionGroups["bench-bracket-b"] ??= [];
  destructionGroups["bench-bracket-b"].push(node_bench_bracket_b_21);

  const endpoint_stop_sign_22 = makeAttachmentEndpoint(null);
  const node_stop_sign_22 = new THREE.Group();
  node_stop_sign_22.name = "Blue stop plate__pivot";
  node_stop_sign_22.scale.set(1, 1, 1);
  if (endpoint_stop_sign_22) {
    node_stop_sign_22.position.copy(endpoint_stop_sign_22.start);
    node_stop_sign_22.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_stop_sign_22.position.set(0.0, 0.85, 0.05);
    node_stop_sign_22.rotation.set(0.0, 0.0, 0.0);
  }
  node_stop_sign_22.userData.sculptComponent = {"id": "stop-sign", "name": "Blue stop plate", "level": "meso", "role": "signage", "importance": 0.4, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Flat plate clamped on pole.", "geometryDescriptor": {"topologyIntent": "Flat plate clamped on pole.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "stop-pole", "attachment": {"parentId": "stop-pole", "parentSocket": "root-origin", "localStart": [0.0, 0.7, 0.05], "localEnd": [0.0, 1.0, 0.05], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.11, "height": 0.3, "depth": 0.03, "units": "m", "confidence": 0.65}, "transform": {"position": [0.0, 0.85, 0.05], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "signage", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "stop-sign", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "sign-blue"}}, "material": "sign-blue", "materialLayers": ["sign-blue"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.4, "microRoughness": 0.15, "bumpAmplitude": 0.002, "normalPattern": "flat printed plate", "displacementPattern": "none", "occlusionPattern": "soft AO at clamp", "edgeWearPattern": "faded upper edge", "notes": "UV fade"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(47, 92, 158, 1.0)", "secondaryAlbedo": "rgba(36, 74, 130, 1.0)", "materialClass": "plastic", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(47, 92, 158, 1.0)"}, {"position": 1.0, "color": "rgba(36, 74, 130, 1.0)"}]}}};
  node_stop_sign_22.userData.actionProfile = {"animationRole": "signage", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "stop-sign", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "sign-blue"}};
  (nodes["stop-pole"] ?? root).add(node_stop_sign_22);
  nodes["stop-sign"] = node_stop_sign_22;
  const mesh_stop_sign_22Geometry = endpoint_stop_sign_22
    ? new THREE.CylinderGeometry(endpoint_stop_sign_22.endRadius, endpoint_stop_sign_22.baseRadius, endpoint_stop_sign_22.length, 16, 6)
    : new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
  if (!endpoint_stop_sign_22) {
    mesh_stop_sign_22Geometry.scale(0.11, 0.3, 0.03);
  }
  const mesh_stop_sign_22 = new THREE.Mesh(
    mesh_stop_sign_22Geometry,
    materialMap["sign-blue"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_stop_sign_22.name = "Blue stop plate";
  if (endpoint_stop_sign_22) {
    mesh_stop_sign_22.position.copy(endpoint_stop_sign_22.midpoint);
    mesh_stop_sign_22.quaternion.copy(endpoint_stop_sign_22.quaternion);
  }
  mesh_stop_sign_22.castShadow = options.castShadow ?? true;
  mesh_stop_sign_22.receiveShadow = options.receiveShadow ?? true;
  mesh_stop_sign_22.userData.sculptComponent = {"id": "stop-sign", "name": "Blue stop plate", "level": "meso", "role": "signage", "importance": 0.4, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Flat plate clamped on pole.", "geometryDescriptor": {"topologyIntent": "Flat plate clamped on pole.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "stop-pole", "attachment": {"parentId": "stop-pole", "parentSocket": "root-origin", "localStart": [0.0, 0.7, 0.05], "localEnd": [0.0, 1.0, 0.05], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.11, "height": 0.3, "depth": 0.03, "units": "m", "confidence": 0.65}, "transform": {"position": [0.0, 0.85, 0.05], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "signage", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "stop-sign", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "sign-blue"}}, "material": "sign-blue", "materialLayers": ["sign-blue"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.4, "microRoughness": 0.15, "bumpAmplitude": 0.002, "normalPattern": "flat printed plate", "displacementPattern": "none", "occlusionPattern": "soft AO at clamp", "edgeWearPattern": "faded upper edge", "notes": "UV fade"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(47, 92, 158, 1.0)", "secondaryAlbedo": "rgba(36, 74, 130, 1.0)", "materialClass": "plastic", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(47, 92, 158, 1.0)"}, {"position": 1.0, "color": "rgba(36, 74, 130, 1.0)"}]}}};
  node_stop_sign_22.add(mesh_stop_sign_22);
  meshes["stop-sign"] = mesh_stop_sign_22;
  colliders["stop-sign"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."};
  destructionGroups["stop-sign"] ??= [];
  destructionGroups["stop-sign"].push(node_stop_sign_22);

  const endpoint_litter_bin_23 = makeAttachmentEndpoint(null);
  const node_litter_bin_23 = new THREE.Group();
  node_litter_bin_23.name = "Green litter bin__pivot";
  node_litter_bin_23.scale.set(1, 1, 1);
  if (endpoint_litter_bin_23) {
    node_litter_bin_23.position.copy(endpoint_litter_bin_23.start);
    node_litter_bin_23.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_litter_bin_23.position.set(2.1, 0.35, 0.5);
    node_litter_bin_23.rotation.set(0.0, 0.0, 0.0);
  }
  node_litter_bin_23.userData.sculptComponent = {"id": "litter-bin", "name": "Green litter bin", "level": "meso", "role": "furniture", "importance": 0.4, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Moulded box body: assembled-solid blockout (slight taper omitted).", "geometryDescriptor": {"topologyIntent": "Moulded box body: assembled-solid blockout (slight taper omitted).", "edgeTreatment": {"type": "bevel", "bevelRadius": 0.02, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": {"parentId": "root", "parentSocket": "root-origin", "localStart": [2.1, -0.025, 0.5], "localEnd": [2.1, 0.725, 0.5], "contactType": "butt", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.35, "height": 0.75, "depth": 0.35, "units": "m", "confidence": 0.65}, "transform": {"position": [2.1, 0.35, 0.5], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "furniture", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "litter-bin", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "bin-green"}}, "material": "bin-green", "materialLayers": ["bin-green"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "bin-yellow-label", "type": "decal", "description": "yellow label stripe on bin front"}], "surfaceDetail": {"macroRoughness": 0.6, "microRoughness": 0.3, "bumpAmplitude": 0.006, "normalPattern": "moulded plastic grain", "displacementPattern": "none", "occlusionPattern": "lid-rim grime", "edgeWearPattern": "scuffed corners", "notes": "yellow label stripe"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(31, 94, 67, 1.0)", "secondaryAlbedo": "rgba(24, 74, 54, 1.0)", "materialClass": "plastic", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(31, 94, 67, 1.0)"}, {"position": 1.0, "color": "rgba(24, 74, 54, 1.0)"}]}}};
  node_litter_bin_23.userData.actionProfile = {"animationRole": "furniture", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "litter-bin", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "bin-green"}};
  (nodes["root"] ?? root).add(node_litter_bin_23);
  nodes["litter-bin"] = node_litter_bin_23;
  const mesh_litter_bin_23Geometry = endpoint_litter_bin_23
    ? new THREE.CylinderGeometry(endpoint_litter_bin_23.endRadius, endpoint_litter_bin_23.baseRadius, endpoint_litter_bin_23.length, 16, 6)
    : new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
  if (!endpoint_litter_bin_23) {
    mesh_litter_bin_23Geometry.scale(0.35, 0.75, 0.35);
  }
  const mesh_litter_bin_23 = new THREE.Mesh(
    mesh_litter_bin_23Geometry,
    materialMap["bin-green"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_litter_bin_23.name = "Green litter bin";
  if (endpoint_litter_bin_23) {
    mesh_litter_bin_23.position.copy(endpoint_litter_bin_23.midpoint);
    mesh_litter_bin_23.quaternion.copy(endpoint_litter_bin_23.quaternion);
  }
  mesh_litter_bin_23.castShadow = options.castShadow ?? true;
  mesh_litter_bin_23.receiveShadow = options.receiveShadow ?? true;
  mesh_litter_bin_23.userData.sculptComponent = {"id": "litter-bin", "name": "Green litter bin", "level": "meso", "role": "furniture", "importance": 0.4, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Moulded box body: assembled-solid blockout (slight taper omitted).", "geometryDescriptor": {"topologyIntent": "Moulded box body: assembled-solid blockout (slight taper omitted).", "edgeTreatment": {"type": "bevel", "bevelRadius": 0.02, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": {"parentId": "root", "parentSocket": "root-origin", "localStart": [2.1, -0.025, 0.5], "localEnd": [2.1, 0.725, 0.5], "contactType": "butt", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.35, "height": 0.75, "depth": 0.35, "units": "m", "confidence": 0.65}, "transform": {"position": [2.1, 0.35, 0.5], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "furniture", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "litter-bin", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "bin-green"}}, "material": "bin-green", "materialLayers": ["bin-green"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "bin-yellow-label", "type": "decal", "description": "yellow label stripe on bin front"}], "surfaceDetail": {"macroRoughness": 0.6, "microRoughness": 0.3, "bumpAmplitude": 0.006, "normalPattern": "moulded plastic grain", "displacementPattern": "none", "occlusionPattern": "lid-rim grime", "edgeWearPattern": "scuffed corners", "notes": "yellow label stripe"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(31, 94, 67, 1.0)", "secondaryAlbedo": "rgba(24, 74, 54, 1.0)", "materialClass": "plastic", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(31, 94, 67, 1.0)"}, {"position": 1.0, "color": "rgba(24, 74, 54, 1.0)"}]}}};
  node_litter_bin_23.add(mesh_litter_bin_23);
  meshes["litter-bin"] = mesh_litter_bin_23;
  colliders["litter-bin"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."};
  destructionGroups["litter-bin"] ??= [];
  destructionGroups["litter-bin"].push(node_litter_bin_23);

  const endpoint_cctv_dome_24 = makeAttachmentEndpoint(null);
  const node_cctv_dome_24 = new THREE.Group();
  node_cctv_dome_24.name = "CCTV dome camera__pivot";
  node_cctv_dome_24.scale.set(1, 1, 1);
  if (endpoint_cctv_dome_24) {
    node_cctv_dome_24.position.copy(endpoint_cctv_dome_24.start);
    node_cctv_dome_24.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_cctv_dome_24.position.set(-1.2, -0.13, -0.05);
    node_cctv_dome_24.rotation.set(0.0, 0.0, 0.0);
  }
  node_cctv_dome_24.userData.sculptComponent = {"id": "cctv-dome", "name": "CCTV dome camera", "level": "micro", "role": "detail", "importance": 0.2, "confidence": 0.7, "primitive": "sphere", "topologyClass": "continuous-sculpt", "topologyRationale": "Small hemispherical dome under the fascia.", "geometryDescriptor": {"topologyIntent": "Small hemispherical dome under the fascia.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "roof-fascia", "attachment": {"parentId": "roof-fascia", "parentSocket": "roof-seat", "localStart": [-1.2, -0.13, -0.05], "localEnd": [-1.2, -0.13, 0.0], "contactType": "butt", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.08, "height": 0.08, "depth": 0.08, "units": "m", "confidence": 0.65}, "transform": {"position": [-1.2, -0.13, -0.05], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "detail", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "cctv-dome", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "pole-grey"}}, "material": "pole-grey", "materialLayers": ["pole-grey"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.5, "microRoughness": 0.2, "bumpAmplitude": 0.004, "normalPattern": "smooth painted tube", "displacementPattern": "none", "occlusionPattern": "darker where plate clamps", "edgeWearPattern": "scuffs below 1.2 m", "notes": "vertical scratches"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(127, 139, 147, 1.0)", "secondaryAlbedo": "rgba(105, 116, 123, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(127, 139, 147, 1.0)"}, {"position": 1.0, "color": "rgba(105, 116, 123, 1.0)"}]}}};
  node_cctv_dome_24.userData.actionProfile = {"animationRole": "detail", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "cctv-dome", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "pole-grey"}};
  (nodes["roof-fascia"] ?? root).add(node_cctv_dome_24);
  nodes["cctv-dome"] = node_cctv_dome_24;
  const mesh_cctv_dome_24Geometry = endpoint_cctv_dome_24
    ? new THREE.CylinderGeometry(endpoint_cctv_dome_24.endRadius, endpoint_cctv_dome_24.baseRadius, endpoint_cctv_dome_24.length, 16, 6)
    : new THREE.SphereGeometry(0.5, 32, 20);
  if (!endpoint_cctv_dome_24) {
    mesh_cctv_dome_24Geometry.scale(0.08, 0.08, 0.08);
  }
  const mesh_cctv_dome_24 = new THREE.Mesh(
    mesh_cctv_dome_24Geometry,
    materialMap["pole-grey"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_cctv_dome_24.name = "CCTV dome camera";
  if (endpoint_cctv_dome_24) {
    mesh_cctv_dome_24.position.copy(endpoint_cctv_dome_24.midpoint);
    mesh_cctv_dome_24.quaternion.copy(endpoint_cctv_dome_24.quaternion);
  }
  mesh_cctv_dome_24.castShadow = options.castShadow ?? true;
  mesh_cctv_dome_24.receiveShadow = options.receiveShadow ?? true;
  mesh_cctv_dome_24.userData.sculptComponent = {"id": "cctv-dome", "name": "CCTV dome camera", "level": "micro", "role": "detail", "importance": 0.2, "confidence": 0.7, "primitive": "sphere", "topologyClass": "continuous-sculpt", "topologyRationale": "Small hemispherical dome under the fascia.", "geometryDescriptor": {"topologyIntent": "Small hemispherical dome under the fascia.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "roof-fascia", "attachment": {"parentId": "roof-fascia", "parentSocket": "roof-seat", "localStart": [-1.2, -0.13, -0.05], "localEnd": [-1.2, -0.13, 0.0], "contactType": "butt", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.08, "height": 0.08, "depth": 0.08, "units": "m", "confidence": 0.65}, "transform": {"position": [-1.2, -0.13, -0.05], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "detail", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "cctv-dome", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "pole-grey"}}, "material": "pole-grey", "materialLayers": ["pole-grey"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.5, "microRoughness": 0.2, "bumpAmplitude": 0.004, "normalPattern": "smooth painted tube", "displacementPattern": "none", "occlusionPattern": "darker where plate clamps", "edgeWearPattern": "scuffs below 1.2 m", "notes": "vertical scratches"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(127, 139, 147, 1.0)", "secondaryAlbedo": "rgba(105, 116, 123, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(127, 139, 147, 1.0)"}, {"position": 1.0, "color": "rgba(105, 116, 123, 1.0)"}]}}};
  node_cctv_dome_24.add(mesh_cctv_dome_24);
  meshes["cctv-dome"] = mesh_cctv_dome_24;
  colliders["cctv-dome"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."};
  destructionGroups["cctv-dome"] ??= [];
  destructionGroups["cctv-dome"].push(node_cctv_dome_24);

  const endpoint_route_sticker_25 = makeAttachmentEndpoint(null);
  const node_route_sticker_25 = new THREE.Group();
  node_route_sticker_25.name = "Route sticker__pivot";
  node_route_sticker_25.scale.set(1, 1, 1);
  if (endpoint_route_sticker_25) {
    node_route_sticker_25.position.copy(endpoint_route_sticker_25.start);
    node_route_sticker_25.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_route_sticker_25.position.set(0.25, -0.05, 0.025);
    node_route_sticker_25.rotation.set(0.0, 0.0, 0.0);
  }
  node_route_sticker_25.userData.sculptComponent = {"id": "route-sticker", "name": "Route sticker", "level": "micro", "role": "detail", "importance": 0.2, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Flat decal.", "geometryDescriptor": {"topologyIntent": "Flat decal.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "roof-fascia", "attachment": {"parentId": "roof-fascia", "parentSocket": "roof-seat", "localStart": [0.16, -0.08, 0.022], "localEnd": [0.34, -0.03, 0.026], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.18, "height": 0.05, "depth": 0.002, "units": "m", "confidence": 0.65}, "transform": {"position": [0.25, -0.05, 0.025], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "detail", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "route-sticker", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "sign-blue"}}, "material": "sign-blue", "materialLayers": ["sign-blue"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.4, "microRoughness": 0.15, "bumpAmplitude": 0.002, "normalPattern": "flat printed plate", "displacementPattern": "none", "occlusionPattern": "soft AO at clamp", "edgeWearPattern": "faded upper edge", "notes": "UV fade"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(47, 92, 158, 1.0)", "secondaryAlbedo": "rgba(36, 74, 130, 1.0)", "materialClass": "plastic", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(47, 92, 158, 1.0)"}, {"position": 1.0, "color": "rgba(36, 74, 130, 1.0)"}]}}};
  node_route_sticker_25.userData.actionProfile = {"animationRole": "detail", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "route-sticker", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "sign-blue"}};
  (nodes["roof-fascia"] ?? root).add(node_route_sticker_25);
  nodes["route-sticker"] = node_route_sticker_25;
  const mesh_route_sticker_25Geometry = endpoint_route_sticker_25
    ? new THREE.CylinderGeometry(endpoint_route_sticker_25.endRadius, endpoint_route_sticker_25.baseRadius, endpoint_route_sticker_25.length, 16, 6)
    : new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
  if (!endpoint_route_sticker_25) {
    mesh_route_sticker_25Geometry.scale(0.18, 0.05, 0.002);
  }
  const mesh_route_sticker_25 = new THREE.Mesh(
    mesh_route_sticker_25Geometry,
    materialMap["sign-blue"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_route_sticker_25.name = "Route sticker";
  if (endpoint_route_sticker_25) {
    mesh_route_sticker_25.position.copy(endpoint_route_sticker_25.midpoint);
    mesh_route_sticker_25.quaternion.copy(endpoint_route_sticker_25.quaternion);
  }
  mesh_route_sticker_25.castShadow = options.castShadow ?? true;
  mesh_route_sticker_25.receiveShadow = options.receiveShadow ?? true;
  mesh_route_sticker_25.userData.sculptComponent = {"id": "route-sticker", "name": "Route sticker", "level": "micro", "role": "detail", "importance": 0.2, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Flat decal.", "geometryDescriptor": {"topologyIntent": "Flat decal.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "roof-fascia", "attachment": {"parentId": "roof-fascia", "parentSocket": "roof-seat", "localStart": [0.16, -0.08, 0.022], "localEnd": [0.34, -0.03, 0.026], "contactType": "overlap", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.18, "height": 0.05, "depth": 0.002, "units": "m", "confidence": 0.65}, "transform": {"position": [0.25, -0.05, 0.025], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "detail", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "route-sticker", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "sign-blue"}}, "material": "sign-blue", "materialLayers": ["sign-blue"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.4, "microRoughness": 0.15, "bumpAmplitude": 0.002, "normalPattern": "flat printed plate", "displacementPattern": "none", "occlusionPattern": "soft AO at clamp", "edgeWearPattern": "faded upper edge", "notes": "UV fade"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(47, 92, 158, 1.0)", "secondaryAlbedo": "rgba(36, 74, 130, 1.0)", "materialClass": "plastic", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(47, 92, 158, 1.0)"}, {"position": 1.0, "color": "rgba(36, 74, 130, 1.0)"}]}}};
  node_route_sticker_25.add(mesh_route_sticker_25);
  meshes["route-sticker"] = mesh_route_sticker_25;
  colliders["route-sticker"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."};
  destructionGroups["route-sticker"] ??= [];
  destructionGroups["route-sticker"].push(node_route_sticker_25);

  const endpoint_bench_back_support_1_26 = makeAttachmentEndpoint(null);
  const node_bench_back_support_1_26 = new THREE.Group();
  node_bench_back_support_1_26.name = "Bench back support 1__pivot";
  node_bench_back_support_1_26.scale.set(1, 1, 1);
  if (endpoint_bench_back_support_1_26) {
    node_bench_back_support_1_26.position.copy(endpoint_bench_back_support_1_26.start);
    node_bench_back_support_1_26.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_bench_back_support_1_26.position.set(-0.81, 0.305, -0.12);
    node_bench_back_support_1_26.rotation.set(0.0, 0.0, 0.0);
  }
  node_bench_back_support_1_26.userData.sculptComponent = {"id": "bench-back-support-1", "name": "Bench back support 1", "level": "meso", "role": "seat", "importance": 0.3, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Vertical cream bar carrying the back slats so they are not floating.", "geometryDescriptor": {"topologyIntent": "Vertical cream bar carrying the back slats so they are not floating.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "bench", "attachment": {"parentId": "bench", "parentSocket": "bench-seat", "localStart": [-0.81, 0.045, -0.12], "localEnd": [-0.81, 0.565, -0.12], "contactType": "embed", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.04, "height": 0.52, "depth": 0.04, "units": "m", "confidence": 0.65}, "transform": {"position": [-0.81, 0.305, -0.12], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench-back-support-1", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}}, "material": "post-cream", "materialLayers": ["post-cream"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.5, "microRoughness": 0.2, "bumpAmplitude": 0.008, "normalPattern": "smooth powder-coat with faint orange-peel", "displacementPattern": "none", "occlusionPattern": "grime band on lower 20 cm", "edgeWearPattern": "chipped edges at post feet", "notes": "scuffs where people lean"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "form", "colorMaterialRecipe": {"dominantAlbedo": "rgba(230, 223, 200, 1.0)", "secondaryAlbedo": "rgba(207, 199, 172, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(230, 223, 200, 1.0)"}, {"position": 1.0, "color": "rgba(207, 199, 172, 1.0)"}]}}};
  node_bench_back_support_1_26.userData.actionProfile = {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench-back-support-1", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}};
  (nodes["bench"] ?? root).add(node_bench_back_support_1_26);
  nodes["bench-back-support-1"] = node_bench_back_support_1_26;
  const mesh_bench_back_support_1_26Geometry = endpoint_bench_back_support_1_26
    ? new THREE.CylinderGeometry(endpoint_bench_back_support_1_26.endRadius, endpoint_bench_back_support_1_26.baseRadius, endpoint_bench_back_support_1_26.length, 16, 6)
    : new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
  if (!endpoint_bench_back_support_1_26) {
    mesh_bench_back_support_1_26Geometry.scale(0.04, 0.52, 0.04);
  }
  const mesh_bench_back_support_1_26 = new THREE.Mesh(
    mesh_bench_back_support_1_26Geometry,
    materialMap["post-cream"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_bench_back_support_1_26.name = "Bench back support 1";
  if (endpoint_bench_back_support_1_26) {
    mesh_bench_back_support_1_26.position.copy(endpoint_bench_back_support_1_26.midpoint);
    mesh_bench_back_support_1_26.quaternion.copy(endpoint_bench_back_support_1_26.quaternion);
  }
  mesh_bench_back_support_1_26.castShadow = options.castShadow ?? true;
  mesh_bench_back_support_1_26.receiveShadow = options.receiveShadow ?? true;
  mesh_bench_back_support_1_26.userData.sculptComponent = {"id": "bench-back-support-1", "name": "Bench back support 1", "level": "meso", "role": "seat", "importance": 0.3, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Vertical cream bar carrying the back slats so they are not floating.", "geometryDescriptor": {"topologyIntent": "Vertical cream bar carrying the back slats so they are not floating.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "bench", "attachment": {"parentId": "bench", "parentSocket": "bench-seat", "localStart": [-0.81, 0.045, -0.12], "localEnd": [-0.81, 0.565, -0.12], "contactType": "embed", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.04, "height": 0.52, "depth": 0.04, "units": "m", "confidence": 0.65}, "transform": {"position": [-0.81, 0.305, -0.12], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench-back-support-1", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}}, "material": "post-cream", "materialLayers": ["post-cream"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.5, "microRoughness": 0.2, "bumpAmplitude": 0.008, "normalPattern": "smooth powder-coat with faint orange-peel", "displacementPattern": "none", "occlusionPattern": "grime band on lower 20 cm", "edgeWearPattern": "chipped edges at post feet", "notes": "scuffs where people lean"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "form", "colorMaterialRecipe": {"dominantAlbedo": "rgba(230, 223, 200, 1.0)", "secondaryAlbedo": "rgba(207, 199, 172, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(230, 223, 200, 1.0)"}, {"position": 1.0, "color": "rgba(207, 199, 172, 1.0)"}]}}};
  node_bench_back_support_1_26.add(mesh_bench_back_support_1_26);
  meshes["bench-back-support-1"] = mesh_bench_back_support_1_26;
  colliders["bench-back-support-1"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."};
  destructionGroups["bench-back-support-1"] ??= [];
  destructionGroups["bench-back-support-1"].push(node_bench_back_support_1_26);

  const endpoint_bench_back_support_2_27 = makeAttachmentEndpoint(null);
  const node_bench_back_support_2_27 = new THREE.Group();
  node_bench_back_support_2_27.name = "Bench back support 2__pivot";
  node_bench_back_support_2_27.scale.set(1, 1, 1);
  if (endpoint_bench_back_support_2_27) {
    node_bench_back_support_2_27.position.copy(endpoint_bench_back_support_2_27.start);
    node_bench_back_support_2_27.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_bench_back_support_2_27.position.set(0.29, 0.305, -0.12);
    node_bench_back_support_2_27.rotation.set(0.0, 0.0, 0.0);
  }
  node_bench_back_support_2_27.userData.sculptComponent = {"id": "bench-back-support-2", "name": "Bench back support 2", "level": "meso", "role": "seat", "importance": 0.3, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Vertical cream bar carrying the back slats so they are not floating.", "geometryDescriptor": {"topologyIntent": "Vertical cream bar carrying the back slats so they are not floating.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "bench", "attachment": {"parentId": "bench", "parentSocket": "bench-seat", "localStart": [0.29, 0.045, -0.12], "localEnd": [0.29, 0.565, -0.12], "contactType": "embed", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.04, "height": 0.52, "depth": 0.04, "units": "m", "confidence": 0.65}, "transform": {"position": [0.29, 0.305, -0.12], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench-back-support-2", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}}, "material": "post-cream", "materialLayers": ["post-cream"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.5, "microRoughness": 0.2, "bumpAmplitude": 0.008, "normalPattern": "smooth powder-coat with faint orange-peel", "displacementPattern": "none", "occlusionPattern": "grime band on lower 20 cm", "edgeWearPattern": "chipped edges at post feet", "notes": "scuffs where people lean"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "form", "colorMaterialRecipe": {"dominantAlbedo": "rgba(230, 223, 200, 1.0)", "secondaryAlbedo": "rgba(207, 199, 172, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(230, 223, 200, 1.0)"}, {"position": 1.0, "color": "rgba(207, 199, 172, 1.0)"}]}}};
  node_bench_back_support_2_27.userData.actionProfile = {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench-back-support-2", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}};
  (nodes["bench"] ?? root).add(node_bench_back_support_2_27);
  nodes["bench-back-support-2"] = node_bench_back_support_2_27;
  const mesh_bench_back_support_2_27Geometry = endpoint_bench_back_support_2_27
    ? new THREE.CylinderGeometry(endpoint_bench_back_support_2_27.endRadius, endpoint_bench_back_support_2_27.baseRadius, endpoint_bench_back_support_2_27.length, 16, 6)
    : new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
  if (!endpoint_bench_back_support_2_27) {
    mesh_bench_back_support_2_27Geometry.scale(0.04, 0.52, 0.04);
  }
  const mesh_bench_back_support_2_27 = new THREE.Mesh(
    mesh_bench_back_support_2_27Geometry,
    materialMap["post-cream"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_bench_back_support_2_27.name = "Bench back support 2";
  if (endpoint_bench_back_support_2_27) {
    mesh_bench_back_support_2_27.position.copy(endpoint_bench_back_support_2_27.midpoint);
    mesh_bench_back_support_2_27.quaternion.copy(endpoint_bench_back_support_2_27.quaternion);
  }
  mesh_bench_back_support_2_27.castShadow = options.castShadow ?? true;
  mesh_bench_back_support_2_27.receiveShadow = options.receiveShadow ?? true;
  mesh_bench_back_support_2_27.userData.sculptComponent = {"id": "bench-back-support-2", "name": "Bench back support 2", "level": "meso", "role": "seat", "importance": 0.3, "confidence": 0.7, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Vertical cream bar carrying the back slats so they are not floating.", "geometryDescriptor": {"topologyIntent": "Vertical cream bar carrying the back slats so they are not floating.", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "bench", "attachment": {"parentId": "bench", "parentSocket": "bench-seat", "localStart": [0.29, 0.045, -0.12], "localEnd": [0.29, 0.565, -0.12], "contactType": "embed", "embedDepth": 0.01, "gapTolerance": 0.01, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.04, "height": 0.52, "depth": 0.04, "units": "m", "confidence": 0.65}, "transform": {"position": [0.29, 0.305, -0.12], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "seat", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "bench-back-support-2", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "post-cream"}}, "material": "post-cream", "materialLayers": ["post-cream"], "deformations": [], "joints": [], "seams": [], "localFeatures": [], "surfaceDetail": {"macroRoughness": 0.5, "microRoughness": 0.2, "bumpAmplitude": 0.008, "normalPattern": "smooth powder-coat with faint orange-peel", "displacementPattern": "none", "occlusionPattern": "grime band on lower 20 cm", "edgeWearPattern": "chipped edges at post feet", "notes": "scuffs where people lean"}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "form", "colorMaterialRecipe": {"dominantAlbedo": "rgba(230, 223, 200, 1.0)", "secondaryAlbedo": "rgba(207, 199, 172, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.75, "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": "rgba(230, 223, 200, 1.0)"}, {"position": 1.0, "color": "rgba(207, 199, 172, 1.0)"}]}}};
  node_bench_back_support_2_27.add(mesh_bench_back_support_2_27);
  meshes["bench-back-support-2"] = mesh_bench_back_support_2_27;
  colliders["bench-back-support-2"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Axis-aligned box proxy of the part."};
  destructionGroups["bench-back-support-2"] ??= [];
  destructionGroups["bench-back-support-2"].push(node_bench_back_support_2_27);

  root.userData.sculptRuntime = { nodes, meshes, sockets, colliders, destructionGroups } satisfies ProceduralModelRuntime;
  root.userData.lookDevTargets = {"qualityPriority": "reference-fidelity", "materialPass": {"albedoPaletteRequired": true, "roughnessVariationRequired": true, "normalOrBumpRequired": true, "localOverridesRequired": true, "minimumTextureResolution": 1024, "preferredTextureResolution": 2048, "independentMapChannels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "requiredSurfaceFrequencyBands": ["macro", "meso", "micro"], "geometryReliefRequiredWhenSilhouetteAffected": true, "referencePbrExtraction": {"requiredWhenSourceImagePresent": true, "targetThreshold": 0.7, "stopOnLowConfidence": true, "script": "forge/stage1_intake/extract_pbr_evidence.py", "acceptedLimitation": "single-image extraction is reference-derived inference, not exact photogrammetry"}, "mustAvoid": ["single flat albedo per material", "uniform roughness", "albedo texture reused as roughness/height/normal/AO", "single-frequency random noise", "plastic-looking smooth bark, stone, cloth, foliage, or aged material", "local color/detail described only in prose without material masks", "claiming exact PBR recovery when confidence is below the target threshold"]}, "lightingPass": {"requiredTerms": ["key light", "fill light", "rim or environment light", "exposure", "tone mapping", "background", "contact shadow"], "mustAvoid": ["ambient-only lighting", "flat value range", "missing contact shadow", "reference lighting copied without separating material readability"]}, "screenshotReview": ["Compare albedo palette and local color zones.", "Compare roughness/normal/bump response under light.", "Compare cavity dirt, edge wear, stains, moss, scratches, or other local masks.", "Compare key/fill/rim structure, exposure, tone mapping, background, and contact shadows.", "Capture a neutral-light render to verify material readability without reference lighting.", "Capture a grazing-light close-up to expose flat normals, uniform roughness, tiling, and plastic highlights.", "Capture a reference-matched render from the same camera framing as the source."]};
  root.userData.actionReadiness = {
    note: 'Use root.userData.sculptRuntime.nodes for transforms, sockets for attachments, colliders for physics proxies, and destructionGroups for breakable sets.',
  };
  return root;
}

export function createBusStopShelterLookDevLights(
  mode: 'neutral' | 'grazing' | 'reference' = 'neutral',
): THREE.Group {
  const lights = new THREE.Group();
  lights.name = "Bus Stop Shelter look-dev lights";
  const hemi = new THREE.HemisphereLight(
    mode === 'reference' ? 0xfff0d6 : 0xf2f4ff,
    0x363b42,
    mode === 'grazing' ? 0.28 : mode === 'reference' ? 0.72 : 0.85,
  );
  lights.add(hemi);
  const key = new THREE.DirectionalLight(
    mode === 'reference' ? 0xffcf8a : 0xfff4e8,
    mode === 'grazing' ? 4.2 : mode === 'reference' ? 2.6 : 2.15,
  );
  if (mode === 'grazing') key.position.set(7.5, 1.1, 4.0);
  else if (mode === 'reference') key.position.set(-4.5, 7.5, 5.0);
  else key.position.set(-4.0, 6.0, 5.5);
  key.castShadow = true;
  key.shadow.mapSize.set(4096, 4096);
  key.shadow.bias = -0.00025;
  key.shadow.normalBias = 0.018;
  key.shadow.radius = 7;
  key.shadow.blurSamples = 24;
  key.shadow.camera.near = 0.5;
  key.shadow.camera.far = 30;
  key.shadow.camera.left = -2.6;
  key.shadow.camera.right = 2.6;
  key.shadow.camera.top = 2.6;
  key.shadow.camera.bottom = -2.6;
  key.shadow.camera.updateProjectionMatrix();
  lights.add(key);
  const fill = new THREE.DirectionalLight(0xa8c4ff, mode === 'grazing' ? 0.12 : 0.42);
  fill.position.set(4.0, 3.0, 3.5);
  lights.add(fill);
  const rim = new THREE.DirectionalLight(0xfff1c4, mode === 'grazing' ? 0.28 : 0.85);
  rim.position.set(0.5, 4.5, -6.0);
  lights.add(rim);
  lights.userData.reviewMode = mode;
  lights.userData.lightingFromPhoto = [{"role": "key", "description": "overcast-sunny sky key from upper-left front, ~5500 K, soft", "intensity": 2.2}, {"role": "fill", "description": "ground-bounce fill from below and front, low intensity", "intensity": 0.6}, {"role": "rim", "description": "environment/sky rim along roof top edge", "intensity": 0.8}, {"role": "exposure", "description": "exposure ~0.9 with ACESFilmic tone mapping, neutral grey background, soft contact shadow on pavement"}];
  lights.userData.lookDevTargets = {"qualityPriority": "reference-fidelity", "materialPass": {"albedoPaletteRequired": true, "roughnessVariationRequired": true, "normalOrBumpRequired": true, "localOverridesRequired": true, "minimumTextureResolution": 1024, "preferredTextureResolution": 2048, "independentMapChannels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "requiredSurfaceFrequencyBands": ["macro", "meso", "micro"], "geometryReliefRequiredWhenSilhouetteAffected": true, "referencePbrExtraction": {"requiredWhenSourceImagePresent": true, "targetThreshold": 0.7, "stopOnLowConfidence": true, "script": "forge/stage1_intake/extract_pbr_evidence.py", "acceptedLimitation": "single-image extraction is reference-derived inference, not exact photogrammetry"}, "mustAvoid": ["single flat albedo per material", "uniform roughness", "albedo texture reused as roughness/height/normal/AO", "single-frequency random noise", "plastic-looking smooth bark, stone, cloth, foliage, or aged material", "local color/detail described only in prose without material masks", "claiming exact PBR recovery when confidence is below the target threshold"]}, "lightingPass": {"requiredTerms": ["key light", "fill light", "rim or environment light", "exposure", "tone mapping", "background", "contact shadow"], "mustAvoid": ["ambient-only lighting", "flat value range", "missing contact shadow", "reference lighting copied without separating material readability"]}, "screenshotReview": ["Compare albedo palette and local color zones.", "Compare roughness/normal/bump response under light.", "Compare cavity dirt, edge wear, stains, moss, scratches, or other local masks.", "Compare key/fill/rim structure, exposure, tone mapping, background, and contact shadows.", "Capture a neutral-light render to verify material readability without reference lighting.", "Capture a grazing-light close-up to expose flat normals, uniform roughness, tiling, and plastic highlights.", "Capture a reference-matched render from the same camera framing as the source."]};
  return lights;
}

// PBR materials (clearcoat/iridescence/transmission/anisotropy) need an environment
// map to visually behave as intended — call this once per renderer and assign the
// result to scene.environment before rendering. No external HDR asset required.
export function createBusStopShelterEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  return texture;
}

// Plan 1.3 §3.2 — auto-framing by bounding box. The Divine Eye can only compare a
// render to the reference if the object is FRAMED consistently (an object framed
// differently scores as wrong even when its shape is right). This positions the camera
// deterministically from the object's bounding box so it fills the frame at a stable
// margin, and sets near/far to the object scale. Call after adding the model to the
// scene, and again on resize (after updating camera.aspect).
export function frameBusStopShelterCamera(
  camera: THREE.PerspectiveCamera,
  object: THREE.Object3D,
  options: { margin?: number; azimuthDeg?: number; elevationDeg?: number } = {},
): void {
  const box = new THREE.Box3().setFromObject(object);
  if (box.isEmpty()) return;
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const margin = options.margin ?? 1.15;
  const maxDim = Math.max(size.x, size.y, size.z) * margin;
  const fov = (camera.fov * Math.PI) / 180;
  // distance so the largest object dimension fits vertically in the frame
  const distance = (maxDim / 2) / Math.tan(fov / 2);
  const az = ((options.azimuthDeg ?? 0) * Math.PI) / 180;
  const el = ((options.elevationDeg ?? 0) * Math.PI) / 180;
  const dir = new THREE.Vector3(
    Math.sin(az) * Math.cos(el),
    Math.sin(el),
    Math.cos(az) * Math.cos(el),
  );
  camera.position.copy(center).addScaledVector(dir, distance);
  camera.near = Math.max(0.01, distance - maxDim);
  camera.far = distance + maxDim * 2;
  camera.lookAt(center);
  camera.updateProjectionMatrix();
}

// Plan 1.3 §3.2c — PRESENTATION composer (DOF + bloom). CRITICAL (R-POSTFX): this is
// for the showcase/hero render ONLY. The Divine Eye's EVALUATION render MUST use a
// plain renderer with NO composer — bloom blows highlights and DOF blurs edges, which
// would corrupt the deterministic IoU/DCD/edge/blowout signals. Enable dof/bloom ONLY
// when the reference photo actually exhibits them (detect_reference_effects.py authorizes).
export function createBusStopShelterPresentationComposer(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  options: { dof?: boolean; bloom?: boolean; bloomStrength?: number; dofFocus?: number; dofAperture?: number } = {},
): EffectComposer {
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  if (options.dof) {
    composer.addPass(new BokehPass(scene, camera, {
      focus: options.dofFocus ?? 10.0,
      aperture: options.dofAperture ?? 0.0002,
      maxblur: 0.01,
    }));
  }
  if (options.bloom) {
    const size = new THREE.Vector2();
    renderer.getSize(size);
    composer.addPass(new UnrealBloomPass(size, options.bloomStrength ?? 0.4, 0.4, 0.85));
  }
  return composer;
}

export function configureBusStopShelterRenderer(renderer: THREE.WebGLRenderer): void {
  // Load-bearing for view-dependent finishes (anodized / Doppler): without ACES + sRGB
  // the environment reflection reads flat/washed instead of a believable metal response.
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
}

export function createBusStopShelterInspectControls(
  camera: THREE.Camera,
  domElement: HTMLElement,
): OrbitControls {
  // View-dependent finishes only read correctly once the user orbits — their color
  // comes from the environment reflection, not albedo, so free rotation matters here.
  const controls = new OrbitControls(camera, domElement);
  controls.enableDamping = true;
  controls.minDistance = 1.0;
  controls.maxDistance = 8.0;
  controls.autoRotate = false;
  return controls;
}
