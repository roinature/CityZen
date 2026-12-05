"""Blender -b --python scripts/convert-cargo-ship.py -- SOURCE_DIR OUTPUT_DIR.
Convert Cargo Ship 09 Variant B to a textured unit-length GLB, +X bow, Y-up.
"""
import bpy
import json
import pathlib
import sys
import tempfile
import zipfile
from mathutils import Vector

source, out = [pathlib.Path(p).resolve() for p in sys.argv[sys.argv.index('--') + 1:]]
out.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory(prefix='cityzen-cargo-') as temp:
    with zipfile.ZipFile(source / 'source/Cargo Ship 09b.zip') as archive:
        archive.extractall(temp)
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    bpy.ops.wm.obj_import(filepath=str(pathlib.Path(temp) / 'Cargo Ship 09b/Caego Ship 09b.obj'))
    objects = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    for obj in objects:
        obj.data.transform(obj.matrix_world)
        obj.matrix_world.identity()
        obj.data.calc_loop_triangles()
    original = sum(len(o.data.loop_triangles) for o in objects)
    lo = Vector([min(v.co[i] for o in objects for v in o.data.vertices) for i in range(3)])
    hi = Vector([max(v.co[i] for o in objects for v in o.data.vertices) for i in range(3)])
    length = hi.x - lo.x
    center = (lo + hi) / 2
    for obj in objects:
        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        count = len(obj.data.loop_triangles)
        budget = max(96, int(count * 42000 / original))
        # Low polygon hull/deck panels must stay intact; only reduce dense details.
        if count > 300 and max(obj.dimensions) < 8:
            modifier = obj.modifiers.new('Triangulate detail', 'TRIANGULATE')
            bpy.ops.object.modifier_apply(modifier=modifier.name)
            modifier = obj.modifiers.new('Maritime geometry budget', 'DECIMATE')
            modifier.ratio = budget / count
            bpy.ops.object.modifier_apply(modifier=modifier.name)
        # Source bow is -X. Leave freeboard above the submerged lower hull.
        for v in obj.data.vertices:
            v.co = Vector((-(v.co.x-center.x), -(v.co.y-center.y), v.co.z + length*.035)) / length
    for material in bpy.data.materials:
        if not material.use_nodes:
            continue
        shader = material.node_tree.nodes.get('Principled BSDF')
        if shader:
            shader.inputs['Roughness'].default_value = .72
            shader.inputs['Alpha'].default_value = 1
            shader.inputs['Metallic'].default_value = .05
            for link in list(shader.inputs['Alpha'].links):
                material.node_tree.links.remove(link)
        material.use_backface_culling = False
    for image in list(bpy.data.images):
        if image.source != 'FILE':
            continue
        width, height = image.size
        factor = min(1, 512 / max(width, height))
        image.scale(max(1, round(width*factor)), max(1, round(height*factor)))
        image.filepath_raw = str(pathlib.Path(temp) / (image.name + '.jpg'))
        image.file_format = 'JPEG'
        image.save()
        replacement = bpy.data.images.load(image.filepath_raw, check_existing=False)
        image.user_remap(replacement)
        bpy.data.images.remove(image)
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    ship = bpy.context.object
    ship.name = 'cargo-ship-09-variant-b'
    ship.data.validate()
    file = out / 'cargo-ship.glb'
    bpy.ops.export_scene.gltf(filepath=str(file), export_format='GLB', use_selection=True,
        export_yup=True, export_animations=False, export_cameras=False, export_lights=False,
        export_apply=True, export_image_format='JPEG', export_jpeg_quality=80)
    ship.data.calc_loop_triangles()
    report = dict(sourceTriangles=original, triangles=len(ship.data.loop_triangles), bytes=file.stat().st_size,
        dimensionsXYZ=[1, (hi.z-lo.z)/length, (hi.y-lo.y)/length],
        axis='Y-up, +X bow, waterline Y=0',
        license='No author or license metadata supplied; redistribution terms unverified',
        notes='Geometry simplified, meshes joined by material, embedded textures capped at 512px, opaque materials.')
    (out / 'manifest.json').write_text(json.dumps(report, indent=2) + '\n')
    print('CARGO', json.dumps(report), flush=True)
