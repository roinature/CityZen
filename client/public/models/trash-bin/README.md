# CityZen trash bin

Original procedural asset authored with Forma 0.4.4 to match the park bench and streetlight. Honey-wood slats cover four sides of a charcoal metal frame. A chamfered rim surrounds a real opening into a recessed dark liner.

- `trash-bin.forma`: editable parametric source, metres and Z-up.
- `trash-bin.glb`: all nine named parts in one Y-up scene; **1,016 triangles**, three PBR materials and no textures.
- `preview.png`: complete four-view Forma scene render.
- `validation.json`: actual exported geometry measurements checked with Three.js GLTFLoader.
- `ATTRIBUTION.txt`: original asset provenance, linked from Model Gallery.

The bin is 0.52 m wide and deep, and 0.90 m tall. Its base is Y=0 and horizontal bounds are centred at the origin. The rim opening is 0.35 m square. The liner floor is recessed to Y=0.105 m.

Regenerate and validate from the repository root:

```sh
npm run models:trash-bin
```

The build uses Forma's scene API to export every part and render the full preview. It validates strict solid invariants, exported part count, actual triangles (under 2,000), PBR materials, dimensions, grounding and centring. A downward ray through the centre must reach the recessed liner floor, confirming the top is open.

`client/src/world/TrashBins.ts` follows the existing lazy GLTFLoader pattern and merges parts by material into three instanced batches across all bins. The real-metre asset scales to the previous 0.065-cell bin height, rests at `WALK_Y`, and uses existing shop/residential bin placements and orientations.

`StreetFurniture` replaces both the old NVIDIA street-bin instances and the procedural bin visuals. Procedural bins stay visible until Forma loading succeeds, or if loading fails; a later rebuild retries. NVIDIA crates and pallets remain independent and cannot hide a failed Forma bin's fallback. The previous NVIDIA bin remains available as a legacy gallery asset, with no placements in the live streets.

Browser integration checks, with the client dev server running:

```sh
node scripts/check-trash-bin.mjs
```

The check accepts `PLAYWRIGHT_MODULE`, `CHROME_PATH`, `QA_URL` and `QA_OUTPUT` like the other browser checks. It verifies street placements, all four orientations, loading failure and retry, city changes during loading, cleanup, independent crates/pallets, absence of legacy street-bin instances, full gallery geometry and the credits link in an isolated context.
