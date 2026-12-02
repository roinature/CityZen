"""blender -b --disable-autoexec -t 2 --python scripts/convert-transperth-train.py -- DOWNLOAD_FOLDER OUTPUT_FOLDER
Exports two separate, grounded, unit-length +X cab cars for Three.js.
"""
import bpy
import bmesh
import json
import pathlib
import sys
from mathutils import Vector

source, out = map(lambda p: pathlib.Path(p).resolve(), sys.argv[sys.argv.index('--')+1:])
out.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=str(next((source/'source').glob('*.fbx'))), use_anim=False)
bpy.context.view_layer.update()
# Relink the moved texture folder. Only the diffuse atlas is needed at game zoom.
image = bpy.data.images.load(str(source/'textures/exterior_dif.png'))
image.scale(1024, 1024)
image.file_format = 'JPEG'; image.filepath_raw = str(out/'exterior-1024.jpg')
bpy.context.scene.render.image_settings.quality = 88
image.save()
mat = bpy.data.materials.new('transperth-exterior'); mat.use_nodes = True
bsdf = mat.node_tree.nodes.get('Principled BSDF')
bsdf.inputs['Metallic'].default_value = 0.15; bsdf.inputs['Roughness'].default_value = 0.6
tex = mat.node_tree.nodes.new('ShaderNodeTexImage'); tex.image = image
mat.node_tree.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
window = bpy.data.materials.new('transperth-windows'); window.use_nodes = True
shader = window.node_tree.nodes.get('Principled BSDF')
shader.inputs['Base Color'].default_value = (0.025, 0.065, 0.075, 1)
shader.inputs['Metallic'].default_value = 0.2; shader.inputs['Roughness'].default_value = 0.3
cab_glass = window.copy(); cab_glass.name = 'transperth-cab-glass'
# Opaque windows suit the exterior-only LOD and avoid transparent sorting costs.
lamp = bpy.data.materials.new('transperth-cab-lamps'); lamp.use_nodes = True
shader = lamp.node_tree.nodes.get('Principled BSDF')
shader.inputs['Base Color'].default_value = (1, .95, .8, 1)
shader.inputs['Emission Color'].default_value = (1, .9, .65, 1)
shader.inputs['Emission Strength'].default_value = 0.6

all_meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
original_triangles = 0
for o in all_meshes:
    o.data.calc_loop_triangles(); original_triangles += len(o.data.loop_triangles)
report = []
for variant, body_name, sign in [('motor-cab', 'exterior', 1), ('trailer-cab', 'exterior.001', -1)]:
    body = bpy.data.objects[body_name]
    body_points = [body.matrix_world @ Vector(c) for c in body.bound_box]
    min_x = min(p.x for p in body_points); max_x = max(p.x for p in body_points)
    center_x = (min_x + max_x)/2; length = max_x-min_x
    candidates = []
    for obj in all_meshes:
        if obj.name == 'Plane' or obj.name.startswith(('interior', 'light_reverse')): continue
        if obj.name == 'gangway': continue  # Shared center connector is replaced by the game's car gap.
        points = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
        cx = sum(p.x for p in points)/8
        if (cx > 0) != (sign > 0): continue
        candidates.append(obj)
    parts = []
    for obj in candidates:
        mesh = obj.data.copy(); mesh.transform(obj.matrix_world)
        clone = bpy.data.objects.new(variant+'-'+obj.name, mesh)
        bpy.context.scene.collection.objects.link(clone)
        clone.data.materials.clear()
        kind = 'windows' if obj.name.startswith(('window','door_window')) else 'cab-lamps' if obj.name.startswith('light_forward') else 'exterior'
        clone.data.materials.append({'exterior':mat,'windows':window,'cab-lamps':lamp}[kind])
        for poly in clone.data.polygons: poly.material_index = 0
        for attr in list(mesh.color_attributes): mesh.color_attributes.remove(attr)
        for vertex in mesh.vertices:
            v = vertex.co
            # Preserve real proportions in the asset; fit the miniature rail gauge at runtime.
            vertex.co = Vector(((v.x-center_x)*sign/length, v.y*sign/length, v.z/length))
        mesh.calc_loop_triangles(); count = len(mesh.loop_triangles)
        target = 1100 if obj.name.startswith('bogie') else 700 if obj.name.startswith('pantograph_base') else 250 if obj.name.startswith('wheel') else count
        if count > target:
            bpy.ops.object.select_all(action='DESELECT');clone.select_set(True);bpy.context.view_layer.objects.active = clone
            modifier = clone.modifiers.new('Browser LOD', 'DECIMATE'); modifier.ratio = target/count
            bpy.ops.object.modifier_apply(modifier=modifier.name)
        if kind == 'windows' and obj.name.startswith('window'):
            # Cab windscreens should stay dark at night; only passenger windows glow.
            cab_mesh = clone.data.copy()
            cab_obj = bpy.data.objects.new(variant+'-cab-glass', cab_mesh)
            bpy.context.scene.collection.objects.link(cab_obj)
            for data, remove_cab in [(clone.data, True), (cab_mesh, False)]:
                bm = bmesh.new(); bm.from_mesh(data); bm.normal_update()
                faces = [face for face in bm.faces if (abs(face.normal.x) > 0.5) == remove_cab]
                bmesh.ops.delete(bm, geom=faces, context='FACES')
                bm.to_mesh(data); bm.free(); data.update()
            cab_mesh.materials.clear(); cab_mesh.materials.append(cab_glass)
            parts.append((cab_obj, 'cab-glass'))
        clone.data.validate(clean_customdata=True); clone.data.update()
        parts.append((clone, kind))
    # Merge by material: three draw calls per carriage, shared atlas across all exterior parts.
    merged = []
    for kind in ['exterior','windows','cab-lamps','cab-glass']:
        objects = [obj for obj,k in parts if k == kind]
        if not objects: continue
        bpy.ops.object.select_all(action='DESELECT')
        for obj in objects: obj.select_set(True)
        bpy.context.view_layer.objects.active=objects[0]
        if len(objects) > 1: bpy.ops.object.join()
        obj=bpy.context.object; obj.name='transperth-'+kind
        obj.data.validate(clean_customdata=True); obj.data.update()
        merged.append(obj)
    # The wheels use animation-ready transforms in the source. Ground the actual exported geometry.
    low = min(v.co.z for obj in merged for v in obj.data.vertices)
    for obj in merged:
        for vertex in obj.data.vertices: vertex.co.z -= low
    bpy.ops.object.select_all(action='DESELECT')
    for obj in merged: obj.select_set(True)
    filepath=out/(variant+'.glb')
    bpy.ops.export_scene.gltf(filepath=str(filepath),export_format='GLB',use_selection=True,
        export_yup=True,export_animations=False,export_cameras=False,export_lights=False,
        export_image_format='JPEG',export_jpeg_quality=88)
    triangles=0
    for obj in merged: obj.data.calc_loop_triangles();triangles+=len(obj.data.loop_triangles)
    report.append(dict(file=filepath.name,triangles=triangles,bytes=filepath.stat().st_size))
    for obj in merged: bpy.data.objects.remove(obj,do_unlink=True)
(out/'manifest.json').write_text(json.dumps(dict(author='JoTrain',
    source='https://sketchfab.com/3d-models/transperth-a-series-90s-electric-passenger-train-2be42ce40ccd4fc0bfcf1eee2fa0ce43',
    license='CC-BY-4.0',originalTriangles=original_triangles,
    coordinates='Y-up; cab nose +X; length 1; wheel bottoms Y=0; centered X/Z',
    modifications='Removed interiors, source animation and credit plane; relinked and resized diffuse atlas to 1024px JPEG; rebuilt opaque PBR passenger windows, dark cab glass and cab lamps; decimated bogies, wheels and pantograph base; merged by material; baked transforms; separated cab cars; exported GLB.',
    cars=report),indent=2)+'\n')
print('TRAIN_EXPORT',json.dumps(report))
