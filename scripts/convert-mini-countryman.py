"""Blender --python scripts/convert-mini-countryman.py -- SOURCE_DIR OUTPUT_DIR.
Imports supplied zip in a temporary directory; never modifies the source.
"""
import bpy, json, math, pathlib, sys, tempfile, zipfile
from mathutils import Vector
source,out=map(lambda p:pathlib.Path(p).resolve(),sys.argv[sys.argv.index('--')+1:]);out.mkdir(parents=True,exist_ok=True)
tmp=tempfile.TemporaryDirectory(prefix='cityzen-mini-');folder=pathlib.Path(tmp.name).resolve()
with zipfile.ZipFile(source/'source/Unity2Skfb.zip') as z:
 for name in z.namelist():
  if not (folder/name).resolve().is_relative_to(folder): raise ValueError('Unsafe archive path')
 z.extractall(folder)
bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.gltf(filepath=str(folder/'Unity2Skfb.gltf'))
all_objects=[o for o in bpy.context.scene.objects if o.type=='MESH']
for o in all_objects:o.data.calc_loop_triangles()
original=sum(len(o.data.loop_triangles) for o in all_objects)
max_tire=max(len(o.data.loop_triangles) for o in all_objects if o.name.startswith('Tire_'))
objects=[o for o in all_objects if not o.name.startswith(('Interior','SteeringWheel')) and (not o.name.startswith('Tire_') or len(o.data.loop_triangles)==max_tire)]
# Rebuild miniature-scale PBR and retain only the visible exterior diffuse maps.
specs={
 'paint':((.015,.16,.04,1),.3,.3), 'roof':((.65,.015,.02,1),.2,.3),
 'black':((.018,.022,.028,1),0,.7), 'glass':((.025,.055,.08,1),.15,.18),
 'chrome':((.5,.55,.6,1),.8,.28),'rubber':((.012,.014,.018,1),0,.95),
 'red':((.65,.008,.015,1),.1,.25),
}
mats={}
for kind,(color,metal,rough) in specs.items():
 m=bpy.data.materials.new('mini-'+kind);m.use_nodes=True;b=m.node_tree.nodes.get('Principled BSDF')
 b.inputs['Base Color'].default_value=color;b.inputs['Metallic'].default_value=metal;b.inputs['Roughness'].default_value=rough
 if kind in ('paint','roof'):b.inputs['Coat Weight'].default_value=.3
 if kind=='red':b.inputs['Emission Color'].default_value=color;b.inputs['Emission Strength'].default_value=.3
 mats[kind]=m
textures={
 'badge':('32846_Car_Mini_CountrymanJCW_2017_Badge_D 1.png',256,True),
 'lights':('32850_Car_Mini_CountrymanJCW_2017_Light_SetA_D.jpg',512,False),
 'plate':('32860_Shared_Car_LicensePlate_Option01_D.jpg',128,False),
 'rim-badge':('32842_Car_Mini_CountrymanJCW_2017_RimBadge_D 1.png',128,True),
}
files=[]
for kind,(name,size,alpha) in textures.items():
 image=bpy.data.images.load(str(folder/name),check_existing=False);w,h=image.size;factor=min(1,size/max(w,h));image.scale(max(1,int(w*factor)),max(1,int(h*factor)))
 file=out/(kind+('.png' if alpha else '.jpg'));image.filepath_raw=str(file);image.file_format='PNG' if alpha else 'JPEG';image.save();bpy.data.images.remove(image)
 image=bpy.data.images.load(str(file),check_existing=False);files.append(file)
 m=bpy.data.materials.new('mini-'+kind);m.use_nodes=True;b=m.node_tree.nodes.get('Principled BSDF');b.inputs['Roughness'].default_value=.45
 tex=m.node_tree.nodes.new('ShaderNodeTexImage');tex.image=image;m.node_tree.links.new(tex.outputs['Color'],b.inputs['Base Color'])
 if alpha:
  m.node_tree.links.new(tex.outputs['Alpha'],b.inputs['Alpha']);m.surface_render_method='DITHERED'
 mats[kind]=m

def kind_for(name):
 name=name.split('.')[0]
 if name=='mini-rubber':return 'rubber'
 if name=='Rebel Green':return 'paint'
 if name=='Car Paint':return 'roof'
 if name=='Red Glass':return 'red'
 if name in ('Glass','glass_18'):return 'glass'
 if name.startswith('Tire_'):return 'rubber'
 if name in ('Chrome','Chrome1Mtl_24','Metal','New Material 1'):return 'chrome'
 if 'Badge_D' in name:return 'rim-badge' if 'RimBadge' in name else 'badge'
 if 'LicensePlate' in name:return 'plate'
 if 'Light_SetA' in name:return 'lights'
 return 'black'

baked=[]
for obj in objects:
 mesh=obj.data.copy();mesh.transform(obj.matrix_world)
 if obj.name.startswith('Tire_'):
  # Dense overlapping source tread collapses into spikes. Retain its bounds
  # with a smooth six-ring tire profile; original imported rims remain intact.
  lo=Vector([min(v.co[i] for v in mesh.vertices) for i in range(3)]);hi=Vector([max(v.co[i] for v in mesh.vertices) for i in range(3)])
  center=(lo+hi)/2;half=(hi.x-lo.x)/2;radius=max(hi.y-lo.y,hi.z-lo.z)/2
  profile=[(-half,.82),(-half,.92),(-half*.7,1),(half*.7,1),(half,.92),(half,.82)]
  verts=[(center.x+x,center.y+radius*r*math.cos(2*math.pi*j/40),center.z+radius*r*math.sin(2*math.pi*j/40)) for x,r in profile for j in range(40)]
  faces=[(i*40+j,i*40+(j+1)%40,((i+1)%6)*40+(j+1)%40,((i+1)%6)*40+j) for i in range(6) for j in range(40)]
  bpy.data.meshes.remove(mesh);mesh=bpy.data.meshes.new('mini-smooth-tire');mesh.from_pydata(verts,[],faces);mesh.materials.append(mats['rubber'])
  for p in mesh.polygons:p.use_smooth=True
 o=bpy.data.objects.new(obj.name+'-baked',mesh);bpy.context.scene.collection.objects.link(o);baked.append(o)
 old=list(mesh.materials);keys=list(mats);assignments=[keys.index(kind_for(old[p.material_index].name)) for p in mesh.polygons]
 mesh.materials.clear()
 for m in mats.values():mesh.materials.append(m)
 for p,index in zip(mesh.polygons,assignments):p.material_index=index
 mesh.calc_loop_triangles();n=len(mesh.loop_triangles)
 budget=750 if obj.name.startswith('Tire_') else 550 if obj.name.startswith('Wheel') else max(80,int(n*.25))
 bpy.ops.object.select_all(action='DESELECT');o.select_set(True);bpy.context.view_layer.objects.active=o
 if n>budget:
  mod=o.modifiers.new('Traffic budget','DECIMATE');mod.ratio=budget/n;bpy.ops.object.modifier_apply(modifier=mod.name)
 for attr in list(mesh.color_attributes):mesh.color_attributes.remove(attr)
 for uv in list(mesh.uv_layers)[1:]:mesh.uv_layers.remove(uv)
for o in list(bpy.context.scene.objects):
 if o not in baked:bpy.data.objects.remove(o,do_unlink=True)
bpy.ops.object.select_all(action='DESELECT')
for o in baked:o.select_set(True)
bpy.context.view_layer.objects.active=baked[0];bpy.ops.object.join();car=bpy.context.object
# Source nose +Y, rotate about Z to nose +X.
for v in car.data.vertices:v.co.x,v.co.y=v.co.y,-v.co.x
lo=Vector([min(v.co[i] for v in car.data.vertices) for i in range(3)]);hi=Vector([max(v.co[i] for v in car.data.vertices) for i in range(3)])
length=hi.x-lo.x;pivot=Vector(((hi.x+lo.x)/2,(hi.y+lo.y)/2,lo.z))
for v in car.data.vertices:v.co=(v.co-pivot)/length
car.name='mini-countryman-jcw';car.data.validate();car.data.update()
mod=car.modifiers.new('Weighted normals','WEIGHTED_NORMAL');mod.keep_sharp=True;bpy.ops.object.modifier_apply(modifier=mod.name)
file=out/'mini-countryman.glb'
bpy.ops.export_scene.gltf(filepath=str(file),export_format='GLB',use_selection=True,export_yup=True,export_animations=False,export_cameras=False,export_lights=False,export_apply=True)
car.data.calc_loop_triangles()
report=dict(sourceTriangles=original,triangles=len(car.data.loop_triangles),bytes=file.stat().st_size,dimensionsXYZ=[1,(hi.z-lo.z)/length,(hi.y-lo.y)/length],axis='Y-up, +X nose, grounded',notes='Overlapping tires and cabin interior removed; exterior decimated, tire tread rebuilt as smooth rings, PBR rebuilt, diffuse textures reduced to 128–512px, transforms baked; static wheels/doors.')
(out/'manifest.json').write_text(json.dumps(report,indent=2)+'\n')
for file in files:file.unlink()
print('MINI',json.dumps(report))
