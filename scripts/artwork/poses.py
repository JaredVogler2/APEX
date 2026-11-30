"""Exercise-specific joint targets and equipment for the APEX stills."""

import math

import bpy
from mathutils import Vector
from mathutils.geometry import convex_hull_2d

from studio import point, turn


SIDES = {'l': 1, 'r': -1}
FRONT = (3.1, -5, 2.0)
SIDE = (5.0, -2.5, 1.65)
PROFILE = (6.0, -0.9, 1.4)


def stance(athlete, width=0.175, y=-0.017, z=0.092, toes=12):
    for side, sign in SIDES.items():
        athlete.leg(side, point(sign * width, y, z), yaw=sign * toes, pole=(sign * 0.18, -1, 0))


def at_sides(athlete, width=0.235, y=-0.036, z=0.81):
    return {side: athlete.arm(side, point(sign * width, y, z), normal=(-sign, 0, 0)) for side, sign in SIDES.items()}


def straight_dumbbells(studio, hands, size=0.91):
    for at in hands.values():
        studio.dumbbell(at, (0, 1, 0), size)


def open_hands(athlete, y, z, width=0.14):
    for side, sign in SIDES.items():
        athlete.arm(side, point(sign * width, y, z), direction=(0, -1, 0), normal=(0, 0, -1), pole=(sign * 0.25, 0, -1), grip=False)


def supported_ankle_height(athlete, side, surface=0.0, *, pitch=0, yaw=0, roll=0):
    """Place the lowest point of the posed trainer on a floor, step or pad."""
    rotation = turn('Z', yaw) @ turn('Y', roll) @ turn('X', pitch)
    return surface - min((rotation @ vertex.co).z for vertex in athlete.shoes[side].data.vertices)


def extended_ankle(athlete, side, x, z):
    hip = athlete.transforms[f'thigh_{side}'][0]
    thigh_head, thigh_tail = athlete.rest[f'thigh_{side}']
    calf_head, calf_tail = athlete.rest[f'calf_{side}']
    length = (thigh_tail - thigh_head).length + (calf_tail - calf_head).length - 0.001
    return point(x, hip.y + math.sqrt(length**2 - (z - hip.z)**2 - (x - hip.x)**2), z)


def band(studio, first, last, width=0.037):
    """A flat strap with a blue edge, plus a rounded anchor for the loop."""
    strap = studio.beam(first, last, width, studio.accent)
    strap.scale.x = 0.32


def spanish_squat_band(studio, post_y, post_width, knees):
    """Wrap one taut loop around the post and the outside of both calves."""
    half_band = 0.022
    height = min(knee.z for knee in knees) - 0.070
    rear_limit = max(knee.y for knee in knees) + 0.112
    bottom, top = height - half_band, height + half_band
    studio.athlete.update()
    scene = bpy.context.evaluated_depsgraph_get()
    surface = studio.athlete.model.evaluated_get(scene).data
    vertices = [vertex.co for vertex in surface.vertices]
    outline = [vertex.to_2d() for vertex in vertices if bottom <= vertex.z <= top and vertex.y < rear_limit]
    for edge in surface.edges:
        first, last = (vertices[index] for index in edge.vertices)
        for level in (bottom, top):
            if min(first.z, last.z) < level < max(first.z, last.z):
                at = first.lerp(last, (level - first.z) / (last.z - first.z))
                if at.y < rear_limit:
                    outline.append(at.to_2d())

    half_post = post_width / 2
    outline.extend(Vector((x, post_y + y)) for x in (-half_post, half_post) for y in (-half_post, half_post))
    offsets = [Vector((math.cos(angle), math.sin(angle))) * 0.002
               for angle in (index * math.tau / 12 for index in range(12))]
    rounded = [outline[index] + offset for index in convex_hull_2d(outline) for offset in offsets]
    loop = [rounded[index] for index in convex_hull_2d(rounded)]
    if sum(a.cross(b) for a, b in zip(loop, loop[1:] + loop[:1])) < 0:
        loop.reverse()

    mesh = bpy.data.meshes.new('Spanish squat band')
    stripe = [(at.x, at.y, z) for at in loop for z in (bottom, top)]
    faces = []
    for index in range(len(loop)):
        near = 2 * index
        far = 2 * ((index + 1) % len(loop))
        faces.append((near, far, far + 1, near + 1))
    mesh.from_pydata(stripe, [], faces)
    band_object = bpy.data.objects.new('Continuous Spanish squat band', mesh)
    bpy.context.collection.objects.link(band_object)
    mesh.materials.append(studio.accent)
    studio.props.append(band_object)
    thickness = band_object.modifiers.new('Rubber thickness', 'SOLIDIFY')
    thickness.thickness = 0.003
    thickness.offset = 1


def squats(studio, name, phase='main'):
    a = studio.athlete
    spanish = name == 'spanish-squat'
    wall = name == 'wall-sit'
    front = name == 'front-squat'
    goblet = name == 'goblet-squat'
    box = name == 'box-squat'
    # Keep the shaft over the shoe contact patch and the knees tracking with the toes.
    hip_y, hip_z, lean = {
        'back-squat': (-0.090, 0.884, 15) if phase == 'alternate' else (0.140, 0.438, 44),
        'paused-squat': (0.130, 0.425, 43),
        'tempo-squat': (0.112, 0.581, 39),
        'front-squat': (0.117, 0.439, 20),
        'goblet-squat': (0.129, 0.457, 19),
        'box-squat': (0.152, 0.495, 47),
        'spanish-squat': (0.357, 0.590, 7),
        'wall-sit': (0.304, 0.506, -3),
    }[name]
    a.torso(point(0, hip_y, hip_z), lean, head_pitch=-min(max(lean, 0), 17))
    if spanish or wall:
        stance(a, width=0.185 if spanish else 0.20, y=-0.032 if spanish else -0.083, toes=10)
    else:
        for side, sign in SIDES.items():
            a.leg(side, point(sign * 0.197, -0.053, 0.092), yaw=sign * 17, pole=(sign * 0.37, -1, 0))

    if wall:
        studio.box((0, 0.434, 0.80), (0.91, 0.09, 1.60), studio.steel)
        open_hands(a, -0.16, 0.78)
        return PROFILE, 'Hold your back against the wall with feet flat.'

    if spanish:
        post_y = -1.04
        post_width = 0.078
        studio.box((0, post_y, 0.63), (post_width, post_width, 1.26))
        studio.box((0, post_y, 0.048), (0.78, 0.48, 0.096))
        open_hands(a, -0.21, 0.85)
        knees = [a.transforms[f'calf_{side}'][0] for side in SIDES]
        spanish_squat_band(studio, post_y, post_width, knees)
        return (4.5, 3.2, 1.45), 'Set the anchor in front at knee height. The band runs outside your legs and across the backs of both knees.'

    if goblet:
        grip = a.local(0, -0.205, 0.343)
        for side, sign in SIDES.items():
            a.arm(side, grip + point(sign * 0.062, 0.004, 0.022), direction=(-sign * 0.35, -0.35, 0.87), normal=(-sign * 0.64, 0.3, -0.35), pole=(sign * 0.38, -0.15, -1))
        studio.dumbbell(grip - point(0, 0, 0.069), (0, 0, 1), 1.04)
        return FRONT, 'Hold one weight close to your chest as you squat.'

    center = a.local(0, -0.114 if front else 0.072, 0.492 if front else 0.449)
    if front:
        center.z += 0.022
        center.y += 0.015
    else:
        center.y -= 0.006
    for side, sign in SIDES.items():
        if front:
            a.arm(side, center + point(-sign * 0.13, -0.02, 0.026 if side == 'l' else 0.055), direction=(-sign * 0.87, 0.49, 0), normal=(0, 0, -1), pole=(sign * 0.24, -1, 0.26), grip=False)
        else:
            a.arm(side, center + point(sign * 0.34, 0, 0), direction=(0, 0.79, 0.61), normal=(0, -0.61, 0.79), pole=(sign * 0.35, 1, -0.6))
    studio.bar(center, radius=0.185)
    if box:
        studio.box((0, 0.29, 0.199), (0.54, 0.49, 0.398), studio.wood, bevel=0.014)
        return SIDE, 'Touch the box under control before standing.'
    descriptions = {
        'back-squat': 'Stand with the bar on the upper back and weight across the whole foot.'
        if phase == 'alternate' else 'At depth, keep the bar over midfoot and the knees tracking with the toes.',
        'front-squat': 'Rest the bar on the front of your shoulders. This setup uses a crossed-arm grip.',
        'paused-squat': 'Hold still at the bottom for 2–3 seconds.',
        'tempo-squat': 'Lower in 3 seconds and pause for 1 before standing.',
    }
    view = (5.4, -2.5, 1.12) if name == 'back-squat' else (5.4, -3.0 if name == 'tempo-squat' else -1.8, 1.3)
    return view, descriptions[name]


def deadlifts(studio, name, phase='main'):
    a = studio.athlete
    sumo = name == 'sumo-deadlift'
    trap = name == 'trap-bar-deadlift'
    deficit = 0.038 if name == 'deficit-deadlift' else 0
    pause = name == 'paused-deadlift'
    block = name == 'block-pull'
    rdl = name == 'romanian-deadlift'
    good = name == 'good-morning'
    finish = name == 'deadlift' and phase == 'alternate'
    hip_y, hip_z, pitch = {
        'deadlift': (-0.013, 0.892, 0) if finish else (0.230, 0.581, 64),
        'sumo-deadlift': (0.159, 0.494, 52),
        'paused-deadlift': (0.200, 0.700, 57),
        'deficit-deadlift': (0.205, 0.604, 68),
        'block-pull': (0.230, 0.758, 53),
        'romanian-deadlift': (0.245, 0.809, 68),
        'trap-bar-deadlift': (0.290, 0.581, 63),
        'good-morning': (0.29, 0.77, 60),
    }[name]
    a.torso(
        point(0, hip_y, hip_z),
        pitch,
        head_pitch=-min(pitch, 22),
    )
    for side, sign in SIDES.items():
        a.leg(side, point(sign * (0.355 if sumo else 0.152), -0.017, 0.092 + deficit),
              yaw=sign * (34 if sumo else 8), pole=(sign * (0.62 if sumo else 0.21), -1, 0))

    if good:
        center = a.local(0, 0.066, 0.431)
        for side, sign in SIDES.items():
            a.arm(side, center + point(sign * 0.34, 0, 0), direction=(0, 0.73, 0.65), normal=(0, -0.75, 0.64), pole=(sign * 0.30, 1, -0.4))
        studio.bar(center, radius=0.133)
        return PROFILE, 'Push the hips back, keeping the bar on the upper back and knees soft.'

    z = 0.815 if finish else 0.48 if block else 0.39 if pause else 0.421 if rdl else 0.253 if trap else 0.225
    bar_y = -0.01 if trap else -0.105 if rdl else -0.128
    if deficit:
        studio.box((0, -0.082, deficit / 2), (0.59, 0.415, deficit), studio.wood, bevel=0.005)
    grip_x = 0.125 if sumo else 0.30 if trap else 0.226
    for side, sign in SIDES.items():
        a.arm(side, point(sign * grip_x, bar_y, z), normal=(-sign, 0, 0) if trap else (0, 1, 0), pole=(sign * 0.03, 0.98, 0))
    if trap:
        y = -0.01
        hexagon = [(-0.48, y, z), (-0.29, y + 0.27, z), (0.29, y + 0.27, z), (0.48, y, z), (0.29, y - 0.27, z), (-0.29, y - 0.27, z)]
        for first, last in zip(hexagon, hexagon[1:] + hexagon[:1]):
            studio.rod(first, last, 0.023)
        for sign in (1, -1):
            studio.rod((sign * grip_x, y - 0.155, z), (sign * grip_x, y + 0.145, z), 0.018)
            for offset in (-0.142, 0.135):
                rail_x = 0.48 - 0.19 * abs(offset) / 0.27
                studio.rod((sign * grip_x, y + offset, z), (sign * rail_x, y + offset, z), 0.019)
            studio.rod((sign * 0.46, y, 0.225), (sign * 0.78, y, 0.225), 0.027)
            studio.rod((sign * 0.70, y, 0.225), (sign * 0.58, y, 0.225), 0.225, studio.rubber)
            studio.rod((sign * 0.715, y, 0.225), (sign * 0.70, y, 0.225), 0.169, studio.blue)
        return FRONT, 'Stand inside the hex bar and hold the neutral handles.'
    studio.bar((0, bar_y, z), radius=0.225)
    if block:
        for sign in (1, -1):
            studio.box((sign * 0.77, bar_y, (z - 0.225) / 2), (0.33, 0.44, z - 0.225), studio.wood)
    captions = {
        'deadlift': 'Finish tall with hips and knees extended and the bar against the thighs.'
        if finish else 'At setup, keep the bar over midfoot and take the slack out with straight arms.',
        'sumo-deadlift': 'Set your feet wide with your hands inside your knees.',
        'paused-deadlift': 'Pause just below the knee while keeping the bar close.',
        'deficit-deadlift': 'Stand on a low platform so the bar starts slightly farther below you.',
        'block-pull': 'Set both plates on blocks to shorten the pull.',
        'romanian-deadlift': 'Hinge from the hips and keep the bar close to the shins.',
    }
    return FRONT if sumo else (5.3, -2.1, 1.23), captions[name]


def chest_press(studio, name, phase='main'):
    a = studio.athlete
    incline = name in ('incline-bench', 'db-incline-bench')
    dumbbell = name.startswith('db-')
    floor = name == 'floor-press'
    pin = name == 'pin-press'
    a.torso(point(0, -0.17 if incline else -0.08, 0.117 if floor else 0.57), -55 if incline else -94)
    for side, sign in SIDES.items():
        a.leg(side, point(sign * 0.195, -0.47 if floor else -0.39, 0.104 if floor else 0.092),
              yaw=sign * 13, pole=(sign * 0.34, 0, 1) if floor else (sign * 0.34, -1, 0.15))
    if floor:
        studio.surface(2.12, 0.754)
    elif incline:
        studio.bench(0.28, height=0.76, angle=35, length=0.93)
        studio.box((0, -0.18, 0.438), (0.31, 0.37, 0.069), studio.blue)
        studio.beam((0, -0.18, 0.06), (0, -0.18, 0.43), 0.046)
        studio.box((0, -0.18, 0.035), (0.41, 0.22, 0.07))
    else:
        studio.bench(0.24, height=0.444)
    mid = a.local(0, -0.158 if not incline else -0.166, 0.345 if not incline else 0.467)
    if name == 'bench-press' and phase == 'main':
        mid = point(0, 0.366, 1.071)
    elif name == 'incline-bench':
        mid.y += 0.030
        mid.z -= 0.027
    elif name == 'spoto-press':
        mid.z += 0.035
    elif pin:
        mid.z += 0.145
        studio.rack(0.795, height=1.44, pin=mid.z - 0.027)
    elif floor:
        mid = point(0, 0.266, 0.346)
    elif name == 'close-grip-bench':
        mid.y -= 0.071
        mid.z += 0.010
    elif name == 'tempo-bench':
        mid.y += 0.025
        mid.z += 0.125
    grip = 0.205 if name == 'close-grip-bench' else 0.279 if dumbbell else 0.323
    hands = {}
    for side, sign in SIDES.items():
        hands[side] = a.arm(side, mid + point(sign * grip, 0, 0), direction=(0, 0, 1), normal=(0, -1, 0), pole=(sign * 0.70, -0.49, -0.35))
    if dumbbell:
        for hand in hands.values():
            studio.dumbbell(hand, (1, -0.1, 0), 1.02)
    else:
        studio.bar(mid, radius=0.168 if floor else 0.19)
    notes = {
        'bench-press': 'Lower the bar under control to the lower chest, with your feet planted.'
        if phase == 'alternate' else 'Finish with straight arms, the bar over the shoulders, and your feet planted.',
        'paused-bench': 'Pause with the bar still on the chest before pressing.',
        'close-grip-bench': 'Place the hands about shoulder-width apart.',
        'spoto-press': 'Stop the bar just above the chest and hold it there briefly.',
        'pin-press': 'Start the press on the safety pins at the selected height.',
        'tempo-bench': 'Lower in 3 seconds and pause for 1 before pressing.',
        'incline-bench': 'Lower toward your upper chest on a 30–45° bench.',
        'db-bench': 'Keep each dumbbell over its forearm at the bottom.',
        'db-incline-bench': 'Press the dumbbells over your shoulders, with your back and feet supported.',
        'floor-press': 'Let the upper arms meet the floor gently before pressing.',
    }
    return (4.2, -3.2, 2.05), notes[name]


def pushups(studio, name):
    a = studio.athlete
    plank = name == 'plank'
    iso = name == 'push-up-iso-hold'
    a.torso(point(0, 0.18, 0.263 if plank else 0.329 if iso else 0.402), 84 if plank else 78 if iso else 76, head_pitch=-6)
    for side, sign in SIDES.items():
        yaw = sign * 3
        foot_z = supported_ankle_height(a, side, 0.012, pitch=24, yaw=yaw)
        a.leg(side, extended_ankle(a, side, sign * 0.116, foot_z), pole=(0, 0, -1), pitch=24, yaw=yaw)
        a.arm(side, point(sign * (0.146 if plank else 0.229), -0.565 if plank else -0.30, 0.057 if plank else 0.059), direction=(0, -1, 0), normal=(0, 0, -1), pole=(sign * 0.11, 0.37, -1), grip=False)
    studio.surface(2.09, 0.74)
    if plank:
        return PROFILE, 'Support yourself on the forearms and toes with your hips in line.'
    if iso:
        return SIDE, 'Hold the mid-range position with the elbows bent and body straight.'
    return SIDE, 'Plant the hands below the shoulders and keep the body in one line.'


def vertical_press(studio, name):
    a = studio.athlete
    seated = name == 'db-shoulder-press'
    a.torso(point(0, 0, 0.58 if seated else 0.885), -6 if seated else 0)
    stance(a, width=0.173, y=-0.44 if seated else -0.03)
    if seated:
        studio.box((0, 0.04, 0.46), (0.35, 0.40, 0.075), studio.blue)
        studio.box((0, 0.17, 0.82), (0.34, 0.076, 0.72), studio.blue, angle=-6)
        studio.beam((0, 0.23, 0.066), (0, 0.23, 1.16), 0.05)
        studio.box((0, 0.12, 0.036), (0.51, 0.58, 0.072))
    z = 1.12 if seated else 1.868
    for side, sign in SIDES.items():
        hand = a.arm(side, point(sign * (0.318 if seated else 0.256), -0.052, z), direction=(0, 0, 1), normal=(0, 1, 0), pole=(sign * 1, 0.05, -0.55))
        if seated:
            studio.dumbbell(hand, (1, 0, 0))
    if seated:
        return FRONT, 'Start with each dumbbell near ear level and its wrist above the elbow.'
    studio.bar((0, -0.052, z), radius=0.15)
    return FRONT, 'Press overhead and finish with the bar stacked over your shoulders.'


def dip(studio, _):
    a = studio.athlete
    a.torso(point(0, 0.05, 0.93), 17, head_pitch=-7)
    for side, sign in SIDES.items():
        a.leg(side, point(sign * 0.115, 0.49, 0.37), pole=(0, -1, -1), pitch=40)
        a.arm(side, point(sign * 0.288, -0.088, 1.115), direction=(0, -1, 0), normal=(0, 0, -1), pole=(sign * 0.50, 1, 0.45))
        studio.rod((sign * 0.288, -0.48, 1.115), (sign * 0.288, 0.55, 1.115), 0.028)
        studio.rod((sign * 0.288, -0.42, 1.115), (sign * 0.288, 0.10, 1.115), 0.033, studio.rubber)
        studio.beam((sign * 0.288, 0.51, 0.06), (sign * 0.288, 0.51, 1.11), 0.053)
        studio.box((sign * 0.288, 0.31, 0.037), (0.212, 0.78, 0.074))
    return FRONT, 'Lower between the parallel bars within a comfortable shoulder range.'


def leg_machines(studio, name):
    a = studio.athlete
    hack = name == 'hack-squat'
    if hack:
        a.torso(point(0, 0.12, 0.55), -30, head_pitch=10)
        studio.box((0, -0.22, 0.095), (0.64, 0.52, 0.061), studio.rubber, angle=-24)
        studio.box((0, 0.356, 0.74), (0.40, 0.085, 0.82), studio.blue, angle=-30)
        for side, sign in SIDES.items():
            x = sign * 0.23
            angle = math.radians(24)
            surface_z = 0.095 - 0.05 * math.tan(angle) + 0.0305 / math.cos(angle)
            ankle_z = surface_z + supported_ankle_height(a, side) / math.cos(angle)
            a.leg(side, point(sign * 0.168, -0.17, ankle_z), pitch=-24, pole=(sign * 0.14, -1, 0))
            studio.box((x, 0.303, 0.978), (0.13, 0.31, 0.10), studio.blue, angle=-15)
            a.arm(side, point(x, 0.12, 0.922), direction=(0, 0.2, 1), normal=(0, -1, 0), pole=(sign, -1, -0.7))
            studio.rod((x, 0.31, 0.98), (x, 0.08, 0.91), 0.021)
        for sign in (-1, 1):
            x = sign * 0.46
            studio.beam((x, -0.38, 0.081), (x, 0.67, 1.73), 0.064)
            studio.rod((x, -0.346, 0.092), (x, 0.704, 1.735), 0.016)
            studio.beam((x, 0.68, 0.045), (x, 0.67, 1.725), 0.057)
            studio.box((x, 0.129, 0.047), (0.12, 1.25, 0.094))
            studio.rod((sign * 0.37, 0.34, 0.83), (sign * 0.54, 0.34, 0.83), 0.155, studio.rubber)
        return SIDE, 'Brace against the angled back pad with feet flat and shoulders under the pads.'

    a.torso(point(0, 0.21, 0.412), -47, head_pitch=14)
    # Offset the slow variation along the rails to show another point in the rep.
    slow = name == 'leg-press-slow'
    sled_y, sled_z = (-0.487, 0.903) if slow else (-0.384, 0.80)
    angle = math.radians(35)
    facing = point(0, math.cos(angle), math.sin(angle))
    uphill = point(0, -math.sin(angle), math.cos(angle))
    for side, sign in SIDES.items():
        depth = supported_ankle_height(a, side) + 0.083 / 2
        ankle = point(sign * 0.157, sled_y, sled_z) + facing * depth - uphill * 0.08
        a.leg(side, ankle, pole=(sign * 0.30, -0.20, 1), pitch=-55)
        hand = a.arm(side, point(sign * 0.247, 0.14, 0.47), direction=(0, -1, 0.05), normal=(0, 0, -1))
        studio.rod(hand - point(0, 0.17, 0), hand + point(0, 0.14, 0), 0.022, studio.rubber)
    studio.box((0, 0.266, 0.302), (0.39, 0.39, 0.077), studio.blue)
    studio.box((0, 0.508, 0.518), (0.38, 0.67, 0.087), studio.blue, angle=43)
    studio.box((0, sled_y, sled_z), (0.67, 0.083, 0.49), studio.rubber, angle=35)
    for sign in (-1, 1):
        x = sign * 0.5
        studio.beam((x, 0.24, 0.25), (x, -0.82, 1.31), 0.072)
        studio.rod((x, 0.24, 0.297), (x, -0.82, 1.357), 0.016)
        studio.beam((x, -0.82, 0.04), (x, -0.82, 1.31), 0.063)
        studio.box((x, -0.14, 0.046), (0.14, 1.65, 0.092))
        studio.beam((sign * 0.32, sled_y, sled_z), (x, sled_y, sled_z), 0.073)
        studio.rod((sign * 0.50, sled_y, sled_z), (sign * 0.60, sled_y, sled_z), 0.158, studio.rubber)
    caption = 'Press the footplate with both feet while keeping your lower back on the pad.'
    if name.endswith('-slow'):
        caption = 'Take 3 seconds to lower and 3 seconds to press the footplate.'
    return (5.3, -1.2, 3.5), caption


def step_work(studio, name):
    a = studio.athlete
    rdl = name == 'single-leg-rdl'
    split = name == 'bulgarian-split-squat'
    step = name == 'step-up'
    if rdl:
        a.torso(point(0.12, 0.14, 0.866), 72, head_pitch=-8)
        a.leg('l', point(0.185, -0.03, 0.092), yaw=8)
        a.leg('r', extended_ankle(a, 'r', 0.018, 0.69), pitch=66, pole=(0, 0, -1))
        hand = a.arm('r', point(-0.081, -0.319, 0.547), normal=(1, 0, 0), pole=(-0.18, 0.3, 0.1))
        studio.dumbbell(hand, (0, 1, 0), 0.90)
        a.arm('l', point(0.385, -0.46, 0.72), normal=(-1, 0, 0), pole=(0.50, 0.4, -0.5), grip=False)
        return PROFILE, 'Hinge over the planted leg and reach the other leg back, hips square.'
    if step:
        a.torso(point(0.04, 0.04, 0.84), 12)
        a.leg('l', point(0.165, -0.53, 0.425), yaw=6)
        a.leg('r', point(-0.137, 0.14, supported_ankle_height(a, 'r', pitch=7)), pitch=7)
        studio.box((0.06, -0.565, 0.165), (0.59, 0.50, 0.33), studio.wood)
        studio.box((0.06, -0.565, 0.331), (0.57, 0.485, 0.015), studio.rubber)
        straight_dumbbells(studio, at_sides(a, z=0.766))
        return SIDE, 'Put the whole lead foot on the box before driving up through it.'
    a.torso(point(0, 0.06, 0.53 if split else 0.525), 15)
    a.leg('l', point(0.172, -0.50 if split else -0.47, 0.093), yaw=7)
    if split:
        rear_height = supported_ankle_height(a, 'r', 0.4475, pitch=156)
        a.leg('r', point(-0.115, 0.41, rear_height), pitch=156, pole=(0, -0.16, -1))
        studio.bench(0.59, height=0.41, length=0.59)
    else:
        rear_height = supported_ankle_height(a, 'r', pitch=44)
        a.leg('r', point(-0.135, 0.55, rear_height), pitch=44, pole=(0.07, -0.2, -1))
    straight_dumbbells(studio, at_sides(a, y=-0.018, z=0.50, width=0.253))
    if split:
        return SIDE, 'Support the rear foot on the bench and lower through the front leg.'
    return SIDE, 'Step forward and bend both knees under control between steps.'


def hip_work(studio, name, phase='main'):
    a = studio.athlete
    thrust = name == 'hip-thrust'
    if thrust:
        lowered = phase == 'alternate'
        hips = point(0, 0.015, 0.328) if lowered else point(0, -0.06, 0.55)
        a.torso(hips, -55 if lowered else -86, head_pitch=17)
        stance(a, width=0.18, y=-0.40, toes=12)
        studio.bench(0.49, height=0.451, length=0.48)
        center = hips + point(0, -0.001, 0.116)
        for side, sign in SIDES.items():
            a.arm(side, center + point(sign * 0.25, 0, 0), direction=(0, -1, 0), normal=(0, 0, -1), pole=(sign * 0.66, 0, 0.1))
        studio.bar(center, radius=0.182)
        studio.rod(center - point(0.21, 0, 0), center + point(0.21, 0, 0), 0.042, studio.rubber)
        caption = (
            'Lower the hips under control while keeping your upper back supported and both feet planted.'
            if lowered else
            'Press through both feet to extend your hips, keeping the bar supported in the hip crease.'
        )
        return SIDE, caption
    if name == 'hamstring-bridge-iso':
        a.torso(point(0, 0.06, 0.343), -116, head_pitch=44)
        for side, sign in SIDES.items():
            heel_height = supported_ankle_height(a, side, 0.4065, pitch=-43)
            a.leg(side, point(sign * 0.17, -0.698, heel_height), pitch=-43, pole=(0, 0, 1))
            a.arm(side, point(sign * 0.274, -0.025, 0.065), direction=(0, -1, 0), normal=(0, 0, -1), pole=(sign * 0.9, 0, -0.24), grip=False)
        studio.bench(-0.72, height=0.369, length=0.42)
        studio.surface(1.85, 0.77)
        return PROFILE, 'Dig your heels into the bench and hold the hips up with knees slightly bent.'

    if name == 'back-extension':
        a.torso(point(0, -0.04, 0.66), 48, head_pitch=-18)
        for side, sign in SIDES.items():
            a.leg(side, point(sign * 0.161, 0.598, 0.190), pitch=-15)
            a.arm(side, a.local(sign * 0.10, -0.15, 0.35), direction=(0, -0.25, 1), normal=(0, 1, 0), pole=(sign, -1, -0.5), grip=False)
            studio.box((sign * 0.11, 0.062, 0.55), (0.20, 0.22, 0.080), studio.blue, angle=-44)
            studio.rod((sign * 0.08, 0.536, 0.204), (sign * 0.255, 0.536, 0.204), 0.059, studio.rubber)
        studio.beam((0, 0.56, 0.073), (0, 0.08, 0.55), 0.073)
        studio.box((0, 0.55, 0.043), (0.60, 0.35, 0.086))
        studio.box((0, 0.55, 0.083), (0.52, 0.275, 0.028), studio.rubber, angle=-15)
        studio.beam((0, -0.05, 0.06), (0, 0.12, 0.53), 0.054)
        studio.box((0, 0.0, 0.04), (0.48, 0.21, 0.080))
        return PROFILE, 'Set the pad below the hips and finish with a straight body line.'

    # Set the knees over the front of the pad with the ankles under an anchored roller.
    phi = math.radians(47)
    pitch = 105
    ankle_height = supported_ankle_height(a, 'l', 0.012, pitch=pitch)
    knee_height = ankle_height + 0.014
    hip_y, hip_z = -0.30, knee_height + 0.387 * math.cos(phi)
    a.torso(point(0, hip_y, hip_z), 47, head_pitch=-12)
    for side, sign in SIDES.items():
        knee = point(sign * 0.122, hip_y + 0.387 * math.sin(phi), hip_z - 0.387 * math.cos(phi))
        ankle = knee + point(sign * 0.017, 0.399, -0.014)
        a.place(f'thigh_{side}', a.transforms[f'thigh_{side}'][0], knee)
        a.place(f'calf_{side}', knee, ankle)
        for bone in (f'foot_{side}', f'ball_{side}'):
            rotation = turn('X', pitch)
            a.transforms[bone] = (ankle + rotation @ (a.rest[bone][0] - a.rest[f'foot_{side}'][0]), rotation)
        a.arm(side, a.local(sign * 0.17, -0.23, 0.34), direction=(0, -0.6, -0.8), normal=(0, 0, -1), pole=(sign * 0.7, 0.14, -1), grip=False)
    studio.surface(1.74, 0.64)
    pad_top, roller_height = knee_height - 0.05, ankle_height + 0.080
    studio.box((0, 0.066, pad_top / 2), (0.56, 0.49, pad_top), studio.blue)
    studio.rod((-0.30, 0.346, roller_height), (0.30, 0.346, roller_height), 0.052, studio.rubber)
    for sign in (-1, 1):
        studio.beam((sign * 0.31, 0.346, 0.04), (sign * 0.31, 0.346, roller_height), 0.058)
    return PROFILE, 'With ankles anchored, lower forward from the knees and keep the hips extended.'


def seat(studio, height=0.45, *, y=0.0, back=True):
    studio.box((0, y, height), (0.37, 0.41, 0.071), studio.blue)
    studio.beam((0, y + 0.05, 0.045), (0, y + 0.05, height - 0.04), 0.063)
    studio.box((0, y + 0.06, 0.038), (0.57, 0.48, 0.076))
    if back:
        studio.box((0, y + 0.224, height + 0.29), (0.36, 0.079, 0.58), studio.blue, angle=-8)
        studio.beam((0, y + 0.33, 0.09), (0, y + 0.295, height + 0.53), 0.053)


def machine_isolations(studio, name):
    a = studio.athlete
    curl = name == 'leg-curl'
    iso = name == 'leg-extension-iso'
    hips = name in ('hip-adduction-machine', 'hip-abduction-machine')
    closing = name == 'hip-adduction-machine'
    a.torso(point(0, 0.047, 0.575), -7)
    seat(studio, 0.46)
    studio.tower(-0.53, 0.34, 1.33)
    for side, sign in SIDES.items():
        if hips:
            ankle = point(sign * (0.313 if closing else 0.39), -0.49 if closing else -0.42, 0.19)
            a.leg(side, ankle, pole=(sign * (0.36 if closing else 0.90), -1.0, 0.6), pitch=-10, yaw=sign * (18 if closing else 29))
            knee = a.transforms[f'calf_{side}'][0]
            pad = knee + point(sign * (-0.088 if closing else 0.088), 0.03, 0)
            studio.box(pad, (0.086, 0.17, 0.17), studio.blue)
            studio.beam(pad - point(0, 0, 0.04), pad - point(0, 0, 0.31), 0.043)
            studio.beam(pad - point(0, 0, 0.31), (0, 0.12, 0.23), 0.057)
            studio.rod(ankle + point(-0.066, -0.04, -0.059), ankle + point(0.067, -0.04, -0.059), 0.03, studio.rubber)
        else:
            ankle = point(sign * 0.133, -0.318 if curl else -0.60 if iso else -0.711, 0.155 if curl else 0.201 if iso else 0.484)
            a.leg(side, ankle, pole=(sign * 0.06, -0.95, 0.42), pitch=-7 if curl or iso else -32)
        hand = a.arm(side, point(sign * 0.227, -0.015, 0.541), normal=(-sign, 0, 0), direction=(0, -0.44, -0.90))
        studio.rod(hand + point(0, 0.114, 0.025), hand + point(0, -0.12, 0), 0.020, studio.rubber)
    if hips:
        return FRONT, 'Draw the knees inward against the inside pads.' if closing else 'Press the knees outward against the outside pads.'

    roller_y = -0.239 if curl else -0.673 if iso else -0.743
    roller_z = 0.198 if curl else 0.243 if iso else 0.536
    studio.rod((-0.242, roller_y, roller_z), (0.243, roller_y, roller_z), 0.062, studio.blue)
    studio.beam((-0.273, roller_y, roller_z), (-0.273, -0.33, 0.516), 0.055)
    studio.rod((-0.343, -0.33, 0.516), (-0.218, -0.33, 0.516), 0.055, studio.rubber)
    studio.beam((-0.273, -0.33, 0.516), (-0.299, 0.105, 0.389), 0.058)
    if curl:
        studio.rod((-0.23, -0.23, 0.636), (0.232, -0.23, 0.636), 0.071, studio.blue)
        return SIDE, 'Anchor your thighs under the top pad and pull the lower roller down and back.'
    if iso:
        return SIDE, 'Hold the shin against the front pad with the knee partly bent.'
    return SIDE, 'Place the pad above the ankles and straighten the knees under control.'


def machine_chest(studio, _):
    a = studio.athlete
    a.torso(point(0, 0.05, 0.585), -7)
    stance(a, width=0.176, y=-0.41)
    seat(studio, 0.466)
    studio.tower(-0.516, 0.42, 1.63)
    for side, sign in SIDES.items():
        handle = point(sign * 0.236, -0.433, 1.006)
        a.arm(side, handle, direction=(0, -1, 0), normal=(0, 0, -1), pole=(sign * 0.6, 0, -0.7))
        studio.rod(handle - point(0, 0, 0.080), handle + point(0, 0, 0.073), 0.022, studio.rubber)
        studio.beam((sign * 0.38, 0.32, 1.19), (sign * 0.39, -0.38, 1.10), 0.043)
        studio.beam((sign * 0.39, -0.38, 1.10), handle + point(0, 0, 0.071), 0.043)
        studio.beam((sign * 0.38, 0.32, 1.19), (sign * 0.38, 0.32, 0.06), 0.062)
    return FRONT, 'Set the handles near chest height, then press away from the back pad.'


def ankle_work(studio, name):
    a = studio.athlete
    tib = name == 'tibialis-raise'
    hops = name == 'pogo-hops'
    seated = name == 'seated-calf-raise'
    single = name in ('single-leg-calf-raise-slow', 'calf-raise-iso')
    top_z = 0.072 if name != 'calf-raise-iso' else 0.01
    if tib:
        a.torso(point(0, 0.218, 0.840), -8)
        for side, sign in SIDES.items():
            a.leg(side, point(sign * 0.139, -0.089, supported_ankle_height(a, side, pitch=-25)), pitch=-25)
            a.arm(side, point(sign * 0.222, 0.168, 0.807), grip=False, normal=(-sign, 0, 0))
        studio.box((0, 0.389, 0.84), (0.82, 0.096, 1.68), studio.steel)
        return (4.6, -1.09, 1.11), 'Lean back against the wall and raise the toes while your heels stay down.'
    if hops:
        a.torso(point(0, 0.02, 1.008), 2)
        for side, sign in SIDES.items():
            a.leg(side, point(sign * 0.132, -0.014, 0.236), pitch=26, yaw=sign * 6)
            a.arm(side, point(sign * 0.20, -0.198, 1.18), direction=(0, -1, 0.48), normal=(-sign, 0, 0), grip=False)
        studio.surface(1.07, 0.68)
        return SIDE, 'Use small, quick hops with soft knees and short ground contacts.'
    if seated:
        top_z = 0.097
        a.torso(point(0, 0.15, 0.583), 4)
        seat(studio, 0.47, y=0.09, back=False)
        for side, sign in SIDES.items():
            ankle_z = supported_ankle_height(a, side, top_z, pitch=20)
            a.leg(side, point(sign * 0.145, -0.286, ankle_z), pitch=20, pole=(0, -1, 0.57))
            knee = a.transforms[f'calf_{side}'][0]
            a.arm(side, point(sign * 0.144, -0.265, 0.763), direction=(0, -1, -0.10), normal=(0, 0, -1))
            studio.box((sign * 0.145, knee.y + 0.047, knee.z + 0.088), (0.16, 0.16, 0.076), studio.blue)
        studio.beam((0, -0.356, 0.12), (0, -0.177, 0.749), 0.059)
        studio.rod((-0.25, -0.265, 0.763), (0.25, -0.265, 0.763), 0.019, studio.rubber)
        studio.beam((0, -0.177, 0.749), (0, -0.265, 0.763), 0.041)
        studio.box((0, -0.43, top_z / 2), (0.55, 0.31, top_z), studio.rubber)
        return SIDE, 'Place the pads across the thighs and raise the heels with knees bent.'

    hold = name == 'calf-raise-iso'
    top_z = 0 if hold else top_z
    pitch = 17 if hold else 27
    on_step = supported_ankle_height(a, 'l', top_z, pitch=pitch, yaw=5)
    a.torso(point(0.083 if single else 0, 0.021, on_step + 0.785), 1)
    for side, sign in SIDES.items():
        if single and side == 'r':
            a.leg(side, point(-0.141, 0.24, on_step + 0.137), pitch=29, yaw=-7)
        else:
            a.leg(side, point(sign * 0.145, 0.003, on_step), pitch=pitch, yaw=sign * 5)
    if top_z > 0.05:
        studio.box((0, -0.166, top_z / 2), (0.53, 0.22, top_z), studio.rubber)
    hands = at_sides(a, width=0.23, y=-0.06, z=a.origin.z - 0.05)
    if single:
        studio.dumbbell(hands['l'], (0, 1, 0), 0.94)
        if hold:
            return PROFILE, 'Hold the heel at mid-height on one leg.'
        return PROFILE, 'Stand on the ball of one foot and take 3 seconds in each direction.'
    straight_dumbbells(studio, hands)
    return SIDE, 'Rise onto the balls of the feet with the knees nearly straight.'


def lateral_planks(studio, name):
    a = studio.athlete
    copenhagen = name == 'copenhagen-plank'
    a.torso(point(0, 0.05, 0.44 if copenhagen else 0.386), 87 if copenhagen else 78, roll=90)
    shoulder = a.transforms['upperarm_r'][0]
    a.arm('r', point(0.279, shoulder.y, 0.057 if copenhagen else 0.077), direction=(1, 0, 0), normal=(0, 0, -1), pole=(0, 0, -1), grip=False)
    a.arm('l', point(0.019, 0.01, a.origin.z + 0.135), direction=(-0.1, 0.7, -0.65), normal=(-1, 0, 0), pole=(-0.3, -0.3, 1), grip=False)
    if copenhagen:
        hip = a.transforms['thigh_l'][0]
        knee = hip + point(0.02, 0.391, -0.021)
        ankle = knee + point(-0.35, 0.166, -0.129)
        a.place('thigh_l', hip, knee)
        a.place('calf_l', knee, ankle)
        rotation = turn('Z', -68) @ turn('Y', -55)
        for bone in ('foot_l', 'ball_l'):
            a.transforms[bone] = (ankle + rotation @ (a.rest[bone][0] - a.rest['foot_l'][0]), rotation)
        a.leg('r', extended_ankle(a, 'r', 0.024, 0.28), pole=(0, 0, -1), roll=-77)
        studio.bench(knee.y + 0.047, height=knee.z - 0.092, length=0.44)
        studio.surface(1.85, 0.67)
        return (4.6, -2.3, 1.6), 'Support the top knee on the bench and lift the lower leg free of the floor.'
    base = supported_ankle_height(a, 'r', 0.012, roll=-77)
    for side, elevation in [('r', base), ('l', base + 0.108)]:
        a.leg(side, extended_ankle(a, side, 0.017, elevation), pole=(0.1, 0, -1), roll=-77)
    studio.surface(1.91, 0.60)
    return (4.8, -1.4, 1.25), 'Stack the feet and lift your hips while supporting yourself on one forearm.'


def hanging(studio, name):
    a = studio.athlete
    hang = name == 'dead-hang'
    legs_up = name == 'hanging-leg-raise'
    assisted = name == 'assisted-pull-up'
    bar_z = 2.21
    a.torso(point(0, 0.08, 1.263 if hang or legs_up else 1.54), -3, head_pitch=-5)
    for side, sign in SIDES.items():
        ankle = point(sign * 0.117, -0.69 if legs_up else 0.35 if assisted else 0.23, 1.13 if legs_up else 0.98 if assisted else 0.49 if hang else 0.83)
        a.leg(side, ankle, pole=(0, -1, -0.2), pitch=-17 if legs_up else 22)
        a.arm(side, point(sign * (0.29 if assisted else 0.305), -0.040, bar_z), direction=(0, 0, 1), normal=(0, 1, 0), pole=(sign * 0.62, 0.63, -1))
    width = 0.565
    studio.rod((-width, -0.04, bar_z), (width, -0.04, bar_z), 0.021)
    for sign in (-1, 1):
        x = sign * width
        studio.box((x, -0.039, bar_z / 2), (0.075, 0.075, bar_z))
        studio.box((x, -0.027, 0.043), (0.171, 0.79, 0.081))
        studio.rod((sign * 0.217, -0.04, bar_z), (sign * 0.399, -0.04, bar_z), 0.025, studio.rubber)
    if assisted:
        studio.tower(-0.75, 0.14, 1.78)
        knees = [a.transforms[f'calf_{side}'][0] for side in SIDES]
        y = (knees[0].y + knees[1].y) / 2
        z = (knees[0].z + knees[1].z) / 2 - 0.066
        studio.box((0, y + 0.024, z), (0.40, 0.35, 0.080), studio.blue)
        studio.beam((-width, y + 0.024, z), (0, y + 0.024, z), 0.055)
        studio.box((-0.47, -0.13, 0.29), (0.20, 0.21, 0.063), studio.rubber)
        return FRONT, 'Kneel on the counterweighted pad and pull your chin up to the bar.'
    if hang:
        return FRONT, 'Hang with both hands on the bar and your feet clear of the floor.'
    if legs_up:
        return (4.2, -3.15, 1.73), 'From a hang, raise the legs toward parallel without swinging.'
    return FRONT, 'Pull your chin over the bar while keeping the legs quiet.'


def rows(studio, name):
    a = studio.athlete
    if name == 'barbell-row':
        a.torso(point(0, 0.205, 0.795), 59, head_pitch=-15)
        stance(a, width=0.146, toes=8)
        grip = a.local(0, -0.180, 0.220)
        for side, sign in SIDES.items():
            a.arm(side, grip + point(sign * 0.244, 0, 0), normal=(0, 1, 0), pole=(sign * 0.45, 1, 0.4))
        studio.bar(grip, radius=0.173)
        return SIDE, 'Hinge and pull the bar toward the lower chest without raising your torso.'
    if name == 'db-row':
        a.torso(point(0.03, 0.19, 0.809), 83, head_pitch=-16)
        a.leg('l', point(0.34, 0.29, 0.092), yaw=12, pole=(0.69, -0.70, 0))
        hip = a.transforms['thigh_r'][0]
        thigh = (a.rest['thigh_r'][1] - a.rest['thigh_r'][0]).length
        knee_z, knee_x = 0.562, -0.19
        knee = point(knee_x, hip.y + math.sqrt(thigh**2 - (knee_z - hip.z)**2 - (knee_x - hip.x)**2), knee_z)
        shin = (a.rest['calf_r'][1] - a.rest['calf_r'][0]).length
        ankle = knee + point(0, 1, 0.07).normalized() * shin
        a.place('thigh_r', hip, knee)
        a.place('calf_r', knee, ankle)
        rotation = turn('X', 49)
        for bone in ('foot_r', 'ball_r'):
            a.transforms[bone] = (ankle + rotation @ (a.rest[bone][0] - a.rest['foot_r'][0]), rotation)
        a.arm('r', point(-0.203, -0.54, 0.553), direction=(0, -1, 0), normal=(0, 0, -1), grip=False)
        grip = a.arm('l', point(0.258, -0.066, 0.635), normal=(-1, 0, 0), pole=(0.46, 0.9, 0.39))
        studio.dumbbell(grip, (0, 1, 0), 1.13)
        bench = studio.bench(0, height=0.468, length=1.30)
        bench.location.x = -0.19
        for prop in studio.props[1:]:
            if prop != bench and prop.name.startswith('Cube') and abs(prop.location.x) < 0.01:
                prop.location.x -= 0.19
        return (4.6, -2.15, 1.98), 'Support one hand and knee on the bench, then pull the dumbbell toward your hip.'
    if name == 'chest-supported-row':
        a.torso(point(0, 0.24, 0.66), 57, head_pitch=-17)
        stance(a, width=0.22, y=0.77)
        studio.bench(-0.006, height=0.66, angle=-33, length=0.89)
        for side, sign in SIDES.items():
            grip = a.arm(side, point(sign * 0.264, -0.062, 0.595), normal=(-sign, 0, 0), pole=(sign * 0.30, 0.85, 0.55))
            studio.dumbbell(grip, (0, 1, 0), 0.88)
        return SIDE, 'Keep your chest on the incline pad and pull the dumbbells beside your ribs.'

    if name == 'lat-pulldown':
        a.torso(point(0, 0.10, 0.58), -12)
        stance(a, width=0.165, y=-0.39)
        seat(studio, 0.45, y=0.09, back=False)
        studio.tower(-0.40, -0.53, 1.97)
        studio.beam((-0.40, -0.53, 1.94), (0, -0.19, 1.94), 0.059)
        studio.rod((-0.252, -0.23, 0.618), (0.25, -0.23, 0.618), 0.061, studio.blue)
        studio.beam((-0.27, -0.23, 0.62), (-0.40, -0.53, 0.62), 0.048)
        grip_y, grip_z = -0.046, 1.073
        studio.rod((-0.361, grip_y, grip_z), (0.361, grip_y, grip_z), 0.014)
        for side, sign in SIDES.items():
            a.arm(side, point(sign * 0.35, grip_y, grip_z), direction=(0, 0.06, 1), normal=(0, -1, 0), pole=(sign * 0.88, 0.10, -0.60))
            studio.rod((sign * 0.284, grip_y, grip_z), (sign * 0.361, grip_y, grip_z), 0.021, studio.rubber)
            studio.rod((sign * 0.353, grip_y, grip_z), (sign * 0.46, grip_y + 0.012, grip_z - 0.047), 0.020, studio.rubber)
        studio.cable((0, -0.19, 1.934), (0, grip_y, grip_z))
        return (4.1, -3.7, 1.4), 'Anchor your thighs under the pad and pull the bar toward the upper chest.'

    # Low-cable row with the feet supported on the footplates.
    a.torso(point(0, 0.22, 0.405), -4)
    studio.bench(0.24, height=0.278, length=0.43)
    studio.tower(-0.09, -0.98, 0.87)
    for side, sign in SIDES.items():
        a.leg(side, point(sign * 0.15, -0.45, 0.222), pole=(0.05, -0.25, 1), pitch=-40)
        studio.box((sign * 0.154, -0.563, 0.23), (0.163, 0.055, 0.235), studio.rubber, angle=43)
        hand = a.arm(side, point(sign * 0.10, -0.015, 0.61), direction=(0, -1, 0), normal=(0, 0, -1), pole=(sign * 0.14, 1, -0.5))
        studio.rod(hand + point(0, 0, -0.057), hand + point(0, 0, 0.062), 0.018, studio.rubber)
        studio.rod(hand + point(0, 0, 0.055), (0, -0.118, 0.64), 0.012)
    studio.cable((0, -0.833, 0.31), (0, -0.118, 0.64))
    studio.beam((0, 0.38, 0.086), (0, -1.00, 0.086), 0.075)
    return SIDE, 'Brace your feet and bring the handle toward your lower ribs without rocking back.'


def shoulder_work(studio, name):
    a = studio.athlete
    if name == 'side-lying-external-rotation':
        a.torso(point(0, -0.02, 0.226), -90, roll=90)
        supported = supported_ankle_height(a, 'l', 0.012, yaw=72, roll=83)
        for side, elevation in [('l', supported), ('r', supported + 0.105)]:
            a.leg(side, point(0.17, -0.65, elevation), pole=(1, 0, -0.04), yaw=72, roll=83)
        a.arm('l', point(-0.393, 0.60, 0.067), direction=(-0.44, 0.9, 0), normal=(0, 0, -1), pole=(-1, 0.2, 0), grip=False)
        hand = a.arm('r', point(0.009, 0.186, 0.586), direction=(0.08, 0.05, 1), normal=(0, 1, 0), pole=(0.13, -1, -0.45))
        studio.dumbbell(hand, (1, 0, 0), 0.58)
        studio.box((0, 0.65, 0.074), (0.26, 0.30, 0.124), studio.blue, bevel=0.027)
        studio.surface(1.76, 0.67)
        return (6.1, -1.1, 1.25), 'Stack your hips, keep the top elbow against your ribs and rotate the light weight up.'

    if name == 'prone-y-raise':
        a.torso(point(0, 0.24, 0.66), 58, head_pitch=-15)
        stance(a, width=0.20, y=0.77, toes=7)
        studio.bench(-0.014, height=0.66, angle=-32, length=0.98)
        for side, sign in SIDES.items():
            hand = a.arm(side, point(sign * 0.487, -0.537, 1.126), direction=(sign * 0.49, -0.75, 0.18), normal=(-sign, -0.62, 0.27), pole=(sign * 0.47, 0.14, -1))
            studio.dumbbell(hand, (0.7, sign * 0.68, 0), 0.54)
        return (2.15, -5.3, 2.35), 'Keep your chest on the bench and reach both arms diagonally forward into a Y.'

    bent = name == 'rear-delt-fly'
    a.torso(point(0, 0.20 if bent else 0.019, 0.81 if bent else 0.88), 63 if bent else 0, head_pitch=-15 if bent else 0)
    stance(a, width=0.145, toes=6)
    if name == 'band-pull-apart':
        y, z = -0.27, 1.258
        band(studio, (-0.49, y, z), (0.49, y, z), 0.049)
        for side, sign in SIDES.items():
            a.arm(side, point(sign * 0.49, y, z), direction=(sign * 0.72, -0.69, 0), normal=(0, 0, -1), pole=(sign * 0.18, 0.32, -1))
        return FRONT, 'Hold the band at chest height and pull it apart without shrugging.'
    if name == 'cable-external-rotation':
        studio.tower(-0.83, -0.06, 1.40)
        grip = a.arm('l', point(0.395, -0.213, 1.080), direction=(0.63, -0.76, 0), normal=(0, 0, -1), pole=(-0.09, 0.66, -1))
        a.arm('r', point(-0.24, 0.016, 0.82), grip=False, normal=(1, 0, 0))
        studio.rod(grip - point(0, 0, 0.06), grip + point(0, 0, 0.058), 0.017, studio.rubber)
        studio.cable((-0.70, -0.102, 1.073), grip)
        return (2.3, -5, 1.65), 'Keep the working elbow tucked while the forearm rotates away from the cable.'
    for side, sign in SIDES.items():
        hand = a.arm(side, point(sign * (0.697 if bent else 0.704), -0.219 if bent else -0.034, 1.016 if bent else 1.306), direction=(sign, -0.18, 0.02), normal=(0, 0, -1), pole=(sign * 0.08, 0.07, -1.0))
        studio.dumbbell(hand, (0, 1, 0), 0.77)
    if bent:
        return (1.2, -5.7, 2.9), 'Hinge and lift both weights out to the sides with the elbows softly bent.'
    return FRONT, 'Raise the weights to about shoulder height with softly bent elbows.'


def cables(studio, name, phase='main'):
    a = studio.athlete
    a.torso(point(0, 0.052, 0.878), 7 if name == 'triceps-pushdown' else 0)
    stance(a, width=0.16, y=-0.03)
    if name == 'pallof-press':
        studio.tower(-0.96, -0.30, 1.64)
        setup = phase == 'alternate'
        grip = point(0, -0.158 if setup else -0.483, 1.248)
        for side, sign in SIDES.items():
            a.arm(side, grip + point(sign * 0.036, 0, 0), direction=(0, -1, 0), normal=(-sign, 0, -0.1), pole=(sign * 0.75, 0, -1))
        studio.rod(grip - point(0, 0, 0.06), grip + point(0, 0, 0.062), 0.021, studio.rubber)
        anchor = point(-0.83, -0.30, 1.249)
        studio.cable(anchor, grip)
        caption = (
            'Stand side-on to the pulley and hold the handle against the center of your chest with both hands.'
            if setup else
            'Press the handle straight forward. Keep your shoulders and hips square as the cable pulls sideways.'
        )
        return (2.44, -5.5, 1.4), caption
    if name == 'cable-fly':
        for side, sign in SIDES.items():
            studio.tower(sign * 0.96, 0.265, 1.68)
            hand = a.arm(side, point(sign * 0.112, -0.431, 1.236), direction=(0, -0.97, 0.1), normal=(-sign, 0, 0), pole=(sign * 1, 0.30, -0.25))
            studio.rod(hand - point(0, 0, 0.060), hand + point(0, 0, 0.06), 0.018, studio.rubber)
            studio.cable((sign * 0.83, 0.23, 1.38), hand)
        return (2.7, -5.4, 1.4), 'Bring the handles together in a wide arc with the elbows softly bent.'
    face = name == 'face-pull'
    anchor = point(0, -0.92, 1.61 if face else 1.65)
    studio.tower(0, -1.05, 1.88)
    y, z = (-0.158, 1.51) if face else (-0.143, 0.827)
    junction = point(0, -0.326 if face else -0.267, 1.497 if face else 1.16)
    studio.cable(anchor, junction)
    for side, sign in SIDES.items():
        hand = a.arm(side, point(sign * (0.253 if face else 0.148), y, z), direction=(0, 0.21, 1) if face else (0, -0.24, -1), normal=(0, -1, 0) if face else (-sign, -0.08, 0), pole=(sign * 0.94, 0.14, -0.25) if face else (sign * 0.11, 0.85, 0.13))
        studio.rod(junction, hand, 0.014, studio.rubber)
        studio.rod(hand, hand + point(0, 0, -0.046), 0.023, studio.rubber)
    return (4.9, -2.35, 1.42), 'Pull the rope toward your face with high elbows and hands beside your head.' if face else 'Keep the upper arms by your sides as you straighten your elbows.'


def elbow_work(studio, name):
    a = studio.athlete
    skull = name == 'skull-crusher'
    overhead = name == 'overhead-triceps-extension'
    if skull:
        a.torso(point(0, -0.08, 0.57), -88)
        stance(a, width=0.19, y=-0.37)
        studio.bench(0.25, height=0.444)
        grip = point(0, 0.571, 0.745)
        for side, sign in SIDES.items():
            a.arm(side, grip + point(sign * 0.153, 0, 0), direction=(0, 0.8, -0.6), normal=(0, -0.6, -0.8), pole=(sign * 0.21, -0.19, 1))
        studio.bar(grip + point(0, 0.05, 0), radius=0.098, width=1.40, ez=True)
        return (3.65, -2.9, 2.26), 'Keep the upper arms angled up as you bend the elbows and lower toward your forehead.'
    if overhead:
        a.torso(point(0, 0.01, 0.852), 10)
        a.leg('l', point(0.145, -0.224, 0.092), yaw=8)
        a.leg('r', point(-0.145, 0.230, 0.092), yaw=-8)
        studio.tower(0, 0.71, 1.56)
        junction = point(0, 0.26, 1.443)
        studio.cable((0, 0.57, 0.33), junction)
        for side, sign in SIDES.items():
            handle = a.arm(side, point(sign * 0.125, 0.085, 1.536), direction=(0, 0.16, -1), normal=(-sign, -0.04, 0), pole=(sign * 0.26, -0.65, 1))
            studio.rod(junction, handle, 0.015, studio.rubber)
            studio.rod(handle, handle + point(sign * 0.017, -0.027, 0.014), 0.024, studio.rubber)
        return (5.6, -1.55, 1.55), 'Face away from a low cable and extend your elbows without moving your upper arms.'

    wrist = name.startswith('wrist-')
    reverse = name == 'reverse-curl'
    hammer = name == 'hammer-curl'
    a.torso(point(0, 0.035, 0.576 if wrist else 0.884), 23 if wrist else 0)
    stance(a, width=0.17 if wrist else 0.14, y=-0.42 if wrist else -0.03)
    if wrist:
        seat(studio, 0.446, y=0.105, back=False)
        studio.box((0, -0.279, 0.540), (0.43, 0.336, 0.064), studio.blue)
        studio.beam((0, -0.279, 0.05), (0, -0.279, 0.51), 0.056)
        studio.box((0, -0.279, 0.035), (0.51, 0.31, 0.07))
    grip_y, grip_z = (-0.465, 0.636) if wrist else (-0.257, 1.171)
    for side, sign in SIDES.items():
        palm = (0, -0.24, -1 if name == 'wrist-extension-slow' else 1) if wrist else (-sign, 0, 0) if hammer else (0, -1 if reverse else 1, 0)
        hand = a.arm(side, point(sign * (0.132 if wrist else 0.224), grip_y, grip_z), direction=(0, -0.74, 0.67) if wrist else (0, -0.282, 1), normal=palm, pole=(sign * 0.12, 0.46, -1))
        if not reverse:
            studio.dumbbell(hand, (0, 1, 0) if hammer else (1, 0, 0), 0.64 if wrist else 0.94)
    if reverse:
        studio.bar((0, grip_y + 0.043, grip_z), radius=0.113, width=1.40, ez=True)
    captions = {
        'db-curl': 'Turn your palms up as you curl and keep the upper arms near your sides.',
        'hammer-curl': 'Curl with the palms facing each other throughout the rep.',
        'reverse-curl': 'Keep your knuckles up with an overhand grip on the EZ bar.',
        'wrist-flexion-slow': 'Support your forearms palm-up and lift the dumbbells by bending the wrists.',
        'wrist-extension-slow': 'Support your forearms palm-down and lift the backs of your hands.',
    }
    return (3.5, -4.1, 1.8), captions[name]


def rollout(studio, _):
    a = studio.athlete
    a.torso(point(0, 0.19, 0.354), 75, head_pitch=-6)
    for side, sign in SIDES.items():
        knee = point(sign * 0.131, 0.454, 0.071)
        ankle = knee + point(0, 0.359, 0.19)
        a.place(f'thigh_{side}', a.transforms[f'thigh_{side}'][0], knee)
        a.place(f'calf_{side}', knee, ankle)
        rotation = turn('X', 103)
        for bone in (f'foot_{side}', f'ball_{side}'):
            a.transforms[bone] = (ankle + rotation @ (a.rest[bone][0] - a.rest[f'foot_{side}'][0]), rotation)
        a.arm(side, point(sign * 0.159, -0.66, 0.137), direction=(0, -0.44, -1), normal=(0, 1, 0), pole=(sign * 0.18, 0.30, 0.3))
    studio.surface(2.05, 0.68)
    studio.rod((-0.242, -0.66, 0.137), (0.242, -0.66, 0.137), 0.019)
    studio.rod((-0.055, -0.66, 0.137), (0.055, -0.66, 0.137), 0.124, studio.rubber, 48)
    for sign in (-1, 1):
        studio.rod((sign * 0.055, -0.66, 0.137), (sign * 0.062, -0.66, 0.137), 0.092, studio.blue)
        studio.rod((sign * 0.07, -0.66, 0.137), (sign * 0.238, -0.66, 0.137), 0.025, studio.rubber)
    return PROFILE, 'Roll the wheel away from the knees only as far as you can keep your back steady.'


def carries(studio, name):
    a = studio.athlete
    pinch = name == 'plate-pinch'
    a.torso(point(0, 0.02, 0.869 if pinch else 0.844), 0)
    if pinch:
        stance(a, width=0.146, toes=8)
    else:
        a.leg('l', point(0.154, -0.236, 0.092), yaw=6)
        toe_height = supported_ankle_height(a, 'r', pitch=25, yaw=-8)
        a.leg('r', point(-0.142, 0.296, toe_height), pitch=25, yaw=-8)
    hands = at_sides(a, width=0.255 if pinch else 0.235, y=-0.064, z=0.78)
    if pinch:
        for side, sign in SIDES.items():
            center = hands[side] - point(0, 0, 0.096)
            studio.rod(center - point(0.02, 0, 0), center + point(0.02, 0, 0), 0.114, studio.rubber)
            studio.rod(center + point(sign * 0.021, 0, 0), center + point(sign * 0.035, 0, 0), 0.098, studio.blue)
        return SIDE, 'Pinch the top edge of the plates between your thumb and fingers.'
    if name == 'suitcase-carry':
        studio.dumbbell(hands['l'], (0, 1, 0), 1.23)
        a.arm('r', point(-0.223, -0.088, 0.796), normal=(1, 0, 0), grip=False)
        return FRONT, 'Carry the weight on one side while keeping your shoulders level.'
    straight_dumbbells(studio, hands, 1.23)
    return FRONT, 'Walk tall with a weight in each hand and take short, controlled steps.'
