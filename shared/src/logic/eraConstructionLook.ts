import { DEFAULT_CULTURE_ID, normalizeCultureId } from '../types/culture.js';
import { isPreIndustrialCulture, type EraCultureLike } from './eraServiceVehicles.js';

/**
 * How a town's construction crews and building sites look in its era.
 *
 * Construction crews used one modern figure everywhere (plaid shirt, jeans, white hard hat,
 * tool belt) and sites used steel scaffolding, orange barriers, a yellow road roller and a
 * yellow rail work car. Each era now gets its own clothing, headwear, hand tool and site style.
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

const LOOKS: Record<string, Omit<EraConstructionLook, 'cultureId' | 'preIndustrial'>> = {
  modern: { worker: 'Modern crew: hard hat, plaid shirt, jeans, tool belt', shirt: 0x8fa3b5, trousers: 0x4d6478, headwear: 'hardhat', headwearColor: 0xf2f2f2, toolBelt: true, tool: 'hammer', site: 'modern' },
  'age-of-pyramids': { worker: 'Egyptian labourer: linen tunic and kilt, hauling rope', shirt: 0xefe6cf, trousers: 0xc9a27a, headwear: 'none', headwearColor: 0xefe6cf, toolBelt: false, tool: 'rope', site: 'timber' },
  'ancient-greece': { worker: 'Greek mason: wool exomis tunic, leather apron, mallet', shirt: 0xd8c7a1, trousers: 0xc9b58c, apron: 0x7a5230, headwear: 'none', headwearColor: 0xd8c7a1, toolBelt: false, tool: 'mallet', site: 'timber' },
  'imperial-rome': { worker: 'Roman faber: undyed tunic, leather apron, mallet', shirt: 0xcbbd9a, trousers: 0xb9a984, apron: 0x6b4426, headwear: 'none', headwearColor: 0xcbbd9a, toolBelt: false, tool: 'mallet', site: 'timber' },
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
  'ww2-times': { worker: 'Wartime repair crew: khaki overalls, flat cap', shirt: 0x8a7b55, trousers: 0x6f6447, headwear: 'flatcap', headwearColor: 0x5c5638, toolBelt: false, tool: 'hammer', site: 'wartime' },
  'cyberpunk-2099': { worker: 'Cyberpunk exo-suit worker: armoured suit, glowing visor', shirt: 0x1d2330, trousers: 0x151922, apron: 0x27e8ff, headwear: 'visor', headwearColor: 0x27e8ff, toolBelt: true, tool: 'hammer', site: 'cyber' },
  'abyssal-reef': { worker: 'Reef construction diver: dive suit, hood and visor', shirt: 0x1f4f66, trousers: 0x17394a, headwear: 'divehood', headwearColor: 0x12303d, toolBelt: true, tool: 'hammer', site: 'reef' },
};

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

export const ERA_CONSTRUCTION_LOOK_IDS: readonly string[] = Object.keys(LOOKS);
