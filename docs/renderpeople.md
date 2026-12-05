# Renderpeople NPCs

City sidewalk citizens use the supplied Nathan walking, Sophia idling and
Manuel dancing models. Placement, population and facing follow the existing
StreetFurniture logic. Each performance stays anchored at its sidewalk position;
this does not add pedestrian pathfinding. The original figures remain visible
while loading and if a download fails.

The models are animated GLBs, about 2.4 MB total, with roughly 2,400 triangles
and an embedded 1024px diffuse texture each. Twelve instanced pose batches
(three people, four animation phases) share CPU skinning at 15 updates/second,
so animation work and draw calls stay bounded as the population grows.
Animations also play in Model gallery → People.

## Rebuild assets

Extract the three supplied ZIPs into separate directories named after each
archive, replacing Windows backslashes in ZIP paths with directory separators.
Then run:

```sh
/Applications/Blender.app/Contents/MacOS/Blender -b \
  --python scripts/convert-renderpeople.py -- EXTRACTED_ROOT \
  client/public/models/renderpeople
```

Source files are read without modification. The converter skips the reference
T-pose, preserves skeleton animation, simplifies geometry and embeds textures.
Provenance is in the asset directory's ATTRIBUTION.txt.

## Validation

`npm run build -w client` checks TypeScript and the production bundle.
With Vite running, `node scripts/check-renderpeople.mjs` uses Playwright and
Chrome in an isolated browser context. Set PLAYWRIGHT_MODULE if Playwright is
installed outside the repository, and QA_URL to change the Vite address.
Checks cover failed downloads and retry, clearing during loading, replacement
counts, all three animated variants, finite geometry, a 2,000-person batch
budget, rendering and gallery playback. Screenshots and results default to
`/tmp/cityzen-renderpeople-qa`.

## Explore walk character

Explore → Walk uses Nathan at 0.1562 world units, 10% above the shared adult baseline, facing
along the controller's +X axis. Each player owns a skeleton and animation mixer;
geometry, textures and source clips are cached across Explore sessions.

The walking clip's original root travel (about 0.237 world units after scaling)
calibrates playback to actual distance moved after collision handling. Running
speeds up the same clip, reversing plays it backwards, and walls stop playback.
Jumping suspends gait progression. There are no supplied run or jump animations.
A balanced pose sampled from the walk provides a standing pose, blended on stop.
First-person view hides the entire figure. Failed loading retains the original
procedural character, and leaving Explore during loading cannot attach a stale model.

`node scripts/check-nathan-walk.mjs` runs an isolated browser harness covering
movement/playback ratios, running, reversing, stopping, blocked movement,
jumping and landing, root drift, first-person visibility, failed loading,
disposal during loading, reentry and a rendered preview. Results default to
`/tmp/cityzen-nathan-walk-qa` (the same Playwright and QA_URL options apply).

Delayed loading is tested after mounting the player at a translated, rotated
city location. Nathan's bounds are measured before attaching him to that player,
so city coordinates cannot become a second local offset. The rendered preview
uses WalkTraveller's actual Behind camera with the desktop field of view.

Explore derives its height from HUMAN_HEIGHT with a 1.1 multiplier, placing Nathan
near the tall end of the NPC crowd’s 0.9–1.12 variation. Explore camera offsets, eye height,
collision radius, fallback figure and contact shadow scale to the same body size.
