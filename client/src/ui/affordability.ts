import { BUILDING_DEFS, BuildingType, FARM_USES, ROUNDABOUT_TYPES, ZONE_DENSITY_COSTS, isZone } from '@cityzen/shared';

/** The least a toolbar item can cost: zones vary by density, and a roundabout by the roads it joins. */
export function getMinimumBuildCost(type: BuildingType): number {
  if (type === BuildingType.ZONE_AGRICULTURE) return FARM_USES.crops.minArea * FARM_USES.crops.cost;
  if (isZone(type)) return Math.min(...Object.values(ZONE_DENSITY_COSTS));
  if (type === BuildingType.ROAD_ROUNDABOUT) return Math.min(...[...ROUNDABOUT_TYPES].map(t => BUILDING_DEFS[t].cost));
  return BUILDING_DEFS[type].cost;
}

/**
 * Greys a build button out when the treasury cannot pay for it. This is aria-disabled rather than
 * disabled, so hovering still shows the price and keyboard focus survives the balance changing.
 */
export function setAffordable(btn: HTMLButtonElement, affordable: boolean): void {
  if (affordable === (btn.getAttribute('aria-disabled') !== 'true')) return;
  const sub = btn.dataset.tooltipSub ?? '';
  const note = ' · Not enough money';
  if (affordable) {
    btn.removeAttribute('aria-disabled');
    btn.dataset.tooltipSub = sub.replace(note, '');
  } else {
    btn.setAttribute('aria-disabled', 'true');
    btn.dataset.tooltipSub = sub + note;
  }
}

/** Whether to ignore a click. A tool in use, or an open menu, can still be put away when money runs out. */
export function isClickBlocked(btn: HTMLButtonElement): boolean {
  return btn.getAttribute('aria-disabled') === 'true'
    && btn.getAttribute('aria-pressed') !== 'true'
    && btn.getAttribute('aria-expanded') !== 'true';
}
