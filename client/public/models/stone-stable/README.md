# Stone stable

The stable on the cattle and horse farms of culture packs with `"farmBarn": "stone-stable"` in their `pack.json`,
in place of the red barn. Placed by `client/src/world/FarmModels.ts`.

`npm run models:stone-stable` (`scripts/build-stone-stable.mjs`) models it from scratch and writes `stone-stable.glb`:
one mesh of about 11,000 triangles in metres with vertex colours and no texture. It keeps to the barn's plot and
layout: the hall's footprint is centred on the origin at Y=0, the awning is on +Z and the gate faces -X.
