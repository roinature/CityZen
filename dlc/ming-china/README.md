# Ming China (1405): CityZen Culture DLC

Build a canal town of white walls and black tiles in **1405**, the year the first treasure fleet sailed under the Yongle emperor. The currency is copper cash (文).

The pack can be founded only at the Yangtze Delta site, where its scenario starts.

## Contents

- **52 models** (`models/`): homes, shops, workshops, civic buildings, 12 kinds of street traffic, 3 boats and a street lamp
- **34 icons** (`icons/`), rendered from the models
- **15 history facts** with sources, **5 missions**, 6 story events, one with a choice, and one scenario

Mule carts and wagons have rolling wheels, and the animals and people walk.

## History and invention

- The town is a composite. It is set around Nanjing, the capital in 1405, but it also borrows from other Ming towns.
- The Porcelain Tower was begun a few years after 1405. The game lets you build it from the start.
- The size of the treasure ships is disputed by historians. The model is a stylised version, not a reconstruction.

## Supplied models

Four models are Tripo GLBs supplied by the user in `Downloads/buildings`. The era file marks them `supplied`, so a rebuild keeps them. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.

| Model | Source file |
|---|---|
| `confucius-temple` | chinese temple 3d model.glb |
| `scroll-pavilion` | chinese wooden temple 3d model.glb |
| `glazed-tile-shophouse` | traditional chinese architecture 3d model.glb |
| `lantern-inn-quarter` | pagoda temple 3d model (1).glb |

```bash
node --max-old-space-size=8192 scripts/import-tripo-cars.mjs /path/to/buildings confucius-temple   # or another id
node scripts/check-dlc-tripo-buildings.mjs ming-china   # needs a running Vite server
```

## Rebuild and pack

Apart from those four and the temples below, the whole pack is generated from `scripts/eras/ming-china.mjs`. Edit that file, not `pack.json` or the models, because a rebuild replaces them.

```bash
npm run dlc:world-build -- ming-china
npm run dlc:world-art -- ming-china     # icons; needs Google Chrome and cwebp (--icons <name> for one)
npm run dlc:pack -- dlc/ming-china
```

The cover (`cover.png`) and the catalog preview (`client/public/dlc-previews/ming-china.jpg`) are an AI-generated illustration. To replace both with a rendered model town, add `--render-cover` to the art command.

## Supplied temples

| Model | Used for | Supplied file |
| --- | --- | --- |
| `divine-music-hall` | Hall of Divine Music (`art_concert_hall`) | chinese temple 3d model.glb |
| `opera-stage` | Opera Stage (`art_theater`) | ornate chinese temple 3d model.glb |

These are Tripo GLBs supplied by the user in `Downloads/temples` and prepared by `scripts/import-tripo-cars.mjs`, as listed in `scripts/lib/tripoTemples.mjs`. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.

## Supplied city walls

| Pieces of `city-wall.glb` | Supplied file |
| --- | --- |
| Wall, the deck over wide roads, and the towers, made from the wall's end | stone wall 3d model.glb |
| Gate over a one-cell road | tiled gate 3d model.glb |

These are Tripo GLBs in `Downloads/walls`, the wall supplied by the user and the gate generated with Tripo Studio from the prompt in `WALL_GATES_TRIPO_HANDOFF.md`, prepared by `scripts/build-wall-kits.mjs`, as listed in `scripts/lib/tripoWalls.mjs`. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.
