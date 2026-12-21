"""ANTIPHON: The Drowned Organ - deterministic Blender build.

Run:
  & 'C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe' -b --factory-startup ^
      --python-exit-code 1 --python scripts\\blender\\build_antiphon.py -- [--reuse-textures]

Outputs:
  blender/antiphon.blend
  blender/manifest.json
  public/assets/{cavern,organ,tideworks,props}.glb
  blender/build_report.json   (measured build metrics; not consumed by the runtime)
"""
from __future__ import annotations

import json
import os
import random
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import bpy  # noqa: E402

from antiphon_common import (BLENDER_DIR, BLEND_PATH, MANIFEST_PATH, PUBLIC_ASSETS, ROOT, SEED,  # noqa: E402
                              Geo, atomic_write_text, ensure_collection, read_glb_json)
import antiphon_cavern  # noqa: E402
import antiphon_gn as GN  # noqa: E402
import antiphon_materials as MAT  # noqa: E402
import antiphon_organ  # noqa: E402
import antiphon_props  # noqa: E402
import antiphon_stage  # noqa: E402
import antiphon_tideworks  # noqa: E402
from inspect_glb import parse_glb  # noqa: E402
from sanitize_glb import sanitize_glb_file  # noqa: E402

T0 = time.time()


def log(msg):
    print(f"[antiphon {time.time() - T0:7.1f}s] {msg}", flush=True)


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    return {"reuse_textures": "--reuse-textures" in argv}


# ---------------------------------------------------------------------------
# Geometry Node source objects
# ---------------------------------------------------------------------------
def build_gn_sources(col):
    out = {}
    g = Geo("GN_Rivet_Source")
    g.sphere((0.0, 0.0, 0.0), 0.024, "MAT_Brass_Aged", segs=8, rings=4, squash=(1.0, 1.0, 0.62))
    obj = g.build(col, origin=(0.0, 0.0, 0.0), materials=["MAT_Brass_Aged"])
    obj.location = (0.0, 60.0, -40.0)
    out["rivet"] = obj

    g = Geo("GN_Barnacle_Source")
    g.lathe([(0.060, 0.0), (0.055, 0.012), (0.046, 0.030), (0.034, 0.046), (0.024, 0.054),
              (0.017, 0.042), (0.012, 0.030), (0.0, 0.026)], "MAT_Barnacle", center=(0.0, 0.0, 0.0),
            axis="Y", segs=8, smooth=True)
    obj = g.build(col, origin=(0.0, 0.0, 0.0), materials=["MAT_Barnacle"])
    obj.location = (2.0, 60.0, -40.0)
    out["barnacle"] = obj

    g = Geo("GN_PipeLip_Source")
    g.torus((0.0, 0.0, 0.0), 1.0, 0.13, "MAT_Brass_Aged", axis="Z", seg_major=16, seg_minor=6)
    for i, v in enumerate(g.verts):
        g.verts[i] = (v[0], v[1] * 0.62, v[2])
    obj = g.build(col, origin=(0.0, 0.0, 0.0), materials=["MAT_Brass_Aged"])
    obj.location = (4.0, 60.0, -40.0)
    out["lip"] = obj
    return out


def build_mouth_points(col, name, pipes, anchors):
    mesh = bpy.data.meshes.new(name + "_mesh")
    pts = [(a["position"][0], -a["position"][2], a["position"][1]) for a in anchors]
    mesh.from_pydata(pts, [], [])
    mesh.update()
    attr = mesh.attributes.new("lip_scale", "FLOAT", "POINT")
    attr.data.foreach_set("value", [0.62 * p["r"] for p in pipes])
    obj = bpy.data.objects.new(name, mesh)
    obj.location = (0.0, 60.0, 0.0)
    col.objects.link(obj)
    return obj


def apply_gn(gn_objs, groups, organ_objs, cavern_objs, anchors, meta, gn_sources_col):
    # ---- rivet rows on ORG_Case ----------------------------------------
    case = organ_objs["ORG_Case"]
    rivet_rows = [
        # start (x, y, z), step, count
        ((-4.62, 1.107, 4.345), (0.205, 0.0, 0.0), 46),
        ((-4.54, 1.487, 2.548), (0.205, 0.0, 0.0), 45),
        ((-4.62, 10.86, 1.905), (0.26, 0.0, 0.0), 13),
        ((3.50, 10.86, 1.905), (0.26, 0.0, 0.0), 13),
        ((-3.42, 9.505, 1.845), (0.25, 0.0, 0.0), 12),
        ((1.96, 9.505, 1.845), (0.25, 0.0, 0.0), 12),
        ((-1.92, 11.19, 1.965), (0.24, 0.0, 0.0), 17),
        ((-4.56, 2.40, 1.705), (0.0, 0.44, 0.0), 17),
        ((4.56, 2.40, 1.705), (0.0, 0.44, 0.0), 17),
        ((-3.58, 2.40, 1.705), (0.0, 0.44, 0.0), 17),
        ((3.58, 2.40, 1.705), (0.0, 0.44, 0.0), 17),
    ]
    for (start, step, count) in rivet_rows:
        GN.add_gn_modifier(case, "GN_RivetRows", {
            "Rivet": gn_objs["rivet"], "Start": start, "Step": step, "Count": count, "Scale": 1.0,
            "Material": bpy.data.materials["MAT_Brass_Aged"],
        })
    GN.add_gn_modifier(case, "GN_BarnacleScatter", {
        "Barnacle": gn_objs["barnacle"], "Density": 26.0, "Seed": SEED, "Scale Min": 0.55, "Scale Max": 1.35,
        "Density Mask": "barnacle_density", "Material": bpy.data.materials["MAT_Barnacle"],
    })

    # ---- barnacles on the tide pool rim / steps ------------------------
    pool = cavern_objs["ENV_TidePool"]
    GN.add_gn_modifier(pool, "GN_BarnacleScatter", {
        "Barnacle": gn_objs["barnacle"], "Density": 11.0, "Seed": SEED, "Scale Min": 0.50, "Scale Max": 1.60,
        "Density Mask": "barnacle_density", "Material": bpy.data.materials["MAT_Barnacle"],
    })

    # ---- brass lip rings at every pipe mouth --------------------------
    rank_map = [("ORG_Pipes_Unda", "unda"), ("ORG_Pipes_Vox", "vox"),
                 ("ORG_Pipes_Vitrum", "vitrum"), ("ORG_Pipes_Tonitrus", "tonitrus")]
    mouth_objects = {}
    for node_name, rank in rank_map:
        mp_name = f"GN_Mouths_{rank.capitalize()}"
        mp = build_mouth_points(gn_sources_col, mp_name, meta[rank], anchors[node_name])
        mouth_objects[node_name] = mp
        GN.add_gn_modifier(organ_objs[node_name], "GN_PipeMouths", {
            "MouthPoints": mp, "Lip": gn_objs["lip"], "Material": bpy.data.materials["MAT_Brass_Aged"],
        })
    return mouth_objects


# ---------------------------------------------------------------------------
# Export
# ---------------------------------------------------------------------------
def export_collection(name, objects, path):
    tmp = path + ".export.tmp.glb"
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        o.hide_set(False)
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    t = time.time()
    bpy.ops.export_scene.gltf(
        filepath=tmp,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_cameras=False,
        export_lights=False,
        export_extras=False,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_image_format="WEBP",
        export_image_quality=88,
        export_animations=False,
        export_skins=False,
        export_morph=False,
        export_vertex_color="NONE",
        export_attributes=False,
        export_unused_images=False,
        export_unused_textures=False,
    )
    dt = time.time() - t
    report = sanitize_glb_file(tmp, out_path=path)
    if os.path.exists(tmp):
        os.remove(tmp)
    log(f"EXPORT {name:<10} {os.path.getsize(path):>10} bytes in {dt:.1f}s  generator={report['originalGenerator']!r} -> {report['generator']!r}")
    return {"name": name, "seconds": dt, "bytes": os.path.getsize(path), "sanitize": report}


def main():
    args = parse_args()
    reuse_textures = args["reuse_textures"]
    log("factory reset (empty scene)")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    random.seed(SEED)
    scene = bpy.context.scene
    scene.name = "ANTIPHON"
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    os.makedirs(BLENDER_DIR, exist_ok=True)
    os.makedirs(PUBLIC_ASSETS, exist_ok=True)

    col_cavern = ensure_collection("COL_Cavern")
    col_organ = ensure_collection("COL_Organ")
    col_tide = ensure_collection("COL_Tideworks")
    col_props = ensure_collection("COL_Props")
    col_light = ensure_collection("COL_Lighting")
    col_gn = ensure_collection("COL_GN_Sources")

    # ---- materials (Cycles bakes -> PNG -> Principled texture sets) ----
    log("materials: baking procedural sources with Cycles CPU")
    mats, bake_report = MAT.build_all_materials(reuse=reuse_textures, log=log)
    tex_bytes = sum(r["total_bytes"] for r in bake_report.values())
    log(f"materials: {len(mats)} materials, {tex_bytes / 1024 / 1024:.2f} MB of PNG textures")

    # ---- geometry --------------------------------------------------------
    log("building cavern")
    cavern_objs = antiphon_cavern.build_cavern(col_cavern)
    log("building organ")
    organ_objs, anchors, meta = antiphon_organ.build_organ(col_organ)
    log("building tideworks")
    tide_objs = antiphon_tideworks.build_tideworks(col_tide)
    log("building props")
    prop_objs = antiphon_props.build_props(col_props)

    log("geometry node detail")
    gn_objs = build_gn_sources(col_gn)
    groups = GN.make_all_groups()
    mouth_objects = apply_gn(gn_objs, groups, organ_objs, cavern_objs, anchors, meta, col_gn)

    log("stage: cameras, lights, render-only backdrop")
    stage_objs = antiphon_stage.build_stage(col_light)
    antiphon_stage.configure_cycles(scene, samples=128, width=1920, height=1080)
    # hide helper collections from render
    for c in (col_gn,):
        c.hide_render = True
        c.hide_viewport = True
    for name in ("RENDER_Moon", "RENDER_Sky", "RENDER_Sea", "RENDER_Water"):
        if name in stage_objs:
            stage_objs[name].hide_viewport = True

    # ---- save editable .blend --------------------------------------------
    log("saving blender/antiphon.blend")
    tmp_blend = BLEND_PATH + ".tmp.blend"
    bpy.ops.wm.save_as_mainfile(filepath=tmp_blend, check_existing=False)
    os.replace(tmp_blend, BLEND_PATH)
    blend_bytes = os.path.getsize(BLEND_PATH)

    # ---- export GLBs ------------------------------------------------------
    log("exporting GLBs")
    exports = {}
    spec = [
        ("cavern", list(col_cavern.objects)),
        ("organ", list(col_organ.objects)),
        ("tideworks", list(col_tide.objects)),
        ("props", list(col_props.objects)),
    ]
    for name, objs in spec:
        out_path = os.path.join(PUBLIC_ASSETS, f"{name}.glb")
        exports[name] = export_collection(name, objs, out_path)

    # ---- inspect + manifest ----------------------------------------------
    log("inspecting GLBs and writing manifest")
    files = {}
    for name in ("organ", "tideworks", "props", "cavern"):
        path = os.path.join(PUBLIC_ASSETS, f"{name}.glb")
        rep = parse_glb(path)
        if rep["containsBlender"]:
            raise RuntimeError(f"{name}.glb JSON still contains the word Blender")
        if rep["cameras"] or rep["animations"] or rep["skins"]:
            raise RuntimeError(f"{name}.glb carries cameras/animations/skins")
        files[name] = {
            "path": f"public/assets/{name}.glb",
            "bytes": rep["bytes"],
            "triangles": rep["triangles"],
            "nodes": rep["nodeNames"],
            "materials": rep["materials"],
            "extensionsUsed": rep["extensionsUsed"],
        }

    pipe_mouths = {
        "unda": anchors["ORG_Pipes_Unda"],
        "vox": anchors["ORG_Pipes_Vox"],
        "vitrum": anchors["ORG_Pipes_Vitrum"],
        "tonitrus": anchors["ORG_Pipes_Tonitrus"],
    }
    manifest = {
        "generatedBy": "scripts/blender/build_antiphon.py",
        "seed": SEED,
        "blenderVersion": bpy.app.version_string,
        "files": files,
        "anchors": {
            "pipeMouths": pipe_mouths,
            "hotspots": {
                "console": antiphon_organ.HOTSPOTS["console"],
                "vitrum": antiphon_organ.HOTSPOTS["vitrum"],
                "turbine": antiphon_organ.HOTSPOTS["turbine"],
                "oculus": antiphon_organ.HOTSPOTS["oculus"],
            },
        },
        "totals": {"triangles": sum(f["triangles"] for f in files.values())},
    }
    atomic_write_text(MANIFEST_PATH, json.dumps(manifest, indent=2) + "\n")

    total_bytes = sum(f["bytes"] for f in files.values())
    report = {
        "generatedBy": "scripts/blender/build_antiphon.py",
        "seed": SEED,
        "blenderVersion": bpy.app.version_string,
        "buildSeconds": round(time.time() - T0, 2),
        "blendBytes": blend_bytes,
        "totalGlbBytes": total_bytes,
        "totalGlbMB": round(total_bytes / 1024 / 1024, 3),
        "totalTriangles": manifest["totals"]["triangles"],
        "textureBytes": tex_bytes,
        "textureMB": round(tex_bytes / 1024 / 1024, 3),
        "textureReport": {k: {"size": v["size"], "normal_size": v.get("normal_size"),
                                "orm_size": v.get("orm_size"),
                                "bytes": v["bytes"], "seconds": v.get("seconds", {}),
                                "reused": v.get("reused", False)} for k, v in bake_report.items()},
        "exports": exports,
        "files": {k: {"bytes": v["bytes"], "triangles": v["triangles"],
                       "nodes": len(v["nodes"]), "materials": v["materials"],
                       "extensionsUsed": v["extensionsUsed"]} for k, v in files.items()},
    }
    atomic_write_text(os.path.join(BLENDER_DIR, "build_report.json"), json.dumps(report, indent=2) + "\n")
    log(f"DONE: {manifest['totals']['triangles']} triangles, {total_bytes / 1024 / 1024:.2f} MB in GLBs, build {report['buildSeconds']}s")
    print("ANTIPHON_BUILD_OK " + json.dumps({
        "triangles": manifest["totals"]["triangles"],
        "glbBytes": total_bytes,
        "blendBytes": blend_bytes,
        "buildSeconds": report["buildSeconds"],
    }))


if __name__ == "__main__":
    main()
