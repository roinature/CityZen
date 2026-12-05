# Mini Countryman JCW in traffic

Each five successfully spawned ambient cars now include a Mini Countryman JCW,
a Chevrolet pickup, a Cheetah, a Civic DX and a sedan. Selection is independent of service
fleet IDs and failed route attempts. The Mini follows the existing routes,
junction controls, collision spacing and ride-along behavior. Its body
varies with the traffic paint palette; the contrasting roof and mirrors stay red.

The model is **Mini Countryman JCW by Mona x Supercars (Car2022)**, listed under
CC BY 4.0. Credits and the full license ship in
`client/public/models/mini-countryman/`. Original download files remain intact.

`scripts/convert-mini-countryman.py` extracts the supplied zip to a temporary
directory, imports its glTF and converts it using Blender:

```sh
/Applications/Blender.app/Contents/MacOS/Blender -b --disable-autoexec -t 2 \
  --python scripts/convert-mini-countryman.py -- \
  /Users/roibenhaim/Downloads/mini-countryman-jcw \
  "$PWD/client/public/models/mini-countryman"
```

The source's 1,251,508 imported triangles become 16,658 triangles in a
self-contained 776,804-byte GLB. Three overlapping tire meshes per wheel and
the detailed cabin/steering wheel are removed. Exterior is simplified and tire tread rebuilt as smooth rings; PBR materials are rebuilt; four exterior diffuse textures are resized
to 128–512 pixels. Normal/metal maps and unnecessary UV/color attributes are
removed. Eleven material batches remain. Wheels and doors are static.

The GLB is grounded, Y-up and +X forward, with unit length. The game's 0.52 scale
and standard 0.9 traffic scale give a footprint approximately 0.468 long,
0.217 wide and 0.182 high. It receives shadows and uses a contact shadow without
redrawing moving sun shadows.

`MiniCountryman.ts` lazy-loads once per session, sharing geometry, textures and
static materials. Each instance owns its paint and contact shadow. Selected
cars use a sedan during loading/failure and are upgraded in place on success.
Clearing traffic during a pending load does not resurrect old vehicles. A city
clear/reload permits retry after failure.

## Verification

With Vite on port 5173:

```sh
PLAYWRIGHT_MODULE=/tmp/cityzen-browser/node_modules/playwright/index.mjs \
  node scripts/check-mini-traffic.mjs
```

The browser check uses an isolated Chrome profile and a 1,598-building fixture
with 20 ambient cars (four of each imported model). It checks fleet selection,
driving and turns, eight clear/respawn cycles, failure/retry recovery, and
clearing during model loading. It compares four alternating 120-frame samples
at 1440 × 1000, pixel ratio 1, against sedans replacing only the Mini slots.
These display-paced desktop measurements do not establish mobile performance.

See `mini-countryman-traffic-results.json` for rendering and lifecycle results,
and `mini-countryman-validation.json` for Khronos glTF validation.

Full workspace and final client builds passed. The final GLB passed Khronos
validation with zero errors/warnings and was visually checked in-game. Browser
checks passed with zero uncaught errors; geometry/texture counts stayed at
194/19 after eight traffic resets. All samples held median 16.7 ms and p95
16.7–16.8 ms (about 60 FPS). With Minis, the whole scene used 383 draw calls
and 857,567 triangles across all passes; the comparison used 434 / 797,071.

Traffic now stays full size and only leaves through a real map exit or enclosed
garage. See `traffic-lifecycle.md` for trip continuation and blocked-route behavior.
