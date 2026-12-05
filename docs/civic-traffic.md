# 1989 Honda Civic DX in traffic

Each five successfully spawned ambient cars now include a Chevrolet pickup,
Cheetah, Mini Countryman JCW, Civic DX and existing sedan. The Civic uses the
normal traffic palette, routes, junction controls, collision spacing and
ride-along behavior. Service fleets and the player car keep their factories.

## Source and license

**1989 Honda Civic DX Hatchback by OUTPISTON**:
https://sketchfab.com/3d-models/1989-honda-civic-dx-hatchback-7655ee9ebb5e4db791001b5a69e6e491

The source listing specifies **CC BY-NC-SA 4.0**, verified through the Sketchfab
model API. The modified model retains this license. Attribution and the full
license ship beside the GLB in `client/public/models/civic/`. This license does
not permit commercial use; commercial distribution requires separate permission
from the rights holder. The provided source file remains untouched.

## Conversion and runtime

Run with Blender:

```sh
/Applications/Blender.app/Contents/MacOS/Blender -b --disable-autoexec -t 2 \
  --python scripts/convert-civic.py -- \
  '/Users/roibenhaim/Downloads/source 2/1989 Honda Civic DX Hatchback.glb' \
  "$PWD/client/public/models/civic"
```

Conversion reduces 657,424 imported triangles to 27,130, producing a
761,428-byte self-contained GLB with ten material batches. The cabin and interior
mirrors are removed. Exterior geometry is simplified, material batches merged,
UV/color data removed and normals rebuilt. Transmission shaders become opaque
miniature PBR glass/lights, avoiding the transmission render pass. No textures
or mesh decoders are required. Wheels and doors are static.

The GLB is Y-up, grounded, normalized to unit length, nose +X. Runtime scales it
by 0.52 and the standard 0.9 traffic factor, approximately 0.468 long, 0.227 wide
and 0.159 high. A contact shadow matches ordinary traffic; cars receive sun
shadows without redrawing moving sun shadows.

`Civic.ts` lazy-loads once and shares geometry/static materials across instances.
Each car owns its paint and contact shadow. Selected cars use sedans while
loading or after failure, then upgrade in place when available. Clearing traffic
while loading does not resurrect cars. A clear/reload allows failed downloads
to retry.

## Verification

Start Vite on port 5173, then run:

```sh
PLAYWRIGHT_MODULE=/tmp/cityzen-browser/node_modules/playwright/index.mjs \
  node scripts/check-civic-traffic.mjs
```

The isolated Chrome fixture contains 1,598 buildings and 20 ambient cars: four
of each imported car and four sedans. It checks fleet selection, driving/turns,
eight clear/respawn cycles, failed downloads/retry, and clearing during loading.
Four alternating 120-frame measurements compare Civic slots against sedans at
1440 × 1000, pixel ratio 1. These display-paced desktop measurements do not
establish mobile performance. Tests instrument served modules without editing
application source or user saves.

See `civic-traffic-results.json` and `civic-validation.json` for evidence.

Full workspace build passed. Khronos glTF validation reported zero errors,
warnings or informational issues. The model was visually checked in the actual
game. All browser checks passed with zero uncaught errors. Geometry/texture
counts stayed at 153/19 across eight rebuilds. Both fleet mixes held median
16.7 ms and p95 16.8 ms (about 60 FPS). Across all passes, the Civic mix used
324 draw calls / 958,883 triangles versus 383 / 857,567 for the comparison.

Traffic now stays full size and only leaves through a real map exit or enclosed
garage. See `traffic-lifecycle.md` for trip continuation and blocked-route behavior.
