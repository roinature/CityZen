# Ancient India (415): CityZen Culture DLC

Grow a trading city of the Deccan in **415**, in the age of the Guptas. The currency is the gold dinara (Dn).

The pack is limited to India and sets the **tropical** climate.

## Contents

- **50 models** (`models/`): homes, shops, workshops, civic buildings, 11 kinds of street traffic, 3 boats and a street lamp
- **35 icons** (`icons/`): 17 supplied illustrations and 18 rendered from the models
- **16 history facts** with sources, **5 missions**, 6 story events, one with a choice, and one scenario

Bullock carts and the chariot have rolling wheels, and the animals and people walk.

## History and invention

- The Deccan was ruled by the Vakatakas, allies of the Guptas by marriage. The pack covers their shared age rather than one court.
- The great university is modelled on Nalanda, which stood in Bihar and was founded a little later in the 5th century.
- Pilgrims, traders and townspeople in the story are invented, unless a history fact names them.

## Rebuild and pack

Apart from the supplied temples, the whole pack is generated from `scripts/eras/ancient-india.mjs`. Edit that file, not `pack.json` or the models, because a rebuild replaces them.

```bash
npm run dlc:world-build -- ancient-india
npm run dlc:world-art -- ancient-india     # icons; needs Google Chrome and cwebp
npm run dlc:pack -- dlc/ancient-india
```

The cover (`cover.png`) and the catalog preview (`client/public/dlc-previews/ancient-india.jpg`) are an AI-generated illustration. To replace both with a rendered model town, add `--render-cover` to the art command.

## Festival Arena

The arena model is an empty ground that an explorer can walk into by the gate or the corners. The game fills it: about 900 spectators, two wrestlers, a procession of eight elephants with riders and attendants, and two racing chariots (`client/src/world/FestivalArena.ts`). The model and the game share `client/src/world/festivalArenaLayout.json`, so rebuild the model after editing it. `node scripts/check-festival-arena.mjs` renders the result with a dev server running.

## River Ghat

The ghat model is empty stairs, a terrace and steps that run on into the water, and an explorer can walk from the street down to the river and swim. The game fills it: bathers, washers, pilgrims, a priest, people sitting and talking, and water carriers who come and go (`client/src/world/RiverGhat.ts`). The model and the game share `client/src/world/riverGhatLayout.json`, so rebuild the model after editing it. The explore map marks it with 🪔.

`landing: 'steps'` on the building gives it two berths where river boats run up bow first. The river boat's `crew` in the era file lists where its boatman and passengers go; they are the game's own people too. `node scripts/check-river-ghat.mjs` renders the result with a dev server running.

## Supplied icons

17 of the toolbar icons are illustrations supplied by the user in `Downloads/india icons`, scaled to 160 × 160 WebP. They are listed in `suppliedIcons` in the era file, and the art command keeps them. To replace one with a render of its model, remove it from that list and run the art command with `--icons <name>`. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.

## Supplied temples

| Model | Used for | Supplied file |
| --- | --- | --- |
| `tower-temple` | Tower Temple (`tour_museum`) | temple tower 3d model (1).glb |
| `natya-stage` | Natya Theatre (`art_theater`) | hindu temple 3d model.glb |
| `gilded-vimana` | Gilded Temple (`art_concert_hall`) | ornate temple 3d model.glb |
| `temple-quarter` | Temple Quarter (homes) | temple 3d model (2).glb |

These are Tripo GLBs supplied by the user in `Downloads/temples` and prepared by `scripts/import-tripo-cars.mjs`, as listed in `scripts/lib/tripoTemples.mjs`. `temple-quarter` stood on a souvenir plinth, which is left out. Both gate towers are in the later style of Tamil temples, not that of 415. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.

## Supplied city walls

| Pieces of `city-wall.glb` | Supplied file |
| --- | --- |
| Wall, the deck over wide roads, and the towers | desert fortress wall 3d model.glb |
| Gate over a one-cell road, without its floor, doors and side walls | desert fortress gate 3d model.glb |

These are Tripo GLBs supplied by the user in `Downloads/walls` and prepared by `scripts/build-wall-kits.mjs`, as listed in `scripts/lib/tripoWalls.mjs`. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.

## Parts

`parts/` holds what only the arena and the ghat use: the elephant (`npm run models:elephant`) and the festival and river clips of the crowd (`npm run models:crowd-people`). The clips belong to the people in `client/public/models/people`, so they are baked together. The crowd is by Quaternius, CC0 1.0.
