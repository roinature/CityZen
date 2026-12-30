import { BuildingType, ZoneDensity } from '@cityzen/shared';

export function svg(body: string, viewBox = '0 0 24 24'): string {
  return `<svg class="toolbar-svg" viewBox="${viewBox}" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

/** Tool icons (Pointer, Bulldoze) */
export const TOOL_ICONS = {
  pointer: svg('<path d="M5 3.5L18.5 11.5L12.2 13.1L9.4 19.5L5 3.5Z" fill="currentColor" fill-opacity="0.18"/>'),
  bulldoze: svg(
    '<path d="M3 16h11v-4.5L11.5 8H6v3.5H3V16Z"/>' +
    '<path d="M14 14h3.5l2.5-4.5v6.5h-2.5"/>' +
    '<rect x="3" y="16" width="11" height="3" rx="1.5"/>' +
    '<path d="M8 8V6"/>',
  ),
  terrain: svg(
    '<path d="M2.5 18.5 8.5 9.5l4.2 5.2 2.8-3.4 6 7.2H2.5Z" fill="currentColor" fill-opacity="0.18"/>' +
    '<path d="M17.5 4.5 15 8.5h5l-2.5-4Z" fill="currentColor" fill-opacity="0.28"/>' +
    '<path d="M17.5 8.5v2.2"/>',
  ),
} as const;

/** Rolls another random town name */
export const DICE_ICON = svg(
  '<rect x="4" y="4" width="16" height="16" rx="3.5" fill="currentColor" fill-opacity="0.14"/>' +
  '<path d="M8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01" stroke-width="2.6"/>',
);

/** Marks a name that can be changed */
export const PENCIL_ICON = svg('<path d="M4 20l1-4.5L16.5 4 20 7.5 8.5 19 4 20Z"/>');

/** AI-designed Auto Stunt course button at the top of the Stunts toolbar */
export const AUTO_STUNT_ICON = svg(
  '<path d="M3 19c4.5 0 6-7 11-7h4" stroke-width="2"/>' +
  '<path d="M15.5 9.5 18 12l-2.5 2.5"/>' +
  '<path d="M8 4l1.1 2.7L12 7.8l-2.9 1.1L8 11.6 6.9 8.9 4 7.8l2.9-1.1L8 4Z" fill="currentColor" fill-opacity="0.28"/>' +
  '<path d="M18.5 3.5l.6 1.5 1.5.6-1.5.6-.6 1.5-.6-1.5-1.5-.6 1.5-.6.6-1.5Z" fill="currentColor"/>',
);

/** Secondary right-side toolbar icons */
export const SECONDARY_ICONS = {
  planTown: svg('<path d="M4 4h6v6H4zM4 14h6v6H4zM14 14h6v6h-6zM17 3v8M13 7h8"/>'),
  autoMaintain: svg(
    '<path d="M14.6 6.2a4.2 4.2 0 0 1 5.2-1.6l-2.7 2.7.4 2.2 2.2.4 2.7-2.7" transform="translate(-1.6 0)" fill="currentColor" fill-opacity="0.14"/>' +
    '<path d="M20.8 7.2a4.2 4.2 0 0 1-5.6 4.8l-7.4 7.4a2 2 0 0 1-2.9-2.9l7.4-7.4"/>',
  ),
  townChat: svg(
    '<path d="M5 6h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-6l-4 3v-3H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z" fill="currentColor" fill-opacity="0.14"/>' +
    '<path d="M5 6h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-6l-4 3v-3H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM8 10.5h8M8 13.5h5"/>',
  ),
  aiMayor: svg(
    '<rect x="5" y="7" width="14" height="11" rx="3" fill="currentColor" fill-opacity="0.14"/>' +
    '<path d="M12 7V4M9.5 4h5M9.5 12h.01M14.5 12h.01M9.5 15h5M3 11v3M21 11v3"/>',
  ),
  finance: svg(
    '<circle cx="12" cy="12" r="8.5" fill="currentColor" fill-opacity="0.14"/>' +
    '<path d="M12 7v10M14.8 9.5c0-1.1-1.2-1.8-2.8-1.8s-2.6.7-2.6 1.8c0 1.2 1.2 1.6 2.6 2 1.5.4 2.8.8 2.8 2.1 0 1.2-1.2 2-2.8 2s-2.8-.7-2.8-1.9"/>',
  ),
  history: svg(
    '<path d="M6 4.5h11a2 2 0 0 1 2 2V18a1.5 1.5 0 0 1-1.5 1.5H7.5A2.5 2.5 0 0 1 5 17V6a1.5 1.5 0 0 1 1-1.5Z" fill="currentColor" fill-opacity="0.14"/>' +
    '<path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4.5"/>',
  ),
  explore: svg(
    '<circle cx="12" cy="12" r="8.5" fill="currentColor" fill-opacity="0.12"/>' +
    '<polygon points="15.8,8.2 13.4,13.4 8.2,15.8 10.6,10.6" fill="currentColor" fill-opacity="0.3"/>',
  ),
  perspective: svg(
    '<path d="M12 3.5 19.5 7.7v8.6L12 20.5 4.5 16.3V7.7L12 3.5Z" fill="currentColor" fill-opacity="0.12"/>' +
    '<path d="M4.5 7.7 12 12l7.5-4.3M12 12v8.5"/>',
  ),
  night: svg('<path d="M19.2 14.4A7.6 7.6 0 0 1 9.6 4.8a7.6 7.6 0 1 0 9.6 9.6Z" fill="currentColor" fill-opacity="0.22"/>'),
  day: svg(
    '<circle cx="12" cy="12" r="4" fill="currentColor" fill-opacity="0.24"/>' +
    '<path d="M12 3v2M12 19v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M3 12h2M19 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  ),
  menu: svg('<path d="M4.5 7h15M4.5 12h15M4.5 17h15"/>'),
} as const;

/** Explore mode sub-option icons */
export const EXPLORE_ICONS: Record<string, string> = {
  horse: svg(
    '<path d="M8 20c0-4 .8-5.8 2.6-7.6L7.4 14.2 5 12.4 9 6.6 12 5.4V3l2.4 2.2C18 6.4 19.5 10 19.5 14v6Z" fill="currentColor" fill-opacity="0.18"/>' +
    '<circle cx="11.2" cy="8.8" r="0.9" fill="currentColor"/>',
  ),
  drive: svg(
    '<path d="M5 14l1.5-4.5A2 2 0 0 1 8.4 8h7.2a2 2 0 0 1 1.9 1.5L19 14" fill="currentColor" fill-opacity="0.18"/>' +
    '<rect x="3.5" y="13.5" width="17" height="4.5" rx="1.5" fill="currentColor" fill-opacity="0.14"/>' +
    '<circle cx="7.5" cy="18" r="1.4" fill="currentColor"/><circle cx="16.5" cy="18" r="1.4" fill="currentColor"/>',
  ),
  walk: svg(
    '<circle cx="13" cy="5" r="1.8" fill="currentColor" fill-opacity="0.25"/>' +
    '<path d="M10.5 20l2-5.5 2.5 2v3.5M12.5 14.5l-.8-4.5-2.7 1.5M11.7 10l3.3 1.5 2-1.5"/>',
  ),
  fly: svg(
    '<path d="M12 3l2.2 6.5L21 12l-6.8 1.5L13 18l2 2v1l-3-1-3 1v-1l2-2-1.2-4.5L3 12l6.8-2.5L12 3Z" fill="currentColor" fill-opacity="0.2"/>',
  ),
  boat: svg(
    '<path d="M12 4v10M12 4l6 8h-6" fill="currentColor" fill-opacity="0.2"/>' +
    '<path d="M4 15h16l-2 4H6l-2-4Z" fill="currentColor" fill-opacity="0.18"/>',
  ),
  ride: svg(
    '<rect x="4" y="6" width="16" height="11" rx="2.5" fill="currentColor" fill-opacity="0.16"/>' +
    '<path d="M4 11.5h16M8 17v2M16 17v2"/>' +
    '<circle cx="8" cy="14.2" r="1" fill="currentColor"/><circle cx="16" cy="14.2" r="1" fill="currentColor"/>',
  ),
  train: svg(
    '<rect x="6" y="3.5" width="12" height="13" rx="3" fill="currentColor" fill-opacity="0.16"/>' +
    '<path d="M6 10h12M9.5 6.5h5"/>' +
    '<circle cx="9" cy="13.3" r="1" fill="currentColor"/><circle cx="15" cy="13.3" r="1" fill="currentColor"/>' +
    '<path d="M8.5 16.5 6.5 20.5M15.5 16.5l2 4M7.6 18.6h8.8"/>',
  ),
};

/** Level-1 build category icons */
export const CATEGORY_ICONS: Record<string, string> = {
  Roads: svg(
    '<path d="M8 3L5 21M16 3l3 18"/>' +
    '<path d="M12 5v2.5M12 10.5v3M12 16.5V19"/>',
  ),
  Rail: svg(
    '<path d="M8.5 3 6 21M15.5 3 18 21"/>' +
    '<path d="M7.5 6.5h9M7 10.5h10M6.5 14.5h11M6 18.5h12"/>',
  ),
  Zones: svg(
    '<rect x="3" y="3" width="8" height="8" rx="1.5" fill="#66BB6A" fill-opacity="0.35" stroke="#66BB6A"/>' +
    '<rect x="13" y="3" width="8" height="8" rx="1.5" fill="#42A5F5" fill-opacity="0.35" stroke="#42A5F5"/>' +
    '<rect x="3" y="13" width="18" height="8" rx="1.5" fill="#FFA726" fill-opacity="0.35" stroke="#FFA726"/>',
  ),
  Parks: svg(
    '<path d="M12 3L6.5 11h3.2L5.5 17h13l-4.2-6h3.2L12 3Z" fill="currentColor" fill-opacity="0.16"/>' +
    '<path d="M12 17v4"/>',
  ),
  Stunts: svg(
    '<circle cx="12" cy="10" r="5.5" fill="currentColor" fill-opacity="0.16"/>' +
    '<path d="M2 20h7.5a5.5 5.5 0 1 1 5 0H22"/>' +
    '<path d="M17.5 3.5l2-1.5M19.5 6.5l2.2-.6"/>',
  ),
  Walls: svg(
    '<path d="M2 20V9h3v2h3V9h3v2h2V9h3v2h3V9h3v11H2Z" fill="currentColor" fill-opacity="0.18"/>' +
    '<path d="M9.5 20v-3a2.5 2.5 0 0 1 5 0v3M2 14.5h6M16 14.5h6"/>',
  ),
  Waterfront: svg(
    '<circle cx="12" cy="5.5" r="2"/>' +
    '<path d="M12 7.5V19M8.5 10.5h7"/>' +
    '<path d="M5.5 15c0 3 2.9 5 6.5 5s6.5-2 6.5-5"/>',
  ),
  Services: svg(
    '<path d="M3 20h18M5 20V10h14v10"/>' +
    '<path d="M3.5 10L12 4l8.5 6"/>' +
    '<path d="M9 20v-6h6v6M12 10v10"/>',
  ),
};

/** Level-2 service subcategory icons (by InfraCategory.id) */
export const SERVICE_CATEGORY_ICONS: Record<string, string> = {
  energy: svg('<path d="M13 2L5 13h6l-1 9 9-12h-6l0-8Z" fill="currentColor" fill-opacity="0.2"/>'),
  water: svg('<path d="M12 3C12 3 6 10.2 6 14.5a6 6 0 0 0 12 0C18 10.2 12 3 12 3Z" fill="currentColor" fill-opacity="0.2"/>'),
  sewage: svg(
    '<path d="M4 9h10a4 4 0 0 1 4 4v5"/>' +
    '<path d="M4 13h8a2 2 0 0 1 2 2v3"/>' +
    '<path d="M4 7v8M12 18h8"/>',
  ),
  police: svg('<path d="M12 3l7 3v5.5c0 4.5-3 7.8-7 9.5-4-1.7-7-5-7-9.5V6l7-3Z" fill="currentColor" fill-opacity="0.18"/><path d="M12 8.5l1 2.2 2.4.2-1.8 1.6.5 2.3-2.1-1.2-2.1 1.2.5-2.3-1.8-1.6 2.4-.2 1-2.2Z"/>'),
  fire: svg('<path d="M12 3c2 3.5 5 5.6 5 10a5 5 0 0 1-10 0c0-2 .9-4 2.2-5.5 0 1.8.8 2.8 1.8 3.2-.4-2.8 0-5.2 1-7.7Z" fill="currentColor" fill-opacity="0.2"/>'),
  health: svg('<rect x="4" y="4" width="16" height="16" rx="3" fill="currentColor" fill-opacity="0.14"/><path d="M12 8v8M8 12h8"/>'),
  education: svg('<path d="M2 10l10-5 10 5-10 5-10-5Z" fill="currentColor" fill-opacity="0.18"/><path d="M6 12v5c0 1.5 2.7 3 6 3s6-1.5 6-3v-5M22 10v6"/>'),
  government: svg('<path d="M3 20h18M4 10h16M5 10l7-5 7 5M7 10v10M12 10v10M17 10v10"/>'),
  tourism: svg('<circle cx="12" cy="11" r="6.5"/><circle cx="12" cy="11" r="1.5"/><path d="M12 4.5v13M5.5 11h13M7.5 20l4.5-9 4.5 9"/>'),
  transport: svg(
    '<rect x="4" y="5" width="16" height="12" rx="2.5" fill="currentColor" fill-opacity="0.15"/>' +
    '<path d="M4 11h16M7 17v2.5M17 17v2.5"/>' +
    '<circle cx="8" cy="14" r="1" fill="currentColor"/><circle cx="16" cy="14" r="1" fill="currentColor"/>',
  ),
  waterfront: CATEGORY_ICONS.Waterfront,
  art_culture: svg(
    '<path d="M12 3a9 9 0 1 0 0 18c1.5 0 2.5-.8 2.5-2 0-.6-.2-1.1-.5-1.5-.3-.4-.1-1 .5-1h1.5a5 5 0 0 0 5-5c0-4.7-4-8.5-9-8.5Z" fill="currentColor" fill-opacity="0.14"/>' +
    '<circle cx="8" cy="10" r="1" fill="currentColor"/><circle cx="11.5" cy="7.5" r="1" fill="currentColor"/><circle cx="15.5" cy="9.5" r="1" fill="currentColor"/>',
  ),
};

/** Horizontal utility layer bar & inspector icons */
export const LAYER_ICONS = {
  surface: svg(
    '<path d="M3 19.5h18"/>' +
    '<rect x="4.5" y="11" width="5" height="8.5" rx="0.8" fill="currentColor" fill-opacity="0.16"/>' +
    '<rect x="9.5" y="5.5" width="5.5" height="14" rx="0.8" fill="currentColor" fill-opacity="0.24"/>' +
    '<path d="M15 9.5l4.5 2.5v7.5H15"/>' +
    '<path d="M11.8 8.5h1M11.8 11.5h1M11.8 14.5h1"/>',
  ),
  power: SERVICE_CATEGORY_ICONS.energy,
  water: SERVICE_CATEGORY_ICONS.water,
  sewage: SERVICE_CATEGORY_ICONS.sewage,
  happiness: svg(
    '<circle cx="12" cy="12" r="9" fill="currentColor" fill-opacity="0.16"/>' +
    '<circle cx="9" cy="10" r="1.1" fill="currentColor"/>' +
    '<circle cx="15" cy="10" r="1.1" fill="currentColor"/>' +
    '<path d="M8 14.2c1 1.5 2.4 2.3 4 2.3s3-.8 4-2.3"/>',
  ),
  services: svg(
    '<circle cx="12" cy="12" r="9" stroke-dasharray="2.4 2.2"/>' +
    '<circle cx="12" cy="12" r="5.5" fill="currentColor" fill-opacity="0.16"/>' +
    '<circle cx="12" cy="12" r="1.6" fill="currentColor"/>',
  ),
  transport: svg(
    '<path d="M6 19C6 12 18 12 18 5"/>' +
    '<path d="M6 5v3.5M18 15.5V19"/>' +
    '<circle cx="6" cy="5" r="2" fill="currentColor" fill-opacity="0.24"/>' +
    '<circle cx="18" cy="5" r="2" fill="currentColor" fill-opacity="0.24"/>' +
    '<circle cx="6" cy="19" r="2" fill="currentColor" fill-opacity="0.24"/>' +
    '<circle cx="18" cy="19" r="2" fill="currentColor" fill-opacity="0.24"/>',
  ),
  inspector: svg(
    '<circle cx="12" cy="12" r="8.5" fill="currentColor" fill-opacity="0.14"/>' +
    '<path d="M8.5 15.5v-3M12 15.5V8.5M15.5 15.5v-5"/>',
  ),
  close: svg('<path d="M7.5 7.5l9 9M16.5 7.5l-9 9"/>'),
} as const;

/** Zone density level icons (Level 3 for Zones) */
export function getDensityIcon(density: ZoneDensity): string {
  switch (density) {
    case ZoneDensity.LOW:
      return svg(
        '<path d="M4 19h16"/>' +
        '<path d="M7 19v-6.5L12 8.5l5 4V19" fill="currentColor" fill-opacity="0.22"/>' +
        '<rect x="10.5" y="14.5" width="3" height="4.5"/>',
      );
    case ZoneDensity.MEDIUM:
      return svg(
        '<path d="M3 19h18"/>' +
        '<rect x="5" y="9" width="6" height="10" rx="0.8" fill="currentColor" fill-opacity="0.22"/>' +
        '<rect x="13" y="6" width="6" height="13" rx="0.8" fill="currentColor" fill-opacity="0.22"/>' +
        '<path d="M7.5 12h1M7.5 15h1M15.5 9h1M15.5 12h1M15.5 15h1"/>',
      );
    case ZoneDensity.HIGH:
      return svg(
        '<path d="M3 19h18"/>' +
        '<rect x="4" y="11" width="4.5" height="8" rx="0.5" fill="currentColor" fill-opacity="0.2"/>' +
        '<rect x="9.5" y="4" width="5" height="15" rx="0.6" fill="currentColor" fill-opacity="0.32"/>' +
        '<rect x="15.5" y="8" width="4.5" height="11" rx="0.5" fill="currentColor" fill-opacity="0.2"/>' +
        '<path d="M12 4V2.5M11.5 7.5h1M11.5 10.5h1M11.5 13.5h1"/>',
      );
  }
}

/** Custom SVG icons for buildings that lack facade textures or read clearer as symbols */
const BUILDING_SVG_ICONS: Partial<Record<BuildingType, string>> = {
  // Zones
  [BuildingType.ZONE_RESIDENTIAL]: svg(
    '<path d="M4 11.5L12 5l8 6.5"/>' +
    '<path d="M6.5 10v9h11v-9" fill="currentColor" fill-opacity="0.25"/>' +
    '<rect x="10" y="13.5" width="4" height="5.5"/>',
  ),
  [BuildingType.ZONE_COMMERCIAL]: svg(
    '<path d="M4 9l1.5-4h13L20 9"/>' +
    '<path d="M4 9a2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 6 0"/>' +
    '<path d="M5.5 11.5V19h13v-7.5" fill="currentColor" fill-opacity="0.25"/>' +
    '<rect x="9.5" y="14" width="5" height="5"/>',
  ),
  [BuildingType.ZONE_AGRICULTURE]: svg(
    '<path d="M12 21V8m0 5C7 13 4 10 4 5c4 0 7 2 8 6m0 5c5 0 8-3 8-8-4 0-7 2-8 6M4 21h16"/>',
  ),
  [BuildingType.ZONE_INDUSTRIAL]: svg(
    '<path d="M3 19V11l5 3v-3l5 3V8h4v11H3Z" fill="currentColor" fill-opacity="0.25"/>' +
    '<path d="M17 8l1-4h2l1 4M7 19v-2M11 19v-2"/>',
  ),

  // Roads
  [BuildingType.ROAD_DIRT]: svg(
    '<path d="M7 3c1 5-1 13 0 18M17 3c-1 5 1 13 0 18"/>' +
    '<circle cx="11" cy="8" r="0.8" fill="currentColor"/><circle cx="13" cy="13" r="0.8" fill="currentColor"/><circle cx="11" cy="17" r="0.8" fill="currentColor"/>',
  ),
  [BuildingType.ROAD_STREET]: svg(
    '<path d="M7 3v18M17 3v18"/>' +
    '<path d="M12 5v3M12 10.5v3M12 16v3"/>',
  ),
  [BuildingType.ROAD_AVENUE]: svg(
    '<path d="M4.5 3v18M19.5 3v18"/>' +
    '<path d="M12 3v18" stroke-width="2.2"/>' +
    '<path d="M8.2 6v2.5M8.2 12v2.5M15.8 6v2.5M15.8 12v2.5"/>',
  ),
  [BuildingType.ROAD_HIGHWAY]: svg(
    '<path d="M4 21L8.5 3M20 21L15.5 3"/>' +
    '<path d="M12 4v3M12 10v3.5M12 16.5V20" stroke-width="2.2"/>' +
    '<path d="M2.5 13h19"/>',
  ),
  [BuildingType.ROAD_ROUNDABOUT]: svg(
    '<circle cx="12" cy="12" r="5.5"/>' +
    '<circle cx="12" cy="12" r="2" fill="currentColor" fill-opacity="0.25"/>' +
    '<path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4"/>',
  ),

  // Railroads
  [BuildingType.RAIL_TRACK]: svg(
    '<path d="M8.5 3v18M15.5 3v18"/>' +
    '<path d="M6.5 6h11M6.5 10h11M6.5 14h11M6.5 18h11"/>',
  ),
  [BuildingType.RAIL_ELECTRIFIED]: svg(
    '<path d="M8 4v17M16 4v17"/>' +
    '<path d="M6 8h12M6 13h12M6 18h12"/>' +
    '<path d="M13 2l-2.5 4.5h2.5L11 11" stroke-width="2"/>',
  ),
  [BuildingType.RAIL_CROSSING]: svg(
    '<path d="M3 12h18M9 4v16M15 4v16"/>' +
    '<path d="M5 5l4 4M9 5L5 9" stroke-width="2"/>',
  ),
  [BuildingType.RAIL_DEPOT]: svg(
    '<path d="M4 19V10l8-5 8 5v9H4Z" fill="currentColor" fill-opacity="0.18"/>' +
    '<path d="M8 19v-6h8v6M10 19v-3M14 19v-3"/>',
  ),
  [BuildingType.RAIL_FREIGHT_YARD]: svg(
    '<path d="M4 19V7h16v12"/>' +
    '<path d="M7 7V5h10v2M12 7v4"/>' +
    '<rect x="6.5" y="13" width="11" height="5" rx="0.8" fill="currentColor" fill-opacity="0.25"/>',
  ),

  // Parks & Parking
  [BuildingType.PARK]: CATEGORY_ICONS.Parks,
  [BuildingType.CITY_WALL]: CATEGORY_ICONS.Walls,
  [BuildingType.MIL_MINE]: svg(
    '<path d="M4 19h16M7 19l5-12 5 12"/>' +
    '<path d="M9 9l6 6M15 9l-6 6" stroke-width="1.8"/>',
  ),
  [BuildingType.MIL_GRANARY]: svg(
    '<path d="M4 19V11l8-6 8 6v8H4z" fill="currentColor" fill-opacity="0.18"/>' +
    '<path d="M9 19v-5h6v5"/>',
  ),
  [BuildingType.MIL_BARRACKS]: svg(
    '<path d="M4 20V8l4-3 4 3 4-3 4 3v12H4z" fill="currentColor" fill-opacity="0.18"/>' +
    '<path d="M12 10v6M9.5 13h5"/>',
  ),
  [BuildingType.MIL_ARCHERY_RANGE]: svg(
    '<circle cx="12" cy="12" r="7" fill="currentColor" fill-opacity="0.14"/>' +
    '<circle cx="12" cy="12" r="3.5"/><circle cx="12" cy="12" r="1"/>',
  ),
  [BuildingType.MIL_STABLES]: svg(
    '<path d="M4 19V10l8-5 8 5v9H4z" fill="currentColor" fill-opacity="0.16"/>' +
    '<path d="M8 19v-6a4 4 0 0 1 8 0v6"/>',
  ),
  [BuildingType.MIL_BLACKSMITH]: svg(
    '<path d="M4 15h16v3H4zM7 11h10l-2 4H9z" fill="currentColor" fill-opacity="0.22"/>' +
    '<path d="M12 4v5M9 7l3 2 3-2"/>',
  ),
  [BuildingType.MIL_WATCHTOWER]: svg(
    '<path d="M7 20V7h10v13H7z" fill="currentColor" fill-opacity="0.18"/>' +
    '<path d="M6 7V4h3v2h2V4h2v2h2V4h3v3H6zM10 13h4v7h-4z"/>',
  ),
  [BuildingType.PARKING]: svg(
    '<rect x="4" y="4" width="16" height="16" rx="3" fill="currentColor" fill-opacity="0.16"/>' +
    '<path d="M9.5 17V7h3.5a3 3 0 0 1 0 6H9.5"/>',
  ),

  [BuildingType.AUTO_GARAGE]: svg(
    '<path d="M3 11l9-6 9 6v9H3z" fill="currentColor" fill-opacity="0.16"/>' +
    '<path d="M3 11l9-6 9 6M5 20v-8h14v8"/>' +
    '<path d="M14.5 13.5a2.5 2.5 0 0 1-3.2 3.2L9 19l-1-1 2.3-2.3a2.5 2.5 0 0 1 3.2-3.2l-1.4 1.4.6.9.9.6z"/>',
  ),

  [BuildingType.GAS_STATION]: svg(
    '<rect x="4" y="4" width="10" height="16" rx="1.5" fill="currentColor" fill-opacity="0.16"/>' +
    '<path d="M4 20V5.5A1.5 1.5 0 0 1 5.5 4h7A1.5 1.5 0 0 1 14 5.5V20M3 20h12M6.5 7h5v4h-5z"/>' +
    '<path d="M14 10h2a1.5 1.5 0 0 1 1.5 1.5V16a1.5 1.5 0 0 0 3 0V8.5L18 6"/>',
  ),

  [BuildingType.STUNT_RAMP]: svg(
    '<path d="M3 19h18V8z" fill="currentColor" fill-opacity="0.16"/>' +
    '<path d="M3 19h18V8zM9 19v-3.7M15 19v-7.3"/>' +
    '<path d="M13 5.5l4-2.2M17 3.3l-.4 2.6M17 3.3l-2.6-.3"/>',
  ),

  [BuildingType.STUNT_STRAIGHT]: svg(
    '<path d="M3 15h18v3H3z" fill="currentColor" fill-opacity="0.16"/>' +
    '<path d="M3 15h18v3H3zM6 18v3M18 18v3M7 16.5h2M11 16.5h2M15 16.5h2"/>',
  ),
  [BuildingType.STUNT_CLIMB]: svg(
    '<path d="M3 19h4c6 0 8-9 14-9v3c-5 0-8 9-14 9H3z" fill="currentColor" fill-opacity="0.16"/>' +
    '<path d="M3 19h4c6 0 8-9 14-9M3 22h4c6 0 9-9 14-9M13 5l3-2 3 2M16 3v5"/>',
  ),
  [BuildingType.STUNT_LANDING]: svg(
    '<path d="M3 10c6 0 8 9 14 9h4v3h-4C11 22 8 13 3 13z" fill="currentColor" fill-opacity="0.16"/>' +
    '<path d="M3 10c6 0 8 9 14 9h4M3 13c5 0 8 9 14 9h4M5 3l3 3 3-3M8 6V1"/>',
  ),
  [BuildingType.STUNT_TURN_LEFT]: svg(
    '<path d="M14 21v-5a4 4 0 0 0-4-4H3V8h7a8 8 0 0 1 8 8v5z" fill="currentColor" fill-opacity="0.16"/>' +
    '<path d="M14 21v-5a4 4 0 0 0-4-4H3M18 21v-5a8 8 0 0 0-8-8H3"/>',
  ),
  [BuildingType.STUNT_TURN_RIGHT]: svg(
    '<path d="M10 21v-5a4 4 0 0 1 4-4h7V8h-7a8 8 0 0 0-8 8v5z" fill="currentColor" fill-opacity="0.16"/>' +
    '<path d="M10 21v-5a4 4 0 0 1 4-4h7M6 21v-5a8 8 0 0 1 8-8h7"/>',
  ),
  [BuildingType.STUNT_LOOP]: svg(
    '<circle cx="12" cy="10" r="6" fill="currentColor" fill-opacity="0.16"/>' +
    '<path d="M2 20h8a6 6 0 1 1 4 0h8"/>',
  ),
  [BuildingType.STUNT_CORKSCREW]: svg(
    '<path d="M2 12c3 0 3-6 6-6s3 12 6 12 3-12 6-12M2 12h2M20 6c1 0 2 3 2 6"/>' +
    '<path d="M8 6c3 0 3 12 6 12" stroke-opacity="0.4"/>',
  ),
  [BuildingType.STUNT_WALL_RIDE]: svg(
    '<path d="M3 20h12a6 6 0 0 0 6-6V3h-3v11a3 3 0 0 1-3 3H3z" fill="currentColor" fill-opacity="0.16"/>' +
    '<path d="M3 20h12a6 6 0 0 0 6-6V3M3 17h12a3 3 0 0 0 3-3V3"/>',
  ),

  // Utility conduits & stations without facade textures
  [BuildingType.UTILITY_POWER_LINE]: svg(
    '<path d="M12 3v18M8 7h8M6 12h12"/>' +
    '<path d="M9 21l3-9 3 9M8 7l4-4 4 4"/>',
  ),
  [BuildingType.UTILITY_WATER_CANAL]: svg('<path d="M2 14h20v5H2Z" fill="currentColor" fill-opacity="0.2"/><path d="M2 13h20M2 19h20M4 13v6M12 13v6M20 13v6"/><path d="M3 16c2-1 3.5-1 5.5 0s3.5 1 5.5 0 3.5-1 5.5 0" stroke-width="1.6"/><path d="M12 5v5M10 8l2 2 2-2" stroke-width="1.5"/>'),
  [BuildingType.UTILITY_WATER_PIPE]: svg(
    '<path d="M3 10h18M3 14h18"/>' +
    '<path d="M8 8v8M16 8v8"/>' +
    '<circle cx="12" cy="12" r="1.4" fill="currentColor"/>',
  ),
  [BuildingType.UTILITY_SEWAGE_PIPE]: svg(
    '<path d="M3 9h11a4 4 0 0 1 4 4v6"/>' +
    '<path d="M3 13h11v6"/>' +
    '<path d="M6 7v8"/>',
  ),
  [BuildingType.ENERGY_SUBSTATION]: svg(
    '<rect x="4" y="8" width="16" height="11" rx="1.5" fill="currentColor" fill-opacity="0.18"/>' +
    '<path d="M8 8V5M16 8V5M12.5 10.5l-2.5 3.5h3l-1.5 3"/>',
  ),
  [BuildingType.SEWAGE_PUMP_STATION]: svg(
    '<rect x="4" y="9" width="16" height="10" rx="1.5" fill="currentColor" fill-opacity="0.18"/>' +
    '<path d="M8 9V6h8v3M9 14h6M12 11.5v5"/>',
  ),
};

export function getBuildingSvgIcon(type: BuildingType): string | null {
  return BUILDING_SVG_ICONS[type] ?? null;
}
