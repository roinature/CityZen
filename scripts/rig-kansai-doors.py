"""Build the opening-door Kansai Spirit from its static traffic asset.
Blender -b --python-exit-code 1 --python scripts/rig-kansai-doors.py [-- SOURCE.glb OUTPUT.glb]
Coordinates below are in the source GLB's unit-length, Y-up frame.
"""
import bpy
import math
import pathlib
import sys
from mathutils import Vector
from mathutils.geometry import tessellate_polygon

root = pathlib.Path(__file__).resolve().parents[1]
paths = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
source, output = map(pathlib.Path, paths or [root / 'client/public/models/kansai-spirit/kansai-spirit.glb', root / 'client/public/models/kansai-spirit/kansai-spirit-doors.glb'])
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.gltf(filepath=str(source))
objects = [o for o in bpy.context.scene.objects if o.type == 'MESH']
materials = list(objects[0].data.materials)
# The cab-over doors follow a concave lower edge above the front wheel arches.
# Split that outline into convex cutters, retaining the fixed arch and fender.
outline = [(.190, .207), (.258, .200), (.323, .179), (.355, .103), (.414, .103), (.414, .268), (.348, .432), (.164, .435), (.164, .270)]
cutters = [[outline[v] if isinstance(v, int) else (v.x, v.y) for v in triangle] for triangle in tessellate_polygon([[Vector((x, y, 0)) for x, y in outline]])]
# Clip expects a counter-clockwise convex polygon.
cutters = [p if (p[1][0]-p[0][0])*(p[2][1]-p[0][1])-(p[1][1]-p[0][1])*(p[2][0]-p[0][0]) > 0 else p[::-1] for p in cutters]


def clip(poly, normal, offset):
    inside, outside = [], []
    distances = [sum(normal[k] * value[0][k] for k in range(3)) - offset for value in poly]
    tolerance = 1e-12
    # A wholly coplanar face belongs to one half only, avoiding duplicate faces.
    if all(abs(distance) <= tolerance for distance in distances):
        return poly, []
    for i, a in enumerate(poly):
        b = poly[(i + 1) % len(poly)]
        da, db = distances[i], distances[(i + 1) % len(poly)]
        # Boundary vertices belong to both complements. Keeping them only on
        # one side can drop a complete triangle when an edge lies on a cut.
        if da >= -tolerance:
            inside.append(a)
        if da <= tolerance:
            outside.append(a)
        if (da > tolerance and db < -tolerance) or (da < -tolerance and db > tolerance):
            t = da / (da - db)
            cut = (tuple(a[0][k] + (b[0][k] - a[0][k]) * t for k in range(3)),
                   a[1].lerp(b[1], t).normalized(), a[2].lerp(b[2], t))
            inside.append(cut)
            outside.append(cut)
    return inside, outside


def triangle_area(a, b, c):
    u = [b[k] - a[k] for k in range(3)]
    v = [c[k] - a[k] for k in range(3)]
    cross = [u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0]]
    return math.sqrt(sum(value*value for value in cross)) / 2

# Keep clipping positions in Python float64 through repeated wheel-arch cuts;
# round to mesh floats only when writing the completed pieces.
source_areas = {}
buckets = {'kansai-body': [], 'kansai-door-left': [], 'kansai-door-right': []}
for obj in objects:
    mesh = obj.data
    mesh.calc_loop_triangles()
    for tri in mesh.loop_triangles:
        poly = []
        for loop_id in tri.loops:
            p = obj.matrix_world @ mesh.vertices[mesh.loops[loop_id].vertex_index].co
            n = obj.matrix_world.to_3x3() @ mesh.corner_normals[loop_id].vector
            uv = mesh.uv_layers.active.data[loop_id].uv.copy() if mesh.uv_layers.active else Vector((0, 0))
            poly.append(((float(p.x), float(p.z), float(-p.y)), Vector((n.x, n.z, -n.y)), uv))
        area = triangle_area(poly[0][0], poly[1][0], poly[2][0])
        source_areas[tri.material_index] = source_areas.get(tri.material_index, 0) + area
        # Leave geometry outside the cab untouched, avoiding needless subdivision.
        if max(p[0] for p, n, uv in poly) < .164 or min(p[0] for p, n, uv in poly) > .414 or max(p[1] for p, n, uv in poly) < .103 or min(p[1] for p, n, uv in poly) > .435:
            buckets['kansai-body'].append((poly, tri.material_index))
            continue
        remainder = [poly]
        for side, name, outline in [(side, name, cutter) for side, name in [(1, 'left'), (-1, 'right')] for cutter in cutters]:
            next_remainder = []
            planes = [((0, 0, side), .145)]
            for a, b in zip(outline, outline[1:] + outline[:1]):
                dx, dy = b[0] - a[0], b[1] - a[1]
                length = math.hypot(dx, dy)
                normal = (-dy / length, dx / length, 0)
                planes.append((normal, normal[0] * a[0] + normal[1] * a[1]))
            for polygon in remainder:
                candidate = polygon
                for normal, offset in planes:
                    candidate, rest = clip(candidate, normal, offset)
                    if len(rest) >= 3:
                        next_remainder.append(rest)
                    if len(candidate) < 3:
                        break
                if len(candidate) >= 3:
                    buckets['kansai-door-' + name].append((candidate, tri.material_index))
            remainder = next_remainder
        buckets['kansai-body'].extend((polygon, tri.material_index) for polygon in remainder)
split_areas = {}
for polygons in buckets.values():
    for poly, material in polygons:
        area = sum(triangle_area(poly[0][0], poly[i][0], poly[i+1][0]) for i in range(1, len(poly)-1))
        split_areas[material] = split_areas.get(material, 0) + area
max_error = max(abs(split_areas[i] - area) / area for i, area in source_areas.items())
assert max_error < 1e-8, f'Door splitting changed a source surface: {max_error}'
print('Maximum source surface-area error:', max_error)
for obj in objects:
    bpy.data.objects.remove(obj, do_unlink=True)

for name, polygons in buckets.items():
    vertices, faces, normals, assignments, uvs = [], [], [], [], []
    shared = {}
    for polygon, material in polygons:
        indices = []
        for p, n, uv in polygon:
            # Clipping repeats edge vertices. Weld identical positions/normals
            # while retaining the source's hard shading seams.
            key = tuple(round(value, 8) for value in (*p, *n, *uv))
            if key not in shared:
                shared[key] = len(vertices)
                vertices.append((p[0], -p[2], p[1]))
                normals.append((n.x, -n.z, n.y))
                uvs.append(uv)
            indices.append(shared[key])
        for i in range(1, len(polygon) - 1):
            face = (indices[0], indices[i], indices[i + 1])
            if len(set(face)) < 3:
                continue
            faces.append(face)
            assignments.append(material)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    for material in materials:
        mesh.materials.append(material)
    for face, material in zip(mesh.polygons, assignments):
        face.material_index = material
        face.use_smooth = True
    mesh.normals_split_custom_set([normals[loop.vertex_index] for loop in mesh.loops])
    uv_layer = mesh.uv_layers.new(name='UVMap')
    for loop in mesh.loops:
        uv_layer.data[loop.index].uv = uvs[loop.vertex_index]
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)

# Rebuild the removed cab behind the original textured door skins and glass.
interior = bpy.data.materials.new('kansai-interior')
interior.diffuse_color = (.035, .043, .052, 1)
interior.use_nodes = True
interior.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = interior.diffuse_color
interior.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = .9

def box(name, center, size, material=interior):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(center[0], -center[2], center[1]))
    obj = bpy.context.object
    obj.name = name
    obj.scale = (size[0], size[2], size[1])
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(material)
    bevel = obj.modifiers.new('Soft edges', 'BEVEL')
    bevel.width = .005
    bevel.segments = 2
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=bevel.name)
    return obj

box('kansai-rear-floor', (-.13, .075, 0), (.62, .018, .39))
box('kansai-cab-floor', (.32, .170, 0), (.32, .02, .38))
box('kansai-dashboard', (.405, .270, 0), (.065, .055, .38))
box('kansai-engine-cover', (.28, .185, 0), (.25, .10, .07))
box('kansai-cab-partition', (.14, .260, 0), (.015, .36, .38))
for side, name in [(1, 'left'), (-1, 'right')]:
    box('kansai-wheel-hump-' + name, (-.285, .135, side * .16), (.20, .12, .07))
    box('kansai-seat-' + name, (.24, .195, side * .115), (.14, .05, .135))
    seat = box('kansai-seat-back-' + name, (.20, .285, side * .115), (.03, .18, .135))
    seat.rotation_euler.y = -.10
    box('kansai-headrest-' + name, (.195, .400, side * .115), (.035, .05, .08))
    # Upper door card stays above the wheel-arch cutout.
    profile = [(.176, .263), (.401, .263), (.401, .217), (.196, .218)]
    verts = [(x, -side * z, y) for z in [.187, .194] for x, y in profile]
    mesh = bpy.data.meshes.new('door-lining')
    mesh.from_pydata(verts, [], [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)])
    mesh.materials.append(interior)
    panel = bpy.data.objects.new('kansai-door-' + name + '-lining', mesh)
    bpy.context.collection.objects.link(panel)
    panel.parent = bpy.data.objects['kansai-door-' + name]

# A small steering wheel in the cab, assembled in its local plane before tilting.
bpy.ops.mesh.primitive_torus_add(major_radius=.038, minor_radius=.005, major_segments=24, minor_segments=6)
wheel = bpy.context.object
wheel.name = 'kansai-steering-wheel'
wheel.data.materials.append(interior)
wheel_parts = [wheel]
for dims in [(.067, .006, .006), (.006, .067, .006)]:
    bpy.ops.mesh.primitive_cube_add(size=1)
    spoke = bpy.context.object
    spoke.scale = dims
    spoke.data.materials.append(interior)
    wheel_parts.append(spoke)
bpy.ops.object.select_all(action='DESELECT')
for obj in wheel_parts:
    obj.select_set(True)
bpy.context.view_layer.objects.active = wheel
bpy.ops.object.join()
wheel.rotation_euler.y = 1.15
wheel.location = (.35, -.115, .31)

# Share one static interior mesh across instances instead of drawing every seat separately.
bpy.ops.object.select_all(action='DESELECT')
static_interior = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name.startswith('kansai-') and o.name not in buckets and o.parent is None]
for obj in static_interior:
    obj.select_set(True)
bpy.context.view_layer.objects.active = static_interior[0]
bpy.ops.object.join()
bpy.context.object.name = 'kansai-interior'

bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=str(output), export_format='GLB', use_selection=True,
    export_yup=True, export_texcoords=True, export_animations=False,
    export_cameras=False, export_lights=False)
print('Wrote', output)
