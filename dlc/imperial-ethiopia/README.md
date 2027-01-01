# Imperial Ethiopia (1889): CityZen Culture DLC

Build Menelik II’s new capital in **1889**, the year he was crowned. The currency is the birr (Br).

The pack is limited to Ethiopia. The scenario starts at the Ethiopian Highlands site.

## Contents

- **48 models** (`models/`): homes, shops, workshops, civic buildings, 11 kinds of street traffic, 3 boats and a street lamp
- **33 icons** (`icons/`), rendered from the models
- **18 history facts** with sources, **5 missions**, 7 story events, one with a choice, and one scenario

Goods move on donkeys, mules and people, so the street traffic has no wheels.

## History and invention

- The rock churches of Lalibela, the castles of Gondar, the stelae of Aksum and the walls of Harar are much older than 1889 and stand in other parts of the country. The scenario text says so.
- Menelik’s own birr coins date from the 1890s. In 1889 people paid with silver thalers and bars of salt.
- The story follows real events (the famine of 1888–1892, the quarrel over the Treaty of Wuchale, the battle of Adwa in 1896). Its small scenes are invented.
- The railway from Djibouti appears only as a history fact, because it reached Addis Ababa in 1917.

## Rebuild and pack

The whole pack is generated from `scripts/eras/imperial-ethiopia.mjs`. Edit that file, not `pack.json` or the models, because a rebuild replaces them.

```bash
npm run dlc:world-build -- imperial-ethiopia
npm run dlc:world-art -- imperial-ethiopia     # icons; needs Google Chrome and cwebp
npm run dlc:pack -- dlc/imperial-ethiopia
```

The cover (`cover.png`) and the catalog preview (`client/public/dlc-previews/imperial-ethiopia.jpg`) are an AI-generated illustration. To replace both with a rendered model town, add `--render-cover` to the art command.

## Supplied city walls

| Pieces of `city-wall.glb` | Supplied file |
| --- | --- |
| Wall, the deck over wide roads, and the towers, made from the wall's end | sandstone wall 3d model.glb |
| Gate over a one-cell road | sandstone gate 3d model.glb |

These are Tripo GLBs in `Downloads/walls`, the wall supplied by the user and the gate generated with Tripo Studio from the prompt in `WALL_GATES_TRIPO_HANDOFF.md`, prepared by `scripts/build-wall-kits.mjs`, as listed in `scripts/lib/tripoWalls.mjs`. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.
