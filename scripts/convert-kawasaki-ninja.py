"""Blender -b --python scripts/convert-kawasaki-ninja.py -- SOURCE.glb OUTPUT_DIR.
Normalizes the motorcycle, applies a green/black finish and adds a seated rider.
"""
import bpy
import json
import pathlib
import sys
import runpy
from mathutils import Vector

source, out = [pathlib.Path(p).resolve() for p in sys.argv[sys.argv.index('--') + 1:]]
out.mkdir(parents=True, exist_ok=True)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.gltf(filepath=str(source))
objects = [o for o in bpy.context.scene.objects if o.type == 'MESH']
original = 0
for obj in objects:
    obj.data.calc_loop_triangles()
    original += len(obj.data.loop_triangles)
    obj.data.transform(obj.matrix_world)
    obj.parent = None
    obj.matrix_world.identity()
    # The supplied GLB contains Z-up geometry despite the glTF Y-up convention.
    # Source nose is -Y: map it to +X in Blender, keeping Z as height.
    for vertex in obj.data.vertices:
        vertex.co = Vector((-vertex.co.z, -vertex.co.x, -vertex.co.y))
bpy.ops.object.select_all(action='DESELECT')
for obj in objects:
    obj.select_set(True)
bpy.context.view_layer.objects.active = objects[0]
bpy.ops.object.join()
bike = bpy.context.object
lo = Vector([min(v.co[i] for v in bike.data.vertices) for i in range(3)])
hi = Vector([max(v.co[i] for v in bike.data.vertices) for i in range(3)])
length = hi.x - lo.x
pivot = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))
for vertex in bike.data.vertices:
    vertex.co = (vertex.co - pivot) / length
# Source consists of fragmented, unindexed triangles. Weld before simplification.
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.remove_doubles(threshold=.00001)
bpy.ops.object.mode_set(mode='OBJECT')
bike.data.calc_loop_triangles()
modifier = bike.modifiers.new('Traffic triangle budget', 'DECIMATE')
modifier.ratio = min(1, 22000 / len(bike.data.loop_triangles))
bpy.ops.object.modifier_apply(modifier=modifier.name)
for face in bike.data.polygons:
    face.use_smooth = True
bike.name = 'kawasaki-ninja-zx10r-2007'
bike.data.validate()
bike.data.update()
objects = runpy.run_path(str(pathlib.Path(__file__).with_name('kawasaki-finish.py')))['finish'](bike)
bpy.ops.object.select_all(action='DESELECT')
for obj in objects:
    obj.select_set(True)
file = out / 'kawasaki-ninja.glb'
bpy.ops.export_scene.gltf(filepath=str(file), export_format='GLB', use_selection=True,
                          export_yup=True, export_animations=False, export_cameras=False,
                          export_lights=False)
bike.data.calc_loop_triangles()
report = dict(source=source.name, sourceTriangles=original,
              triangles=len(bike.data.loop_triangles), bytes=file.stat().st_size,
              dimensionsXYZ=[1, max(v.co.z for v in bike.data.vertices), (hi.y-lo.y)/length],
              axis='Y-up, +X nose, grounded',
              notes='Green fairings, black tires/saddle, alloy frame, smoked windshield; posed rider with leather suit, helmet, visor, gloves and boots; static wheels.',
              license='No author or license supplied in GLB asset metadata; redistribution terms unverified.')
(out / 'manifest.json').write_text(json.dumps(report, indent=2) + '\n')
print('KAWASAKI', json.dumps(report), flush=True)
