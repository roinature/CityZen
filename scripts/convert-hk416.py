"""Blender -b --python scripts/convert-hk416.py -- HK416-FBX/HK416.fbx [OUTPUT_DIR]

Turns the supplied HK416 FBX (with its 4096 px PBR maps in Textures/ beside it) into a
small Draco-compressed GLB for the gun shop's HK416 and the HK416 carried in the player's hand.

The result follows the game's rifle frame, like ak-74.glb:
metres, grip origin at (0, 0, 0), barrel along +X, sights up along +Y, and the AK-74's overall
length, so it sits in the character's two-handed rifle hold like the AK-74.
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
out = pathlib.Path(args[1]).resolve() if len(args) > 1 else root / 'client/public/models/hk-416'
out.mkdir(parents=True, exist_ok=True)
textures = source.parent / 'Textures'
TARGET_RATIO = float(os.environ.get('HK416_RATIO', '0.3'))
TEXTURE_SIZE = 512

# Source FBX (Blender Z-up): barrel along +Y (muzzle y = 0.781), stock butt y = -0.598, up +Z.
PIVOT_ALONG = -0.1325    # source Y of the pistol grip's centre, which lands on the origin
CENTER_SIDE = 0.6671     # source X of the barrel axis (the rifle's centre line)
BARREL_Z = 0.23336       # source Z of the barrel axis
BARREL_HEIGHT = 0.04     # barrel axis height in the game's rifle frame
AK_LENGTH = 1.09341      # ak-74.glb: x from -0.32339 to 0.77002
SOURCE_LENGTH = 0.7811 - (-0.5975)
SCALE = AK_LENGTH / SOURCE_LENGTH

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=str(source))
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
source_triangles = 0
for o in meshes:
    o.data.calc_loop_triangles()
    source_triangles += len(o.data.loop_triangles)
    world = o.matrix_world.copy()
    o.data.transform(world)
    o.parent = None
    o.matrix_world.identity()
pivot_up = BARREL_Z - BARREL_HEIGHT / SCALE
for o in meshes:
    for v in o.data.vertices:
        x, y, z = v.co
        # (x, y, z) -> (y, -x, z): barrel +Y -> +X, up stays +Z (glTF export turns it into +Y).
        v.co = Vector((SCALE * (y - PIVOT_ALONG), -SCALE * (x - CENTER_SIDE), SCALE * (z - pivot_up)))
for o in list(bpy.data.objects):
    if o.type != 'MESH':
        bpy.data.objects.remove(o)

bpy.ops.object.select_all(action='DESELECT')
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.object.join()
gun = bpy.context.object
gun.name = 'hk-416'
gun.data.name = 'hk-416'

gun.data.calc_loop_triangles()
joined = len(gun.data.loop_triangles)
# (Blender's collapse decimate tears this model's many separate shells apart, so the
# joined mesh is simplified with meshoptimizer through glTF-Transform after export instead.)
gun.data.validate()
gun.data.update()
gun.data.calc_loop_triangles()
triangles = len(gun.data.loop_triangles)  # before simplification; updated from the GLB below

# Textures: 4096 px maps down to 512 px WebP; metallic and roughness packed into one ORM-style map.
from PIL import Image


def resized(name):
    im = Image.open(textures / f'Hk-426_Material.003_{name}.png')
    return im.resize((TEXTURE_SIZE, TEXTURE_SIZE), Image.LANCZOS)


tmp = out / '.tex'
tmp.mkdir(exist_ok=True)
base = resized('BaseColor').convert('RGB')
base.save(tmp / 'basecolor.webp', quality=88, method=6)
normal = resized('Normal').convert('RGB')
normal.save(tmp / 'normal.webp', quality=92, method=6)
metal = resized('Metallic').convert('L')
rough = resized('Roughness').convert('L')
mr = Image.merge('RGB', (Image.new('L', metal.size, 255), rough, metal))
mr.save(tmp / 'metallic-roughness.webp', quality=90, method=6)


def load(path, non_color):
    img = bpy.data.images.load(str(path))
    if non_color:
        img.colorspace_settings.name = 'Non-Color'
    return img


mat = bpy.data.materials.new('HK416 textured finish')
mat.use_nodes = True
nodes = mat.node_tree.nodes
links = mat.node_tree.links
bsdf = nodes['Principled BSDF']
t_base = nodes.new('ShaderNodeTexImage'); t_base.image = load(tmp / 'basecolor.webp', False)
links.new(t_base.outputs['Color'], bsdf.inputs['Base Color'])
t_mr = nodes.new('ShaderNodeTexImage'); t_mr.image = load(tmp / 'metallic-roughness.webp', True)
sep = nodes.new('ShaderNodeSeparateColor')
links.new(t_mr.outputs['Color'], sep.inputs['Color'])
links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])
t_n = nodes.new('ShaderNodeTexImage'); t_n.image = load(tmp / 'normal.webp', True)
nmap = nodes.new('ShaderNodeNormalMap')
links.new(t_n.outputs['Color'], nmap.inputs['Color'])
links.new(nmap.outputs['Normal'], bsdf.inputs['Normal'])
gun.data.materials.clear()
gun.data.materials.append(mat)
for p in gun.data.polygons:
    p.material_index = 0

pts = [v.co for v in gun.data.vertices]
lo = [min(p[i] for p in pts) for i in range(3)]
hi = [max(p[i] for p in pts) for i in range(3)]

file = out / 'hk-416.glb'
bpy.ops.object.select_all(action='DESELECT')
gun.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(file), export_format='GLB', use_selection=True,
                          export_yup=True, export_animations=False, export_cameras=False, export_lights=False,
                          export_image_format='WEBP', export_image_quality=88,
                          export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
                          export_draco_position_quantization=14, export_draco_normal_quantization=10,
                          export_draco_texcoord_quantization=12)

cli = os.environ.get('GLTF_TRANSFORM') or shutil.which('gltf-transform') or '/tmp/gltftools/node_modules/.bin/gltf-transform'
if not pathlib.Path(cli).exists():
    raise SystemExit('Simplifying and Draco compression need the gltf-transform CLI (set GLTF_TRANSFORM)')
simp = file.with_suffix('.simp.glb')
subprocess.run([cli, 'weld', str(file), str(simp)], check=True, stdout=subprocess.DEVNULL)
subprocess.run([cli, 'simplify', str(simp), str(simp), '--ratio', str(TARGET_RATIO), '--error', '0.001'], check=True, stdout=subprocess.DEVNULL)
simp.replace(file)
compression = 'KHR_draco_mesh_compression (Blender)'
data = file.read_bytes()
json_len = int.from_bytes(data[12:16], 'little')
if 'KHR_draco_mesh_compression' not in json.loads(data[20:20 + json_len]).get('extensionsUsed', []):
    cli = os.environ.get('GLTF_TRANSFORM') or shutil.which('gltf-transform') or '/tmp/gltftools/node_modules/.bin/gltf-transform'
    if not pathlib.Path(cli).exists():
        raise SystemExit('Draco compression needs Blender\'s Draco library or the gltf-transform CLI (set GLTF_TRANSFORM)')
    tmpf = file.with_suffix('.draco.glb')
    subprocess.run([cli, 'draco', str(file), str(tmpf), '--method', 'edgebreaker'], check=True)
    tmpf.replace(file)
    compression = 'KHR_draco_mesh_compression (glTF-Transform)'
shutil.rmtree(tmp)
import struct
data = file.read_bytes()
json_len = int.from_bytes(data[12:16], 'little')
g = json.loads(data[20:20 + json_len])
triangles = sum(g['accessors'][p['indices']]['count'] // 3 for m in g['meshes'] for p in m['primitives'])

muzzle_x = round(SCALE * (0.7811 - PIVOT_ALONG), 4)
report = {
    'source': source.name,
    'sourceBytes': source.stat().st_size,
    'sourceTextureBytes': sum(p.stat().st_size for p in textures.glob('*.png')),
    'sourceTriangles': source_triangles,
    'triangles': triangles,
    'bytes': file.stat().st_size,
    'compression': 'KHR_draco_mesh_compression',
    'compressedWith': compression,
    'textures': f'{TEXTURE_SIZE}x{TEXTURE_SIZE} WebP: base colour, normal, metallic-roughness (G roughness, B metallic); height map not used',
    'boundsMin': [round(lo[0], 4), round(lo[2], 4), round(-hi[1], 4)],
    'boundsMax': [round(hi[0], 4), round(hi[2], 4), round(-lo[1], 4)],
    'muzzle': [muzzle_x, BARREL_HEIGHT],
    'axis': "Y-up, barrel along +X, grip origin at (0, 0, 0) (matches the rifle frame of ak-74.glb)",
    'scale': round(SCALE, 5),
    'materials': [m.name for m in gun.data.materials],
    'notes': 'HK416 carbine with its supplied PBR textures: railed handguard, flash hider, telescoping stock, 30-round magazine and iron sights.',
    'license': 'Marketplace editorial license noted in the supplied README; redistribution terms unverified.',
}
(out / 'manifest.json').write_text(json.dumps(report, indent=2) + '\n')
print('HK416', json.dumps(report), flush=True)
