# Vintage electric tram

CityZen's mixed commuter fleet now includes the supplied **Old Tram** model by
**FOXYSCA**. Every third commuter train ID prefers this stock, except multiples
of four which select the Class 47 diesel passenger unit. G:link remains the
other electric-tram option, alongside Transperth regular commuter trains.
If the selected tram cannot find a fully electrified route, the dispatch uses
regular commuter stock instead. No save migration is required.

## Electric rail requirement

The restriction is enforced by the route search, not by checking only the
fraction of electric tiles on a proposed trip. Both **Old Tram and G:link** use
`RailNetwork.findRoute(..., { electrifiedOnly: true })`. The start, destination,
and every intervening rail tile must be marked electrified. A longer wired route
is allowed when the shortest route contains an unwired gap.

Platform tracks inherit electrification from the adjacent line, following the
game's existing station/wire convention. A road over an electrified rail tile is
valid. A plain `RAIL_CROSSING` tile is not electrified and cannot carry either
tram until upgraded. Initial routes, planned onward destinations, forward trips,
terminus reversals and passenger reroutes all keep the same restriction. Wired
endpoints are preferred when dispatching electric stock.

Changing the track layout revalidates the remaining route. Removing wiring under
or ahead of an active tram stops it and fades it out in place before it can enter
the unwired track. Deadlock recovery does not bypass route electrification.
Regular commuter, express and freight routing retains its default behavior.

## Browser asset

The original OBJ archive has **334,600 triangles**, matching the creator's source
listing. Its 184 meshes use separate body, metalwork, rubber, glass, lighting and
lettering materials. Broken Windows texture paths were reconnected to the images
in the supplied folder. The source is read only.

The converted GLB has **40,797 triangles**, an 87.8% reduction, and is
**2,909,244 bytes (2.77 MiB)**. Window geometry and the smaller carriage panels
are retained to keep their shapes; dense mechanical details are simplified.
Four diffuse maps are reduced to 1024px JPEGs, and lettering decals to 256/512px
PNG images with alpha. The final GLB embeds its textures and needs no decoder.

The runtime model is .62 world units long, .21 wide, Y-up, centered along X/Z,
with its wheel bottoms grounded. It is raised to the rail surface at runtime.
Night lighting illuminates passenger windows while cab glass stays dark. On
reversal the body keeps its physical orientation while the leading/trailing lamp
roles switch. Source wheel and door animations are not included.

Geometry, textures and static materials are shared for the session. Only the
window and cab-lamp materials are owned by each instance. The model loads lazily.
Pending services wait without drawing substitute stock; failed downloads cancel
the service and can retry after a city reload/clear. Clearing traffic while loading cannot resurrect
an old train. Moving stock receives shadows without invalidating static shadows.

The matching source is [Old Tram by FOXYSCA](https://sketchfab.com/3d-models/old-tram-9d8bdac6310a46ef9cc2aaf0f9c9768a).
Its current listing identifies **Sketchfab Free Standard**, not a Creative
Commons license. Source/license links and modifications ship in
`client/public/models/old-tram/` and `THIRD_PARTY_NOTICES.md`.

Regenerate with Blender 5.3:

```sh
/Applications/Blender.app/Contents/MacOS/Blender -b --disable-autoexec -t 2 \
  --python scripts/convert-old-tram.py -- \
  '/Users/roibenhaim/Downloads/old-tram' \
  "$PWD/client/public/models/old-tram"
```

## Validation

With Vite running on port 5173:

```sh
PLAYWRIGHT_MODULE=/tmp/cityzen-browser/node_modules/playwright/index.mjs \
  node scripts/check-old-tram.mjs
```

Install the optional browser runner with
`npm install --prefix /tmp/cityzen-browser playwright --no-audit --no-fund`.
`CHROME_PATH` overrides the browser. `QA_OUTPUT` changes the default screenshot
and result folder, `/tmp/cityzen-old-tram-qa/`. Fresh profiles and intercepted
Vite responses isolate the checks from user saves and production code.

The check renders the real game scene with 98 buildings. It covers curved track,
night lighting, single-car reversal, twelve respawns, failed downloads/recovery,
clearing during loading, unwired gaps and crossings, an electric detour, wired
road crossings, platform electrification, six onward/return legs avoiding an
unwired branch, mixed-network stock selection for both trams, and removing wiring
from an active route. The route restriction results are recorded in
`old-tram-results.json`.

The GLB passed Khronos glTF Validator with zero errors and warnings. Informational
messages concern unused UV coordinates on untextured materials and non-power-of-
two lettering images, both supported by the game's WebGL2 renderer. The local
1440 × 1000, pixel-ratio-1 browser comparison held near 60 FPS. These are
requestAnimationFrame-paced local measurements, not mobile or maximum-fleet
benchmarks. Resident resource counts stayed stable across repeated respawns.

Historical conversion measurements, before procedural stock was removed: across all rendering passes, the procedural baseline used 79 draw calls and 38,478 triangles; the imported model used 80 draw calls and 79,111 triangles. Counts stayed at 260 geometries and 22 textures across twelve respawns. Existing G:link and Transperth browser regression checks passed. The client build and whitespace checks passed, with existing chunk-size and Browserslist-data warnings.

Current fleet selection and loading behavior are documented in [Imported train fleet](imported-train-fleet.md).
