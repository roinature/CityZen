"""SUPERSEDED: models/ak-74 is now built by scripts/build-ak74.mjs. Running this would overwrite it.

Blender -b --python scripts/convert-ak74.py -- AK-74_pack.fbx [OUTPUT_DIR]

Picks the classic wooden AK-74 out of the supplied pack (receiver/barrel body, wooden
stock, wooden handguard, wooden pistol grip and bakelite 30-round magazine), gives it
PBR materials (the pack's textures are not included with the FBX) and writes a
Draco-compressed GLB for the gun shop's Rifle and the rifle carried in the player's hand.

The result matches the game's procedural rifle (createGun('rifle')):
metres, grip origin at (0, 0, 0), barrel along +X, sights up along +Y, muzzle at x = 0.77.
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
out = pathlib.Path(args[1]).resolve() if len(args) > 1 else root / 'client/public/models/ak-74'
out.mkdir(parents=True, exist_ok=True)

CLASSIC = {
    'AK-74_body.005': 'ak74-body',
    'AK-74_wooden_stock.001': 'ak74-stock',
    'AK-74_wooden_furniture.001': 'ak74-handguard',
    'AK-74_grip.002': 'ak74-grip',
    'AK-74_bak_mag30.001': 'ak74-magazine',
}

# Source FBX (Blender Z-up, metres): barrel along +Y, up +Z, 0.941 m long.
# Procedural rifle: stock butt at x = -0.323, muzzle at x = 0.77, barrel axis at y = 0.04.
SCALE = 1.1614
PIVOT_ALONG = 0.0047    # source Y that lands on the grip origin
CENTER_SIDE = -0.6967     # source X of the rifle's centre line
PIVOT_UP = 0.0446       # source Z (barrel axis ~0.079) that puts the barrel axis at y = 0.04
MUZZLE_X = 0.77

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=str(source))
pack_triangles = 0
meshes = []
for o in list(bpy.data.objects):
    if o.type == 'MESH':
        o.data.calc_loop_triangles()
        pack_triangles += len(o.data.loop_triangles)
    if o.name not in CLASSIC:
        bpy.data.objects.remove(o)
        continue
    meshes.append(o)
missing = set(CLASSIC) - {o.name for o in meshes}
if missing:
    raise SystemExit(f'missing parts in pack: {sorted(missing)}')

source_triangles = 0
for o in meshes:
    o.data.calc_loop_triangles()
    source_triangles += len(o.data.loop_triangles)
    world = o.matrix_world.copy()
    o.data.transform(world)
    o.parent = None
    o.matrix_world.identity()
    for v in o.data.vertices:
        x, y, z = v.co
        # (x, y, z) -> (y, -x, z): barrel +Y -> +X, up stays +Z (glTF export turns it into +Y).
        v.co = Vector((SCALE * (y - PIVOT_ALONG), -SCALE * (x - CENTER_SIDE), SCALE * (z - PIVOT_UP)))
    o.name = CLASSIC[o.name]
    o.data.name = o.name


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
    'ak74-body': material('AK-74 parkerized steel receiver and barrel', 0x2B2D30, 0.48, 0.8),
    'ak74-stock': material('AK-74 laminated wood stock', 0x8A5528, 0.55, 0.0),
    'ak74-handguard': material('AK-74 laminated wood handguard', 0x8A5528, 0.55, 0.0),
    'ak74-grip': material('AK-74 laminated wood pistol grip', 0x7E4C24, 0.58, 0.0),
    'ak74-magazine': material('AK-74 bakelite magazine', 0xB5561F, 0.42, 0.0),
}
for o in meshes:
    o.data.materials.clear()
    o.data.materials.append(FINISH[o.name])
    for p in o.data.polygons:
        p.material_index = 0

bpy.ops.object.select_all(action='DESELECT')
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = next(o for o in meshes if o.name == 'ak74-body')
bpy.ops.object.join()
gun = bpy.context.object
gun.name = 'ak-74'
gun.data.name = 'ak-74'
gun.data.validate()
gun.data.update()

pts = [v.co for v in gun.data.vertices]
lo = [min(p[i] for p in pts) for i in range(3)]
hi = [max(p[i] for p in pts) for i in range(3)]
gun.data.calc_loop_triangles()
triangles = len(gun.data.loop_triangles)

file = out / 'ak-74.glb'
bpy.ops.export_scene.gltf(filepath=str(file), export_format='GLB', use_selection=True,
                          export_yup=True, export_animations=False, export_cameras=False, export_lights=False,
                          export_texcoords=False, export_tangents=False,
                          export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
                          export_draco_position_quantization=14, export_draco_normal_quantization=10)

# Blender builds without the Draco library export uncompressed; compress with glTF-Transform then.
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
    'packTriangles': pack_triangles,
    'parts': sorted(CLASSIC.values()),
    'sourceTriangles': source_triangles,
    'triangles': triangles,
    'bytes': file.stat().st_size,
    'compression': 'KHR_draco_mesh_compression',
    'compressedWith': compression,
    # glTF Y-up: x along the barrel, y up, z across.
    'boundsMin': [round(lo[0], 4), round(lo[2], 4), round(-hi[1], 4)],
    'boundsMax': [round(hi[0], 4), round(hi[2], 4), round(-lo[1], 4)],
    'muzzle': [MUZZLE_X, 0.04],
    'axis': "Y-up, barrel along +X, grip origin at (0, 0, 0) (matches createGun('rifle'))",
    'scale': SCALE,
    'materials': [m.name for m in gun.data.materials],
    'notes': 'Classic wooden AK-74 from the pack: parkerized steel receiver and barrel, laminated wood stock, handguard and pistol grip, orange bakelite 30-round magazine, iron sights and muzzle brake.',
    'license': 'No author or license supplied with the source file; redistribution terms unverified.',
}
(out / 'manifest.json').write_text(json.dumps(report, indent=2) + '\n')
print('AK74', json.dumps(report), flush=True)
