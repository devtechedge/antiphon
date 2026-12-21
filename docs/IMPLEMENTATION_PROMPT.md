# ANTIPHON: The Drowned Organ

Build this flagship 3D experience at maximum reasoning effort. Inspect renders and browser output visually, fix what you see, and report only measured results.

## 1. Concept

**ANTIPHON** is a live photoreal 3D experience in the half-drowned sea-cave chapel of Saint Aegir at blue hour. Its protagonist is a 12.5 m pipe organ; the visitor is the Tide Organist, playing the manual, drawing stops and governing the tide that winds it. It sings on ocean air, sags when the wind chest empties and drowns when the crypt floods: listen -> play -> flood -> pump clear -> Antiphon -> Great Swell. Every paused 1920x1080 frame must read as a film still.

Art direction: abyss `#07131A`, wet basalt `#1B252C`, limestone `#B8A27A`, old brass `#C99A4B`, verdigris `#3F7F6E`, candle `#F2B66A`, moonlight `#A9CDE0`, glow `#54E6C4`, oxblood `#6E1E24`, parchment `#EDE2C8`. Self-host OFL Cormorant Garamond and IBM Plex Mono; UI as engraved brass plates. Original concept: no portfolio reuse or AA-3D task copy.

## 2. Scene composition

Runtime/glTF space: meters, +Y up, +Z toward viewer; author in Blender's native Z-up and export +Y up. Origin: low-tide pool surface. Cavern 32 x 28 x 20 m. Organ case centre `(0,1.2,0)`, 9.6 m wide, 3.2 m deep, crown `y=13.0`; plinth top `y=1.2`, front `z=4.2`; tide pool `z=5..18`, water `y=0.0..1.6`; broken 8.4 m rose oculus at `(-3.5,16.5,-4.5)` opening to sea.

- **76 pipes**: Unda 8' Principal, 24 tin pipes 1.7-11.8 m; Vox Maris 8' Flute, 24 stoppered pipes behind; Vitrum 4' Glass, 24 glass pipes in a front arc 2.4-5.5 m; Tonitrus 16' Pedal Reed, four copper pipes flanking. Carved blackened-oak case, trefoil crest, brass rosettes, gilded finials.
- **Console**: 24-key manual (C3-B4), ivory/ebony keys, four stop knobs, parchment score, wind/tide gauges, oak bench.
- **Tide crypt** behind a brass grille: three wedge bellows, 12-paddle bronze turbine, iron sluice gate with handwheel, brass sump pump.
- **Chapel**: wet basalt, limestone arch ribs, salt-crusted steps, barnacle tide line, kelp, dripping roof, beeswax/red-glass candles, parchment, rope, seven floating brass floats.

Hero camera `(position)->(target)`: `(0,3.2,18.5)->(0,6.2,0)`, FOV 40 degrees; organ fills the frame with broken reflections. Lighting: 7000 K moon key through the oculus, 2200 K candle practicals, teal pool underlight, emissive pipe mouths and glass rank; ACES exposure 1.0, 2048 shadows on HIGH.

## 3. Blender production and asset pipeline

Use existing `C:\Program Files\Blender Foundation\Blender 5.3\blender.exe` (verified 5.3.1, build 6dba84d904e6, Windows ARM64); never reinstall. Re-probe and record version, engines, Cycles devices, Geometry Nodes and glTF exporter. Cycles sees only the Snapdragon X CPU here: bake and render references on CPU; EEVEE is available for look-dev. Never claim GPU path tracing.

Write `scripts/blender/build_antiphon.py`: deterministic rebuild from `bpy.ops.wm.read_factory_settings(use_empty=True)`, seed 1717, using `bpy`, `bmesh`, curves, modifiers and Geometry Nodes (`GN_RivetRows`, `GN_BarnacleScatter`, `GN_PipeMouths`). Named pivots: `ENV_*`, `ORG_*` (case, pipe ranks, console, keys C3..B4), `STOP_*`, `GAUGE_*`, `MECH_*` (shutters, bellows A/B/C, turbine, sluice, sump), `ROTOR_Turbine`, `WHEEL_Sluice`, `LIT_Candles`, `PROP_*`. Add real detail: pipe lips, tuning collars, carved mouldings, rivets, barnacles, wax drips, rope strands.

Use Principled BSDF for oak, brass, copper, tin, glass, ivory, leather, stone, wax, parchment, barnacle and kelp. Unwrap deliberately; hero ~1024 px/m, secondary ~512. Bake Base Color (sRGB), OpenGL Normal (+Y) and ORM (R=AO, G=Roughness, B=Metallic) in Cycles: 2048 px hero organ/stone, 1024 px props; embed PNG, total GLB payload <=40 MB.

Export `public/assets/{cavern,organ,tideworks,props}.glb` with `export_apply=True`, names and pivots preserved, plus `blender/manifest.json` listing nodes, materials, triangles, extensions, pipe-mouth anchors and hotspots; test it. Render three 1920x1080 Cycles CPU references (96-128 samples, denoised) to `blender/renders/01-nave-hero.png`, `02-console-detail.png`, `03-tide-crypt.png`; record real timings and label them OFFLINE CYCLES REFERENCES, never runtime content. Check in editable `blender/antiphon.blend`.

## 4. Runtime architecture

Use Vite, React 19, strict TypeScript, Three.js pinned `0.186.0`, Zustand for UI state. Use `THREE.WebGLRenderer` (WebGL2) only: static, offline-capable; no backend, accounts, analytics or outside requests; local fonts, models, textures; Web Audio sound. AA-3D v2 formally specifies three.js 0.186.0 with WebGLRenderer or WebGPURenderer. Static Vite deploys to Vercel/mobile; Blender stays the path-traced author, and live rendering approximates it with baked maps, IBL, shadows, fog and post.

Simulate at fixed 120 Hz with interpolation. Keep pure logic in renderer-free `WindChest`, `TideHydraulics`, `OrganState`, `AntiphonScore` classes. Expose `window.__SCENE_STATE__` every frame: `frame`, `t` (seconds since first frame), `ready`, `state`, `wind`, `tide`, `sluice`, `pumping`, `bellows`, `activeNotes`, `activeStops`, `drowned`, `antiphonBeat`, `swellsCompleted`, `quality`. No rigid-body engine is needed; use shader water with planar reflection at HIGH and analytic ripples below.

## 5. Simulation, animation, behaviour and audio

**Defaults/clamps**: `W=72`, `L=0.45`, `sluice=0`, `pump=0`, Vox+Unda on, Nave camera, quality auto (HIGH desktop), unmuted; clamp `W` 0..100 and `L` 0..1. `t` = seconds since first frame; `antiphonBeat` = beats since Antiphon start. Key/pointer release, `pointercancel`, blur and `visibilitychange` clear held inputs.

**Wind**: Supply `5.5*clamp(1-((L-0.68)/0.68)^2,0.15,1)` + `14` while Bellows held; leak `0.35`; sounding demand `0.35+0.45*notes+0.25*max(0,ranks-1)`; `net=supply-demand`. Governor throttles turbine at W>=96. Below W=25: gain `0.25+0.75*W/25`, detune `-50*(1-W/25)` cents, Vitrum drops out; at W<=2 release all notes and go silent.

**Tide**: `dL/dt = 0.060*sluice*(1-L)+0.003-0.090*pump*L`; slider sets sluice 0-1; holding Sump sets pump=1. At L>=0.78 show "bass pipes awash" and drop Tonitrus. At L>=0.94 enter DROWNED: set sluice to 0, master low-pass 700 Hz, Unda 45% gain, dim glass rank, prompt to pump clear; clear at L<=0.86 (hysteresis).

**Ranks**: Vox 8' and Unda 8' at written pitch; Vitrum 4' at +12 semitones; Tonitrus 16' at lowest held note -12 semitones (pedal D2 in the finale), only when enabled and L<0.78. Dropped ranks are silent, excluded from `ranks`, and return automatically; `activeStops` lists audible stops.

**FSM**: priority `error > loading > drowned > greatSwell > antiphon > playing > listening > idle`. `loading->idle` on first frame; `idle->listening` on input; `listening<->playing` with notes held/released. `antiphon` starts at beat 0, locks stop knobs, auto-plays stops and keys, restores visitor stops on exit. DROWNED overrides playable states at L>=0.94, releases notes and suspends Antiphon; clearing at L<=0.86 returns to idle. `greatSwell` lasts 6 s, returns to listening and increments `swellsCompleted` once. `error` shows the WebGL2/asset failure. If Antiphon ends with W<50 or L>0.85, show why and set `awaitingSwell`, auto-entering GREAT SWELL when both hold. Governor closes swell shutters toward 25% at low wind, opens at high wind. Animate bellows, turbine, shutters (0-55 degrees), keys, pipe-mouth glow, pressure needle, water/reflections, candles, moonbeam dust, kelp, floats and drip rings.

**Antiphon**: 48 s at 60 BPM, four 12-beat phrases. Relative to Antiphon start: Phrase 1 (Vox): D3(2) F3(1) A3(2) D4(3) A3(2) F3(2). Phrase 2 (Vox+Unda): C4(2) A3(1) F3(2) D3(3) E3(2) G3(2). Phrase 3 (+Vitrum): D3(1) A3(1) D4(1) F4(2) E4(1) C4(2) D4(2) A3(2). Phrase 4 (all ranks, Tonitrus D2): three chords, four beats each: D3+A3+D4+F4; A3+D4+F4; D3+A3+D4+F4. Release at beat 48. If W>=50 and L<=0.85, enter GREAT SWELL for 6 s: all stops on, swell 100%, moonbeam 1.6x, final chord sustained, `swellsCompleted++`.

**Audio**: `AudioContext` only after first pointer/key gesture; voices -> master gain -> generated 2.8 s convolution reverb -> compressor. Distinct `PeriodicWave` recipe per rank (warm flute, bright principal, glassy partials, low reed); 40 ms attack, 250 ms release, noise chiff, A4=440; polyphony 8, oldest dropped; Mute sets master gain 0.

## 6. Interaction, cameras and UI

All controls work via mouse, keyboard and touch:

- **Manual**: click/tap keys, or press `Z X C V B N M` (lower white), `S D G H J` (lower black), `Q W E R T Y U` (upper white), `2 3 5 6 7` (upper black); notes sustain while held.
- **Four stop knobs**: toggle Vox Maris, Unda, Vitrum, Tonitrus; Vox+Unda start on; each changes audio, visible pipes and wind demand.
- **Hold Bellows** (button or `Space`) adds wind. **Sluice** slider raises tide. **Hold Sump** (button or `P`) drains it. Gauges, turbine and water respond.
- **Antiphon** starts/stops the score; **Mute** toggles audio.
- **Cameras**: four presets (Nave, Console, Crown, Tide Crypt) plus damped orbit, wheel/pinch zoom, clamped pan; 1.2 s eased transitions.
- **Hotspots** at console, Vitrum rank, turbine and oculus open an engraved placard with real text and Close; `Escape` closes it.

Global note/Bellows shortcuts are ignored while a button, slider or placard has focus; `Space` activates a focused button; arrows adjust focused sliders/stops; `Escape` closes placards. Desktop UI: title top-left; stop bank bottom-left; keyboard and Antiphon/Mute bottom-centre; gauges, sluice, Bellows, Sump and cameras bottom-right. At <=700 px keep the scene full-bleed and use 44 px bottom tabs (Keys, Stops/Tide, Music) opening sheets with all controls; 44 px minimum targets, no horizontal overflow. Full-screen loading screen with real GLB/font progress; honest WebGL2/asset error state. Show without a click; stay silent until a gesture.

## 7. AA-3D v2 delivery

`npm run build:aa3d` produces self-contained `dist-aa3d/` (`index.html`, no symlinks, total <=500 MiB, no external URLs). AA's rule is <=500 MiB excluding unchanged bundled libraries; this build bundles three.js and no Rapier, so measure the whole folder. Page rules: show without a click; first frame <=30 s at 1920x1080 on an NVIDIA L4 with cold shader cache; zero page/console/request errors and no outside requests; all shaders compile and link; >=100 frames between 3-13 s after first frame, no pause >5 s; largest 3D canvas nonblank at 3 and 13 s; rising frame count and running time; resize handled; no native alert/confirm/prompt or Fullscreen API request (in-page overlays allowed); no AI model, maker or build tool named in authored text or file names inside `dist-aa3d/` (third-party licence comments excluded); live rendering only; WebGPU unused. `scripts/aa3d-gate.mjs` (Playwright) checks these offline with non-local requests blocked plus a WebGPU-disabled run, and writes `docs/qa/aa3d-local-gate.json`; call it a local approximation, never the official gate, and never claim the official gate passed unless it ran.

## 8. Repository, deployment and milestones

Create public repo `devtechedge/antiphon` (404 on 2026-12-21; recheck), MIT. README: concept, verified production URL, screenshots, controls, architecture, Blender rebuild, provenance/licences, real QA metrics, honest AA-3D status. Make 55+ granular conventional commits; never squash. CI on Node 22 (install, typecheck, unit, build, build:aa3d, Playwright smoke) green on final SHA. Deploy via the connected Vercel account, verify the production alias returns HTTP 200 with correct title/assets, and use that URL in README. Never commit secrets or touch unrelated repos. Add 1280x640 `docs/screenshots/social-preview.png` from the hero (<1 MB), byte-identical to `public/og-image.png`.

Milestones (each exits only when its browser test and 1920x1080 screenshot pass): **M0** Blender probe, `docs/ART_DIRECTION.md`, repo-name availability check. **M1** cavern, organ massing, first Cycles hero. **M2** assemblies, GN detail, bakes, GLBs, manifest, three Cycles references. **M3** runtime shell, loader, lights, water, cameras, loading screen, `__SCENE_STATE__`. **M4** keys, stops, pipes, wind, swell, gauges, audio. **M5** tide, bellows, turbine, sluice, sump, DROWNED, FSM, Antiphon, Great Swell. **M6** placards, focus, mobile sheets, accessibility, errors. **M7** visual QA, tiers, local AA gate. **M8** docs, CI, release v1.0.0, production verification.

## 9. Acceptance criteria and QA

1. The 1920x1080 hero frame unmistakably shows the organ, cavern, moonbeam, reflections and warm/cool lighting, with no placeholders, flat colours, missing textures or unlit regions; compare with `01-nave-hero.png` and record deltas.
2. Every control in section 6 works on pointer, keyboard and touch: stops change pixels and timbre, sluice raises water, DROWNED changes sound and glass rank, Antiphon lasts 48 s and triggers the Great Swell when conditions hold.
3. Unit tests cover wind/tide ODEs and clamps, defaults, DROWNED hysteresis, rank mapping/dropouts, keymap uniqueness (`B`=G3, `P`=Sump), stop mix, 48 s Antiphon timing, FSM priority/resets and Great Swell conditions. Playwright covers offline load, zero errors/external requests, nonblank canvas, keyboard note, stops, tide, DROWNED recovery, Antiphon, cameras, placards, resize, 390 px sheets and a WebGPU-disabled run.
4. Performance/quality tiers (triangles/draw calls/shadow map/DPR): HIGH 650k/110/2048/2; MEDIUM 350k/80/1024/1.5; LOW 200k/55/1024/1.25, simplified water, no bloom. Start HIGH desktop, LOW coarse-pointer/<=700 px; measure `renderer.info.render` after the final pass with `autoReset=false` and `renderer.info.reset()` at frame start. After 16 s warm-up, step down HIGH->MEDIUM->LOW on a 2 s window below 40 fps (8 s cooldown), up after 12 s above 55 fps; `?quality=` disables auto. Never remove or disable controls at lower tiers.
5. `npm run typecheck`, `npm run test`, `npm run test:e2e`, `npm run build:aa3d` exit 0; `docs/qa/aa3d-local-gate.json` records first-frame time, frames in 3-13 s, max gap, canvas luminance at 3/13 s, errors, package size.
6. Section 8 deliverables are committed and reproducible. Fresh fetch of the live Vercel URL returns HTTP 200; CI green on final SHA; 55+ commits; no secrets; unrelated repos untouched.

QA is iterative: after each milestone capture and inspect 1920x1080/390x844 screenshots, log defects and fixes in `docs/qa/iteration-log.md`, then re-capture. Never declare success from a passing build; report exact commands, timings, frames, draw calls, triangles, URLs and remaining limitations.
