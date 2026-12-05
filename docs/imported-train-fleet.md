# Imported train fleet

All rendered trains now use the supplied, optimized GLB models. The procedural
box/cylinder train renderer has been removed, including its express, freight,
and loading/failure fallback variants.

| Service | Model / formation |
| --- | --- |
| Commuter | Transperth (2 cars), G:link (7 sections), Old Tram (1 car), Class 47 (4 cars) |
| Express | Class 47 + Mk2 coach + Mk2 coach + Class 47 |
| Freight | Class 47 + Mk2 coach + Mk2 coach + Class 47 |

Express and freight keep their service types, speeds, stops and routing rules.
They share the available Class 47 passenger formation; the supplied imports have
no dedicated freight wagon model. Commuter IDs divisible by four use Class 47;
remaining multiples of three use Old Tram; remaining even IDs use G:link; the
rest use Transperth. On an unwired route, an electric-only tram choice switches
to the imported Transperth unit. Both trams still require a fully wired route.

A first dispatch reserves its formation using empty groups while the GLBs load.
These groups contain no geometry or materials. The train holds its departure
position and cannot be boarded until its model arrives. The loader replaces the
empty groups with shared imported geometry. No simple stock appears temporarily.
If loading fails, the waiting service is retired and further dispatches of that
model are suppressed until a city clear/reload resets the failed status. Other
loaded stock can continue to run. Clearing while loading cannot recreate trains.

## Validation

With Vite running on port 5173:

```sh
PLAYWRIGHT_MODULE=/tmp/cityzen-browser/node_modules/playwright/index.mjs \
  node scripts/check-imported-train-fleet.mjs
```

The isolated browser check exercises all four commuter models, express and
freight on plain rail, both tram choices switching to imported Transperth on
plain rail, delayed downloads with zero substitute geometry and no movement,
failed downloads removing waiting services/preventing respawns, and successful
retry after clear. Results are in `imported-train-fleet-results.json`.

The individual model checks now measure imported stock only; historical
procedural benchmark numbers in their documentation describe earlier conversion
comparisons. No test-only procedural factory remains in the runtime.

The fleet check and all four individual model browser regressions passed with
zero uncaught browser errors. The full workspace build and whitespace checks
passed; the build retains its existing chunk-size and Browserslist-data warnings.
