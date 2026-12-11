# Photo to street prop workflow

Use the img2threejs skill for a reference photo, sculpt spec, generated
Three.js factory and gated pass reviews. Keep a trimmed source folder named
`img2threejs-<prop>` in the repo beside the shipped GLB. The current example
is `img2threejs-busstop/`, whose reference and glass crops are credited in
`client/public/models/bus-stop/ATTRIBUTION.txt`.

1. Record the photo's author and licence. Use the photo for shape only unless
   its terms also permit derived textures in the shipped asset. The bus stop's
   glass crops are CC BY-SA 4.0 and credited accordingly.
2. Follow the skill's `forge/next.py` and pass gates. Keep the spec, factory,
   reference and only the textures the final bake uses. Do not regenerate a
   reviewed factory without carrying deliberate changes back into the spec.
3. Put a browser review harness at `harness/index.html` and
   `harness/main.ts`. Capture its current pass with
   `npm run models:review -- <prop> <pass-id>`. The command bundles the harness,
   captures front, orbit, neutral, stripped and grazing views, runs Tier 1
   and orbit diagnostics, and writes a comparison sheet to ignored `renders/`.
   A failed Tier 1 gate exits nonzero but keeps the captures and sheet.
   Add `--record` when the pass is ready to write Tier 1 results into the spec.
   Inspect the sheet and record the decision with the skill's `append_review.py`.
4. Put a game GLB exporter at `harness/export.html` and `harness/export.ts`.
   Run `node scripts/bake-img2threejs.mjs <prop>` to bake. Run it with
   `--check` to compare against the shipped GLB without writing. The exporter
   is responsible for converting the factory's materials and omitting any
   construction-only geometry; the wrapper checks the GLB and writes it only
   after a successful browser export.
5. Add a loader, placement and gallery row, then run the prop's browser check
   in the game. For the bus stop, use `scripts/check-bus-stop.mjs`.

The bus stop demonstrates the GLB route: it fits the existing game loaders and
keeps the generated factory out of the runtime bundle. Its checked bake is
434,280 bytes, 6,240 triangles and matches the shipped GLB byte for byte.
The recaptured optimization pass currently fails Tier 1 against its reference:
silhouette IoU is 0.274 (minimum 0.85), aspect-ratio delta is 0.341 (maximum
0.05), and maximum per-part colour delta-E is 41.01 (maximum 20). The captures,
diagnostic JSON and comparison sheet are in ignored `img2threejs-busstop/renders/`.
The orbit check passes: the two side views retain 101% and 98% of the front
silhouette area, so neither collapses into a flat plane.
The existing GLB is usable in the game, but this review gate does not accept
the photo match; changing the harness framing or model requires a new review.
The spec-authoring and visual judgment steps remain manual because they
depend on the chosen reference and on what is visible in it.
