"""Bind the user-supplied Tripo body to the existing explorer skeleton.

Blender -b --python-exit-code 1 --python scripts/build-player-body.py -- [source.glb]
The source is kept under assets-src/player (ignored); the runtime GLB shares all
explorer clips. Pose the donor down to the source arms, interpolate surface
weights, then inverse-skin into the unchanged explorer bind pose.
"""
import pathlib
import sys
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import barycentric_transform

ROOT = pathlib.Path(__file__).resolve().parent.parent
SOURCE = pathlib.Path(sys.argv[sys.argv.index('--') + 1]) if '--' in sys.argv else ROOT / 'client/assets-src/player/handsome-source.glb'
OUT = ROOT / 'client/public/models/explorer/player.glb'
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(ROOT / 'client/public/models/explorer/explorer.glb'))
arm = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
donor = max((o for o in bpy.context.scene.objects if o.type == 'MESH'), key=lambda o: len(o.data.vertices))
arm.animation_data_clear()
for p in arm.pose.bones:
    p.matrix_basis.identity()
for action in list(bpy.data.actions):
    bpy.data.actions.remove(action)
bpy.context.view_layer.update()
height = bpy.context.scene.get('height', 1.758)

# Match the source's relaxed arms without changing bind matrices or clip tracks.
for side, sign in [('L', 1), ('R', -1)]:
    for name, child, direction in [
        ('UpperArm', 'Forearm', Vector((sign * .075, -.015, -.28))),
        ('Forearm', 'Hand', Vector((sign * .025, -.025, -.25))),
    ]:
        p = arm.pose.bones[f'Bip01 {side} {name}']
        end = arm.pose.bones[f'Bip01 {side} {child}']
        bpy.context.view_layer.update()
        start_world = arm.matrix_world @ p.head
        current = arm.matrix_world @ end.head - start_world
        turn = current.rotation_difference(direction).to_matrix().to_4x4()
        p.matrix = arm.matrix_world.inverted() @ Matrix.Translation(start_world) @ turn @ Matrix.Translation(-start_world) @ arm.matrix_world @ p.matrix
        bpy.context.view_layer.update()

deforms = {p.name: arm.matrix_world @ p.matrix @ p.bone.matrix_local.inverted() @ arm.matrix_world.inverted() for p in arm.pose.bones}
evaluated = donor.evaluated_get(bpy.context.evaluated_depsgraph_get())
mesh = evaluated.to_mesh()
mesh.calc_loop_triangles()
positions = [donor.matrix_world @ v.co for v in mesh.vertices]
triangles = [tuple(t.vertices) for t in mesh.loop_triangles]
tree = BVHTree.FromPolygons(positions, triangles, all_triangles=True)
donor_weights = [{donor.vertex_groups[g.group].name: g.weight for g in v.groups if donor.vertex_groups[g.group].name in deforms} for v in donor.data.vertices]

existing = set(bpy.context.scene.objects)
bpy.ops.import_scene.gltf(filepath=str(SOURCE.resolve()))
body = next(o for o in bpy.context.scene.objects if o not in existing and o.type == 'MESH')
body.name = 'player_body'
# glTF import gives Z-up Blender coordinates; preserve the texture and normals.
body.data.transform(body.matrix_world)
body.matrix_world = Matrix.Identity(4)
lo = min(v.co.z for v in body.data.vertices)
scale = height / (max(v.co.z for v in body.data.vertices) - lo)
body.data.transform(Matrix.Diagonal((scale, scale, scale, 1)) @ Matrix.Translation((0, 0, -lo)))
for name in deforms:
    body.vertex_groups.new(name=name)
max_error = 0
for v in body.data.vertices:
    point = v.co.copy()
    nearest, _, index, _ = tree.find_nearest(point)
    tri = triangles[index]
    bary = barycentric_transform(nearest, *(positions[i] for i in tri), Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1)))
    weights = {}
    for i, w in zip(tri, bary):
        for name, value in donor_weights[i].items():
            weights[name] = weights.get(name, 0) + max(0, w) * value
    weights = sorted(weights.items(), key=lambda item: item[1], reverse=True)[:4]
    total = sum(w for _, w in weights)
    assert total > 0, f'Unweighted vertex {v.index}'
    blend = Matrix(((0, 0, 0, 0),) * 4)
    for name, w in weights:
        weight = w / total
        body.vertex_groups[name].add([v.index], weight, 'REPLACE')
        blend += deforms[name] * weight
    v.co = blend.inverted() @ point
    max_error = max(max_error, (blend @ v.co - point).length)
assert max_error < 1e-5, max_error
evaluated.to_mesh_clear()
for obj in list(existing):
    if obj != arm:
        bpy.data.objects.remove(obj, do_unlink=True)
for p in arm.pose.bones:
    p.matrix_basis.identity()
body.data.transform(arm.matrix_world.inverted())
body.parent = arm
body.matrix_parent_inverse = Matrix.Identity(4)
body.matrix_basis = Matrix.Identity(4)
mod = body.modifiers.new('Explorer skeleton', 'ARMATURE')
mod.object = arm
for mat in body.data.materials:
    mat.name = 'player_original'  # Preserve the supplied painted outfit.
bpy.context.scene['height'] = height
OUT.parent.mkdir(parents=True, exist_ok=True)
bpy.ops.export_scene.gltf(filepath=str(OUT), export_format='GLB', export_animations=False,
    export_extras=True, export_skins=True, export_all_influences=False,
    export_image_format='AUTO', export_morph=False)
print(f'Exported {OUT}: {len(body.data.vertices)} vertices; inverse-skin error {max_error:.8f}')
