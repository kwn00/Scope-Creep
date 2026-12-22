#!/usr/bin/env python
"""Renders the lift doors of the loading screen (Blender / Cycles): green enamel with a corridor in one-point
perspective inlaid in brass. The two leaves are the left and right half of the picture.

    python scripts/ui/doors.py OUT.png [width] [samples]          then: node scripts/ui/doors.mjs OUT.png
"""
import math
import sys

import bpy

out = sys.argv[1]
W = int(sys.argv[2]) if len(sys.argv) > 2 else 1920
SPP = int(sys.argv[3]) if len(sys.argv) > 3 else 96
H = round(W * 9 / 16)
A = 16 / 9  # the picture spans x ±A, y ±1

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene


def mat(name, color, rough, metal=0.0, coat=0.0, brush=None, bump=0.0, scale=6.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['Coat Weight'].default_value = coat
    b.inputs['Coat Roughness'].default_value = 0.12
    tc = nt.nodes.new('ShaderNodeTexCoord')
    mp = nt.nodes.new('ShaderNodeMapping')
    nt.links.new(tc.outputs['Object'], mp.inputs['Vector'])
    if brush:
        mp.inputs['Scale'].default_value = brush
    no = nt.nodes.new('ShaderNodeTexNoise')
    no.inputs['Scale'].default_value = scale
    no.inputs['Detail'].default_value = 6
    nt.links.new(mp.outputs['Vector'], no.inputs['Vector'])
    rr = nt.nodes.new('ShaderNodeMapRange')
    rr.inputs['To Min'].default_value = rough * 0.72
    rr.inputs['To Max'].default_value = rough * 1.3
    nt.links.new(no.outputs['Fac'], rr.inputs['Value'])
    nt.links.new(rr.outputs['Result'], b.inputs['Roughness'])
    if bump:
        bu = nt.nodes.new('ShaderNodeBump')
        bu.inputs['Strength'].default_value = bump
        bu.inputs['Distance'].default_value = 0.004
        nt.links.new(no.outputs['Fac'], bu.inputs['Height'])
        nt.links.new(bu.outputs['Normal'], b.inputs['Normal'])
    return m


def lin(h):
    h = h.lstrip('#')
    return tuple(((int(h[i:i + 2], 16) / 255 + 0.055) / 1.055) ** 2.4 for i in (0, 2, 4))


GREENS = [mat(f'enamel{i}', tuple(c * k for c in lin('#1e4a42')), 0.34, coat=0.5, bump=0.10, scale=2.2) for i, k in enumerate((1.0, 0.72, 1.32, 0.55))]
BRASS = mat('brass', lin('#cf9c54'), 0.27, metal=1.0, brush=(1, 60, 60), bump=0.05, scale=5.0)
DARK = mat('gap', (0.002, 0.003, 0.003), 0.6)


def quad(pts, z, m, name='q'):
    me = bpy.data.meshes.new(name)
    me.from_pydata([(x, y, z) for x, y in pts], [], [range(len(pts))])
    o = bpy.data.objects.new(name, me)
    o.data.materials.append(m)
    sc.collection.objects.link(o)
    return o


def strip(a, b, w, m=None, z=0.004):
    dx, dy = b[0] - a[0], b[1] - a[1]
    L = math.hypot(dx, dy)
    nx, ny = -dy / L * w / 2, dx / L * w / 2
    o = quad([(a[0] - nx, a[1] - ny), (b[0] - nx, b[1] - ny), (b[0] + nx, b[1] + ny), (a[0] + nx, a[1] + ny)], z, m or BRASS, 'strip')
    s = o.modifiers.new('s', 'SOLIDIFY')
    s.thickness = 0.006
    s.offset = 1
    be = o.modifiers.new('b', 'BEVEL')
    be.width = 0.0018
    be.segments = 2
    return o


# a corridor: frames at equal steps into the depth shrink like 1 / distance
OX, OY = A * 1.02, 1.02
steps = [1.0]
d = 1.0
while steps[-1] > 0.12:
    d += 0.5
    steps.append(1 / d)
for i, (k0, k1) in enumerate(zip(steps[:-1], steps[1:])):
    c0 = [(-OX * k0, -OY * k0), (OX * k0, -OY * k0), (OX * k0, OY * k0), (-OX * k0, OY * k0)]
    c1 = [(-OX * k1, -OY * k1), (OX * k1, -OY * k1), (OX * k1, OY * k1), (-OX * k1, OY * k1)]
    for s in range(4):
        t = (s + 1) % 4
        # floor and ceiling darker, walls lighter, alternating like tiles
        tone = (3 if s in (0,) else 1 if s == 2 else 0) if i % 2 == 0 else (1 if s in (0, 2) else 2)
        quad([c0[s], c0[t], c1[t], c1[s]], 0.0005 * i, GREENS[tone])
    if i:
        w = 0.017 * k0 + 0.003
        for s in range(4):
            strip(c0[s], c0[(s + 1) % 4], w, z=0.004 + 0.0002 * i)
k = steps[-1]
quad([(-OX * k, -OY * k), (OX * k, -OY * k), (OX * k, OY * k), (-OX * k, OY * k)], 0.004, GREENS[3])
# lines into the depth
for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
    strip((OX * x, OY * y), (OX * k * x, OY * k * y), 0.0135, z=0.0052)
for u in (-0.5, 0.0, 0.5):
    if u:
        strip((OX * u, -OY), (OX * k * u, -OY * k), 0.0075, z=0.0046)
        strip((OX * u, OY), (OX * k * u, OY * k), 0.0075, z=0.0046)
# the gap between the leaves
quad([(-0.0022, -1.1), (0.0022, -1.1), (0.0022, 1.1), (-0.0022, 1.1)], 0.0145, DARK)
for sx in (-1, 1):
    o = quad([(sx * 0.0022, -1.1), (sx * 0.020, -1.1), (sx * 0.020, 1.1), (sx * 0.0022, 1.1)][::sx], 0.0135, BRASS)

cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
cam.data.type = 'ORTHO'
cam.data.ortho_scale = 2 * A
cam.location = (0, 0, 5)
sc.collection.objects.link(cam)
sc.camera = cam


def area(loc, size, power, color, target=(0, 0, 0)):
    li = bpy.data.lights.new('l', 'AREA')
    li.shape = 'RECTANGLE'
    li.size, li.size_y = size
    li.energy = power
    li.color = color
    o = bpy.data.objects.new('l', li)
    o.location = loc
    dx, dy, dz = (t - p for t, p in zip(target, loc))
    import mathutils
    o.rotation_euler = mathutils.Vector((dx, dy, dz)).to_track_quat('-Z', 'Y').to_euler()
    sc.collection.objects.link(o)


area((-1.6, 3.4, 2.4), (3.6, 0.5), 150, (1.0, 0.86, 0.68), (-0.2, 0.2, 0))
area((3.2, 0.6, 2.6), (0.4, 2.6), 40, (0.72, 0.88, 1.0), (0.4, -0.2, 0))
area((0, -3.0, 1.8), (4.0, 0.4), 10, (1.0, 0.8, 0.6))
# what the polished parts mirror: a card behind the camera, bright towards the upper left
card = quad([(-3, -2), (3, -2), (3, 2), (-3, 2)], 6.0, DARK, 'card')
cm = bpy.data.materials.new('card')
cm.use_nodes = True
nt = cm.node_tree
for n in list(nt.nodes):
    nt.nodes.remove(n)
geo = nt.nodes.new('ShaderNodeNewGeometry')
sep = nt.nodes.new('ShaderNodeSeparateXYZ')
nt.links.new(geo.outputs['Position'], sep.inputs['Vector'])
ma = nt.nodes.new('ShaderNodeMath')
ma.operation = 'MULTIPLY_ADD'
ma.inputs[1].default_value = 0.55
nt.links.new(sep.outputs['Y'], ma.inputs[0])
mb = nt.nodes.new('ShaderNodeMath')
mb.operation = 'MULTIPLY_ADD'
mb.inputs[1].default_value = -0.22
mb.inputs[2].default_value = 0.42
nt.links.new(sep.outputs['X'], mb.inputs[0])
nt.links.new(mb.outputs['Value'], ma.inputs[2])
ramp = nt.nodes.new('ShaderNodeValToRGB')
ramp.color_ramp.elements[0].color = (0.16, 0.13, 0.09, 1)
ramp.color_ramp.elements[1].color = (1.0, 0.86, 0.66, 1)
nt.links.new(ma.outputs['Value'], ramp.inputs['Fac'])
em = nt.nodes.new('ShaderNodeEmission')
em.inputs['Strength'].default_value = 1.15
nt.links.new(ramp.outputs['Color'], em.inputs['Color'])
mo = nt.nodes.new('ShaderNodeOutputMaterial')
nt.links.new(em.outputs['Emission'], mo.inputs['Surface'])
card.data.materials.clear()
card.data.materials.append(cm)
card.visible_diffuse = False
card.rotation_euler = (0, 0, 0)

w = bpy.data.worlds.new('w')
sc.world = w
w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (0.05, 0.065, 0.06, 1)

sc.render.engine = 'CYCLES'
sc.cycles.device = 'CPU'
sc.cycles.samples = SPP
sc.cycles.use_denoising = True
sc.cycles.max_bounces = 4
sc.render.threads_mode = 'FIXED'
sc.render.threads = 2
sc.render.resolution_x, sc.render.resolution_y = W, H
sc.view_settings.view_transform = 'AgX'
sc.view_settings.look = 'AgX - Medium High Contrast'
sc.view_settings.exposure = 0.35
sc.render.filepath = out
bpy.ops.render.render(write_still=True)
