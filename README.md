# Dear Diary

A cinematic diary experience built with React, Vite, TypeScript, Tailwind CSS v4, React Three Fiber, Three.js, GSAP, and Framer Motion.

## Run locally

```bash
npm install
npm run dev
```

The frontend uses the supplied photographic diary assets and an interactive 3D book. Account authentication and the client-side vault foundation are implemented in the backend and frontend.

## MongoDB backend configuration

Use the Atlas cluster `Cluster0`, database `DearDiary`, and collection `Humans` with the exact capitalization shown. Encrypted vault envelopes are stored separately in `vaults`.

Set `MONGODB_URI` in the backend's server environment using the connection string for `Cluster0`. The [environment template](docs/backend.env.example) contains no credentials. Keep the connection string out of source control and do not expose it through a `VITE_` variable.

Configure the backend connection and existing user schema as follows.

```js
await mongoose.connect(process.env.MONGODB_URI, { dbName: "DearDiary" });
const User = mongoose.model("User", userSchema, "Humans");
```

The third model argument binds the collection name explicitly. Do not use the `test` database or create a separate `users` collection.

## Personal bookshelf

After unlocking the vault, open `/bookshelf` to create, rename, open or change the cover of a diary. Diary titles and cover choices are encrypted in the browser and stored in `DearDiary.diaries`.

The supplied bookshelf and seven cover PNGs remain in `src/assets/images`. Their WebP derivatives are used by Vite. Run `node scripts/optimize-bookshelf-assets.mjs` to regenerate the derivatives from the originals. Shelf placement is calculated from the measured photograph and cover boundaries in `src/bookshelf/shelfLayout.ts`.

## Writing

The protected `/diary/:diaryId` route opens a rich-text writing surface. Text flows through measured CSS columns in one Tiptap document. Page arrows and Alt+Left/Right turn spreads, and typing across a spread continues automatically. The toolbar supports fonts, ink, formatting and paper styles. Entries are ordered by their private writing date. Opening a blank diary does not create an entry.

Edits autosave after about 1.5 seconds. Ctrl+S or Cmd+S saves manually. Writes are serialized and checked against the server revision. Conflicts offer a choice between the local and server versions. Failed saves retain encrypted recovery drafts in IndexedDB on the current device when browser storage is available. Recovery drafts can be selected after unlocking the same account and diary. A hard browser termination, storage eviction or unavailable storage can still lose the latest edits.

See [vault security](docs/vault-security.md) for the encryption boundary and limits. Run `npm run test:browser-vault` for isolated Chrome coverage of the vault, bookshelf and writing flows.

The **Draw** mode adds editable stationery strokes to the paper. See [drawing guide](docs/drawing.md) for tools, keyboard shortcuts, encrypted storage and isolated browser tests.

The **Photos** mode adds encrypted scrapbook photographs. See the [scrapbook guide](docs/scrapbook.md) for controls, storage limits and recovery behavior.
The **Calendar**, **Memory details**, and **Memories & index** controls open private calendar, mood, weather, ribbon, and search views. See the [memory guide](docs/memories.md).

## Authentication

See the [Account Management and Privacy Centre guide](docs/phase-20.md) for account settings, email setup, recovery limits and isolated tests.

Install dependencies from the project root with `npm ci`. Run `npm run dev --workspace backend` and `npm run dev` in separate terminals. Open `http://localhost:5173`. The frontend uses `/api` in all environments, and Vite proxies local API requests to port 5000.

The backend requires a configured MongoDB connection for authentication. See [backend setup](backend/README.md) for session settings, endpoints and isolated tests. After account login, users set up or unlock their diary key before accessing `/bookshelf`. Refreshing locks the vault. See the [vault security architecture](docs/vault-security.md) for the design and limitations.

Run `npm test` in the project root for interface and cryptography tests and `npm test` in `backend` for isolated MongoDB tests. `npm run test:browser-crypto` runs the real cryptography worker in a temporary headless Chrome context.

## Checks

```bash
npm run typecheck
npm run build
```

Node.js 24 and npm 11 were used for initialization and verification.

## Vercel deployment

Import the repository as a single Vercel project with the repository root as the Root Directory. The checked-in `vercel.json` sets the Vite framework, install command, build command and `dist` output directory. The `/api/*` function initializes the same Express application used locally. SPA rewrites are limited to application routes so API errors remain JSON.

Set these server-side environment variables in Project Settings → Environment Variables for Production. Apply them to Preview only if that environment has its own intended database and origin.

| Variable | Value format |
| --- | --- |
| `MONGODB_URI` | MongoDB Atlas connection string with credentials and TLS, for the intended cluster. The application selects `DearDiary` explicitly. |
| `SESSION_SECRET` | A persistent cryptographically random secret of at least 32 characters. Use the same value across production instances. |
| `CLIENT_URL` | Optional on Vercel Production. Use the public HTTPS origin for local production hosting or a separately configured preview. |
| `TRUST_PROXY_HOPS` | Optional, `1` for the Vercel proxy. It defaults to 1 on Vercel. |

Vercel Production uses `https://digital-diary-five-sandy.vercel.app` as its canonical origin. No custom domain or email provider is required. Leave `RESEND_API_KEY` and `EMAIL_FROM` unset to disable email recovery, verification resends and email changes. Registration, login, signed-in password changes and vault recovery remain available. See the [free URL production guide](docs/phase-20.md#production-on-the-free-vercel-url).

The application enables production security on Vercel automatically. Remove any old `VITE_API_URL` setting. No backend secrets should have a `VITE_` prefix. Do not set `MONGODB_DNS_SERVERS` on Vercel. Atlas must allow connections from the deployment's egress network and the database user needs access to `DearDiary`, including session storage and the existing indexes. Vercel egress addresses may vary, so use an appropriate Atlas network-access strategy.

Vercel verifies the existing model indexes and the `sessions.expires` TTL index at startup. It does not create or change indexes. If any are missing, provision the existing indexes through an approved database maintenance process before deployment. The local backend startup creates the model indexes and enables the session TTL index as before.

After deploying, check `/api/health`, `/api/health/ready`, `/api/auth/csrf`, and direct navigation to `/login`. A successful health response alone does not verify authentication. Use a disposable account to check registration, login and vault access. The production function requires the Linux Argon2 native binary supplied by the installed package.

To verify a local standalone Vercel build without deploying, run `vercel build --prod --standalone`, then `npm run test:vercel-build`. The test reads `.vercel/output` and uses a disposable loopback MongoDB instance. Run `npm run test:deployment --workspace backend` for the handler and shared rate-limit tests.
