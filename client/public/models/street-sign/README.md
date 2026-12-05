# CityZen street sign

Original procedural asset authored with Forma 0.4.4 to match the bench, streetlight, bin and hydrant set. Two perpendicular green blades have cream borders and runtime lettering; a charcoal pole and honey-wood collar share the existing furniture palette.

- `street-sign.forma`: editable parametric source in metres, Z-up.
- `street-sign.glb`: all 11 named parts in a single Y-up scene; **496 triangles**, four PBR materials, no textures.
- `preview.png`: complete four-view Forma scene render.
- `validation.json`: actual exported geometry measurements checked with Three.js GLTFLoader.
- `ATTRIBUTION.txt`: original asset provenance, linked from Model Gallery.

The model is 3.0 m tall; each blade spans 1.1 m. Its bottom is at Y=0, and its horizontal bounds and base are centred at the origin. The upper blade spans local X and the lower blade spans local Z. The GLB contains no street-name geometry. CityZen places canvas-atlas text on both faces of each blade using the actual intersecting streets. Each displayed sign adds four label quads (eight triangles). Names can be generated and edited through Menu → Street Atelier without rebuilding the GLB.

Regenerate and validate from the repository root:

```sh
npm run models:street-sign
```

The build uses Forma's scene API for export and preview. Validation checks strict solid invariants, actual exported triangles, part count, PBR materials, height, centring, grounding, perpendicular blades and absence of baked street-name meshes.

`client/src/world/StreetSigns.ts` follows the existing lazy GLTFLoader pattern and merges parts into four instanced material batches across all signs. Live text is batched into one atlas mesh per 256 distinct names; rebuilding or closing the gallery disposes its generated geometry, material and canvas texture. It uses existing junction-corner placements and orientations, scales the source to the previous 0.30-cell pole height, and rests at `WALK_Y`.

`StreetFurniture` hides all three procedural sign batches only after loading succeeds. They remain a loading/error fallback, and a later rebuild retries a failed load. Clearing/rebuilding during loading uses the latest layout. Instance batches are disposed on clear while shared template geometry and materials remain cached. The model appears under Props in Model Gallery.

Browser integration checks, with the client dev server running:

```sh
node scripts/check-street-sign.mjs
```

The check accepts `PLAYWRIGHT_MODULE`, `CHROME_PATH`, `QA_URL` and `QA_OUTPUT` like the existing browser checks. It exercises actual junction placements, all four orientations, failure fallback and retry, layout changes during loading, batching, cleanup, independent logistics props, gallery geometry and attribution links in an isolated context.

Street naming, persistence, popup and live text checks are documented in `docs/street-names.md`.
