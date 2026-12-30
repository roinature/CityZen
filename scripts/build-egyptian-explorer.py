"""Builds a suit-free Ancient Egyptian explorer GLB rigged to the exact Bip01 skeleton.

  /Applications/Blender.app/Contents/MacOS/Blender -b --python-exit-code 1 --python scripts/build-egyptian-explorer.py

Combines:
- The Rocketbox `Bip01` armature and realistic `head` + `opacity` meshes from
  `client/public/models/explorer/explorer.glb` (so every existing walk/run/jump/
  swim/car/gun animation clip and IK mount works unchanged).
- The CC0 Quaternius bare-skin male body (`Superhero_Male_FullBody.fbx`), moved bone by
  bone onto the Rocketbox rest pose and following it by its own skin weights. Its neck
  is shaped to run up inside the Rocketbox one, and its head left out.
- A rigged pleated white linen `shendyt` kilt (with gilded waistband and
  central apron) fitted round that body, golden armlets/wristbands, and strapped leather
  sandals. Skin the kilt covers is left out.

Writes `dlc/age-of-pyramids/models/explorer/egyptian-explorer.glb` (mesh +
armature only; animations are shared from `explorer.glb` at runtime).
"""
import math
import pathlib
import bpy
import bmesh
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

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


def add_pleated_shendyt(name, mat_linen, mat_belt, mat_accent, body):
    """Creates a pleated white linen Egyptian shendyt kilt with golden belt and front apron."""
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat_linen)   # 0: garment_main (white linen)
    obj.data.materials.append(mat_belt)    # 1: garment_trim (gold belt)
    obj.data.materials.append(mat_accent)  # 2: garment_accent (lapis/gold apron)

    bm = bmesh.new()

    trunk = np.array([v.co for v in body.data.vertices])
    trunk = trunk[np.abs(trunk[:, 0]) < 0.3]
    bearing = np.arctan2(trunk[:, 1] - 0.004, trunk[:, 0])
    reach = np.hypot(trunk[:, 0], trunk[:, 1] - 0.004)

    def fitted(a, rx, ry, z, ease):
        """The point of the drawn oval at angle a, let out to clear the body there."""
        x, y = math.cos(a) * rx, math.sin(a) * ry
        b = math.atan2(y, x)
        near = (np.abs(trunk[:, 2] - z) < 0.035) & (np.abs(np.angle(np.exp(1j * (bearing - b)))) < 0.16)
        r = max(math.hypot(x, y), reach[near].max() + ease if near.any() else 0)
        return math.cos(b) * r, math.sin(b) * r + 0.004

    # 1. Pleated linen kilt from waist (z=1.005) down to just above knees (z=0.505)
    segs = 36
    rings = 8
    z_top, z_bot = 1.005, 0.505
    ring_verts = []
    for r in range(rings):
        t = r / (rings - 1)
        z = z_top * (1 - t) + z_bot * t
        # Hug the waist snugly at t=0, flare smoothly over the hips (t=0.35), drape to above knees
        hip_flare = math.sin(min(1.0, t * 2.2) * (math.pi / 2))
        rx = 0.162 + 0.056 * hip_flare + 0.018 * t
        ry = 0.124 + 0.036 * hip_flare + 0.012 * t
        pleat_amp = 0.003 + 0.006 * t
        row = []
        for s in range(segs):
            a = (s / segs) * math.tau
            pleat = math.sin(a * 18.0) * pleat_amp
            x, y = fitted(a, rx + pleat, ry + pleat, z, 0.012 + pleat)
            row.append(bm.verts.new((x, y, z)))
        ring_verts.append(row)

    for r in range(rings - 1):
        for s in range(segs):
            sn = (s + 1) % segs
            f = bm.faces.new((ring_verts[r][s], ring_verts[r][sn], ring_verts[r + 1][sn], ring_verts[r + 1][s]))
            f.material_index = 0
            f.smooth = True

    # 2. Gilded waistband hugging the waist (z=0.985..1.040)
    belt_rings = []
    for z, rx, ry in [(1.040, 0.140, 0.105), (1.012, 0.145, 0.110), (0.985, 0.150, 0.115)]:
        row = []
        for s in range(segs):
            a = (s / segs) * math.tau
            row.append(bm.verts.new((*fitted(a, rx, ry, z, 0.020), z)))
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
        z = 1.000 * (1 - t) + 0.495 * t
        hip_flare = math.sin(min(1.0, t * 2.2) * (math.pi / 2))
        half_w = 0.040 + 0.024 * t
        y = min(fitted(a, 0.162 + 0.056 * hip_flare + 0.018 * t, 0.124 + 0.036 * hip_flare + 0.012 * t, z, 0.012)[1]
                for a in (-1.8, -1.57, -1.34)) - 0.016
        apron_rows.append([
            bm.verts.new((-half_w, y, z)),
            bm.verts.new((-half_w * 0.55, y - 0.006, z)),
            bm.verts.new((half_w * 0.55, y - 0.006, z)),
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


def add_sandals_and_bracers(arm, body, mat_leather, mat_gold):
    """Creates strapped Egyptian leather sandals on the bare feet and golden armlets/wristbands."""
    mesh = bpy.data.meshes.new('egyptian_gear')
    obj = bpy.data.objects.new('egyptian_gear', mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat_leather)  # 0
    obj.data.materials.append(mat_gold)     # 1

    bm = bmesh.new()
    owners = []  # The bone each vertex is fixed to.
    skin = np.array([v.co for v in body.data.vertices])

    def snug(at, along, half, ease):
        """Radius that clears the limb round `at`."""
        d = skin - np.array(at)
        up = d @ np.array(along)
        off = np.linalg.norm(d - np.outer(up, np.array(along)), axis=1)
        return np.percentile(off[(np.abs(up) < half) & (off < 0.09)], 85) + ease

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

    # Leather sandal soles & straps, shaped to the feet
    for side, sign in (('L', 1), ('R', -1)):
        foot = skin[(skin[:, 0] * sign > 0) & (skin[:, 2] < 0.1)]

        def strap(y0, y1, z0, z1, ease):
            part = foot[(foot[:, 1] > y0) & (foot[:, 1] < y1) & (foot[:, 2] > z0 - 0.02) & (foot[:, 2] < z1 + 0.02)]
            lo, hi = part.min(axis=0) - ease, part.max(axis=0) + ease
            return lo, hi

        ends = foot[:, 1].min(), foot[:, 1].max()
        length = ends[1] - ends[0]
        # Sole: an outline that follows the foot.
        rows = []
        for i in range(9):
            y = ends[0] + length * i / 8
            near = foot[np.abs(foot[:, 1] - y) < length / 10]
            lo, hi = near[:, 0].min() - 0.005, near[:, 0].max() + 0.005
            y += (i == 8) * 0.006 - (i == 0) * 0.006
            rows.append([bm.verts.new(p) for p in ((lo, y, 0.0), (hi, y, 0.0), (hi, y, 0.014), (lo, y, 0.014))])
        for a, b in zip(rows, rows[1:]):
            for k in range(4):
                bm.faces.new((a[k], a[(k + 1) % 4], b[(k + 1) % 4], b[k])).material_index = 0
        for row in (rows[0], rows[-1]):
            bm.faces.new(row).material_index = 0
        # Straps: bands over the toes and the instep, arched like the foot beneath.
        for share in (0.27, 0.48):
            y = ends[0] + length * share
            near = foot[np.abs(foot[:, 1] - y) < 0.014]
            lo, hi, top = near[:, 0].min() - 0.004, near[:, 0].max() + 0.004, near[:, 2].max()
            arch = []
            for i in range(9):
                x = lo + (hi - lo) * i / 8
                under = near[np.abs(near[:, 0] - x) < 0.014]
                z = 0.012 if i in (0, 8) else (under[:, 2].max() if len(under) else top) + 0.005
                arch.append([bm.verts.new((x, y - 0.009, z)), bm.verts.new((x, y + 0.009, z))])
            for a, b in zip(arch, arch[1:]):
                bm.faces.new((a[0], a[1], b[1], b[0])).material_index = 0
        owners += [f'Bip01 {side} Foot'] * (len(bm.verts) - len(owners))

        # Golden upper-armlet and forearm bracer round the arm.
        joint = [arm.matrix_world @ arm.data.bones[f'Bip01 {side} {n}'].head_local for n in ('UpperArm', 'Forearm', 'Hand')]
        for bone, a, b, share, height in (('UpperArm', joint[0], joint[1], 0.55, 0.036), ('Forearm', joint[1], joint[2], 0.84, 0.046)):
            along, at = (b - a).normalized(), a.lerp(b, share)
            near = skin[(np.abs((skin - np.array(at)) @ np.array(along)) < height) & (np.linalg.norm(skin - np.array(at), axis=1) < 0.1)]
            middle = (near.min(axis=0) + near.max(axis=0)) / 2
            at = at + (Vector(middle) - at) - along * (Vector(middle) - at).dot(along)
            add_ring(at, snug(at, along, height / 2 + 0.008, 0.003), height, along.to_track_quat('Z', 'Y').to_matrix().to_4x4(), 1)
            owners += [f'Bip01 {side} {bone}'] * (len(bm.verts) - len(owners))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    for i, bone in enumerate(owners):
        weigh(obj, i, {bone: 1})
    return obj


def weigh(obj, vertex, weights):
    """Binds a vertex to its four strongest bones."""
    best = sorted(weights.items(), key=lambda item: -item[1])[:4]
    total = sum(w for _, w in best)
    for bone, w in best:
        if w > 0:
            (obj.vertex_groups.get(bone) or obj.vertex_groups.new(name=bone)).add([vertex], w / total, 'REPLACE')


def frame(along, side):
    y = along.normalized()
    z = side.cross(y).normalized()
    return Matrix((y.cross(z), y, z)).transposed()


def fit_body(q_arm, q_body, arm):
    """The Quaternius body in the Rocketbox rest pose: positions, and weights by Bip01 bone."""
    flip = Matrix.Rotation(math.pi, 4, 'Z')
    heads = {b.name: q_arm.matrix_world @ b.head_local for b in q_arm.data.bones}
    # Importers differ on which way he faces; Rocketbox faces -Y.
    turned = flip if heads['ball_l'].y > heads['foot_l'].y else Matrix.Identity(4)
    src = {n: turned @ p for n, p in heads.items()}
    assert src['hand_l'].x > 0, 'The left hand should be on +X'
    dst = {b.name: arm.matrix_world @ b.head_local for b in arm.data.bones}
    size = 1.758 / 1.81
    moves, target, turns = {}, {}, {}

    def fit(bone, to, rotation, a, b, c, length=None, girth=1.0):
        d = (b - a).normalized()
        stretch = 1 if length is None else min(1.5, max(0.65, length / ((b - a).length * size)))
        grow = Matrix([[girth * (i == j) + (stretch - girth) * d[i] * d[j] for j in range(3)] for i in range(3)])
        linear = rotation @ grow * size
        moves[bone] = Matrix.Translation(c - linear @ a) @ linear.to_4x4()
        target[bone], turns[bone] = to, rotation

    def swing(bone, to, parent, a, b, c, d, girth=1.0):
        turn = (turns[parent] @ (b - a)).rotation_difference(d - c).to_matrix()
        fit(bone, to, turn @ turns[parent], a, b, c, (d - c).length, girth)

    still = Matrix.Identity(3)
    hips = (src['thigh_l'] + src['thigh_r']) / 2, (dst['Bip01 L Thigh'] + dst['Bip01 R Thigh']) / 2
    trunk = [('pelvis', 'Bip01 Pelvis', *hips)] + [(q, f'Bip01 {b}', src[q], dst[f'Bip01 {b}']) for q, b in (
        ('spine_01', 'Spine'), ('spine_02', 'Spine1'), ('spine_03', 'Spine2'), ('neck_01', 'Neck'), ('Head', 'Head'))]
    # Upright already: each length of the trunk only moves to its counterpart and stretches.
    for (bone, to, a, c), (_, _, b, d) in zip(trunk, trunk[1:]):
        up = Vector((0, 0, 1))
        fit(bone, to, still, a, a + up * (b.z - a.z), c, d.z - c.z, 0.95)
    fit('Head', 'Bip01 Head', still, src['Head'], src['Head'] + Vector((0, 0, 1)), dst['Bip01 Head'])
    moves['root'], target['root'] = moves['pelvis'], 'Bip01 Pelvis'
    for s, S in (('l', 'L'), ('r', 'R')):
        q = lambda n: src[f'{n}_{s}']
        b = lambda n: dst[f'Bip01 {S} {n}']
        swing(f'thigh_{s}', f'Bip01 {S} Thigh', 'pelvis', q('thigh'), q('calf'), b('Thigh'), b('Calf'), 0.95)
        swing(f'calf_{s}', f'Bip01 {S} Calf', f'thigh_{s}', q('calf'), q('foot'), b('Calf'), b('Foot'), 0.95)
        # Feet stay level and only turn out as his do.
        flat = Vector((1, 1, 0))
        out, ahead = (b('Toe0') - b('Foot')) * flat, (q('ball') - q('foot')) * flat
        level = ahead.rotation_difference(out).to_matrix()
        fit(f'foot_{s}', f'Bip01 {S} Foot', level, q('foot'), q('ball'), b('Foot'))
        moves[f'ball_{s}'], target[f'ball_{s}'] = moves[f'foot_{s}'], f'Bip01 {S} Toe0'
        moves[f'ball_leaf_{s}'], target[f'ball_leaf_{s}'] = moves[f'foot_{s}'], f'Bip01 {S} Toe0'
        swing(f'clavicle_{s}', f'Bip01 {S} Clavicle', 'spine_03', q('clavicle'), q('upperarm'), b('Clavicle'), b('UpperArm'), 0.95)
        swing(f'upperarm_{s}', f'Bip01 {S} UpperArm', 'spine_03', q('upperarm'), q('lowerarm'), b('UpperArm'), b('Forearm'), 0.95)
        swing(f'lowerarm_{s}', f'Bip01 {S} Forearm', f'upperarm_{s}', q('lowerarm'), q('hand'), b('Forearm'), b('Hand'), 0.95)
        hand = frame(b('Finger2') - b('Hand'), b('Finger1') - b('Finger4')) @ frame(q('middle_01') - q('hand'), q('index_01') - q('pinky_01')).transposed()
        # Half the wrist's twist goes to the forearm.
        fore = (b('Hand') - b('Forearm')).normalized()
        turn = (hand @ turns[f'lowerarm_{s}'].transposed()).to_quaternion()
        wrung = 2 * math.atan2(Vector((turn.x, turn.y, turn.z)).dot(fore), turn.w)
        wrung = (wrung + math.pi) % math.tau - math.pi
        print(f'{S} wrist twist {math.degrees(wrung):.0f} degrees')
        fit(f'lowerarm_{s}', f'Bip01 {S} Forearm', Matrix.Rotation(wrung / 2, 3, fore) @ turns[f'lowerarm_{s}'],
            q('lowerarm'), q('hand'), b('Forearm'), (b('Hand') - b('Forearm')).length, 0.95)
        fit(f'hand_{s}', f'Bip01 {S} Hand', hand, q('hand'), q('middle_01'), b('Hand'), (b('Finger2') - b('Hand')).length)
        for k, finger in enumerate(('thumb', 'index', 'middle', 'ring', 'pinky')):
            parent = f'hand_{s}'
            for i, suffix in enumerate(('', '1', '2'), 1):
                bone, to = f'{finger}_0{i}_{s}', f'Bip01 {S} Finger{k}{suffix}'
                end = src[f'{finger}_0{i + 1}_{s}' if i < 3 else f'{finger}_04_leaf_{s}']
                if i < 3:
                    swing(bone, to, parent, src[bone], end, dst[to], dst[f'Bip01 {S} Finger{k}{i}'])
                else:
                    fit(bone, to, turns[parent], src[bone], end, dst[to])
                parent = bone
            moves[f'{finger}_04_leaf_{s}'], target[f'{finger}_04_leaf_{s}'] = moves[parent], target[parent]

    names = {g.index: g.name for g in q_body.vertex_groups}
    points, weights = [], []
    for v in q_body.data.vertices:
        held = {names[g.group]: g.weight for g in v.groups if names[g.group] in moves and g.weight > 0}
        total = sum(held.values())
        assert total > 0, f'Unweighted vertex {v.index}'
        at = turned @ q_body.matrix_world @ v.co
        points.append(sum(((moves[n] @ at) * (w / total) for n, w in held.items()), Vector()))
        mine = {}
        for n, w in held.items():
            mine[target[n]] = mine.get(target[n], 0) + w / total
        weights.append(mine)
    sole = min(p.z for p in points)
    print(f'soles at {sole:.3f} m')
    for p in points:
        if p.z < 0.3:
            p.z -= (sole - 0.013) * min(1, (0.3 - p.z) / 0.2)  # Down on to the sandals.
    return points, weights


def neck_edge(head):
    """The open edge of the head's neck, in order, with the weights and the picture's colour there."""
    mesh, spots = head.data, {}
    key = lambda i: tuple(round(c, 5) for c in head.matrix_world @ mesh.vertices[i].co)
    uv = mesh.uv_layers.active.data
    slot = next(i for i, m in enumerate(mesh.materials) if m and m.name == 'head')
    edges = {}
    for poly in mesh.polygons:
        if poly.material_index != slot:
            continue
        for a, b, loop in zip(poly.vertices, [*poly.vertices[1:], poly.vertices[0]], poly.loop_indices):
            spots[key(a)] = (a, uv[loop].uv.copy())
            pair = frozenset((key(a), key(b)))
            edges[pair] = edges.get(pair, 0) + 1
    links = {}
    for pair, count in edges.items():
        if count == 1 and len(pair) == 2 and all(p[2] < 1.58 for p in pair):
            a, b = pair
            links.setdefault(a, []).append(b)
            links.setdefault(b, []).append(a)
    start = min(links, key=lambda p: p[2])
    ring, last = [start], None
    while True:
        ahead = next((p for p in links[ring[-1]] if p != last), None)
        assert ahead, 'The neck edge is not a closed ring'
        last = ring[-1]
        if ahead == start:
            break
        ring.append(ahead)
    names = {g.index: g.name for g in head.vertex_groups}
    held = [{names[g.group]: g.weight for g in mesh.vertices[spots[p][0]].groups if g.weight > 0} for p in ring]
    nodes = mesh.materials[slot].node_tree.nodes
    bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
    picture = bsdf.inputs['Base Color'].links[0].from_node.image
    w, h = picture.size
    pixels = np.array(picture.pixels[:]).reshape(h, w, -1)
    tone = np.median([pixels[int(spots[p][1].y % 1 * (h - 1)), int(spots[p][1].x % 1 * (w - 1)), :3] for p in ring], axis=0)
    tone = np.where(tone <= 0.04045, tone / 12.92, ((tone + 0.055) / 1.055) ** 2.4)
    return [Vector(p) for p in ring], held, tuple(float(c) for c in tone)


def join_neck(body, head, ring, held):
    """Shapes the body's neck to run up just inside the head's, so there is no edge to part, and drops its own head."""
    tree = BVHTree.FromPolygons([head.matrix_world @ v.co for v in head.data.vertices], [tuple(p.vertices) for p in head.data.polygons])
    middle = sum(ring, Vector()) / len(ring)
    order = sorted(range(len(ring)), key=lambda i: math.atan2(ring[i].y - middle.y, ring[i].x - middle.x))
    at = [math.atan2(ring[i].y - middle.y, ring[i].x - middle.x) for i in order]
    radii = [(ring[i] - middle).to_2d().length for i in order]
    heights = [ring[i].z for i in order]
    ease = lambda t: (lambda c: c * c * (3 - 2 * c))(min(1, max(0, t)))
    vertices = body.data.vertices
    # His throat stands well back from the head's: at each height, how far, and where the nape is.
    levels = np.arange(1.36, 1.61, 0.02)
    slices = [[v.co.y for v in vertices if abs(v.co.z - z) < 0.016 and abs(v.co.x) < 0.035] for z in levels]
    fronts, backs = [min(line) for line in slices], [max(line) for line in slices]
    throat = min(p.y for p in ring) + 0.002
    print('throat', [round(y, 3) for y in fronts], 'to', round(throat, 3))
    gone = []
    for v in vertices:
        if v.co.z < 1.34 or abs(v.co.x) > 0.24:
            continue
        front, back = np.interp(v.co.z, levels, fronts), np.interp(v.co.z, levels, backs)
        ahead = min(1, max(0, (back - v.co.y) / (back - front)))
        v.co.y -= float(max(0, front - throat) * ahead) * ease((v.co.z - 1.36) / 0.12) * ease((0.15 - abs(v.co.x)) / 0.10)
        x, y = v.co.x - middle.x, v.co.y - middle.y
        a, d = math.atan2(y, x), math.hypot(x, y)
        edge, height = (float(np.interp(a, at, line, period=math.tau)) for line in (radii, heights))
        out = Vector((math.cos(a), math.sin(a), 0))
        if v.co.z > height + 0.05:
            gone.append(v.index)
        inside = edge
        if v.co.z > height:  # Under the head's own skin.
            hit = tree.ray_cast(Vector((middle.x, middle.y, v.co.z)), out, 0.15)
            if hit[0]:
                inside = min(edge, (hit[0] - Vector((middle.x, middle.y, v.co.z))).length)
        inside -= 0.002
        near, far = edge + 0.015, edge + 0.075
        fitted = inside if d < near else inside + (d - near) / (far - near) * (far - inside) if d < far else d
        # The hollow of the throat fills out over a longer way than the shoulders draw in.
        t = ease((v.co.z - height + 0.13) / 0.10) if d < inside else ease((v.co.z - height + 0.075) / 0.05)
        d += (fitted - d) * t
        if v.co.z > height:  # Whatever is left above the edge tucks in under the head.
            d += (min(d, inside) - d) * ease((v.co.z - height) / 0.02)
        v.co.x, v.co.y = middle.x + out.x * d, middle.y + out.y * d
        # Moves as the head's edge does where they meet.
        share = t * ease((far - d) / (far - edge))
        if share > 0:
            mine = {body.vertex_groups[g.group].name: g.weight * (1 - share) for g in v.groups}
            k = min(range(len(ring)), key=lambda i: abs(math.remainder(math.atan2(ring[i].y - middle.y, ring[i].x - middle.x) - a, math.tau)))
            total = sum(held[k].values())
            for name, w in held[k].items():
                mine[name] = mine.get(name, 0) + w / total * share
            for g in list(v.groups):
                body.vertex_groups[g.group].remove([v.index])
            weigh(body, v.index, mine)
    bm = bmesh.new()
    bm.from_mesh(body.data)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.verts[i] for i in gone], context='VERTS')
    bm.to_mesh(body.data)
    bm.free()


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

    ring, held, tone = neck_edge(rb_mesh)
    print('skin at the neck', [round(c, 3) for c in tone])

    # 2. Import the Quaternius bare-skin male body and fit it to the Rocketbox rest pose
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=str(QUATERNIUS_FBX))
    added = [o for o in bpy.data.objects if o not in before]
    q_arm = next(o for o in added if o.type == 'ARMATURE')
    q_body = next(o for o in added if o.type == 'MESH' and 'SuperHero' in o.name)
    for o in added:
        if o not in (q_arm, q_body):
            bpy.data.objects.remove(o, do_unlink=True)

    points, weights = fit_body(q_arm, q_body, arm)
    egypt_body = bpy.data.objects.new('egyptian_body', q_body.data.copy())
    bpy.context.collection.objects.link(egypt_body)
    egypt_body.vertex_groups.clear()
    for v, p in zip(egypt_body.data.vertices, points):
        v.co = p
    for i, held_by in enumerate(weights):
        weigh(egypt_body, i, held_by)
    while egypt_body.data.color_attributes:
        egypt_body.data.color_attributes.remove(egypt_body.data.color_attributes[0])
    bpy.data.objects.remove(q_body, do_unlink=True)
    bpy.data.objects.remove(q_arm, do_unlink=True)
    join_neck(egypt_body, rb_mesh, ring, held)

    # Skin the colour of the Rocketbox neck where they meet
    mat_skin = make_material('skin', tone, roughness=0.6, metallic=0.0)
    mat_linen = make_material('garment_main', (0.93, 0.89, 0.80), roughness=0.86, metallic=0.02)
    mat_gold = make_material('garment_trim', (0.85, 0.66, 0.21), roughness=0.35, metallic=0.72)
    mat_lapis = make_material('garment_accent', (0.12, 0.25, 0.48), roughness=0.52, metallic=0.18)
    mat_leather = make_material('sandals', (0.32, 0.19, 0.10), roughness=0.82, metallic=0.04)

    egypt_body.data.materials.clear()
    egypt_body.data.materials.append(mat_skin)

    # 3. Build rigged pleated shendyt kilt + leather sandals + golden armlets
    shendyt = add_pleated_shendyt('egyptian_shendyt', mat_linen, mat_gold, mat_lapis, egypt_body)
    gear = add_sandals_and_bracers(arm, egypt_body, mat_leather, mat_gold)

    # The kilt hangs from the hips; lower down each side goes with its own thigh.
    ease = lambda t: (lambda c: c * c * (3 - 2 * c))(min(1, max(0, t)))
    for v in shendyt.data.vertices:
        thigh = ease((0.99 - v.co.z) / 0.24)
        left = ease(v.co.x / 0.16 + 0.5)
        weigh(shendyt, v.index, {'Bip01 Pelvis': 1 - thigh, 'Bip01 L Thigh': thigh * left, 'Bip01 R Thigh': thigh * (1 - left)})

    # Skin under the kilt would only poke through it.
    bm = bmesh.new()
    bm.from_mesh(egypt_body.data)
    hidden = [f for f in bm.faces if all(0.62 < v.co.z < 1.005 and abs(v.co.x) < 0.3 for v in f.verts)]
    bmesh.ops.delete(bm, geom=hidden, context='FACES')
    bm.to_mesh(egypt_body.data)
    bm.free()

    # 4. Bind to the Bip01 armature, in its own space
    for target in (egypt_body, shendyt, gear):
        target.data.transform(arm.matrix_world.inverted())
        target.parent = arm
        target.matrix_parent_inverse = Matrix.Identity(4)
        target.matrix_basis = Matrix.Identity(4)
        target.modifiers.new('Armature', 'ARMATURE').object = arm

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
