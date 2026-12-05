# TerraPoly plains

User-supplied file: `terrapoly_plain_1_plains_631267.glb`.
The GLB identifies its generator as `THREE.GLTFExporter r186` and contains
terrain, water, trees, rocks, and an embedded terrain colour texture.

No author, source URL, or license was supplied or embedded in the file.
Distribution permission remains unverified; this is not a license grant.

`client/src/world/Countryside.ts` grades the landscape at load time: a flat
64 × 64 city at y=0, an eight-unit clear shoulder, a smooth twenty-unit
transition into the hills, and a level entrance corridor. The model spans
256 × 256 world units. Trees and rocks touching the city/entrance are removed,
and remaining props follow the graded ground. The submerged source water
plane is omitted. Existing Earth-site water and slope rules remain unchanged.
