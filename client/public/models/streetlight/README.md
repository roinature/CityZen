# CityZen streetlight

Original procedural asset authored with Forma 0.4.4 to match the park bench's charcoal metal and honey-wood materials. The chamfered lamp head has a warm underside diffuser; the tapered pole has a wooden collar and metal bands.

- `streetlight.forma`: editable parametric source in metres, Z-up.
- `streetlight.glb`: all nine named parts in one Y-up scene, **412 triangles**, three PBR materials, no textures.
- `preview.png`: complete four-view Forma scene render.
- `validation.json`: actual exported geometry measurements, checked with Three.js GLTFLoader.

The asset is 4.1 m tall, 0.32 m wide and 1.16 m deep including the overhang. The pole's base is at the origin and its bottom is Y=0; the head projects toward local +Z. The model is intentionally anchored at the pole rather than the middle of the asymmetric full-scene bounds, so existing lamp placements stay fixed.

Regenerate and validate from the repository root:

```sh
npm run models:streetlight
```

The build uses Forma's scene API to export every part and render the full preview, avoiding the 0.4.4 CLI's last-part-only `--render` behavior. Strict validation checks each solid's watertightness, winding and topology, then checks exported part count, actual triangles (under 2,000), materials, height, grounding and pole position.

`client/src/world/Streetlights.ts` loads the GLB using the existing lazy GLTFLoader pattern and merges the geometry into three instanced material batches. It scales to the existing 0.82-unit city lamp height, rests at `WALK_Y` and rotates the head toward the road. `StreetFurniture` hides the procedural poles and heads once loading succeeds; they remain a loading/error fallback. Existing additive ground pools remain, centred beneath the new heads. Warm diffuser emission follows `setNight`, with a separately owned material for each city so night state never changes other cities or the gallery. Owned materials and instance batches are disposed on clear; shared template geometry is cached.

The asset appears under Props in Model Gallery. Browser integration checks (client dev server running):

```sh
node scripts/check-streetlight.mjs
```

The check accepts `PLAYWRIGHT_MODULE`, `CHROME_PATH`, `QA_URL` and `QA_OUTPUT`, like the existing browser checks. It exercises failure fallback, retry, city changes during loading, street placements, road-facing orientation, night transitions and ground pools, independent materials, cleanup, gallery loading and attribution links in an isolated context.
