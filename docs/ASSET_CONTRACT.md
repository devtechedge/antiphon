# ANTIPHON asset contract (Blender -> Three.js)

Authoritative art brief: `docs/IMPLEMENTATION_PROMPT.md`.
Native Blender: `C:\Program Files\Blender Foundation\Blender 5.3\blender.exe` (5.3.1, build 6dba84d904e6, Windows ARM64).

## Outputs

| File | Producer | Consumer |
| --- | --- | --- |
| `scripts/blender/build_antiphon.py` | Blender (headless, `--factory-startup`) | rebuilds every asset deterministically, seed 1717 |
| `scripts/blender/render_antiphon.py` | Blender Cycles CPU | renders three 1920x1080 offline reference plates |
| `blender/antiphon.blend` | `build_antiphon.py` | editable source |
| `blender/manifest.json` | post-export GLB parse | runtime + tests |
| `public/assets/cavern.glb` | Blender | runtime scene |
| `public/assets/organ.glb` | Blender | runtime scene |
| `public/assets/tideworks.glb` | Blender | runtime scene |
| `public/assets/props.glb` | Blender | runtime scene |
| `blender/renders/01-nave-hero.png` | `render_antiphon.py` | offline reference only, never loaded at runtime |
| `blender/renders/02-console-detail.png` | `render_antiphon.py` | offline reference only |
| `blender/renders/03-tide-crypt.png` | `render_antiphon.py` | offline reference only |

## Runtime node names (must survive export exactly)

The runtime looks these up with `scene.getObjectByName(name)`.

### organ.glb
- `ORG_Case`
- `ORG_Pipes_Unda`, `ORG_Pipes_Vox`, `ORG_Pipes_Vitrum`, `ORG_Pipes_Tonitrus`
- `ORG_Console`
- Manual keys, 24 separate nodes, pivot at key centre, named `ORG_Key_<Note>` using `s` for sharp:
  `ORG_Key_C3`, `ORG_Key_Cs3`, `ORG_Key_D3`, `ORG_Key_Ds3`, `ORG_Key_E3`, `ORG_Key_F3`, `ORG_Key_Fs3`, `ORG_Key_G3`, `ORG_Key_Gs3`, `ORG_Key_A3`, `ORG_Key_As3`, `ORG_Key_B3`, `ORG_Key_C4`, `ORG_Key_Cs4`, `ORG_Key_D4`, `ORG_Key_Ds4`, `ORG_Key_E4`, `ORG_Key_F4`, `ORG_Key_Fs4`, `ORG_Key_G4`, `ORG_Key_Gs4`, `ORG_Key_A4`, `ORG_Key_As4`, `ORG_Key_B4`.
- Stop knobs: `STOP_VOX`, `STOP_UNDA`, `STOP_VITRUM`, `STOP_TONITRUS`
- `GAUGE_NEEDLE` (origin at dial centre, needle points along local +Y at rest; runtime rotates about local Z)
- `MECH_SwellL`, `MECH_SwellR` (origin at outer hinge; runtime rotates about local Y, opposite signs)
- `HOTSPOT_CONSOLE`, `HOTSPOT_VITRUM` may be empties (or manifest anchors are enough)

### tideworks.glb
- `MECH_Turbine` with child `ROTOR_Turbine` (origin at axle centre; runtime rotates about local X)
- `WHEEL_Sluice` (origin at hub; runtime rotates about local Z)
- `MECH_BellowsA`, `MECH_BellowsB`, `MECH_BellowsC` (origin at base; runtime scales Y 0.82..1.0)
- `MECH_Sump` with child `ROTOR_Sump` (origin at axle; runtime rotates about local Z)

### props.glb
- `LIT_Candles` (wax candles, emissive flame tips or separate flame glow anchors)
- `PROP_Kelp`
- `PROP_Floats` with children `PROP_Float_0` .. `PROP_Float_6`

### cavern.glb
- `ENV_Cavern` (basalt walls, limestone rib arches, steps, oculus surround; leave the oculus open so the runtime sky/moon shows)
- `ENV_TidePool` (pool basin/floor and stone rim; runtime draws the animated water surface at y=0.0..1.6)

## Material names the runtime may inspect
- `MAT_Tin_Unda`, `MAT_Tin_Vox`, `MAT_Glass_Vitrum`, `MAT_Copper_Tonitrus` (pipe ranks; runtime raises their emissive glow while sounding)
- `MAT_Oak_Black`, `MAT_Oak_Polished`, `MAT_Brass_Aged`, `MAT_Copper_Verdigris`, `MAT_Ivory`, `MAT_Ebony`, `MAT_Leather`, `MAT_Basalt_Wet`, `MAT_Limestone`, `MAT_Wax`, `MAT_Parchment`, `MAT_Barnacle`, `MAT_Kelp`, `MAT_Rope`, `MAT_Steel_Dark`

Other material names are allowed; these are the contractual ones.

## blender/manifest.json schema
```json
{
  "generatedBy": "scripts/blender/build_antiphon.py",
  "seed": 1717,
  "blenderVersion": "5.3.1",
  "files": {
    "organ": {
      "path": "public/assets/organ.glb",
      "bytes": 0,
      "triangles": 0,
      "nodes": ["ORG_Case", "..."],
      "materials": ["MAT_Tin_Unda", "..."],
      "extensionsUsed": []
    },
    "tideworks": {},
    "props": {},
    "cavern": {}
  },
  "anchors": {
    "pipeMouths": {
      "unda": [{"midi": 48, "note": "C3", "position": [0.0, 0.0, 0.0]}],
      "vox": [],
      "vitrum": [],
      "tonitrus": []
    },
    "hotspots": {
      "console": [0.0, 2.2, 4.2],
      "vitrum": [0.0, 4.8, 1.4],
      "turbine": [0.0, 0.8, 3.4],
      "oculus": [-3.5, 16.5, -4.5]
    }
  },
  "totals": {"triangles": 0}
}
```
- `pipeMouths.<rank>` must have 24 entries for `unda`, `vox` and `vitrum` in C3..B4 order (midi 48..71), and 4 entries for `tonitrus` (D2, A2, D3, A3 or similar; at least one for D2).
- Positions are runtime/glTF coordinates (metres, +Y up).
- `files.<name>.bytes` must equal the on-disk GLB byte size; `triangles` is the sum of all mesh primitive triangles in that GLB.
- The manifest test (`npm run validate:manifest`) checks files exist, byte sizes match, every contractual node exists in its GLB, every rank has its required anchors, and total payload is reported.

## Geometry / texture budget
- 4 GLBs together: <= 40 MB, <= ~650k triangles total (HIGH budget).
- Textures embedded as PNG, max 2048 px. Baked Base Color sRGB, OpenGL Normal (+Y), ORM (R=AO, G=Roughness, B=Metallic). Secondary props may be 1024 or 512.
- No downloaded models or textures. Everything authored by the script, or original procedural textures generated by our own scripts.
