# Bus stop shelter, built with img2threejs

Procedural Three.js model of a single-bay street bus shelter, reconstructed from one reference photo
(Wikimedia Commons "Bus stop at Gayhurst Road, Dallington, Christchurch" , CC BY-SA 4.0).

- `src/createObjectModel.ts`: `createBusStopShelterModel()` returns a `THREE.Group` (28 named parts, ~6.4k triangles).
  Also exports look-dev lights, environment, camera framing helper. Needs the map PNGs in `harness/` served next to the page.
- `object-sculpt-spec.json`: the spec the factory is generated from (units: metres, origin = pavement slab centre).
- `harness/`: tiny viewer (`index.html` + `main.ts`; query `?az=35&el=12&light=reference`). Serve over http, not file://.
- `renders/`: pass renders and photo-vs-render comparison sheets.
- Regenerate: `author_spec.py` -> `fix_materials.py` -> `run_pass.sh <pass> --force` (needs the img2threejs skill installed).

Known limits: single view, rear/roof underside inferred; frit pattern is a soft photo crop; flat-paint maps are procedural stand-ins.
