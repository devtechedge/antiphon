"""ANTIPHON materials: procedural source graphs -> Cycles bakes -> PBR texture sets -> export materials."""
from __future__ import annotations

import math
import os
import struct
import time
import zlib

import bpy
import numpy as np

from antiphon_common import TEX_DIR, material_tile, register_tiles

# ---------------------------------------------------------------------------
# Colour helpers
# ---------------------------------------------------------------------------
def _s2l(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hexlin(h):
    h = h.lstrip("#")
    return tuple(_s2l(int(h[i:i + 2], 16) / 255.0) for i in (0, 2, 4))


# ---------------------------------------------------------------------------
# Material specifications
# ---------------------------------------------------------------------------
# "size": baked texture resolution (px); "tile": metres per texture repeat; "tex": shared texture set key
MATERIAL_SPECS = {
    # --- pipe ranks (contractual) ---
    "MAT_Tin_Unda":        {"tex": "tin_unda",        "size": 1024, "normal": 1024, "orm": 512, "tile": 1.4},
    "MAT_Tin_Vox":         {"tex": "tin_vox",         "size": 512,  "normal": 512,  "orm": 512, "tile": 1.4},
    "MAT_Glass_Vitrum":    {"tex": "glass_vitrum",    "size": 1024, "normal": 512,  "orm": 512, "tile": 1.2},
    "MAT_Copper_Tonitrus": {"tex": "copper_tonitrus", "size": 1024, "normal": 1024, "orm": 512, "tile": 1.5},
    # --- organ wood & metals ---
    "MAT_Oak_Black":       {"tex": "oak_black",       "size": 1024, "normal": 1024, "orm": 512, "tile": 1.5},
    "MAT_Oak_Polished":    {"tex": "oak_polished",    "size": 512,  "normal": 512,  "orm": 512, "tile": 1.1},
    "MAT_Brass_Aged":      {"tex": "brass_aged",      "size": 1024, "normal": 1024, "orm": 512, "tile": 0.9},
    "MAT_Copper_Verdigris": {"tex": "copper_verdigris", "size": 1024, "normal": 512, "orm": 512, "tile": 1.3},
    "MAT_Steel_Dark":      {"tex": "steel_dark",      "size": 512,  "normal": 512,  "orm": 512, "tile": 1.0},
    # --- console ---
    "MAT_Ivory":           {"tex": "ivory",           "size": 512,  "normal": 512,  "orm": 512, "tile": 0.45},
    "MAT_Ebony":           {"tex": "ebony",           "size": 512,  "normal": 512,  "orm": 512, "tile": 0.6},
    "MAT_Leather":         {"tex": "leather",         "size": 512,  "normal": 512,  "orm": 512, "tile": 0.7},
    "MAT_Parchment":       {"tex": "parchment",       "size": 512,  "normal": 512,  "orm": 512, "tile": 0.8},
    "MAT_Wax":              {"tex": "wax",             "size": 512,  "normal": 512,  "orm": 512, "tile": 0.4},
    # --- cavern & props ---
    "MAT_Basalt_Wet":      {"tex": "basalt_wet",      "size": 1024, "normal": 1024, "orm": 512, "tile": 3.2},
    "MAT_Limestone":       {"tex": "limestone",       "size": 1024, "normal": 1024, "orm": 512, "tile": 2.6},
    "MAT_Barnacle":        {"tex": "barnacle",        "size": 512,  "normal": 512,  "orm": 512, "tile": 0.35},
    "MAT_Kelp":            {"tex": "kelp",            "size": 512,  "normal": 512,  "orm": 512, "tile": 0.9},
    "MAT_Rope":            {"tex": "rope",            "size": 512,  "normal": 512,  "orm": 512, "tile": 0.3},
    # --- emissive (no textures) ---
    "MAT_Flame":           {"tex": None,              "size": 0,    "normal": 0,    "orm": 0,    "tile": 0.2},
}

register_tiles({name: spec["tile"] for name, spec in MATERIAL_SPECS.items()})

# Colour constants used by the graphs and by non-textured materials
RANK_EMISSION = {
    "MAT_Tin_Unda": ("#cfe4ff", 0.20),
    "MAT_Tin_Vox": ("#f2c47c", 0.16),
    "MAT_Glass_Vitrum": ("#54e6c4", 1.65),
    "MAT_Copper_Tonitrus": ("#ff8a4c", 0.24),
    "MAT_Flame": ("#ffb45c", 9.0),
}


# ---------------------------------------------------------------------------
# Shader graph helper
# ---------------------------------------------------------------------------
class Graph:
    def __init__(self, nt):
        self.nt = nt

    def new(self, kind, **props):
        n = self.nt.nodes.new(kind)
        for k, v in props.items():
            setattr(n, k, v)
        return n

    def link(self, src, dst_socket):
        self.nt.links.new(src, dst_socket)

    def torus(self, fu, fv, radius=1.0):
        """Seamless 4D torus mapping of the [0,1]^2 UV square -> (vector socket, w socket)."""
        tc = self.new("ShaderNodeTexCoord")
        sep = self.new("ShaderNodeSeparateXYZ")
        self.link(tc.outputs["UV"], sep.inputs[0])
        au = self.math("MULTIPLY", sep.outputs[0], math.tau * fu)
        bv = self.math("MULTIPLY", sep.outputs[1], math.tau * fv)
        cx = self.math("MULTIPLY", self.math("COSINE", au), radius)
        cy = self.math("MULTIPLY", self.math("SINE", au), radius)
        cz = self.math("MULTIPLY", self.math("COSINE", bv), radius)
        w = self.math("MULTIPLY", self.math("SINE", bv), radius)
        comb = self.new("ShaderNodeCombineXYZ")
        self.link(cx, comb.inputs[0])
        self.link(cy, comb.inputs[1])
        self.link(cz, comb.inputs[2])
        return comb.outputs[0], w

    def math(self, op, a, b=None, c=None, clamp=False):
        n = self.new("ShaderNodeMath", operation=op, use_clamp=clamp)
        for idx, val in enumerate((a, b, c)):
            if val is None:
                continue
            if isinstance(val, (int, float)):
                n.inputs[idx].default_value = float(val)
            else:
                self.link(val, n.inputs[idx])
        return n.outputs[0]

    def noise(self, fu, fv, detail=6.0, rough=0.55, distortion=0.0, lacunarity=2.0):
        vec, w = self.torus(fu, fv)
        n = self.new("ShaderNodeTexNoise", noise_dimensions="4D")
        n.inputs["Scale"].default_value = 1.0
        n.inputs["Detail"].default_value = detail
        n.inputs["Roughness"].default_value = rough
        n.inputs["Lacunarity"].default_value = lacunarity
        n.inputs["Distortion"].default_value = distortion
        self.link(vec, n.inputs["Vector"])
        self.link(w, n.inputs["W"])
        return n.outputs[0]

    def voronoi(self, fu, fv, feature="F1", distance="EUCLIDEAN", randomness=1.0):
        vec, w = self.torus(fu, fv)
        n = self.new("ShaderNodeTexVoronoi", voronoi_dimensions="4D", feature=feature, distance=distance)
        n.inputs["Scale"].default_value = 1.0
        n.inputs["Randomness"].default_value = randomness
        self.link(vec, n.inputs["Vector"])
        self.link(w, n.inputs["W"])
        return n.outputs[0]

    def wave(self, fu, fv, scale=1.0, wave_type="BANDS", distortion=0.0, detail=0.0,
             profile="SIN", direction="X"):
        vec, _w = self.torus(fu, fv)
        n = self.new("ShaderNodeTexWave", wave_type=wave_type, wave_profile=profile)
        n.bands_direction = direction
        n.inputs["Scale"].default_value = scale
        n.inputs["Distortion"].default_value = distortion
        n.inputs["Detail"].default_value = detail
        self.link(vec, n.inputs["Vector"])
        return n.outputs[1]

    def ramp(self, fac, stops, interp="LINEAR"):
        r = self.new("ShaderNodeValToRGB")
        r.color_ramp.interpolation = interp
        els = r.color_ramp.elements
        # first stop
        els[0].position = stops[0][0]
        c = stops[0][1]
        els[0].color = (c[0], c[1], c[2], 1.0)
        els[1].position = stops[-1][0]
        c = stops[-1][1]
        els[1].color = (c[0], c[1], c[2], 1.0)
        for pos, col in stops[1:-1]:
            e = els.new(pos)
            e.color = (col[0], col[1], col[2], 1.0)
        self._feed(fac, r.inputs[0])
        return r.outputs[0]

    def ramp_f(self, fac, stops, interp="LINEAR"):
        """Grayscale ramp returning a float socket (via ColorRamp then RGB to BW)."""
        r = self.new("ShaderNodeValToRGB")
        r.color_ramp.interpolation = interp
        els = r.color_ramp.elements
        els[0].position = stops[0][0]
        els[0].color = (stops[0][1],) * 3 + (1.0,)
        els[1].position = stops[-1][0]
        els[1].color = (stops[-1][1],) * 3 + (1.0,)
        for pos, val in stops[1:-1]:
            e = els.new(pos)
            e.color = (val, val, val, 1.0)
        self._feed(fac, r.inputs[0])
        return r.outputs[0]

    def map_range(self, val, fmin, fmax, tmin, tmax, clamp=True):
        n = self.new("ShaderNodeMapRange", clamp=clamp)
        self._feed(val, n.inputs[0])
        n.inputs[1].default_value = fmin
        n.inputs[2].default_value = fmax
        n.inputs[3].default_value = tmin
        n.inputs[4].default_value = tmax
        return n.outputs[0]

    def mix(self, fac, a, b, blend="MIX"):
        n = self.new("ShaderNodeMix", data_type="RGBA", blend_type=blend)
        n.clamp_factor = True
        self._feed(fac, n.inputs[0])
        self._feed(a, n.inputs[6])
        self._feed(b, n.inputs[7])
        return n.outputs[2]

    def mix_f(self, fac, a, b):
        n = self.new("ShaderNodeMix", data_type="FLOAT")
        n.clamp_factor = True
        self._feed(fac, n.inputs[0])
        self._feed(a, n.inputs[2])
        self._feed(b, n.inputs[3])
        return n.outputs[0]

    def combine(self, r, g, b):
        n = self.new("ShaderNodeCombineColor")
        self._feed(r, n.inputs[0])
        self._feed(g, n.inputs[1])
        self._feed(b, n.inputs[2])
        return n.outputs[0]

    def _feed(self, val, socket):
        if isinstance(val, (int, float)):
            socket.default_value = float(val)
        elif isinstance(val, (tuple, list)):
            socket.default_value = tuple(val) + ((1.0,) if len(val) == 3 and socket.type == "RGBA" else ())
        else:
            self.link(val, socket)


# ---------------------------------------------------------------------------
# Procedural graphs for each texture set
# ---------------------------------------------------------------------------
def _graph_oak_black(g):
    grain = g.noise(3, 16, detail=9.0, rough=0.66, distortion=1.1)
    pores = g.noise(26, 7, detail=6.0, rough=0.62)
    broad = g.noise(4, 4, detail=4.0, rough=0.5)
    base = g.ramp(grain, [(0.28, hexlin("#080605")), (0.50, hexlin("#1d130c")), (0.70, hexlin("#3b2718")), (0.86, hexlin("#54371f"))])
    base = g.mix(g.map_range(broad, 0.3, 0.72, 0.0, 0.55), base, g.ramp(pores, [(0.3, hexlin("#0a0706")), (0.7, hexlin("#4a3019"))]), blend="MULTIPLY")
    height = g.math("ADD", g.math("MULTIPLY", grain, 0.62), g.math("MULTIPLY", pores, 0.38))
    rough = g.map_range(grain, 0.28, 0.78, 0.40, 0.70)
    ao = g.map_range(pores, 0.25, 0.7, 0.62, 1.0)
    return {"base": base, "rough": rough, "metal": 0.0, "height": height, "ao": ao, "bump": 0.75, "dist": 0.014}


def _graph_oak_polished(g):
    grain = g.noise(3, 14, detail=8.0, rough=0.6, distortion=0.9)
    pores = g.noise(30, 8, detail=5.0, rough=0.55)
    base = g.ramp(grain, [(0.28, hexlin("#2c1608")), (0.50, hexlin("#6b3a18")), (0.70, hexlin("#a6642c")), (0.86, hexlin("#c98a48"))])
    base = g.mix(g.map_range(pores, 0.3, 0.72, 0.0, 0.4), base, g.ramp(pores, [(0.3, hexlin("#3a1d0c")), (0.7, hexlin("#b9763a"))]), blend="MULTIPLY")
    height = g.math("ADD", g.math("MULTIPLY", grain, 0.7), g.math("MULTIPLY", pores, 0.3))
    rough = g.map_range(grain, 0.28, 0.78, 0.22, 0.42)
    ao = g.map_range(pores, 0.25, 0.7, 0.72, 1.0)
    return {"base": base, "rough": rough, "metal": 0.0, "height": height, "ao": ao, "bump": 0.5, "dist": 0.010}


def _graph_brass_aged(g):
    tarnish = g.noise(5, 5, detail=10.0, rough=0.62, distortion=0.7)
    pits = g.noise(26, 26, detail=5.0, rough=0.55)
    scratch = g.noise(40, 6, detail=4.0, rough=0.5)
    base = g.ramp(tarnish, [(0.30, hexlin("#2e2310")), (0.46, hexlin("#7a5a24")), (0.60, hexlin("#c99a4b")), (0.78, hexlin("#e8c477"))])
    base = g.mix(g.map_range(scratch, 0.35, 0.7, 0.0, 0.4), base, g.ramp(pits, [(0.3, hexlin("#5a421c")), (0.7, hexlin("#d9b062"))]), blend="MIX")
    height = g.math("ADD", g.math("MULTIPLY", pits, 0.6), g.math("MULTIPLY", scratch, 0.4))
    rough = g.ramp_f(tarnish, [(0.28, 0.24), (0.55, 0.36), (0.8, 0.56)])
    metal = g.ramp_f(tarnish, [(0.28, 0.80), (0.5, 1.0), (0.8, 1.0)])
    ao = g.map_range(pits, 0.25, 0.7, 0.62, 1.0)
    return {"base": base, "rough": rough, "metal": metal, "height": height, "ao": ao, "bump": 0.55, "dist": 0.010}


def _graph_copper_verdigris(g):
    patina = g.noise(4, 4, detail=9.0, rough=0.62, distortion=0.8)
    pits = g.noise(22, 22, detail=6.0, rough=0.6)
    veins = g.noise(9, 9, detail=7.0, rough=0.6, distortion=1.4)
    copper = g.ramp(pits, [(0.3, hexlin("#3a180a")), (0.5, hexlin("#8f4a26")), (0.72, hexlin("#c77b46"))])
    verd = g.ramp(veins, [(0.32, hexlin("#1d4038")), (0.5, hexlin("#3f7f6e")), (0.72, hexlin("#7fc4ad"))])
    mask = g.ramp_f(patina, [(0.40, 0.0), (0.64, 1.0)])
    base = g.mix(mask, copper, verd)
    height = g.math("ADD", g.math("MULTIPLY", pits, 0.55), g.math("MULTIPLY", veins, 0.45))
    rough = g.mix_f(mask, g.map_range(pits, 0.3, 0.72, 0.30, 0.52), g.map_range(veins, 0.3, 0.72, 0.58, 0.86))
    metal = g.mix_f(mask, 1.0, 0.12)
    ao = g.map_range(pits, 0.25, 0.7, 0.60, 1.0)
    return {"base": base, "rough": rough, "metal": metal, "height": height, "ao": ao, "bump": 0.7, "dist": 0.016}


def _graph_copper_tonitrus(g):
    hammer = g.voronoi(11, 11, feature="F1")
    sheen = g.noise(4, 4, detail=8.0, rough=0.55, distortion=0.4)
    streak = g.noise(22, 4, detail=5.0, rough=0.55)
    base = g.ramp(sheen, [(0.28, hexlin("#2b1006")), (0.46, hexlin("#7a3a1c")), (0.62, hexlin("#b8663a")), (0.80, hexlin("#e09a63"))])
    base = g.mix(g.map_range(hammer, 0.0, 0.5, 0.45, 0.0), base, g.ramp(hammer, [(0.0, hexlin("#1d0b05")), (0.5, hexlin("#8a4622"))]), blend="MULTIPLY")
    height = g.math("ADD", g.math("MULTIPLY", hammer, 0.6), g.math("MULTIPLY", streak, 0.4))
    rough = g.map_range(sheen, 0.3, 0.78, 0.18, 0.42)
    ao = g.map_range(hammer, 0.0, 0.45, 0.58, 1.0)
    return {"base": base, "rough": rough, "metal": 1.0, "height": height, "ao": ao, "bump": 0.6, "dist": 0.012}


def _graph_tin_unda(g):
    brush = g.noise(46, 3, detail=5.0, rough=0.6)
    tarnish = g.noise(3, 3, detail=8.0, rough=0.55, distortion=0.5)
    speck = g.noise(28, 28, detail=4.0, rough=0.5)
    base = g.ramp(brush, [(0.28, hexlin("#6e6c62")), (0.48, hexlin("#b9b5a7")), (0.66, hexlin("#d9d5c6")), (0.82, hexlin("#f0ede0"))])
    base = g.mix(g.ramp_f(tarnish, [(0.34, 0.0), (0.62, 0.55)]), base, g.ramp(tarnish, [(0.3, hexlin("#5b5a50")), (0.7, hexlin("#a8a698"))]), blend="MIX")
    height = g.math("ADD", g.math("MULTIPLY", brush, 0.7), g.math("MULTIPLY", speck, 0.3))
    rough = g.map_range(brush, 0.28, 0.78, 0.20, 0.38)
    metal = 1.0
    ao = g.map_range(speck, 0.25, 0.7, 0.72, 1.0)
    return {"base": base, "rough": rough, "metal": metal, "height": height, "ao": ao, "bump": 0.5, "dist": 0.008}


def _graph_tin_vox(g):
    brush = g.noise(44, 3, detail=5.0, rough=0.6)
    hammer = g.voronoi(13, 13, feature="F1")
    tarnish = g.noise(4, 4, detail=8.0, rough=0.55)
    base = g.ramp(brush, [(0.28, hexlin("#4a4c4a")), (0.48, hexlin("#8e9088")), (0.66, hexlin("#b4b3a4")), (0.82, hexlin("#d2cdb8"))])
    base = g.mix(g.ramp_f(tarnish, [(0.34, 0.0), (0.66, 0.6)]), base, g.ramp(tarnish, [(0.3, hexlin("#3e3c32")), (0.7, hexlin("#8a8266"))]), blend="MIX")
    height = g.math("ADD", g.math("MULTIPLY", hammer, 0.55), g.math("MULTIPLY", brush, 0.45))
    rough = g.map_range(brush, 0.28, 0.78, 0.26, 0.46)
    ao = g.map_range(hammer, 0.0, 0.45, 0.68, 1.0)
    return {"base": base, "rough": rough, "metal": 1.0, "height": height, "ao": ao, "bump": 0.5, "dist": 0.010}


def _graph_glass_vitrum(g):
    streak = g.noise(18, 2, detail=5.0, rough=0.55, distortion=0.5)
    ripple = g.noise(5, 9, detail=4.0, rough=0.5)
    bubbles = g.voronoi(16, 16, feature="F1")
    base = g.ramp(streak, [(0.25, hexlin("#1f6a62")), (0.48, hexlin("#58b8a6")), (0.68, hexlin("#a8e2d2")), (0.84, hexlin("#e2fbf2"))])
    base = g.mix(g.map_range(bubbles, 0.0, 0.28, 0.5, 0.0), base, g.ramp(bubbles, [(0.0, hexlin("#f0fff8")), (0.3, hexlin("#8ad8c4"))]))
    height = g.math("ADD", g.math("MULTIPLY", ripple, 0.55), g.math("MULTIPLY", streak, 0.45))
    rough = g.map_range(bubbles, 0.0, 0.6, 0.05, 0.18)
    ao = g.map_range(ripple, 0.25, 0.7, 0.82, 1.0)
    return {"base": base, "rough": rough, "metal": 0.0, "height": height, "ao": ao, "bump": 0.22, "dist": 0.008}


def _graph_ivory(g):
    grain = g.noise(10, 3, detail=7.0, rough=0.6, distortion=0.6)
    cloud = g.noise(4, 4, detail=5.0, rough=0.5)
    base = g.ramp(grain, [(0.28, hexlin("#bda57f")), (0.5, hexlin("#e6d8b8")), (0.7, hexlin("#f4ecd8")), (0.86, hexlin("#fffaf0"))])
    base = g.mix(g.map_range(cloud, 0.3, 0.75, 0.0, 0.3), base, g.ramp(cloud, [(0.3, hexlin("#c8b48c")), (0.75, hexlin("#f6eddb"))]))
    height = grain
    rough = g.map_range(grain, 0.28, 0.78, 0.22, 0.36)
    ao = g.map_range(cloud, 0.25, 0.7, 0.84, 1.0)
    return {"base": base, "rough": rough, "metal": 0.0, "height": height, "ao": ao, "bump": 0.28, "dist": 0.006}


def _graph_ebony(g):
    grain = g.noise(5, 18, detail=8.0, rough=0.62, distortion=0.8)
    pores = g.noise(30, 10, detail=5.0, rough=0.55)
    base = g.ramp(grain, [(0.28, hexlin("#050404")), (0.52, hexlin("#14100d")), (0.72, hexlin("#2a2018")), (0.86, hexlin("#3d2e20"))])
    height = grain
    rough = g.map_range(grain, 0.28, 0.78, 0.14, 0.30)
    ao = g.map_range(pores, 0.25, 0.7, 0.74, 1.0)
    return {"base": base, "rough": rough, "metal": 0.0, "height": height, "ao": ao, "bump": 0.4, "dist": 0.008}


def _graph_leather(g):
    pebble = g.voronoi(22, 22, feature="F1")
    crease = g.noise(6, 6, detail=8.0, rough=0.6, distortion=0.7)
    base = g.ramp(pebble, [(0.0, hexlin("#3c0e13")), (0.35, hexlin("#6e1e24")), (0.7, hexlin("#8f2c2e")), (0.95, hexlin("#3a0d11"))])
    base = g.mix(g.map_range(crease, 0.3, 0.72, 0.0, 0.45), base, g.ramp(crease, [(0.3, hexlin("#2a090c")), (0.72, hexlin("#a03a36"))]))
    height = g.math("ADD", g.math("MULTIPLY", pebble, 0.65), g.math("MULTIPLY", crease, 0.35))
    rough = g.map_range(pebble, 0.0, 0.7, 0.42, 0.64)
    ao = g.map_range(pebble, 0.0, 0.55, 0.55, 1.0)
    return {"base": base, "rough": rough, "metal": 0.0, "height": height, "ao": ao, "bump": 0.7, "dist": 0.010}


def _graph_parchment(g):
    fiber = g.noise(22, 22, detail=7.0, rough=0.6, distortion=0.6)
    stain = g.noise(3, 3, detail=7.0, rough=0.6, distortion=1.0)
    base = g.ramp(stain, [(0.28, hexlin("#c2ad84")), (0.5, hexlin("#e2d3ae")), (0.68, hexlin("#ede2c8")), (0.84, hexlin("#f7eed8"))])
    base = g.mix(g.map_range(fiber, 0.3, 0.75, 0.0, 0.28), base, g.ramp(fiber, [(0.3, hexlin("#b7a078")), (0.75, hexlin("#f1e6cc"))]))
    height = fiber
    rough = g.map_range(fiber, 0.28, 0.78, 0.58, 0.78)
    ao = g.map_range(fiber, 0.25, 0.7, 0.8, 1.0)
    return {"base": base, "rough": rough, "metal": 0.0, "height": height, "ao": ao, "bump": 0.35, "dist": 0.006}


def _graph_wax(g):
    drip = g.noise(18, 3, detail=5.0, rough=0.55, distortion=0.8)
    cloud = g.noise(4, 4, detail=5.0, rough=0.5)
    base = g.ramp(drip, [(0.28, hexlin("#b98b4c")), (0.5, hexlin("#e8c684")), (0.7, hexlin("#f7e2b8")), (0.86, hexlin("#fff4dc"))])
    base = g.mix(g.map_range(cloud, 0.3, 0.72, 0.0, 0.35), base, g.ramp(cloud, [(0.3, hexlin("#d9a85e")), (0.72, hexlin("#fbeccd"))]))
    height = g.math("ADD", g.math("MULTIPLY", drip, 0.6), g.math("MULTIPLY", cloud, 0.4))
    rough = g.map_range(drip, 0.28, 0.78, 0.26, 0.44)
    ao = g.map_range(cloud, 0.25, 0.7, 0.82, 1.0)
    return {"base": base, "rough": rough, "metal": 0.0, "height": height, "ao": ao, "bump": 0.45, "dist": 0.010}


def _graph_basalt_wet(g):
    broad = g.noise(3, 3, detail=8.0, rough=0.6, distortion=0.4)
    medium = g.noise(10, 10, detail=8.0, rough=0.62, distortion=0.3)
    vesicles = g.voronoi(15, 15, feature="F1")
    pits = g.voronoi(34, 34, feature="F1")
    wet = g.noise(4, 11, detail=6.0, rough=0.6)
    base = g.ramp(broad, [(0.26, hexlin("#070c10")), (0.46, hexlin("#141d24")), (0.62, hexlin("#1b252c")), (0.80, hexlin("#2e3b43"))])
    base = g.mix(g.map_range(medium, 0.3, 0.72, 0.0, 0.5), base, g.ramp(medium, [(0.3, hexlin("#0a1116")), (0.72, hexlin("#3a4a52"))]))
    base = g.mix(g.ramp_f(vesicles, [(0.0, 0.65), (0.22, 0.0)]), base, g.ramp(vesicles, [(0.0, hexlin("#020405")), (0.25, hexlin("#10181e"))]))
    # salt / mineral bloom in the dry patches
    base = g.mix(g.ramp_f(wet, [(0.55, 0.0), (0.82, 0.35)]), base, g.ramp(pits, [(0.3, hexlin("#4a5a5c")), (0.72, hexlin("#8aa0a0"))]))
    height = g.math("ADD",
                     g.math("MULTIPLY", medium, 0.45),
                     g.math("ADD", g.math("MULTIPLY", vesicles, 0.35), g.math("MULTIPLY", pits, 0.20)))
    height = g.math("SUBTRACT", height, g.map_range(vesicles, 0.0, 0.22, 0.35, 0.0))
    rough = g.mix_f(g.ramp_f(wet, [(0.3, 0.0), (0.75, 1.0)]),
                     g.map_range(medium, 0.3, 0.72, 0.07, 0.24),
                     g.map_range(medium, 0.3, 0.72, 0.28, 0.52))
    rough = g.math("ADD", rough, g.map_range(vesicles, 0.0, 0.22, 0.22, 0.0), clamp=True)
    ao = g.math("MULTIPLY", g.map_range(vesicles, 0.0, 0.32, 0.42, 1.0), g.map_range(medium, 0.25, 0.7, 0.8, 1.0))
    return {"base": base, "rough": rough, "metal": 0.0, "height": height, "ao": ao, "bump": 0.95, "dist": 0.030}


def _graph_limestone(g):
    strata = g.noise(2, 12, detail=6.0, rough=0.6, distortion=0.5)
    mottle = g.noise(8, 8, detail=8.0, rough=0.62, distortion=0.4)
    pits = g.voronoi(24, 24, feature="F1")
    damp = g.noise(4, 4, detail=6.0, rough=0.55)
    base = g.ramp(strata, [(0.26, hexlin("#6f6046")), (0.46, hexlin("#a38f68")), (0.62, hexlin("#b8a27a")), (0.80, hexlin("#d6c49c"))])
    base = g.mix(g.map_range(mottle, 0.3, 0.72, 0.0, 0.45), base, g.ramp(mottle, [(0.3, hexlin("#7d6c4e")), (0.72, hexlin("#d8c8a2"))]))
    base = g.mix(g.ramp_f(damp, [(0.5, 0.0), (0.8, 0.45)]), base, g.ramp(damp, [(0.3, hexlin("#3f3a2a")), (0.8, hexlin("#6e6650"))]))
    base = g.mix(g.ramp_f(pits, [(0.0, 0.6), (0.2, 0.0)]), base, g.ramp(pits, [(0.0, hexlin("#2c2519")), (0.22, hexlin("#8f7d5c"))]))
    height = g.math("ADD", g.math("MULTIPLY", strata, 0.5), g.math("MULTIPLY", mottle, 0.5))
    height = g.math("SUBTRACT", height, g.map_range(pits, 0.0, 0.2, 0.3, 0.0))
    rough = g.map_range(mottle, 0.28, 0.75, 0.52, 0.86)
    ao = g.math("MULTIPLY", g.map_range(pits, 0.0, 0.28, 0.45, 1.0), g.map_range(mottle, 0.25, 0.7, 0.78, 1.0))
    return {"base": base, "rough": rough, "metal": 0.0, "height": height, "ao": ao, "bump": 0.9, "dist": 0.028}


def _graph_barnacle(g):
    crater = g.voronoi(11, 11, feature="F1")
    fine = g.voronoi(26, 26, feature="F1")
    mottle = g.noise(6, 6, detail=6.0, rough=0.6)
    base = g.ramp(crater, [(0.0, hexlin("#1e1c18")), (0.22, hexlin("#6b6557")), (0.42, hexlin("#b3ab97")), (0.72, hexlin("#ddd5bf")), (0.95, hexlin("#8f8774"))])
    base = g.mix(g.map_range(mottle, 0.3, 0.72, 0.0, 0.35), base, g.ramp(mottle, [(0.3, hexlin("#5c574a")), (0.72, hexlin("#e6dfca"))]))
    height = g.math("SUBTRACT", crater, g.map_range(fine, 0.0, 0.3, 0.3, 0.0))
    rough = g.map_range(crater, 0.0, 0.8, 0.9, 0.62)
    ao = g.map_range(crater, 0.0, 0.42, 0.35, 1.0)
    return {"base": base, "rough": rough, "metal": 0.0, "height": height, "ao": ao, "bump": 1.0, "dist": 0.018}


def _graph_kelp(g):
    veins = g.noise(4, 24, detail=6.0, rough=0.6, distortion=1.4)
    blades = g.noise(10, 5, detail=7.0, rough=0.6, distortion=0.8)
    base = g.ramp(veins, [(0.28, hexlin("#0d1a08")), (0.5, hexlin("#233a1c")), (0.68, hexlin("#3d5a26")), (0.84, hexlin("#6e7a34"))])
    base = g.mix(g.map_range(blades, 0.3, 0.72, 0.0, 0.4), base, g.ramp(blades, [(0.3, hexlin("#16260f")), (0.72, hexlin("#5a6e2e"))]))
    height = g.math("ADD", g.math("MULTIPLY", veins, 0.65), g.math("MULTIPLY", blades, 0.35))
    rough = g.map_range(veins, 0.28, 0.78, 0.30, 0.56)
    ao = g.map_range(veins, 0.25, 0.7, 0.7, 1.0)
    return {"base": base, "rough": rough, "metal": 0.0, "height": height, "ao": ao, "bump": 0.6, "dist": 0.012}


def _graph_rope(g):
    twist = g.wave(9, 9, scale=2.6, distortion=2.2, detail=2.0, direction="DIAGONAL")
    fibre = g.noise(26, 14, detail=6.0, rough=0.62)
    mottle = g.noise(5, 5, detail=6.0, rough=0.6)
    base = g.ramp(g.math("ADD", g.math("MULTIPLY", twist, 0.6), g.math("MULTIPLY", fibre, 0.4)),
                   [(0.25, hexlin("#3b2f17")), (0.48, hexlin("#7a6538")), (0.66, hexlin("#a58a52")), (0.84, hexlin("#cdb47a"))])
    base = g.mix(g.map_range(mottle, 0.3, 0.72, 0.0, 0.35), base, g.ramp(mottle, [(0.3, hexlin("#5a4a28")), (0.72, hexlin("#b39a62"))]))
    height = g.math("ADD", g.math("MULTIPLY", twist, 0.65), g.math("MULTIPLY", fibre, 0.35))
    rough = g.map_range(fibre, 0.28, 0.78, 0.68, 0.9)
    ao = g.map_range(twist, 0.1, 0.6, 0.55, 1.0)
    return {"base": base, "rough": rough, "metal": 0.0, "height": height, "ao": ao, "bump": 0.9, "dist": 0.014}


def _graph_steel_dark(g):
    grain = g.noise(8, 8, detail=9.0, rough=0.62, distortion=0.3)
    scratch = g.noise(36, 5, detail=5.0, rough=0.55)
    rust = g.noise(5, 5, detail=8.0, rough=0.6, distortion=0.7)
    base = g.ramp(grain, [(0.26, hexlin("#111417")), (0.46, hexlin("#262b2e")), (0.64, hexlin("#414a50")), (0.82, hexlin("#6a7780"))])
    base = g.mix(g.ramp_f(rust, [(0.58, 0.0), (0.82, 0.6)]), base, g.ramp(rust, [(0.3, hexlin("#3a1e10")), (0.82, hexlin("#7a3d1e"))]))
    height = g.math("ADD", g.math("MULTIPLY", grain, 0.55), g.math("MULTIPLY", scratch, 0.45))
    rough = g.map_range(grain, 0.28, 0.78, 0.30, 0.56)
    metal = g.ramp_f(rust, [(0.55, 1.0), (0.82, 0.25)])
    ao = g.map_range(scratch, 0.25, 0.7, 0.66, 1.0)
    return {"base": base, "rough": rough, "metal": metal, "height": height, "ao": ao, "bump": 0.6, "dist": 0.010}


GRAPH_BUILDERS = {
    "oak_black": _graph_oak_black,
    "oak_polished": _graph_oak_polished,
    "brass_aged": _graph_brass_aged,
    "copper_verdigris": _graph_copper_verdigris,
    "copper_tonitrus": _graph_copper_tonitrus,
    "tin_unda": _graph_tin_unda,
    "tin_vox": _graph_tin_vox,
    "glass_vitrum": _graph_glass_vitrum,
    "ivory": _graph_ivory,
    "ebony": _graph_ebony,
    "leather": _graph_leather,
    "parchment": _graph_parchment,
    "wax": _graph_wax,
    "basalt_wet": _graph_basalt_wet,
    "limestone": _graph_limestone,
    "barnacle": _graph_barnacle,
    "kelp": _graph_kelp,
    "rope": _graph_rope,
    "steel_dark": _graph_steel_dark,
}


# ---------------------------------------------------------------------------
# PNG writer (deterministic, filter 0/1, zlib level 9)
# ---------------------------------------------------------------------------
def _png_chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)


def write_png(path, arr, filt=0):
    """arr: HxWx3 uint8, top row first."""
    h, w, c = arr.shape
    assert c == 3
    flat = arr.reshape(h, w * 3)
    raw = np.empty((h, 1 + w * 3), dtype=np.uint8)
    raw[:, 0] = filt
    if filt == 1:
        raw[:, 1:4] = flat[:, :3]
        raw[:, 4:] = np.subtract(flat[:, 3:], flat[:, :-3], dtype=np.uint8)
    else:
        raw[:, 1:] = flat
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    comp = zlib.compress(raw.tobytes(), 9)
    with open(path, "wb") as fh:
        fh.write(b"\x89PNG\r\n\x1a\n")
        fh.write(_png_chunk(b"IHDR", ihdr))
        fh.write(_png_chunk(b"IDAT", comp))
        fh.write(_png_chunk(b"IEND", b""))


# ---------------------------------------------------------------------------
# Cycles bake
# ---------------------------------------------------------------------------
def _bake_plane():
    name = "GN_BakePlane"
    if name in bpy.data.objects:
        return bpy.data.objects[name]
    mesh = bpy.data.meshes.new(name + "_mesh")
    mesh.from_pydata([(-1, -1, 0), (1, -1, 0), (1, 1, 0), (-1, 1, 0)], [], [(0, 1, 2, 3)])
    uv = mesh.uv_layers.new(name="UVMap")
    for i, co in enumerate([(0, 0), (1, 0), (1, 1), (0, 1)]):
        uv.data[i].uv = co
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = (0.0, 0.0, -400.0)
    return obj


def _bake_one(nt, mat, obj, img, bake_type, pass_filter=None):
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    nt.nodes.active = tex
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    if bake_type == "DIFFUSE":
        bpy.ops.object.bake(type="DIFFUSE", pass_filter=pass_filter or {"COLOR"}, margin=0, use_clear=True)
    else:
        bpy.ops.object.bake(type=bake_type, margin=0, use_clear=True)
    nt.nodes.remove(tex)


def _image_to_array(img):
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    arr = (px.reshape(h, w, 4)[::-1, :, :3] * 255.0 + 0.5)
    return np.clip(arr, 0, 255).astype(np.uint8)


def bake_texture_set(key, size, normal_size=None, orm_size=None, log=None):
    """Bake base colour, OpenGL normal and ORM from the procedural graph `key`.
    `size` is the base-colour resolution; `normal_size` / `orm_size` default to `size`."""
    normal_size = normal_size or size
    orm_size = orm_size or size
    os.makedirs(TEX_DIR, exist_ok=True)
    paths = {
        "basecolor": os.path.join(TEX_DIR, f"{key}_basecolor.png"),
        "normal": os.path.join(TEX_DIR, f"{key}_normal.png"),
        "orm": os.path.join(TEX_DIR, f"{key}_orm.png"),
    }
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 1
    scene.cycles.use_denoising = False
    scene.render.bake.margin = 0
    scene.render.bake.use_clear = True
    scene.render.bake.normal_space = "TANGENT"
    scene.render.bake.normal_r = "POS_X"
    scene.render.bake.normal_g = "POS_Y"
    scene.render.bake.normal_b = "POS_Z"

    obj = _bake_plane()
    mat = bpy.data.materials.new("SRC_" + key)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    g = Graph(nt)
    out = g.new("ShaderNodeOutputMaterial")
    bsdf = g.new("ShaderNodeBsdfPrincipled")
    g.link(bsdf.outputs[0], out.inputs["Surface"])
    res = GRAPH_BUILDERS[key](g)

    # Base colour
    g.link(res["base"], bsdf.inputs["Base Color"])
    g._feed(res["rough"], bsdf.inputs["Roughness"])
    # NOTE: the Cycles DIFFUSE/COLOR pass returns zero for metallic surfaces (a metal has no
    # diffuse albedo), so the base-colour bake runs with Metallic = 0 and the metallic channel
    # is baked separately into the ORM map.
    bsdf.inputs["Metallic"].default_value = 0.0
    bump = g.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = res.get("bump", 0.6)
    bump.inputs["Distance"].default_value = res.get("dist", 0.01)
    g.link(res["height"], bump.inputs["Height"])
    g.link(bump.outputs[0], bsdf.inputs["Normal"])
    bsdf.inputs["IOR"].default_value = 1.5

    times = {}
    sizes = {}
    # 1) base colour (sRGB)
    img = bpy.data.images.new(f"__bake_base_{key}", size, size, alpha=False, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    t = time.time()
    _bake_one(nt, mat, obj, img, "DIFFUSE", {"COLOR"})
    times["basecolor"] = time.time() - t
    arr = _image_to_array(img)
    tmp0 = paths["basecolor"] + ".f0"
    write_png(tmp0, arr, filt=0)
    write_png(paths["basecolor"], arr, filt=1)
    if os.path.getsize(tmp0) < os.path.getsize(paths["basecolor"]):
        os.replace(tmp0, paths["basecolor"])
    else:
        os.remove(tmp0)
    sizes["basecolor"] = os.path.getsize(paths["basecolor"])
    bpy.data.images.remove(img)

    # 2) normal (tangent space, OpenGL +Y)
    img = bpy.data.images.new(f"__bake_normal_{key}", normal_size, normal_size, alpha=False, float_buffer=False)
    img.colorspace_settings.name = "Non-Color"
    t = time.time()
    _bake_one(nt, mat, obj, img, "NORMAL")
    times["normal"] = time.time() - t
    arr = _image_to_array(img)
    write_png(paths["normal"], arr, filt=0)
    sizes["normal"] = os.path.getsize(paths["normal"])
    bpy.data.images.remove(img)

    # 3) ORM: R = ambient occlusion/cavity, G = roughness, B = metallic
    comb = g.new("ShaderNodeCombineColor")
    g._feed(res["ao"], comb.inputs[0])
    g._feed(res["rough"], comb.inputs[1])
    g._feed(res["metal"], comb.inputs[2])
    emit = g.new("ShaderNodeEmission")
    g.link(comb.outputs[0], emit.inputs["Color"])
    g.link(emit.outputs[0], out.inputs["Surface"])
    img = bpy.data.images.new(f"__bake_orm_{key}", orm_size, orm_size, alpha=False, float_buffer=False)
    img.colorspace_settings.name = "Non-Color"
    t = time.time()
    _bake_one(nt, mat, obj, img, "EMIT")
    times["orm"] = time.time() - t
    arr = _image_to_array(img)
    write_png(paths["orm"], arr, filt=0)
    sizes["orm"] = os.path.getsize(paths["orm"])
    bpy.data.images.remove(img)

    obj.data.materials.clear()
    bpy.data.objects.remove(obj, do_unlink=True)
    if obj_mesh := bpy.data.meshes.get("GN_BakePlane_mesh"):
        bpy.data.meshes.remove(obj_mesh)
    # keep SRC material for the editable .blend provenance
    mat.use_fake_user = True
    info = {"key": key, "size": size, "normal_size": normal_size, "orm_size": orm_size,
            "paths": paths, "bytes": sizes, "seconds": times,
            "total_bytes": sum(sizes.values()), "total_seconds": sum(times.values())}
    if log:
        log(f"BAKE {key:<18} base={size}px/{sizes['basecolor']/1024:.0f}KB/{times['basecolor']:.1f}s  "
            f"nrm={sizes['normal']/1024:.0f}KB/{times['normal']:.1f}s  orm={sizes['orm']/1024:.0f}KB/{times['orm']:.1f}s")
    return info


# ---------------------------------------------------------------------------
# Final (export) materials
# ---------------------------------------------------------------------------
def _gltf_output_group():
    name = "glTF Material Output"
    grp = bpy.data.node_groups.get(name)
    if grp is None:
        grp = bpy.data.node_groups.new(name, "ShaderNodeTree")
        grp.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    return grp


def _load_image(path, colorspace, name):
    img = bpy.data.images.load(path, check_existing=False)
    img.name = name
    img.colorspace_settings.name = colorspace
    return img


def build_export_material(mat_name, tex_paths):
    """Principled BSDF wired to the baked base colour, normal and ORM texture set."""
    old = bpy.data.materials.get(mat_name)
    if old is not None:
        bpy.data.materials.remove(old)
    mat = bpy.data.materials.new(mat_name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (420, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (60, 0)
    nt.links.new(bsdf.outputs[0], out.inputs["Surface"])

    base = nt.nodes.new("ShaderNodeTexImage")
    base.image = _load_image(tex_paths["basecolor"], "sRGB", mat_name + "_basecolor")
    base.location = (-520, 220)
    nt.links.new(base.outputs["Color"], bsdf.inputs["Base Color"])

    nrm = nt.nodes.new("ShaderNodeTexImage")
    nrm.image = _load_image(tex_paths["normal"], "Non-Color", mat_name + "_normal")
    nrm.location = (-520, -60)
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nm.location = (-220, -60)
    nm.inputs["Strength"].default_value = 1.0
    nt.links.new(nrm.outputs["Color"], nm.inputs["Color"])
    nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])

    orm = nt.nodes.new("ShaderNodeTexImage")
    orm.image = _load_image(tex_paths["orm"], "Non-Color", mat_name + "_orm")
    orm.location = (-520, -340)
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    sep.location = (-220, -340)
    nt.links.new(orm.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs[1], bsdf.inputs["Roughness"])
    nt.links.new(sep.outputs[2], bsdf.inputs["Metallic"])
    gp = nt.nodes.new("ShaderNodeGroup")
    gp.node_tree = _gltf_output_group()
    gp.location = (60, -340)
    nt.links.new(sep.outputs[0], gp.inputs["Occlusion"])

    # Material-specific export settings
    bsdf.inputs["IOR"].default_value = 1.5
    if mat_name == "MAT_Glass_Vitrum":
        bsdf.inputs["Alpha"].default_value = 0.58
        bsdf.inputs["Coat Weight"].default_value = 0.35
        bsdf.inputs["Specular IOR Level"].default_value = 0.7
    elif mat_name == "MAT_Ivory":
        bsdf.inputs["Coat Weight"].default_value = 0.25
    elif mat_name == "MAT_Oak_Polished":
        bsdf.inputs["Coat Weight"].default_value = 0.3
    elif mat_name == "MAT_Wax":
        bsdf.inputs["Specular IOR Level"].default_value = 0.45

    if mat_name in RANK_EMISSION:
        col_hex, strength = RANK_EMISSION[mat_name]
        c = hexlin(col_hex)
        bsdf.inputs["Emission Color"].default_value = (c[0], c[1], c[2], 1.0)
        bsdf.inputs["Emission Strength"].default_value = strength
    return mat


def build_flame_material():
    old = bpy.data.materials.get("MAT_Flame")
    if old is not None:
        bpy.data.materials.remove(old)
    mat = bpy.data.materials.new("MAT_Flame")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs[0], out.inputs["Surface"])
    col_hex, strength = RANK_EMISSION["MAT_Flame"]
    c = hexlin(col_hex)
    bsdf.inputs["Base Color"].default_value = (c[0], c[1], c[2], 1.0)
    bsdf.inputs["Emission Color"].default_value = (c[0], c[1], c[2], 1.0)
    bsdf.inputs["Emission Strength"].default_value = strength
    bsdf.inputs["Roughness"].default_value = 0.4
    return mat


def build_all_materials(reuse=False, log=print):
    """Bake (or reuse) every texture set and create the export materials.
    Returns (materials_dict, bake_report)."""
    report = {}
    unique = {}
    for mat_name, spec in MATERIAL_SPECS.items():
        key = spec["tex"]
        if key is None:
            continue
        if key not in unique:
            unique[key] = {"size": spec["size"], "normal": spec.get("normal", spec["size"]),
                            "orm": spec.get("orm", spec["size"]), "materials": []}
        unique[key]["materials"].append(mat_name)

    for key in sorted(unique.keys()):
        size = unique[key]["size"]
        normal_size = unique[key]["normal"]
        orm_size = unique[key]["orm"]
        paths = {
            "basecolor": os.path.join(TEX_DIR, f"{key}_basecolor.png"),
            "normal": os.path.join(TEX_DIR, f"{key}_normal.png"),
            "orm": os.path.join(TEX_DIR, f"{key}_orm.png"),
        }
        info = None
        if reuse and all(os.path.exists(p) for p in paths.values()):
            sizes = {k: os.path.getsize(p) for k, p in paths.items()}
            info = {"key": key, "size": size, "normal_size": normal_size, "orm_size": orm_size,
                    "paths": paths, "bytes": sizes, "seconds": {},
                    "total_bytes": sum(sizes.values()), "total_seconds": 0.0, "reused": True}
            log(f"REUSE {key:<18} base={size}px  total={info['total_bytes']/1024:.0f}KB")
        else:
            info = bake_texture_set(key, size, normal_size, orm_size, log=log)
            info["reused"] = False
        report[key] = info

    mats = {}
    for mat_name, spec in MATERIAL_SPECS.items():
        key = spec["tex"]
        if key is None:
            continue
        mats[mat_name] = build_export_material(mat_name, report[key]["paths"])
    mats["MAT_Flame"] = build_flame_material()
    return mats, report
