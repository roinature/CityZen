"""Bakes the Explore character's gestures from Microsoft Rocketbox (MIT) into one GLB of clips.

  npm run models:gestures

Reads the crowd's sources (npm run models:crowd-rocketbox:sources) and writes
client/public/models/explorer/gestures.glb: `wave` and `threaten`, for the upper
body only, so the legs go on standing or walking beneath them (see PersonAvatar.ts).
"""
import importlib.util
import json
import pathlib
import struct
import sys

import bpy
from mathutils import Matrix

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location('explorer', pathlib.Path(__file__).with_name('build-explorer.py'))
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)

OUT = base.OUT.with_name('gestures.glb')
# Each gesture, its clip and the frames of it kept.
GESTURES = [('wave', 'm_wave_01', 6, 80), ('threaten', 'm_gestic_talk_angry_01', 590, 675)]
UPPER = ('Spine1', 'Spine2', 'Neck', 'Head', 'Clavicle', 'UpperArm', 'Forearm', 'Hand', 'Finger')


def keep_channels(path, wanted):
    """
    Rewrites a GLB of clips with only the turns of each clip's `wanted` bones, by the start of their names:
    the exporter keys every bone, which would hold the legs still. None keeps every turn, and the
    hips' travel, which naming the pelvis keeps too.
    """
    data = path.read_bytes()
    size = struct.unpack('<I', data[12:16])[0]
    gltf, blob = json.loads(data[20:20 + size]), data[28 + size:]
    accessors, views, out = [], [], bytearray()
    moved = {}

    def keep(index):
        if index not in moved:
            accessor = dict(gltf['accessors'][index])
            view = dict(gltf['bufferViews'][accessor['bufferView']])
            start = view.get('byteOffset', 0)
            view['byteOffset'] = len(out)
            out.extend(blob[start:start + view['byteLength']])
            out.extend(b'\0' * (-len(out) % 4))
            accessor['bufferView'] = len(views)
            views.append(view)
            moved[index] = len(accessors)
            accessors.append(accessor)
        return moved[index]

    for animation in gltf['animations']:
        channels, samplers = [], []
        for channel in animation['channels']:
            bone = gltf['nodes'][channel['target']['node']]['name'].split()[-1]
            path_, bones = channel['target']['path'], wanted[animation['name']]
            if path_ != 'rotation' and not ((bones is None or 'Pelvis' in bones) and path_ == 'translation' and bone == 'Pelvis'):
                continue
            if bones is not None and not bone.startswith(bones):
                continue
            sampler = animation['samplers'][channel['sampler']]
            channels.append({**channel, 'sampler': len(samplers)})
            samplers.append({**sampler, 'input': keep(sampler['input']), 'output': keep(sampler['output'])})
        animation['channels'], animation['samplers'] = channels, samplers
    for node in gltf['nodes']:
        node.pop('skin', None)
        node.pop('mesh', None)
    for unused in ('skins', 'meshes', 'materials', 'textures', 'images', 'samplers'):
        gltf.pop(unused, None)
    gltf |= {'accessors': accessors, 'bufferViews': views, 'buffers': [{'byteLength': len(out)}]}
    text = json.dumps(gltf, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    path.write_bytes(struct.pack('<4sII', b'glTF', 2, 28 + len(text) + len(out)) + struct.pack('<I4s', len(text), b'JSON') + text
                     + struct.pack('<I4s', len(out), b'BIN\0') + bytes(out))


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    base.scene = bpy.context.scene
    base.scene.render.fps = 30
    clips = [(name, base.sample(f'{file}.max.fbx')[first:last]) for name, file, first, last in GESTURES]
    character, parts = base.load(f'{base.CHARACTER}.fbx')
    character.animation_data_clear()
    for bone in character.pose.bones:
        bone.matrix_basis = Matrix()
    for o in parts:
        if o != character:
            bpy.data.objects.remove(o)
    for name, frames in clips:
        base.animate(character, name, frames)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT), export_format='GLB', export_yup=True, export_animations=True,
        export_animation_mode='NLA_TRACKS', export_frame_range=False, export_force_sampling=False,
        export_optimize_animation_size=True)
    keep_channels(OUT, {name: UPPER for name, *_ in GESTURES})
    print(f'{OUT.name}: {OUT.stat().st_size} bytes')


if __name__ == '__main__':
    main()
