# Ancient India (415): CityZen Culture DLC

Grow a trading city of the Deccan in **415**, in the age of the Guptas. The currency is the gold dinara (Dn).

The pack is limited to India and sets the **tropical** climate.

## Contents

- **48 models** (`models/`): homes, shops, workshops, civic buildings, 11 kinds of street traffic, 3 boats and a street lamp
- **34 icons** (`icons/`), rendered from the models
- **16 history facts** with sources, **5 missions**, 6 story events, one with a choice, and one scenario

Bullock carts and the chariot have rolling wheels, and the animals and people walk.

## History and invention

- The Deccan was ruled by the Vakatakas, allies of the Guptas by marriage. The pack covers their shared age rather than one court.
- The great university is modelled on Nalanda, which stood in Bihar and was founded a little later in the 5th century.
- Pilgrims, traders and townspeople in the story are invented, unless a history fact names them.

## Rebuild and pack

The whole pack is generated from `scripts/eras/ancient-india.mjs`. Edit that file, not `pack.json` or the models, because a rebuild replaces them.

```bash
npm run dlc:world-build -- ancient-india
npm run dlc:world-art -- ancient-india     # icons; needs Google Chrome and cwebp
npm run dlc:pack -- dlc/ancient-india
```

The cover (`cover.png`) and the catalog preview (`client/public/dlc-previews/ancient-india.jpg`) are an AI-generated illustration. To replace both with a rendered model town, add `--render-cover` to the art command.
