"""ANTIPHON stage: cameras, lights (7000 K moon key, 2200 K candles, teal pool underlight),
render-only backdrop (moon, sea, water surface) and Cycles settings. Not exported to GLB."""
from __future__ import annotations

import math

import bpy

from antiphon_common import Geo, b2r, r2b


def kelvin_to_rgb(k):
    """Tanner Helland approximation -> linear RGB (0..1)."""
    t = k / 100.0
    if t <= 66:
        r = 255.0
        gg = 99.4708025861 * math.log(t) - 161.1195681661
        bb = 0.0 if t <= 19 else 138.5177312231 * math.log(t - 10) - 305.0447927307
    else:
        r = 329.698727446 * ((t - 60) ** -0.1332047592)
        gg = 288.1221695283 * ((t - 60) ** -0.0755148492)
        bb = 255.0
    g = 0.0 if t <= 19 else gg
    rgb = []
    for c in (r, g, bb):
        c = max(0.0, min(255.0, c)) / 255.0
        rgb.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(rgb)


MOON_K = 7000.0
CANDLE_K = 2200.0
TEAL = (0.088, 0.79, 0.55)  # linear approximation of #54E6C4

OCULUS = (-3.5, 16.5, -4.5)
WATER_Y = 0.73


def _add_light(collection, name, kind, pos, color, energy, target=None, **props):
    data = bpy.data.lights.new(name, kind)
    data.color = color
    data.energy = energy
    for k, v in props.items():
        if hasattr(data, k):
            setattr(data, k, v)
    obj = bpy.data.objects.new(name, data)
    obj.location = r2b(pos)
    collection.objects.link(obj)
    if target is not None:
        dx, dy, dz = target[0] - pos[0], target[1] - pos[1], target[2] - pos[2]
        # camera-style -Z aim: use track quaternion
        import mathutils
        direction = mathutils.Vector((dx, -dz, dy))
        obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    return obj


def _add_area(collection, name, pos, target, color, energy, size, shape="RECTANGLE", size_y=None):
    data = bpy.data.lights.new(name, "AREA")
    data.color = color
    data.energy = energy
    data.shape = shape
    data.size = size
    if size_y is not None:
        data.size_y = size_y
    obj = bpy.data.objects.new(name, data)
    obj.location = r2b(pos)
    import mathutils
    dx, dy, dz = target[0] - pos[0], target[1] - pos[1], target[2] - pos[2]
    direction = mathutils.Vector((dx, -dz, dy))
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    collection.objects.link(obj)
    return obj


def _add_point(collection, name, pos, color, energy, radius=0.06):
    return _add_light(collection, name, "POINT", pos, color, energy, shadow_soft_size=radius)


def _emissive_mat(name, color, strength):
    old = bpy.data.materials.get(name)
    if old is not None:
        bpy.data.materials.remove(old)
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = (color[0], color[1], color[2], 1.0)
    em.inputs["Strength"].default_value = strength
    nt.links.new(em.outputs[0], out.inputs["Surface"])
    return mat


def _add_water(collection):
    """Render-only pool surface (the runtime draws its own animated water)."""
    mat = bpy.data.materials.get("RENDER_Water")
    if mat is not None:
        bpy.data.materials.remove(mat)
    mat = bpy.data.materials.new("RENDER_Water")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (0.006, 0.022, 0.030, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.035
    bsdf.inputs["IOR"].default_value = 1.333
    bsdf.inputs["Metallic"].default_value = 0.35
    nt.links.new(bsdf.outputs[0], out.inputs["Surface"])
    geo = Geo("RENDER_Water")
    nx, nz = 12, 16
    x0, x1, z0, z1 = -15.5, 15.5, 5.0, 26.0
    verts = []
    for j in range(nz + 1):
        for i in range(nx + 1):
            x = x0 + (x1 - x0) * i / nx
            z = z0 + (z1 - z0) * j / nz
            y = WATER_Y + 0.018 * math.sin(x * 1.3 + z * 0.7) + 0.012 * math.sin(z * 1.9 - x * 0.5)
            verts.append((x, y, z))
    faces = []
    for j in range(nz):
        for i in range(nx):
            a = j * (nx + 1) + i
            b = a + 1
            c = a + nx + 2
            d = a + nx + 1
            faces.append((a, d, c, b))
    geo.add(verts, faces, "RENDER_Water", tile=4.0, smooth=True)
    obj = geo.build(collection, origin=(0.0, 0.0, 0.0), materials=["RENDER_Water"])
    obj.hide_render = True  # enabled per shot in render_antiphon.py
    return obj


def build_stage(collection):
    """Create cameras, lights and render-only helpers. Returns dict of objects."""
    objs = {}
    moon_col = kelvin_to_rgb(MOON_K)
    candle_col = kelvin_to_rgb(CANDLE_K)
    objs["_colors"] = {"moon": moon_col, "candle": candle_col}

    # ---- cameras -------------------------------------------------------
    def add_cam(name, pos, target, fov_v_deg):
        cam_data = bpy.data.cameras.new(name)
        cam_data.sensor_fit = "VERTICAL"
        cam_data.sensor_height = 24.0
        cam_data.lens = (12.0 / math.tan(math.radians(fov_v_deg) * 0.5))
        cam_data.clip_start = 0.05
        cam_data.clip_end = 400.0
        cam = bpy.data.objects.new(name, cam_data)
        cam.location = r2b(pos)
        import mathutils
        dx, dy, dz = target[0] - pos[0], target[1] - pos[1], target[2] - pos[2]
        direction = mathutils.Vector((dx, -dz, dy))
        cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        collection.objects.link(cam)
        return cam

    objs["CAM_Nave"] = add_cam("CAM_Nave", (0.0, 3.2, 18.5), (0.0, 6.2, 0.0), 40.0)
    objs["CAM_Console"] = add_cam("CAM_Console", (1.55, 2.72, 6.45), (0.0, 2.42, 3.6), 38.0)
    objs["CAM_Crypt"] = add_cam("CAM_Crypt", (-1.6, 1.02, 6.85), (0.45, 0.42, 3.2), 38.0)
    bpy.context.scene.camera = objs["CAM_Nave"]

    # ---- moon key (7000 K) through the broken rose oculus ----------------
    objs["LIGHT_MoonKey"] = _add_area(collection, "LIGHT_MoonKey", (-3.6, 17.0, -7.4), (0.6, 4.0, 4.4),
                                       moon_col, 26000.0, 6.4, shape="DISK")
    objs["LIGHT_MoonSpot"] = _add_light(collection, "LIGHT_MoonSpot", "SPOT", (-4.4, 19.5, -8.2),
                                          moon_col, 22000.0, target=(0.2, 3.0, 3.6),
                                          spot_size=math.radians(44.0), spot_blend=0.55, shadow_soft_size=0.6)
    objs["LIGHT_MoonRim"] = _add_area(collection, "LIGHT_MoonRim", (2.5, 15.5, -3.0), (0.0, 8.0, 1.5),
                                        moon_col, 5200.0, 4.0, shape="DISK")

    # ---- candle practicals (2200 K) -------------------------------------
    candle_lights = [
        ("LIGHT_Candle_ConsoleL", (-1.16, 3.22, 4.35), 9.0),
        ("LIGHT_Candle_ConsoleR", (1.16, 3.22, 4.35), 9.0),
        ("LIGHT_Candle_LedgeL", (-5.55, 1.72, 4.9), 16.0),
        ("LIGHT_Candle_LedgeR", (5.55, 1.72, 4.85), 16.0),
        ("LIGHT_Candle_SconceL", (-4.12, 6.35, 2.05), 8.0),
        ("LIGHT_Candle_SconceR", (4.12, 6.35, 2.05), 8.0),
        ("LIGHT_Candle_StepL", (-2.55, 1.12, 4.45), 5.0),
        ("LIGHT_Candle_StepR", (2.55, 1.12, 4.45), 5.0),
        ("LIGHT_Candle_CryptL", (-3.88, 0.14, 4.15), 5.0),
        ("LIGHT_Candle_CryptR", (3.9, 0.14, 4.12), 5.0),
        ("LIGHT_Candle_PlinthL", (-2.02, 1.5, 4.05), 4.0),
        ("LIGHT_Candle_PlinthR", (2.02, 1.5, 4.05), 4.0),
    ]
    for name, pos, energy in candle_lights:
        objs[name] = _add_point(collection, name, pos, candle_col, energy, radius=0.05)

    # Soft warm fill so the bellows, turbine and sluice wheel are legible in the
    # tide-crypt reference plate.
    objs["LIGHT_CryptFill"] = _add_area(collection, "LIGHT_CryptFill", (0.0, 1.8, 5.9), (0.0, 0.45, 3.15),
                                          candle_col, 55.0, 2.4, shape="RECTANGLE", size_y=0.9)

    # ---- teal pool underlight + glass-rank glow -------------------------
    objs["LIGHT_PoolUnder"] = _add_area(collection, "LIGHT_PoolUnder", (0.0, -1.05, 10.5), (0.0, 6.0, 8.5),
                                          TEAL, 420.0, 9.0, shape="RECTANGLE", size_y=7.0)
    objs["LIGHT_PoolUnder2"] = _add_point(collection, "LIGHT_PoolUnder2", (0.0, 0.55, 8.8), TEAL, 55.0, radius=0.4)
    objs["LIGHT_VitrumL"] = _add_point(collection, "LIGHT_VitrumL", (-1.35, 4.6, 3.35), TEAL, 26.0, radius=0.25)
    objs["LIGHT_VitrumR"] = _add_point(collection, "LIGHT_VitrumR", (1.35, 4.6, 3.35), TEAL, 26.0, radius=0.25)
    objs["LIGHT_VitrumC"] = _add_point(collection, "LIGHT_VitrumC", (0.0, 7.2, 3.2), TEAL, 22.0, radius=0.25)
    objs["LIGHT_CryptWarm"] = _add_area(collection, "LIGHT_CryptWarm", (0.0, 0.92, 3.95), (0.0, 0.2, 3.0),
                                          candle_col, 28.0, 1.6, shape="RECTANGLE", size_y=0.5)

    # ---- render-only backdrop + water ------------------------------------
    moon_mat = _emissive_mat("RENDER_MoonMat", (0.80, 0.90, 1.0), 22.0)
    g = Geo("RENDER_Moon")
    g.sphere((-7.2, 24.4, -34.0), 2.6, "RENDER_MoonMat", segs=24, rings=14)
    objs["RENDER_Moon"] = g.build(collection, origin=(-7.2, 24.4, -34.0), materials=["RENDER_MoonMat"])
    sky_mat = _emissive_mat("RENDER_SkyMat", (0.035, 0.075, 0.115), 1.0)
    g = Geo("RENDER_Sky")
    g.quad((-46.0, -12.0, -46.0), (46.0, -12.0, -46.0), (46.0, 48.0, -46.0), (-46.0, 48.0, -46.0), "RENDER_SkyMat")
    objs["RENDER_Sky"] = g.build(collection, origin=(0.0, 0.0, -46.0), materials=["RENDER_SkyMat"])
    sea_mat = _emissive_mat("RENDER_SeaMat", (0.012, 0.032, 0.05), 1.0)
    g = Geo("RENDER_Sea")
    g.quad((-46.0, -12.0, -44.0), (46.0, -12.0, -44.0), (46.0, 20.0, -44.0), (-46.0, 20.0, -44.0), "RENDER_SeaMat")
    objs["RENDER_Sea"] = g.build(collection, origin=(0.0, 0.0, -44.0), materials=["RENDER_SeaMat"])
    objs["RENDER_Water"] = _add_water(collection)

    # ---- world -------------------------------------------------------------
    world = bpy.data.worlds.get("WORLD_Antiphon") or bpy.data.worlds.new("WORLD_Antiphon")
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Color"].default_value = (0.008, 0.021, 0.030, 1.0)
    bg.inputs["Strength"].default_value = 0.55
    nt.links.new(bg.outputs[0], out.inputs["Surface"])
    bpy.context.scene.world = world
    return objs


def configure_cycles(scene, samples=128, width=1920, height=1080):
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.03
    scene.cycles.adaptive_min_samples = 16
    scene.cycles.use_denoising = True
    try:
        scene.cycles.denoiser = "OPENIMAGEDENOISE"
    except Exception:
        pass
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 3
    scene.cycles.transmission_bounces = 4
    scene.cycles.transparent_max_bounces = 12
    scene.cycles.volume_bounces = 0
    scene.cycles.caustics_reflective = False
    scene.cycles.caustics_refractive = False
    scene.cycles.sample_clamp_indirect = 6.0
    for attr, val in (("use_fast_gi", False), ("use_light_tree", True)):
        if hasattr(scene.cycles, attr):
            try:
                setattr(scene.cycles, attr, val)
            except Exception:
                pass
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.color_depth = "8"
    scene.render.image_settings.compression = 15
    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        try:
            scene.view_settings.look = "Medium High Contrast"
        except Exception:
            pass
    scene.view_settings.exposure = 0.0
    scene.view_settings.gamma = 1.0
