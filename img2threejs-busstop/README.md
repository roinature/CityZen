# Bus stop shelter: generator source

Procedural Three.js model of a single-bay street bus shelter, reconstructed from one reference photo with
[img2threejs](https://github.com/img2threejs/img2threejs). The game uses the baked GLB in
`client/public/models/bus-stop/`; this folder is only what is needed to regenerate it.

- `reference.jpg`: the photo, "Bus stop at Gayhurst Road, Dallington, Christchurch" by Michal Klajban, Wikimedia Commons, CC BY-SA 4.0.
- `object-sculpt-spec.json`: the sculpt spec (metres, origin at the shelter's centre).
- `src/createObjectModel.ts`: factory generated from the spec, `createBusStopShelterModel()`.
- `harness/glass-frit-{1,2,3}_albedo.png`: per-pane crops of the photo, loaded by the factory (the only maps the bake uses).
- `harness/export.ts`: bake page. `harness/glbview.ts`: viewer for the baked GLB. `savesrv.py`: static server with a `POST /save` endpoint.

Re-bake with Chrome installed (or set `CHROME_PATH` to a Chromium executable):

```sh
npm run models:bus-stop
npm run models:bus-stop -- --check # compare against the shipped GLB without writing
```

The script bundles the export page in memory, serves it locally, waits for the
glass textures, checks the GLB header and measurements, then writes
`client/public/models/bus-stop/bus-stop.glb` only if the bake changed. It prints
the SHA-256 digest and whether the result matches the shipped asset.

To recapture the current generated factory for review:

```sh
npm run models:review -- bus-stop optimization-pass
```

This writes six views, Tier 1 diagnostics and a comparison sheet under
`renders/`. It does not generate the factory or record a review decision;
use the img2threejs skill's state and pass gates for those steps. Generated
renders are ignored by Git. Add `--reuse` to rerun diagnostics and the sheet
from existing captures, or `--record` to write Tier 1 results into the sculpt
spec for the skill's pass gate. A failing Tier 1 check still writes the sheet and
exits with an error. The original evidence maps and pass history remain in
git history.
