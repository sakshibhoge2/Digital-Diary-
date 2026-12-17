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

## Authentication

Install dependencies in both the root and `backend`. Run `npm run dev` from `backend` and `npm run dev` from the project root in separate terminals. Open `http://localhost:5173`. The frontend uses `VITE_API_URL` from the root `.env`, which defaults to `http://localhost:5000/api`.

The backend requires a configured MongoDB connection for authentication. See [backend setup](backend/README.md) for session settings, endpoints and isolated tests. After account login, users set up or unlock their diary key before accessing `/bookshelf`. Refreshing locks the vault. See the [vault security architecture](docs/vault-security.md) for the design and limitations.

Run `npm test` in the project root for interface and cryptography tests and `npm test` in `backend` for isolated MongoDB tests. `npm run test:browser-crypto` runs the real cryptography worker in a temporary headless Chrome context.

## Checks

```bash
npm run typecheck
npm run build
```

Node.js 24 and npm 11 were used for initialization and verification.
