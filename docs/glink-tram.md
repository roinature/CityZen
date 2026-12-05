# G:link Flexity 2 tram

CityZen's commuter fleet now mixes the existing two-car Transperth units with
seven-section Gold Coast G:link Flexity 2 trams, the vintage Old Tram, and Class 47 diesel passenger units. Every fourth
commuter train ID prefers Class 47; remaining multiples of three prefer Old Tram,
remaining even IDs prefer G:link, and the rest prefer Transperth. Both tram models require a wholly electrified route;
ordinary rail continues to use the existing regular train model. The tram uses the existing railway,
stations, dispatch, routing, collision avoidance and ride-along behavior. It does
not introduce a separate street-tram network. Existing player saves need no
migration because active trains are transient.

The asset is **Gold Coast G:Link Light Rail Tram | Flexity 2** by **JoTrain**.
The creator's included credit image specifies **CC BY 4.0**. The attribution,
source link, modifications and full license ship in `client/public/models/glink/`
and are listed in `THIRD_PARTY_NOTICES.md`.

## Conversion

The source contained 60,618 triangles and 112 meshes. Interiors and the credit
plane were removed, retaining the exterior livery, roof equipment, wheels and
all seven articulated sections. The exterior geometry was already light enough
to retain without decimation. Three 4096px exterior atlases became 1024px JPEGs;
normal/AO and interior maps are omitted for this exterior LOD. Passenger windows,
dark cab glass and cab lamps use simple PBR materials. No source wheel or door
animation is included; the game supplies the movement.

The final single-file GLB contains **23,516 triangles**, a 61% reduction, and is
**1,651,360 bytes (1.57 MiB)**. Its three texture atlases are embedded. The loose
JPEGs are authoring outputs and are not extra runtime downloads. It requires no
mesh decoder. Khronos glTF Validator reported zero errors, warnings or infos.

Seven named roots, `glink-section-0` through `glink-section-6`, hold geometry
centered on each section in Y-up game units. The rear cab mesh is normalized to
face +X. `GlinkTram.ts` raises the wheels to the rail surface and rotates the rear
cab outward. For a standalone straight preview, place each root at negative X
using the offsets in `manifest.json`, and rotate section 6 by PI around Y.

The game samples each section at a distinct distance along the route. These
nonuniform offsets preserve the short and long source sections. On reversal,
the section order and offsets reverse together, keeping the pantograph and
middle sections correctly oriented while switching the white/red cab lamps.
`carPose`, train length, occupancy samples and rendering use the same offsets.

Static geometry, materials and atlases are shared across instances. Only window
and lamp materials are cloned. Passenger windows glow gently at night; cab glass
stays dark. Moving models receive shadows without invalidating static sun shadow
maps. The first G:link launch loads its GLB lazily. Pending services wait without
drawing substitute stock; failed downloads cancel the service. Clearing a city while loading cannot
recreate old trains. A failed request can retry after a clear/city reload.

Regenerate with Blender 5.3 from the repository root:

```sh
/Applications/Blender.app/Contents/MacOS/Blender -b --disable-autoexec -t 2 \
  --python scripts/convert-glink-tram.py -- \
  '/Users/roibenhaim/Downloads/gold-coast-glink-light-rail-tram-flexity-2' \
  "$PWD/client/public/models/glink"
```

The source FBX and PNGs are read only. Export metadata is in `manifest.json`.

## Validation

With Vite running on port 5173:

```sh
PLAYWRIGHT_MODULE=/tmp/cityzen-browser/node_modules/playwright/index.mjs \
  node scripts/check-glink-tram.mjs
```

Install the optional test runner with
`npm install --prefix /tmp/cityzen-browser playwright --no-audit --no-fund`.
Set `CHROME_PATH` to override the browser and `QA_OUTPUT` to change the default
`/tmp/cityzen-glink-qa/` screenshot/results folder. Fresh Chrome profiles and
intercepted dev-server responses isolate the tests from player saves and do not
write test flags into production code.

The actual game renderer was exercised with a 98-building fixture. Checks cover
all seven sections on straight and curved track, independent headings, a full
simulated terminus reversal, night lighting, twelve respawns, failed model
loads/recovery, clearing during loading, and Transperth/G:link units coexisting.
The existing Transperth browser check also passed after adding the mixed fleet.
Build and whitespace checks passed.

The original conversion benchmark (before procedural stock was removed), at
1440 × 1000 and pixel ratio 1, held around 60 FPS in both cases:
the procedural seven-section fallback used 155 draw calls and 39,390 triangles
across all passes; the imported tram used 85 draw calls and 61,802 triangles.
Median frame intervals were 16.7 ms. Resident geometry/texture counts stayed at
269/17 across respawns. There were no uncaught browser errors. These display-paced
measurements do not establish mobile or maximum-fleet performance. Full results
are in `glink-tram-results.json`.

Current fleet selection and loading behavior are documented in [Imported train fleet](imported-train-fleet.md).
