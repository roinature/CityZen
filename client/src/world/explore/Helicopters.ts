/** Add future aircraft here without changing explore modes or keyboard shortcuts. */
export const HELICOPTERS = [
  { id: 'seahawk', label: 'SH-60B Seahawk', radius: 0.62, cockpitX: 0.3, cockpitY: 0.22 },
  { id: 'pubg', label: 'PUBG helicopter', radius: 0.62, cockpitX: 0.3, cockpitY: 0.22 },
  { id: 'scout', label: 'Light helicopter', radius: 0.22, cockpitX: 0.14, cockpitY: 0.2 },
] as const;
export type HelicopterId = typeof HELICOPTERS[number]['id'];
export const DEFAULT_HELICOPTER: HelicopterId = 'seahawk';
export function helicopterSpec(id: HelicopterId) {
  return HELICOPTERS.find(aircraft => aircraft.id === id) ?? HELICOPTERS[0];
}
