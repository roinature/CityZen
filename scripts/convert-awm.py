"""Blender -b --python scripts/convert-awm.py -- ai_awm_LOD_00.fbx [OUTPUT_DIR]

Converts the supplied Accuracy International AWM FBX (one mesh, 49 loose parts,
already assembled with its sniper scope, rings and top rail) into a lightweight,
Draco-compressed GLB for the gun shop's Sniper rifle and the sniper carried in the
player's hand.

The FBX's 4K textures are not included, so each loose part gets a PBR finish:
olive-drab polymer chassis, stock, cheek piece and butt pad, dark parkerized steel
barrel, receiver, bolt, muzzle brake, magazine and rail, and a matte black anodized
scope with rings. The scope's modelled ocular and objective lens discs get a
glossy blue-green anti-reflective tint.

The result uses the game's rifle frame (createGun('rifle') / ak-74.glb):
metres, grip at the origin, barrel along +X, sights up along +Y.
"""
import json
import math
import os
import pathlib
import shutil
import subprocess
import sys

import bmesh
import bpy
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
source = pathlib.Path(args[0]).resolve()
root = pathlib.Path(__file__).resolve().parent.parent
out = pathlib.Path(args[1]).resolve() if len(args) > 1 else root / 'client/public/models/awm-sniper'
out.mkdir(parents=True, exist_ok=True)

# Source FBX (Blender Z-up, metres): barrel along +X, up +Z, butt at x = -0.3005, muzzle brake at x = 0.9231.
# The pistol grip sits just behind the trigger guard: its middle is about x = -0.022, z = 0.027.
SCALE = float(os.environ.get('AWM_SCALE', '0.9725'))   # 1.2236 m source -> 1.19 m
PIVOT_ALONG = -0.022
PIVOT_UP = 0.027
BARREL_AXIS = 0.1437
TARGET_TRIANGLES = int(os.environ.get('AWM_TRIS', '60000'))

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=str(source))
gun = next(o for o in bpy.data.objects if o.type == 'MESH')
gun.data.calc_loop_triangles()
source_triangles = len(gun.data.loop_triangles)
world = gun.matrix_world.copy()
gun.data.transform(world)
gun.parent = None
gun.matrix_world.identity()


def srgb(hex_color):
    c = [((hex_color >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)


def material(name, color, roughness, metalness):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*srgb(color), 1.0)
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metalness
    m.diffuse_color = (*srgb(color), 1.0)
    return m


MATS = [
    material('AWM olive drab polymer chassis and stock', 0x4A543E, 0.62, 0.0),
    material('AWM olive drab rubber butt pad', 0x3C4434, 0.8, 0.0),
    material('AWM parkerized steel barrel, receiver and action', 0x2B2D30, 0.48, 0.8),
    material('AWM matte black anodized sniper scope and rings', 0x1B1C1E, 0.42, 0.55),
    material('AWM scope blue-green anti-reflective coated lenses', 0x2E6F78, 0.06, 0.35),
]
POLYMER, RUBBER, STEEL, SCOPE, LENS = range(5)

# Loose parts, classified by where they sit on the rifle (source coordinates).
bm = bmesh.new()
bm.from_mesh(gun.data)
bm.faces.ensure_lookup_table()
seen = set()
parts = []
for f in bm.faces:
    if f.index in seen:
        continue
    stack = [f]
    seen.add(f.index)
    faces = []
    while stack:
        c = stack.pop()
        faces.append(c)
        for e in c.edges:
            for g in e.link_faces:
                if g.index not in seen:
                    seen.add(g.index)
                    stack.append(g)
    parts.append(faces)

part_report = []
lens_faces = 0
for faces in parts:
    verts = {v for f in faces for v in f.verts}
    lo = [min(v.co[i] for v in verts) for i in range(3)]
    hi = [max(v.co[i] for v in verts) for i in range(3)]
    cx = (lo[0] + hi[0]) / 2
    if lo[2] >= 0.155 and hi[0] <= 0.32 and lo[0] >= -0.04:
        kind = SCOPE          # scope tube, bells, turrets and the two rings
    elif hi[0] <= -0.244 and lo[0] <= -0.29:
        kind = RUBBER         # butt pad
    elif hi[2] <= 0.148 and lo[2] >= -0.01 and hi[0] <= 0.46 and lo[0] >= -0.26 and (hi[1] - lo[1]) > 0.03 \
            and not (lo[2] > 0.08):
        kind = POLYMER        # chassis, thumbhole stock, cheek piece
    else:
        kind = STEEL
    # The cheek piece is thin across; catch it by height instead.
    if kind == STEEL and lo[0] < -0.2 and hi[0] < -0.1 and lo[2] > 0.12:
        kind = POLYMER
    for f in faces:
        f.material_index = kind
    if kind == SCOPE:
        for f in faces:
            c = f.calc_center_median()
            r = math.hypot(c.y, c.z - 0.2035)
            axial = abs(f.normal.x) > 0.9
            rear = -0.0265 <= c.x <= -0.0235 and f.normal.x < 0 and r < 0.0235
            front = c.x >= 0.3055 and f.normal.x > 0 and r < 0.035
            if axial and (rear or front):
                f.material_index = LENS
                lens_faces += 1
    part_report.append({'triangles': sum(len(f.verts) - 2 for f in faces), 'finish': MATS[kind].name.split(' ', 1)[1],
                        'min': [round(v, 3) for v in lo], 'max': [round(v, 3) for v in hi]})

gun.data.materials.clear()
for m in MATS:
    gun.data.materials.append(m)
bm.to_mesh(gun.data)
bm.free()

for v in gun.data.vertices:
    x, y, z = v.co
    v.co = Vector((SCALE * (x - PIVOT_ALONG), SCALE * y, SCALE * (z - PIVOT_UP)))

gun.data.calc_loop_triangles()
before_decimate = len(gun.data.loop_triangles)
if before_decimate > TARGET_TRIANGLES:
    mod = gun.modifiers.new('decimate', 'DECIMATE')
    mod.decimate_type = 'COLLAPSE'
    mod.ratio = TARGET_TRIANGLES / before_decimate
    mod.use_collapse_triangulate = True
    bpy.context.view_layer.objects.active = gun
    bpy.ops.object.modifier_apply(modifier=mod.name)

gun.name = 'awm-sniper'
gun.data.name = 'awm-sniper'
gun.data.validate()
gun.data.update()

pts = [v.co for v in gun.data.vertices]
lo = [min(p[i] for p in pts) for i in range(3)]
hi = [max(p[i] for p in pts) for i in range(3)]
gun.data.calc_loop_triangles()
triangles = len(gun.data.loop_triangles)
lens_after = sum(1 for p in gun.data.polygons if gun.data.materials[p.material_index] == MATS[LENS])

bpy.ops.object.select_all(action='DESELECT')
gun.select_set(True)
bpy.context.view_layer.objects.active = gun
file = out / 'awm-sniper.glb'
bpy.ops.export_scene.gltf(filepath=str(file), export_format='GLB', use_selection=True,
                          export_yup=True, export_animations=False, export_cameras=False, export_lights=False,
                          export_texcoords=False, export_tangents=False,
                          export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
                          export_draco_position_quantization=14, export_draco_normal_quantization=10)

compression = 'KHR_draco_mesh_compression (Blender)'
data = file.read_bytes()
json_len = int.from_bytes(data[12:16], 'little')
if 'KHR_draco_mesh_compression' not in json.loads(data[20:20 + json_len]).get('extensionsUsed', []):
    cli = os.environ.get('GLTF_TRANSFORM') or shutil.which('gltf-transform')
    if not cli:
        raise SystemExit("Draco compression needs Blender's Draco library or the gltf-transform CLI (set GLTF_TRANSFORM)")
    tmp = file.with_suffix('.draco.glb')
    subprocess.run([cli, 'draco', str(file), str(tmp), '--method', 'edgebreaker'], check=True)
    tmp.replace(file)
    compression = 'KHR_draco_mesh_compression (glTF-Transform)'

muzzle_x = round(SCALE * (0.9231 - PIVOT_ALONG), 4)
report = {
    'source': source.name,
    'sourceBytes': source.stat().st_size,
    'sourceTriangles': source_triangles,
    'sourceParts': len(parts),
    'triangles': triangles,
    'bytes': file.stat().st_size,
    'compression': 'KHR_draco_mesh_compression',
    'compressedWith': compression,
    # glTF Y-up: x along the barrel, y up, z across.
    'boundsMin': [round(lo[0], 4), round(lo[2], 4), round(-hi[1], 4)],
    'boundsMax': [round(hi[0], 4), round(hi[2], 4), round(-lo[1], 4)],
    'muzzle': [muzzle_x, round(SCALE * (BARREL_AXIS - PIVOT_UP), 4)],
    'axis': "Y-up, barrel along +X, grip at the origin (same frame as ak-74.glb / createGun('rifle'))",
    'scale': SCALE,
    'length': round(hi[0] - lo[0], 4),
    'scope': 'Included in the source FBX: scope tube, objective and ocular bells, elevation, windage and parallax turrets, two rings on the top rail, and lens discs.',
    'lensFaces': lens_after,
    'materials': [m.name for m in gun.data.materials],
    'notes': 'Accuracy International AWM with its sniper scope mounted: olive-drab polymer thumbhole chassis, stock and cheek piece, dark rubber butt pad, parkerized steel barrel, receiver, bolt, muzzle brake, magazine and top rail, matte black anodized scope and rings, blue-green coated lenses.',
    'license': 'No author or license supplied with the source file; redistribution terms unverified.',
}
(out / 'manifest.json').write_text(json.dumps(report, indent=2) + '\n')
print('AWM', json.dumps(report), flush=True)
print('LENS_BEFORE', lens_faces, flush=True)
