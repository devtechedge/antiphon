"""ANTIPHON: The Drowned Organ - shared constants, coordinate helpers and mesh builders.

Runtime / glTF space: metres, +Y up, +Z toward the viewer, origin on the low-tide pool surface.
Blender authoring space: Z up (converted with r2b / b2r at the very last moment).
"""
from __future__ import annotations

import math
import os
import random
import struct
import sys

import bpy

SEED = 1717

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
BLENDER_DIR = os.path.join(ROOT, "blender")
TEX_DIR = os.path.join(BLENDER_DIR, "textures")
RENDERS_DIR = os.path.join(BLENDER_DIR, "renders")
PUBLIC_ASSETS = os.path.join(ROOT, "public", "assets")
MANIFEST_PATH = os.path.join(BLENDER_DIR, "manifest.json")
BLEND_PATH = os.path.join(BLENDER_DIR, "antiphon.blend")


# ---------------------------------------------------------------------------
# Coordinate conversion (runtime/glTF <-> Blender)
# ---------------------------------------------------------------------------
def r2b(p):
    """Runtime (x, y, z) with +Y up -> Blender (x, -z, y) with +Z up."""
    return (p[0], -p[2], p[1])


def b2r(p):
    """Blender (x, y, z) -> runtime (x, z, -y)."""
    return (p[0], p[2], -p[1])


def clamp(v, lo, hi):
    return lo if v < lo else hi if v > hi else v


def lerp(a, b, t):
    return a + (b - a) * t


def smoothstep(e0, e1, x):
    if e0 == e1:
        return 0.0 if x < e0 else 1.0
    t = clamp((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def note_name(midi):
    names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
    return f"{names[midi % 12]}{midi // 12 - 1}"


def node_suffix(midi):
    names = ["C", "Cs", "D", "Ds", "E", "F", "Fs", "G", "Gs", "A", "As", "B"]
    return f"{names[midi % 12]}{midi // 12 - 1}"


MANUAL_MIDIS = list(range(48, 72))  # C3..B4


# ---------------------------------------------------------------------------
# Deterministic value noise for organic silhouettes (pure python, seeded)
# ---------------------------------------------------------------------------
class ValueNoise:
    def __init__(self, seed=SEED):
        rng = random.Random(seed)
        self.perm = list(range(256))
        rng.shuffle(self.perm)
        self.vals = [rng.random() for _ in range(256)]

    def _h(self, i, j, k):
        return self.vals[self.perm[(self.perm[(self.perm[i & 255] + j) & 255] + k) & 255]]

    def noise3(self, x, y, z):
        xi, yi, zi = math.floor(x), math.floor(y), math.floor(z)
        xf, yf, zf = x - xi, y - yi, z - zi
        u = xf * xf * (3 - 2 * xf)
        v = yf * yf * (3 - 2 * yf)
        w = zf * zf * (3 - 2 * zf)
        c000 = self._h(xi, yi, zi)
        c100 = self._h(xi + 1, yi, zi)
        c010 = self._h(xi, yi + 1, zi)
        c110 = self._h(xi + 1, yi + 1, zi)
        c001 = self._h(xi, yi, zi + 1)
        c101 = self._h(xi + 1, yi, zi + 1)
        c011 = self._h(xi, yi + 1, zi + 1)
        c111 = self._h(xi + 1, yi + 1, zi + 1)
        x00 = lerp(c000, c100, u)
        x10 = lerp(c010, c110, u)
        x01 = lerp(c001, c101, u)
        x11 = lerp(c011, c111, u)
        y0 = lerp(x00, x10, v)
        y1 = lerp(x01, x11, v)
        return lerp(y0, y1, w)

    def fbm(self, x, y, z, octaves=4, lacunarity=2.0, gain=0.5):
        amp, freq, total, norm = 1.0, 1.0, 0.0, 0.0
        for _ in range(octaves):
            total += amp * self.noise3(x * freq, y * freq, z * freq)
            norm += amp
            amp *= gain
            freq *= lacunarity
        return total / norm


# ---------------------------------------------------------------------------
# Geo: accumulates primitives in runtime coordinates and builds one mesh object
# ---------------------------------------------------------------------------
TRACKED_ATTRS = ("barnacle_density",)


class Geo:
    def __init__(self, name, seed=SEED):
        self.name = name
        self.verts = []      # runtime (x, y, z)
        self.faces = []
        self.uvs = []        # per face: list of (u, v)
        self.fmat = []
        self.fsmooth = []
        self.rng = random.Random(seed)
        self.attrs = {k: [] for k in TRACKED_ATTRS}
        self.attr_vals = {k: 0.0 for k in TRACKED_ATTRS}

    def set_attr(self, name, value):
        """Default value for the named per-vertex attribute for subsequently added vertices."""
        self.attr_vals[name] = value

    # -- low level ---------------------------------------------------------
    def add(self, verts, faces, mat, uvs=None, smooth=False, tile=None):
        base = len(self.verts)
        self.verts.extend(verts)
        for k in self.attrs:
            self.attrs[k].extend([self.attr_vals[k]] * len(verts))
        tile = tile if tile is not None else material_tile(mat)
        for fi, f in enumerate(faces):
            self.faces.append(tuple(base + j for j in f))
            if uvs is not None:
                self.uvs.append(uvs[fi])
            else:
                self.uvs.append(self._box_uv(verts, f, tile))
            self.fmat.append(mat)
            self.fsmooth.append(smooth)

    def _box_uv(self, verts, f, tile):
        p0 = verts[f[0]]
        p1 = verts[f[1]]
        p2 = verts[f[2]]
        ax = (p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2])
        bx = (p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2])
        nx = ax[1] * bx[2] - ax[2] * bx[1]
        ny = ax[2] * bx[0] - ax[0] * bx[2]
        nz = ax[0] * bx[1] - ax[1] * bx[0]
        axis = max(range(3), key=lambda i: abs((nx, ny, nz)[i]))
        out = []
        for i in f:
            v = verts[i]
            if axis == 0:
                out.append((v[2] / tile, v[1] / tile))
            elif axis == 1:
                out.append((v[0] / tile, v[2] / tile))
            else:
                out.append((v[0] / tile, v[1] / tile))
        return out

    # -- primitives --------------------------------------------------------
    def box(self, x0, x1, y0, y1, z0, z1, mat, smooth=False, skip=()):
        if x1 < x0:
            x0, x1 = x1, x0
        if y1 < y0:
            y0, y1 = y1, y0
        if z1 < z0:
            z0, z1 = z1, z0
        v = [
            (x0, y0, z0), (x1, y0, z0), (x0, y1, z0), (x1, y1, z0),
            (x0, y0, z1), (x1, y0, z1), (x0, y1, z1), (x1, y1, z1),
        ]
        faces = []
        if "z0" not in skip:
            faces.append((0, 2, 3, 1))
        if "z1" not in skip:
            faces.append((4, 5, 7, 6))
        if "y0" not in skip:
            faces.append((0, 1, 5, 4))
        if "y1" not in skip:
            faces.append((2, 6, 7, 3))
        if "x0" not in skip:
            faces.append((0, 4, 6, 2))
        if "x1" not in skip:
            faces.append((1, 3, 7, 5))
        self.add(v, faces, mat, smooth=smooth)

    def quad(self, p0, p1, p2, p3, mat, smooth=False):
        self.add([p0, p1, p2, p3], [(0, 1, 2, 3)], mat, smooth=smooth)

    def tri(self, p0, p1, p2, mat, smooth=False):
        self.add([p0, p1, p2], [(0, 1, 2)], mat, smooth=smooth)

    def lathe(self, profile, mat, center=(0.0, 0.0, 0.0), axis="Y", segs=24, cap_start=False,
              cap_end=False, smooth=True, uv="arc", tile=None, arc=math.tau, start=0.0):
        """Revolve a (radius, height) profile around `axis` through `center`."""
        tile = tile if tile is not None else material_tile(mat)
        cx, cy, cz = center
        closed = abs(arc - math.tau) < 1e-6
        nseg = segs if closed else segs + 1

        def to_world(r, h, th):
            c, s = math.cos(th), math.sin(th)
            if axis == "Y":
                return (cx + r * c, cy + h, cz + r * s)
            if axis == "Z":
                return (cx + r * c, cy + r * s, cz + h)
            return (cx + h, cy + r * c, cz + r * s)

        verts = []
        rings = []
        for (r, h) in profile:
            ring = []
            for j in range(nseg):
                th = start + arc * (j / segs)
                ring.append(len(verts))
                verts.append(to_world(r, h, th))
            rings.append(ring)

        faces = []
        fuvs = []
        for i in range(len(profile) - 1):
            r0, h0 = profile[i]
            r1, h1 = profile[i + 1]
            rref = max((r0 + r1) * 0.5, 1e-4)
            for j in range(segs):
                j1 = (j + 1) % nseg if closed else j + 1
                faces.append((rings[i][j], rings[i][j1], rings[i + 1][j1], rings[i + 1][j]))
                if uv == "planar" and axis == "Z":
                    fuvs.append([
                        (verts[rings[i][j]][0] / tile, verts[rings[i][j]][1] / tile),
                        (verts[rings[i][j1]][0] / tile, verts[rings[i][j1]][1] / tile),
                        (verts[rings[i + 1][j1]][0] / tile, verts[rings[i + 1][j1]][1] / tile),
                        (verts[rings[i + 1][j]][0] / tile, verts[rings[i + 1][j]][1] / tile),
                    ])
                else:
                    u0 = start * rref / tile
                    u1 = (start + arc) * rref / tile
                    ua = u0 + (u1 - u0) * (j / segs)
                    ub = u0 + (u1 - u0) * ((j + 1) / segs)
                    fuvs.append([(ua, h0 / tile), (ub, h0 / tile), (ub, h1 / tile), (ua, h1 / tile)])
        if faces:
            self.add(verts, faces, mat, uvs=fuvs, smooth=smooth)

        if cap_start and profile[0][0] > 1e-5 and closed:
            r, h = profile[0]
            cv = [to_world(r, h, math.tau * j / segs) for j in range(segs)]
            cf = [(0, j + 1, j) for j in range(1, segs - 1)]
            self.add(cv, cf, mat, smooth=False)
        if cap_end and profile[-1][0] > 1e-5 and closed:
            r, h = profile[-1]
            cv = [to_world(r, h, math.tau * j / segs) for j in range(segs)]
            cf = [(0, j, j + 1) for j in range(1, segs - 1)]
            self.add(cv, cf, mat, smooth=False)

    def tube(self, p0, p1, r0, r1, mat, segs=12, caps=True, smooth=True, tile=None):
        tile = tile if tile is not None else material_tile(mat)
        d = (p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2])
        L = math.sqrt(d[0] ** 2 + d[1] ** 2 + d[2] ** 2)
        if L < 1e-7:
            return
        ax = (d[0] / L, d[1] / L, d[2] / L)
        # perpendicular basis
        ref = (0.0, 1.0, 0.0) if abs(ax[1]) < 0.9 else (1.0, 0.0, 0.0)
        e1 = (ax[1] * ref[2] - ax[2] * ref[1], ax[2] * ref[0] - ax[0] * ref[2], ax[0] * ref[1] - ax[1] * ref[0])
        l1 = math.sqrt(e1[0] ** 2 + e1[1] ** 2 + e1[2] ** 2)
        e1 = (e1[0] / l1, e1[1] / l1, e1[2] / l1)
        e2 = (ax[1] * e1[2] - ax[2] * e1[1], ax[2] * e1[0] - ax[0] * e1[2], ax[0] * e1[1] - ax[1] * e1[0])
        verts = []
        for ring, (p, r) in enumerate(((p0, r0), (p1, r1))):
            for j in range(segs):
                th = math.tau * j / segs
                c, s = math.cos(th), math.sin(th)
                verts.append((p[0] + r * (c * e1[0] + s * e2[0]),
                              p[1] + r * (c * e1[1] + s * e2[1]),
                              p[2] + r * (c * e1[2] + s * e2[2])))
        faces = []
        fuvs = []
        rref = max((r0 + r1) * 0.5, 1e-4)
        for j in range(segs):
            j1 = (j + 1) % segs
            faces.append((j, j1, segs + j1, segs + j))
            ua = math.tau * rref * (j / segs) / tile
            ub = math.tau * rref * ((j + 1) / segs) / tile
            fuvs.append([(ua, 0.0), (ub, 0.0), (ub, L / tile), (ua, L / tile)])
        self.add(verts, faces, mat, uvs=fuvs, smooth=smooth)
        if caps:
            if r0 > 1e-5:
                cv = verts[:segs]
                cf = [(0, j + 1, j) for j in range(1, segs - 1)]
                self.add(cv, cf, mat, smooth=False)
            if r1 > 1e-5:
                cv = verts[segs:2 * segs]
                cf = [(0, j, j + 1) for j in range(1, segs - 1)]
                self.add(cv, cf, mat, smooth=False)

    def torus(self, center, R, r, mat, axis="Z", seg_major=24, seg_minor=8, smooth=True,
              arc=math.tau, start=0.0, tile=None):
        tile = tile if tile is not None else material_tile(mat)
        cx, cy, cz = center
        closed = abs(arc - math.tau) < 1e-6
        nmaj = seg_major if closed else seg_major + 1
        verts = []
        for i in range(nmaj):
            th = start + arc * i / seg_major
            ct, st = math.cos(th), math.sin(th)
            for j in range(seg_minor):
                ph = math.tau * j / seg_minor
                rr = R + r * math.cos(ph)
                hh = r * math.sin(ph)
                if axis == "Z":
                    verts.append((cx + rr * ct, cy + rr * st, cz + hh))
                elif axis == "Y":
                    verts.append((cx + rr * ct, cy + hh, cz + rr * st))
                else:
                    verts.append((cx + hh, cy + rr * ct, cz + rr * st))
        faces = []
        fuvs = []
        for i in range(seg_major):
            i1 = (i + 1) % nmaj if closed else i + 1
            for j in range(seg_minor):
                j1 = (j + 1) % seg_minor
                faces.append((i * seg_minor + j, i1 * seg_minor + j, i1 * seg_minor + j1, i * seg_minor + j1))
                ua = math.tau * R * i / seg_major / tile
                ub = math.tau * R * (i + 1) / seg_major / tile
                va = math.tau * r * j / seg_minor / tile
                vb = math.tau * r * (j + 1) / seg_minor / tile
                fuvs.append([(ua, va), (ub, va), (ub, vb), (ua, vb)])
        self.add(verts, faces, mat, uvs=fuvs, smooth=smooth)

    def sphere(self, center, r, mat, segs=16, rings=10, squash=(1.0, 1.0, 1.0), smooth=True):
        cx, cy, cz = center
        verts = []
        rows = []
        for i in range(rings + 1):
            ph = math.pi * i / rings
            rr = r * math.sin(ph)
            yy = r * math.cos(ph)
            if i == 0 or i == rings:
                rows.append([len(verts)])
                verts.append((cx, cy + yy * squash[1], cz))
                continue
            row = []
            for j in range(segs):
                th = math.tau * j / segs
                row.append(len(verts))
                verts.append((cx + rr * math.cos(th) * squash[0], cy + yy * squash[1], cz + rr * math.sin(th) * squash[2]))
            rows.append(row)
        faces = []
        tile = material_tile(mat)
        for i in range(rings):
            a, b = rows[i], rows[i + 1]
            if len(a) == 1:
                for j in range(segs):
                    faces.append((a[0], b[j], b[(j + 1) % segs]))
            elif len(b) == 1:
                for j in range(segs):
                    faces.append((a[j], b[0], a[(j + 1) % segs]))
            else:
                for j in range(segs):
                    j1 = (j + 1) % segs
                    faces.append((a[j], b[j], b[j1], a[j1]))
        uvs = [self._box_uv(verts, f, tile) for f in faces]
        self.add(verts, faces, mat, uvs=uvs, smooth=smooth)

    def extrude(self, poly, axis, a0, a1, mat, smooth=False, caps=True):
        """Extrude a 2D polygon along `axis`.
        axis 'Z': poly = [(x, y), ...]; axis 'X': poly = [(y, z), ...]; axis 'Y': poly = [(x, z), ...]."""
        if a1 < a0:
            a0, a1 = a1, a0
        if axis == "Z":
            p0 = [(x, y, a0) for x, y in poly]
            p1 = [(x, y, a1) for x, y in poly]
            av = (0.0, 0.0, 1.0)
        elif axis == "X":
            p0 = [(a0, y, z) for y, z in poly]
            p1 = [(a1, y, z) for y, z in poly]
            av = (1.0, 0.0, 0.0)
        else:
            p0 = [(x, a0, z) for x, z in poly]
            p1 = [(x, a1, z) for x, z in poly]
            av = (0.0, 1.0, 0.0)
        n = len(poly)
        # Newell normal of p0 polygon
        nx = ny = nz = 0.0
        for i in range(n):
            a = p0[i]
            b = p0[(i + 1) % n]
            nx += (a[1] - b[1]) * (a[2] + b[2])
            ny += (a[2] - b[2]) * (a[0] + b[0])
            nz += (a[0] - b[0]) * (a[1] + b[1])
        if nx * av[0] + ny * av[1] + nz * av[2] < 0:
            p0.reverse()
            p1.reverse()
        verts = p0 + p1
        faces = []
        if caps:
            faces.append(tuple(range(n - 1, -1, -1)))       # at a0, normal -axis
            faces.append(tuple(range(n, 2 * n)))           # at a1, normal +axis
        for i in range(n):
            i1 = (i + 1) % n
            faces.append((i, i1, n + i1, n + i))
        self.add(verts, faces, mat, smooth=smooth)

    def tube_path(self, pts, radius, mat, segs=8, smooth=True, caps=True, radii=None):
        """Sweep a circle along a polyline using parallel transport frames."""
        if len(pts) < 2:
            return
        tile = material_tile(mat)
        n = len(pts)
        tangents = []
        for i in range(n):
            a = pts[max(0, i - 1)]
            b = pts[min(n - 1, i + 1)]
            d = (b[0] - a[0], b[1] - a[1], b[2] - a[2])
            L = math.sqrt(d[0] ** 2 + d[1] ** 2 + d[2] ** 2) or 1.0
            tangents.append((d[0] / L, d[1] / L, d[2] / L))
        t0 = tangents[0]
        ref = (0.0, 1.0, 0.0) if abs(t0[1]) < 0.9 else (1.0, 0.0, 0.0)
        e1 = (t0[1] * ref[2] - t0[2] * ref[1], t0[2] * ref[0] - t0[0] * ref[2], t0[0] * ref[1] - t0[1] * ref[0])
        l1 = math.sqrt(e1[0] ** 2 + e1[1] ** 2 + e1[2] ** 2) or 1.0
        e1 = (e1[0] / l1, e1[1] / l1, e1[2] / l1)
        verts = []
        along = [0.0]
        for i in range(1, n):
            along.append(along[-1] + math.dist(pts[i - 1], pts[i]))
        for i in range(n):
            t = tangents[i]
            # re-orthogonalise e1 against tangent
            d = e1[0] * t[0] + e1[1] * t[1] + e1[2] * t[2]
            e1 = (e1[0] - d * t[0], e1[1] - d * t[1], e1[2] - d * t[2])
            l1 = math.sqrt(e1[0] ** 2 + e1[1] ** 2 + e1[2] ** 2) or 1.0
            e1 = (e1[0] / l1, e1[1] / l1, e1[2] / l1)
            e2 = (t[1] * e1[2] - t[2] * e1[1], t[2] * e1[0] - t[0] * e1[2], t[0] * e1[1] - t[1] * e1[0])
            r = radii[i] if radii is not None else radius
            for j in range(segs):
                th = math.tau * j / segs
                c, s = math.cos(th), math.sin(th)
                verts.append((pts[i][0] + r * (c * e1[0] + s * e2[0]),
                              pts[i][1] + r * (c * e1[1] + s * e2[1]),
                              pts[i][2] + r * (c * e1[2] + s * e2[2])))
        faces = []
        fuvs = []
        for i in range(n - 1):
            for j in range(segs):
                j1 = (j + 1) % segs
                faces.append((i * segs + j, i * segs + j1, (i + 1) * segs + j1, (i + 1) * segs + j))
                ua = math.tau * radius * j / segs / tile
                ub = math.tau * radius * (j + 1) / segs / tile
                fuvs.append([(ua, along[i] / tile), (ub, along[i] / tile),
                              (ub, along[i + 1] / tile), (ua, along[i + 1] / tile)])
        self.add(verts, faces, mat, uvs=fuvs, smooth=smooth)
        if caps:
            cv0 = verts[:segs]
            cf0 = [(0, j + 1, j) for j in range(1, segs - 1)]
            self.add(cv0, cf0, mat, smooth=False)
            cv1 = verts[(n - 1) * segs:n * segs]
            cf1 = [(0, j, j + 1) for j in range(1, segs - 1)]
            self.add(cv1, cf1, mat, smooth=False)

    def ribbon(self, pts, width, mat, normal_hint=(0.0, 0.0, 1.0), taper=True, smooth=True):
        """Flat ribbon along a polyline (kelp blades)."""
        n = len(pts)
        verts = []
        for i in range(n):
            a = pts[max(0, i - 1)]
            b = pts[min(n - 1, i + 1)]
            d = (b[0] - a[0], b[1] - a[1], b[2] - a[2])
            L = math.sqrt(d[0] ** 2 + d[1] ** 2 + d[2] ** 2) or 1.0
            t = (d[0] / L, d[1] / L, d[2] / L)
            # side vector = t x hint
            s = (t[1] * normal_hint[2] - t[2] * normal_hint[1],
                 t[2] * normal_hint[0] - t[0] * normal_hint[2],
                 t[0] * normal_hint[1] - t[1] * normal_hint[0])
            ls = math.sqrt(s[0] ** 2 + s[1] ** 2 + s[2] ** 2) or 1.0
            s = (s[0] / ls, s[1] / ls, s[2] / ls)
            tt = i / (n - 1)
            w = width * (math.sin(math.pi * (0.08 + 0.92 * tt)) ** 0.6 if taper else 1.0) * 0.5
            p = pts[i]
            verts.append((p[0] - s[0] * w, p[1] - s[1] * w, p[2] - s[2] * w))
            verts.append((p[0] + s[0] * w, p[1] + s[1] * w, p[2] + s[2] * w))
        faces = []
        tile = material_tile(mat)
        for i in range(n - 1):
            a, b, c, d = 2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2
            faces.append((a, b, c, d))
        uvs = [self._box_uv(verts, f, tile) for f in faces]
        self.add(verts, faces, mat, uvs=uvs, smooth=smooth)

    def stats(self):
        tris = sum(max(0, len(f) - 2) for f in self.faces)
        return {"verts": len(self.verts), "faces": len(self.faces), "tris": tris}

    def merge(self, other, transform=None):
        """Append another Geo (optionally transformed) keeping UVs / materials intact."""
        base = len(self.verts)
        if transform is None:
            self.verts.extend(other.verts)
        else:
            self.verts.extend(transform(v) for v in other.verts)
        for k in self.attrs:
            self.attrs[k].extend(other.attrs[k])
        for f, uv, m, s in zip(other.faces, other.uvs, other.fmat, other.fsmooth):
            self.faces.append(tuple(base + j for j in f))
            self.uvs.append(uv)
            self.fmat.append(m)
            self.fsmooth.append(s)
        return self

    # -- build --------------------------------------------------------------
    def build(self, collection, origin=(0.0, 0.0, 0.0), materials=None, parent=None):
        ox, oy, oz = origin
        mesh = bpy.data.meshes.new(self.name + "_mesh")
        bverts = [(v[0] - ox, -(v[2] - oz), v[1] - oy) for v in self.verts]
        mesh.from_pydata(bverts, [], self.faces)
        mesh.update()
        for k, vals in self.attrs.items():
            if any(v != 0.0 for v in vals):
                a = mesh.attributes.new(k, "FLOAT", "POINT")
                a.data.foreach_set("value", vals)
        uvlayer = mesh.uv_layers.new(name="UVMap")
        flat = []
        for fuv in self.uvs:
            for u, v in fuv:
                flat.extend((u, v))
        try:
            uvlayer.uv.foreach_set("vector", flat)
        except Exception:
            uvlayer.data.foreach_set("uv", flat)
        mats = list(materials) if materials is not None else sorted(set(self.fmat))
        for m in mats:
            mesh.materials.append(bpy.data.materials[m])
        idx = {m: i for i, m in enumerate(mats)}
        mesh.polygons.foreach_set("material_index", [idx[m] for m in self.fmat])
        mesh.polygons.foreach_set("use_smooth", [1 if s else 0 for s in self.fsmooth])
        mesh.update()
        obj = bpy.data.objects.new(self.name, mesh)
        world_loc = (ox, -oz, oy)
        if parent is not None:
            obj.parent = parent
            pl = parent.matrix_world.translation if parent.parent is None else (0, 0, 0)
            obj.location = (world_loc[0] - pl.x, world_loc[1] - pl.y, world_loc[2] - pl.z)
        else:
            obj.location = world_loc
        collection.objects.link(obj)
        return obj


# Material tile sizes (metres per texture repeat) are registered by antiphon_materials.
_TILES = {}


def register_tiles(tiles):
    _TILES.update(tiles)


def material_tile(mat):
    return _TILES.get(mat, 1.0)


# ---------------------------------------------------------------------------
# Collections
# ---------------------------------------------------------------------------
def ensure_collection(name, parent=None):
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        (parent or bpy.context.scene.collection).children.link(col)
    return col


def link_only(obj, collection):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    collection.objects.link(obj)


# ---------------------------------------------------------------------------
# GLB helpers (pure stdlib)
# ---------------------------------------------------------------------------
def read_glb_json(path):
    with open(path, "rb") as fh:
        data = fh.read()
    magic, version, length = struct.unpack_from("<4sII", data, 0)
    if magic != b"glTF":
        raise ValueError(f"{path} is not a GLB")
    clen, ctype = struct.unpack_from("<II", data, 12)
    js = json.loads(data[20:20 + clen].decode("utf-8"))
    return js, data


def atomic_write_bytes(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "wb") as fh:
        fh.write(data)
        fh.flush()
        os.fsync(fh.fileno())
    os.replace(tmp, path)


def atomic_write_text(path, text):
    atomic_write_bytes(path, text.encode("utf-8"))
