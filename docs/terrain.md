# TerraPoly countryside

The user-supplied plains GLB is loaded by `client/src/world/Countryside.ts`
and attached by `createTerrain`. It surrounds the existing 64 × 64 city
with a 256 × 256 landscape. Terrain inside the city and an eight-unit
shoulder is flattened below the unchanged y=0 build surface. A twenty-unit
smooth transition retains the outer hills. The entrance corridor stays level
to the landscape boundary, and the landscape edges blend down to the ground.

Trees and rocks are separated into connected mesh components, cleared from
the city and entrance, and translated onto the graded terrain. Prop proportions
are preserved while the landscape is expanded horizontally. The original water
plane is submerged under the source terrain and is omitted.

The default city's ground uses the matching part of the model's embedded
texture. Earth-site maps still override that ground, with the existing water,
slope, and grading rules. The model is decorative scenery; the city simulation,
build picking, roads, and explore movement continue using their flat ground.
Existing procedural terrain and trees remain available if the model fails to
load. Source/license status is recorded next to the asset.

## Verification

With Vite running on port 5173:

```sh
node scripts/check-terrain.mjs
```

Set `PLAYWRIGHT_MODULE` to an installed Playwright entry point if it is not
available locally. `CHROME_PATH` and `QA_OUTPUT` can override the browser
and output directory. The default output is `/tmp/cityzen-terrain-qa`.

The browser check samples all city grid intersections and the entrance corridor,
checks prop clearance and retained hills, places roads and service buildings,
checks screen picking, switches Earth sites before/after model loading, and
simulates a failed GLB request. It saves city/overview screenshots and results.
Also run `npm run build -w client` to check types and production packaging.
