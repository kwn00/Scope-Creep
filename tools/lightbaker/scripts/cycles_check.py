"""Cross-check of the baker against Blender Cycles on the same exported scene.

    <python with bpy> cycles_check.py <sceneDir> <out.png> --cam x,y,z,yaw,pitch[,fov] [--size 480x270] [--spp 256]
                      [--threads 2] [--exposure 1]

Builds the exported triangles, materials, sun, sky and lights in Blender and renders the view with a
path tracer that shares no code with ours. `skyWindow` panels often hang on a solid wall, so in Blender
they become emitters that show the sky and the disc of the sun in the direction of the ray; use a scene
with a wide sun (compare.py makes one) or that disc is too small to be sampled. Writes the PNG (same tone curve as `lightbaker view`) and
`<out>.f32` (linear RGB, row 0 on top) for the numeric comparison.
"""
import json
import math
import sys

import bpy
import numpy as np


def args():
    a = sys.argv[1:]
    if "--" in a:
        a = a[a.index("--") + 1 :]
    o = {"size": "480x270", "spp": "256", "threads": "2"}
    pos = []
    i = 0
    while i < len(a):
        if a[i].startswith("--"):
            o[a[i][2:]] = a[i + 1]
            i += 1
        else:
            pos.append(a[i])
        i += 1
    return pos, o


def to_blender(v):
    """y-up → z-up"""
    v = np.asarray(v, dtype=np.float64).reshape(-1, 3)
    return np.stack([v[:, 0], -v[:, 2], v[:, 1]], 1)


def main():
    (src, out), o = args()
    js = json.load(open(f"{src}/scene.json"))
    raw = open(f"{src}/scene.bin", "rb").read()
    rd = lambda r, t: np.frombuffer(raw, t, r["count"], r["offset"] * np.dtype(t).itemsize)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.render.threads_mode = "FIXED"
    sc.render.threads = int(o["threads"])
    sc.cycles.samples = int(o["spp"])
    sc.cycles.use_denoising = False
    sc.cycles.use_adaptive_sampling = False
    sc.cycles.max_bounces = 24
    sc.cycles.diffuse_bounces = 24
    sc.cycles.transparent_max_bounces = 32
    sc.cycles.sample_clamp_direct = 0
    sc.cycles.sample_clamp_indirect = 0
    sc.cycles.caustics_reflective = True
    sc.cycles.caustics_refractive = True

    # materials: diffuse + emission, transparent mix for filters, sky-coloured emission for portals
    sky = js["sky"]
    mats = []
    for i, m in enumerate(js["materials"]):
        b = bpy.data.materials.new(f"m{i}")
        b.use_nodes = True
        t = b.node_tree
        t.nodes.clear()
        end = t.nodes.new("ShaderNodeOutputMaterial")
        if m["name"] == "skyWindow":
            t.links.new(portal(t, js).outputs[0], end.inputs[0])
            mats.append(b)
            continue
        dif = t.nodes.new("ShaderNodeBsdfDiffuse")
        dif.inputs["Color"].default_value = (*[min(0.95, x) for x in m["albedo"]], 1)
        cur = dif
        if max(m["emissive"]) > 0:
            em = t.nodes.new("ShaderNodeEmission")
            em.inputs["Color"].default_value = (*m["emissive"], 1)
            em.inputs["Strength"].default_value = 1
            if not m["twoSided"]:
                geo = t.nodes.new("ShaderNodeNewGeometry")
                black = t.nodes.new("ShaderNodeBsdfDiffuse")
                black.inputs["Color"].default_value = (0, 0, 0, 1)
                side = t.nodes.new("ShaderNodeMixShader")
                t.links.new(geo.outputs["Backfacing"], side.inputs[0])
                t.links.new(em.outputs[0], side.inputs[1])
                t.links.new(black.outputs[0], side.inputs[2])
                em = side
            add = t.nodes.new("ShaderNodeAddShader")
            t.links.new(cur.outputs[0], add.inputs[0])
            t.links.new(em.outputs[0], add.inputs[1])
            cur = add
        tr = m["transmission"]
        if max(tr) > 0:
            tb = t.nodes.new("ShaderNodeBsdfTransparent")
            glass = max(m["albedo"]) < 0.05
            if glass and not m["twoSided"]:
                # closed pane: the whole absorption on the way in, nothing on the way out
                geo = t.nodes.new("ShaderNodeNewGeometry")
                mix = t.nodes.new("ShaderNodeMix")
                mix.data_type = "RGBA"
                a, b2 = [s for s in mix.inputs if s.type == "RGBA"][:2]
                a.default_value = (*tr, 1)
                b2.default_value = (1, 1, 1, 1)
                t.links.new(geo.outputs["Backfacing"], [s for s in mix.inputs if s.type == "VALUE"][0])
                t.links.new([s for s in mix.outputs if s.type == "RGBA"][0], tb.inputs["Color"])
                cur = tb
            elif glass:
                tb.inputs["Color"].default_value = (*tr, 1)
                cur = tb
            else:
                k = sum(tr) / 3
                mixs = t.nodes.new("ShaderNodeMixShader")
                mixs.inputs[0].default_value = k
                t.links.new(cur.outputs[0], mixs.inputs[1])
                t.links.new(tb.outputs[0], mixs.inputs[2])
                cur = mixs
        t.links.new(cur.outputs[0], end.inputs[0])
        mats.append(b)

    tris = 0
    names = [m["name"] for m in js["materials"]]
    for k, m in enumerate(js["meshes"]):
        P = to_blender(rd(m["position"], "<f4"))
        idx = rd(m["index"], "<u4").reshape(-1, 3)
        mat = rd(m["material"], "<u2")
        e = P[idx]
        area = np.linalg.norm(np.cross(e[:, 1] - e[:, 0], e[:, 2] - e[:, 0]), axis=1)
        keep = area > 1e-12
        idx, mat = idx[keep], mat[keep]
        if not len(idx):
            continue
        tris += len(idx)
        me = bpy.data.meshes.new(f"mesh{k}")
        me.vertices.add(len(P))
        me.vertices.foreach_set("co", P.astype(np.float32).ravel())
        me.loops.add(len(idx) * 3)
        me.loops.foreach_set("vertex_index", idx.astype(np.int32).ravel())
        me.polygons.add(len(idx))
        me.polygons.foreach_set("loop_start", np.arange(len(idx), dtype=np.int32) * 3)
        used, inv = np.unique(mat, return_inverse=True)
        for u in used:
            me.materials.append(mats[int(u)])
        me.polygons.foreach_set("material_index", inv.astype(np.int32))
        me.update()
        ob = bpy.data.objects.new(f"mesh{k}", me)
        sc.collection.objects.link(ob)

    w = bpy.data.worlds.new("sky")
    sc.world = w
    w.use_nodes = True
    n = w.node_tree
    env = n.nodes.new("ShaderNodeTexEnvironment")
    env.image = sky_image(js)
    env.interpolation = "Linear"
    bg = n.nodes.get("Background") or n.nodes.new("ShaderNodeBackground")
    outw = n.nodes.get("World Output") or n.nodes.new("ShaderNodeOutputWorld")
    n.links.new(env.outputs[0], bg.inputs[0])
    n.links.new(bg.outputs[0], outw.inputs[0])

    # sun (Blender: strength = irradiance)
    E = np.array(js["sun"]["irradiance"])
    if E.max() > 0:
        s = bpy.data.lights.new("sun", "SUN")
        s.energy = float(E.max())
        s.color = tuple(E / E.max())
        s.angle = 2 * js["sun"]["angularRadius"]
        so = bpy.data.objects.new("sun", s)
        d = to_blender(js["sun"]["toSun"])[0]
        from mathutils import Vector

        so.rotation_euler = Vector(d).to_track_quat("Z", "Y").to_euler()
        sc.collection.objects.link(so)
    for i, l in enumerate(js.get("lights", [])):
        p = to_blender(l["pos"])[0]
        c = np.array(l["color"]) * l["intensity"]
        if c.max() <= 0:
            continue
        if l["kind"] == "rect":
            sx, sy = l["size"]
            a = bpy.data.lights.new(f"l{i}", "AREA")
            a.shape = "RECTANGLE"
            a.size, a.size_y = sx, sy
            # area light: radiance = power / (π · area)
            a.energy = float(c.max() * math.pi * sx * sy)
            a.color = tuple(c / c.max())
            d = to_blender(l.get("dir", [0, -1, 0]))[0]
        else:
            a = bpy.data.lights.new(f"l{i}", "POINT")
            a.shadow_soft_size = l.get("radius", 0.06)
            # point light: radiant intensity = power / (4π), seen as candela; Blender divides by π once more
            a.energy = float(c.max() * 4 * math.pi * math.pi) / math.pi
            a.color = tuple(c / c.max())
            d = np.array([0, 0, -1.0])
        lo = bpy.data.objects.new(f"l{i}", a)
        lo.location = p
        from mathutils import Vector

        lo.rotation_euler = Vector(-d).to_track_quat("Z", "Y").to_euler()
        lo.visible_camera = False
        sc.collection.objects.link(lo)

    cam = [float(x) for x in o["cam"].split(",")]
    fov = cam[5] if len(cam) > 5 else 75.0
    W, H = (int(x) for x in o["size"].split("x"))
    cd = bpy.data.cameras.new("cam")
    cd.sensor_fit = "VERTICAL"
    cd.angle = math.radians(fov)
    cd.clip_start = 0.02
    co = bpy.data.objects.new("cam", cd)
    co.location = to_blender(cam[:3])[0]
    yaw, pitch = math.radians(cam[3]), math.radians(cam[4])
    co.rotation_euler = (math.pi / 2 + pitch, 0, yaw)
    sc.collection.objects.link(co)
    sc.camera = co
    sc.render.resolution_x, sc.render.resolution_y = W, H
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "OPEN_EXR"
    sc.render.image_settings.color_depth = "32"
    sc.view_settings.view_transform = "Raw"
    exr = out.rsplit(".", 1)[0] + ".exr"
    sc.render.filepath = exr
    bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(exr)
    im.colorspace_settings.name = "Non-Color"
    a = np.empty(W * H * 4, np.float32)
    im.pixels.foreach_get(a)
    a = a.reshape(H, W, 4)[::-1, :, :3]
    a.astype("<f4").tofile(out.rsplit(".", 1)[0] + ".f32")
    from PIL import Image

    Image.fromarray(tone(a, float(o.get("exposure", 1)))).save(out)
    print(f"{out}: {tris} triangles, mean {float((a @ [0.2126, 0.7152, 0.0722]).mean()):.4f}")


def sky_gradient(y, z, h, g):
    """Must equal Sky::eval in src/scene.rs."""
    y = np.asarray(y)[:, None]
    up = (1 - np.exp(-np.clip(y, 0, 1) * 2.8)) / (1 - math.exp(-2.8))
    return np.where(y >= 0, h + (z - h) * up, h + (g - h) * np.clip(-y * 5.0, 0, 1))


def sky_image(js):
    """Equirectangular panorama of the gradient (row 0 = straight down)."""
    img = bpy.data.images.get("sky")
    if img:
        return img
    H, W = 512, 8
    y = np.sin((np.arange(H) + 0.5) / H * math.pi - math.pi / 2)
    c = sky_gradient(y, *(np.array(js["sky"][k]) for k in ("zenith", "horizon", "ground")))
    img = bpy.data.images.new("sky", W, H, float_buffer=True, alpha=False)
    img.colorspace_settings.name = "Non-Color"
    px = np.ones((H, W, 4), np.float32)
    px[:, :, :3] = c[:, None, :]
    img.pixels.foreach_set(px.ravel())
    return img


def portal(t, js):
    """Emission = sky + sun disc along the ray."""
    geo = t.nodes.new("ShaderNodeNewGeometry")
    neg = t.nodes.new("ShaderNodeVectorMath")
    neg.operation = "SCALE"
    neg.inputs["Scale"].default_value = -1
    t.links.new(geo.outputs["Incoming"], neg.inputs[0])
    env = t.nodes.new("ShaderNodeTexEnvironment")
    env.image = sky_image(js)
    t.links.new(neg.outputs[0], env.inputs[0])
    sky = t.nodes.new("ShaderNodeEmission")
    t.links.new(env.outputs[0], sky.inputs["Color"])
    E = np.array(js["sun"]["irradiance"])
    if E.max() <= 0:
        return sky
    r = js["sun"]["angularRadius"]
    dot = t.nodes.new("ShaderNodeVectorMath")
    dot.operation = "DOT_PRODUCT"
    dot.inputs[1].default_value = tuple(to_blender(js["sun"]["toSun"])[0])
    t.links.new(neg.outputs[0], dot.inputs[0])
    on = t.nodes.new("ShaderNodeMath")
    on.operation = "GREATER_THAN"
    on.inputs[1].default_value = math.cos(r)
    t.links.new(dot.outputs["Value"], on.inputs[0])
    mul = t.nodes.new("ShaderNodeMath")
    mul.operation = "MULTIPLY"
    mul.inputs[1].default_value = float(E.max() / (math.pi * math.sin(r) ** 2))
    t.links.new(on.outputs[0], mul.inputs[0])
    disc = t.nodes.new("ShaderNodeEmission")
    disc.inputs["Color"].default_value = (*(E / E.max()), 1)
    t.links.new(mul.outputs[0], disc.inputs["Strength"])
    add = t.nodes.new("ShaderNodeAddShader")
    t.links.new(sky.outputs[0], add.inputs[0])
    t.links.new(disc.outputs[0], add.inputs[1])
    return add


def tone(c, k):
    x = np.maximum(c * k, 0)
    y = np.clip((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0, 1)
    s = np.where(y <= 0.0031308, y * 12.92, 1.055 * np.power(np.maximum(y, 1e-9), 1 / 2.4) - 0.055)
    return (s * 255 + 0.5).astype(np.uint8)


if __name__ == "__main__":
    main()
