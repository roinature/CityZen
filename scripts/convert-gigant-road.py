"""Blender -b --python scripts/convert-gigant-road.py -- SOURCE.obj TEXTURES_DIR OUTPUT_DIR

Turns the user-supplied GigantRoad OBJ (a Giant-style road bicycle, ~3.7M triangles,
~25 MB of PNG textures) into a small game-ready GLB: welded, decimated per loose
part with the spokes kept, textures downscaled, +X nose, Y-up, unit length, grounded.
"""
import bpy
import json
import math
import pathlib
import sys
import numpy as np

source, textures, out = [pathlib.Path(p).resolve() for p in sys.argv[sys.argv.index('--') + 1:]]
out.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.obj_import(filepath=str(source))
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
original = 0
for o in meshes:
    o.data.calc_loop_triangles()
    original += len(o.data.loop_triangles)

# Bake the importer's Y-up -> Z-up object rotation, then weld.
for o in bpy.context.scene.objects:
    o.select_set(o in meshes)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
if len(meshes) > 1:
    bpy.ops.object.join()
bike = bpy.context.view_layer.objects.active if bpy.context.view_layer.objects.active in meshes else meshes[0]
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.remove_doubles(threshold=0.00001)
bpy.ops.mesh.separate(type='LOOSE')
bpy.ops.object.mode_set(mode='OBJECT')
parts = [o for o in bpy.context.scene.objects if o.type == 'MESH']
print('PARTS', len(parts), 'mats', sorted({m.name for o in parts for m in o.data.materials if m}), flush=True)

def tri_count(o):
    o.data.calc_loop_triangles()
    return len(o.data.loop_triangles)

def bounds(o):
    co = np.array([v.co[:] for v in o.data.vertices])
    return co, co.min(0), co.max(0)

# Wheel centres (world: Z up, length along Y).
WHEELS = []
for o in parts:
    if any(m and m.name == 'Tires' for m in o.data.materials):
        _, mn, mx = bounds(o)
        WHEELS.append(((mn + mx) / 2, (mx[2] - mn[2]) / 2))

def is_spoke(o):
    used = {o.data.materials[p.material_index].name for p in o.data.polygons if o.data.materials[p.material_index]}
    if used != {'Flat_black.glossy'}:
        return False
    co, mn, mx = bounds(o)
    if mx[0] - mn[0] > 0.12:
        return False
    for c, r in WHEELS:
        rr = np.hypot(co[:, 1] - c[1], co[:, 2] - c[2])
        if rr.max() - rr.min() > 0.55 * r and rr.max() < 1.05 * r and mn[1] > c[1] - r * 1.05 and mx[1] < c[1] + r * 1.05:
            return True
    return False

DECALS = {'blackdecal', 'blackdecal2', 'gigantDecal2', 'GigantLOGOdecal', 'GIGANTLOGO', 'GIGANTLOGO.001'}
spokes = 0
for o in parts:
    n = tri_count(o)
    used = [o.data.materials[p.material_index].name for p in o.data.polygons if o.data.materials[p.material_index]]
    name = max(set(used), key=used.count) if used else ''
    if is_spoke(o):
        spokes += 1
        target = 36
    elif name in DECALS:
        target = max(n, 1) if n < 150 else 150
    elif name == 'Tires':
        target = 1200
    elif n < 24:
        target = n
    elif name == 'bolts':
        target = min(n, max(6, int(n * 0.002)))
    else:
        # Small parts keep more relative detail; large shells get the budget ratio.
        target = max(12, int(n * 0.005)) if n > 1200 else max(8, int(n * 0.08))
    if target < n:
        bpy.context.view_layer.objects.active = o
        m = o.modifiers.new('budget', 'DECIMATE')
        m.ratio = target / n
        bpy.ops.object.modifier_apply(modifier=m.name)

# Textures: relink from the supplied folder and downscale.
TEXMAP = {
    'blackdecal.png': 'blackdecal.png', 'blackdecal2.png': 'blackdecal2.png',
    'gigantDecal2.png': 'gigantDecal2.png', 'GIGANTLOGO.png': 'GIGANTLOGO.png',
    'GigantLOGOdecal.png': 'GigantLOGOdecal.png', 'tape_color.png': 'Tape/tape_color.png',
    'tape_Roughness.png': 'Tape/tape_Roughness.png', 'Tire_Color.png': 'Tires/Tire_Color.png',
    'Tire_Roughness.png': 'Tires/Tire_Roughness.png',
}
MAXPX = {'Tire_Color.png': 512, 'Tire_Roughness.png': 256, 'tape_color.png': 256, 'tape_Roughness.png': 128,
         'GigantLOGOdecal.png': 512}
for img in bpy.data.images:
    rel = TEXMAP.get(img.name)
    if not rel:
        continue
    fresh = bpy.data.images.load(str(textures / rel), check_existing=False)
    fresh.name = img.name + '.loaded'
    for m in bpy.data.materials:
        if not m.use_nodes:
            continue
        for node in m.node_tree.nodes:
            if node.type == 'TEX_IMAGE' and node.image == img:
                node.image = fresh
    img = fresh
    w, h = img.size
    limit = MAXPX.get(img.name, 512)
    if max(w, h) > limit:
        s = limit / max(w, h)
        img.scale(max(1, round(w * s)), max(1, round(h * s)))

# Alpha decals: clip instead of blending so they sort cleanly.
for m in bpy.data.materials:
    if m.name in DECALS or m.name == 'GIGANTLOGO.001':
        m.blend_method = 'CLIP' if hasattr(m, 'blend_method') else m.blend_method
        if hasattr(m, 'surface_render_method'):
            m.surface_render_method = 'DITHERED'

for o in parts:
    o.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
bike = bpy.context.object
bike.name = 'gigant-road'

# World axes now: Z up, nose (handlebars) at +Y. glTF export maps (x, y, z) -> (x, z, -y),
# so rotate -90 degrees about Z to put the nose on +X: (x, y) -> (y, -x).
rot = np.array([[0, 1, 0], [-1, 0, 0], [0, 0, 1]], dtype=float)
for v in bike.data.vertices:
    v.co = rot @ np.array(v.co[:])
co = np.array([v.co[:] for v in bike.data.vertices])
mn, mx = co.min(0), co.max(0)
length = mx[0] - mn[0]
pivot = np.array([(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, mn[2]])
for v in bike.data.vertices:
    v.co = (np.array(v.co[:]) - pivot) / length
for p in bike.data.polygons:
    p.use_smooth = True
bike.data.validate()
bike.data.update()

file = out / 'gigant-road.glb'
bpy.ops.object.select_all(action='DESELECT')
bike.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(file), export_format='GLB', use_selection=True, export_yup=True,
                          export_animations=False, export_cameras=False, export_lights=False,
                          export_image_format='AUTO', export_jpeg_quality=80)
co = np.array([v.co[:] for v in bike.data.vertices])
report = dict(source=source.name, sourceTriangles=original, triangles=tri_count(bike), bytes=file.stat().st_size,
              spokes=spokes, dimensionsXYZ=[round(float(x), 4) for x in (co.max(0) - co.min(0))],
              axis='Blender Z-up after export -> glTF Y-up, +X nose, grounded, unit length')
print('GIGANT', json.dumps(report), flush=True)
(out / 'manifest.json').write_text(json.dumps(report, indent=2) + '\n')
