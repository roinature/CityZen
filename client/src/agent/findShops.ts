import { searchWords, wordsMatch, type AgentFinding, type CityState } from '@cityzen/shared';
import { CityBuildings } from '../world/CityBuildings.js';
import { getEnabledShopKinds, getShopInfo, type ShopKind } from '../world/explore/PlayerWallet.js';

/** More words each trade answers to, beyond its name and who serves there. */
const SHOP_WORDS: Record<ShopKind, string> = {
  clothes: 'clothes clothing fashion boutique apparel outfit',
  barber: 'barbershop hairdresser haircut hair salon',
  laundry: 'laundry launderette washing',
  tattoo: 'tattoo parlor studio ink',
  cars: 'car auto dealer dealership vehicle',
  guns: 'gun weapon armory armoury',
  saddles: 'saddle saddlery saddler tack horse riding',
};

function shopWords(kind: ShopKind): string[] {
  const shop = getShopInfo(kind);
  return searchWords(`${shop.name} ${shop.keeper} ${kind} ${SHOP_WORDS[kind]} shop store`);
}

/**
 * The shops of a town that answer to `what` ("barber shops", "tattoo parlours", "shops"). What a
 * shop sells is decided where the town is drawn, so the game's own search can't see it. Null when
 * `what` names no trade, to leave it to that search.
 */
export function findShops(city: CityState | null, what: string): AgentFinding | null {
  if (!city) return null;
  const words = searchWords(what);
  const kinds = getEnabledShopKinds().filter(kind => wordsMatch(words, shopWords(kind)));
  if (!kinds.length) return null;
  const wanted = new Set<ShopKind>(kinds);
  const places = CityBuildings.shopsIn(city.buildings, city.grid)
    .filter(shop => wanted.has(shop.kind))
    .map(shop => ({ name: getShopInfo(shop.kind).name, at: { x: shop.x, z: shop.z } }));
  const label = kinds.length === 1 ? `${getShopInfo(kinds[0]).name.toLowerCase()}s` : 'shops';
  return { label, places };
}
