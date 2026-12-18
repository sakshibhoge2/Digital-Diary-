# Calendar and memories

Open a diary after unlocking the vault. **Calendar** opens the selected entry's
date. Use the month and year controls, the arrow keys on the calendar, or
**Jump to today**. Select a day to read its entries or write another entry on
that date. **On this day** shows earlier entries with the same month and day.
Leap-day memories appear on February 29.

**Memory details** lets you choose or remove a mood and weather stamp, mark the
entry as a favourite, and add named, coloured ribbons to the current spread.
Choose a page when adding a ribbon. **Bookmarks** returns to its anchored page.
**Memories & index** opens the handwritten index, with navigation to private
search, favourites, and earlier memories.

Search runs against decrypted entries in the unlocked browser, including
titles, writing, photo captions, dates, moods, and ribbon names. The search
query stays in memory. Locking the vault unmounts the diary and its search
state. English, Hindi, and Marathi writing can be searched directly.

Memory metadata is part of the existing AES-256-GCM encrypted entry document.
Existing entries without metadata continue to open. A missing historical date
remains unknown until the reader chooses a date. The existing encrypted drafts,
autosave, ownership checks, and revision handling also apply to metadata.

Run the isolated browser checks with
**npm run test:browser-memories --workspace backend**. They use a temporary
loopback MongoDB instance and write screenshots to test-results/.
