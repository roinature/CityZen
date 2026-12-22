"""Blender -b --factory-startup --python scripts/convert-jetliner.py -- SOURCE.obj OUTPUT_DIR

Converts the user-supplied twin-jet airliner OBJ (see client/public/models/jetliner/ATTRIBUTION.txt) for the
airport's traffic, to match client/public/models/airliner: metres, 16 long like the stands of
scripts/build-airport.mjs, nose to -Z, wheels on Y = 0, and two parts, the `body` and the `gear`, the gear hung
from its top so it can fold. The source came without its .mtl, so the materials are rebuilt here; the airline's
name, logos and flags are taken off, and the tail becomes `livery`, which the game paints for each plane.
"""
import bpy, bmesh, json, pathlib, sys
from mathutils import Vector

source, out = [pathlib.Path(p).resolve() for p in sys.argv[sys.argv.index('--') + 1:]]
out.mkdir(parents=True, exist_ok=True)
LENGTH = 16
TRIANGLES = 11000
# The landing gear's own specks: brake lines, bolts and the like.
SPECK = 0.15

bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(use_global=False)
bpy.ops.wm.obj_import(filepath=str(source))
plane = bpy.context.selected_objects[0]
bpy.context.view_layer.objects.active = plane
plane.data.transform(plane.matrix_world); plane.matrix_world.identity()

# Rebuilt materials: the name the game knows each by, its colour and roughness.
LOOK = {
  'paint': ((0.86, 0.87, 0.88), 0.4, 0), 'wing': ((0.62, 0.64, 0.67), 0.45, 0.2),
  'metal': ((0.55, 0.57, 0.6), 0.35, 0.5), 'trim': ((0.12, 0.13, 0.14), 0.6, 0),
  'glass': ((0.04, 0.06, 0.08), 0.15, 0), 'livery': ((0.2, 0.3, 0.7), 0.4, 0), 'tyre': ((0.07, 0.07, 0.075), 0.8, 0),
}
materials = {}
for name, (color, roughness, metallic) in LOOK.items():
  m = bpy.data.materials.new('jetliner-' + name); m.use_nodes = True
  bsdf = m.node_tree.nodes.get('Principled BSDF')
  bsdf.inputs['Base Color'].default_value = (*color, 1); bsdf.inputs['Roughness'].default_value = roughness
  bsdf.inputs['Metallic'].default_value = metallic
  materials[name] = m

# Source materials, by the source's names less Blender's ".001".
BRANDING = {'[Color_006]-2', 'Oneworld_logo', 'united_states_flag', '[Color_A14]2'}
GLASS = {'[Translucent_Glass_Gray]12', 'Translucent_Glass_Gray'}
DARK = {'0137_Black', '0136_Charcoal', '0135_DarkGray', '0134_DimGray'}
METAL = {'0132_LightGray', '0133_Gray', 'aeroflot-silver', 'fuselaje', 'Color_007'}
GEAR = {'jasd', '*2', '*8', '[Color_002]5', 'lightwindowsgear1'}
names = [m.name.removesuffix('.001') for m in plane.data.materials]

bm = bmesh.new(); bm.from_mesh(plane.data)
# The importer turns the OBJ's Y-up into Blender's Z-up with the nose to -Y.
def kind(face):
  name = names[face.material_index]
  c = face.calc_center_median()
  # Stray pieces off to one side of the plane, some of them on the ground by its right wing.
  if c.x > 19.5 or (c.x > 14 and c.z < 1.6): return None
  # The airline's name is cut out of the fuselage: its letters are painted over rather than left as holes.
  if name in BRANDING: return 'paint'
  # The cockpit's people and props.
  if name in {'Chris_Shoe', 'Steve_Book'} and abs(c.x) < 2.2: return None
  low = max(v.co.z for v in face.verts) < 1.25
  if name in GEAR or (low and abs(c.x) < 4.5): return 'tyre'
  # The fin, which carries the airline's colours.
  if c.y > 12.5 and c.z > 4.8 and abs(c.x) < 2.6: return 'livery'
  # Only the cockpit's windows: the cabin's are too small to survive the decimation, and leave blotches.
  if name in GLASS: return 'glass' if c.y < -10.8 else 'paint'
  if name in DARK: return 'trim'
  if name in METAL: return 'metal'
  # Wings, tailplanes and engines are grey; the fuselage is painted.
  if abs(c.x) > 2.3: return 'wing'
  return 'paint'
order = list(LOOK)
doomed = []
for face in bm.faces:
  k = kind(face)
  if k is None: doomed.append(face)
  else: face.material_index = order.index(k)
bmesh.ops.delete(bm, geom=doomed, context='FACES')
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
# Clearing the materials resets the faces' indices, so the new ones go in first.
plane.data.materials.clear()
for name in order: plane.data.materials.append(materials[name])
bm.to_mesh(plane.data); bm.free()

# Half a turn about Z, nose to +Y, which the glTF exporter makes -Z; then grounded, centred and 16 m long.
co = [v.co for v in plane.data.vertices]
lo = Vector([min(v[i] for v in co) for i in range(3)]); hi = Vector([max(v[i] for v in co) for i in range(3)])
scale = LENGTH / (hi.y - lo.y); mid = (lo + hi) / 2
for v in plane.data.vertices:
  p = v.co - Vector((mid.x, mid.y, lo.z))
  v.co = Vector((-p.x, -p.y, p.z)) * scale

# Decimate the gear and the body apart, so neither eats into the other.
def split(o, keep):
  bm = bmesh.new(); bm.from_mesh(o.data)
  bmesh.ops.delete(bm, geom=[f for f in bm.faces if not keep(f)], context='FACES')
  bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
  bm.to_mesh(o.data); bm.free()
gear = plane.copy(); gear.data = plane.data.copy(); bpy.context.collection.objects.link(gear)
body = plane
tyre = order.index('tyre')
split(gear, lambda f: f.material_index == tyre); split(body, lambda f: f.material_index != tyre)
body.name = 'body'; gear.name = 'gear'
for o in (body, gear):
  bpy.context.view_layer.objects.active = o
  bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
  bpy.ops.mesh.remove_doubles(threshold=0.002); bpy.ops.object.mode_set(mode='OBJECT')
def triangles(o):
  o.data.calc_loop_triangles(); return len(o.data.loop_triangles)
# Bolts, lamps and other specks too small to see from the street.
for o in (body, gear):
  bm = bmesh.new(); bm.from_mesh(o.data)
  seen, specks = set(), []
  for start in bm.verts:
    if start in seen: continue
    island, stack = [], [start]; seen.add(start)
    while stack:
      v = stack.pop(); island.append(v)
      for e in v.link_edges:
        w = e.other_vert(v)
        if w not in seen: seen.add(w); stack.append(w)
    lo = Vector([min(v.co[i] for v in island) for i in range(3)]); hi = Vector([max(v.co[i] for v in island) for i in range(3)])
    if (hi - lo).length < (0.06 if o is body else SPECK): specks += island

  bmesh.ops.delete(bm, geom=specks, context='VERTS')
  bm.to_mesh(o.data); bm.free()
  # The game paints the planes by material, so they need no texture coordinates, which only split vertices.
  while o.data.uv_layers: o.data.uv_layers.remove(o.data.uv_layers[0])
# The source's own normals split every vertex: smooth shading by angle instead.
for o in (body, gear):
  with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o], selected_editable_objects=[o]):
    bpy.ops.mesh.customdata_custom_splitnormals_clear()
for o, budget in ((body, TRIANGLES * 0.85), (gear, TRIANGLES * 0.15)):
  bpy.context.view_layer.objects.active = o
  # Small closed parts such as the wheels give way only a little at each pass.
  for attempt in range(4):
    if triangles(o) < budget * 1.1: break
    modifier = o.modifiers.new('decimate', 'DECIMATE'); modifier.ratio = budget / triangles(o)
    modifier.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=modifier.name)
  o.select_set(True)
  bpy.ops.object.shade_smooth_by_angle(angle=0.6)
  o.select_set(False)
gear.data.materials.clear(); gear.data.materials.append(materials['tyre'])
body.data.materials.pop(index=order.index('tyre'))

# The gear hangs from its top.
top = max(v.co.z for v in gear.data.vertices)
for v in gear.data.vertices: v.co.z -= top
gear.location.z = top

bpy.ops.object.select_all(action='DESELECT'); body.select_set(True); gear.select_set(True)
file = out / 'jetliner.glb'
bpy.ops.export_scene.gltf(filepath=str(file), export_format='GLB', use_selection=True, export_yup=True,
  export_animations=False, export_cameras=False, export_lights=False, export_normals=True)

# glTF coordinates: x, z, -y of Blender's.
def gl(v): return [round(v.x, 3), round(v.z, 3), round(-v.y, 3)]
all_co = [v.co for v in body.data.vertices] + [v.co + gear.location for v in gear.data.vertices]
lo = Vector([min(v[i] for v in all_co) for i in range(3)]); hi = Vector([max(v[i] for v in all_co) for i in range(3)])
port = min(body.data.vertices, key=lambda v: v.co.x).co; starboard = max(body.data.vertices, key=lambda v: v.co.x).co
tail = min(body.data.vertices, key=lambda v: v.co.y if v.co.z < 3 and abs(v.co.x) < 0.3 else 99).co
report = {
  'triangles': triangles(body) + triangles(gear), 'gearTriangles': triangles(gear), 'bytes': file.stat().st_size,
  'dimensionsMetres': [round(hi[k] - lo[k], 3) for k in (0, 2, 1)], 'axis': 'Y-up, -Z nose, wheels at Y = 0',
  'gearTop': round(top, 3),
  'lights': {'port': gl(port), 'starboard': gl(starboard), 'tail': gl(tail)},
}
(out / 'manifest.json').write_text(json.dumps(report, indent=2) + '\n')
print('REPORT', json.dumps(report))
