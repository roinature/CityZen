# People: sidewalk crowd and Explore character

Sidewalk walkers are Quaternius' CC0 Universal Base Characters, animated with the
Universal Animation Library 1 and 2. The Explore → Walk character, seen close up,
is an adult from Microsoft's MIT-licensed Rocketbox library with its own motion
clips. Provenance is in the `ATTRIBUTION.txt` of `client/public/models/people/`
and `client/public/models/explorer/`.

## Crowd assets

`npm run models:crowd-people` (macOS, for `sips`) bakes the pack from
`client/assets-src/quaternius/` (git-ignored; download the Standard glTF
versions from quaternius.com) into `client/public/models/people/`, about 1.3 MB:

- `people.json` / `people.bin`: seven figures (male and female bodies with their
  hair merged onto the head bone), each about 2,600–3,000 triangles; and, per
  body, every frame of six clips as bone matrices (half floats, three texels a
  bone): two walks at 30 fps, four idles at 15 fps. Walks
  carry the metres they cover per loop, measured from the root-motion library.
- `male.jpg`, `female.jpg`, `hair1.jpg`, `hair2.jpg`: base colour, shrunk.

The script checks that each body's rest pose is its bind pose, and lifts each
clip so its lowest point stands on the ground.

## Explore asset

`npm run models:explorer` (Blender) bakes `client/public/models/explorer/explorer.glb`,
about 1.5 MB and 7,600 triangles, from `client/assets-src/rocketbox/` (git-ignored).
Put these files there, flat, from github.com/microsoft/Microsoft-Rocketbox:

- `Assets/Avatars/Adults/Male_Adult_07/`: `Export/Male_Adult_07.fbx` and the
  `Textures/m013_*_color.tga` and `*_normal.tga` files.
- `Assets/Animations/all_animations_max_motextr_xy/`: `m_walk_fast_01`,
  `m_run_neutral_01` and `m_run_fast_01` (`.max.fbx`).
- `Assets/Animations/all_animations_max_motextr_static/m_idle_breathe_01.max.fbx`.

Rocketbox has no jump, so the jump and landing are retargeted from the crowd's
Quaternius library, with the feet held to the ground through the landing.

All Rocketbox adults share a skeleton, so another person only needs `CHARACTER` and
`TEXTURES` changed in `scripts/build-explorer.py`. Gaits are baked on the spot, all
starting on the same footfall, with the metres per loop in the scene's extras.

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

**Explore** (`explore/PersonAvatar.ts`): a skinned mesh at 1.1× crowd height. It
mixes three poses: the two gaits either side of its speed (walk, jog, run by their
natural paces, the walk up to 1.35× its own) and the standing idle. The speeds in
`WalkTraveller.ts` are set to land on those gaits: `WALK` on a pure walk, `RUN` on
a full run. Raising `WALK` past about 0.173 cells/s starts mixing in the jog.
Phase advances with the distance actually moved, so walls and jumps hold the stride.
The jump clip follows the vertical speed, so the legs tuck on the way up and reach for
the ground on the way down; a landing dips at the knees, less so on the move.
From behind, the keys set off relative to the camera (`heading`), the body (`yaw`)
turns to face that way and the camera swings round behind it. The way is fixed when the
keys change, so the swing does not bend the path. Dragging steers while walking and
circles the camera round a standing figure. Scrolling or pinching zooms
(`CameraOrbit.ts`, which also orbits the vehicles' outside cameras). Through the eyes, S backs up and A/D
sidestep. The procedural stand-in shows
until loading finishes, and stays if it fails.

## Validation

With Vite running, `node scripts/check-explore-avatar.mjs` (Playwright, Chrome;
QA_URL, PLAYWRIGHT_MODULE, CHROME_PATH and QA_OUTPUT as usual) covers failed
loading, disposal during loading, placement and grounding after a delayed load,
height, gait choice, turning to the camera, orbiting, stopping, walls, jumping, a Behind-camera render
and re-entry. `client/dev/crowd.html` previews the crowd (`?t=` freezes the
stride, `zoom`, `cx`, `ly`, `seed`, and `figure=N` for one figure).
