"""Step 3 of the natural-voice audio: check pronunciation with speech recognition.

    python3 -m venv .scratch/asr && .scratch/asr/bin/pip install faster-whisper num2words
    .scratch/asr/bin/python scripts/audio/check.py [--only ID,ID] [--limit N]

Every clip is transcribed by Whisper large-v3-turbo (German) and the transcript is compared word by
word with the course text. Clips are packed into ~25-second batches with pauses between them, which
makes the check several times faster than one clip at a time; words are mapped back to their clip.

Writes course-audio/check-report.json: for every clip with a word the recogniser heard differently,
the course text, what was heard and the share of words that matched. Numbers written as digits by
the recogniser are spelled out first, so "13,50" vs "dreizehn Euro fünfzig" isn't counted as wrong
twice. A flagged clip is not always a wrong clip (recognisers mishear too); listen, then add a
respelling to scripts/audio/lexicon.json and regenerate the clip if the voice is really wrong.
"""
import argparse, difflib, json, re, subprocess, sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
PHRASES = ROOT / 'course-audio' / 'phrases.json'
CLIPS = ROOT / 'course-audio' / 'clips'
REPORT = ROOT / 'course-audio' / 'check-report.json'
SR = 16000
GAP = np.zeros(int(SR * 1.0), np.float32)
WINDOW = 25.0


def load(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32)


def words(text):
    from num2words import num2words
    t = text.lower().replace('ß', 'ss')
    t = re.sub(r'(\d+),(\d+)', r'\1 \2', t)
    t = re.sub(r'(\d+)\.(\d+)', r'\1 \2', t)
    t = re.sub(r'\d+', lambda m: ' ' + num2words(int(m.group()), lang='de') + ' ', t)
    t = re.sub(r"[^a-zäöü' ]+", ' ', t.replace('-', ' '))
    return t.split()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--only', default='')
    ap.add_argument('--limit', type=int, default=0)
    ap.add_argument('--threads', type=int, default=4)
    ap.add_argument('--skip-generated', action='store_true', help='skip number and price words made by the games')
    args = ap.parse_args()
    from faster_whisper import WhisperModel
    phrases = json.loads(PHRASES.read_text(encoding='utf-8'))['phrases']
    only = set(filter(None, args.only.split(',')))
    todo = [p for p in phrases if (not only or p['id'] in only) and (CLIPS / f"{p['id']}.mp3").exists()
            and not (args.skip_generated and p['where'] == ['gen'])]
    if args.limit:
        todo = todo[:args.limit]
    model = WhisperModel('large-v3-turbo', device='cpu', compute_type='int8', cpu_threads=args.threads)

    # Pack clips into windows.
    batches, cur, dur = [], [], 0.0
    for p in todo:
        a = load(CLIPS / f"{p['id']}.mp3")
        d = len(a) / SR + 1.0
        if cur and dur + d > WINDOW:
            batches.append(cur); cur, dur = [], 0.0
        cur.append((p, a)); dur += d
    if cur:
        batches.append(cur)

    flagged, checked = [], 0
    for bi, batch in enumerate(batches):
        audio = np.concatenate([x for _, a in batch for x in (a, GAP)])
        segs, _ = model.transcribe(audio, language='de', beam_size=1, vad_filter=False,
                                   condition_on_previous_text=False, without_timestamps=True)
        hyp = words(' '.join(s.text for s in segs))
        ref, owner = [], []
        for ci, (p, _) in enumerate(batch):
            w = words(p['key'])
            ref += w; owner += [ci] * len(w)
        bad = [0] * len(batch)
        heard = [[] for _ in batch]
        sm = difflib.SequenceMatcher(a=ref, b=hyp, autojunk=False)
        for op, i1, i2, j1, j2 in sm.get_opcodes():
            if op == 'equal':
                for i, j in zip(range(i1, i2), range(j1, j2)):
                    heard[owner[i]].append(hyp[j])
                continue
            who = sorted({owner[i] for i in range(i1, i2)}) or [owner[max(0, i1 - 1)] if ref else 0]
            for ci in who:
                bad[ci] += max(1, sum(1 for i in range(i1, i2) if owner[i] == ci))
            heard[who[0]] += hyp[j1:j2]
        for ci, (p, _) in enumerate(batch):
            n = max(1, sum(1 for o in owner if o == ci))
            if bad[ci]:
                flagged.append({'id': p['id'], 'text': p['key'], 'heard': ' '.join(heard[ci]),
                                'match': round(max(0.0, 1 - bad[ci] / n), 2), 'where': p['where'][:3]})
        checked += len(batch)
        print(f'[check] {bi + 1}/{len(batches)} batches, {checked} clips, {len(flagged)} flagged', flush=True)

    flagged.sort(key=lambda f: f['match'])
    REPORT.write_text(json.dumps({'checked': checked, 'flagged': len(flagged), 'clips': flagged},
                                 ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(f'[check] {checked} clips checked, {len(flagged)} flagged → {REPORT}')


if __name__ == '__main__':
    sys.exit(main())
