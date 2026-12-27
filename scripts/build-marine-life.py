"""Normalizes Quaternius CC0 Fish Pack GLBs into client/public/models/marine-life/.

Every output GLB is a lightweight, non-skinned static mesh:
  - Facing +X (snout at +0.5, tail tip at -0.5)
  - Dorsal up +Y (glTF Y-up)
  - Centered at (0, 0, 0), normalized to body length 1.0 along X

Run:
  blender -b --python scripts/build-marine-life.py -- [source_dir]
"""
import math
import os
import sys
import bpy

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
SRC_DIR = args[0] if args else '/tmp/marine-src'
OUT_DIR = os.path.join(ROOT, 'client', 'public', 'models', 'marine-life')
os.makedirs(OUT_DIR, exist_ok=True)

SPECS = [
    ('fish3.glb', 'clownfish.glb', None),
    ('fish2.glb', 'blue-angelfish.glb', None),
    ('fish2.glb', 'golden-butterflyfish.glb', {
        # Recolor Fish2 materials to bright golden-yellow reef butterflyfish
        'recolor': 'golden',
    }),
    ('fish1.glb', 'coastal-mackerel.glb', None),
    ('dolphin.glb', 'dolphin.glb', None),
    ('shark-pack.glb', 'shark.glb', None),
]

for src_name, dst_name, opts in SPECS:
    src_path = os.path.join(SRC_DIR, src_name)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src_path)

    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    bpy.ops.object.select_all(action='DESELECT')
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.convert(target='MESH')
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    for o in list(bpy.context.scene.objects):
        if o.type != 'MESH':
            bpy.data.objects.remove(o, do_unlink=True)

    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    bpy.ops.object.select_all(action='DESELECT')
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.rotation_mode = 'XYZ'
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Rotate so the wider head/pectoral half faces +X in Blender (and glTF)
    verts = [v.co for v in obj.data.vertices]
    ys = [v.y for v in verts]
    mid_y = 0.5 * (min(ys) + max(ys))
    neg_v = [v for v in verts if v.y < mid_y]
    pos_v = [v for v in verts if v.y >= mid_y]
    neg_mx = sum(abs(v.x) for v in neg_v) / max(1, len(neg_v))
    pos_mx = sum(abs(v.x) for v in pos_v) / max(1, len(pos_v))
    obj.rotation_euler = (0.0, 0.0, math.pi / 2.0 if neg_mx >= pos_mx else -math.pi / 2.0)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)

    # Center and normalize length along X to 1.0
    verts = [v.co for v in obj.data.vertices]
    xs = [v.x for v in verts]; ys = [v.y for v in verts]; zs = [v.z for v in verts]
    cx, cy, cz = 0.5 * (min(xs) + max(xs)), 0.5 * (min(ys) + max(ys)), 0.5 * (min(zs) + max(zs))
    scale = 1.0 / max(1e-6, max(xs) - min(xs))
    for v in obj.data.vertices:
        v.co.x = (v.co.x - cx) * scale
        v.co.y = (v.co.y - cy) * scale
        v.co.z = (v.co.z - cz) * scale
    obj.data.update()
    obj.name = os.path.splitext(dst_name)[0]

    # Ensure crisp roughness/colors & optional golden butterflyfish palette
    if opts and opts.get('recolor') == 'golden':
        # Map blue body/head materials to warm golden-yellow and coral-orange fins
        for idx, mat in enumerate(obj.data.materials):
            if not mat or not mat.use_nodes:
                continue
            bsdf = next((n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
            if not bsdf:
                continue
            col = bsdf.inputs['Base Color'].default_value
            r, g, b = col[0], col[1], col[2]
            if b > r * 1.15:
                # Blue body -> vivid golden yellow
                bsdf.inputs['Base Color'].default_value = (0.95, 0.72, 0.08, 1.0)
            elif r > 0.4 and g > 0.4 and b > 0.3:
                # Pale fins -> bright amber-orange
                bsdf.inputs['Base Color'].default_value = (0.98, 0.45, 0.08, 1.0)
            else:
                # Dark accents / eye -> deep charcoal
                bsdf.inputs['Base Color'].default_value = (0.08, 0.08, 0.10, 1.0)

    out_path = os.path.join(OUT_DIR, dst_name)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format='GLB',
        export_animations=False,
        export_skins=False,
        export_yup=True,
    )
    tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
    print(f"BUILT {dst_name}: tris={tris}")
