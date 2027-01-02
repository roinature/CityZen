# Modern Extras — CityZen DLC pack

72 more models for the modern city: 30 vehicles, 13 ships and boats, and 29 buildings. It starts no era of its own.
While the pack is mounted its models join modern towns' traffic, bus depots, waters, skies and zones. Without it the
game uses its own models. The few imports that ship with the game are listed in `client/src/world/ExtraModels.ts`.

```bash
npm run dlc:pack -- dlc/modern-extras
```

## How it works

`pack.json` lists the models under `extras`, and the game knows each by its `id`. What the modern city does with one
(which cars fit a parking bay, which ships pass at night, which buildings stand apart) is in `TRIPO_VEHICLES`,
`TRIPO_VESSELS` and `MODERN_MODELS` in `client/src/world/`.

## Moving a model to another pack

Move its GLB into the other pack's `models/`, take its entry out of this `pack.json`, and put the entry, as it is, in the other's:

- `cultures[0].vehicles`, `.boats` or `.buildings`, to meet it in that era. Adjust its `name`, `description` and
  `speedFactor` to suit. A tank or an airship becomes ordinary road traffic there, and a bus too unless it gets a `serviceRole` of `bus`.
- `extras` beside `cultures`, to meet it still in modern towns, whenever that pack is mounted.

Then move its row below to that pack's README, raise the `version` of both packs, and pack both.
To put a model back in the game itself, move its GLB to `client/public/models/tripo-vehicles`, `tripo-vessels` or
`tripo-buildings` and add its id to `ExtraModels.ts`.

## Canal Ward and Crimson Relay

`canal-ward` and `crimson-relay` are GRANDWHIS environments, not Tripo models. Their credits, which include a CC BY 4.0
component, are in `credits/` and go into the cart. Where they stand is in `complexCandidate` in `CityBuildings.ts`.

## Supplied models

These are Tripo GLBs supplied by the user and prepared by `scripts/import-tripo-cars.mjs`, which writes a model back here
when it is imported again. Creator and license information was not included with the supplied files, and no third-party
license or public-domain status is asserted here.

| Model | Name | Kind | Supplied file |
| --- | --- | --- | --- |
| `adventure-motorcycle` | Adventure motorcycle | vehicles | adventure motorcycle 3d model.glb |
| `ducati-motorcycle` | Ducati motorcycle | vehicles | ducati motorcycle 3d model.glb |
| `race-car` | Race car | vehicles | race car 3d model.glb |
| `sports-car` | Sports car | vehicles | sports car 3d model.glb |
| `police-station-wagon` | Police station wagon | vehicles | realistic police station wagon 3d model.glb |
| `haunted-carriage` | Haunted carriage | vehicles | haunted carriage 3d model.glb |
| `fifties-coupe` | Fifties coupe | vehicles | Car (1).glb |
| `drag-muscle-car` | Drag-strip muscle car | vehicles | Car (2).glb |
| `tailfin-coupe` | Tailfin coupe | vehicles | Car (3).glb |
| `lead-sled` | Lead sled | vehicles | Car.glb |
| `hot-rod-coupe` | Hot rod coupe | vehicles | classic car 3d model (1).glb |
| `six-wheel-camper` | Six-wheel camper | vehicles | classic car 3d model (2).glb |
| `bubble-car` | Bubble car | vehicles | classic car 3d model (3).glb |
| `ecto-1` | Ecto-1 | vehicles | ecto-1 ghost car 3d model.glb |
| `military-jeep` | Military jeep | vehicles | military jeep 3d model.glb |
| `wasteland-racer` | Wasteland racer | vehicles | post-apocalyptic car 3d model.glb |
| `rusty-muscle-car` | Rusty muscle car | vehicles | rusty muscle car 3d model.glb |
| `vintage-saloon` | Vintage saloon | vehicles | vintage car 3d model (1).glb |
| `tin-snail` | Tin snail | vehicles | vintage car 3d model (2).glb |
| `brass-era-tourer` | Brass-era tourer | vehicles | vintage car 3d model (3).glb |
| `off-road-pickup` | Off-road pickup | vehicles | off-road pickup 3d model.glb |
| `cafe-racer` | Café racer | vehicles | japanese auto race sear 600cc motorcycle 3d model.glb |
| `blue-minibus` | Blue minibus | vehicles | blue minibus 3d model.glb |
| `futuristic-bus` | Futuristic transit bus | vehicles | futuristic transit bus 3d model.glb |
| `jitney-bus` | Jitney bus | vehicles | jitney bus 3d model.glb |
| `school-bus` | School bus | vehicles | school bus 3d model.glb |
| `white-bus` | White midibus | vehicles | white bus 3d model.glb |
| `yellow-city-bus` | Yellow city bus | vehicles | yellow city bus 3d model.glb |
| `abrams-tank` | M1 Abrams | vehicles | m1 abrams tank 3d model.glb |
| `steampunk-airship` | Steampunk airship | vehicles | steampunk airship 3d model.glb |
| `dark-sail-yacht` | Dark-sailed yacht | boats | sailboat 3d model (1).glb |
| `white-sloop` | White sloop | boats | sailboat 3d model.glb |
| `racing-dinghy` | Racing dinghy | boats | sailboat 3d model (2).glb |
| `general-freighter` | General freighter | boats | cargo ship 3d model (1).glb |
| `supply-ship` | Supply ship | boats | cargo ship 3d model (2).glb |
| `container-feeder` | Container feeder | boats | cargo ship 3d model.glb |
| `island-ferry` | Island ferry | boats | passenger ferry 3d model.glb |
| `commuter-ferry` | Commuter ferry | boats | realistic ferry boat 3d model.glb |
| `coast-guard-cutter` | Coast guard cutter | boats | coast guard ship 3d model.glb |
| `attack-craft` | Fast attack craft | boats | armored naval vessel 3d model.glb |
| `attack-submarine` | Attack submarine | boats | submarine 3d model (1).glb |
| `flying-dutchman` | Flying Dutchman | boats | flying dutch man ship 3d model.glb |
| `ghost-ship` | Ghost ship | boats | mystical ghost ship 3d model.glb |
| `aurelis-tower` | Aurelis Tower | buildings | aurelis tower 3d model.glb |
| `banded-skyscraper` | Banded skyscraper | buildings | skyscraper 3d model.glb |
| `courtyard-offices` | Courtyard offices | buildings | architectural building 3d model.glb |
| `fire-escape-shops` | Fire escape shops | buildings | brick building 3d model.glb |
| `mansard-brick-block` | Mansard brick block | buildings | historic brick building 3d model.glb |
| `red-roof-corner` | Red roof corner | buildings | building 3d model (1).glb |
| `white-department-store` | White department store | buildings | building 3d model (2).glb |
| `solar-warehouse` | Solar warehouse | buildings | solar warehouse 3d model.glb |
| `aggregate-plant` | Aggregate plant | buildings | industrial conveyor system 3d model.glb |
| `light-industry-hall` | Light industry hall | buildings | school building 3d model.glb |
| `haunted-mansion` | Haunted mansion | buildings | haunted mansion 3d model.glb |
| `navy-pavilion` | Navy pavilion | buildings | indian navy ship 3d model.glb |
| `power-works` | Power works | buildings | energy infrastructure 3d model.glb |
| `onion-dome-cathedral` | Onion dome cathedral | buildings | orthodox cathedral 3d model.glb |
| `baroque-cathedral` | Baroque cathedral | buildings | cathedral 3d model (1).glb |
| `red-dome-cathedral` | Red dome cathedral | buildings | cathedral 3d model (2).glb |
| `sandstone-minster` | Sandstone minster | buildings | gothic cathedral 3d model copy.glb |
| `marble-mandir` | Marble mandir | buildings | temple 3d model (4).glb |
| `thai-temple` | Thai temple | buildings | thai temple 3d model.glb |
| `golden-stupa` | Golden stupa | buildings | thai temple 3d model (1).glb |
| `lotus-spire-temple` | Lotus spire temple | buildings | temple 3d model (1).glb |
| `blue-gopuram` | Blue gopuram | buildings | temple tower 3d model.glb |
| `painted-gopuram` | Painted gopuram | buildings | colorful temple tower 3d model.glb |
| `temple-courts` | Temple courts | buildings | temple 3d model (3).glb |
| `stone-faces-temple` | Temple of stone faces | buildings | Ancient Angkor Watt inspired temple.glb |
| `painted-step-pyramid` | Painted step pyramid | buildings | temple pyramid 3d model.glb |
| `golden-buddha` | Golden Buddha | buildings | ancient buddha temple 3d model.glb |

The general freighter is one ship out of a harbor set, and the submarine's cradle was cut off. The golden stupa was exported in
plain grey and is coloured here. The fire escape shops, the haunted mansion and the navy pavilion gained a plain plot of ground.
