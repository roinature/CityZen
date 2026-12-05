# 2009 Ford Fiesta Zetec S

The Fiesta appears in ambient traffic and in the Model Gallery under Vehicles.
Ambient traffic cycles through eight models: pickup, Cheetah, MINI, Civic,
Fiesta, Kansai Spirit, Kawasaki and DAF XF tractor-trailer. Fiesta cars use the
existing traffic palette, routes, signals, spacing and ride-along system.

## Source and conversion

Imported from the supplied `2009-ford-fiesta-zetec-s/source/FIESTA.zip`.
The supplied files contain no author or license details; redistribution terms
remain unverified. See the attribution file beside the model.
The original download is unchanged.

The source is ASCII FBX, which Blender cannot import directly. Extract the ZIP
into a temporary directory, then run from the repository root:

```sh
node scripts/prepare-fiesta.mjs /tmp/cityzen-fiesta-source/FIESTA.fbx /tmp/cityzen-fiesta-source/meshes.json
/Applications/Blender.app/Contents/MacOS/Blender -b --disable-autoexec -t 2 \
  --python scripts/convert-fiesta.py -- \
  /tmp/cityzen-fiesta-source/meshes.json /tmp/cityzen-fiesta-source client/public/models/fiesta
```

The self-contained GLB contains 27,442 triangles (source: 32,321), eleven
material batches and embedded textures capped at 512px. It is 1,732,888 bytes,
unit length, grounded, Y-up and faces +X. Runtime applies the existing vehicle
scale. Paint is recolorable; glass uses opaque PBR; doors are static, while runtime wheel pivots animate rolling and steering.
Geometry, textures and static materials are shared. Instances own their paint
and contact shadow. Traffic waits for an imported model to be ready; failed loads use the remaining
imported fleet and can retry after clearing the fleet.

## Verification

With Vite running on port 5173:

```sh
PLAYWRIGHT_MODULE=/tmp/cityzen-browser/node_modules/playwright/index.mjs \
  node scripts/check-fiesta-traffic.mjs
```

The browser fixture checks 24 cars with four of each vehicle type, driving and
turns, eight rebuilds, failed-download recovery and clearing during loading.
All passed with zero uncaught errors. Geometry/texture counts stayed at 167/27
across rebuilds. Alternating display-paced measurements held a median 16.7ms
and p95 16.7–16.8ms; these desktop measurements do not establish mobile performance.
The model was visually inspected in the game, and its gallery entry loaded.

Client production build and 19 traffic/service tests passed. Khronos glTF
validation reported zero errors and warnings, with four informational messages
(three unused UV attributes and one non-power-of-two texture).
See `fiesta-traffic-results.json` and `fiesta-validation.json` for results.

The source-axis conversion was corrected after a backward-facing Fiesta was
reported in traffic. The exported geometry now points nose-first along +X;
the previous export pointed along -X despite its manifest. A regression in
`client/tests/fiesta.test.ts` checks the actual GLB's rear roof aerial lies
behind the centre on -X. All seven ambient models were also rendered together
at yaw zero to verify the Fiesta now matches the fleet's forward direction.
