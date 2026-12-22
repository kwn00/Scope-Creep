"""Runs the cross-check: baked data, our path-traced reference and Cycles on the same view.

    <python with bpy> compare.py <sceneDir> <workDir> --cam x,y,z,yaw,pitch[,fov] [--size 320x180]
                      [--spp 256] [--threads 2] [--quality draft] [--exposure 1]

Makes a copy of the scene with a sun 14° wide (its bounce and penumbrae can then be sampled by any path
tracer), bakes it, renders the three images and prints how they compare in 8 × 8 pixel blocks.
"""
import json
import os
import shutil
import subprocess
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
TOOL = os.path.join(HERE, "../target/release/lightbaker")
SUN_RADIUS = 0.122


def main():
    src, work = sys.argv[1:3]
    a = sys.argv[3:]
    opt = lambda n, d: a[a.index(n) + 1] if n in a else d
    size, spp, threads, k = opt("--size", "320x180"), opt("--spp", "256"), opt("--threads", "2"), opt("--exposure", "1")
    cam = opt("--cam", None)
    steps = opt("--steps", "bake,view,reference,cycles").split(",")
    scene = os.path.join(work, "scene")
    os.makedirs(scene, exist_ok=True)
    js = json.load(open(os.path.join(src, "scene.json")))
    js["sun"]["angularRadius"] = SUN_RADIUS
    json.dump(js, open(os.path.join(scene, "scene.json"), "w"))
    shutil.copy(os.path.join(src, "scene.bin"), scene)
    run = lambda *c: subprocess.run(list(c), check=True)
    if "bake" in steps:
        run(TOOL, "bake", scene, scene, "--quality", opt("--quality", "draft"), "--threads", threads)
    for name, mode in (("baked", "view"), ("reference", "reference")):
        if mode in steps:
            run(TOOL, "view", scene, scene, f"{work}/{name}.png", "--cam", cam, "--mode", name, "--spp", spp, "--size", size, "--threads", threads, "--exposure", k, "--raw")
    if "cycles" in steps:
        run(sys.executable, os.path.join(HERE, "cycles_check.py"), scene, f"{work}/cycles.png", "--cam", cam, "--size", size, "--spp", spp, "--threads", threads, "--exposure", k)
    w, h = (int(x) for x in size.split("x"))
    lum = lambda n: np.fromfile(f"{work}/{n}.f32", "<f4").reshape(h, w, 3) @ np.array([0.2126, 0.7152, 0.0722])
    names = [n for n in ("cycles", "reference", "baked") if os.path.exists(f"{work}/{n}.f32")]
    im = {n: lum(n) for n in names}
    B = 8
    blk = lambda x: x[: h // B * B, : w // B * B].reshape(h // B, B, w // B, B)
    # blocks without light sources and windows, judged by the least noisy image: throwing out blocks where Cycles
    # has fireflies would throw out part of its light
    ok = blk(im[names[-1]]).max(axis=(1, 3)) < 4 * np.median(im[names[-1]])
    mean = {n: blk(im[n]).mean(axis=(1, 3)) for n in names}
    for n in names[1:]:
        r = np.log2(np.maximum(mean[n], 1e-4) / np.maximum(mean[names[0]], 1e-4))[ok]
        print(f"{n} / {names[0]}: {mean[n][ok].sum() / mean[names[0]][ok].sum():.3f} mean, {2 ** np.median(r):.3f} median, {2 ** np.percentile(r, 10):.3f} … {2 ** np.percentile(r, 90):.3f} (10 … 90 %), rms {np.sqrt((r ** 2).mean()):.3f} stops, {ok.sum()} blocks")
    sheet = Image.new("RGB", (w * len(names), h))
    for i, n in enumerate(names):
        sheet.paste(Image.open(f"{work}/{n}.png"), (i * w, 0))
    sheet.save(f"{work}/compare.png")


main()
