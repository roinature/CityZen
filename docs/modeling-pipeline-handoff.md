# Image-to-prop modelling pipeline: handoff

Status as of 2026-12-11. This covers how to use [img2threejs](https://github.com/img2threejs/img2threejs) (v2.0.1, Apache-2.0) to turn a reference photo into a CityZen street prop, what was proven on one prop (a bus stop), and what is still manual. The pipeline is not yet integrated into the repo as a repeatable command. Nothing from this work is committed.

## Where it fits

CityZen props today are GLBs under `client/public/models/<name>/`, authored with Forma (`scripts/build-*.mjs`), loaded by a `client/src/world/<Name>.ts` instancer and listed in `client/src/ui/ModelGalleryCatalog.ts`. img2threejs is an alternative authoring route for hard-surface props when you have a photo instead of a Forma source.

- **Good for:** street furniture and small landmarks (shelters, kiosks, bollards, mailboxes, fountains).
- **Poor for:** buildings (Pascal pipeline), vehicles and people (imported GLBs). Characters come out stylised, and a single photo cannot show hidden sides, so the rear and underside are inferred.
- **Output is code, not a mesh.** The skill writes a `THREE.Group` factory plus a JSON spec. A GLB only exists because we added a bake step (below).

## The pipeline as it was run

Skill installed with `npx --yes img2threejs@latest install` (it links into `~/.claude/skills`, `~/.codex/skills`, `~/.hermes/skills`, `~/.config/opencode/skills`). Claude Code must be restarted to see `/img2threejs`. Needs Node, Python 3.10+, and the skill's scripts under `~/.claude/skills/img2threejs/forge/`.

1. **Reference photo.** One clear, front-on or three-quarter view, plain background if possible. Record author and licence (see Licensing).
2. **Intake.** `probe_image.py`, `check_reference_admission.py`, then `new_pre_spec_assessment.py` (fill in object class, complexity, detail inventory of at least the target count).
3. **Spec.** `new_sculpt_spec.py` makes a starter. We authored the real component tree with a Python script that deep-copies the root and overrides fields (positions, dimensions, materials, `colorMaterialRecipe`, `attachment` contracts, `featureReviewTargets`, `detailInventory` with `kind` and `mapsTo`).
4. **Material evidence.** Crop each material from the photo (`sips -c`), run `extract_pbr_evidence.py --spec ... --in-place`. Strict validation needs `referencePbr` per material with confidence at least 0.7.
5. **Validate.** `validate_sculpt_spec.py --strict-quality` must print PASS before the generator will write code.
6. **Eight passes.** For each of blockout, structural-pass, form-refinement, material-pass, surface-pass, lighting-pass, interaction-pass, optimization-pass: generate the factory with `generate_threejs_factory.py --pass-id <pass> --force`, render in a browser (front, two orbit views, a grazing view, and for blockout an unlit map-stripped view), run `diagnose_render.py`, build a side-by-side with `make_comparison_sheet.py`, look at it, then record the review with `append_review.py` and `orchestrate_passes.py sync`.
7. **Bake to GLB** (our addition, not part of the skill). A page imports the factory, waits for async textures, copies the tree into plain `MeshStandardMaterial`s, exports with `GLTFExporter`, and POSTs the bytes to a tiny local server.
8. **Wire into the game.** GLB folder with README, `ATTRIBUTION.txt`, `validation.json`, previews; a `BusStops.ts`-style loader copied from `TrashBins.ts`; placement in `StreetFurniture.ts`; a gallery catalog row; a browser check modelled on `scripts/check-trash-bin.mjs`.

The pass reviews are judged by the agent looking at the comparison sheet. Pixel diffs against a photo are advisory only: silhouette overlap was about 0.10 even for a good match because of framing and background.

## What is not automated

These are the gaps to close to make this a repeatable CityZen workflow.

- **No wrapper command.** The per-pass capture/diagnose/review loop was a pair of throwaway shell scripts (`run_pass.sh`, `review.sh`), a spec-authoring Python script and a material-fix script. They were deleted from the working tree during cleanup and live in git history in commit `ba4608d` on `feat/region-streaming` under `img2threejs-busstop/`. A proper `scripts/` entry would bundle: generate, esbuild bundle, headless capture, tier-1 diagnostics, comparison sheet.
- **No `npm run models:<prop>`.** Existing props have one; the bake here is a manual browser step (`img2threejs-busstop/README.md`). A headless version would drive `playwright-core` (the repo has no `playwright` dependency; we borrowed the one bundled with `playwright-cli`).
- **Spec authoring is hand-written Python per prop.** Nothing generalises the component-tree builder.
- **The tool's own checklist did not close.** After the last pass, `forge/state.py mark ...` calls for the final pass ran but `next.py` still listed steps pending. Cause unknown. The seven earlier passes recorded fine; the part-coverage gate passed with 0 errors.
- **Review effort is large.** Eight passes with a comparison-sheet review each took roughly 150 tool calls for one prop. A reduced flow (blockout, material, lighting, final) would need a decision on which gates may be skipped; the tool allows skipping only with a written reason.

## Gotchas learned

- A component's `transform.scale` overrides its `dimensions`. Leave `scale` out.
- Every node renders. There is no empty group primitive, so each parent must be a real part (we made the root the pavement slab and dropped it at bake time).
- Child positions are parent-relative; convert from world coordinates.
- Components classed `surface-relief` do not render as geometry. Use `assembled-solid` for thin panes.
- Texture maps load after the first frame. A one-shot render shows grey; render in a loop and wait (about 120 frames) before capturing or baking.
- Regenerating the starter spec wipes `referencePbr` and review history. Edit the spec in place after the first review, or re-run extraction.
- Extracted photo-crop albedo smears across thin parts and the dominant colour can be wrong (a teal roof came out brown). For flat paint use solid authored colours; use a crop only for patterned finishes (the frosted frit glass).
- The generator also reads `referencePbr.maps`, not just `albedo.map`, so stripping only the latter does nothing.
- For GLB export set `texture.flipY = true` and `userData.mimeType = 'image/jpeg'`; with `flipY = false` the texture exports upside down.
- Static serving needs http. `file://` is blocked in `playwright-cli`; start a server as a background task, not a detached process.
- `sed -i` was rejected in this environment; edit files with Python or the editor tools.
- If you hold a detached `cat > file` in a shell snippet it waits on stdin and hangs the command.

## Decisions for you

1. **Where does generator source live?** The 26 MB first build was swept into two commits (`3d91340` on `feat/explore-region`, pushed to origin, and `ba4608d` here) by something that commits everything. The trimmed source is 3.3 MB (`img2threejs-busstop/`, re-bake reproduces the shipped GLB byte for byte). Keep a trimmed source folder per prop, keep it outside the repo, or ship only the GLB.
2. **Licensing of photo-derived textures.** Glass textures were crops of a CC BY-SA 4.0 photo, so share-alike applies to them. Either accept that for those textures, use public-domain or self-shot photos, or use plain materials and keep photos for shape only.
3. **GLB or live factory.** The generated factory is large (about 1,900 lines with presentation helpers) and loads textures asynchronously. We baked to a GLB to match the existing loaders; a live factory would avoid the bake step but not fit them.
4. **Skill install scope.** The installer links into four agent hosts. Only Claude Code is used here; the other three symlinks can be deleted.
5. **How much review per prop.** See "Review effort" above.

## Worked example

The bus stop: reference photo Gayhurst Road, Dallington, Christchurch by Michal Klajban (Wikimedia Commons, CC BY-SA 4.0). Result: 27 parts, 6,240 triangles, 434 KB GLB, placed at about one in eight shop-front bench slots by `StreetFurniture.ts` (replacing that slot's bench and bin, restored if the GLB fails to load). Files: `client/public/models/bus-stop/`, `client/src/world/BusStops.ts`, `client/src/world/StreetFurniture.ts`, `client/src/ui/ModelGalleryCatalog.ts`, `scripts/check-bus-stop.mjs`. The check, `tsc --noEmit` and `tests/propGround.test.ts` passed when last run. Not yet seen in a real street scene in the running game.

## State of the repo

Branch `feat/region-streaming`, nothing committed from this work. Untracked: `client/public/models/bus-stop/`, `client/src/world/BusStops.ts`, `scripts/check-bus-stop.mjs`, this file. Modified: `StreetFurniture.ts` (also holds your uncommitted distant-mode work) and `ModelGalleryCatalog.ts`. `img2threejs-busstop/` shows as many deletions plus a few untracked files against the commit that swept it in.

## Suggested next steps

1. Decide items 1 to 3 above.
2. Turn the per-pass loop and the bake into one repo script (headless, `playwright-core`), with a `models:<prop>` npm entry like the Forma props.
3. Pick a second, simpler prop (a mailbox or bollard) and time the pipeline end to end to see how much of the review can be trimmed.
4. Look at the bus stop in a real city and tune the placement rate, inset and scale if needed.
