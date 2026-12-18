"""Step 2 of the natural-voice audio: make an MP3 clip for every phrase in course-audio/phrases.json.

    python3 -m venv .scratch/venv && .scratch/venv/bin/pip install -r scripts/audio/requirements.txt
    .scratch/venv/bin/python scripts/audio/generate.py [--jobs 4] [--only ID,ID]

- Downloads the pinned Piper voice once (checked against its SHA-256) into .scratch/voice/.
- Skips phrases that already have a clip, so after a course update only new phrases are made.
- Deletes clips whose phrase is gone from the course.
- Text is spoken as written, except: "·", " / " and "→" between alternatives become a short pause,
  dates such as "am 3. Mai" are read as ordinals ("am dritten Mai"), and the respellings in
  scripts/audio/lexicon.json are applied (for words the voice gets wrong).
- Each clip: silence trimmed, 60 ms lead-in and 120 ms tail, peak-normalised, MP3 32 kbps mono 22 kHz.
"""
import argparse, hashlib, json, os, re, subprocess, sys, urllib.request
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PHRASES = ROOT / 'course-audio' / 'phrases.json'
CLIPS = ROOT / 'course-audio' / 'clips'
LEXICON = Path(__file__).with_name('lexicon.json')
VOICE_DIR = ROOT / '.scratch' / 'voice'
MODEL_URL = 'https://huggingface.co/rhasspy/piper-voices/resolve/{rev}/de/de_DE/thorsten/medium/de_DE-thorsten-medium.onnx'
MODEL_REV = 'main'
MODEL_SHA = 'fd270eb3d1ebf91d763f8a0f949b1b1bebdfefaea18c3aaf8577dd34536e064f'
RATE = 22050


def fetch_model():
    VOICE_DIR.mkdir(parents=True, exist_ok=True)
    onnx = VOICE_DIR / 'de_DE-thorsten-medium.onnx'
    for path, url in ((onnx, MODEL_URL.format(rev=MODEL_REV)), (Path(str(onnx) + '.json'), MODEL_URL.format(rev=MODEL_REV) + '.json')):
        if not path.exists():
            print(f'[generate] downloading {url}', flush=True)
            urllib.request.urlretrieve(url, path)
    digest = hashlib.sha256(onnx.read_bytes()).hexdigest()
    if digest != MODEL_SHA:
        sys.exit(f'[generate] voice model hash mismatch: {digest}\n  expected {MODEL_SHA}. The voice changed upstream; '
                 'update MODEL_SHA and VOICE in src/lib/audio-key.js on purpose, then regenerate everything.')
    return onnx


def load_lexicon():
    if not LEXICON.exists():
        return []
    data = json.loads(LEXICON.read_text(encoding='utf-8'))
    return lexicon_rules(data.get('expand', {})) + lexicon_rules(data.get('respell', {}))


def lexicon_rules(entries):
    # Longest first, so "Partizip II" wins over shorter keys inside it.
    return [(re.compile(r'(?<![\wÄÖÜäöüß])' + re.escape(k) + r'(?![\wÄÖÜäöüß])'), v)
            for k, v in sorted(entries.items(), key=lambda kv: -len(kv[0]))]


def load_expansions():
    """Only the "expand" entries (abbreviations, English labels): for voices other than Piper's."""
    if not LEXICON.exists():
        return []
    return lexicon_rules(json.loads(LEXICON.read_text(encoding='utf-8')).get('expand', {}))


MONTHS = 'Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember'
CARD = ['null', 'ein', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwölf', 'dreizehn',
        'vierzehn', 'fünfzehn', 'sechzehn', 'siebzehn', 'achtzehn', 'neunzehn', 'zwanzig', 'einundzwanzig', 'zweiundzwanzig',
        'dreiundzwanzig', 'vierundzwanzig', 'fünfundzwanzig', 'sechsundzwanzig', 'siebenundzwanzig', 'achtundzwanzig',
        'neunundzwanzig', 'dreißig', 'einunddreißig']


def ordinal(n, ending):
    if n < 20:
        stem = {1: 'ers', 3: 'drit', 7: 'sieb', 8: 'ach'}.get(n, CARD[n]) + 't'
    else:
        stem = CARD[n] + 'st'
    return stem + ending


def dates(t):
    # "der 3. Mai" → "der dritte Mai"; "am 3. Mai" (and any other) → "am dritten Mai". Espeak reads "3." as "drei".
    def sub(m):
        art, n = m.group(1), int(m.group(2))
        if not 1 <= n <= 31:
            return m.group(0)
        word = ordinal(n, 'e' if art and art.strip().lower() == 'der' else 'en')
        return (art or '') + word + ' '
    return re.sub(r'(\b[Dd]er\s+|\b\w+\s+)?\b(\d{1,2})\.\s*(?=(?:' + MONTHS + r')\b|bis\b)',
                  sub, t)


def speech_text(key, lex):
    t = key.replace(' · ', ', ').replace('·', ',').replace(' / ', ', ').replace(' → ', ', ').replace('→', ', ')
    t = dates(t)
    for rx, v in lex:
        t = rx.sub(v, t)
    return t


_voice = None
_lex = None


def _init(model_path):
    global _voice, _lex
    import warnings
    warnings.filterwarnings('ignore')
    from piper import PiperVoice
    _voice = PiperVoice.load(str(model_path))
    _lex = load_lexicon()


def _make(job):
    import numpy as np
    from piper import SynthesisConfig
    pid, key = job
    text = speech_text(key, _lex)
    chunks = [c.audio_float_array for c in _voice.synthesize(text, SynthesisConfig())]
    gap = np.zeros(int(RATE * 0.22), dtype=np.float32)
    audio = np.concatenate([x for c in chunks for x in (c, gap)][:-1]) if chunks else np.zeros(RATE // 4, dtype=np.float32)
    # Trim silence (below -45 dBFS) at both ends, then add a short lead-in and tail.
    level = np.abs(audio)
    loud = np.where(level > 10 ** (-45 / 20))[0]
    if len(loud):
        audio = audio[max(0, loud[0] - int(RATE * 0.01)): loud[-1] + int(RATE * 0.03)]
    audio = np.concatenate([np.zeros(int(RATE * 0.06), np.float32), audio, np.zeros(int(RATE * 0.12), np.float32)])
    peak = float(np.max(np.abs(audio))) or 1.0
    pcm = (audio / peak * 10 ** (-1.5 / 20) * 32767).astype('<i2').tobytes()
    out = CLIPS / f'{pid}.mp3'
    tmp = out.with_suffix('.tmp.mp3')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(RATE), '-ac', '1', '-i', '-',
                    '-c:a', 'libmp3lame', '-b:a', '32k', '-ar', str(RATE), '-ac', '1', '-map_metadata', '-1', '-id3v2_version', '0', '-write_xing', '0', str(tmp)],
                   input=pcm, check=True)
    tmp.replace(out)
    return pid, len(audio) / RATE


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--jobs', type=int, default=os.cpu_count() or 2)
    ap.add_argument('--only', default='', help='comma-separated clip ids to (re)make')
    args = ap.parse_args()
    data = json.loads(PHRASES.read_text(encoding='utf-8'))
    CLIPS.mkdir(parents=True, exist_ok=True)
    wanted = {p['id']: p['key'] for p in data['phrases']}
    for f in CLIPS.glob('*.mp3'):
        if f.stem not in wanted:
            f.unlink()
    only = set(filter(None, args.only.split(',')))
    if only:
        jobs = [(i, wanted[i]) for i in only if i in wanted]
    else:
        jobs = [(i, k) for i, k in wanted.items() if not (CLIPS / f'{i}.mp3').exists()]
    print(f'[generate] {len(wanted)} phrases, {len(jobs)} clips to make with {args.jobs} workers', flush=True)
    if not jobs:
        return
    model = fetch_model()
    done, secs = 0, 0.0
    with ProcessPoolExecutor(args.jobs, initializer=_init, initargs=(model,)) as ex:
        for _, dur in ex.map(_make, jobs, chunksize=8):
            done += 1
            secs += dur
            if done % 250 == 0 or done == len(jobs):
                print(f'[generate] {done}/{len(jobs)} clips, {secs / 60:.0f} min of audio', flush=True)


if __name__ == '__main__':
    main()
