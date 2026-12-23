"""Blender -b --python scripts/convert-kawasaki-ninja-obj.py -- SOURCE.obj OUTPUT_DIR

Turns the user-supplied "Motorcycle Kawasaki Ninja" OBJ (Spin3D export, no MTL, no UVs,
fragmented triangles) into a small game-ready GLB with painted PBR materials:
Kawasaki-green fairings and tank, matte black tires/seat/trim, alloy wheels, forks and
engine, smoked windscreen, clear headlight and red tail lamp. Output matches the
existing traffic motorcycle convention: +X nose, Y-up, unit length, grounded, no rider.
"""
import bpy
import json
import pathlib
import sys
import numpy as np

source, out = [pathlib.Path(p).resolve() for p in sys.argv[sys.argv.index('--') + 1:]]
out.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.obj_import(filepath=str(source))
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
source_tris = 0
for o in meshes:
    o.data.calc_loop_triangles()
    source_tris += len(o.data.loop_triangles)
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
if len(meshes) > 1:
    bpy.ops.object.join()
bike = bpy.context.view_layer.objects.active
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.remove_doubles(threshold=0.00005)
bpy.ops.mesh.separate(type='LOOSE')
bpy.ops.object.mode_set(mode='OBJECT')
parts = [o for o in bpy.context.scene.objects if o.type == 'MESH']

def world_bounds(o):
    mw = np.array(o.matrix_world)
    co = np.array([v.co[:] for v in o.data.vertices])
    w = (mw[:3, :3] @ co.T).T + mw[:3, 3]
    return w.min(0), w.max(0)

allb = [world_bounds(o) for o in parts]
lo = np.min([b[0] for b in allb], 0)
hi = np.max([b[1] for b in allb], 0)
L = hi[1] - lo[1]
# Normalised bike frame: f = 0 at the tail, 1 at the nose (nose is -Y), h = height / length, s = sideways / length.
def norm(p):
    return np.stack([(hi[1] - p[..., 1]) / L, (p[..., 2] - lo[2]) / L, (p[..., 0] - (lo[0] + hi[0]) / 2) / L], -1)

# Wheel centres from the tyre parts (thin in X? tyres are wide across X but round in Y/Z).
wheels = []
for o, (mn, mx) in zip(parts, allb):
    d = mx - mn
    if d[1] > 0.22 * L and abs(d[1] - d[2]) < 0.08 * d[1] and mn[2] - lo[2] < 0.01 * L and d[0] > 0.04 * L:
        c = norm(((mn + mx) / 2)[None])[0]
        wheels.append((c, max(d[1], d[2]) / 2 / L, o))
wheel_parts = {id(w[2]): i for i, w in enumerate(wheels)}

MATS = {
    # name: (base colour, metallic, roughness, alpha)
    'Ninja green fairings': ((0.055, 0.36, 0.075), 0.25, 0.32, 1),
    'Ninja black rubber and seat': ((0.018, 0.018, 0.02), 0.0, 0.82, 1),
    'Ninja black trim': ((0.03, 0.032, 0.035), 0.2, 0.45, 1),
    'Ninja alloy wheels and forks': ((0.62, 0.64, 0.66), 0.9, 0.3, 1),
    'Ninja engine metal': ((0.28, 0.29, 0.31), 0.85, 0.38, 1),
    'Ninja smoked windscreen': ((0.05, 0.07, 0.08), 0.0, 0.08, 0.45),
    'Ninja headlight lens': ((0.85, 0.9, 0.95), 0.1, 0.08, 0.6),
    'Ninja tail lamp': ((0.55, 0.015, 0.01), 0.1, 0.2, 1),
}
names = list(MATS)
bike_mats = {}
for n, (col, met, rough, alpha) in MATS.items():
    m = bpy.data.materials.new(n)
    m.use_nodes = True
    b = next(x for x in m.node_tree.nodes if x.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*col, 1)
    b.inputs['Metallic'].default_value = met
    b.inputs['Roughness'].default_value = rough
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
        if hasattr(m, 'surface_render_method'):
            m.surface_render_method = 'BLENDED'
    m.diffuse_color = (*col, alpha)
    bike_mats[n] = m

def classify_part(o, mn, mx):
    if id(o) in wheel_parts or len(o.data.polygons) > 5000:
        return None  # per face
    c = norm(((mn + mx) / 2)[None])[0]
    d = (mx - mn) / L
    f, h, s = c
    for wc, wr, _ in wheels:
        rr = np.hypot(f - wc[0], h - wc[1])
        if rr < wr * 1.02 and d[0] < 0.2 and abs(s) < 0.06:
            return 'Ninja alloy wheels and forks' if rr < wr * 0.8 else 'Ninja black rubber and seat'
    # mirrors on stalks, high and wide
    if h > 0.66 and abs(s) > 0.1 and f > 0.7:
        return 'Ninja black trim'
    # rear indicators / tail pieces
    if f < 0.2 and h > 0.6:
        return 'Ninja black trim'
    # exhaust silencer on the right, mid-low
    if 0.15 < f < 0.45 and 0.2 < h < 0.42 and s > 0.05:
        return 'Ninja alloy wheels and forks'
    if h < 0.2:
        return 'Ninja black trim'
    return 'Ninja green fairings'

def classify_face(f, h, s, nf, nh):
    for wc, wr, _ in wheels:
        rr = np.hypot(f - wc[0], h - wc[1])
        if rr < wr * 1.03:
            return 'Ninja black rubber and seat' if rr > wr * 0.74 else 'Ninja alloy wheels and forks'
    # tail lamp at the rear tip, mid height
    if f < 0.06 and 0.5 < h < 0.72 and abs(s) < 0.06:
        return 'Ninja tail lamp'
    # windscreen above the nose
    if f > 0.8 and h > 0.66 and abs(s) < 0.09:
        return 'Ninja smoked windscreen'
    # headlight lens in the nose
    if f > 0.955 and 0.5 < h < 0.68:
        return 'Ninja headlight lens'
    # seat and tail top
    if 0.08 < f < 0.42 and h > 0.6 and abs(s) < 0.075 and nh > 0.35:
        return 'Ninja black rubber and seat'
    # lower belly / engine area
    if h < 0.2:
        return 'Ninja black trim'
    if 0.3 < f < 0.68 and h < 0.4 and abs(s) < 0.07:
        return 'Ninja engine metal'
    return 'Ninja green fairings'

stats = {}
decimated = 0
for o, (mn, mx) in zip(parts, allb):
    o.data.calc_loop_triangles()
    n = len(o.data.loop_triangles)
    if n > 1500:
        bpy.context.view_layer.objects.active = o
        m = o.modifiers.new('budget', 'DECIMATE')
        m.ratio = max(0.3, 1200 / n) if n < 6000 else 0.36
        bpy.ops.object.modifier_apply(modifier=m.name)
    me = o.data
    me.materials.clear()
    for nm in names:
        me.materials.append(bike_mats[nm])
    mw = np.array(o.matrix_world)
    rot = mw[:3, :3]
    part = classify_part(o, mn, mx)
    for poly in me.polygons:
        if part is not None:
            label = part
        else:
            ctr = np.array(poly.center)[None]
            w = (rot @ ctr.T).T + mw[:3, 3]
            f, h, s = norm(w)[0]
            nrm = rot @ np.array(poly.normal)
            label = classify_face(f, h, s, -nrm[1], nrm[2])
        poly.material_index = names.index(label)
        poly.use_smooth = True
        stats[label] = stats.get(label, 0) + len(poly.vertices) - 2

for o in parts:
    o.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
if len(parts) > 1:
    bpy.ops.object.join()
bike = bpy.context.view_layer.objects.active
bike.name = 'kawasaki-ninja'
# Merge material slots by name after join (join keeps duplicates).

# Bake world transform, then orient: world nose is -Y; rotate +90 degrees about Z so the nose points +X.
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
rot = np.array([[0, -1, 0], [1, 0, 0], [0, 0, 1]], dtype=float)
for v in bike.data.vertices:
    v.co = rot @ np.array(v.co[:])
co = np.array([v.co[:] for v in bike.data.vertices])
mn, mx = co.min(0), co.max(0)
length = mx[0] - mn[0]
pivot = np.array([(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, mn[2]])
for v in bike.data.vertices:
    v.co = (np.array(v.co[:]) - pivot) / length
bike.data.validate()
bike.data.update()
bike.data.calc_loop_triangles()

file = out / 'kawasaki-ninja.glb'
bpy.ops.object.select_all(action='DESELECT')
bike.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(file), export_format='GLB', use_selection=True, export_yup=True,
                          export_animations=False, export_cameras=False, export_lights=False)
co = np.array([v.co[:] for v in bike.data.vertices])
report = dict(source=source.name, sourceTriangles=source_tris, triangles=len(bike.data.loop_triangles),
              bytes=file.stat().st_size, wheels=[dict(f=round(float(w[0][0]), 4), h=round(float(w[0][1]), 4), r=round(float(w[1]), 4)) for w in wheels],
              materials=stats, dimensionsXYZ=[round(float(x), 4) for x in (co.max(0) - co.min(0))])
print('NINJA', json.dumps(report), flush=True)
(out / 'manifest.json').write_text(json.dumps(report, indent=2) + '\n')
