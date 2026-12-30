# CityZen — Medieval Europe DLC Missing Icons Handoff

## Goal
Generate the **14 missing toolbar icons** for the **Medieval Europe** DLC (`dlc/medieval-europe/`), wire them into `dlc/medieval-europe/pack.json`, fix the two ungrouped service buildings (`health_cemetery`, `edu_library`) that currently spawn fallback SVG service categories, and repack `dlc/medieval-europe/cityzen-culture-medieval-europe.cart.png`.

## Critical Rule
> Generate colorful, attractive stylized 3D miniature game UI icons (`160×160` `.webp`, rendered full-bleed inside `42×42px` circular toolbar buttons).

---

## Reference Images (Approved Medieval Europe Style)
Inspect these existing icons before generating to match palette, lighting, plinth style, and background gradient:
- `dlc/medieval-europe/icons/castle-keep.webp`
- `dlc/medieval-europe/icons/stone-well.webp`
- `dlc/medieval-europe/icons/city-wall.webp`
- `dlc/medieval-europe/icons/gothic-cathedral.webp`
- `dlc/medieval-europe/icons/abbey-cross.webp`
- `dlc/medieval-europe/icons/heraldic-shield.webp`

---

## Locked-In Art Direction (Medieval Europe Set)
- **Style:** High-craft stylized 3D miniature isometric / 3-quarter game UI diorama resting on a compact mossy cobblestone/stone island plinth with tiny tufts of grass and wildflowers — charming, tactile painterly materials, vibrant saturated colors, bold clean silhouette that reads instantly at `42×42px`.
- **Lighting:** Warm golden-hour key light from the bottom-right, cool slate-teal rim light from the top-left.
- **Background:** Smooth diagonal gradient from deep muted slate-teal (`#1d4b57`) at top-left to warm sunlit amber-gold (`#f2a84b`) at bottom-right (matching all existing `dlc/medieval-europe/icons/*.webp`).
- **Composition:** `1:1` square aspect ratio. Subject centered with **~15% margin on all sides** so circular cropping never clips edges.
- **Hard constraints:** Strictly **NO text, NO letters, NO labels, NO UI borders/frames/circles drawn into the image, NO watermarks**.

---

## The 14 Missing Icons & Prompts

### Part 1 — Military / Army & Defenses (7 icons, currently white-line SVGs)

1. **`iron-mine`** → `mil_mine` (*Iron & Stone Mine*)
   > A charming miniature medieval stone-and-iron mine entrance carved into a rocky mossy hillside, braced with heavy oak timber beams and an arched tunnel opening glowing softly with a warm hanging lantern, iron ore chunks and a small wooden mine cart overflowing with dark iron ore and cut stone blocks, with an iron pickaxe leaning beside the entrance, resting on a compact mossy stone diorama base.

2. **`granary-storehouse`** → `mil_granary` (*Granary & Storehouse*)
   > A charming miniature medieval half-timbered stone-and-oak granary and storehouse with a steep warm golden-thatched pitched roof, sturdy wooden double doors ajar, plump burlap grain sacks, wooden ale barrels, and golden wheat sheaves stacked neatly outside on a compact mossy stone diorama plinth with tiny wildflowers.

3. **`barracks`** → `mil_barracks` (*Barracks*)
   > A charming miniature medieval fortified stone-and-timber soldier barracks hall with a steep crimson-tiled roof, crenellated stone doorway flanked by royal blue-and-gold heraldic banners, a wooden rack of gleaming halberds, swords, and round shields outside, and a small training dummy on a compact mossy cobblestone diorama plinth.

4. **`archery-range`** → `mil_archery_range` (*Archery Range*)
   > A charming miniature medieval archery range featuring a large round woven-straw bullseye target with vibrant red, white, and gold rings pierced by feathered arrows on a sturdy wooden tripod stand, beside a small timber archer's awning with a wooden longbow and leather quiver of arrows, resting on a compact grassy mossy stone diorama plinth.

5. **`knight-stables`** → `mil_stables` (*Stables*)
   > A charming miniature medieval timber-and-stone knight stables barn with a pitched red-brown shingled roof, open wooden Dutch stall doors with a noble chestnut warhorse peeking out wearing a royal blue-and-gold caparison cloth, a golden horseshoe mounted above the arch, and golden hay bales beside a wooden water trough on a compact mossy stone diorama plinth.

6. **`blacksmith-forge`** → `mil_blacksmith` (*Blacksmith*)
   > A charming miniature medieval stone blacksmith smithy with a stout stone chimney, an open brick forge hearth glowing brightly with orange-gold embers and sparks, a heavy dark-iron anvil with a blacksmith's hammer and a glowing forged steel blade resting on it, and a wooden quenching barrel on a compact mossy stone diorama plinth.

7. **`watchtower`** → `mil_watchtower` (*Watchtower*)
   > A charming miniature tall medieval cylindrical stone watchtower with arched arrow-slit windows, overhanging timber-and-stone crenellated parapet, a bright glowing fire beacon brazier on the battlements, a fluttering crimson-and-gold pennant flag at the top, and an iron-bound wooden door at the base on a compact mossy stone diorama plinth.

---

### Part 2 — Service Buildings Missing Custom Icons (5 icons, currently modern facade photos)

8. **`dungeon-keep`** → `police_jail` (*Dungeon Keep*)
   > A charming miniature grim-yet-stylized medieval grey-limestone dungeon gaol tower with stout corner turrets, a heavy black-iron barred portcullis archway, small iron-grated cell windows, a glowing wrought-iron wall torch beside the gate, and a set of oversized brass jailer's keys resting by the steps on a compact mossy stone diorama plinth.

9. **`abbey-scriptorium`** → `edu_library` (*Abbey Scriptorium*)
   > A charming miniature medieval illuminated manuscript lectern and cloistered scriptorium vignette: an ornate carved-oak reading lectern holding a large open gold-and-crimson illuminated medieval manuscript book (no readable letters) with a white goose-feather quill pen, brass inkwell, and stacked leather-bound tomes under a small arched stone abbey cloister roof with slate tiles, resting on a compact mossy stone diorama plinth.

10. **`estates-hall`** → `gov_parliament` (*Royal Estates Hall*)
    > A charming miniature grand medieval Gothic royal estates assembly hall and belfry with warm limestone stepped gables, tall glowing arched hall windows, a steep royal-blue slate roof crowned by a slender central clock-belfry spire topped with a golden crown weathervane, and crimson-and-gold royal banners flanking the arched entrance on a compact mossy stone diorama plinth.

11. **`market-cross`** → `gov_monument` (*Market Cross*)
    > A charming miniature ornate medieval octagonal carved-limestone market cross monument rising from stepped stone plinth stairs, featuring Gothic pointed-arch niches, sculpted pinnacles, a tall decorated spirelet topped with a gilded finial, and small colorful woven market baskets and wildflowers at the base on a compact mossy cobblestone diorama plinth.

12. **`churchyard`** → `health_cemetery` (*Churchyard*)
    > A charming peaceful miniature medieval stone-walled parish churchyard with a tiny slate-roofed stone mortuary chapel with a small bellcote, a low mossy stone wall with an arched wrought-iron gate, two weathered carved stone headstones, a dark-green cypress tree, and soft lavender flowers on a compact mossy stone diorama plinth.

---

### Part 3 — Remaining Line-SVG Fallbacks (2 icons)

13. **`water-conduit`** → `utility_water_pipe` (*Stone Water Conduit / Water Pipe*)
    > A charming miniature medieval carved-stone water conduit channel and lead-lined timber pipe resting on low mossy stone arches, with sparkling clear turquoise-blue spring water flowing smoothly through the open stone trough and spilling from a carved lion-head bronze spout into a small stone catch basin, on a compact mossy cobblestone diorama plinth.

14. **`medieval-farm`** → `zone_agriculture` (*Medieval Farmland / Agriculture*)
    > A charming miniature medieval sunlit golden wheat field with neat plowed furrows, tall ripe golden wheat sheaves tied with twine, a rustic woven-wattle wooden fence, a small wooden hand plow, and a tiny thatched hayrick on a compact mossy stone-and-earth diorama plinth with wildflowers.

---

## Post-Processing & Integration Steps

### 1. Convert each generated image to `160×160` `.webp`
```bash
cwebp -resize 160 160 -q 90 <source-image> -o dlc/medieval-europe/icons/<name>.webp
```

### 2. Update `dlc/medieval-europe/pack.json`
1. **Fix the 2 rogue fallback SVG service categories** (`[+]` Health and Graduation Cap Education):
   In `toolbar.services`, add `"health_cemetery"` and `"edu_library"` to the `"welfare"` group's `types` array:
   ```json
   {
     "id": "welfare",
     "label": "Infirmary, Bell & School",
     "icon": "icons/abbey-cross.webp",
     "types": [
       "health_clinic",
       "health_hospital",
       "health_cemetery",
       "fire_station",
       "fire_hq",
       "edu_elementary",
       "edu_library",
       "edu_university"
     ]
   }
   ```

2. **Add `icon` entries in `buildingOverrides`**:
   - Existing overrides (add `"icon"` field to each):
     - `"police_jail"` → `"icon": "icons/dungeon-keep.webp"`
     - `"edu_library"` → `"icon": "icons/abbey-scriptorium.webp"`
     - `"gov_parliament"` → `"icon": "icons/estates-hall.webp"`
     - `"gov_monument"` → `"icon": "icons/market-cross.webp"`
     - `"health_cemetery"` → `"icon": "icons/churchyard.webp"`
   - New overrides to add:
     - `"mil_mine"`: `{ "icon": "icons/iron-mine.webp" }`
     - `"mil_granary"`: `{ "icon": "icons/granary-storehouse.webp" }`
     - `"mil_barracks"`: `{ "icon": "icons/barracks.webp" }`
     - `"mil_archery_range"`: `{ "icon": "icons/archery-range.webp" }`
     - `"mil_stables"`: `{ "icon": "icons/knight-stables.webp" }`
     - `"mil_blacksmith"`: `{ "icon": "icons/blacksmith-forge.webp" }`
     - `"mil_watchtower"`: `{ "icon": "icons/watchtower.webp" }`
     - `"utility_water_pipe"`: `{ "icon": "icons/water-conduit.webp" }`
     - `"zone_agriculture"`: `{ "icon": "icons/medieval-farm.webp" }`

### 3. Repack the Medieval Europe DLC cart & verify
```bash
npm run build -w shared && node --experimental-transform-types --no-warnings scripts/pack-dlc.mjs dlc/medieval-europe
```
Optionally rebuild the icon parity report (`npm run dlc:icon-report`) and verify in the browser on `http://localhost:5173` that every Services category and submenu button renders a circular `.webp` icon with zero white-line SVG or photo fallbacks.
