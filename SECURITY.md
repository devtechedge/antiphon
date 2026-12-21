# Security, privacy and threat model

ANTIPHON: The Drowned Organ is a static, client-side 3D experience.
There is no application server, database, login, payment flow or user content.
This file states what is actually present so the surface can be judged honestly.

## Data flow

- No backend, database, accounts, cookies, analytics, telemetry or payment processing.
- Nothing the visitor does leaves the browser. Key presses, stop settings, wind, tide and Antiphon state live only in browser memory.
- Every runtime asset is same-origin: HTML, JavaScript, CSS, self-hosted OFL font files, SVG favicon, social image, and four GLB files under `/assets/`. Audio is synthesized locally with the Web Audio API.
- No credentials or API tokens are used by the application, and none should ever be committed.

## Threat model and controls

| Area | State in ANTIPHON | Control / evidence |
| --- | --- | --- |
| Authentication | None by design | No login, sessions, passwords, cookies, JWTs or OAuth. There is nothing to authenticate to. |
| Authorization | None by design | No server-side actions or protected resources. Every visitor gets the same static page and local simulation. |
| XSS | No user-supplied HTML is rendered | React 19 escapes rendered text. No `dangerouslySetInnerHTML`, `innerHTML`, `eval` or `new Function`. The theme boot script accepts only the literal strings `light` and `dark` from `localStorage`. CSP is `default-src 'self'; script-src 'self'`, with no inline scripts. |
| Injection | No server-side interpreter, SQL, shell or template engine | The only persistence is `localStorage["antiphon-theme"]`, allow-listed to `light` or `dark`. `blender/manifest.json` is a build-time static module, not visitor input. |
| CORS | Not applicable | There are no API endpoints and no cross-origin runtime requests. Fonts, models, textures and scripts are served from the same origin. |
| Secrets | None in the product | No API keys, database URLs, tokens or `.env` files are read at runtime. `.env*` and `.vercel/` are gitignored. The only stored value is the non-sensitive theme preference. |
| Payments | None | No checkout, wallets, payment SDKs or billing. |
| Privacy / device access | Minimal | No camera, microphone, geolocation, sensors, notifications or analytics. `Permissions-Policy` denies camera, microphone, geolocation, payment and USB. The only storage is the local theme preference. |
| Supply chain | Small, pinned runtime | Production dependencies: `three` (pinned `0.186.0`), `react`, `react-dom`, `zustand`. Development/test dependencies are in `package.json`. `package-lock.json` and `bun.lock` are committed. `npm audit` reported `found 0 vulnerabilities` on 2026-12-21. Dependabot checks npm and GitHub Actions weekly, grouping minor/patch updates and ignoring majors (and ignoring `three`/`@types/three` so the runtime pin stays at 0.186.0). |
| HTTP hardening | Configured in `vercel.json` | Content-Security-Policy, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, HSTS. Immutable caching is scoped to hashed `/assets/*`; `index.html`, `/theme-boot.js`, `/robots.txt`, `/sitemap.xml` and images remain revalidated. |
| Build tooling | Development only | The Blender/Python scripts under `scripts/blender/` produce static assets at build time. They are not deployed and are never invoked by the web runtime. |

## Known residual risks and deliberate limits

- `style-src` includes `'unsafe-inline'` because React sets inline `style` attributes for dynamic slider, gauge and hotspot positions. No user-controlled CSS or HTML is accepted.
- As a static site, availability and integrity ultimately depend on the hosting provider and the repository's GitHub account. The CSP limits what an injected third-party script could load, and the app requests nothing outside its own origin.
- The GitHub repository's custom social-preview upload is a manual GitHub Settings action; no product data or secret is involved.
- This is a personal project with no security bounty or SLA.

## Reporting

Open an issue at https://github.com/devtechedge/antiphon/issues with reproduction steps.
Do not include secrets or personal data in the report.
