"""Fits the Tripo man (Mixamo rig, modelled in mid-step) to the Explore character's skeleton.

  npm run models:explorer-man

Reads client/assets-src/explorer-man/muscular-man.glb (git-ignored) and writes
client/public/models/explorer/explorer-man.glb: mesh, texture and the unchanged
Bip01 skeleton of explorer.glb, whose clips it plays (see PersonAvatar.ts).

Every Mixamo bone has a counterpart. Each is turned, moved and stretched onto its
counterpart's rest pose, and the vertices follow by their own skin weights, which
stands him up straight and gives him the limb lengths the clips were made for.
His skin, painted a strong orange, is toned down on the way. Blender only reads and
writes the picture; the rest is numpy.
"""
import json
import pathlib
import struct
import tempfile

import bpy
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'client/assets-src/explorer-man/muscular-man.glb'
MODELS = ROOT / 'client/public/models/explorer'
OUT = MODELS / 'explorer-man.glb'
TYPES = {5121: 'u1', 5123: '<u2', 5125: '<u4', 5126: '<f4'}
WIDTHS = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
UP = np.array([0, 1.0, 0])


def load(path):
    data = path.read_bytes()
    n = struct.unpack('<I', data[12:16])[0]
    return json.loads(data[20:20 + n]), data[28 + n:]


def view(doc, blob, index):
    v = doc['bufferViews'][index]
    start = v.get('byteOffset', 0)
    return blob[start:start + v['byteLength']]


def read(doc, blob, index):
    a = doc['accessors'][index]
    v = doc['bufferViews'][a['bufferView']]
    kind, width = np.dtype(TYPES[a['componentType']]), WIDTHS[a['type']]
    stride = v.get('byteStride', kind.itemsize * width)
    start = v.get('byteOffset', 0) + a.get('byteOffset', 0)
    out = np.array([np.frombuffer(blob, kind, width, start + i * stride) for i in range(a['count'])])
    return out / np.iinfo(kind).max if a.get('normalized') else out


def joints(doc, blob):
    """Names of the skin's joints in order, and where each is at rest."""
    skin = doc['skins'][0]
    names = [doc['nodes'][i]['name'].replace('mixamorig:', '') for i in skin['joints']]
    inverse = read(doc, blob, skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1).astype(float)
    return names, {n: np.linalg.inv(m)[:3, 3] for n, m in zip(names, inverse)}


def unit(v):
    return v / np.linalg.norm(v)


def turn(axis, angle):
    x, y, z = unit(axis)
    k = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return np.eye(3) + np.sin(angle) * k + (1 - np.cos(angle)) * k @ k


def swing(a, b):
    """The shortest turn from direction a to b."""
    a, b = unit(a), unit(b)
    axis = np.cross(a, b)
    return np.eye(3) if np.linalg.norm(axis) < 1e-8 else turn(axis, np.arctan2(np.linalg.norm(axis), a @ b))


def frame(along, side):
    y = unit(along)
    z = unit(np.cross(side, y))
    return np.stack([np.cross(y, z), y, z], axis=1)


def twist(rotation, axis):
    """The angle a rotation turns about an axis."""
    w = np.trace(rotation)
    q = np.array([rotation[2, 1] - rotation[1, 2], rotation[0, 2] - rotation[2, 0], rotation[1, 0] - rotation[0, 1]])
    return 2 * np.arctan2(q @ unit(axis) / 2, (1 + w) / 2)


SKIN = np.array([203, 150, 120]) / 255
LUMA = np.array([0.299, 0.587, 0.114])


def natural_skin(jpeg):
    """The sheet with its orange skin moved most of the way to SKIN's hue, light and shade kept."""
    with tempfile.TemporaryDirectory() as folder:
        path = pathlib.Path(folder) / 'sheet.jpg'
        path.write_bytes(jpeg)
        image = bpy.data.images.load(str(path))
        pixels = np.empty(len(image.pixels), 'f4')
        image.pixels.foreach_get(pixels)
        rgb = pixels.reshape(-1, image.channels)[:, :3]
        r, g, b = rgb.T
        ramp = lambda v, low, high: np.clip((v - low) / (high - low), 0, 1)
        # Bright and far redder than green: not the shirt, nor the darker brown of the hair and boots.
        share = 0.8 * ramp(r, 0.36, 0.56) * ramp(r - g, 0.08, 0.2) * ramp(g - b, -0.08, 0)
        toned = (rgb @ LUMA)[:, None] * 1.05 * SKIN / (SKIN @ LUMA)
        rgb += (np.clip(toned, 0, 1) - rgb) * share[:, None]
        image.pixels.foreach_set(pixels)
        image.filepath_raw, image.file_format = str(path), 'JPEG'
        image.save(quality=90)
        return path.read_bytes()


man, man_blob = load(SOURCE)
rig, rig_blob = load(MODELS / 'explorer.glb')
man_names, src = joints(man, man_blob)
rig_names, dst = joints(rig, rig_blob)
primitive = man['meshes'][0]['primitives'][0]
part = {k: read(man, man_blob, i) for k, i in primitive['attributes'].items()}
points = part['POSITION'].astype(float)
SIZE = rig['scenes'][0]['extras']['height'] / np.ptp(points[:, 1])
FINGERS = {'Thumb': 0, 'Index': 1, 'Middle': 2, 'Ring': 3, 'Pinky': 4}

moves, target, turns = {}, {}, {}


def fit(bone, to, rotation, a, b, c, length=None):
    """Moves source point a to c with a turn, stretched along a→b to `length` metres."""
    d = unit(b - a)
    stretch = 1 if length is None else np.clip(length / (np.linalg.norm(b - a) * SIZE), 0.6, 1.6)
    linear = rotation @ (np.eye(3) + (stretch - 1) * np.outer(d, d)) * SIZE
    moves[bone] = (linear, c - linear @ a)
    target[bone], turns[bone] = to, rotation


def along(bone, to, parent, a, b, c, d):
    fit(bone, to, swing(turns[parent] @ (b - a), d - c) @ turns[parent], a, b, c, np.linalg.norm(d - c))


# The trunk: squared up, each length of it on its counterpart.
hips, hips_to = (src['LeftUpLeg'] + src['RightUpLeg']) / 2, (dst['Bip01 L Thigh'] + dst['Bip01 R Thigh']) / 2
X = np.array([1.0, 0, 0])
trunk = [('Hips', 'Bip01 Pelvis', hips, hips_to), *((n, f'Bip01 {n}', src[n], dst[f'Bip01 {n}']) for n in ('Spine', 'Spine1', 'Spine2', 'Neck', 'Head'))]
across = {'Hips': src['LeftUpLeg'] - src['RightUpLeg']}
for (bone, to, a, c), (_, _, b, d) in zip(trunk, trunk[1:]):
    side = across.get(bone, src['LeftArm'] - src['RightArm'])
    fit(bone, to, frame(d - c, X) @ frame(b - a, side).T, a, b, c, np.linalg.norm(d - c))
# He is deeper in the body than the Rocketbox figure: flatter, his hands reach a rifle without sinking into the shirt.
for bone, depth in (('Hips', 0.92), ('Spine', 0.82), ('Spine1', 0.82), ('Spine2', 0.9)):
    linear, shift = moves[bone]
    c = dst[target[bone]]
    flat = np.diag([1, 1, depth])
    moves[bone] = (flat @ linear, flat @ (shift - c) + c)
fit('Head', 'Bip01 Head', np.eye(3), src['Head'], src['HeadTop_End'], dst['Bip01 Head'])
moves['HeadTop_End'], target['HeadTop_End'] = moves['Head'], 'Bip01 Head'

planted = SIZE * src['RightFoot'][1]  # Ankle height in his boots; the right foot is the one flat on the ground.
fall = src['RightFoot'][1] - src['RightToeBase'][1]
reach = np.hypot(*(src['RightToeBase'] - src['RightFoot'])[[0, 2]])
for name, s in (('Left', 'L'), ('Right', 'R')):
    a = lambda n: src[name + n]
    b = lambda n: dst[f'Bip01 {s} {n}']
    # Legs: the ankle stands as high as the boots need, over the skeleton's.
    ankle = b('Foot') * [1, 0, 1] + UP * planted
    along(f'{name}UpLeg', f'Bip01 {s} Thigh', 'Hips', a('UpLeg'), a('Leg'), b('Thigh'), b('Calf'))
    along(f'{name}Leg', f'Bip01 {s} Calf', f'{name}UpLeg', a('Leg'), a('Foot'), b('Calf'), ankle)
    out = unit((b('Toe0') - b('Foot')) * [1, 0, 1])
    foot = a('ToeBase') - a('Foot')
    level = lambda along, ahead: frame(along, np.cross(UP, ahead))
    ahead = unit(foot * [1, 0, 1])
    fit(f'{name}Foot', f'Bip01 {s} Foot', level(out * reach - UP * fall, out) @ level(foot, ahead).T, a('Foot'), a('ToeBase'), ankle)
    linear, shift = moves[f'{name}Foot']
    toe = a('Toe_End') - a('ToeBase')
    fit(f'{name}ToeBase', f'Bip01 {s} Toe0', level(out, out) @ level(toe, unit(toe * [1, 0, 1])).T if abs(unit(toe)[1]) < 0.9 else turns[f'{name}Foot'],
        a('ToeBase'), a('Toe_End'), linear @ a('ToeBase') + shift)
    moves[f'{name}Toe_End'], target[f'{name}Toe_End'] = moves[f'{name}ToeBase'], f'Bip01 {s} Toe0'
    # Arms. Half of the wrist's twist goes to the forearm, so the wrist does not wring.
    along(f'{name}Shoulder', f'Bip01 {s} Clavicle', 'Spine2', a('Shoulder'), a('Arm'), b('Clavicle'), b('UpperArm'))
    along(f'{name}Arm', f'Bip01 {s} UpperArm', 'Spine2', a('Arm'), a('ForeArm'), b('UpperArm'), b('Forearm'))
    along(f'{name}ForeArm', f'Bip01 {s} Forearm', f'{name}Arm', a('ForeArm'), a('Hand'), b('Forearm'), b('Hand'))
    hand = frame(b('Finger2') - b('Hand'), b('Finger1') - b('Finger4')) @ frame(a('HandMiddle1') - a('Hand'), a('HandIndex1') - a('HandPinky1')).T
    fore = b('Hand') - b('Forearm')
    wrung = twist(hand @ turns[f'{name}ForeArm'].T, fore)
    print(f'{name} wrist twist {np.degrees(wrung):.0f} degrees')
    fit(f'{name}ForeArm', f'Bip01 {s} Forearm', turn(fore, wrung / 2) @ turns[f'{name}ForeArm'], a('ForeArm'), a('Hand'), b('Forearm'), np.linalg.norm(fore))
    fit(f'{name}Hand', f'Bip01 {s} Hand', hand, a('Hand'), a('HandMiddle1'), b('Hand'), np.linalg.norm(b('Finger2') - b('Hand')))
    for finger, k in FINGERS.items():
        parent = f'{name}Hand'
        for i, suffix in enumerate(('', '1', '2'), 1):
            bone, to = f'{name}Hand{finger}{i}', f'Bip01 {s} Finger{k}{suffix}'
            p, q = src[bone], src[f'{name}Hand{finger}{i + 1}']
            if i < 3:
                along(bone, to, parent, p, q, dst[to], dst[f'Bip01 {s} Finger{k}{i}'])
            else:
                fit(bone, to, turns[parent], p, q, dst[to])
            parent = bone
        moves[f'{name}Hand{finger}4'], target[f'{name}Hand{finger}4'] = moves[parent], target[parent]

weights = part['WEIGHTS_0'].astype(float)
weights /= weights.sum(axis=1, keepdims=True)
index = part['JOINTS_0'].astype(int)
linear = np.einsum('vi,vijk->vjk', weights, np.array([moves[n][0] for n in man_names])[index])
shift = np.einsum('vi,vij->vj', weights, np.array([moves[n][1] for n in man_names])[index])
placed = np.einsum('vij,vj->vi', linear, points) + shift
normals = np.einsum('vji,vj->vi', np.linalg.inv(linear), part['NORMAL'].astype(float))
normals /= np.linalg.norm(normals, axis=1, keepdims=True)
for side in (1, -1):  # Soles to the ground.
    leg = placed[:, 0] * side > 0
    print(f'sole at {placed[leg, 1].min():.3f} m')
    low = leg & (placed[:, 1] < 0.35)
    fade = np.clip((0.35 - placed[low, 1]) / 0.2, 0, 1)
    placed[low, 1] -= placed[leg, 1].min() * fade
assert np.linalg.det(linear).min() > 0, 'A part of him is inside out'

blob = bytearray()
views, accessors = [], []


def add(data):
    blob.extend(b'\0' * (-len(blob) % 4))
    views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(data)})
    blob.extend(data)
    return len(views) - 1


def accessor(array, component, kind, **extra):
    accessors.append({'bufferView': add(array.astype(TYPES[component]).tobytes()), 'componentType': component, 'count': len(array), 'type': kind, **extra})
    return len(accessors) - 1


to_rig = np.array([rig_names.index(target[n]) for n in man_names])
mesh = {'name': 'explorer_man', 'primitives': [{'material': 0, 'attributes': {
    'POSITION': accessor(placed, 5126, 'VEC3', min=placed.min(axis=0).astype('f4').tolist(), max=placed.max(axis=0).astype('f4').tolist()),
    'NORMAL': accessor(normals, 5126, 'VEC3'),
    'TEXCOORD_0': accessor(part['TEXCOORD_0'], 5126, 'VEC2'),
    'JOINTS_0': accessor(np.where(weights > 0, to_rig[index], 0), 5121, 'VEC4'),
    'WEIGHTS_0': accessor(weights, 5126, 'VEC4'),
}, 'indices': accessor(read(man, man_blob, primitive['indices']), 5123, 'SCALAR')}]}
skin = {**rig['skins'][0], 'inverseBindMatrices': accessor(read(rig, rig_blob, rig['skins'][0]['inverseBindMatrices']), 5126, 'MAT4')}
picture = man['images'][0]
image = {'name': 'explorer_man', 'mimeType': picture['mimeType'], 'bufferView': add(natural_skin(view(man, man_blob, picture['bufferView'])))}
# Not named 'body': PlayerAppearance repaints that sheet by where Rocketbox's clothes are on it.
material = {'name': 'explorer_man', 'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicFactor': 0, 'roughnessFactor': 0.85}}
blob.extend(b'\0' * (-len(blob) % 4))
doc = {
    'asset': {'version': '2.0', 'generator': 'CityZen build-explorer-man.py', **({'extras': man['asset']['extras']} if 'extras' in man['asset'] else {})},
    'scene': 0, 'scenes': rig['scenes'], 'nodes': rig['nodes'], 'skins': [skin], 'meshes': [mesh], 'materials': [material],
    'textures': [{'source': 0, 'sampler': 0}], 'samplers': [{'magFilter': 9729, 'minFilter': 9987}], 'images': [image],
    'accessors': accessors, 'bufferViews': views, 'buffers': [{'byteLength': len(blob)}],
}
text = json.dumps(doc, separators=(',', ':')).encode()
text += b' ' * (-len(text) % 4)
OUT.write_bytes(struct.pack('<4sII', b'glTF', 2, 28 + len(text) + len(blob)) + struct.pack('<I4s', len(text), b'JSON') + text
                + struct.pack('<I4s', len(blob), b'BIN\0') + blob)
print(f'{OUT.relative_to(ROOT)}: {len(placed)} vertices, {placed[:, 1].max():.3f} m, {OUT.stat().st_size:,} bytes')
