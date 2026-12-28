# Ancient Greece — Classical Polis (450 BCE) Culture DLC

A self-contained CityZen culture pack for the Classical Greek city-state.

- **Identity:** `ancient-greece` ("Classical Age", 450 BCE, currency `Δ` drachma), 12 polis town names (Athens, Sparta, Corinth, Delphi, Olympia, Rhodes, Syracuse, Miletus, Thebes, Epidaurus, Knossos, Delos) and 20 Classical street-name roots (Acropolis, Agora, Athena, …) with Odos / Way / Avenue / Lane / Terrace / Walk suffixes.
- **Look:** sun-bleached Pentelic marble, whitewashed lime plaster, Aegean-blue trim and painted friezes, terracotta roof tiles, bronze and gold accents, olive-green foliage. Citizens wear chiton and himation colors: white, Aegean blue, saffron ochre, terracotta, and royal purple.
- **Pre-industrial Classical rules:** no power or sewage requirement, no road markings, traffic signals, rail, air traffic, or billboards; docks and harbors stay open for triremes and merchant galleys; modern highways, rail, airports, and power plants are disabled. Streets are lit by the bronze tripod oil-flame lamp (`greek-tripod-lamp.glb`), and waterworks use the marble nine-spout fountain house (`marble-fountain-house.glb`).
- **Custom Polis & Agora toolbar** with 10 Classical Greek SVG icons in `icons/`.

## 24 Custom Low-Poly 3D Models

- **4 Residential:** Attic Cottage, Courtyard Oikos, Artisan Stoa House, Archon Villa
- **12 Civic, Landmark, Waterworks & Park:** Bouleuterion Hall (`gov_city_hall`), Parthenon Temple (`tour_landmark`), Epidaurus Amphitheater (`art_theater`), Agora Stoa (`tour_museum`), Olympic Stadium (`tour_stadium`), Areopagus Court (`gov_courthouse`), Hoplite Garrison (`police_station` / `police_hq`), Cistern Fire Watch (`fire_station` / `fire_hq`), Asclepeion Sanctuary (`health_hospital` / `health_clinic`), Plato's Academy (`edu_elementary` / `edu_university`), Marble Fountain House (`waterworksModels`), Olive & Laurel Grove (`park`)
- **5 Period Vehicles (`hasLights: false`):** Amphora Handcart, Olive Ox Cart, Greek Chariot, Hoplite Patrol Chariot (`police`), Water-Amphora Wagon (`fire`)
- **2 Maritime Vessels:** Greek Trireme (bronze ram, painted bow eyes, banks of oars, owl-emblem sail), Aegean Merchant Galley (round-hulled *holkas* with amphora cargo and ochre-striped sail)
- **1 Street Furniture:** Greek Tripod Lamp (fluted marble pedestal and bronze Delphic tripod brazier)

## Build & Pack

```bash
# Regenerate all 24 GLB models
node scripts/build-greece-models.mjs

# Pack into a distributable PNG cart (dlc/ancient-greece/cityzen-culture-ancient-greece.cart.png)
npm run dlc:pack -- dlc/ancient-greece
```
