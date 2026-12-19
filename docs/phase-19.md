# Phase 19 — PDF, encrypted backup and restoration

Open **Export & Backup** from a diary, its bookshelf menu, or the bookshelf header. The header also works with an empty shelf.

## PDF and printing

Choose a diary and a scope, then select the original, elegant or minimal style and A4 or A5. The inclusion controls cover the cover, ownership page, signatures, contents, page numbers, dates, stamps, photographs, drawings, stickers and bookmarks. Print preparation offers mirrored binding margins for duplex printing. Print the prepared PDF from the embedded viewer or open it in a new tab if the browser does not support embedded PDF printing.

An explicit privacy acknowledgement is required before generating either a download or print layout. PDFs contain decrypted personal information. Generation and image composition happen in the browser. No PDF service receives diary content. The PDF metadata uses generic application labels.

Browser canvas shaping renders Devanagari and emoji using available fonts. Pages are rasterized for reliable visual shaping. Where supported, embedded subset fonts provide an invisible searchable text layer for the body text. Emoji and unsupported glyphs may not be searchable. Page layout uses saved artwork anchors and reflows text to the selected paper size. Complex editor layouts can therefore differ from the screen. The PDF limit is 200 pages and 2,000 entries.

## Backup and recovery

Choose a single diary, selected diaries or the entire bookshelf. Use a separate, strong backup passphrase of at least 15 characters. Store it separately in a password manager. Losing it can make the file permanently inaccessible.

1. Sign in to the destination account and unlock its vault.
2. Choose **Restore backup**, select the .deardiary file and enter its passphrase.
3. Validate the file locally, review the diary list and select the diaries to restore.
4. Start the restore. Each diary is re-encrypted with fresh identifiers under the destination vault. Existing diaries are never overwritten.
5. If interrupted, select the same file and passphrase again. Completed diaries are recognized and skipped. Incomplete diaries remain hidden and resume from their verified entries and attachments.

Staging records remain encrypted on the server until a restore completes. Abandoned staging records are not visible on the bookshelf. Automatic expiry and a staging-management interface are outside this phase.

## Version 1 format

The file begins with the ASCII magic DEARDIARY and a zero byte, a big-endian header length and a UTF-8 JSON header. The header contains the version, Argon2id parameters, a random 16-byte salt, an eight-byte random nonce prefix and a random backup identifier. The KDF parameters are fixed at 65,536 KiB, three iterations and one lane. Unsupported parameters are rejected before key derivation.

Each frame has a big-endian ciphertext length followed by AES-256-GCM ciphertext and its authentication tag. The nonce is the prefix followed by a four-byte frame index. Additional authenticated data contains the complete header and the frame index. The encrypted frame holds a length-prefixed JSON record and, for photographs and thumbnails, binary image bytes. Image frames include a SHA-256 digest. Diary and entry records carry the metadata, editor document and attachment references. A final authenticated record commits to the frame count and must be followed by end of file. The reader checks ordering, relationships, duplicate identifiers and completeness before displaying a restore preview.

The backup key is derived from the backup passphrase in a worker. Account passwords, cookies, tokens and vault keys are absent. A backup can be opened without the original account. The destination receives only ciphertext encrypted with its own vault key. Authentication, CSRF and ownership checks apply to restore endpoints. Vault locking or logout aborts the active operation. Decrypted backups are held only in transient browser memory.

## Limits and failure handling

- Maximum backup size 256 MiB, 100 diaries, 2,000 entries and 40,000 image frames.
- Maximum frame size 4 MiB. Photographs and thumbnails are checked against the editor's size and dimension limits.
- A missing attachment, unreadable record, unresolved local recovery draft, changed source revision or failed request stops the export. Resolve drafts and retry after reconnecting.
- Backups use a bounded encrypted Blob in memory. Low-memory browsers may require smaller selections. PDF generation also retains compressed pages until saving.
- Duplicate detection applies to the same backup and destination account. A separately generated backup has a new identifier and may be restored as another copy.
- Concurrent source edits are checked by revision before the backup finishes. The server does not provide a transactional snapshot.

## Verification

Run the frontend and backend typechecks, builds, unit tests and `npm run test:browser-export --workspace backend`. The browser test uses disposable loopback MongoDB and fictional accounts. It checks cross-account restoration, interrupted resumption, duplicate prevention, image hashes, formatting, tampering, cancellation, a 1,000-entry backup and desktop/mobile dialogs.

The drawing regression test also delays the initial entry list during offline recovery. Recovery choices appear after loading completes, preventing the initial selection from replacing a recovered draft.

The test writes fictional samples and screenshots under `test-results/phase-19/`. The sample backup passphrase is `Fictional sample backup passphrase 19` and is intended only for that fictional artifact. These generated files are ignored by Git.

The reviewed PDF sample is also available in `output/pdf/fictional-diary.pdf`. Both output locations are excluded from Git.

## Changed files

- `src/export/ExportBackupDialog.tsx`, `src/export/export.css`, `src/export/pdfExport.ts`, `src/export/backupFormat.ts`, `src/export/diaryBackup.ts` and `src/export/options.ts` contain the dialog, PDF rendering, backup format, restore workflow and filters.
- `src/components/bookshelf/DiaryBook.tsx`, `src/pages/Bookshelf/BookshelfPage.tsx` and `src/writing/WritingDesk.tsx` expose the dialog. `src/pages/Bookshelf/bookshelf.css` and `src/writing/writing.css` adapt the mobile buttons.
- `src/services/attachmentService.ts`, `src/services/entryService.ts` and `src/writing/drafts.ts` support staged restoration and recovery checks.
- `src/memories/MemoryIllustration.tsx` shares the existing mood and weather artwork with PDF export.
- `backend/src/app.ts`, `backend/src/models/diary.model.ts`, `backend/src/routes/diary.routes.ts`, `backend/src/routes/entry.routes.ts` and `backend/src/routes/restore.routes.ts` implement protected staging.
- `package.json`, `package-lock.json` and `backend/package.json` contain dependencies and test commands. `.gitignore` excludes generated PDF samples.
- `tests/export-options.test.ts`, `tests/export-browser.html`, `backend/tests/restore.test.mjs`, `backend/tests/browser-export.mjs`, `backend/tests/browser-vault.mjs` and `scripts/verify-vercel-build.mjs` cover the workflows and recovery regression.
- `docs/phase-19.md` documents the feature and its limits.
