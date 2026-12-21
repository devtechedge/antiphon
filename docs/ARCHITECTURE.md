# ANTIPHON: The Drowned Organ - Architecture

## 1. What the application is

A static, offline-capable interactive 3D experience built with Vite, React 19, strict TypeScript and Three.js `0.186.0`. The 3D world is authored procedurally in native Blender 5.3.1, baked and exported as four GLB files, then rendered live in the browser with `THREE.WebGLRenderer` (WebGL2). There is no backend, database, account system, analytics, or runtime network request. Sound is synthesized in the browser with Web Audio.

The complete implementation brief is `docs/IMPLEMENTATION_PROMPT.md`. The Blender-to-runtime contract is `docs/ASSET_CONTRACT.md`.

## 2. High-level structure

```
Blender 5.3.1 (scripts/blender/build_antiphon.py)
  -> blender/antiphon.blend
  -> blender/manifest.json
  -> public/assets/{cavern,organ,tideworks,props}.glb
  -> offline Cycles CPU references in blender/renders/ (never loaded at runtime)

Vite build
  -> dist/ and dist-aa3d/
  -> React 19 UI + Zustand UI store
  -> Three.js TideStage
       AssetLoader -> GLB scenes + manifest anchors
       OrganRig -> named pivots, material emission, pipe-mouth glow
       AntiphonWater -> shader water + planar reflection (HIGH)
       AntiphonAtmosphere -> sky dome, moon shafts, dust, drips, candle flames
       CameraRig -> damped orbit + four eased presets
       AudioEngine -> Web Audio rank synthesis, generated reverb
       OrganState -> WindChest + TideHydraulics + AntiphonScore (pure TS, 120 Hz)
```

### Why this rendering architecture

| Option | Strength | Cost / limit | Decision |
| --- | --- | --- | --- |
| Blender Cycles | Path-traced GI, caustics, glass, film-quality stills, physically meaningful bakes | Not real-time; CPU-only on this laptop | Authoring, baking and offline reference plates only |
| Three.js `0.186.0` `WebGLRenderer` | Broad browser support, static Vercel deploy, GLB import, direct access to shaders and render targets | Rasterised lighting; no unrestricted path-traced GI; must fake with maps/IBL/shadows/post | **Selected for the live experience** |
| Unreal Engine | High-end real-time rendering | Heavy for a fast static web deliverable; not the AA-3D v2 runtime | Rejected |
| Unity | Strong tooling and WebGL export | Heavy web payload and build chain; not the AA-3D v2 runtime | Rejected |
| Babylon.js | Strong web 3D feature set | Forfeits formal AA-3D v2 compatibility | Rejected |
| PlayCanvas | Web-first editor and renderer | Forfeits formal AA-3D v2 compatibility | Rejected |
| Godot | Exportable interactive engine | Web export is large; forfeits formal AA-3D v2 compatibility | Rejected |

AA-3D v2's published methodology specifies three.js `0.186.0` with `WebGLRenderer` or `WebGPURenderer`. We use `WebGLRenderer` only. Real-time output is an approximation of the Cycles references, not a claim of identical quality. The prompt and README keep that distinction explicit.

## 3. Source layout

| Path | Responsibility |
| --- | --- |
| `src/sim/contracts.ts` | Shared types, MIDI note names, key node names, constants |
| `src/sim/WindChest.ts` | Wind supply/demand, gain, detune, governor, Vitrum dropout |
| `src/sim/TideHydraulics.ts` | Tide ODE, DROWNED hysteresis, awash threshold, auto-close |
| `src/sim/AntiphonScore.ts` | 48-beat score, note events, cumulative stop cues |
| `src/sim/OrganState.ts` | Aggregate FSM, ranks, Antiphon, Great Swell, frame snapshot |
| `src/audio/AudioEngine.ts` | Lazy Web Audio context, master chain, 2.8 s generated reverb, voices, envelopes, mute |
| `src/audio/voices.ts` | `PeriodicWave` harmonic recipes, transposition, polyphony planner |
| `src/engine/AssetLoader.ts` | Loads four GLBs and bundles the manifest |
| `src/engine/Organ.ts` | Finds named nodes, animates keys/stops/bellows/turbine/etc., updates pipe glow and emission |
| `src/engine/Water.ts` | Shader water, tide height, planar reflection at HIGH |
| `src/engine/Atmosphere.ts` | Sky dome, moon shafts, dust, drips, candle sprites and warm practicals |
| `src/engine/CameraRig.ts` | Preset poses, orbit, pinch zoom, pan, damping |
| `src/engine/TideStage.ts` | Renderer setup, fixed-step loop, input, quality tiers, state bridge |
| `src/ui/*` | Loading screen, HUD, keyboard, stop bank, gauges, mobile sheets, placards |
| `src/ui/ThemeToggle.tsx` | Top-right light/dark control; updates `data-theme`, `theme-color` and `localStorage` |
| `public/theme-boot.js` | Same-origin blocking boot script that applies the stored theme before first paint |
| `src/state/store.ts` | Zustand store for throttled UI state |
| `scripts/blender/*` | Deterministic Blender authoring, baking, GLB export, sanitisation, references |
| `scripts/validate-manifest.mjs` | Structural and byte-size validation of the GLB/manifest contract |
| `scripts/aa3d-gate.mjs` | Local Playwright approximation of the published AA-3D v2 gate |
| `tests/unit/*` | Vitest unit tests |
| `tests/e2e/antiphon.spec.ts` | Playwright end-to-end tests at desktop and mobile sizes |

## 4. Simulation

All simulation runs in pure TypeScript classes that never import Three.js or DOM APIs, so they are unit-testable at fixed `dt = 1/120 s`.

### Wind chest

```
tideYield   = clamp(1 - ((L - 0.68) / 0.68)^2, 0.15, 1)
supply       = 5.5 * tideYield + (bellowsHeld ? 14 : 0)
demand       = 0.35 + 0.45 * soundingNotes + 0.25 * max(0, audibleRanks - 1)
dW/dt        = supply - demand      (W clamped 0..100)
governor     = W >= 96
W < 25       => gain = 0.25 + 0.75*W/25, detune = -50*(1 - W/25) cents, Vitrum dropped
W <= 2       => all notes released, silent
```

### Tide hydraulics

```
dL/dt = 0.060*sluice*(1-L) + 0.003 - 0.090*pump*L     (L clamped 0..1)
awash   when L >= 0.78   -> Tonitrus dropped
drowned when L >= 0.94   -> auto-close sluice, master low-pass 700 Hz, Unda 45% gain
clear   when L <= 0.86   -> hysteresis
```

### Ranks

| Stop | Footage | Pitch | Runtime dropout |
| --- | --- | --- | --- |
| Vox Maris | 8' | written pitch | none |
| Unda | 8' | written pitch | 45% gain and low-pass during DROWNED |
| Vitrum | 4' | written pitch + 12 semitones | dropped while `W < 25` |
| Tonitrus | 16' | lowest sounding note - 12 semitones | dropped while `L >= 0.78` |

Dropped ranks are silent and excluded from the audible rank count used by the wind demand formula. `activeStops` is the audible set. `activeNotes` / `soundingNotes` are the union of held manual notes and score notes (empty while DROWNED or silent).

### State machine

Priority: `error > loading > drowned > greatSwell > antiphon > playing > listening > idle`.

- `loading -> idle` on the first positive simulation step after assets load.
- `idle -> listening` on any input; `listening <-> playing` as notes are held or released.
- `antiphon` starts at beat 0, locks the stop knobs, follows the score's cumulative stop cues, and restores the visitor's stop set on stop or completion.
- `drowned` overrides playable states at `L >= 0.94`, releases notes and aborts a running Antiphon. Clearing at `L <= 0.86` returns to `idle`.
- `greatSwell` lasts 6 s, holds the final chord `[D3, A3, D4, F4]` with all ranks on, then returns to `listening` and increments `swellsCompleted` exactly once. It is entered at Antiphon beat 48 if `W >= 50` and `L <= 0.85`; otherwise `awaitingSwell` is set and the Great Swell begins when both conditions hold.
- `error` is terminal and shows the WebGL2/asset failure screen.

### Antiphon score

48 s at 60 BPM, four 12-beat phrases, 31 note events:

| Phrase | Beats | Notes (beats) | Cues |
| --- | --- | --- | --- |
| 1 | 0-11 | D3(2) F3(1) A3(2) D4(3) A3(2) F3(2) | Vox |
| 2 | 12-23 | C4(2) A3(1) F3(2) D3(3) E3(2) G3(2) | +Unda |
| 3 | 24-35 | D3(1) A3(1) D4(1) F4(2) E4(1) C4(2) D4(2) A3(2) | +Vitrum |
| 4 | 36-47 | [D3+A3+D4+F4] x4; [A3+D4+F4] x4; [D3+A3+D4+F4] x4 | +Tonitrus (D2 pedal) |

## 5. Audio

- `AudioContext` is created only inside `AudioEngine.unlock()`, called from the first pointer/key gesture. Construction and module import never touch Web Audio.
- Signal chain: rank voices -> master gain -> 700 Hz-capable low-pass filter -> dry gain -> compressor -> destination, with a parallel wet gain -> `ConvolverNode` -> compressor. The impulse response is generated deterministically in code: 2.8 s stereo, exponential decay, early reflections and pre-delay.
- Four distinct `PeriodicWave` recipes approximate a warm flute (Vox), bright principal (Unda), glassy high partials (Vitrum) and low reed (Tonitrus).
- Attack 40 ms, release 250 ms, A4 = 440 Hz, polyphony cap 8 with the oldest note dropped, and a short filtered-noise chiff on note onset.
- Wind pressure scales note gain and detunes pitch below 25; below 2 all notes release. Mute ramps master gain to zero. The audio engine releases voices on drowned frames, stop dropouts and errors.

## 6. Rendering

- Renderer: `WebGLRenderer({antialias: true, powerPreference: 'high-performance'})`, `SRGBColorSpace`, `ACESFilmicToneMapping`, exposure 1.12, `PCFSoftShadowMap`, `info.autoReset = false`. The shadow map is refreshed once per rendered frame before the reflection and main passes.
- Environment: a deterministic procedural equirectangular canvas (moon, warm floor bounce, teal pool) converted through `PMREMGenerator`; no external HDRIs.
- Lights: hemisphere fill (0.9), a soft cool camera-side fill (0.55), a shadow-casting cool moon key (`0xbdd8ff`, 2.4), a warm 2200 K console spot (32), a teal pool point light (8), a restrained warm crown rim light (2.2), and three warm candle practicals.
- Water: custom shader plane with animated ripples, Fresnel blend, moon specular and teal underlight. At HIGH quality it renders the organ, props and sky from a mirrored camera to a half-resolution target for a planar reflection (the cavern shell and pool floor are hidden only during that pass); MEDIUM/LOW use a shader fallback.
- Atmosphere: procedural sky dome (moon, stars, horizon gradient), three additive volumetric moon shafts, shader dust motes, drip points, eight flickering candle sprites.
- Post: `EffectComposer -> RenderPass -> UnrealBloomPass -> OutputPass` on HIGH/MEDIUM (bloom strength 0.14 / 0.08, radius 0.55, threshold 0.9); direct render on LOW. Vignette is a CSS layer.
- Blender Cycles references are static PNGs in `blender/renders/` for documentation and visual comparison only. They are never requested by the browser.

### Quality tiers

| Tier | Measured triangles (all passes) | Measured draw calls | Shadow map | DPR cap | Water | Bloom |
| --- | --- | --- | --- | --- | --- | --- |
| HIGH | 572,846 | 368 | 2048 | 2 | planar reflection | 0.14 |
| MEDIUM | 563,024 | 255 | 1024 | 1.5 | analytic | 0.08 |
| LOW | 563,010 | 241 | 1024 | 1.25 | analytic | off |

Measured on 2026-12-21 with Google Chrome 159 on Qualcomm Adreno X1-45 (D3D11) at 1920x1080: HIGH 59.8 fps / 4,470 ms first frame; MEDIUM 60.18 fps / 4,326 ms; LOW 59.98 fps / 4,209 ms. Full numbers are in `docs/QA.md`.

Deliberate deviation from the initial brief: all tiers share the same authored 279,434-triangle geometry, so there are no geometry LODs; MEDIUM and LOW reduce cost through DPR caps, post-processing, planar reflection and shadow-map size. HIGH draw calls (368) exceed the brief's initial 110 target because the count includes shadow, planar-reflection and post passes; HIGH triangles remain under the 650k target. All controls stay available at every tier.

Start HIGH on desktop, LOW on coarse-pointer/<=700 px. Optional `?quality=high|medium|low` locks a tier. In auto mode, a 16 s warm-up follows first frame; then a 2 s rolling window below 40 fps steps the tier down (8 s cooldown), and 12 s continuously above 55 fps steps it up.

The runtime hero camera is `(0, 3.8, 20.0) -> (0, 5.6, 0)` at FOV 44, chosen after comparing four compositions so the tide pool and its reflection remain visible above the HUD. Blender's `CAM_Nave` reference keeps the original `(0, 3.2, 18.5) -> (0, 6.2, 0)` at FOV 40.

Hotspots are HTML buttons projected from the 3D camera; anchors are overridden in `src/engine/Organ.ts` (`HOTSPOT_OVERRIDES`) to sit on visible features above the bottom panels.

## 6a. Presentation chrome and typecheck split

- Dark is the product default. `public/theme-boot.js` (a classic same-origin script in `<head>`, allowed by `script-src 'self'`) reads `localStorage["antiphon-theme"]` and sets `data-theme` plus `theme-color` before first paint, preventing a flash. The top-right `ThemeToggle` swaps the sun/moon icons and persists the choice. The light theme is cool titanium silver with ink-dark text (`#dfe5ec` / `#16242c`), not a warm cream. The 3D artwork remains the blue-hour scene in both themes.
- Every scrolling surface reveals a thin brass scrollbar thumb only while that pane is hovered or focused (overlay hover-reveal CSS, WebKit and Firefox properties), so classic OS scrollbars do not appear in the product UI.
- `tsconfig.json` typechecks `src/` only. `tsconfig.test.json` typechecks `tests/` and the Vite/Vitest/Playwright config files. `npm run typecheck` runs both; `build` and `build:aa3d` use the production config.
- `public/robots.txt` and `public/sitemap.xml` point to the live origin; `index.html` sets canonical, `og:url`, `og:image` and `twitter:image` to `https://antiphon-psi.vercel.app/`.

## 7. Interaction

| Control | Mouse / touch | Keyboard |
| --- | --- | --- |
| 24-key manual (C3-B4) | click/tap key, hold to sustain | `Z X C V B N M` white lower, `S D G H J` black lower, `Q W E R T Y U` white upper, `2 3 5 6 7` black upper |
| Stop knobs | click/tap | Tab + Enter/Space |
| Bellows | press and hold | hold `Space` (not on a focused button) |
| Sluice | range slider | arrow keys when focused |
| Sump | press and hold | hold `P` (not on a focused button) |
| Antiphon | click/tap | Tab + Enter/Space |
| Mute | click/tap | Tab + Enter/Space |
| Camera presets | click/tap | Tab + Enter/Space |
| Hotspots | click/tap marker | Tab + Enter/Space |
| Close placard | click Close | `Escape` |

Global note/Bellows shortcuts are ignored while an input, slider, dialog or editable element has focus; `Space` on a focused button activates that button. `pointercancel`, pointer/key release, window blur and `visibilitychange` release held inputs. At <=700 px the scene stays full-bleed and 44 px bottom tabs (Keys, Stops & Tide, Music) open sheets containing the full control set.

## 8. AA-3D v2 alignment

- `npm run build:aa3d` builds a self-contained `dist-aa3d/` with `index.html`, no symlinks, total size far below 500 MiB, and no external URLs.
- The app uses only local assets and generated audio, shows without a click, handles resize, opens no native dialog and requests no fullscreen, stays silent until a gesture, and renders live.
- `scripts/aa3d-gate.mjs` starts a local static server, blocks every non-local request, runs Chromium at 1920x1080 with cold launch, and records first-frame time, frame count in the 3-13 s window, max frame gap, canvas luminance at 3 s and 13 s, console/page/request errors, package size, banned-name scans and a WebGPU-disabled run in `docs/qa/aa3d-local-gate.json`.
- **This local gate is not the official AA-3D v2 gate.** No official AA-3D score or pass is claimed unless it was actually run.

## 9. Determinism and tests

- Simulation is deterministic at fixed `dt`; Blender uses seed 1717 and `read_factory_settings(use_empty=True)`.
- Unit tests (Vitest) cover every formula, constant, score event, FSM transition, keymap, and audio voice plan.
- Playwright tests cover load and nonblank canvas, zero console/page/external errors, keyboard notes, audio unlock, all four stops, tide/DROWNED/recovery, the 48 s Antiphon and Great Swell, all camera presets, all four placards, desktop and 390x844 mobile sheets, and overflow.
- `scripts/validate-manifest.mjs` checks the real GLB binary JSON and byte sizes against the manifest and required runtime nodes.
