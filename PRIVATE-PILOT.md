# Private pilot - candidate, NOT approved for deployment

Do not deploy yet. The production guard and loopback binding remain enabled. The private-pilot branch is separate from the verified offline editor. The test-only configuration cannot start in production or bind a public address.

## Intended design
- One presenter secret configured outside source control, random at least 32 characters. Never send it in chat or commit it.
- Session-specific 256-bit invitation token, copied only by authenticated presenter, in a URL fragment. Code alone cannot join. Share privately; forwarded links work until admission closes. Starting a session closes new joins; token-based reconnect remains possible.
- Two simultaneous sessions, 30 participants each, 100 connections, bounded socket events and session lifetime (six hours). No real names, phone numbers, persistent classroom records, or private lecture committed.
- Exact host/origin validation and same-origin Socket.IO. Production HTTPS/proxy configuration remains outstanding.

## Before public start
Verify candidate unit and 30-client tests; add actual online participant browser integration, review cross-role/cross-session authorization and all broadcasts, inspect leak/DoS risks, verify reverse proxy HTTPS and health checks, session expiry and cleanup under real usage. Only after explicit review replace the production guard with fail-closed production configuration. The offline branch must stay unchanged.
Use synthetic answers for any pilot. A private invitation is not an identity guarantee. The presenter should export results before session expiry/restart, if necessary.

## Render setup (after approval)
Choose Web Service, Git Provider > GitHub, repository gut-brain-interactive, branch deployment/private-pilot, Frankfurt, Node 22, one instance; disable auto deploy. Build: npm ci --ignore-scripts && npm run prepare:atlas && node scripts/prepare-design-fonts.mjs && npm run build. Start command after the production guard is replaced: node server/index.js. Health path: /api/info (subject to verified proxy configuration). Do not use any command to bypass the current guard. Do not store secrets in the repository. No database or private lecture files in the deployment artifact.

## Verification update
Workflow 45895568274 passed the 30-client pilot access-control test, dependency audit and actual live browser test (presenter authentication, private invitation, admission lock and score/reconnection). The full offline audience regression failed while checking fullscreen controls before their React render. The test now explicitly waits for those controls; no geometry or color assertions removed. A candidate Render HTTPS configuration validator has been added for unit testing only. It is not connected to the public listener. The production guard remains active. The actual private lecture's 56-slide question payload was measured locally at approximately 5.05 MB, below the current 8 MiB transport cap; this is a size check, not a live lecture test.

## Restricted Render candidate
The complete local verification workflow 45896308861 passed. This candidate replaces the unconditional production block with a fail-closed configuration gate: Render production environment, canonical Render HTTPS URL, valid port, presenter secret, and explicit `GM_PILOT_ENABLED=1`. Without that opt-in it cannot start. Legacy administrative route implementations and persistent database import are removed; the public HTTP health endpoint is minimal `/healthz`. Production integration tests simulate reverse proxy headers and 30 clients on an ephemeral CI runner. Actual Render proxy behavior and physical-device performance remain unverified. Do not set the enable variable or manually deploy until this candidate workflow passes; start with fictional data, no actual lecture or student health information. No public deployment has been performed by the developer. This is a limited pilot, not a penetration-tested classroom production system.

## Participant reliability candidate
The development branch adds polling-first transport, bounded registration, secure per-tab interrupted registration recovery, server-confirmed multiple-choice submissions and explicit authenticated session closure. Closing permanently discards in-memory responses, releases the slot, and invalidates the invitation. Export results first. Ordinary leaving and disconnection remain non-destructive. The 30-participant limit, two-session limit, six-hour expiry and admission lock remain unchanged. Actual external devices and Render remain unverified; do not deploy without explicit approval.

Participant recovery across closed tabs is optional, unchecked by default, and uses only a short-lived participant bearer credential in the same browser's local storage. Active role and session metadata use tab-scoped storage; a new tab must explicitly resume. No presenter secret, answers, names or invitation token are saved by the recovery feature. Saved recovery expires no later than six hours from session creation; the server may invalidate it sooner. Expired entries are removed on next app visit. A browser without storage support can still participate while its tab stays open. Do not select recovery on shared devices. The participant can forget saved recovery on the join screen.
