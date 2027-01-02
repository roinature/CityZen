/** For the page of a check script: module code that has the Modern Extras models load from the dev server's `dlc/`. */
export const MOUNT_EXTRAS = `
    import { registerExtraModel } from '/src/world/ExtraModels.ts';
    const extrasBase = '/__dev_dlc/modern-extras/', { extras } = await (await fetch(extrasBase + 'pack.json')).json();
    for (const spec of Object.values(extras).flat()) registerExtraModel(spec.id, 'dev-modern-extras', extrasBase + spec.file);
`;
