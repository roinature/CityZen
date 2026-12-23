import { createAdministration, reviveAdministration, type Administration, type AgentPlan } from '@cityzen/shared';

/** One message in a town's group chat. */
export interface TownMessage {
  id: number;
  at: number;
  /** A persona id, "player", or "system" for notices nobody said (someone joined, a model failed). */
  from: string;
  /** Who said it, as shown: kept with the message so it still reads right after they are dismissed. */
  name: string;
  title?: string;
  text: string;
  /** What was done after saying it, one line a step; a search keeps what it found, to show on the map. */
  results?: Array<{ ok: boolean; text: string; places?: Array<{ name: string; at: { x: number; z: number } }> }>;
  /** A plan the member proposes and the player has not yet carried out or turned down. */
  pending?: AgentPlan;
}

interface Saved {
  administration: Administration;
  chat: TownMessage[];
}

const STORE_PREFIX = 'cityzen_town_hall:';
/** Messages kept per town: a chat to scroll back through, not an archive. */
const CHAT_LIMIT = 150;

/**
 * Each of the player's towns has a town hall: its AI administration and the group chat where
 * the members think out loud and the player talks to them. Kept in this browser, beside the
 * model that plays them; other players in the world do not see it.
 */
export class TownHalls {
  private readonly halls = new Map<string, Saved>();
  private readonly listeners = new Set<(cityId: string) => void>();

  administration(cityId: string): Administration {
    return this.hall(cityId).administration;
  }

  chat(cityId: string): readonly TownMessage[] {
    return this.hall(cityId).chat;
  }

  post(cityId: string, message: Omit<TownMessage, 'id' | 'at'>): TownMessage {
    const hall = this.hall(cityId);
    const posted = { ...message, id: (hall.chat.at(-1)?.id ?? 0) + 1, at: Date.now() };
    hall.chat.push(posted);
    if (hall.chat.length > CHAT_LIMIT) hall.chat.splice(0, hall.chat.length - CHAT_LIMIT);
    this.changed(cityId);
    return posted;
  }

  /** The administration or a message was changed in place: save it and redraw. */
  changed(cityId: string): void {
    const hall = this.halls.get(cityId);
    if (hall) {
      try {
        localStorage.setItem(STORE_PREFIX + cityId, JSON.stringify(hall));
      } catch { /* Not remembered past this session; the game goes on. */ }
    }
    for (const listener of this.listeners) listener(cityId);
  }

  /** Starts the town over with a new mayor of a different character, no staff, no goals, an empty chat. */
  reset(cityId: string): void {
    const before = this.hall(cityId).administration;
    let generation = 1;
    const match = /#(\d+)$/.exec(before.seed);
    if (match) generation = Number(match[1]) + 1;
    this.halls.set(cityId, { administration: createAdministration(`${cityId}#${generation}`), chat: [] });
    this.changed(cityId);
  }

  subscribe(listener: (cityId: string) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private hall(cityId: string): Saved {
    let hall = this.halls.get(cityId);
    if (!hall) {
      hall = this.read(cityId) ?? { administration: createAdministration(cityId), chat: [] };
      this.halls.set(cityId, hall);
    }
    return hall;
  }

  private read(cityId: string): Saved | null {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_PREFIX + cityId) ?? 'null') as Partial<Saved> | null;
      const administration = reviveAdministration(raw?.administration);
      if (!administration) return null;
      const chat = Array.isArray(raw?.chat)
        ? raw.chat.filter(m => m && typeof m.id === 'number' && typeof m.text === 'string' && typeof m.from === 'string').slice(-CHAT_LIMIT)
        : [];
      // A plan proposed in an earlier session was made for a town that has moved on since.
      for (const message of chat) delete message.pending;
      return { administration, chat };
    } catch {
      return null;
    }
  }
}
