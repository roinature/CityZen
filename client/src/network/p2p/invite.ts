/** World invite links: building them for sharing and reading pasted ones. */

export const DEFAULT_PUBLIC_WEB_URL = 'https://roinature.github.io/CityZen/';

export interface Invite {
  worldId: string;
  cityId?: string;
}

const WORLD_ID = /^[\w-]{4,64}$/;
const CITY_ID = /^[\w-]{1,64}$/;
const INVITE_PROTOCOLS = new Set(['http:', 'https:', 'cityzen:']);

export function isWorldId(value: string | null | undefined): value is string {
  return typeof value === 'string' && WORLD_ID.test(value);
}

/**
 * The page an invite link should open. A desktop window lives at an app-internal
 * address nobody else can visit, so it shares the public web build instead.
 */
export function inviteBaseUrl(
  location: { protocol: string; hostname: string; origin: string; pathname: string },
  isDesktop: boolean,
  publicWebUrl?: string,
): string {
  const isWebPage = (location.protocol === 'http:' || location.protocol === 'https:')
    && !location.hostname.endsWith('wails.localhost');
  if (!isDesktop && isWebPage) return `${location.origin}${location.pathname}`;
  return publicWebUrl || DEFAULT_PUBLIC_WEB_URL;
}

export function buildInviteLink(base: string, { worldId, cityId }: Invite): string {
  const url = new URL(base);
  url.search = new URLSearchParams(cityId ? { world: worldId, cityId } : { world: worldId }).toString();
  url.hash = '';
  return url.toString();
}

/** Read a bare World ID, a web invite link or a `cityzen://` link. Null if it is none of these. */
export function parseInvite(input: string): Invite | null {
  const text = input.trim();
  if (isWorldId(text)) return { worldId: text };

  let url: URL;
  try {
    // Links copied from an address bar often lack the scheme.
    url = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (!INVITE_PROTOCOLS.has(url.protocol)) return null;

  const worldId = [url.searchParams.get('world'), url.searchParams.get('room')].find(isWorldId);
  if (!worldId) return null;

  const cityId = url.searchParams.get('cityId');
  return cityId && CITY_ID.test(cityId) ? { worldId, cityId } : { worldId };
}
