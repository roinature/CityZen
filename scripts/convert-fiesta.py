"""Blender -b --python scripts/convert-fiesta.py -- MESHES.json TEXTURE_DIR OUTPUT_DIR.
First extract source/FIESTA.zip and run prepare-fiesta.mjs on its ASCII FBX.
"""
import bpy, json, pathlib, sys
from mathutils import Vector
source,textures,out=[pathlib.Path(p).resolve() for p in sys.argv[sys.argv.index('--')+1:]]
out.mkdir(parents=True,exist_ok=True)
bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
meshes=json.loads(source.read_text());materials={};objects=[];original=0
for item in meshes:
 # Source nose is +Z. Map it to Blender +X (glTF +X), with +Y as height.
 # The opposite signs make the rear lead despite correct traffic headings.
 p=item['positions'];verts=[(p[i+2],p[i],p[i+1]) for i in range(0,len(p),3)]
 indices=item['indices'] or list(range(len(verts)));faces=[indices[i:i+3] for i in range(0,len(indices),3)];original+=len(faces)
 mesh=bpy.data.meshes.new(item['name']);mesh.from_pydata(verts,[],faces);mesh.update()
 obj=bpy.data.objects.new(item['name'],mesh);bpy.context.collection.objects.link(obj);objects.append(obj)
 for spec in item['materials']:
  name=spec['name']
  if name not in materials:
   mat=bpy.data.materials.new('fiesta-paint' if name=='FIESTA' else 'fiesta-'+name);mat.use_nodes=True
   shader=mat.node_tree.nodes.get('Principled BSDF');shader.inputs['Base Color'].default_value=(*spec['color'],1);shader.inputs['Roughness'].default_value=.45
   if name=='FIESTA':shader.inputs['Metallic'].default_value=.3;shader.inputs['Coat Weight'].default_value=.4
   elif name=='vidrios':shader.inputs['Base Color'].default_value=(.025,.055,.08,1);shader.inputs['Metallic'].default_value=.15;shader.inputs['Roughness'].default_value=.18
   elif name=='cromo':shader.inputs['Metallic'].default_value=.8
   elif spec.get('texture'):
    filename=textures/(name+'.jpg');image=bpy.data.images.load(str(filename));w,h=image.size;factor=min(1,512/max(w,h));image.scale(max(1,int(w*factor)),max(1,int(h*factor)))
    tex=mat.node_tree.nodes.new('ShaderNodeTexImage');tex.image=image;mat.node_tree.links.new(tex.outputs['Color'],shader.inputs['Base Color'])
   materials[name]=mat
  mesh.materials.append(materials[name])
 for group in item['groups']:
  for i in range(group['start']//3,(group['start']+group['count'])//3):mesh.polygons[i].material_index=group['materialIndex']
 if item['uv']:
  uv=mesh.uv_layers.new();values=item['uv']
  for loop in mesh.loops:uv.data[loop.index].uv=values[loop.vertex_index*2:loop.vertex_index*2+2]
 bpy.ops.object.select_all(action='DESELECT');obj.select_set(True);bpy.context.view_layer.objects.active=obj
 bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT');bpy.ops.mesh.remove_doubles(threshold=.00001);bpy.ops.object.mode_set(mode='OBJECT')
 # Keep the silhouette and detailed texture mapping; reduce the dense alloy wheels.
 if item['materials'][0]['name']=='FIESTA_rin':
  mod=obj.modifiers.new('Traffic wheel budget','DECIMATE');mod.ratio=.4;bpy.ops.object.modifier_apply(modifier=mod.name)
 for face in mesh.polygons:face.use_smooth=True
bpy.ops.object.select_all(action='SELECT');bpy.context.view_layer.objects.active=objects[0];bpy.ops.object.join();car=bpy.context.object
lo=Vector([min(v.co[i] for v in car.data.vertices) for i in range(3)]);hi=Vector([max(v.co[i] for v in car.data.vertices) for i in range(3)]);length=hi.x-lo.x;pivot=Vector(((lo.x+hi.x)/2,(lo.y+hi.y)/2,lo.z))
for v in car.data.vertices:v.co=(v.co-pivot)/length
car.name='ford-fiesta-zetec-s';car.data.validate();car.data.update()
file=out/'fiesta.glb'
bpy.ops.export_scene.gltf(filepath=str(file),export_format='GLB',use_selection=True,export_yup=True,export_animations=False,export_cameras=False,export_lights=False)
car.data.calc_loop_triangles()
report=dict(sourceTriangles=original,triangles=len(car.data.loop_triangles),bytes=file.stat().st_size,dimensionsXYZ=[1,(hi.z-lo.z)/length,(hi.y-lo.y)/length],axis='Y-up, +X nose, grounded',license='Not included in supplied download; author and redistribution terms unverified',notes='Embedded textures capped at 512px; opaque glass; simplified alloy wheels; static wheels and doors.')
(out/'manifest.json').write_text(json.dumps(report,indent=2)+'\n');print('FIESTA',json.dumps(report))
