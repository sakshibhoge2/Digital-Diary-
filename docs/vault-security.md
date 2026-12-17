# Vault security architecture

This is an unaudited encryption foundation. It has not received an independent security review and should not be treated as production-ready security assurance. Diary metadata and writing entries are encrypted and stored.

## Key hierarchy and envelopes

The browser generates a random 256-bit vault master key and an independent random 256-bit recovery key. A diary passphrase is separate from the account password. Argon2id version 1.3 derives a 256-bit wrapping key from the passphrase and a fresh 16-byte salt. Version 1 fixes the cost at 65,536 KiB, three iterations and one lane. The client and server reject other parameters before derivation. This memory cost can be slow or unavailable on low-memory devices. Benchmark supported devices before changing the versioned policy.

Argon2id runs in a dedicated Web Worker using `@noble/hashes`. Web Crypto AES-256-GCM wraps the master key separately under the passphrase-derived key and recovery key. Each encryption generates a fresh random 96-bit IV and uses a 128-bit tag. Random IVs have a small collision probability that grows with the number of encryptions under a key. Future high-volume use needs a reviewed per-key usage limit and nonce strategy.

Setup and passphrase recovery require at least 15 characters and a local zxcvbn-ts score of 3 or higher. The estimator uses common and English dictionaries. Estimates are imperfect, particularly for other languages, and no external breach service receives the passphrase.

Authenticated additional data is UTF-8 JSON encoding of `["DearDiary", 1, accountId, recordId, purpose]`. The vault record ID is `vault` and wrapping purposes are distinct. Future records must use a stable unique record ID and the appropriate purpose. The helpers in `src/crypto/encryption.ts` support encrypted text and bytes with versioned ciphertext. Never reuse a record ID for unrelated records.

## Lifecycle and recovery

Setup displays the recovery key for copying or downloading and requires re-entry and confirmation before uploading the encrypted envelopes. The app does not store plaintext passphrases, recovery keys or master keys in browser storage. A user-requested download or clipboard copy places the recovery key outside the app's control.

Unlocking derives the wrapping key locally and authenticates the envelope. The imported master key is a non-extractable Web Crypto key held in memory. Refresh, manual lock, ten minutes of inactivity, logout, account switching and detected session expiry discard the app's reference and unmount protected content. Tabs exchange lock notifications using BroadcastChannel or a storage event containing only a lock marker. Active tabs check the session periodically and on focus. Browser suspension or unavailable cross-tab messaging can delay detection. JavaScript cannot guarantee physical memory erasure.

A transient network failure during a session check leaves an already unlocked session available until its last known expiry or inactivity lock. A confirmed invalid session locks immediately. New unlocks and protected-route verification require a successful server check.

Recovery authenticates the saved recovery key locally, then wraps the same master key with a new passphrase and fresh salt and IV. Rotation replaces the recovery envelope only after the new key is confirmed. Updates use an atomic revision comparison. Losing both the passphrase and recovery key makes the encrypted content unrecoverable. Older copies of an envelope can still be decrypted with their corresponding old secrets. Rotation cannot revoke copies already taken.

## Server and metadata

The `DearDiary.vaults` collection holds one document per account, enforced by a unique `userId` index. It contains encrypted master-key envelopes, salts, IVs, KDF parameters, version, revision and timestamps. The server also sees account identity, session and request metadata, and ciphertext sizes. Ownership comes from the authenticated session. The expected-account header only detects a session change during a mutation. CSRF checks, strict input validation, rate limits, request limits and no-store responses protect the endpoints.

The server cannot verify recovery-key possession from ciphertext alone. The provided client verifies it before recovery or rotation. An attacker with an authenticated session can replace that account's envelope through the API, potentially denying access. Revision checks prevent accidental concurrent overwrites and cannot prevent a malicious server from rolling back or deleting data.

## Personal bookshelf

The browser encrypts the title and cover identifier together as JSON with the unlocked vault master key. Each creation uses a random UUIDv4 and every write uses a fresh AES-GCM IV. The additional data binds the ciphertext to the account ID, diary ID, version and `diary-metadata` purpose. The diary API receives only encrypted metadata and its envelope. Decrypted metadata stays in the unlocked React state and is discarded on locking or account changes. Cover images are public static assets. Requests for particular images can reveal which covers were viewed to the static host, even though the diary API does not receive the cover choice in plaintext.

`DearDiary.diaries` stores the diary ID, owner ID, ciphertext, IV, encryption version, revision and timestamps. The server can see these operational fields, ciphertext lengths, account identity and request metadata. It cannot verify the plaintext title or cover. A unique diary ID index prevents duplicates and an owner and ID index supports cursor-based retrieval. Updates compare the expected revision atomically. A failed decryption is displayed as unreadable and the client does not overwrite that record.

Session ownership, CSRF protection, request validation, size limits and rate limits guard the API. An authenticated client can submit arbitrary ciphertext for its own records. Revision checks protect against concurrent edits, and a malicious server can still replay an old ciphertext or delete records. The current implementation has no independent rollback protection or permanent deletion endpoint.

## Writing entries and recovery drafts

The browser encrypts the complete structured editor document, including title, local date, formatting, preferences and paper style. AES-GCM additional data uses the account ID, the combined diary and entry IDs, the `diary-entry` purpose and version 1. Each encryption uses a fresh random IV. The server stores the envelope, IDs, revision and timestamps in `DearDiary.entries`. It also sees request timing and ciphertext size. Entry dates and titles are not searchable by the server.

The entry API requires a session and verifies diary ownership. Mutations also require CSRF and the expected-account precondition. An owner/diary/entry unique index prevents duplicate creation, and updates atomically compare revisions. The encrypted payload is limited to 512 KiB including the authentication tag. No deletion endpoint is provided.

Autosave serializes requests and retries a previously sent envelope when the outcome is uncertain. A conflicting revision is retained for explicit resolution. IndexedDB stores recovery drafts encrypted with the same vault key and the distinct `entry-draft` purpose, bound to account, diary, entry and draft IDs. Drafts are removed after a confirmed save or an explicit discard. Browser storage can be unavailable or evicted, and a crash before a local write completes can lose the latest edits. Recovery is local to the browser and requires unlocking the same vault.

Temporary page-turn canvases and textures contain visible decrypted text in memory. They are not encoded or persisted and are disposed after the turn. Locking unmounts the editor and discards its history. Browser memory and operating-system clipboard contents cannot be reliably erased by the application.

## Threat model and browser limits

The design protects content against disclosure from a database snapshot when passphrases and recovery keys remain secret. It does not protect against weak passphrases and offline guessing, compromised devices, malicious extensions, XSS, or compromised frontend delivery. Code executing in the page can capture input, read decrypted content, or use a non-extractable key for cryptographic operations. TLS, strict content security policy, dependency review, safe rendering, secure deployment and independent review remain essential. Web Crypto requires HTTPS or a trustworthy local origin.

Keep decrypted content out of URLs, persistent stores, analytics, logs and caches. Protected UI must unmount on lock. Browser history is not a security boundary, so routes must recheck the in-memory vault state. Clipboard managers and downloaded files may retain recovery keys. Bookshelf fonts are self-hosted. Other existing pages still load fonts from Google Fonts, exposing normal request metadata to that provider.

## Migration

Add a new explicit envelope and ciphertext version for future algorithms or KDF costs. Bound each accepted version independently. Migrate in the browser after successful unlock, preserving the master key where appropriate, and commit with a revision check. Re-encrypt records with new versioned AAD when required. Plan recovery, rollback protection, key rotation and backup retention before retiring old versions.

## Verification

Run frontend and backend typechecks and builds, `npm test` in both directories, and `npm run test:browser-crypto` and `npm run test:browser-vault` from the root with Chrome installed. Tests use synthetic content and disposable MongoDB instances. Browser tests exercise the actual worker, Web Crypto and vault flows in a fresh headless context.
