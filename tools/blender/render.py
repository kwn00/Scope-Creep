#!/usr/bin/env python
"""Turntable: renders decor templates in a neutral studio with Cycles.

    python render.py desk --size 1.6 0.76 0.8 --variant 0 1 2 --out /tmp/desk.png
    python render.py desk --view close --at 0.6 0.3 0.4 --dist 0.5         close-up of a point (game space)
    python render.py --raw a.json b.json --out cmp.png                     raw template dumps (e.g. old models)

Options: --view 34 front back top close side   --w 900 --h 700 --spp 48 --threads 2 --color '#hex' --clay
Several variants × views become one contact sheet.

Materials: with --tex DIR (or $TEX_WORK) the texture sets of tools/textures are used - the uncompressed
<set>.npz its generator leaves in its scratch folder; otherwise simple procedural stand-ins that respect the
metric UVs. Labels, books and screens appear after `node tools/blender/atlas.mjs`.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import bpy  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Vector  # noqa: E402

import build as B  # noqa: E402
from kit.color import lin  # noqa: E402
from kit.core import Buffers, atlas_rects  # noqa: E402

CACHE = os.path.abspath(os.path.join(HERE, '../../node_modules/.cache/decor'))


# ───────────────────────────── stand-in materials ─────────────────────────────

class N:
    """Tiny node-tree helper."""

    def __init__(self, m):
        self.t = m.node_tree
        self.t.nodes.clear()
        self.out = self.t.nodes.new('ShaderNodeOutputMaterial')

    def new(self, ty, **kw):
        n = self.t.nodes.new(ty)
        inp = kw.pop('i', {})
        for k, v in kw.items():
            setattr(n, k, v)
        for k, v in inp.items():
            s = n.inputs[k]
            if hasattr(v, 'is_output') or isinstance(v, bpy.types.NodeSocket):
                self.t.links.new(v, s)
            else:
                s.default_value = v
        return n


LOOK = {  # slot: (base linear rgb, roughness, metallic, texture kind, bump mm)
    'paint': ((1, 1, 1), 0.42, 0, 'peel', 0.02), 'plastic': ((1, 1, 1), 0.5, 0, 'grain', 0.03), 'rubber': ((1, 1, 1), 0.85, 0, 'grain', 0.03),
    'gloss': ((1, 1, 1), 0.12, 0, None, 0), 'fabric': ((1, 1, 1), 0.95, 0, 'weave', 0.35), 'boucle': ((1, 1, 1), 1, 0, 'boucle', 1.6), 'velvet': ((1, 1, 1), 0.9, 0, 'grain', 0.05),
    'felt': ((1, 1, 1), 1, 0, 'grain', 0.2), 'leather': ((1, 1, 1), 0.45, 0, 'leather', 0.25),
    'oak': ((0.52, 0.36, 0.215), 0.45, 0, 'wood', 0.03), 'walnut': ((0.17, 0.085, 0.045), 0.42, 0, 'wood', 0.03), 'birch': ((0.66, 0.52, 0.36), 0.45, 0, 'wood', 0.02), 'ply': ((0.6, 0.43, 0.27), 0.6, 0, 'ply', 0.05),
    'metal': ((0.78, 0.78, 0.78), 0.34, 1, 'brush', 0.01), 'steel': ((0.6, 0.62, 0.64), 0.42, 1, 'grain', 0.01), 'chrome': ((0.85, 0.86, 0.88), 0.08, 1, None, 0), 'brass': ((0.78, 0.55, 0.27), 0.28, 1, 'brush', 0.01),
    'stone': ((0.75, 0.74, 0.72), 0.18, 0, 'speck', 0), 'marble': ((0.8, 0.79, 0.77), 0.12, 0, 'speck', 0), 'terrazzo': ((0.7, 0.68, 0.64), 0.2, 0, 'speck', 0), 'concrete': ((0.42, 0.41, 0.39), 0.7, 0, 'peel', 0.2),
    'cardboard': ((0.47, 0.32, 0.19), 0.85, 0, 'grain', 0.05), 'corrugated': ((0.4, 0.27, 0.15), 0.9, 0, 'grain', 0.2), 'paper': ((0.85, 0.84, 0.81), 0.9, 0, None, 0), 'cork': ((0.42, 0.27, 0.15), 0.95, 0, 'boucle', 0.4),
    'soil': ((0.05, 0.034, 0.022), 1, 0, 'boucle', 6), 'rug': ((0.6, 0.58, 0.52), 1, 0, 'boucle', 1.5),
}
TEX = os.environ.get('TEX_WORK', '')
SET_OF = {'brass': 'metal', 'concrete': 'concreteFloor', 'rug': 'boucle'}
METAL = {'metal': 1.0, 'steel': 1.0, 'brass': 1.0, 'perf': 0.6}


def tex_set(slot: str):
    """(albedo or tone, normal, rough) images and the tile size of a texture set, or None."""
    name = SET_OF.get(slot, slot)
    f = os.path.join(TEX, name + '.npz')
    if not TEX or not os.path.exists(f):
        return None
    z = np.load(f)
    a, nn, r = (z[q].astype(np.float32) for q in ('albedo', 'normal', 'rough'))
    if name in ('metal', 'steel', 'paint', 'plastic', 'rubber', 'gloss', 'fabric', 'boucle', 'velvet', 'felt', 'leather', 'paper', 'louver'):
        lum = a @ np.array([0.2126, 0.7152, 0.0722], np.float32)
        a = np.repeat((lum / lum.mean())[..., None], 3, 2)  # these sets only modulate the vertex colour

    def img(tag, rgb, alpha=None):
        key = f'{name}.{tag}'
        im = bpy.data.images.get(key)
        if not im:
            h, w = rgb.shape[:2]
            im = bpy.data.images.new(key, w, h, alpha=True, float_buffer=True, is_data=True)
            px = np.ones((h, w, 4), np.float32)
            px[..., :3] = rgb
            if alpha is not None:
                px[..., 3] = alpha
            im.pixels.foreach_set(px.ravel())
            im.pack()
        return im
    al = z['alpha'].astype(np.float32) if 'alpha' in z.files else None
    return img('a', a, al), img('n', nn * 0.5 + 0.5), img('r', np.repeat(r[..., None], 3, 2)), z['mm'] / 1000.0, al is not None


PERIOD = {'peel': 260, 'grain': 900, 'boucle': 210, 'leather': 130, 'speck': 160}


def material(slot: str, clay=False):
    m = bpy.data.materials.get(slot)
    if m:
        return m
    m = bpy.data.materials.new(slot)
    m.use_nodes = True
    n = N(m)
    vc = n.new('ShaderNodeVertexColor', layer_name='color').outputs['Color']
    uv = n.new('ShaderNodeUVMap', uv_map='uv').outputs['UV']
    if slot == 'glow' and not clay:
        e = n.new('ShaderNodeEmission', i={'Color': vc, 'Strength': 1.0})
        n.t.links.new(e.outputs[0], n.out.inputs[0])
        return m
    p = n.new('ShaderNodeBsdfPrincipled')
    n.t.links.new(p.outputs[0], n.out.inputs[0])
    if clay:
        p.inputs['Base Color'].default_value = (0.55, 0.55, 0.55, 1)
        p.inputs['Roughness'].default_value = 0.6
        return m
    mul = lambda a, b, f=1.0: n.new('ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY', i={0: f, 6: a, 7: b}).outputs[2]
    if slot.startswith('atlas:'):
        name = slot[6:].split('@')[0]
        r = atlas_rects().get(name)
        png = os.path.join(CACHE, f"atlas-{r['atlas']}.png") if r else ''
        if r and os.path.exists(png):
            x, y, w, h = r['rect']
            mp = n.new('ShaderNodeMapping', i={'Vector': uv, 'Location': (x, 1 - y - h, 0), 'Scale': (w, h, 1)})
            img = n.new('ShaderNodeTexImage', image=bpy.data.images.load(png, check_existing=True), i={'Vector': mp.outputs[0]})
            col = mul(img.outputs[0], vc)
        else:
            col = vc
        if r and r['atlas'] == 'screen':
            e = n.new('ShaderNodeEmission', i={'Color': col, 'Strength': 1.0})
            n.t.links.new(e.outputs[0], n.out.inputs[0])
        else:
            n.t.links.new(col, p.inputs['Base Color'])
            p.inputs['Roughness'].default_value = 0.6
        return m
    if slot in ('clear', 'frost'):  # as in the game: a thin reflecting film, dark tints = clear, bright = milky
        n.t.links.new(vc, p.inputs['Base Color'])
        p.inputs['Roughness'].default_value = 0.05 if slot == 'clear' else 0.5
        lw = n.new('ShaderNodeLayerWeight', i={'Blend': 0.25}).outputs['Fresnel']
        lum = n.new('ShaderNodeRGBToBW', i={0: vc}).outputs[0]
        al = n.new('ShaderNodeMath', operation='ADD', i={0: n.new('ShaderNodeMath', operation='MULTIPLY', i={0: lum, 1: 0.5}).outputs[0], 1: lw})
        n.t.links.new(n.new('ShaderNodeClamp', i={'Value': al.outputs[0], 'Min': 0.05 if slot == 'clear' else 0.62, 'Max': 0.94}).outputs[0], p.inputs['Alpha'])
        return m
    ts = tex_set(slot)
    if ts:
        a_, n_, r_, mm, cut = ts
        sc_ = (1, 1, 1) if slot == 'leaf' else (1 / mm[0], 1 / mm[1], 1)
        mp = n.new('ShaderNodeMapping', i={'Vector': uv, 'Scale': sc_}).outputs[0]
        ia = n.new('ShaderNodeTexImage', image=a_, i={'Vector': mp})
        n.t.links.new(mul(vc, ia.outputs[0]), p.inputs['Base Color'])
        if cut:
            n.t.links.new(n.new('ShaderNodeMath', operation='GREATER_THAN', i={0: ia.outputs[1], 1: 0.45}).outputs[0], p.inputs['Alpha'])
        nm = n.new('ShaderNodeNormalMap', uv_map='uv', i={'Color': n.new('ShaderNodeTexImage', image=n_, i={'Vector': mp}).outputs[0]})
        n.t.links.new(nm.outputs[0], p.inputs['Normal'])
        rr = n.new('ShaderNodeTexImage', image=r_, i={'Vector': mp}).outputs[0]
        n.t.links.new(n.new('ShaderNodeRGBToBW', i={0: rr}).outputs[0], p.inputs['Roughness'])
        p.inputs['Metallic'].default_value = METAL.get(slot, 0.0)
        if slot in ('fabric', 'boucle', 'velvet', 'felt'):
            p.inputs['Sheen Weight'].default_value = 0.8 if slot == 'velvet' else 0.35
        if slot == 'leaf':
            p.inputs['Subsurface Weight'].default_value = 0.2
            p.inputs['Subsurface Radius'].default_value = (0.01, 0.02, 0.005)
        return m
    if slot == 'leaf':
        n.t.links.new(vc, p.inputs['Base Color'])
        p.inputs['Roughness'].default_value = 0.38
        sep = n.new('ShaderNodeSeparateXYZ', i={0: uv})
        rib = n.new('ShaderNodeMath', operation='ABSOLUTE', i={0: n.new('ShaderNodeMath', operation='SUBTRACT', i={0: sep.outputs[0], 1: 0.5}).outputs[0]})
        ramp = n.new('ShaderNodeMapRange', i={'Value': rib.outputs[0], 'From Min': 0.0, 'From Max': 0.02, 'To Min': 1.9, 'To Max': 1.0})
        ramp.clamp = True
        comb = n.new('ShaderNodeCombineColor', i={0: ramp.outputs[0], 1: ramp.outputs[0], 2: ramp.outputs[0]})
        n.t.links.new(mul(vc, comb.outputs[0]), p.inputs['Base Color'])
        p.inputs['Transmission Weight'].default_value = 0.0
        p.inputs['Subsurface Weight'].default_value = 0.25
        p.inputs['Subsurface Radius'].default_value = (0.01, 0.02, 0.005)
        return m
    if slot in ('perf', 'mesh'):
        p.inputs['Roughness'].default_value = 0.5
        n.t.links.new(vc, p.inputs['Base Color'])
        # real holes: rows of round / hexagonal openings, pitch in metres
        pitch = 0.0065 if slot == 'perf' else 0.0032
        mp = n.new('ShaderNodeMapping', i={'Vector': uv, 'Scale': (1 / pitch, 1 / pitch / 1.7320508, 1)})
        ds = []
        for o in ((0, 0), (0.5, 0.5)):
            f = n.new('ShaderNodeVectorMath', operation='FRACTION', i={0: n.new('ShaderNodeVectorMath', operation='ADD', i={0: mp.outputs[0], 1: (o[0], o[1], 0)}).outputs[0]})
            c = n.new('ShaderNodeVectorMath', operation='SUBTRACT', i={0: f.outputs[0], 1: (0.5, 0.5, 0)})
            c = n.new('ShaderNodeVectorMath', operation='MULTIPLY', i={0: c.outputs[0], 1: (1, 1.7320508, 0)})
            ds.append(n.new('ShaderNodeVectorMath', operation='LENGTH', i={0: c.outputs[0]}).outputs['Value'])
        mn = n.new('ShaderNodeMath', operation='MINIMUM', i={0: ds[0], 1: ds[1]})
        a = n.new('ShaderNodeMath', operation='GREATER_THAN', i={0: mn.outputs[0], 1: 0.30 if slot == 'perf' else 0.36})
        n.t.links.new(a.outputs[0], p.inputs['Alpha'])
        return m
    base, rough, metal, tex, bump = LOOK.get(slot, ((1, 1, 1), 0.5, 0, None, 0))
    col = mul(vc, (*base, 1))
    p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = metal
    height = None
    if tex == 'wood':
        mp = n.new('ShaderNodeMapping', i={'Vector': uv, 'Scale': (1.1, 14, 1)})
        ns = n.new('ShaderNodeTexNoise', i={'Vector': mp.outputs[0], 'Scale': 3.0, 'Detail': 6, 'Distortion': 0.7})
        mp2 = n.new('ShaderNodeMapping', i={'Vector': uv, 'Scale': (12, 420, 1)})
        n2 = n.new('ShaderNodeTexNoise', i={'Vector': mp2.outputs[0], 'Scale': 1.0, 'Detail': 3})
        r1 = n.new('ShaderNodeMapRange', i={'Value': ns.outputs[0], 'From Min': 0.3, 'From Max': 0.7, 'To Min': 0.62, 'To Max': 1.25})
        r2 = n.new('ShaderNodeMapRange', i={'Value': n2.outputs[0], 'From Min': 0.35, 'From Max': 0.65, 'To Min': 0.82, 'To Max': 1.08})
        k = n.new('ShaderNodeMath', operation='MULTIPLY', i={0: r1.outputs[0], 1: r2.outputs[0]})
        col = mul(col, n.new('ShaderNodeCombineColor', i={0: k.outputs[0], 1: k.outputs[0], 2: k.outputs[0]}).outputs[0])
        height = n2.outputs[0]
    elif tex == 'ply':
        sep = n.new('ShaderNodeSeparateXYZ', i={0: uv})
        w = n.new('ShaderNodeMath', operation='FRACT', i={0: n.new('ShaderNodeMath', operation='MULTIPLY', i={0: sep.outputs[1], 1: 340}).outputs[0]})
        g = n.new('ShaderNodeMath', operation='GREATER_THAN', i={0: w.outputs[0], 1: 0.5})
        r1 = n.new('ShaderNodeMapRange', i={'Value': g.outputs[0], 'To Min': 0.6, 'To Max': 1.1})
        col = mul(col, n.new('ShaderNodeCombineColor', i={0: r1.outputs[0], 1: r1.outputs[0], 2: r1.outputs[0]}).outputs[0])
    elif tex == 'weave':
        sep = n.new('ShaderNodeSeparateXYZ', i={0: uv})
        P = 0.0022
        s = [n.new('ShaderNodeMath', operation='SINE', i={0: n.new('ShaderNodeMath', operation='MULTIPLY', i={0: sep.outputs[j], 1: math.tau / P}).outputs[0]}).outputs[0] for j in (0, 1)]
        pr = n.new('ShaderNodeMath', operation='MULTIPLY', i={0: s[0], 1: s[1]})
        height = pr.outputs[0]
        r1 = n.new('ShaderNodeMapRange', i={'Value': pr.outputs[0], 'From Min': -1.0, 'From Max': 1.0, 'To Min': 0.72, 'To Max': 1.12})
        ns = n.new('ShaderNodeTexNoise', i={'Vector': uv, 'Scale': 300.0, 'Detail': 2})
        r2 = n.new('ShaderNodeMapRange', i={'Value': ns.outputs[0], 'From Min': 0.3, 'From Max': 0.7, 'To Min': 0.85, 'To Max': 1.12})
        k = n.new('ShaderNodeMath', operation='MULTIPLY', i={0: r1.outputs[0], 1: r2.outputs[0]})
        col = mul(col, n.new('ShaderNodeCombineColor', i={0: k.outputs[0], 1: k.outputs[0], 2: k.outputs[0]}).outputs[0])
        p.inputs['Sheen Weight'].default_value = 0.35
        bump *= 0.35
    elif tex == 'brush':
        mp = n.new('ShaderNodeMapping', i={'Vector': uv, 'Scale': (6, 1600, 1)})
        ns = n.new('ShaderNodeTexNoise', i={'Vector': mp.outputs[0], 'Scale': 1.0, 'Detail': 2})
        height = ns.outputs[0]
        r = n.new('ShaderNodeMapRange', i={'Value': ns.outputs[0], 'From Min': 0.3, 'From Max': 0.7, 'To Min': rough - 0.08, 'To Max': rough + 0.12})
        n.t.links.new(r.outputs[0], p.inputs['Roughness'])
    elif tex:
        ns = n.new('ShaderNodeTexNoise' if tex != 'boucle' else 'ShaderNodeTexVoronoi', i={'Vector': uv, 'Scale': PERIOD[tex]})
        height = ns.outputs[0]
        r = n.new('ShaderNodeMapRange', i={'Value': ns.outputs[0], 'From Min': 0.3, 'From Max': 0.7, 'To Min': 0.9, 'To Max': 1.05})
        if tex in ('speck', 'boucle', 'leather'):
            col = mul(col, n.new('ShaderNodeCombineColor', i={0: r.outputs[0], 1: r.outputs[0], 2: r.outputs[0]}).outputs[0])
    n.t.links.new(col, p.inputs['Base Color'])
    if height is not None and bump:
        b = n.new('ShaderNodeBump', i={'Height': height, 'Distance': bump / 1000, 'Strength': 0.7})
        n.t.links.new(b.outputs[0], p.inputs['Normal'])
    return m


# ───────────────────────────── scene ─────────────────────────────

def to_object(name: str, bufs: list[Buffers], accent, clay=False):
    """Game space (Y up) → Blender (Z up)."""
    obs = []
    for b in bufs:
        if b.slot.startswith('atlas:@'):
            continue  # exists only with a level's label
        me = bpy.data.meshes.new(f'{name}:{b.slot}')
        P = b.position[:, [0, 2, 1]] * np.array([1, -1, 1], np.float32)
        Nn = b.normal[:, [0, 2, 1]] * np.array([1, -1, 1], np.float32)
        me.vertices.add(len(P))
        me.vertices.foreach_set('co', P.ravel())
        idx = b.index.astype(np.int32).ravel()
        me.loops.add(len(idx))
        me.loops.foreach_set('vertex_index', idx)
        me.polygons.add(len(idx) // 3)
        me.polygons.foreach_set('loop_start', np.arange(0, len(idx), 3, dtype=np.int32))
        me.update(calc_edges=True)
        uv = me.uv_layers.new(name='uv')
        uv.data.foreach_set('uv', b.uv[idx].ravel())
        c = np.ones((len(P), 4), np.float32)
        c[:, :3] = b.color * b.crevice[:, None]
        c[:b.accent, :3] *= np.array(accent, np.float32)
        ca = me.color_attributes.new('color', 'FLOAT_COLOR', 'POINT')
        ca.data.foreach_set('color', c.ravel())
        me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), bool))
        me.normals_split_custom_set_from_vertices(Nn.tolist())
        me.materials.append(material(b.slot, clay))
        ob = bpy.data.objects.new(me.name, me)
        bpy.context.scene.collection.objects.link(ob)
        obs.append(ob)
    return obs


def studio(size, spp, threads, w, h):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    c = sc.cycles
    c.device = 'CPU'
    c.samples = spp
    c.use_denoising = True
    c.denoiser = 'OPENIMAGEDENOISE'
    c.max_bounces = 6
    c.caustics_reflective = c.caustics_refractive = False
    sc.render.threads_mode = 'FIXED'
    sc.render.threads = threads
    sc.render.resolution_x, sc.render.resolution_y = w, h
    sc.view_settings.view_transform = 'AgX'
    sc.view_settings.look = 'AgX - Medium High Contrast'
    world = bpy.data.worlds.new('studio')
    sc.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (0.75, 0.82, 0.9, 1)
    world.node_tree.nodes['Background'].inputs[1].default_value = 0.35
    R = max(size)

    def area(loc, target, s, e, col=(1, 1, 1)):
        L = bpy.data.lights.new('a', 'AREA')
        L.shape = 'RECTANGLE'
        L.size, L.size_y = s
        L.energy = e
        L.color = col
        o = bpy.data.objects.new('a', L)
        o.location = loc
        o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        sc.collection.objects.link(o)
    area((-1.5 * R, -1.6 * R, 1.9 * R), (0, 0, 0), (1.2 * R, 1.2 * R), 85 * R * R, (1, 0.95, 0.88))
    area((2.0 * R, -0.6 * R, 1.0 * R), (0, 0, 0), (0.7 * R, 1.6 * R), 28 * R * R, (0.85, 0.92, 1))
    area((0.4 * R, 1.9 * R, 1.6 * R), (0, 0, 0), (1.8 * R, 0.5 * R), 45 * R * R)
    # floor sweep
    y = -size[1] / 2
    prof = [(-6 * R, 0)] + [(1.6 * R + 1.6 * R * math.sin(a), 1.6 * R - 1.6 * R * math.cos(a)) for a in np.linspace(0, math.pi / 2, 14)] + [(3.2 * R, 8 * R)]
    v, f = [], []
    for i, (a, z) in enumerate(prof):
        v += [(-12 * R, a, y + z), (12 * R, a, y + z)]
        if i:
            f.append((2 * i - 2, 2 * i - 1, 2 * i + 1, 2 * i))
    me = bpy.data.meshes.new('floor')
    me.from_pydata(v, [], f)
    me.polygons.foreach_set('use_smooth', [True] * len(f))
    m = bpy.data.materials.new('floor')
    m.use_nodes = True
    m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.42, 0.41, 0.4, 1)
    m.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.55
    me.materials.append(m)
    sc.collection.objects.link(bpy.data.objects.new('floor', me))


VIEWS = {'34': (32, 18), 'front': (0, 8), 'back': (205, 16), 'top': (25, 62), 'side': (90, 8), 'left': (-38, 14), 'low': (35, 3)}


def camera(size, view, at, dist, fov, w, h, yaw=None, pitch=None):
    cam = bpy.data.cameras.new('cam')
    cam.sensor_fit = 'HORIZONTAL'
    cam.angle = math.radians(fov)
    cam.clip_start = 0.01
    ob = bpy.data.objects.new('cam', cam)
    bpy.context.scene.collection.objects.link(ob)
    a, e = VIEWS.get(view, (32, 18))
    a = a if yaw is None else yaw
    e = e if pitch is None else pitch
    a, e = math.radians(a), math.radians(e)
    dirv = Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))
    if at is None:
        t = Vector((0, 0, 0))
        # fit the bounding box
        q = (-dirv).to_track_quat('-Z', 'Y').to_matrix()
        r, u = q @ Vector((1, 0, 0)), q @ Vector((0, 1, 0))
        tx = math.tan(cam.angle / 2)
        ty = tx * h / w
        D = 0
        for sx in (-1, 1):
            for sy in (-1, 1):
                for sz in (-1, 1):
                    c = Vector((sx * size[0] / 2, sy * size[2] / 2, sz * size[1] / 2))
                    D = max(D, abs(c @ r) / tx + c @ dirv, abs(c @ u) / ty + c @ dirv)
        dist = D * 1.08
    else:
        t = Vector((at[0], -at[2], at[1]))
    ob.location = t + dirv * dist
    ob.rotation_euler = (-dirv).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.camera = ob


def load_raw(path):
    h = json.load(open(path))
    raw = open(path[:-5] + '.bin', 'rb').read()
    out = []
    for p in h['parts']:
        n, o = p['vertices'], p['offset']
        a = lambda c, o: np.frombuffer(raw, np.float32, n * c, o).reshape(n, c)
        out.append(Buffers(p['slot'], a(3, o), a(3, o + n * 12), a(2, o + n * 24), a(3, o + n * 32), a(1, o + n * 44)[:, 0], np.frombuffer(raw, np.uint32, p['indices'], o + n * 48).reshape(-1, 3), p['accent']))
    return h, out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('kind', nargs='?')
    ap.add_argument('--size', type=float, nargs=3, default=[1, 1, 1])
    ap.add_argument('--variant', type=int, nargs='+', default=[0])
    ap.add_argument('--view', nargs='+', default=['34'])
    ap.add_argument('--at', type=float, nargs=3)
    ap.add_argument('--dist', type=float, default=0.6)
    ap.add_argument('--yaw', type=float)
    ap.add_argument('--pitch', type=float)
    ap.add_argument('--fov', type=float, default=34)
    ap.add_argument('--color')
    ap.add_argument('--seed', type=int, default=1)
    ap.add_argument('--raw', nargs='+')
    ap.add_argument('--w', type=int, default=900)
    ap.add_argument('--h', type=int, default=700)
    ap.add_argument('--spp', type=int, default=40)
    ap.add_argument('--threads', type=int, default=2)
    ap.add_argument('--clay', action='store_true')
    ap.add_argument('--tex', default=TEX)
    ap.add_argument('--cols', type=int, default=0)
    ap.add_argument('--out', default='turntable.png')
    a = ap.parse_args()
    globals()['TEX'] = a.tex
    from PIL import Image
    shots = []
    todo = [('raw', p) for p in a.raw] if a.raw else [('v', v) for v in a.variant]
    for ty, v in todo:
        B.reset()
        if ty == 'raw':
            head, bufs = load_raw(v)
            size, acc = head['size'], head['accent']
        else:
            k, bufs = B.build(a.kind, a.size, v, 2, a.seed)
            size, acc = a.size, k.accent_default.rgb
            print(json.dumps(dict(kind=a.kind, variant=v, **k.stats, notes=k.notes, slots={b.slot: len(b.index) for b in bufs})), flush=True)
            B.reset()
        if a.color:
            acc = lin(a.color).rgb
        studio(size, a.spp, a.threads, a.w, a.h)
        to_object('m', bufs, acc, a.clay)
        for view in a.view:
            camera(size, view, a.at, a.dist, a.fov, a.w, a.h, a.yaw, a.pitch)
            f = tempfile.mktemp(suffix='.png')
            bpy.context.scene.render.filepath = f
            bpy.ops.render.render(write_still=True)
            shots.append(Image.open(f).convert('RGB'))
            os.remove(f)
    cols = a.cols or (len(a.view) if len(a.view) > 1 else min(3, len(shots)))
    rows = math.ceil(len(shots) / cols)
    sheet = Image.new('RGB', (cols * a.w, rows * a.h), (20, 20, 20))
    for i, s in enumerate(shots):
        sheet.paste(s, ((i % cols) * a.w, (i // cols) * a.h))
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    sheet.save(a.out)


if __name__ == '__main__':
    main()
