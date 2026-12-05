"""Blender -b --python scripts/convert-kansai-spirit.py -- SOURCE_DIR OUTPUT_DIR.
Convert the supplied FBX without modifying it; unit length, +X forward, Y-up.
"""
import bpy
import bmesh
import json
import pathlib
import sys
from mathutils import Vector

source, out = [pathlib.Path(p).resolve() for p in sys.argv[sys.argv.index('--') + 1:]]
out.mkdir(parents=True, exist_ok=True)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.fbx(filepath=str(source / 'source/kansai_spirit(final v1).fbx'))
objects = [o for o in bpy.context.scene.objects if o.type == 'MESH']
original = 0
materials = {}
for name in ('body_one', 'body_two', 'exterior_details', 'glass', 'wheels_and_bottom', 'roof_and_floor'):
    mat = bpy.data.materials.new('kansai-' + name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Roughness'].default_value = .42
    if name == 'glass':
        shader.inputs['Base Color'].default_value = (.025, .05, .075, 1)
        shader.inputs['Metallic'].default_value = .15
        shader.inputs['Roughness'].default_value = .2
    else:
        image = bpy.data.images.load(str(source / f'textures/{name}_mat_BaseColor.jpeg'))
        width, height = image.size
        factor = min(1, 512 / max(width, height))
        image.scale(max(1, int(width * factor)), max(1, int(height * factor)))
        filename = out / f'{name}.jpg'
        image.filepath_raw = str(filename)
        image.file_format = 'JPEG'
        image.save()
        bpy.data.images.remove(image)
        image = bpy.data.images.load(str(filename))
        tex = mat.node_tree.nodes.new('ShaderNodeTexImage')
        tex.image = image
        mat.node_tree.links.new(tex.outputs['Color'], shader.inputs['Base Color'])
        if name.startswith('body_'):
            shader.inputs['Metallic'].default_value = .25
            shader.inputs['Coat Weight'].default_value = .3
    materials[name + '_mat'] = mat

for obj in objects:
    mesh = obj.data
    mesh.calc_loop_triangles()
    original += len(mesh.loop_triangles)
    # Drop cabin faces hidden behind opaque glass, retaining exterior and doors.
    interior = {i for i, m in enumerate(mesh.materials) if m.name == 'interior_mat'}
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index in interior], context='FACES')
    bm.to_mesh(mesh)
    bm.free()
    mesh.transform(obj.matrix_world)
    obj.parent = None
    obj.matrix_world.identity()
    for slot in obj.material_slots:
        slot.material = materials.get(slot.material.name, materials['exterior_details_mat'])
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    mesh.calc_loop_triangles()
    count = len(mesh.loop_triangles)
    budget = 12000 if obj.name == 'main_details' else 1800 if 'wheel' in obj.name else 1600
    if count > budget:
        mod = obj.modifiers.new('Traffic geometry budget', 'DECIMATE')
        mod.ratio = budget / count
        bpy.ops.object.modifier_apply(modifier=mod.name)
    for attr in list(obj.data.color_attributes):
        obj.data.color_attributes.remove(attr)
    for uv in list(obj.data.uv_layers)[1:]:
        obj.data.uv_layers.remove(uv)

bpy.ops.object.select_all(action='DESELECT')
for obj in objects:
    obj.select_set(True)
bpy.context.view_layer.objects.active = objects[0]
bpy.ops.object.join()
car = bpy.context.object
# Source front is -Y; rotate +90 degrees about Z to point along +X.
for vertex in car.data.vertices:
    vertex.co.x, vertex.co.y = -vertex.co.y, vertex.co.x
lo = Vector([min(v.co[i] for v in car.data.vertices) for i in range(3)])
hi = Vector([max(v.co[i] for v in car.data.vertices) for i in range(3)])
length = hi.x - lo.x
pivot = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))
for vertex in car.data.vertices:
    vertex.co = (vertex.co - pivot) / length
car.name = 'kansai-spirit-30-tdi'
car.data.validate()
car.data.update()
file = out / 'kansai-spirit.glb'
bpy.ops.export_scene.gltf(filepath=str(file), export_format='GLB', use_selection=True,
                          export_yup=True, export_animations=False, export_cameras=False,
                          export_lights=False, export_apply=True)
car.data.calc_loop_triangles()
report = dict(sourceTriangles=original, triangles=len(car.data.loop_triangles), bytes=file.stat().st_size,
              dimensionsXYZ=[1, (hi.z-lo.z)/length, (hi.y-lo.y)/length], axis='Y-up, +X nose, grounded',
              license='Not included in supplied folder; author and redistribution terms unverified',
              notes='Interior faces removed, geometry simplified, embedded diffuse textures capped at 512px; opaque glass; static wheels and doors.')
(out / 'manifest.json').write_text(json.dumps(report, indent=2) + '\n')
for filename in out.glob('*.jpg'):
    filename.unlink()
print('KANSAI', json.dumps(report))
