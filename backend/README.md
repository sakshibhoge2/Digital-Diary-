# Dear Diary backend

The backend uses Express, TypeScript, Mongoose and server-side sessions. Locally the frontend runs separately from the project root. On Vercel the root API function imports the same Express application.

## Setup

Run these commands from `backend`.

```sh
npm install
```

Copy `.env.example` to `.env` if needed. Set `SESSION_SECRET` to a cryptographically random value of at least 32 characters. Keep `.env` private and out of Git. Set `MONGODB_URI` to the Atlas connection string. Authentication returns 503 when MongoDB is unconfigured.

```sh
npm run dev
```

The default port is 5000. `CLIENT_URL` controls the allowed frontend origin and defaults to `http://localhost:5173`.

## Database

Mongoose explicitly selects the `DearDiary` database. The `User` model is bound to the case-sensitive `Humans` collection. No `users` collection is used. When MongoDB is configured, sessions use the separate `sessions` collection in `DearDiary`.

Startup ensures a unique email index on `Humans`, a unique `userId` index on `vaults`, unique `diaryId` and owner/cursor indexes on `diaries`, and owner/diary/entry and owner/diary/cursor indexes on `entries`. If existing records conflict or the database account cannot create the indexes, startup stops. Existing records are not migrated or deleted.

For local development only, if Node cannot resolve Atlas SRV records using its default DNS, set the optional `MONGODB_DNS_SERVERS` to comma-separated DNS server IP addresses. Production and Vercel ignore this setting.

## Authentication

- `GET /api/auth/csrf` issues a session-bound CSRF token. Send it as `X-CSRF-Token` with each state-changing request.
- `POST /api/auth/register` accepts `fullName`, `email`, `password` and `confirmPassword`.
- `POST /api/auth/login` accepts `email` and `password`.
- `GET /api/auth/me` restores the current user.
- `POST /api/auth/logout` destroys the session and clears its cookie.

Passwords are hashed with Argon2id. Sessions use HttpOnly, SameSite=Lax cookies, with Secure enabled in production. They expire after 30 minutes of inactivity or 12 hours from authentication. Login and registration rotate the session ID. Authentication attempts are rate-limited per IP. Vercel shares counters through expiring, reserved entries in the existing `sessions` collection. Local development uses the in-process store. Email verification is not implemented.

Use HTTPS in production. Set `TRUST_PROXY_HOPS` only when running behind a known, trusted proxy and configure it for the actual hop count. The current SameSite policy assumes the frontend and API are on the same site.

## Encrypted vaults

- `GET /api/vault/status` returns whether the authenticated account has a vault.
- `POST /api/vault/setup` creates a vault from an encrypted envelope and rejects duplicates.
- `GET /api/vault/envelope` returns the authenticated account's encrypted envelope and revision.
- `PUT /api/vault/envelope` replaces an envelope only when `expectedRevision` matches.

Mutations require the CSRF token and an `X-Expected-Account` precondition matching the session. The session alone determines ownership. Vault responses use `Cache-Control: no-store`. The server never decrypts vault keys. See [the security architecture](../docs/vault-security.md).

## Encrypted diaries

- `GET /api/diaries` lists the current account's encrypted metadata using optional `cursor` and `limit` parameters.
- `POST /api/diaries` creates a diary with a UUID, ciphertext, IV and encryption version.
- `GET /api/diaries/:diaryId` retrieves an owned diary.
- `PATCH /api/diaries/:diaryId` updates ciphertext when `expectedRevision` matches.

Mutations require the same CSRF token and expected-account precondition as vault mutations. All diary responses are non-cacheable. Titles and cover choices are encrypted in the browser. There is no deletion endpoint. See [the security architecture](../docs/vault-security.md) for visible metadata and limitations.

## Encrypted writing entries

- `GET /api/diaries/:diaryId/entries` lists owned encrypted entries with optional `cursor` and `limit`.
- `POST /api/diaries/:diaryId/entries` creates an entry with a client-generated UUID and encrypted envelope.
- `GET /api/diaries/:diaryId/entries/:entryId` retrieves an owned encrypted entry.
- `PATCH /api/diaries/:diaryId/entries/:entryId` replaces the envelope when `expectedRevision` matches.

Mutations require CSRF and `X-Expected-Account`. The API validates ownership, envelope size and version, and returns no-store responses. Entry content, dates and titles are encrypted in the browser. The ciphertext limit is 512 KiB including the GCM tag. No entry deletion endpoint is provided.

## Health checks

- `GET /health` or `GET /api/health` reports process liveness.
- `GET /health/ready` or `GET /api/health/ready` checks MongoDB connectivity. It returns 503 when MongoDB is unconfigured or unavailable.

## Validation and production build

```sh
npm run typecheck
npm run build
npm test
npm start
```

The authentication and vault API tests start disposable loopback MongoDB instances. The first run downloads a MongoDB binary and may require substantial disk space. They never use the Atlas URI from `.env`.

`npm run test:browser` starts an isolated preview at `http://localhost:5174` with its own disposable MongoDB instance. It builds the frontend into a temporary directory and does not use the live Atlas connection.
