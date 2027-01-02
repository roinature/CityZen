# Tree models

`tree.glb` is the supplied FBX tree, converted by `node scripts/compress-plants.mjs <Tree.fbx>`. `melaleuca-1.glb` through `melaleuca-6.glb` are simplified conversions of the supplied Melaleuca OBJ variants. The renderer randomly instances all available models, scales them to the same height, and tints leaf materials from the active CityZen city-style palette. The OBJ variants use a lightweight procedural trunk while retaining their leaf, blossom, and fruit meshes.

The GLB textures in `textures/` are shared by all six variants. `scripts/prepare-melaleuca-textures.py` regenerates the reduced alpha and foliage textures (requires Pillow); `scripts/convert-melaleuca-trees.mjs` regenerates the GLBs (run with `npm run models:melaleuca-trees`, optionally passing the source directory).

`scripts/simplify-melaleuca-trees.mjs` then thins each GLB to about 6,000 triangles, keeping an even subset of leaves and enlarging them. `npm run models:melaleuca-trees` runs it after conversion; `npm run models:melaleuca-simplify` runs it alone.

`english-oak.glb` is a simplified conversion of the supplied English Oak GLB (about 216,000 triangles, reduced to about 8,000). Unlike the Melaleuca variants it keeps its own bark mesh and smooth normals. `npm run models:english-oak` regenerates the GLB and its `textures/Oak*` from the source GLB (the texture step requires Pillow).

`npm run models:compress-plants` (`scripts/compress-plants.mjs`; needs `cwebp`) is the last step of each of these, and of `npm run models:flora`: it turns the PNG textures into WebP and compresses the geometry with meshopt, without changing any triangle.
