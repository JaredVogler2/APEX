"""Blender studio for the original APEX movement illustrations."""

import gzip
import json
import math

import bpy
import numpy as np
from mathutils import Matrix, Vector


def point(x, y, z):
    return Vector((x, y, z))


def turn(axis, degrees):
    return Matrix.Rotation(math.radians(degrees), 3, axis)


def basis(direction, normal):
    forward = direction.normalized()
    up = (normal - forward * normal.dot(forward)).normalized()
    return Matrix((forward, up, forward.cross(up))).transposed()


def joint(anchor, end, pole, length_a, length_b):
    """An elbow or knee at the intersection of two fixed limb lengths."""
    axis = (end - anchor).normalized()
    length = max(abs(length_a - length_b) + 0.001, min((end - anchor).length, length_a + length_b - 0.001))
    along = (length_a**2 - length_b**2 + length**2) / (2 * length)
    across = math.sqrt(max(0, length_a**2 - along**2))
    bend = pole - axis * pole.dot(axis)
    if bend.length < 0.01:
        bend = axis.orthogonal()
    return anchor + axis * along + bend.normalized() * across, anchor + axis * length


def material(name, hex_color, roughness=0.42, metallic=0, weave=0):
    def linear(value):
        value /= 255
        return value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4

    color = (*[linear(int(hex_color[i:i + 2], 16)) for i in (0, 2, 4)], 1)
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = color
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    shader = nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = color
    shader.inputs['Roughness'].default_value = roughness
    shader.inputs['Metallic'].default_value = metallic
    if weave:
        coords = nodes.new('ShaderNodeTexCoord')
        noise = nodes.new('ShaderNodeTexNoise')
        noise.inputs['Scale'].default_value = 235
        bump = nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value = weave
        bump.inputs['Distance'].default_value = 0.0012
        mat.node_tree.links.new(coords.outputs['Object'], noise.inputs['Vector'])
        mat.node_tree.links.new(noise.outputs['Fac'], bump.inputs['Height'])
        mat.node_tree.links.new(bump.outputs['Normal'], shader.inputs['Normal'])
    return mat


def athlete_material(skin_color):
    skin = material('Athlete surface', skin_color, 0.54, weave=0.08)
    nodes = skin.node_tree.nodes
    links = skin.node_tree.links
    shader = nodes.get('Principled BSDF')
    position = nodes.new('ShaderNodeAttribute')
    position.attribute_name = 'rest_position'
    axes = nodes.new('ShaderNodeSeparateXYZ')
    links.new(position.outputs['Vector'], axes.inputs[0])

    def set_input(node, index, value):
        if isinstance(value, (float, tuple)):
            node.inputs[index].default_value = value
        else:
            links.new(value, node.inputs[index])

    def math_node(operation, left, right=0.0):
        node = nodes.new('ShaderNodeMath')
        node.operation = operation
        set_input(node, 0, left)
        set_input(node, 1, right)
        return node.outputs[0]

    def taper(value, low, high):
        node = nodes.new('ShaderNodeMapRange')
        node.interpolation_type = 'SMOOTHSTEP'
        set_input(node, 0, value)
        node.inputs[1].default_value = low
        node.inputs[2].default_value = high
        return node.outputs[0]

    def paint(mask, background, foreground):
        node = nodes.new('ShaderNodeMixRGB')
        set_input(node, 0, mask)
        set_input(node, 1, background)
        set_input(node, 2, foreground)
        return node.outputs[0]

    x = math_node('ABSOLUTE', axes.outputs['X'])
    y, z = axes.outputs['Y'], axes.outputs['Z']
    collar = math_node('MULTIPLY', taper(x, 0.04, 0.125), -0.049)
    neckline = taper(math_node('ADD', z, collar), 0.511, 0.516)
    side = math_node('MULTIPLY', taper(z, 0.33, 0.47), 0.025)
    tank_edge = taper(math_node('ADD', x, side), 0.179, 0.186)
    tank_top = math_node('SUBTRACT', 1.0, math_node('MAXIMUM', neckline, tank_edge))
    shirt = math_node('MULTIPLY', tank_top, taper(z, 0.089, 0.103))
    shorts = math_node('MINIMUM', taper(z, -0.217, -0.212), math_node('SUBTRACT', 1.0, taper(z, 0.103, 0.111)))
    shorts = math_node('MULTIPLY', shorts, math_node('SUBTRACT', 1.0, taper(x, 0.235, 0.267)))
    hair_front = math_node('MULTIPLY', taper(math_node('ADD', z, math_node('MULTIPLY', y, 0.36)), 0.748, 0.755), taper(z, 0.685, 0.725))
    hair = math_node('MAXIMUM', hair_front, taper(z, 0.807, 0.819))
    grain = nodes.new('ShaderNodeTexNoise')
    grain.inputs['Scale'].default_value = 67
    links.new(position.outputs['Vector'], grain.inputs['Vector'])
    warm = tuple(channel * gain for channel, gain in zip(skin.diffuse_color[:], (1.10, 0.94, 0.89, 1)))
    color = paint(grain.outputs['Fac'], skin.diffuse_color[:], warm)
    color = paint(shirt, color, (0.018, 0.080, 0.084, 1))
    color = paint(shorts, color, (0.024, 0.029, 0.035, 1))
    color = paint(hair, color, (0.016, 0.013, 0.013, 1))
    sock = math_node('SUBTRACT', 1.0, taper(z, -0.755, -0.751))
    color = paint(sock, color, (0.018, 0.027, 0.047, 1))
    links.new(color, shader.inputs['Base Color'])
    rough = math_node('MAXIMUM', math_node('MULTIPLY', math_node('MAXIMUM', shirt, shorts), 0.69), math_node('MULTIPLY', hair, 0.77))
    links.new(math_node('MAXIMUM', rough, 0.54), shader.inputs['Roughness'])
    shader.inputs['Subsurface Weight'].default_value = 0.035
    return skin


def shape_athletic_surface(vertices, target):
    # Volume changes belong to the body surface. The IK skeleton, soles and grip
    # landmarks keep their measured positions across every exercise recipe.
    with gzip.open(target, 'rt') as stream:
        for line in stream:
            row = line.split()
            if not row or row[0].startswith('#'):
                continue
            index = int(row[0])
            if index >= len(vertices):
                continue
            x, _, z = vertices[index]
            strength = 0.88 * min(max((z + 0.76) / 0.15, 0), 1)
            strength *= min(max((0.48 - abs(x)) / 0.12, 0), 1)
            dx, dz, depth = map(float, row[1:4])
            vertices[index] += np.array((dx, -depth, dz)) * (strength / 10)


class Athlete:
    def __init__(self, directory, skin_color='99715C'):
        source = json.loads((directory / 'rig.json').read_text())
        self.rest = {
            name: tuple(Vector(item[end]['default_position']) for end in ('head', 'tail'))
            for name, item in source.items()
        }
        self.parent = {name: item['parent'] for name, item in source.items()}
        self.hips = (self.rest['thigh_l'][0] + self.rest['thigh_r'][0]) / 2
        self.transforms = {}
        vertices, faces = [], []
        group = ''
        for line in (directory / 'base.obj').read_text().splitlines():
            if line.startswith('v '):
                x, z, y = map(float, line.split()[1:4])
                vertices.append((x / 10, -y / 10, z / 10))
            elif line.startswith('g '):
                group = line.split()[1]
            elif group == 'body' and line.startswith('f '):
                faces.append(tuple(int(token.split('/')[0]) - 1 for token in line.split()[1:]))

        self.vertices = np.array(vertices[:max(max(face) for face in faces) + 1])
        shape = directory / 'athletic-build.target.gz'
        if shape.is_file():
            shape_athletic_surface(self.vertices, shape)
        total = np.zeros(len(self.vertices))
        data = json.loads((directory / 'weights.json').read_text())['weights']
        self.weights = {}
        for name, items in data.items():
            visible = [(index, weight) for index, weight in items if index < len(self.vertices)]
            if visible:
                indices = np.array([index for index, _ in visible], dtype=int)
                weights = np.array([weight for _, weight in visible])
                self.weights[name] = (indices, weights)
                total[indices] += weights
        self.unweighted = total == 0
        self.normalization = np.where(self.unweighted, 1, total)[:, None]

        mesh = bpy.data.meshes.new('Athlete surface')
        mesh.from_pydata(self.vertices.tolist(), [], faces)
        self.model = bpy.data.objects.new('APEX training athlete', mesh)
        bpy.context.collection.objects.link(self.model)
        mesh.materials.append(athlete_material(skin_color))
        rest_position = mesh.attributes.new('rest_position', 'FLOAT_VECTOR', 'POINT')
        rest_position.data.foreach_set('vector', self.vertices.ravel())
        for face in mesh.polygons:
            face.use_smooth = True
        mesh.update()
        smooth = self.model.modifiers.new('Smooth surface', 'SUBSURF')
        smooth.levels = 1
        smooth.render_levels = 1
        self.shoes = self.trainers()

    def trainers(self):
        outline = [(-0.047, 0.058), (-0.055, 0.021), (-0.053, -0.044), (-0.059, -0.127), (-0.054, -0.200), (-0.030, -0.232), (0.018, -0.234), (0.055, -0.210), (0.067, -0.160), (0.060, -0.104), (0.046, -0.030), (0.050, 0.034), (0.036, 0.061)]
        levels = [(-0.090, 0.87), (-0.087, 0.98), (-0.075, 1.0), (-0.070, 0.97), (-0.005, 0.88)]
        upper = material('Trainer mesh', '273449', 0.62, weave=0.19)
        sole = material('Trainer sole', 'cbd4dd', 0.62)
        trim = material('Trainer trim', '456583', 0.53)
        shoes = {}
        for side, sign in (('l', 1), ('r', -1)):
            vertices = [
                (x * width * sign, y, z - (0.049 * max(0, (-y - 0.029) / 0.20) if level == 4 else 0))
                for level, (z, width) in enumerate(levels) for x, y in outline
            ]
            n = len(outline)
            faces = [tuple(reversed(range(n)))]
            for level in range(len(levels) - 1):
                start = level * n
                faces.extend((start + i, start + (i + 1) % n, start + n + (i + 1) % n, start + n + i) for i in range(n))
            faces.append(tuple(range((len(levels) - 1) * n, len(levels) * n)))
            if sign < 0:
                faces = [tuple(reversed(face)) for face in faces]
            mesh = bpy.data.meshes.new(f'Trainer {side}')
            mesh.from_pydata(vertices, [], faces)
            for mat in (upper, sole, trim):
                mesh.materials.append(mat)
            for face in mesh.polygons:
                face.material_index = 1 if face.index < 2 * n + 1 else 2 if face.index < 3 * n + 1 else 0
                face.use_smooth = face.index not in (0, len(faces) - 1)
            shoe = bpy.data.objects.new(f'Training shoe {side}', mesh)
            bpy.context.collection.objects.link(shoe)
            modifier = shoe.modifiers.new('Shoe seams', 'BEVEL')
            modifier.width = 0.004
            modifier.segments = 3
            shoes[side] = shoe
        return shoes

    def torso(self, hips, pitch=0, roll=0, yaw=0, head_pitch=0):
        self.origin = hips
        self.rotation = turn('Z', yaw) @ turn('X', pitch) @ turn('Z', roll)
        self.unreached = []
        self.transforms = {name: (self.at(head), self.rotation) for name, (head, _) in self.rest.items()}
        if head_pitch:
            head, rotation = self.transforms['head']
            self.transforms['head'] = (head, rotation @ turn('X', head_pitch))

    def at(self, rest_position):
        return self.origin + self.rotation @ (rest_position - self.hips)

    def local(self, x, y, z):
        return self.origin + self.rotation @ point(x, y, z)

    def place(self, name, head, end, normal=None, rest_normal=None):
        rest_head, rest_end = self.rest[name]
        if normal is None:
            original = self.rotation @ (rest_end - rest_head)
            rotation = original.rotation_difference(end - head).to_matrix() @ self.rotation
        else:
            rotation = basis(end - head, normal) @ basis(rest_end - rest_head, rest_normal).transposed()
        self.transforms[name] = (head, rotation)

    def pair(self, upper, lower, end, pole):
        start = self.transforms[upper][0]
        a = (self.rest[upper][1] - self.rest[upper][0]).length
        b = (self.rest[lower][1] - self.rest[lower][0]).length
        middle, reached = joint(start, end, pole, a, b)
        if (reached - end).length > 0.018:
            self.unreached.append(f'{lower} {(reached - end).length:.3f} m')
        self.place(upper, start, middle)
        self.place(lower, middle, reached)
        return reached

    def leg(self, side, ankle, *, pole=(0, -1, 0), pitch=0, yaw=0, roll=0):
        ankle = self.pair(f'thigh_{side}', f'calf_{side}', ankle, Vector(pole))
        rotation = turn('Z', yaw) @ turn('Y', roll) @ turn('X', pitch)
        for name in (f'foot_{side}', f'ball_{side}'):
            at = ankle + rotation @ (self.rest[name][0] - self.rest[f'foot_{side}'][0])
            self.transforms[name] = (at, rotation)
        return ankle

    def arm(self, side, handle, *, direction=(0, 0, -1), normal=(0, -1, 0), pole=(0, 0.2, -1), grip=True):
        direction = Vector(direction).normalized()
        normal = (Vector(normal) - direction * direction.dot(Vector(normal))).normalized()
        offset = direction * (0.064 if grip else 0.055) + (normal * 0.010 if grip else point(0, 0, 0))
        wrist = self.pair(f'upperarm_{side}', f'lowerarm_{side}', handle - offset, Vector(pole))
        hand = f'hand_{side}'
        rest_wrist, _ = self.rest[hand]
        index = self.rest[f'index_01_{side}'][0]
        pinky = self.rest[f'pinky_01_{side}'][0]
        rest_direction = (index + pinky) / 2 - rest_wrist
        rest_normal = rest_direction.cross(index - pinky) * (1 if side == 'l' else -1)
        rotation = basis(direction, normal) @ basis(rest_direction, rest_normal).transposed()
        self.transforms[hand] = (wrist, rotation)
        palm_normal = rotation @ rest_normal.normalized()
        for finger in ('index', 'middle', 'ring', 'pinky', 'thumb'):
            for index in range(1, 4):
                bone = f'{finger}_{index:02d}_{side}'
                parent = self.parent[bone]
                local, prev = self.transforms[parent]
                head, tail = self.rest[bone]
                location = local + prev @ (head - self.rest[parent][0])
                turn_axis = (prev @ (tail - head)).cross(palm_normal)
                angle = (35 if finger == 'thumb' else (64 if index == 1 else 64)) if grip else 0
                rotation2 = Matrix.Rotation(math.radians(angle), 3, turn_axis.normalized()) @ prev if angle and turn_axis.length > 0.0001 else prev
                self.transforms[bone] = (location, rotation2)
        return wrist + offset

    def update(self):
        out = np.zeros_like(self.vertices)
        for name, (indices, values) in self.weights.items():
            center, rotation = self.transforms[name]
            rest = np.array(self.rest[name][0])
            points = (self.vertices[indices] - rest) @ np.array(rotation).T + np.array(center)
            out[indices] += points * values[:, None]
        out[self.unweighted] = self.vertices[self.unweighted]
        out /= self.normalization
        self.model.data.vertices.foreach_set('co', out.ravel())
        self.model.data.update()
        for side, shoe in self.shoes.items():
            center, rotation = self.transforms[f'foot_{side}']
            shoe.location = center
            shoe.rotation_euler = rotation.to_euler()
        return out


class Studio:
    def __init__(self, directory, resolution, samples, engine, alignment=False, denoise=False):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        self.scene = bpy.context.scene
        self.scene.render.engine = 'BLENDER_EEVEE_NEXT' if engine == 'eevee' else 'CYCLES'
        self.scene.eevee.taa_render_samples = samples
        self.scene.cycles.samples = samples
        self.scene.cycles.use_denoising = denoise
        self.scene.cycles.max_bounces = 3
        self.scene.cycles.diffuse_bounces = 1
        self.scene.cycles.glossy_bounces = 2
        self.scene.cycles.use_light_tree = False
        self.scene.render.threads_mode = 'FIXED'
        self.scene.render.threads = 2
        self.scene.render.resolution_x, self.scene.render.resolution_y = resolution
        self.scene.render.resolution_percentage = 100
        self.scene.render.image_settings.file_format = 'PNG'
        self.scene.view_settings.view_transform = 'AgX'
        self.scene.view_settings.look = 'AgX - Medium High Contrast'
        self.scene.view_settings.exposure = 0.23
        self.scene.world = bpy.data.worlds.new('Studio fill')
        self.scene.world.use_nodes = True
        self.scene.world.node_tree.nodes['Background'].inputs[0].default_value = (0.72, 0.82, 1, 1)
        self.scene.world.node_tree.nodes['Background'].inputs[1].default_value = 0.27
        self.steel = material('Powder-coated steel', '343d45', 0.37, 0.44, weave=0.16)
        self.metal = material('Brushed steel', 'b1bbc1', 0.28, 0.72, weave=0.09)
        self.rubber = material('Rubber', '24292d', 0.66, weave=0.26)
        self.blue = material('Slate equipment pads', '344853', 0.60, weave=0.22)
        self.accent = material('Adjustment hardware and bands', '4fb5ab', 0.39)
        self.plate_collar = material('Plate collars', '697377', 0.33, 0.66)
        self.bar_grip = material('Knurled shaft', '97a3a6', 0.43, 0.65, weave=0.25)
        self.wood = material('Laminated platform', 'c3aa88', 0.52)
        self.wall = material('Studio floor', '222d35' if alignment else '303a43', 0.76, weave=0.26)
        self.props = []
        self.box((0, 0, -0.035), (200, 200, 0.067), self.wall, bevel=0)
        self.props.clear()
        self.athlete = Athlete(directory, skin_color='c8dce1' if alignment else 'a77a62')
        self.lights = [
            self.area('Key', (1.9, -2.6, 3.9), 830, 2.25, (1, 0.91, 0.82)),
            self.area('Fill', (-3.2, -0.9, 2.9), 245, 3.50, (0.77, 0.87, 1)),
            self.area('Rim', (-0.5, 2.9, 3.6), 790, 2.65, (0.88, 0.94, 1)),
        ]
        camera_data = bpy.data.cameras.new('Orthographic view')
        camera_data.type = 'ORTHO'
        self.camera = bpy.data.objects.new('Camera', camera_data)
        bpy.context.collection.objects.link(self.camera)
        self.scene.camera = self.camera

    def area(self, name, at, power, size, color):
        lamp = bpy.data.lights.new(name, 'AREA')
        lamp.energy, lamp.shape, lamp.size, lamp.color = power, 'DISK', size, color
        obj = bpy.data.objects.new(name, lamp)
        bpy.context.collection.objects.link(obj)
        obj.location = at
        obj.rotation_euler = (point(0, 0, 0.7) - obj.location).to_track_quat('-Z', 'Y').to_euler()
        return obj

    def register(self, mat):
        obj = bpy.context.object
        obj.data.materials.append(mat)
        self.props.append(obj)
        return obj

    def box(self, position, size, mat=None, *, angle=0, bevel=0.013):
        bpy.ops.mesh.primitive_cube_add(size=1, location=position)
        obj = self.register(mat or self.steel)
        obj.dimensions = size
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        obj.rotation_euler.x = math.radians(angle)
        if bevel:
            modifier = obj.modifiers.new('Rounded edges', 'BEVEL')
            modifier.width, modifier.segments = bevel, 3
            obj.modifiers.new('Face normals', 'WEIGHTED_NORMAL')
        return obj

    def rod(self, first, last, radius=0.016, mat=None, sides=32):
        start, end = Vector(first), Vector(last)
        direction = end - start
        if direction.length < 0.00001:
            return None
        bpy.ops.mesh.primitive_cylinder_add(vertices=sides, radius=radius, depth=direction.length, location=(start + end) / 2)
        obj = self.register(mat or self.metal)
        obj.rotation_euler = direction.to_track_quat('Z', 'Y').to_euler()
        for face in obj.data.polygons:
            face.use_smooth = len(face.vertices) == 4
        modifier = obj.modifiers.new('Edge radius', 'BEVEL')
        modifier.width, modifier.segments = min(0.006, radius * 0.20), 2
        return obj

    def beam(self, first, last, width=0.045, mat=None):
        start, end = Vector(first), Vector(last)
        direction = end - start
        obj = self.box((start + end) / 2, (width, width, direction.length), mat, bevel=0.004)
        obj.rotation_euler = direction.to_track_quat('Z', 'Y').to_euler()
        return obj

    def bar(self, at, *, radius=0.20, width=1.86, ez=False, axis=(1, 0, 0)):
        center, along = Vector(at), Vector(axis).normalized()
        if ez:
            points = [center + point(x, y, 0) for x, y in [(-0.70, 0), (-0.32, 0), (-0.18, -0.052), (0, 0.015), (0.18, -0.052), (0.32, 0), (0.70, 0)]]
            for a, b in zip(points, points[1:]):
                self.rod(a, b, 0.017)
        else:
            self.rod(center - along * width / 2, center + along * width / 2, 0.015)
            for inner, outer in [(-0.36, -0.20), (0.20, 0.36)]:
                self.rod(center + along * width * inner, center + along * width * outer, 0.0153, self.bar_grip)
        for sign in (-1, 1):
            middle = center + along * ((width / 2 - 0.16) * sign)
            self.rod(middle - along * 0.04, middle + along * 0.04, radius, self.rubber, 64)
            self.rod(middle + along * 0.039 * sign, middle + along * 0.043 * sign, radius * 0.83, self.blue, 64)
            self.rod(middle + along * 0.043 * sign, middle + along * 0.047 * sign, min(radius * 0.27, 0.048), self.plate_collar)
            self.rod(middle - along * 0.09, middle + along * 0.115, 0.026)

    def dumbbell(self, at, axis=(1, 0, 0), size=1):
        center, along = Vector(at), Vector(axis).normalized()
        self.rod(center - along * 0.14 * size, center + along * 0.14 * size, 0.015 * size)
        for sign in (-1, 1):
            middle = center + along * (0.087 * sign * size)
            self.rod(middle - along * 0.027 * size, middle + along * 0.027 * size, 0.064 * size, self.rubber, 6)
            self.rod(middle + along * 0.026 * sign * size, middle + along * 0.029 * sign * size, 0.047 * size, self.blue, 6)

    def bench(self, y=0.38, *, height=0.44, angle=0, length=1.11):
        back = self.box((0, y, height), (0.30, length, 0.075), self.blue, angle=angle)
        spread = min(0.30, length * 0.33)
        leg_offsets = []
        for offset in (-spread, spread):
            leg_y = y + offset * math.cos(math.radians(angle))
            leg_z = height + offset * math.sin(math.radians(angle))
            leg_offsets.append(leg_y)
            self.beam((0, leg_y, 0.03), (0, leg_y, leg_z - 0.04), 0.05)
            self.box((0, leg_y, 0.035), (0.43, 0.09, 0.07))
        self.beam((0, leg_offsets[0], 0.125), (0, leg_offsets[1], 0.125), 0.043)
        return back

    def rack(self, y, *, width=1.17, height=1.94, pin=None):
        for sign in (-1, 1):
            x = sign * width / 2
            self.box((x, y, height / 2), (0.067, 0.066, height))
            self.box((x, y - 0.27, 0.038), (0.14, 0.83, 0.075))
            for z in np.arange(0.42, height - 0.19, 0.075):
                self.rod((x, y - 0.035, z), (x, y - 0.032, z), 0.009, self.rubber, 12)
            if pin is not None:
                self.beam((x, y, pin), (x, y - 0.71, pin), 0.035, self.accent)
        self.beam((-width / 2, y, height - 0.045), (width / 2, y, height - 0.045), 0.06)

    def tower(self, x, y, height=1.89):
        self.box((x, y, height / 2), (0.23, 0.25, height), self.steel)
        self.box((x, y - 0.019, 0.15), (0.25, 0.31, 0.21), self.rubber)
        self.box((x, y, 0.043), (0.46, 0.70, 0.086))
        for z in np.arange(0.27, 0.72, 0.045):
            self.box((x, y + 0.132, z), (0.16, 0.026, 0.025), self.rubber, bevel=0.003)
        self.box((x, y + 0.146, 0.44), (0.04, 0.032, 0.033), self.accent, bevel=0.006)

    def cable(self, at, grip):
        self.rod(at, grip, 0.006, self.metal, 12)

    def surface(self, length=1.9, width=0.60):
        self.box((0, 0, 0.006), (width, length, 0.012), self.rubber, bevel=0.006)

    def clear(self):
        for prop in self.props:
            mesh = prop.data
            bpy.data.objects.remove(prop, do_unlink=True)
            bpy.data.meshes.remove(mesh)
        self.props.clear()

    def render(self, path, view, guide_points=()):
        vertices = self.athlete.update()
        bpy.context.view_layer.update()
        direction = Vector(view).normalized()
        rot = (-direction).to_track_quat('-Z', 'Y')
        right, up = rot @ point(1, 0, 0), rot @ point(0, 1, 0)
        bounds = np.concatenate([vertices, np.array([
            tuple(obj.matrix_world @ Vector(corner)) for obj in [*self.props, *self.athlete.shoes.values()] for corner in obj.bound_box
        ]).reshape(-1, 3)])
        horizontal, vertical = bounds @ np.array(right), bounds @ np.array(up)
        target = right * float((horizontal.min() + horizontal.max()) / 2) + up * float((vertical.min() + vertical.max()) / 2)
        aspect = self.scene.render.resolution_x / self.scene.render.resolution_y
        self.camera.location = target + direction * 5.8
        self.camera.rotation_euler = rot.to_euler()
        self.camera.data.ortho_scale = float(max(np.ptp(horizontal), np.ptp(vertical) * aspect) * 1.14)
        if guide_points:
            # Moving along the orthographic view preserves each joint's projected location.
            marks = [joint + direction * 0.55 for joint in guide_points]
            mint = material('Alignment guide', '63f5b5', 0.48)
            shader = mint.node_tree.nodes.get('Principled BSDF')
            shader.inputs['Emission Color'].default_value = mint.diffuse_color
            shader.inputs['Emission Strength'].default_value = 1.1
            for first, last in zip(marks, marks[1:]):
                self.rod(first, last, 0.005, mint, sides=16)
            for mark in marks:
                bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=0.014, location=mark)
                self.register(mint)
        self.scene.render.filepath = str(path)
        bpy.ops.render.render(write_still=True)
