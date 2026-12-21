"""ANTIPHON: render the OFFline Cycles CPU reference plates.

These are references for composition/material/light comparison only. The web
runtime never loads them.

Run from the repo root:
  & 'C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe' -b --factory-startup ^
      --python-exit-code 1 --python scripts\\blender\\render_antiphon.py -- [options]

Options (after --):
  --samples 96          Cycles samples (default 96)
  --width 1920          width in px
  --height 1080         height in px
  --out-dir blender/renders
  --prefix ""           optional filename prefix
  --shots nave,console,crypt   subset of shots
"""
from __future__ import annotations

import json
import os
import sys
import time

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
BLEND_PATH = os.path.join(ROOT, "blender", "antiphon.blend")

SHOTS = [
    ("nave", "CAM_Nave", "01-nave-hero.png"),
    ("console", "CAM_Console", "02-console-detail.png"),
    ("crypt", "CAM_Crypt", "03-tide-crypt.png"),
]


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    opts = {"samples": 96, "width": 1920, "height": 1080, "out_dir": os.path.join(ROOT, "blender", "renders"), "prefix": "", "shots": "nave,console,crypt"}
    i = 0
    while i < len(argv):
        key = argv[i]
        val = argv[i + 1] if i + 1 < len(argv) else None
        if key == "--samples":
            opts["samples"] = int(val)
            i += 2
        elif key == "--width":
            opts["width"] = int(val)
            i += 2
        elif key == "--height":
            opts["height"] = int(val)
            i += 2
        elif key == "--out-dir":
            opts["out_dir"] = val if os.path.isabs(val) else os.path.join(ROOT, val)
            i += 2
        elif key == "--prefix":
            opts["prefix"] = val or ""
            i += 2
        elif key == "--shots":
            opts["shots"] = val or ""
            i += 2
        else:
            i += 1
    return opts


def main():
    opts = parse_args()
    if not bpy.data.filepath or os.path.abspath(bpy.data.filepath) != os.path.abspath(BLEND_PATH):
        bpy.ops.wm.open_mainfile(filepath=BLEND_PATH)
    scene = bpy.context.scene
    os.makedirs(opts["out_dir"], exist_ok=True)

    water = bpy.data.objects.get("RENDER_Water")
    if water is not None:
        water.hide_render = False
        water.hide_viewport = False
    for name in ("RENDER_Moon", "RENDER_Sky", "RENDER_Sea"):
        obj = bpy.data.objects.get(name)
        if obj is not None:
            obj.hide_render = False

    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = opts["samples"]
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.03
    scene.cycles.adaptive_min_samples = 16
    scene.cycles.use_denoising = True
    try:
        scene.cycles.denoiser = "OPENIMAGEDENOISE"
    except Exception:
        pass
    scene.render.resolution_x = opts["width"]
    scene.render.resolution_y = opts["height"]
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.color_depth = "8"
    scene.render.image_settings.compression = 15
    scene.render.use_file_extension = True

    wanted = {s.strip().lower() for s in opts["shots"].split(",") if s.strip()}
    results = []
    for key, camera_name, filename in SHOTS:
        if key not in wanted:
            continue
        camera = bpy.data.objects.get(camera_name)
        if camera is None:
            raise RuntimeError(f"Camera {camera_name} not found in {BLEND_PATH}")
        scene.camera = camera
        out_path = os.path.join(opts["out_dir"], opts["prefix"] + filename)
        scene.render.filepath = out_path
        t0 = time.time()
        print(f"[render] {key} -> {out_path} ({opts['width']}x{opts['height']}, {opts['samples']} spp)", flush=True)
        bpy.ops.render.render(write_still=True)
        seconds = time.time() - t0
        results.append({"shot": key, "camera": camera_name, "path": out_path, "seconds": round(seconds, 2), "bytes": os.path.getsize(out_path)})
        print(f"[render] {key} done in {seconds:.1f}s, {os.path.getsize(out_path)} bytes", flush=True)

    print("ANTIPHON_RENDER_OK " + json.dumps({"samples": opts["samples"], "width": opts["width"], "height": opts["height"], "results": results}))


if __name__ == "__main__":
    main()
