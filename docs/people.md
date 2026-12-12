# People: sidewalk crowd and Explore character

Sidewalk walkers and the Explore → Walk character are Quaternius' CC0
Universal Base Characters, animated with the Universal Animation Library 1 and 2.
Provenance is in `client/public/models/people/ATTRIBUTION.txt`.

## Assets

`npm run models:crowd-people` (macOS, for `sips`) bakes the pack from
`client/assets-src/quaternius/` (git-ignored; download the Standard glTF
versions from quaternius.com) into `client/public/models/people/`, about 1.5 MB:

- `people.json` / `people.bin`: seven figures (male and female bodies with their
  hair merged onto the head bone), each about 2,600–3,000 triangles; and, per
  body, every frame of eight clips as bone matrices (half floats, three texels a
  bone): two walks and two runs at 30 fps, four idles at 15 fps. Runs and walks
  carry the metres they cover per loop, measured from the root-motion library.
- `male.jpg`, `female.jpg`, `hair1.jpg`, `hair2.jpg`: base colour, shrunk.

The script checks that each body's rest pose is its bind pose, and lifts each
clip so its lowest point stands on the ground.

## Rendering

`client/src/world/people/PeopleFigures.ts` loads the bake once and builds
GPU-skinned instanced meshes: the vertex shader blends four bones of two
adjacent frames from the bone texture. The bodies come in underwear only, so the
fragment shader dresses them by rest-pose position (crew-neck top with vest,
short or long sleeves; shorts, cropped or full trousers; shoes) and tints the
texture's luminance for skin and hair. Vertex attributes are tight (WebGL
guarantees 16): the garment region rides in the normal's fourth byte.

**Crowd** (`CrowdRenderer`): one instanced draw per figure. Each walker's
`look` hashes into figure, gait (70% everyday walk), idle, colours and garment
lengths. Walking phase follows `Walker.stride`, the distance covered, so feet
stay planted at any pace; idles loop on a clock with a per-person offset.

**Explore** (`explore/PersonAvatar.ts`): one blended instance at 1.1× crowd
height, its look as uniforms. It mixes three poses: the two gaits either side of
its speed (walk, jog, sprint by their natural paces) and the standing idle.
Phase advances with the signed distance actually moved, so reversing plays
backwards, and walls and jumps hold the stride. The procedural stand-in shows
until loading finishes, and stays if it fails.

## Validation

With Vite running, `node scripts/check-explore-avatar.mjs` (Playwright, Chrome;
QA_URL, PLAYWRIGHT_MODULE, CHROME_PATH and QA_OUTPUT as usual) covers failed
loading, disposal during loading, placement and grounding after a delayed load,
height, gait choice, reversing, stopping, walls, jumping, a Behind-camera render
and re-entry. `client/dev/crowd.html` previews the crowd (`?t=` freezes the
stride, `zoom`, `cx`, `ly`, `seed`, and `figure=N` for one figure).
