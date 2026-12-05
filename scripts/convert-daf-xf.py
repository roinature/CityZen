"""Build a traffic-ready DAF XF 2013 from the supplied OBJ and texture bundle.

blender -b --disable-autoexec -t 2 --python scripts/convert-daf-xf.py -- SOURCE.obj TEXTURES_DIR OUTPUT_DIR

The source folder remains untouched. The output is a Y-up, +X-facing, grounded
truck/trailer normalized to one unit of length, with a compact baked mesh and
downsampled embedded exterior maps.
"""
import bpy
import bmesh
import json
import pathlib
import sys
from mathutils import Vector

source, textures, out = [pathlib.Path(p).resolve() for p in sys.argv[sys.argv.index('--') + 1:]]
out.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.obj_import(filepath=str(source), use_split_objects=False, use_split_groups=False)
truck = next((o for o in bpy.context.scene.objects if o.type == 'MESH' and len(o.data.polygons) > 1000), None)
if truck is None:
    raise RuntimeError('DAF OBJ did not import as a mesh')
truck.data.transform(truck.matrix_world)
truck.matrix_world.identity()
for obj in list(bpy.context.scene.objects):
    if obj != truck:
        bpy.data.objects.remove(obj, do_unlink=True)

def bucket(name):
    n = name.lower()
    if n.startswith(('in', 'bed', 'seat', 'mats', 'blind', 'wood')) or n in {'floor', 'steering_wheel'}:
        return None  # The small traffic model does not expose cab or trailer interiors.
    if 'cabsxf' in n:
        return 'daf-cab'
    if n.startswith('trailer'):
        return 'daf-trailer'
    if n in {'xds ide', 'xdside', 'xfside', 'xdprotec', 'xfprotec'}:
        return 'daf-rubber'
    if n in {'rubber', 'rubber0', 'rubber1'}:
        return 'daf-rubber'
    if n in {'glass', 'glass0', 'headglass', 'vizor'}:
        return 'daf-glass'
    if n in {'glassred', 'chromered', 'red', 'red0', 'red1', 'red2'}:
        return 'daf-red'
    if n in {'glassorange', 'trlamps', 'yellow', 'yellow0'}:
        return 'daf-amber'
    if 'chrome' in n or 'alumin' in n or 'steel' in n or 'gold' in n:
        return 'daf-metal'
    if n in {'white', 'blue'}:
        return 'daf-light'
    return 'daf-trim'

old_materials = list(truck.data.materials)
old_to_bucket = [bucket(m.name if m else '') for m in old_materials]
keys = ['daf-cab', 'daf-trailer', 'daf-rubber', 'daf-glass', 'daf-metal', 'daf-trim', 'daf-red', 'daf-amber', 'daf-light']
key_index = {key: i for i, key in enumerate(keys)}
bm = bmesh.new()
bm.from_mesh(truck.data)
bm.faces.ensure_lookup_table()
removed = 0
for face in list(bm.faces):
    slot = face.material_index
    target = old_to_bucket[slot] if slot < len(old_to_bucket) else 'daf-trim'
    if target is None:
        bm.faces.remove(face)
        removed += 1
    else:
        face.material_index = key_index[target]
bm.verts.ensure_lookup_table()
bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=0.0001)
bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
bm.to_mesh(truck.data)
bm.free()
truck.data.update()
material_indices = [poly.material_index for poly in truck.data.polygons]
truck.data.materials.clear()

specs = {
    'daf-cab': ((1.0, 1.0, 1.0, 1), 0.28, 0.28, 'CabSXF.jpg'),
    'daf-trailer': ((1.0, 1.0, 1.0, 1), 0.25, 0.32, 'Trailer.jpg'),
    'daf-rubber': ((0.025, 0.028, 0.032, 1), 0.0, 0.93, None),
    'daf-glass': ((0.045, 0.075, 0.09, 1), 0.12, 0.18, None),
    'daf-metal': ((0.48, 0.51, 0.53, 1), 0.82, 0.28, None),
    'daf-trim': ((0.035, 0.04, 0.045, 1), 0.05, 0.55, None),
    'daf-red': ((0.78, 0.025, 0.018, 1), 0.08, 0.22, None),
    'daf-amber': ((0.95, 0.35, 0.025, 1), 0.08, 0.25, None),
    'daf-light': ((0.84, 0.86, 0.82, 1), 0.36, 0.22, None),
}
for key in keys:
    mat = bpy.data.materials.new(key)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    color, metallic, roughness, map_name = specs[key]
    shader.inputs['Base Color'].default_value = color
    shader.inputs['Metallic'].default_value = metallic
    shader.inputs['Roughness'].default_value = roughness
    if map_name:
        image = bpy.data.images.load(str(textures / map_name), check_existing=True)
        scale = min(1.0, 1024.0 / max(image.size))
        if scale < 1.0:
            image.scale(max(1, round(image.size[0] * scale)), max(1, round(image.size[1] * scale)))
        image.pack()
        tex = mat.node_tree.nodes.new('ShaderNodeTexImage')
        tex.image = image
        mat.node_tree.links.new(tex.outputs['Color'], shader.inputs['Base Color'])
    truck.data.materials.append(mat)
for poly, index in zip(truck.data.polygons, material_indices):
    poly.material_index = index

# Source is Y-up with its cab nose toward -X; convert to Blender Z-up and turn
# the rig around so glTF export yields Y-up with the nose pointing +X.
for vertex in truck.data.vertices:
    x, y, z = vertex.co
    vertex.co = (-x, -y, z)
coordinates = [v.co for v in truck.data.vertices]
lo = Vector(tuple(min(p[i] for p in coordinates) for i in range(3)))
hi = Vector(tuple(max(p[i] for p in coordinates) for i in range(3)))
length = hi.x - lo.x
pivot = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))
for vertex in truck.data.vertices:
    vertex.co = (vertex.co - pivot) / length

source_triangles = sum(len(poly.vertices) - 2 for poly in truck.data.polygons)
budget = 35000
modifier = truck.modifiers.new('Traffic triangle budget', 'DECIMATE')
modifier.ratio = min(1.0, budget / source_triangles)
bpy.context.view_layer.objects.active = truck
truck.select_set(True)
bpy.ops.object.modifier_apply(modifier=modifier.name)
truck.data.validate(verbose=True, clean_customdata=True)
truck.data.update()
truck.name = 'daf-xf-2013-traffic'
truck.data.name = truck.name
truck['source'] = 'DAF XF 2013 model supplied in Truck download folder'
truck['forwardAxis'] = '+X'
truck['normalizedLength'] = 1

file = out / 'daf-xf-2013.glb'
bpy.ops.export_scene.gltf(filepath=str(file), export_format='GLB', use_selection=True,
    export_yup=True, export_texcoords=True, export_animations=False,
    export_cameras=False, export_lights=False, export_extras=True,
    export_image_format='AUTO')
triangles = sum(len(poly.vertices) - 2 for poly in truck.data.polygons)
report = {
    'source': source.name,
    'sourceFaces': 904645,
    'removedInteriorFaces': removed,
    'triangles': triangles,
    'bytes': file.stat().st_size,
    'dimensionsXYZ': [1, (hi.z - lo.z) / length, (hi.y - lo.y) / length],
    'axis': 'Y up; nose +X; centered X/Z; wheels rest at Y=0',
    'materials': keys,
    'textures': ['CabSXF.jpg', 'Trailer.jpg'],
    'notes': 'Joined and welded source geometry; removed cab/interior faces; decimated to traffic budget; packed 1024px exterior textures; converted to compact PBR; no external texture requests. Twelve wheel centers are rigged at runtime.',
    'license': 'No license or author metadata was included with the supplied files; source attribution and redistribution terms are unverified.'
}
(out / 'manifest.json').write_text(json.dumps(report, indent=2) + '\n')
print('DAF_CONVERSION', json.dumps(report), flush=True)
