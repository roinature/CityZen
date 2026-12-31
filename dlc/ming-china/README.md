# Ming China (1405): CityZen Culture DLC

Build a canal town of white walls and black tiles in **1405**, the year the first treasure fleet sailed under the Yongle emperor. The currency is copper cash (文).

The pack can be founded only at the Yangtze Delta site, where its scenario starts.

## Contents

- **49 models** (`models/`): homes, shops, workshops, civic buildings, 12 kinds of street traffic, 3 boats and a street lamp
- **34 icons** (`icons/`), rendered from the models
- **15 history facts** with sources, **5 missions**, 6 story events, one with a choice, and one scenario

Mule carts and wagons have rolling wheels, and the animals and people walk.

## History and invention

- The town is a composite. It is set around Nanjing, the capital in 1405, but it also borrows from other Ming towns.
- The Porcelain Tower was begun a few years after 1405. The game lets you build it from the start.
- The size of the treasure ships is disputed by historians. The model is a stylised version, not a reconstruction.

## Rebuild and pack

The whole pack is generated from `scripts/eras/ming-china.mjs`. Edit that file, not `pack.json` or the models, because a rebuild replaces them.

```bash
npm run dlc:world-build -- ming-china
npm run dlc:world-art -- ming-china     # icons; needs Google Chrome and cwebp
npm run dlc:pack -- dlc/ming-china
```

The cover (`cover.png`) and the catalog preview (`client/public/dlc-previews/ming-china.jpg`) are an AI-generated illustration. To replace both with a rendered model town, add `--render-cover` to the art command.
