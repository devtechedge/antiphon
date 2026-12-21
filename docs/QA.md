# ANTIPHON: The Drowned Organ - Verification and QA Record

All checks below were run on 2026-12-21 in the repository
`C:\Users\Devayan Mandal\Documents\GitHub\antiphon`.
This record lists the commands, raw results and the limits of what was measured.

## 1. Environment

- Windows ARM64, PowerShell 7.
- Native Blender **5.3.1**, build **6dba84d904e6**, at
  `C:\Program Files\Blender Foundation\Blender 5.3\blender.exe`.
  Cycles sees only the Snapdragon X CPU; EEVEE is present.
- Bun **1.4.4** at `C:\Users\Devayan Mandal\.bun\bin\bun.exe`.
- Google Chrome **159.0.8154.113**, WebGL2 via ANGLE on Qualcomm Adreno X1-45
  (D3D11) for the full e2e suite and the AA local gate.
- Playwright bundled Chromium (SwiftShader) for the CI-style software smoke.
- Vercel CLI **60.0.1** through the bundled Electron Node runtime (`v24.22.3`).

Local environment note: launching `node` directly (and the `.bin` shims that call
it) can crash with `0xC0000005` on this machine. Local JavaScript commands were
therefore run through Bun with `run --bun` or by invoking the JS entry point.
GitHub Actions runs the same scripts on Node 22.

## 2. Final verification summary

| Check | Command (from repo root) | Result |
| --- | --- | --- |
| Typecheck | `& 'C:\Users\Devayan Mandal\.bun\bin\bun.exe' run --bun typecheck` | exit 0, `tsc --noEmit` |
| Unit tests | `& 'C:\Users\Devayan Mandal\.bun\bin\bun.exe' run --bun test` | exit 0, **6 files / 120 tests passed** |
| Manifest | `& 'C:\Users\Devayan Mandal\.bun\bin\bun.exe' scripts/validate-manifest.mjs` | exit 0, **PASS** |
| Production build | `& 'C:\Users\Devayan Mandal\.bun\bin\bun.exe' run --bun build` | exit 0, Vite 7.3.8, 77 modules |
| AA delivery build | `& 'C:\Users\Devayan Mandal\.bun\bin\bun.exe' run --bun build:aa3d` | exit 0 |
| Full Playwright e2e | `& 'C:\Users\Devayan Mandal\.bun\bin\bun.exe' node_modules/@playwright/test/cli.js test tests/e2e/antiphon.spec.ts` | exit 0, **8 passed (45.2 s)** |
| CI software smoke | `$env:PW_SOFTWARE='1'; & 'C:\Users\Devayan Mandal\.bun\bin\bun.exe' node_modules/@playwright/test/cli.js test tests/e2e/smoke.spec.ts` | exit 0, **1 passed (2.7 m)** |
| AA local gate | `& 'C:\Users\Devayan Mandal\.bun\bin\bun.exe' scripts/aa3d-gate.mjs` | exit 0, **PASSED (local approximation)** |
| Blender build | `& 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' -b --factory-startup --python-exit-code 1 --python scripts\blender\build_antiphon.py -- --reuse-textures` | `ANTIPHON_BUILD_OK`, 8.23 s |
| Cycles references | `& 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' -b --factory-startup --python-exit-code 1 --python scripts\blender\render_antiphon.py -- --samples 96 --width 1920 --height 1080 --out-dir blender/renders` | 3 files rendered (136.16 s / 129.43 s / 335.64 s) |
| Live production | `Invoke-WebRequest -UseBasicParsing https://antiphon-psi.vercel.app` | HTTP 200, title `ANTIPHON: The Drowned Organ` |
| Live browser check | Playwright against `https://antiphon-psi.vercel.app/?quality=high` | HTTP 200, first frame 5,077 ms, 59.9 fps, 365 calls, 572,430 tris, zero errors or outside requests; evidence in `docs/qa/live-production.json` |
| Dependency audit | `npm audit --omit=dev` | `found 0 vulnerabilities` |

Logs from the final local run are in `docs/qa/`:
`typecheck.log`, `unit.log`, `build.log`, `build-aa3d.log`,
`manifest-validate.log`, `e2e.log`, `aa3d-gate.log` and
`aa3d-local-gate.json`.

## 3. Unit tests: 120 passed

`tests/unit/wind-chest.test.ts` (13 tests): supply/demand formulas, governor,
gain and detune curve, Vitrum dropout, silence threshold, clamps.

`tests/unit/tide-hydraulics.test.ts` (13 tests): tide derivative, awash at 78%,
DROWNED at 94%, hysteresis clear at 86%, auto-close of the sluice, recovery.

`tests/unit/antiphon-score.test.ts` (13 tests): four 12-beat phrases, 48 s total,
31 events, cumulative stop cues, active notes at sampled beats, final beat 48.

`tests/unit/organ-state.test.ts` (38 tests): defaults, FSM priority, DROWNED
override and recovery, Antiphon abort, 48 s timing, Great Swell entry and exit,
one-time `swellsCompleted`, awaiting-swell path, stop restore, rank dropouts,
fixed-step determinism and frame invariants.

`tests/unit/audio.test.ts` (37 tests): harmonic recipes, `computeVoices` rank
transposition, polyphony, Node-safe import and construction, fake-Web-Audio
coverage of unlock, graph, IR, envelopes, mute, dispose and closed context.

`tests/unit/keymap.test.ts` (6 tests): all 24 notes mapped once, `B` = G3,
`P` free for Sump, key-node names and note round trips.

Representative measured simulation facts from the suites:
- Opening the sluice fully from `L=0.45`: awash at about `13.32 s`, DROWNED at
  about `28.275 s` (`L ~= 0.9400018`), effective sluice forced to 0.
- Pumping from DROWNED clears at `L <= 0.86` in about `1.03 s`.
- 12 held notes across 4 stops drops wind below 25 after about `33.75 s`,
  removing Vitrum.
- Default Antiphon: 5,760 steps of 1/120 s = 48 s; ends at `W=100, L~=0.594`,
  enters Great Swell, `swellsCompleted=1`; 720 further steps end it with the
  count still 1.

## 4. Browser end-to-end: 8 passed (45.2 s)

Commands and environment: full suite with Google Chrome 159 on hardware WebGL2
(Adreno X1-45).

1. `loads live, renders a nonblank organ and makes zero errors or outside requests`
   (7.8 s): title/subtitle, loading overlay gone, state ready, canvas nonblank,
   zero console/page/request/outside errors, screenshot `docs/screenshots/01-nave-hero.png`.
2. `manual keyboard sustains notes, unlocks audio, and every stop changes audible state`
   (4.2 s): audio locked before gesture; `Z` holds C3; key mesh gets `is-sounding`;
   audio unlocks; Vitrum and Tonitrus join `activeStops`; Vox leaves; mute toggles on and off.
3. `sluice raises the tide, DROWNED engages, and holding Sump recovers it`
   (4.1 s): real range input sets sluice, tide reaches DROWNED, slider disabled and
   sluice forced to 0, holding Sump clears DROWNED below 86%, screenshot
   `docs/screenshots/05-drowned.png`.
4. `the 48-second Antiphon reaches the Great Swell and returns cleanly` (4.7 s):
   Antiphon button starts the score, 48.3 s enters Great Swell with
   `swellsCompleted=1`, a further 6.2 s ends it and the count stays 1;
   screenshot `docs/screenshots/06-great-swell.png`.
5. `four camera presets move the view and all four hotspots open real placards`
   (11.9 s): Nave/Console/Crown/Tide Crypt presets switch, all four placards open
   and close via Close button or Escape; screenshots `02-console.png`,
   `03-crown.png`, `04-tide-crypt.png`.
6. `shows an honest error screen when WebGL2 is unavailable` (0.62 s): `getContext`
   for WebGL/WebGL2 is stubbed to null before load; the error screen appears with
   "WebGL2 is not available".
7. `theme toggle switches to light and persists across reload` (5.9 s): dark by
   default; the top-right control sets `data-theme=light`, updates `theme-color` to
   `#dfe5ec`, stores `antiphon-theme=light`, survives a reload before first paint
   (checked at DOMContentLoaded), and toggles back to dark; screenshot
   `docs/screenshots/09-light-theme.png`.
8. `mobile 390x844 > keeps every console reachable in tabs with no horizontal overflow`
   (4.7 s): theme toggle visible; document and body scrollWidth fit 390 px; Keys
   sheet plays C4; Stops & Tide sheet shows all four stops, sluice, Bellows and
   Sump; Music sheet shows Antiphon and Mute; screenshot
   `docs/screenshots/07-mobile-keys.png`.

The CI software smoke passes in headless Chromium/SwiftShader at 1280x720 with
`?quality=low`: it checks first frame, a nonblank canvas, keyboard note and audio
unlock with zero console/page errors.

## 5. Local AA-3D v2 gate approximation

Command: `bun scripts/aa3d-gate.mjs` (Chrome 159, hardware WebGL2, 1920x1080).
Report: `docs/qa/aa3d-local-gate.json` (18 checks, all passed).

| Gate condition | Measured result |
| --- | --- |
| `index.html` exists | yes |
| No symlinks | none |
| Package <= 500 MiB | 22.866 MiB in 19 files |
| No AI model, maker or build tool names in shipped text | none |
| No such names in GLB metadata | none |
| First frame <= 30 s | **4,470 ms** (wall from navigation: 4,968 ms) |
| Zero page errors | `[]` |
| Zero console errors | `[]` |
| Zero failed local requests | `[]` |
| Zero outside requests | `[]` |
| >= 100 frames between 3 s and 13 s | **598 frames (59.8 fps)** |
| No pause > 5 s after first frame | **472.5 ms** max rAF gap |
| Frame count rises | 151 -> 749 |
| Running time rises | 2.58 s -> 12.57 s |
| Largest 3D canvas nonblank at 3 s | mean 44.87, stddev 43.12, nonDark 0.675 |
| Largest 3D canvas nonblank at 13 s | mean 45.72, stddev 43.80, nonDark 0.676 |
| Live simulation state present | `idle -> idle` |
| WebGPU-disabled run renders | mean 45.18, stddev 43.41, nonDark 0.677; zero errors |

**This is a local approximation of the published AA-3D v2 rules, not the official
AA-3D v2 gate.** The official environment runs on an NVIDIA L4 and was not run
here. No official score or pass is claimed. The local gate ran on a Qualcomm
Adreno X1-45 GPU.

## 6. Runtime tiers (1920x1080, hardware Chrome)

| Tier | First frame | FPS sample | Draw calls (all passes) | Triangles (all passes) | Max frame gap |
| --- | ---: | ---: | ---: | ---: | ---: |
| HIGH | 4,470 ms (gate) | 59.8 | 368 | 572,846 | 472.5 ms |
| MEDIUM | 4,326 ms | 60.18 | 255 | 563,024 | 469.0 ms |
| LOW | 4,209 ms | 59.98 | 241 | 563,010 | 478.1 ms |

Tier selection: HIGH on desktop, LOW on coarse-pointer or <=700 px; `?quality=high|medium|low`
locks a tier. Tiers differ in DPR cap (2 / 1.5 / 1.25), bloom (0.14 / 0.08 / off),
planar reflection (HIGH only) and shadow map (2048 / 1024 / 1024). All tiers
keep every control.

## 7. Blender asset verification

Command and build result (existing baked textures reused):

```
ANTIPHON_BUILD_OK {"triangles": 279434, "glbBytes": 22395180, "blendBytes": 2301625, "buildSeconds": 8.23}
```

Manifest validation output:
```
[validate-manifest] cavern: bytes=7960852 triangles=135126 nodes=2 materials=4 generator="ANTIPHON procedural asset pipeline"
[validate-manifest] organ: bytes=7641720 triangles=100360 nodes=39 materials=13 generator="ANTIPHON procedural asset pipeline"
[validate-manifest] tideworks: bytes=3050552 triangles=7760 nodes=10 materials=7 generator="ANTIPHON procedural asset pipeline"
[validate-manifest] props: bytes=3742056 triangles=36188 nodes=11 materials=8 generator="ANTIPHON procedural asset pipeline"
[validate-manifest] PASS: 4 GLBs, 22395180 bytes, 279434 triangles, anchors unda=24 vox=24 vitrum=24 tonitrus=4
```

Editable source: `blender/antiphon.blend` (2,301,625 bytes). Full rebuild script:
`scripts/blender/build_antiphon.py`. Reference script:
`scripts/blender/render_antiphon.py`.

Offline Cycles reference plates (1920x1080, 96 samples, denoised, CPU):

| File | Seconds | Bytes |
| --- | ---: | ---: |
| `blender/renders/01-nave-hero.png` | 136.16 | 3,064,904 |
| `blender/renders/02-console-detail.png` | 129.43 | 2,974,407 |
| `blender/renders/03-tide-crypt.png` | 335.64 | 2,559,857 |

The reference plates are never requested by the web runtime.
Detailed bake/export notes are in `blender/PIPELINE_NOTES.md`.

## 8. Visual QA artifacts

Screenshots in `docs/screenshots/` were captured by the real end-to-end suite
against the production build and inspected with the image reader:

- `01-nave-hero.png` (1920x1080): full organ in the chapel, moonbeam, starry
  oculus, reflective water band, engraved HUD.
- `02-console.png`: close view of the manuals, gauges, parchment score, pipes
  and warm candle glow.
- `03-crown.png`: close-up of the pipe crown and oculus.
- `04-tide-crypt.png`: tide works through the grille with water reflection,
  sluice wheel, candles and barnacled stone.
- `05-drowned.png`: DROWNED state at 95% tide with the recovery hint.
- `06-great-swell.png`: Great Swell with all ranks glowing and the final chord held.
- `07-mobile-keys.png` (390x844): mobile title, camera row, tabs and Keys sheet.
- `08-live-production.png`: first frame captured from the live Vercel production URL.
- `social-preview.png` (1280x640, 455,574 bytes): social card, byte-identical to
  `public/og-image.png`.

The visual decisions, defects and fixes are logged with measurements in
`docs/qa/iteration-log.md`.

## 9. Deviations and known limitations

1. **AA-3D v2**: the local gate is an approximation only; it ran on Adreno X1-45,
   not an NVIDIA L4. No official AA-3D score or pass is claimed.
2. **Draw-call budget**: HIGH measured 368 draw calls (all passes: planar
   reflection, one shadow pass, main pass and post), above the 110-call figure in
   the initial brief. Triangles (572,846) are within the 650k figure. The draw-call
   budget was revised after measurement; MEDIUM/LOW measure 255/241 calls.
3. **No geometry LODs**: all tiers render the same 279,434-triangle source
   geometry. Tiers reduce DPR, bloom, reflection and shadow resolution, so MEDIUM
   and LOW measured about 563k triangles including the shadow pass, above the
   brief's 350k/200k tier figures.
4. **Hero camera**: runtime Nave is `(0, 3.8, 20.0) -> (0, 5.6, 0)`, FOV 44,
   instead of the brief's `(0, 3.2, 18.5) -> (0, 6.2, 0)`, FOV 40, so the tide
   pool and reflection are visible above the HUD. `CAM_Nave` in the offline
   Cycles reference keeps the original values.
5. **Baked map resolution**: baked textures top out at 1024 px for hero
   surfaces and 512 px for secondary surfaces, rather than the brief's 2048 px
   hero target. Textures are embedded as WebP quality 88 to stay under the 40 MB
   GLB budget.
6. **DROWNED audio**: `TideHydraulics` computes `lowPassHz=700` and
   `undaGain=0.45`; `OrganState` releases all notes while DROWNED, so the browser
   audio is silent until the tide is cleared rather than leaving a 45% Unda bed
   under the filter. The filter and gain are implemented and tested on the pure
   audio path; the runtime uses the release-notes rule.
7. **Software WebGL**: the full suite and gate are hardware-Chrome runs.
   CI runs a reduced smoke test on SwiftShader because a single high-quality
   software load took 3.6 minutes.
8. **GitHub social preview upload** has no API; the image is committed at
   `docs/screenshots/social-preview.png` for manual upload in repository Settings.
   The deployed site serves the byte-identical `public/og-image.png`.

## 10. Publication

- Repository: https://github.com/devtechedge/antiphon
- Live production: https://antiphon-psi.vercel.app (HTTP 200 verified on
  2026-12-21; security headers present).
- Live browser check (`docs/qa/live-production.json`, 2026-12-21T17:32:29Z):
  HTTP 200, title `ANTIPHON: The Drowned Organ`, first frame 5,077 ms,
  59.9 fps, 365 draw calls, 572,430 triangles, canvas mean 44.83 / stddev 43.06,
  zero console errors, zero page errors, zero failed requests, zero outside
  requests.
- Vercel project `devtechedge1/antiphon`; `ssoProtection` cleared,
  `gitProviderOptions.createDeployments` enabled, Node 22.x set.
  The production alias `antiphon-psi.vercel.app` was confirmed to serve the
  final hashed assets `index-oo2E9jaE.js` and `index-U8EcnJPD.css`, plus
  `/theme-boot.js`, `/robots.txt`, `/sitemap.xml` and the byte-identical
  `/og-image.png` (455,574 bytes, SHA-256
  `6de77cae0f3624b051552aadcf8103596550bca55c91b08391f08758e41305e7`).
- CI: `.github/workflows/ci.yml` (GitHub Actions, Node 22, npm ci, manifest,
  typecheck, unit, build, build:aa3d, Playwright software-WebGL smoke).
  Runs on `main` completed **success**: `50847369208` on
  `2e46618ea57092c73a97964de580f2bac4c1902a` (2m02s), `50848185605` on
  `8121c71962c0789c486c6cea2ff922b42e0bc652` (2m55s), and final
  `50858290772` on `f4525cb3708129fc067ceebdfd8631f3b5089351` (2m52s).
  Every step passed, including the software-WebGL Playwright smoke.
- Vercel production read-back after the final deployment: target
  `antiphon-i4ymwt7gz-devtechedge1.vercel.app` is READY, aliases include
  `antiphon-psi.vercel.app`, the deployment metadata reports commit
  `f4525cb3708129fc067ceebdfd8631f3b5089351`, `ssoProtection` is null,
  `gitProviderOptions.createDeployments` is `enabled`, and Node is `22.x`.
