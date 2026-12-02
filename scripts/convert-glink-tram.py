"""blender -b --disable-autoexec -t 2 --python scripts/convert-glink-tram.py -- DOWNLOAD_FOLDER OUTPUT_FOLDER
Keeps seven articulated sections, exporting game-sized, Y-up GLB geometry.
"""
import bpy
import bmesh
import json
import pathlib
import sys
from mathutils import Vector

source,out=map(lambda p:pathlib.Path(p).resolve(),sys.argv[sys.argv.index('--')+1:]);out.mkdir(parents=True,exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=str(next((source/'source').glob('*.fbx'))),use_anim=False)
bpy.context.view_layer.update()
SX,SY,SZ=0.04,0.077,0.067
bodies=['glink_seg1_lod0.001','glink_seg2_lod0.001','glink_seg5_lod0','glink_seg4_lod0','glink_seg3_lod0','glink_seg2_lod0','glink_seg1_lod0']
centers=[]
for name in bodies:
 obj=bpy.data.objects[name];points=[obj.matrix_world@Vector(c) for c in obj.bound_box]
 centers.append((min(p.x for p in points)+max(p.x for p in points))/2)
originals=[o for o in bpy.context.scene.objects if o.type=='MESH'];original_triangles=0
for o in originals:o.data.calc_loop_triangles();original_triangles+=len(o.data.loop_triangles)
materials={}
for i in [1,2,3]:
 im=bpy.data.images.load(str(source/f'textures/glink0{i}_albedo_opacity.png'));im.scale(1024,1024)
 im.file_format='JPEG';im.filepath_raw=str(out/f'glink0{i}-1024.jpg');im.save()
 mat=bpy.data.materials.new(f'glink-exterior-{i}');mat.use_nodes=True
 bsdf=mat.node_tree.nodes.get('Principled BSDF');bsdf.inputs['Roughness'].default_value=.6;bsdf.inputs['Metallic'].default_value=.15
 tex=mat.node_tree.nodes.new('ShaderNodeTexImage');tex.image=im;mat.node_tree.links.new(tex.outputs['Color'],bsdf.inputs['Base Color'])
 materials[f'exterior-{i}']=mat
for kind,color in [('windows',(.018,.055,.065,1)),('cab-glass',(.018,.055,.065,1)),('lamps',(1,.95,.8,1))]:
 mat=bpy.data.materials.new('glink-'+kind);mat.use_nodes=True
 bsdf=mat.node_tree.nodes.get('Principled BSDF');bsdf.inputs['Base Color'].default_value=color;bsdf.inputs['Roughness'].default_value=.35
 if kind=='lamps':bsdf.inputs['Emission Color'].default_value=color;bsdf.inputs['Emission Strength'].default_value=.6
 materials[kind]=mat
sections=[[] for _ in bodies]
for obj in originals:
 if not obj.data.polygons or any(m and ('interior' in m.name or m.name=='Please Read') for m in obj.data.materials):continue
 pts=[obj.matrix_world@Vector(c) for c in obj.bound_box];cx=sum(p.x for p in pts)/8
 section=min(range(7),key=lambda i:abs(cx-centers[i]))
 old_name=obj.data.materials[0].name
 kind='lamps' if '_lights_' in obj.name else 'windows' if '_window_' in obj.name else 'exterior-'+old_name[-1]
 mesh=obj.data.copy();mesh.transform(obj.matrix_world)
 clone=bpy.data.objects.new('glink-part',mesh);bpy.context.scene.collection.objects.link(clone)
 mesh.materials.clear();mesh.materials.append(materials[kind])
 for p in mesh.polygons:p.material_index=0
 for v in mesh.vertices:
  # Rear cab is normalized to +X and rotated outward at runtime.
  flip=-1 if section==6 else 1
  v.co=Vector(((v.co.x-centers[section])*SX*flip,v.co.y*SY*flip,(v.co.z+0.03038)*SZ))
 if kind=='windows' and section in (0,6) and 'seg1_window' in obj.name:
  cab_mesh=mesh.copy();cab=bpy.data.objects.new('glink-cab-glass',cab_mesh);bpy.context.scene.collection.objects.link(cab)
  for data,remove_cab in [(mesh,True),(cab_mesh,False)]:
   bm=bmesh.new();bm.from_mesh(data);bm.normal_update()
   bmesh.ops.delete(bm,geom=[f for f in bm.faces if (abs(f.normal.x)>.5)==remove_cab],context='FACES')
   bm.to_mesh(data);bm.free();data.update()
  cab_mesh.materials.clear();cab_mesh.materials.append(materials['cab-glass']);sections[section].append((cab,'cab-glass'))
 mesh.validate(clean_customdata=True);mesh.update();sections[section].append((clone,kind))
roots=[];report=[]
for i,parts in enumerate(sections):
 root=bpy.data.objects.new(f'glink-section-{i}',None);bpy.context.scene.collection.objects.link(root);roots.append(root)
 triangles=0
 for kind in materials:
  objects=[obj for obj,k in parts if k==kind and len(obj.data.polygons)]
  if not objects:continue
  bpy.ops.object.select_all(action='DESELECT')
  for obj in objects:obj.select_set(True)
  bpy.context.view_layer.objects.active=objects[0]
  if len(objects)>1:bpy.ops.object.join()
  obj=bpy.context.object;obj.name=f'glink-{kind}';obj.parent=root
  if kind in ['windows','cab-glass','lamps']:
   for uv in list(obj.data.uv_layers):obj.data.uv_layers.remove(uv)
  obj.data.validate(clean_customdata=True);obj.data.update();obj.data.calc_loop_triangles();triangles+=len(obj.data.loop_triangles)
 report.append(dict(section=i,triangles=triangles,offset=round((centers[0]-centers[i])*SX,6)))
bpy.ops.object.select_all(action='DESELECT')
for root in roots:
 root.select_set(True)
 for obj in root.children:obj.select_set(True)
file=out/'glink-tram.glb'
bpy.ops.export_scene.gltf(filepath=str(file),export_format='GLB',use_selection=True,export_yup=True,
 export_animations=False,export_cameras=False,export_lights=False,export_image_format='JPEG',export_jpeg_quality=88)
manifest=dict(author='JoTrain',source='https://sketchfab.com/3d-models/none-a6299a7c02564329891de44e837dbf6d',license='CC-BY-4.0 (included creator credit)',
 originalTriangles=original_triangles,optimizedTriangles=sum(r['triangles'] for r in report),bytes=file.stat().st_size,
 coordinates='Y-up, game-sized sections, centered on each articulation section; rear cab normalized to +X',sections=report,
 modifications='Removed interiors and credit plane; omitted source animations; relinked and resized three exterior atlases to 1024px JPEG; separated seven articulated sections; rebuilt PBR passenger windows, dark cab glass and lamps; merged by material; fitted miniature rail gauge; baked transforms; converted FBX to GLB.')
(out/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n');print('GLINK_EXPORT',json.dumps(manifest))
