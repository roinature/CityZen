# Renderpeople models

The sidewalk crowd and the Explore character no longer use these; see
[people.md](people.md). Nathan walking, Sophia idling and Manuel dancing remain
as animated GLBs in Model gallery → People, about 2.4 MB in total, each with
roughly 2,400 triangles and an embedded 1024px diffuse texture. The download
carried no licence text; check the Renderpeople terms before redistributing.

## Rebuild assets

Extract the three supplied ZIPs into separate directories named after each
archive, replacing Windows backslashes in ZIP paths with directory separators.
Then run:

```sh
/Applications/Blender.app/Contents/MacOS/Blender -b \
  --python scripts/convert-renderpeople.py -- EXTRACTED_ROOT \
  client/public/models/renderpeople
```

Source files are read without modification. The converter skips the reference
T-pose, preserves skeleton animation, simplifies geometry and embeds textures.
Provenance is in the asset directory's ATTRIBUTION.txt.
