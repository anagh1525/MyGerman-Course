# Reference recordings for Pocket TTS voices

`kerstin-ref.wav`: 23 s of Kerstin (three sentences, de_rhasspy-0004, -0008 and -0011, joined with
0.4 s pauses, 24 kHz mono) from the Kerstin 1.0 German speech dataset by the Open Home Foundation /
Rhasspy, released under CC0 1.0 (public domain). Pocket TTS uses it as the voice prompt for the
`kerstin` voice (see VOICES in src/lib/audio-key.js and docs/AUDIO.md). Changing this file changes
the voice, so give the voice a new `voice` name in VOICES (for example `|kerstin-ref-2`) when you do.
