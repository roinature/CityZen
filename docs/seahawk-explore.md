# SH-60B Seahawk in explore mode

Press **H** (or choose Fly), then click the map to take off. The default aircraft
is now **SH-60B Seahawk**. The labelled Helicopter selector in the flight HUD
switches between Seahawk and the original Light helicopter while keeping the
flight's position, altitude, heading, speed and camera view. The selection lasts
for the current app session and is reused for the next flight.

`Helicopters.ts` holds stable IDs, labels and collision/camera profiles for future
choices. `ExploreMode.ts` owns the selected ID and shows the picker only during
flight. `FlyTraveller.ts` retains the existing flight controls, obstacle/roof
collision, landing, ceiling, bank/tilt, minimap and altitude gauge. W/S fly,
A/D turn, Space climbs, Shift descends, V cycles Chase/Cockpit/High, Esc exits.
The fuselage is hidden in Cockpit view so the opaque exterior cannot block it;
there is no detailed cockpit interior in this optimized version.

## Asset

**SH-60B Seahawk Helicopter by Muhamad Mirza Arrafi**, CC BY 4.0:
https://sketchfab.com/3d-models/sh-60b-seahawk-helicopter-558373489bc145e292342efbe4b982ed

The matching listing's counts and January 2025 date match the supplied OBJ.
Attribution and the full license ship in `client/public/models/seahawk/`.
Original source files remain untouched.

```sh
/Applications/Blender.app/Contents/MacOS/Blender -b --disable-autoexec -t 2 \
  --python scripts/convert-seahawk.py -- \
  /Users/roibenhaim/Downloads/sh-60b-seahawk-helicopter \
  "$PWD/client/public/models/seahawk"
```

The converter extracts the OBJ into a temporary directory and splits its source
groups. Detailed cabin Mesh_0044 is removed; glass Mesh_0021 is retained as
opaque tinted glass. Missing OBJ materials are rebuilt using the supplied
exterior atlas. The diffuse texture is reduced from 2048 to a 1024px embedded
JPEG. Normal/specular maps and unused attributes are omitted. Exterior and
rotor geometry are simplified; transforms/pivots are normalized.

The GLB contains **21,520 triangles**, down from 63,968, and is **1,183,580 bytes**.
It has four material batches across the fuselage and two rotors. It is Y-up,
+X forward, grounded at the wheels, with body length normalized to 1 and runtime
scale 0.95. A 0.62-cell collision radius covers its rotor span. Rotors have independent centered pivots: main rotates about Y and
tail about Z. They spin more slowly while landed, with the existing flight bank
and pitch applied to the entire craft. Landing gear and doors are static.

`Seahawk.ts` lazy-loads the GLB only when selected and caches geometry, materials
and atlas for the session. Flights clone transforms only. Exiting or changing
aircraft during loading invalidates the pending instance; it cannot reappear.
Loading/failure is shown in the HUD hint. After failure, select Light helicopter
then Seahawk to retry. Shared GPU resources survive flight restarts; instance
contact shadows and the procedural Light helicopter release their resources.

## Verification

Full workspace build and Khronos glTF validation passed (zero errors/warnings;
one informational unused glass UV attribute). Real game screenshots were checked
for exterior texture/orientation, rotor assembly and flight camera views.

With Vite on port 5173:

```sh
PLAYWRIGHT_MODULE=/tmp/cityzen-browser/node_modules/playwright/index.mjs \
  node scripts/check-seahawk-explore.mjs
```

The isolated Chrome fixture contains 1,598 buildings and mixed imported car
traffic. It exercises the H shortcut/map click, the real picker, forward/climb/
turn keys, both rotors, camera cycling, unobstructed Cockpit, rooftop landing,
state preservation when switching aircraft, ten flight restarts, download
failure/retry, exiting during a held download, and picker visibility/fit at
390px width. All checks passed with zero uncaught errors. GPU resource counts
stayed at 145 geometries / 20 textures after repeated flights.

At 1440 × 1000, pixel ratio 1, 120-frame samples held median 16.7 ms and p95 16.7–16.8 ms across both
choices (about 60 FPS). Whole-scene rendering used 135 draw calls / 730,982
triangles for Seahawk versus 147 / 710,140 for Light helicopter. These desktop,
display-paced results do not establish mobile performance. See
`seahawk-explore-results.json` and `seahawk-validation.json`.
