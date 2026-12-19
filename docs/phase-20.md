# Phase 20 · Account Management and Privacy Centre

Open **Account and privacy settings** on the bookshelf. The notebook contains profile, security, privacy, sessions, storage, backup, preferences and deletion sections. The login screen also links to password reset.

## Production on the free Vercel URL

The production origin is `https://digital-diary-five-sandy.vercel.app`. On Vercel Production the backend uses this origin for CORS, CSRF and account links. Set `MONGODB_URI` and `SESSION_SECRET` in Vercel as described in the [deployment guide](../README.md). `CLIENT_URL` can be set to the same origin. Leave `RESEND_API_KEY` and `EMAIL_FROM` unset or blank when no sending domain is available.

Registration and login work without email verification. With email delivery unconfigured, the application disables verification resends, email changes and email-based password recovery. Signed-in users can still change their password using their current password. Vault recovery uses the vault passphrase or recovery key after account sign-in. A recovery key cannot reset a forgotten login password. There is no email-based login recovery in this mode.

## Optional email setup

Use a Resend account and verify a sending domain in the Resend dashboard. Add the DNS records supplied by Resend at the domain's DNS provider and wait for verification. Create a sending API key with the narrowest available permissions. See the [Resend domain guide](https://resend.com/docs/dashboard/domains/introduction) and [email API](https://resend.com/docs/api-reference/emails/send-email).

If email delivery is desired later, set these server-side variables in the intended Vercel environment, then redeploy when ready.

| Variable | Format |
| --- | --- |
| `RESEND_API_KEY` | Resend API key, server-side only |
| `EMAIL_FROM` | A sender address on the verified domain, optionally `Dear Diary <diary@your-domain.example>` |
| `CLIENT_URL` | Optional on Vercel Production. Set the exact HTTPS origin for a separately configured preview. |
| `MONGODB_URI` | Existing Atlas connection string for the `DearDiary` database |
| `SESSION_SECRET` | Existing persistent random session secret, at least 32 characters |

Never prefix secrets with `VITE_`. See [Vercel environment variables](https://vercel.com/docs/environment-variables). Email verification remains optional for new and existing accounts. When delivery is configured, unverified users can request another verification from Account Security.

Run `npm run preview:account-email` to generate fictional HTML previews in `test-results/phase-20/email-preview/`. The command never sends email.

## Security and recovery

- Verification links expire after 24 hours, email-change links after one hour, and password-reset links after 30 minutes. Random tokens are stored as purpose-specific hashes and consumed atomically. Links carry tokens in the URL fragment, which the application removes after reading.
- Password-reset lookup and delivery run after the generic response using [Vercel `waitUntil`](https://vercel.com/docs/functions/functions-api-reference/vercel-functions-package) in production. Background work remains subject to the function timeout. Users can request a new link if delivery fails.
- Password reset changes only the login password and revokes sessions. Vault access still requires the vault passphrase or recovery key. Changing the vault passphrase rewraps the same master key. Recovery rotation uses the existing confirmation flow.
- Session labels are inferred from the browser's user-agent string and can be inaccurate. The server stores revocation handles derived from session IDs and never returns raw session IDs. Existing sessions register on their next authenticated request. Sessions expire after 30 minutes of inactivity or 12 hours absolutely.
- Vault locks default to ten minutes. Hidden-tab locking and preview masking are configurable. Locking clears in-memory vault content across tabs. Locked vaults do not retain decrypted previews or search indexes. Browser or OS thumbnail capture cannot be guaranteed to respect page visibility.
- Profile photos and biographies are encrypted in the browser. Display name, email, account preferences, session labels and timestamps remain server-readable. Date and calendar language preferences currently support English and Hindi. Other interface copy remains English.
- Storage totals count stored ciphertext and IV bytes, including unfinished restores. BSON, indexes, replication and backups are excluded. Drawings live inside encrypted entries and cannot be measured separately. Photos are counted as attachments without double counting.
- Cleanup is limited to never-linked uploads quarantined for at least 30 days. Linked uploads are retained for undo and recovery. The client checks local drafts and photo outboxes and asks users to confirm all devices have synced. The server cannot inspect encrypted drafts on other devices.
- Deletion requires recent password verification, the exact typed confirmation and a final action. A durable deleting state blocks new writes while existing write leases drain. Interrupted deletion can be resumed by signing in and verifying the password again. Each deletion is scoped to the account. A crashed write can delay resumption until its 15-minute lease expires.
- Deletion removes application records and sessions. Infrastructure snapshots and provider logs follow the hosting and database providers' retention policies. The application cannot promise immediate removal from those systems. Browser-local data is cleared on the device performing deletion. Other devices require their own browser storage cleanup.
- A backup timestamp records successful client preparation and download initiation. Browsers cannot confirm that the user saved or retained the file. Backups require their separate passphrase. The Phase 19 restore flow creates new diaries and never overwrites existing ones.

## Verification

See the [verification results](phase-20-verification.md) and [working tree inventory](phase-20-worktree.md) for the completed checks and changed files.

Run `npm test`, `npm test --workspace backend`, `npm run typecheck`, `npm run typecheck:backend`, `npm run build` and `npm run build:backend`. The isolated Chrome flow is `npm run test:browser-account --workspace backend`. It generates desktop and mobile screenshots in `test-results/phase-20/` using a disposable loopback database. No email is sent.

Use `vercel build --prod --standalone` followed by `npm run test:vercel-build` to validate the packaged routes and API locally. No deployment is required.
