# Drawing on diary pages

Use **Type** for the rich-text editor and **Draw** for the stationery tray. Select a pen, pencil, highlighter or eraser, then open **Brush settings** for colour, thickness, opacity and stylus-only options. The eraser can remove a portion of a stroke or the whole stroke. Clear drawings asks which visible page to clear and can be undone.

In Draw mode, Ctrl/Cmd+Z undoes a drawing action. Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y redo it. Type mode keeps the editor’s own undo history. Ctrl/Cmd+S uses the existing entry saver in either mode. Drawing history lasts until the entry closes or the vault locks.

## Storage and layout

Strokes are versioned vector points inside the encrypted entry document. Older entries without drawings remain readable and are not migrated on open. The existing AES-GCM entry envelope and encrypted IndexedDB draft path protect drawings along with text. No drawing coordinates or page snapshots are sent to the server. Page-turn snapshots exist in memory only.

Text is measured on a fixed logical page and scaled to fit the viewport. Sketches in blank space attach to the page’s document boundary. Marks placed on text can follow the text position as earlier content changes. Straight highlights with both endpoints on text follow its line fragments. If attached text is deleted, the app keeps the drawing on its original page and displays a notice. Erasing or clearing a text-following highlight converts the affected highlight to its current page fragments.

The existing 512 KiB plaintext limit applies to the complete entry before encryption. Oversized work stays in memory and is offered to encrypted local recovery when browser storage is available. Remove drawings or move writing to another entry to save it. Browser storage can be unavailable or evicted.

## Verification

Run `npm test` for the drawing and encryption unit tests. Run `npm run test:browser-drawing --workspace backend` for the isolated Chrome and MongoDB drawing flow. The browser test simulates pen pressure and touch input through Chromium. Physical stylus, tablet and palm rejection behaviour require testing on real devices.
