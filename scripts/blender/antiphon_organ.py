"""ANTIPHON organ: ORG_Case, the four pipe ranks, ORG_Console, 24 keys, 4 stops, gauge needle,
swell shutters and hotspot anchors. Authored in runtime/glTF coordinates (metres, +Y up, +Z to viewer)."""
from __future__ import annotations

import math

import bpy

from antiphon_common import (Geo, MANUAL_MIDIS, SEED, clamp, lerp, node_suffix, note_name,
                              smoothstep)

# ---------------------------------------------------------------------------
# Layout constants
# ---------------------------------------------------------------------------
CASE_X = 4.8
PLINTH_TOP = 1.2
PLINTH_FRONT = 4.2
CRYPT_X = 4.15
CRYPT_Y0 = -0.25
CRYPT_Y1 = 1.05
CRYPT_Z0 = 0.55
CROWN_Y = 13.0

OCULUS = (-3.5, 16.5, -4.5)
HOTSPOTS = {
    "console": [0.0, 2.2, 4.2],
    "vitrum": [0.0, 4.8, 1.4],
    "turbine": [0.0, 0.8, 3.4],
    "oculus": [-3.5, 16.5, -4.5],
}

UNDA_W_KEYS = [(0.0, 0.70), (0.55, 0.82), (1.15, 1.0), (1.55, 1.0), (1.9, 0.90),
                 (2.4, 0.72), (2.9, 0.52), (3.4, 0.33), (3.8, 0.14), (4.05, 0.0)]


def _curve(z, keys):
    if z <= keys[0][0]:
        return keys[0][1]
    for (z0, v0), (z1, v1) in zip(keys, keys[1:]):
        if z <= z1:
            return lerp(v0, v1, smoothstep(z0, z1, z))
    return keys[-1][1]


def unda_weight(x):
    return _curve(abs(x), UNDA_W_KEYS)


def _layout(gap, radius_fn, x_span=3.9):
    """Symmetric 24-pipe layout: place pipes from the centre outwards using their radii."""
    xs = [(-x_span + 2.0 * x_span * k / 23.0) for k in range(24)]
    for _ in range(5):
        rs = [radius_fn(x) for x in xs]
        new = [0.0] * 24
        new[11] = -(rs[11] + gap) * 0.5
        new[12] = (rs[11] + gap) * 0.5
        for k in range(10, -1, -1):
            new[k] = new[k + 1] - (rs[k] + rs[k + 1] + gap)
        for k in range(13, 24):
            new[k] = new[k - 1] + (rs[k] + rs[k - 1] + gap)
        mid = 0.5 * (new[0] + new[23])
        xs = [x - mid for x in new]
    return xs


def layout_unda():
    def radius(x):
        return 0.075 + 0.096 * unda_weight(x)

    xs = _layout(0.060, radius)
    out = []
    for k, midi in enumerate(MANUAL_MIDIS):
        x = xs[k]
        w = unda_weight(x)
        h = 1.70 + 10.10 * w
        out.append({"midi": midi, "note": note_name(midi), "x": x, "h": h, "r": 0.075 + 0.096 * w, "y0": 1.2, "z": 2.30})
    return out


def layout_vox():
    def radius(x):
        return 0.070 + 0.075 * unda_weight(x)

    xs = _layout(0.055, radius, x_span=3.75)
    out = []
    for k, midi in enumerate(MANUAL_MIDIS):
        x = xs[k]
        w = unda_weight(x)
        h = 2.40 + 8.00 * w
        out.append({"midi": midi, "note": note_name(midi), "x": x, "h": h, "r": 0.070 + 0.075 * w, "y0": 1.35, "z": 1.35})
    return out


def vitrum_arc_z(x):
    return 3.66 - 0.10 * x * x


def layout_vitrum():
    out = []
    for k, midi in enumerate(MANUAL_MIDIS):
        t = abs(k - 11.5) / 11.5
        x = -2.55 + 5.10 * k / 23.0
        h = 2.40 + 3.10 * (1.0 - t)
        out.append({"midi": midi, "note": note_name(midi), "x": x, "h": h, "r": 0.055 + 0.050 * (h - 2.4) / 3.1,
                    "y0": 3.12, "z": vitrum_arc_z(x)})
    return out


def layout_tonitrus():
    specs = [(38, -4.46, 7.50, 0.125), (45, -4.11, 6.90, 0.115), (50, 4.11, 6.40, 0.115), (57, 4.46, 5.80, 0.125)]
    return [{"midi": m, "note": note_name(m), "x": x, "h": h, "r": r, "y0": 1.2, "z": 2.18} for (m, x, h, r) in specs]


# ---------------------------------------------------------------------------
# Small organ parts
# ---------------------------------------------------------------------------
def _ellipse(geo, cx, cy, z, rx, ry, mat, segs=14):
    verts = [(cx, cy, z)]
    for i in range(segs):
        a = math.tau * i / segs
        verts.append((cx + math.cos(a) * rx, cy + math.sin(a) * ry, z))
    faces = [(0, 1 + i, 1 + (i + 1) % segs) for i in range(segs)]
    geo.add(verts, faces, mat, smooth=False)


def _add_mouth(geo, x, mouth_y, z_front, r):
    """Dark mouth opening plus brass upper/lower lips (the lip ring comes from GN_PipeMouths)."""
    _ellipse(geo, x, mouth_y, z_front + 0.006, 0.60 * r, 0.33 * r, "MAT_Ebony", segs=14)
    geo.box(x - 0.70 * r, x + 0.70 * r, mouth_y + 0.33 * r, mouth_y + 0.42 * r,
            z_front - 0.004, z_front + 0.020, "MAT_Brass_Aged")
    geo.box(x - 0.62 * r, x + 0.62 * r, mouth_y - 0.44 * r, mouth_y - 0.37 * r,
            z_front - 0.004, z_front + 0.016, "MAT_Brass_Aged")


def _column(geo, x, z, y0, y1, r, mat="MAT_Oak_Black"):
    H = y1 - y0
    prof = [
        (r * 1.55, 0.00), (r * 1.55, 0.07), (r * 1.42, 0.10), (r * 1.30, 0.15),
        (r * 1.22, 0.20), (r * 1.18, 0.26), (r * 1.08, 0.34),
        (r * 1.00, 0.42), (r * 0.96, H * 0.50), (r * 1.00, H - 0.42),
        (r * 1.08, H - 0.34), (r * 1.20, H - 0.26), (r * 1.28, H - 0.20),
        (r * 1.24, H - 0.14), (r * 1.42, H - 0.10), (r * 1.55, H - 0.06), (r * 1.55, H),
    ]
    geo.lathe(prof, mat, center=(x, y0, z), axis="Y", segs=16, smooth=True)
    # gilded necking rings
    geo.torus((x, y0 + 0.30, z), r * 1.14, 0.018, "MAT_Brass_Aged", axis="Y", seg_major=16, seg_minor=6)
    geo.torus((x, y1 - 0.30, z), r * 1.14, 0.018, "MAT_Brass_Aged", axis="Y", seg_major=16, seg_minor=6)


def _rosette(geo, x, y, z, R, mat="MAT_Brass_Aged"):
    prof = [(R, 0.0), (R, 0.022), (R * 0.86, 0.030), (R * 0.80, 0.050), (R * 0.60, 0.056),
            (R * 0.52, 0.072), (R * 0.34, 0.078), (R * 0.26, 0.092), (R * 0.10, 0.098), (0.0, 0.105)]
    geo.lathe(prof, mat, center=(x, y, z), axis="Z", segs=16, smooth=True)
    for k in range(8):
        a = math.tau * k / 8
        geo.sphere((x + math.cos(a) * R * 0.62, y + math.sin(a) * R * 0.62, z + 0.058), R * 0.17,
                    mat, segs=8, rings=5, squash=(1.0, 1.0, 0.6))


def _finial(geo, x, y, z, s=1.0, mat="MAT_Brass_Aged"):
    prof = [(0.0, 0.0), (0.11 * s, 0.0), (0.125 * s, 0.035 * s), (0.075 * s, 0.075 * s),
            (0.050 * s, 0.13 * s), (0.085 * s, 0.20 * s), (0.135 * s, 0.32 * s), (0.145 * s, 0.42 * s),
            (0.10 * s, 0.54 * s), (0.042 * s, 0.62 * s), (0.060 * s, 0.68 * s), (0.040 * s, 0.74 * s), (0.0, 0.80 * s)]
    geo.lathe(prof, mat, center=(x, y, z), axis="Y", segs=14, smooth=True)


def _cornice_x(geo, x0, x1, y, z_front, depth=0.30, height=0.42, mat="MAT_Oak_Black"):
    z0 = z_front - depth
    poly = [(y, z0), (y, z_front), (y + 0.22 * height, z_front + 0.025),
            (y + 0.46 * height, z_front + 0.065), (y + 0.68 * height, z_front + 0.125),
            (y + 0.86 * height, z_front + 0.175), (y + height, z_front + 0.20),
            (y + height, z0)]
    geo.extrude(poly, "X", x0, x1, mat, smooth=False)


def _dentils_x(geo, x0, x1, y, z, h=0.11, w=0.075, step=0.15, d=0.07, mat="MAT_Oak_Black"):
    n = int((x1 - x0 - 0.06) / step)
    if n < 1:
        return
    start = x0 + ((x1 - x0) - (n - 1) * step) * 0.5
    for i in range(n):
        cx = start + i * step
        geo.box(cx - w * 0.5, cx + w * 0.5, y, y + h, z, z + d, mat)


# ---------------------------------------------------------------------------
# ORG_Case
# ---------------------------------------------------------------------------
def _build_case(geo):
    X = CASE_X
    # ---- crypt / plinth frame (the crypt bay stays open: x +-4.15, y -0.25..1.05, z 0.55..4.2)
    for sx in (-1, 1):
        x0, x1 = (CRYPT_X, X) if sx > 0 else (-X, -CRYPT_X)
        geo.box(x0, x1, CRYPT_Y0, PLINTH_TOP, 0.55, PLINTH_FRONT - 0.02, "MAT_Oak_Black")
        # carved pilaster on the plinth front
        geo.box(sx * (X - 0.11) if sx > 0 else -X, X if sx > 0 else -(X - 0.11),
                CRYPT_Y0, PLINTH_TOP, PLINTH_FRONT - 0.02, PLINTH_FRONT + 0.10, "MAT_Oak_Black")
        # barnacles near the waterline on the plinth feet
        geo.set_attr("barnacle_density", 1.0)
        geo.box(x0, x1, CRYPT_Y0, 0.42, PLINTH_FRONT - 0.02, PLINTH_FRONT + 0.02, "MAT_Oak_Black")
        geo.set_attr("barnacle_density", 0.0)
    # lintel over the crypt opening
    geo.box(-CRYPT_X, CRYPT_X, CRYPT_Y1, PLINTH_TOP, 0.55, PLINTH_FRONT - 0.02, "MAT_Oak_Black")
    # plinth top deck
    geo.box(-X, X, PLINTH_TOP - 0.10, PLINTH_TOP, -1.6, PLINTH_FRONT, "MAT_Oak_Black")
    # moulded plinth cornice in front of the crypt opening
    _cornice_x(geo, -X - 0.06, X + 0.06, 1.02, PLINTH_FRONT, depth=0.22, height=0.24, mat="MAT_Oak_Black")
    # brass bead along the plinth lip
    geo.box(-X - 0.06, X + 0.06, 1.09, 1.125, PLINTH_FRONT + 0.10, PLINTH_FRONT + 0.14, "MAT_Brass_Aged")
    # dais in front of the console (over the top step)
    geo.box(-1.08, 1.08, 0.82, PLINTH_TOP, PLINTH_FRONT, 4.98, "MAT_Oak_Black")
    geo.box(-1.10, 1.10, PLINTH_TOP - 0.07, PLINTH_TOP, PLINTH_FRONT, 5.00, "MAT_Oak_Black")
    geo.box(-1.10, 1.10, PLINTH_TOP - 0.085, PLINTH_TOP - 0.065, 4.99, 5.005, "MAT_Brass_Aged")

    # ---- main case body
    # back wall & side walls & interior back panel
    geo.box(-X, X, PLINTH_TOP, 10.55, -1.6, -1.42, "MAT_Oak_Black")
    for sx in (-1, 1):
        a = X - 0.20
        geo.box(sx * a if sx > 0 else -X, X if sx > 0 else -a, PLINTH_TOP, 10.55, -1.6, 1.62, "MAT_Oak_Black")
    geo.box(-X + 0.18, X - 0.18, PLINTH_TOP, 10.30, 0.70, 0.84, "MAT_Oak_Black")
    # interior vertical mullions on the back panel
    for k in range(-6, 7):
        geo.box(k * 0.70 - 0.035, k * 0.70 + 0.035, PLINTH_TOP + 0.2, 10.1, 0.84, 0.90, "MAT_Oak_Black")

    # pipe impost rail (in front of the pipe feet)
    geo.box(-X, X, PLINTH_TOP, 1.56, 2.02, 2.50, "MAT_Oak_Black")
    _cornice_x(geo, -X, X, 1.56, 2.50, depth=0.50, height=0.14, mat="MAT_Oak_Black")
    geo.box(-X, X, 1.47, 1.50, 2.50, 2.54, "MAT_Brass_Aged")

    # tower & wing volumes (front faces step forward)
    # side towers
    for sx in (-1, 1):
        xa, xb = (3.45, X) if sx > 0 else (-X, -3.45)
        geo.box(xa, xb, PLINTH_TOP, 10.45, 1.30, 1.66, "MAT_Oak_Black")
        _cornice_x(geo, xa - 0.05, xb + 0.05, 10.42, 1.70, depth=0.34, height=0.44, mat="MAT_Oak_Black")
        _dentils_x(geo, xa, xb, 10.22, 1.66, h=0.12, w=0.085, step=0.17, d=0.08)
        # raised panel frame on the tower front
        geo.box(xa + 0.12, xb - 0.12, 2.2, 2.32, 1.66, 1.70, "MAT_Oak_Black")
        geo.box(xa + 0.12, xb - 0.12, 9.72, 9.84, 1.66, 1.70, "MAT_Oak_Black")
        geo.box(xa + 0.12, xa + 0.24, 2.2, 9.84, 1.66, 1.70, "MAT_Oak_Black")
        geo.box(xb - 0.24, xb - 0.12, 2.2, 9.84, 1.66, 1.70, "MAT_Oak_Black")
    # wings
    for sx in (-1, 1):
        xa, xb = (1.95, 3.45) if sx > 0 else (-3.45, -1.95)
        geo.box(xa, xb, PLINTH_TOP, 9.35, 1.18, 1.60, "MAT_Oak_Black")
        _cornice_x(geo, xa - 0.04, xb + 0.04, 9.32, 1.64, depth=0.30, height=0.36, mat="MAT_Oak_Black")
        _dentils_x(geo, xa, xb, 9.16, 1.60, h=0.10, w=0.075, step=0.15, d=0.07)
    # central tower
    geo.box(-1.95, 1.95, PLINTH_TOP, 11.02, 1.32, 1.72, "MAT_Oak_Black")
    _cornice_x(geo, -2.00, 2.00, 10.98, 1.76, depth=0.36, height=0.40, mat="MAT_Oak_Black")
    _dentils_x(geo, -1.95, 1.95, 10.78, 1.72, h=0.12, w=0.085, step=0.17, d=0.08)

    # carved crown backboard and trefoil crest (crown at y = 13.0)
    geo.box(-1.15, 1.15, 10.95, 12.95, 1.18, 1.34, "MAT_Oak_Black")
    cy, cz = 12.37, 1.38
    for k in range(3):
        a = math.radians(90 + k * 120)
        rx = math.cos(a) * 0.30
        ry = math.sin(a) * 0.30
        geo.torus((rx, cy + ry, cz), 0.28, 0.050, "MAT_Oak_Black", axis="Z", seg_major=22, seg_minor=8)
        geo.torus((rx, cy + ry, cz + 0.045), 0.28, 0.022, "MAT_Brass_Aged", axis="Z", seg_major=22, seg_minor=6)
    _rosette(geo, 0.0, cy, cz + 0.02, 0.15)

    # gilded finials
    _finial(geo, -4.12, 10.84, 1.52, s=1.05)
    _finial(geo, 4.12, 10.84, 1.52, s=1.05)
    _finial(geo, -1.74, 11.36, 1.56, s=0.86)
    _finial(geo, 1.74, 11.36, 1.56, s=0.86)

    # columns (in front of the pipe plane)
    for sx in (-1, 1):
        _column(geo, sx * 1.99, 2.66, 1.62, 11.02, 0.135)
        _column(geo, sx * 3.45, 2.66, 1.62, 9.38, 0.125)
        _column(geo, sx * 4.66, 2.66, 1.62, 10.48, 0.125)

    # brass rosettes on the towers / wings
    for (rx, ry, rz, rr) in [(-2.70, 6.30, 1.60, 0.21), (2.70, 6.30, 1.60, 0.21),
                              (-4.12, 9.15, 1.70, 0.19), (4.12, 9.15, 1.70, 0.19),
                              (-2.70, 8.55, 1.60, 0.15), (2.70, 8.55, 1.60, 0.15)]:
        _rosette(geo, rx, ry, rz, rr)

    # carved lower-case panels between the console and the towers
    for sx in (-1, 1):
        xa, xb = (1.72, 3.36) if sx > 0 else (-3.36, -1.72)
        geo.box(xa, xb, 1.62, 2.02, 1.96, 2.08, "MAT_Oak_Black")
        geo.box(xa + 0.10, xb - 0.10, 1.70, 1.75, 2.08, 2.12, "MAT_Brass_Aged")
        geo.box(xa + 0.10, xa + 0.15, 1.70, 1.94, 2.08, 2.12, "MAT_Brass_Aged")
        geo.box(xb - 0.15, xb - 0.10, 1.70, 1.94, 2.08, 2.12, "MAT_Brass_Aged")
        _rosette(geo, (xa + xb) * 0.5, 1.82, 2.10, 0.085)

    # putlog / oak beam brackets under the wings
    for sx in (-1, 1):
        geo.box(sx * 1.95 - 0.09 if sx > 0 else -1.95 - 0.09, sx * 1.95 + 0.09 if sx > 0 else -1.95 + 0.09,
                2.02, 2.32, 1.55, 2.20, "MAT_Oak_Black")


# ---------------------------------------------------------------------------
# Pipe ranks
# ---------------------------------------------------------------------------
def _pipe_common(geo, p, mouth_y):
    r = p["r"]
    zf = p["z"] + r
    _add_mouth(geo, p["x"], mouth_y, zf, r)


def _build_unda_pipes():
    geo = Geo("ORG_Pipes_Unda")
    pipes = layout_unda()
    anchors = []
    for p in pipes:
        x, y0, h, r, z = p["x"], p["y0"], p["h"], p["r"], p["z"]
        top = y0 + h
        mouth_y = y0 + clamp(0.10 * h + 0.20, 0.42, 1.35)
        foot = mouth_y - y0
        # conical foot + cylindrical resonator with slight taper
        prof = [
            (r * 0.30, 0.0), (r * 0.36, foot * 0.25), (r * 0.58, foot * 0.62), (r * 0.92, foot * 0.94),
            (r, foot), (r * 0.995, foot + 0.06),
            (r * 0.98, h - 0.30), (r * 0.94, h - 0.06), (r * 0.86, h), (0.0, h),
        ]
        geo.lathe(prof, "MAT_Tin_Unda", center=(x, y0, z), axis="Y", segs=20, smooth=True)
        # brass tuning collar near the top
        geo.lathe([(r * 1.045, h - 0.24), (r * 1.075, h - 0.22), (r * 1.075, h - 0.14), (r * 1.045, h - 0.12)],
                   "MAT_Brass_Aged", center=(x, y0, z), axis="Y", segs=20, smooth=True)
        # mouth lip work + dark mouth
        _pipe_common(geo, p, mouth_y)
        anchors.append({"midi": p["midi"], "note": p["note"],
                         "position": [round(x, 4), round(mouth_y, 4), round(z + r, 4)]})
    return geo, anchors


def _build_vox_pipes():
    geo = Geo("ORG_Pipes_Vox")
    pipes = layout_vox()
    anchors = []
    for p in pipes:
        x, y0, h, r, z = p["x"], p["y0"], p["h"], p["r"], p["z"]
        top = y0 + h
        mouth_y = y0 + clamp(0.09 * h + 0.18, 0.40, 1.15)
        foot = mouth_y - y0
        prof = [
            (r * 0.32, 0.0), (r * 0.40, foot * 0.3), (r * 0.68, foot * 0.68), (r * 0.94, foot * 0.95),
            (r, foot), (r, h - 0.24), (r * 0.96, h - 0.20), (r * 0.96, h - 0.12), (0.0, h - 0.12),
        ]
        geo.lathe(prof, "MAT_Tin_Vox", center=(x, y0, z), axis="Y", segs=18, smooth=True)
        # wooden stopper + turned handle
        geo.lathe([(r * 0.88, h - 0.22), (r * 0.90, h - 0.12), (r * 0.62, h - 0.08),
                    (r * 0.26, h - 0.05), (r * 0.30, h - 0.015), (r * 0.20, h + 0.02), (0.0, h + 0.03)],
                   "MAT_Oak_Black", center=(x, y0, z), axis="Y", segs=14, smooth=True)
        geo.torus((x, y0 + h - 0.20, z), r * 1.03, 0.018, "MAT_Brass_Aged", axis="Y", seg_major=18, seg_minor=6)
        _pipe_common(geo, p, mouth_y)
        anchors.append({"midi": p["midi"], "note": p["note"],
                         "position": [round(x, 4), round(mouth_y, 4), round(z + r, 4)]})
    return geo, anchors


def _build_vitrum_pipes():
    geo = Geo("ORG_Pipes_Vitrum")
    pipes = layout_vitrum()
    anchors = []
    # brass socket rail following the arc
    prev = None
    for i in range(33):
        x = -2.62 + 5.24 * i / 32.0
        pt = (x, 3.06, vitrum_arc_z(x))
        if prev is not None:
            geo.tube(prev, pt, 0.040, 0.040, "MAT_Brass_Aged", segs=10, caps=(i == 1))
        prev = pt
    for p in pipes:
        x, y0, h, r, z = p["x"], p["y0"], p["h"], p["r"], p["z"]
        mouth_y = y0 + clamp(0.08 * h + 0.16, 0.32, 0.62)
        foot = mouth_y - y0
        prof = [
            (r * 0.42, 0.0), (r * 0.64, foot * 0.55), (r * 0.96, foot * 0.95), (r, foot),
            (r, foot + 0.05), (r * 0.98, h - 0.22), (r * 0.90, h - 0.10), (r * 0.60, h - 0.03), (0.0, h),
        ]
        geo.lathe(prof, "MAT_Glass_Vitrum", center=(x, y0, z), axis="Y", segs=16, smooth=True)
        # brass tuning band + foot socket
        geo.lathe([(r * 1.06, h - 0.34), (r * 1.12, h - 0.32), (r * 1.12, h - 0.25), (r * 1.06, h - 0.23)],
                   "MAT_Brass_Aged", center=(x, y0, z), axis="Y", segs=16, smooth=True)
        geo.lathe([(r * 1.20, -0.07), (r * 1.24, -0.05), (r * 1.24, 0.05), (r * 1.14, 0.075)],
                   "MAT_Brass_Aged", center=(x, y0, z), axis="Y", segs=16, smooth=True)
        _pipe_common(geo, p, mouth_y)
        anchors.append({"midi": p["midi"], "note": p["note"],
                         "position": [round(x, 4), round(mouth_y, 4), round(z + r, 4)]})
    return geo, anchors


def _build_tonitrus_pipes():
    geo = Geo("ORG_Pipes_Tonitrus")
    pipes = layout_tonitrus()
    anchors = []
    for p in pipes:
        x, y0, h, r, z = p["x"], p["y0"], p["h"], p["r"], p["z"]
        mouth_y = y0 + 0.78
        foot = mouth_y - y0
        prof = [
            (r * 0.30, 0.0), (r * 0.40, foot * 0.3), (r * 0.72, foot * 0.7), (r * 0.80, foot),
            (r * 0.74, foot + 0.05), (r * 0.86, foot + 0.9), (r * 1.06, h * 0.72), (r * 1.20, h - 0.18),
            (r * 1.20, h), (0.0, h),
        ]
        geo.lathe(prof, "MAT_Copper_Tonitrus", center=(x, y0, z), axis="Y", segs=20, smooth=True)
        geo.lathe([(r * 1.26, h - 0.28), (r * 1.30, h - 0.26), (r * 1.30, h - 0.14), (r * 1.26, h - 0.12)],
                   "MAT_Brass_Aged", center=(x, y0, z), axis="Y", segs=20, smooth=True)
        geo.lathe([(r * 1.28, 0.0), (r * 1.32, 0.03), (r * 1.32, 0.11), (r * 1.22, 0.14)],
                   "MAT_Brass_Aged", center=(x, y0, z), axis="Y", segs=20, smooth=True)
        _pipe_common(geo, p, mouth_y)
        anchors.append({"midi": p["midi"], "note": p["note"],
                         "position": [round(x, 4), round(mouth_y, 4), round(z + r, 4)]})
    return geo, anchors


# ---------------------------------------------------------------------------
# Console
# ---------------------------------------------------------------------------
KEY_SPECS = []
KEY_CENTRES = {}


def _key_layout():
    """Return list of dicts: midi, kind ('natural'|'sharp'), x0, x1, z0, z1, top."""
    naturals = [m for m in MANUAL_MIDIS if (m % 12) in (0, 2, 4, 5, 7, 9, 11)]
    sharps = [m for m in MANUAL_MIDIS if (m % 12) in (1, 3, 6, 8, 10)]
    pitch = 0.074
    width = 0.070
    x_start = -len(naturals) * pitch * 0.5
    nat_x = {}
    keys = []
    for i, m in enumerate(naturals):
        xc = x_start + pitch * (i + 0.5)
        nat_x[m] = xc
        keys.append({"midi": m, "kind": "natural", "x0": xc - width / 2, "x1": xc + width / 2,
                     "z0": 3.62, "z1": 3.99, "top": 2.135, "bottom": 2.08})
    for m in sharps:
        xc = 0.5 * (nat_x[m - 1] + nat_x[m + 1])
        keys.append({"midi": m, "kind": "sharp", "x0": xc - 0.021, "x1": xc + 0.021,
                     "z0": 3.62, "z1": 3.84, "top": 2.20, "bottom": 2.12})
    keys.sort(key=lambda k: k["midi"])
    return keys


def _build_console(geo):
    # ---- carcase
    for sx in (-1, 1):
        xa, xb = (0.86, 1.60) if sx > 0 else (-1.60, -0.86)
        geo.box(xa, xb, PLINTH_TOP, 2.94, 3.20, 4.06, "MAT_Oak_Polished")
        # carved front frame
        geo.box(xa + 0.08, xb - 0.08, 1.34, 1.44, 4.06, 4.10, "MAT_Oak_Black")
        geo.box(xa + 0.08, xb - 0.08, 1.90, 1.96, 4.06, 4.10, "MAT_Oak_Black")
        geo.box(xa + 0.08, xa + 0.16, 1.34, 1.96, 4.06, 4.10, "MAT_Oak_Black")
        geo.box(xb - 0.16, xb - 0.08, 1.34, 1.96, 4.06, 4.10, "MAT_Oak_Black")
        _rosette(geo, (xa + xb) * 0.5, 1.66, 4.10, 0.085)
        # top rail
        geo.box(xa - 0.02, xb + 0.02, 2.94, 3.02, 3.24, 4.10, "MAT_Oak_Black")
    geo.box(-0.86, 0.86, PLINTH_TOP, 1.96, 3.34, 4.06, "MAT_Oak_Polished")
    # carved centre apron
    geo.box(-0.70, 0.70, 1.36, 1.44, 4.06, 4.10, "MAT_Oak_Black")
    geo.box(-0.70, 0.70, 1.84, 1.90, 4.06, 4.10, "MAT_Oak_Black")
    _rosette(geo, 0.0, 1.65, 4.10, 0.11)
    # keybed
    geo.box(-0.86, 0.86, 1.93, 2.065, 3.52, 4.06, "MAT_Oak_Black")
    geo.box(-0.86, 0.86, 2.065, 2.085, 3.60, 4.045, "MAT_Leather")   # key slip / bed cloth
    geo.box(-0.86, 0.86, 2.02, 2.105, 4.035, 4.075, "MAT_Oak_Black")  # key slip rail
    # cheek blocks
    for sx in (-1, 1):
        xa, xb = (0.86, 0.86 + 0.07) if sx > 0 else (-0.86 - 0.07, -0.86)
        geo.box(xa, xb, 2.06, 2.16, 3.56, 4.06, "MAT_Oak_Black")
    # stop rail
    geo.box(-1.60, 1.60, 2.12, 2.46, 3.34, 3.44, "MAT_Oak_Polished")
    geo.box(-1.60, 1.60, 2.44, 2.50, 3.30, 3.52, "MAT_Oak_Black")
    geo.box(-1.60, 1.60, 2.15, 2.175, 3.44, 3.475, "MAT_Brass_Aged")
    # four stop label plates (parchment) under the knobs
    for k, sx in enumerate((-0.57, -0.19, 0.19, 0.57)):
        geo.box(sx - 0.075, sx + 0.075, 2.185, 2.215, 3.442, 3.452, "MAT_Parchment")
    # music desk (leaning back) + ledge
    p_bot = (2.50, 3.30)
    p_top = (2.92, 3.10)
    poly = [(p_bot[0], p_bot[1] - 0.03), (p_bot[0], p_bot[1]), (p_top[0], p_top[1]), (p_top[0], p_top[1] - 0.03)]
    geo.extrude(poly, "X", -0.62, 0.62, "MAT_Oak_Black")
    geo.box(-0.66, 0.66, 2.455, 2.50, 3.26, 3.36, "MAT_Oak_Black")
    geo.box(-0.66, 0.66, 2.50, 2.52, 3.34, 3.36, "MAT_Brass_Aged")
    # console top cornice
    geo.box(-1.64, 1.64, 2.94, 3.02, 3.30, 3.52, "MAT_Oak_Black")
    # candle bracket shelves on the side towers
    for sx in (-1, 1):
        xa, xb = (1.02, 1.36) if sx > 0 else (-1.36, -1.02)
        geo.box(xa, xb, 2.86, 2.90, 3.62, 4.24, "MAT_Oak_Black")
        geo.box(xa, xb, 2.90, 2.915, 4.20, 4.235, "MAT_Brass_Aged")
        geo.box(xa + 0.03, xa + 0.06, 2.72, 2.86, 4.04, 4.07, "MAT_Brass_Aged")
        geo.box(xb - 0.06, xb - 0.03, 2.72, 2.86, 4.04, 4.07, "MAT_Brass_Aged")

    # ---- bench on the dais
    bx0, bx1, bz0, bz1 = -0.74, 0.74, 4.42, 4.88
    geo.box(bx0 + 0.06, bx1 - 0.06, 1.78, 1.86, bz0 + 0.04, bz1 - 0.04, "MAT_Oak_Polished")
    geo.box(bx0 + 0.08, bx1 - 0.08, 1.86, 1.915, bz0 + 0.06, bz1 - 0.06, "MAT_Leather")
    for lx in (bx0 + 0.10, bx1 - 0.16):
        for lz in (bz0 + 0.08, bz1 - 0.16):
            geo.box(lx, lx + 0.06, PLINTH_TOP, 1.78, lz, lz + 0.08, "MAT_Oak_Polished")
    geo.box(bx0 + 0.10, bx1 - 0.10, 1.56, 1.62, bz0 + 0.07, bz0 + 0.12, "MAT_Oak_Polished")
    geo.box(bx0 + 0.10, bx1 - 0.10, 1.56, 1.62, bz1 - 0.12, bz1 - 0.07, "MAT_Oak_Polished")
    geo.box(bx0 + 0.10, bx1 - 0.10, 1.42, 1.48, bz0 + 0.18, bz0 + 0.22, "MAT_Oak_Polished")

    # ---- gauges on the console front
    for (gx, fix_angle) in ((-1.16, None), (1.16, 0.62)):
        gy, gz = 2.60, 4.075
        geo.lathe([(0.215, 0.0), (0.215, 0.038), (0.205, 0.050), (0.185, 0.050), (0.180, 0.030)],
                   "MAT_Brass_Aged", center=(gx, gy, gz), axis="Z", segs=24, smooth=True)
        geo.lathe([(0.182, 0.0), (0.182, 0.030), (0.0, 0.030)], "MAT_Parchment", center=(gx, gy, gz), axis="Z",
                   segs=24, smooth=False, uv="planar")
        # dial ticks
        for t in range(13):
            a = math.radians(-120 + t * 20)
            r0, r1 = (0.128, 0.166) if t % 3 == 0 else (0.144, 0.166)
            cx0, cy0 = gx + math.sin(a) * r0, gy + math.cos(a) * r0
            cx1, cy1 = gx + math.sin(a) * r1, gy + math.cos(a) * r1
            geo.tube((cx0, cy0, gz + 0.034), (cx1, cy1, gz + 0.034), 0.0045, 0.0045, "MAT_Ebony", segs=6)
        geo.lathe([(0.024, 0.03), (0.024, 0.058), (0.016, 0.066), (0.0, 0.068)], "MAT_Brass_Aged",
                   center=(gx, gy, gz), axis="Z", segs=12, smooth=True)
        if fix_angle is not None:
            # static tide-gauge needle (part of ORG_Console)
            ca, sa = math.cos(fix_angle), math.sin(fix_angle)
            _needle(geo, gx, gy, gz + 0.040, ca, sa, "MAT_Steel_Dark")
        # label plate
        geo.box(gx - 0.11, gx + 0.11, gy - 0.275, gy - 0.245, gz + 0.01, gz + 0.022, "MAT_Parchment")


def _needle(geo, cx, cy, z, ca, sa, mat):
    """Tapered needle in the XY plane, pointing along (sa, ca) (i.e. +Y when angle 0)."""
    def pt(along, side):
        return (cx + sa * along + ca * side, cy + ca * along - sa * side)
    poly = [pt(0.16, -0.004), pt(0.16, 0.004), pt(0.06, 0.011), pt(-0.045, 0.012),
            pt(-0.045, -0.012), pt(0.06, -0.011)]
    geo.extrude(poly, "Z", z - 0.006, z + 0.006, mat, smooth=False)


def _build_keys(collection):
    keys = _key_layout()
    objs = {}
    for k in keys:
        midi = k["midi"]
        name = f"ORG_Key_{node_suffix(midi)}"
        geo = Geo(name)
        if k["kind"] == "natural":
            x0, x1, z0, z1, top, bot = k["x0"], k["x1"], k["z0"], k["z1"], k["top"], k["bottom"]
            geo.box(x0, x1, bot, top, z0, z1 - 0.045, "MAT_Ivory")
            geo.box(x0, x1, bot + 0.02, top + 0.008, z1 - 0.045, z1, "MAT_Ivory")
            geo.box(x0 + 0.008, x1 - 0.008, top, top + 0.003, z0 + 0.02, z1 - 0.06, "MAT_Ivory")
        else:
            x0, x1, z0, z1, top, bot = k["x0"], k["x1"], k["z0"], k["z1"], k["top"], k["bottom"]
            geo.box(x0, x1, bot, top, z0, z1 - 0.02, "MAT_Ebony")
            geo.box(x0 + 0.004, x1 - 0.004, top, top + 0.004, z0 + 0.01, z1 - 0.035, "MAT_Ebony")
            geo.box(x0 - 0.004, x1 + 0.004, bot, top - 0.02, z1 - 0.02, z1, "MAT_Ebony")
        origin = (0.5 * (k["x0"] + k["x1"]), 0.5 * (k["bottom"] + k["top"]), 0.5 * (k["z0"] + k["z1"]))
        objs[name] = (geo, origin, k)
        KEY_CENTRES[midi] = origin
    return objs


def _build_stop(name, x, y, z, rot_phase=0.0):
    """A turned brass stop knob with an ivory index bar. Origin at the panel mount point."""
    geo = Geo(name)
    # turned profile around +Z from the mounting plane
    prof = [(0.024, 0.0), (0.024, 0.045), (0.030, 0.052), (0.034, 0.072), (0.052, 0.082),
            (0.062, 0.098), (0.064, 0.118), (0.058, 0.132), (0.036, 0.140), (0.0, 0.143)]
    geo.lathe(prof, "MAT_Brass_Aged", center=(x, y, z), axis="Z", segs=18, smooth=True)
    geo.torus((x, y, z + 0.075), 0.038, 0.008, "MAT_Brass_Aged", axis="Z", seg_major=18, seg_minor=6)
    # ivory index bar on the face (makes rotation readable)
    ca, sa = math.cos(rot_phase), math.sin(rot_phase)
    p0 = (x - sa * 0.030, y - ca * 0.030)
    p1 = (x + sa * 0.030, y + ca * 0.030)
    geo.tube((p0[0], p0[1], z + 0.140), (p1[0], p1[1], z + 0.140), 0.0075, 0.0075, "MAT_Ivory", segs=8)
    return geo


def _build_swell(name, hinge_x, direction):
    """Oak louvred swell shutter, origin at the outer hinge, extending inward along `direction` (+1 or -1)."""
    geo = Geo(name)
    y0, y1 = 2.55, 9.35
    width = 3.35
    x_inner = hinge_x + direction * width
    xa, xb = (hinge_x, x_inner) if direction > 0 else (x_inner, hinge_x)
    z0, z1 = 0.92, 0.99
    # stiles and rails
    geo.box(xa, xa + 0.10, y0, y1, z0, z1, "MAT_Oak_Black")
    geo.box(xb - 0.10, xb, y0, y1, z0, z1, "MAT_Oak_Black")
    geo.box(xa, xb, y0, y0 + 0.12, z0, z1, "MAT_Oak_Black")
    geo.box(xa, xb, y1 - 0.12, y1, z0, z1, "MAT_Oak_Black")
    geo.box(xa, xb, 0.5 * (y0 + y1) - 0.06, 0.5 * (y0 + y1) + 0.06, z0, z1, "MAT_Oak_Black")
    # louvre slats
    ns = 26
    for i in range(ns):
        yy = y0 + 0.18 + (y1 - y0 - 0.36) * i / (ns - 1)
        geo.box(xa + 0.10, xb - 0.10, yy - 0.032, yy + 0.032, z0 - 0.02, z1 + 0.015, "MAT_Oak_Black")
    # brass hinge straps
    for yy in (y0 + 0.30, 0.5 * (y0 + y1), y1 - 0.30):
        hx0, hx1 = (hinge_x - 0.03 * direction, hinge_x + 0.42 * direction)
        geo.box(min(hx0, hx1), max(hx0, hx1), yy - 0.05, yy + 0.05, z1, z1 + 0.025, "MAT_Brass_Aged")
    return geo


# ---------------------------------------------------------------------------
# Parchment score on the music desk
# ---------------------------------------------------------------------------
def _add_score(geo):
    def desk_z(y):
        return 3.30 - (y - 2.50) * (0.20 / 0.42)

    for (x0, x1) in ((-0.585, -0.035), (0.035, 0.585)):
        y0, y1 = 2.53, 2.89
        # parchment page (following the slant)
        verts = [(x0, y0, desk_z(y0) + 0.016), (x1, y0, desk_z(y0) + 0.016),
                 (x1, y1, desk_z(y1) + 0.016), (x0, y1, desk_z(y1) + 0.016)]
        geo.add(verts, [(0, 1, 2, 3)], "MAT_Parchment", smooth=False)
        # staves
        systems = [2.60, 2.70, 2.80]
        for sy in systems:
            for line in range(5):
                yy = sy + line * 0.009
                zz = desk_z(yy) + 0.019
                geo.add([(x0 + 0.03, yy, zz), (x1 - 0.03, yy, zz), (x1 - 0.03, yy + 0.0018, zz),
                         (x0 + 0.03, yy + 0.0018, zz)], [(0, 1, 2, 3)], "MAT_Ebony", smooth=False)
            # note heads on the staff
            n = 7 if (x0 < 0) else 6
            for k in range(n):
                nx = x0 + 0.07 + (x1 - x0 - 0.14) * k / max(1, n - 1)
                ny = sy + (k * 2 % 5) * 0.009 + 0.002
                zz = desk_z(ny) + 0.021
                geo.add([(nx - 0.008, ny - 0.003, zz), (nx + 0.008, ny - 0.003, zz),
                         (nx + 0.008, ny + 0.003, zz), (nx - 0.008, ny + 0.003, zz)],
                        [(0, 1, 2, 3)], "MAT_Ebony", smooth=False)
                if k % 2 == 0:
                    geo.add([(nx + 0.007, ny, zz), (nx + 0.0095, ny, zz), (nx + 0.0095, ny + 0.030, zz),
                             (nx + 0.007, ny + 0.030, zz)], [(0, 1, 2, 3)], "MAT_Ebony", smooth=False)


# ---------------------------------------------------------------------------
# Build everything
# ---------------------------------------------------------------------------
def build_organ(collection):
    """Build the organ. Returns (objects dict, anchors dict, meta dict)."""
    objs = {}
    geo_case = Geo("ORG_Case")
    _build_case(geo_case)
    objs["ORG_Case"] = geo_case.build(
        collection, origin=(0.0, 0.0, 0.0),
        materials=["MAT_Oak_Black", "MAT_Brass_Aged", "MAT_Ebony"])

    geo_console = Geo("ORG_Console")
    _build_console(geo_console)
    _add_score(geo_console)
    objs["ORG_Console"] = geo_console.build(
        collection, origin=(0.0, 0.0, 0.0),
        materials=["MAT_Oak_Polished", "MAT_Oak_Black", "MAT_Brass_Aged", "MAT_Leather",
                   "MAT_Parchment", "MAT_Ivory", "MAT_Ebony", "MAT_Steel_Dark"])

    anchors = {}
    builders = [("ORG_Pipes_Unda", _build_unda_pipes), ("ORG_Pipes_Vox", _build_vox_pipes),
                ("ORG_Pipes_Vitrum", _build_vitrum_pipes), ("ORG_Pipes_Tonitrus", _build_tonitrus_pipes)]
    for name, fn in builders:
        geo, anc = fn()
        materials = [{
            "ORG_Pipes_Unda": "MAT_Tin_Unda",
            "ORG_Pipes_Vox": "MAT_Tin_Vox",
            "ORG_Pipes_Vitrum": "MAT_Glass_Vitrum",
            "ORG_Pipes_Tonitrus": "MAT_Copper_Tonitrus",
        }[name], "MAT_Brass_Aged", "MAT_Ebony", "MAT_Oak_Black"]
        objs[name] = geo.build(collection, origin=(0.0, 0.0, 0.0), materials=materials)
        anchors[name] = anc

    # keys
    key_objs = _build_keys(collection)
    for name, (geo, origin, k) in key_objs.items():
        obj = geo.build(collection, origin=origin,
                         materials=["MAT_Ivory"] if k["kind"] == "natural" else ["MAT_Ebony"],
                         parent=objs["ORG_Console"])
        objs[name] = obj

    # stops
    stop_specs = [("STOP_VOX", -0.57, 2.30, 3.44, 0.35), ("STOP_UNDA", -0.19, 2.30, 3.44, -0.25),
                   ("STOP_VITRUM", 0.19, 2.30, 3.44, 0.20), ("STOP_TONITRUS", 0.57, 2.30, 3.44, -0.40)]
    for (name, x, y, z, phase) in stop_specs:
        geo = _build_stop(name, x, y, z, phase)
        objs[name] = geo.build(collection, origin=(x, y, z), materials=["MAT_Brass_Aged", "MAT_Ivory"])
        objs[name].parent = objs["ORG_Console"]

    # gauge needle (origin at dial centre, points along +Y at rest)
    gx, gy, gz = -1.16, 2.60, 4.115
    geo_needle = Geo("GAUGE_NEEDLE")
    _needle(geo_needle, gx, gy, gz, 0.0, 1.0, "MAT_Steel_Dark")
    geo_needle.lathe([(0.022, -0.004), (0.022, 0.008), (0.014, 0.014), (0.0, 0.016)], "MAT_Brass_Aged",
                      center=(gx, gy, gz), axis="Z", segs=12, smooth=True)
    objs["GAUGE_NEEDLE"] = geo_needle.build(collection, origin=(gx, gy, gz),
                                             materials=["MAT_Steel_Dark", "MAT_Brass_Aged"])
    objs["GAUGE_NEEDLE"].parent = objs["ORG_Console"]

    # swell shutters
    geo_sl = _build_swell("MECH_SwellL", -3.72, 1)
    objs["MECH_SwellL"] = geo_sl.build(collection, origin=(-3.72, 5.95, 0.955),
                                         materials=["MAT_Oak_Black", "MAT_Brass_Aged"])
    geo_sr = _build_swell("MECH_SwellR", 3.72, -1)
    objs["MECH_SwellR"] = geo_sr.build(collection, origin=(3.72, 5.95, 0.955),
                                         materials=["MAT_Oak_Black", "MAT_Brass_Aged"])

    # hotspot empties
    for name, pos in (("HOTSPOT_CONSOLE", HOTSPOTS["console"]), ("HOTSPOT_VITRUM", HOTSPOTS["vitrum"])):
        e = bpy.data.objects.new(name, None)
        e.empty_display_size = 0.25
        e.location = (pos[0], -pos[2], pos[1])
        collection.objects.link(e)
        objs[name] = e

    meta = {
        "unda": layout_unda(),
        "vox": layout_vox(),
        "vitrum": layout_vitrum(),
        "tonitrus": layout_tonitrus(),
    }
    return objs, anchors, meta
