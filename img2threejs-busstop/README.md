# Bus stop shelter: generator source

Procedural Three.js model of a single-bay street bus shelter, reconstructed from one reference photo with
[img2threejs](https://github.com/img2threejs/img2threejs). The game uses the baked GLB in
`client/public/models/bus-stop/`; this folder is only what is needed to regenerate it.

- `reference.jpg`: the photo, "Bus stop at Gayhurst Road, Dallington, Christchurch" by Michal Klajban, Wikimedia Commons, CC BY-SA 4.0.
- `object-sculpt-spec.json`: the sculpt spec (metres, origin at the shelter's centre).
- `src/createObjectModel.ts`: factory generated from the spec, `createBusStopShelterModel()`.
- `harness/glass-frit-{1,2,3}_albedo.png`: per-pane crops of the photo, loaded by the factory (the only maps the bake uses).
- `harness/export.ts`: bake page. `harness/glbview.ts`: viewer for the baked GLB. `savesrv.py`: static server with a `POST /save` endpoint.

Re-bake (re-running it reproduces `bus-stop.glb` byte for byte):

```sh
node_modules/.bin/esbuild img2threejs-busstop/harness/export.ts --bundle --outfile=img2threejs-busstop/harness/export.js --alias:three=node_modules/three
cd img2threejs-busstop && python3 savesrv.py &          # serves 127.0.0.1:8766, writes ./out/
# open http://127.0.0.1:8766/harness/export.html in a browser; out/bus-stop.glb appears
```

Delete `out/` and `harness/export.js` afterwards, then copy the GLB into `client/public/models/bus-stop/`.
The per-pass review scripts, evidence maps and renders from the original build were removed; they are in git history.
