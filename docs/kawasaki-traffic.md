# Kawasaki Ninja ZX-10R (2007)

The user-supplied `kawasaki_ninja_zx10r_2007.glb` is included in ambient
traffic and the Vehicles model gallery. The eight-model traffic rotation
includes the Kawasaki, the DAF XF tractor-trailer and six other imported
vehicles. The simple City car has been removed; traffic waits for imported
models to load.
It shares existing routes, traffic signals, following distances and ride behavior.

The optimized asset has 28,621 triangles including the rider and occupies
539,956 bytes (about 0.54 MB, from 83 MB). Green fairings, black tires/saddle,
alloy frame/engine and a smoked windshield replace the source's uncolored
material. A helmeted rider wears a charcoal leather suit with green armor,
gloves and boots, posed with hands at the handlebars and feet at the pegs.
The rider and bike are batched into eight shared material groups.

Geometry is welded and simplified, and orientation is normalized to +X forward,
Y-up, unit bike length, grounded at Y=0. In traffic the bike is 0.28 × CAR_SCALE
long, about half a passenger car's length. The rider pose is static; runtime wheel pivots animate rolling and front-wheel steering.
Shared geometry/materials remain cached; each instance owns only its contact
shadow. Loading failures use the remaining imported fleet, and clearing a city
permits a retry without resurrecting old vehicles.

Regenerate without changing the source:

```sh
/Applications/Blender.app/Contents/MacOS/Blender -b \
  --python scripts/convert-kawasaki-ninja.py -- \
  /path/to/kawasaki_ninja_zx10r_2007.glb client/public/models/kawasaki-ninja
```

No author or license is included in the supplied GLB asset metadata; attribution
records its provenance without asserting redistribution terms.

## Verification

With Vite running on port 5173:

```sh
PLAYWRIGHT_MODULE=/tmp/cityzen-browser/node_modules/playwright/index.mjs \
  node scripts/check-kawasaki-traffic.mjs
```

The isolated browser fixture verified green bodywork and rider materials on
live traffic meshes, plus three motorcycles among 24 vehicles,
driving and turning, eight rebuild cycles with stable geometry/texture counts,
load failure and retry, and clearing during a pending load. No uncaught page
errors occurred. Median frame intervals were 16.7 ms with and without the bike
in this desktop fixture. See `kawasaki-traffic-results.json`.

The model was visually inspected in traffic and in the model gallery. The
client TypeScript/Vite production build passed. Khronos glTF validation reported
zero errors and zero warnings (`kawasaki-validation.json`).
