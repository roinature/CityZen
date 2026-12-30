# CityZen fire hydrant

Original procedural asset authored with Forma 0.4.4. A tapered red enamel barrel, flared base and domed bonnet keep the hydrant recognizable; charcoal metal caps and warm brass fittings match the existing street-furniture palette. It has two side outlets, a larger front outlet, hexagonal cap nuts, a top operating nut and eight bolts on each of the base and bonnet flanges.

- `fire-hydrant.forma`: editable parametric source, metres and Z-up.
- `fire-hydrant.glb`: all 14 named parts in one Y-up scene; **1,540 triangles**, three PBR materials and no textures.
- `preview.png`: complete four-view Forma scene render.
- `validation.json`: actual exported geometry measurements checked with Three.js GLTFLoader.
- `ATTRIBUTION.txt`: original asset provenance, linked from Model Gallery.

The hydrant is 0.82 m tall, 0.585 m wide and 0.4825 m deep including the front outlet. Its base flange is centred at X=Z=0 and its bottom is Y=0. The main outlet projects toward local +Z. The origin intentionally follows the flange rather than the asymmetric full-scene bounds so sidewalk placement stays fixed.

Regenerate and validate from the repository root:

```sh
npm run models:fire-hydrant
```

The build uses Forma's scene API to export every part and render the full preview. Validation checks strict solid invariants, exported part count, actual triangles (under 2,000), PBR materials, height, grounding, flange position and front-outlet direction.

`client/src/world/FireHydrants.ts` follows the existing lazy GLTFLoader pattern and merges parts by material into three instanced batches across all hydrants. It uses the existing sidewalk placements and orientations, scales the source asset to the previous 0.057-cell hydrant height, and grounds it at `WALK_Y`. The main outlet faces the road.

`StreetFurniture` hides the three procedural hydrant batches only when loading succeeds. They remain visible on load failure, and a later rebuild retries. Rebuilds during loading use the latest placements; clearing releases instance batches while keeping shared template geometry cached. The model is listed under Props in Model Gallery.

Browser integration checks, with the client dev server running:

```sh
node scripts/check-fire-hydrant.mjs
```

The check accepts `PLAYWRIGHT_MODULE`, `CHROME_PATH`, `QA_URL` and `QA_OUTPUT`, like the existing browser checks. It verifies actual street placements, all four orientations, loading failure and retry, clearing/rebuilding during loading, material batching, cleanup, logistics independence, complete gallery geometry and the credits link in an isolated context.
