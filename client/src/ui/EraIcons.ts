import { svg } from './ToolbarIcons.js';

const F = 'fill="currentColor" fill-opacity="0.2"';
const DOT = 'fill="currentColor" stroke="none"';

/**
 * Toolbar icons for historical eras. A culture's pack names them in
 * `buildingOverrides[type].icon` and in its `toolbar` groups.
 */
export const ERA_ICONS: Readonly<Record<string, string>> = {
  // Roads and land
  'gravel-road': svg(`<path d="M7 3c1 5-1 13 0 18M17 3c-1 5 1 13 0 18"/><circle cx="10.5" cy="6" r="1" ${DOT}/><circle cx="13.5" cy="9.5" r="1" ${DOT}/><circle cx="10.5" cy="13" r="1" ${DOT}/><circle cx="13.5" cy="17" r="1" ${DOT}/>`),
  'paved-road': svg(`<path d="M5 3v18M19 3v18"/><path d="M5 8l5-1.5 4 2 5-1.5M5 14l4 1.5 5-2 5 1.5M10 6.5V3M14 8.5l0 5M9 15.5V21M15 14v7" stroke-width="1.4"/>`),
  'consular-road': svg(`<path d="M9 21l1.5-18M15 21L13.5 3"/><path d="M4.5 20V9M19.5 20V9M3 20h3M18 20h3M3 9h3M18 9h3"/><path d="M12 6v2M12 11v2.5M12 16.5v3"/>`),
  insula: svg(`<path d="M4 20V8l8-4 8 4v12Z" ${F}/><path d="M3 20h18M3 8.2L12 3.6l9 4.6M4 14h16"/><path d="M7.5 10.5v1M12 10.5v1M16.5 10.5v1M7 20v-2.5a1.5 1.5 0 0 1 3 0V20M14 20v-2.5a1.5 1.5 0 0 1 3 0V20"/>`),
  taberna: svg(`<path d="M4 20v-8a8 8 0 0 1 16 0v8Z" ${F}/><path d="M3 20h18M4 15h16"/><path d="M8.5 15c-1.2-1-1.2-3 0-4v-1h1.6v1c1.2 1 1.2 3 0 4M14 15c-1.2-1-1.2-3 0-4v-1h1.6v1c1.2 1 1.2 3 0 4" stroke-width="1.4"/>`),
  workshop: svg(`<path d="M4 10h12c0 0 1 0 4-1.5-.5 3-2.5 4.5-6 5V16h2.5v3h-9v-3H10v-2.5C7 13.5 4.5 12.5 4 10Z" ${F}/><path d="M8 7l6-3.5M12.5 2.5l3 3"/>`),
  wheat: svg('<path d="M12 21V7M12 7c-1.5-1.5-1.5-3 0-4.5 1.5 1.5 1.5 3 0 4.5ZM12 12c-3 0-4-1.5-4-4 2.5 0 4 1.5 4 4ZM12 12c3 0 4-1.5 4-4-2.5 0-4 1.5-4 4ZM12 17c-3 0-4-1.5-4-4 2.5 0 4 1.5 4 4ZM12 17c3 0 4-1.5 4-4-2.5 0-4 1.5-4 4Z"/>'),
  garden: svg(`<path d="M7 17c-3-1-2.5-9 0-14 2.5 5 3 13 0 14ZM17 17c-3-1-2.5-9 0-14 2.5 5 3 13 0 14Z" ${F}/><path d="M7 17v4M17 17v4M3 21h18M10.5 21v-3h3v3"/>`),

  // Water and drains
  'side-canal': svg(`<path d="M2 15h20v4H2Z" ${F}/><path d="M2 13h20M2 19h20M4 13v6M12 13v6M20 13v6"/><path d="M3 16c2-1 3.5-1 5.5 0s3.5 1 5.5 0 3.5-1 5.5 0" stroke-width="1.6"/><path d="M8 6v5M6 9l2 2 2-2M16 6v5M14 9l2 2 2-2" stroke-width="1.5"/>`),
  aqueduct: svg(`<path d="M2 5h20v4H2Z" ${F}/><path d="M2 5h20M2 9h20M3.5 20V9M20.5 20V9M12 20v-6"/><path d="M3.5 16a4.25 4.25 0 0 1 8.5 0M12 16a4.25 4.25 0 0 1 8.5 0M3.5 20v-4M20.5 20v-4M12 20v-4"/>`),
  cistern: svg(`<path d="M5 9h14v5H5Z" ${F}/><path d="M4 9l8-5 8 5H4ZM5 9v11M19 9v11M5 14h14M9 20v-2a3 3 0 0 1 6 0v2M3 20h18"/>`),
  'water-wheel': svg(`<circle cx="12" cy="11" r="7" ${F}/><circle cx="12" cy="11" r="1.5"/><path d="M12 2.5v7M12 12.5v7M3.5 11h7M13.5 11h7M6 5l5 5M13 12l5 5M18 5l-5 5M11 12l-5 5" stroke-width="1.4"/><path d="M2 21c2-1.5 3-1.5 5 0s3 1.5 5 0 3-1.5 5 0 3 1.5 5 0"/>`),
  'settling-basin': svg(`<path d="M3 9h18v3h-5v3.5h-5V19H3Z" ${F}/><path d="M3 9h18v3h-5v3.5h-5V19H3V9ZM5.5 12c1-.8 2-.8 3 0s2 .8 3 0"/><path d="M12 6V3M10 4.5L12 6.5l2-2"/>`),
  drain: svg('<path d="M3 20V12a9 9 0 0 1 18 0v8"/><path d="M7 20v-8a5 5 0 0 1 10 0v8M12 3v4M4.5 7.5l3.3 2M19.5 7.5l-3.3 2"/><path d="M8 17.5c1.3-1 2.7-1 4 0s2.7 1 4 0"/>'),
  outfall: svg(`<path d="M3 4h11v9H3Z" ${F}/><path d="M3 4h11v9H3M6 13v-3a2.8 2.8 0 0 1 5.6 0v3"/><path d="M9 13c5 0 7 1.5 7 5M2 20c2-1.5 3.3-1.5 5 0s3.3 1.5 5 0 3.3-1.5 5 0 3.3 1.5 5 0"/>`),
  vault: svg(`<path d="M2.5 20v-7a5 5 0 0 1 9.5-2 5 5 0 0 1 9.5 2v7Z" ${F}/><path d="M2 20h20M2.5 20v-7a5 5 0 0 1 9.5-2 5 5 0 0 1 9.5 2v7M12 11v9M5.5 20v-6a2 2 0 0 1 4 0v6M14.5 20v-6a2 2 0 0 1 4 0v6"/>`),

  // Watch, fire and healing
  scutum: svg(`<path d="M7 3h10c1.5 6 1.5 12 0 18H7C5.5 15 5.5 9 7 3Z" ${F}/><circle cx="12" cy="12" r="2.2"/><path d="M12 5.5v4.3M12 14.2v4.3M8 7l2 3M16 7l-2 3M8 17l2-3M16 17l-2-3"/>`),
  castra: svg(`<path d="M3 20V7h5v4h8V7h5v13Z" ${F}/><path d="M3 20V5h1.7v2h1.6V5H8v6h8V5h1.7v2h1.6V5H21v15M2 20h20M9.5 20v-3.5a2.5 2.5 0 0 1 5 0V20"/>`),
  prison: svg(`<path d="M4 20V11a8 8 0 0 1 16 0v9Z" ${F}/><path d="M3 20h18M8 20V5M12 20V3.5M16 20V5M4.5 13h15"/>`),
  swords: svg('<path d="M4 3l11.5 11.5M20 3L8.5 14.5M12.5 17l5-5M11.5 17l-5-5M15.5 15l4 4M8.5 15l-4 4"/><circle cx="20" cy="19.7" r="1"/><circle cx="4" cy="19.7" r="1"/>'),
  bucket: svg(`<path d="M5 10h14l-2 11H7Z" ${F}/><path d="M5 10a7 7 0 0 1 14 0M4 10h16M6 15h12"/>`),
  'watch-barracks': svg(`<path d="M3 20v-8h18v8Z" ${F}/><path d="M2 20h20M2.5 12L6 8.5M21.5 12L18 8.5M2.5 12h19M6 20v-3a1.5 1.5 0 0 1 3 0v3M15 20v-3a1.5 1.5 0 0 1 3 0v3"/><path d="M12 2.5c1.5 2 2.8 3 2.8 4.7a2.8 2.8 0 0 1-5.6 0c0-1.4 1.3-2.2 2.8-4.7Z"/>`),
  siphon: svg(`<path d="M4 13h5v7H4ZM15 13h5v7h-5Z" ${F}/><path d="M12 13V4M4 7l16-1.5M6.5 7v6M17.5 6v7M2.5 20h19M9 17h6M12 4c2-2 5-2 7-1"/>`),
  asclepius: svg('<path d="M12 2.5V21.5" stroke-width="2.2"/><path d="M15.5 5.5c-1-1.5-5-1.3-6.5.5s1 3 3 3.5 4.5 1.5 3.5 3.5-6.5 1-6 3.5 4.5 1.5 5 3"/><circle cx="16" cy="5.8" r="0.9" fill="currentColor"/>'),
  valetudinarium: svg(`<path d="M4 20V10h16v10Z" ${F}/><path d="M2.5 20h19M3 10l9-6 9 6H3M6 20V10M18 20V10M12 12v6M9 15h6"/>`),
  tomb: svg(`<path d="M3 20v-9l5-4 5 4v9Z" ${F}/><path d="M2 20h20M3 20v-9l5-4 5 4v9M6.5 20v-5a1.5 1.5 0 0 1 3 0v5"/><path d="M18 17c-2.5-.8-2-8.5 0-13 2 4.5 2.5 12.2 0 13ZM18 17v3"/>`),

  // Learning and government
  'wax-tablet': svg(`<path d="M3 5h8v14H3ZM11 5h8v14h-8Z" ${F}/><path d="M3 5h16v14H3ZM11 5v14M5.5 9h3M5.5 12h3M5.5 15h2M13.5 9h3M13.5 12h2"/><path d="M22 7l-5.5 11" stroke-width="2.2"/>`),
  scroll: svg(`<path d="M6 6h12v12H6Z" ${F}/><path d="M6 4v16M18 4v16M6 6h12M6 18h12M9 9.5h6M9 12h6M9 14.5h4"/><path d="M4.5 4h3M16.5 4h3M4.5 20h3M16.5 20h3"/>`),
  owl: svg(`<path d="M6 4c2 1.5 10 1.5 12 0 1 3 1 6 .5 9-.6 4-3 7-6.5 7s-5.9-3-6.5-7C5 10 5 7 6 4Z" ${F}/><circle cx="9.3" cy="9.5" r="1.9"/><circle cx="14.7" cy="9.5" r="1.9"/><path d="M12 11l-1 2h2ZM9.5 16.5h5M10 20v1.5M14 20v1.5"/>`),
  'scroll-rack': svg('<path d="M3 4h18v16H3ZM3 12h18M12 4v16"/><circle cx="6" cy="9.7" r="1.5"/><circle cx="9.3" cy="9.7" r="1.5"/><circle cx="7.6" cy="6.9" r="1.5"/><circle cx="15" cy="9.7" r="1.5"/><circle cx="18.3" cy="9.7" r="1.5"/><circle cx="6" cy="17.7" r="1.5"/><circle cx="9.3" cy="17.7" r="1.5"/><circle cx="15" cy="17.7" r="1.5"/><circle cx="18.3" cy="17.7" r="1.5"/><circle cx="16.6" cy="14.9" r="1.5"/>'),
  curia: svg(`<path d="M6 17V9h12v8Z" ${F}/><path d="M5 9l7-5.5L19 9H5ZM6.5 9v8M17.5 9v8M10.5 17v-4.5h3V17M4.5 17h15M3 20h18M4.5 17L3 20M19.5 17l1.5 3"/>`),
  scales: svg(`<path d="M12 3v17M8 20.5h8M5 6.5h14"/><path d="M2.5 13.5L5 6.5l2.5 7a2.6 2.6 0 0 1-5 0ZM16.5 13.5l2.5-7 2.5 7a2.6 2.6 0 0 1-5 0Z" ${F}/>`),
  laurel: svg('<path d="M9.5 20C5 18.5 3 14.5 3.5 9.5M14.5 20c4.5-1.5 6.5-5.5 6-10.5M9.5 20h5"/><path d="M3.5 9.5C3 7 4 5 6 3.5 7 6 6 8.5 3.5 9.5ZM4 14c2.5.3 4-1 4.5-3.5C6 10 4.3 11.5 4 14ZM6.5 17.8c2.3-.3 3.5-1.8 3.3-4.3-2.3.2-3.6 1.8-3.3 4.3ZM20.5 9.5C21 7 20 5 18 3.5 17 6 18 8.5 20.5 9.5ZM20 14c-2.5.3-4-1-4.5-3.5 2.5-.5 4.2 1 4.5 3.5ZM17.5 17.8c-2.3-.3-3.5-1.8-3.3-4.3 2.3.2 3.6 1.8 3.3 4.3Z" stroke-width="1.4"/>'),
  'triumphal-arch': svg(`<path d="M3 20V5h18v15h-6v-6a3 3 0 0 0-6 0v6Z" ${F}/><path d="M2 20h20M3 20V5h18v15M2 5h20M3 9h18M9 20v-6a3 3 0 0 1 6 0v6M5.5 12v5M18.5 12v5"/>`),

  // Temples, games and the arts
  temple: svg(`<path d="M3 9l9-6 9 6Z" ${F}/><path d="M3 9l9-6 9 6H3ZM5 9v8.5M9.7 9v8.5M14.3 9v8.5M19 9v8.5M3.5 17.5h17M2.5 20.5h19"/>`),
  archive: svg(`<path d="M3 20V8h18v12Z" ${F}/><path d="M2 20h20M3 20V5h18v15M3 8.5h18M3 14h18M6 14v-1.5a1.5 1.5 0 0 1 3 0V14M10.5 14v-1.5a1.5 1.5 0 0 1 3 0V14M15 14v-1.5a1.5 1.5 0 0 1 3 0V14M10 20v-2a2 2 0 0 1 4 0v2" stroke-width="1.5"/>`),
  amphitheatre: svg(`<path d="M2.5 20V9c0-2.5 4-4.5 9.5-4.5 3 0 5 .6 6.5 1.5l3 5.5V20Z" ${F}/><path d="M2 20h20M2.5 20V9c0-2.5 4-4.5 9.5-4.5 3 0 5 .6 6.5 1.5v5.5h3V20M2.5 9.5c5-1.5 11-1.5 16 0M2.5 14.5h19"/><path d="M5.5 20v-1.5a1.3 1.3 0 0 1 2.6 0V20M10.7 20v-1.5a1.3 1.3 0 0 1 2.6 0V20M16 20v-1.5a1.3 1.3 0 0 1 2.6 0V20M6 12.5v-.5M10 12v-.5M14 12v-.5" stroke-width="1.5"/>`),
  bust: svg(`<path d="M8.5 13.5C7 12 6.8 9.5 7.3 7.5 8 4.7 10 3.5 12 3.5s4 1.2 4.7 4c.5 2 .3 4.5-1.2 6 .3 1.5 2 2 3 3H5.5c1-1 2.7-1.5 3-3Z" ${F}/><path d="M9.5 16.5v2h5v-2M7.5 21h9M9.5 18.5L7.5 21M14.5 18.5l2 2.5M10 9h.01M14 9h.01M10.7 12h2.6"/>`),
  'theatre-mask': svg(`<path d="M5 4c4.5 1.5 9.5 1.5 14 0 .8 7-1 16-7 17C6 20 4.2 11 5 4Z" ${F}/><path d="M8 9.5c.8-.9 2-.9 2.8 0M13.2 9.5c.8-.9 2-.9 2.8 0M8.5 13.5h7c-.5 2.5-1.7 4-3.5 4s-3-1.5-3.5-4Z"/>`),
  lyre: svg('<path d="M8 21h8M12 21v-3M7 13c0 3.5 2 5 5 5s5-1.5 5-5c0-3 1.5-4 1.5-7 0-1.7-1-2.5-2.3-2.5M7 13c0-3-1.5-4-1.5-7 0-1.7 1-2.5 2.3-2.5M5.5 7h13M10 7v8M12 7v8M14 7v8"/>'),
  statue: svg(`<circle cx="12" cy="4.5" r="1.8"/><path d="M9.5 16V9.5c0-1.5 1-2.2 2.5-2.2s2.5.7 2.5 2.2V16Z" ${F}/><path d="M9.5 16V9.5c0-1.5 1-2.2 2.5-2.2s2.5.7 2.5 2.2V16M14.5 9l3.5-4M7 16h10v5H7ZM5 21h14M10 10l3.5 4"/>`),

  // Water's edge
  galley: svg(`<path d="M2 14h17c1.5 0 2.5-1.5 2.5-3.5C23 14 20.5 18 17 18H6c-2 0-3.5-1.5-4-4Z" ${F}/><path d="M11 14V3M6 5h10c-.8 2-.8 4 0 6H6c.8-2 .8-4 0-6ZM6 18l-1.5 3M10 18l-1.5 3M14 18l-1.5 3"/>`),
  amphora: svg(`<path d="M9.5 7C6 9 6 14 9.5 18l1.5 3h2l1.5-3C18 14 18 9 14.5 7Z" ${F}/><path d="M9.5 3h5M10 3v4M14 3v4M10 4.5C6.5 4.5 6 7 7.3 10M14 4.5c3.5 0 4 2.5 2.7 5.5M8 12h8"/>`),
};
