"""First half of baking Rocketbox (MIT) adults and children for the sidewalk crowd.

  npm run models:crowd-rocketbox

Reads client/assets-src/rocketbox (npm run models:crowd-rocketbox:sources) and writes
each character's texture atlas to client/public/models/rocketbox-crowd, and full-detail
meshes and clip frames to client/assets-src/rocketbox/crowd for build-crowd-rocketbox.mjs
to simplify and pack.

The women share one skeleton, and so do the men, the girls and the boys, so each of those
bodies has one set of clips. Faces and fingers are too small to move at street scale: their
bones are folded into the head and hands, the fingers first curled as they hang when standing.
Rocketbox has no motions for children, so they borrow the men's plain ones, bone turn for
bone turn, with the hips' travel and the stride cut to the length of their legs. Children
have no fall clip: nothing in the game can knock them down.

Each body also gets two still frames for riding in a car, a driver with hands on the
wheel and a passenger with hands in the lap, hips at the origin: the same seated pose the
explorer and the workers take in CharacterCarPose.ts (see CarOccupants.ts).
"""
import importlib.util
import json
import pathlib
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location('explorer', pathlib.Path(__file__).with_name('build-explorer.py'))
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)

OUT = base.ROOT / 'client/public/models/rocketbox-crowd'
RAW = base.SRC / 'crowd'

BODIES = {
    'female': ('f', ['Female_Adult_01', 'Female_Adult_03', 'Female_Adult_06', 'Female_Adult_08', 'Female_Adult_11', 'Female_Adult_14']),
    'male': ('m', ['Male_Adult_03', 'Male_Adult_04', 'Male_Adult_06', 'Male_Adult_12', 'Male_Adult_13', 'Male_Adult_15']),
    'girl': ('m', ['Female_Child_01', 'Female_Child_02']),
    'boy': ('m', ['Male_Child_01', 'Male_Child_02']),
}
CHILDREN = ('girl', 'boy')
CLIPS = [('walk_neutral_01', True), ('walk_fast_01', True), ('idle_neutral_01', False),
         ('idle_look_around_01', False), ('cell_phone_textmessage', False)]
# What people do when the player waves, threatens or shoots near them: the clip, and the frames of it kept.
ACTS = {
    'greet': {'f': ('wave_01', 20, 112), 'm': ('wave_01', 0, 86)},
    'angry': {'f': ('gestic_talk_angry_01', 670, 790), 'm': ('gestic_talk_angry_01', 585, 705)},
}
ACT_STEP = 2
FLEE = 'run_neutral_01'
FALL = 'Death01'
FPS = 30
IDLE_STEP = 3  # Idles are slow: every third frame, blended in between by the game.
FALL_STEP = 2
MAX_IDLE = 240  # Frames of an idle kept, before its end is eased back into its start.
EASE = 12

KEPT = [f'Bip01 {b}' for b in ('Pelvis', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head')] + [
    f'Bip01 {side} {b}' for side in 'LR' for b in ('Clavicle', 'UpperArm', 'Forearm', 'Hand', 'Thigh', 'Calf', 'Foot', 'Toe0')]

# The atlas: the body on the left, the head and the cutouts (hair, lashes) stacked on the right.
ATLAS = (768, 512)
REGIONS = {'body': (0, 0, 512), 'head': (512, 256, 256), 'opacity': (512, 0, 256)}

# Blender's axes (z up, facing -y) to the game's (y up, facing z).
TO_GAME = np.array([[1, 0, 0, 0], [0, 0, 1, 0], [0, -1, 0, 0], [0, 0, 0, 1]], float)

# Seated, as CharacterCarPose.apply(1, 0) poses it: each bone aimed so its child lies along a
# direction in the body's frame (ahead, up, right), in order, parents first. `s` is -1 left, 1 right.
SEAT_SPINE = [('Bip01 Spine1', 'Bip01 Spine2', lambda s: (.18, 1, 0))]
SEAT_LEGS = [(f'Bip01 {{}} {bone}', f'Bip01 {{}} {child}', aim) for bone, child, aim in [
    ('Thigh', 'Calf', lambda s: (1, .28, s * .05)), ('Calf', 'Foot', lambda s: (1, -.6, 0)), ('Foot', 'Toe0', lambda s: (1, -.08, 0))]]
SEAT_ARMS = {
    'driver': [('UpperArm', 'Forearm', lambda s: (.48, -.85, s * .08)), ('Forearm', 'Hand', lambda s: (1, .35, -s * .18))],
    'passenger': [('UpperArm', 'Forearm', lambda s: (.22, -1, s * .1)), ('Forearm', 'Hand', lambda s: (1, -.2, -s * .14))],
}

chunks, size = [], 0


def put(array):
    global size
    data = array.tobytes()
    at = size
    chunks.append(data)
    size += len(data)
    return at


def shrink(path, to):
    """A texture box-filtered to `to` pixels square, its colour weighted by alpha so cutouts get no dark fringe."""
    image = bpy.data.images.load(str(path))
    width, height = image.size
    pixels = np.empty(width * height * 4, np.float32)
    image.pixels.foreach_get(pixels)
    bpy.data.images.remove(image)
    k, j = width // to, height // to
    assert k * to == width and j * to == height, f'{path.name}: {width}x{height}'
    blocks = pixels.reshape(to, j, to, k, 4)
    alpha = blocks[..., 3:]
    total = alpha.sum((1, 3))
    colour = (blocks[..., :3] * alpha).sum((1, 3))
    mean = colour.sum((0, 1)) / total.sum()
    out = np.empty((to, to, 4), np.float32)
    out[..., :3] = np.where(total > 1e-4, colour / np.maximum(total, 1e-4), mean)
    out[..., 3:] = total / (k * j)
    return out


def atlas(prefix, name):
    page = np.ones((ATLAS[1], ATLAS[0], 4), np.float32)
    for part, (x, y, to) in REGIONS.items():
        path = base.SRC / f'{prefix}_{part}_color.tga'
        if part == 'opacity' and not path.exists():
            continue
        tile = shrink(path, to)
        if part != 'opacity':
            tile[..., 3] = 1
        page[y:y + to, x:x + to] = tile
    image = bpy.data.images.new(name, *ATLAS, alpha=True)
    image.alpha_mode = 'STRAIGHT'
    image.pixels.foreach_set(page.ravel())
    image.file_format = 'WEBP'
    image.save(filepath=str(OUT / f'{name}.webp'), quality=84)
    bpy.data.images.remove(image)


def load_character(name):
    character, parts = base.load(f'{name}.fbx')
    character.animation_data_clear()
    for bone in character.data.bones:
        bone.name = bone.name.replace('Bip02', 'Bip01')
    for bone in character.pose.bones:
        bone.matrix_basis = Matrix()
    bpy.context.view_layer.update()
    return character, next(o for o in parts if o.type == 'MESH')


def folds(poser):
    """For every bone: the kept bone it rides on, and what its vertices move by at rest."""
    out = {}
    for bone in poser.bones:
        keeper = bone
        while keeper.name not in KEPT and keeper.parent:
            keeper = keeper.parent
        keeper = keeper.name if keeper.name in KEPT else base.PELVIS
        move = Matrix()
        if 'Finger' in bone.name:
            hang = poser.still[keeper].inverted() @ poser.still[bone.name]
            move = poser.rest[keeper] @ hang @ poser.rest[bone.name].inverted()
        out[bone.name] = (KEPT.index(keeper), np.array(move))
    return out


def export_mesh(obj, fold):
    """The mesh as flat arrays, one vertex per distinct corner, resting in the game's axes."""
    mesh = obj.data
    mesh.calc_loop_triangles()
    names = {g.index: g.name.replace('Bip02', 'Bip01') for g in obj.vertex_groups}
    world = np.array(obj.matrix_world)
    turn = np.linalg.inv(world[:3, :3]).T
    corners, vertices, triangles = {}, [], {'body': [], 'head': [], 'opacity': []}
    skins = []
    for v in mesh.vertices:
        weights, move = {}, np.zeros((4, 4))
        total = sum(g.weight for g in v.groups if names[g.group] in fold)
        assert total > 0, f'{obj.name}: loose vertex'
        for g in v.groups:
            if names[g.group] not in fold:
                continue
            keeper, m = fold[names[g.group]]
            weights[keeper] = weights.get(keeper, 0) + g.weight / total
            move += m * (g.weight / total)
        skins.append((move @ world @ np.array([*v.co, 1]), move[:3, :3] @ turn, sorted(weights.items(), key=lambda w: -w[1])[:4]))
    uvs = mesh.uv_layers[0].data
    for t in mesh.loop_triangles:
        part = obj.material_slots[t.material_index].name.split('.')[0].split('_', 1)[1]
        x, y, to = REGIONS[part]
        for loop in t.loops:
            i = mesh.loops[loop].vertex_index
            u, v = (min(max(c, 0), 1) * (to - 1) + 0.5 for c in uvs[loop].uv)
            uv = ((x + u) / ATLAS[0], 1 - (y + v) / ATLAS[1])
            normal = mesh.corner_normals[loop].vector
            key = (i, part, *(round(c, 5) for c in uv), *(round(c, 2) for c in normal))
            if key not in corners:
                corners[key] = len(vertices)
                p, spin, skin = skins[i]
                n = spin @ np.array(normal)
                n /= np.linalg.norm(n) or 1
                skin = skin + [(0, 0)] * (4 - len(skin))
                vertices.append([*(TO_GAME[:3, :3] @ p[:3]), *(TO_GAME[:3, :3] @ n), *uv, *(j for j, _ in skin), *(w for _, w in skin)])
            triangles[part].append(corners[key])
    return np.array(vertices, np.float32), {k: np.array(v, np.uint32) for k, v in triangles.items()}


def ease_shut(poser, frames):
    """Eases a clip's end into its start, so it loops."""
    for i in range(EASE):
        t = (i + 1) / (EASE + 1)
        k = len(frames) - EASE + i
        frames[k] = poser.mix(frames[k], frames[0], t * t * (3 - 2 * t))
    return frames


def ease_ends(poser, frames):
    """A gesture made on the spot, rising out of the standing pose and settling back into it."""
    start = frames[0][base.PELVIS].translation - poser.still[base.PELVIS].translation
    start.z = 0
    frames = [{n: Matrix.Translation(-start) @ m for n, m in f.items()} for f in frames]
    count = len(frames)
    for i in range(count):
        t = min(1, i / EASE, (count - 1 - i) / EASE)
        if t < 1:
            frames[i] = poser.mix(poser.still, frames[i], t * t * (3 - 2 * t))
    return frames


def lowest(vertices, matrices):
    """Height of the lowest vertex in a posed frame."""
    points = np.c_[vertices[:, :3], np.ones(len(vertices))]
    joints, weights = vertices[:, 8:12].astype(int), vertices[:, 12:16]
    rows = matrices[:, 1, :][joints]  # vertex, influence, 4
    return float((np.einsum('vik,vk->vi', rows, points) * weights).sum(1).min())


def seated(poser, seat):
    """A still seated frame, hips where they stand: the bake moves them to the origin."""
    hips = poser.still[base.PELVIS].translation.copy()
    # Facing -y with z up, the body's right is -x.
    assert poser.still['Bip01 L Thigh'].translation.x > poser.still['Bip01 R Thigh'].translation.x, 'left is +x'
    aims = [(b, c, aim(0)) for b, c, aim in SEAT_SPINE]
    for side, s in (('L', -1), ('R', 1)):
        aims += [(b.format(side), c.format(side), aim(s)) for b, c, aim in SEAT_LEGS]
        aims += [(f'Bip01 {side} {b}', f'Bip01 {side} {c}', aim(s)) for b, c, aim in SEAT_ARMS[seat]]
    # Bones not aimed keep their standing turn against their parent, so they follow it.
    turns = {b.name: poser.still[b.name].to_quaternion() for b in poser.bones if not b.parent}
    pose = poser.pose(turns, hips)
    for bone, child, (ahead, up, right) in aims:
        now = (pose[child].translation - pose[bone].translation).normalized()
        turns[bone] = now.rotation_difference(Vector((-right, -ahead, up)).normalized()) @ pose[bone].to_quaternion()
        pose = poser.pose(turns, hips)
    return pose


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    RAW.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    base.scene = scene = bpy.context.scene
    scene.render.fps = FPS

    motions = {who: {clip: base.sample(f'{who}_{clip}.max.fbx') for clip, _ in CLIPS} for who in 'fm'}
    strides = {}
    for who, clips in motions.items():
        for clip, gait in CLIPS:
            if gait:
                clips[clip], strides[who, clip] = base.on_the_spot(clips[clip])
        clips['flee'], strides[who, 'flee'] = base.on_the_spot(base.sample(f'{who}_{FLEE}.max.fbx'))
        for act, takes in ACTS.items():
            take, first, last = takes[who]
            clips[act] = base.sample(f'{who}_{take}.max.fbx')[first:last]
    fall_rest, fall = base.sample_library({FALL: range(0, 72, FALL_STEP)})

    manifest = {'bones': len(KEPT), 'bodies': {}, 'figures': []}
    legs = {}
    for body, (who, characters) in BODIES.items():
        shared = None
        for name in characters:
            character, mesh = load_character(name)
            motion = motions[who]
            standing = motion['idle_neutral_01'][0]
            poser = base.Poser(character, standing)
            rest = {k: np.array(m) for k, m in poser.rest.items()}
            if shared is None:
                shared = rest
            else:
                worst = max(np.abs(rest[b] - shared[b]).max() for b in KEPT)
                assert worst < 1e-3, f'{name} does not share the {body} skeleton ({worst:.4f})'
            leg = (poser.rest['Bip01 L Thigh'].translation - poser.rest['Bip01 L Foot'].translation).length
            legs.setdefault(body, leg)
            ratio = leg / legs['male' if body in CHILDREN else body]

            def fit(frame):
                hips = frame[base.PELVIS].translation * ratio
                return poser.pose({n: m.to_quaternion() for n, m in frame.items()}, hips)
            poser.still = fit(standing)
            vertices, triangles = export_mesh(mesh, folds(poser))
            prefix = mesh.material_slots[0].name.split('_')[0]
            atlas(prefix, name.lower().replace('_', '-'))
            entry = {'name': name.lower().replace('_', '-'), 'body': body, 'child': body in CHILDREN, 'source': name, 'vertices': len(vertices), 'data': put(vertices), 'parts': {}}
            for kind, index in triangles.items():
                entry['parts'][kind] = {'at': put(index), 'count': len(index)}
            manifest['figures'].append(entry)
            print(name, len(vertices), {k: len(v) // 3 for k, v in triangles.items()}, f'{vertices[:, 1].max():.2f} m', flush=True)

            if body not in manifest['bodies']:
                clips, rows = [], []
                for clip, gait in CLIPS:
                    if gait:
                        frames, step = motion[clip][:-1], 1
                    else:
                        frames, step = motion[clip][:MAX_IDLE], IDLE_STEP
                    frames = [fit(f) for f in frames]
                    if not gait:
                        start = frames[0][base.PELVIS].translation.copy()
                        start.z = 0
                        frames = ease_shut(poser, [{n: Matrix.Translation(-start) @ m for n, m in f.items()} for f in frames])
                    clips.append(({'name': clip, 'walk': gait, 'duration': len(frames) / FPS,
                                   **({'stride': round(strides[who, clip] * ratio, 4)} if gait else {})}, frames[::step]))
                run = [fit(f) for f in motion['flee'][:-1]]
                clips.append(({'name': FLEE, 'walk': True, 'act': 'flee', 'duration': len(run) / FPS,
                               'stride': round(strides[who, 'flee'] * ratio, 4)}, run))
                for act, takes in ACTS.items():
                    if act == 'angry' and body in CHILDREN:
                        continue
                    frames = ease_ends(poser, [fit(f) for f in motion[act]])
                    clips.append(({'name': takes[who][0], 'walk': False, 'act': act, 'duration': len(frames) / FPS, 'oneShot': True},
                                  frames[::ACT_STEP]))
                if body not in CHILDREN:
                    clips.append(({'name': FALL, 'walk': False, 'duration': len(fall[FALL]) * FALL_STEP / FPS, 'oneShot': True},
                                  [poser.retarget(fall_rest, f) for f in fall[FALL]]))
                made = []
                for clip, frames in clips:
                    matrices = [np.array([TO_GAME @ np.array(f[b]) @ np.linalg.inv(rest[b]) @ TO_GAME.T for b in KEPT]) for f in frames]
                    lows = [lowest(vertices, m) for m in matrices]
                    lift = min(lows)
                    for m, low in zip(matrices, lows):
                        # Someone going down touches the ground throughout; a walk or an idle keeps its bob.
                        m[:, 1, 3] -= low if clip['name'] == FALL else lift
                        rows.append(m[:, :3, :])
                    made.append({**clip, 'frames': len(frames), 'row': len(rows) - len(frames)})
                    print(body, made[-1], f'lifted {-lift:.3f}', flush=True)
                seats = {}
                for seat in SEAT_ARMS:
                    frame = seated(poser, seat)
                    m = np.array([TO_GAME @ np.array(frame[b]) @ np.linalg.inv(rest[b]) @ TO_GAME.T for b in KEPT])
                    m[:, :3, 3] -= TO_GAME[:3, :3] @ np.array(frame[base.PELVIS].translation)
                    rows.append(m[:, :3, :])
                    seats[seat] = len(rows) - 1
                manifest['bodies'][body] = {'rows': len(rows), 'data': put(np.array(rows, np.float32)), 'clips': made, 'seated': seats}
            for o in list(bpy.data.objects):
                bpy.data.objects.remove(o)
            bpy.ops.outliner.orphans_purge(do_recursive=True)

    (RAW / 'raw.bin').write_bytes(b''.join(chunks))
    (RAW / 'raw.json').write_text(json.dumps(manifest))


main()
