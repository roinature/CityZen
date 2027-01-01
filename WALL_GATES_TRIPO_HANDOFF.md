# City wall gates: Tripo MCP handoff

## Goal

Generate **three town gates** with the Tripo Studio MCP. Three wall sets in CityZen came without a gate, so a road
through those walls passes under a flat strip of wall instead.

| # | Gate | Used by | Save as (in `~/Downloads/walls`) |
| --- | --- | --- | --- |
| 1 | Sandstone | `age-of-pyramids`, `imperial-ethiopia` | `sandstone gate 3d model.glb` |
| 2 | Red-tiled stone | `ming-china`, `edo-japan`, `tibetan-plateau` | `tiled gate 3d model.glb` |
| 3 | Plain stone | `maya-aztec-inca` | `plain stone gate 3d model.glb` |

Nothing else is needed. Do not make walls, towers, a Viking gate or a new medieval wall.

## Before you spend anything

Generation costs Tripo credits, and the MCP can neither read the balance nor cap spending. **Tell the user the estimate
and get a yes before the first submission.**

- Estimate per gate: 20 (HD v3.1 from text) + 10 (2K texture) + 5 (PBR) = **35 credits**, so about **105 for all three**.
  These are Tripo's reference prices, not a quote.
- Allow **one retry per gate** (210 credits at most). Ask again before going past that.
- Exporting costs no credits but needs a plan that can export HD v3.1. The reference rules limit Basic to v2.5.

## Reference pictures

All in `docs/wall-gates/`. Look at them before judging a result. They are for you: the prompts below do not upload them.

| Picture | Shows |
| --- | --- |
| `target-rome-in-game.jpg` | **The result to aim for**: the finished Roman gate in the game |
| `sandstone-in-game.jpg`, `tiled-in-game.jpg`, `plain-stone-in-game.jpg` | Each wall in the game, with the flat opening to replace. Match these colours |
| `sandstone-wall.jpg`, `tiled-wall.jpg`, `plain-stone-wall.jpg` | Each source wall close up (these renders are darker than the game) |

Do not pass a wall picture to `tripo_image_to_model`: it has no prompt field, so it would make another wall.

## Critical rule: the shape

Earlier gates were hard to fit because of their shape, not their looks. Every gate must be:

- one free-standing, straight block with flat ends, the same on the left and right, and finished on front and back;
- open right through, with a **wide** passage in the middle, modelled inside too;
- **without** doors, portcullis, floor, steps, ground, side walls, angled wings or separate props.

| Share of the gate's total width | Aim for | Accepted |
| --- | --- | --- |
| Opening width | 0.41 | 0.25 to 0.55 |
| Clear height near the sides of the opening | 0.25 or more | at least 0.20 |
| Total height | 0.60 | 0.48 to 0.80 |
| Depth | 0.25 | 0.14 to 0.40 |

## Generate

Work on one gate at a time: submit, wait, judge, then start the next. Call `tripo_text_to_model` with:

```json
{
  "idempotency_key": "cityzen-gate-sandstone-1",
  "family": "hd",
  "model_version": "v3.1-20260211",
  "texture": true,
  "texture_quality": "standard",
  "pbr": true,
  "delight": true,
  "prompt_text": "<the gate's prompt>",
  "negative_prompt": "<the shared negative prompt>"
}
```

Keys: `cityzen-gate-sandstone-1`, `cityzen-gate-tiled-1`, `cityzen-gate-plain-stone-1`. End a deliberate retry in `-2`.
Leave out `face_limit` and `auto_face_limit`; the game's importer reduces the triangles itself.

### Shared negative prompt

> door, doors, door leaves, portcullis, bars, grille, blocked opening, floor, floor slab, ground, base plate, steps, stairs, road, side walls, angled wings, curved wall, courtyard, people, plants, flags, banners, lanterns, statues, writing, letters

### 1. Sandstone gate

> A single free-standing ancient town gate, a straight rectangular block of masonry with flat ends, perfectly symmetrical, identical on front and back. One very wide open archway runs straight through the middle, about two fifths of the total width, completely empty, see-through from front to back, with smooth inner walls and a plain vaulted ceiling. Total height about three fifths of the width, depth about a quarter of the width. Warm light sandy-yellow plaster over a low base of small sandstone bricks, a thin moulded cornice, and a row of chunky rounded merlons along the top. Plain and weathered, North African desert style. Realistic game building, standing directly on the ground with nothing under the archway.

### 2. Red-tiled gate

> A single free-standing old East Asian town gate, a straight rectangular block of masonry with flat ends, perfectly symmetrical, identical on front and back. One very wide open archway runs straight through the middle, about two fifths of the total width, completely empty, see-through from front to back, with stone inner walls and a plain vaulted ceiling. Total height about three fifths of the width, depth about a quarter of the width. Walls of large rounded tan and light brown fieldstones with dark joints, topped by one low, simple gabled roof of red-orange barrel tiles that overhangs only slightly. No upper storey and no columns. Realistic game building, standing directly on the ground with nothing under the archway.

### 3. Plain stone gate

> A single free-standing ancient Mesoamerican and Andean town gate, a straight rectangular block of masonry with flat ends, perfectly symmetrical, identical on front and back. One very wide open trapezoidal passage runs straight through the middle, slightly narrower at the top under a massive flat stone lintel, about two fifths of the total width, completely empty, see-through from front to back, with stone inner walls. Total height about three fifths of the width, depth about a quarter of the width. Close-fitted rectangular blocks of weathered grey-brown stone with a little moss, and a plain flat projecting coping along the top. No carvings. Realistic game building, standing directly on the ground with nothing in the passage.

## Wait, judge and export

1. Poll `tripo_get_model_task(task_id)`, with pauses, until `success`, `fail`, `expire` or `cancel`. `submit` means it is
   still running. If a submission's outcome is unknown, use `tripo_get_model_task_by_idempotency_key` with
   `creation_tool: "tripo_text_to_model"` and the same key. Do not submit again under a new key.
2. Call `tripo_get_model_asset` with the ID in `task.model_ids` and look at the preview. Retry now if it plainly breaks
   the shape rule or looks nothing like its wall. If only the colour is off, `tripo_texture_model` is cheaper than a
   new model, but it also costs credits and counts as the retry.
3. Call `tripo_export_model` with `source_model_id`, `format: "glb"`, `texture_size: 2048`, a `name`, and its own key,
   such as `cityzen-gate-sandstone-1-export`. Leave out `texture_packaging`.
4. Poll that task, pass `task.export_id` to `tripo_get_model_export`, and download the file to a new, empty temporary
   folder. Never write signed links to logs or files.

## Convert and check

The importer cannot read Meshopt-compressed files or WebP pictures, which Tripo exports may use. Convert every download:

```sh
npx --yes @gltf-transform/cli@4 dequantize raw.glb mid.glb --vertex-layout separate
npx --yes @gltf-transform/cli@4 png mid.glb gate.glb --formats "*" --vertex-layout separate
```

Then, from the repo root:

```sh
node scripts/check-wall-gate.mjs <folder>/gate.glb
```

It checks the file format and the proportions above, and must end with `Usable.` One exception: if `one piece` is the
only failure, keep the model, since the importer joins parts.

It cannot judge looks. Also view the GLB from the front, back and above, and confirm that:

- the back is finished and the passage has inner walls and a ceiling;
- there are no holes, loose bits or stretched texture;
- the stone, colour and top match the wall in the game picture.

If it passes, save `gate.glb` in `~/Downloads/walls` under the name in the first table. Do not overwrite the files
already there. Retry a failed gate once, rewording the prompt to target what went wrong (for example, start with the
opening's width if it came out narrow).

**Report back** with each gate's task ID, model ID, file path, checker output, and number of generations used. If a gate
still fails after its retry, say what is wrong and stop.

## Fit the gates into the game

Do this only if the user wants the gates wired in as well.

1. In `scripts/lib/tripoWalls.mjs`, add each file to `TRIPO_WALLS`. Add `angle: Math.PI / 2` if the checker says it runs
   along z:

   ```js
   { id: 'sandstone-gate', file: 'sandstone gate 3d model.glb', triangles: 8000, seams: 40 },
   ```

2. Add a `gate` to the matching entry in `WALL_KITS`. Starting values for a gate with the proportions aimed for:

   ```js
   gate: { part: 'sandstone-gate', opening: .23, across: 2.05, along: 2.2, height: 2.1, depth: 2 },
   ```

   These are game cells per unit of the model's length. With `half` as half the opening's width, start from
   `opening = half + .025` and `across = .42 / half`. The finished gate should be 1.2 to 1.4 cells high (the towers are
   about 0.98) and about 0.5 deep, with an opening at least 0.84 wide and more than 0.46 high at its sides.
   The side with the better face must point to +z, which is out of town.
3. Run `node scripts/build-wall-kits.mjs ~/Downloads/walls`. It rebuilds all 14 kits.
4. Run `node --experimental-transform-types --no-warnings --test client/tests/cityWalls.test.ts`. It already covers all
   14 packs, and checks a gate wherever a kit has one.
5. With the dev server on `localhost:5173`, run `node scripts/check-city-walls.mjs <pack>` for all six packs and look at the
   `gate`, `walker`, `avenue` and `town` pictures it writes to `/tmp/cityzen-walls-<pack>-*.png`. Roads wider than one cell
   keep the flat strip of wall; that is intended.
6. Add the new models to "Supplied city walls" in each pack's `README.md`, and repack:
   `node --experimental-transform-types --no-warnings scripts/pack-dlc.mjs dlc/<pack>`.
7. Do not commit unless asked. The working tree may also hold unrelated changes.
