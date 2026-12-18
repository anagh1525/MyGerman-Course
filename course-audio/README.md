# Course audio

Natural-voice clips for the course (A1 and A2), made with the Piper voice `de_DE-thorsten-medium` (see [../docs/AUDIO.md](../docs/AUDIO.md) and the coverage checklist [../AUDIO_AUDIT.md](../AUDIO_AUDIT.md)).

- `clips/<id>.mp3`: one clip per phrase; the id is a hash of the voice and the phrase (`src/lib/audio-key.js`).
- `phrases.json`: every phrase the course speaks (both levels), its clip id and where it appears (lesson ids, or tags such as `a2:bank`, `a1:view-grammar`). Made by `npm run audio:harvest`.
- `public-ids.json`: clips of the free sample lessons, served without an account.
- `check-report.json`: clips that Whisper speech recognition heard differently from the text, for review.

Voice: Thorsten-Voice by Thorsten Müller, recordings dedicated to the public domain (CC0 1.0), https://www.thorsten-voice.de/.
Model: Piper voice `de_DE-thorsten-medium` (rhasspy/piper-voices, MIT licence). The clips are generated audio, not the model.
These clips belong to the course; the locked lessons' clips are not for public distribution.
