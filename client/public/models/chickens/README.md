# Chickens

A hen, a rooster and a chick for the yards of chicken farms, drawn by `client/src/world/GrazingAnimals.ts`.

Source: `Chickens+.3ds`, a low-poly mesh of a rooster, two hens and a chick (5,228 triangles) without its texture
images. Its origin and licence are not recorded yet; settle them before this asset ships.
The 3DS file is not in Git: keep it at `client/assets-src/chickens.3ds`.

`npm run models:chickens` (`scripts/build-chickens.mjs`) splits the birds apart and writes `chickens.glb` with three
meshes: `hen` (1,492 triangles), `rooster` (1,688) and `chick` (556). Each faces +X, stands at Y=0, and is
normalized to one unit long. There is no texture: the script paints vertex colours by body region (the hen is white,
so the game can tint individuals), and because the source has no rig it bakes the poses itself. The base shape is
the standing bird, followed by eight equally spaced walk frames and one pecking pose, as in the dairy cow.
