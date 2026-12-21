"""Build the opening-door Cheetah from its static traffic asset.
Blender -b --python scripts/rig-cheetah-doors.py [-- SOURCE.glb OUTPUT.glb]
Coordinates below are in the source GLB's unit-length, Y-up frame.
"""
import bpy
import pathlib
import sys
from mathutils import Vector

root = pathlib.Path(__file__).resolve().parents[1]
paths = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
source, output = map(pathlib.Path, paths or [root / 'client/public/models/cheetah/cheetah.glb', root / 'client/public/models/cheetah/cheetah-doors.glb'])
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.gltf(filepath=str(source))
objects = [o for o in bpy.context.scene.objects if o.type == 'MESH']
materials = list(objects[0].data.materials)
# Follow the hatchback's door seams, including the window and mirror, while
# leaving the roof, windscreen, B pillars, sill and front fenders on the body.
outline = [(-.009, .084), (.164, .084), (.210, .171), (.055, .232), (-.072, .232), (-.080, .165)]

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

buckets = {'cheetah-body': [], 'cheetah-door-left': [], 'cheetah-door-right': []}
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
        for side, name in [(1, 'left'), (-1, 'right')]:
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
                    buckets['cheetah-door-' + name].append((candidate, tri.material_index))
            remainder = next_remainder
        buckets['cheetah-body'].extend((polygon, tri.material_index) for polygon in remainder)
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

# A low two-seat cabin fits below the supercar roof; preserve all original texture UVs.
interior = bpy.data.materials.new('cheetah-interior')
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

box('cheetah-cabin-floor', (-.055, .022, 0), (.38, .012, .31))
box('cheetah-dashboard', (.105, .125, 0), (.08, .045, .31))
box('cheetah-console', (-.015, .06, 0), (.18, .07, .035))
for side, name in [(1, 'left'), (-1, 'right')]:
    box('cheetah-seat-' + name, (.10, .040, side * .10), (.15, .035, .115))
    seat = box('cheetah-seat-back-' + name, (.005, .103, side * .10), (.03, .16, .115))
    seat.rotation_euler.y = -.75
    box('cheetah-headrest-' + name, (-.065, .166, side * .10), (.035, .04, .07))
    # Lower door card follows the lower panel; the source window and mirror move with it.
    profile = [(-.073, .163), (.197, .163), (.158, .091), (-.006, .091)]
    verts = [(x, -side * z, y) for z in [.173, .179] for x, y in profile]
    mesh = bpy.data.meshes.new('door-lining')
    mesh.from_pydata(verts, [], [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)])
    mesh.materials.append(interior)
    panel = bpy.data.objects.new('cheetah-door-' + name + '-lining', mesh)
    bpy.context.collection.objects.link(panel)
    panel.parent = bpy.data.objects['cheetah-door-' + name]

# Share one static interior mesh across instances instead of drawing every seat separately.
bpy.ops.object.select_all(action='DESELECT')
static_interior = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name.startswith('cheetah-') and o.name not in buckets and o.parent is None]
for obj in static_interior:
    obj.select_set(True)
bpy.context.view_layer.objects.active = static_interior[0]
bpy.ops.object.join()
bpy.context.object.name = 'cheetah-interior'

bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=str(output), export_format='GLB', use_selection=True,
    export_yup=True, export_texcoords=True, export_animations=False,
    export_cameras=False, export_lights=False)
print('Wrote', output)
