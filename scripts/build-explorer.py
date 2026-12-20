"""Bakes the Explore character from Microsoft Rocketbox (MIT) into one animated GLB.

  Blender -b --python-exit-code 1 --python scripts/build-explorer.py

Reads client/assets-src/rocketbox (not committed; see docs/people.md for the files)
and writes client/public/models/explorer/explorer.glb. Every Rocketbox adult shares
one skeleton, so their motion clips move onto the character bone for bone. Gaits
are made to walk on the spot, start on the same footfall so that they can be
blended, and carry the metres one loop covers (the scene's `stride_*` extras).
"""
import cmath
import math
import pathlib
import tempfile

import bpy
from mathutils import Matrix, Vector

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / 'client/assets-src/rocketbox'
OUT = ROOT / 'client/public/models/explorer/explorer.glb'
CHARACTER = 'Male_Adult_07'
TEXTURES = 'm013'
CLIPS = [
    ('walk', 'm_walk_fast_01', True),
    ('jog', 'm_run_neutral_01', True),
    ('run', 'm_run_fast_01', True),
    ('idle', 'm_idle_breathe_01', False),
]
PELVIS = 'Bip01 Pelvis'
FEET = ('Bip01 L Foot', 'Bip01 R Foot')

scene = None


def load(file):
    """Imports an FBX; returns its armature and everything else it brought in."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=str(SRC / file))
    added = [o for o in bpy.data.objects if o not in before]
    return next(o for o in added if o.type == 'ARMATURE'), added


def sample(file):
    """World matrices of every bone in each frame of a clip, and their rest matrices."""
    armature, added = load(file)
    first, last = (int(v) for v in armature.animation_data.action.frame_range)
    frames = []
    for frame in range(first, last + 1):
        scene.frame_set(frame)
        frames.append({b.name: armature.matrix_world @ b.matrix for b in armature.pose.bones})
    for o in added:
        bpy.data.objects.remove(o)
    for action in list(bpy.data.actions):
        bpy.data.actions.remove(action)
    return frames


def on_the_spot(frames):
    """Takes the steady travel out of a gait and starts it on the left foot's reach."""
    count = len(frames) - 1  # The last frame repeats the first, one loop further on.
    travel = (frames[-1][PELVIS].translation - frames[0][PELVIS].translation)
    travel.z = 0
    assert travel.y < 0 and abs(travel.x) < 0.05, f'Expected travel along -Y, got {travel}'
    loop = [{name: Matrix.Translation(-travel * i / count) @ m for name, m in frames[i].items()} for i in range(count)]
    # The feet swing apart once a loop: the phase of that swing finds the footfall.
    swing = sum((f[FEET[1]].translation.y - f[FEET[0]].translation.y) * cmath.exp(-2j * math.pi * i / count)
                for i, f in enumerate(loop))
    start = round(-cmath.phase(swing) / (2 * math.pi) * count) % count
    loop = loop[start:] + loop[:start]
    return loop + loop[:1], travel.length


def animate(character, name, frames):
    """Keys the character's bones to follow the sampled ones: turns only, plus the hips' bob."""
    action = bpy.data.actions.new(name)
    character.animation_data_create().action = action
    to_local = character.matrix_world.inverted()
    previous = {}
    for frame, pose in enumerate(frames):
        local = {}
        for bone in character.data.bones:  # Parents come first.
            rest = bone.matrix_local
            parent = bone.parent
            base = local[parent.name] @ parent.matrix_local.inverted() @ rest if parent else rest
            target = (to_local @ pose[bone.name]).normalized() if bone.name in pose else base
            basis = base.inverted() @ target
            turn = basis.to_quaternion().normalized()
            if bone.name in previous and previous[bone.name].dot(turn) < 0:
                turn.negate()
            previous[bone.name] = turn
            shift = basis.translation if bone.name == PELVIS else Vector()
            local[bone.name] = base @ Matrix.Translation(shift) @ turn.to_matrix().to_4x4()
            posed = character.pose.bones[bone.name]
            posed.rotation_mode = 'QUATERNION'
            posed.rotation_quaternion = turn
            posed.keyframe_insert('rotation_quaternion', frame=frame)
            if bone.name == PELVIS:
                posed.location = shift
                posed.keyframe_insert('location', frame=frame)
    track = character.animation_data.nla_tracks.new()
    track.name = name
    track.strips.new(name, 0, action)
    track.mute = True
    character.animation_data.action = None


def picture(temp, part, size, kind):
    """A texture shrunk to `size` and saved as JPEG, or PNG when it needs its alpha."""
    image = bpy.data.images.load(str(SRC / f'{TEXTURES}_{part}.tga'))
    if kind == 'normal':
        image.colorspace_settings.name = 'Non-Color'
    image.scale(size, size)
    alpha = kind == 'cutout'
    image.file_format = 'PNG' if alpha else 'JPEG'
    path = temp / f'{part}.{"png" if alpha else "jpg"}'
    image.save(filepath=str(path), quality=85)
    saved = bpy.data.images.load(str(path))
    if kind == 'normal':
        saved.colorspace_settings.name = 'Non-Color'
    return saved


def material_for(slot, temp):
    part = slot.name.removeprefix(f'{TEXTURES}_').split('.')[0]
    made = bpy.data.materials.new(part)
    made.use_nodes = True
    nodes, links = made.node_tree.nodes, made.node_tree.links
    shader = nodes['Principled BSDF']
    shader.inputs['Roughness'].default_value = 0.6 if part == 'head' else 0.85
    cutout = part == 'opacity'  # Hair and eyelashes.
    colour = nodes.new('ShaderNodeTexImage')
    colour.image = picture(temp, f'{part}_color', 512 if cutout else 1024, 'cutout' if cutout else 'colour')
    links.new(colour.outputs['Color'], shader.inputs['Base Color'])
    if cutout:
        # The exporter reads this threshold as glTF's alpha MASK mode.
        threshold = nodes.new('ShaderNodeMath')
        threshold.operation = 'GREATER_THAN'
        threshold.inputs[1].default_value = 0.4
        links.new(colour.outputs['Alpha'], threshold.inputs[0])
        links.new(threshold.outputs[0], shader.inputs['Alpha'])
    else:
        bumps = nodes.new('ShaderNodeTexImage')
        bumps.image = picture(temp, f'{part}_normal', 1024, 'normal')
        normal = nodes.new('ShaderNodeNormalMap')
        links.new(bumps.outputs['Color'], normal.inputs['Color'])
        links.new(normal.outputs['Normal'], shader.inputs['Normal'])
        made.use_backface_culling = True
    return made


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30
clips = [(name, sample(f'{file}.max.fbx'), gait) for name, file, gait in CLIPS]

character, parts = load(f'{CHARACTER}.fbx')
character.animation_data_clear()
for action in list(bpy.data.actions):
    bpy.data.actions.remove(action)
for bone in character.pose.bones:
    bone.matrix_basis = Matrix()
bpy.context.view_layer.update()
body = next(o for o in parts if o.type == 'MESH')
for o in parts:
    if o.type == 'EMPTY':
        bpy.data.objects.remove(o)
scene['height'] = round(max((body.matrix_world @ v.co).z for v in body.data.vertices), 4)

for name, frames, gait in clips:
    if gait:
        frames, stride = on_the_spot(frames)
        scene[f'stride_{name}'] = round(stride, 4)
        print(f'{name}: {stride:.2f} m a loop, {stride / ((len(frames) - 1) / 30):.2f} m/s')
    animate(character, name, frames)
for bone in character.pose.bones:
    bone.matrix_basis = Matrix()

OUT.parent.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory() as folder:
    for slot in body.material_slots:
        slot.material = material_for(slot.material, pathlib.Path(folder))
    bpy.ops.export_scene.gltf(
        filepath=str(OUT), export_format='GLB', export_yup=True, export_extras=True,
        export_animations=True, export_animation_mode='NLA_TRACKS', export_frame_range=False,
        export_optimize_animation_size=True, export_image_format='AUTO', export_morph=False,
        export_influence_nb=4, export_tangents=False)
body.data.calc_loop_triangles()
print(f'{OUT.name}: {OUT.stat().st_size} bytes, {len(body.data.loop_triangles)} triangles, {scene["height"]} m')
