"""Blender: --python scripts/convert-cheetah.py -- SOURCE_DIR OUTPUT_DIR.
Read-only FBX conversion; +X forward, Y-up, grounded, unit length.
"""
import bpy, json, pathlib, sys
from mathutils import Vector
source, out = map(lambda p: pathlib.Path(p).resolve(), sys.argv[sys.argv.index('--')+1:])
out.mkdir(parents=True, exist_ok=True)
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.fbx(filepath=str(source/'source/Cheetah_w_Shadow.fbx'))
objects=[o for o in bpy.context.scene.objects if o.type=='MESH' and o.name!='Cheetah_Shadow']
original=0
# A compact diffuse atlas keeps tire, brake and trim details. Normal/metal maps
# are replaced by material constants at this miniature traffic scale.
image=bpy.data.images.load(str(source/'textures/Cheetah_D.png'),check_existing=False)
image.scale(1024,1024); image.filepath_raw=str(out/'atlas.jpg'); image.file_format='JPEG'; image.save()
bpy.data.images.remove(image); image=bpy.data.images.load(str(out/'atlas.jpg'),check_existing=False)
specs={
 'Cheetah_Body':('cheetah-paint',(0.8,0.025,0.012,1),.35,.28),
 'Cheetah_Plastic':('cheetah-plastic',(.025,.028,.035,1),0,.65),
 'Cheetah_Black':('cheetah-black',(.015,.018,.023,1),0,.8),
 'Cheetah_Chrome':('cheetah-chrome',(.5,.55,.6,1),.8,.28),
 'Cheetah_Glass':('cheetah-glass',(.025,.055,.085,1),.15,.15),
 'Cheetah_Glass_Red':('cheetah-tail-lights',(.6,.008,.015,1),.1,.25),
 'Cheetah_Textures':('cheetah-details',(1,1,1,1),.05,.7),
}
materials={}
for source_name,(name,color,metal,rough) in specs.items():
 m=bpy.data.materials.new(name); m.use_nodes=True; b=m.node_tree.nodes.get('Principled BSDF')
 b.inputs['Base Color'].default_value=color; b.inputs['Metallic'].default_value=metal; b.inputs['Roughness'].default_value=rough
 if source_name=='Cheetah_Body': b.inputs['Coat Weight'].default_value=.35
 if source_name=='Cheetah_Textures':
  tex=m.node_tree.nodes.new('ShaderNodeTexImage'); tex.image=image; m.node_tree.links.new(tex.outputs['Color'],b.inputs['Base Color'])
 if source_name=='Cheetah_Glass_Red':
  b.inputs['Emission Color'].default_value=color; b.inputs['Emission Strength'].default_value=.3
 materials[source_name]=m
for o in objects:
 o.data.calc_loop_triangles(); original+=len(o.data.loop_triangles)
 o.data.transform(o.matrix_world); o.matrix_world.identity()
 old=list(o.data.materials); assignments=[next((i for i,k in enumerate(specs) if old[p.material_index].name.split('.')[0]==k),2) for p in o.data.polygons]
 o.data.materials.clear()
 for m in materials.values(): o.data.materials.append(m)
 for p,index in zip(o.data.polygons,assignments): p.material_index=index
 bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active=o
 n=len(o.data.loop_triangles)
 budget=4000 if o.name=='Body' else 700 if o.name.startswith('Wh_') else 1900 if o.name=='Details' else 200 if o.name.startswith('Caliper') else 500
 if n>budget:
  mod=o.modifiers.new('Traffic budget','DECIMATE'); mod.ratio=budget/n; bpy.ops.object.modifier_apply(modifier=mod.name)
 for attr in list(o.data.color_attributes): o.data.color_attributes.remove(attr)
bpy.ops.object.select_all(action='DESELECT')
for o in objects: o.select_set(True)
bpy.context.view_layer.objects.active=objects[0]; bpy.ops.object.join(); car=bpy.context.object
# Source nose +Y, left -X. Rotate -90 degrees about Z for +X nose.
for v in car.data.vertices: v.co.x,v.co.y=v.co.y,-v.co.x
lo=Vector([min(v.co[i] for v in car.data.vertices) for i in range(3)])
hi=Vector([max(v.co[i] for v in car.data.vertices) for i in range(3)])
length=hi.x-lo.x; pivot=Vector(((hi.x+lo.x)/2,(hi.y+lo.y)/2,lo.z))
for v in car.data.vertices: v.co=(v.co-pivot)/length
# Only the first UV map is used by the diffuse atlas. Drop five source extras.
for uv in list(car.data.uv_layers)[1:]: car.data.uv_layers.remove(uv)
car.name='generic-supercar-cheetah'; car.data.validate(); car.data.update()
mod=car.modifiers.new('Weighted normals','WEIGHTED_NORMAL'); mod.keep_sharp=True
bpy.ops.object.modifier_apply(modifier=mod.name)
file=out/'cheetah.glb'
bpy.ops.export_scene.gltf(filepath=str(file),export_format='GLB',use_selection=True,export_yup=True,export_animations=False,export_cameras=False,export_lights=False,export_apply=True)
car.data.calc_loop_triangles()
report=dict(sourceTriangles=original,triangles=len(car.data.loop_triangles),bytes=file.stat().st_size,dimensionsXYZ=[1,(hi.z-lo.z)/length,(hi.y-lo.y)/length],axis='Y-up, +X nose, grounded',texture='1024px embedded JPEG diffuse',notes='Geometry simplified, source shadow plane removed, PBR materials rebuilt; static wheels/doors.')
(out/'manifest.json').write_text(json.dumps(report,indent=2)+'\n'); (out/'atlas.jpg').unlink()
print('CHEETAH',json.dumps(report))
