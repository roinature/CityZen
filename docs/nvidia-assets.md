# NVIDIA props in CityZen

Three modified NVIDIA SimReady models are enabled in the normal street-furniture
pass: green litter bins replace procedural sidewalk bins, and storage crates and
wood pallets alternate beside industrial streets. Existing cities gain them on
load; no save migration is required. Placement follows the existing rules for
straight roads, water avoidance, and keeping fleet driveways clear.

| Asset | Original triangles | Converted triangles | GLB bytes |
| --- | ---: | ---: | ---: |
| `bin_waste_a01` | 44,723 | 1,197 | 35,976 |
| `crate_black_a02` | 58,612 | 6,832 | 146,968 |
| `pallet_wood_recycled_a05` | 9,173 | 399 | 15,372 |

The three GLBs total 198,316 bytes (194 KiB), with 92.5% fewer triangles than the
source geometry. The crate retains its perforations, which limit how far it can
be simplified. These are stylized derivatives, with simplified surfaces visible
at very close range. The source library's RTX textures and simulation physics
are deliberately omitted; there are no asset texture downloads or runtime mesh
decoders. Source instance transforms are realized during import so articulated
parts such as the bin lid stay assembled.

`NvidiaProps.ts` loads the GLTFLoader chunk and models only when a city needs
props, caches immutable geometry/materials across city changes, and creates one
InstancedMesh per type. Rebuilding disposes instance buffers while keeping the
shared resources. Aggregate bounds support frustum culling. There is no per-frame
prop update. Existing bins stay visible if loading fails, and a later layout
rebuild retries the download. Late loads use the latest placements; clearing a
city cancels its placements.

The source revision, modifications and asset sizes are recorded in
`client/public/models/nvidia/manifest.json`. Attribution and the full CC BY 4.0
license ship alongside the models in every static/desktop build. See also
`THIRD_PARTY_NOTICES.md`.

## Rebuild assets

The committed GLBs require no authoring tools at runtime. To regenerate them,
use Python 3 and Blender (tested with Blender 5.3):

```sh
python3 scripts/download-nvidia-assets.py /tmp/cityzen-simready
/Applications/Blender.app/Contents/MacOS/Blender -b -t 2 \
  --python scripts/convert-nvidia-assets.py -- /tmp/cityzen-simready
```

The downloader pins NVIDIA's revision and fetches the USD layers and licenses
without downloading the large RTX textures. Blender reports missing texture
warnings during import; the converter intentionally replaces those materials.

## Browser validation

Start Vite with `npm run dev -w client -- --host 127.0.0.1`. The browser check uses
a fresh, isolated Chrome profile and instruments the served application response
without changing `main.ts` or the user's saves. It renders the actual game scene,
HUD, lighting and postprocessing with a deterministic 1,598-building test layout,
including 37 bins, 18 crates and 42 pallets. The simulation is paused so both
rendering comparisons use the same state.

```sh
npm install --prefix /tmp/cityzen-browser playwright --no-audit --no-fund
PLAYWRIGHT_MODULE=/tmp/cityzen-browser/node_modules/playwright/index.mjs \
  node scripts/check-nvidia-assets.mjs
```

Set `CHROME_PATH` for a different Chrome installation, or `QA_OUTPUT` for a
different output folder. Default output is `/tmp/cityzen-nvidia-qa/`: city and
close-up screenshots plus `results.json`. The script compares two alternating
baseline/asset runs, with 180 frame samples each, at 1440 × 1000 and pixel ratio
1. It counts all render passes, checks repeated rebuilds for resource growth,
clearing during asynchronous loading, failed-download fallbacks, and retry
recovery. Timings describe this local Chrome run, not mobile hardware or an
unrestricted maximum frame rate; requestAnimationFrame is display-paced.

### Results — December 1, 2026

Local headless Google Chrome 158 on macOS, using the actual game renderer:

| Measurement | Procedural baseline | NVIDIA props |
| --- | ---: | ---: |
| Median frame interval, both runs | 16.7 ms | 16.7 ms |
| 95th percentile frame interval | 16.8 ms | 16.7–16.8 ms |
| Draw calls across all passes | 50 | 51 |
| Triangles across all passes | 442,076 | 623,139 |
| Resident textures | 13 | 13 |

Both variants stayed around 60 FPS at this display pace. Rendered triangles rose
by 41%; mobile GPUs and larger layouts have not been benchmarked. The models are
most useful at street/close city zoom, and bring little visual benefit when
viewing an entire city.

The browser run reported zero uncaught errors. Twelve repeated rebuilds kept
resident geometry/texture counts at 39/13. Clearing placements before an
asynchronous load resolved left the group empty. Blocking all GLB downloads kept
the two procedural bin batches visible; unblocking and rebuilding recovered all
three models. Full measurements are in `nvidia-assets-results.json`.

City and individual-model screenshots were inspected in the actual game scene.
The models are grounded on the sidewalk and scaled to neighboring street
furniture. The bin lid/pedal instance transforms are retained, and the crate's
perforations and pallet slats remain visible. Materials intentionally use the
game's simpler palette rather than the original photorealistic RTX appearance.

`npm run build -w client` and `git diff --check` passed. The client build retains
its existing large-main-chunk and outdated Browserslist-data warnings.
