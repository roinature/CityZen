import type { GunShape, PlayerWallet } from './PlayerWallet.js';
import {
  AMMO_SPECS, GUN_LABELS, SIGHT_SPECS, USABLE_ITEMS, isMeleeWeapon, type UsableItemId,
} from './WeaponSystem.js';

export type WheelSlot =
  | {
      kind: 'unarmed';
      id: 'unarmed';
      label: string;
      shortLabel: string;
      icon: string;
      detail: string;
      badge: string;
      active: boolean;
    }
  | {
      kind: 'weapon';
      id: string;
      gun: GunShape;
      label: string;
      shortLabel: string;
      icon: string;
      detail: string;
      badge: string;
      mag: number;
      reserve: number;
      magSize: number;
      active: boolean;
    }
  | {
      kind: 'item';
      id: UsableItemId;
      label: string;
      shortLabel: string;
      icon: string;
      detail: string;
      badge: string;
      count: number;
      active: false;
    };

/** Builds the radial wheel slots from the explorer's current wallet: Unarmed, all owned weapons, and owned usable items. */
export function buildWheelSlots(wallet: PlayerWallet): WheelSlot[] {
  const activeGun = wallet.getLook().gun;
  const slots: WheelSlot[] = [
    {
      kind: 'unarmed',
      id: 'unarmed',
      label: 'Fists (Bare hands)',
      shortLabel: 'Fists',
      icon: '✊',
      detail: 'Bare-hands fighting · LMB / Q punch · RMB guard',
      badge: activeGun === null ? 'Active' : 'Melee',
      active: activeGun === null,
    },
  ];

  for (const gunItem of wallet.ownedGuns()) {
    const gun = gunItem.gun;
    const ammo = wallet.getAmmo(gun);
    const spec = AMMO_SPECS[gun];
    const sight = SIGHT_SPECS[gun];
    const meta = GUN_LABELS[gun];
    const melee = isMeleeWeapon(gun);
    const isCustom = Boolean(gunItem.cultureId || gunItem.model);
    slots.push({
      kind: 'weapon',
      id: gunItem.id,
      gun,
      label: isCustom ? gunItem.name : meta.full,
      shortLabel: isCustom ? gunItem.name : meta.short,
      icon: gunItem.mark ?? meta.icon,
      detail: melee ? 'Melee · LMB / Q heavy swing · RMB ready' : `${spec.caliber} · ${sight.label} · ${ammo.mag} / ${ammo.reserve}`,
      badge: melee ? 'Melee' : `${ammo.mag}/${ammo.reserve}`,
      mag: ammo.mag,
      reserve: ammo.reserve,
      magSize: spec.magSize,
      active: wallet.using(gunItem.id),
    });
  }

  for (const spec of USABLE_ITEMS) {
    const count = wallet.itemCount(spec.id);
    if (count <= 0) continue;
    slots.push({
      kind: 'item',
      id: spec.id,
      label: spec.name,
      shortLabel: spec.shortName,
      icon: spec.icon,
      detail: `${spec.description} · ×${count}`,
      badge: `×${count}`,
      count,
      active: false,
    });
  }

  return slots;
}

/**
 * Maps a cursor offset (dx, dy) from wheel center to the wedge index [0..count-1].
 * Slot 0 sits at 12 o'clock (-PI/2) and slots run clockwise.
 * Returns -1 when inside the center deadzone or when count <= 0.
 */
export function slotIndexFromVector(dx: number, dy: number, count: number, deadzonePx = 36): number {
  if (count <= 0) return -1;
  if (Math.hypot(dx, dy) < deadzonePx) return -1;
  // Angle clockwise from 12 o'clock (0..2PI).
  const raw = Math.atan2(dy, dx) + Math.PI / 2;
  const clockwise = ((raw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const wedge = (Math.PI * 2) / count;
  return Math.floor(((clockwise + wedge / 2) % (Math.PI * 2)) / wedge) % count;
}

/** Steps the hovered index around the wheel by `delta` (+1 clockwise, -1 counter-clockwise). */
export function stepWheelIndex(current: number, delta: number, count: number): number {
  if (count <= 0) return -1;
  const base = current < 0 ? 0 : current;
  return ((base + delta) % count + count) % count;
}
