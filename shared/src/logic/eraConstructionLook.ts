import {
  DEFAULT_CULTURE_ID,
  normalizeCultureId,
  type CultureColorValue,
  type CultureScaffoldingConfig,
  type ScaffoldingHoist,
  type ScaffoldingMethod,
  type ScaffoldingPerimeter,
} from '../types/culture.js';
import { isPreIndustrialCulture, type EraCultureLike } from './eraServiceVehicles.js';

/**
 * How a town's construction crews and building sites look in its era.
 *
 * Construction crews used one modern figure everywhere (plaid shirt, jeans, white hard hat,
 * tool belt) and sites used steel scaffolding, orange barriers, a yellow road roller and a
 * yellow rail work car. Each era now gets its own clothing, headwear, hand tool and site style,
 * and every DLC pack can declare its own building scaffolding method, hoist, perimeter, colors,
 * and optional custom GLB prop model in `pack.json`.
 */
export type EraHeadwear = 'hardhat' | 'none' | 'headband' | 'flatcap' | 'cowboy' | 'visor' | 'divehood';
export type EraHandTool = 'hammer' | 'mallet' | 'axe' | 'adze' | 'rope';
export type EraSiteStyle = 'modern' | 'timber' | 'edo' | 'bamboo' | 'frontier' | 'deco' | 'wartime' | 'cyber' | 'reef';

export interface EraConstructionLook {
  cultureId: string;
  /** Short description of the crew, for labels and tests. */
  worker: string;
  /** Clothing colours (hex). `shirt` recolours the torso and sleeves, `trousers` the legs. */
  shirt: number;
  trousers: number;
  /** Apron or vest colour laid over the torso, if any. */
  apron?: number;
  headwear: EraHeadwear;
  headwearColor: number;
  /** The modern leather tool belt with power-tool pouches. */
  toolBelt: boolean;
  tool: EraHandTool;
  site: EraSiteStyle;
  preIndustrial: boolean;
}

export interface ResolvedScaffoldingConfig {
  cultureId: string;
  method: ScaffoldingMethod;
  hoist: ScaffoldingHoist;
  perimeter: ScaffoldingPerimeter;
  colors: {
    pole: number;
    deck: number;
    accent: number;
    perimeter: number;
    crane: number;
  };
  emissive: boolean;
  propModel?: string;
  propModelUrl?: string;
  propScale: number;
}

export type ScaffoldingCultureLike = (EraCultureLike & {
  scaffolding?: CultureScaffoldingConfig;
  scaffoldingPropModelUrl?: string;
}) | null | undefined;

const LOOKS: Record<string, Omit<EraConstructionLook, 'cultureId' | 'preIndustrial'>> = {
  modern: { worker: 'Modern crew: hard hat, plaid shirt, jeans, tool belt', shirt: 0x8fa3b5, trousers: 0x4d6478, headwear: 'hardhat', headwearColor: 0xf2f2f2, toolBelt: true, tool: 'hammer', site: 'modern' },
  'age-of-pyramids': { worker: 'Egyptian labourer: linen tunic and kilt, hauling rope', shirt: 0xefe6cf, trousers: 0xc9a27a, headwear: 'none', headwearColor: 0xefe6cf, toolBelt: false, tool: 'rope', site: 'timber' },
  'before-the-kings': { worker: 'Hill-country stone builder: homespun tunic, rope sling', shirt: 0xd8c9a8, trousers: 0xa69270, headwear: 'none', headwearColor: 0xd8c9a8, toolBelt: false, tool: 'mallet', site: 'timber' },
  'kingdom-of-israel': { worker: 'Judean ashlar mason: linen tunic, leather apron, mallet', shirt: 0xdfd2b4, trousers: 0xb09972, apron: 0x7a5432, headwear: 'none', headwearColor: 0xdfd2b4, toolBelt: false, tool: 'mallet', site: 'timber' },
  'second-temple-days': { worker: 'Temple quarry mason: wool tunic, headcloth, mallet', shirt: 0xd9cbb0, trousers: 0xa89678, apron: 0x6e4a2b, headwear: 'headband', headwearColor: 0xeae0cc, toolBelt: false, tool: 'mallet', site: 'timber' },
  'hasmonean-crossroads': { worker: 'Hasmonean builder: dyed tunic, leather apron, mallet', shirt: 0xcfb998, trousers: 0x9b8668, apron: 0x70492a, headwear: 'none', headwearColor: 0xcfb998, toolBelt: false, tool: 'mallet', site: 'timber' },
  'ancient-greece': { worker: 'Greek mason: wool exomis tunic, leather apron, mallet', shirt: 0xd8c7a1, trousers: 0xc9b58c, apron: 0x7a5230, headwear: 'none', headwearColor: 0xd8c7a1, toolBelt: false, tool: 'mallet', site: 'timber' },
  'imperial-rome': { worker: 'Roman faber: undyed tunic, leather apron, mallet', shirt: 0xcbbd9a, trousers: 0xb9a984, apron: 0x6b4426, headwear: 'none', headwearColor: 0xcbbd9a, toolBelt: false, tool: 'mallet', site: 'timber' },
  'islamic-golden-age': { worker: 'Abbasid master builder: linen robe, wrapped headband, mallet', shirt: 0xe8dec7, trousers: 0xcbb996, apron: 0x8a5b34, headwear: 'headband', headwearColor: 0xf4eee0, toolBelt: false, tool: 'mallet', site: 'timber' },
  'medieval-europe': { worker: 'Medieval mason: woollen tunic, leather apron, mason hammer', shirt: 0x6e5a3c, trousers: 0x4f4230, apron: 0x7b4f2a, headwear: 'none', headwearColor: 0x6e5a3c, toolBelt: false, tool: 'hammer', site: 'timber' },
  'viking-norse': { worker: 'Norse builder: wool tunic, fur-trimmed trousers, axe', shirt: 0x5d5142, trousers: 0x3e342a, headwear: 'none', headwearColor: 0x5d5142, toolBelt: false, tool: 'axe', site: 'timber' },
  'edo-japan': { worker: 'Edo daiku carpenter: indigo happi coat, headband, adze', shirt: 0x263a63, trousers: 0x2b2f3a, headwear: 'headband', headwearColor: 0xf1ece0, toolBelt: false, tool: 'adze', site: 'edo' },
  'tibetan-plateau': { worker: 'Tibetan builder: brown wool chuba, red sash, mallet', shirt: 0x553a2c, trousers: 0x2a1d17, headwear: 'none', headwearColor: 0x553a2c, toolBelt: false, tool: 'mallet', site: 'timber' },
  'ming-china': { worker: 'Ming carpenter: indigo cotton jacket, cloth headband, adze', shirt: 0x2f4a73, trousers: 0xcbbfa3, headwear: 'headband', headwearColor: 0x23262e, toolBelt: false, tool: 'adze', site: 'bamboo' },
  'ancient-india': { worker: 'Gupta mason: cotton wrap and dhoti, headband, mallet', shirt: 0xefe3c8, trousers: 0xe8d8b4, headwear: 'headband', headwearColor: 0xc8642a, toolBelt: false, tool: 'mallet', site: 'bamboo' },
  'maya-aztec-inca': { worker: 'Stone hauler: cotton tunic, red sash, grass rope', shirt: 0xf3ecdc, trousers: 0xa9683f, headwear: 'none', headwearColor: 0xf3ecdc, toolBelt: false, tool: 'rope', site: 'timber' },
  'imperial-ethiopia': { worker: 'Ethiopian builder: white cotton shamma and trousers, axe', shirt: 0xf6f1e4, trousers: 0xeae0c6, headwear: 'none', headwearColor: 0xf6f1e4, toolBelt: false, tool: 'axe', site: 'timber' },
  'polynesian-island': { worker: 'Polynesian builder: tapa wrap, fibre cord, stone adze', shirt: 0xb98a55, trousers: 0xa6763f, headwear: 'none', headwearColor: 0xb98a55, toolBelt: false, tool: 'adze', site: 'bamboo' },
  'wild-west': { worker: 'Frontier carpenter: flannel shirt, braces, wide-brim hat, hammer', shirt: 0x8c3b2e, trousers: 0x4a3a2c, headwear: 'cowboy', headwearColor: 0x6b4a2b, toolBelt: false, tool: 'hammer', site: 'frontier' },
  'art-deco-1920s': { worker: '1920s labourer: work shirt, braces, flat cap', shirt: 0xcfc6b0, trousers: 0x4b4a52, headwear: 'flatcap', headwearColor: 0x5a5147, toolBelt: false, tool: 'hammer', site: 'deco' },
  'occupied-europe': { worker: 'Interwar bricklayer: wool work shirt, trousers, flat cap', shirt: 0x9e9584, trousers: 0x494640, headwear: 'flatcap', headwearColor: 0x4a453c, toolBelt: false, tool: 'hammer', site: 'deco' },
  'early-israel-1933-1950': { worker: 'Mandate-era builder: khaki work shirt, tembel cap, trowel', shirt: 0xc8ba92, trousers: 0x6b644e, headwear: 'flatcap', headwearColor: 0xd8cdb0, toolBelt: false, tool: 'hammer', site: 'deco' },
  'ww2-times': { worker: 'Wartime repair crew: khaki overalls, flat cap', shirt: 0x8a7b55, trousers: 0x6f6447, headwear: 'flatcap', headwearColor: 0x5c5638, toolBelt: false, tool: 'hammer', site: 'wartime' },
  'cyberpunk-2099': { worker: 'Cyberpunk exo-suit worker: armoured suit, glowing visor', shirt: 0x1d2330, trousers: 0x151922, apron: 0x27e8ff, headwear: 'visor', headwearColor: 0x27e8ff, toolBelt: true, tool: 'hammer', site: 'cyber' },
  'abyssal-reef': { worker: 'Reef construction diver: dive suit, hood and visor', shirt: 0x1f4f66, trousers: 0x17394a, headwear: 'divehood', headwearColor: 0x12303d, toolBelt: true, tool: 'hammer', site: 'reef' },
};

const DEFAULT_SCAFFOLDING_BY_METHOD: Record<ScaffoldingMethod, Omit<ResolvedScaffoldingConfig, 'cultureId' | 'propModel' | 'propModelUrl' | 'propScale'>> = {
  'tubular-steel': {
    method: 'tubular-steel', hoist: 'tower-crane', perimeter: 'barriers', emissive: false,
    colors: { pole: 0x616b6b, deck: 0xb8b6ac, accent: 0xb0885f, perimeter: 0xd8792e, crane: 0xe4a824 },
  },
  'mudbrick-ramp': {
    method: 'mudbrick-ramp', hoist: 'sledge-ramp', perimeter: 'stone-blocks', emissive: false,
    colors: { pole: 0x9b764d, deck: 0xd4b686, accent: 0xc2a26b, perimeter: 0xc8b48c, crane: 0x7d5a36 },
  },
  'ashlar-putlog': {
    method: 'ashlar-putlog', hoist: 'treadwheel', perimeter: 'stone-blocks', emissive: false,
    colors: { pole: 0x8a6239, deck: 0xc09a6a, accent: 0xb59a62, perimeter: 0xd4cbb8, crane: 0x6a4828 },
  },
  'wattle-timber': {
    method: 'wattle-timber', hoist: 'treadwheel', perimeter: 'wattle', emissive: false,
    colors: { pole: 0x7e5834, deck: 0xb89364, accent: 0xa68954, perimeter: 0x8c7046, crane: 0x5c3e22 },
  },
  'log-cribbing': {
    method: 'log-cribbing', hoist: 'sheerlegs', perimeter: 'wattle', emissive: false,
    colors: { pole: 0x6b4b2e, deck: 0xa88255, accent: 0x998055, perimeter: 0x755739, crane: 0x523720 },
  },
  'edo-ashiba': {
    method: 'edo-ashiba', hoist: 'gin-pole', perimeter: 'cloth-drape', emissive: false,
    colors: { pole: 0x523722, deck: 0xbc9668, accent: 0x2c4268, perimeter: 0xd8cfb8, crane: 0x452d1a },
  },
  'bamboo-lattice': {
    method: 'bamboo-lattice', hoist: 'gin-pole', perimeter: 'cloth-drape', emissive: false,
    colors: { pole: 0xc8b46a, deck: 0xd2be82, accent: 0x9c8848, perimeter: 0xbba870, crane: 0x8f7b3e },
  },
  'arch-centering': {
    method: 'arch-centering', hoist: 'sheerlegs', perimeter: 'cloth-drape', emissive: false,
    colors: { pole: 0x8d633b, deck: 0xc9a574, accent: 0x3b7a8c, perimeter: 0xd4be92, crane: 0x6d4a28 },
  },
  'rammed-earth': {
    method: 'rammed-earth', hoist: 'gin-pole', perimeter: 'cloth-drape', emissive: false,
    colors: { pole: 0x7c5334, deck: 0xc5a882, accent: 0xa8362c, perimeter: 0xd8ccb4, crane: 0x623e24 },
  },
  'balloon-frame': {
    method: 'balloon-frame', hoist: 'gin-pole', perimeter: 'hoarding', emissive: false,
    colors: { pole: 0xa87a4a, deck: 0xc79e6b, accent: 0x785432, perimeter: 0x8a613a, crane: 0x6a492a },
  },
  'riveted-steel': {
    method: 'riveted-steel', hoist: 'stiffleg-derrick', perimeter: 'hoarding', emissive: false,
    colors: { pole: 0x3d444a, deck: 0xb58e5e, accent: 0x9e4b2e, perimeter: 0x5c5346, crane: 0x2c3338 },
  },
  'concrete-shuttering': {
    method: 'concrete-shuttering', hoist: 'stiffleg-derrick', perimeter: 'hoarding', emissive: false,
    colors: { pole: 0x7a6852, deck: 0xc2bcb0, accent: 0x9e835c, perimeter: 0x8a7558, crane: 0x5a5850 },
  },
  'holo-grid': {
    method: 'holo-grid', hoist: 'drone-gantry', perimeter: 'laser-fence', emissive: true,
    colors: { pole: 0x1d2330, deck: 0x113642, accent: 0x27e8ff, perimeter: 0xff2e97, crane: 0x27e8ff },
  },
  'reef-dome': {
    method: 'reef-dome', hoist: 'rov-arm', perimeter: 'buoy-ring', emissive: true,
    colors: { pole: 0x2d6f7a, deck: 0x3f8490, accent: 0x58e6d0, perimeter: 0xe6b835, crane: 0xe6b835 },
  },
};

const DEFAULT_METHOD_BY_CULTURE: Record<string, ScaffoldingMethod> = {
  modern: 'tubular-steel',
  'age-of-pyramids': 'mudbrick-ramp',
  'before-the-kings': 'ashlar-putlog',
  'kingdom-of-israel': 'ashlar-putlog',
  'second-temple-days': 'ashlar-putlog',
  'hasmonean-crossroads': 'ashlar-putlog',
  'ancient-greece': 'ashlar-putlog',
  'imperial-rome': 'ashlar-putlog',
  'islamic-golden-age': 'arch-centering',
  'medieval-europe': 'wattle-timber',
  'viking-norse': 'log-cribbing',
  'edo-japan': 'edo-ashiba',
  'tibetan-plateau': 'rammed-earth',
  'ming-china': 'bamboo-lattice',
  'ancient-india': 'bamboo-lattice',
  'maya-aztec-inca': 'mudbrick-ramp',
  'imperial-ethiopia': 'wattle-timber',
  'polynesian-island': 'bamboo-lattice',
  'wild-west': 'balloon-frame',
  'art-deco-1920s': 'riveted-steel',
  'occupied-europe': 'concrete-shuttering',
  'early-israel-1933-1950': 'concrete-shuttering',
  'ww2-times': 'concrete-shuttering',
  'cyberpunk-2099': 'holo-grid',
  'abyssal-reef': 'reef-dome',
};

function parseHexColor(value: CultureColorValue | undefined, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value & 0xffffff;
  if (typeof value === 'string') {
    const clean = value.trim().replace(/^#|^0x/i, '');
    if (/^[0-9a-f]{6}$/i.test(clean)) return parseInt(clean, 16);
    if (/^[0-9a-f]{3}$/i.test(clean)) {
      const expanded = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
      return parseInt(expanded, 16);
    }
  }
  return fallback;
}

/** The construction look for a town culture. Unknown eras fall back to a plain pre-industrial or modern look. */
export function eraConstructionLook(culture: EraCultureLike): EraConstructionLook {
  const id = culture ? normalizeCultureId(culture.id) : DEFAULT_CULTURE_ID;
  const preIndustrial = isPreIndustrialCulture(culture);
  const known = LOOKS[id];
  if (known) return { ...known, cultureId: id, preIndustrial };
  if (!culture || id === DEFAULT_CULTURE_ID) return { ...LOOKS.modern, cultureId: DEFAULT_CULTURE_ID, preIndustrial: false };
  if (preIndustrial) {
    return { cultureId: id, preIndustrial, worker: 'Era builder: plain tunic, hand tools', shirt: 0xb9a27a, trousers: 0x8a7550, headwear: 'none', headwearColor: 0xb9a27a, toolBelt: false, tool: 'hammer', site: 'timber' };
  }
  return { ...LOOKS.modern, cultureId: id, preIndustrial: false };
}

/** Resolves a culture's building scaffolding spec from its pack.json config, falling back to era defaults. */
export function resolveCultureScaffolding(culture: ScaffoldingCultureLike): ResolvedScaffoldingConfig {
  const id = culture ? normalizeCultureId(culture.id) : DEFAULT_CULTURE_ID;
  const preIndustrial = isPreIndustrialCulture(culture);
  const raw = culture?.scaffolding;
  const defaultMethod: ScaffoldingMethod = raw?.method
    ?? DEFAULT_METHOD_BY_CULTURE[id]
    ?? (preIndustrial ? 'wattle-timber' : 'tubular-steel');
  const base = DEFAULT_SCAFFOLDING_BY_METHOD[defaultMethod];
  return {
    cultureId: id,
    method: defaultMethod,
    hoist: raw?.hoist ?? base.hoist,
    perimeter: raw?.perimeter ?? base.perimeter,
    emissive: raw?.emissive ?? base.emissive,
    colors: {
      pole: parseHexColor(raw?.colors?.pole, base.colors.pole),
      deck: parseHexColor(raw?.colors?.deck, base.colors.deck),
      accent: parseHexColor(raw?.colors?.accent, base.colors.accent),
      perimeter: parseHexColor(raw?.colors?.perimeter, base.colors.perimeter),
      crane: parseHexColor(raw?.colors?.crane, base.colors.crane),
    },
    ...(raw?.propModel ? { propModel: raw.propModel } : {}),
    ...(culture?.scaffoldingPropModelUrl ? { propModelUrl: culture.scaffoldingPropModelUrl } : {}),
    propScale: typeof raw?.propScale === 'number' && Number.isFinite(raw.propScale) && raw.propScale > 0 ? raw.propScale : 0.45,
  };
}

export const ERA_CONSTRUCTION_LOOK_IDS: readonly string[] = Object.keys(LOOKS);
