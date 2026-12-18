# Diary personalisation

Open Personalise from the diary toolbar or the bookshelf action menu. Changes appear in the preview while the studio is open. Apply saves them, Cancel discards the preview, and Restore defaults resets the preview until Apply is selected.

The cover, ownership page, signature, paper, handwriting, desk, sound and ribbon preferences are stored inside each diary's encrypted metadata. Existing diaries without personalisation retain their original appearance. The existing revision check protects changes made on another device.

The ownership photograph is resized locally before encryption. Signature strokes are stored as vectors and can also be inserted into an entry. Handwriting defaults apply to new entries. Existing rich-text marks remain intact when changing defaults.

Applying while offline saves an encrypted local recovery draft when IndexedDB is available. The app retries on reconnection or the next unlocked session. A revision conflict remains available for review in the studio. Offline access requires an already authenticated, unlocked session. The app does not bypass session verification after a reload.

Sound is off by default. Activate audio from the diary toolbar after enabling the desired options. Audio and previews stop when the vault locks or the view closes. The built-in sound beds are synthesised. Photograph and recording requirements are in [personalisation-assets.md](personalisation-assets.md).

## Verification

Run `npm run typecheck`, `npm run typecheck:backend`, `npm test`, `npm test --workspace backend`, `npm run build`, `npm run build:backend` and `npm run test:deployment --workspace backend`.

The isolated browser test is `npm run test:browser-personalisation --workspace backend`. It uses a disposable loopback MongoDB instance and writes desktop and mobile screenshots to `test-results/phase-17/`.

## Files changed

### Modified

- `backend/package.json`
- `backend/src/app.ts`
- `backend/src/validation/diary.schema.ts`
- `src/bookshelf/coverArtwork.ts`
- `src/bookshelf/covers.ts`
- `src/components/bookshelf/DiaryBook.tsx`
- `src/components/bookshelf/DiaryEditorDialog.tsx`
- `src/components/three/DiaryScene.tsx`
- `src/components/three/diary/DiaryBook.tsx`
- `src/components/three/diary/DiaryCover.tsx`
- `src/components/three/diary/RibbonBookmark.tsx`
- `src/context/DiaryLibraryContext.tsx`
- `src/crypto/crypto.types.ts`
- `src/drawing/DrawingToolbar.tsx`
- `src/memories/MemoryPages.tsx`
- `src/pages/Bookshelf/BookshelfPage.tsx`
- `src/pages/Bookshelf/bookshelf.css`
- `src/pages/Diary/DiaryPage.tsx`
- `src/writing/WritingDesk.tsx`
- `src/writing/WritingSurface.tsx`
- `src/writing/WritingToolbar.tsx`
- `src/writing/editorExtensions.ts`
- `src/writing/entry.ts`
- `src/writing/pageSnapshot.ts`
- `src/writing/writing.css`

### Created

- `backend/tests/browser-personalisation.mjs`
- `backend/tests/personalisation.test.mjs`
- `docs/personalisation-assets.md`
- `docs/phase-17.md`
- `src/assets/environments/.gitkeep`
- `src/personalisation/DiaryAudio.ts`
- `src/personalisation/PersonalisationStudio.tsx`
- `src/personalisation/Preview.tsx`
- `src/personalisation/Signature.tsx`
- `src/personalisation/assets.ts`
- `src/personalisation/coverDesign.ts`
- `src/personalisation/personalisation.css`
- `src/personalisation/settings.ts`
- `src/personalisation/storage.ts`
- `src/personalisation/synthesis.ts`
- `src/writing/typography.ts`
- `tests/personalisation.test.ts`
