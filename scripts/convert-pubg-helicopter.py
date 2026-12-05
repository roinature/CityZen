"""Blender --python scripts/convert-pubg-helicopter.py -- SOURCE_DIR OUTPUT_DIR."""
import bpy, bmesh, json, pathlib, sys
from mathutils import Vector
source, out = [pathlib.Path(p).resolve() for p in sys.argv[sys.argv.index('--')+1:]]
out.mkdir(parents=True, exist_ok=True)
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.fbx(filepath=str(source/'source/Helicopter.fbx'))
craft=bpy.data.objects['Helicopter']; pad=bpy.data.objects['Helipad']; arm=craft.parent
# Use the unanimated bind geometry; retain rigid rotor pieces rather than a skeleton.
for o in (craft,pad):
 o.data.transform(o.matrix_world); o.parent=None; o.matrix_world.identity(); o.modifiers.clear(); o.animation_data_clear()

def material(name, texture=None):
 m=bpy.data.materials.new(name); m.use_nodes=True; bs=m.node_tree.nodes.get('Principled BSDF'); bs.inputs['Roughness'].default_value=.72
 if texture:
  img=bpy.data.images.load(str(source/'textures'/texture),check_existing=False); img.scale(1024,1024)
  path=out/(name+'.jpg'); img.filepath_raw=str(path); img.file_format='JPEG'; img.save(); bpy.data.images.remove(img)
  node=m.node_tree.nodes.new('ShaderNodeTexImage'); node.image=bpy.data.images.load(str(path)); m.node_tree.links.new(node.outputs['Color'],bs.inputs['Base Color'])
 else:
  bs.inputs['Base Color'].default_value=(.045,.095,.12,1); bs.inputs['Roughness'].default_value=.18; bs.inputs['Metallic'].default_value=.3
 return m
materials=[material('helicopter-body','Helicopter_D.png'),material('helicopter-glass'),material('helicopter-interior','Inside_D.png')]
indices=[p.material_index for p in craft.data.polygons]
craft.data.materials.clear()
for m in materials: craft.data.materials.append(m)
for p,i in zip(craft.data.polygons,indices):p.material_index=i
pad.data.materials.clear(); pad.data.materials.append(material('helipad-surface','Helipad.png'))
# Vertices are rigidly weighted to the original FBX bones.
groups={v.index: max(v.groups,key=lambda g:g.weight).group if v.groups else 0 for v in craft.data.vertices}
rotor_ids={g.index for g in craft.vertex_groups if g.name.startswith('TopWing')}
tail_ids={g.index for g in craft.vertex_groups if g.name.startswith('BackWing')}
parts=[]
for name,ids,hub in [('main-rotor',rotor_ids,Vector((-.332243,.000276,9.299932))),('tail-rotor',tail_ids,Vector((-11.754107,.474723,7.995471))),('pubg-fuselage',set(groups.values())-rotor_ids-tail_ids,Vector((0,0,0)))]:
 mesh=craft.data.copy(); o=bpy.data.objects.new(name,mesh); bpy.context.collection.objects.link(o)
 bm=bmesh.new(); bm.from_mesh(mesh); bm.verts.ensure_lookup_table(); bmesh.ops.delete(bm,geom=[v for v in bm.verts if groups[v.index] not in ids],context='VERTS'); bm.to_mesh(mesh); bm.free()
 parts.append((o,hub))
# Normalize both exports independently, +X nose and Y-up after export.
body=next(o for o,h in parts if o.name=='pubg-fuselage'); points=[v.co for v in body.data.vertices]
lo=Vector([min(v[i] for v in points) for i in range(3)]); hi=Vector([max(v[i] for v in points) for i in range(3)])
length=hi.x-lo.x; pivot=Vector(((lo.x+hi.x)/2,(lo.y+hi.y)/2,lo.z))
for o,hub in parts:
 for v in o.data.vertices: v.co=(v.co-(hub if 'rotor' in o.name else pivot))/length
 if 'rotor' in o.name:o.location=(hub-pivot)/length
p=[v.co.copy() for v in pad.data.vertices]; pl=Vector([min(v[i] for v in p) for i in range(3)]); ph=Vector([max(v[i] for v in p) for i in range(3)]); span=max(ph.x-pl.x,ph.y-pl.y); center=Vector(((pl.x+ph.x)/2,(pl.y+ph.y)/2,pl.z))
for v in pad.data.vertices:v.co=(v.co-center)/span
report={}
for name,objects in [('helicopter',[o for o,h in parts]),('helipad',[pad])]:
 bpy.ops.object.select_all(action='DESELECT')
 for o in objects:o.select_set(True)
 file=out/(name+'.glb'); bpy.ops.export_scene.gltf(filepath=str(file),export_format='GLB',use_selection=True,export_yup=True,export_animations=False,export_cameras=False,export_lights=False)
 for o in objects:o.data.calc_loop_triangles()
 report[name]={'triangles':sum(len(o.data.loop_triangles) for o in objects),'bytes':file.stat().st_size}
report['axis']='Y-up, +X nose; grounded; helicopter fuselage length 1, helipad maximum width/depth 1'
report['padDeckHeight']=(3.12-pl.z)/span
(out/'manifest.json').write_text(json.dumps(report,indent=2)+'\n')
for f in out.glob('*.jpg'):f.unlink()
print(json.dumps(report))
