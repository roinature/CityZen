"""Build the opening-door MINI Countryman from its static traffic asset.
Blender -b --python scripts/rig-mini-doors.py [-- SOURCE.glb OUTPUT.glb]
Coordinates below are in the source GLB's unit-length, Y-up frame.
"""
import bpy
import pathlib
import sys
from mathutils import Vector

root = pathlib.Path(__file__).resolve().parents[1]
paths = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
source, output = map(pathlib.Path, paths or [root / 'client/public/models/mini-countryman/mini-countryman.glb', root / 'client/public/models/mini-countryman/mini-countryman-doors.glb'])
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.gltf(filepath=str(source))
objects = [o for o in bpy.context.scene.objects if o.type == 'MESH']
materials = list(objects[0].data.materials)
# Follow the hatchback's door seams, including the window and mirror, while
# leaving the roof, windscreen, B pillars, sill and front fenders on the body.
front_outline = [(-.053, .090), (.177, .090), (.183, .255), (.044, .354), (-.071, .354)]
rear_outline = [(-.182, .091), (-.053, .091), (-.105, .351), (-.243, .351), (-.283, .257)]
specs = [(side, row, outline) for row, outline in [('front', front_outline), ('rear', rear_outline)] for side in [1, -1]]
def door_name(side, row):
    return 'mini-door-' + ('rear-' if row == 'rear' else '') + ('left' if side == 1 else 'right')

def clip(poly, normal, offset):
    inside, outside = [], []
    for i, a in enumerate(poly):
        b = poly[(i + 1) % len(poly)]
        da, db = normal.dot(a[0]) - offset, normal.dot(b[0]) - offset
        (inside if da >= -1e-9 else outside).append(a)
        if (da > 1e-9 and db < -1e-9) or (da < -1e-9 and db > 1e-9):
            t = da / (da - db)
            cut = (a[0].lerp(b[0], t), a[1].lerp(b[1], t).normalized(), a[2].lerp(b[2], t))
            inside.append(cut)
            outside.append(cut)
    return inside, outside

buckets = {'mini-body': [], **{door_name(side, row): [] for side, row, outline in specs}}
for obj in objects:
    mesh = obj.data
    mesh.calc_loop_triangles()
    for tri in mesh.loop_triangles:
        poly = []
        for loop_id in tri.loops:
            p = obj.matrix_world @ mesh.vertices[mesh.loops[loop_id].vertex_index].co
            n = obj.matrix_world.to_3x3() @ mesh.corner_normals[loop_id].vector
            uv = mesh.uv_layers.active.data[loop_id].uv.copy() if mesh.uv_layers.active else Vector((0, 0))
            poly.append((Vector((p.x, p.z, -p.y)), Vector((n.x, n.z, -n.y)), uv))
        remainder = [poly]
        for side, row, outline in specs:
            next_remainder = []
            planes = [(Vector((0, 0, side)), .135)]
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
                    buckets[door_name(side, row)].append((candidate, tri.material_index))
            remainder = next_remainder
        buckets['mini-body'].extend((polygon, tri.material_index) for polygon in remainder)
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
                vertices.append((p.x, -p.z, p.y))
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

# Two rows of seats and four inner door panels; retain the source texture UVs.
interior = bpy.data.materials.new('mini-interior')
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

box('mini-cabin-floor', (-.055, .075, 0), (.60, .012, .33))
box('mini-dashboard', (.20, .225, 0), (.08, .045, .33))
box('mini-console', (.03, .13, 0), (.24, .08, .04))
box('mini-rear-seat', (-.23, .105, 0), (.14, .05, .32))
box('mini-rear-backrest', (-.30, .180, 0), (.03, .16, .32))
for side, name in [(1, 'left'), (-1, 'right')]:
    box('mini-seat-' + name, (.035, .105, side * .10), (.14, .05, .125))
    seat = box('mini-seat-back-' + name, (-.035, .180, side * .10), (.03, .16, .125))
    seat.rotation_euler.y = -.12
    box('mini-headrest-' + name, (-.05, .285, side * .10), (.035, .045, .075))
    box('mini-rear-headrest-' + name, (-.305, .285, side * .10), (.035, .045, .075))
    for row, profile in [
        ('front', [(-.058, .255), (.170, .255), (.169, .098), (-.046, .098)]),
        ('rear', [(-.275, .252), (-.080, .252), (-.060, .098), (-.177, .098)]),
    ]:
        verts = [(x, -side * z, y) for z in [.171, .178] for x, y in profile]
        mesh = bpy.data.meshes.new('door-lining')
        mesh.from_pydata(verts, [], [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)])
        mesh.materials.append(interior)
        panel = bpy.data.objects.new(door_name(side, row) + '-lining', mesh)
        bpy.context.collection.objects.link(panel)
        panel.parent = bpy.data.objects[door_name(side, row)]

# Share one static interior mesh across instances instead of drawing every seat separately.
bpy.ops.object.select_all(action='DESELECT')
static_interior = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name.startswith('mini-') and o.name not in buckets and o.parent is None]
for obj in static_interior:
    obj.select_set(True)
bpy.context.view_layer.objects.active = static_interior[0]
bpy.ops.object.join()
bpy.context.object.name = 'mini-interior'

bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=str(output), export_format='GLB', use_selection=True,
    export_yup=True, export_texcoords=True, export_animations=False,
    export_cameras=False, export_lights=False)
print('Wrote', output)
