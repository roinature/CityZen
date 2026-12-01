# Third-party notices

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
