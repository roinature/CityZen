# Wild grass

Tufts of wild grass for a town's open ground, placed by `client/src/world/WildGrass.ts`.

Source: a wild grass patch FBX (two patches, each about a metre across and 0.9 m tall, with every blade modelled:
6,700 and 8,300 triangles). Its origin and licence are not recorded yet; settle them before this asset ships.
The FBX is not in Git: keep it at `client/assets-src/wild-grass.fbx`.

`npm run models:wild-grass` (`scripts/build-wild-grass.mjs`) rebuilds each patch as a few broad blades and writes
`wild-grass.glb`: for each patch a `near` mesh (36 blades, 360 triangles) and a `far` mesh (12 blades, 72 triangles),
in metres, standing on the origin. Every triangle is written facing both ways, so the material is single sided.
There is no texture: blades carry a dark-to-light vertex shade, normals lean up as the ground's do, and the game
tints the tufts to its ground.
