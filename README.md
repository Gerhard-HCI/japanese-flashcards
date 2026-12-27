# Japanese flashcards

A static site for learning everyday Japanese phrases, served by GitHub Pages.

- `phrases.json`: the phrases. Keep each `id` as it is, because learning history is stored under it. An optional `say` field overrides what the voice reads.
- `phrases.json` also holds `counters`, the table on the Counters page; its recordings are `audio/k-….mp3`.
- `srs.js`: FSRS-6 scheduling at 90% retention, levels, and merging of progress from several devices.
- `store.js`: saves progress in the browser and syncs it.
- `speech.js`: plays the recordings, with the device's Japanese voice as a choice and a fallback.
- `audio/`: a recording of each phrase, normal (`001.mp3`) and slow (`001s.mp3`).
- `app.js`, `style.css`, `index.html`: the pages.
- `sync/Code.gs`: the Google Apps Script that holds synced progress in the owner's Google account. Never commit its web app address.

When changing a script or the stylesheet, raise the `?v=` number in `index.html` (and in `app.js` for `phrases.json`), so browsers fetch the new files together.

## The recorded voice

The recordings are computer-made with [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache 2.0). Their melody was set to the dictionary pitch accent from Open JTalk. Some use voices trained on the [koniwa](https://github.com/koniwa/koniwa) dataset (CC BY 3.0).
