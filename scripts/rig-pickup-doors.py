"""Build the opening-door Chevrolet pickup from its static traffic asset.
Blender -b --python-exit-code 1 --python scripts/rig-pickup-doors.py [-- SOURCE.glb OUTPUT.glb]
Coordinates below are in the source GLB's unit-length, Y-up frame.
"""
import bpy
import math
import pathlib
import sys
from mathutils import Vector
from mathutils.geometry import convex_hull_2d

root = pathlib.Path(__file__).resolve().parents[1]
paths = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
source, output = map(pathlib.Path, paths or [root / 'client/public/models/chevrolet-pickup/pickup.glb', root / 'client/public/models/chevrolet-pickup/pickup-doors.glb'])
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.gltf(filepath=str(source))
objects = [o for o in bpy.context.scene.objects if o.type == 'MESH']
materials = list(objects[0].data.materials)
# Follow all four crew-cab door seams, leaving the B pillars, bed and fenders fixed.
front_outline = [(.038, .086), (.220, .086), (.231, .218), (.231, .235), (.153, .286), (.106, .305), (.034, .310)]
rear_outline = [(-.072, .086), (.034, .086), (.022, .309), (-.092, .309), (-.097, .219), (-.091, .120)]
specs = [(side, row, outline) for row, outline in [('front', front_outline), ('rear', rear_outline)] for side in [1, -1]]
has_uv = any(obj.data.uv_layers.active for obj in objects)

def door_name(side, row):
    return 'pickup-door-' + ('rear-' if row == 'rear' else '') + ('left' if side == 1 else 'right')


# Project the actual side panes into convex window apertures. The legacy model
# has opaque trim sheets behind the glass; only their covered portions become glass.
glass_index = next(i for i, material in enumerate(materials) if material.name == 'pickup-glass')
trim_index = next(i for i, material in enumerate(materials) if material.name == 'pickup-trim')
window_points = {}
for obj in objects:
    mesh = obj.data
    mesh.calc_loop_triangles()
    for tri in mesh.loop_triangles:
        if mesh.materials[tri.material_index].name != 'pickup-glass':
            continue
        points = []
        for vertex in tri.vertices:
            p = obj.matrix_world @ mesh.vertices[vertex].co
            points.append(Vector((p.x, p.z, -p.y)))
        normal = (points[1]-points[0]).cross(points[2]-points[0]).normalized()
        center = sum(points, Vector()) / 3
        if abs(normal.z) < .7 or abs(center.z) < .110 or not (-.110 < center.x < .245):
            continue
        key = (1 if center.z > 0 else -1, 'front' if center.x > .033 else 'rear')
        window_points.setdefault(key, []).extend(points)
window_hulls = []
for (side, row), points in window_points.items():
    projected = [Vector((p.x, p.y)) for p in points]
    hull = convex_hull_2d(projected)
    outline = [projected[i] if isinstance(i, int) else i for i in hull]
    signed = sum(a.x*b.y-b.x*a.y for a,b in zip(outline, outline[1:]+outline[:1]))
    if signed < 0:
        outline.reverse()
    window_hulls.append((side, outline, max(abs(p.z) for p in points) + .0001))
window_backings = 0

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


def split_window_backing(poly, material):
    global window_backings
    if material != trim_index:
        return [(poly, material)]
    normal = (Vector(poly[1][0])-Vector(poly[0][0])).cross(Vector(poly[2][0])-Vector(poly[0][0])).normalized()
    if abs(normal.z) < .7:
        return [(poly, material)]
    remainder, windows = [poly], []
    for side, outline, depth in window_hulls:
        planes = [((0, 0, side), .110), ((0, 0, -side), -depth)]
        for a, b in zip(outline, outline[1:]+outline[:1]):
            dx, dy = b.x-a.x, b.y-a.y
            length = math.hypot(dx, dy)
            normal = (-dy/length, dx/length, 0)
            planes.append((normal, normal[0]*a.x + normal[1]*a.y))
        next_remainder = []
        for polygon in remainder:
            candidate = polygon
            for normal, offset in planes:
                candidate, rest = clip(candidate, normal, offset)
                if len(rest) >= 3:
                    next_remainder.append(rest)
                if len(candidate) < 3:
                    break
            if len(candidate) >= 3:
                windows.append((candidate, glass_index))
                window_backings += 1
        remainder = next_remainder
    return [(polygon, material) for polygon in remainder] + windows


def triangle_area(a, b, c):
    u = [b[k] - a[k] for k in range(3)]
    v = [c[k] - a[k] for k in range(3)]
    cross = [u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0]]
    return math.sqrt(sum(value*value for value in cross)) / 2

# Keep clipping positions in Python float64 through repeated cab-door cuts;
# round to mesh floats only when writing the completed pieces.
source_areas = {}
buckets = {'pickup-body': [], **{door_name(side, row): [] for side, row, outline in specs}}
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
        for poly, material in split_window_backing(poly, tri.material_index):
            area = sum(triangle_area(poly[0][0], poly[i][0], poly[i+1][0]) for i in range(1, len(poly)-1))
            source_areas[material] = source_areas.get(material, 0) + area
            # Leave geometry outside the cab untouched, avoiding needless subdivision.
            if max(p[0] for p, n, uv in poly) < -.097 or min(p[0] for p, n, uv in poly) > .231 or max(p[1] for p, n, uv in poly) < .086 or min(p[1] for p, n, uv in poly) > .310:
                buckets['pickup-body'].append((poly, material))
                continue
            remainder = [poly]
            for side, row, outline in specs:
                next_remainder = []
                planes = [((0, 0, side), .112)]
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
                        buckets[door_name(side, row)].append((candidate, material))
                remainder = next_remainder
            buckets['pickup-body'].extend((polygon, material) for polygon in remainder)
split_areas = {}
for polygons in buckets.values():
    for poly, material in polygons:
        area = sum(triangle_area(poly[0][0], poly[i][0], poly[i+1][0]) for i in range(1, len(poly)-1))
        split_areas[material] = split_areas.get(material, 0) + area
max_error = max(abs(split_areas[i] - area) / area for i, area in source_areas.items())
assert max_error < 1e-8, f'Door splitting changed a source surface: {max_error}'
print('Maximum source surface-area error:', max_error)
print('Opaque window backing faces assigned to glass:', window_backings)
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
    if has_uv:
        uv_layer = mesh.uv_layers.new(name='UVMap')
        for loop in mesh.loops:
            uv_layer.data[loop.index].uv = uvs[loop.vertex_index]
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)

# A two-row crew-cab interior behind the original painted body, glass and chrome.
interior = bpy.data.materials.new('pickup-interior')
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

box('pickup-cabin-floor', (.075, .065, 0), (.31, .012, .285))
box('pickup-dashboard', (.27, .180, 0), (.07, .045, .285))
box('pickup-console', (.16, .100, 0), (.15, .06, .035))
box('pickup-rear-seat', (-.030, .087, 0), (.10, .04, .26))
box('pickup-rear-backrest', (-.080, .180, 0), (.025, .15, .26))
for side, name in [(1, 'left'), (-1, 'right')]:
    box('pickup-seat-' + name, (.14, .075, side * .080), (.12, .04, .11))
    seat = box('pickup-seat-back-' + name, (.090, .170, side * .080), (.025, .16, .11))
    seat.rotation_euler.y = -.30
    box('pickup-headrest-' + name, (.060, .270, side * .080), (.030, .04, .070))
    box('pickup-rear-headrest-' + name, (-.080, .275, side * .080), (.030, .035, .070))
    for row, profile in [
        ('front', [(.041, .207), (.221, .207), (.213, .095), (.043, .095)]),
        ('rear', [(-.085, .208), (.026, .208), (.026, .095), (-.068, .095)]),
    ]:
        verts = [(x, -side * z, y) for z in [.125, .132] for x, y in profile]
        mesh = bpy.data.meshes.new('door-lining')
        mesh.from_pydata(verts, [], [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)])
        mesh.materials.append(interior)
        panel = bpy.data.objects.new(door_name(side, row) + '-lining', mesh)
        bpy.context.collection.objects.link(panel)
        panel.parent = bpy.data.objects[door_name(side, row)]

# A small steering wheel in the cab, assembled in its local plane before tilting.
bpy.ops.mesh.primitive_torus_add(major_radius=.038, minor_radius=.005, major_segments=24, minor_segments=6)
wheel = bpy.context.object
wheel.name = 'pickup-steering-wheel'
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
wheel.location = (.215, -.080, .170)

# Share one static interior mesh across instances instead of drawing every seat separately.
bpy.ops.object.select_all(action='DESELECT')
static_interior = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name.startswith('pickup-') and o.name not in buckets and o.parent is None]
for obj in static_interior:
    obj.select_set(True)
bpy.context.view_layer.objects.active = static_interior[0]
bpy.ops.object.join()
bpy.context.object.name = 'pickup-interior'

bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=str(output), export_format='GLB', use_selection=True,
    export_yup=True, export_texcoords=has_uv, export_animations=False,
    export_cameras=False, export_lights=False)
print('Wrote', output)
