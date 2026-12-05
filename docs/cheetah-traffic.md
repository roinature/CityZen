# Cheetah supercar in traffic

One in five newly spawned ambient cars uses the imported Cheetah. Pickups keep
one in five slots; another uses the Mini Countryman JCW, another a Civic DX, and the last an
existing sedan. Selection happens after a route succeeds, independently of service fleet IDs. Cheetahs
follow normal traffic routes, junction controls, spacing and ride-along
behavior. They use the existing traffic paint palette.

The model is adapted from **Generic Supercar "Cheetah" by mk2design**, under
CC BY 4.0. Source credit and the full license ship beside the GLB in
`client/public/models/cheetah/`. The original download is left untouched.

`scripts/convert-cheetah.py` converts `source/Cheetah_w_Shadow.fbx` using Blender:

```sh
/Applications/Blender.app/Contents/MacOS/Blender -b --disable-autoexec -t 2 \
  --python scripts/convert-cheetah.py -- \
  /Users/roibenhaim/Downloads/generic-supercar-cheetah \
  "$PWD/client/public/models/cheetah"
```

Conversion reduces 29,243 triangles to 10,414 and produces a self-contained
637,932-byte GLB with seven material batches. The diffuse atlas is reduced
from 4096 to 1024 pixels and compressed as JPEG. Five unused UV maps are removed. Normal and metal maps are
replaced with material constants. The source shadow plane is removed; the game
adds its standard contact shadow. The model is grounded, Y-up, +X forward and
normalized to unit length. Runtime size is approximately 0.477 long, 0.231 wide,
0.117 high. Wheels and doors are static.

`Cheetah.ts` lazy-loads once per session and shares geometry, textures and static
materials. Each car owns its paint material and contact shadow. Ambient sedans
keep driving during loading or a failed request. Selected cars are upgraded in
place on success; clearing the city does not resurrect old traffic. A failed
request can retry after clearing/reloading a city.

## Verification

Full workspace build and Khronos glTF validation passed (zero errors/warnings).
The car was visually checked in the actual game renderer. Run the browser check
with the Vite dev server on port 5173:

```sh
PLAYWRIGHT_MODULE=/tmp/cityzen-browser/node_modules/playwright/index.mjs \
  node scripts/check-cheetah-traffic.mjs
```

The fresh-profile Chrome fixture contains 1,598 buildings and 20 ambient cars:
four Cheetahs and four pickups. Checks passed for traffic mix, driving/turning,
eight clear/respawn cycles without geometry/texture growth, download failure,
retry recovery and clearing traffic during loading. Zero uncaught browser errors.
The script intercepts served modules for instrumentation without editing saves.

At 1440 × 1000, pixel ratio 1, four alternating 120-frame samples held median
16.7 ms and p95 16.7–16.8 ms (about 60 FPS). Across all rendering passes the
Cheetah mix used 434 draw calls / 797,071 triangles versus 504 / 762,607 with
sedans replacing its slots. Memory stayed at 238 geometries / 15 textures after
repeated rebuilds. These display-paced desktop results do not establish mobile
performance. See `cheetah-traffic-results.json` and `cheetah-validation.json`.

Traffic now stays full size and only leaves through a real map exit or enclosed
garage. See `traffic-lifecycle.md` for trip continuation and blocked-route behavior.
