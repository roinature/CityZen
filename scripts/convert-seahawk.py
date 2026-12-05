"""Blender --python scripts/convert-seahawk.py -- SOURCE_DIR OUTPUT_DIR.
OBJ is extracted temporarily. Original download remains untouched.
"""
import bpy,json,pathlib,sys,tempfile,zipfile
from mathutils import Vector
source,out=map(lambda p:pathlib.Path(p).resolve(),sys.argv[sys.argv.index('--')+1:]);out.mkdir(parents=True,exist_ok=True)
tmp=tempfile.TemporaryDirectory(prefix='cityzen-seahawk-');obj=pathlib.Path(tmp.name)/'seahawk.obj'
with zipfile.ZipFile(source/'source/SH-60B Seahawk Helicopter.zip') as z:obj.write_bytes(z.read('SH-60B Seahawk Helicopter.obj'))
bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
bpy.ops.wm.obj_import(filepath=str(obj),use_split_objects=False,use_split_groups=True)
objects=[o for o in bpy.context.scene.objects if o.type=='MESH']
for o in objects:o.data.calc_loop_triangles()
original=sum(len(o.data.loop_triangles) for o in objects)
# Mesh_0044 is the detailed cabin; Mesh_0021 is the outer glass.
objects=[o for o in objects if o.name!='Mesh_0044']
image=bpy.data.images.load(str(source/'textures/tex_0045_0.png'),check_existing=False)
image.scale(1024,1024);file=out/'body.jpg';image.filepath_raw=str(file);image.file_format='JPEG';image.save();bpy.data.images.remove(image);image=bpy.data.images.load(str(file),check_existing=False)
body=bpy.data.materials.new('seahawk-body');body.use_nodes=True;b=body.node_tree.nodes.get('Principled BSDF');b.inputs['Roughness'].default_value=.75;b.inputs['Metallic'].default_value=.15
tex=body.node_tree.nodes.new('ShaderNodeTexImage');tex.image=image;body.node_tree.links.new(tex.outputs['Color'],b.inputs['Base Color'])
glass=bpy.data.materials.new('seahawk-glass');glass.use_nodes=True;b=glass.node_tree.nodes.get('Principled BSDF');b.inputs['Base Color'].default_value=(.025,.055,.075,1);b.inputs['Roughness'].default_value=.18;b.inputs['Metallic'].default_value=.25
# Blender's OBJ importer maps source +Z (nose) to -Y. Rotate to +X.
for o in objects:
 o.data.transform(o.matrix_world);o.matrix_world.identity()
 for v in o.data.vertices:v.co.x,v.co.y=-v.co.y,v.co.x
 o.data.materials.clear();o.data.materials.append(glass if o.name=='Mesh_0021' else body)
 for p in o.data.polygons:p.material_index=0
 for uv in list(o.data.uv_layers)[1:]:o.data.uv_layers.remove(uv)
 for attr in list(o.data.color_attributes):o.data.color_attributes.remove(attr)
 bpy.ops.object.select_all(action='DESELECT');o.select_set(True);bpy.context.view_layer.objects.active=o
 o.data.calc_loop_triangles();n=len(o.data.loop_triangles);budget=1700 if o.name=='Mesh_0051' else 500 if o.name=='Mesh_0050' else max(150,int(n*.5))
 if n>budget:
  mod=o.modifiers.new('Browser geometry budget','DECIMATE');mod.ratio=budget/n;bpy.ops.object.modifier_apply(modifier=mod.name)
body_parts=[o for o in objects if o.name not in ('Mesh_0050','Mesh_0051')]
pts=[v.co for o in body_parts for v in o.data.vertices];lo=Vector([min(v[i] for v in pts) for i in range(3)]);hi=Vector([max(v[i] for v in pts) for i in range(3)]);length=hi.x-lo.x;pivot=Vector(((hi.x+lo.x)/2,(hi.y+lo.y)/2,lo.z))
# Source rotor hubs: main (+Z=257,+Y=375); tail (+Z=-894,+Y=446,+X=24).
rotors={'Mesh_0051':('main-rotor',Vector((257,0,375))), 'Mesh_0050':('tail-rotor',Vector((-894,24,446)))}
for o in objects:
 for v in o.data.vertices:v.co=(v.co-pivot)/length
 if o.name in rotors:
  name,hub=rotors[o.name];hub=(hub-pivot)/length
  for v in o.data.vertices:v.co-=hub
  o.location=hub;o.name=name
 else:o.name='body-'+o.name
 o.data.validate();o.data.update()
for o in list(bpy.context.scene.objects):
 if o not in objects:bpy.data.objects.remove(o,do_unlink=True)
# Batch static exterior into two materials while retaining rotor pivots.
bpy.ops.object.select_all(action='DESELECT')
for o in body_parts:o.select_set(True)
bpy.context.view_layer.objects.active=body_parts[0];bpy.ops.object.join();bpy.context.object.name='seahawk-fuselage'
bpy.ops.object.select_all(action='SELECT')
file=out/'seahawk.glb'
bpy.ops.export_scene.gltf(filepath=str(file),export_format='GLB',use_selection=True,export_yup=True,export_animations=False,export_cameras=False,export_lights=False,export_apply=True)
meshes=[o for o in bpy.context.scene.objects if o.type=='MESH']
for o in meshes:o.data.calc_loop_triangles()
report=dict(sourceTriangles=original,triangles=sum(len(o.data.loop_triangles) for o in meshes),bytes=file.stat().st_size,bodyDimensionsXYZ=[1,(hi.z-lo.z)/length,(hi.y-lo.y)/length],axis='Y-up, +X nose, wheels grounded',mainRotorAxis='Y',tailRotorAxis='Z',notes='Detailed cabin removed, geometry simplified, diffuse atlas 1024px JPEG, opaque glass, independent centered rotor pivots; original source unmodified.')
(out/'manifest.json').write_text(json.dumps(report,indent=2)+'\n');(out/'body.jpg').unlink();print('SEAHAWK',json.dumps(report))
