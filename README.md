# Chord Charts

Live app: https://v62b.github.io/chord-charts/

An offline chord chart and set list app for the iPad Home Screen. Plain HTML, CSS, and JavaScript with no build step.

- Charts, notes, and set lists are stored only on the device (IndexedDB). Nothing is uploaded, and **no chart PDFs belong in this folder** except the public-domain hymns in `samples/`.
- After changing any file, run `node tools/build-assets.mjs`. It lists the files to save offline and stamps a new version, which is how installed copies learn there's an update.
- `parse.js` reads chords and lyrics, `music.js` handles keys and numbers, `stage.js` is the live view, `editor.js` is the arrangement editor, `store.js` holds saving and backups, and `sw.js` makes it work offline.
- `ocr.js` and `ocr-fix.js` read picture PDFs on the device with Tesseract. Chords they are unsure of carry `unsure: true` until checked.
- Tests: `tests/`. `music.test.mjs` runs with `node tests/music.test.mjs`.

## Google Drive import

Import takes a link to a folder or PDF shared with "Anyone with the link". It needs the player's own free Google API key, which is kept on the device and left out of backups. Nothing is sent to Google except the link's id and the key. Everything else in the app works without a network.
