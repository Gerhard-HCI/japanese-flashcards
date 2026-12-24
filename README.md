# Japanese flashcards

A static site for learning everyday Japanese phrases, served by GitHub Pages.

- `phrases.json`: the phrases. Keep each `id` as it is, because learning history is stored under it. An optional `say` field overrides what the voice reads.
- `srs.js`: FSRS-6 scheduling at 90% retention, levels, and merging of progress from several devices.
- `store.js`: saves progress in the browser and syncs it.
- `speech.js`: speaks with the device's Japanese voice.
- `app.js`, `style.css`, `index.html`: the pages.
- `sync/Code.gs`: the Google Apps Script that holds synced progress in the owner's Google account. Never commit its web app address.

When changing a script or the stylesheet, raise the `?v=` number in `index.html`, so browsers fetch the new files together.
