import type { GalleryModel } from './ModelGalleryCatalog.js';
import { measuredLines, type ModelStats } from './bobPrompt.js';
import { BOB_SOURCES } from './bobSources.js';
import { FORMA_SOURCES } from './formaSources.js';

/** Triangle limits of Tripo's low-poly tools. */
const MIN_FACES = 500;
const MAX_FACES = 20000;

/** A prompt for a coding agent, asking it to improve one gallery model with Tripo Studio. */
export function tripoPrompt(model: GalleryModel, stats?: ModelStats): string {
  const file = model.file && `client/public/${model.file}`;
  const folder = file?.slice(0, file.lastIndexOf('/'));
  const script = model.dlcId ? undefined : FORMA_SOURCES[model.id]?.source ?? BOB_SOURCES[model.id]?.pipe;
  const source = file
    ? [
      `The game loads it from \`${file}\`. Read the README and ATTRIBUTION in \`${folder}/\`, if there are any, and search the code for "${model.file}" to see how the game uses it.`,
      'Work on a copy outside the repository. Replace the GLB at the same path only once I agree the new one is better.',
    ]
    : model.dlcId
      ? [`It comes from the DLC cart "${model.dlcId}", not from the game's own files. Find that cart's source first, in \`dlc/\`, and pack the cart again after the change; ask me where it is if it is not in the repository.`]
      : [
        `It has no GLB file of its own in the gallery catalog. Find the entry with id "${model.id}" in \`client/src/ui/ModelGalleryCatalog.ts\` and follow it to the code that loads or builds the model.`,
        'Do not replace the current model or change how the game loads it until I agree the new one is better.',
      ];
  const scripted = script
    ? [`It is made from an editable script, \`${script}\`. A Tripo mesh would replace that script, so first tell me why Tripo would beat improving it, and wait for my answer.`]
    : [];
  const moving = stats && (stats.skinned || stats.animations.length)
    ? ['This model has a skeleton or animations, which a new mesh would lose. Prefer new textures on the current mesh. If it needs a new mesh, tell me how you would rig it and keep every clip name the code plays, and wait for my answer.']
    : [];
  const faces = stats
    ? `Aim for about ${Math.min(MAX_FACES, Math.max(MIN_FACES, Math.round(stats.triangles)))} triangles (Tripo's low-poly tools make ${MIN_FACES} to ${MAX_FACES}), and pass that as \`face_limit\`.`
    : 'Measure the current triangle count and pass a similar one as `face_limit`.';

  return [
    `Use Tripo Studio to improve the "${model.name}" model in CityZen (${model.category}, gallery id "${model.id}").`,
    `What it is: ${model.description}`,
    '',
    'Use the connected Tripo MCP tools (`tripo_*`) and the tripo-studio-mcp skill, if it is installed. If the tools are missing, stop and tell me.',
    ...source,
    ...scripted,
    ...moving,
    ...measuredLines(stats, !!file),
    '',
    'First render the current model from the front, side, back and above, and list its three to five weakest points. Then recommend one route:',
    '- Shape is fine, surface is weak: import the GLB (`tripo_create_model_upload_grant`, upload, `tripo_import_model`) and give it new textures with `tripo_texture_model`.',
    '- Shape is weak: make a new model with `tripo_image_to_model` from a clear reference image, or `tripo_multiview_to_model` from several views. Use `tripo_text_to_model` only if there is no good image.',
    'Tripo work costs credits. Before the first paid step, tell me the route and the estimated credits, and wait for my go-ahead. Ask again before any retry or extra step beyond that estimate.',
    '',
    'Working with Tripo:',
    '- Describe one object alone, with no ground, base or background: its shape, materials, colours and style, matched to the models around it in the game.',
    `- ${faces} For more detail, make an HD model and reduce it with \`tripo_smart_low_poly_model\` and \`do_bake\`; that tool does not accept Smart Mesh models.`,
    '- Turn on `delight` when making textures, because the game does its own lighting.',
    '- Submit one task at a time and wait for it to finish. Reuse the same idempotency key if you must recover a task, so I do not pay twice.',
    '- Look at the preview before you export. Reject melted details, garbled lettering, fused parts and holes.',
    '- Export as GLB with 1024 textures, or 512 for a small prop. The file may use EXT_meshopt_compression: check that the loader the game uses for this model can read it, and otherwise decompress the file first.',
    '- Tripo does not keep real-world size, and its pivot is at the bottom centre. Correct the scale, origin and facing direction in the GLB, not in the game code.',
    'Keep:',
    '- it recognisably the same object, in the style of the models around it;',
    '- the same scale, origin, ground level and facing direction, and about the same footprint;',
    '- the node and material names that the code relies on, and any separately moving part. Tripo will not keep these for you: restore them, or stop and tell me;',
    '- a triangle count and file size suited to a real-time city that may show many copies.',
    'Record in the ATTRIBUTION or README that the model was made with Tripo, with the prompt or reference image used, and keep the credits and licence notes for any third-party original accurate.',
    'Show me before and after renders from the same angles, with triangle counts and file sizes, and check the result in the model gallery. If the new version is not clearly better, say so and leave the old one.',
  ].join('\n');
}
