"""Dresses the player's default man in whole outfits: his head on other Rocketbox people's clothes.

  npm run models:outfits            all of them
  npm run models:outfits -- -- suit some of them

Reads the baked GLBs in client/public/models (the man, and the workers and drivers whose
clothes these are) and writes client/public/models/explorer/outfits/<name>.glb: meshes on
the unchanged Bip01 skeleton of explorer.glb, whose clips they play (see PersonAvatar.ts).

His head is cut off at the neck, moved to where the Rocketbox heads sit, and given a new
lower neck in the shape of theirs, which every collar was made to go round. Bare hands are
tinted to his skin. `classic` is explorer.glb's own body, which PlayerAppearance recolours.

His sheet is in too many scraps to paint on by place, so each file also has what the barber and
the tattooist need: a `crop` morph that presses his hair flat, outfits/hair.png saying which of
his sheet is hair, and patches of his skin to ink (`tattoo_*`). The default man gets them too.
Blender only reads and writes pictures; the rest is numpy.
"""
import json
import pathlib
import struct
import sys
import tempfile

import bpy
import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from uniforms import heal

ROOT = pathlib.Path(__file__).resolve().parent.parent
MODELS = ROOT / 'client/public/models'
OUT = MODELS / 'explorer/outfits'
TYPES = {5121: 'u1', 5123: '<u2', 5125: '<u4', 5126: '<f4'}
WIDTHS = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}

# `wear`: the source's materials that are clothes. `hat`: which of them is on the head, and how much
# larger it must be for his; `skip` drops loose pieces of it that lie wholly ahead of that z (a visor's
# frame); `hood`: it covers all but the face.
OUTFITS = {
    'classic': {'source': 'explorer/explorer.glb', 'wear': ['body']},
    'suit': {'source': 'drivers/taxi.glb', 'wear': ['body']},
    'firefighter': {'source': 'workers/fire.glb', 'wear': ['body', 'helmet'], 'hat': 'helmet', 'grow': (1.08, 1.0, 1.05), 'hood': True,
                    # Its first owner's name, on the back, with the rust that ran from it, and on the chest.
                    'heal': [((456, 229, 570, 298), (0, -141)), ((414, 502, 453, 512), (-1, -40))]},
    'builder': {'source': 'workers/construction.glb', 'wear': ['body', 'tools', 'helmet'], 'hat': 'helmet', 'grow': (1.03, 1.0, 1.03), 'skip': 0.028},
    # These caps are part of their first owner's head: loose pieces `above` a height, or `knit` into it.
    'police': {'source': 'workers/police.glb', 'wear': ['body', 'equipment', 'head'], 'hat': 'head', 'above': 1.69, 'grow': (1.06, 1.0, 1.08)},
    'security': {'source': 'drivers/bus.glb', 'wear': ['body', 'equipment', 'head'], 'hat': 'head', 'above': 1.69, 'grow': (1.06, 1.0, 1.08)},
    'delivery': {'source': 'drivers/delivery.glb', 'wear': ['body', 'head'], 'hat': 'head', 'knit': True, 'grow': (1.05, 1.03, 1.08)},
    'farmer': {'source': 'workers/farm.glb', 'wear': ['body']},
}
SHIFT_UP = 0.0  # Any higher and he is through the roof of a Civic.
CUT_BACK, CUT_FRONT = (-0.07, 1.588), (0.075, 1.522)  # (z, y) of the cut through his neck, before the shift.
# Where his head is inked, in metres as it sits on an outfit: middle, the way it faces, size.
INK = {
    'star': ((0.062, 1.580, -0.012), (1, 0, -0.1), 0.034),
    'tear': ((0.046, 1.660, 0.10), (0.45, 0, 1), 0.013),
    'rose': ((0.0, 1.522, 0.05), (0, -0.25, 1), 0.044),
}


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
    out = np.ndarray((a['count'], width), kind, blob, start, (stride, kind.itemsize)).copy()
    return out / np.iinfo(kind).max if a.get('normalized') else out


def part(doc, blob, name, names):
    """One material's mesh, its joints numbered as in `names`."""
    own = [doc['nodes'][i]['name'] for i in doc['skins'][0]['joints']]
    remap = np.array([names.index(n) for n in own])
    for mesh in doc['meshes']:
        for p in mesh['primitives']:
            if doc['materials'][p['material']]['name'] == name:
                at = p['attributes']
                weights = read(doc, blob, at['WEIGHTS_0']).astype(float)
                return {
                    'at': read(doc, blob, at['POSITION']).astype(float), 'normal': read(doc, blob, at['NORMAL']).astype(float),
                    'uv': read(doc, blob, at['TEXCOORD_0']).astype(float), 'joint': remap[read(doc, blob, at['JOINTS_0']).astype(int)],
                    'weight': weights / weights.sum(axis=1, keepdims=True), 'faces': read(doc, blob, p['indices']).reshape(-1, 3).astype(int),
                    'material': doc['materials'][p['material']],
                }
    raise KeyError(name)


def keep(mesh, faces):
    """The mesh with only these faces, and only the vertices they use."""
    used, index = np.unique(faces, return_inverse=True)
    return {**mesh, **{k: mesh[k][used] for k in ('at', 'normal', 'uv', 'joint', 'weight')}, 'faces': index.reshape(-1, 3)}


def welded(at):
    return np.unique(at.round(5), axis=0, return_inverse=True)[1].ravel()


def pieces(mesh):
    """A number for each vertex: the loose piece it belongs to."""
    label = welded(mesh['at'])
    faces = label[mesh['faces']]
    root = np.arange(label.max() + 1)
    while True:
        low = root[faces].min(axis=1)
        new = root.copy()
        for k in range(3):
            np.minimum.at(new, faces[:, k], low)
        if (new == root).all():
            return root[label]
        root = new


def picture(doc, blob, texture):
    """An image as float rows from the top."""
    image = doc['images'][texture_source(doc, texture)]
    with tempfile.TemporaryDirectory() as folder:
        path = pathlib.Path(folder) / ('sheet' + {'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp'}[image['mimeType']])
        path.write_bytes(view(doc, blob, image['bufferView']))
        loaded = bpy.data.images.load(str(path))
        pixels = np.empty(len(loaded.pixels), 'f4')
        loaded.pixels.foreach_get(pixels)
        w, h = loaded.size
        return pixels.reshape(h, w, loaded.channels)[::-1, :, :3].copy()


def texture_source(doc, texture):
    t = doc['textures'][texture['index']]
    return t['source'] if 'source' in t else t['extensions']['EXT_texture_webp']['source']


def jpeg(rgb):
    h, w = rgb.shape[:2]
    image = bpy.data.images.new('sheet', w, h)
    image.pixels.foreach_set(np.dstack([rgb, np.ones((h, w), 'f4')])[::-1].astype('f4').ravel())
    with tempfile.TemporaryDirectory() as folder:
        path = pathlib.Path(folder) / 'sheet.jpg'
        image.filepath_raw, image.file_format = str(path), 'JPEG'
        image.save(quality=90)
        return path.read_bytes()


def sample(rgb, uv):
    h, w = rgb.shape[:2]
    return rgb[np.clip((uv[:, 1] % 1 * h).astype(int), 0, h - 1), np.clip((uv[:, 0] % 1 * w).astype(int), 0, w - 1)]


def is_skin(rgb):
    r, g, b = np.moveaxis(rgb, -1, 0)
    return (r > 0.28) & (r - g > 0.06) & (g - b > 0.0) & (r - b > 0.12)


def covered(shape, uv, faces, margin=3):
    """Which pixels of a sheet these faces are painted from."""
    h, w = shape[:2]
    mask = np.zeros((h, w), bool)
    for tri in uv[faces] * [w, h]:
        x0, y0 = np.maximum(np.floor(tri.min(axis=0)).astype(int) - margin, 0)
        x1, y1 = np.minimum(np.ceil(tri.max(axis=0)).astype(int) + margin, [w, h])
        if x1 <= x0 or y1 <= y0:
            continue
        x, y = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5)
        a, b, c = tri
        area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        inside = np.ones(x.shape, bool)
        for p, q in ((a, b), (b, c), (c, a)):
            edge = ((q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0])) * np.sign(area)
            inside &= edge >= -margin * np.hypot(*(q - p))
        mask[y0:y1, x0:x1] |= inside
    return mask


rig, rig_blob = load(MODELS / 'explorer/explorer.glb')
REST = {}
NAMES = [rig['nodes'][i]['name'] for i in rig['skins'][0]['joints']]
for _name, _bind in zip(NAMES, read(rig, rig_blob, rig['skins'][0]['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1).astype(float)):
    REST[_name] = np.linalg.inv(_bind)[:3, 3]
neck_like = part(rig, rig_blob, 'head', NAMES)


def neck_radius(angle, y):
    """How far out the Rocketbox neck is from its axis, at these bearings and heights."""
    at = neck_like['at']
    low = at[(at[:, 1] < 1.6) & (np.hypot(at[:, 0], at[:, 2] - AXIS_Z) < 0.1)]
    bearing = np.arctan2(low[:, 0], low[:, 2] - AXIS_Z)
    out = np.hypot(low[:, 0], low[:, 2] - AXIS_Z)
    turn = np.angle(np.exp(1j * (angle[:, None] - bearing[None])))
    near = np.exp(-(turn / 0.25) ** 2 - ((y[:, None] - low[None, :, 1]) / 0.012) ** 2) + 1e-9
    return (near * out).sum(axis=1) / near.sum(axis=1)


AXIS_Z = 0.0


def make_head(man, sheet):
    slope = (CUT_FRONT[1] - CUT_BACK[1]) / (CUT_FRONT[0] - CUT_BACK[0])
    above = lambda at: at[:, 1] - (CUT_BACK[1] + slope * (np.clip(at[:, 2], CUT_BACK[0], CUT_FRONT[0]) - CUT_BACK[0]))
    # Cut the faces the plane crosses, so the edge is even.
    at, faces = man['at'], man['faces']
    level = above(at)
    near = np.abs(at[:, 0]) < 0.16
    whole = faces[(level[faces] >= 0).all(axis=1) & near[faces].all(axis=1)]
    crossing = faces[(level[faces] >= 0).any(axis=1) & (level[faces] < 0).any(axis=1) & near[faces].all(axis=1)]
    columns = {k: list(man[k]) for k in ('at', 'normal', 'uv', 'joint', 'weight')}
    made = {}

    def between(i, j):
        i, j = (i, j) if level[i] >= 0 else (j, i)
        if (i, j) not in made:
            t = level[i] / (level[i] - level[j])
            made[i, j] = len(columns['at'])
            for k in ('at', 'normal', 'uv'):
                columns[k].append(man[k][i] + (man[k][j] - man[k][i]) * t)
            for k in ('joint', 'weight'):
                columns[k].append(man[k][i])
        return made[i, j]

    cut = []
    for face in crossing:
        up = [level[i] >= 0 for i in face]
        k = up.index(True) if sum(up) == 1 else up.index(False)
        a, b, c = np.roll(face, -k)
        ab, ac = between(a, b), between(a, c)
        cut += [(a, ab, ac)] if sum(up) == 1 else [(ab, b, c), (ab, c, ac)]
    head = keep({**man, **{k: np.array(v) for k, v in columns.items()}}, np.array([*whole, *cut]))
    # The piece with the crown and what is loose in it, as his eyes are: not the tops of the shoulders.
    label = pieces(head)
    his = [k for k in np.unique(label) if k == label[head['at'][:, 1].argmax()] or head['at'][label == k][:, 1].min() > 1.6]
    print('loose parts of the head:', len(his) - 1)
    head = keep(head, head['faces'][np.isin(label[head['faces'][:, 0]], his)])

    # Where the Rocketbox heads sit: centred, and as far back.
    skull = head['at'][head['at'][:, 1] > 1.66]
    theirs = neck_like['at'][neck_like['at'][:, 1] > 1.66]
    middle = lambda p, k: (p[:, k].min() + p[:, k].max()) / 2
    move = np.array([middle(theirs, 0) - middle(skull, 0), SHIFT_UP, middle(theirs, 2) - middle(skull, 2)])
    print('head moved', move.round(3))
    head['at'] += move
    level = above(head['at'] - move)

    # The neck narrows to theirs towards the cut; the chin is left alone.
    at = head['at']
    bearing, out = np.arctan2(at[:, 0], at[:, 2] - AXIS_Z), np.hypot(at[:, 0], at[:, 2] - AXIS_Z)
    fade = np.clip(1 - level / 0.05, 0, 1)
    fade = fade * fade * (3 - 2 * fade) * np.clip((0.085 - at[:, 2]) / 0.03, 0, 1)
    slim = out + (np.minimum(out, neck_radius(bearing, at[:, 1])) - out) * fade
    at[:, 0] *= slim / out
    at[:, 2] = AXIS_Z + (at[:, 2] - AXIS_Z) * slim / out

    # A new lower neck: from the cut edge down inside the collar, moving with the chest as theirs does.
    label = welded(at)
    edges = {}
    for a, b, c in head['faces']:
        for i, j in ((a, b), (b, c), (c, a)):
            edges.setdefault((label[i], label[j]), (i, j))
    rim = [pair for key, pair in edges.items() if key[::-1] not in edges and max(level[list(pair)]) < 0.004]
    ends = sorted({i for pair in rim for i in pair})
    print(f'cut edge: {len(rim)} edges')
    top = at[ends]
    bearing = np.arctan2(top[:, 0], top[:, 2] - AXIS_Z)
    foot_y = np.minimum(1.512 + 0.012 * np.cos(bearing) * -1, top[:, 1] - 0.012)
    foot_r = np.minimum(neck_radius(bearing, foot_y), 0.066)
    foot = np.stack([np.sin(bearing) * foot_r, foot_y, AXIS_Z + np.cos(bearing) * foot_r], axis=1)
    # Then out over the chest, so that there is no seeing down inside an open collar.
    chest_r = np.where(np.cos(bearing) > 0, 0.078, 0.07)
    chest = np.stack([np.sin(bearing) * chest_r, foot_y - 0.045, AXIS_Z + np.cos(bearing) * chest_r], axis=1)
    nearest = ((foot[:, None] - neck_like['at'][None]) ** 2).sum(axis=2).argmin(axis=1)
    out_dir = np.stack([np.sin(bearing), 0 * bearing, np.cos(bearing)], axis=1)
    rows, count = [dict(zip(ends, ends))], len(at)
    grown = {k: [head[k]] for k in ('at', 'normal', 'uv', 'joint', 'weight')}
    for t in (0.33, 0.67, 1.0, 2.0):
        grown['at'].append(top + (foot - top) * t if t <= 1 else chest)
        t = min(t, 1)
        normal = head['normal'][ends] * (1 - t) + out_dir * t
        grown['normal'].append(normal / np.linalg.norm(normal, axis=1, keepdims=True))
        grown['uv'].append(head['uv'][ends])
        theirs_now = t > 0.5
        grown['joint'].append(neck_like['joint'][nearest] if theirs_now else head['joint'][ends])
        grown['weight'].append(neck_like['weight'][nearest] if theirs_now else head['weight'][ends])
        rows.append({i: count + n for n, i in enumerate(ends)})
        count += len(ends)
    skirt = []
    for up, down in zip(rows, rows[1:]):
        for i, j in rim:
            skirt += [(up[j], up[i], down[i]), (up[j], down[i], down[j])]
    head = {**head, **{k: np.concatenate(v) for k, v in grown.items()}, 'faces': np.concatenate([head['faces'], skirt])}

    # Only his head's part of the sheet, the rest left black; the layout is the same as on the whole of him.
    on_head = covered(sheet.shape, head['uv'], head['faces'], 6)
    face = covered(sheet.shape, head['uv'], head['faces'][(head['at'][head['faces']][:, :, 2] > 0.02).all(axis=1)], 0) & is_skin(sheet)
    head['sheet'] = jpeg(sheet * on_head[..., None])
    return head, np.median(sheet[face], axis=0), move


def under_hat(head, hood, brim):
    """His head as the hat has it: hair pressed flat, and without what is out of sight."""
    at = head['at'].copy()
    press = np.clip((at[:, 1] - brim) / 0.02, 0, 1)
    middle = np.array([0, 1.72, 0.02])
    at += (middle + (at - middle) * [0.86, 0.6, 0.78] - at) * press[:, None]
    hidden = at[:, 1] > 1.75
    if hood:
        # The chin goes behind its strap; the back of the head, the ears and the throat are covered.
        chin = np.clip((1.59 - at[:, 1]) / 0.025, 0, 1) * np.clip((at[:, 2] - 0.05) / 0.03, 0, 1)
        at[:, 2] -= 0.016 * chin
        at[:, 0] *= 1 - 0.12 * chin
        hidden |= (at[:, 2] < 0.045) | (at[:, 1] < 1.525)
    bare = {k: v for k, v in head.items() if k not in ('press', 'press_normal')}
    return keep({**bare, 'at': at}, head['faces'][~hidden[head['faces']].all(axis=1)])


def write(path, meshes, extras):
    blob = bytearray()
    views, accessors, images, textures, materials, primitives = [], [], [], [], [], []

    def add(data):
        blob.extend(b'\0' * (-len(blob) % 4))
        views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(data)})
        blob.extend(data)
        return len(views) - 1

    def accessor(array, component, kind, **extra):
        accessors.append({'bufferView': add(array.astype(TYPES[component]).tobytes()), 'componentType': component, 'count': len(array), 'type': kind, **extra})
        return len(accessors) - 1

    def texture(data, mime):
        images.append({'mimeType': mime, 'bufferView': add(data)})
        textures.append({'source': len(images) - 1, 'sampler': 0})
        return {'index': len(textures) - 1}

    pictures = {}
    for name, m in meshes:
        at = m['at']
        if 'sheet' not in m:  # A patch to ink: the game paints it.
            material = {'name': name, 'pbrMetallicRoughness': {'metallicFactor': 0, 'roughnessFactor': 0.85}}
        else:
            if m['sheet'] not in pictures:  # Both his heads are painted from one sheet.
                pictures[m['sheet']] = texture(m['sheet'], 'image/jpeg')
            material = {'name': name, 'doubleSided': m.get('double', False), 'pbrMetallicRoughness': {
                'baseColorTexture': pictures[m['sheet']], 'metallicFactor': 0, 'roughnessFactor': m.get('rough', 0.85)}}
        if 'bumps' in m:
            material['normalTexture'] = texture(*m['bumps'])
        materials.append(material)
        primitives.append({'name': name, 'primitives': [{'material': len(materials) - 1, 'attributes': {
            'POSITION': accessor(at, 5126, 'VEC3', min=at.min(axis=0).astype('f4').tolist(), max=at.max(axis=0).astype('f4').tolist()),
            'NORMAL': accessor(m['normal'], 5126, 'VEC3'), 'TEXCOORD_0': accessor(m['uv'], 5126, 'VEC2'),
            'JOINTS_0': accessor(np.where(m['weight'] > 0, m['joint'], 0), 5121, 'VEC4'), 'WEIGHTS_0': accessor(m['weight'], 5126, 'VEC4'),
        }, 'indices': accessor(m['faces'].reshape(-1, 1), 5123, 'SCALAR')}]})
        if 'press' in m:
            move = m['press']
            primitives[-1]['primitives'][0]['targets'] = [{
                'POSITION': accessor(move, 5126, 'VEC3', min=move.min(axis=0).astype('f4').tolist(), max=move.max(axis=0).astype('f4').tolist()),
                'NORMAL': accessor(m['press_normal'], 5126, 'VEC3')}]
            primitives[-1].update(weights=[0], extras={'targetNames': ['crop']})
    skin = {**rig['skins'][0], 'inverseBindMatrices': accessor(read(rig, rig_blob, rig['skins'][0]['inverseBindMatrices']), 5126, 'MAT4')}
    # The skeleton as it is, with these meshes in place of its own.
    nodes = [dict(n) for n in rig['nodes']]
    holder = next(i for i, n in enumerate(nodes) if 'mesh' in n)
    parent = next((n for n in nodes if holder in n.get('children', [])), None)
    scene = {**rig['scenes'][0], 'extras': {**rig['scenes'][0]['extras'], **extras}}
    more = []
    for i, (name, _) in enumerate(meshes):
        node = {'name': name, 'mesh': i, 'skin': 0}
        if i == 0:
            nodes[holder] = node
        else:
            nodes.append(node)
            more.append(len(nodes) - 1)
    if parent is None:
        scene['nodes'] = [*scene['nodes'], *more]
    else:
        parent['children'] = [*parent['children'], *more]
    blob.extend(b'\0' * (-len(blob) % 4))
    doc = {'asset': {'version': '2.0', 'generator': 'CityZen build-outfits.py'}, 'scene': 0, 'scenes': [scene], 'nodes': nodes, 'skins': [skin],
           'meshes': primitives, 'materials': materials, 'textures': textures, 'samplers': [{'magFilter': 9729, 'minFilter': 9987}], 'images': images,
           'accessors': accessors, 'bufferViews': views, 'buffers': [{'byteLength': len(blob)}]}
    text = json.dumps(doc, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(struct.pack('<4sII', b'glTF', 2, 28 + len(text) + len(blob)) + struct.pack('<I4s', len(text), b'JSON') + text
                     + struct.pack('<I4s', len(blob), b'BIN\0') + blob)
    print(f'{path.relative_to(ROOT)}: {sum(len(m["faces"]) for _, m in meshes)} triangles, {path.stat().st_size:,} bytes')


def patch(mesh, faces, uv, lift=0.0004):
    """Some of a mesh's faces as a skin of their own, just off the surface, with its own layout."""
    out = keep({**{k: mesh[k] for k in ('at', 'normal', 'joint', 'weight')}, 'uv': uv}, faces)
    out['at'] = out['at'] + out['normal'] * lift
    return out


def stamp(mesh, middle, facing, up, size, allowed=None, depth=0.03):
    """The faces a picture `size` across falls on, looking against `facing`; the picture's top is towards `up`."""
    n = np.array(facing, float) / np.linalg.norm(facing)
    right = np.cross(up, n)
    right /= np.linalg.norm(right)
    top = np.cross(n, right)
    from_middle = mesh['at'] - middle
    uv = np.stack([0.5 + from_middle @ right / size, 0.5 - from_middle @ top / size], axis=1)
    f = mesh['faces']
    ok = (uv[f].max(axis=1) > 0).all(axis=1) & (uv[f].min(axis=1) < 1).all(axis=1)
    ok &= (mesh['normal'][f] @ n).mean(axis=1) > 0.15
    ok &= (np.abs(from_middle @ n)[f] < depth).all(axis=1)
    if allowed is not None:
        ok &= allowed[f].all(axis=1)
    return patch(mesh, f[ok], uv) if ok.any() else None


def ink_head(mesh, move, allowed=None):
    return {name: stamp(mesh, np.array(middle) - move, facing, (0, 1, 0), size, allowed, 0.05)
            for name, (middle, facing, size) in INK.items()}


def ink_hands(mesh):
    anchors, bands = [], []
    strongest = mesh['joint'][np.arange(len(mesh['at'])), mesh['weight'].argmax(axis=1)]
    for side, sign in (('L', 1), ('R', -1)):
        b = lambda n: REST[f'Bip01 {side} {n}']
        ahead = b('Finger2') - b('Hand')
        back = np.cross(ahead, b('Finger1') - b('Finger4'))
        back *= np.sign(back @ [sign, 1, 0])
        on_hand = np.array([n.startswith(f'Bip01 {side} ') and ('Hand' in n or 'Finger' in n) for n in NAMES])[strongest]
        anchors.append(stamp(mesh, b('Hand') + ahead * 0.62, back, -ahead, 0.042, on_hand))
        uv, finger = np.full((len(mesh['at']), 2), 0.5), np.zeros(len(mesh['at']), int)
        for k in range(1, 5):
            mine = np.array([n.startswith(f'Bip01 {side} Finger{k}') for n in NAMES])[strongest]
            along = b(f'Finger{k}1') - b(f'Finger{k}')
            uv[mine, 1] = (mesh['at'][mine] - b(f'Finger{k}')) @ along / (along @ along)
            finger[mine] = k
        f = mesh['faces']
        on = (finger[f] > 0).all(axis=1) & (finger[f] == finger[f][:, :1]).all(axis=1) & (uv[f, 1].min(axis=1) < 1.05)
        if on.any():
            bands.append(patch(mesh, f[on], uv))
    return {'anchor': joined(anchors), 'bands': joined(bands)}


def joined(parts):
    parts = [p for p in parts if p]
    if not parts:
        return None
    start = np.cumsum([0, *(len(p['at']) for p in parts)])
    return {**{k: np.concatenate([p[k] for p in parts]) for k in ('at', 'normal', 'uv', 'joint', 'weight')},
            'faces': np.concatenate([p['faces'] + s for p, s in zip(parts, start)])}


def smooth(at, faces):
    label = welded(at)
    n = np.zeros((label.max() + 1, 3))
    turn = np.cross(at[faces[:, 1]] - at[faces[:, 0]], at[faces[:, 2]] - at[faces[:, 0]])
    for k in range(3):
        np.add.at(n, label[faces[:, k]], turn)
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    return n[label]


def hair_of(at, uv, faces, sheet):
    """How much of each pixel of his sheet is hair, 0..1: the dark parts, but not brows, eyes or beard."""
    middle = at[faces].mean(axis=1)
    x, y, z = middle.T
    scalp = (y > 1.60) & ~((z > 0.062) & (y < 1.716) & (np.abs(x) < 0.058)) & ~((y < 1.655) & (z > 0.0))
    light = sheet @ [0.299, 0.587, 0.114]
    return np.clip((0.33 - light) / 0.09, 0, 1) * covered(sheet.shape, uv, faces[scalp], 2)


def cropped(at, faces, hairy):
    """How far each vertex moves for the closest cut: the hair evened out and laid on the skull."""
    middle = np.array([0, 1.70, 0.02]) + [at[hairy > 0.5][:, 0].mean(), 0, 0]
    out = at - middle
    r = np.linalg.norm(out, axis=1)
    way = out / r[:, None]
    of = hairy > 0.3
    near = np.exp((way @ way[of].T - 1) / 0.07)
    even = (near * r[of]).sum(axis=1) / near.sum(axis=1)
    label = welded(at)
    share = np.zeros(label.max() + 1)
    np.maximum.at(share, label, hairy)
    move = way * ((np.minimum(r, even) - 0.011 - r) * share[label])[:, None]
    move[share[label] < 0.05] = 0
    # Smoothed with the skin about it, or the edge of the hair would stand up as a ridge.
    spot = np.zeros((label.max() + 1, 3))
    spot[label] = at + move
    edge = label[np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]])]
    edge = np.concatenate([edge, edge[:, ::-1]])
    give = share.copy()
    np.maximum.at(give, edge[:, 0], share[edge[:, 1]] * 0.5)
    ties = np.maximum(np.bincount(edge[:, 0], minlength=len(spot)), 1)
    for step in (0.5, -0.28) * 25:  # In and out again: smoothing alone would shrink his skull.
        about = np.stack([np.bincount(edge[:, 0], spot[edge[:, 1], k], len(spot)) for k in range(3)], axis=1) / ties[:, None]
        spot += (about - spot) * step * np.minimum(give, 1)[:, None]
    move = spot[label] - at
    move[give[label] < 0.05] = 0
    return move, smooth(at + move, faces) - smooth(at, faces)


def hair_at(hair, uv):
    """The hair about each vertex: they lie on the edges of the scraps, so not just their own pixel."""
    reach = 6
    return np.max([sample(hair[..., None], uv + np.array([i, j]) / len(hair))[:, 0] for i in (-reach, 0, reach) for j in (-reach, 0, reach)], axis=0)


only = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
assert all(name in OUTFITS for name in only), f'Unknown outfit in {only}'
man_file = MODELS / 'explorer/explorer-man.glb'
man_doc, man_blob = load(man_file)
man = part(man_doc, man_blob, 'explorer_man', NAMES)
man_paint = man['material']['pbrMetallicRoughness']['baseColorTexture']
man_sheet = picture(man_doc, man_blob, man_paint)
his_head, his_skin, his_move = make_head(man, man_sheet)

hair = hair_of(man['at'] + his_move, man['uv'], man['faces'], man_sheet)
print('hair is', (man_sheet[hair > 0.9] * 255).mean(axis=0).round(), 'and skin', (his_skin * 255).round())
OUT.mkdir(parents=True, exist_ok=True)
stencil = bpy.data.images.new('hair', *hair.shape[::-1])
stencil.pixels.foreach_set(np.dstack([hair] * 3 + [np.ones_like(hair)])[::-1].astype('f4').ravel())
stencil.scale(1024, 1024)
bpy.context.scene.render.image_settings.file_format = 'PNG'
bpy.context.scene.render.image_settings.color_mode = 'BW'
bpy.context.scene.view_settings.view_transform = 'Raw'
stencil.save_render(str(OUT / 'hair.png'))

for mesh, moved in ((his_head, np.zeros(3)), (man, his_move)):
    scalp = (mesh['at'][:, 1] + moved[1] > 1.60)
    hairy = hair_at(hair, mesh['uv']) * scalp
    front = (mesh['at'][:, 2] + moved[2] > 0.062) & (mesh['at'][:, 1] + moved[1] < 1.716) & (np.abs(mesh['at'][:, 0] + moved[0]) < 0.058)
    hairy[front] = 0
    mesh['press'], mesh['press_normal'] = cropped(mesh['at'], mesh['faces'], hairy)
head_ink = ink_head(his_head, np.zeros(3))
if not only:
    # The default man himself: the same mesh and picture, with his own patches.
    picture_of = man_doc['images'][texture_source(man_doc, man_paint)]
    man.update(sheet=view(man_doc, man_blob, picture_of['bufferView']), rough=0.85)
    bare = is_skin(np.max([sample(man_sheet, man['uv'] + np.array([i, j]) / len(man_sheet)) for i in (-5, 0, 5) for j in (-5, 0, 5)], axis=0))
    patches = {**ink_head(man, his_move, bare), **ink_hands(man)}
    write(man_file, [('explorer_man', man), *((f'tattoo_{k}', p) for k, p in patches.items() if p)], {})
for name, spec in OUTFITS.items():
    if only and name not in only:
        continue
    doc, blob = load(MODELS / spec['source'])
    heads, meshes, hands = [('player_head', his_head)], [], {}
    for wear in spec['wear']:
        mesh = part(doc, blob, wear, NAMES)
        paint = mesh['material']['pbrMetallicRoughness']
        sheet = picture(doc, blob, paint['baseColorTexture'])
        mesh['rough'] = paint.get('roughnessFactor', 1)
        mesh['double'] = mesh['material'].get('doubleSided', False)
        if 'normalTexture' in mesh['material']:
            image = doc['images'][texture_source(doc, mesh['material']['normalTexture'])]
            mesh['bumps'] = (view(doc, blob, image['bufferView']), image['mimeType'])
        if wear == 'body':
            for box, cloth in spec.get('heal', []):
                heal(sheet, box, cloth)
            grip = np.array(['Hand' in n or 'Finger' in n for n in NAMES])
            hand = (grip[mesh['joint']] * mesh['weight']).sum(axis=1) > 0.5
            mask = covered(sheet.shape, mesh['uv'], mesh['faces'][hand[mesh['faces']].any(axis=1)]) & is_skin(sheet)
            if mask.sum() > 0.002 * mask.size:
                tone = np.median(sheet[mask], axis=0)
                sheet[mask] = np.clip(sheet[mask] * his_skin / tone, 0, 1)
                hands = ink_hands(mesh)
                print(f'{name}: hands {tone.round(2)} to {his_skin.round(2)}')
        if wear in ('tools', 'equipment'):
            # Not what hangs down the thigh: it stays upright when he sits, through the seat.
            label = pieces(mesh)
            low = {k for k in np.unique(label) if mesh['at'][label == k][:, 1].min() < (0.82 if wear == 'tools' else 0.79)}
            mesh = keep(mesh, mesh['faces'][[label[f[0]] not in low for f in mesh['faces']]])
        if wear == spec.get('hat'):
            if 'skip' in spec:
                label = pieces(mesh)
                front = {k for k in np.unique(label) if mesh['at'][label == k][:, 2].min() > spec['skip']}
                mesh = keep(mesh, mesh['faces'][[label[f[0]] not in front for f in mesh['faces']]])
            if 'above' in spec:
                label = pieces(mesh)
                cap = [k for k in np.unique(label) if mesh['at'][label == k][:, 1].min() > spec['above']]
                mesh = keep(mesh, mesh['faces'][np.isin(label[mesh['faces'][:, 0]], cap)])
            if 'knit' in spec:
                # Its wool is grey, his hair and beard are brown, and it is at the top of the sheet.
                at_face = mesh['uv'][mesh['faces']].mean(axis=1)
                wool = sample(sheet, at_face)
                spot = mesh['at'][mesh['faces']].mean(axis=1)
                over_brow = (spot[:, 1] > 1.67 + 0.3 * spot[:, 2]) | ((spot[:, 2] < 0.03) & (mesh['at'][mesh['faces']][:, :, 1].min(axis=1) > 1.62))
                mesh = keep(mesh, mesh['faces'][(at_face[:, 1] < 0.385) & (np.ptp(wool, axis=1) < 0.075) & over_brow])
                label = pieces(mesh)
                mesh = keep(mesh, mesh['faces'][label[mesh['faces'][:, 0]] == np.bincount(label).argmax()])
            if wear == 'head':
                mesh.pop('bumps', None)
                sheet = sheet * covered(sheet.shape, mesh['uv'], mesh['faces'], 4)[..., None]
            middle = np.array([0, 1.68, 0.02])
            mesh['at'] = middle + (mesh['at'] - middle) * spec['grow']
            # He takes it off to sit in a car or swim: PersonAvatar shows one head or the other.
            heads.append(('player_head_hat', under_hat(his_head, spec.get('hood', False), 1.705 if wear == 'head' else 1.725)))
            mesh['hat'] = True
        mesh['sheet'] = jpeg(sheet)
        # Not named 'body' or 'head': PlayerAppearance repaints those by where explorer.glb's clothes are on them.
        meshes.append(('body' if name == 'classic' else 'outfit_hat' if mesh.get('hat') else f'outfit_{wear}', mesh))
    # A hood covers his neck: what is inked there is seen only without it.
    inked = [(f'tattoo_{k}' + ('_bare' if spec.get('hood') and k in ('star', 'rose') else ''), p) for k, p in {**head_ink, **hands}.items() if p]
    write(OUT / f'{name}.glb', [*meshes, *heads, *inked], {'outfit': name, 'source': doc['scenes'][0]['extras'].get('source', 'Male_Adult_07')})
