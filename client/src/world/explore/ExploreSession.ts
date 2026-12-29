import type { ExploreKind, ExplorePose } from './types.js';
import type { HelicopterId } from './Helicopters.js';

export interface ExploreSession extends ExplorePose {
  cityId: string;
  kind: ExploreKind;
  x: number;
  z: number;
  view: number;
  helicopter: HelicopterId;
}

const kinds: ExploreKind[] = ['walk', 'drive', 'fly', 'plane', 'boat', 'ride', 'train', 'swim', 'horse'];

/** Local to one browser and world, independent of the city's simulation save. */
export class ExploreSessionStore {
  constructor(private key: string, private storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>) {}

  load(): ExploreSession | null {
    try {
      const value = JSON.parse(this.storage.getItem(this.key) ?? 'null');
      if (!value || typeof value.cityId !== 'string' || !value.cityId
        || !kinds.includes(value.kind)
        || !['x', 'z', 'yaw'].every(key => typeof value[key] === 'number' && Number.isFinite(value[key]))
        || !Number.isInteger(value.view) || value.view < 0 || value.view > 10
        || (value.y !== undefined && (typeof value.y !== 'number' || !Number.isFinite(value.y)))
        || !['seahawk', 'pubg', 'scout'].includes(value.helicopter)) return null;
      return value;
    } catch {
      return null;
    }
  }

  save(session: ExploreSession | null): void {
    try {
      if (session) this.storage.setItem(this.key, JSON.stringify(session));
      else this.storage.removeItem(this.key);
    } catch { /* Storage can be unavailable or full; exploring should still work. */ }
  }
}
