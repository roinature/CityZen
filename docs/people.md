# People: sidewalk crowd and Explore character

Sidewalk walkers are Quaternius' CC0 Universal Base Characters, animated with the
Universal Animation Library 1 and 2, together with twelve adults and four children
from Microsoft's MIT-licensed Rocketbox library. The Explore → Walk character, seen close up,
is a Rocketbox adult too, with its own motion clips. Provenance is in the
`ATTRIBUTION.txt` of `client/public/models/people/`, `client/public/models/rocketbox-crowd/`
and `client/public/models/explorer/`.

## Crowd assets

`npm run models:crowd-people` (macOS, for `sips`) bakes the pack from
`client/assets-src/quaternius/` (git-ignored; download the Standard glTF
versions from quaternius.com) into `client/public/models/people/`, about 1.3 MB:

- `people.json` / `people.bin`: seven figures (male and female bodies with their
  hair merged onto the head bone), each about 2,600–3,000 triangles; and, per
  body, every frame of its clips as bone matrices (half floats, three texels a
  bone): two walks at 30 fps, four idles at 15 fps. Walks
  carry the metres they cover per loop, measured from the root-motion library.
- `male.jpg`, `female.jpg`, `hair1.jpg`, `hair2.jpg`: base colour, shrunk.

The script checks that each body's rest pose is its bind pose, and lifts each
clip so its lowest point stands on the ground.

### Rocketbox adults and children

`npm run models:crowd-rocketbox:sources` downloads the sources, and
`npm run models:crowd-rocketbox` (Blender, then Node) bakes them into
`client/public/models/rocketbox-crowd/`, about 3 MB: the same `people.json` /
`people.bin` layout, 3,200–3,700 triangles a figure, and one 768×512 WebP atlas each
(body, head, and hair cut out by alpha). Heads have their own triangle budget; cut
harder, mouths smear. `BODIES` in `scripts/build-crowd-rocketbox.py` lists who is in
(and `CROWD` in `scripts/fetch-worker-sources.py` who is downloaded).

They wear their own clothes, so the pack is marked `dressed` and the shader does not
colour them. The women share one skeleton, and so do the men, the girls and the boys:
each of those bodies has its own clips. Face and finger bones are folded into the head
and hands. Rocketbox has no motions for children, so they use the men's plain walks and
idles with the hips and stride fitted to their legs. The adults' fall is retargeted
from Quaternius' `Death01`. If this pack fails to load, the crowd goes without it.

**Children** are about one in seven of the people out walking (`CHILD_SHARE`), by day
only. They do not demonstrate, wait for buses or hail cabs. Nothing can hurt them: cars
pass them by (`Crowd.struck`), `Crowd.shoot` refuses them, and `ExploreMode` leaves them
out of the targets for bullets, blows and aim assist. They have no fall clip.

`client/dev/lineup.html` shows every Rocketbox figure side by side (`?clip=`, `phase`,
`turn`, `from`, `count`, `faces`).

### Reactions to the player

On foot, `Y` waves and `U` threatens (`Crowd.greet`, `threaten`, `startle`). Whoever is
nearest ahead stops, turns and waves back; threatened, two in five grown-ups answer back
once, and the rest run, back the way they came if they were heading for the player. A shot,
or a threat with a gun in hand, sends everyone near running. Children wave and run, but
cannot be threatened. Clips for this carry an `act` in `people.json` (`greet`, `angry`,
`flee`) and are never picked as an everyday walk or idle. The Rocketbox people use their
own waves, tempers and runs; the Quaternius ones `Yes`, `Idle_No_Loop` and `Jog_Fwd_Loop`.

The player's half is `gestures.glb` (`npm run models:gestures`, from the crowd's Rocketbox
sources): upper-body turns only, blended over whatever the legs do in `PersonAvatar.ts`.
`client/tests/crowdReactions.test.ts` covers the behaviour, and
`scripts/check-crowd-reactions.mjs` presses the keys in a running client.

### Getting hurt

`hurt.glb` (`npm run models:hurt`) holds `death`, `hit` and `car-hit`, retargeted from the two
Quaternius libraries as the jump is. A car knocks the player over backwards and they get up again
(`WalkTraveller.hitByCar`): the clip stays on the spot and the walker carries them along the road,
up to whatever is in the way. A bullet that hits makes the player flinch from the upper body
(`WalkTraveller.flinch`). When health runs out on foot they fall away from whoever did it,
the view fades to black, and only then do they wake in hospital (`die`, `deathDone`,
`ExploreMode.wakeInHospital`); in a vehicle or in the air they still go straight there.
Police officers go down with the same clip. `scripts/check-player-hurt.mjs` has an officer
shoot the player in a running client.

### Moving with a gun

There is no clip for this: the free libraries have none. `GunFootwork.ts` turns the steps of the
character's own gaits to the way they are going, so they back off and sidestep while facing the
aim, and braces the feet when they stand. `CharacterCarPose.gunStep` puts the legs there, and
`PersonAvatar.holdTwoHanded` and `holdPistolAim` the arms.

### Getting on and off a motorbike

No recorded clip in the free libraries does this, so it is posed in code
(`BikeEntryMotion.sampleBikeEntry`, `CharacterCarPose.bikePose`). The rider walks up,
stands on the near foot while the far leg swings over the saddle, and sits. `bikePlant` holds that
foot to one spot: the ground where the saddle is below the hips, or the near peg, which they step
up onto first, on a taller bike. Getting off is the same in reverse.

### Riding a horse

E beside a horse in a farm's pasture gets on it; Explore → Horse (P) starts a trip already in the
saddle. W trots, Shift canters and then gallops until the horse is blown, S pulls up, Space jumps,
E gets down. Pasture fences are jumped at a trot or faster and stop a slower horse.

- `HorseGait.ts`: footfalls, stride and body motion of the walk, trot, canter and gallop as plain
  functions of speed and phase. A hoof on the ground moves back exactly as fast as the horse goes on.
- `HorseFigure.ts`: `livestock/horse.glb` has no skeleton, so it is given one here
  (`horseWeights`), and its legs are posed by where the hooves go. The saddle and bridle are cut to
  its skin with rays. If the model is ever replaced, `JOINTS` must follow its proportions.
- `HorseTraveller.ts`: riding, jumping, getting on and off. The mount is the tall motorbike's
  (`sampleBikeEntry`) with the stirrup for a peg; `BikeRig.saddle` gives the rider's pose.
- `HorseKeeper.ts`: the horse left standing where its rider got down. It goes back to its pasture
  (`FarmModels.returnHorse`) once it is 12 cells behind, or when the trip ends.

`scripts/check-horse.mjs` does all of it in a running client.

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

### The player's default body

`explorer-man.glb` (`npm run models:explorer-man`) is a Tripo model, kept in
`client/assets-src/explorer-man/muscular-man.glb` (git-ignored), moved bone by bone onto the
Rocketbox skeleton so it plays the clips of `explorer.glb`. The wallet's `outfit-original`
wears it through `modelUrl`. Its one texture is in hundreds of scraps, so
`build-outfits.py` adds what haircuts and tattoos need (below). Run that after rebuilding it.

### Whole outfits

`npm run models:outfits` (Blender) bakes `explorer/outfits/*.glb`: the default man's head on
the clothes of other Rocketbox men, from the GLBs already in `client/public/models`. All of
them share one skeleton, so every clip and pose works unchanged. A wallet item wears one
through `modelUrl`; its `outfit` colours are only the shop's swatch. Dirt does not show
on these or on the default body.

`classic.glb` is explorer.glb's body with his head: the wallet puts any recoloured outfit
(`outfit` colours and no model, DLC ones too) on it, so he is the same man in all of them.
explorer.glb itself is still the shopkeepers and other people, and holds the clips.

Every file, the default body included, carries what `PersonAvatar.applyLook` cuts and inks:

- a `crop` morph on his head, which lays the hair on the skull;
- `tattoo_*` patches of skin, shown and drawn on by `tattooMaterial` (`_bare`: hidden by a hood);
- `outfits/hair.png`, shared: which of his sheet is hair, for `haircutTexture`.

To add one, bake the person with `build-workers.py`, then add a line to `OUTFITS` in
`scripts/build-outfits.py` and an item to `SHOP_ITEMS`. Clothes need a collar: the script
gives him a lower neck in the Rocketbox shape, and the collar hides the join. A hat is grown
to his head (`grow`) and the hair under it pressed flat; he takes it off in a car, where there
is no room for it, and in the water, so these files hold his bare head too (`PersonAvatar.showHat`).
The name on the fire coat is taken off (`heal`).
A cap that is part of its first owner's head is cut from it: `above` or `knit` in `OUTFITS`. `client/tests/outfits.test.ts`
checks the files.

## Worker crews

Construction, fire, police and medical staff and farmhands use five additional
Rocketbox profession characters: `Construction_Male_01`, `Fire_Male_01`,
`Police_Male_01`, `Medical_Female_01` and `Gardener_Male_01`. Their optimized GLBs and MIT notices are in
`client/public/models/workers/`. They are also available in Model Gallery → People.

Run `npm run models:workers:sources` to fetch the FBXs, colour/normal TGAs and
motion clips from the pinned upstream revision into the ignored Rocketbox source
cache. Run `npm run models:workers` with Blender installed to rebuild the five
GLBs, or name the roles to rebuild after `-- --` (`npm run models:workers -- -- farm`). The bake reuses the explorer's material conversion and bone animation
helpers, retaining uniforms, helmets, hair and equipment. The police officer's national flag and
emblem are replaced by a city badge of our own (`scripts/uniforms.py`, which the bake runs). Each asset includes
idle, in-place walk and role-specific work clips. Construction uses Rocketbox's
`m_work_mid`, police use `m_cell_phone_talk_01` with a radio, and medical staff use
`m_crouch_gestic` with a medical kit. The firefighter's planted two-hand hose
stance and sweeping motion are authored by `build-workers.py`.

The same scripts fetch and bake three drivers into `client/public/models/drivers/`
(idle and walk only): the cab driver `Business_Male_02`, the bus driver
`Security_Male_01` and the delivery lorry's `Delivery_Male_01`
(`npm run models:workers -- -- taxi bus delivery`).

Everyone seen inside a service vehicle or the lorry is one of these figures:
`people/SeatedWorkers.ts` seats each model once, with the same seated pose the
crews use when they climb aboard, and bakes it into static meshes that
`CarOccupants.ts` shares across the fleet. Police cars carry the police,
ambulances the medics, garbage trucks the construction crew, and cabs, buses and
lorries their drivers.

Ordinary traffic carries the sidewalk crowd's Rocketbox adults, and now and then a
child in the back. `build-crowd-rocketbox.py` bakes each body two still seated
frames after its clips (a driver with hands on the wheel, a passenger with hands
in the lap, hips at the origin), listed as `seated` in `people.json` and never
played by the crowd. `people/SeatedCrowd.ts` skins every figure by those frames
once into static meshes. If the pack fails to load, cars fall back to the
generic seated figures.

`people/WorkerAssignments.ts` assigns two construction workers to each active
construction footprint. Emergency crews are deployed by their actual fire engine,
police car or ambulance when it reaches its incident. `main.ts` connects
`CarManager.emergencyCrews` to `CityRenderer.emergencyCrewControl()`. Robbery uses
the police model. Responders are never spawned independently at the building in
the game. Pending jobs have no crew. Duplicate
construction footprints share a crew; responders have priority within a limit of
48 people per town. Staff face their building from its road-facing edge; road and
rail crews stand on the work site's verge. These are visual assignments and do
not change staffing counts, construction timing or incident resolution.

Every working farm also has one to three farmhands (`Gardener_Male_01`, with the
`m_work_mid` clip and a hoe), up to twelve a town and only in places no crew with a
job needs. `FarmYard.ts` gives each a round of spots that follows the farm's layout in
`FarmModels.ts`: between the crop rows and at the shed door, along the paths past the
glasshouses and chicken houses, and on the open ground between a barn's end and the
pasture fence. A hand works a spell at one spot, walks straight to the next, and so
round again (`rounds` and `shift` on the assignment, stepped by `WorkerMotion.ts`).
`client/tests/farmYard.test.ts` checks every leg against the farm's sheds and fences,
so a changed layout that puts a building in the way fails there. A working crop farm
also keeps a tractor in its yard: see `Tractor.ts`, and `scripts/check-farm-yard.mjs`
renders it and the hands in a running client.

`people/WorkerFigures.ts` lazily loads each profession once across towns and
clones its skeleton while sharing geometry and textures. Idle phases vary per
worker. `WorkerMotion.ts` gives each person an approach, work and departure phase:
construction workers follow a short route along the same frontage or verge,
turn toward the job, blend into their work clip, then retrace that route.
`vehicleCrewAssignments` instead derives an incident-facing cabin exit from the
assigned vehicle's live pose and body bounds. Two responders leave that doorway
in sequence, clear the vehicle body, reach the curb and walk along the frontage.
The return trip follows the same route back to the same vehicle, then blends
into a seated/ducked boarding pose before the people disappear inside the cabin.
These are local incident routes; the vehicle drives the trip from the depot.
Distance drives
walk phase to keep feet planted. Construction approaches are shorter so that
even one-second road jobs have time to show work. Movement and work respect pause and game speed;
cancelled approaches turn back from the person's actual position. A recall during
disembarking reverses that transition from its current position.

`EmergencyCrewControl.ts` is the handshake between people and traffic. The work
timer only counts down once the crew is working. The incident resolves when that
timer finishes; the vehicle stays stopped while everyone walks back and boards.
Only the final boarding acknowledgement allows the homeward route to begin.
Cancelled/removed incidents recall the crew, without reporting a second outcome.
Vehicle disposal/takeover releases the crew; missing models and clearing a town
cannot leave orphaned sessions. Crews continue progressing while hidden in a
distant town or the Transport view so they cannot strand vehicles there.

`EmergencyVehicleDoors.ts` extracts cab-side panels from the existing body,
preserving UVs and material groups, and poses them for entry/exit. It uses
instance-owned geometry and restores the original cached geometry on disposal or
a delayed detailed-model replacement. It supports the detailed fire/police
models and the procedural ambulance.

Construction uses the same delivery/boarding controller with a yellow contractor
pickup (`ConstructionTruck.ts`). `CarManager` sends up to four trucks from real
road entrances or operational service garages to reachable work sites. Trucks
participate in normal road traffic, stop to unload two construction workers,
wait beside the site, collect the crew on completion/cancellation, then take a
normal retirement route out of town or back into a garage. The detailed pickup's
existing door rig is used; a procedural pickup with working doors covers loading.
Production renderers only draw construction crews delivered by these vehicles.

The owner's `constructionClaim` command reserves a reachable site while its truck
is en route (`construction.crewPending`). Work remains non-operational and its
construction mask stays at the start until the crew reaches the work points.
`constructionStart` then rebases the original work duration to the host clock.
Duplicate arrival reports do not restart work. A claimed first road/rail segment
also reserves the remaining adjoining segments in its stroke, preserving order.
The building inspector shows “Waiting for construction crew” during delivery.
Sites without a truck route retain automatic construction. Disconnection or a
120-game-hour delivery timeout releases reservations, and paused clocks preserve
them. This fallback also allows older/no-visual clients to keep building.

`WorkerEquipment.ts` adds hand-following tools/radios, a ground medical kit, and a
fire hose/nozzle with a pulsing water stream during work. Props are hidden while
walking and disposed with the worker. Crews follow terrain and sidewalk height
and are hidden in distant towns. Transport view keeps only
construction crews serving visible transport work. Town clearing and late asset
loads cannot leave orphaned workers.

`client/tests/workers.test.ts` checks deployment timing, role mapping, placement,
limits, view filtering, walking/cancellation/departure, and each shipped GLB's
rig, animations and grounding.
`node scripts/check-workers.mjs` (with Vite running) checks browser rendering,
walking, working, pause, and cleanup during delayed loading, and saves a crew
preview. Set `QA_VIDEO=1` to also record a short animated preview.
`node scripts/check-emergency-crews.mjs` checks all four vehicle/crew pairings,
door motion, walk-in, work, pause, return and boarding. `QA_VIDEO=1` records a
complete firefighter exit/work/boarding preview. Traffic tests verify that the
actual assigned vehicle cannot start work or depart before the crew is ready.
Set `QA_KIND=construction QA_VIDEO=1` to record the contractor pickup sequence.
Shared construction tests cover delivery reservations, original work duration,
road stroke ordering, pause, disconnects and timeouts; traffic tests cover truck
delivery, waiting, pickup and cancellation.

## Rendering

`client/src/world/people/PeopleFigures.ts` loads the bake once and builds
GPU-skinned instanced meshes: the vertex shader blends four bones of two
adjacent frames from the bone texture. The bodies come in underwear only, so the
fragment shader dresses them by rest-pose position (crew-neck top with vest,
short or long sleeves; shorts, cropped or full trousers; shoes) and tints the
texture's luminance for skin and hair. Vertex attributes are tight (WebGL
guarantees 16): the garment region rides in the normal's fourth byte.

**Crowd** (`CrowdRenderer`): one instanced draw per figure. Each walker's
`look` hashes into figure (of the adults, or of the children), gait (70% everyday walk), idle, colours and garment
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
