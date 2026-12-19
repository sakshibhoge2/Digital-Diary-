# Phase 21 production readiness audit

## Result

The local frontend, backend and isolated Vercel build passed the checks below. The production browser build passed the main workflow with disposable data and a local MongoDB instance. Changes remain in the working tree. No deployment or Git push was performed.

The existing public deployment was checked with read-only requests. The home, login, registration, health, readiness and CSRF endpoints responded successfully. The four new information routes returned 404 on the existing deployment. The local changes have not been deployed.

## Feature coverage

| Area | Verification |
| --- | --- |
| Accounts and vault | Registration, login, logout, restored sessions, setup, unlock, recovery, recovery key rotation, password changes, optional email and account deletion were exercised with synthetic accounts. |
| Bookshelf | Empty shelf, creation, rename, all seven covers, ownership and revision checks were covered. |
| Writing | Text formatting, drawing, erasing, photograph processing and encrypted uploads, all 48 sticker assets, placement and page turns were covered by browser and unit regression checks. |
| Memories | Calendar navigation, mood and weather, bookmarks, favourites, private search and encrypted recovery were exercised. |
| Personalisation | Eight desk environments, previews, lazy full images, saved settings and audio controls were checked. The production desk test also checked the seven full resolution alternatives. |
| Export and recovery | PDF download, print preparation, encrypted backup and restoration were exercised with fictional content. |
| Account settings | Profile, privacy, sessions, storage, preferences, backup and deletion screens were checked. Automatic locking and cross-tab locking were covered. |
| Data safety | Tests cover rapid edits, encrypted local drafts, offline recovery, interrupted uploads and conflicting revisions. Recovery depends on the browser retaining local storage and the same vault remaining accessible. |

## Corrections

- Added accessible Privacy, Terms, Help and About pages, a missing page view, favicon, route titles and search indexing controls for private routes.
- Added a production content security policy, same origin fonts and a referrer policy. Inline styles remain permitted because the interface uses them for page positioning and visual settings.
- Split protected routes and large tools into lazy loaded chunks. Passphrase strength estimation now runs in a worker when needed.
- Fixed session checks consuming the general API rate limit. Session checks and CSRF requests retain a separate bounded limit. Rate limit responses now use a readable JSON error.
- Corrected the closed ribbon position and compacted the mobile authentication layout. A scroll control appears when the form exceeds the paper viewport.
- Released manually created Three.js geometries, materials and textures. Updated the shadow mode to avoid the removed shadow setting. The upstream renderer still emits a Three.js Clock deprecation warning during development.
- Preserved optional email recovery, with an unavailable message when delivery is unconfigured. Account login and vault recovery remain available under their existing conditions.

## Security and privacy

The implementation uses Argon2id for login passwords and vault key derivation. The browser wraps the random vault key separately with the passphrase and recovery key. AES-GCM protects diary metadata, entries, drawings, signatures, photographs and private personalisation before upload. Authenticated additional data binds encrypted records to their account and identifiers. The server checks ownership, revisions, input sizes and CSRF tokens. Production sessions use secure, HttpOnly, SameSite=Lax cookies and MongoDB storage.

Account identity, session information, timestamps, identifiers, revisions, ciphertext sizes and request metadata remain visible to the service. Some account preferences are stored in readable form. Public asset requests can reveal which artwork was viewed. Passwords are hashed for authentication. A vault recovery key cannot reset a login password.

The vault design has not received an independent security review. A compromised browser, extension or frontend delivery can access unlocked content. The service can delete or replay ciphertext, and old copies of envelopes remain usable with their old secrets. JavaScript cannot guarantee memory erasure. Browser storage can be evicted, and a crash can precede a completed local draft write. PDFs and printouts contain readable content. Provider logs and backups have their own retention policies.

The application does not establish legal retention commitments. The owner should review the public policy and terms, including provider arrangements and deletion language, before relying on them.

## Performance

The landing page measurement uses a production build on loopback, three fresh Chrome contexts, a mocked unauthenticated API and network idle with the canvas mounted. It measures requested JavaScript gzip size and elapsed time. It does not measure a real network or guarantee the scene has finished rendering.

| Measurement | Before | After |
| --- | ---: | ---: |
| Requested JavaScript, gzip | 474 KiB | 431 KiB |
| Samples, milliseconds | 805, 1067, 1147 | 2070, 1459, 1006 |
| Median, milliseconds | 1067 | 1459 |

Startup JavaScript fell by about 9%. The timing samples varied and show no demonstrated speed improvement. The production build still warns about large chunks. The page turn code is about 994 kB, the PDF module about 1.14 MB and the passphrase strength worker about 1.68 MB before gzip. PDF and strength code load on demand. Full desk images load when selected.

## Mobile and visual verification

The production browser audit checked widths 320, 360, 375, 390, 412, 430, 768, 1024, 1366, 1440 and 1920 pixels, plus 844 × 390 landscape. It checked horizontal overflow on login and writing and captured the main screens at 1440 × 900 and 390 × 844. The 76 screenshots and manifest are in [test-results/phase-21](../test-results/phase-21/manifest.json). They are local generated files excluded from Git.

Chrome emulation covers layout and interaction. Physical mobile keyboards, touch hardware, stylus behaviour and audible quality require device testing. Browser tests cover animation and locking behaviour. Camera motion is intentional and demand rendered.

All six effects and six ambiences currently use synthesis. There are no supplied OGG files in the audio asset directory. Audio activation requires a user gesture. The audio instance stops and releases its resources on disposal.

## Verification results

| Check | Result |
| --- | --- |
| Frontend and backend TypeScript | Passed |
| Frontend unit tests | 68 passed |
| Backend tests | 33 passed |
| Deployment tests | 5 passed |
| Frontend and backend production builds | Passed |
| Browser regression suites | Crypto, vault, preview, drawing, photos, stationery, memories, personalisation, desks, export and account passed |
| Production browser audit | Passed with the configured content security policy, PDF download and print preparation |
| Vercel local packaging | Passed. Generated routes, private indexing headers, static assets, API responses and the bundled function were checked against a disposable database |
| Production API destination | Built JavaScript contains no localhost port 5000 destination |

The Vercel build ran in an isolated local snapshot. Its build command reused the workspace frontend build because Windows Application Control blocked a freshly installed native frontend tool in the temporary directory. The backend was built and bundled in the snapshot. This verifies local packaging and routing. The hosted deployment still needs verification after deployment.

## Outstanding issues

### CRITICAL

No critical defect was confirmed by the checks performed.

### HIGH

- Independent review of the encryption design, recovery workflows and application security remains outstanding. Treat sensitive production use as subject to that review.
- Verify the hosted environment and Atlas indexes before release. Local tests cannot establish the current Vercel settings, database permissions or production backup policy.

### MEDIUM

- Offline recovery is local to the browser and can lose edits made before the draft write completes. A cold start requires a server session check.
- Provider retention and deletion of external backups require an owner policy. Email password recovery is unavailable without a configured delivery provider.
- The large optional chunks and variable startup timings warrant profiling on real devices and slower connections.

### LOW

- Three.js emits an upstream Clock deprecation warning in development.
- Physical keyboard, stylus and audio checks remain for representative devices.

## Deployment checklist

1. Set `MONGODB_URI` and `SESSION_SECRET` in Vercel production settings. Use a strong session secret and keep both values server side.
2. Confirm the Atlas database is `DearDiary`, the user collection is `Humans` and the required model indexes and session expiry index exist. Serverless startup checks indexes without creating them.
3. Keep the existing Vercel origin. Email delivery variables are optional. Configure the provider only if email features are wanted.
4. Review the privacy and terms pages and arrange the security review and backup policy.
5. After an authorised deployment, check health, readiness, direct routes, authentication and vault flows using a disposable account.

## Reproducing the audit

Run the root and backend typechecks and tests, build both projects, then run the existing browser suites. To repeat the screenshot audit, run `npm run test:browser-audit --workspace backend`. Set `PHASE21_PRODUCTION=1` after building to test the production frontend with the configured content security policy. The test requires Chrome and uses a disposable loopback MongoDB instance.

Run `node scripts/measure-frontend.mjs` for the landing measurement. The local Vercel output can be checked with `node scripts/verify-vercel-build.mjs <output-directory>`.
