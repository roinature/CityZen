"""Sculpts client/public/models/livestock/elephant.glb: an Asian elephant and the caparison it wears to a festival.

Run npm run models:elephant. Nothing is imported: the body is built here from tubes and ellipsoids, wrapped in one
surface, smoothed and simplified, then painted in vertex colours. Two meshes come out:

  elephant     the base shape stands; eight walk frames follow, then one pose with the trunk raised in salute
               (the layout of scripts/build-livestock.py, which client/src/world/GrazingAnimals.ts plays)
  caparison    the cloth over its back and brow (white, for the game to tint) with gold borders, and a howdah

An elephant faces +X, stands on Y=0 and is one unit long; the sculpture below is in metres.

Blender -b --python scripts/build-elephant.py -- [--preview directory]
"""
import math
import pathlib
import sys

import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree

ROOT = pathlib.Path(__file__).resolve().parent.parent
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
PREVIEW = pathlib.Path(args[args.index('--preview') + 1]) if '--preview' in args else None
WALK_FRAMES = 8
TRIANGLES = 9000

TRUNK = [(2.02, 2.50, .10), (2.10, 2.36, .24), (2.24, 2.12, .285), (2.46, 1.80, .235), (2.56, 1.42, .185), (2.57, 1.02, .145), (2.59, .66, .115), (2.68, .38, .092), (2.84, .27, .078), (2.98, .33, .066)]
FRONT = [(.80, 2.05, .10), (.82, 1.90, .24), (.86, 1.62, .33), (.88, 1.25, .275), (.90, .82, .215), (.88, .45, .19), (.88, .16, .215), (.89, .0, .235)]
HIND = [(-1.20, 2.10, .12), (-1.22, 1.95, .28), (-1.22, 1.65, .41), (-1.16, 1.28, .335), (-1.10, .86, .225), (-1.20, .48, .185), (-1.20, .16, .205), (-1.18, .0, .225)]


def smooth(start, end, v):
    t = np.clip((v - start) / (end - start), 0, 1)
    return t * t * (3 - 2 * t)


def turn(f, u, pivot, angle):
    """Turns points about a pivot in the side view; a positive angle carries a foot forward."""
    df, du = f - pivot[0], u - pivot[1]
    cos, sin = np.cos(angle), np.sin(angle)
    return pivot[0] + df * cos - du * sin, pivot[1] + df * sin + du * cos


def srgb(value):
    c = np.array([int(value[i:i + 2], 16) for i in (1, 3, 5)]) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def ellipsoid(at, size, turned=(0, 0, 0), rings=24):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=max(8, rings * 4 // 3), ring_count=rings)
    o = bpy.context.object
    o.matrix_world = Matrix.Translation(at) @ Euler(turned).to_matrix().to_4x4() @ Matrix.Diagonal((*size, 1))
    return o


def tube(path, y=0.0, lean=0.0, around=18, steps=8):
    """A closed tube through (x, z, radius), smoothly; `lean` moves its end sideways."""
    path = np.array(path, dtype=float)
    dense = []
    for i in range(len(path) - 1):
        a, b, c, d = path[max(i - 1, 0)], path[i], path[i + 1], path[min(i + 2, len(path) - 1)]
        for t in np.arange(steps) / steps:
            dense.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    dense.append(path[-1])
    dense = np.array(dense)
    along = np.gradient(dense[:, :2], axis=0)
    along /= np.linalg.norm(along, axis=1)[:, None]
    points, faces = [], []
    for i, ((x, z, r), (tx, tz)) in enumerate(zip(dense, along)):
        side = y + lean * i / (len(dense) - 1)
        for a in range(around):
            angle = 2 * math.pi * a / around
            points.append((x - tz * r * math.cos(angle), side + r * math.sin(angle), z + tx * r * math.cos(angle)))
    for r in range(len(dense) - 1):
        for a in range(around):
            n = (a + 1) % around
            faces.append((r * around + a, r * around + n, (r + 1) * around + n, (r + 1) * around + a))
    faces += [tuple(reversed(range(around))), tuple((len(dense) - 1) * around + a for a in range(around))]
    return solid(points, faces)


def solid(points, faces, name='part'):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(map(float, p)) for p in points], [], faces)
    mesh.update()
    o = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(o)
    return o


def ear(side):
    """A fan of skin, thick at the head and thin at a softly scalloped rim, hanging to a point."""
    rim = [(.10, .46), (-.16, .54), (-.42, .46), (-.60, .22), (-.62, -.10), (-.50, -.42), (-.30, -.70), (-.12, -.62), (.02, -.34), (.10, 0)]
    dense = []
    for i in range(len(rim)):
        a, b, c, d = (np.array(rim[(i + k) % len(rim)]) for k in (-1, 0, 1, 2))
        for t in np.arange(5) / 5:
            dense.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    dense = np.array(dense)
    hinge = np.array((.02, .02))
    points, faces, n, rings = [], [], len(dense), 6
    for face in (1, -1):
        for r in range(rings + 1):
            k = r / rings
            for i, p in enumerate(dense):
                q = hinge + (p - hinge) * k
                back = max(0, -q[0])
                out = .30 * back + .16 * back * back + .022 * math.sin(i / n * 2 * math.pi * 5) * k * k
                points.append((1.72 + q[0], side * (.46 + out + face * (.034 - .016 * k)), 2.16 + q[1]))
    for face in range(2):
        start = face * (rings + 1) * n
        for r in range(rings):
            for i in range(n):
                j = (i + 1) % n
                quad = (start + r * n + i, start + r * n + j, start + (r + 1) * n + j, start + (r + 1) * n + i)
                faces.append(quad if (face == 0) == (side > 0) else quad[::-1])
    for i in range(n):
        j = (i + 1) % n
        a, b = rings * n, (rings + 1) * n + rings * n
        quad = (a + i, a + j, b + j, b + i)
        faces.append(quad[::-1] if side > 0 else quad)
    return solid(points, faces)


def joined(parts):
    bpy.ops.object.select_all(action='DESELECT')
    for part in parts:
        part.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.join()
    return bpy.context.view_layer.objects.active


def modify(o, kind, **settings):
    m = o.modifiers.new(kind, kind)
    for key, value in settings.items():
        setattr(m, key, value)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.modifier_apply(modifier=m.name)


def wrap(o, voxel, smoothing):
    o.data.remesh_voxel_size = voxel
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.voxel_remesh()
    if smoothing:
        modify(o, 'SMOOTH', factor=0.5, iterations=smoothing)


def arrays(o):
    points = np.zeros(len(o.data.vertices) * 3)
    o.data.vertices.foreach_get('co', points)
    return points.reshape(-1, 3)


bpy.ops.wm.read_factory_settings(use_empty=True)
bulk = [
    ellipsoid((-.25, 0, 1.72), (1.42, .80, .80)),            # barrel
    ellipsoid((-.20, 0, 2.06), (1.15, .52, .60)),            # the arched back of an Asian elephant
    ellipsoid((-1.22, 0, 1.72), (.66, .68, .82)),            # rump
    ellipsoid((.82, 0, 1.78), (.62, .64, .80)),              # shoulders
    ellipsoid((1.38, 0, 2.02), (.62, .43, .58)),             # neck
    ellipsoid((1.92, 0, 2.26), (.46, .40, .58)),             # skull
    ellipsoid((2.10, 0, 2.02), (.34, .33, .42)),             # face, running into the trunk
    ellipsoid((2.02, 0, 1.70), (.34, .17, .17), (0, .45, 0)),  # jaw
]
for s in (-1, 1):
    bulk += [
        ellipsoid((1.86, s * .18, 2.68), (.30, .24, .25)),   # the two domes of the brow
        ellipsoid((2.02, s * .27, 2.02), (.26, .14, .30)),   # cheeks
        tube([(2.16, 1.94, .11), (2.34, 1.74, .085), (2.46, 1.60, .07)], s * .21, s * .05),  # tusk sheaths
        tube(FRONT, s * .42), tube(HIND, s * .41),
        ellipsoid((1.00, s * .42, .06), (.20, .21, .075)), ellipsoid((-1.06, s * .41, .06), (.19, .20, .075)),  # toes
    ]
body = joined(bulk)
wrap(body, .035, 30)
fine = [tube(TRUNK), tube([(-1.80, 2.02, .09), (-1.96, 1.72, .055), (-2.00, 1.32, .035), (-1.99, .92, .028)]), ear(1), ear(-1)]
body = joined([body] + fine)
wrap(body, .020, 7)
modify(body, 'DECIMATE', ratio=TRIANGLES / sum(len(p.vertices) - 2 for p in body.data.polygons))
body.data.validate()
skin = len(body.data.vertices)

# Parts of another stuff stay apart from the skin, so that they keep a clean edge.
extra = []
for s in (-1, 1):
    extra += [
        (tube([(2.40, 1.66, .052), (2.66, 1.44, .046), (2.94, 1.42, .034), (3.14, 1.54, .010)], s * .255, s * .10, 8, 3), '#efe4c8'),
        (ellipsoid((2.19, s * .335, 2.16), (.040, .022, .034), rings=8), '#17100c'),
    ]
    for cx, half in ((1.06, .20), (-1.00, .19)):
        for a in (-.75, -.25, .25, .75):
            extra.append((ellipsoid((cx + .135 * math.cos(a) - .02, s * .415 + .17 * math.sin(a), .055), (.032, .045, .045), (0, 0, a), rings=5), '#cdbfa6'))
extra.append((ellipsoid((-1.985, 0, .80), (.035, .030, .20), rings=8), '#1d1815'))
colours = []
for o, colour in extra:
    colours += [colour] * len(o.data.vertices)
body = joined([body] + [o for o, _ in extra])
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.quads_convert_to_tris()
bpy.ops.object.mode_set(mode='OBJECT')

P = arrays(body)
x, y, z = P[:, 0].copy(), P[:, 1].copy(), P[:, 2].copy()
is_skin = np.arange(len(P)) < skin
z_floor = z[is_skin].min()
z = np.maximum(z - z_floor, 0)
LENGTH = np.ptp(x)
MIDDLE = (x.max() + x.min()) / 2

# ── How it moves ───────────────────────────────────────────────────────────
side = np.where(y >= 0, 1.0, -1.0)
leg_side = np.abs(y) > .06
front = smooth(.42, .60, x) * (1 - smooth(1.30, 1.45, x)) * (1 - smooth(1.05, 1.75, z)) * leg_side
hind = (1 - smooth(-.72, -.52, x)) * smooth(-1.80, -1.66, x) * (1 - smooth(1.05, 1.75, z)) * leg_side
trunk = smooth(1.95, .45, z) * (x > 2.24) * (np.abs(y) < .2) * is_skin
ears = is_skin * smooth(.47, .60, np.abs(y)) * smooth(.98, 1.14, x) * (1 - smooth(1.74, 1.84, x)) * smooth(1.34, 1.50, z)
tail = (1 - smooth(-1.84, -1.78, x)) * (1 - smooth(.9, 1.95, z))
head = smooth(1.25, 1.85, x)


def walk(frame):
    phase = 2 * math.pi * frame / WALK_FRAMES
    px, py, pz = x.copy(), y.copy(), z.copy()
    # An elephant never trots: each foot follows the last by a quarter of the stride, hind before front on a side.
    for weight, pivot, knee, fold, lag in ((hind, (-1.20, 1.62), (-1.08, .84), .50, 0.0), (front, (.88, 1.66), (.92, .84), -.62, .25)):
        for sign, half in ((1.0, 0.0), (-1.0, .5)):
            leg = weight * (side == sign)
            own = phase - 2 * math.pi * (lag + half)
            swing = .30 * math.sin(own)
            carried = max(0.0, math.cos(own))
            shin = 1 - smooth(knee[1] - .14, knee[1] + .14, z)
            lx, lz = turn(x, z, pivot, swing)
            # A front wrist folds back; a hind knee, as in people, carries the shin behind it too.
            lx, lz = turn(lx, lz, turn(np.float64(knee[0]), np.float64(knee[1]), pivot, swing), -abs(fold) * carried * shin)
            px += (lx - x) * leg
            pz += (lz - z + .05 * carried) * leg
    pz += .022 * math.cos(2 * phase) * (1 - np.maximum(front, hind))
    pz += .030 * math.sin(2 * phase) * head
    py += .24 * math.sin(phase) * trunk ** 1.5
    px += .07 * math.cos(phase) * trunk
    py += .12 * math.sin(phase + .8) * tail
    py += side * .10 * (.5 + .5 * math.sin(phase)) * ears * smooth(1.70, 1.15, x)
    lift = min(0.0, pz.min())
    return px, py, pz - lift


def salute():
    """The trunk curls up over the brow, the ears spread."""
    px, py, pz = x.copy(), y.copy(), z.copy()
    joints = [((2.59, .66), .45, .90, .45), ((2.57, 1.02), .80, 1.25, .40), ((2.56, 1.42), 1.15, 1.70, .45), ((2.42, 1.88), 1.50, 2.10, 1.15)]
    only = (x > 2.24) * (np.abs(y) < .2) * is_skin
    # The far end bends first, so that each joint still has its own pivot in the resting pose.
    for pivot, low, high, angle in joints:
        weight = (1 - smooth(low, high, z)) * only
        px, pz = turn(px, pz, pivot, angle * weight)
    py += side * .22 * ears * smooth(1.70, 1.15, x)
    return px, py, pz


# ── How it looks ───────────────────────────────────────────────────────────


def mottle(scale, seed):
    waves = np.random.default_rng(seed)
    total = np.zeros(len(P))
    for _ in range(10):
        direction = waves.normal(size=3)
        total += np.sin(P @ (direction / np.linalg.norm(direction)) * scale * waves.uniform(.7, 1.4) + waves.uniform(0, 6.28))
    return np.clip(.5 + total / 9, 0, 1)


# Creases are darker than the ridges between them.
normals = np.zeros(len(P) * 3)
body.data.vertices.foreach_get('normal', normals)
normals = normals.reshape(-1, 3)
edges = np.zeros(len(body.data.edges) * 2, dtype=int)
body.data.edges.foreach_get('vertices', edges)
edges = edges.reshape(-1, 2)
hollow, count = np.zeros(len(P)), np.zeros(len(P))
for a, b in (edges.T, edges.T[::-1]):
    d = P[b] - P[a]
    np.add.at(hollow, a, (d * normals[a]).sum(axis=1) / np.maximum(np.linalg.norm(d, axis=1), 1e-6))
    np.add.at(count, a, 1)
hollow = np.clip(hollow / np.maximum(count, 1) * 2.4, 0, 1)
paint = np.tile(srgb('#77706b'), (len(P), 1))
def lay(colour, weight):
    global paint
    paint = paint + (srgb(colour) - paint) * np.clip(weight, 0, 1)[:, None]
lay('#8f877f', .75 * mottle(3.2, 1))
lay('#57514d', .65 * mottle(7.5, 2) ** 2)
lay('#a8987f', .55 * (1 - smooth(.05, .85, z)))                                   # dust of the arena on its legs
lay('#4b4542', .45 * smooth(.25, -.9, normals[:, 2]) * (z > .7))
lay('#4a4441', .30 * (np.sin(z * 62 + np.sin(y * 9)) > .35) * smooth(2.0, 1.8, z) * (x > 2.3))  # rings of the trunk
freckles = mottle(17, 3) > .56
lay('#c79a8a', .55 * freckles * (ears * smooth(1.5, 1.15, x) + .7 * smooth(.9, .4, z) * (x > 2.4)))  # pink with age
lay('#3b3532', .9 * hollow)
start = skin
for i, colour in enumerate(colours):
    paint[start + i] = srgb(colour)


def material(name, rough):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes = m.node_tree.nodes
    shader = nodes['Principled BSDF']
    shader.inputs['Roughness'].default_value = rough
    shader.inputs['Metallic'].default_value = 0
    node = nodes.new('ShaderNodeVertexColor')
    node.layer_name = 'Color'
    m.node_tree.links.new(node.outputs['Color'], shader.inputs['Base Color'])
    return m


def colour_points(o, rgb):
    while o.data.color_attributes:
        o.data.color_attributes.remove(o.data.color_attributes[0])
    layer = o.data.color_attributes.new('Color', 'BYTE_COLOR', 'POINT')
    layer.data.foreach_set('color', np.column_stack([rgb, np.ones(len(rgb))]).ravel())
    o.data.color_attributes.active_color = layer


def normalised(px, py, pz):
    return np.column_stack([(px - MIDDLE) / LENGTH, py / LENGTH, pz / LENGTH]).ravel()


# ── What it wears ──────────────────────────────────────────────────────────
tree = BVHTree.FromPolygons([tuple(p) for p in np.column_stack([x, y, z])], [tuple(p.vertices) for p in body.data.polygons])
cloth, cloth_faces, cloth_paint = [], [], []
WHITE, GOLD, WOOD = srgb('#ffffff'), srgb('#e8b53c'), srgb('#7a4526')


def drape(columns, rows, ray, border):
    """A cloth of columns × rows laid on the body where `ray(s, t)` (from, towards) strikes it."""
    start = len(cloth)
    for i in range(columns + 1):
        for j in range(rows + 1):
            s, t = i / columns, j / rows
            origin, aim = ray(s, t)
            hit = tree.ray_cast(Vector(origin), Vector(aim).normalized())[0]
            p = np.array(hit if hit is not None else Vector(origin) + Vector(aim))
            back = np.array(origin) - p
            cloth.append(p + back / max(np.linalg.norm(back), 1e-6) * .045)
            cloth_paint.append(GOLD if border(s, t) else WHITE)
    for i in range(columns):
        for j in range(rows):
            a = start + i * (rows + 1) + j
            cloth_faces.append((a, a + rows + 1, a + rows + 2, a + 1))


def saddle(s, t):
    # From one flank over the back to the other; below the widest part of the barrel it hangs straight.
    at, angle = -1.12 + 1.66 * s, (t - .5) * 2 * 1.72
    return (at, 2.4 * math.sin(angle), 1.72 + 2.4 * math.cos(angle)), (0, -math.sin(angle), -math.cos(angle))


drape(22, 48, saddle, lambda s, t: min(s, 1 - s) < .07 or min(t, 1 - t) < .05 or .115 < min(t, 1 - t) < .14)
# Past the widest part of the barrel the cloth hangs straight instead of following the belly in.
for i in range(23):
    for middle_out in (range(24, 49), range(24, -1, -1)):
        widest = 0.0
        for j in middle_out:
            p = cloth[i * 49 + j]
            widest = max(widest, abs(p[1]))
            p[1] = math.copysign(widest, p[1]) if j != 24 else p[1]
drape(10, 14, lambda s, t: ((3.4, (s - .5) * .46 * (1 - .75 * t), 2.95 - 1.0 * t), (-1, 0, -.12)),
      lambda s, t: min(s, 1 - s) < .12 or t < .07 or t > .9)


def block(at, size, colour):
    start = len(cloth)
    for dx in (-.5, .5):
        for dy in (-.5, .5):
            for dz in (0, 1):
                cloth.append(np.array((at[0] + dx * size[0], at[1] + dy * size[1], at[2] + dz * size[2])))
                cloth_paint.append(colour)
    for f in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)):
        cloth_faces.append(tuple(start + k for k in f))


top = max(p[2] for p in cloth[:23 * 49])
HOWDAH = top - .03
block((-.28, 0, HOWDAH - .10), (1.20, .86, .16), WOOD)
for s in (-1, 1):
    block((-.28, s * .42, HOWDAH + .06), (1.20, .05, .30), WHITE)
    block((-.28, s * .42, HOWDAH + .36), (1.26, .08, .05), GOLD)
    block((-.28 + s * .59, 0, HOWDAH + .06), (.05, .86, .30), WHITE)
    block((-.28 + s * .59, 0, HOWDAH + .36), (.08, .92, .05), GOLD)
    for e in (-1, 1):
        block((-.28 + e * .58, s * .42, HOWDAH + .06), (.06, .06, 1.16), GOLD)
# A parasol roof: four sides up to a gilt knob.
start = len(cloth)
for px, py in ((-.95, -.55), (.39, -.55), (.39, .55), (-.95, .55)):
    cloth.append(np.array((px, py, HOWDAH + 1.18))); cloth_paint.append(GOLD)
for px, py in ((-.95, -.55), (.39, -.55), (.39, .55), (-.95, .55)):
    cloth.append(np.array((-.28 + (px + .28) * .96, py * .96, HOWDAH + 1.24))); cloth_paint.append(WHITE)
cloth.append(np.array((-.28, 0, HOWDAH + 1.56))); cloth_paint.append(WHITE)
for i in range(4):
    j = (i + 1) % 4
    cloth_faces += [(start + i, start + j, start + 4 + j, start + 4 + i), (start + 4 + i, start + 4 + j, start + 8)]
cloth_faces.append((start + 3, start + 2, start + 1, start))
block((-.28, 0, HOWDAH + 1.52), (.11, .11, .16), GOLD)
C = np.array(cloth)
wear = solid(np.column_stack([(C[:, 0] - MIDDLE) / LENGTH, C[:, 1] / LENGTH, C[:, 2] / LENGTH]), cloth_faces, 'caparison')
colour_points(wear, np.array(cloth_paint))
fabric = material('caparison', .8)
fabric.use_backface_culling = False
wear.data.materials.append(fabric)

body.data.vertices.foreach_set('co', normalised(x, y, z))
body.data.update()
colour_points(body, np.clip(paint, 0, 1))
body.data.materials.clear()
while body.data.uv_layers:
    body.data.uv_layers.remove(body.data.uv_layers[0])
body.data.materials.append(material('elephant', .92))
bpy.ops.object.select_all(action='DESELECT')
body.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.shade_smooth()
body.name = body.data.name = 'elephant'
body.shape_key_add(name='stand')
for i, pose in enumerate([walk(f) for f in range(WALK_FRAMES)] + [salute()]):
    key = body.shape_key_add(name=f'walk{i}' if i < WALK_FRAMES else 'salute')
    key.data.foreach_set('co', normalised(*pose))
    key.value = 0
for o in list(bpy.context.scene.objects):
    if o not in (body, wear):
        bpy.data.objects.remove(o)
wear.select_set(True)
target = ROOT / 'client/public/models/livestock/elephant.glb'
bpy.ops.export_scene.gltf(filepath=str(target), export_format='GLB', use_selection=True, export_morph=True,
                          export_morph_normal=False, export_animations=False, export_yup=True)
print(f'elephant: {len(body.data.polygons)} triangles, caparison {len(wear.data.polygons)} faces, {target.stat().st_size} bytes,'
      f' length {LENGTH:.2f} m, height {z.max() / LENGTH:.4f}, seat at {(-.28 - MIDDLE) / LENGTH:.4f}, {(HOWDAH + .06) / LENGTH:.4f},'
      f' neck at {(1.22 - MIDDLE) / LENGTH:.4f}, {z[(np.abs(x - 1.22) < .1) & (np.abs(y) < .15)].max() / LENGTH:.4f}')

if PREVIEW:
    PREVIEW.mkdir(parents=True, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.view_settings.view_transform = 'Standard'
    scene.display.shading.light = 'STUDIO'
    scene.display.shading.color_type = 'VERTEX'
    scene.display.shading.show_cavity = True
    scene.render.resolution_x, scene.render.resolution_y = 560, 460
    lens = bpy.data.cameras.new('preview')
    lens.type, lens.ortho_scale = 'ORTHO', 1.35
    camera = bpy.data.objects.new('preview', lens)
    scene.collection.objects.link(camera)
    scene.camera = camera
    keys = body.data.shape_keys.key_blocks
    for name, pose, clothed, at in (('side', 0, False, (0, -3, .5)), ('three-quarter', 0, False, (2.2, -2.2, .9)), ('front', 0, False, (3, 0, .5)),
                                    ('walk1', 2, False, (.5, -3, .5)), ('walk4', 5, False, (.5, -3, .5)), ('salute', 9, True, (1.6, -2.6, .8)), ('dressed', 3, True, (2.2, -2.2, 1.1)), ('behind', 3, True, (-2.2, -2.2, 1.1))):
        for j, key in enumerate(keys):
            key.value = 1 if j == pose and j else 0
        wear.hide_render = not clothed
        camera.location = at
        camera.rotation_euler = (Vector((0, 0, .36)) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = str(PREVIEW / f'{name}.png')
        bpy.ops.render.render(write_still=True)
