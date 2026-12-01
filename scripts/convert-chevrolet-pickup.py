"""Convert the supplied Blender 2.79 pickup into self-contained Three.js GLBs.
blender -b --disable-autoexec -t 2 --python scripts/convert-chevrolet-pickup.py -- SOURCE.blend OUTPUT_DIR
The source is read only. Exports face +X, are Y-up, grounded and one unit long.
"""
import bpy
import json
import math
import pathlib
import sys
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
source, out = pathlib.Path(args[0]).resolve(), pathlib.Path(args[1]).resolve()
out.mkdir(parents=True, exist_ok=True)
report = []

def material_kind(name):
    if name == 'Material': return 'paint'
    if name == 'black plastic.000': return 'glass'
    if name in ('tread', 'sidewall upper', 'sidewall letters'): return 'rubber'
    if name == 'Material.002': return 'tail-lights'
    if name == 'Material.006' or name == 'chrome.002': return 'badge'
    if 'chrome' in name or name in ('Material.001', 'Material.004', 'Material.005', 'Material.009'): return 'chrome'
    return 'trim'

for variant, subdivision in [('traffic', False), ('detail', True)]:
    bpy.ops.wm.open_mainfile(filepath=str(source), load_ui=False, use_scripts=False)
    originals = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name != 'Plane.002' and not o.hide_render]
    for o in originals:
        for mod in o.modifiers:
            if mod.type == 'SUBSURF':
                mod.show_viewport = subdivision
                mod.levels = min(mod.levels, 1)
    bpy.context.view_layer.update()
    depsgraph = bpy.context.evaluated_depsgraph_get()
    baked = []
    for obj in originals:
        evaluated = obj.evaluated_get(depsgraph)
        mesh = bpy.data.meshes.new_from_object(evaluated, depsgraph=depsgraph)
        mesh.transform(obj.matrix_world)
        mesh.calc_loop_triangles()
        clone = bpy.data.objects.new(obj.name + '-baked', mesh)
        bpy.context.scene.collection.objects.link(clone)
        clone['sourceName'] = obj.name
        baked.append(clone)
    for obj in list(bpy.context.scene.objects):
        if obj not in baked: bpy.data.objects.remove(obj, do_unlink=True)
    original_triangles = sum(len(o.data.loop_triangles) for o in baked)
    # Rebuild legacy Blender Internal/procedural materials as compact metallic-roughness PBR.
    specs = {
        'paint': ((0.018, 0.032, 0.052, 1), 0.3, 0.3),
        'glass': ((0.028, 0.055, 0.085, 1), 0.18, 0.16),
        'rubber': ((0.015, 0.018, 0.022, 1), 0, 0.92),
        'trim': ((0.025, 0.029, 0.034, 1), 0.05, 0.65),
        'chrome': ((0.65, 0.69, 0.75, 1), 0.9, 0.25),
        'badge': ((0.56, 0.34, 0.116, 1), 0.75, 0.32),
        'tail-lights': ((0.7, 0.025, 0.035, 1), 0.1, 0.25),
    }
    materials = {}
    for kind, (color, metal, rough) in specs.items():
        mat = bpy.data.materials.new('pickup-' + kind); mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get('Principled BSDF')
        bsdf.inputs['Base Color'].default_value = color
        bsdf.inputs['Metallic'].default_value = metal
        bsdf.inputs['Roughness'].default_value = rough
        if kind == 'paint': bsdf.inputs['Coat Weight'].default_value = 0.35
        if kind == 'tail-lights':
            bsdf.inputs['Emission Color'].default_value = color
            bsdf.inputs['Emission Strength'].default_value = 0.25
        materials[kind] = mat
    for obj in baked:
        mesh = obj.data
        old = list(mesh.materials)
        kinds = [material_kind(m.name if m else '') for m in old]
        indices = {k: i for i, k in enumerate(specs)}
        for poly in mesh.polygons:
            poly.material_index = indices[kinds[poly.material_index] if poly.material_index < len(kinds) else 'trim']
        # Keep indices while replacing slots; clear() resets polygon indices in Blender.
        assignments = [p.material_index for p in mesh.polygons]
        mesh.materials.clear()
        for mat in materials.values(): mesh.materials.append(mat)
        for p, index in zip(mesh.polygons, assignments): p.material_index = index
        for uv in list(mesh.uv_layers): mesh.uv_layers.remove(uv)
        for attr in list(mesh.color_attributes): mesh.color_attributes.remove(attr)
        bpy.ops.object.select_all(action='DESELECT'); obj.select_set(True); bpy.context.view_layer.objects.active = obj
        triangles = len(mesh.loop_triangles)
        if triangles > 60:
            mod = obj.modifiers.new('Traffic geometry budget', 'DECIMATE')
            # Spend the budget on silhouette panels, rather than tiny tread/grille detail.
            targets = {'TREAD.002': 2000, 'Grille': 1400, 'rim finish': 1200,
                       'Fender': 1800, 'Rear bumper': 600}
            part_budget = targets.get(obj['sourceName'], max(120, min(1000, triangles * 0.65)))
            if variant == 'detail': part_budget *= 3
            mod.ratio = min(1, part_budget / triangles)
            bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.ops.object.select_all(action='DESELECT')
    for obj in baked: obj.select_set(True)
    bpy.context.view_layer.objects.active = baked[0]
    bpy.ops.object.join()
    truck = bpy.context.object
    truck.data.validate(verbose=True, clean_customdata=True)
    truck.data.update()
    normals = truck.modifiers.new('Area weighted surface normals', 'WEIGHTED_NORMAL')
    normals.keep_sharp = True; normals.weight = 50
    bpy.ops.object.modifier_apply(modifier=normals.name)
    # Source truck nose points -X; rotate pi in Blender's Z-up space first.
    for v in truck.data.vertices: v.co.x, v.co.y = -v.co.x, -v.co.y
    coordinates = [v.co for v in truck.data.vertices]
    lo = Vector(tuple(min(p[i] for p in coordinates) for i in range(3)))
    hi = Vector(tuple(max(p[i] for p in coordinates) for i in range(3)))
    length = hi.x - lo.x
    pivot = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))
    for vertex in truck.data.vertices: vertex.co = (vertex.co - pivot) / length
    truck.name = 'chevrolet-pickup-' + variant
    truck.data.name = truck.name
    truck['source'] = 'Chevrolet Pickup Truck by Artie61, Blend Swap #92893'
    truck['license'] = 'CC-BY-3.0 (license included with the supplied download)'
    truck['forwardAxis'] = '+X'
    truck['normalizedLength'] = 1
    file = out / (truck.name + '.glb')
    bpy.ops.export_scene.gltf(filepath=str(file), export_format='GLB', use_selection=True,
        export_yup=True, export_texcoords=False, export_animations=False, export_cameras=False,
        export_lights=False, export_extras=True, export_apply=True)
    truck.data.calc_loop_triangles()
    report.append(dict(variant=variant, file=file.name, triangles=len(truck.data.loop_triangles),
        evaluatedSourceTriangles=original_triangles, bytes=file.stat().st_size,
        dimensionsXYZ=[1, (hi.z-lo.z)/length, (hi.y-lo.y)/length]))
(out / 'conversion.json').write_text(json.dumps(dict(source=str(source),
    author='Artie61', sourceURL='https://blendswap.com/blends/view/92893',
    license='CC-BY-3.0, as supplied in the downloaded license',
    axis='Y up; nose +X; centered X/Z; tires rest at Y=0; length 1',
    notes='Static assembled model. Wheels and doors are not rigged. PBR materials replace legacy shaders; no external textures. Ground plane removed. Modifiers baked and geometry decimated.',
    exports=report), indent=2) + '\n')
print('PICKUP_CONVERSION', json.dumps(report))
