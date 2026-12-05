# Cargo Ship 09 Variant B

The supplied cargo ship replaces procedural cargo vessels once its GLB loads.
It appears in passing cargo traffic, cargo-port arrivals, and the model gallery
under Boats → Cargo Ship 09 · Variant B. Existing routing, docking, wake, riding,
bobbing and spawn/despawn behavior use the original cargo-vessel dimensions.

The GLB loads on the first cargo spawn. Current cargo vessels upgrade in place
without resetting their route or berth. If loading fails, procedural vessels
remain available. Clearing the city during loading cannot restore old vessels.
Instances own geometry/materials; textures and the source template stay cached.

Convert the original supplied archive with:

```sh
/Applications/Blender.app/Contents/MacOS/Blender -b \
  --python scripts/convert-cargo-ship.py -- \
  /Users/roibenhaim/Downloads/cargo-ship-09-variant-b \
  client/public/models/cargo-ship
```

Dense details are simplified while low polygon hull/deck panels are preserved.
Textures are embedded at up to 512px. The bow points +X and the Y=0 waterline
leaves freeboard above the submerged hull. Source license/author metadata was
not supplied; see the model directory's ATTRIBUTION.txt.

Validation:

```sh
npm run build -w client
node --experimental-transform-types --test client/tests/boats.test.ts client/tests/buildingCard.test.ts
# With Vite running on port 5173 and Playwright available:
node scripts/check-cargo-ship.mjs
```

The browser check renders the actual boat, validates its dimensions and draft,
exercises cargo docking/departure, and checks load failure and city clearing
while loading. Set PLAYWRIGHT_MODULE to an absolute module path if needed.
It writes a screenshot and results to /tmp/cityzen-cargo-qa by default.
