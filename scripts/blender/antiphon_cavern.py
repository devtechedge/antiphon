"""ANTIPHON cavern: ENV_Cavern (wet basalt shell, limestone ribs, rose oculus, crypt shell)
and ENV_TidePool (pool basin, boulders, salt-crusted steps, candle ledges)."""
from __future__ import annotations

import math

from antiphon_common import Geo, SEED, ValueNoise, clamp, lerp, smoothstep

# ---------------------------------------------------------------------------
# Layout constants (runtime / glTF coordinates, metres, +Y up)
# ---------------------------------------------------------------------------
APRON_Y = 1.05
POOL_FLOOR_Y = -1.5
POOL_Z0 = 5.0
POOL_Z1 = 18.6
REAR_Z = -5.4
REAR_BACK_Z = -6.8
FRONT_Z = 20.4
OCULUS = (-3.5, 16.5, -4.5)
OCULUS_R = 4.2

CRYPT = {"x0": -4.15, "x1": 4.15, "y0": -0.25, "y1": 1.05, "z0": 0.55, "z1": 4.2}

HW_KEYS = [(-5.4, 12.4), (0.0, 14.7), (8.0, 15.4), (14.0, 15.0), (20.4, 13.6)]
CROWN_KEYS = [(-5.4, 22.7), (0.0, 21.4), (8.0, 20.7), (14.0, 19.6), (20.4, 17.0)]

_VN = ValueNoise(SEED + 11)


def _curve(z, keys):
    if z <= keys[0][0]:
        return keys[0][1]
    for (z0, v0), (z1, v1) in zip(keys, keys[1:]):
        if z <= z1:
            return lerp(v0, v1, smoothstep(z0, z1, z))
    return keys[-1][1]


def cave_floor(z):
    if z <= 4.5:
        return APRON_Y
    if z < 6.1:
        return lerp(APRON_Y, POOL_FLOOR_Y, (z - 4.5) / (6.1 - 4.5))
    if z <= 18.6:
        return POOL_FLOOR_Y
    if z >= 20.4:
        return APRON_Y
    return lerp(POOL_FLOOR_Y, APRON_Y, (z - 18.6) / (20.4 - 18.6))


def cave_hw(z):
    return _curve(z, HW_KEYS)


def cave_crown(z):
    return _curve(z, CROWN_KEYS)


def arch_point(z, theta, inward=0.0):
    """Point on the gothic cave arch at longitudinal position z. theta 0..pi from +x wall to -x wall."""
    hw = cave_hw(z) - inward
    fy = cave_floor(z)
    crown = cave_crown(z) - inward
    c, s = math.cos(theta), math.sin(theta)
    x = hw * (1.0 if c >= 0 else -1.0) * (abs(c) ** 0.80)
    y = fy + (crown - fy) * (max(s, 0.0) ** 0.80)
    return x, y


def arch_y_at(z, x, inward=0.0):
    """Height of the arch at horizontal offset x. Returns None outside the section."""
    hw = cave_hw(z) - inward
    if abs(x) >= hw:
        return None
    fy = cave_floor(z)
    crown = cave_crown(z) - inward
    c = abs(x) / hw
    cc = c ** 1.25
    ss = math.sqrt(max(0.0, 1.0 - cc * cc))
    return fy + (crown - fy) * (ss ** 0.80)


def cave_inside(px, py, z):
    hw = cave_hw(z)
    fy = cave_floor(z)
    if py < fy - 1e-6 or abs(px) > hw:
        return False
    yb = arch_y_at(z, px)
    if yb is None:
        return False
    return py <= yb + 1e-6


def _displace(z, theta, px, py):
    """Organic rock displacement (scaled radial from the section centre), zero on the floor."""
    fy = cave_floor(z)
    crown = cave_crown(z)
    cy = fy + (crown - fy) * 0.48
    n = _VN.fbm(px * 0.17 + 11.0, py * 0.17 + 3.0, z * 0.17 + 7.0, octaves=4) - 0.5
    n2 = _VN.fbm(px * 0.45 + 2.0, py * 0.45 + 9.0, z * 0.45 + 1.0, octaves=3) - 0.5
    d = n * 2.2 + n2 * 0.7
    dx, dy = px, py - cy
    ln = math.hypot(dx, dy) or 1.0
    return px + dx / ln * d, py + dy / ln * d


# ---------------------------------------------------------------------------
# ENV_Cavern
# ---------------------------------------------------------------------------
def _build_cave_shell(geo):
    nz, ns = 58, 64
    zs = [REAR_Z + (FRONT_Z - REAR_Z) * (i / (nz - 1)) for i in range(nz)]
    # slightly denser rings around the pool
    verts = []
    for i, z in enumerate(zs):
        hw = cave_hw(z)
        fy = cave_floor(z)
        for j in range(ns):
            th = math.tau * j / ns
            if j <= ns // 2:
                # arch (j=0 -> +x wall foot, j=ns/2 -> -x wall foot)
                px, py = arch_point(z, th)
                if 0.02 < th < math.pi - 0.02:
                    px, py = _displace(z, th, px, py)
                else:
                    py = fy
            else:
                # flat-ish floor between -hw and +hw
                t = (j - ns // 2) / (ns // 2)
                px = -hw + 2.0 * hw * t
                n = _VN.fbm(px * 0.3 + 4.0, 2.2, z * 0.3 + 8.0, octaves=3) - 0.5
                py = fy + (0.14 * n if z < 4.4 or z > 18.8 else 0.05 * n)
            verts.append((px, py, z))
    faces = []
    uvs = []
    tile = 3.2
    for i in range(nz - 1):
        z0, z1 = zs[i], zs[i + 1]
        for j in range(ns):
            j1 = (j + 1) % ns
            a = i * ns + j
            b = (i + 1) * ns + j
            c = (i + 1) * ns + j1
            d = i * ns + j1
            faces.append((a, b, c, d))
            u0 = (j / ns) * 86.0 / tile
            u1 = ((j + 1) / ns) * 86.0 / tile
            uvs.append([(u0, z0 / tile), (u0, z1 / tile), (u1, z1 / tile), (u1, z0 / tile)])
    geo.add(verts, faces, "MAT_Basalt_Wet", uvs=uvs, smooth=True)


def _build_rear_wall(geo, n=72):
    cx, cy, _ = OCULUS
    hw = cave_hw(REAR_Z)
    fy = cave_floor(REAR_Z)

    def r_in(alpha):
        return OCULUS_R + 0.22 * (_VN.noise3(math.cos(alpha) * 2.1 + 5.0, math.sin(alpha) * 2.1 + 5.0, 1.7) - 0.5) * 2.0

    def boundary(alpha):
        dx, dy = math.cos(alpha), math.sin(alpha)
        lo, hi = 0.0, 40.0
        for _ in range(40):
            mid = 0.5 * (lo + hi)
            if cave_inside(cx + dx * mid, cy + dy * mid, REAR_Z):
                lo = mid
            else:
                hi = mid
        return lo

    fracs = [0.0, 0.34, 0.68, 1.0]
    rings = []
    for f in fracs:
        ring = []
        for i in range(n):
            a = math.tau * i / n
            ri = r_in(a)
            ro = max(boundary(a), ri + 0.2)
            r = ri + (ro - ri) * f
            wob = 0.0 if f == 1.0 else 0.12 * math.sin(a * 7.0 + f * 5.0)
            ring.append((cx + math.cos(a) * r, cy + math.sin(a) * r, REAR_Z - 0.05 - 0.1 * f + wob * 0.2))
        rings.append(ring)
    verts = [p for ring in rings for p in ring]
    faces, uvs = [], []
    tile = 3.2
    for f in range(len(fracs) - 1):
        for i in range(n):
            i1 = (i + 1) % n
            a = f * n + i
            b = (f + 1) * n + i
            c = (f + 1) * n + i1
            d = f * n + i1
            faces.append((a, b, c, d))
            uvs.append([(verts[a][0] / tile, verts[a][1] / tile), (verts[b][0] / tile, verts[b][1] / tile),
                        (verts[c][0] / tile, verts[c][1] / tile), (verts[d][0] / tile, verts[d][1] / tile)])
    geo.add(verts, faces, "MAT_Basalt_Wet", uvs=uvs, smooth=True)

    # --- oculus tunnel reveal through the wall thickness
    inner_front = [(cx + math.cos(math.tau * i / n) * r_in(math.tau * i / n),
                     cy + math.sin(math.tau * i / n) * r_in(math.tau * i / n), REAR_Z - 0.05) for i in range(n)]
    inner_back = [(p[0], p[1], REAR_BACK_Z) for p in inner_front]
    verts = inner_front + inner_back
    faces, uvs = [], []
    tile = 3.2
    for i in range(n):
        i1 = (i + 1) % n
        faces.append((i, i1, n + i1, n + i))
        a, b = verts[i], verts[n + i]
        ua = math.tau * OCULUS_R * (i / n) / tile
        ub = math.tau * OCULUS_R * ((i + 1) / n) / tile
        uvs.append([(ua, a[2] / tile - 2.0), (ub, b[2] / tile - 2.0), (ub, b[2] / tile), (ua, a[2] / tile)])
    geo.add(verts, faces, "MAT_Basalt_Wet", uvs=uvs, smooth=True)

    # outer rim collar at the back of the opening (thickness)
    outer_back = [(cx + math.cos(math.tau * i / n) * (r_in(math.tau * i / n) + 0.7),
                    cy + math.sin(math.tau * i / n) * (r_in(math.tau * i / n) + 0.7), REAR_BACK_Z) for i in range(n)]
    verts = inner_back + outer_back
    faces = []
    for i in range(n):
        i1 = (i + 1) % n
        faces.append((i, n + i, n + i1, i1))
    geo.add(verts, faces, "MAT_Limestone", smooth=False)


def _build_oculus_surround(geo):
    cx, cy, _ = OCULUS
    zf = REAR_Z + 0.02
    nblock = 18
    for k in range(nblock):
        a0 = math.tau * (k / nblock) + 0.012
        a1 = math.tau * ((k + 1) / nblock) - 0.012
        r0 = 4.28 + 0.05 * math.sin(k * 2.3)
        r1 = 5.02 + 0.07 * math.sin(k * 1.7 + 1.0)
        depth = 0.40 + 0.06 * math.sin(k * 3.1)
        segs = 4
        ring_in, ring_out = [], []
        for s in range(segs + 1):
            a = a0 + (a1 - a0) * s / segs
            ring_in.append((cx + math.cos(a) * r0, cy + math.sin(a) * r0))
            ring_out.append((cx + math.cos(a) * r1, cy + math.sin(a) * r1))
        # front face (+z), inner/outer radial faces, two side faces
        verts = []
        for p in ring_in:
            verts.append((p[0], p[1], zf + depth))
        for p in ring_out:
            verts.append((p[0], p[1], zf + depth))
        for p in ring_in:
            verts.append((p[0], p[1], zf - 0.2))
        for p in ring_out:
            verts.append((p[0], p[1], zf - 0.2))
        m = segs + 1
        faces = []
        # front face (normal +z): inner ring -> outer ring; for a0->a1 CCW, order (in_s, out_s, out_s+1, in_s+1)
        for s in range(segs):
            faces.append((s, m + s, m + s + 1, s + 1))
        # outer radial face: outward
        for s in range(segs):
            faces.append((m + s, 2 * m + m + s, 2 * m + m + s + 1, m + s + 1))
        # inner radial face: inward
        for s in range(segs):
            faces.append((s, s + 1, 2 * m + s + 1, 2 * m + s))
        # side faces
        faces.append((0, 2 * m + 0, 3 * m + 0, m + 0))
        faces.append((m + segs, 2 * m + segs, 3 * m + segs, 2 * m + segs))
        geo.add(verts, faces, "MAT_Limestone", smooth=False)
    # moulding rings
    geo.torus((cx, cy, zf + 0.50), 4.36, 0.085, "MAT_Limestone", axis="Z", seg_major=40, seg_minor=8)
    geo.torus((cx, cy, zf + 0.42), 5.00, 0.075, "MAT_Limestone", axis="Z", seg_major=40, seg_minor=8)

    # tracery: inner ring, central boss, 8 spokes (3 broken)
    zt = zf + 0.30
    geo.torus((cx, cy, zt), 1.22, 0.095, "MAT_Limestone", axis="Z", seg_major=28, seg_minor=8)
    geo.sphere((cx, cy, zt), 0.36, "MAT_Limestone", segs=18, rings=8, squash=(1.0, 1.0, 0.55))
    geo.torus((cx, cy, zt), 3.02, 0.055, "MAT_Limestone", axis="Z", seg_major=40, seg_minor=6,
              arc=math.tau * 0.74, start=0.35)
    spoke_len = [1.0, 0.56, 1.0, 0.36, 1.0, 0.44, 0.72, 1.0]
    for k in range(8):
        a = math.tau * k / 8 + math.radians(22.5)
        r0, r1 = 1.22, 1.22 + (4.25 - 1.22) * spoke_len[k]
        dx, dy = math.cos(a), math.sin(a)
        px, py = -dy, dx
        w = 0.085
        th = 0.20
        pts_front = []
        for rr, side in ((r0, -1), (r1, -1), (r1, 1), (r0, 1)):
            pts_front.append((cx + dx * rr + px * w * side, cy + dy * rr + py * w * side))
        verts = [(p[0], p[1], zt + th) for p in pts_front] + [(p[0], p[1], zt - 0.3) for p in pts_front]
        if spoke_len[k] < 1.0:
            # jagged broken end: shift the front edge slightly
            verts[1] = (verts[1][0], verts[1][1], verts[1][2])
        faces = [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
        geo.add(verts, faces, "MAT_Limestone", smooth=False)


def _build_ribs(geo, rib_zs=(-2.0, 4.55, 9.8, 14.9)):
    segs = 34
    for zc in rib_zs:
        half_w = 0.34
        inner = 0.42
        outer = -0.18
        th_min = 0.05
        th_max = math.pi - 0.05
        rings = []
        for s in range(segs + 1):
            th = lerp(th_min, th_max, s / segs)
            # voussoir stepping
            jitter = 0.025 * math.sin(s * 2.4 + zc)
            pi_x, pi_y = arch_point(zc, th, inward=inner + jitter)
            po_x, po_y = arch_point(zc, th, inward=outer)
            rings.append((pi_x, pi_y, po_x, po_y))
        z0, z1 = zc - half_w, zc + half_w
        # inner face (facing cave interior), front face (+z), back face (-z)
        verts, faces, uvs = [], [], []
        tile = 2.6
        # inner face
        for (ix, iy, ox, oy) in rings:
            verts.append((ix, iy, z1))
            verts.append((ix, iy, z0))
        for s in range(segs):
            a = s * 2
            b = (s + 1) * 2
            faces.append((a, b, b + 1, a + 1))
            ua = s * 0.7 / tile
            ub = (s + 1) * 0.7 / tile
            uvs.append([(ua, z1 / tile), (ub, z1 / tile), (ub, z0 / tile), (ua, z0 / tile)])
        geo.add(verts, faces, "MAT_Limestone", uvs=uvs, smooth=True)
        # front face (+z)
        verts, faces = [], []
        for (ix, iy, ox, oy) in rings:
            verts.append((ox, oy, z1))
            verts.append((ix, iy, z1))
        for s in range(segs):
            a = s * 2
            b = (s + 1) * 2
            faces.append((a, a + 1, b + 1, b))
        geo.add(verts, faces, "MAT_Limestone", smooth=True)
        # back face (-z)
        verts, faces = [], []
        for (ix, iy, ox, oy) in rings:
            verts.append((ox, oy, z0))
            verts.append((ix, iy, z0))
        for s in range(segs):
            a = s * 2
            b = (s + 1) * 2
            faces.append((a, b, b + 1, a + 1))
        geo.add(verts, faces, "MAT_Limestone", smooth=True)
        # corbel blocks at the springing
        for side in (-1, 1):
            hw = cave_hw(zc)
            cx = side * (hw - 0.75)
            geo.box(cx - 0.34, cx + 0.34, APRON_Y - 0.05, APRON_Y + 0.62, zc - 0.42, zc + 0.42, "MAT_Limestone")


def _build_stalactites(geo):
    specs = [
        (-8.6, 3.2, 2.2), (-4.2, 8.4, 1.5), (1.8, 6.2, 1.1), (6.4, 4.4, 1.8), (9.6, 10.6, 1.4),
        (-10.4, 11.4, 1.9), (-2.6, 13.8, 1.3), (4.6, 15.2, 1.2), (10.2, 3.0, 2.4), (-6.1, 16.4, 1.6),
        (0.6, 17.8, 1.0), (-11.8, 6.2, 2.1), (7.4, 17.4, 1.4), (-9.0, 18.2, 1.7),
    ]
    for i, (x, z, length) in enumerate(specs):
        ytop = arch_y_at(z, x)
        if ytop is None:
            continue
        r = 0.10 + 0.035 * (i % 4)
        mat = "MAT_Limestone" if i % 3 == 0 else "MAT_Basalt_Wet"
        geo.lathe([(0.0, 0.0), (r * 1.5, -0.12 * length), (r, -0.42 * length), (r * 0.45, -0.78 * length), (0.012, -length)],
                   mat, center=(x, ytop + 0.15, z), axis="Y", segs=8, smooth=True)


def _build_crypt_shell(geo):
    c = CRYPT
    x0, x1, y0, y1, z0, z1 = c["x0"], c["x1"], c["y0"], c["y1"], c["z0"], c["z1"]
    # floor slabs (limestone)
    n = 8
    for i in range(n):
        a = x0 + (x1 - x0) * i / n
        b = x0 + (x1 - x0) * (i + 1) / n - 0.015
        geo.box(a, b, y0, y0 + 0.09, z0, z1, "MAT_Limestone")
    # walls + ceiling (wet basalt)
    geo.box(x0 - 0.1, x1 + 0.1, y0, y1, z0 - 0.15, z0 + 0.04, "MAT_Basalt_Wet")          # back wall
    geo.box(x0 - 0.12, x0 + 0.04, y0, y1, z0, z1, "MAT_Basalt_Wet")                      # left wall
    geo.box(x1 - 0.04, x1 + 0.12, y0, y1, z0, z1, "MAT_Basalt_Wet")                      # right wall
    geo.box(x0 - 0.12, x1 + 0.12, y1, y1 + 0.15, z0, z1, "MAT_Basalt_Wet")               # ceiling
    # low limestone sill at the mouth of the crypt (the sea spills over it at high tide)
    geo.box(x0, x1, y0, y0 + 0.13, z1 - 0.16, z1, "MAT_Limestone")
    # stone pilasters inside
    for px in (x0 + 0.24, x1 - 0.24):
        geo.box(px - 0.12, px + 0.12, y0, y1, z0 + 0.04, z0 + 0.34, "MAT_Limestone")
    # iron floor channel beneath the turbine
    geo.box(-0.9, 0.9, y0 + 0.09, y0 + 0.115, 1.6, 3.9, "MAT_Steel_Dark")


def _build_ledges(geo):
    # flanking limestone ledges beside the steps (candle shelves + pool rim)
    blocks = [
        # (x0, x1, z0, z1, top_y, mat)
        (5.0, 6.2, 3.9, 5.2, 1.14, "MAT_Limestone"),
        (6.2, 7.4, 3.8, 5.5, 1.11, "MAT_Limestone"),
        (7.4, 8.8, 4.0, 5.3, 1.13, "MAT_Limestone"),
        (8.8, 10.4, 4.15, 5.0, 1.10, "MAT_Limestone"),
        (10.4, 12.6, 4.2, 4.9, 1.12, "MAT_Limestone"),
        (-6.2, -5.0, 3.9, 5.2, 1.15, "MAT_Limestone"),
        (-7.4, -6.2, 3.8, 5.5, 1.12, "MAT_Limestone"),
        (-8.8, -7.4, 4.0, 5.3, 1.14, "MAT_Limestone"),
        (-10.4, -8.8, 4.15, 5.0, 1.11, "MAT_Limestone"),
        (-12.6, -10.4, 4.2, 4.9, 1.13, "MAT_Limestone"),
    ]
    for (x0, x1, z0, z1, ty, mat) in blocks:
        geo.box(x0, x1, 0.62, ty, z0, z1, mat)


def build_cavern(collection):
    """Build ENV_Cavern and ENV_TidePool. Returns dict of objects."""
    geo = Geo("ENV_Cavern")
    _build_cave_shell(geo)
    _build_rear_wall(geo)
    _build_oculus_surround(geo)
    _build_ribs(geo)
    _build_stalactites(geo)
    _build_crypt_shell(geo)
    _build_ledges(geo)
    env_cavern = geo.build(collection, origin=(0.0, 0.0, 0.0),
                            materials=["MAT_Basalt_Wet", "MAT_Limestone", "MAT_Steel_Dark"])

    pool = Geo("ENV_TidePool")
    # ---- pool floor
    nx, nz = 18, 18
    xs = [lerp(-14.6, 14.6, i / (nx - 1)) for i in range(nx)]
    zs = [lerp(5.4, 19.4, j / (nz - 1)) for j in range(nz)]
    verts = []
    for j, z in enumerate(zs):
        for i, x in enumerate(xs):
            y = -1.46 + 0.14 * (_VN.fbm(x * 0.28 + 3.0, 5.5, z * 0.28 + 2.0, octaves=3) - 0.5) * 2.0
            verts.append((x, y, z))
    faces = []
    for j in range(nz - 1):
        for i in range(nx - 1):
            a = j * nx + i
            b = j * nx + i + 1
            c = (j + 1) * nx + i + 1
            d = (j + 1) * nx + i
            faces.append((a, d, c, b))
    pool.add(verts, faces, "MAT_Basalt_Wet", smooth=True)

    # ---- submerged / emerging boulders
    pool.set_attr("barnacle_density", 0.35)
    boulders = [
        (-9.6, -1.30, 8.4, 0.95), (8.9, -1.25, 11.9, 1.05), (-5.6, -1.35, 14.8, 0.82),
        (5.2, -1.30, 16.4, 0.78), (11.2, -1.25, 7.8, 0.72), (-11.6, -1.25, 12.6, 0.88),
        (-8.2, -0.86, 9.4, 0.72), (7.8, -0.70, 13.4, 0.76), (1.6, -1.12, 11.2, 0.55),
    ]
    for k, (x, y, z, r) in enumerate(boulders):
        pool.sphere((x, y, z), r, "MAT_Basalt_Wet", segs=14, rings=8,
                     squash=(1.15 + 0.1 * (k % 3), 0.72, 1.05 - 0.08 * (k % 2)))

    # ---- salt-crusted steps down to the pool (barnacle-rich)
    pool.set_attr("barnacle_density", 1.0)
    steps = [(0.90, 4.20, 4.62), (0.68, 4.62, 5.04), (0.46, 5.04, 5.46), (0.24, 5.46, 5.90)]
    for (ty, z0, z1) in steps:
        # two slabs across the width for a masonry read
        for (a, b) in ((-5.0, -0.02), (0.02, 5.0)):
            pool.box(a, b, ty - 0.34, ty, z0, z1 + 0.03, "MAT_Limestone")
    # nosing strip
    pool.set_attr("barnacle_density", 1.0)
    # flanking rim blocks (beyond the ledges)
    for side in (-1, 1):
        xa = side * 12.6
        xb = side * 13.8
        pool.box(min(xa, xb), max(xa, xb), 0.55, 1.12, 4.2, 4.95, "MAT_Limestone")
    pool.set_attr("barnacle_density", 0.0)
    env_pool = pool.build(collection, origin=(0.0, 0.0, 0.0),
                           materials=["MAT_Basalt_Wet", "MAT_Limestone"])
    return {"ENV_Cavern": env_cavern, "ENV_TidePool": env_pool}
