# Security and privacy

ANTIPHON: The Drowned Organ is a static, client-side 3D experience.

## Data flow

- No backend, database, accounts, cookies, analytics, telemetry or payment processing.
- Nothing the visitor does is transmitted. Key presses, stop settings, wind and tide state live only in browser memory.
- All runtime assets are served from the same origin: HTML, JavaScript, CSS, self-hosted OFL font files, and four GLB files. Web Audio is synthesized locally. There are no outside runtime requests.
- No credentials or API tokens are used by the application and none should ever be committed.

## Attack surface

- The deployment is a static Vite build on Vercel. There is no server-side request handling or user input persisted anywhere.
- `vercel.json` sets a same-origin Content Security Policy, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, a referrer policy, a permissions policy, and HSTS.
- The Blender source and build scripts are development-time assets only. They are not deployed and are not invoked by the web runtime.
- The only interactive elements are local DOM controls and a WebGL2 canvas. No `eval`, `dangerouslySetInnerHTML`, native dialogs, fullscreen requests, camera or microphone access are used.

## Dependencies

Production dependencies are `three` (pinned 0.186.0), `react`, `react-dom` and `zustand`. Development/test dependencies are listed in `package.json` and tracked weekly by Dependabot. `package-lock.json` and `bun.lock` are committed for reproducible installs.

## Reporting

This is a personal portfolio project. If you find a problem, open a GitHub issue at https://github.com/devtechedge/antiphon/issues with reproduction steps. Do not include secrets or personal data in the report.
