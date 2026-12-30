import type { GalleryModel } from './ModelGalleryCatalog.js';
import { BOB_SOURCES } from './bobSources.js';

/** What the gallery measured on the loaded model. */
export interface ModelStats {
  /** Width (X), height (Y) and depth (Z), in the model's own units. */
  size: [number, number, number];
  triangles: number;
  materials: string[];
  nodes: string[];
  animations: string[];
  skinned: boolean;
}

const MAX_NAMES = 40;

function names(list: string[]): string {
  if (!list.length) return 'none named';
  const extra = list.length - MAX_NAMES;
  return list.slice(0, MAX_NAMES).join(', ') + (extra > 0 ? `, and ${extra} more` : '');
}

/** What was measured on the model, as prompt lines. */
export function measuredLines(stats: ModelStats | undefined, inMetres: boolean): string[] {
  if (!stats) return [];
  return [
    '',
    `Current model, as loaded in the gallery${inMetres ? '' : ' (game units, not necessarily metres)'}:`,
    `- Size (X width, Y height, Z depth): ${stats.size.map(value => Number(value.toFixed(3))).join(' x ')}`,
    `- Triangles: ${stats.triangles}`,
    `- Materials: ${names(stats.materials)}`,
    `- Named nodes: ${names(stats.nodes)}`,
    ...(stats.animations.length ? [`- Animations: ${names(stats.animations)}`] : []),
    ...(stats.skinned ? ['- It has a skinned skeleton.'] : []),
  ];
}

/** A prompt for a coding agent, asking it to improve one gallery model with Bob. */
export function bobPrompt(model: GalleryModel, stats?: ModelStats): string {
  const file = model.file && `client/public/${model.file}`;
  const folder = file?.slice(0, file.lastIndexOf('/'));
  const bob = model.dlcId ? undefined : BOB_SOURCES[model.id];
  const rebuild = bob?.build
    ? `then rebuild with \`${bob.build}\``
    : 'then update what the game loads from it, as its notes or the code describe';
  const source = bob
    ? [
      `It is already made with Bob. Its editable source is \`${bob.pipe}\`: improve that script instead of starting again, ${rebuild}.`,
      file
        ? `The game loads the result from \`${file}\`. Read the README and ATTRIBUTION in \`${folder}/\`, if there are any, and search the code for "${model.file}" to see how the game uses it.`
        : 'The game draws it from code, not from a GLB file. Do not edit generated files by hand, and check which other models use the same parts.',
      'Show me renders of the new version before you rebuild what the game loads.',
    ]
    : file
    ? [
      `The game loads it from \`${file}\`. Read the README, ATTRIBUTION and source files in \`${folder}/\` and the scripts that build it, if there are any. Search the code for "${model.file}" to see how the game uses it.`,
      'Save the editable Bob script as a .pipe file next to the GLB, and replace the GLB at the same path only once the new one is better.',
    ]
    : model.dlcId
      ? [`It comes from the DLC cart "${model.dlcId}", not from the game's own files. Find that cart's source first, in \`dlc/\`, with the model's GLB and any .pipe file or build script it is made from, and pack the cart again after the change; ask me where it is if it is not in the repository.`]
      : [
        `It has no GLB file: it is built in code. Find the entry with id "${model.id}" in \`client/src/ui/ModelGalleryCatalog.ts\` and follow it to the code that builds the geometry.`,
        'Show me renders of the Bob version before you replace the code-built one or change how the game loads it.',
      ];

  return [
    `Use Bob to improve the "${model.name}" model in CityZen (${model.category}, gallery id "${model.id}").`,
    `What it is: ${model.description}`,
    '',
    'If Bob is not installed, install it from github.com/bndrwe/bob. Run `bob spec` to learn the language.',
    ...source,
    ...measuredLines(stats, !!file),
    '',
    'Improve its silhouette, proportions, close-up detail and materials, while keeping it recognisably the same object.',
    'Keep:',
    '- the same scale, origin, ground level and facing direction, and about the same footprint;',
    '- the node and material names that the code relies on;',
    '- any animation, skeleton or separately moving part. If Bob cannot preserve one, stop and tell me.',
    '- a triangle count suited to a real-time city that may show many copies.',
    'Keep the credits and licence notes accurate, especially if the original is third-party work.',
    'Show me before and after renders, and check the result in the model gallery.',
  ].join('\n');
}
