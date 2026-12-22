"""Builds client/public/models/tractor/tractor.glb from a single-mesh tractor of 45,000 triangles.

Run npm run models:tractor. The source (client/assets-src/tractor.fbx, not in Git) came without its texture maps,
so this paints it by part instead: the mesh falls into 44 unconnected pieces, each recognised below by where it
sits. The four wheels become separate nodes, pivoted on their axles, for the game to spin and steer. The tractor
faces +X, stands on Y=0, is centred, and is one unit long.

Blender -b --python scripts/build-tractor.py
"""
import json
import math
import pathlib

import bmesh
import bpy
from mathutils import Matrix, Vector

ROOT = pathlib.Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'client/assets-src/tractor.fbx'
OUT = ROOT / 'client/public/models/tractor'
BODY_RATIO = 0.6
WHEEL_RATIO = 0.22

# name: base colour, roughness, metallic, emission strength
MATERIALS = {
    'tractor-paint': ('#b3271f', 0.42, 0.1, 0),
    'tractor-rubber': ('#1b1b1c', 0.92, 0, 0),
    'tractor-rim': ('#e8e2d0', 0.5, 0.2, 0),
    'tractor-dark': ('#2c2f33', 0.7, 0.3, 0),
    'tractor-roof': ('#ecebe6', 0.5, 0, 0),
    'tractor-glass': ('#263540', 0.12, 0.3, 0),
    'tractor-metal': ('#8c9197', 0.35, 0.9, 0),
    'tractor-amber': ('#f29a1c', 0.4, 0, 0.6),
    'tractor-tail-light': ('#c4201c', 0.4, 0, 0.5),
    'tractor-light': ('#f6f1dc', 0.3, 0, 0.5),
}
NAMES = list(MATERIALS)

# The pieces, in the source's metres (forward +Y, up +Z): the box each spans front to back and bottom to top.
# A piece on one side has a twin on the other with the same box.
PIECES = [
    ((0.14, 1.89, 0.72, 1.64), 'tractor-paint'),       # bonnet
    ((-1.86, -0.36, 0.68, 1.39), 'tractor-paint'),     # rear mudguards
    ((0.29, 1.19, 0.50, 1.15), 'tractor-paint'),       # front mudguards
    ((-1.17, 0.14, 0.95, 1.63), 'tractor-paint'),      # cab base
    ((-1.28, 0.10, 2.07, 2.26), 'tractor-roof'),
    ((-0.17, 0.07, 2.12, 2.25), 'tractor-roof'),       # roof's front lip
    ((-1.14, 0.10, 1.03, 2.20), 'tractor-glass'),      # cab windows
    ((-1.28, -1.23, 1.59, 2.18), 'tractor-glass'),     # rear window
    ((-1.32, -1.08, 0.81, 2.07), 'tractor-dark'),      # cab's back wall
    ((0.92, 1.21, 0.88, 1.39), 'tractor-dark'),        # side vents
    ((1.55, 1.98, 0.71, 1.42), 'tractor-dark'),        # grille
    ((-1.98, 1.87, 0.37, 1.29), 'tractor-dark'),       # chassis
    ((1.51, 2.23, 0.30, 0.50), 'tractor-dark'),        # weight carrier
    ((1.78, 2.24, 0.38, 0.91), 'tractor-dark'),        # front weights
    ((-0.09, 0.19, 1.55, 2.04), 'tractor-dark'),       # mirrors
    ((-0.39, 0.11, 0.22, 1.17), 'tractor-dark'),       # steps
    ((0.79, 0.99, 0.43, 0.63), 'tractor-dark'),        # front axle
    ((1.11, 1.16, 0.51, 0.56), 'tractor-dark'),        # track rod
    ((-0.92, -0.83, 2.10, 2.19), 'tractor-dark'),      # beacon stalks
    ((1.34, 1.80, 0.76, 1.35), 'tractor-dark'),
    ((0.40, 1.38, 0.73, 1.47), 'tractor-dark'),
    ((0.05, 0.64, 0.17, 2.40), 'tractor-metal'),       # exhaust and intake stacks
    ((-0.93, -0.81, 2.12, 2.40), 'tractor-amber'),     # beacons
    ((-1.72, -1.34, 1.09, 1.36), 'tractor-tail-light'),
    ((0.11, 0.22, 2.13, 2.23), 'tractor-light'),       # work lamps
    ((0.06, 0.11, 2.19, 2.22), 'tractor-light'),
    ((1.52, 1.70, 0.59, 0.76), 'tractor-light'),       # headlamps
]
# Wheels: the same box, then the node's name on the tractor's left; its twin is on the right.
WHEELS = [((0.40, 1.43, 0.0, 1.03), 'wheel-front'), ((-1.73, -0.47, -0.01, 1.25), 'wheel-rear')]
# Inside this share of a wheel's radius it is rim, outside it tyre.
RIM = 0.56


def close(box, lo, hi):
    return all(abs(a - b) < 0.03 for a, b in zip(box, (lo.y, hi.y, lo.z, hi.z)))


def material(name):
    colour, roughness, metallic, glow = MATERIALS[name]
    made = bpy.data.materials.new(name)
    made.use_nodes = True
    shader = made.node_tree.nodes['Principled BSDF']
    rgb = [int(colour[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    linear = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb]
    shader.inputs['Base Color'].default_value = (*linear, 1)
    shader.inputs['Roughness'].default_value = roughness
    shader.inputs['Metallic'].default_value = metallic
    if glow:
        shader.inputs['Emission Color'].default_value = (*linear, 1)
        shader.inputs['Emission Strength'].default_value = glow
    return made


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=str(SOURCE))
source = next(o for o in bpy.context.scene.objects if o.type == 'MESH')
source_triangles = sum(len(p.vertices) - 2 for p in source.data.polygons)
bpy.context.view_layer.objects.active = source
source.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
source.data.materials.clear()
for name in NAMES:
    source.data.materials.append(material(name))
while source.data.uv_layers:
    source.data.uv_layers.remove(source.data.uv_layers[0])

mesh = bmesh.new()
mesh.from_mesh(source.data)
bmesh.ops.remove_doubles(mesh, verts=mesh.verts, dist=1e-5)
seen = set()
wheels = {}  # node name: faces
for start in mesh.verts:
    if start in seen:
        continue
    seen.add(start)
    stack, piece = [start], []
    while stack:
        vertex = stack.pop()
        piece.append(vertex)
        for edge in vertex.link_edges:
            other = edge.other_vert(vertex)
            if other not in seen:
                seen.add(other)
                stack.append(other)
    lo = Vector([min(v.co[i] for v in piece) for i in range(3)])
    hi = Vector([max(v.co[i] for v in piece) for i in range(3)])
    faces = {face for v in piece for face in v.link_faces}
    wheel = next((name for box, name in WHEELS if close(box, lo, hi)), None)
    if wheel:
        # The source's +X is the tractor's right.
        wheels[f'{wheel}-{"right" if lo.x > 0 else "left"}'] = faces
        axle = (lo + hi) / 2
        radius = (hi.z - lo.z) / 2
        for face in faces:
            centre = face.calc_center_median()
            rim = math.hypot(centre.y - axle.y, centre.z - axle.z) < RIM * radius
            face.material_index = NAMES.index('tractor-rim' if rim else 'tractor-rubber')
        continue
    name = next((name for box, name in PIECES if close(box, lo, hi)), None)
    assert name, f'Unrecognised piece: {len(faces)} faces from {tuple(lo)} to {tuple(hi)}'
    for face in faces:
        face.material_index = NAMES.index(name)
assert len(wheels) == 4, sorted(wheels)

# Turn it to face +X (Blender's -Y is then its right, which glTF makes +Z), one unit long, centred, on the ground.
lo = Vector([min(v.co[i] for v in mesh.verts) for i in range(3)])
hi = Vector([max(v.co[i] for v in mesh.verts) for i in range(3)])
length = hi.y - lo.y
fit = Matrix.Scale(1 / length, 4) @ Matrix.Rotation(-math.pi / 2, 4, 'Z') @ Matrix.Translation(
    (-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z))
bmesh.ops.transform(mesh, matrix=fit, verts=mesh.verts)

# Each wheel leaves for a mesh of its own.
parts = {}
for name, faces in wheels.items():
    split = bmesh.ops.split(mesh, geom=list(faces))
    moved = [f for f in split['geom'] if isinstance(f, bmesh.types.BMFace)]
    wheel = bmesh.new()
    copies = {}
    for face in moved:
        made = wheel.faces.new([copies.setdefault(v, wheel.verts.new(v.co)) for v in face.verts])
        made.material_index = face.material_index
        made.smooth = True
    bmesh.ops.delete(mesh, geom=moved, context='FACES')
    parts[name] = wheel
parts['body'] = mesh

manifest_wheels = {}
triangles = 0
for name, part in parts.items():
    data = source.data if name == 'body' else source.data.copy()
    part.to_mesh(data)
    part.free()
    obj = source if name == 'body' else bpy.data.objects.new(name, data)
    obj.name = data.name = name
    if name != 'body':
        bpy.context.scene.collection.objects.link(obj)
        corners = [Vector(c) for c in obj.bound_box]
        axle = sum(corners, Vector()) / 8
        data.transform(Matrix.Translation(-axle))
        obj.location = axle
        size = max(c.z for c in corners) - min(c.z for c in corners)
        # As glTF has it: Y up, and +Z to the right.
        manifest_wheels[name] = {'centre': [round(axle.x, 5), round(axle.z, 5), round(-axle.y, 5)], 'radius': round(size / 2, 5)}
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    simplify = obj.modifiers.new('simplify', 'DECIMATE')
    simplify.ratio = BODY_RATIO if name == 'body' else WHEEL_RATIO
    bpy.ops.object.modifier_apply(modifier='simplify')
    bpy.ops.object.shade_smooth()
    # Leave out the materials a part does not use.
    used = sorted({p.material_index for p in data.polygons})
    kept = [data.materials[i] for i in used]
    order = {old: new for new, old in enumerate(used)}
    indices = [order[p.material_index] for p in data.polygons]
    # Clearing the slots resets every face to the first.
    data.materials.clear()
    for made in kept:
        data.materials.append(made)
    data.polygons.foreach_set('material_index', indices)
    triangles += sum(len(p.vertices) - 2 for p in data.polygons)

OUT.mkdir(parents=True, exist_ok=True)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=str(OUT / 'tractor.glb'), export_format='GLB', export_yup=True, export_apply=True,
                          export_animations=False, export_tangents=False, export_texcoords=False)
corners = [o.matrix_world @ Vector(c) for o in bpy.context.scene.objects for c in o.bound_box]
size = [max(c[i] for c in corners) - min(c[i] for c in corners) for i in range(3)]
(OUT / 'manifest.json').write_text(json.dumps({
    'source': 'tractor.fbx',
    'sourceTriangles': source_triangles,
    'sourceLengthMetres': round(length, 3),
    'file': 'tractor.glb',
    'bytes': (OUT / 'tractor.glb').stat().st_size,
    'triangles': triangles,
    'dimensionsXYZ': [round(size[0], 4), round(size[2], 4), round(size[1], 4)],
    'axis': 'Y up; nose +X; centered X/Z; wheels rest at Y=0',
    'wheels': manifest_wheels,
    'materials': NAMES,
    'notes': 'The supplied FBX referenced four texture maps that were not supplied, so each of its 44 unconnected '
             'pieces is given a flat PBR material by position. Welded; body and wheels decimated; the four wheels '
             'split into nodes pivoted on their axles. No textures.',
    'build': 'Blender -b --python-exit-code 1 --python scripts/build-tractor.py',
    'license': 'No license or author metadata was included with the supplied file; source attribution and '
               'redistribution terms are unverified.',
}, indent=2) + '\n')
print(f'tractor: {triangles} triangles, {(OUT / "tractor.glb").stat().st_size} bytes, wheels {manifest_wheels}')
