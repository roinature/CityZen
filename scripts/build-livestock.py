"""Builds client/public/models/livestock/<animal>.glb from sculpted animals of up to 1.6 million triangles.

Run npm run models:livestock. The sources (client/assets-src/livestock, not in Git; see the README beside the output)
have no rig, so this joins and simplifies each and bakes the poses the game instances: the base shape is the standing
animal, followed by eight equally spaced walk frames and one pose with the head lowered to graze (the layout the dairy
cow uses). An animal faces +X, stands on Y=0 and is one unit long. The horse, pig and sheep came without their
textures, so they are painted in vertex colours, and the horse is given the mane and tail it lacks.

Blender -b --python scripts/build-livestock.py -- [--source directory] [--only animal] [--preview directory]
"""
import math
import pathlib
import sys
import tempfile

import bpy
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def option(name, default=None):
    return args[args.index(name) + 1] if name in args else default


SOURCE = pathlib.Path(option('--source', ROOT / 'client/assets-src/livestock'))
TEXTURE = 512
WALK_FRAMES = 8

# Measurements are in body lengths, in the built animal's axes: forward, up, and to its left.
#   faces     the way the source looks
#   spine     where the backbone lies across the source's bounding box, which a turned head skews
#   shoulder  where a front leg swings from, and hip a hind leg; the legs reach up to `belly` and blend out above
#   legs      the front legs lie ahead of the first, the hind legs behind the second
#   knee      below this height a leg folds as it is carried forward; knees is how far forward the front and hind ones are
#   swing     how far a leg swings each way, in radians
#   voxel     the grain, in the source's units, a surface that is tangled or in patches is wrapped at before it is simplified
#   neck      the base of the neck, and head the middle of the head: the neck bends between them, by `graze` to feed
ANIMALS = {
    'brown-cow': dict(file='Brown Cow.fbx', faces='-Y', triangles=3600, spine=0, shoulder=(0.11, 0.32), hip=(-0.36, 0.37),
                      belly=0.20, legs=(0.05, -0.29), knee=0.13, knees=(0.13, -0.39), swing=0.36,
                      neck=(0.225, 0.37), head=(0.43, 0.475), graze=1.15),
    'donkey': dict(file='Donkey Low Poly.fbx', faces='+X', triangles=3600, spine=0.073, shoulder=(0.09, 0.40), hip=(-0.375, 0.46),
                   belly=0.28, legs=(0.0, -0.24), knee=0.17, knees=(0.09, -0.36), swing=0.36,
                   neck=(0.165, 0.49), head=(0.355, 0.545), graze=0.8),
    'camel': dict(file='Realistic Camel.fbx', faces='-Y', triangles=4200, spine=0, shoulder=(0.05, 0.44), hip=(-0.405, 0.47),
                  belly=0.36, legs=(0.0, -0.29), knee=0.20, knees=(0.055, -0.43), swing=0.36,
                  neck=(0.19, 0.51), head=(0.41, 0.73), graze=1.5),
    'sheep': dict(file='Sheep Low Poly.obj', faces='-Y', triangles=4600, spine=0, shoulder=(0.11, 0.34), hip=(-0.405, 0.34),
                  belly=0.19, legs=(0.08, -0.32), knee=0.11, knees=(0.14, -0.41), swing=0.32,
                  neck=(0.25, 0.51), head=(0.41, 0.64), graze=1.0, voxel=0.011),
    'pig': dict(file='DomesticPig_Male_Lowpoly.obj', faces='-Y', triangles=3000, spine=0, shoulder=(0.11, 0.22), hip=(-0.355, 0.245),
                belly=0.15, legs=(0.04, -0.28), knee=0.08, knees=(0.12, -0.41), swing=0.36,
                neck=(0.20, 0.295), head=(0.38, 0.32), graze=0.5),
    'horse': dict(file='horse-v1.6.0.6.fbx', faces='-Y', triangles=3200, spine=0, shoulder=(0.08, 0.40), hip=(-0.385, 0.46),
                  belly=0.31, legs=(0.01, -0.30), knee=0.18, knees=(0.09, -0.43), swing=0.38,
                  neck=(0.14, 0.545), head=(0.385, 0.70), graze=1.25, voxel=0.013),
}


def smooth(start, end, v):
    """0 at `start`, 1 at `end`, eased; `start` may be the larger."""
    t = np.clip((v - start) / (end - start), 0, 1)
    return t * t * (3 - 2 * t)


def turn(f, u, pivot, angle):
    """Turns points about a pivot in the side view; a positive angle carries a foot forward."""
    df, du = f - pivot[0], u - pivot[1]
    cos, sin = np.cos(angle), np.sin(angle)
    return pivot[0] + df * cos + du * sin, pivot[1] - df * sin + du * cos


def srgb(value):
    c = np.array([int(value[i:i + 2], 16) for i in (1, 3, 5)]) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def paint(base, layers):
    """Lays colours over a base one, each by its weight per vertex."""
    out = np.tile(srgb(base), (len(layers[0][1]), 1))
    for colour, weight in layers:
        out += (srgb(colour) - out) * np.asarray(weight, dtype=float)[:, None]
    return out


def horse_paint(f, u, l, hair):
    # A pale coat: the game tints each horse, and the dark points stay dark under any tint.
    points = np.maximum(1 - smooth(0.10, 0.24, u), 0.75 * smooth(0.44, 0.48, f) * (u > 0.5))
    ears = smooth(0.80, 0.84, u)
    return paint('#f2ebe2', [('#5a4a42', points), ('#7d6a5e', ears), ('#2a221e', 1 - smooth(0.02, 0.035, u)), ('#3a2e28', hair)])


def pig_paint(f, u, l, hair):
    snout = smooth(0.46, 0.485, f)
    return paint('#e2ab98', [('#c98a7c', 0.6 * (1 - smooth(0.12, 0.26, u))), ('#d48a80', snout),
                             ('#d99585', smooth(0.40, 0.45, u) * (f > 0.3)), ('#5b443c', 1 - smooth(0.015, 0.03, u))])


def sheep_paint(f, u, l, hair):
    legs = 1 - smooth(0.17, 0.22, u)
    face = smooth(0.40, 0.43, f) * (np.abs(l) < 0.075)
    horns = np.maximum((np.abs(l) > 0.085) * (f > 0.30) * (u > 0.60), smooth(0.72, 0.735, u) * (f > 0.30))
    return paint('#e9dfc8', [('#cbbd9f', 0.7 * (1 - smooth(0.22, 0.42, u))), ('#6b5a4c', np.maximum(legs, face)),
                             ('#a58d68', horns), ('#2e2723', 1 - smooth(0.02, 0.035, u))])


PAINT = {'horse': horse_paint, 'pig': pig_paint, 'sheep': sheep_paint}


def grid_faces(rings, around, start):
    return [(start + r * around + a, start + r * around + (a + 1) % around,
             start + (r + 1) * around + (a + 1) % around, start + (r + 1) * around + a)
            for r in range(rings - 1) for a in range(around)]


def tube(path, start, around=8):
    """A closed tube along rings of (forward, up, half depth, half width), leaning along the ring's own tangent."""
    path = np.array(path, dtype=float)
    tangent = np.gradient(path[:, :2], axis=0)
    tangent /= np.linalg.norm(tangent, axis=1)[:, None]
    points = []
    for (pf, pu, depth, width), (tf, tu) in zip(path, tangent):
        for a in range(around):
            angle = 2 * math.pi * a / around
            points.append((pf - tu * depth * math.cos(angle), pu + tf * depth * math.cos(angle), width * math.sin(angle)))
    faces = grid_faces(len(path), around, start)
    faces.append(tuple(start + a for a in reversed(range(around))))
    faces.append(tuple(start + (len(path) - 1) * around + a for a in range(around)))
    return points, faces


def horse_hair(f, u, l, start):
    """A mane along the crest and forelock, and a full tail: (points, faces, tail weight)."""
    ridge = []
    middle = np.abs(l) < 0.03
    for at in np.linspace(0.10, 0.355, 9):
        near = middle & (np.abs(f - at) < 0.022)
        ridge.append((at, u[near].max()))
    ridge = np.array(ridge)
    ridge[1:-1, 1] = (ridge[:-2, 1] + ridge[1:-1, 1] * 2 + ridge[2:, 1]) / 4
    t = np.linspace(0, 1, len(ridge))
    # The mane is thickest halfway up the neck, sits half sunk in it, and lies over both sides.
    rings = [(rf - 0.004, ru - 0.012, 0.014 + 0.022 * math.sin(math.pi * min(1, 0.12 + 0.8 * s)), 0.017) for (rf, ru), s in zip(ridge, t)]
    mane, mane_faces = tube(rings, start)
    dock = u[(f < -0.44) & (np.abs(l) < 0.03)].max()
    tail_path = [(-0.445, dock - 0.030, 0.014, 0.014), (-0.485, dock - 0.035, 0.020, 0.020), (-0.515, dock - 0.085, 0.028, 0.026),
                 (-0.525, dock - 0.16, 0.034, 0.032), (-0.522, dock - 0.25, 0.034, 0.032), (-0.515, dock - 0.33, 0.024, 0.024),
                 (-0.512, dock - 0.385, 0.006, 0.006)]
    tail, tail_faces = tube(tail_path, start + len(mane))
    drop = np.concatenate([np.zeros(len(mane)), smooth(dock - 0.04, dock - 0.38, np.array(tail)[:, 1])])
    return np.array(mane + tail), mane_faces + tail_faces, drop


def build(name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    B = ANIMALS[name]
    path = next(SOURCE.rglob(B['file']))
    (bpy.ops.import_scene.fbx if path.suffix == '.fbx' else bpy.ops.wm.obj_import)(filepath=str(path))
    parts = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    bpy.ops.object.select_all(action='DESELECT')
    for part in parts:
        part.select_set(True)
        # Attributes the parts do not share, and the maps this drops, would only survive the join as clutter.
        while len(part.data.uv_layers) > 1:
            part.data.uv_layers.remove(part.data.uv_layers[-1])
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1:
        bpy.ops.object.join()
    animal = bpy.context.view_layer.objects.active
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    mesh = animal.data
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.remove_doubles(threshold=1e-5)
    bpy.ops.mesh.quads_convert_to_tris()
    bpy.ops.object.mode_set(mode='OBJECT')
    if mesh.has_custom_normals:
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    if B.get('voxel'):
        # Loose fleece, or patches that do not meet, cannot be simplified as they are: wrap them in one surface first.
        mesh.remesh_voxel_size = B['voxel']
        bpy.ops.object.voxel_remesh()
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.mesh.quads_convert_to_tris()
        bpy.ops.object.mode_set(mode='OBJECT')
        mesh = animal.data
    # Twice, as one step from a million triangles is less even.
    for goal in (60000, B['triangles']):
        if len(mesh.polygons) <= goal:
            continue
        simplify = animal.modifiers.new('simplify', 'DECIMATE')
        simplify.ratio = goal / len(mesh.polygons)
        bpy.ops.object.modifier_apply(modifier='simplify')

    mesh.validate()
    flat = np.zeros(len(mesh.vertices) * 3)
    mesh.vertices.foreach_get('co', flat)
    src = flat.reshape(-1, 3)
    forward, left = (src[:, 0], src[:, 1]) if B['faces'] == '+X' else (-src[:, 1], src[:, 0])
    length = np.ptp(forward)
    f = (forward - (forward.max() + forward.min()) / 2) / length
    u = (src[:, 2] - src[:, 2].min()) / length
    l = (left - (left.max() + left.min()) / 2) / length - B['spine']

    hair = np.zeros(len(f))
    drop = np.zeros(len(f))
    if name == 'horse':
        points, faces, tail = horse_hair(f, u, l, len(f))
        extra = np.column_stack([points[:, 0], points[:, 2], points[:, 1]])
        polygons = [tuple(p.vertices) for p in mesh.polygons] + faces
        f, u, l = (np.concatenate([v, points[:, i]]) for i, v in enumerate((f, u, l)))
        hair = np.concatenate([hair, np.ones(len(points))])
        drop = np.concatenate([drop, tail])
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(np.concatenate([np.zeros((len(f) - len(extra), 3)), extra]).tolist(), [], polygons)
        animal.data = mesh

    shoulder_at, hip_at, neck_at, head_at = B['shoulder'], B['hip'], B['neck'], B['head']
    own = 1 - (hair * (f < -0.4))  # the tail hangs beside the hind legs without being one
    front = smooth(B['legs'][0] - 0.05, B['legs'][0], f) * (1 - smooth(B['belly'], shoulder_at[1], u)) * own
    hind = smooth(B['legs'][1] + 0.05, B['legs'][1], f) * (1 - smooth(B['belly'], hip_at[1], u)) * own
    shin = 1 - smooth(B['knee'] - 0.04, B['knee'] + 0.04, u)
    side = np.where(l >= 0, 1.0, -1.0)
    along = np.array(head_at) - np.array(neck_at)
    neck = smooth(0.0, 0.9, ((f - neck_at[0]) * along[0] + (u - neck_at[1]) * along[1]) / along.dot(along)) * (1 - front)
    body = 1 - np.maximum(front, hind)

    def walk(frame):
        phase = 2 * math.pi * frame / WALK_FRAMES
        pf, pu = f.copy(), u.copy()
        # Diagonal legs move together. A leg is lifted and folded while it swings forward, planted while it pushes back.
        for weight, pivot, knee, pair in ((front, shoulder_at, B['knees'][0], 1.0), (hind, hip_at, B['knees'][1], -1.0)):
            for sign in (1.0, -1.0):
                leg = weight * (side == sign)
                swing = B['swing'] * math.sin(phase) * sign * pair
                carried = max(0.0, math.cos(phase) * sign * pair)
                lf, lu = turn(f, u, pivot, swing)
                lf, lu = turn(lf, lu, turn(knee, np.float64(B['knee']), pivot, swing), -0.55 * carried * shin)
                pf += (lf - f) * leg
                pu += (lu - u + 0.02 * carried) * leg
        pu += 0.007 * math.cos(2 * phase) * body
        pu += 0.012 * math.sin(2 * phase) * neck
        return pf, pu, l + 0.05 * math.sin(phase) * drop

    def graze():
        pf, pu = turn(f, u, neck_at, B['graze'] * neck)
        return pf, pu, l

    def blender(pose):
        """Blender's axes, which its exporter turns into +X forward, +Y up."""
        return np.column_stack([pose[0], pose[2], pose[1]]).ravel()

    mesh.vertices.foreach_set('co', blender((f, u, l)))
    mesh.update()
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.quads_convert_to_tris()
    bpy.ops.object.mode_set(mode='OBJECT')
    bpy.ops.object.shade_smooth()

    material = bpy.data.materials.new(name)
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    shader = nodes['Principled BSDF']
    shader.inputs['Roughness'].default_value = 0.9
    shader.inputs['Metallic'].default_value = 0
    scratch = tempfile.TemporaryDirectory()
    if name in PAINT:
        while mesh.uv_layers:
            mesh.uv_layers.remove(mesh.uv_layers[0])
        while mesh.color_attributes:
            mesh.color_attributes.remove(mesh.color_attributes[0])
        colours = np.ones((len(f), 4))
        colours[:, :3] = PAINT[name](f, u, l, hair)
        layer = mesh.color_attributes.new('Color', 'BYTE_COLOR', 'POINT')
        layer.data.foreach_set('color', colours.ravel())
        mesh.color_attributes.active_color = layer
        node = nodes.new('ShaderNodeVertexColor')
        node.layer_name = 'Color'
    else:
        image = next(i for i in bpy.data.images if 'baseColor' in i.name)
        image.scale(TEXTURE, TEXTURE)
        image.filepath_raw = str(pathlib.Path(scratch.name) / 'coat.jpg')
        image.file_format = 'JPEG'
        image.save()
        image = bpy.data.images.load(image.filepath_raw)
        image.pack()
        node = nodes.new('ShaderNodeTexImage')
        node.image = image
    links.new(node.outputs['Color'], shader.inputs['Base Color'])
    mesh.materials.clear()
    mesh.materials.append(material)

    animal.shape_key_add(name='stand')
    poses = [walk(frame) for frame in range(WALK_FRAMES)] + [graze()]
    for i, pose in enumerate(poses):
        assert pose[1].min() > -0.03, f'{name}: pose {i} sinks {pose[1].min():.3f} into the ground'
        key = animal.shape_key_add(name=f'walk{i}' if i < WALK_FRAMES else 'graze')
        key.data.foreach_set('co', blender(pose))
    animal.name = mesh.name = name
    for other in [o for o in bpy.context.scene.objects if o is not animal and o.name != name]:
        bpy.data.objects.remove(other)
    target = ROOT / f'client/public/models/livestock/{name}.glb'
    target.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(target), export_format='GLB', use_selection=True, export_image_format='JPEG',
        export_image_quality=85, export_morph=True, export_morph_normal=False, export_animations=False, export_yup=True,
    )
    print(f'{name}: {len(mesh.polygons)} triangles, {len(mesh.vertices)} vertices, {target.stat().st_size} bytes,'
          f' height {u.max():.3f}, grazing head at {poses[-1][1][neck > 0.9].min():.3f}')
    if option('--preview'):
        preview(name, animal, len(poses), pathlib.Path(option('--preview')))


def preview(name, animal, poses, out):
    """Side views of every pose, for checking the bake by eye."""
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.view_settings.view_transform = 'Standard'
    scene.display.shading.light = 'STUDIO'
    scene.display.shading.color_type = 'VERTEX' if name in PAINT else 'TEXTURE'
    scene.render.resolution_x, scene.render.resolution_y = 480, 400
    lens = bpy.data.cameras.new('preview')
    lens.type = 'ORTHO'
    lens.ortho_scale = 1.35
    camera = bpy.data.objects.new('preview', lens)
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.location, camera.rotation_euler = (0.9, -3, 1.1), (1.38, 0, 0.29)
    keys = animal.data.shape_keys.key_blocks
    for i in range(poses + 1):
        for j, key in enumerate(keys):
            key.value = 1 if j == i and i else 0
        scene.render.filepath = str(out / f'{name}-{i}.png')
        bpy.ops.render.render(write_still=True)


for animal_name in [option('--only')] if option('--only') else ANIMALS:
    build(animal_name)
