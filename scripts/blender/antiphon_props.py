"""ANTIPHON props: LIT_Candles, PROP_Kelp, PROP_Floats (+ PROP_Float_0..6), PROP_Rope."""
from __future__ import annotations

import math
import random

import bpy

from antiphon_common import Geo, SEED, ValueNoise, lerp, smoothstep

_VN = ValueNoise(SEED + 23)

# ---------------------------------------------------------------------------
# Candles
# ---------------------------------------------------------------------------
# (x, y, z, height, radius, tilt_x, tilt_z)
CANDLE_CLUSTERS = [
    # console candle shelves (matches the warm practicals near the console)
    (-1.24, 2.90, 4.06, 0.22, 0.028), (-1.15, 2.90, 4.13, 0.15, 0.024), (-1.09, 2.90, 4.02, 0.10, 0.021),
    (1.24, 2.90, 4.06, 0.24, 0.029), (1.15, 2.90, 4.13, 0.16, 0.025), (1.09, 2.90, 4.02, 0.11, 0.022),
    # left ledge cluster (floor practical)
    (-5.38, 1.14, 4.66, 0.46, 0.034), (-5.52, 1.14, 4.80, 0.30, 0.028), (-5.22, 1.14, 4.86, 0.18, 0.025),
    (-5.95, 1.14, 5.20, 0.34, 0.031), (-5.78, 1.14, 5.30, 0.20, 0.024),
    # right ledge cluster
    (5.36, 1.14, 4.58, 0.48, 0.034), (5.50, 1.14, 4.74, 0.28, 0.028), (5.20, 1.14, 4.82, 0.17, 0.024),
    (5.90, 1.14, 5.18, 0.36, 0.031), (5.76, 1.14, 5.30, 0.21, 0.025),
    # tower sconces (on the brackets at y = 6.0)
    (-4.26, 6.00, 1.88, 0.30, 0.032), (-4.12, 6.00, 1.90, 0.21, 0.027), (-3.99, 6.00, 1.88, 0.15, 0.024),
    (4.26, 6.00, 1.88, 0.30, 0.032), (4.12, 6.00, 1.90, 0.21, 0.027), (3.99, 6.00, 1.88, 0.15, 0.024),
    # crypt floor clusters behind the grille
    (-3.92, -0.16, 4.00, 0.28, 0.028), (-3.80, -0.16, 3.90, 0.18, 0.024), (-3.98, -0.16, 3.84, 0.12, 0.021),
    (3.94, -0.16, 4.02, 0.26, 0.028), (3.84, -0.16, 3.90, 0.16, 0.023),
    # steps
    (-2.62, 0.90, 4.40, 0.22, 0.027), (-2.48, 0.90, 4.30, 0.14, 0.023),
    (2.60, 0.90, 4.41, 0.24, 0.028), (2.46, 0.90, 4.31, 0.15, 0.023),
    # plinth ledge either side of the console
    (-1.96, 1.20, 4.00, 0.30, 0.030), (-2.12, 1.20, 3.90, 0.19, 0.025),
    (1.96, 1.20, 4.00, 0.30, 0.030), (2.12, 1.20, 3.90, 0.19, 0.025),
]


def _add_candle(geo, x, y, z, h, r, rng):
    # wax body with a melted crown and a few drip beads
    prof = [(r, 0.0), (r * 1.02, 0.02), (r * 1.0, h * 0.55), (r * 1.03, h - 0.035),
            (r * 1.10, h - 0.012), (r * 1.05, h), (r * 0.72, h - 0.004), (r * 0.45, h - 0.014), (0.0, h - 0.016)]
    geo.lathe(prof, "MAT_Wax", center=(x, y, z), axis="Y", segs=10, smooth=True)
    nd = 2 + int(rng.random() * 2.4)
    for d in range(nd):
        a = rng.random() * math.tau
        dl = h * (0.25 + 0.45 * rng.random())
        dx = math.cos(a) * r * 1.02
        dz = math.sin(a) * r * 1.02
        geo.lathe([(r * 0.24, 0.0), (r * 0.27, 0.012), (r * 0.20, dl * 0.7), (r * 0.10, dl), (0.0, dl + 0.008)],
                   "MAT_Wax", center=(x + dx, y + h - 0.02 - dl, z + dz), axis="Y", segs=6, smooth=True)
    # wick
    geo.tube((x, y + h - 0.016, z), (x + 0.004, y + h + 0.026, z), 0.004, 0.0025, "MAT_Ebony", segs=5)
    # flame teardrop
    fy = y + h + 0.022
    geo.lathe([(0.0, 0.0), (0.0065, 0.008), (0.0115, 0.024), (0.0095, 0.042), (0.0045, 0.058), (0.0, 0.070)],
               "MAT_Flame", center=(x, fy, z), axis="Y", segs=8, smooth=True)


def _build_candles():
    geo = Geo("LIT_Candles", seed=SEED + 3)
    rng = random.Random(SEED + 5)
    for (x, y, z, h, r) in CANDLE_CLUSTERS:
        _add_candle(geo, x, y, z, h, r, rng)
    # brass drip pans under the console refrigerators and tower sconces
    for (x, z, y) in [(-1.16, 4.07, 2.90), (1.16, 4.07, 2.90), (-4.12, 1.89, 6.0), (4.12, 1.89, 6.0)]:
        geo.lathe([(0.0, 0.0), (0.115, 0.0), (0.125, 0.012), (0.12, 0.022), (0.0, 0.016)], "MAT_Brass_Aged",
                   center=(x, y - 0.004, z), axis="Y", segs=14, smooth=True)
    # sconce brackets on the towers
    for sx in (-1, 1):
        geo.box(sx * 4.12 - 0.20, sx * 4.12 + 0.20, 5.93, 5.985, 1.68, 1.98, "MAT_Oak_Black")
        geo.box(sx * 4.12 - 0.22, sx * 4.12 + 0.22, 5.975, 5.995, 1.95, 2.005, "MAT_Brass_Aged")
        geo.box(sx * 4.12 - 0.035, sx * 4.12 + 0.035, 5.80, 5.94, 1.69, 1.74, "MAT_Brass_Aged")
    origin = (0.0, 1.6, 4.2)
    return geo, origin


# ---------------------------------------------------------------------------
# Kelp
# ---------------------------------------------------------------------------
KELP_CLUMPS = [
    (-6.2, -1.42, 9.4, 4, 2.6), (5.8, -1.42, 10.8, 4, 2.4), (-3.5, -1.44, 13.4, 3, 2.2),
    (7.2, -1.42, 14.6, 4, 2.5), (-8.0, -1.42, 15.6, 3, 2.3), (3.2, -1.42, 16.2, 3, 2.1),
    (-1.2, -1.44, 17.0, 3, 2.0), (9.0, -1.42, 9.0, 3, 2.2), (-9.6, -1.42, 11.6, 3, 2.4),
]


def _build_kelp():
    geo = Geo("PROP_Kelp", seed=SEED + 7)
    rng = random.Random(SEED + 9)
    for (cx, cy, cz, n, max_len) in KELP_CLUMPS:
        for s in range(n):
            ang = rng.random() * math.tau
            ox = math.cos(ang) * 0.22 * rng.random()
            oz = math.sin(ang) * 0.22 * rng.random()
            length = max_len * (0.62 + 0.38 * rng.random())
            segs = 12
            pts = []
            sway = 0.30 + 0.25 * rng.random()
            ph = rng.random() * math.tau
            for i in range(segs + 1):
                t = i / segs
                y = cy + length * t
                x = cx + ox + math.sin(t * 3.4 + ph) * sway * (0.25 + 0.75 * t)
                z = cz + oz + math.cos(t * 2.7 + ph * 1.3) * sway * 0.7 * (0.2 + 0.8 * t)
                pts.append((x, y, z))
            width = 0.13 + 0.10 * rng.random()
            geo.ribbon(pts, width, "MAT_Kelp", normal_hint=(math.cos(ph), 0.0, math.sin(ph)), taper=True)
            # bladders
            for b in range(3):
                tt = 0.3 + 0.22 * b
                idx = min(segs, int(tt * segs))
                p = pts[idx]
                geo.sphere((p[0] + 0.03, p[1], p[2] + 0.03), 0.026 + 0.012 * rng.random(), "MAT_Kelp",
                            segs=8, rings=5, squash=(1.0, 0.7, 1.0))
    return geo, (0.0, -1.42, 12.8)


# ---------------------------------------------------------------------------
# Floats
# ---------------------------------------------------------------------------
FLOAT_SPECS = [
    (-3.60, 0.76, 7.20, 0.135), (2.40, 0.80, 8.60, 0.120), (-1.20, 0.72, 9.80, 0.140),
    (4.20, 0.78, 10.60, 0.125), (-5.00, 0.74, 12.00, 0.130), (1.20, 0.82, 13.40, 0.118),
    (-2.60, 0.78, 15.20, 0.132),
]
FLOATS_ORIGIN = (0.0, 0.8, 10.0)


def _build_float(index, x, y, z, r):
    geo = Geo(f"PROP_Float_{index}")
    geo.sphere((x, y, z), r, "MAT_Brass_Aged", segs=18, rings=10)
    # equatorial band
    geo.torus((x, y, z), r * 1.005, 0.012, "MAT_Steel_Dark", axis="Y", seg_major=20, seg_minor=6)
    # eye ring on top
    geo.torus((x, y + r * 1.02, z), 0.036, 0.010, "MAT_Steel_Dark", axis="X", seg_major=14, seg_minor=6)
    # short rope tail
    pts = [(x, y + r * 1.02 + 0.03, z + 0.02), (x + 0.02, y + r + 0.10, z + 0.04), (x + 0.05, y + r + 0.17, z + 0.03)]
    geo.tube_path(pts, 0.011, "MAT_Rope", segs=6)
    return geo


# ---------------------------------------------------------------------------
# Rope
# ---------------------------------------------------------------------------
def _braided_rope(geo, pts, radius=0.030, strands=3, twists=5.0, segs=6):
    """Three helical strands braided around a spine polyline."""
    n = len(pts)
    along = [0.0]
    for i in range(1, n):
        along.append(along[-1] + math.dist(pts[i - 1], pts[i]))
    total = along[-1] or 1.0
    # parallel-transport frame
    frames = []
    prev_e1 = None
    for i in range(n):
        a = pts[max(0, i - 1)]
        b = pts[min(n - 1, i + 1)]
        t = (b[0] - a[0], b[1] - a[1], b[2] - a[2])
        L = math.sqrt(sum(c * c for c in t)) or 1.0
        t = (t[0] / L, t[1] / L, t[2] / L)
        if prev_e1 is None:
            ref = (0.0, 1.0, 0.0) if abs(t[1]) < 0.9 else (1.0, 0.0, 0.0)
            e1 = (t[1] * ref[2] - t[2] * ref[1], t[2] * ref[0] - t[0] * ref[2], t[0] * ref[1] - t[1] * ref[0])
        else:
            d = prev_e1[0] * t[0] + prev_e1[1] * t[1] + prev_e1[2] * t[2]
            e1 = (prev_e1[0] - d * t[0], prev_e1[1] - d * t[1], prev_e1[2] - d * t[2])
        l1 = math.sqrt(sum(c * c for c in e1)) or 1.0
        e1 = (e1[0] / l1, e1[1] / l1, e1[2] / l1)
        e2 = (t[1] * e1[2] - t[2] * e1[1], t[2] * e1[0] - t[0] * e1[2], t[0] * e1[1] - t[1] * e1[0])
        frames.append((e1, e2))
        prev_e1 = e1
    for s in range(strands):
        sp = []
        for i, p in enumerate(pts):
            e1, e2 = frames[i]
            ph = math.tau * (twists * along[i] / total + s / strands)
            off = radius * 0.55
            sp.append((p[0] + off * (math.cos(ph) * e1[0] + math.sin(ph) * e2[0]),
                       p[1] + off * (math.cos(ph) * e1[1] + math.sin(ph) * e2[1]),
                       p[2] + off * (math.cos(ph) * e1[2] + math.sin(ph) * e2[2])))
        geo.tube_path(sp, radius * 0.52, "MAT_Rope", segs=segs)


def _build_rope():
    geo = Geo("PROP_Rope", seed=SEED + 13)
    rng = random.Random(SEED + 17)
    # coil on the plinth top, left of the console
    for k, (R, dy) in enumerate([(0.26, 0.0), (0.21, 0.030), (0.16, 0.052), (0.11, 0.068)]):
        pts = []
        for i in range(31):
            a = math.tau * i / 30.0 + k * 0.7
            rr = R + 0.018 * math.sin(a * 3.0 + k)
            pts.append((-2.90 + math.cos(a) * rr, 1.235 + dy + 0.012 * math.sin(a * 2.0 + k), 3.72 + math.sin(a) * rr))
        _braided_rope(geo, pts, radius=0.030, strands=3, twists=14.0, segs=6)
    # rope draped from the left wing cornice to the plinth
    pts = []
    for i in range(19):
        t = i / 18.0
        y = lerp(9.25, 1.30, t)
        x = -3.14 + 0.10 * math.sin(t * 5.0) - 0.16 * math.sin(t * math.pi)
        z = 1.86 + 0.06 * math.cos(t * 4.0)
        pts.append((x, y, z))
    _braided_rope(geo, pts, radius=0.034, strands=3, twists=22.0, segs=6)
    # coil at the foot of the rope
    for k, (R, dy) in enumerate([(0.22, 0.0), (0.16, 0.032), (0.10, 0.055)]):
        pts = []
        for i in range(25):
            a = math.tau * i / 24.0 + k * 1.1
            pts.append((-3.22 + math.cos(a) * (R + 0.015 * math.sin(a * 3 + k)), 1.24 + dy,
                        2.30 + math.sin(a) * R))
        _braided_rope(geo, pts, radius=0.030, strands=3, twists=12.0, segs=6)
    # rope swag along the right ledge
    pts = []
    for i in range(21):
        t = i / 20.0
        x = lerp(5.3, 8.2, t)
        z = lerp(4.35, 4.9, t)
        y = 1.17 + 0.05 + 0.10 * math.sin(t * math.pi) - 0.06 * math.sin(t * 3.0 * math.pi) ** 2
        pts.append((x, y, z))
    _braided_rope(geo, pts, radius=0.032, strands=3, twists=20.0, segs=6)
    # coil on the right ledge
    for k, (R, dy) in enumerate([(0.20, 0.0), (0.14, 0.030)]):
        pts = []
        for i in range(25):
            a = math.tau * i / 24.0 + k * 0.9
            pts.append((6.55 + math.cos(a) * R, 1.18 + dy, 4.68 + math.sin(a) * R))
        _braided_rope(geo, pts, radius=0.030, strands=3, twists=12.0, segs=6)
    return geo, (0.0, 1.25, 3.6)


# ---------------------------------------------------------------------------
# Build
# ---------------------------------------------------------------------------
def build_props(collection):
    objs = {}
    geo, origin = _build_candles()
    objs["LIT_Candles"] = geo.build(collection, origin=origin,
                                     materials=["MAT_Wax", "MAT_Flame", "MAT_Ebony", "MAT_Brass_Aged", "MAT_Oak_Black"])

    geo, origin = _build_kelp()
    objs["PROP_Kelp"] = geo.build(collection, origin=origin, materials=["MAT_Kelp"])

    # floats parent empty + 7 children
    parent = bpy.data.objects.new("PROP_Floats", None)
    parent.empty_display_size = 0.3
    px, py, pz = FLOATS_ORIGIN
    parent.location = (px, -pz, py)
    collection.objects.link(parent)
    objs["PROP_Floats"] = parent
    for i, (x, y, z, r) in enumerate(FLOAT_SPECS):
        geo = _build_float(i, x, y, z, r)
        obj = geo.build(collection, origin=(x, y, z), materials=["MAT_Brass_Aged", "MAT_Steel_Dark", "MAT_Rope"])
        # parent is not at the origin: compute local location relative to the parent
        obj.location = (x - px, -(z - pz), y - py)
        obj.parent = parent
        objs[f"PROP_Float_{i}"] = obj

    geo, origin = _build_rope()
    objs["PROP_Rope"] = geo.build(collection, origin=origin, materials=["MAT_Rope"])
    return objs
