# Stationery studio

Open **Stationery** in the diary editor to browse the wooden drawer. Search covers all collections. Use the collection selector or arrow buttons to browse one collection at a time. Tab reaches each piece and the arrow keys move between pieces in the tray. Escape closes the drawer.

Choose a piece and tap or click the paper to place it. **Place at center** provides a keyboard-accessible alternative. On desktop, drag a piece from the drawer onto the paper. Select a placed piece in Stationery mode to move it, drag its corner or rotation handles, flip it, change opacity, lock it, duplicate it, remove it, or change its position relative to photographs and other stickers. Arrow keys move a focused piece, and Shift increases the step. Undo and redo share the scrapbook history with photographs.

The manifest supplies stable asset IDs and relative paths. The editor loads the entire bundled catalog before displaying any pieces and uses local blob URLs for subsequent display. Placements contain IDs and bounded geometry inside the encrypted entry and encrypted local recovery drafts. Older entries without decorations remain readable. The existing save, conflict and vault-lock flows handle these placements.

Run the isolated browser checks with `npm run test:browser-studio --workspace backend`. Screenshots are written to `test-results/`. The test uses a disposable loopback database and synthetic content.
