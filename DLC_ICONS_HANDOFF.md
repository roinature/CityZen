# CityZen DLC Build Toolbar Icons — Handoff for GPT

## Goal
Finish the remaining **5 icons** for the **Ancient Greece** DLC (`dlc/ancient-greece/`), the last DLC still missing colorful raster icons. All other 11 DLCs are already 100% converted to colorful raster `.webp` icons.

## Critical User Workflow Rule
> Generate colorful, attractive stylized 3D miniature game UI icons (160×160 `.webp`, rendered full-bleed inside 42×42px circular toolbar buttons).

---

## Current Status Across All 12 DLCs
- **11 of 12 DLCs are 100% DONE:** `abyssal-reef`, `age-of-pyramids`, `art-deco-1920s`, `cyberpunk-2099`, `edo-japan`, `medieval-europe`, `polynesian-island`, `roman-times`, `viking-norse`, `wild-west`, `ww2-times`.
- **`ancient-greece` — 5/10 DONE, 5 remaining:**
  - ~~`amphitheater`~~ — **DONE** (`dlc/ancient-greece/icons/amphitheater.webp`)
  - ~~`amphora`~~ — **DONE** (`dlc/ancient-greece/icons/amphora.webp`)
  - ~~`hoplite-shield`~~ — **DONE** (`dlc/ancient-greece/icons/hoplite-shield.webp`)
  - ~~`horse-chariot`~~ — **DONE** (`dlc/ancient-greece/icons/horse-chariot.webp`)
  - ~~`ionic-column`~~ — **DONE** (`dlc/ancient-greece/icons/ionic-column.webp`)
  - **`marble-fountain`** ← **NEXT (6/10)**
  - **`olive-laurel`** (7/10)
  - **`parthenon-pediment`** (8/10)
  - **`tripod-flame`** (9/10)
  - **`trireme`** (10/10)

### Reference Images (Approved Ancient Greece Style)
- `dlc/ancient-greece/icons/amphitheater.webp` (full-res: `/Users/roibenhaim/.gemini/antigravity/brain/2de8c3ce-8230-45b5-be64-86c68c7dfcfd/greece_amphitheater_icon_v3_1798478297221.jpg`)
- `dlc/ancient-greece/icons/amphora.webp` (full-res: `/Users/roibenhaim/.gemini/antigravity/brain/2de8c3ce-8230-45b5-be64-86c68c7dfcfd/greece_amphora_icon_v2_1798478449037.jpg`)
- `dlc/ancient-greece/icons/hoplite-shield.webp` (full-res: `/Users/roibenhaim/.gemini/antigravity/brain/2de8c3ce-8230-45b5-be64-86c68c7dfcfd/hoplite_shield_icon_1798478492613.jpg`)
- `dlc/ancient-greece/icons/horse-chariot.webp` (full-res: `/Users/roibenhaim/.gemini/antigravity/brain/2de8c3ce-8230-45b5-be64-86c68c7dfcfd/greece_chariot_icon_v2_1798478556034.jpg`)
- `dlc/ancient-greece/icons/ionic-column.webp` (full-res: `/Users/roibenhaim/.gemini/antigravity/brain/2de8c3ce-8230-45b5-be64-86c68c7dfcfd/greece_ionic_column_icon_v2_1798478611128.jpg`)

---

## Locked-In Art Direction (Ancient Greece Set)
- **Style:** High-craft stylized 3D miniature isometric / 3-quarter game UI icon — charming, tactile, vibrant saturated colors, warm sunlit Aegean golden-hour key light, soft rim lighting, clean bold silhouettes that read instantly at `42×42px`.
- **Composition:** `1:1` square aspect ratio. Subject centered with **~15% margin on all sides** so circular cropping never clips edges.
- **Background:** Smooth, rich glowing Aegean Mediterranean cobalt-blue top-left to warm sunlit gold-terracotta bottom-right gradient (matching the 5 completed Ancient Greece icons).
- **Hard constraints:** Strictly **NO text, NO labels, NO UI borders/frames/circles drawn into the image, NO watermarks**.

---

## Remaining 5 Prompts (Ancient Greece 6–10)

6. **`marble-fountain`** (*Krene Spring Fountain*):
   Sculpted white-marble tiered classical fountain basin with a gleaming golden-bronze lion-head water spout pouring a sparkling turquoise-blue arc of crystal-clear water into a brimming circular turquoise pool, framed by two small fluted pillars and tiny green laurel shrubs on a sunlit limestone base.

7. **`olive-laurel`** (*Olive & Laurel Grove / Parks*):
   A lush miniature golden-hour Mediterranean olive tree with gnarled warm-brown trunk, silvery-green foliage, and plump green olives, intertwined with a gleaming golden victory laurel wreath resting on a sunlit limestone garden plinth with tiny wildflowers.

8. **`parthenon-pediment`** (*Parthenon / Acropolis Temple*):
   An iconic miniature Ancient Greek Doric marble temple (Parthenon-inspired) with crisp white fluted columns, a sculpted triangular pediment with gilded gold-and-cobalt frieze accents, and a vibrant terracotta-tiled pitched roof sitting atop a stepped marble stylobate with two tiny green cypress trees.

9. **`tripod-flame`** (*Delphic Bronze Tripod & Sacred Flame*):
   An ornate Ancient Greek cast-bronze three-legged sacrificial tripod cauldron with gold filigree rims and lion-paw feet, holding a vibrant glowing orange-and-gold sacred Olympic/Delphic flame, standing on a round carved white-marble sanctuary pedestal.

10. **`trireme`** (*Ancient Greek Trireme Warship*):
    A charming miniature Ancient Greek wooden trireme galley with a gleaming bronze battering ram at the prow, a painted staring eye (ophthalmos) on the bow, a billowing cream square sail with a bold cobalt-blue Greek key stripe, neat rows of wooden oars, floating on a small disk of sparkling turquoise Aegean waves.

---

## Post-Processing & Wrap-Up
For each generated icon:
```bash
cwebp -resize 160 160 -q 90 <source-image> -o dlc/ancient-greece/icons/<name>.webp
```
Then replace `"icons/<name>.svg"` → `"icons/<name>.webp"` in `dlc/ancient-greece/pack.json`.

Once all 10 are converted:
1. Delete the 10 old `.svg` files in `dlc/ancient-greece/icons/`.
2. Update any Ancient Greece tests in `client/tests/` if they assert `.svg` icon paths.
3. Repack the Ancient Greece DLC cart via `scripts/pack-dlc.mjs`.
