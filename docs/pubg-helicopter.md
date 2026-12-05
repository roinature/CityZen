# PUBG helicopter and helipad

The supplied FBX contains two assets, exported separately:

- `client/public/models/pubg-helicopter/helicopter.glb`: 10,786 triangles, 843,500 bytes. Available as **PUBG helicopter** in Explore mode's Helicopter selector. Main and tail rotors animate independently; switching uses the existing flight state, controls and camera behavior.
- `client/public/models/pubg-helicopter/helipad.glb`: 1,858 triangles, 329,764 bytes. Replaces the procedural platform at the existing 2 × 2 **Helicopter Pad** facility. The pad is independent of the flyable aircraft. A procedural fallback stays visible during loading or a failed request.

Both assets have separate Model Gallery entries. GLBs embed their textures and use Y-up, +X forward and grounded origins. The helicopter's fuselage length is normalized to 1; the pad's maximum horizontal dimension is 1. The platform is fitted within the existing building footprint. Flight templates share session resources; buildings clone geometry and materials for independent disposal.

Regenerate with:

```sh
/Applications/Blender.app/Contents/MacOS/Blender -b --disable-autoexec -t 2 \
  --python scripts/convert-pubg-helicopter.py -- \
  /Users/roibenhaim/Downloads/pubg-mobile-helicopter \
  client/public/models/pubg-helicopter
```

The supplied folder contains no authorship/license metadata; provenance is recorded in the asset's `ATTRIBUTION.txt` without assigning an unverified license.

Verification: client production build passed; Khronos validation reports zero errors and warnings for both GLBs (one unused UV information message each). Browser checks verified textured rendering, independent rotor nodes, aircraft loading/switching with preserved position, asynchronous facility replacement and removal. The complete Model Gallery check loaded all 117 entries without uncaught errors. Combined assets were visually inspected in a rendered screenshot.
