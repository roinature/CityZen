# British Rail Class 47 passenger unit

CityZen's commuter fleet includes the supplied Class 47 locomotive and Mk2
coaches. Every fourth commuter train ID selects this model, before the existing
Old Tram / G:link / Transperth choices. The four-car formation has a locomotive
at each end and two shared passenger coaches. Both driving ends face outward;
white leading lights and red trailing lights swap on terminus reversal.

The Class 47 is diesel-electric and can use both standard and electrified rail.
The existing electric-only restrictions for Old Tram and G:link remain in force.
Express and freight services also use this four-car imported formation, while
retaining their existing routing and speeds. Its middle cars are Mk2 passenger
coaches; the supplied imports do not include dedicated freight wagons.
No save migration is needed. New dispatches use the mixed fleet automatically.

## Browser assets

The original 95 MiB GLB has 642,837 triangles, detailed cab interiors, two posed
coaches, and hundreds of rig nodes. The conversion removes the cab interiors,
skeletons, source normals/ORM maps and duplicate coach. It straightens the coach
centreline, simplifies body geometry separately from glass and labels, rebuilds
materials/lamps, resizes body maps to 1024px JPEG and alpha maps to 512px PNG,
removes extra UV/color attributes, and bakes transforms and normals.

| Template | Triangles | Bytes |
| --- | ---: | ---: |
| Locomotive | 18,798 | 1,806,908 |
| Mk2 coach | 13,472 | 1,354,692 |

The two templates total **3,161,600 bytes (3.02 MiB)**; a four-car train renders
64,540 triangles. Each template is .66 game units long, .215 wide and .265 tall,
Y-up with +X forward and grounded wheels. The runtime raises it to the rail.
Textures are embedded; no geometry decoder is required. Door/wheel animations
and interior cab views are not included.

`Class47Train.ts` caches shared geometry, maps and static materials for the
session. Only windows and lamps have instance-owned materials. Passenger windows
light at night while cab glass stays dark. Moving models receive shadows without
invalidating the static shadow cache. Loading is lazy; pending services wait
without drawing substitute stock, and failed downloads cancel the service.
Clearing the city permits retry and prevents a
late download from resurrecting removed trains. Transperth loading only upgrades
its own services, so it cannot replace a Class 47 instance.

[British Rail Class 47 by Yakpower (Alexios_Apokaukos)](https://sketchfab.com/3d-models/british-rail-class-47-af36735489404fd9bc5dd6aa8e76295c)
is licensed under CC BY 4.0. Full license, attribution and modification details
ship in `client/public/models/class47/` and `THIRD_PARTY_NOTICES.md`.

## Reproduce and validate

```sh
/Applications/Blender.app/Contents/MacOS/Blender -b --disable-autoexec -t 2 \
  --python scripts/convert-class47.py -- \
  '/Users/roibenhaim/Downloads/british-rail-class-47' \
  "$PWD/client/public/models/class47"

# With Vite on port 5173 and Playwright installed outside the repository:
PLAYWRIGHT_MODULE=/tmp/cityzen-browser/node_modules/playwright/index.mjs \
  node scripts/check-class47-train.mjs
```

`CHROME_PATH` overrides Chrome; `QA_OUTPUT` overrides `/tmp/cityzen-class47-qa`.
The script intercepts Vite modules in isolated test profiles and uses a 98-building
fixture in the real game renderer. It covers model selection/formation, plain
and wired rail, independent carriage headings on curves, night lighting,
reversal/lamp direction, twelve respawns, download failure/retry, and clearing
during loading. Source files and user saves are unchanged.

Both GLBs passed Khronos glTF Validator with zero errors and warnings. Five
informational messages identify unused UVs on untextured materials. Reports are
in `class47-validation.json` and `class47-results.json`.

In the original conversion benchmark (before procedural stock was removed), at
1440 × 1000 and pixel ratio 1, the local test held near 60 FPS (16.7 ms median;
16.7–16.8 ms p95). Across all render passes, the four-car procedural baseline used
137 draw calls and 39,174 triangles; imported stock used 107 calls and 103,514
triangles. Resident resources stayed at 257 geometries / 19 textures after twelve
respawns. These frame-paced measurements cover one train on this machine, not
mobile devices or a maximum fleet. Existing Transperth, G:link and electric-tram routing checks
and the full workspace build passed. The build reports existing chunk-size and
Browserslist-data warnings.

Converted assets and straight/curve/night previews are also in the supplied
model folder's `converted/` directory.

Current fleet selection and loading behavior are documented in [Imported train fleet](imported-train-fleet.md).
