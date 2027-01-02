# Ancient Greece — Classical Polis (450 BCE) Culture DLC

A self-contained CityZen culture pack for the Classical Greek city-state.

- **Identity:** `ancient-greece` ("Classical Age", 450 BCE, currency `Δ` drachma), 12 polis town names (Athens, Sparta, Corinth, Delphi, Olympia, Rhodes, Syracuse, Miletus, Thebes, Epidaurus, Knossos, Delos) and 20 Classical street-name roots (Acropolis, Agora, Athena, …) with Odos / Way / Avenue / Lane / Terrace / Walk suffixes.
- **Look:** sun-bleached Pentelic marble, whitewashed lime plaster, Aegean-blue trim and painted friezes, terracotta roof tiles, bronze and gold accents, olive-green foliage. Citizens wear chiton and himation colors: white, Aegean blue, saffron ochre, terracotta, and royal purple.
- **Pre-industrial Classical rules:** no power or sewage requirement, no road markings, traffic signals, rail, air traffic, or billboards; docks and harbors stay open for triremes and merchant galleys; modern highways, rail, airports, and power plants are disabled. Streets are lit by the bronze tripod oil-flame lamp (`greek-tripod-lamp.glb`), and waterworks use the marble nine-spout fountain house (`marble-fountain-house.glb`).
- **Custom Polis & Agora toolbar** with 35 colour WebP icons in `icons/`: a distinct icon for each of the 31 enabled building buttons, three editing-tool icons, and matching category and service-group artwork. Icons are 160 × 160 pixels.

## 24 Custom Low-Poly 3D Models

- **4 Residential:** Attic Cottage, Courtyard Oikos, Artisan Stoa House, Archon Villa
- **2 Commercial (Agora Market):** Agora Shops (low and medium density), Market Stoa (medium and high)
- **2 Industrial (Kerameikos Workshops):** Bronze Smithy (low and medium density), Potters' Yard (any density)
- **12 Civic, Landmark, Waterworks & Park:** Bouleuterion Hall (`gov_city_hall`), Parthenon Temple (`tour_landmark`), Epidaurus Amphitheater (`art_theater`), Agora Stoa (`tour_museum`), Olympic Stadium (`tour_stadium`), Areopagus Court (`gov_courthouse`), Hoplite Garrison (`police_station` / `police_hq`), Cistern Fire Watch (`fire_station` / `fire_hq`), Asclepeion Sanctuary (`health_hospital` / `health_clinic`), Plato's Academy (`edu_elementary` / `edu_university`), Marble Fountain House (`waterworksModels`), Olive & Laurel Grove (`park`)
- **10 Period Vehicles (`hasLights: false`):** Amphora Handcart, Olive Ox Cart, Greek Chariot, Hoplite Patrol Chariot (`police`), Water-Amphora Wagon (`fire`), Healer's Wagon (`ambulance`), Koprologoi Refuse Cart (`garbage`), Agora Ox Wagon (`bus`), Hired Chariot (`taxi`), Marble Block Ox Wagon (`construction`). Walking horses and yoked oxen draw them, men pull the handcarts, and each has its driver aboard
- **2 Maritime Vessels:** Greek Trireme (bronze ram, painted bow eyes, banks of oars, owl-emblem sail), Aegean Merchant Galley (round-hulled *holkas* with amphora cargo and ochre-striped sail)
- **1 Street Furniture:** Greek Tripod Lamp (fluted marble pedestal and bronze Delphic tripod brazier)

## Missions, Facts & Scenarios

The pack bundles Classical Age history for the city history engine (Chronicle panel), following the same schema as Imperial Rome:

- **14 historical facts** on the polis and oikos, fountain houses, the agora, demokratia and the Boule, the Areopagus, the Parthenon, Athena's olive, the Theatre of Dionysus, philosophy and the Academy, Asclepius and Hippocrates, the Olympic Games, hoplites, triremes and Piraeus, and cisterns and fire. Facts unlock at the start, when a related building is placed, or when a mission or story event completes.
- **6 missions:** Springs for the Polis → Meet Me in the Agora → Rule by the Demos → Glory to Athena / Theatre, Learning & Healing → Laurels, Spears & Triremes. Rewards run from Δ12,000 to Δ40,000.
- **3 story events:** Founding of the Polis (on start), The Grain Fleet from the Black Sea (year 2, with a choice), and The Great Panathenaia (finale).
- **2 scenarios:** *The Age of Pericles: Founding a Polis* (story, all 6 missions) and *Apoikia: A Colony Across the Sea* (challenge, first 3 missions).

Every objective uses only building types and zones enabled in `ancient-greece`.

## Icon parity

Run `npm run dlc:icon-report` to refresh the visual audit after changing icons or toolbar mappings. Icon coverage is complete; eight slots still use base-game models, tracked separately by the report.

## Build & Pack

```bash
# Regenerate the code-built GLB models
node scripts/build-greece-models.mjs

# Rebuild the road vehicles with their animals, drivers and walkers (needs ffmpeg)
npm run dlc:greek-vehicles

# Rebuild the four houses from their editable Bob sources (models/*.pipe)
npm run dlc:greek-houses

# Rebuild the agora shops, market stoa, potters' yard and bronze smithy the same way
npm run dlc:greek-shops

# Pack into a distributable PNG cart (dlc/ancient-greece/cityzen-culture-ancient-greece.cart.png)
npm run dlc:pack -- dlc/ancient-greece
```

## Supplied temples

| Model | Used for | Supplied file |
| --- | --- | --- |
| `parthenon-temple` | Parthenon Temple (`tour_landmark`) | ancient greek temple 3d model.glb |
| `asclepeion-sanctuary` | Asclepeion Sanctuary (`health_hospital`) | greek temple 3d model.glb |

These are Tripo GLBs supplied by the user in `Downloads/temples` and prepared by `scripts/import-tripo-cars.mjs`, as listed in `scripts/lib/tripoTemples.mjs`. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.

## Supplied city walls

| Pieces of `city-wall.glb` | Supplied file |
| --- | --- |
| Wall, and the deck over wide roads | stone fortress wall 3d model.glb |
| Gate over a one-cell road, and the towers (the arch's end, mirrored) | medieval fortress arch 3d model.glb |

These are Tripo GLBs supplied by the user in `Downloads/walls` and prepared by `scripts/build-wall-kits.mjs`, as listed in `scripts/lib/tripoWalls.mjs`. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.
