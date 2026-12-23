"""Blender -b --python scripts/convert-uzi.py -- uzI+1+v34.fbx [OUTPUT_DIR]

Converts the supplied Uzi SMG FBX into a lightweight, Draco-compressed GLB for the
gun shop's Submachine gun and the SMG carried in the player's hand.

The result uses the game's gun frame (createGun): metres, pistol grip at the origin,
barrel along +X, sights up along +Y. The source is already in metres; it is a compact
Uzi-style SMG with the folding stock extended, a suppressor and a vertical foregrip,
0.477 m from butt plate to suppressor muzzle.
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
out = pathlib.Path(args[1]).resolve() if len(args) > 1 else root / 'client/public/models/uzi'
out.mkdir(parents=True, exist_ok=True)

# Source FBX (Blender Z-up, metres, standing on its muzzle): barrel along -Z, the
# pistol grip points along +Y, so the gun's up is -Y and its left side is +X.
# (x, y, z) -> (-z, x, -y): barrel -> +X, up -> +Z (glTF export turns it into +Y).
SCALE = 1.0
PIVOT_SIDE = 0.0       # source X of the gun's centre line
PIVOT_GRIP = 0.050     # source Y through the middle of the pistol grip
PIVOT_ALONG = 0.040    # source Z through the middle of the pistol grip

# Target triangle budget per part (source total 56,932).
PARTS = {
    'Body17': ('uzi-receiver', 'steel', 6200),
    'Body14': ('uzi-suppressor', 'suppressor', 3200),
    'Body12': ('uzi-grip', 'polymer', 2400),
    'Body15': ('uzi-stock', 'stock', 1400),
    'Body19': ('uzi-foregrip', 'polymer', 1200),
    'Body21': ('uzi-butt-plate', 'rubber', 500),
    'Body18': ('uzi-magazine', 'magazine', 500),
    'Body6': ('uzi-side-selector', 'controls', 400),
}

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=str(source))
meshes = []
source_triangles = 0
for o in list(bpy.data.objects):
    if o.type != 'MESH':
        continue
    if o.name not in PARTS:
        raise SystemExit(f'unexpected mesh in source: {o.name}')
    o.data.calc_loop_triangles()
    source_triangles += len(o.data.loop_triangles)
    world = o.matrix_world.copy()
    o.data.transform(world)
    o.parent = None
    o.matrix_world.identity()
    for v in o.data.vertices:
        x, y, z = v.co
        v.co = Vector((-SCALE * (z - PIVOT_ALONG), SCALE * (x - PIVOT_SIDE), -SCALE * (y - PIVOT_GRIP)))
    meshes.append(o)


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


# The source has one plain "Steel - Satin" material and no textures.
FINISH = {
    'steel': material('Uzi parkerized steel receiver', 0x2B2D30, 0.48, 0.8),
    'suppressor': material('Uzi dark steel barrel and suppressor', 0x232529, 0.42, 0.85),
    'polymer': material('Uzi matte black polymer grip and foregrip', 0x1C1D1F, 0.72, 0.0),
    'stock': material('Uzi parkerized steel folding stock', 0x303337, 0.5, 0.75),
    'rubber': material('Uzi black rubber butt plate', 0x151618, 0.85, 0.0),
    'magazine': material('Uzi dark steel magazine', 0x26282C, 0.45, 0.8),
    'controls': material('Uzi dark steel controls', 0x1A1B1D, 0.4, 0.85),
}

part_triangles = {}
for o in meshes:
    name, finish, budget = PARTS[o.name]
    o.data.calc_loop_triangles()
    before = len(o.data.loop_triangles)
    if before > budget:
        mod = o.modifiers.new('decimate', 'DECIMATE')
        mod.decimate_type = 'COLLAPSE'
        mod.ratio = budget / before
        mod.use_collapse_triangulate = True
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier=mod.name)
    o.data.calc_loop_triangles()
    part_triangles[name] = [before, len(o.data.loop_triangles)]
    o.data.materials.clear()
    o.data.materials.append(FINISH[finish])
    for p in o.data.polygons:
        p.material_index = 0
    o.name = name
    o.data.name = name

bpy.ops.object.select_all(action='DESELECT')
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = next(o for o in meshes if o.name == 'uzi-receiver')
bpy.ops.object.join()
gun = bpy.context.object
gun.name = 'uzi'
gun.data.name = 'uzi'
gun.data.validate()
gun.data.update()

pts = [v.co for v in gun.data.vertices]
lo = [min(p[i] for p in pts) for i in range(3)]
hi = [max(p[i] for p in pts) for i in range(3)]
gun.data.calc_loop_triangles()
triangles = len(gun.data.loop_triangles)

file = out / 'uzi.glb'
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

muzzle_x = round(hi[0], 3)
report = {
    'source': source.name,
    'sourceBytes': source.stat().st_size,
    'sourceTriangles': source_triangles,
    'parts': {k: {'source': v[0], 'kept': v[1]} for k, v in sorted(part_triangles.items())},
    'triangles': triangles,
    'bytes': file.stat().st_size,
    'compression': 'KHR_draco_mesh_compression',
    'compressedWith': compression,
    # glTF Y-up: x along the barrel, y up, z across.
    'boundsMin': [round(lo[0], 4), round(lo[2], 4), round(-hi[1], 4)],
    'boundsMax': [round(hi[0], 4), round(hi[2], 4), round(-lo[1], 4)],
    'muzzle': [muzzle_x, round(0.08, 3)],
    'axis': "Y-up, barrel along +X, pistol grip at (0, 0, 0) (same frame as createGun('smg'))",
    'scale': SCALE,
    'materials': [m.name for m in gun.data.materials],
    'notes': 'Compact Uzi-style SMG with the folding stock extended, a suppressor and a vertical foregrip: parkerized steel receiver and stock, dark steel suppressor and magazine, matte black polymer pistol grip and foregrip, rubber butt plate.',
    'license': 'No author or license supplied with the source file; redistribution terms unverified.',
}
(out / 'manifest.json').write_text(json.dumps(report, indent=2) + '\n')
print('UZI', json.dumps(report), flush=True)
