# Kansai Spirit 3.0 TDI

The user-supplied van appears in ambient traffic and in Menu → Model Gallery.
Ambient traffic cycles through eight models: pickup, Cheetah, Mini, Civic,
Fiesta, Kansai Spirit, Kawasaki and DAF XF tractor-trailer. Existing routes,
traffic controls and ride-along behavior apply to the van.

## Conversion

```sh
/Applications/Blender.app/Contents/MacOS/Blender -b --disable-autoexec -t 2 \
  --python scripts/convert-kansai-spirit.py -- \
  /Users/roibenhaim/Downloads/kansai-spirit-30-tdi \
  client/public/models/kansai-spirit
```

The original files remain untouched. The converted asset has 23,597 triangles
(from 477,193) and occupies 1,278,472 bytes. Hidden cabin faces are removed;
exterior geometry is simplified; diffuse textures are embedded at up to 512px.
Glass is opaque and doors are static. Runtime wheel pivots animate rolling and steering. The unit-length GLB is Y-up,
grounded and faces +X. Runtime geometry uses the existing 0.52 traffic scale
and contact shadow, with shared geometry/textures and per-car paint materials.

The supplied folder has no author or license metadata. This is recorded in
the asset attribution and third-party notices; no redistribution terms are inferred.

## Verification

With Vite running on port 5173:

```sh
PLAYWRIGHT_MODULE=/tmp/cityzen-browser/node_modules/playwright/index.mjs \
  node scripts/check-kansai-traffic.mjs
```

An isolated browser fixture checks four Kansai vans among 28 cars, driving and
turning, eight rebuild cycles, load failure and retry, and clearing during a
pending load. All passed with no uncaught page errors. Resource counts stayed
at 175 geometries and 32 textures across rebuilds. Median frame intervals were
16.7 ms in the desktop fixture with and without the van; this is not a mobile
performance measurement. See kansai-traffic-results.json.

The van was visually inspected in the city and loaded successfully in the model
gallery (six mesh batches, zero page errors). Client TypeScript/Vite build passed.
Khronos glTF validation found zero errors and zero warnings, plus one informational
unused UV attribute on the opaque glass primitive; see kansai-validation.json.
