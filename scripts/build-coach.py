"""Builds the two-horse coach of the Medieval Europe and Wild West packs, one finish for each.

Run npm run dlc:coach-models. The source (client/assets-src/livestock/medieval wagonFBX.fbx, not in Git) came without
its textures, so every part is painted in vertex colours by its material. The result is a single mesh, so a coach costs
one draw call; it faces +X with its wheels and hooves on Y=0, in metres.

Blender -b --python scripts/build-coach.py -- [--source directory] [--preview directory]
"""
import pathlib
import sys

import bpy
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def option(name, default=None):
    return args[args.index(name) + 1] if name in args else default


SOURCE = pathlib.Path(option('--source', ROOT / 'client/assets-src/livestock'))
FINISHES = {
    'dlc/medieval-europe/models/travelling-coach.glb': dict(
        panel='#7a2a26', roof='#3b2c24', wood='#6d4a2f', door='#8f3a2c', trim='#b8913f', tyre='#3d3a38',
        coats=('#8a5534', '#d9d0c2'), manes=('#2a1f1a', '#a89f92')),
    'dlc/wild-west/models/overland-coach.glb': dict(
        panel='#2f5a4a', roof='#4a3b2e', wood='#c08a35', door='#3c6f5b', trim='#d6a545', tyre='#3d3a38',
        coats=('#6b3f28', '#a4683c'), manes=('#1f1815', '#3a261b')),
}
# How much of each part's detail to keep.
KEEP = {'horse1': 0.20, 'horse2': 0.20, 'HORSZ.003': 0.07, 'HORSZ.006': 0.07, 'HORSZ.004': 0.3, 'HORSZ.005': 0.3, 'wagon': 0.42}


def srgb(value):
    c = np.array([int(value[i:i + 2], 16) for i in (1, 3, 5)]) / 255
    return tuple(np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)) + (1.0,)


def colour(part, material, centre, look):
    """A face's colour. The centre is in the source's axes: Z up, the horses towards -Y, the coach about x = -0.97."""
    if part.startswith('horse'):
        which = int(part[-1]) - 1
        if material in ('Material #34', 'Material #31'):
            return look['manes'][which]
        if material != 'Material #33' or centre.z < 0.12:
            return '#241d1a'
        return look['coats'][which]
    if part != 'wagon':
        return '#2f211a'  # harness, bridles and reins
    if material == 'Default':
        wheel = abs(centre.x + 0.965) > 0.80 and centre.z < 1.7
        if wheel or centre.z < 0.95 or centre.y < 1.9:
            return look['wood']
        return look['roof'] if centre.z > 2.22 else look['panel']
    return {
        'Rusty Metal': look['tyre'] if centre.z < 1.65 and abs(centre.x + 0.965) > 0.80 else look['trim'],
        'Walnut': look['door'], 'Leather_01': '#5a3d29', 'Leather_03': '#4a2a20', 'Material.005': '#1d2529',
        'Weathered Metal Gloss': '#d8c79c', 'Material.014': look['trim'],
    }.get(material, '#4a4744')


for target, look in FINISHES.items():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(next(SOURCE.rglob('medieval wagonFBX.fbx'))))
    parts = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    for part in parts:
        bpy.ops.object.select_all(action='DESELECT')
        part.select_set(True)
        bpy.context.view_layer.objects.active = part
        bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
        bpy.ops.object.make_single_user(object=True, obdata=True)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        mesh = part.data
        if mesh.has_custom_normals:
            bpy.ops.mesh.customdata_custom_splitnormals_clear()
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.mesh.remove_doubles(threshold=1e-4)
        bpy.ops.mesh.normals_make_consistent(inside=False)
        bpy.ops.mesh.quads_convert_to_tris()
        bpy.ops.object.mode_set(mode='OBJECT')
        simplify = part.modifiers.new('simplify', 'DECIMATE')
        simplify.ratio = KEEP.get(part.name, 0.3)
        bpy.ops.object.modifier_apply(modifier='simplify')
        print(part.name, len(mesh.polygons), 'triangles')
        if part.name == 'wagon':
            bpy.ops.object.shade_smooth_by_angle(angle=0.6)
        else:
            bpy.ops.object.shade_smooth()
        while mesh.uv_layers:
            mesh.uv_layers.remove(mesh.uv_layers[0])
        while mesh.color_attributes:
            mesh.color_attributes.remove(mesh.color_attributes[0])
        layer = mesh.color_attributes.new('Color', 'BYTE_COLOR', 'CORNER')
        for face in mesh.polygons:
            material = mesh.materials[face.material_index].name
            shade = srgb(colour(part.name, material, face.center, look))
            for corner in face.loop_indices:
                layer.data[corner].color = shade
        mesh.materials.clear()
    bpy.ops.object.select_all(action='DESELECT')
    for part in parts:
        part.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    coach = bpy.context.view_layer.objects.active
    mesh = coach.data
    co = np.zeros(len(mesh.vertices) * 3)
    mesh.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    # Forward was -Y and is now +X; the coach's left stays its left.
    turned = np.column_stack([-co[:, 1], co[:, 0], co[:, 2]])
    turned -= [(turned[:, 0].max() + turned[:, 0].min()) / 2, (turned[:, 1].max() + turned[:, 1].min()) / 2, turned[:, 2].min()]
    mesh.vertices.foreach_set('co', turned.ravel())
    mesh.update()
    mesh.validate()
    material = bpy.data.materials.new('coach')
    material.use_nodes = True
    shader = material.node_tree.nodes['Principled BSDF']
    shader.inputs['Roughness'].default_value = 0.8
    node = material.node_tree.nodes.new('ShaderNodeVertexColor')
    node.layer_name = 'Color'
    material.node_tree.links.new(node.outputs['Color'], shader.inputs['Base Color'])
    mesh.materials.append(material)
    coach.name = mesh.name = pathlib.Path(target).stem
    out = ROOT / target
    bpy.ops.export_scene.gltf(filepath=str(out), export_format='GLB', use_selection=True, export_animations=False, export_yup=True)
    print(f'{coach.name}: {len(mesh.polygons)} triangles, {out.stat().st_size} bytes, size {np.ptp(turned, axis=0).round(2)}')

    if option('--preview'):
        scene = bpy.context.scene
        scene.render.engine = 'BLENDER_WORKBENCH'
        scene.view_settings.view_transform = 'Standard'
        scene.display.shading.color_type = 'VERTEX'
        scene.render.resolution_x, scene.render.resolution_y = 1000, 560
        lens = bpy.data.cameras.new('preview')
        lens.type = 'ORTHO'
        lens.ortho_scale = 9
        camera = bpy.data.objects.new('preview', lens)
        scene.collection.objects.link(camera)
        scene.camera = camera
        camera.location, camera.rotation_euler = (10, -14, 8), (1.18, 0, 0.62)
        scene.render.filepath = str(pathlib.Path(option('--preview')) / f'{coach.name}.png')
        bpy.ops.render.render(write_still=True)
