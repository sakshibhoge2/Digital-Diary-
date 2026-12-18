# Desk environments

The original sunlit walnut desk remains the default. Seven alternate photographs are available in the personalisation studio. Each diary retains its choice in the existing encrypted metadata and uses the existing revision checks. Audio settings and synthesis are unchanged.

The desk catalogue is in `src/personalisation/deskCatalog.ts`. Full-size alternate images live in `src/assets/environments/`. The 480 × 270 preview images live in `src/assets/environments/previews/`. Run `npm run assets:desks` after changing a source image and `npm run test:desks-assets` to verify the generated previews. The source photographs remain unchanged.

The diary backdrop retains the previous image until the selected photograph has loaded and decoded. It then crossfades over 550 ms. Changes made during a fade are queued to avoid flashing or blank frames. Reduced-motion settings switch images immediately. A failed load retains the previous image and offers a retry.

Images fill the desk using aspect-ratio-preserving cropping. On phones, alternate desks align to the left edge to keep decorative objects visible. The original desk retains its centered crop. The backdrop has no effect on camera or page layout.

Run `npm run test:browser-desks --workspace backend` for the isolated desktop and mobile browser checks. The test uses a disposable loopback MongoDB and synthetic accounts, checks encrypted persistence and camera stability, and writes screenshots to `test-results/phase-18/`.

After `npm run build`, run `npm run test:browser-desks:production --workspace backend` to repeat the checks against the bundled frontend.
