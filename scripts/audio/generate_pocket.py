"""Clips for a second natural voice made with Kyutai's Pocket TTS (see docs/AUDIO.md, "The voices").

    python3 -m venv .scratch/pocket && .scratch/pocket/bin/pip install -r scripts/audio/requirements-pocket.txt
    .scratch/pocket/bin/python scripts/audio/generate_pocket.py --voice KEY [--config FILE] [--jobs 2] [--only ID,ID] [--limit N]

KEY is a voice from VOICES in src/lib/audio-key.js that has a `pocket` entry, for example
{ key: 'kerstin', voice: 'pocket-tts-german_24l@3e82814a|kerstin-ref-1', dir: 'clips-kerstin',
  pocket: { language: 'german_24l', voice: 'scripts/audio/voices/kerstin-ref.wav' } }.
The clip ids come from course-audio/phrases.json (`ids`), written by `npm run audio:harvest`.

- Uses the official `pocket-tts` package. `pocket.voice` is a preset voice name or a path (from the repo
  root) to a short recording of the speaker; a recording needs the voice-cloning weights of the gated
  kyutai/pocket-tts model (accept its terms on Hugging Face and run `hf auth login` once).
- `--config FILE` loads a pocket-tts YAML config instead of `pocket.language`, for example a copy of
  german_24l.yaml whose weights_path / tokenizer_path point at local files (no Hugging Face login).
- Skips phrases that already have a clip and deletes clips whose phrase is gone, like generate.py.
- Text gets the same date, separator and "expand" handling as the Thorsten clips (generate.py), but
  not the "respell" entries of lexicon.json, which are for Piper's phonemiser.
- Each clip: silence trimmed, 60 ms lead-in and 120 ms tail, peak-normalised, MP3 32 kbps mono 22 kHz.
"""
import argparse, json, os, re, subprocess, sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from generate import dates, load_expansions  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
PHRASES = ROOT / 'course-audio' / 'phrases.json'
KEYS = ROOT / 'src' / 'lib' / 'audio-key.js'
RATE = 22050


def voice_config(key):
    """Reads the voice's entry from VOICES in audio-key.js (a JS object literal, written as JSON-like text)."""
    src = KEYS.read_text(encoding='utf-8')
    m = re.search(r"\{\s*key:\s*'" + re.escape(key) + r"'.*?\},?\n", src)
    if not m:
        sys.exit(f'[pocket] no voice {key!r} in VOICES (src/lib/audio-key.js)')
    entry = m.group(0)
    get = lambda name: (re.search(name + r":\s*'([^']*)'", entry) or [None, None])[1]
    pm = re.search(r"pocket:\s*\{([^}]*)\}", entry)
    if not pm:
        sys.exit(f'[pocket] voice {key!r} has no pocket: {{ language, voice }} entry')
    pget = lambda name: (re.search(name + r":\s*'([^']*)'", pm.group(1)) or [None, None])[1]
    preset = pget('voice')
    if preset and '/' in preset:
        preset = str(ROOT / preset)
    return {'dir': get('dir'), 'language': pget('language') or 'german', 'preset': preset}


_exp = None


def speech_text(key):
    global _exp
    if _exp is None:
        _exp = load_expansions()
    t = key.replace(' · ', ', ').replace('·', ',').replace(' / ', ', ').replace(' → ', ', ').replace('→', ', ')
    t = dates(t)
    for rx, v in _exp:
        t = rx.sub(v, t)
    return t


_model = _state = None


def _init(language, preset, jobs, config=None):
    global _model, _state
    import warnings
    warnings.filterwarnings('ignore')
    import torch
    torch.set_num_threads(max(1, (os.cpu_count() or 2) // jobs))
    from pocket_tts import TTSModel
    _model = TTSModel.load_model(config=config) if config else TTSModel.load_model(language=language)
    if preset.endswith('.wav') and not getattr(_model, 'has_voice_cloning', True):
        raise SystemExit('[pocket] a recorded voice needs the voice-cloning weights (kyutai/pocket-tts, see above)')
    _state = _model.get_state_for_audio_prompt(preset)


def _make(job):
    import copy
    import numpy as np
    pid, key, out_dir = job
    sr = _model.sample_rate
    audio = _model.generate_audio(copy.deepcopy(_state), speech_text(key)).numpy().astype(np.float32).reshape(-1)
    level = np.abs(audio)
    loud = np.where(level > 10 ** (-45 / 20))[0]
    if len(loud):
        audio = audio[max(0, loud[0] - int(sr * 0.01)): loud[-1] + int(sr * 0.03)]
    audio = np.concatenate([np.zeros(int(sr * 0.06), np.float32), audio, np.zeros(int(sr * 0.12), np.float32)])
    peak = float(np.max(np.abs(audio))) or 1.0
    pcm = (audio / peak * 10 ** (-1.5 / 20) * 32767).astype('<i2').tobytes()
    out = Path(out_dir) / f'{pid}.mp3'
    tmp = out.with_suffix('.tmp.mp3')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(sr), '-ac', '1', '-i', '-',
                    '-c:a', 'libmp3lame', '-b:a', '32k', '-ar', str(RATE), '-ac', '1', '-map_metadata', '-1', '-id3v2_version', '0', '-write_xing', '0', str(tmp)],
                   input=pcm, check=True)
    tmp.replace(out)
    return pid, len(audio) / sr


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--voice', required=True)
    ap.add_argument('--config', default='', help='pocket-tts YAML config to load instead of pocket.language')
    ap.add_argument('--jobs', type=int, default=max(1, (os.cpu_count() or 2) // 2))
    ap.add_argument('--only', default='', help='comma-separated clip ids to (re)make')
    ap.add_argument('--limit', type=int, default=0, help='make at most this many clips (for a trial run)')
    args = ap.parse_args()
    cfg = voice_config(args.voice)
    clips = ROOT / 'course-audio' / cfg['dir']
    clips.mkdir(parents=True, exist_ok=True)
    data = json.loads(PHRASES.read_text(encoding='utf-8'))
    wanted = {}
    for p in data['phrases']:
        pid = (p.get('ids') or {}).get(args.voice)
        if not pid:
            sys.exit(f'[pocket] phrases.json has no ids for {args.voice!r}: run npm run audio:harvest after adding the voice')
        wanted[pid] = p['key']
    if not args.only and not args.limit:
        for f in clips.glob('*.mp3'):
            if f.stem not in wanted:
                f.unlink()
    only = set(filter(None, args.only.split(',')))
    jobs = [(i, wanted[i], str(clips)) for i in only if i in wanted] if only else \
        [(i, k, str(clips)) for i, k in wanted.items() if not (clips / f'{i}.mp3').exists()]
    # Short phrases first: they are the most and the quickest, so most of the course is covered early.
    jobs.sort(key=lambda j: len(j[1]))
    if args.limit:
        jobs = jobs[:args.limit]
    print(f'[pocket] {args.voice}: {len(wanted)} phrases, {len(jobs)} clips to make with {args.jobs} workers', flush=True)
    if not jobs:
        return
    done, secs = 0, 0.0
    with ProcessPoolExecutor(args.jobs, initializer=_init, initargs=(cfg['language'], cfg['preset'], args.jobs, args.config or None)) as ex:
        for _, dur in ex.map(_make, jobs, chunksize=4):
            done += 1
            secs += dur
            if done % 250 == 0 or done == len(jobs):
                print(f'[pocket] {done}/{len(jobs)} clips, {secs / 60:.0f} min of audio', flush=True)



if __name__ == '__main__':
    main()
