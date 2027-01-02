import type { GalleryModel } from './ModelGalleryCatalog.js';
import { BOB_SOURCES } from './bobSources.js';

/** What comes before the name in the id of a packed cart, and of a `dlc/` folder mounted by the dev server. */
const PACKED = 'cityzen-culture-';
const DEV = 'dev-';
/** The `dlc/` folder of each cart in this repository, by cart id without its prefix. */
const DLC_FOLDERS: Readonly<Record<string, string>> = {
  ...Object.fromEntries([
    'abyssal-reef', 'age-of-pyramids', 'ancient-greece', 'ancient-india', 'art-deco-1920s', 'before-the-kings', 'cyberpunk-2099',
    'early-israel-1933-1950', 'edo-japan', 'hasmonean-crossroads', 'imperial-ethiopia', 'islamic-golden-age', 'kingdom-of-israel',
    'maya-aztec-inca', 'medieval-europe', 'ming-china', 'modern-extras', 'occupied-europe', 'polynesian-island', 'second-temple-days', 'tibetan-plateau', 'viking-norse', 'wild-west', 'ww2-times',
  ].map(name => [name, name])),
  'imperial-rome': 'roman-times',
};

function dlcFolder(cartId: string): string | undefined {
  if (cartId.startsWith(DEV)) return `dlc/${cartId.slice(DEV.length)}`;
  const name = cartId.startsWith(PACKED) ? cartId.slice(PACKED.length) : '';
  return Object.hasOwn(DLC_FOLDERS, name) ? `dlc/${DLC_FOLDERS[name]}` : undefined;
}

/**
 * The file to open for a gallery model, from the repository root: its GLB, or the script or code that builds it.
 * For a cart that is not in this repository, the path inside the cart.
 */
export function modelPath(model: GalleryModel): string | undefined {
  if (model.file) return `client/public/${model.file}`;
  if (model.dlcId) {
    const inCart = model.dlcFile?.replace(/^(\.?\/)+/, '');
    const folder = dlcFolder(model.dlcId);
    return inCart && folder ? `${folder}/${inCart}` : inCart;
  }
  return BOB_SOURCES[model.id]?.pipe ?? model.source;
}

/** The GLB the game loads for a base game model, even when the gallery shows it through game code. */
export function modelGlb(model: GalleryModel): string | undefined {
  if (model.file) return `client/public/${model.file}`;
  return !model.dlcId && model.source?.endsWith('.glb') ? model.source : undefined;
}

/** How a prompt says where a DLC model comes from. */
export function dlcSource(model: GalleryModel): string {
  const path = modelPath(model);
  if (!path) return `It comes from the DLC cart "${model.dlcId}", not from the game's own files. Find that cart's source first, in \`dlc/\`, with the model's GLB and any script it is made from, and pack the cart again after the change; ask me where it is if it is not in the repository.`;
  const folder = dlcFolder(model.dlcId!);
  return folder
    ? `It comes from the DLC cart "${model.dlcId}", not from the game's own files. Its GLB is \`${path}\`. Look beside it, and in \`scripts/\`, for a script it is made from, and pack the cart again from \`${folder}/\` after the change.`
    : `It comes from the DLC cart "${model.dlcId}", not from the game's own files. Inside the cart its file is \`${path}\`. Find that cart's source first, in \`dlc/\`, with any script the model is made from, and pack the cart again after the change; ask me where it is if it is not in the repository.`;
}
