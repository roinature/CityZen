"""Material finish and a posed rider for the normalized Kawasaki mesh (Blender Z-up)."""
import bpy
from mathutils import Vector


def finish(bike):
    def material(name, color, metallic=0, roughness=.5):
        mat = bpy.data.materials.new(name)
        mat.diffuse_color = (*color, 1)
        mat.use_nodes = True
        shader = mat.node_tree.nodes.get('Principled BSDF')
        shader.inputs['Base Color'].default_value = (*color, 1)
        shader.inputs['Metallic'].default_value = metallic
        shader.inputs['Roughness'].default_value = roughness
        return mat

    green = material('Kawasaki lime green fairings', (.045, .48, .003), .25, .28)
    black = material('Black rubber and saddle', (.012, .016, .019), 0, .75)
    metal = material('Brushed alloy frame and engine', (.24, .28, .31), .8, .3)
    glass = material('Smoked windshield', (.016, .037, .045), .35, .19)
    bike.data.materials.clear()
    for mat in [green, black, metal, glass]:
        bike.data.materials.append(mat)
    for face in bike.data.polygons:
        p = face.center
        # Use geometric regions: tire rings, rear saddle, windshield and bodywork.
        wheels = any((p.x-x)**2 + (p.z-.155)**2 < .17**2 for x in [-.34, .33])
        tire = wheels and (p.z < .1 or abs(p.y) > .038)
        saddle = -.32 < p.x < -.085 and .385 < p.z < .47 and abs(p.y) < .075
        screen = .11 < p.x < .31 and p.z > .485
        body = p.z > .32 or (p.z > .18 and abs(p.y) > .085 and -.18 < p.x < .24)
        face.material_index = 1 if tire or saddle else 3 if screen else 0 if body else 2

    suit = material('Rider charcoal leather', (.018, .025, .032), 0, .65)
    armor = material('Rider green shoulder and knee armor', (.15, .55, .008), .05, .44)
    boot = material('Rider black gloves and boots', (.006, .009, .012), 0, .8)
    visor = material('Rider dark helmet visor', (.006, .025, .036), .55, .16)
    objects = [bike]

    def ellipsoid(name, center, scale, mat):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=10, location=center)
        obj = bpy.context.object
        obj.name = name
        obj.scale = scale
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        obj.data.materials.append(mat)
        for face in obj.data.polygons:
            face.use_smooth = True
        objects.append(obj)
        return obj

    def limb(name, start, end, radius, mat):
        a, b = Vector(start), Vector(end)
        obj = ellipsoid(name, (a+b)/2, (radius, radius, (b-a).length/2+radius*.4), mat)
        obj.rotation_euler = (b-a).to_track_quat('Z', 'Y').to_euler()
        return obj

    ellipsoid('Rider pelvis on saddle', (-.18, 0, .475), (.085, .085, .06), suit)
    limb('Rider forward leaning jacket', (-.17, 0, .49), (.025, 0, .66), .085, suit)
    limb('Rider green jacket back panel', (-.207, 0, .53), (-.065, 0, .69), .045, armor)
    ellipsoid('Rider neck collar', (.068, 0, .705), (.035, .037, .035), suit)
    ellipsoid('Rider full face green helmet', (.105, 0, .765), (.074, .067, .08), green)
    ellipsoid('Rider wraparound dark visor', (.153, 0, .778), (.036, .062, .033), visor)
    ellipsoid('Rider helmet chin guard', (.157, 0, .735), (.039, .055, .023), green)
    for side, sign in [('left', -1), ('right', 1)]:
        hip = (-.17, sign*.065, .47)
        knee = (.035, sign*.135, .315)
        ankle = (-.105, sign*.13, .215)
        shoulder = (.018, sign*.075, .657)
        elbow = (.14, sign*.13, .575)
        hand = (.245, sign*.14, .495)
        limb(f'Rider {side} thigh', hip, knee, .044, suit)
        ellipsoid(f'Rider {side} knee armor', knee, (.045, .033, .044), armor)
        limb(f'Rider {side} shin', knee, ankle, .032, suit)
        ellipsoid(f'Rider {side} boot on footpeg', (-.075, sign*.13, .205), (.065, .033, .03), boot)
        ellipsoid(f'Rider {side} shoulder armor', shoulder, (.045, .042, .045), armor)
        limb(f'Rider {side} upper arm', shoulder, elbow, .031, suit)
        limb(f'Rider {side} forearm', elbow, hand, .027, suit)
        ellipsoid(f'Rider {side} glove on handlebar', hand, (.032, .024, .024), boot)
    # Batch by material on export; rider parts share the vehicle's resource lifetime.
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = bike
    bpy.ops.object.join()
    for attr in list(bike.data.color_attributes):
        bike.data.color_attributes.remove(attr)
    for uv in list(bike.data.uv_layers):
        bike.data.uv_layers.remove(uv)
    return [bike]
