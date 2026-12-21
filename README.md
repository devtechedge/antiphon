# ANTIPHON: The Drowned Organ

A tide-powered pipe organ in the half-drowned sea-cave chapel of Saint Aegir. Play the manual, draw four ranks, wind the bellows and govern the tide that gives the organ air.

[![Live Demo](https://img.shields.io/badge/Live_Demo-antiphon--psi.vercel.app-c99a4b?style=for-the-badge&logo=vercel&logoColor=white)](https://antiphon-psi.vercel.app)

[![CI](https://github.com/devtechedge/antiphon/actions/workflows/ci.yml/badge.svg)](https://github.com/devtechedge/antiphon/actions/workflows/ci.yml)
![Three.js](https://img.shields.io/badge/Three.js-0.186.0-07131A?style=flat-square)
![Blender](https://img.shields.io/badge/Blender-5.3.1-C99A4B?style=flat-square&logo=blender&logoColor=white)
![React](https://img.shields.io/badge/React-19-149ECA?style=flat-square&logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?style=flat-square&logo=typescript&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-54E6C4?style=flat-square)

## Live Demo

**https://antiphon-psi.vercel.app**

> Static, client-side and offline-capable after load: no backend, accounts, analytics or outside runtime requests. Desktop and mobile browsers need WebGL2. Sound is synthesized with Web Audio and stays silent until your first click, tap or key press. The Blender/Cycles reference plates in `blender/renders/` are offline references only and are never loaded by the live app.

![ANTIPHON hero: the organ in the sea-cave chapel](docs/screenshots/01-nave-hero.png)

| Console close-up | Tide crypt |
| --- | --- |
| ![The organ console, gauges and pipe rack](docs/screenshots/02-console.png) | ![Tide crypt, sluice wheel, barnacles and water reflection](docs/screenshots/04-tide-crypt.png) |

| Great Swell | Mobile 390 x 844 |
| --- | --- |
| ![Great Swell with all four ranks glowing](docs/screenshots/06-great-swell.png) | ![Mobile console with Keys sheet open](docs/screenshots/07-mobile-keys.png) |

## What it is

ANTIPHON is an interactive 3D experience, not a model viewer. You are the Tide Organist in a half-drowned chapel. The organ is winded by a tide turbine, voiced by four pipe ranks and accompanied by a Web Audio pipe synthesiser.

The loop is: **listen -> play -> flood -> pump clear -> play the Antiphon -> the Great Swell**.

- Play a 24-key manual (C3 to B4) with mouse, touch or computer keyboard.
- Draw four ranks: **Vox Maris** 8' stopped flute, **Unda** 8' principal, **Vitrum** 4' glass, **Tonitrus** 16' pedal reed.
- Hold **Bellows** to add wind. Below 25 wind pressure the pipes sag flat and Vitrum drops out; at 2 or below they fall silent.
- Work the **sluice** to raise the tide and the **sump** to drain it. At 78% the bass pipes are awash; at 94% the crypt is **DROWNED** and the sluice auto-closes.
- Trigger the 48-second **Antiphon**, an original four-phrase score that auto-plays the keys, draws the stops and summons the **Great Swell** when wind is at least 50 and tide is 85% or lower.
- Switch four camera views: Nave, Console, Crown and Tide Crypt.
- Inspect the console, Vitrum rank, tide turbine and rose oculus for real descriptions of the mechanism.
- Toggle the dark chapel chrome and the cool titanium-silver light UI from the top-right control; the choice persists locally.

## Controls

| Action | Pointer / touch | Keyboard |
| --- | --- | --- |
| Play manual (C3-B4) | click or tap a key, hold to sustain | `Z X C V B N M` white lower; `S D G H J` black lower; `Q W E R T Y U` white upper; `2 3 5 6 7` black upper |
| Draw or silence a stop | click the stop plate | Tab to it, Enter or Space |
| Bellows | press and hold | hold `Space` (when a button is not focused) |
| Sluice | drag the range slider | arrow keys when focused |
| Sump pump | press and hold | hold `P` (when a button is not focused) |
| Antiphon | Play Antiphon / Stop Antiphon | Tab, Enter or Space |
| Mute | Sound / Muted button | Tab, Enter or Space |
| Camera | Nave, Console, Crown, Tide Crypt | Tab, Enter or Space |
| Inspect details | click a brass `+` marker | Tab to it, Enter or Space |
| Close a placard | Close button | `Escape` |
| Light / dark chrome | sun/moon button top-right | Tab to it, Enter or Space |
| Orbit, zoom, pan | drag; wheel or pinch; right-drag or Shift-drag to pan | pointer only |

At 700 px wide or less the scene stays full-bleed and the controls live in three 44 px bottom tabs: **Keys**, **Stops & Tide** and **Music**.

## The instrument

The live simulation is pure TypeScript, stepped at a fixed 120 Hz and unit-tested without WebGL.

**Wind chest** (`W` 0-100):

```
tideYield = clamp(1 - ((L - 0.68)/0.68)^2, 0.15, 1)
supply    = 5.5 * tideYield + 14 * (bellows held)
demand    = 0.35 + 0.45 * notes + 0.25 * max(0, ranks - 1)
dW/dt     = supply - demand             (W clamped 0..100)
```

The brass governor throttles the turbine at `W >= 96`. Below 25: gain `0.25 + 0.75*W/25`, detune `-50*(1 - W/25)` cents, Vitrum dropped. At `W <= 2`: notes release and the organ is silent.

**Tide hydraulics** (`L` 0-1):

```
dL/dt = 0.060*sluice*(1-L) + 0.003 - 0.090*pump*L     (L clamped 0..1)
awash   at L >= 0.78  -> Tonitrus dropped
drowned at L >= 0.94  -> auto-close sluice, 700 Hz master low-pass
clear   at L <= 0.86  -> hysteresis
```

**Ranks**: Vox and Unda at written pitch; Vitrum at +12 semitones; Tonitrus at the lowest sounding note minus 12 semitones (D2 in the finale), only when enabled and `L < 0.78`.

**FSM priority**: `error > loading > drowned > greatSwell > antiphon > playing > listening > idle`.

**Antiphon** (48 s at 60 BPM, 31 note events):

| Phrase | Beats | Notes (beats) | Stops |
| --- | --- | --- | --- |
| 1 | 0-11 | D3(2) F3(1) A3(2) D4(3) A3(2) F3(2) | Vox |
| 2 | 12-23 | C4(2) A3(1) F3(2) D3(3) E3(2) G3(2) | + Unda |
| 3 | 24-35 | D3(1) A3(1) D4(1) F4(2) E4(1) C4(2) D4(2) A3(2) | + Vitrum |
| 4 | 36-47 | 4 beats each: D3+A3+D4+F4, A3+D4+F4, D3+A3+D4+F4 | + Tonitrus (D2 pedal) |

`AudioEngine` creates its `AudioContext` only after the first gesture. It uses distinct `PeriodicWave` recipes per rank, 40 ms attack, 250 ms release, a filtered-noise chiff, A4 = 440 Hz, an 8-note polyphony cap and a generated 2.8 s stereo convolution reverb.

## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19, strict TypeScript, Vite 7, Zustand |
| 3D runtime | Three.js 0.186.0 `WebGLRenderer` (WebGL2), custom GLSL water and atmosphere, `GLTFLoader` |
| 3D authoring | Blender 5.3.1 native, procedural `bpy`/`bmesh`/Geometry Nodes, Cycles CPU bakes, GLB export |
| Audio | Web Audio API, `PeriodicWave` rank voices, generated convolution reverb, no audio samples |
| Simulation | Pure TypeScript `WindChest`, `TideHydraulics`, `AntiphonScore`, `OrganState` at fixed 120 Hz |
| Hosting | Vercel static production at https://antiphon-psi.vercel.app |
| CI | GitHub Actions on Node 22: manifest validation, typecheck, unit tests, build, AA delivery build, Playwright software-WebGL smoke |
| Tests | Vitest unit suite, Playwright desktop/mobile suite, local AA-3D rule approximation |

## Architecture

- **Vite 7** + **React 19** + **strict TypeScript** + **Three.js 0.186.0** + **Zustand**.
- `THREE.WebGLRenderer` (WebGL2) only, with ACES filmic tone mapping, a procedural PMREM environment, shadow-casting moon key, candle practicals, teal pool light, additive moon shafts, shader dust and drips.
- Custom shader water with planar reflection at HIGH quality.
- Pure simulation classes: `WindChest`, `TideHydraulics`, `AntiphonScore`, `OrganState` under `src/sim/`.
- Runtime bridge: `TideStage` exposes `window.__SCENE_STATE__` every frame and walkable debug methods on `window.__ANTIPHON__` for QA.
- No rigid-body physics dependency: the simulation is continuous pneumatic and hydraulic behaviour.

Full technical reference: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Blender pipeline

Blender 5.3.1 is the 3D production environment. Everything visible is authored procedurally in `scripts/blender/build_antiphon.py` (seed 1717, clean factory scene) using `bpy`, `bmesh`, curves, modifiers, Geometry Nodes (`GN_RivetRows`, `GN_BarnacleScatter`, `GN_PipeMouths`) and Cycles CPU bakes for the PBR maps.

```powershell
& 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' -b --factory-startup --python-exit-code 1 --python scripts\blender\build_antiphon.py
```

Outputs:

- `blender/antiphon.blend` - editable source (2,301,625 bytes)
- `public/assets/organ.glb`, `tideworks.glb`, `props.glb`, `cavern.glb`
- `blender/manifest.json` - machine-readable node/material/triangle/anchor contract
- `blender/build_report.json` - measured build output

Final measured build: **279,434 triangles**, **22,395,180 bytes (21.358 MB)** of GLBs, **8.23 s** with baked textures reused. The GLBs are optimized to WebP textures (`EXT_texture_webp`, quality 88) and have their `asset.generator` sanitised to `ANTIPHON procedural asset pipeline`.

Offline Cycles references (1920x1080, 96 samples, CPU, denoised, **not used by the live app**):

- `blender/renders/01-nave-hero.png` (136.16 s)
- `blender/renders/02-console-detail.png` (129.43 s)
- `blender/renders/03-tide-crypt.png` (335.64 s)

More: [docs/ART_DIRECTION.md](docs/ART_DIRECTION.md), [docs/ASSET_CONTRACT.md](docs/ASSET_CONTRACT.md), [blender/PIPELINE_NOTES.md](blender/PIPELINE_NOTES.md), [docs/IMPLEMENTATION_PROMPT.md](docs/IMPLEMENTATION_PROMPT.md).

## Run locally

Requires Node 22 or newer (or Bun).

```bash
npm install
npm run dev          # http://127.0.0.1:5173
npm run typecheck
npm run test         # Vitest unit tests
npm run build
npm run test:e2e     # Playwright, after build; Chromium or Chrome
npm run build:aa3d   # self-contained dist-aa3d/
npm run gate:aa3d    # local AA-3D rule approximation, writes docs/qa/aa3d-local-gate.json
npm run validate:manifest
```

On the Windows ARM64 authoring machine the system `node` shim crashes (`0xC0000005`), so local JS commands were run through Bun as `bun run --bun ...`; CI runs the same scripts with Node 22 on Ubuntu.

The static app can be served from any static file server. `?quality=high|medium|low` locks a tier; otherwise the device tier and the frame-rate governor select one.

## Verification

- **120 unit tests** across 6 files pass (`bun run --bun test`).
- **8 Playwright end-to-end tests** pass on hardware Chrome 159 / Adreno X1-45 at 1920x1080 and 390x844 (45.2 s).
- **Local AA-3D v2 gate approximation** passes all 18 checks: first frame **4,470 ms**, **598 frames** between 3 s and 13 s (59.8 fps), max rAF gap **472.5 ms**, package **22.866 MiB in 19 files**, zero errors/outside requests, WebGPU-disabled run renders. Report: `docs/qa/aa3d-local-gate.json`.
- The local gate is **not the official AA-3D v2 gate** and no official score or pass is claimed.
- Full commands, measured numbers, screenshots and limitations: [docs/QA.md](docs/QA.md) and [docs/qa/iteration-log.md](docs/qa/iteration-log.md).

## AA-3D v2 context

The benchmark's published environment specifies three.js 0.186.0 with `WebGLRenderer` or `WebGPURenderer`. ANTIPHON pins three 0.186.0 and uses `WebGLRenderer` only. `npm run build:aa3d` produces `dist-aa3d/` with `index.html`, no symlinks, 22.86 MiB total, no external URLs and no build-tool names in the shipped page or GLB metadata. Runtime is live, silent until a gesture, show-without-click, resize-safe, and has zero console/page/network errors in the local gate.

The official AA-3D v2 sandbox uses an NVIDIA L4 and was not available here. Local measurements were taken on Qualcomm Adreno X1-45 graphics.

## Provenance and licences

- All 3D geometry, procedural materials, baked textures, simulation, shaders and UI were authored in this repository. No external models, images, HDRIs or audio samples are used.
- Fonts: **Cormorant Garamond** and **IBM Plex Mono**, self-hosted from `public/fonts/`, both SIL Open Font License 1.1. Licence texts are in `public/fonts/licenses/`.
- Runtime library: **Three.js 0.186.0** (MIT), **React 19** (MIT), **Zustand** (MIT).
- The project is MIT licensed. See [LICENSE](LICENSE) and [SECURITY.md](SECURITY.md).

## Repository layout

```
blender/                 editable .blend, manifest, build report, Cycles references
public/assets/          four exported GLBs
public/fonts/           self-hosted OFL fonts + licences
scripts/blender/        deterministic build, materials, geometry, sanitised export, render
scripts/aa3d-gate.mjs   local AA-3D rule check
scripts/validate-manifest.mjs
src/sim/                 pure simulation + FSM
src/audio/              Web Audio organ engine
src/engine/             Three.js stage, organ rig, water, atmosphere, camera
src/ui/                  React HUD, keyboard, stops, gauges, mobile console
tests/unit/             Vitest suites
tests/e2e/              Playwright suites
docs/                     prompt, architecture, art direction, QA, screenshots
```

## License

MIT. See [LICENSE](LICENSE).
