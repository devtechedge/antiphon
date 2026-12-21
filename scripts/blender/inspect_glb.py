"""Parse a GLB's JSON chunk and report nodes, materials, triangles, images and extensions."""
from __future__ import annotations

import json
import os
import struct
import sys


def parse_glb(path):
    with open(path, "rb") as fh:
        data = fh.read()
    magic, version, length = struct.unpack_from("<4sII", data, 0)
    if magic != b"glTF":
        raise ValueError(f"{path}: not a GLB")
    jlen, jtype = struct.unpack_from("<II", data, 12)
    js = json.loads(data[20:20 + jlen].decode("utf-8"))
    bin_start = 20 + jlen + 8

    nodes = []
    for n in js.get("nodes", []):
        nodes.append({
            "name": n.get("name", ""),
            "mesh": n.get("mesh"),
            "children": n.get("children", []),
            "translation": n.get("translation", [0.0, 0.0, 0.0]),
            "rotation": n.get("rotation", [0.0, 0.0, 0.0, 1.0]),
            "scale": n.get("scale", [1.0, 1.0, 1.0]),
        })

    triangles = 0
    vertices = 0
    primitives = 0
    accessors = js.get("accessors", [])
    for mesh in js.get("meshes", []):
        for prim in mesh.get("primitives", []):
            primitives += 1
            if "indices" in prim:
                triangles += accessors[prim["indices"]]["count"] // 3
            else:
                triangles += accessors[prim["attributes"]["POSITION"]]["count"] // 3
            vertices += accessors[prim["attributes"]["POSITION"]]["count"]

    materials = [m.get("name", "") for m in js.get("materials", [])]
    material_info = {}
    for m in js.get("materials", []):
        pbr = m.get("pbrMetallicRoughness", {})
        material_info[m.get("name", "")] = {
            "baseColorTexture": "baseColorTexture" in pbr,
            "metallicRoughnessTexture": "metallicRoughnessTexture" in pbr,
            "normalTexture": "normalTexture" in m,
            "occlusionTexture": "occlusionTexture" in m,
            "emissiveFactor": m.get("emissiveFactor"),
            "emissiveStrength": (m.get("extensions", {}).get("KHR_materials_emissive_strength", {}) or {}).get("emissiveStrength"),
            "alphaMode": m.get("alphaMode", "OPAQUE"),
            "doubleSided": m.get("doubleSided", False),
            "extensions": list(m.get("extensions", {}).keys()),
        }
    images = []
    for im in js.get("images", []):
        bv = js["bufferViews"][im["bufferView"]] if "bufferView" in im else None
        images.append({
            "name": im.get("name", ""),
            "mimeType": im.get("mimeType", ""),
            "bytes": bv["byteLength"] if bv else 0,
        })
    json_text = json.dumps(js)
    report = {
        "path": path,
        "bytes": os.path.getsize(path),
        "generator": js.get("asset", {}).get("generator", ""),
        "nodes": nodes,
        "nodeNames": [n["name"] for n in nodes],
        "materials": materials,
        "materialInfo": material_info,
        "triangles": triangles,
        "vertices": vertices,
        "primitives": primitives,
        "meshes": len(js.get("meshes", [])),
        "images": images,
        "textures": len(js.get("textures", [])),
        "extensionsUsed": js.get("extensionsUsed", []),
        "extensionsRequired": js.get("extensionsRequired", []),
        "cameras": len(js.get("cameras", [])),
        "animations": len(js.get("animations", [])),
        "skins": len(js.get("skins", [])),
        "containsBlender": ("blender" in json_text.lower()),
        "asset": js.get("asset", {}),
        "json": js,
    }
    return report


if __name__ == "__main__":
    for p in sys.argv[1:]:
        rep = parse_glb(p)
        rep.pop("json")
        print(json.dumps(rep, indent=1))
