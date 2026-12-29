const base = import.meta.env?.BASE_URL ?? '/';
const icon = (name: string): string => `${base}toolbar/secondary/${name}.webp`;

export const SECONDARY_ART_ICONS = {
  finance: icon('finance'),
  history: icon('history'),
  planTown: icon('plan-town'),
  autoMaintain: icon('auto-maintain'),
  aiMayor: icon('ai-mayor'),
  townChat: icon('town-chat'),
  explore: icon('explore'),
  perspective: icon('perspective'),
  night: icon('night'),
  day: icon('day'),
  menu: icon('menu'),
} as const;
