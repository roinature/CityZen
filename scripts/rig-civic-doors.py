"""Build the opening-door Civic from its static traffic asset.
Blender -b --python scripts/rig-civic-doors.py [-- SOURCE.glb OUTPUT.glb]
Coordinates below are in the source GLB's unit-length, Y-up frame.
"""
import bpy
import pathlib
import sys
from mathutils import Vector

root = pathlib.Path(__file__).resolve().parents[1]
paths = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
source, output = map(pathlib.Path, paths or [root / 'client/public/models/civic/civic.glb', root / 'client/public/models/civic/civic-doors.glb'])
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.gltf(filepath=str(source))
objects = [o for o in bpy.context.scene.objects if o.type == 'MESH']
materials = list(objects[0].data.materials)
# Follow the hatchback's door seams, including the window and mirror, while
# leaving the roof, windscreen, B pillars, sill and front fenders on the body.
outline = [(-.125, .073), (.190, .073), (.196, .205), (.025, .314), (-.158, .314)]

def clip(poly, normal, offset):
    inside, outside = [], []
    for i, a in enumerate(poly):
        b = poly[(i + 1) % len(poly)]
        da, db = normal.dot(a[0]) - offset, normal.dot(b[0]) - offset
        (inside if da >= -1e-9 else outside).append(a)
        if (da > 1e-9 and db < -1e-9) or (da < -1e-9 and db > 1e-9):
            t = da / (da - db)
            cut = (a[0].lerp(b[0], t), a[1].lerp(b[1], t).normalized())
            inside.append(cut)
            outside.append(cut)
    return inside, outside

buckets = {'civic-body': [], 'civic-door-left': [], 'civic-door-right': []}
for obj in objects:
    mesh = obj.data
    mesh.calc_loop_triangles()
    for tri in mesh.loop_triangles:
        poly = []
        for loop_id in tri.loops:
            p = obj.matrix_world @ mesh.vertices[mesh.loops[loop_id].vertex_index].co
            n = obj.matrix_world.to_3x3() @ mesh.corner_normals[loop_id].vector
            poly.append((Vector((p.x, p.z, -p.y)), Vector((n.x, n.z, -n.y))))
        remainder = [poly]
        for side, name in [(1, 'left'), (-1, 'right')]:
            next_remainder = []
            planes = [(Vector((0, 0, side)), .155)]
            for a, b in zip(outline, outline[1:] + outline[:1]):
                dx, dy = b[0] - a[0], b[1] - a[1]
                normal = Vector((-dy, dx, 0))
                planes.append((normal, normal.dot(Vector((*a, 0)))))
            for polygon in remainder:
                candidate = polygon
                for normal, offset in planes:
                    candidate, rest = clip(candidate, normal, offset)
                    if len(rest) >= 3:
                        next_remainder.append(rest)
                    if len(candidate) < 3:
                        break
                if len(candidate) >= 3:
                    buckets['civic-door-' + name].append((candidate, tri.material_index))
            remainder = next_remainder
        buckets['civic-body'].extend((polygon, tri.material_index) for polygon in remainder)
for obj in objects:
    bpy.data.objects.remove(obj, do_unlink=True)

for name, polygons in buckets.items():
    vertices, faces, normals, assignments = [], [], [], []
    shared = {}
    for polygon, material in polygons:
        indices = []
        for p, n in polygon:
            # Clipping repeats edge vertices. Weld identical positions/normals
            # while retaining the source's hard shading seams.
            key = tuple(round(value, 8) for value in (*p, *n))
            if key not in shared:
                shared[key] = len(vertices)
                vertices.append((p.x, -p.z, p.y))
                normals.append((n.x, -n.z, n.y))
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
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)

# A lightweight cabin replaces the interior removed by the traffic conversion.
interior = bpy.data.materials.new('civic-interior')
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

box('civic-cabin-floor', (-.045, .079, 0), (.48, .012, .35))
box('civic-dashboard', (.165, .197, 0), (.065, .045, .34))
box('civic-rear-seat', (-.215, .116, 0), (.10, .06, .32))
box('civic-rear-backrest', (-.263, .170, 0), (.025, .13, .32))
box('civic-console', (.012, .115, 0), (.17, .06, .035))
for side, name in [(1, 'left'), (-1, 'right')]:
    box('civic-seat-' + name, (-.025, .115, side * .09), (.14, .05, .125))
    seat = box('civic-seat-back-' + name, (-.094, .178, side * .09), (.03, .14, .125))
    seat.rotation_euler.y = -.12
    box('civic-headrest-' + name, (-.102, .262, side * .09), (.035, .045, .075))
    # Inner lower door card; the original opaque window remains above it.
    panel = box('civic-door-' + name + '-lining', (.025, .143, side * .182), (.294, .122, .009))
    panel.parent = bpy.data.objects['civic-door-' + name]
    # Parent at identity: all components retain their source coordinates.

# Share one static interior mesh across instances instead of drawing every seat separately.
bpy.ops.object.select_all(action='DESELECT')
static_interior = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name.startswith('civic-') and o.name not in buckets and o.parent is None]
for obj in static_interior:
    obj.select_set(True)
bpy.context.view_layer.objects.active = static_interior[0]
bpy.ops.object.join()
bpy.context.object.name = 'civic-interior'

bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=str(output), export_format='GLB', use_selection=True,
    export_yup=True, export_texcoords=False, export_animations=False,
    export_cameras=False, export_lights=False)
print('Wrote', output)
