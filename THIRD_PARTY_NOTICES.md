# Third-party notices

## GroundsJS

The local deformable mud surface uses the reactive-ground module from
[GroundsJS](https://github.com/maxliebscher/GroundsJS), revision
`eee4dfd0efb38089d8eda4dfe4fd87df71a79129`, by Max Liebscher.
It is licensed under Apache License 2.0. The source snapshot, license and NOTICE
are in `client/src/vendor/groundsjs/`; the license and NOTICE also ship in
`client/public/third-party/groundsjs/`.

## Phosphor Icons

The icons of the touch controls are from [Phosphor Icons](https://github.com/phosphor-icons/core).

MIT License

Copyright (c) 2023 Phosphor Icons

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## nipplejs

The movement stick on touch screens is [nipplejs](https://github.com/yoannmoinet/nipplejs).

MIT License

Copyright (c) 2025 Yoann Moinet <yoann.moinet@gmail.com>

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## citygen

The facade window shader, the default city palette and the town planning
vocabulary are adapted from [citygen](https://github.com/hxtnv/citygen).

MIT License

Copyright (c) 2026 hxtnv

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## manhattan-free-roam

The post-processing glow (bright pass, downsample and upsample chain) and the
colour grade in `client/src/scene/PostProcessing.ts` are adapted from
[manhattan-free-roam](https://github.com/huangserva/manhattan-free-roam).

MIT License

Copyright (c) 2026 The manhattan-free-roam authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## NVIDIA SimReady Assets

CityZen includes modified `bin_waste_a01`, `crate_black_a02`,
and `pallet_wood_recycled_a05` models by NVIDIA from
[NVIDIA SimReady Assets](https://huggingface.co/datasets/nvidia/simready-assets),
revision `99bb6c7c1247ff3a1f63e484996336e9e35b9cf8`, under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
Geometry was simplified, physics/UVs/textures removed, materials replaced with
vertex colors, pivots/scales normalized, and USD converted to GLB.
The attribution and full license ship in `client/public/models/nvidia/`.

## Transperth A-series train

The commuter train is adapted from **Transperth A-series Electric Passenger
Train**, created by [JoTrain](https://www.jotrain.com.au/), under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
[Original model](https://sketchfab.com/3d-models/transperth-a-series-90s-electric-passenger-train-2be42ce40ccd4fc0bfcf1eee2fa0ce43).
Interiors and source animation were removed, geometry simplified, the exterior
atlas resized, materials rebuilt, carriages separated, transforms/pivots/axes
normalized, and FBX converted to GLB. Runtime proportions fit the game's railway.
Attribution and the full license ship in `client/public/models/transperth/`.

## Chevrolet pickup truck

Some ambient traffic uses a modified **Chevrolet Pickup Truck** by **Artie61**,
[Blend Swap #92893](https://blendswap.com/blends/view/92893), under the
[CC BY 3.0 license](https://creativecommons.org/licenses/by/3.0/) accompanying
the supplied download. Geometry was simplified, modeling modifiers baked,
legacy shaders replaced with PBR materials, ground geometry removed, mesh data
and normals repaired, pivots/axes normalized, and Blender converted to GLB.
CityZen fits the model to its traffic footprint and varies the paint color.
Attribution and the supplied license ship in `client/public/models/chevrolet-pickup/`.

## Gold Coast G:link Flexity 2 tram

Some commuter services use **Gold Coast G:Link Light Rail Tram | Flexity 2** by
[JoTrain](https://www.jotrain.com.au/), under the **CC BY 4.0** license supplied
with the model. [Original model](https://sketchfab.com/3d-models/none-a6299a7c02564329891de44e837dbf6d).
Interiors and source animation were removed, three exterior atlases resized,
materials rebuilt, seven sections separated, geometry batched, transforms baked
and proportions fitted to the miniature railway. The FBX was converted to GLB.
Attribution and the full license ship in `client/public/models/glink/`.

## Old Tram

The vintage commuter tram is adapted from **Old Tram** by **FOXYSCA**.
[Original model](https://sketchfab.com/3d-models/old-tram-9d8bdac6310a46ef9cc2aaf0f9c9768a).
The matching listing identifies the license as **Sketchfab Free Standard**;
[license terms](https://sketchfab.com/licenses).
Geometry was simplified, materials and lighting rebuilt, textures and decals
resized, mesh data/normals repaired, and transforms fitted to the miniature
railway. OBJ was converted to GLB. Credits and source-license information ship
in `client/public/models/old-tram/`.

## British Rail Class 47 and Mk2 coaches

Some commuter services use **British Rail Class47** by **Yakpower
(Alexios_Apokaukos)**, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
[Original model](https://sketchfab.com/3d-models/british-rail-class-47-af36735489404fd9bc5dd6aa8e76295c).
Detailed cab interiors, skeletons and duplicate posed coach were removed;
exterior geometry simplified; textures resized/recompressed; materials, windows
and lamps rebuilt; coach centreline aligned; transforms/normals baked and
proportions fitted to the miniature railway. The source GLB became two reusable
GLB templates. Credits and the full license ship in `client/public/models/class47/`.

## Cheetah supercar

Ambient traffic includes **Generic Supercar "Cheetah"** by **mk2design**, under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
[Original model](https://sketchfab.com/3d-models/generic-supercar-cheetah-f5420af7b30c4e8c874be33cc58724f2).
Geometry was simplified, textures resized/compressed, source shadow removed,
PBR materials rebuilt, axes/scale normalized and FBX converted to GLB.
Credits and the full license ship in `client/public/models/cheetah/`.

## Mini Countryman JCW

Ambient traffic includes **Mini Countryman JCW** by **Mona x Supercars (Car2022)**,
under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
[Original model](https://sketchfab.com/3d-models/mini-countryman-jcw-245e61c347da4912aa5d99a690a821b3).
Overlapping tires and cabin interior were removed, exterior simplified, diffuse
textures resized/compressed, PBR materials rebuilt, axes/scale normalized and
source glTF converted to GLB. Runtime body paint varies; contrasting roof stays red.
Credits and the full license ship in `client/public/models/mini-countryman/`.

## 1989 Honda Civic DX Hatchback

Ambient traffic includes **1989 Honda Civic DX Hatchback** by **OUTPISTON**.
[Original model](https://sketchfab.com/3d-models/1989-honda-civic-dx-hatchback-7655ee9ebb5e4db791001b5a69e6e491).
The source and modified GLB use
[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/): attribution,
noncommercial use and share-alike apply. Commercial distribution requires
separate permission from the rights holder.
Cabin removed, geometry simplified, materials rebuilt, transmission shaders
replaced, axes/scale normalized and GLB optimized. Runtime paint varies.
Credits and the full license ship in `client/public/models/civic/`.

## SH-60B Seahawk helicopter

Explore mode includes **SH-60B Seahawk Helicopter** by **Muhamad Mirza Arrafi**,
under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
[Original model](https://sketchfab.com/3d-models/sh-60b-seahawk-helicopter-558373489bc145e292342efbe4b982ed).
Detailed cabin removed, exterior simplified, missing OBJ materials rebuilt,
body atlas resized/compressed, glass made opaque, axes/scale normalized and
rotor pivots separated. OBJ converted to GLB with animated rotors at runtime.
Credits and full license ship in `client/public/models/seahawk/`.

## 2009 Ford Fiesta Zetec S

Ambient traffic and the model gallery include a modified version of the
user-supplied **2009 Ford Fiesta Zetec S** (`source/FIESTA.zip`). The supplied
archive contains no attribution or license file; the author and redistribution
terms remain unverified. No redistribution license is asserted here.

Changes include conversion from ASCII FBX to GLB, normalized orientation and
scale, embedded textures resized to 512px maximum, simplified alloy wheels,
opaque glass and recolorable paint. Provenance is recorded in
`client/public/models/fiesta/ATTRIBUTION.txt`.

## PUBG Mobile helicopter and helipad

Two separate models converted from the user-supplied `pubg-mobile-helicopter`
FBX and textures. The supplied folder has no author or license metadata; none
is inferred. Geometry was split into separate helicopter/platform assets and
rigid rotor parts, materials rebuilt, textures compressed and axes normalized.
Provenance is recorded in `client/public/models/pubg-helicopter/ATTRIBUTION.txt`.

## Kansai Spirit 3.0 TDI

Ambient traffic and the model gallery include the user-supplied
**Kansai Spirit 3.0 TDI** from `kansai-spirit-30-tdi`. The supplied folder has
no author or license metadata; no redistribution license is asserted.
FBX was converted to GLB, hidden cabin faces removed, geometry simplified,
diffuse textures resized/compressed, materials rebuilt and axes/scale normalized.
Provenance is recorded in `client/public/models/kansai-spirit/ATTRIBUTION.txt`.

## Cargo Ship 09 Variant B

Cargo traffic and the model gallery include the user-supplied **Cargo Ship 09
Variant B**, converted from `cargo-ship-09-variant-b/source/Cargo Ship 09b.zip`.
The supplied archive contains no author or license metadata; no redistribution
license is asserted. Geometry was simplified, meshes joined, textures resized
and embedded, materials made opaque, and orientation, scale and waterline
normalized. Provenance is recorded in `client/public/models/cargo-ship/ATTRIBUTION.txt`.

## Freight port equipment and buildings

The freight port and model gallery use user-supplied control tower, gantry,
container, and reach-stacker models. The files came with no author or license
documentation. The assets were converted, scaled, and optimized for CityZen.
Source filenames and conversion details are in
`client/public/models/freight-port/ATTRIBUTION.txt`.

## Waterfront boat fleet

Six user-supplied FBX and 3DS models appear in water traffic and the model
gallery. The source files came with no author or license documentation.
The GLBs have simplified geometry and normalized axes, dimensions and waterlines.
Missing texture references were replaced with material colors. Source filenames
are recorded in `client/public/models/boats/ATTRIBUTION.txt`.

## GRANDWHIS residential environments

Canal Ward W043 and Crimson Relay W045 v0.3.0 are supplied GRANDWHIS
environments used in medium-density residential zones. Original documentation
and component attribution are preserved beside each model in
`dlc/modern-extras/credits/canal-ward/` and `dlc/modern-extras/credits/crimson-relay/`.
The sedan component derives from gen-car-sedan-1 in the Almond generated asset
library (https://github.com/liangjunglj-cpu/almond-mcp), under CC BY 4.0
(https://creativecommons.org/licenses/by/4.0/), rescaled, recoloured and placed
by the asset author. Typography uses Chakra Petch under SIL OFL 1.1.

## 2007 Kawasaki Ninja ZX-10R

Ambient traffic and the model gallery include the user-supplied
`kawasaki_ninja_zx10r_2007.glb`. No author or license is included in its
asset metadata; no redistribution license is asserted. Geometry was welded
and simplified, embedded textures resized, and axes, pivot and scale normalized.
A green/black finish and a helmeted, seated rider were added. Provenance is recorded in
`client/public/models/kawasaki-ninja/ATTRIBUTION.txt`.

## Renderpeople animated citizens

Sidewalk NPCs and the model gallery use the user-supplied Renderpeople models
Nathan (walking), Sophia (idling) and Manuel (dancing). The FBX models were
converted to animated GLB, geometry simplified and diffuse textures resized.
The supplied archives contain no license text; no redistribution license is
asserted. Provenance is recorded in `client/public/models/renderpeople/ATTRIBUTION.txt`.

## Kenney Furniture Kit

House and apartment interiors use selected GLB models from **Furniture Kit 2.0**
by Kenney (https://kenney.nl/assets/furniture-kit), licensed under **CC0 1.0**.
The original license and download provenance are preserved in
`client/public/models/kenney-furniture/`. Models are scaled and rotated at runtime.

## DAF XF 2013 tractor-trailer

Ambient traffic includes an optimized GLB derived from the user-supplied
`Truck/3Dmodels/DAF_XF_2013.obj` and `Truck/Textures` bundle. The download
contains no author, source URL, or license metadata; no redistribution license
is asserted. Hidden cab/interior faces were removed, the mesh was reduced from
905k source faces to about 34k triangles, exterior textures were resized and
packed, twelve wheel centers were rigged, and the model was normalized to the
traffic coordinate system.
Provenance is recorded in `client/public/models/daf-xf/ATTRIBUTION.txt`.

## Pascal Editor

Building material swatches are from the [Pascal Editor material catalog](https://github.com/pascalorg/editor/blob/main/packages/core/src/material-library.ts).

The furniture and fittings in `client/public/models/pascal-items` are the Pascal Editor's item models (`apps/editor/public/items` in [pascalorg/editor](https://github.com/pascalorg/editor), version 1.1.6), copied unchanged. They are shown in building interiors and in the model gallery.

MIT License

Copyright (c) 2026 Pascal Group Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Draco decoder

`client/public/draco` holds the Draco glTF decoder shipped with three.js (`examples/jsm/libs/draco/gltf`), used to read the compressed Pascal item models. Draco is by Google, under the [Apache License 2.0](https://github.com/google/draco/blob/main/LICENSE).

## Soil Studio

The procedural ground shading in `client/src/world/GroundShader.ts` (tone
variation, damp patches and relief normals) is adapted from
[Soil Studio](https://github.com/achrefelouafi/GrassSystemThreeJS). Its simplex
noise is by Ashima Arts.

MIT License

Copyright (c) 2026 mohamedachrefelouafi

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## WaterThreeJS

The sea drawn in explore mode, `client/src/world/Ocean.ts` (the Gerstner wave
field, detail normals, water colour, sun glints and foam), is adapted from
[WaterThreeJS](https://github.com/achrefelouafi/WaterThreeJS). Its value noise
with derivatives is after Inigo Quilez.

MIT License

Copyright (c) 2026 mohamedachrefelouafi

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## WateryJS

The wakes of boats in explore mode, `client/src/world/WakeField.ts` (the contact
field, bow wave and Kelvin wedge), the foam texture in
`client/src/world/waterGrain.ts`, and the foam and spray shading in
`client/src/world/Ocean.ts` and `client/src/world/explore/BoatSpray.ts`, are
ported from [WateryJS](https://github.com/MaxLiebscher/WateryJS).

MIT License

Copyright (c) 2026 Max Liebscher and WateryJS contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Procedural Buildings

The Haussmann apartment blocks on high-density residential lots
(`client/src/world/Haussmann.ts`) port the French building generator and
materials of
[ProceduralBuildingsThreeJS](https://github.com/achrefelouafi/ProceduralBuildingsThreeJS),
and use its module kit (`client/public/models/haussmann/kit.glb`). The textures
in `client/public/models/haussmann/tex/` are derived from ambientCG sets (CC0).

The New York corner apartments use selected sash, lintel, storefront, awning,
lettering, railing, cornice and air conditioner meshes from the same project's
New York kit (`public/assets/nyc/kit.json` and `kit.bin`, revision
`6c19f1b1f14408353989ad26cda27f1e1ede5e91`). CityZen triangulates the meshes,
converts them to Y-up and stores them in `client/src/world/nycCornerKit.json`. The Chinese corner
apartments use the same process and revision for selected shops, lettering,
awnings, windows, balconies, and street and roof details from
`public/assets/cn/kit.json` and `kit.bin`, stored in
`client/src/world/chineseCornerKit.json`.


MIT License

Copyright (c) 2026 mohamedachrefelouafi

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## ProcThreeTree (TreeGen)

The Flora plants in `client/public/models/flora/` are generated with
[ProcThreeTree](https://github.com/SamG-Coder/ProcThreeTree) and exported by
`scripts/export-flora.mjs`; the export reuses parts of its editor's GLB export.

MIT License

Copyright (c) 2026 SamG-Coder and contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

## Building Surface Textures (Matsynth)

The procedural building surface PBR maps (`plaster_{color,normal,rough}.jpg` and
`stone_{color,normal,rough}.jpg`) in `client/public/textures/street/` were
generated using [Matsynth](https://github.com/xirtus/Matsynth) (Mozilla Public
License 2.0), using its `sandstone_blocks_04` and `worn_plaster_wall` presets.
