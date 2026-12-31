"""Bake Rocketbox profession characters with idle, walk and role-specific work clips.

Drivers (the cab, bus and delivery lorry) are baked the same way, to
client/public/models/drivers, with idle and walk only: they are seen seated.

Run npm run models:workers. Source FBX/TGA files live in the ignored
client/assets-src/rocketbox directory; see docs/people.md. To bake only some
roles, name them after `--`: npm run models:workers -- -- farm
"""
import importlib.util
import math
import pathlib
import sys
import tempfile

import bpy
from mathutils import Matrix, Vector

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location('explorer', pathlib.Path(__file__).with_name('build-explorer.py'))
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)
sys.path.insert(0, str(pathlib.Path(__file__).parent))
import uniforms

MODELS = {
    'construction': ('Construction_Male_01', 'm111'),
    'fire': ('Fire_Male_01', 'm138'),
    'police': ('Police_Male_01', 'm220'),
    'medical': ('Medical_Female_01', 'f152'),
    'farm': ('Gardener_Male_01', 'm106'),
    'taxi': ('Business_Male_02', 'm008'),
    'bus': ('Security_Male_01', 'm171'),
    'delivery': ('Delivery_Male_01', 'm112'),
}
DRIVERS = {'taxi', 'bus', 'delivery'}
ONLY = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
assert all(role in MODELS for role in ONLY), f'Unknown role in {ONLY}'

WORK = {'construction': 'm_work_mid.max.fbx', 'police': 'm_cell_phone_talk_01.max.fbx',
        'medical': 'm_crouch_gestic.max.fbx', 'farm': 'm_work_mid.max.fbx'}


def hose_clip(character, standing):
    """Author a planted, two-handed hose stance with a slow side-to-side sweep."""
    poser = base.Poser(character, standing)
    frames = []
    for i in range(121):
        sweep = math.sin(2 * math.pi * i / 120) * .12
        turns = {name: matrix.to_quaternion() for name, matrix in standing.items()}
        for side, sign in [('L', -1), ('R', 1)]:
            for bone, child, direction in [
                ('UpperArm', 'Forearm', (sign * .12, -.40, -.72)),
                ('Forearm', 'Hand', (-sign * .23 + sweep, -.80, .30)),
                ('Hand', 'Finger2', (sweep, -1, .12)),
            ]:
                name, end = f'Bip01 {side} {bone}', f'Bip01 {side} {child}'
                source = standing[end].translation - standing[name].translation
                turns[name] = source.rotation_difference(Vector(direction)) @ standing[name].to_quaternion()
        frames.append(poser.pose(turns, standing[base.PELVIS].translation))
    return frames


def stationary(frames):
    """Remove horizontal root drift and close the loop without a snap."""
    origin = frames[0][base.PELVIS].translation
    centered = []
    for pose in frames:
        offset = pose[base.PELVIS].translation - origin
        offset.z = 0
        centered.append({name: Matrix.Translation(-offset) @ matrix for name, matrix in pose.items()})
    # Ease the last quarter second back into the first frame.
    first = centered[0]
    for i in range(1, min(9, len(centered))):
        t = i / 8
        index = len(centered) - 9 + i
        centered[index] = {name: matrix.lerp(first[name], t * t * (3 - 2 * t))
                           for name, matrix in centered[index].items()}
    return centered


for role, (character_name, textures) in MODELS.items():
    if ONLY and role not in ONLY:
        continue
    bpy.ops.wm.read_factory_settings(use_empty=True)
    base.scene = scene = bpy.context.scene
    scene.render.fps = 30
    base.TEXTURES = textures
    clips = [(name, base.sample(file)) for name, file in [
        ('idle', 'm_idle_breathe_01.max.fbx'), ('walk', 'm_walk_fast_01.max.fbx')]]
    if role in WORK:
        clips.append(('work', stationary(base.sample(WORK[role]))))
    character, objects = base.load(f'{character_name}.fbx')
    character.animation_data_clear()
    for action in list(bpy.data.actions):
        bpy.data.actions.remove(action)
    for bone in character.pose.bones:
        bone.matrix_basis = Matrix()
    bpy.context.view_layer.update()
    meshes = [o for o in objects if o.type == 'MESH']
    print(role, [(o.name, len(o.data.vertices)) for o in meshes], flush=True)
    # Keep the highest detail body and its equipment; do not export alternate LODs.
    for mesh in meshes[:]:
        if any(lod in mesh.name.lower() for lod in ('ultralowpoly', 'lowpoly', 'midpoly')):
            bpy.data.objects.remove(mesh)
            meshes.remove(mesh)
    assert meshes, f'{role}: no character meshes'
    for obj in objects:
        if obj.type == 'EMPTY':
            bpy.data.objects.remove(obj)
    points = [mesh.matrix_world @ v.co for mesh in meshes for v in mesh.data.vertices]
    scene['height'] = max(p.z for p in points) - min(p.z for p in points)
    scene['role'] = role
    scene['source'] = character_name
    if role == 'fire':
        clips.append(('work', hose_clip(character, clips[0][1][0])))
    if role not in DRIVERS:
        scene['work_action'] = {'construction': 'tool-work', 'fire': 'hose', 'police': 'radio', 'medical': 'treatment',
                                'farm': 'field-work'}[role]
    for name, frames in clips:
        if name == 'walk':
            frames, stride = base.on_the_spot(frames)
            scene['stride_walk'] = stride
        base.animate(character, name, frames)
    for bone in character.pose.bones:
        bone.matrix_basis = Matrix()
    out = base.ROOT / f"client/public/models/{'drivers' if role in DRIVERS else 'workers'}/{role}.glb"
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as folder:
        materials = {}
        for mesh in meshes:
            for slot in mesh.material_slots:
                original = slot.material
                if original.name not in materials:
                    materials[original.name] = base.material_for(original, pathlib.Path(folder))
                slot.material = materials[original.name]
        bpy.ops.export_scene.gltf(
            filepath=str(out), export_format='GLB', export_yup=True, export_extras=True,
            export_animations=True, export_animation_mode='NLA_TRACKS', export_frame_range=False,
            export_optimize_animation_size=True, export_image_format='AUTO', export_morph=False,
            export_influence_nb=4, export_tangents=False)
    if role == 'police':
        uniforms.badge_police(out)
    print(f'{role}: {out.stat().st_size} bytes, height {scene["height"]:.3f}m', flush=True)
