"""Bakes the Explore character from Microsoft Rocketbox (MIT) into one animated GLB.

  Blender -b --python-exit-code 1 --python scripts/build-explorer.py

Reads client/assets-src/rocketbox (not committed; see docs/people.md for the files)
and writes client/public/models/explorer/explorer.glb. Every Rocketbox adult shares
one skeleton, so their motion clips move onto the character bone for bone. Gaits
are made to walk on the spot, start on the same footfall so that they can be
blended, and carry the metres one loop covers (the scene's `stride_*` extras).

Rocketbox has no jump, so `jump` and `land` are moved over from Quaternius' CC0
Universal Animation Library (client/assets-src/quaternius) by how far each bone
has turned from its rest pose. `jump` runs from push-off (0) to touchdown (1), to
be played by the progress of the flight rather than by the clock.
"""
import cmath
import math
import pathlib
import tempfile

import bpy
from mathutils import Matrix, Vector

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / 'client/assets-src/rocketbox'
LIBRARY = ROOT / 'client/assets-src/quaternius/Universal Animation Library[Standard]/Unreal-Godot/UAL1_Standard.glb'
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

# Frames of the library's clips that make the flight and the landing.
JUMP_FRAMES = [3, 5, 7, 9, 11, 14, 18, 22, 25, 28, 31]
JUMP_REACH = 5  # More frames to get from the last of those to the landing pose.
LAND_FRAMES = [0, 1, 2, 3, 4, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 26]
LAND_DEPTH = 0.55  # The library drops into a deep squat; this much of it, the rest standing.

LIBRARY_BONES = {
    'Bip01 Pelvis': 'pelvis', 'Bip01 Spine': 'spine_01', 'Bip01 Spine1': 'spine_02', 'Bip01 Spine2': 'spine_03',
    'Bip01 Neck': 'neck_01', 'Bip01 Head': 'Head',
}
# Arms rest straight out in the library and hang in Rocketbox: each such bone, and the joint it points to.
ARM_JOINTS = {}
for side in 'LR':
    s = side.lower()
    LIBRARY_BONES |= {f'Bip01 {side} {ours}': f'{theirs}_{s}' for ours, theirs in [
        ('Clavicle', 'clavicle'), ('UpperArm', 'upperarm'), ('Forearm', 'lowerarm'), ('Hand', 'hand'),
        ('Thigh', 'thigh'), ('Calf', 'calf'), ('Foot', 'foot'), ('Toe0', 'ball')]}
    ARM_JOINTS |= {
        f'Bip01 {side} UpperArm': (f'Bip01 {side} Forearm', f'lowerarm_{s}'),
        f'Bip01 {side} Forearm': (f'Bip01 {side} Hand', f'hand_{s}'),
        f'Bip01 {side} Hand': (f'Bip01 {side} Finger2', f'middle_01_{s}'),
    }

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


def sample_library(wanted):
    """The library's rest pose, and the wanted frames of its clips, as world matrices."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(LIBRARY))
    added = [o for o in bpy.data.objects if o not in before]
    armature = next(o for o in added if o.type == 'ARMATURE')
    for track in armature.animation_data.nla_tracks:
        track.mute = True
    world = armature.matrix_world
    rest = {b.name: world @ b.matrix_local for b in armature.data.bones}
    clips = {}
    for name, frames in wanted.items():
        action = next(a for a in bpy.data.actions if a.name.startswith(name))
        armature.animation_data.action = action
        armature.animation_data.action_slot = action.slots[0]
        clips[name] = []
        for frame in frames:
            scene.frame_set(frame)
            clips[name].append({b.name: world @ b.matrix for b in armature.pose.bones})
    for o in added:
        bpy.data.objects.remove(o)
    for action in list(bpy.data.actions):
        bpy.data.actions.remove(action)
    return rest, clips


class Poser:
    """Poses the character by the turn of each bone and the place of the hips, all in world space."""

    def __init__(self, character, standing):
        world = character.matrix_world
        self.bones = character.data.bones
        self.rest = {b.name: (world @ b.matrix_local).normalized() for b in self.bones}
        self.standing = {name: m.normalized() for name, m in standing.items()}
        self.ground = min(self.standing[f].translation.z for f in FEET)

    def pose(self, turns, hips):
        """World matrices from some bones' turns; the others hold still against their parents, as when standing."""
        out = {}
        for bone in self.bones:
            name, parent = bone.name, bone.parent and bone.parent.name
            if name in turns:
                turn = turns[name]
            else:
                still = (self.standing if name in self.standing else self.rest)
                turn = out[parent].to_quaternion() @ still[parent].to_quaternion().inverted() @ still[name].to_quaternion()
            place = out[parent] @ self.rest[parent].inverted() @ self.rest[name].translation if parent else hips
            out[name] = Matrix.Translation(place) @ turn.to_matrix().to_4x4()
        return out

    def retarget(self, source_rest, source):
        turns = {}
        for ours, theirs in LIBRARY_BONES.items():
            rest = self.rest[ours].to_quaternion()
            if ours in ARM_JOINTS:
                joint, their_joint = ARM_JOINTS[ours]
                here = self.rest[joint].translation - self.rest[ours].translation
                there = source_rest[their_joint].translation - source_rest[theirs].translation
                rest = here.rotation_difference(there) @ rest
            turns[ours] = source[theirs].to_quaternion() @ source_rest[theirs].to_quaternion().inverted() @ rest
        scale = self.rest[PELVIS].translation.z / source_rest['pelvis'].translation.z
        moved = (source['pelvis'].translation - source_rest['pelvis'].translation) * scale
        return self.pose(turns, self.rest[PELVIS].translation + moved)

    def mix(self, a, b, t):
        turns = {name: a[name].to_quaternion().slerp(b[name].to_quaternion(), t) for name in a if name in b}
        return self.pose(turns, a[PELVIS].translation.lerp(b[PELVIS].translation, t))

    def plant(self, pose):
        """Moves a whole pose so that its feet stand where they do when standing."""
        def middle(p):
            return (p[FEET[0]].translation + p[FEET[1]].translation) / 2
        shift = middle(self.standing) - middle(pose)
        shift.z = self.ground - min(pose[f].translation.z for f in FEET)
        return {name: Matrix.Translation(shift) @ m for name, m in pose.items()}


def jump_and_land(poser, rest, clips):
    standing = poser.mix(poser.standing, poser.standing, 0)
    count = len(LAND_FRAMES)
    land = []
    for i, source in enumerate(clips['Jump_Land']):
        # The depth holds through the squat, then eases out into standing.
        rise = max(0, (i / (count - 1) - 0.45) / 0.55)
        depth = LAND_DEPTH * (1 - rise * rise * (3 - 2 * rise))
        land.append(poser.plant(poser.mix(standing, poser.retarget(rest, source), depth)))
    jump = [poser.retarget(rest, source) for source in clips['Jump_Start']]
    last = jump[-1]
    jump += [poser.mix(last, land[0], (i + 1) / JUMP_REACH) for i in range(JUMP_REACH)]
    return jump, land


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


def main():
    global scene
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = 30
    clips = [(name, sample(f'{file}.max.fbx'), gait) for name, file, gait in CLIPS]
    library = sample_library({'Jump_Start': JUMP_FRAMES, 'Jump_Land': LAND_FRAMES})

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

    idle = next(frames for name, frames, _ in clips if name == 'idle')
    jump, land = jump_and_land(Poser(character, idle[0]), *library)
    clips += [('jump', jump, False), ('land', land, False)]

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


if __name__ == "__main__":
    main()
