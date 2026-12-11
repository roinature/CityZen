#!/usr/bin/env python3
"""Author the bus-stop ObjectSculptSpec from the starter spec. Units are metres (est. from
post height ~2.1 m). Origin: ground, centre of the shelter. Front = +Z. Left = +X is NOT used
(object, not character)."""
import copy, json

SPEC = "object-sculpt-spec.json"
d = json.load(open(SPEC))
root = d["componentTree"][0]
base_mat = d["materials"][0]
ROOT_TEMPLATE = copy.deepcopy(root)


def rgba(hex_, a=1.0):
    h = hex_.lstrip("#")
    return f"rgba({int(h[0:2],16)}, {int(h[2:4],16)}, {int(h[4:6],16)}, {a})"


# ---------------------------------------------------------------- materials
MATS = {
    # id: (name, hex, secondary hex, class, metalness, roughness, extra)
    "roof-teal":   ("Powder-coated teal roof", "#5E7F78", "#4A6660", "metal", 0.55, 0.45, {}),
    "post-cream":  ("Cream powder-coated frame", "#E6DFC8", "#CFC7AC", "metal", 0.35, 0.5, {}),
    "glass-frit":  ("Frosted frit-pattern glazing", "#A9C0C4", "#EDF3F4", "glass", 0.0, 0.25, {"opacity": 0.55}),
    "alu-bench":   ("Brushed aluminium slats", "#C9CDCF", "#9EA3A6", "metal", 0.85, 0.35, {}),
    "pole-grey":   ("Grey painted stop pole", "#7F8B93", "#69747B", "metal", 0.5, 0.5, {}),
    "sign-blue":   ("Blue stop sign plate", "#2F5C9E", "#244A82", "plastic", 0.0, 0.4, {}),
    "bin-green":   ("Green moulded bin", "#1F5E43", "#184A36", "plastic", 0.0, 0.6, {}),
    "pavement":    ("Grey asphalt pavement", "#7B7E80", "#65686A", "stone", 0.0, 0.9, {}),
}
LOCAL = {
    "roof-teal": [("roof-edge-dirt", "rain-streak dirt along the front fascia lip and roof edge", 0.12)],
    "post-cream": [("post-base-grime", "ground-level grime band on the lower 20 cm of each post", 0.2)],
    "glass-frit": [("frit-pattern", "white diagonal-chevron frit pattern covering ~55% of each panel; clear gaps between bands", 0.0)],
    "alu-bench": [("slat-wear", "brushed highlights along slat top edges, slight dulling at seat centre", 0.1)],
    "pole-grey": [("pole-scuffs", "scuffed paint and rust-free scratches under 1.2 m", 0.1)],
    "sign-blue": [("sign-fade", "UV-faded upper edge of blue plate", 0.05)],
    "bin-green": [("bin-grime", "lid and rim dirt, yellow label stripe", 0.15)],
    "pavement": [("leaf-litter", "scattered yellow leaves and tyre-dust darkening near the kerb edge", 0.15)],
}
mats = []
for mid, (name, hx, hx2, cls, metal, rough, extra) in MATS.items():
    m = copy.deepcopy(base_mat)
    m.update(id=mid, name=name, baseColor=hx, color=hx)
    m["albedo"]["dominant"] = hx
    m["albedo"]["secondary"] = [hx2, hx]
    m["colorVariation"]["palette"] = [hx, hx2]
    m["colorVariation"]["pattern"] = "streaked" if cls != "stone" else "mottled"
    m["colorVariation"]["amplitude"] = 0.08
    m["metalness"] = {"base": metal, "variation": 0.1 if metal else 0.0}
    m["roughness"]["base"] = rough
    m["roughness"]["variation"] = 0.12
    m["dirt"] = {"amount": {"base": LOCAL[mid][0][2] or 0.05}, "cavityBias": {"base": 0.1}, "color": "#2F2A22"}
    m["ambientOcclusion"]["cavityStrength"] = 0.3
    m["localOverrides"] = [
        {"id": lid, "region": lid, "description": desc, "evidenceRefs": ["full-object"]}
        for lid, desc, _ in LOCAL[mid]
    ]
    for k, v in extra.items():
        m[k] = v
    if cls == "glass":
        m["transmission"] = 0.6
        m["notes"] = "Frosted glass: frit pattern is an albedo/alpha mask, not geometry."
    mats.append(m)
d["materials"] = mats


# ---------------------------------------------------------------- components
def comp(cid, name, level, role, prim, dims, pos, mat, rationale, parent="root",
         socket=None, start=None, end=None, contact="butt", importance=0.6,
         topo="assembled-solid", features=None, details=None, rot=(0, 0, 0),
         bevel=0.0, tier="blockout", sockets=None, collider=True):
    c = copy.deepcopy(ROOT_TEMPLATE)
    c.update(id=cid, name=name, level=level, role=role, importance=importance, confidence=0.7,
             primitive=prim, topologyClass=topo, topologyRationale=rationale, parent=parent,
             material=mat, materialLayers=[mat], fidelityTier=tier)
    w, h, dp = dims
    c["dimensions"] = {"width": w, "height": h, "depth": dp, "units": "m", "confidence": 0.65}
    c["transform"] = {"position": list(pos), "rotation": list(rot)}  # no "scale": generator would override dimensions
    c["geometryDescriptor"]["topologyIntent"] = rationale
    c["geometryDescriptor"]["edgeTreatment"] = {
        "type": "bevel" if bevel else "none", "bevelRadius": bevel, "segments": 2 if bevel else 1}
    hxm = next(m for m in mats if m["id"] == mat)
    cls = MATS[mat][3]
    dom, sec = rgba(MATS[mat][1]), rgba(MATS[mat][2])
    c["colorMaterialRecipe"] = {
        "dominantAlbedo": dom, "secondaryAlbedo": sec, "materialClass": cls,
        "materialClassConfidence": 0.75,
        "colorGradient": {"type": "linear", "stops": [{"position": 0.0, "color": dom},
                                                       {"position": 1.0, "color": sec}]}}
    if parent is not None:
        px = pos
        c["attachment"] = {
            "parentId": parent, "parentSocket": socket or "root-origin",
            "localStart": list(start or pos), "localEnd": list(end or pos),
            "contactType": contact, "embedDepth": 0.01, "gapTolerance": 0.01,
            "evidenceRefs": ["full-object"]}
    c["localFeatures"] = features or []
    c["details"] = details or []
    ap = c["actionProfile"]
    ap["animationRole"] = role
    ap["pivot"] = {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.6}
    ap["collider"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": False,
                      "notes": "Axis-aligned box proxy of the part."}
    ap["destruction"]["debrisMaterial"] = mat
    ap["destruction"]["fractureGroup"] = cid
    if sockets:
        ap["sockets"] = sockets
    return c


W, H, D = 3.5, 2.23, 1.1  # overall estimate
POST_X, POST_Z = 1.55, 0.5
root.update(id="root", name="Bus Stop Shelter", level="macro", role="body",
            primitive="box", material="pavement", materialLayers=["pavement"],
            topologyRationale="Root is the pavement slab the shelter stands on: a flat slab, so every child is anchored to a real part (the generator renders every node).",
            fidelityTier="blockout")
root["dimensions"] = {"width": 6.0, "height": 0.05, "depth": 2.4, "units": "m", "confidence": 0.6}
root["transform"] = {"position": [0, 0.025, 0.1], "rotation": [0, 0, 0]}
root["geometryDescriptor"]["topologyIntent"] = "group root; no visible geometry of its own beyond collider proxy"
root["colorMaterialRecipe"] = {
    "dominantAlbedo": rgba("#7B7E80"), "secondaryAlbedo": rgba("#65686A"), "materialClass": "stone",
    "materialClassConfidence": 0.6,
    "colorGradient": {"type": "linear", "stops": [{"position": 0, "color": rgba("#7B7E80")},
                                                   {"position": 1, "color": rgba("#65686A")}]}}
root["actionProfile"]["sockets"] = [
    {"id": "root-origin", "localPosition": [0, 0, 0]},
    {"id": "roof-seat", "localPosition": [0, 2.1, 0]},
    {"id": "front-left-foot", "localPosition": [-POST_X, 0, POST_Z]},
    {"id": "front-right-foot", "localPosition": [POST_X, 0, POST_Z]},
    {"id": "back-wall-line", "localPosition": [0, 0.25, -0.5]},
    {"id": "bench-seat", "localPosition": [-0.5, 0.45, -0.1]},
]
root["actionProfile"]["collider"]["scale"] = [1, 1, 1]

C = [root]
# ---- macro
C.append(comp("roof-assembly", "Roof assembly", "macro", "roof", "box", (3.5, 0.07, 1.25), (0, 2.195, 0.05),
              "roof-teal", "Thin flat slab with overhang; the fascia is a separate child.",
              socket="roof-seat", start=(0, 2.16, 0.05), end=(0, 2.23, 0.05), contact="overlap", importance=0.9, bevel=0.01,
              details=["flat shallow roof", "cream fascia band"]))
C.append(comp("post-frame", "Front sill rail", "macro", "structure", "box", (3.2, 0.1, 0.12), (0, 0.3, 0.5),
              "post-cream", "Front sill rail tying the posts together; posts and mullions hang from it.",
              socket="root-origin", start=(-1.6, 0.3, 0.5), end=(1.6, 0.3, 0.5), contact="embed", importance=0.9))
C.append(comp("glass-back-2", "Centre back glass panel", "macro", "enclosure", "box", (1.0, 1.66, 0.012), (0, 1.08, -0.5),
              "glass-frit", "Flat glazing sheets: thin plates.", socket="back-wall-line",
              start=(-0.5, 0.25, -0.5), end=(0.5, 1.91, -0.5), contact="overlap", importance=0.9,
              topo="surface-relief", features=[{"id": "frit-chevrons-2", "type": "surface-pattern", "description": "white diagonal-chevron frit bands, alpha mask in material"}]))
C.append(comp("bench", "Bench cross rail", "macro", "seat", "box", (2.1, 0.04, 0.06), (-0.54, 0.36, -0.2),
              "post-cream", "Cream cross rail carrying the slats and brackets.", socket="bench-seat",
              start=(-1.6, 0.4, -0.45), end=(0.5, 0.9, -0.05), contact="overlap", importance=0.8))
C.append(comp("stop-pole", "Bus stop pole", "macro", "signage", "cylinder", (0.08, 2.3, 0.08), (-2.05, 1.15, 0.55),
              "pole-grey", "Round-section pole, tube-like but straight: cylinder primitive.",
              socket="root-origin", start=(-2.05, 0, 0.55), end=(-2.05, 2.3, 0.55), contact="embed", importance=0.7))
# ---- meso
C.append(comp("roof-fascia", "Front fascia band", "meso", "trim", "box", (3.2, 0.22, 0.04), (0, 2.03, 0.55),
              "post-cream", "Flat rectangular trim band under the roof lip.", parent="roof-assembly",
              socket="roof-seat", start=(-1.6, 1.92, 0.53), end=(1.6, 2.14, 0.57), contact="overlap",
              importance=0.7,
              features=[{"id": "fascia-stickers", "type": "decal", "description": "two small rectangular logo stickers on fascia"}]))
for side, sx in (("left", -POST_X), ("right", POST_X)):
    C.append(comp(f"post-{side}", f"Front post ({side})", "meso", "structure", "box", (0.1, 2.1, 0.14),
                  (sx, 1.05, POST_Z), "post-cream", "Square-section post.", parent="post-frame",
                  socket=f"front-{side}-foot", start=(sx, 0, POST_Z), end=(sx, 2.1, POST_Z), contact="embed",
                  importance=0.8, bevel=0.008, sockets=None))
for i, x in enumerate((-0.52, 0.52)):
    C.append(comp(f"mullion-{i+1}", f"Back-wall mullion {i+1}", "meso", "structure", "box", (0.04, 1.66, 0.05),
                  (x, 1.08, -0.5), "post-cream", "Slim vertical bar between glass sheets.", parent="post-frame",
                  socket="back-wall-line", start=(x, 0.25, -0.5), end=(x, 1.91, -0.5), contact="overlap",
                  importance=0.5))
for i, x in ((0, -1.04), (2, 1.04)):
    C.append(comp(f"glass-back-{i+1}", f"Back glass panel {i+1}", "meso", "enclosure", "box", (1.0, 1.66, 0.012),
                  (x, 1.08, -0.5), "glass-frit", "Flat sheet with frit pattern carried by material.", parent="glass-back-2",
                  socket="back-wall-line", start=(x - 0.5, 0.25, -0.5), end=(x + 0.5, 1.91, -0.5),
                  contact="overlap", importance=0.8, topo="surface-relief",
                  features=[{"id": f"frit-chevrons-{i+1}", "type": "surface-pattern",
                             "description": "white diagonal-chevron frit bands, alpha mask in material"}]))
C.append(comp("glass-side", "Right side glass pane", "meso", "enclosure", "box", (0.012, 1.66, 1.0),
              (1.52, 1.08, 0.0), "glass-frit", "Flat sheet.", parent="glass-back-2", socket="front-right-foot",
              start=(1.52, 0.25, -0.5), end=(1.52, 1.91, 0.5), contact="overlap", importance=0.5, topo="surface-relief"))
for i, y in enumerate((0.62, 0.72, 0.82)):
    C.append(comp(f"bench-back-slat-{i+1}", f"Bench back slat {i+1}", "meso", "seat", "box", (2.1, 0.07, 0.02),
                  (-0.54, y, -0.4), "alu-bench", "Flat aluminium strip.", parent="bench", socket="bench-seat",
                  start=(-1.59, y, -0.4), end=(0.51, y, -0.4), contact="overlap", importance=0.4))
for i, z in enumerate((-0.32, -0.2, -0.08)):
    C.append(comp(f"bench-seat-slat-{i+1}", f"Bench seat slat {i+1}", "meso", "seat", "box", (2.1, 0.02, 0.07),
                  (-0.54, 0.44, z), "alu-bench", "Flat aluminium strip.", parent="bench", socket="bench-seat",
                  start=(-1.59, 0.44, z), end=(0.51, 0.44, z), contact="overlap", importance=0.4))
C.append(comp("bench-bracket-a", "Bench bracket A (outer)", "meso", "seat", "box", (0.04, 0.4, 0.4),
              (-1.35, 0.25, -0.2), "post-cream", "Steel bracket plate.", parent="bench", socket="bench-seat",
              start=(-1.35, 0.05, -0.4), end=(-1.35, 0.45, 0.0), contact="embed", importance=0.3))
C.append(comp("bench-bracket-b", "Bench bracket B (inner)", "meso", "seat", "box", (0.04, 0.4, 0.4),
              (-0.25, 0.25, -0.2), "post-cream", "Steel bracket plate.", parent="bench", socket="bench-seat",
              start=(-0.25, 0.05, -0.4), end=(-0.25, 0.45, 0.0), contact="embed", importance=0.3))
C.append(comp("stop-sign", "Blue stop plate", "meso", "signage", "box", (0.11, 0.3, 0.03), (-2.05, 2.0, 0.6),
              "sign-blue", "Flat plate clamped on pole.", parent="stop-pole", socket="root-origin",
              start=(-2.05, 1.85, 0.6), end=(-2.05, 2.15, 0.6), contact="overlap", importance=0.4))
C.append(comp("litter-bin", "Green litter bin", "meso", "furniture", "box", (0.35, 0.75, 0.35), (2.1, 0.375, 0.6),
              "bin-green", "Moulded box body: assembled-solid blockout (slight taper omitted).", parent="root",
              socket="root-origin", start=(2.1, 0, 0.6), end=(2.1, 0.75, 0.6), contact="butt", importance=0.4,
              bevel=0.02, features=[{"id": "bin-yellow-label", "type": "decal", "description": "yellow label stripe on bin front"}]))
# ---- micro
C.append(comp("cctv-dome", "CCTV dome camera", "micro", "detail", "sphere", (0.08, 0.08, 0.08), (-1.2, 1.9, 0.5),
              "pole-grey", "Small hemispherical dome under the fascia.", parent="roof-fascia", socket="roof-seat",
              start=(-1.2, 1.9, 0.5), end=(-1.2, 1.9, 0.55), contact="butt", importance=0.2,
              topo="continuous-sculpt"))
C.append(comp("route-sticker", "Route sticker", "micro", "detail", "box", (0.18, 0.05, 0.002), (0.25, 1.98, 0.575),
              "sign-blue", "Flat decal.", parent="roof-fascia", socket="roof-seat",
              start=(0.16, 1.95, 0.572), end=(0.34, 2.0, 0.576), contact="overlap", importance=0.2))
for i, c in enumerate(C):
    pass
# world -> parent-relative (generator nests children under parents; parents are unrotated)
world = {c["id"]: list(c["transform"]["position"]) for c in C}
for c in C:
    p = c.get("parent")
    if p:
        wp = world[p]
        c["transform"]["position"] = [round(a - b, 4) for a, b in zip(world[c["id"]], wp)]
        att = c.get("attachment")
        if att:
            att["localStart"] = [round(a - b, 4) for a, b in zip(att["localStart"], wp)]
            att["localEnd"] = [round(a - b, 4) for a, b in zip(att["localEnd"], wp)]
d["componentTree"] = C

# ---------------------------------------------------------------- spec-level metadata
d["coordinateFrame"] = {"front": "+Z toward street/viewer", "up": "+Y",
                        "scaleReference": "metres; post height ~2.1 m from NZ standard shelter"}
d["silhouette"] = {"boundingShape": "wide low cuboid under a thin overhanging roof slab",
                   "aspectRatios": ["width:height = 1.6:1", "depth:width = 0.31"], "symmetry": "approximately bilateral about x=0 except bench and pole",
                   "dominantCurves": [], "negativeSpaces": ["open left side", "gap under bench", "clear strip below glass"],
                   "landmarks": ["roof overhang", "front posts", "bench", "stop pole"]}
d["viewEvidence"][0]["observations"] = [
    "Front-on elevation; posts cream, roof teal, three frit-pattern glass panels, aluminium slat bench, grey pole left.",
    "Hidden: rear, roof underside, right-side depth (inferred 1.0 m).",
]
d["lightingFromPhoto"] = [
    {"role": "key", "description": "overcast-sunny sky key from upper-left front, ~5500 K, soft", "intensity": 2.2},
    {"role": "fill", "description": "ground-bounce fill from below and front, low intensity", "intensity": 0.6},
    {"role": "rim", "description": "environment/sky rim along roof top edge", "intensity": 0.8},
    {"role": "exposure", "description": "exposure ~0.9 with ACESFilmic tone mapping, neutral grey background, soft contact shadow on pavement"},
]
d["featureReviewTargets"] = [
    {"id": "roof-overhang", "name": "Flat teal roof slab with overhang and cream fascia", "tier": "critical",
     "passIds": ["blockout", "structural-pass"], "minimumScore": 0.8, "mustPass": True,
     "componentRefs": ["roof-assembly", "roof-fascia"], "evidenceRefs": ["full-object"]},
    {"id": "frame-proportions", "name": "Cream posts + back-wall mullions at correct proportions", "tier": "critical",
     "passIds": ["blockout", "structural-pass"], "minimumScore": 0.8, "mustPass": True,
     "componentRefs": ["post-frame", "post-left", "post-right", "mullion-1", "mullion-2"], "evidenceRefs": ["full-object"]},
    {"id": "frit-glazing", "name": "Three frit-pattern glass panels and right side pane", "tier": "critical",
     "passIds": ["form-refinement", "material-pass"], "minimumScore": 0.75, "mustPass": True,
     "componentRefs": ["glass-back-1", "glass-back-2", "glass-back-3", "glass-side"], "evidenceRefs": ["full-object"]},
    {"id": "slat-bench", "name": "Aluminium slat bench with back and seat slats", "tier": "important",
     "passIds": ["form-refinement"], "minimumScore": 0.7, "mustPass": False,
     "componentRefs": ["bench"], "evidenceRefs": ["full-object"]},
    {"id": "stop-pole", "name": "Grey pole with blue plate at left", "tier": "important",
     "passIds": ["form-refinement"], "minimumScore": 0.7, "mustPass": False,
     "componentRefs": ["stop-pole", "stop-sign"], "evidenceRefs": ["full-object"]},
    {"id": "reference-material-system", "name": "Material palette: teal / cream / frosted glass / brushed aluminium", "tier": "critical",
     "passIds": ["material-pass", "surface-pass"], "minimumScore": 0.75, "mustPass": True,
     "componentRefs": ["roof-assembly", "post-left", "glass-back-1", "bench-back-slat-1"], "evidenceRefs": ["full-object"]},
]
# pass component refs: every pass sees all components
allids = [c["id"] for c in C]
for p in d["buildPasses"]:
    p["componentRefs"] = allids
d["performanceBudget"]["targetTriangles"] = 20000

# detail inventory
di = [
    ("fascia-band", "Cream fascia band under roof lip", "bevel", "roof-fascia"),
    ("frit-chevrons", "Diagonal chevron frit pattern on glass", "decal", "frit-chevrons-1"),
    ("mullions", "Two vertical mullion seams splitting the glass", "seam", "mullion-1"),
    ("bench-slats", "Brushed-aluminium slat edge wear", "scratch", "slat-wear"),
    ("cctv-dome", "CCTV dome under fascia at left", "decal", "cctv-dome"),
    ("stop-plate", "Blue plate on grey pole", "decal", "stop-sign"),
    ("bin-label", "Yellow label on green bin", "decal", "bin-yellow-label"),
    ("roof-lip-dirt", "Dirt streak along roof lip", "stain", "roof-edge-dirt"),
]
d["preSpecAssessment"]["detailInventory"]["details"] = [
    {"id": i, "name": n, "kind": k, "affects": "albedo" if k in ("decal","stain") else "geometry",
     "region": {"x": 0.2, "y": 0.2, "width": 0.4, "height": 0.4, "units": "normalized"},
     "scale": "meso", "mapsTo": {"ref": r}, "evidenceRef": "full-object", "confidence": 0.7}
    for i, n, k, r in di]
d["preSpecAssessment"]["objectClass"].update(
    primaryType="street bus shelter with bench", primaryDomain="object")
d["preSpecAssessment"]["complexity"]["estimatedCounts"] = {
    "macroComponents": 5, "mesoComponents": 18, "microFeatureGroups": 3, "materialLayers": len(mats), "repetitionSystems": 0}
json.dump(d, open(SPEC, "w"), indent=1)
print("components", len(C), "materials", len(mats))
