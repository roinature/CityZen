# Tripo vehicle collection

Most of this collection is now in the Modern Extras pack, `dlc/modern-extras`. Three cars, three buses and the vintage
tram stay here, and everything below holds for both. The importer writes each model back where it lives.

Local GLBs supplied by the user: seven from `Downloads/icons-tripo`, eighteen
from `Downloads/cars` and ten from `Downloads/bus`. The original files remain outside the repository. No assets
were downloaded.

Rebuild from those files with:

```sh
node --max-old-space-size=8192 scripts/import-tripo-cars.mjs /path/to/icons-tripo [id ...]
node --max-old-space-size=8192 scripts/import-tripo-cars.mjs /path/to/cars [id ...]
node --max-old-space-size=8192 scripts/import-tripo-cars.mjs /path/to/bus [id ...]
```

The importer turns each model to unit length, +X forward, +Y up, with its lowest vertex at Y=0.
It handles exports split into parts (up to 216, each with its own
textures). It joins them into one mesh, packs their textures into one atlas
(2048 paint, 1024 normal, 512 roughness/metal), simplifies to at most 60,000 triangles (40,000 for a bus) and
compresses the geometry with meshopt. `scripts/lib/tripoCars.mjs` lists the cars,
their headings, and the repairs to files exported with parts out of place: the
hatchback, the muscle car's doors and an Ecto-1 wheel. The camper's file holds
two vehicles; only the complete one is used.

Each JSON records the source filename and the geometry and file-size reductions.

The off-road pickup and the M1 Abrams came later, from `Downloads/buildings`.

The 25 road vehicles join ambient traffic, and all but the tailfin coupe, camper and
Ecto-1, which are longer than a parking bay, stand in parking lots. The three motorcycles
use the existing rider, entry, lean and handling systems. The haunted carriage
uses horse-drawn handling. The airship circles a city's airports and clears the
surrounding terrain and rooftops. All of them appear in the model gallery.
The nine buses are what the bus depots send out in the modern city, picked at random,
with the line's number on a sign at each end. One waits on
each depot's forecourt, with or without a line, and is the next to leave. Tripo painted the city bus's windscreen on
its rear; its cab, doors and mirrors decide which end leads. The vintage tram, supplied as
"vintage bus", runs on electrified track, cut at its joint into two cars. The three
shelters from the same folder are in `../tripo-bus-stops`.
The Abrams is never in traffic. One stands in the yard of each barracks in a modern town: it turns on the
spot, shoves cars aside and takes no dents. Its turret is part of the one mesh, so it neither turns nor fires.
Exclusive historical culture fleets retain their own vehicles.

The prepared models are fused textured meshes: they do not have separate door,
wheel, horse-leg or propeller animation rigs. Existing rigged vehicles are retained.

Validate against a running Vite development server:

```sh
node scripts/check-tripo-vehicles.mjs
```

This checks gallery entries, scale, grounding, ambient loading, boarding all
road vehicles, and airship movement and removal. It writes a contact sheet to
`/tmp/cityzen-tripo-vehicles.png` without opening or changing player saves.
