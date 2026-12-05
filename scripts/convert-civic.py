"""Blender --python scripts/convert-civic.py -- SOURCE.glb OUTPUT_DIR.
Read-only import, simplified static traffic model, Y-up and +X forward.
"""
import bpy,json,pathlib,sys
from mathutils import Vector
source,out=map(lambda p:pathlib.Path(p).resolve(),sys.argv[sys.argv.index('--')+1:]);out.mkdir(parents=True,exist_ok=True)
bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.gltf(filepath=str(source))
all_objects=[o for o in bpy.context.scene.objects if o.type=='MESH']
for o in all_objects:o.data.calc_loop_triangles()
original=sum(len(o.data.loop_triangles) for o in all_objects)
objects=[o for o in all_objects if not o.name.startswith('interior') and o.name not in ('mirror00','mirror01')]
specs={
 'paint':((.45,.06,.04,1),.25,.35),'trim':((.025,.03,.04,1),0,.7),
 'rubber':((.012,.015,.019,1),0,.95),'glass':((.025,.055,.08,1),.12,.2),
 'chrome':((.55,.6,.65,1),.8,.3),'rim':((.4,.44,.5,1),.7,.35),
 'lamp':((.85,.9,1,1),.1,.25),'amber':((.9,.25,.01,1),.1,.3),
 'red':((.65,.01,.015,1),.1,.3),'plate':((.8,.83,.78,1),0,.7),
}
mats={}
for kind,(color,metal,rough) in specs.items():
 m=bpy.data.materials.new('civic-'+kind);m.use_nodes=True;b=m.node_tree.nodes.get('Principled BSDF');b.inputs['Base Color'].default_value=color;b.inputs['Metallic'].default_value=metal;b.inputs['Roughness'].default_value=rough
 if kind=='paint':b.inputs['Coat Weight'].default_value=.3
 if kind in ('lamp','amber','red'):b.inputs['Emission Color'].default_value=color;b.inputs['Emission Strength'].default_value=.25
 mats[kind]=m
mapping={'Material.001':'paint','Material.002':'trim','Material.011':'rubber','Material.004':'glass','Material.003':'glass','Material.009':'chrome','Material.008':'chrome','Material.010':'rim','Material.005':'lamp','Material.006':'amber','Material.007':'red'}
keys=list(mats)
for o in objects:
 o.data=o.data.copy();mesh=o.data;mesh.transform(o.matrix_world);o.parent=None;o.matrix_world.identity()
 old=list(mesh.materials);assignments=[keys.index(mapping.get(old[p.material_index].name,'plate' if o.name.startswith('LicPlate') else 'trim')) for p in mesh.polygons]
 mesh.materials.clear()
 for m in mats.values():mesh.materials.append(m)
 for p,index in zip(mesh.polygons,assignments):p.material_index=index
 mesh.calc_loop_triangles();n=len(mesh.loop_triangles)
 budget=6500 if o.name=='body00' else 2500 if o.name=='body06' else 750 if o.name.startswith('tire') else max(30,min(500,int(n*.055)))
 bpy.ops.object.select_all(action='DESELECT');o.select_set(True);bpy.context.view_layer.objects.active=o
 if n>budget:
  mod=o.modifiers.new('Traffic budget','DECIMATE');mod.ratio=budget/n;bpy.ops.object.modifier_apply(modifier=mod.name)
 for uv in list(mesh.uv_layers):mesh.uv_layers.remove(uv)
 for attr in list(mesh.color_attributes):mesh.color_attributes.remove(attr)
for o in list(bpy.context.scene.objects):
 if o not in objects:bpy.data.objects.remove(o,do_unlink=True)
bpy.ops.object.select_all(action='DESELECT')
for o in objects:o.select_set(True)
bpy.context.view_layer.objects.active=objects[0];bpy.ops.object.join();car=bpy.context.object
# Source nose -Y. Rotate +90 degrees about Z to face +X.
for v in car.data.vertices:v.co.x,v.co.y=-v.co.y,v.co.x
lo=Vector([min(v.co[i] for v in car.data.vertices) for i in range(3)]);hi=Vector([max(v.co[i] for v in car.data.vertices) for i in range(3)]);length=hi.x-lo.x;pivot=Vector(((hi.x+lo.x)/2,(hi.y+lo.y)/2,lo.z))
for v in car.data.vertices:v.co=(v.co-pivot)/length
car.name='honda-civic-dx';car.data.validate();car.data.update()
mod=car.modifiers.new('Weighted normals','WEIGHTED_NORMAL');mod.keep_sharp=True;bpy.ops.object.modifier_apply(modifier=mod.name)
file=out/'civic.glb'
bpy.ops.export_scene.gltf(filepath=str(file),export_format='GLB',use_selection=True,export_yup=True,export_texcoords=False,export_animations=False,export_cameras=False,export_lights=False,export_apply=True)
car.data.calc_loop_triangles()
report=dict(sourceTriangles=original,triangles=len(car.data.loop_triangles),bytes=file.stat().st_size,dimensionsXYZ=[1,(hi.z-lo.z)/length,(hi.y-lo.y)/length],axis='Y-up, +X nose, grounded',license='CC-BY-NC-SA-4.0',notes='Cabin removed; geometry simplified; transmission shaders replaced with opaque miniature PBR; no textures/decoders; static wheels/doors.')
(out/'manifest.json').write_text(json.dumps(report,indent=2)+'\n');print('CIVIC',json.dumps(report))
