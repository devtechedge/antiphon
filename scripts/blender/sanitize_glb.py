"""Rewrite a GLB's JSON chunk so the authored asset carries neutral provenance.

- `asset.generator` is replaced with a neutral pipeline string.
- Every string in the JSON chunk and the binary payload is scanned for the word
  "blender"; the script fails loudly if anything remains.
"""
from __future__ import annotations

import json
import os
import struct
import sys

NEUTRAL_GENERATOR = "ANTIPHON procedural asset pipeline"
JSON_CHUNK_TYPE = 0x4E4F534A
BIN_CHUNK_TYPE = 0x004E4942


def _pad4(data: bytes, pad_byte: bytes) -> bytes:
    rem = len(data) % 4
    return data if rem == 0 else data + pad_byte * (4 - rem)


def _walk_strings(obj, path="root", hits=None):
    if hits is None:
        hits = []
    if isinstance(obj, str):
        if "blender" in obj.lower():
            hits.append((path, obj))
    elif isinstance(obj, dict):
        for k, v in obj.items():
            if isinstance(k, str) and "blender" in k.lower():
                hits.append((path + ".<key>", k))
            _walk_strings(v, f"{path}.{k}", hits)
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            _walk_strings(v, f"{path}[{i}]", hits)
    return hits


def sanitize_glb_bytes(data: bytes) -> tuple:
    """Return (new_bytes, report dict)."""
    magic, version, length = struct.unpack_from("<4sII", data, 0)
    if magic != b"glTF" or version != 2:
        raise ValueError("not a GLB v2 file")
    jlen, jtype = struct.unpack_from("<II", data, 12)
    if jtype != JSON_CHUNK_TYPE:
        raise ValueError("first GLB chunk is not JSON")
    js = json.loads(data[20:20 + jlen].decode("utf-8"))
    tail = data[20 + jlen:]

    original_generator = js.get("asset", {}).get("generator", "")
    js.setdefault("asset", {})["generator"] = NEUTRAL_GENERATOR

    hits = _walk_strings(js)
    bin_hits = []
    if tail:
        bin_hits = [m for m in (b"blender", b"Blender", b"BLENDER") if m in tail]
    if hits:
        raise RuntimeError(f"JSON still contains forbidden strings: {hits}")
    if bin_hits:
        raise RuntimeError(f"binary chunk contains forbidden strings: {bin_hits}")

    new_json = _pad4(json.dumps(js, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), b" ")
    new_tail = _pad4(tail, b"\x00")
    total = 12 + 8 + len(new_json) + len(new_tail)
    out = struct.pack("<4sII", b"glTF", 2, total)
    out += struct.pack("<II", len(new_json), JSON_CHUNK_TYPE) + new_json
    out += new_tail
    report = {
        "originalGenerator": original_generator,
        "generator": NEUTRAL_GENERATOR,
        "forbiddenHits": 0,
        "bytesIn": len(data),
        "bytesOut": len(out),
    }
    return out, report


def sanitize_glb_file(path: str, out_path: str | None = None) -> dict:
    with open(path, "rb") as fh:
        data = fh.read()
    out, report = sanitize_glb_bytes(data)
    target = out_path or path
    tmp = target + ".sanitize.tmp"
    with open(tmp, "wb") as fh:
        fh.write(out)
        fh.flush()
        os.fsync(fh.fileno())
    os.replace(tmp, target)
    report["path"] = target
    return report


if __name__ == "__main__":
    for p in sys.argv[1:]:
        print(json.dumps(sanitize_glb_file(p)))
