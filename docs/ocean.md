# The sea in explore mode

On a coast site, every trip in explore mode (walk, drive, boat, fly, ride,
train) draws a moving sea over the town's water cells and those of the
region around it. It is adapted from WaterThreeJS (MIT, see
THIRD_PARTY_NOTICES.md): a spectral Gerstner swell with scrolling ripple
normals, Fresnel reflection of the town's own sky, depth-tinted water from
turquoise shallows to dark deep, sun glints, light through back-lit crests
and layered foam. The overview keeps the flat painted water; the sea is
shown only while a trip is on, and never on inland sites.

`client/src/world/Ocean.ts` owns the surface. `ExploreMode` shows it when a
trip starts on a coast site and hides it when the trip ends, and `main.ts`
advances it every frame with the camera, the sun and the day/night fade from
`LightingSetup`. The sky dome's colour function now lives in
`client/src/scene/skyShader.ts`, shared by the dome and the sea's
reflections, so the horizon and the sun match.

## How it works

- **Scale.** The shader works in metres, as the original does; the world is
  one unit per 50 m cell, so positions are scaled up on the way in and wave
  displacements scaled down on the way out. The original's wave and foam
  constants are kept as they are. The longest swell is 150 m, 20 cm high.
- **Cell map.** Without a depth buffer of the seabed, the water column is read
  from a texture of the region's cells (5 × 5 tiles): red is 1 on water, green
  the distance to the nearest land cell, taken as 6 m of depth per cell up to
  40 m. The same map hides the surface over land (so towns stand clear of it,
  even drawn flat), stills the swell over the last cell before the shore and
  places the shore foam. It is built from `ExploreWorld.surfaceAt`, and built
  again when a tile of the region loads its terrain.
- **Grids.** A dense 128-unit grid under the camera and a coarse ring to the
  horizon around it, both snapped to the ring's pitch so vertices stay put
  as the camera moves. Phones get half the grid, two fewer ripple octaves and
  no sparkle layer.
- **Surface height.** The surface rests at the boats' height (0.6 m) and no
  trough falls below 0.2 m, so the flat water painted on the terrain never
  shows through it. The material also draws in favour of that water where
  the two coincide.
- **Glints.** The sun glint term is capped, because the glow pass would smear
  thousands of tiny over-bright glints into a white haze over the whole sea.
- **Boats.** The player's yacht and ambient boats sample `Ocean.heightAt` at
  the hull centre, bow and stern. The CPU sample uses the same shoreline
  damping and trough floor as the shader. Away from a visible coastal sea,
  boats retain their original bobbing motion.
- **Not kept** from the original: refraction of the scene behind the water,
  screen-space reflections, the underwater view and volumetric clouds.

## Verification

With Vite on port 5173, a headless Chrome trial seeded a town on the Tel Aviv
coast, launched the boat and walk trips, and screenshotted chase, high and
walking views by day and night. No shader errors; the sea shows during the
trips and is hidden after. `npx tsc --noEmit -p client` passes.
