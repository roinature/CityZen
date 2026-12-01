"""Run with Blender: blender -b -t 2 --python scripts/convert-nvidia-assets.py -- /tmp/cityzen-simready

Fetch USD layers with download-nvidia-assets.py first. Deliberately replace RTX
materials/textures with vertex colors: these tiny props share one PBR material
and one draw call per asset type, with no texture downloads or decoder runtime.
"""
import bpy
import json
import pathlib
import sys
from mathutils import Vector

ROOT = pathlib.Path(__file__).resolve().parents[1]
SOURCE = pathlib.Path(sys.argv[sys.argv.index('--') + 1])
OUT = ROOT / 'client/public/models/nvidia'
ASSETS = [('bin_waste_a01', 'litter-bin', 1200),
          ('crate_black_a02', 'storage-crate', 600),
          ('pallet_wood_recycled_a05', 'wood-pallet', 400)]

def color(name):
    n = name.lower()
    if 'black' in n: return (0.025, 0.032, 0.035, 1)
    if 'orange' in n: return (0.95, 0.16, 0.012, 1)
    if 'red' in n: return (0.45, 0.025, 0.015, 1)
    if 'white' in n: return (0.16, 0.29, 0.22, 1)  # CityZen green litter bin
    if 'wood' in n: return (0.42, 0.25, 0.105, 1)
    if 'fabric' in n or 'tarp' in n: return (0.025, 0.09, 0.10, 1)
    return (0.40, 0.44, 0.46, 1)

report = []
for source, slug, budget in ASSETS:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    usd = next((SOURCE / source / 'simready_usd').glob('*.usd'))
    bpy.ops.wm.usd_import(filepath=str(usd), import_materials=True, support_scene_instancing=False)
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    for o in meshes:
        for collection in list(o.users_collection): collection.objects.unlink(o)
        bpy.context.scene.collection.objects.link(o)
        o.hide_select = False; o.hide_viewport = False; o.hide_render = False; o.hide_set(False)
    original = 0
    for o in meshes:
        o.data.calc_loop_triangles(); original += len(o.data.loop_triangles)
    for o in meshes:
        bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
        world = o.matrix_world.copy(); o.parent = None; o.matrix_world = world
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        # Drop UV seams and normals before decimation; no texture atlas is needed.
        for uv in list(o.data.uv_layers): o.data.uv_layers.remove(uv)
        mod = o.modifiers.new('Browser triangle budget', 'DECIMATE')
        mod.ratio = min(1, budget / max(original, 1))
        bpy.ops.object.modifier_apply(modifier=mod.name)
        for existing in list(o.data.color_attributes): o.data.color_attributes.remove(existing)
        attr = o.data.color_attributes.new(name='Color', type='BYTE_COLOR', domain='CORNER')
        for poly in o.data.polygons:
            mat = o.data.materials[poly.material_index] if len(o.data.materials) > poly.material_index else None
            rgba = color(mat.name if mat else '')
            for li in poly.loop_indices: attr.data[li].color = rgba
        o.data.materials.clear()
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes: o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]; bpy.ops.object.join()
    o = bpy.context.object
    tri = o.modifiers.new('Triangulate for final budget', 'TRIANGULATE')
    bpy.ops.object.modifier_apply(modifier=tri.name)
    o.data.calc_loop_triangles()
    if len(o.data.loop_triangles) > budget:
        mod = o.modifiers.new('Final combined triangle budget', 'DECIMATE')
        mod.ratio = budget / len(o.data.loop_triangles)
        bpy.ops.object.modifier_apply(modifier=mod.name)
    # Ground pivot and consistent unit height (bin) or width (other props).
    points = [o.matrix_world @ Vector(c) for c in o.bound_box]
    lo = Vector(tuple(min(p[i] for p in points) for i in range(3)))
    hi = Vector(tuple(max(p[i] for p in points) for i in range(3)))
    span = hi - lo; unit = span.z if slug == 'litter-bin' else max(span.x, span.y)
    for v in o.data.vertices:
        v.co = (v.co - Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))) / unit
    # Make the longest side local X so placement yaw follows the street.
    if slug != 'litter-bin' and span.y > span.x:
        for v in o.data.vertices: v.co.x, v.co.y = -v.co.y, v.co.x
    o.name = slug; o.data.name = slug
    mat = bpy.data.materials.new('CityZen vertex colors'); mat.use_nodes = True
    nodes = mat.node_tree.nodes; bsdf = nodes.get('Principled BSDF')
    vc = nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'Color'
    mat.node_tree.links.new(vc.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.78
    o.data.materials.append(mat)
    path = OUT / (slug + '.glb')
    bpy.ops.export_scene.gltf(filepath=str(path), export_format='GLB', use_selection=True,
        export_yup=True, export_texcoords=False, export_normals=True, export_materials='EXPORT',
        export_animations=False, export_cameras=False, export_lights=False)
    assert path.stat().st_size > 132, 'GLB export contains no geometry'
    o.data.calc_loop_triangles()
    report.append(dict(id=slug, source=source, originalTriangles=original,
        optimizedTriangles=len(o.data.loop_triangles), bytes=path.stat().st_size))
(OUT / 'manifest.json').write_text(json.dumps(dict(
    source='https://huggingface.co/datasets/nvidia/simready-assets',
    revision=(SOURCE / 'revision').read_text().strip(), license='CC-BY-4.0',
    modifications='Decimated geometry; removed physics, textures and UVs; recolored vertex materials; normalized ground pivots; converted USD to GLB.',
    assets=report), indent=2) + '\n')
print('CITYZEN_ASSET_REPORT', json.dumps(report))
