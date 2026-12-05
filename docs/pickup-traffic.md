# Chevrolet pickup in city traffic

One in five newly spawned ambient vehicles is now the converted Chevrolet
pickup. Cheetahs, Mini Countryman JCWs and Civic DXs each fill one in five slots;
sedans fill the rest. Paint varies with the existing traffic palette. The same traffic routes, lane following, junction controls, collision
spacing, rerouting and ride-along behavior apply to all ambient vehicle types.
Service vehicles and the player-driven hero car retain their existing factories.

The GLB is adapted from **Chevrolet Pickup Truck by Artie61**, Blend Swap #92893,
under the CC BY 3.0 license accompanying the download. Credits and the supplied
license ship beside the model in `client/public/models/chevrolet-pickup/`.

The 395,316-byte model contains 17,975 triangles and seven embedded PBR materials.
There are no external textures or runtime mesh decoders. `PickupTruck.ts` fits
the unit-length export to the existing traffic footprint (about 0.495 world units
long, 0.20 wide), with its nose along +X and wheels grounded on the road. A contact
shadow matches other traffic; moving pickups receive shadows without causing
static sun shadows to be redrawn every frame. Wheels and doors are not animated.

Loading starts only when a route first needs a pickup. Geometry and static
materials are shared across instances; only the paint and contact shadow are
owned by an instance. Disposal releases those resources and retains the shared
session cache. Existing traffic continues with procedural cars during loading
or download failures; selected pickups are replaced in place when loading
succeeds. Clearing a city during loading does not recreate its old cars. A city
reload/clear allows a failed request to retry.

`CarManager.ts` chooses pickups only after a route is successfully created. This
keeps the one-in-five mix independent of failed spawn attempts and service fleet
IDs. The first ambient vehicle is selected so even small towns can show a pickup.

## Validation

Start the Vite client on port 5173, then run:

```sh
PLAYWRIGHT_MODULE=/tmp/cityzen-browser/node_modules/playwright/index.mjs \
  node scripts/check-pickup-traffic.mjs
```

The optional test dependency can be installed with
`npm install --prefix /tmp/cityzen-browser playwright --no-audit --no-fund`.
`CHROME_PATH` overrides the Chrome binary; `QA_OUTPUT` overrides the default
`/tmp/cityzen-pickup-qa/` output directory. The script uses fresh browser profiles
and instruments served JavaScript without editing the application source or
user saves. Its baseline flag exists only in the intercepted test response.

The actual game renderer is tested with a deterministic 1,598-building layout
and 20 ambient vehicles, including four pickups. Checks cover route movement
and turning, the mixed fleet, eight clear/respawn cycles, failed model downloads
and retry recovery, and clearing traffic while a request is pending. It compares
two alternating baseline/asset runs at 1440 × 1000, pixel ratio 1, using 120 frame
samples per run. These display-paced local Chrome measurements do not establish
mobile performance or uncapped maximum frame rates.

The model was visually inspected in the real city scene. The source GLB also
passed Khronos glTF Validator with zero errors and warnings during conversion.
`npm run build -w client` passed, retaining the existing large-main-chunk and
outdated Browserslist-data warnings. See `pickup-traffic-results.json` for the
measured rendering and lifecycle results.

Both fleet variants held about 60 FPS in this local test (median 16.7 ms). Across all rendering passes, draw calls changed from 552 to 504 and triangles from 696,141 to 762,607. Geometry/texture counts remained at 281/14 after repeated respawns. All lifecycle checks passed with zero uncaught browser errors.

Traffic now stays full size and only leaves through a real map exit or enclosed
garage. See `traffic-lifecycle.md` for trip continuation and blocked-route behavior.
