"""Blender -b --python scripts/convert-glock17.py -- SOURCE.fbx [OUTPUT_DIR]

Converts the supplied Glock 17 FBX into a lightweight, Draco-compressed GLB for the
gun shop's 9 mm pistol and the pistol carried in the player's hand.

The result matches the game's procedural pistol (createGun('pistol')):
metres, grip at the origin, barrel along +X, sights up along +Y, muzzle at x = 0.16.
"""
import bmesh
import bpy
import json
import os
import shutil
import subprocess
import pathlib
import sys
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
source = pathlib.Path(args[0]).resolve()
root = pathlib.Path(__file__).resolve().parent.parent
out = pathlib.Path(args[1]).resolve() if len(args) > 1 else root / 'client/public/models/glock-17'
out.mkdir(parents=True, exist_ok=True)

# Source FBX (Blender Z-up): barrel along +Y, up +Z, ~1/3 real size (6.5 cm long).
# Procedural pistol: x from -0.0361 to 0.16 (muzzle), top of the sights at y = 0.048.
SCALE = 3.003
PIVOT_ALONG = -0.00228   # source Y that lands on the grip origin
PIVOT_UP = 0.00602       # source Z that lands on the grip origin
MUZZLE_X = 0.16

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=str(source))
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
source_triangles = 0
for o in meshes:
    o.data.calc_loop_triangles()
    source_triangles += len(o.data.loop_triangles)
    world = o.matrix_world.copy()
    o.data.transform(world)
    o.parent = None
    o.matrix_world.identity()
    for v in o.data.vertices:
        x, y, z = v.co
        # (x, y, z) -> (y, -x, z): barrel +Y -> +X, up stays +Z (glTF export turns it into +Y).
        v.co = Vector((SCALE * (y - PIVOT_ALONG), -SCALE * x, SCALE * (z - PIVOT_UP)))

def material(name, color, roughness, metalness):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*color, 1.0)
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metalness
    m.diffuse_color = (*color, 1.0)
    return m

def srgb(hex_color):
    c = [((hex_color >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)

MATS = {
    'polymer': material('Glock 17 matte black polymer frame', srgb(0x1C1D1F), 0.72, 0.0),
    'slide': material('Glock 17 satin gunmetal slide', srgb(0x3B3F45), 0.36, 0.9),
    'steel': material('Glock 17 dark steel', srgb(0x232529), 0.42, 0.85),
    'sight': material('Glock 17 white sight dots', srgb(0xE8E8E2), 0.55, 0.0),
    'base': material('Glock 17 magazine base plate', srgb(0x151618), 0.66, 0.0),
}

def loose_parts(me):
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    seen, parts = set(), []
    for f in bm.faces:
        if f.index in seen:
            continue
        stack, comp = [f], []
        seen.add(f.index)
        while stack:
            g = stack.pop()
            comp.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h.index not in seen:
                        seen.add(h.index)
                        stack.append(h)
        parts.append(comp)
    parts.sort(key=len, reverse=True)
    return bm, parts

def bounds(comp, o):
    vs = [v.co for g in comp for v in g.verts]
    return Vector([min(p[i] for p in vs) for i in range(3)]), Vector([max(p[i] for p in vs) for i in range(3)])

report_parts = {}
sight_marks = []   # (x, z, side_sign) in Blender space for the white dots
for o in meshes:
    me = o.data
    bm, parts = loose_parts(me)
    me.materials.clear()
    order = ['polymer', 'slide', 'steel', 'sight', 'base']
    for key in order:
        me.materials.append(MATS[key])
    names = []
    for i, comp in enumerate(parts):
        lo, hi = bounds(comp, o)
        # Back to source units for readable thresholds.
        sy0, sy1 = lo.x / SCALE + PIVOT_ALONG, hi.x / SCALE + PIVOT_ALONG
        sz1 = hi.z / SCALE + PIVOT_UP
        if o.name == 'Slide':
            # Loose parts above the slide top are the iron sights.
            key = 'steel' if i > 0 and sz1 > 0.0205 and (sy1 < 0.0 or sy0 > 0.04) else 'slide'
            if key == 'steel':
                sight_marks.append(('rear' if sy1 < 0.0 else 'front', lo, hi))
        elif o.name == 'Trigger':
            key = 'steel'
        elif o.name == 'Magazine':
            # The magazine object also holds the barrel and the chambered round.
            if sz1 < -0.02 and i > 0:
                key = 'base'
            elif lo.z / SCALE + PIVOT_UP > 0.002 and sy1 > 0.003 and len(comp) > 100:
                key = 'steel'
            else:
                key = 'polymer'
        else:  # Glock17: the frame, plus the barrel's muzzle ring and small controls
            key = 'polymer' if i == 0 else ('steel' if sy0 > 0.02 else 'polymer')
        names.append((i, len(comp), key))
        for g in comp:
            g.material_index = order.index(key)
    bm.to_mesh(me)
    bm.free()
    report_parts[o.name] = names
    o.name = {'Glock17': 'glock17-frame', 'Magazine': 'glock17-magazine', 'Slide': 'glock17-slide', 'Trigger': 'glock17-trigger'}.get(o.name, o.name)

print('PARTS', json.dumps(report_parts))
print('SIGHTS', [(k, [round(c, 4) for c in lo], [round(c, 4) for c in hi]) for k, lo, hi in sight_marks])

# Subtle white contrast dots: two on the rear sight's back face, one on the front sight's back face.
dots = 0
for kind, lo, hi in sight_marks:
    radius = 0.0016
    cz = (lo.z + hi.z) / 2 + (0.0006 if kind == 'rear' else 0.0004)
    xs = [(lo.y + hi.y) / 2 - 0.0032, (lo.y + hi.y) / 2 + 0.0032] if kind == 'rear' else [(lo.y + hi.y) / 2]
    for yy in xs:
        bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=radius, depth=0.0006,
                                            location=(lo.x - 0.0002, yy, cz), rotation=(0, 1.5707963, 0))
        dot = bpy.context.object
        dot.name = f'glock17-{kind}-sight-dot'
        dot.data.materials.append(MATS['sight'])
        meshes.append(dot)
        dots += 1

# Join into one mesh with several material slots: one draw-friendly asset, parts kept as materials.
bpy.ops.object.select_all(action='DESELECT')
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.object.join()
gun = bpy.context.object
gun.name = 'glock-17'
gun.data.name = 'glock-17'
# Drop unused slots.
bpy.ops.object.material_slot_remove_unused()
gun.data.validate()
gun.data.update()

pts = [v.co for v in gun.data.vertices]
lo = [min(p[i] for p in pts) for i in range(3)]
hi = [max(p[i] for p in pts) for i in range(3)]
gun.data.calc_loop_triangles()
triangles = len(gun.data.loop_triangles)

file = out / 'glock-17.glb'
bpy.ops.export_scene.gltf(filepath=str(file), export_format='GLB', use_selection=True,
                          export_yup=True, export_animations=False, export_cameras=False, export_lights=False, export_texcoords=False, export_tangents=False,
                          export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
                          export_draco_position_quantization=14, export_draco_normal_quantization=10)

data = file.read_bytes()
json_len = int.from_bytes(data[12:16], 'little')
if 'KHR_draco_mesh_compression' not in json.loads(data[20:20 + json_len]).get('extensionsUsed', []):
    # Blender builds without the Draco library export uncompressed; compress with glTF-Transform then.
    cli = os.environ.get('GLTF_TRANSFORM') or shutil.which('gltf-transform')
    if not cli:
        raise SystemExit("Draco compression needs Blender's Draco library or the gltf-transform CLI (set GLTF_TRANSFORM)")
    tmp = file.with_suffix('.draco.glb')
    subprocess.run([cli, 'draco', str(file), str(tmp), '--method', 'edgebreaker'], check=True)
    tmp.replace(file)

report = {
    'source': source.name,
    'sourceBytes': source.stat().st_size,
    'sourceTriangles': source_triangles,
    'triangles': triangles,
    'bytes': file.stat().st_size,
    'compression': 'KHR_draco_mesh_compression',
    # glTF Y-up: x along the barrel, y up, z across.
    'boundsMin': [round(lo[0], 4), round(lo[2], 4), round(-hi[1], 4)],
    'boundsMax': [round(hi[0], 4), round(hi[2], 4), round(-lo[1], 4)],
    'muzzle': [MUZZLE_X, 0.03],
    'axis': 'Y-up, barrel along +X, grip at the origin (matches createGun(\'pistol\'))',
    'scale': SCALE,
    'materials': [m.name for m in gun.data.materials],
    'sightDots': dots,
    'notes': 'Matte black polymer frame and magazine, satin gunmetal slide, dark steel barrel, trigger and sights, white contrast dots on the sights.',
    'license': 'No author or license supplied with the source file; redistribution terms unverified.',
}
(out / 'manifest.json').write_text(json.dumps(report, indent=2) + '\n')
print('GLOCK17', json.dumps(report), flush=True)
