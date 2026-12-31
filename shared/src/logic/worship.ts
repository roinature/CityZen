import { BuildingType } from '../types/building.js';
import {
  normalizeCultureId,
  type CultureConfig,
  type CultureWorshipConfig,
  type WorshipStyle,
} from '../types/culture.js';

/** Resolved worship behavior for a specific building type in a culture. */
export interface ResolvedWorshipSite {
  buildingType: BuildingType;
  style: WorshipStyle;
  gatheringLabel: string;
  draw: number;
}

const STYLE_DEFAULT_LABELS: Record<WorshipStyle, string> = {
  shuckling: 'Temple Prayer',
  bowing: 'Shrine Prayer',
  prostration: 'Pilgrim Devotion',
  'prayer-wheel': 'Prayer Wheel Kora',
  kneeling: 'Church Service',
  orans: 'Temple Offering',
  chanting: 'Sacred Chant',
  contemplation: 'Quiet Vigil',
};

/**
 * Built-in worship mappings for CityZen's cultures, matching each era's temples,
 * shrines, churches, synagogues, stupas, and sacred monuments.
 * Packs can override or extend this via `CultureConfig.worship`.
 */
export const CULTURE_WORSHIP_DEFAULTS: Readonly<Record<string, CultureWorshipConfig>> = {
  'age-of-pyramids': {
    defaultStyle: 'orans',
    gatheringLabel: 'Solar Offering',
    sites: [
      { buildingType: BuildingType.ART_THEATER, style: 'orans', gatheringLabel: 'Hymn to Ra', draw: 1.5 },
      { buildingType: BuildingType.TOUR_LANDMARK, style: 'orans', gatheringLabel: 'Pyramid Vigil', draw: 1.4 },
      { buildingType: BuildingType.GOV_MONUMENT, style: 'orans', gatheringLabel: 'Sphinx Invocation', draw: 1.1 },
      { buildingType: BuildingType.HEALTH_HOSPITAL, style: 'orans', gatheringLabel: 'Imhotep Healing Rite', draw: 0.9 },
      { buildingType: BuildingType.HEALTH_CEMETERY, style: 'contemplation', gatheringLabel: 'Ancestral Offering', draw: 0.7 },
    ],
  },
  'ancient-greece': {
    defaultStyle: 'orans',
    gatheringLabel: 'Temple Libation',
    sites: [
      { buildingType: BuildingType.TOUR_LANDMARK, style: 'orans', gatheringLabel: 'Athena Invocation', draw: 1.6 },
      { buildingType: BuildingType.HEALTH_HOSPITAL, style: 'orans', gatheringLabel: 'Asclepius Rite', draw: 1.0 },
      { buildingType: BuildingType.HEALTH_CLINIC, style: 'orans', gatheringLabel: 'Shrine Offering', draw: 0.8 },
    ],
  },
  'imperial-rome': {
    defaultStyle: 'orans',
    gatheringLabel: 'Temple Libation',
    sites: [
      { buildingType: BuildingType.TOUR_LANDMARK, style: 'orans', gatheringLabel: 'Rite of Jupiter', draw: 1.6 },
    ],
  },
  'edo-japan': {
    defaultStyle: 'bowing',
    gatheringLabel: 'Shrine Visit',
    sites: [
      { buildingType: BuildingType.TOUR_MUSEUM, style: 'bowing', gatheringLabel: 'Shinto Prayer', draw: 1.5 },
      { buildingType: BuildingType.TOUR_LANDMARK, style: 'bowing', gatheringLabel: 'Pagoda Devotion', draw: 1.4 },
      { buildingType: BuildingType.GOV_MONUMENT, style: 'bowing', gatheringLabel: 'Torii Bow', draw: 1.0 },
      { buildingType: BuildingType.HEALTH_CEMETERY, style: 'bowing', gatheringLabel: 'Temple Remembrance', draw: 0.8 },
    ],
  },
  'medieval-europe': {
    defaultStyle: 'kneeling',
    gatheringLabel: 'High Mass',
    sites: [
      { buildingType: BuildingType.TOUR_LANDMARK, style: 'kneeling', gatheringLabel: 'Cathedral Mass', draw: 1.6 },
      { buildingType: BuildingType.TOUR_MUSEUM, style: 'kneeling', gatheringLabel: 'Abbey Vespers', draw: 1.3 },
      { buildingType: BuildingType.HEALTH_CEMETERY, style: 'kneeling', gatheringLabel: 'Churchyard Vigil', draw: 0.7 },
    ],
  },
  'viking-norse': {
    defaultStyle: 'kneeling',
    gatheringLabel: 'Sacred Gathering',
    sites: [
      { buildingType: BuildingType.TOUR_LANDMARK, style: 'kneeling', gatheringLabel: 'Stave Church Service', draw: 1.5 },
      { buildingType: BuildingType.GOV_MONUMENT, style: 'chanting', gatheringLabel: 'Runestone Blót', draw: 1.2 },
      { buildingType: BuildingType.PARK, style: 'chanting', gatheringLabel: 'Grove Chant', draw: 0.9 },
      { buildingType: BuildingType.HEALTH_CEMETERY, style: 'contemplation', gatheringLabel: 'Mound Vigil', draw: 0.7 },
    ],
  },
  'wild-west': {
    defaultStyle: 'kneeling',
    gatheringLabel: 'Sunday Service',
    sites: [
      { buildingType: BuildingType.TOUR_MUSEUM, style: 'kneeling', gatheringLabel: 'Chapel Service', draw: 1.4 },
    ],
  },
  'tibetan-plateau': {
    defaultStyle: 'prostration',
    gatheringLabel: 'Pilgrim Kora',
    sites: [
      { buildingType: BuildingType.TOUR_MUSEUM, style: 'prostration', gatheringLabel: 'Temple Prostrations', draw: 1.6 },
      { buildingType: BuildingType.TOUR_LANDMARK, style: 'prostration', gatheringLabel: 'Chorten Kora', draw: 1.5 },
      { buildingType: BuildingType.ART_SCULPTURE_PARK, style: 'prayer-wheel', gatheringLabel: 'Prayer Wheel Spin', draw: 1.3 },
      { buildingType: BuildingType.HEALTH_CEMETERY, style: 'prayer-wheel', gatheringLabel: 'Chorten Vigil', draw: 0.8 },
    ],
  },
  'polynesian-island': {
    defaultStyle: 'chanting',
    gatheringLabel: 'Sacred Chant',
    sites: [
      { buildingType: BuildingType.TOUR_LANDMARK, style: 'chanting', gatheringLabel: 'Moai Ceremony', draw: 1.5 },
      { buildingType: BuildingType.GOV_MONUMENT, style: 'chanting', gatheringLabel: 'Ahu Chant', draw: 1.2 },
      { buildingType: BuildingType.HEALTH_CEMETERY, style: 'chanting', gatheringLabel: 'Ancestral Marae Rite', draw: 1.0 },
    ],
  },
  'second-temple-days': {
    defaultStyle: 'shuckling',
    gatheringLabel: 'Temple Pilgrimage',
    sites: [
      { buildingType: BuildingType.TOUR_LANDMARK, style: 'shuckling', gatheringLabel: 'Temple Prayer', draw: 1.8 },
    ],
  },
  'hasmonean-crossroads': {
    defaultStyle: 'shuckling',
    gatheringLabel: 'Temple Pilgrimage',
    sites: [
      { buildingType: BuildingType.TOUR_LANDMARK, style: 'shuckling', gatheringLabel: 'Temple Prayer', draw: 1.8 },
    ],
  },
  'occupied-europe': {
    defaultStyle: 'kneeling',
    gatheringLabel: 'Congregation',
    sites: [
      { buildingType: BuildingType.TOUR_LANDMARK, style: 'kneeling', gatheringLabel: 'Parish Mass', draw: 1.5 },
      { buildingType: BuildingType.TOUR_MUSEUM, style: 'shuckling', gatheringLabel: 'Synagogue Minyan', draw: 1.5 },
    ],
  },
  'islamic-golden-age': {
    defaultStyle: 'prostration',
    gatheringLabel: 'Congregational Prayer',
    sites: [
      { buildingType: BuildingType.TOUR_LANDMARK, style: 'prostration', gatheringLabel: 'Mosque Prayer', draw: 1.6 },
    ],
  },
  'kingdom-of-israel': {
    defaultStyle: 'shuckling',
    gatheringLabel: 'Sanctuary Prayer',
    sites: [
      { buildingType: BuildingType.TOUR_LANDMARK, style: 'shuckling', gatheringLabel: 'Temple Prayer', draw: 1.6 },
    ],
  },
  'before-the-kings': {
    defaultStyle: 'orans',
    gatheringLabel: 'Shrine Offering',
    sites: [
      { buildingType: BuildingType.TOUR_LANDMARK, style: 'orans', gatheringLabel: 'High Place Offering', draw: 1.4 },
    ],
  },
};

const SACRED_KEYWORD_RE = /\b(temple|shrine|church|cathedral|mosque|synagogue|monastery|abbey|chapel|stupa|chorten|pagoda|marae|moai|sanctuary|torii|mani wall|prayer wheel|runestone|altar|tabernacle)\b/i;

function inferStyleFromText(text: string, fallback: WorshipStyle): WorshipStyle {
  if (/\b(synagogue|second temple|temple precinct|minyan|shul)\b/i.test(text)) return 'shuckling';
  if (/\b(mosque|masjid|stupa|chorten|jokhang|gompa)\b/i.test(text)) return 'prostration';
  if (/\b(prayer wheel|mani wall)\b/i.test(text)) return 'prayer-wheel';
  if (/\b(shinto|torii|pagoda|shrine)\b/i.test(text)) return 'bowing';
  if (/\b(church|cathedral|chapel|abbey|monastery|churchyard)\b/i.test(text)) return 'kneeling';
  if (/\b(marae|moai|runestone)\b/i.test(text)) return 'chanting';
  if (/\b(parthenon|jupiter|asclep|sun temple|pyramid|sphinx|altar|sanctuary|temple)\b/i.test(text)) return 'orans';
  return fallback;
}

/**
 * Resolves whether a building type acts as a temple/sacred worship site in the given culture,
 * and returns its worship animation style, gathering label, and draw weight.
 */
export function resolveWorshipSite(
  buildingType: BuildingType,
  culture?: Pick<CultureConfig, 'id' | 'worship' | 'buildingOverrides'> | null,
): ResolvedWorshipSite | null {
  const id = normalizeCultureId(culture?.id);
  const explicit = culture?.worship;
  const builtin = CULTURE_WORSHIP_DEFAULTS[id];
  const defaultStyle: WorshipStyle = explicit?.defaultStyle ?? builtin?.defaultStyle ?? 'contemplation';
  const defaultLabel = explicit?.gatheringLabel ?? builtin?.gatheringLabel;

  // 1. Explicit site declared in CultureConfig.worship.sites
  const explicitSite = explicit?.sites?.find(s => s.buildingType === buildingType);
  if (explicitSite) {
    const style = explicitSite.style ?? defaultStyle;
    return {
      buildingType,
      style,
      gatheringLabel: explicitSite.gatheringLabel ?? defaultLabel ?? STYLE_DEFAULT_LABELS[style],
      draw: explicitSite.draw ?? 1,
    };
  }

  // 2. Built-in culture worship table
  const builtinSite = builtin?.sites?.find(s => s.buildingType === buildingType);
  if (builtinSite) {
    const style = builtinSite.style ?? defaultStyle;
    return {
      buildingType,
      style,
      gatheringLabel: builtinSite.gatheringLabel ?? defaultLabel ?? STYLE_DEFAULT_LABELS[style],
      draw: builtinSite.draw ?? 1,
    };
  }

  // 3. Automatic detection from custom DLC buildingOverrides labels/descriptions
  const override = culture?.buildingOverrides?.[buildingType];
  if (override && !override.disabled) {
    const text = `${override.label ?? ''} ${override.description ?? ''}`.trim();
    if (text && SACRED_KEYWORD_RE.test(text)) {
      const style = inferStyleFromText(text, defaultStyle);
      return {
        buildingType,
        style,
        gatheringLabel: defaultLabel ?? STYLE_DEFAULT_LABELS[style],
        draw: 1.2,
      };
    }
  }

  return null;
}

/** Whether a building draws believers for cultural worship in the given culture. */
export function drawsWorshippers(
  buildingType: BuildingType,
  culture?: Pick<CultureConfig, 'id' | 'worship' | 'buildingOverrides'> | null,
): boolean {
  return resolveWorshipSite(buildingType, culture) !== null;
}

/** Lists all worship sites configured or inferred for a culture. */
export function getCultureWorshipSites(
  culture?: Pick<CultureConfig, 'id' | 'worship' | 'buildingOverrides'> | null,
): ResolvedWorshipSite[] {
  const seen = new Set<BuildingType>();
  const out: ResolvedWorshipSite[] = [];
  const id = normalizeCultureId(culture?.id);
  const candidates: BuildingType[] = [
    ...(culture?.worship?.sites?.map(s => s.buildingType) ?? []),
    ...(CULTURE_WORSHIP_DEFAULTS[id]?.sites?.map(s => s.buildingType) ?? []),
    ...(Object.keys(culture?.buildingOverrides ?? {}) as BuildingType[]),
  ];
  for (const bt of candidates) {
    if (seen.has(bt)) continue;
    const resolved = resolveWorshipSite(bt, culture);
    if (resolved) {
      seen.add(bt);
      out.push(resolved);
    }
  }
  return out;
}
