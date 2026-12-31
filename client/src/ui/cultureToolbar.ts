import {
  DEFAULT_CULTURE_ID, INFRA_CATEGORIES, isBuildingAllowedInCulture,
  type BuildingType, type CultureConfig,
} from '@cityzen/shared';
import { ERA_ICONS } from './EraIcons.js';
import { CATEGORY_ICONS, SERVICE_CATEGORY_ICONS, TOOL_ICONS, getBuildingSvgIcon } from './ToolbarIcons.js';
import { MODERN_BUILDING_ICONS, MODERN_CATEGORY_ICONS, MODERN_LAYER_ICONS, MODERN_SERVICE_ICONS, MODERN_TOOL_ICONS } from './modernToolbarIcons.js';

export type CultureToolKey = 'pointer' | 'bulldoze' | 'terrain';
export type CultureLayerIconKey = 'surface' | 'power' | 'water' | 'sewage' | 'services' | 'transport' | 'warfare';

export interface ToolbarGroup {
  id: string;
  label: string;
  icon: string;
  types: readonly BuildingType[];
}

const SERVICES = 'Services';

export function usesModernToolbarIcons(culture: CultureConfig | null): boolean {
  return !culture || culture.id === DEFAULT_CULTURE_ID;
}

function sanitizeInlineSvg(raw: string): string {
  return raw
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
}

const RASTER_ICON_RE = /\.(png|webp|jpe?g)(?:[?#].*)?$/i;

export function isRasterIconUrl(icon: string | null | undefined): boolean {
  if (!icon) return false;
  const trimmed = icon.trim();
  return !trimmed.startsWith('<svg') && (
    RASTER_ICON_RE.test(trimmed) || trimmed.startsWith('data:image/') || trimmed.startsWith('blob:')
  );
}

export function eraIcon(nameOrSvg: string | undefined, fallback: string): string {
  if (!nameOrSvg) return fallback;
  const trimmed = nameOrSvg.trim();
  if (trimmed.startsWith('<svg')) return sanitizeInlineSvg(trimmed);
  if (isRasterIconUrl(trimmed)) return trimmed;
  return (Object.hasOwn(ERA_ICONS, trimmed) && ERA_ICONS[trimmed]) || fallback;
}

/** Renders either an inline SVG or a full-bleed circular raster image inside a round toolbar button. */
export function applyToolbarIcon(btn: HTMLButtonElement, icon: string): void {
  btn.classList.remove('tool-round-btn-artifact');
  if (isRasterIconUrl(icon)) {
    btn.replaceChildren();
    const img = document.createElement('img');
    img.className = 'tool-btn-img';
    img.src = icon;
    img.alt = '';
    img.draggable = false;
    btn.appendChild(img);
    return;
  }
  btn.innerHTML = icon;
}

/** The icon of a building in this era, or null when it has only a picture. */
export function getCultureBuildingIcon(type: BuildingType, culture: CultureConfig | null): string | null {
  const modernIcon = usesModernToolbarIcons(culture) ? MODERN_BUILDING_ICONS[type] : undefined;
  return eraIcon(culture?.buildingOverrides?.[type]?.icon, '') || modernIcon || getBuildingSvgIcon(type);
}

/** The icon of a core build tool (pointer, bulldoze, terrain) in this era. */
export function getCultureToolIcon(tool: CultureToolKey, culture: CultureConfig | null): string {
  const fallback = usesModernToolbarIcons(culture) ? MODERN_TOOL_ICONS[tool] : TOOL_ICONS[tool];
  return eraIcon(culture?.toolbar?.tools?.[tool], fallback);
}

/** The icon of a utility layer tab or warfare toggle in this era. */
export function getCultureLayerIcon(layer: CultureLayerIconKey, culture: CultureConfig | null, fallback: string): string {
  const modernFallback = usesModernToolbarIcons(culture) && Object.hasOwn(MODERN_LAYER_ICONS, layer)
    ? MODERN_LAYER_ICONS[layer as keyof typeof MODERN_LAYER_ICONS]
    : fallback;
  return eraIcon(culture?.toolbar?.layerIcons?.[layer], modernFallback);
}

/** What the main build rail offers besides Services, without what the era lacks. A group may come out empty. */
export function buildCategories(
  defaults: ReadonlyArray<{ label: string; types: readonly BuildingType[] }>, culture: CultureConfig | null,
): ToolbarGroup[] {
  const custom = culture?.toolbar?.categories ?? {};
  const icons = usesModernToolbarIcons(culture) ? MODERN_CATEGORY_ICONS : CATEGORY_ICONS;
  // A building the era moves to another group leaves its usual one.
  const claimed = new Set([
    ...Object.values(custom).flatMap(group => group?.types ?? []),
    ...(culture?.toolbar?.services ?? []).flatMap(group => group.types),
  ]);
  return defaults.map(({ label: id, types }) => {
    const group = custom[id];
    return {
      id,
      label: group?.label ?? id,
      icon: eraIcon(group?.icon, icons[id] ?? CATEGORY_ICONS[id] ?? ''),
      types: [...(group?.types ?? []), ...types.filter(type => !claimed.has(type))]
        .filter(type => isBuildingAllowedInCulture(type, culture)),
    };
  });
}

/**
 * The groups under Services: the era's own, then the usual ones with whatever it left
 * unplaced, so every building it allows can be built. None of them is empty.
 */
export function serviceCategories(culture: CultureConfig | null): ToolbarGroup[] {
  const own = culture?.toolbar?.services ?? [];
  const modern = usesModernToolbarIcons(culture);
  const icons = modern ? MODERN_SERVICE_ICONS : SERVICE_CATEGORY_ICONS;
  const defaultIcon = modern ? MODERN_CATEGORY_ICONS[SERVICES] : CATEGORY_ICONS[SERVICES];
  const claimed = new Set([
    ...own.flatMap(group => group.types),
    ...Object.values(culture?.toolbar?.categories ?? {}).flatMap(group => group?.types ?? []),
  ]);
  return [
    ...own.map(group => ({ ...group, icon: eraIcon(group.icon, icons[group.id] ?? defaultIcon) })),
    ...INFRA_CATEGORIES.filter(group => group.id !== 'waterfront').map(group => ({
      id: own.some(other => other.id === group.id) ? `${group.id}-more` : group.id,
      label: group.label,
      icon: icons[group.id] ?? SERVICE_CATEGORY_ICONS[group.id] ?? '',
      types: group.types.filter(type => !claimed.has(type)),
    })),
  ]
    .map(group => ({ ...group, types: group.types.filter(type => isBuildingAllowedInCulture(type, culture)) }))
    .filter(group => group.types.length > 0);
}
