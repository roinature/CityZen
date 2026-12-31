import type { DlcCatalogEntry } from './dlcCatalogData.js';

const EMBLEM_SVG: Record<DlcCatalogEntry['emblem'], string> = {
  abyssal: `<svg viewBox="0 0 160 88" aria-hidden="true" class="dlc-emblem-svg">
    <defs>
      <linearGradient id="abyssal-sea" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#0e5273"/>
        <stop offset="100%" stop-color="#051c2c"/>
      </linearGradient>
    </defs>
    <rect width="160" height="88" fill="url(#abyssal-sea)"/>
    <path d="M52 0 L72 88 L98 88 L108 0 Z" fill="rgba(50,232,255,0.12)"/>
    <!-- Central biodome -->
    <path d="M44 74 A36 32 0 0 1 116 74 Z" fill="rgba(50,232,255,0.22)" stroke="#32e8ff" stroke-width="1.6"/>
    <path d="M62 74 A18 28 0 0 1 98 74" fill="none" stroke="#32e8ff" stroke-width="1" opacity="0.6"/>
    <rect x="0" y="74" width="160" height="14" fill="#072233"/>
    <!-- Spire & beacon -->
    <line x1="80" y1="22" x2="80" y2="42" stroke="#f5b841" stroke-width="1.8"/>
    <circle cx="80" cy="20" r="3" fill="#32e8ff"/>
    <!-- Warm habitat windows -->
    <rect x="64" y="64" width="8" height="5" rx="1" fill="#f5b841" opacity="0.85"/>
    <rect x="76" y="62" width="8" height="7" rx="1" fill="#f5b841" opacity="0.9"/>
    <rect x="88" y="64" width="8" height="5" rx="1" fill="#f5b841" opacity="0.85"/>
  </svg>`,
  ww2: `<svg viewBox="0 0 160 88" aria-hidden="true" class="dlc-emblem-svg">
    <defs>
      <linearGradient id="ww2-sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#3c4734" stop-opacity="0.9"/>
        <stop offset="100%" stop-color="#1e241d" stop-opacity="0.95"/>
      </linearGradient>
    </defs>
    <rect width="160" height="88" fill="url(#ww2-sky)"/>
    <path d="M18 88 L46 20 L62 88 Z" fill="rgba(201,160,66,0.12)"/>
    <path d="M118 88 L98 14 L142 88 Z" fill="rgba(201,160,66,0.10)"/>
    <!-- Barrage balloon -->
    <ellipse cx="44" cy="24" rx="16" ry="8" fill="#a8afb5" opacity="0.88"/>
    <path d="M28 24 L20 18 L24 24 L20 30 Z" fill="#8b949b"/>
    <line x1="44" y1="32" x2="44" y2="74" stroke="#8b949b" stroke-width="0.9" stroke-dasharray="2 2"/>
    <!-- Chain Home Radar Mast -->
    <path d="M118 74 L124 20 L130 74 M114 26 L134 26 M117 42 L131 42 M116 58 L132 58" stroke="#c9a042" stroke-width="1.6" fill="none"/>
    <!-- Tank & bunker horizon silhouette -->
    <rect x="0" y="72" width="160" height="16" fill="#171b16"/>
    <rect x="64" y="62" width="28" height="10" rx="3" fill="#4f5a3c"/>
    <rect x="72" y="55" width="14" height="7" rx="2" fill="#3b442d"/>
    <line x1="86" y1="58" x2="102" y2="57" stroke="#c9a042" stroke-width="2.2"/>
    <!-- Allied star -->
    <polygon points="80,14 82,20 88,20 83,24 85,30 80,26 75,30 77,24 72,20 78,20" fill="#ecebe4" opacity="0.9"/>
  </svg>`,
  egypt: `<svg viewBox="0 0 160 88" aria-hidden="true" class="dlc-emblem-svg">
    <defs>
      <linearGradient id="egypt-sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#1e4e79"/>
        <stop offset="65%" stop-color="#c99b3b"/>
        <stop offset="100%" stop-color="#e3d1a7"/>
      </linearGradient>
    </defs>
    <rect width="160" height="88" fill="url(#egypt-sky)"/>
    <circle cx="122" cy="24" r="11" fill="#f7dd8c" opacity="0.92"/>
    <!-- Pyramids -->
    <polygon points="20,74 62,24 104,74" fill="#d9b048"/>
    <polygon points="62,24 104,74 74,74" fill="#b88d32"/>
    <polygon points="82,74 112,38 142,74" fill="#e3d1a7"/>
    <polygon points="112,38 142,74 122,74" fill="#c5ab76"/>
    <!-- Nile band -->
    <rect x="0" y="74" width="160" height="14" fill="#2d9ca8"/>
    <line x1="14" y1="80" x2="54" y2="80" stroke="#9be3ea" stroke-width="1.4" opacity="0.7"/>
    <line x1="94" y1="83" x2="144" y2="83" stroke="#9be3ea" stroke-width="1.4" opacity="0.7"/>
  </svg>`,
  rome: `<svg viewBox="0 0 160 88" aria-hidden="true" class="dlc-emblem-svg">
    <defs>
      <linearGradient id="rome-sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#6e1e21"/>
        <stop offset="100%" stop-color="#2b1214"/>
      </linearGradient>
    </defs>
    <rect width="160" height="88" fill="url(#rome-sky)"/>
    <!-- Aqueduct top water & arches -->
    <rect x="8" y="34" width="144" height="5" fill="#29a8df"/>
    <rect x="8" y="39" width="144" height="8" fill="#d8cdb8"/>
    <path d="M12 76 V47 H148 V76 H134 V60 A8 8 0 0 0 118 60 V76 H102 V60 A8 8 0 0 0 86 60 V76 H70 V60 A8 8 0 0 0 54 60 V76 H38 V60 A8 8 0 0 0 22 60 V76 Z" fill="#d8cdb8"/>
    <rect x="0" y="74" width="160" height="14" fill="#42181a"/>
    <!-- Imperial gold laurel bar -->
    <rect x="44" y="16" width="72" height="3" rx="1.5" fill="#c9a666"/>
  </svg>`,
  custom: `<svg viewBox="0 0 160 88" aria-hidden="true" class="dlc-emblem-svg">
    <rect width="160" height="88" fill="#1e3142"/>
    <circle cx="80" cy="44" r="24" fill="none" stroke="#6cb899" stroke-width="2" opacity="0.8"/>
    <polygon points="80,22 86,44 80,66 74,44" fill="#6cb899" opacity="0.85"/>
    <polygon points="58,44 80,38 102,44 80,50" fill="#d8cdb8" opacity="0.7"/>
  </svg>`,
};

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** The parts of a catalog entry its picture needs. */
export type PreviewArt = Pick<DlcCatalogEntry, 'name' | 'accent' | 'previewImage' | 'emblem'>;

export function previewArtHtml(entry: PreviewArt, lazy = false): string {
  if (entry.previewImage) {
    const base = import.meta.env?.BASE_URL ?? '/';
    const src = `${base.endsWith('/') ? base : `${base}/`}${entry.previewImage}`;
    return `<img class="dlc-preview-img" src="${escapeHtml(src)}" alt="${escapeHtml(entry.name)} preview" decoding="async"${lazy ? ' loading="lazy"' : ''} />`;
  }
  return EMBLEM_SVG[entry.emblem];
}
