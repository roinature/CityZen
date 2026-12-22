"""Builds client/public/models/dogs/<breed>.glb from sculpted dogs of several hundred thousand triangles each.

Run npm run models:dogs. The sources (client/assets-src/<breed>-dog.glb, not in Git) have no rig, so this joins
and simplifies each, shrinks its colour map, and bakes the poses the game instances: the base shape is the standing
dog, followed by eight equally spaced trot frames and one pose with the head lowered to sniff (the layout the dairy
cow uses). A dog faces +X, stands on Y=0 and is one unit long; its tail sways once in each trot cycle.

Blender -b --python scripts/build-dog.py -- [--preview directory]   (also renders every pose, to check by eye)
"""
import math
import pathlib
import sys
import tempfile

import bpy
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
TRIANGLES = 5000
TEXTURE = 512
WALK_FRAMES = 8
SWING = 0.5   # how far a leg swings each way, in radians
SNIFF = 0.85  # how far the neck bends down

# Measurements are in body lengths, in the built dog's axes: forward, up, and to its left.
#   spine     where the backbone lies across the source's bounding box, which a curled tail or a turned head skews
#   shoulder  where a front leg swings from, and hip a hind leg; the legs reach up to `belly` and blend out above
#   legs      the front legs lie ahead of the first, the hind legs behind the second
#   knee      below this height a leg folds as it is carried forward; knees is how far forward the front and hind ones are
#   neck      the base of the neck, and head the middle of the head: the neck bends between them
#   tail      the root of a tail carried above the back, which sways; a short hanging one is left alone
BREEDS = {
    'retriever': dict(spine=-0.04, shoulder=(0.20, 0.34), hip=(-0.30, 0.35), belly=0.20, legs=(0.10, -0.25), knee=0.15,
                      knees=(0.20, -0.30), neck=(0.24, 0.42), head=(0.42, 0.53), tail=(-0.33, 0.42)),
    'guardian': dict(spine=-0.01, shoulder=(0.27, 0.43), hip=(-0.37, 0.43), belly=0.27, legs=(0.19, -0.27), knee=0.2,
                     knees=(0.28, -0.45), neck=(0.20, 0.56), head=(0.36, 0.72), tail=None),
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


for breed in BREEDS:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    B = BREEDS[breed]
    shoulder_at, hip_at, neck_at, head_at, tail_at = B['shoulder'], B['hip'], B['neck'], B['head'], B['tail']
    bpy.ops.import_scene.gltf(filepath=str(ROOT / f'client/assets-src/{breed}-dog.glb'))
    parts = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    for part in parts:
        part.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    dog = bpy.context.object
    mesh = dog.data
    # The colour map uses the first set of texture coordinates; the others belong to maps this drops.
    while len(mesh.uv_layers) > 1:
        mesh.uv_layers.remove(mesh.uv_layers[-1])
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.remove_doubles(threshold=1e-5)
    bpy.ops.object.mode_set(mode='OBJECT')
    simplify = dog.modifiers.new('simplify', 'DECIMATE')
    simplify.ratio = TRIANGLES / len(mesh.polygons)
    bpy.ops.object.modifier_apply(modifier='simplify')
    bpy.ops.object.shade_smooth()

    # The source is Z up and faces -Y.
    count = len(mesh.vertices)
    flat = np.zeros(count * 3)
    mesh.vertices.foreach_get('co', flat)
    src = flat.reshape(-1, 3)
    length = np.ptp(src[:, 1])
    f = -(src[:, 1] - (src[:, 1].max() + src[:, 1].min()) / 2) / length
    u = (src[:, 2] - src[:, 2].min()) / length
    l = (src[:, 0] - (src[:, 0].max() + src[:, 0].min()) / 2) / length - B['spine']

    front = smooth(B['legs'][0] - 0.05, B['legs'][0], f) * (1 - smooth(B['belly'], shoulder_at[1], u))
    hind = smooth(B['legs'][1] + 0.05, B['legs'][1], f) * (1 - smooth(B['belly'], hip_at[1], u))
    shin = 1 - smooth(B['knee'] - 0.04, B['knee'] + 0.04, u)
    side = np.where(l >= 0, 1.0, -1.0)
    along = np.array(head_at) - np.array(neck_at)
    neck = smooth(0.1, 0.9, ((f - neck_at[0]) * along[0] + (u - neck_at[1]) * along[1]) / along.dot(along)) * smooth(neck_at[1] - 0.06, neck_at[1], u)
    tail = smooth(tail_at[0] + 0.03, tail_at[0] - 0.02, f) * smooth(tail_at[1], tail_at[1] + 0.2, u) if tail_at else 0 * f
    body = 1 - np.maximum(front, hind)


    def trot(frame):
        phase = 2 * math.pi * frame / WALK_FRAMES
        pf, pu = f.copy(), u.copy()
        # Diagonal legs move together. A leg is lifted and folded while it swings forward, planted while it pushes back.
        for weight, pivot, knee, pair in ((front, shoulder_at, B['knees'][0], 1.0), (hind, hip_at, B['knees'][1], -1.0)):
            for sign in (1.0, -1.0):
                leg = weight * (side == sign)
                swing = math.sin(phase) * sign * pair
                carried = max(0.0, math.cos(phase) * sign * pair)
                lf, lu = turn(f, u, pivot, SWING * swing)
                lf, lu = turn(lf, lu, turn(knee, np.float64(B['knee']), pivot, SWING * swing), -0.9 * carried * shin)
                pf += (lf - f) * leg
                pu += (lu - u + 0.03 * carried) * leg
        pu += 0.012 * math.cos(2 * phase) * body
        pu += 0.01 * math.sin(2 * phase) * neck
        return pf, pu, l + 0.09 * math.sin(phase) * tail


    def sniff():
        pf, pu = turn(f, u, neck_at, SNIFF * neck)
        return pf, pu, l


    def blender(pose):
        """Blender's axes, which its exporter turns into +X forward, +Y up."""
        pf, pu, pl = pose
        return np.column_stack([pf, pl, pu]).ravel()


    mesh.vertices.foreach_set('co', blender((f, u, l)))
    dog.shape_key_add(name='stand')
    poses = [trot(frame) for frame in range(WALK_FRAMES)] + [sniff()]
    for i, pose in enumerate(poses):
        assert pose[1].min() > -0.03, f'pose {i} sinks into the ground'
        key = dog.shape_key_add(name=f'trot{i}' if i < WALK_FRAMES else 'sniff')
        key.data.foreach_set('co', blender(pose))
    mesh.update()

    with tempfile.TemporaryDirectory() as scratch:
        image = bpy.data.images['material_0_baseColor']
        image.scale(TEXTURE, TEXTURE)
        image.filepath_raw = str(pathlib.Path(scratch) / 'dog.jpg')
        image.file_format = 'JPEG'
        image.save()
        image = bpy.data.images.load(image.filepath_raw)
        image.pack()
        material = bpy.data.materials.new(breed)
        material.use_nodes = True
        shader = material.node_tree.nodes['Principled BSDF']
        shader.inputs['Roughness'].default_value = 0.9
        shader.inputs['Metallic'].default_value = 0
        colour = material.node_tree.nodes.new('ShaderNodeTexImage')
        colour.image = image
        material.node_tree.links.new(colour.outputs['Color'], shader.inputs['Base Color'])
        mesh.materials.clear()
        mesh.materials.append(material)
        dog.name = mesh.name = breed
        target = ROOT / f'client/public/models/dogs/{breed}.glb'
        target.parent.mkdir(parents=True, exist_ok=True)
        bpy.ops.export_scene.gltf(
            filepath=str(target), export_format='GLB', use_selection=True, export_image_format='JPEG',
            export_image_quality=85, export_morph=True, export_morph_normal=False, export_animations=False,
            export_yup=True,
        )
    print(f'{breed}: {len(mesh.polygons)} triangles, {count} vertices, {target.stat().st_size} bytes')

    if '--preview' in args:
        # Side views of every pose, for checking the bake by eye.
        out = pathlib.Path(args[args.index('--preview') + 1])
        scene = bpy.context.scene
        scene.render.engine = 'BLENDER_WORKBENCH'
        scene.display.shading.light = 'STUDIO'
        scene.display.shading.color_type = 'TEXTURE'
        scene.render.resolution_x, scene.render.resolution_y = 640, 480
        lens = bpy.data.cameras.new('preview')
        lens.type = 'ORTHO'
        lens.ortho_scale = 1.4
        camera = bpy.data.objects.new('preview', lens)
        scene.collection.objects.link(camera)
        scene.camera = camera
        keys = mesh.shape_keys.key_blocks
        for view, location, rotation in (('side', (0, -3, 0.4), (math.pi / 2, 0, 0)), ('rear', (-3, 0, 0.4), (math.pi / 2, 0, -math.pi / 2))):
            camera.location, camera.rotation_euler = location, rotation
            for i in range(len(poses) + 1):
                for j, key in enumerate(keys):
                    key.value = 1 if j == i and i else 0
                scene.render.filepath = str(out / f'{breed}-{view}{i}.png')
                bpy.ops.render.render(write_still=True)
