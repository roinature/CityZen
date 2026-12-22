# Barn

The barn of cattle and horse farms, placed by `client/src/world/FarmModels.ts`.

Source: `IndustrialBuilding10.3ds`, a gabled hall 24 m long with a lean-to along one side, a pair of gates in one
gable and two cupolas on the ridge, without textures. Its origin and licence are not recorded yet; settle them
before this asset ships. The 3DS file is not in Git: keep it at `client/assets-src/barn.3ds`.

`npm run models:barn` (`scripts/build-barn.mjs`) writes `barn.glb`: one mesh of 4,633 triangles in metres, with the
ridge along X, the lean-to on +Z, the gates facing -X, and the hall's footprint centred on the origin at Y=0.
There is no texture: the script paints vertex colours by part (red walls, grey roofs, pale trim, dark panes).
Door furniture and the lamps under the lean-to are left out.
