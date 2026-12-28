"""Builds a suit-free Ancient Egyptian explorer GLB rigged to the exact Bip01 skeleton.

  /Applications/Blender.app/Contents/MacOS/Blender -b --python-exit-code 1 --python scripts/build-egyptian-explorer.py

Combines:
- The Rocketbox `Bip01` armature and realistic `head` + `opacity` meshes from
  `client/public/models/explorer/explorer.glb` (so every existing walk/run/jump/
  swim/car/gun animation clip and IK mount works unchanged).
- The CC0 Quaternius bare-skin male body (`Superhero_Male_FullBody.fbx`) posed
  into Rocketbox's A-pose with its head removed, replacing the modern tweed
  jacket, collared shirt, jeans, and boots.
- A rigged pleated white linen `shendyt` kilt (with gilded waistband and
  central apron), golden armlets/wristbands, and strapped leather sandals.

Writes `dlc/age-of-pyramids/models/explorer/egyptian-explorer.glb` (mesh +
armature only; animations are shared from `explorer.glb` at runtime).
"""
import math
import pathlib
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

ROOT = pathlib.Path(__file__).resolve().parent.parent
EXPLORER_GLB = ROOT / 'client/public/models/explorer/explorer.glb'
QUATERNIUS_FBX = ROOT / 'client/assets-src/quaternius/Universal Base Characters[Standard]/Base Characters/Unity/Superhero_Male_FullBody.fbx'
OUT = ROOT / 'dlc/age-of-pyramids/models/explorer/egyptian-explorer.glb'


def make_material(name, color, roughness=0.75, metallic=0.04):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    if bsdf:
        bsdf.inputs['Base Color'].default_value = (*color, 1.0)
        bsdf.inputs['Roughness'].default_value = roughness
        bsdf.inputs['Metallic'].default_value = metallic
    return mat


def add_pleated_shendyt(name, mat_linen, mat_belt, mat_accent):
    """Creates a pleated white linen Egyptian shendyt kilt with golden belt and front apron."""
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat_linen)   # 0: garment_main (white linen)
    obj.data.materials.append(mat_belt)    # 1: garment_trim (gold belt)
    obj.data.materials.append(mat_accent)  # 2: garment_accent (lapis/gold apron)

    bm = bmesh.new()

    # 1. Pleated linen kilt from waist (z=0.925) down to just above knees (z=0.51)
    segs = 32
    rings = 7
    z_top, z_bot = 0.925, 0.515
    ring_verts = []
    for r in range(rings):
        t = r / (rings - 1)
        z = z_top * (1 - t) + z_bot * t
        # Elliptical waist -> gently flared skirt over hips & thighs
        rx = 0.162 + 0.036 * t
        ry = 0.122 + 0.028 * t
        pleat_amp = 0.004 + 0.005 * t
        row = []
        for s in range(segs):
            a = (s / segs) * math.tau
            pleat = math.sin(a * 16.0) * pleat_amp
            x = math.cos(a) * (rx + pleat)
            y = math.sin(a) * (ry + pleat) - 0.004
            row.append(bm.verts.new((x, y, z)))
        ring_verts.append(row)

    for r in range(rings - 1):
        for s in range(segs):
            sn = (s + 1) % segs
            f = bm.faces.new((ring_verts[r][s], ring_verts[r][sn], ring_verts[r + 1][sn], ring_verts[r + 1][s]))
            f.material_index = 0
            f.smooth = True

    # 2. Gilded waistband (z=0.905..0.960)
    belt_rings = []
    for z, rx, ry in [(0.962, 0.162, 0.122), (0.935, 0.167, 0.126), (0.905, 0.166, 0.125)]:
        row = []
        for s in range(segs):
            a = (s / segs) * math.tau
            row.append(bm.verts.new((math.cos(a) * rx, math.sin(a) * ry - 0.004, z)))
        belt_rings.append(row)
    for r in range(len(belt_rings) - 1):
        for s in range(segs):
            sn = (s + 1) % segs
            f = bm.faces.new((belt_rings[r][s], belt_rings[r][sn], belt_rings[r + 1][sn], belt_rings[r + 1][s]))
            f.material_index = 1
            f.smooth = True

    # 3. Ceremonial central front apron panel (facing -Y in Blender)
    apron_rows = []
    for r in range(6):
        t = r / 5
        z = 0.915 * (1 - t) + 0.505 * t
        half_w = 0.042 + 0.022 * t
        y = -(0.130 + 0.032 * t)
        apron_rows.append([
            bm.verts.new((-half_w, y, z)),
            bm.verts.new((-half_w * 0.55, y - 0.005, z)),
            bm.verts.new((half_w * 0.55, y - 0.005, z)),
            bm.verts.new((half_w, y, z)),
        ])
    for r in range(len(apron_rows) - 1):
        for c in range(3):
            f = bm.faces.new((apron_rows[r][c], apron_rows[r][c + 1], apron_rows[r + 1][c + 1], apron_rows[r + 1][c]))
            f.material_index = 2 if c == 1 else 1
            f.smooth = False

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    return obj


def add_sandals_and_bracers(arm, mat_leather, mat_gold):
    """Creates strapped Egyptian leather sandals on the bare feet and golden armlets/wristbands."""
    mesh = bpy.data.meshes.new('egyptian_gear')
    obj = bpy.data.objects.new('egyptian_gear', mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat_leather)  # 0
    obj.data.materials.append(mat_gold)     # 1

    bm = bmesh.new()

    def add_box(center, size, mat_idx, rot=None):
        m = Matrix.Translation(center)
        if rot is not None:
            m = m @ rot.to_matrix().to_4x4()
        m = m @ Matrix.Diagonal((*size, 1.0))
        res = bmesh.ops.create_cube(bm, size=1.0, matrix=m)
        for v in res['verts']:
            for f in v.link_faces:
                f.material_index = mat_idx

    def add_ring(center, radius, height, axis_mat, mat_idx):
        m = Matrix.Translation(center) @ axis_mat
        res = bmesh.ops.create_cone(
            bm, cap_ends=False, cap_tris=False, segments=16,
            radius1=radius, radius2=radius, depth=height, matrix=m,
        )
        for v in res['verts']:
            for f in v.link_faces:
                f.material_index = mat_idx
                f.smooth = True

    # Leather sandal soles & straps under both feet
    for side in ('L', 'R'):
        foot = arm.data.bones[f'Bip01 {side} Foot']
        toe = arm.data.bones[f'Bip01 {side} Toe0']
        pf = arm.matrix_world @ foot.head_local
        pt = arm.matrix_world @ toe.head_local
        cx = (pf.x + pt.x) * 0.5
        cy = (pf.y + pt.y) * 0.5 - 0.025
        # Flat leather sole
        add_box(Vector((cx, cy, 0.012)), (0.105, 0.255, 0.022), 0)
        # Toe & instep cross-straps
        add_box(Vector((cx, cy - 0.03, 0.048)), (0.098, 0.024, 0.014), 0)
        add_box(Vector((cx, cy + 0.03, 0.068)), (0.095, 0.022, 0.014), 0)
        # Ankle strap
        add_box(Vector((pf.x, pf.y, 0.095)), (0.088, 0.088, 0.020), 0)

        # Golden upper-armlet and forearm bracer
        upper = arm.data.bones[f'Bip01 {side} UpperArm']
        fore = arm.data.bones[f'Bip01 {side} Forearm']
        hand = arm.data.bones[f'Bip01 {side} Hand']
        pu = arm.matrix_world @ upper.head_local
        pfo = arm.matrix_world @ fore.head_local
        ph = arm.matrix_world @ hand.head_local

        u_dir = (pfo - pu).normalized()
        u_rot = u_dir.to_track_quat('Z', 'Y').to_matrix().to_4x4()
        add_ring(pu.lerp(pfo, 0.45), 0.056, 0.038, u_rot, 1)

        f_dir = (ph - pfo).normalized()
        f_rot = f_dir.to_track_quat('Z', 'Y').to_matrix().to_4x4()
        add_ring(pfo.lerp(ph, 0.78), 0.043, 0.048, f_rot, 1)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    return obj


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene

    # 1. Import Rocketbox explorer.glb (exact Bip01 skeleton + head/opacity)
    bpy.ops.import_scene.gltf(filepath=str(EXPLORER_GLB))
    arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    rb_mesh = next(o for o in bpy.data.objects if o.type == 'MESH' and len(o.vertex_groups) > 0)

    # Remove any extra non-rigged helper objects (e.g. Icosphere) and animation actions
    for o in list(bpy.data.objects):
        if o not in (arm, rb_mesh):
            bpy.data.objects.remove(o, do_unlink=True)
    for action in list(bpy.data.actions):
        bpy.data.actions.remove(action)
    if arm.animation_data:
        arm.animation_data_clear()

    # Keep a duplicate of the original Rocketbox body mesh as our weight-transfer donor
    donor = rb_mesh.copy()
    donor.data = rb_mesh.data.copy()
    bpy.context.collection.objects.link(donor)

    # Strip the modern 'body' suit faces from rb_mesh, keeping ONLY 'head' and 'opacity'
    body_mat_idx = next((i for i, m in enumerate(rb_mesh.data.materials) if m and m.name == 'body'), None)
    assert body_mat_idx is not None, 'Expected body material on explorer.glb'
    bpy.context.view_layer.objects.active = rb_mesh
    bpy.ops.object.mode_set(mode='EDIT')
    bm = bmesh.from_edit_mesh(rb_mesh.data)
    body_faces = [f for f in bm.faces if f.material_index == body_mat_idx]
    bmesh.ops.delete(bm, geom=body_faces, context='FACES')
    # Delete loose verts left behind
    loose = [v for v in bm.verts if not v.link_faces]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context='VERTS')
    bmesh.update_edit_mesh(rb_mesh.data)
    bpy.ops.object.mode_set(mode='OBJECT')

    # Measure neck seam height of the remaining Rocketbox head
    head_min_z = min((rb_mesh.matrix_world @ v.co).z for v in rb_mesh.data.vertices)
    print(f'Rocketbox head kept ({len(rb_mesh.data.vertices)} verts), lowest Z={head_min_z:.3f}')

    # 2. Import Quaternius bare-skin male body and pose into Rocketbox A-pose
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=str(QUATERNIUS_FBX))
    added = [o for o in bpy.data.objects if o not in before]
    q_arm = next(o for o in added if o.type == 'ARMATURE')
    q_body = next(o for o in added if o.type == 'MESH' and 'SuperHero' in o.name)
    for o in added:
        if o not in (q_arm, q_body):
            bpy.data.objects.remove(o, do_unlink=True)

    # Align Quaternius armature to Rocketbox: face -Y (rotate 180° Z) and match height
    q_arm.rotation_mode = 'XYZ'
    q_arm.rotation_euler = Euler((0.0, 0.0, math.pi), 'XYZ')
    scale_factor = 1.758 / 1.81
    q_arm.scale = (scale_factor, scale_factor, scale_factor)
    q_arm.location = (0.0, 0.0, 0.008)
    bpy.context.view_layer.update()

    # Pose Quaternius arms down from T-pose into Rocketbox's A-pose
    bpy.context.view_layer.objects.active = q_arm
    bpy.ops.object.mode_set(mode='POSE')
    for side, sign in (('L', 1.0), ('R', -1.0)):
        for bname, angle_deg in [
            (f'UpperArm.{side}', 47.0),
            (f'LowerArm.{side}', 6.0),
        ]:
            pb = q_arm.pose.bones.get(bname)
            if pb:
                pb.rotation_mode = 'XYZ'
                pb.rotation_euler = Euler((0.0, 0.0, math.radians(sign * angle_deg)), 'XYZ')
    bpy.ops.object.mode_set(mode='OBJECT')
    bpy.context.view_layer.update()

    # Bake posed Quaternius body to a static mesh in world space
    deps = bpy.context.evaluated_depsgraph_get()
    eval_obj = q_body.evaluated_get(deps)
    baked_mesh = bpy.data.meshes.new_from_object(eval_obj)
    baked_mesh.transform(q_body.matrix_world)
    egypt_body = bpy.data.objects.new('egyptian_body', baked_mesh)
    bpy.context.collection.objects.link(egypt_body)

    # Remove Quaternius source objects
    bpy.data.objects.remove(q_body, do_unlink=True)
    bpy.data.objects.remove(q_arm, do_unlink=True)

    # Trim Quaternius head above the neck seam so Rocketbox's realistic head sits seamlessly on top
    bpy.context.view_layer.objects.active = egypt_body
    bpy.ops.object.mode_set(mode='EDIT')
    bm = bmesh.from_edit_mesh(egypt_body.data)
    head_cut_z = max(head_min_z + 0.035, 1.53)
    to_del = [v for v in bm.verts if v.co.z > head_cut_z]
    bmesh.ops.delete(bm, geom=to_del, context='VERTS')
    bmesh.update_edit_mesh(egypt_body.data)
    bpy.ops.object.mode_set(mode='OBJECT')

    # Assign warm sun-tanned Egyptian skin material matching Rocketbox head tone
    mat_skin = make_material('skin', (0.58, 0.37, 0.24), roughness=0.72, metallic=0.02)
    mat_linen = make_material('garment_main', (0.93, 0.89, 0.80), roughness=0.86, metallic=0.02)
    mat_gold = make_material('garment_trim', (0.85, 0.66, 0.21), roughness=0.35, metallic=0.72)
    mat_lapis = make_material('garment_accent', (0.12, 0.25, 0.48), roughness=0.52, metallic=0.18)
    mat_leather = make_material('sandals', (0.32, 0.19, 0.10), roughness=0.82, metallic=0.04)

    egypt_body.data.materials.clear()
    egypt_body.data.materials.append(mat_skin)

    # 3. Build rigged pleated shendyt kilt + leather sandals + golden armlets
    shendyt = add_pleated_shendyt('egyptian_shendyt', mat_linen, mat_gold, mat_lapis)
    gear = add_sandals_and_bracers(arm, mat_leather, mat_gold)

    # 4. Transfer Bip01 bone weights from donor Rocketbox mesh to body, shendyt, and gear
    for target in (egypt_body, shendyt, gear):
        target.vertex_groups.clear()
        for vg in donor.vertex_groups:
            target.vertex_groups.new(name=vg.name)
        mod = target.modifiers.new('TransferWeights', 'DATA_TRANSFER')
        mod.object = donor
        mod.use_vert_data = True
        mod.data_types_verts = {'VGROUP_WEIGHTS'}
        mod.vert_mapping = 'POLYINTERP_NEAREST'
        bpy.context.view_layer.objects.active = target
        bpy.ops.object.modifier_apply(modifier=mod.name)

        # Normalize weights & limit to 4 bones per vertex for WebGL skinning
        bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4)
        bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)

        # Parent to Bip01 armature with Armature modifier, transforming geometry into arm's local space
        target.data.transform(arm.matrix_world.inverted())
        target.parent = arm
        target.matrix_parent_inverse = Matrix.Identity(4)
        target.matrix_basis = Matrix.Identity(4)
        arm_mod = target.modifiers.new('Armature', 'ARMATURE')
        arm_mod.object = arm

    # Delete weight-transfer donor
    bpy.data.objects.remove(donor, do_unlink=True)

    # Preserve scene height extra for PersonAvatar scaling
    scene['height'] = 1.758

    OUT.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT),
        export_format='GLB',
        export_animations=False,
        export_extras=True,
        export_apply=False,
        export_skins=True,
        export_all_influences=False,
        export_image_format='WEBP',
        export_image_quality=80,
    )
    print(f'Exported {OUT} ({OUT.stat().st_size:,} bytes)')


if __name__ == '__main__':
    main()
