# Handoff: the sea in explore mode

Status on 11 December 2026. Phase 1 of a four-phase plan is finished and
verified; phases 2 to 4 are not started. Read `docs/ocean.md` first for how the
sea works; this file is about where the work stands and how to pick it up.

## What exists

| Piece | Where | State |
| --- | --- | --- |
| Sea surface: shaders, grids, cell map, CPU wave height | `client/src/world/Ocean.ts` | Done |
| Shared sky colour function (dome and sea reflections) | `client/src/scene/skyShader.ts`, used by `client/src/scene/LightingSetup.ts`, which also exposes `getSunDir` | Done |
| Show/hide per trip, cell map from the explore world | `client/src/world/explore/ExploreMode.ts` (`setOcean`, `updateOcean`) | Done |
| Per-frame update with camera, sun and night fade | `client/src/main.ts`, next to `lighting.update` | Done |
| Attribution (MIT, same author as Soil Studio) | `THIRD_PARTY_NOTICES.md`, "WaterThreeJS" | Done |
| Real-game check | `scripts/check-ocean.mjs` | Done |
| Write-up | `docs/ocean.md` | Done |

Source: https://github.com/achrefelouafi/WaterThreeJS. What was left out on
purpose: refraction of the scene, screen-space reflections, the underwater
view, floating bodies and volumetric clouds.

## Commit state

Two things to know before committing:

- A parallel session's commit `3f97151` ("trains run across borders between
  neighbouring towns") swept up the first draft of these files. So most of the
  work is already in history under an unrelated message.
- Still uncommitted at handoff: the shader tuning in `Ocean.ts` (glint cap,
  trough clamp, lifted grazing reflections, amplitude 0.2 m), the tile-identity
  key in `ExploreMode.ts`, the notice, `docs/ocean.md`, `scripts/check-ocean.mjs`
  and this file. Other uncommitted changes in the tree (bus stops, model
  gallery, street furniture, `get scene()` in `main.ts`) belong to the other
  session, not to this work.

## How to verify

```sh
npm run dev -w client                     # Vite on port 5173
PLAYWRIGHT_MODULE=<path to playwright/index.js> node scripts/check-ocean.mjs
```

`CHROME_PATH`, `QA_OUTPUT` (default `/tmp/cityzen-ocean-qa`) and `QA_SITE`
(default `tel-aviv-coast`) can be set. The script seeds a town through the dev
server, starts the boat at a shore cell and the walk trip beside it, and writes
`boat-chase`, `boat-moving`, `boat-view2`, `boat-view3`, `boat-night`,
`overview-after` and `walk-0..3` screenshots. Expect `pageerrors []` and no
`THREE` shader warnings; the overview shot must show flat painted water only.
`npm run build -w client` must also pass.

Without Playwright: pick a coast site in the lobby (any site marked `coast` in
`shared/src/terrain/sites.ts`), press N and click the water, or G and walk to
the shore.

## Lessons from phase 1 (don't rediscover these)

- **Bloom haze.** The original's GGX glints go far over 1 in HDR; the glow pass
  in `PostProcessing.ts` smears thousands of them into a white film over the
  whole sea. The glint term is capped at 1.2. Keep it capped.
- **Terrain pokes through.** Water cells are painted flat on the terrain mesh
  at y = 0 (neighbouring tiles at y = -0.02). The surface rests at the boats'
  0.012 and troughs are clamped to 0.004 (`TROUGH_Y`); the material also uses
  polygon offset. Without the clamp a trough shows a flat polygon of painted
  terrain that comes and goes with the wave phase, which is easy to mistake for
  a shadow or geometry bug.
- **Sequential on/off tests lie here.** The waves move, so compare frames at the
  same phase, or shoot a time series, before blaming a toggled subsystem.
- **Region tiles are rebuilt.** `RegionView.exploreTile` makes a new open-land
  tile object once its terrain loads. The cell map key uses a per-object id, not
  presence, so it is rebuilt then.
- **Scale.** The shader stays in metres (`uMetres` = 50 per unit). Change wave
  and foam numbers in metres in `OCEAN_LOOK`; don't rescale the GLSL.

## Known rough edges

- From the chase camera by day the sea reads a little pale: it reflects the
  town's near-white hazy horizon. `R.y` is already lifted to 0.06 in the
  fragment shader; lifting it more, or darkening `dayHorizon` in the sky chunk,
  are the knobs. At walking height it looks right.
- Boats (player and traffic) still bob on their own sine at y = 0.012, so they
  sit a little in or above the swell. Phase 2 fixes this.
- Single inland water cells in the terrain data are higher than the sea
  surface, so they keep their painted blue. Not worth fixing.
- A few off-colour pixels appeared along the far shoreline in a debug render of
  the normals. Not visible in normal rendering; unexplained.
- Frame cost was not measured: the headless trial is vsync-bound at 16.7 ms
  with the sea on and off. Measure on a phone before phase 3.

## Next phases

1. **Boat on the swell.** `Ocean.heightAt(x, z)` returns the surface height in
   world units for the current time. Use it in `BoatTraveller.update` (line
   with `WATER_Y + Math.sin(...)`) and `BoatManager.stepBoat`, and sample it at
   bow and stern for pitch. `ExploreMode` would need to hand the traveller the
   ocean, or the ocean could be a module-level singleton like `ground.ts`.
2. **Refraction pass.** Render the scene without the sea into a colour and depth
   target in `PostProcessing.render`, then draw the sea reading them: real water
   column instead of the cell-map distance, refracted seabed and shore foam
   where the terrain actually meets the surface. Gate it to non-touch devices;
   it is a second scene draw. The original's `uRefractionTex`, `uDepthTex`,
   `uNear`, `uFar` and `sceneEyeDepth` show the shape of it.
3. **Screen-space reflections** of the town in the harbour, from the same
   targets. Only if the cost is worth it.
