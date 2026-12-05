# Transperth commuter train

CityZen includes a two-car Transperth A-series unit in its mixed commuter fleet. The
motor cab and trailer cab remain separate so the existing path sampler can turn
each carriage independently. The cab at each end faces outward, including after
terminus reversals. Express and freight services now use imported Class 47
formations. Trains are transient simulation objects; no save migration is needed.

The assets come from **JoTrain's Transperth A-series Electric Passenger Train**,
licensed under **CC BY 4.0**. Attribution, source link, modifications and the full
license ship in `client/public/models/transperth/` and are listed in
`THIRD_PARTY_NOTICES.md`.

| Carriage | Triangles | GLB size |
| --- | ---: | ---: |
| Motor cab, with pantograph | 14,722 | 900,160 bytes |
| Trailer cab | 12,877 | 821,756 bytes |

The source had 132,976 triangles and 50.5 MiB of PNG textures. The converted
carriages total 27,599 triangles (79% fewer) and 1.64 MiB of self-contained GLBs.
Interiors, the credit plane and source animation were removed. Bogies, wheels and
pantograph-base geometry were simplified while retaining the exterior silhouette
and livery. The original 4096px diffuse atlas is reduced to a 1024px JPEG. Each
carriage has four material batches: exterior, passenger windows, dark cab glass
and cab lamps. GLBs embed the atlas; no texture paths or mesh decoders are needed.
The standalone JPEG is an authoring output, not an additional runtime request.

Each standalone GLB is unit length, Y-up, cab pointing +X, with wheel bottoms at
Y=0. `TransperthTrain.ts` fits the game model to the existing car length, track
gauge and roof height, and raises it to the rail surface. Passenger windows have
subtle night illumination; cab glass stays dark. Leading lamps are white and
trailing lamps red. Source door/wheel animation and interior riding are not part
of this exterior LOD. The existing game controller supplies movement and train
riding behavior.

Geometry and the exterior atlas are shared across train instances. Only window
and lamp materials are cloned per carriage. Disposal releases those materials;
the session cache retains reusable geometry and textures. Moving models receive
shadows but do not invalidate the static shadow cache every frame. Loading is
lazy when an active railway needs trains. Pending services wait without drawing
substitute stock; failed downloads cancel the service and can retry after a city reload.
Clearing/disabling trains while a request is pending cannot resurrect old trains.

## Regeneration

Run from the repository root with Blender 5.3 (or a compatible version):

```sh
/Applications/Blender.app/Contents/MacOS/Blender -b --disable-autoexec -t 2 \
  --python scripts/convert-transperth-train.py -- \
  '/Users/roibenhaim/Downloads/transperth-a-series-electric-passenger-train' \
  "$PWD/client/public/models/transperth"
```

The source FBX and PNGs remain unchanged. Export metadata is in `manifest.json`.

## Validation

The repeatable check uses a fresh Chrome profile and instruments Vite responses,
without editing `main.ts` or touching player saves. Start Vite on port 5173, then:

```sh
PLAYWRIGHT_MODULE=/tmp/cityzen-browser/node_modules/playwright/index.mjs \
  node scripts/check-transperth-train.mjs
```

Install the optional runner with
`npm install --prefix /tmp/cityzen-browser playwright --no-audit --no-fund`.
Override `CHROME_PATH` if needed and `QA_OUTPUT` to choose an output directory.
The default `/tmp/cityzen-transperth-qa/` contains screenshots and `results.json`.

The check renders the actual city, rails, lighting, HUD and postprocessing with
98 buildings and a two-car commuter unit. It verifies straight and curved track,
independent carriage headings, a simulated terminus reversal, cab orientation and
lamps after reversal, day/night changes, twelve clear/respawn cycles, failed
asset downloads and recovery, and clearing trains while downloads are pending.
See `transperth-train-results.json` for measured counts and timings.

Both GLBs passed Khronos glTF Validator with **zero errors and zero warnings**.
The validator reports unused UV information for untextured lamp/window meshes;
this is informational and does not affect rendering. The browser check had zero
uncaught errors, and geometry/texture counts stayed stable across respawns.
The original conversion benchmark held near 60 FPS at 1440 × 1000, pixel ratio 1, for both
procedural and imported train models. Frame intervals are display-paced; mobile
hardware, maximum train counts and large-city combinations were not benchmarked.

Historical measurements, before procedural stock was removed: across all rendering passes, the baseline used 95 draw calls and 38,670 triangles; the imported unit used 71 draw calls and 65,885 triangles. Fewer batches reduce draw calls, while the detailed train adds geometry.

Current fleet selection and loading behavior are documented in [Imported train fleet](imported-train-fleet.md).
