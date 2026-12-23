"""Blender -b --python scripts/convert-korth.py -- SOURCE.fbx [OUTPUT_DIR]

Converts the supplied Korth Super Sport revolver FBX into a lightweight,
Draco-compressed GLB for the gun shop's Revolver and the revolver carried in the
player's hand.

The result matches the game's procedural revolver (createGun('revolver')):
metres, grip at the origin, barrel along +X, sights up along +Y, muzzle at x = 0.23.
"""
import bpy
import json
import os
import shutil
import subprocess
import pathlib
import sys
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
source = pathlib.Path(args[0]).resolve()
root = pathlib.Path(__file__).resolve().parent.parent
out = pathlib.Path(args[1]).resolve() if len(args) > 1 else root / 'client/public/models/korth-revolver'
out.mkdir(parents=True, exist_ok=True)

# Source FBX (Blender Z-up, root scaled 0.01): barrel along +Y, up +Z, already in metres.
# Its 22 parts are separate objects but share one origin, so the revolver arrives assembled.
# Procedural revolver: x from -0.043 to 0.23 (muzzle), grip bottom at y = -0.0927, top of the frame at y = 0.0508.
SOURCE_REAR = -0.039     # back of the grip, source Y
SOURCE_MUZZLE = 0.287    # front of the compensator, source Y
SOURCE_BOTTOM = -0.052   # bottom of the grip, source Z
REAR_X = -0.043
MUZZLE_X = 0.23
BOTTOM_Y = -0.0927
SCALE = (MUZZLE_X - REAR_X) / (SOURCE_MUZZLE - SOURCE_REAR)
PIVOT_ALONG = SOURCE_REAR - REAR_X / SCALE
PIVOT_UP = SOURCE_BOTTOM - BOTTOM_Y / SCALE

GRIP_PARTS = {'Grip'}
DARK_PARTS = {'Trigger', 'Hammer'}
SIGHT_PARTS = {'FrontSight', 'FrontSight_Cylinder', 'RearSight', 'RearSight_Adjustable', 'RearSight_Adjustable_Cylinder'}

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=str(source))
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
source_triangles = 0
source_parts = sorted(o.name for o in meshes)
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
        v.co = Vector((SCALE * (y - PIVOT_ALONG), -SCALE * x, SCALE * (z - PIVOT_UP)))

def material(name, color, roughness, metalness):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*color, 1.0)
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metalness
    m.diffuse_color = (*color, 1.0)
    return m

def srgb(hex_color):
    c = [((hex_color >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)

MATS = {
    'steel': material('Korth revolver polished stainless steel', srgb(0xB9BDC2), 0.28, 1.0),
    'dark': material('Korth revolver dark blued steel controls', srgb(0x2A2C30), 0.38, 0.9),
    'grip': material('Korth revolver dark walnut grip', srgb(0x4A2C1A), 0.48, 0.0),
    'sight': material('Korth revolver satin steel sights', srgb(0x8E939A), 0.34, 1.0),
}

for o in meshes:
    key = 'grip' if o.name in GRIP_PARTS else 'dark' if o.name in DARK_PARTS else 'sight' if o.name in SIGHT_PARTS else 'steel'
    o.data.materials.clear()
    o.data.materials.append(MATS[key])
    for p in o.data.polygons:
        p.material_index = 0
    o.name = 'korth-' + o.name.lower().replace('_', '-')

bpy.ops.object.select_all(action='DESELECT')
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.object.join()
gun = bpy.context.object
gun.name = 'korth-revolver'
gun.data.name = 'korth-revolver'
bpy.ops.object.material_slot_remove_unused()
# Keep the authored smoothing, but make sure normals are consistent.
gun.data.validate()
gun.data.update()

pts = [v.co for v in gun.data.vertices]
lo = [min(p[i] for p in pts) for i in range(3)]
hi = [max(p[i] for p in pts) for i in range(3)]
gun.data.calc_loop_triangles()
triangles = len(gun.data.loop_triangles)

file = out / 'korth-revolver.glb'
bpy.ops.export_scene.gltf(filepath=str(file), export_format='GLB', use_selection=True,
                          export_yup=True, export_animations=False, export_cameras=False, export_lights=False, export_texcoords=False, export_tangents=False,
                          export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
                          export_draco_position_quantization=14, export_draco_normal_quantization=10)

data = file.read_bytes()
json_len = int.from_bytes(data[12:16], 'little')
if 'KHR_draco_mesh_compression' not in json.loads(data[20:20 + json_len]).get('extensionsUsed', []):
    cli = os.environ.get('GLTF_TRANSFORM') or shutil.which('gltf-transform')
    if not cli:
        raise SystemExit("Draco compression needs Blender's Draco library or the gltf-transform CLI (set GLTF_TRANSFORM)")
    tmp = file.with_suffix('.draco.glb')
    subprocess.run([cli, 'draco', str(file), str(tmp), '--method', 'edgebreaker'], check=True)
    tmp.replace(file)

report = {
    'source': source.name,
    'sourceBytes': source.stat().st_size,
    'sourceTriangles': source_triangles,
    'sourceParts': source_parts,
    'triangles': triangles,
    'bytes': file.stat().st_size,
    'compression': 'KHR_draco_mesh_compression',
    # glTF Y-up: x along the barrel, y up, z across.
    'boundsMin': [round(lo[0], 4), round(lo[2], 4), round(-hi[1], 4)],
    'boundsMax': [round(hi[0], 4), round(hi[2], 4), round(-lo[1], 4)],
    'muzzle': [MUZZLE_X, 0.038],
    'axis': "Y-up, barrel along +X, grip at the origin (matches createGun('revolver'))",
    'scale': round(SCALE, 4),
    'materials': [m.name for m in gun.data.materials],
    'notes': 'The 22 separated parts share one origin and arrive assembled. Polished stainless steel frame, barrel, cylinder and compensator, dark blued trigger and hammer, satin steel sights, dark walnut grip.',
    'license': 'No author or license supplied with the source file; redistribution terms unverified.',
}
(out / 'manifest.json').write_text(json.dumps(report, indent=2) + '\n')
print('KORTH', json.dumps(report), flush=True)
