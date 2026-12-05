"""blender -b --disable-autoexec -t 2 --python scripts/convert-class47.py -- DOWNLOAD_FOLDER OUTPUT_FOLDER
Exports shared locomotive and Mk2 coach templates in game-sized Y-up coordinates.
"""
import bpy,bmesh,json,math,pathlib,sys
import numpy as np
from mathutils import Vector,Matrix
source,out=map(lambda p:pathlib.Path(p).resolve(),sys.argv[sys.argv.index('--')+1:]);out.mkdir(parents=True,exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True);bpy.ops.import_scene.gltf(filepath=str(source/'source/BR47.glb'));bpy.context.view_layer.update()
originals=[o for o in bpy.context.scene.objects if o.type=='MESH' and len(o.data.materials)]
original_triangles=0
for o in originals:o.data.calc_loop_triangles();original_triangles+=len(o.data.loop_triangles)
# Imported GLB images are embedded; use those rather than the detached duplicate PNGs.
material_specs={
 'engine-body':('BR47_exterior_BaseColor',False),
 'coach-body':('T_Mk2_Exterior_BC',False),
 'engine-decals':('T_Class47_Exterior_Decals_BC',True),
 'engine-grill':('T_Class47_Grill_BC',True),
 'coach-decals':('T_Mk2_Decals_BC',True),
 'cab-glass':(None,False),'coach-windows':(None,False),
 'front-lamps':(None,False),'rear-lamps':(None,False),'coach-trim':(None,False),
}
materials={}
for kind,(image_name,alpha) in material_specs.items():
 mat=bpy.data.materials.new('class47-'+kind);mat.use_nodes=True
 bsdf=mat.node_tree.nodes.get('Principled BSDF');bsdf.inputs['Roughness'].default_value=.55;bsdf.inputs['Metallic'].default_value=.15
 if image_name:
  image=bpy.data.images[image_name].copy();w,h=image.size;limit=512 if alpha else 1024;factor=min(1,limit/max(w,h));image.scale(max(1,round(w*factor)),max(1,round(h*factor)))
  image.file_format='PNG' if alpha else 'JPEG';image.filepath_raw=str(out/(kind+('.png' if alpha else '.jpg')));image.save()
  optimized_path=image.filepath_raw;bpy.data.images.remove(image);image=bpy.data.images.load(optimized_path,check_existing=False)
  tex=mat.node_tree.nodes.new('ShaderNodeTexImage');tex.image=image;mat.node_tree.links.new(tex.outputs['Color'],bsdf.inputs['Base Color'])
  if alpha:mat.node_tree.links.new(tex.outputs['Alpha'],bsdf.inputs['Alpha']);mat.surface_render_method='DITHERED'
 elif kind in ['cab-glass','coach-windows']:
  bsdf.inputs['Base Color'].default_value=(.018,.04,.055,1);bsdf.inputs['Roughness'].default_value=.28;bsdf.inputs['Metallic'].default_value=.2
 elif kind in ['front-lamps','rear-lamps']:
  color=(1,.95,.8,1) if kind=='front-lamps' else (.8,.02,.02,1);bsdf.inputs['Base Color'].default_value=color;bsdf.inputs['Emission Color'].default_value=color;bsdf.inputs['Emission Strength'].default_value=.6
 else:bsdf.inputs['Base Color'].default_value=(.13,.09,.07,1)
 materials[kind]=mat
locos=[o for o in originals if 'Cab' not in o.name and any(m and m.name=='exterior_blue' for m in o.data.materials)]
coaches=sorted([o for o in originals if o.name.startswith('SK_BR_MK2a_FK')],key=lambda o:o.name)
if len(locos)!=2 or len(coaches)!=2:raise RuntimeError('Unexpected Class 47 source layout')
report=[]
for variant,objects,budget in [('locomotive',locos,17000),('coach',[coaches[0]],13000)]:
 verts=[]
 for obj in objects:verts.extend(obj.matrix_world@v.co for v in obj.data.vertices)
 coords=np.array([tuple(v) for v in verts]);center=coords.mean(axis=0)
 # Align the coach's posed source layout to a straight local +X centreline.
 cov=np.cov(coords[:,:2].T);vals,axes=np.linalg.eigh(cov);axis=axes[:,np.argmax(vals)];axis=axis if axis[0]>=0 else -axis
 angle=math.atan2(axis[1],axis[0]);rotate=Matrix.Rotation(-angle,4,'Z')
 transformed=[rotate@v for v in verts];lo=Vector(tuple(min(v[i] for v in transformed) for i in range(3)));hi=Vector(tuple(max(v[i] for v in transformed) for i in range(3)))
 pivot=Vector(((lo.x+hi.x)/2,(lo.y+hi.y)/2,lo.z));scale=Vector((.66/(hi.x-lo.x),.215/(hi.y-lo.y),.265/(hi.z-lo.z)))
 parts=[];source_count=0
 for obj in objects:
  mesh=obj.data.copy();mesh.transform(rotate@obj.matrix_world);mesh.calc_loop_triangles();source_count+=len(mesh.loop_triangles)
  clone=bpy.data.objects.new(variant+'-baked',mesh);bpy.context.scene.collection.objects.link(clone)
  old=list(mesh.materials);assignments=[]
  for poly in mesh.polygons:
   name=old[poly.material_index].name
   if name=='exterior_blue':kind='engine-body'
   elif name=='carriage outside':kind='coach-body'
   elif name.startswith('MI_Class47_Glass'):
    kind='front-lamps' if poly.center.x>pivot.x else 'rear-lamps'
    if poly.center.z>1.8 or abs(poly.center.x-pivot.x)<(hi.x-lo.x)*.42:kind='cab-glass'
   elif name.startswith('MI_Class47_Grill'):kind='engine-grill'
   elif name.startswith('MI_Class47_Exterior_Decals'):kind='engine-decals'
   elif name=='MI_Mk2_Glass':kind='coach-windows'
   elif name=='MI_Mk2_Decals':kind='coach-decals'
   else:kind='coach-trim'
   assignments.append(list(materials).index(kind))
  mesh.materials.clear()
  for m in materials.values():mesh.materials.append(m)
  for poly,index in zip(mesh.polygons,assignments):poly.material_index=index
  # Separate first so glass and labels retain their low-poly shapes during simplification.
  bpy.ops.object.select_all(action='DESELECT');clone.select_set(True);bpy.context.view_layer.objects.active=clone
  bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT');bpy.ops.mesh.separate(type='MATERIAL');bpy.ops.object.mode_set(mode='OBJECT')
  parts.extend(list(bpy.context.selected_objects))
 for part in parts:
  kind=part.data.materials[0].name.removeprefix('class47-')
  # Separate-by-material keeps unused slots in Blender: use the actual first face slot.
  if part.data.polygons:kind=part.data.materials[part.data.polygons[0].material_index].name.removeprefix('class47-')
  part.name='class47-'+kind
  part.data.calc_loop_triangles();count=len(part.data.loop_triangles)
  bpy.ops.object.select_all(action='DESELECT');part.select_set(True);bpy.context.view_layer.objects.active=part
  if kind in ['engine-body','coach-body']:
   mod=part.modifiers.new('Browser triangle budget','DECIMATE');mod.ratio=min(1,budget/max(1,count));bpy.ops.object.modifier_apply(modifier=mod.name)
  for vertex in part.data.vertices:vertex.co=(vertex.co-pivot)*scale
  for attribute in list(part.data.color_attributes):part.data.color_attributes.remove(attribute)
  for uv in list(part.data.uv_layers)[1:]:part.data.uv_layers.remove(uv)
  if part.data.uv_layers:part.data.uv_layers[0].active_render=True
  part.data.validate(clean_customdata=True);part.data.update()
  normal=part.modifiers.new('Weighted exterior normals','WEIGHTED_NORMAL');normal.keep_sharp=True;bpy.ops.object.modifier_apply(modifier=normal.name)
 # Add separate cab marker lamps so the game can switch lead/tail colors on reversal.
 if variant=='locomotive':
  for sign,kind in [(1,'front-lamps'),(-1,'rear-lamps')]:
   for side in [-1,1]:
    bpy.ops.mesh.primitive_uv_sphere_add(segments=8,ring_count=4,radius=.005,location=(sign*.329,side*.065,.115))
    light=bpy.context.object;light.data.materials.append(materials[kind]);bpy.ops.object.transform_apply(location=True,rotation=True,scale=True);parts.append(light)
 # Batch the few shared material groups within each template.
 merged=[]
 groups={material:[] for material in materials.values()}
 for part in parts:
  if part.data.polygons:groups[part.data.materials[part.data.polygons[0].material_index]].append(part)
 for material,group in groups.items():
  if not group:continue
  bpy.ops.object.select_all(action='DESELECT')
  for part in group:part.select_set(True)
  bpy.context.view_layer.objects.active=group[0]
  if len(group)>1:bpy.ops.object.join()
  obj=bpy.context.object;obj.name=material.name;merged.append(obj)
 parts=merged
 bpy.ops.object.select_all(action='DESELECT')
 for part in parts:part.select_set(True)
 file=out/(variant+'.glb')
 bpy.ops.export_scene.gltf(filepath=str(file),export_format='GLB',use_selection=True,export_yup=True,export_animations=False,export_skins=False,export_cameras=False,export_lights=False)
 triangles=0
 for part in parts:part.data.calc_loop_triangles();triangles+=len(part.data.loop_triangles)
 report.append(dict(file=file.name,triangles=triangles,sourceTriangles=source_count,bytes=file.stat().st_size))
 for part in parts:bpy.data.objects.remove(part,do_unlink=True)
manifest=dict(author='Yakpower (Alexios_Apokaukos)',source='https://sketchfab.com/3d-models/british-rail-class-47-af36735489404fd9bc5dd6aa8e76295c',license='CC-BY-4.0',originalTriangles=original_triangles,
 coordinates='Y-up, +X forward, centred X/Z, wheels at Y=0; .66-unit long game-sized templates',
 modifications='Removed cab interiors, skeletons and duplicate posed coach; simplified body geometry; preserved glass and labels; rebuilt PBR materials/lamps; resized diffuse and alpha textures; aligned coach centreline; baked transforms/normals; fitted miniature railway; exported locomotive and reusable Mk2 coach GLBs.',templates=report)
(out/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n');print('CLASS47_EXPORT',json.dumps(manifest))

# Intermediate images are embedded in the GLBs; do not ship duplicate downloads.
for kind,(image_name,alpha) in material_specs.items():
 if image_name:(out/(kind+('.png' if alpha else '.jpg'))).unlink(missing_ok=True)
