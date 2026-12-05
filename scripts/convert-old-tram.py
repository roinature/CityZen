"""blender -b --disable-autoexec -t 2 --python scripts/convert-old-tram.py -- DOWNLOAD_FOLDER OUTPUT_FOLDER"""
import bpy,bmesh,json,pathlib,sys,tempfile,zipfile,shutil
from mathutils import Vector
source,out=map(lambda p:pathlib.Path(p).resolve(),sys.argv[sys.argv.index('--')+1:]);out.mkdir(parents=True,exist_ok=True)
work=pathlib.Path(tempfile.mkdtemp(prefix='cityzen-old-tram-'))
with zipfile.ZipFile(source/'source/mp259.zip') as z:
 for name in ['mp259.obj','mp259.mtl']:(work/name).write_bytes(z.read(name))
bpy.ops.wm.read_factory_settings(use_empty=True);bpy.ops.wm.obj_import(filepath=str(work/'mp259.obj'))
bpy.context.view_layer.update();objects=[o for o in bpy.context.scene.objects if o.type=='MESH'];original=0
for o in objects:o.data.calc_loop_triangles();original+=len(o.data.loop_triangles)
points=[o.matrix_world@v.co for o in objects for v in o.data.vertices]
lo=Vector(tuple(min(p[i] for p in points) for i in range(3)));hi=Vector(tuple(max(p[i] for p in points) for i in range(3)))
center=Vector(((lo.x+hi.x)/2,(lo.y+hi.y)/2,lo.z));scale=Vector((.62/(hi.x-lo.x),.21/(hi.y-lo.y),.34/(hi.z-lo.z)))
materials={}
textures={**{k:k+'_Diffuse.png' for k in ['Carriage','Elements','Karet','Roga']},'Picture':'sd.png','Text1':'36.png','Text2':'Dacnoe.png','vh3':'vh3.png'}
for name in ['Carriage','Elements','Karet','Roga','Picture','Text1','Text2','vh3','Window','cab-glass','front-lamps','rear-lamps','Orange_Glass']:
 mat=bpy.data.materials.new('old-tram-'+name);mat.use_nodes=True;shader=mat.node_tree.nodes.get('Principled BSDF');shader.inputs['Roughness'].default_value=.65
 if name in textures:
  image=bpy.data.images.load(str(source/'textures'/textures[name]));w,h=image.size;limit=256 if name in ['Picture','Text1'] else 512 if name in ['Text2','vh3'] else 1024;factor=min(1,limit/max(w,h));image.scale(max(1,round(w*factor)),max(1,round(h*factor)))
  decal=name in ['Picture','Text1','Text2','vh3'];image.file_format='PNG' if decal else 'JPEG';image.filepath_raw=str(out/(name+('-1024.png' if decal else '-1024.jpg')));image.save()
  tex=mat.node_tree.nodes.new('ShaderNodeTexImage');tex.image=image;mat.node_tree.links.new(tex.outputs['Color'],shader.inputs['Base Color'])
  if decal:mat.node_tree.links.new(tex.outputs['Alpha'],shader.inputs['Alpha']);mat.surface_render_method='DITHERED'
  shader.inputs['Metallic'].default_value=.05 if name=='Karet' else .2
 elif name in ['Window','cab-glass']:
  shader.inputs['Base Color'].default_value=(.022,.05,.06,1);shader.inputs['Metallic'].default_value=.12;shader.inputs['Roughness'].default_value=.3
 elif name in ['front-lamps','rear-lamps']:
  color=(1,.94,.75,1) if name=='front-lamps' else (.8,.015,.02,1)
  shader.inputs['Base Color'].default_value=color;shader.inputs['Emission Color'].default_value=color;shader.inputs['Emission Strength'].default_value=.6
 else:shader.inputs['Base Color'].default_value=(.8,.18,.01,1)
 materials[name]=mat
for obj in objects:
 mesh=obj.data;old=[m.name for m in mesh.materials];mesh.transform(obj.matrix_world);obj.matrix_world.identity()
 assignments=[]
 for p in mesh.polygons:
  name=old[p.material_index]
  if name in ['Lamp_Glass','Emission']:
   name='front-lamps' if p.center.x>=center.x else 'rear-lamps'
  elif name=='Window' and abs(p.normal.x)>.5:name='cab-glass'
  assignments.append(list(materials).index(name))
 mesh.materials.clear()
 for mat in materials.values():mesh.materials.append(mat)
 for p,index in zip(mesh.polygons,assignments):p.material_index=index
 for v in mesh.vertices:v.co=(v.co-center)*scale
 bpy.ops.object.select_all(action='DESELECT');obj.select_set(True);bpy.context.view_layer.objects.active=obj
 mesh.calc_loop_triangles();count=len(mesh.loop_triangles)
 if count>100 and 'Window' not in old and not ('Carriage' in old and count<=2000):
  modifier=obj.modifiers.new('Browser geometry budget','DECIMATE');modifier.ratio=min(1,max(48,count*.045)/count);bpy.ops.object.modifier_apply(modifier=modifier.name)
 mesh.validate(clean_customdata=True);mesh.update()
bpy.ops.object.select_all(action='DESELECT')
for obj in objects:obj.select_set(True)
bpy.context.view_layer.objects.active=objects[0];bpy.ops.object.join();tram=bpy.context.object;tram.name='old-tram'
tram.data.validate(clean_customdata=True);tram.data.update()
normal=tram.modifiers.new('Weighted exterior normals','WEIGHTED_NORMAL');normal.keep_sharp=True;bpy.ops.object.modifier_apply(modifier=normal.name)
file=out/'old-tram.glb'
bpy.ops.export_scene.gltf(filepath=str(file),export_format='GLB',use_selection=True,export_yup=True,export_animations=False,export_cameras=False,export_lights=False,export_image_format='AUTO')
tram.data.calc_loop_triangles()
manifest=dict(author='FOXYSCA',source='https://sketchfab.com/3d-models/old-tram-9d8bdac6310a46ef9cc2aaf0f9c9768a',license='Sketchfab Free Standard',licenseURL='https://sketchfab.com/licenses',originalTriangles=original,triangles=len(tram.data.loop_triangles),bytes=file.stat().st_size,coordinates='Y-up, game-sized .62-unit length, centered X/Z, wheels at Y=0, forward +X',modifications='Simplified geometry; rebuilt PBR materials and lighting; relinked and resized textures to at most 1024px; preserved alpha decals; repaired mesh and normals; fitted miniature railway; converted OBJ to GLB.')
(out/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n');print('OLD_TRAM_EXPORT',json.dumps(manifest))

shutil.rmtree(work)
