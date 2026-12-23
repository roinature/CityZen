"""Builds the street props and the brick corner block from PolyPixel's "Freebie_01" urban kit.

Run npm run models:polypixel-street. The source (client/assets-src/polypixel-freebie-01/{FBX,Textures}, not in
Git) is a 2015 Maya kit in centimetres with 2048 px TGA maps. This picks a level of detail for each piece, puts
it in metres on the ground at the origin, turns it the way the game places it, rebuilds its materials from maps
shrunk to game size, and writes

  client/public/models/polypixel-street/<prop>.glb   one file per street prop
  client/public/models/brick-block/brick-block.glb   the modular shell stacked into one four-storey building

Blender -b --python scripts/build-polypixel-street.py -- [--preview directory]   (also renders each, to check by eye)
"""
import math
import pathlib
import sys
import tempfile

import bpy
import numpy as np
from mathutils import Matrix, Vector

ROOT = pathlib.Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'client/assets-src/polypixel-freebie-01'
MODELS = ROOT / 'client/public/models'
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
PREVIEW = pathlib.Path(args[args.index('--preview') + 1]) if '--preview' in args else None

# Each material: the maps it takes (A colour, N normal, R roughness, M metal), their size, and how it is drawn.
# The kit's metal maps are 8 px constants except where listed. `colour` stands in for a map the kit never had.
MATERIALS = {
    'BusStop_mat': dict(maps='BusStop', use='ANRM', size=512),
    'BusStopGlass_mat': dict(maps='BusStopGlass', use='A', size=256, blend=True, roughness=0.15),
    'FireHydrant_mat': dict(maps='FireHydrant', use='ANRM', size=512),
    # The kit's first livery carries a real newspaper's masthead; the second is a made-up title.
    'NewsPaperBox_mat': dict(maps='NewspaperBox', colour_map='NewspaperBox_VarB_A', use='ANRM', size=512),
    'NewsPaperBoxGlass_mat': dict(colour=(0.55, 0.62, 0.66, 0.45), blend=True, roughness=0.1),
    'Sign_mat': dict(maps='Sign', use='ANR', size=512),
    # The chalk is drawn in the map's alpha; its colours tint it. `board` is the slate it is written on.
    'ChalkWriting_mat': dict(colour_map='ChalkWriting', use='A', size=512, roughness=0.95, board=(0.035, 0.07, 0.055)),
    'Bark_mat': dict(maps='Bark', use='AN', size=256, roughness=0.95),
    'Tree_A_mat': dict(maps='Tree', use='A', size=512, clip=True, roughness=0.8),
    'Sidewalk_TintA_mat': dict(maps='Sidewalk', use='ANRM', size=512),
    'Awning_mat': dict(maps='Awning', use='A', size=256, roughness=0.9, two_sided=True),
    'Plaster_mat': dict(maps='Plaster', use='AN', size=512, roughness=0.9),
    'Drywall_mat': dict(maps='Plaster', use='AN', size=512, roughness=0.9),
    'StoreWindow_mat': dict(maps='StoreWindow', use='ANR', size=1024),
    'Window_mat': dict(maps='Window', use='ANR', size=512),
    'Brick_mat': dict(maps='Brick', use='ANR', size=1024),
    'Concrete_mat': dict(maps='Concrete', use='AN', size=512, roughness=0.85),
    'GlassOpaque_mat': dict(colour=(0.07, 0.10, 0.13, 1), roughness=0.08),
    'Roof_mat': dict(maps='Roof', use='AN', size=512, roughness=0.9),
}

# Street props: the kit's piece and level of detail, and the quarter turns that face it the way the game stands
# it (glTF +Z toward the road: the newspaper box opens onto the sidewalk, the sandwich board reads along it).
PROPS = {
    'newspaper-box': dict(piece='NewspaperBox', lod='LOD1', turns=1),
    'sandwich-board': dict(piece='Sign', lod='LOD0', turns=1),
    'bus-shelter': dict(piece='BusStop', lod='LOD1', turns=3),
    'fire-hydrant': dict(piece='FireHydrant', lod='LOD2', turns=0),
    'street-tree': dict(piece='Tree', lod='LOD1', turns=0),
    'manhole-cover': dict(piece='Manhole', lod='LOD0', turns=0),
    'sewer-grate': dict(piece='SewerGrate', lod='', turns=0),
}

images = {}
BAKED = pathlib.Path(tempfile.mkdtemp(prefix='polypixel-'))


def shrunk(name, size):
    """A kit map loaded and shrunk so its longer side is `size`."""
    img = bpy.data.images.load(str(SOURCE / 'Textures' / f'{name}.tga'))
    scale = size / max(img.size)
    if scale < 1:
        img.scale(max(1, round(img.size[0] * scale)), max(1, round(img.size[1] * scale)))
    return img


def baked(img, name, data=False, alpha=False):
    """The image written out at game quality and read back, so the exporter embeds that file as it is."""
    path = BAKED / f'{name}.{"png" if alpha else "jpg"}'
    img.filepath_raw = str(path)
    img.file_format = 'PNG' if alpha else 'JPEG'
    img.save(quality=80)
    bpy.data.images.remove(img)
    result = bpy.data.images.load(str(path))
    result.name = name
    if data:
        result.colorspace_settings.name = 'Non-Color'
    return result


def image(name, size, data=False, alpha=False, board=None):
    key = (name, size)
    if key not in images:
        img = shrunk(name, size)
        if board:  # Lay the map over a flat ground by its own alpha, leaving nothing see-through.
            pixels = np.array(img.pixels[:], dtype=np.float32).reshape(-1, 4)
            cover = pixels[:, 3:4]
            pixels[:, :3] = pixels[:, :3] * cover + np.array(board, dtype=np.float32) * (1 - cover)
            pixels[:, 3] = 1
            img.pixels.foreach_set(pixels.ravel())
        images[key] = baked(img, f'{name}-{size}', data, alpha)
    return images[key]


def surface_image(maps, size, metal):
    """Roughness in green and metal in blue, the layout glTF reads, so the exporter has nothing to compose."""
    key = (maps, size, metal)
    if key not in images:
        rough = shrunk(f'{maps}_R', size)
        width, height = rough.size
        pixels = np.ones((height, width, 4), dtype=np.float32)
        pixels[:, :, 1] = np.array(rough.pixels[:], dtype=np.float32).reshape(height, width, 4)[:, :, 0]
        pixels[:, :, 2] = 0
        if metal:
            source = shrunk(f'{maps}_M', size)
            pixels[:, :, 2] = np.array(source.pixels[:], dtype=np.float32).reshape(height, width, 4)[:, :, 0]
            bpy.data.images.remove(source)
        rough.pixels.foreach_set(pixels.ravel())
        images[key] = baked(rough, f'{maps}-surface-{size}', data=True)
    return images[key]


def material(name):
    """A kit material rebuilt as the plain metal-rough one glTF carries."""
    spec = MATERIALS[name]
    made = bpy.data.materials.new(name.removesuffix('_mat'))
    made.use_nodes = True
    nodes, links = made.node_tree.nodes, made.node_tree.links
    shader = nodes['Principled BSDF']
    shader.inputs['Roughness'].default_value = spec.get('roughness', 0.7)
    shader.inputs['Metallic'].default_value = 0
    use, maps, size = spec.get('use', ''), spec.get('maps'), spec.get('size', 512)

    def texture(img):
        node = nodes.new('ShaderNodeTexImage')
        node.image = img
        return node

    if 'colour' in spec:
        shader.inputs['Base Color'].default_value = (*spec['colour'][:3], 1)
        shader.inputs['Alpha'].default_value = spec['colour'][3]
    if 'A' in use:
        see_through = bool(spec.get('blend') or spec.get('clip'))
        colour = texture(image(spec.get('colour_map') or f'{maps}_A', size, alpha=see_through, board=spec.get('board')))
        links.new(colour.outputs['Color'], shader.inputs['Base Color'])
        if spec.get('clip'):  # Rounding the alpha is how the exporter is told to cut out, not blend.
            cut = nodes.new('ShaderNodeMath')
            cut.operation = 'ROUND'
            links.new(colour.outputs['Alpha'], cut.inputs[0])
            links.new(cut.outputs[0], shader.inputs['Alpha'])
        elif spec.get('blend'):
            links.new(colour.outputs['Alpha'], shader.inputs['Alpha'])
    if 'N' in use:
        bump = nodes.new('ShaderNodeNormalMap')
        links.new(texture(image(f'{maps}_N', max(128, size // 2), data=True)).outputs['Color'], bump.inputs['Color'])
        links.new(bump.outputs['Normal'], shader.inputs['Normal'])
    if 'R' in use:
        channels = nodes.new('ShaderNodeSeparateColor')
        links.new(texture(surface_image(maps, max(128, size // 2), 'M' in use)).outputs['Color'], channels.inputs['Color'])
        links.new(channels.outputs['Green'], shader.inputs['Roughness'])
        if 'M' in use:
            links.new(channels.outputs['Blue'], shader.inputs['Metallic'])
    if spec.get('blend'):
        made.blend_method = 'BLEND'
    made.use_backface_culling = not (spec.get('two_sided') or spec.get('clip') or spec.get('blend'))
    return made


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    images.clear()


def piece(name, lod):
    """One level of detail of a kit piece, in metres, with nothing else of its file left in the scene."""
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.fbx(filepath=str(SOURCE / 'FBX' / f'{name}.fbx'))
    added = [o for o in bpy.context.scene.objects if o not in before]
    meshes = [o for o in added if o.type == 'MESH']
    kept = next(o for o in meshes if (lod in o.name if lod else True))
    world = kept.matrix_world.copy()
    kept.parent = None
    kept.matrix_world = Matrix.Identity(4)
    kept.data.transform(world)  # The centimetre scale and the Y-up turn live on the file's parent.
    for other in added:
        if other is not kept:
            bpy.data.objects.remove(other, do_unlink=True)
    kept.name = name
    return kept


def rematerial(objects):
    """Swap every imported material for its rebuilt one, shared across the objects."""
    made = {}
    for obj in objects:
        for slot in obj.material_slots:
            source = slot.material.name.split('.')[0]
            slot.material = made.get(source) or made.setdefault(source, material(source))
    for stale in [m for m in bpy.data.materials if m.users == 0]:
        bpy.data.materials.remove(stale)


def bounds(objects):
    points = [obj.matrix_world @ vertex.co for obj in objects for vertex in obj.data.vertices]
    return Vector(map(min, *points)), Vector(map(max, *points))


def settle(objects, turns=0):
    """Turn by quarter turns, then centre on the origin with the lowest point on the ground."""
    spin = Matrix.Rotation(turns * math.pi / 2, 4, 'Z')
    for obj in objects:
        obj.data.transform(spin @ obj.matrix_world)
        obj.matrix_world = Matrix.Identity(4)
        obj.data.update()
    low, high = bounds(objects)
    shift = Matrix.Translation((-(low.x + high.x) / 2, -(low.y + high.y) / 2, -low.z))
    for obj in objects:
        obj.data.transform(shift)
        obj.data.update()


def export(path, objects):
    path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    # JPEG keeps PNG for the maps that need their alpha.
    bpy.ops.export_scene.gltf(filepath=str(path), export_format='GLB', use_selection=True, export_yup=True,
                              export_apply=True, export_image_format='JPEG', export_image_quality=82,
                              export_tangents=False, export_animations=False, export_extras=False)
    low, high = bounds(objects)
    triangles = sum(len(p.vertices) - 2 for obj in objects for p in obj.data.polygons)
    print(f'BUILT {path.relative_to(ROOT)} {path.stat().st_size / 1024:.0f} KB, {triangles} triangles, '
          f'{high.x - low.x:.2f} x {high.y - low.y:.2f} x {high.z - low.z:.2f} m')


def preview(name, objects, views=((0.8, -1.0, 0.55),)):
    if not PREVIEW:
        return
    scene = bpy.context.scene
    low, high = bounds(objects)
    centre, radius = (low + high) / 2, (high - low).length / 2
    camera = bpy.data.objects.new('camera', bpy.data.cameras.new('camera'))
    camera.data.clip_start, camera.data.clip_end = 0.01, 1000
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3
    sun.rotation_euler = (math.radians(50), 0, math.radians(30))
    scene.collection.objects.link(camera)
    scene.collection.objects.link(sun)
    scene.camera = camera
    world = bpy.data.worlds.new('sky')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (0.8, 0.85, 0.9, 1)
    scene.world = world
    scene.render.resolution_x, scene.render.resolution_y = 800, 600
    scene.render.engine = 'BLENDER_EEVEE'
    for i, view in enumerate(views):
        camera.location = centre + Vector(view).normalized() * radius * 2.6
        camera.rotation_euler = (centre - camera.location).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = str(PREVIEW / f'{name}-{i}.png')
        bpy.ops.render.render(write_still=True)
    for helper in (camera, sun):
        bpy.data.objects.remove(helper, do_unlink=True)


for name, prop in PROPS.items():
    reset()
    obj = piece(prop['piece'], prop['lod'])
    rematerial([obj])
    settle([obj], prop['turns'])
    obj.name = obj.data.name = name
    export(MODELS / 'polypixel-street' / f'{name}.glb', [obj])
    preview(name, [obj], ((0.8, -1.0, 0.55), (-0.8, 1.0, 0.55)))


# ── Brick corner block ────────────────────────────────────────────────
# The kit's shell levels are 24 m square with two street fronts that meet at a chamfered corner door: the front
# faces -Y here (glTF +Z, where the game expects a model's street side) and the side faces +X. Each level's
# origin is that corner, so the levels stack as they are.
GROUND, STOREY, MIDDLE_STOREYS = 3.5, 3.0, 2
SIDE = 24.0
PARAPET = 4.5    # the height of the top level's parapet cap above its floor
WALL = 0.4       # how thick the shell's walls read
AWNING_Y = 2.45  # where an awning's lower edge hangs over a shop window

reset()
parts = [piece('Building_LevelModularShell_Bottom', 'LOD0')]
for storey in range(MIDDLE_STOREYS):
    level = piece('Building_LevelModularShell_Mid', 'LOD1')
    level.data.transform(Matrix.Translation((0, 0, GROUND + storey * STOREY)))
    parts.append(level)
top_floor = GROUND + MIDDLE_STOREYS * STOREY
top = piece('Building_LevelModularShell_Top', 'LOD1')
top.data.transform(Matrix.Translation((0, 0, top_floor)))
parts.append(top)

# The shell is open above: a flat roof just under the parapet cap, cut back where the corner is chamfered.
roof_z = top_floor + PARAPET - 0.5
near, far = WALL, SIDE - WALL
outline = [(-far, near), (-2.0, near), (-near, 2.0), (-near, far), (-far, far)]
roof_mesh = bpy.data.meshes.new('roof')
roof_mesh.from_pydata([(x, y, roof_z) for x, y in outline], [], [list(range(len(outline)))])
uv = roof_mesh.uv_layers.new(name='UVMap')
for loop in roof_mesh.loops:
    x, y, _ = roof_mesh.vertices[loop.vertex_index].co
    uv.data[loop.index].uv = (x / 6, y / 6)  # The roofing felt repeats every six metres.
roof = bpy.data.objects.new('roof', roof_mesh)
bpy.context.scene.collection.objects.link(roof)
roof_mesh.materials.append(material('Roof_mat'))
if roof_mesh.polygons[0].normal.z < 0:
    roof_mesh.flip_normals()

# An awning over each shop window: the kit's large one is 3.32 m wide and hangs from its back edge at y = 0.
shop_windows = [-19.505, -14.505, -9.505, -4.605]  # window centres along the front; the side mirrors them
for i, centre in enumerate(shop_windows):
    for side in (0, 1):
        awning = piece('Awning_Large', '')
        low, high = bounds([awning])
        awning.data.transform(Matrix.Translation((centre - (low.x + high.x) / 2, 0, AWNING_Y)))
        if side:  # Onto the +X front: the front's (x, y) becomes the side's (-y, -x).
            awning.data.transform(Matrix.Rotation(math.pi / 2, 4, 'Z') @ Matrix.Scale(-1, 4, (1, 0, 0)))
            awning.data.flip_normals()
        awning.name = f'awning-{side}-{i}'
        parts.append(awning)

rematerial(parts)
parts.append(roof)
# The shell has no inner faces, so the back of the parapet shows from above.
for mat in bpy.data.materials:
    if mat.name in ('Brick', 'Concrete'):
        mat.use_backface_culling = False
settle(parts)
bpy.ops.object.select_all(action='DESELECT')
for obj in parts:
    obj.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
block = bpy.context.object
block.name = block.data.name = 'brick-block'
export(MODELS / 'brick-block' / 'brick-block.glb', [block])
preview('brick-block', [block], ((0.8, -1.0, 0.45), (-0.8, 1.0, 0.45), (0.5, -0.6, 1.2), (0.25, -1.0, 0.12)))
