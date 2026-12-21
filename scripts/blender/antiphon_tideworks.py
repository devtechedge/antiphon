"""ANTIPHON tideworks: the tide crypt machinery in tideworks.glb.
MECH_Turbine > ROTOR_Turbine, WHEEL_Sluice, MECH_BellowsA/B/C, MECH_Sump > ROTOR_Sump,
plus the static brass grille and iron sluice gate."""
from __future__ import annotations

import math

from antiphon_common import Geo, SEED

FLOOR_Y = -0.16
CEIL_Y = 1.05
GRILLE_Z = 4.14

TURBINE_CENTRE = (0.0, 0.34, 2.95)
WHEEL_CENTRE = (2.30, 0.72, 4.30)
SUMP_CENTRE = (3.20, 0.52, 3.06)
BELLOWS_X = (-3.30, -2.48, -1.66)
BELLOWS_Z = 2.78


def _replace_geo():
    return Geo("tmp")


# ---------------------------------------------------------------------------
# Bellows
# ---------------------------------------------------------------------------
def _build_bellows(name, cx):
    geo = Geo(name)
    # local coordinates relative to the base centre (origin = (cx, FLOOR_Y, BELLOWS_Z))
    hw, hd = 0.35, 0.47
    # base board
    geo.box(-hw, hw, 0.0, 0.07, -hd, hd, "MAT_Oak_Black")
    # leather pleats (5 folds, tapering)
    y = 0.07
    for i in range(5):
        seg = 0.11
        k = i / 4.0
        ax = hw - 0.03 - 0.06 * k
        az = hd - 0.03 - 0.06 * k
        geo.box(-ax, ax, y, y + seg * 0.82, -az, az, "MAT_Leather")
        geo.box(-ax - 0.012, ax + 0.012, y + seg * 0.82, y + seg, -az - 0.012, az + 0.012, "MAT_Oak_Black")
        y += seg
    # top board + iron weight + brass strap
    geo.box(-hw + 0.09, hw - 0.09, y, y + 0.07, -hd + 0.10, hd - 0.10, "MAT_Oak_Polished")
    geo.box(-0.07, 0.07, y + 0.07, y + 0.145, -0.13, 0.13, "MAT_Steel_Dark")
    geo.torus((0.0, y + 0.105, 0.0), 0.06, 0.014, "MAT_Brass_Aged", axis="Y", seg_major=12, seg_minor=6)
    # brass inlet pipe into the crypt floor
    geo.tube((-hw + 0.18, 0.05, hd), (-hw + 0.18, 0.05, hd + 0.28), 0.055, 0.055, "MAT_Brass_Aged", segs=10)
    return geo


# ---------------------------------------------------------------------------
# Turbine
# ---------------------------------------------------------------------------
def _build_turbine_housing():
    geo = Geo("MECH_Turbine")
    cx, cy, cz = TURBINE_CENTRE
    # axle shaft along X
    geo.lathe([(0.0, -0.66), (0.045, -0.66), (0.045, 0.66), (0.0, 0.66)], "MAT_Steel_Dark",
               center=(cx, cy, cz), axis="X", segs=12, smooth=True)
    # bearing blocks
    for sx in (-1, 1):
        bx = cx + sx * 0.56
        geo.box(bx - 0.07, bx + 0.07, FLOOR_Y, cy - 0.02, cz - 0.11, cz + 0.11, "MAT_Steel_Dark")
        geo.lathe([(0.085, -0.085), (0.10, -0.07), (0.10, 0.07), (0.085, 0.085)], "MAT_Brass_Aged",
                   center=(bx, cy, cz), axis="X", segs=14, smooth=True)
    # bronze race ring behind the drum
    geo.torus((cx, cy, cz - 0.02), 0.44, 0.03, "MAT_Brass_Aged", axis="X", seg_major=28, seg_minor=8)
    # riser pipe to the wind chest
    geo.tube((cx, cy + 0.40, cz), (cx, CEIL_Y, cz), 0.075, 0.075, "MAT_Brass_Aged", segs=12)
    # outflow pipe to the sump side
    geo.tube((cx + 0.62, cy - 0.12, cz), (SUMP_CENTRE[0] - 0.16, cy - 0.12, cz), 0.05, 0.05, "MAT_Copper_Verdigris", segs=10)
    return geo


def _build_turbine_rotor():
    geo = Geo("ROTOR_Turbine")
    cx, cy, cz = TURBINE_CENTRE
    # hub
    geo.lathe([(0.0, -0.46), (0.125, -0.46), (0.135, -0.42), (0.105, -0.36), (0.105, 0.36),
                (0.135, 0.42), (0.125, 0.46), (0.0, 0.46)], "MAT_Brass_Aged",
               center=(cx, cy, cz), axis="X", segs=18, smooth=True)
    # end rims
    for sx in (-1, 1):
        geo.torus((cx + sx * 0.41, cy, cz), 0.385, 0.032, "MAT_Brass_Aged", axis="X", seg_major=28, seg_minor=8)
    # 12 paddles
    tmp = _replace_geo()
    tmp.box(cx - 0.40, cx + 0.40, cy + 0.135, cy + 0.375, cz - 0.018, cz + 0.018, "MAT_Copper_Verdigris")
    for k in range(12):
        th = math.tau * k / 12.0

        def rot(v, th=th):
            dy, dz = v[1] - cy, v[2] - cz
            return (v[0], cy + dy * math.cos(th) - dz * math.sin(th), cz + dy * math.sin(th) + dz * math.cos(th))

        geo.merge(tmp, transform=rot)
    # paddle tips (brass wear strips)
    tmp2 = _replace_geo()
    tmp2.box(cx - 0.40, cx + 0.40, cy + 0.365, cy + 0.395, cz - 0.024, cz + 0.024, "MAT_Brass_Aged")
    for k in range(12):
        th = math.tau * (k + 0.5) / 12.0

        def rot2(v, th=th):
            dy, dz = v[1] - cy, v[2] - cz
            return (v[0], cy + dy * math.cos(th) - dz * math.sin(th), cz + dy * math.sin(th) + dz * math.cos(th))

        geo.merge(tmp2, transform=rot2)
    return geo


# ---------------------------------------------------------------------------
# Sluice
# ---------------------------------------------------------------------------
def _build_sluice_gate():
    geo = Geo("MECH_SluiceGate")
    gx = WHEEL_CENTRE[0]
    # dark sluice aperture in the crypt back/side wall
    geo.box(gx - 0.26, gx + 0.26, -0.08, 0.62, 3.29, 3.31, "MAT_Ebony")
    # iron frame
    for sx in (-1, 1):
        geo.box(gx + sx * 0.29 - 0.035, gx + sx * 0.29 + 0.035, FLOOR_Y, 0.80, 3.30, 3.44, "MAT_Steel_Dark")
    geo.box(gx - 0.34, gx + 0.34, 0.78, 0.86, 3.30, 3.44, "MAT_Steel_Dark")
    # gate plate with ribs
    geo.box(gx - 0.235, gx + 0.235, 0.04, 0.68, 3.33, 3.40, "MAT_Steel_Dark")
    for yy in (0.14, 0.30, 0.46, 0.60):
        geo.box(gx - 0.245, gx + 0.245, yy - 0.022, yy + 0.022, 3.40, 3.44, "MAT_Steel_Dark")
    # threaded spindle to the handwheel
    geo.tube((gx, WHEEL_CENTRE[1], 3.42), (gx, WHEEL_CENTRE[1], WHEEL_CENTRE[2]), 0.026, 0.026, "MAT_Steel_Dark", segs=10)
    geo.tube((gx - 0.10, WHEEL_CENTRE[1], 4.04), (gx + 0.10, WHEEL_CENTRE[1], 4.04), 0.035, 0.035, "MAT_Steel_Dark", segs=10)
    return geo


def _build_sluice_wheel():
    geo = Geo("WHEEL_Sluice")
    cx, cy, cz = WHEEL_CENTRE
    # outer rim
    geo.torus((cx, cy, cz), 0.225, 0.024, "MAT_Brass_Aged", axis="Z", seg_major=24, seg_minor=8)
    # hub
    geo.lathe([(0.0, 0.0), (0.062, 0.0), (0.070, 0.03), (0.070, 0.075), (0.050, 0.095), (0.0, 0.10)],
               "MAT_Brass_Aged", center=(cx, cy, cz - 0.05), axis="Z", segs=14, smooth=True)
    # four spokes
    for k in range(4):
        a = math.tau * k / 4 + math.radians(45)
        dx, dy = math.cos(a), math.sin(a)
        geo.tube((cx + dx * 0.05, cy + dy * 0.05, cz), (cx + dx * 0.215, cy + dy * 0.215, cz), 0.017, 0.017,
                 "MAT_Steel_Dark", segs=8)
    # hand knobs on the rim
    for k in range(5):
        a = math.tau * k / 5 + 0.3
        geo.sphere((cx + math.cos(a) * 0.225, cy + math.sin(a) * 0.225, cz + 0.045), 0.026,
                    "MAT_Brass_Aged", segs=10, rings=6)
    # axle cap
    geo.tube((cx, cy, cz - 0.06), (cx, cy, cz + 0.02), 0.04, 0.04, "MAT_Steel_Dark", segs=10)
    return geo


# ---------------------------------------------------------------------------
# Sump
# ---------------------------------------------------------------------------
def _build_sump_housing():
    geo = Geo("MECH_Sump")
    cx, cy, cz = SUMP_CENTRE
    # barrel facing the viewer (rotationally symmetric around Z through the origin)
    prof = [(0.20, -0.30), (0.20, -0.22), (0.225, -0.20), (0.225, -0.16), (0.205, -0.14),
            (0.205, -0.04), (0.185, -0.02), (0.185, 0.02), (0.165, 0.04), (0.150, 0.04),
            (0.150, 0.02), (0.10, -0.06), (0.0, -0.06)]
    geo.lathe(prof, "MAT_Brass_Aged", center=(cx, cy, cz), axis="Z", segs=22, smooth=True)
    # dark recessed throat behind the impeller
    geo.lathe([(0.0, -0.08), (0.152, -0.08)], "MAT_Steel_Dark", center=(cx, cy, cz), axis="Z", segs=20,
               smooth=False)
    # vertical inlet pipe on the axis (invariant under rotation about Z)
    geo.tube((cx, FLOOR_Y, cz), (cx, cy - 0.12, cz), 0.085, 0.085, "MAT_Brass_Aged", segs=14)
    geo.torus((cx, cy - 0.19, cz), 0.12, 0.028, "MAT_Brass_Aged", axis="Y", seg_major=16, seg_minor=6)
    geo.torus((cx, FLOOR_Y + 0.03, cz), 0.10, 0.03, "MAT_Brass_Aged", axis="Y", seg_major=16, seg_minor=6)
    # outlet pipe elbow to the right
    geo.tube((cx + 0.18, cy, cz - 0.12), (cx + 0.62, cy, cz - 0.12), 0.055, 0.055, "MAT_Brass_Aged", segs=12)
    geo.tube((cx + 0.62, cy, cz - 0.12), (cx + 0.62, CEIL_Y - 0.05, cz - 0.12), 0.055, 0.055, "MAT_Brass_Aged", segs=12)
    return geo


def _build_sump_rotor():
    geo = Geo("ROTOR_Sump")
    cx, cy, cz = SUMP_CENTRE
    # hub
    geo.lathe([(0.0, -0.02), (0.045, -0.02), (0.045, 0.05), (0.03, 0.065), (0.0, 0.07)],
               "MAT_Brass_Aged", center=(cx, cy, cz), axis="Z", segs=12, smooth=True)
    # outer shroud ring
    geo.torus((cx, cy, cz + 0.01), 0.145, 0.014, "MAT_Brass_Aged", axis="Z", seg_major=22, seg_minor=6)
    # 6 curved vanes
    tmp = _replace_geo()
    tmp.box(cx + 0.05, cx + 0.145, cy - 0.012, cy + 0.012, cz, cz + 0.03, "MAT_Copper_Verdigris")
    for k in range(6):
        th = math.tau * k / 6.0

        def rot(v, th=th):
            dx, dy = v[0] - cx, v[1] - cy
            return (cx + dx * math.cos(th) - dy * math.sin(th), cy + dx * math.sin(th) + dy * math.cos(th), v[2])

        geo.merge(tmp, transform=rot)
    return geo


# ---------------------------------------------------------------------------
# Static brass grille
# ---------------------------------------------------------------------------
def _build_grille():
    geo = Geo("MECH_CryptGrille")
    x0, x1 = -4.06, 4.06
    n = 35
    for i in range(n):
        x = x0 + (x1 - x0) * i / (n - 1)
        geo.tube((x, -0.18, GRILLE_Z), (x, 1.015, GRILLE_Z), 0.016, 0.016, "MAT_Brass_Aged", segs=8)
        # small spear finial at the top of every 5th bar
        if i % 5 == 0:
            geo.sphere((x, 1.03, GRILLE_Z), 0.028, "MAT_Brass_Aged", segs=8, rings=5)
    # horizontal rails
    for yy in (0.08, 0.54, 0.94):
        geo.tube((x0 - 0.04, yy, GRILLE_Z + 0.012), (x1 + 0.04, yy, GRILLE_Z + 0.012), 0.022, 0.022,
                 "MAT_Brass_Aged", segs=10)
    # central lock boss
    geo.lathe([(0.0, 0.0), (0.075, 0.0), (0.075, 0.03), (0.05, 0.055), (0.0, 0.06)], "MAT_Brass_Aged",
               center=(0.0, 0.94, GRILLE_Z + 0.02), axis="Z", segs=14, smooth=True)
    return geo


# ---------------------------------------------------------------------------
# Build
# ---------------------------------------------------------------------------
def build_tideworks(collection):
    objs = {}
    # bellows
    for label, cx in zip(("A", "B", "C"), BELLOWS_X):
        name = f"MECH_Bellows{label}"
        geo = _build_bellows(name, cx)
        objs[name] = geo.build(collection, origin=(cx, FLOOR_Y, BELLOWS_Z),
                                materials=["MAT_Oak_Black", "MAT_Leather", "MAT_Oak_Polished",
                                           "MAT_Steel_Dark", "MAT_Brass_Aged"])
    # turbine
    geo = _build_turbine_housing()
    objs["MECH_Turbine"] = geo.build(collection, origin=TURBINE_CENTRE,
                                      materials=["MAT_Steel_Dark", "MAT_Brass_Aged", "MAT_Copper_Verdigris"])
    geo = _build_turbine_rotor()
    rotor = geo.build(collection, origin=TURBINE_CENTRE,
                       materials=["MAT_Brass_Aged", "MAT_Copper_Verdigris"])
    rotor.parent = objs["MECH_Turbine"]
    objs["ROTOR_Turbine"] = rotor
    # sluice
    geo = _build_sluice_gate()
    objs["MECH_SluiceGate"] = geo.build(collection, origin=(WHEEL_CENTRE[0], 0.4, 3.7),
                                         materials=["MAT_Steel_Dark", "MAT_Ebony"])
    geo = _build_sluice_wheel()
    objs["WHEEL_Sluice"] = geo.build(collection, origin=WHEEL_CENTRE,
                                      materials=["MAT_Brass_Aged", "MAT_Steel_Dark"])
    # sump
    geo = _build_sump_housing()
    objs["MECH_Sump"] = geo.build(collection, origin=SUMP_CENTRE,
                                   materials=["MAT_Brass_Aged", "MAT_Steel_Dark", "MAT_Copper_Verdigris"])
    geo = _build_sump_rotor()
    rotor = geo.build(collection, origin=SUMP_CENTRE, materials=["MAT_Brass_Aged", "MAT_Copper_Verdigris"])
    rotor.parent = objs["MECH_Sump"]
    objs["ROTOR_Sump"] = rotor
    # grille
    geo = _build_grille()
    objs["MECH_CryptGrille"] = geo.build(collection, origin=(0.0, 0.4, GRILLE_Z),
                                          materials=["MAT_Brass_Aged"])
    return objs
