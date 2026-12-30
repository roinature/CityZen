# Tripo vehicle collection

Seven local GLBs supplied by the user from `Downloads/icons-tripo`.
The original files remain outside the repository. No assets were downloaded.

Rebuild from those files with:

```sh
node scripts/import-tripo-vehicles.mjs /path/to/icons-tripo
```

The importer welds matching position/UV pairs, simplifies with meshoptimizer,
preserves texture seams, UVs and original PBR maps, and normalizes each model
to unit length, +X forward, +Y up, with the lowest surviving vertex at Y=0.
Each JSON records the source filename and the geometry and file-size reductions.

The six road vehicles join ambient traffic and parking lots. The two motorcycles
use the existing rider, entry, lean and handling systems. The haunted carriage
uses horse-drawn handling. The airship circles a city's airports and clears the
surrounding terrain and rooftops. All seven appear in the model gallery.
Exclusive historical culture fleets retain their own vehicles.

The source models are fused textured meshes: they do not have separate door,
wheel, horse-leg or propeller animation rigs. Existing rigged vehicles are retained.

Validate against a running Vite development server:

```sh
node scripts/check-tripo-vehicles.mjs
```

This checks gallery entries, scale, grounding, ambient loading, boarding all six
road vehicles, and airship movement and removal. It writes a contact sheet to
`/tmp/cityzen-tripo-vehicles.png` without opening or changing player saves.
