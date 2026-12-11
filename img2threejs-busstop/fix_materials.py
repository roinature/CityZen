#!/usr/bin/env python3
"""Material-pass refinement (refine-spec): flat-painted parts get solid authored albedo + procedural maps;
the frosted glass keeps reference-pixel albedo, one crop per pane. Idempotent. Run from this folder."""
import copy, json, subprocess, os, sys

S = os.path.expanduser("~/.claude/skills/img2threejs")
SPEC = "object-sculpt-spec.json"
d = json.load(open(SPEC))
mats = {m["id"]: m for m in d["materials"]}

AUTHORED = {  # id: (dominant, secondary)
    "roof-teal": ("#4F7A70", "#3F655C"),
    "post-cream": ("#E9E1C6", "#D2C9AB"),
    "alu-bench": ("#C9CDCF", "#A3A8AB"),
    "pole-grey": ("#7F8B93", "#69747B"),
    "sign-blue": ("#2F5C9E", "#244A82"),
    "bin-green": ("#1F6B4A", "#184F37"),
    "pavement": ("#6E7173", "#585B5D"),
}
PROC = "independent-procedural-field"


def strip_maps(m, keep_albedo=False):
    if not keep_albedo:
        m["albedo"].pop("map", None)
    m["roughness"]["map"] = PROC
    m["normal"].pop("map", None)
    m["normal"].pop("heightSource", None)
    m["normal"]["pattern"] = "derived-from-independent-height-field"
    m["bump"].pop("map", None)
    m["bump"]["pattern"] = "procedural-micro-relief"
    m["ambientOcclusion"].pop("map", None)


for mid, (dom, sec) in AUTHORED.items():
    m = mats[mid]
    m["albedo"]["dominant"] = dom
    m["albedo"]["secondary"] = [sec, dom]
    m["albedo"]["samplingNotes"] = ("Solid authored albedo for flat paint (skill rule: solid albedo for flat paint, "
                                    "reference crop only for patterned finishes). Evidence palette kept in referencePbr.")
    m["baseColor"] = m["color"] = dom
    m["colorVariation"]["palette"] = [dom, sec]
    strip_maps(m)
    # re-attach the extraction evidence (the generator + strict gate read referencePbr.maps)
    subprocess.run([sys.executable, f"{S}/forge/stage1_intake/extract_pbr_evidence.py", f"crops/{mid}.png",
                    "--out-dir", f"pbr/{mid}", "--material-id", mid, "--target-threshold", "0.7",
                    "--spec", SPEC, "--in-place"], check=True, stdout=subprocess.DEVNULL)
    d = json.load(open(SPEC)); mats = {x["id"]: x for x in d["materials"]}
    m = mats[mid]
    m["albedo"]["dominant"] = dom; m["albedo"]["secondary"] = [sec, dom]
    m["baseColor"] = m["color"] = dom
    strip_maps(m)
    json.dump(d, open(SPEC, "w"), indent=1)  # persist before the next extraction patches the file

# ---- glass: one material per pane, each with its own reference crop
PANES = {"glass-frit-1": (340, 205), "glass-frit-2": (560, 215), "glass-frit-3": (782, 203)}
tmpl = mats["glass-frit"]
for gid, (x, w) in PANES.items():
    crop = f"crops/{gid}.png"
    subprocess.run(["sips", "-c", "255", str(w), "--cropOffset", "272", str(x), "reference.jpg", "--out", crop],
                   check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if gid not in mats:
        g = copy.deepcopy(tmpl)
        g["id"] = gid
        g["name"] = f"Frosted frit glass {gid[-1]}"
        d["materials"].append(g)
        mats[gid] = g
    g = mats[gid]
    g.pop("referencePbr", None)
    json.dump(d, open(SPEC, "w"), indent=1)
    subprocess.run([sys.executable, f"{S}/forge/stage1_intake/extract_pbr_evidence.py", crop, "--out-dir", f"pbr/{gid}",
                    "--material-id", gid, "--target-threshold", "0.7", "--spec", SPEC, "--in-place"],
                   check=True, stdout=subprocess.DEVNULL)
    d = json.load(open(SPEC))
    mats = {m["id"]: m for m in d["materials"]}
    g = mats[gid]
    strip_maps(g, keep_albedo=True)
    g["textureProjection"]["repeat"] = [1.0, 1.0]
    g["baseColor"] = g["color"] = "#B8CDD0"
    g["albedo"]["secondary"] = ["#EDF3F4", "#45555C"]

# glass-frit (original) now serves only the side pane: reuse pane-3 albedo evidence
side = mats["glass-frit"]
side["albedo"] = copy.deepcopy(mats["glass-frit-3"]["albedo"])
side["referencePbr"] = copy.deepcopy(mats["glass-frit-3"]["referencePbr"])
strip_maps(side, keep_albedo=True)
side["textureProjection"]["repeat"] = [1.0, 1.0]
side["baseColor"] = side["color"] = "#B8CDD0"

assign = {"glass-back-1": "glass-frit-1", "glass-back-2": "glass-frit-2", "glass-back-3": "glass-frit-3"}
for c in d["componentTree"]:
    if c["id"] in assign:
        c["material"] = assign[c["id"]]
        c["materialLayers"] = [assign[c["id"]]]
        c["actionProfile"]["destruction"]["debrisMaterial"] = assign[c["id"]]
        gm = mats[assign[c["id"]]]
        c["colorMaterialRecipe"]["dominantAlbedo"] = "rgba(184, 205, 208, 1.0)"
json.dump(d, open(SPEC, "w"), indent=1)
print("materials:", [m["id"] for m in d["materials"]])
