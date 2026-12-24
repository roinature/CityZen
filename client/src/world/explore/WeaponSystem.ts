import {
  AMMO_SPECS, USABLE_ITEMS, defaultAmmoFor, isMeleeWeapon, isUsableItemId, usableItemSpec,
  type AmmoCount, type AmmoSpec, type GunShape, type UsableItemId, type UsableItemSpec,
} from './PlayerWallet.js';

export {
  AMMO_SPECS, USABLE_ITEMS, defaultAmmoFor, isMeleeWeapon, isUsableItemId, usableItemSpec,
  type AmmoCount, type AmmoSpec, type UsableItemId, type UsableItemSpec,
};

/** Optic / ADS sight profile for each gun class. */
export type SightKind = 'iron' | 'reflex' | 'rifle' | 'sniper';

export interface SightSpec {
  kind: SightKind;
  /** Camera magnification when fully sighted (1 = no zoom). */
  zoom: number;
  /** Spread multiplier while aimed down sights (< 1 tightens grouping). */
  spreadMultiplier: number;
  /** Short HUD label for the optic. */
  label: string;
}

export const SIGHT_SPECS: Record<GunShape, SightSpec> = {
  bat: { kind: 'iron', zoom: 1, spreadMultiplier: 1, label: 'Melee' },
  pistol: { kind: 'iron', zoom: 1.08, spreadMultiplier: 0.82, label: 'Iron Sights' },
  revolver: { kind: 'iron', zoom: 1.12, spreadMultiplier: 0.78, label: 'Target Iron' },
  smg: { kind: 'reflex', zoom: 1.18, spreadMultiplier: 0.68, label: 'Red Dot' },
  shotgun: { kind: 'iron', zoom: 1.08, spreadMultiplier: 0.88, label: 'Bead Sight' },
  rifle: { kind: 'rifle', zoom: 1.35, spreadMultiplier: 0.52, label: 'PSO Optic' },
  hk416: { kind: 'rifle', zoom: 1.4, spreadMultiplier: 0.48, label: 'Holo / ACOG' },
  sniper: { kind: 'sniper', zoom: 1.8, spreadMultiplier: 0.35, label: '8× Mil-Dot' },
};

/** Hip-fire spread multiplier when a laser sight is active (30% tighter hip fire). */
export const LASER_HIP_SPREAD_MULTIPLIER = 0.7;
/** ADS spread multiplier when a laser sight is active (extra 10% stability). */
export const LASER_ADS_SPREAD_MULTIPLIER = 0.9;

/** Effective spread in radians combining base gun spread, sight ADS bonus, and laser sight bonus. */
export function effectiveSpread(
  gun: GunShape,
  baseSpread: number,
  aimWeight: number,
  laserOn: boolean,
): number {
  const sight = SIGHT_SPECS[gun];
  const adsBlend = Math.max(0, Math.min(1, aimWeight));
  const sightMult = 1 + (sight.spreadMultiplier - 1) * adsBlend;
  const laserMult = !laserOn
    ? 1
    : LASER_HIP_SPREAD_MULTIPLIER + (LASER_ADS_SPREAD_MULTIPLIER - LASER_HIP_SPREAD_MULTIPLIER) * adsBlend;
  return baseSpread * sightMult * laserMult;
}

/** Tracks an in-progress weapon reload cleanly across frames. */
export class ReloadController {
  private gun: GunShape | null = null;
  private elapsed = 0;
  private duration = 0;

  get activeGun(): GunShape | null { return this.gun; }
  get reloading(): boolean { return this.gun !== null; }

  /** 0..1 progress of the current reload; 0 when idle. */
  get progress(): number {
    if (!this.gun || this.duration <= 0) return 0;
    return Math.max(0, Math.min(1, this.elapsed / this.duration));
  }

  /** Starts reloading `gun` if its magazine is not full and reserve ammo exists. */
  start(gun: GunShape, ammo: AmmoCount): boolean {
    const spec = AMMO_SPECS[gun];
    if (this.gun === gun || spec.magSize <= 0) return false;
    if (ammo.mag >= spec.magSize || ammo.reserve <= 0) return false;
    this.gun = gun;
    this.elapsed = 0;
    this.duration = spec.reloadSeconds;
    return true;
  }

  /** Cancels any active reload (e.g., on weapon switch or unequip). */
  cancel(): void {
    this.gun = null;
    this.elapsed = 0;
    this.duration = 0;
  }

  /**
   * Advances the reload timer by `dt` seconds.
   * Returns the `GunShape` that finished reloading on this tick, or null.
   */
  update(dt: number, currentGun: GunShape | null): GunShape | null {
    if (!this.gun) return null;
    if (currentGun !== this.gun) {
      this.cancel();
      return null;
    }
    this.elapsed += Math.max(0, dt);
    if (this.elapsed < this.duration) return null;
    const finished = this.gun;
    this.cancel();
    return finished;
  }
}

/** Short display names and category badges for each gun shape. */
export const GUN_LABELS: Record<GunShape, { short: string; full: string; icon: string }> = {
  bat: { short: 'Baseball bat', full: 'Hardwood baseball bat', icon: '⚾' },
  pistol: { short: 'Glock 17', full: '9 mm pistol (Glock 17)', icon: '🔫' },
  revolver: { short: 'Korth .357', full: 'Korth revolver', icon: '🔫' },
  smg: { short: 'Uzi SMG', full: 'Suppressed Uzi', icon: '⚡' },
  shotgun: { short: 'Shotgun', full: 'Pump shotgun', icon: '💥' },
  rifle: { short: 'AK-74', full: 'AK-74 rifle', icon: '🎯' },
  hk416: { short: 'HK416', full: 'HK416 tactical carbine', icon: '🎯' },
  sniper: { short: 'AWM', full: 'AWM sniper rifle', icon: '🔭' },
};
