"""
Builds the runtime texture sets: generator -> mip chains -> packed maps -> KTX2 (public/gfx/tex) + sets.json.

  python build.py [set ...] [--encode] [--list]
     --encode   reuse the pixels of the last run (work folder), only pack and encode again

Environment: TEX_WORK  scratch folder (default <tmp>/scope-creep-tex)
             KTXENC    encoder binary (tools/textures/ktxenc/build.sh)
             TEX_OUT   output folder (default public/gfx/tex)

Packing (decoded by src/art/pbr/surface.ts):
  <set>.albedo.ktx2   sRGB colour; alpha = coverage for cut-out sheets, height (1 = highest) of sets for parallax, or
                      the glaze mask of sets whose tint must not touch the joints (`fourth` in sets.json)
  <set>.normal.ktx2   RGB = X, A = Y of the tangent-space normal, x gain (z is reconstructed). Two ETC1S slices:
                      no cross-talk between the axes, and the gain keeps faint relief above the 8-bit floor
  <set>.orm.ktx2      RGB = roughness remapped to `rough`; A = occlusion, or for sets without a colour map the
                      tone (albedo / mean albedo) the vertex or material colour is multiplied with, remapped to `ao`
Colour maps store the difference to the mean hue times `chroma` (>= 1): the five bits per channel of an ETC1S block
then quantise the hue that much finer, so grey concrete does not turn green and pink. The luminance is untouched.
Every map ships its own filtered mips: roughness of a level includes the normal variance that level lost.
"""
import importlib
import json
import os
import subprocess
import sys
import tempfile
import time

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from kit import F, _half, lin2srgb, mip_albedo, mip_data, mip_normal_orm, write_mips  # noqa: E402

ROOT = os.path.abspath(os.path.join(HERE, "../.."))
OUT = os.environ.get("TEX_OUT", os.path.join(ROOT, "public/gfx/tex"))
WORK = os.environ.get("TEX_WORK", os.path.join(tempfile.gettempdir(), "scope-creep-tex"))
KTXENC = os.environ.get("KTXENC", "ktxenc")
# rate-distortion trade-off of the encoder: selectors, endpoints (its defaults, 1.25 and 1.5, cost a third more for no visible gain)
RDO = os.environ.get("TEX_RDO", "3,2.5").split(",")

# name: generator, maps (a colour, n normal, o roughness + occlusion/tone), q = quality of a / n / o,
#       half / nhalf = extra halvings of the roughness / normal map, sat = saturation, kw = generator arguments,
#       share = take relief and roughness from that set (this one brings only another colour)
SETS = {
    # floors and walls
    "wood": dict(gen="wood.floor", maps="ano", q=(120, 60, 60), half=1),
    "carpet": dict(gen="soft.carpet", maps="no", q=(0, 80, 110), half=0),
    "plaster": dict(gen="hard.plaster", maps="no", q=(0, 100, 90), half=1),
    "ceiling": dict(gen="hard.ceiling", maps="no", q=(0, 110, 160), half=0),
    "concrete": dict(gen="hard.concrete", maps="ano", q=(120, 70, 70), half=1),
    "concreteFloor": dict(gen="hard.concrete_floor", maps="ano", q=(120, 90, 90), half=1, nhalf=1),
    "porcelain": dict(gen="hard.porcelain", maps="ano", q=(100, 60, 120), half=1),
    "hazard": dict(gen="hard.hazard", maps="ano", q=(110, 80, 90), half=1),
    "whiteboard": dict(gen="hard.whiteboard", maps="ano", q=(140, 40, 140), half=0),
    "lightPanel": dict(gen="hard.light_panel", maps="an", q=(140, 80, 0), half=1),
    "blueprint": dict(gen="hard.blueprint", maps="ano", q=(120, 40, 50), half=1),
    "grass": dict(gen="soft.grass", maps="ano", q=(120, 60, 50), half=1),
    # wood and board
    "oak": dict(gen="wood.oak", maps="ano", q=(110, 70, 70), half=2, nhalf=1, kw=dict(n=2048)),
    "walnut": dict(gen="wood.walnut", maps="ano", q=(110, 70, 70), half=2, nhalf=1, kw=dict(n=2048)),
    "birch": dict(gen="wood.birch", maps="ano", q=(110, 60, 70), half=2, nhalf=1, sat=0.8, kw=dict(n=2048)),
    "ply": dict(gen="wood.ply", maps="an", q=(120, 70, 0), half=1, sat=0.88),
    "cardboard": dict(gen="soft.cardboard", maps="ano", q=(120, 80, 60), half=1, sat=0.84),
    "corrugated": dict(gen="soft.corrugated", maps="an", q=(120, 80, 0), half=1),
    "paper": dict(gen="soft.paper", maps="no", q=(0, 80, 60), half=1),
    "cork": dict(gen="soft.cork", maps="an", q=(110, 80, 0), half=1, sat=0.82),
    # metal
    "metal": dict(gen="hard.metal", maps="no", q=(0, 90, 150), half=0),
    "steel": dict(gen="hard.steel", maps="no", q=(0, 70, 130), half=0),
    "perf": dict(gen="hard.perf", maps="an", q=(120, 80, 0), half=0),
    "louver": dict(gen="hard.louver", maps="no", q=(0, 80, 90), half=0),
    # coatings
    "paint": dict(gen="hard.paint", maps="no", q=(0, 110, 90), half=0),
    "plastic": dict(gen="hard.plastic", maps="no", q=(0, 90, 60), half=1),
    "rubber": dict(gen="hard.rubber", maps="no", q=(0, 90, 60), half=1),
    "gloss": dict(gen="hard.gloss", maps="no", q=(0, 110, 90), half=0),
    # textiles
    "fabric": dict(gen="soft.fabric", maps="no", q=(0, 90, 130), half=0),
    "boucle": dict(gen="soft.boucle", maps="no", q=(0, 90, 130), half=0),
    "velvet": dict(gen="soft.velvet", maps="no", q=(0, 90, 90), half=0),
    "felt": dict(gen="soft.felt", maps="no", q=(0, 90, 130), half=0),
    "leather": dict(gen="soft.leather", maps="no", q=(0, 100, 130), half=0),
    "mesh": dict(gen="soft.mesh", maps="an", q=(110, 80, 0), half=0),
    "rug": dict(gen="soft.rug", maps="a", q=(110, 0, 0), half=0),
    # stone and growth
    "stone": dict(gen="hard.stone", maps="ano", q=(120, 50, 70), half=1),
    "marble": dict(gen="rock.marble", maps="ano", q=(120, 60, 60), half=2, nhalf=2),
    "terrazzo": dict(gen="rock.terrazzo", maps="ano", q=(110, 50, 80), half=1, nhalf=1),
    "soil": dict(gen="soft.soil", maps="an", q=(110, 80, 0), half=1),
    "leaf": dict(gen="soft.leaf", maps="ano", q=(110, 90, 80), half=1),
    # architectural finishes (src/art/pbr/finishes.ts)
    "brick": dict(gen="masonry.brick", maps="ano", q=(120, 80, 60), half=1),
    "brickWhite": dict(gen="masonry.brick_white", maps="a", q=(120, 0, 0), half=1, share="brick"),
    "glazedBrick": dict(gen="masonry.glazed_brick", maps="ano", q=(110, 90, 80), half=0),
    "zellige": dict(gen="masonry.zellige", maps="ano", q=(110, 110, 80), half=0),
    "subway": dict(gen="masonry.subway", maps="ano", q=(110, 100, 80), half=0),
    "quarry": dict(gen="masonry.quarry", maps="ano", q=(120, 70, 70), half=0),
    "raisedFloor": dict(gen="masonry.raised_floor", maps="ano", q=(110, 60, 70), half=1),
    "boardConcrete": dict(gen="sheets.board_concrete", maps="ano", q=(110, 80, 60), half=1),
    "limewash": dict(gen="sheets.limewash", maps="no", q=(0, 80, 110), half=0),
    "epoxy": dict(gen="sheets.epoxy", maps="no", q=(0, 90, 90), half=0),
    "wallpaper": dict(gen="sheets.wallpaper", maps="no", q=(0, 80, 150), half=0),
    "perfPanel": dict(gen="sheets.perf_panel", maps="no", q=(0, 110, 160), half=0),
    "blackSteel": dict(gen="sheets.black_steel", maps="ano", q=(170, 90, 120), half=0),
    "rivetSteel": dict(gen="sheets.rivet_steel", maps="ano", q=(130, 100, 110), half=1),
    "parquet": dict(gen="wood.parquet", maps="ano", q=(120, 60, 60), half=1),
    "travertine": dict(gen="rock.travertine", maps="ano", q=(120, 60, 70), half=1, nhalf=1),
    "marbleGreen": dict(gen="rock.marble_green", maps="a", q=(110, 0, 0), half=0, share="marble"),
    "marbleDark": dict(gen="rock.marble_dark", maps="a", q=(120, 0, 0), half=0, share="marble"),
    "limestone": dict(gen="rock.limestone", maps="ano", q=(120, 60, 70), half=1),
    "vct": dict(gen="rock.vct", maps="no", q=(0, 80, 130), half=0),
    "plush": dict(gen="soft.plush", maps="no", q=(0, 80, 120), half=0),
}


def generate(name):
    f = os.path.join(WORK, name + ".npz")
    if "--encode" in sys.argv and os.path.exists(f):
        z = np.load(f)
        d = {k: z[k] for k in z.files if k != "mm"}
        return d, z["mm"].tolist()
    mod, fn = SETS[name]["gen"].split(".")
    d = getattr(importlib.import_module(mod), fn)(**SETS[name].get("kw", {}))
    t = d.pop("tile")
    d = {k: np.asarray(v, np.float32) for k, v in d.items() if k in ("albedo", "normal", "rough", "ao", "alpha", "metal", "mask", "relief")}
    np.savez(f, mm=[t.mw, t.mh], **{k: v.astype(np.float16) for k, v in d.items()})
    return d, [t.mw, t.mh]


def encode(name, m, levels, q, srgb, alpha):
    raw = os.path.join(WORK, f"{name}.{m}.mips")
    write_mips(raw, levels)
    out = os.path.join(OUT, f"{name}.{m}.ktx2")
    r = subprocess.run([KTXENC, "enc", raw, out + ".tmp", "etc1s", f"q={q}", "effort=3", f"selrdo={RDO[0]}", f"endrdo={RDO[1]}", f"srgb={int(srgb)}", f"alpha={int(alpha)}", "threads=2"], capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"{name}.{m}: {r.stdout}{r.stderr}")
    os.replace(out + ".tmp", out)
    os.remove(raw)
    return os.path.getsize(out)


def u8(a):
    return np.clip(np.round(a * 255), 0, 255).astype(np.uint8)


def r4(v):
    return float(f"{v:.4g}")


def build(name):
    t0 = time.time()
    S = SETS[name]
    d, mm = generate(name)
    alb, nrm, rough = d["albedo"].astype(F), d["normal"].astype(F), d["rough"].astype(F)
    alpha = d["alpha"].astype(F) if "alpha" in d else None
    fourth = next((k for k in ("mask", "relief") if k in d), None)
    data = d[fourth].astype(F) if fourth else None
    metal = float(np.asarray(d.get("metal", 0.0)).mean())
    if "sat" in S:
        g = (alb @ np.array([0.2126, 0.7152, 0.0722], F))[..., None]
        alb = np.clip(g + (alb - g) * S["sat"], 0, 1).astype(F)
    lum = alb @ np.array([0.2126, 0.7152, 0.0722], F)
    weight = alpha if alpha is not None else data if fourth == "mask" else None
    mean = (alb * (weight[..., None] if weight is not None else 1)).reshape(-1, 3).mean(0) / (weight.mean() if weight is not None else 1)
    info = dict(metres=[r4(mm[0] / 1000), r4(mm[1] / 1000)], size=[int(lum.shape[1]), int(lum.shape[0])], mean=[r4(v) for v in mean])
    if metal:
        info["metal"] = r4(metal)
    if fourth:
        info["fourth"] = fourth
    if "share" in S:
        info["share"] = S["share"]
    size = {}
    if "a" in S["maps"]:
        # hue relative to the mean, amplified as far as the colours stay inside the gamut
        W = np.array([0.2126, 0.7152, 0.0722], F)
        T = (mean / (mean @ W)).astype(F)
        ref = lum[..., None] * T
        dev = (alb - ref).reshape(-1, 3)[::7]
        r7 = ref.reshape(-1, 3)[::7]
        room = np.where(dev > 0, (1 - r7), r7) / np.maximum(np.abs(dev), 1e-4)
        g = float(np.clip(np.percentile(room.min(-1), 0.5), 1, S.get("chroma", 4)))
        g = 1.0 if alpha is not None or fourth == "mask" or g < 1.25 else round(g, 2)
        info["chroma"] = g
        if g > 1:
            alb = np.clip(ref + (alb - ref) * g, 0, 1)
        size["albedo"] = encode(name, "albedo", mip_albedo(alb, alpha) if data is None else mip_data(alb, data), S["q"][0], True, alpha is not None or data is not None)
        aux, info["occ"] = d["ao"].astype(F), "ao"
    else:
        aux, info["occ"] = lum / lum.mean(), "tone"
    nl, _ = mip_normal_orm(nrm, aux, rough, 0, 0)
    if "n" in S["maps"]:
        xy = np.concatenate([np.abs(nl[0][..., :2]).ravel()])
        gain = float(np.clip(0.94 / max(np.percentile(xy, 99.8), 1e-3), 1.0, 12.0))
        info["gain"] = r4(gain)
        lv = [np.stack([u8(0.5 + 0.5 * np.clip(l[..., 0] * gain, -1, 1))] * 3 + [u8(0.5 + 0.5 * np.clip(l[..., 1] * gain, -1, 1))], -1) for l in nl[S.get("nhalf", 0):]]
        size["normal"] = encode(name, "normal", lv, S["q"][1], False, True)
    # roughness and occlusion chains in float (their range is remapped after filtering)
    R, O = [], []
    nn, a2, o = nrm, np.clip(rough, 0.02, 1) ** 4, aux
    while True:
        ln = np.linalg.norm(nn, axis=-1)
        var = np.clip((1 - ln) / np.maximum(ln, 1e-3), 0, 1)
        R.append(np.clip(a2 + var, 0, 1) ** 0.25)
        O.append(o)
        if nn.shape[0] == 1 and nn.shape[1] == 1:
            break
        nn, a2, o = _half(nn), _half(a2), _half(o)
    if "o" in S["maps"]:
        k = S["half"]
        R, O = R[k:], O[k:]
        r0, r1 = min(np.percentile(R[0], 0.1), min(l.min() for l in R[2:])), max(np.percentile(R[0], 99.9), max(l.max() for l in R[2:]))
        r1 = max(r1, r0 + 0.02)
        a0, a1 = float(np.percentile(O[0], 0.1)), float(np.percentile(O[0], 99.9))
        has = a1 - a0 > 0.03
        info["rough"] = [r4(r0), r4(r1 - r0)]
        info["ao"] = [r4(a0), r4(a1 - a0)] if has else None
        lv = [np.stack([u8((r - r0) / (r1 - r0))] * 3 + [u8((o - a0) / max(a1 - a0, 1e-6)) if has else np.full(o.shape, 255, np.uint8)], -1) for r, o in zip(R, O)]
        size["orm"] = encode(name, "orm", lv, S["q"][2], False, has)
    else:
        info["rough"] = [r4(float(rough.mean())), 0]
        info["ao"] = None
    info["maps"] = list(size)
    info["bytes"] = sum(size.values())
    print(f"{name:14s} {sum(size.values()) / 1024:7.0f} KB  {({k: round(v / 1024) for k, v in size.items()})}  gain {info.get('gain')} rough {info['rough']} {info['occ']} {info['ao']}  {time.time() - t0:.0f}s", flush=True)
    return info


def main():
    if os.environ.get("TEX_Q"):  # e.g. "40,30,40": try other qualities without touching the table
        q = tuple(int(v) for v in os.environ["TEX_Q"].split(","))
        for a in SETS.values():
            a["q"] = q
    names = [a for a in sys.argv[1:] if not a.startswith("--")] or list(SETS)
    if "--list" in sys.argv:
        print("\n".join(SETS))
        return
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(WORK, exist_ok=True)
    for n in names:
        info = build(n)
        # several runs may work side by side: merge into the table at the last moment
        with open(os.path.join(tempfile.gettempdir(), "scope-creep-sets.lock"), "w") as lock:
            import fcntl
            fcntl.flock(lock, fcntl.LOCK_EX)
            p = os.path.join(HERE, "sets.json")
            table = json.load(open(p)) if os.path.exists(p) else {}
            table[n] = info
            table = {k: table[k] for k in SETS if k in table}
            with open(p + ".tmp", "w") as f:
                f.write("{\n" + ",\n".join(f" {json.dumps(k)}: {json.dumps(v)}" for k, v in table.items()) + "\n}\n")
            os.replace(p + ".tmp", p)
    total = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT) if f.endswith(".ktx2"))
    print(f"tex total {total / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
