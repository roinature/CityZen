import type { GalleryModel } from './ModelGalleryCatalog.js';
import { measuredLines, type ModelStats } from './bobPrompt.js';
import { FORMA_SOURCES } from './formaSources.js';

/** A prompt for a coding agent, asking it to improve one gallery model with Forma. */
export function formaPrompt(model: GalleryModel, stats?: ModelStats): string {
  const file = model.file && `client/public/${model.file}`;
  const folder = file?.slice(0, file.lastIndexOf('/'));
  const forma = model.dlcId ? undefined : FORMA_SOURCES[model.id];
  const usage = file
    ? `The game loads it from \`${file}\`. Read the README and ATTRIBUTION in \`${folder}/\`, if there are any, and search the code for "${model.file}" to see how the game uses it.`
    : `Find the entry with id "${model.id}" in \`client/src/ui/ModelGalleryCatalog.ts\` and follow it to the code that loads or builds the model.`;
  const remake = 'It has no Forma source yet. The installed Forma cannot open GLB files, so this is a remake from a new script, not an edit: measure the current model and look at it from several sides first.';
  const source = forma
    ? [
      forma.generated
        ? `It is already made with Forma. Edit the Forma script inside \`${forma.source}\`, not \`${forma.generated}\`, which the build overwrites.`
        : `It is already made with Forma. Its editable source is \`${forma.source}\`: improve that script instead of starting again.`,
      usage,
      `\`${forma.build}\` rebuilds the GLB, the preview and the checks in place. Work on a copy outside the repository until I have seen the renders. Change a check in the build script only when the new design calls for it, and tell me which.`,
    ]
    : model.dlcId
      ? [
        `It comes from the DLC cart "${model.dlcId}", not from the game's own files. Find that cart's source first, in \`dlc/\`, with the model's GLB and any script it is made from, and pack the cart again after the change; ask me where it is if it is not in the repository.`,
        remake,
      ]
      : [
        usage,
        remake,
        'Look for an existing source first, such as a Bob .pipe file or a build script. If there is one, tell me why a Forma remake would beat improving that.',
        file
          ? 'Save the new .forma script next to the GLB, with a build script modelled on `scripts/build-fire-hydrant.mjs`. Replace the GLB at the same path only once I agree the new one is better.'
          : 'Do not replace the current model or change how the game loads it until I agree the new one is better.',
      ];
  const moving = stats && (stats.skinned || stats.animations.length)
    ? ['This model has a skeleton or animations, which Forma cannot make. Do not replace it: tell me which rigid parts, if any, are worth remaking, and stop there.']
    : [];

  return [
    `Use Forma to improve the "${model.name}" model in CityZen (${model.category}, gallery id "${model.id}").`,
    `What it is: ${model.description}`,
    '',
    'Forma is the `forma-3d` package, already in this repository\'s dev dependencies (run `npm install` if it is missing). Run `npx forma spec` for the language, `npx forma spec --topic deform` (or curves, uv, scene) for more, and read `node_modules/forma-3d/SKILL.md`.',
    ...source,
    ...moving,
    ...measuredLines(stats, !!file),
    '',
    'First render the current model and list its three to five weakest points, seen from the street and from above. Fix those, in this order: silhouette and proportions, then secondary shapes, then small detail.',
    'Working with Forma:',
    '- It is best at hard-surface solids. If this is a plant, an animal, a person or cloth, or depends on image textures, say so and stop: another tool will do better.',
    '- Scripts are in metres and Z-up; the GLB is Y-up. Forma front (-Y) becomes +Z in the game, so check the facing direction in the GLB.',
    '- Give each colour its own named part, with `mat(name, color=, metallic=, roughness=)`. Start helper shapes with `_` to keep them out of the export.',
    '- Bevel the edges that catch light, with one segment on small parts. Use `smooth()` on round shapes, and lower `segs` where nobody will notice.',
    '- Evaluate in strict mode. Every part must be watertight, with no non-manifold edges, and parts must touch what holds them up.',
    '- Export and render the whole scene with `exportSceneBytes()` and `exportScenePngBytes()`, as the build scripts do. The 0.4.4 command line renders only the last part.',
    '- Its preview is a plain studio view. Judge materials and lighting in the model gallery.',
    'Keep:',
    '- it recognisably the same object, in the style of the models around it;',
    '- the same scale, origin, ground level and facing direction, and about the same footprint;',
    '- the node and material names that the code relies on, and any separately moving part;',
    '- a triangle count suited to a real-time city that may show many copies. Say what each added group of triangles buys.',
    'Keep the credits and licence notes accurate, especially if the original is third-party work.',
    'Show me before and after renders from the same angles, with triangle counts, and check the result in the model gallery. If the new version is not clearly better, say so and leave the old one.',
  ].join('\n');
}
