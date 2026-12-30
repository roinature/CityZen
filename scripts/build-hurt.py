"""Bakes the Explore character getting hurt, from Quaternius' CC0 Universal Animation Libraries.

  npm run models:hurt

Writes client/public/models/explorer/hurt.glb: `death`, the whole body going down
backwards and lying still, and `hit`, a flinch of the upper body alone, so the legs
go on standing or running beneath it, and `car-hit`, knocked off their feet backwards by
a car, down for a moment, and up again (see PersonAvatar.ts). That one stays on the
spot: WalkTraveller carries the body along the road. All are moved over from the
libraries by how far each bone turns from its rest pose, as the jump is.
"""
import importlib.util
import pathlib
import sys

import bpy
import numpy as np
from mathutils import Matrix

sys.dont_write_bytecode = True


def script(name):
    spec = importlib.util.spec_from_file_location(name, pathlib.Path(__file__).with_name(f'build-{name}.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


base = script('explorer')
gestures = script('gestures')
OUT = base.OUT.with_name('hurt.glb')
DEATH = range(0, 72)
HIT = range(0, 11)
EASE = 5
LIBRARY_2 = base.LIBRARY.parents[2] / 'Universal Animation Library 2[Standard]/Unreal-Godot/UAL2_Standard.glb'
KNOCK = range(0, 26)
RISE = range(0, 47)
LIE = 8  # Frames on the ground between the two.
KNOCK_EASE = 3  # Out of standing: the car gives no warning.
OFF_GROUND = range(3, 8)  # Frames of KNOCK in the air.
RISE_EASE = 12  # Back into standing.
# All but the fingers, which nobody sees in a tumble.
BODY = ('Bip01', 'Pelvis', 'Spine', 'Neck', 'Head', 'Clavicle', 'UpperArm', 'Forearm', 'Hand', 'Thigh', 'Calf', 'Foot', 'Toe')


def lowest(mesh, poser, frame):
    """Height of the lowest vertex of the body in a posed frame."""
    names = {g.index: g.name for g in mesh.vertex_groups}
    moves = {n: np.array(frame[n] @ poser.rest[n].inverted()) for n in names.values() if n in frame}
    world = np.array(mesh.matrix_world)
    low = np.inf
    for v in list(mesh.data.vertices)[::3]:
        weights = [(names[g.group], g.weight) for g in v.groups if names[g.group] in moves]
        total = sum(w for _, w in weights)
        if total:
            point = world @ np.array([*v.co, 1])
            low = min(low, sum(w * (moves[n][2] @ point) for n, w in weights) / total)
    return low


def smooth(t):
    t = min(1, max(0, t))
    return t * t * (3 - 2 * t)


def knockdown(poser, mesh, still, rest, library):
    """Off their feet, down, and up again."""
    knock = [poser.retarget(rest, source) for source in library['Hit_Knockback']]
    knock = [poser.mix(still, frame, smooth(i / KNOCK_EASE)) for i, frame in enumerate(knock)]
    rise = [poser.retarget(rest, source) for source in library['LayToIdle']]
    lie = [poser.mix(knock[-1], rise[0], smooth((i + 1) / (LIE + 1))) for i in range(LIE)]
    rise = [poser.mix(frame, still, smooth((i - len(rise) + 1 + RISE_EASE) / RISE_EASE)) for i, frame in enumerate(rise)]
    out = []
    for i, frame in enumerate(knock + lie + rise):
        low = lowest(mesh, poser, frame)
        shift = max(0, -low) if i in OFF_GROUND else -low
        out.append({n: Matrix.Translation((0, 0, shift)) @ m for n, m in frame.items()})
    return out


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    base.scene = bpy.context.scene
    base.scene.render.fps = 30
    standing = base.sample('m_idle_breathe_01.max.fbx')[0]
    rest, library = base.sample_library({'Death01': DEATH, 'Hit_Chest': HIT})
    base.LIBRARY = LIBRARY_2
    rest_2, library_2 = base.sample_library({'Hit_Knockback': KNOCK, 'LayToIdle': RISE})
    character, parts = base.load(f'{base.CHARACTER}.fbx')
    character.animation_data_clear()
    for bone in character.pose.bones:
        bone.matrix_basis = Matrix()
    bpy.context.view_layer.update()
    poser = base.Poser(character, standing)
    still = poser.mix(poser.standing, poser.standing, 0)
    mesh = next(o for o in parts if o.type == 'MESH')

    death = []
    for i, source in enumerate(library['Death01']):
        frame = poser.retarget(rest, source)
        t = min(1, i / EASE)
        frame = poser.mix(still, frame, t * t * (3 - 2 * t))
        # On the ground throughout, whatever the difference in build.
        death.append({n: Matrix.Translation((0, 0, -lowest(mesh, poser, frame))) @ m for n, m in frame.items()})
    hit = [poser.retarget(rest, source) for source in library['Hit_Chest']]
    down = knockdown(poser, mesh, still, rest_2, library_2)
    for o in parts:
        if o != character:
            bpy.data.objects.remove(o)
    base.animate(character, 'death', death)
    base.animate(character, 'hit', hit)
    base.animate(character, 'car-hit', down)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT), export_format='GLB', export_yup=True, export_animations=True,
        export_animation_mode='NLA_TRACKS', export_frame_range=False, export_force_sampling=False,
        export_optimize_animation_size=True)
    gestures.keep_channels(OUT, {'death': None, 'hit': gestures.UPPER, 'car-hit': BODY})
    print(f'{OUT.name}: {OUT.stat().st_size} bytes')


if __name__ == '__main__':
    main()
