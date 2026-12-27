import {
  INFRA_CATEGORIES, isBuildingAllowedInCulture,
  type BuildingType, type CultureConfig,
} from '@cityzen/shared';
import { ERA_ICONS } from './EraIcons.js';
import { CATEGORY_ICONS, SERVICE_CATEGORY_ICONS, getBuildingSvgIcon } from './ToolbarIcons.js';

export interface ToolbarGroup {
  id: string;
  label: string;
  icon: string;
  types: readonly BuildingType[];
}

const SERVICES = 'Services';

function eraIcon(name: string | undefined, fallback: string): string {
  return (name !== undefined && Object.hasOwn(ERA_ICONS, name) && ERA_ICONS[name]) || fallback;
}

/** The icon of a building in this era, or null when it has only a picture. */
export function getCultureBuildingIcon(type: BuildingType, culture: CultureConfig | null): string | null {
  return eraIcon(culture?.buildingOverrides?.[type]?.icon, '') || getBuildingSvgIcon(type);
}

/** What the main build rail offers besides Services, without what the era lacks. A group may come out empty. */
export function buildCategories(
  defaults: ReadonlyArray<{ label: string; types: readonly BuildingType[] }>, culture: CultureConfig | null,
): ToolbarGroup[] {
  const custom = culture?.toolbar?.categories ?? {};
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
      icon: eraIcon(group?.icon, CATEGORY_ICONS[id] ?? ''),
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
  const claimed = new Set([
    ...own.flatMap(group => group.types),
    ...Object.values(culture?.toolbar?.categories ?? {}).flatMap(group => group?.types ?? []),
  ]);
  return [
    ...own.map(group => ({ ...group, icon: eraIcon(group.icon, SERVICE_CATEGORY_ICONS[group.id] ?? CATEGORY_ICONS[SERVICES]) })),
    ...INFRA_CATEGORIES.filter(group => group.id !== 'waterfront').map(group => ({
      id: own.some(other => other.id === group.id) ? `${group.id}-more` : group.id,
      label: group.label,
      icon: SERVICE_CATEGORY_ICONS[group.id] ?? '',
      types: group.types.filter(type => !claimed.has(type)),
    })),
  ]
    .map(group => ({ ...group, types: group.types.filter(type => isBuildingAllowedInCulture(type, culture)) }))
    .filter(group => group.types.length > 0);
}
