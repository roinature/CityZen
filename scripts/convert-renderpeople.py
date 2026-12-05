"""Blender -b --python scripts/convert-renderpeople.py -- EXTRACTED_ROOT OUTPUT_DIR.
Convert user-supplied Renderpeople FBX files to compact animated GLBs.
"""
import bpy, json, pathlib, sys
source, out = [pathlib.Path(p).resolve() for p in sys.argv[sys.argv.index('--') + 1:]]
out.mkdir(parents=True, exist_ok=True)
results = []
for name, motion in [('nathan', 'walking'), ('sophia', 'idling'), ('manuel', 'dancing')]:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    folder = next(source.glob(f'rp_{name}_*_FBX'))
    fbx = next(folder.glob('*.fbx'))
    bpy.ops.import_scene.fbx(filepath=str(fbx))
    scene = bpy.context.scene
    action = next(iter(bpy.data.actions))
    scene.frame_start, scene.frame_end = [int(v) for v in action.frame_range]
    # Frame 1 in these files is the reference T-pose, not part of the performance.
    scene.frame_start += 1
    scene.frame_set(scene.frame_start)
    image = bpy.data.images.load(str(next((folder / 'tex').glob('*_dif.jpg'))))
    image.scale(1024, 1024)
    image.filepath_raw = str(out / f'{name}-diffuse.jpg')
    image.file_format = 'JPEG'; image.save()
    bpy.data.images.remove(image)
    image = bpy.data.images.load(str(out / f'{name}-diffuse.jpg'))
    material = bpy.data.materials.new(f'renderpeople-{name}')
    material.use_nodes = True
    shader = material.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Roughness'].default_value = .85
    tex = material.node_tree.nodes.new('ShaderNodeTexImage'); tex.image = image
    material.node_tree.links.new(tex.outputs['Color'], shader.inputs['Base Color'])
    original = 0
    for obj in list(scene.objects):
        if obj.type != 'MESH': continue
        obj.data.calc_loop_triangles(); original += len(obj.data.loop_triangles)
        bpy.context.view_layer.objects.active = obj
        # Keep the armature modifier and vertex weights for the original performance.
        mod = obj.modifiers.new('City NPC geometry budget', 'DECIMATE')
        mod.ratio = min(1, 2400 / len(obj.data.loop_triangles))
        bpy.ops.object.modifier_apply(modifier=mod.name)
        obj.data.materials.clear(); obj.data.materials.append(material)
        for attr in list(obj.data.color_attributes): obj.data.color_attributes.remove(attr)
    # Root motion is deliberately retained in the source clip; the game recentres each pose.
    file = out / f'{name}.glb'
    bpy.ops.export_scene.gltf(filepath=str(file), export_format='GLB', export_yup=True,
        export_animations=True, export_animation_mode='ACTIVE_ACTIONS',
        export_force_sampling=True, export_frame_range=True, export_frame_step=2,
        export_cameras=False, export_lights=False)
    tris = sum(len(o.data.loop_triangles) for o in scene.objects if o.type == 'MESH')
    results.append(dict(name=name, motion=motion, source=fbx.name, originalTriangles=original,
        triangles=tris, frames=[scene.frame_start, scene.frame_end], bytes=file.stat().st_size))
    (out / f'{name}-diffuse.jpg').unlink() # The GLB embeds this texture.
    print('CONVERTED', results[-1], flush=True)
(out / 'validation.json').write_text(json.dumps(results, indent=2) + '\n')
