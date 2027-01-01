# Tripo bus stops

Three shelters supplied by the user, prepared by `scripts/import-tripo-cars.mjs` (see
`../tripo-vehicles/README.md`): unit length along X, open side toward +Z, lowest point at
Y=0, at most 20,000 triangles. `client/src/world/BusStops.ts` gives their real lengths and
mixes them with `../bus-stop` by where each stop is.

The holes in the glass shelter's panes are in the supplied file.
