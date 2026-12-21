# ANTIPHON visual and functional iteration log

All observations below came from opening the real app or rendering real files; nothing here is inferred from compilation alone. Local hardware: native Blender 5.3.1 on Snapdragon X CPU; Google Chrome 159 on Qualcomm Adreno X1-45 via ANGLE/D3D11 at 1920x1080.

## 00 - Research and concept lock

- Fetched the live AA-3D v2 evaluation, methodology and Explorer pages. Parsed all 15 public task titles and one-sentence briefs from the Explorer JSON.
- Captured and viewed first frames of Rainforest · Sunshower, Colosseum · Rome and Riptide pinball; read the Rainforest and Colosseum `assets/main.js` entries.
- Audited 86 public GitHub repositories for `devtechedge` and read README intros of the 15 closest 3D/visual repos.
- Chose ANTIPHON: The Drowned Organ: a tide-powered 12.5 m pipe organ in a half-drowned sea-cave chapel. Combined native Blender authoring with a Three.js 0.186.0 WebGL runtime so the result can also follow the AA-3D v2 runtime contract.

## 01 - Blender build: first real failures and the 64.75 MB export

- First headless build stopped in `antiphon_gn.add_gn_modifier` with `TypeError: bpy_struct[key] = val: id properties not supported for this type`. Blender 5.3 exposes Geometry Nodes modifier inputs as `mod.properties.inputs.<socket identifier>.value`; patched `antiphon_gn.py` to set them there and the build proceeded.
- First complete build: 279,434 triangles, `.blend` 2.30 MB, but four GLBs totalled **67,894,132 bytes (64.75 MB)**: cavern 14,261,552; organ 25,320,540; tideworks 14,985,216; props 13,326,824. That broke the 40 MB budget because PNG textures were embedded separately in each GLB.
- Fix: `export_image_format="WEBP"`, `export_image_quality=88`; post-export sanitisation still rewrites `asset.generator` to `ANTIPHON procedural asset pipeline`. Rebuild result: **22,395,180 bytes (21.358 MB)** in **8.23 s** with the already-baked textures. Manifest validation passes.

## 02 - Cycles reference previews and final plates

- First 800x450, 12-sample previews: nave 4.98 s, console 5.38 s, crypt 4.55 s. Nave and console read clearly. The crypt preview was almost black, with only the sluice wheel faintly visible.
- Fix: added `LIGHT_CryptFill`, a 55 W warm area light at `(0, 1.8, 5.9)` aimed into the tide crypt. Crypt preview re-rendered in 4.80 s and showed the barnacled stone, grille and wheel.
- Final 1920x1080, 96-sample Cycles CPU references with denoising: nave **136.16 s**, console **129.43 s**, crypt **335.64 s**. Files: `blender/renders/01-nave-hero.png`, `02-console-detail.png`, `03-tide-crypt.png`. These are explicitly labelled offline references and are never loaded by the runtime.

## 03 - First live render: what was wrong

First browser capture showed:

- A large white/gold bloom blowout at the top centre of the pipes.
- The cavern was nearly black; only the organ and glass rank read.
- Dust particles were enormous, like soft snowballs, obscuring the instrument.
- Hotspot markers (`+` buttons) appeared on top of the bottom control panels rather than on the scene.
- The glass rank was a bright mint wall that dominated the palette.

Fixes made in code and re-verified by capture:

- Reduced `crownRim` 18 -> 2.2, `warmKey` 70 -> 32, bloom strength 0.30 -> 0.14 (threshold 0.84 -> 0.90, radius 0.62 -> 0.55), hemisphere 0.55 -> 0.9, environment 0.52 -> 0.62, exposure 1.06 -> 1.12; added a cool 0.55 fill from the camera side.
- Dust point size factor 190 -> 48 and size range 1.4-4.2 -> 0.9-3.1; star density and brightness reduced.
- Glass material tinted `#a8c9c0`; rank emissive targets lowered (sounding 0.45, idle 0.11, Great Swell 0.8).
- Hotspot layer z-index moved below the HUD panels and markers reduced from 34 px to 28 px; anchors overridden to visible features above the panels.

## 04 - Camera composition comparison

Captured four candidate hero camera poses and compared the images:

- A: `(0, 3.2, 18.5) -> (0, 6.2, 0)`, FOV 40. Organ filled the frame but the tide pool and reflections were behind the HUD.
- B: `(0, 4.2, 22.0) -> (0, 5.2, 0)`, FOV 42. Water visible; organ slightly smaller.
- C: `(0, 5.0, 21.0) -> (0, 4.8, 0)`, FOV 44. More water, organ too small.
- D: `(0, 3.8, 20.0) -> (0, 5.6, 0)`, FOV 44. Chosen: full organ, oculus, water band and reflections all visible above the controls.

The offline Blender `CAM_Nave` keeps the brief's original camera `(0, 3.2, 18.5) -> (0, 6.2, 0)`, FOV 40, and is noted as a deliberate difference.

## 05 - First-frame stall, composer blackout and shadow passes

- First live run showed `waterMs = 4,758 ms` on frame 1 (shader/texture warm-up during the first planar reflection) and a 5.1 s gap before frame 2. Fix: render one reflection pass, one postprocessed frame and two `gl.finish()` calls during the loading veil before the tracked first frame. Afterward the first frame was 8.76-9.13 s and the largest post-first-frame gap was 0.72 s (gate run), 0.42 s in another run.
- Next, moving the shadow refresh after the reflection made the postprocessed frame lose almost all opaque geometry (only sky and glass remained), while direct rendering (`usePost=false`) was correct. Isolated live by toggling reflection, shadow auto-update and post one at a time. Fix: `shadowMap.autoUpdate = false`, set `shadowMap.needsUpdate = true` once before the reflection pass, then let the main pass reuse the map. Final HIGH measurement: **368 draw calls**, **572,846 triangles**, **52.6 fps**, **8,758 ms** first frame, **724.3 ms** max frame gap.
- Measured tier numbers (after final build): HIGH 52.6 fps / 368 calls / 572,846 tris; MEDIUM 52.72 fps / 255 calls / 563,024 tris; LOW 47.99 fps / 241 calls / 563,010 tris.

## 06 - Mobile layout repair

The first 390x844 capture had the camera buttons overlapping the `ANTIPHON` title, the hint line colliding with the top chrome, and white keys narrower than a comfortable touch target.

Fixes: camera dock moved to a second row at `top: 82px`, hint moved to `top: 128px`, title reduced to 32 px, mobile manual given a 632 px scrollable track so white keys are about 44 px wide, and a Close button added to the sheet. Re-ran the 390x844 Playwright test: one passed in 10.9 s, zero horizontal overflow, all tabs and controls reachable. Screenshot: `docs/screenshots/07-mobile-keys.png`.

## 07 - End-to-end failures and fixes

- First full e2e run: 5 passed, 1 failed. The sluice test set `input.value` and dispatched `change`; React's value tracker ignored it, so `__SCENE_STATE__.sluice` stayed 0. This was a test-harness fault, not an app fault; fixed the test to use the native `HTMLInputElement.prototype.value` setter before dispatching input/change. The test then passed in 13.1 s.
- Added a seventh e2e case that stubs `HTMLCanvasElement.prototype.getContext` for WebGL/WebGL2 and verifies the honest "WebGL2 is not available" error screen, plus a mute-toggle assertion in the keyboard test.
- Final full e2e run: **7 passed (29.0 s)** on hardware Chrome.
- CI software WebGL run: a single `smoke.spec.ts` at 1280x720, `?quality=low` passed in **2.7 min** on Chromium SwiftShader. The full 7-test suite and the high-quality AA gate are intentionally not run on software WebGL in CI because a single high-quality software load alone took 3.6 min.

## 08 - Social preview

- First cover crop at y=60..1020 cut the top of the `ANTIPHON` title.
- Second attempt (y=0..960, 256-colour quantised) was **457,555 bytes**, 1280x640, and kept the title, organ and upper controls; the bottom 120 px fades to near-black to hide the cut controls. Copied byte-for-byte to `docs/screenshots/social-preview.png` and `public/og-image.png`.

## 09 - Local AA-3D gate

Final run on 2026-12-21 with Google Chrome 159.0.8154.113 (hardware Adreno X1-45):

- 22.858 MiB in 16 files, no symlinks, no banned names in shipped text or GLB metadata.
- First frame 8,758 ms; 526 frames between 3 s and 13 s (52.6 fps); max rAF gap 724.3 ms.
- Canvas nonblank at 3 s (mean 44.61, stddev 43.17) and 13 s (mean 44.85, stddev 43.31).
- Zero page errors, console errors, failed requests or outside requests.
- WebGPU-disabled run rendered (mean 45.11, stddev 43.97) with zero errors.
- All checks passed. This is a local approximation of the published rules, **not the official AA-3D v2 gate**, and no official score is claimed.

## 10 - Phase A and Phase B presentation audit

Audit of the live repository against `github-repo-presentation` Revision 15:

- Phase A already present: public repo, MIT licence at root, branded SVG favicon, 335-character About description, homepage set to the production alias, 12 topics, README with Live Demo badge/URL, five screenshots, honest client-side status note, release `v1.0.0`, Vercel production alias READY and returning HTTP 200, 60 granular commits, no `antiphon-vercel` twin.
- Phase B already present: lockfiles, root `SECURITY.md`, `ci.yml` running manifest validation, typecheck, unit tests, build, AA delivery build and Playwright smoke on Node 22, CI badge, Dependabot for npm and Actions, CSP/security headers and immutable caching for hashed assets in `vercel.json`, Vercel `ssoProtection: null` and git deployments enabled.
- Gaps found and fixed in this pass:
- Added `public/theme-boot.js` (classic same-origin script, runs before paint, reads `localStorage["antiphon-theme"]`, default dark, updates `data-theme` and `theme-color`).
  - Added top-right `ThemeToggle` (sun in dark mode, moon in light mode, 40 px hit target, 300 ms cross-fade), persisted to `localStorage`, and a complete cool titanium-silver light token override (`#dfe5ec` / `#16242c`). Screenshot `09-light-theme.png` was inspected; the first light-theme capture clipped the `N` of `ANTIPHON` because the title plate was narrower than the 68 px word, so the plate was widened and the test recaptured it.
  - Added global overlay hover-reveal scrollbars (WebKit + Firefox properties) that stay transparent until the pane is hovered or focused.
  - Added `public/robots.txt`, `public/sitemap.xml`, and canonical / `og:url` / absolute `og:image` and `twitter:image` URLs pointing at `https://antiphon-psi.vercel.app/`.
  - Added the explicit Tech Stack table to the README.
  - Expanded `SECURITY.md` with explicit auth, authorization, XSS, injection, CORS, secrets, payments and dependency-audit positions.
  - Split typechecking: `tsconfig.json` now covers `src/` only; `tsconfig.test.json` covers `tests/` and the Vite/Vitest/Playwright configs; `npm run typecheck` runs both; `build` and `build:aa3d` use the production config.
  - Switched Playwright `baseURL` and the local static server to `http://localhost:4173`.
- Re-run results after the changes:
  - `bun run --bun typecheck`: exit 0 (both configs).
  - `bun run --bun test`: 6 files, 120 tests passed.
  - `bun run --bun build`: exit 0, Vite 7.3.8, 77 modules.
  - `bun node_modules/@playwright/test/cli.js test tests/e2e/antiphon.spec.ts`: **8 passed (45.2 s)**.
  - `bun scripts/aa3d-gate.mjs`: **PASSED**, 18/18 checks; first frame 4,470 ms, 598 frames in 3-13 s (59.8 fps), max rAF gap 472.5 ms, 368 draw calls, 572,846 triangles, package 22.866 MiB in 19 files, zero errors/outside requests, WebGPU-disabled run renders.
  - `npm audit` and `npm audit --omit=dev`: `found 0 vulnerabilities`.
- Regenerated the social preview from the final hero screenshot (now includes the top-right theme toggle): 1280x640, 455,574 bytes, SHA-256 `6de77cae0f3624b051552aadcf8103596550bca55c91b08391f08758e41305e7`, byte-identical at `docs/screenshots/social-preview.png` and `public/og-image.png`.
- Live post-deploy verification is recorded in `docs/QA.md` section 10 and `docs/qa/live-production.json`.
