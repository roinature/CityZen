# Maya, Aztec & Inca (1450): CityZen Culture DLC

Three great civilisations of the Americas around **1450**, in one pack. The currency is the cacao bean (Cc).

The pack is limited to Mexico and Peru, with a scenario for each: *The Island City, 1450* (Oaxaca Valley site) and *Pachacuti’s Valley, 1450* (Sacred Valley site).

## Contents

- **50 models** (`models/`): homes, shops, workshops, civic buildings, 11 kinds of street traffic, 3 boats and a street lamp
- **35 icons** (`icons/`), rendered from the models
- **18 history facts** with sources, **9 missions**, 8 story events, one with a choice, and 2 scenarios

Nothing here has wheels: people in ancient Mexico put them on toys but not on carts, and nobody had oxen or horses. Porters, litters and llamas do the carrying. For the same reason farms have no cattle or horses, so their pastures stay empty.

## History and invention

- **The Maya, the Aztecs and the Inca never shared a city.** The Aztecs and the Maya traded with each other, but neither is known to have had contact with the Inca. The pack mixes their buildings so that players can compare them, and the first history fact says so.
- The rainforest cities with the largest Maya pyramids had been abandoned for centuries by 1450. Maya towns were still active in Yucatán and the highlands.
- The game has no Valley of Mexico site, so the Aztec scenario starts in the Oaxaca Valley. The scenario text says so.
- Cacao beans were money in Mesoamerica. The Inca state had no such currency and ran on labour service instead.

## Rebuild and pack

Apart from the supplied temple, the whole pack is generated from `scripts/eras/maya-aztec-inca.mjs`. Edit that file, not `pack.json` or the models, because a rebuild replaces them.

```bash
npm run dlc:world-build -- maya-aztec-inca
npm run dlc:world-art -- maya-aztec-inca     # icons; needs Google Chrome and cwebp
npm run dlc:pack -- dlc/maya-aztec-inca
```

The cover (`cover.png`) and the catalog preview (`client/public/dlc-previews/maya-aztec-inca.jpg`) are an AI-generated illustration. To replace both with a rendered model town, add `--render-cover` to the art command.

## Supplied temples

| Model | Used for | Supplied file |
| --- | --- | --- |
| `mask-temple` | Temple of the Mask (`art_concert_hall`) | ancient temple 3d model (2).glb |

This is a Tripo GLB supplied by the user in `Downloads/temples` and prepared by `scripts/import-tripo-cars.mjs`, as listed in `scripts/lib/tripoTemples.mjs`. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.

## Supplied city walls

| Pieces of `city-wall.glb` | Supplied file |
| --- | --- |
| Wall, the deck over wide roads, and the towers, which are its pillar | stone wall 3d model (1).glb |
| Gate over a one-cell road | plain stone gate 3d model.glb |

These are Tripo GLBs in `Downloads/walls`, the wall supplied by the user and the gate generated with Tripo Studio from the prompt in `WALL_GATES_TRIPO_HANDOFF.md`, prepared by `scripts/build-wall-kits.mjs`, as listed in `scripts/lib/tripoWalls.mjs`. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.
