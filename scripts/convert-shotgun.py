"""Blender -b --python scripts/convert-shotgun.py -- Shotgun_Model.fbx [OUTPUT_DIR]

Converts the supplied Ithaca Model 37 pump shotgun (barrel, receiver body, wooden forend,
forend slide bars, wooden stock and trigger) into a Draco-compressed GLB for the gun shop's
Pump shotgun and the shotgun carried in the player's hand. The FBX only references its
textures by an absolute path on the author's machine, so each part gets a PBR finish instead:
blued steel barrel and receiver, dark steel trigger and slide bars, and walnut stock and forend.

The result matches the game's procedural shotgun (createGun('shotgun')):
metres, grip origin at (0, 0, 0), barrel along +X, sights up along +Y, muzzle at x = 0.66.
"""
import json
import os
import pathlib
import shutil
import subprocess
import sys

import bpy
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
source = pathlib.Path(args[0]).resolve()
root = pathlib.Path(__file__).resolve().parent.parent
out = pathlib.Path(args[1]).resolve() if len(args) > 1 else root / 'client/public/models/shotgun'
out.mkdir(parents=True, exist_ok=True)

PARTS = {
    'Barrel_lowpoly': ('shotgun-barrel', 'barrel'),
    'Body_lowpoly': ('shotgun-receiver', 'receiver'),
    'Trigger_lowpoly': ('shotgun-trigger', 'trigger'),
    'ForendSlider_lowpoly': ('shotgun-slide-bars', 'trigger'),
    'Stock_lowpoly': ('shotgun-stock', 'stock'),
    'Forend_lowpoly': ('shotgun-forend', 'forend'),
}

# Source FBX (Blender Z-up, metres): stock butt at x = -0.446, muzzle at x = 0.447, up +Z.
# Procedural shotgun: stock butt at x = -0.283, muzzle at x = 0.66, barrel axis at y = 0.045.
SCALE = 1.0557
PIVOT_ALONG = -0.1782   # source X (the stock wrist, just behind the trigger guard) that lands on the grip origin
CENTER_SIDE = 0.0       # source Y of the shotgun's centre line
BARREL_AXIS = 0.2013    # source Z of the barrel axis
MUZZLE_UP = 0.045
PIVOT_UP = BARREL_AXIS - MUZZLE_UP / SCALE
MUZZLE_X = 0.66

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=str(source))
meshes = []
for o in list(bpy.data.objects):
    if o.type != 'MESH' or o.name not in PARTS:
        bpy.data.objects.remove(o)
        continue
    meshes.append(o)
missing = set(PARTS) - {o.name for o in meshes}
if missing:
    raise SystemExit(f'missing parts: {sorted(missing)}')

source_triangles = 0
finish_of = {}
for o in meshes:
    o.data.calc_loop_triangles()
    source_triangles += len(o.data.loop_triangles)
    world = o.matrix_world.copy()
    o.data.transform(world)
    o.parent = None
    o.matrix_world.identity()
    for v in o.data.vertices:
        x, y, z = v.co
        # Barrel already along +X, up stays +Z (glTF export turns it into +Y).
        v.co = Vector((SCALE * (x - PIVOT_ALONG), SCALE * (y - CENTER_SIDE), SCALE * (z - PIVOT_UP)))
    name, finish = PARTS[o.name]
    o.name = name
    o.data.name = name
    finish_of[name] = finish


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


FINISH = {
    'barrel': material('Shotgun blued steel barrel and magazine tube', 0x2A2C30, 0.34, 0.85),
    'receiver': material('Shotgun blued steel receiver', 0x2C2E33, 0.4, 0.8),
    'trigger': material('Shotgun dark steel trigger and slide bars', 0x1E2023, 0.45, 0.8),
    'stock': material('Shotgun walnut stock', 0x6B3F1F, 0.48, 0.0),
    'forend': material('Shotgun ribbed walnut pump forend', 0x70431F, 0.55, 0.0),
}
for o in meshes:
    o.data.materials.clear()
    o.data.materials.append(FINISH[finish_of[o.name]])
    for p in o.data.polygons:
        p.material_index = 0

bpy.ops.object.select_all(action='DESELECT')
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = next(o for o in meshes if o.name == 'shotgun-barrel')
bpy.ops.object.join()
gun = bpy.context.object
gun.name = 'shotgun'
gun.data.name = 'shotgun'
gun.data.validate()
gun.data.update()

pts = [v.co for v in gun.data.vertices]
lo = [min(p[i] for p in pts) for i in range(3)]
hi = [max(p[i] for p in pts) for i in range(3)]
gun.data.calc_loop_triangles()
triangles = len(gun.data.loop_triangles)

file = out / 'shotgun.glb'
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
        raise SystemExit('Draco compression needs Blender\'s Draco library or the gltf-transform CLI (set GLTF_TRANSFORM)')
    tmp = file.with_suffix('.draco.glb')
    subprocess.run([cli, 'draco', str(file), str(tmp), '--method', 'edgebreaker'], check=True)
    tmp.replace(file)
    compression = 'KHR_draco_mesh_compression (glTF-Transform)'

report = {
    'source': source.name,
    'sourceBytes': source.stat().st_size,
    'parts': sorted(PARTS[k][0] for k in PARTS),
    'sourceTriangles': source_triangles,
    'triangles': triangles,
    'bytes': file.stat().st_size,
    'compression': 'KHR_draco_mesh_compression',
    'compressedWith': compression,
    # glTF Y-up: x along the barrel, y up, z across.
    'boundsMin': [round(lo[0], 4), round(lo[2], 4), round(-hi[1], 4)],
    'boundsMax': [round(hi[0], 4), round(hi[2], 4), round(-lo[1], 4)],
    'muzzle': [MUZZLE_X, MUZZLE_UP],
    'axis': "Y-up, barrel along +X, grip origin at (0, 0, 0) (matches createGun('shotgun'))",
    'scale': SCALE,
    'lengthMetres': round(hi[0] - lo[0], 4),
    'materials': [m.name for m in gun.data.materials],
    'notes': 'Ithaca Model 37 pump shotgun: blued steel barrel and receiver, dark steel trigger and forend slide bars, walnut stock and ribbed forend, bead front sight.',
    'license': 'No author or license supplied with the source file; redistribution terms unverified.',
}
(out / 'manifest.json').write_text(json.dumps(report, indent=2) + '\n')
print('SHOTGUN', json.dumps(report), flush=True)
