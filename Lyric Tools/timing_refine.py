"""Local, experimental English CTC alignment; never replaces transcript wording.
Raw word times are retained when acoustic evidence or ordering is questionable.
"""
from copy import deepcopy
from pathlib import Path
import json
import re
import subprocess
import numpy as np

from lyric_paths import ffmpeg, models_dir

ROOT = Path(__file__).resolve().parent


def ctc_path(emissions, tokens, blank=0):
    """Viterbi CTC path with optional unrelated audio before/after the text.
    Repeated labels must pass through blank. Returns token frame indices.
    """
    t_count = len(emissions)
    if not tokens or t_count < len(tokens):
        raise ValueError('Too little audio for the words.')
    labels = np.full(2 * len(tokens) + 1, blank, dtype=int)
    labels[1::2] = tokens
    n = len(labels)
    previous = np.full(n, -np.inf); previous[0] = 0
    trace = np.zeros((t_count, n), dtype=np.uint8)
    skip_allowed = (labels != blank) & (labels != np.roll(labels, 2))
    skip_allowed[:2] = False
    best, endpoint = -np.inf, None
    for t in range(t_count):
        one = np.r_[-np.inf, previous[:-1]]
        two = np.r_[-np.inf, -np.inf, previous[:-2]]
        two[~skip_allowed] = -np.inf
        choices = np.stack([previous, one, two])
        trace[t] = np.argmax(choices, axis=0)
        previous = np.max(choices, axis=0) + emissions[t, labels]
        # Free leading audio; text may start anywhere in its bounded window.
        previous[0] = 0
        # Stop at the last token: trailing silence/audio is not part of a word.
        if previous[-2] > best:
            best, endpoint = previous[-2], (t, n - 2)
    if endpoint is None or not np.isfinite(best):
        raise ValueError('No alignment path.')
    frames = [[] for _ in tokens]
    t, state = endpoint
    while t >= 0 and state > 0:
        if state % 2:
            frames[state // 2].append(t)
        state -= int(trace[t, state]); t -= 1
    if any(not f for f in frames):
        raise ValueError('Incomplete alignment.')
    return [sorted(f) for f in frames]


def normalized(word):
    return re.sub("[^A-Z']", '', word.upper().replace('’', "'"))


class Aligner:
    def __init__(self):
        import torch
        from transformers import Wav2Vec2ForCTC
        self.torch = torch
        torch.set_num_threads(min(4, torch.get_num_threads()))
        model = models_dir() / 'wav2vec2-base-960h'
        self.model = Wav2Vec2ForCTC.from_pretrained(str(model), local_files_only=True).eval()
        self.vocab = json.loads((model / 'vocab.json').read_text())
        self.blank = self.model.config.pad_token_id

    def align(self, audio, words, offset):
        text, ownership = [], []
        for i, word in enumerate(words):
            # Do not silently drop a digit, accented spelling or unknown token.
            raw = word['word'].strip()
            if re.search(r'\d|[^\x00-\x7f]', raw.replace('’', "'")):
                raise ValueError('Word contains characters unsupported by English aligner.')
            token = normalized(raw)
            if not token:
                raise ValueError('Word has no alignable letters.')
            if text:
                text.append('|'); ownership.append(None)
            for char in token:
                text.append(char); ownership.append(i)
        if any(c not in self.vocab for c in text):
            raise ValueError('Unsupported character.')
        samples = np.asarray(audio, dtype=np.float32)
        samples = (samples - samples.mean()) / np.sqrt(samples.var() + 1e-7)
        with self.torch.inference_mode():
            logits = self.model(self.torch.from_numpy(samples)[None]).logits[0]
            emission = logits.log_softmax(-1).cpu().numpy()
        tokens = [self.vocab[c] for c in text]
        frames = ctc_path(emission, tokens, self.blank)
        # Wav2Vec2 encoder has a 320-sample stride and 400-sample receptive field.
        stride = int(np.prod(self.model.config.conv_stride))
        receptive, jump = 1, 1
        for kernel, step in zip(self.model.config.conv_kernel, self.model.config.conv_stride):
            receptive += (kernel - 1) * jump; jump *= step
        gathered = [[] for _ in words]; scores = [[] for _ in words]
        for idx, owner in enumerate(ownership):
            if owner is None:
                continue
            gathered[owner].extend(frames[idx])
            scores[owner].append(float(np.exp(emission[frames[idx], tokens[idx]].mean())))
        result = []
        for i, original in enumerate(words):
            fs = gathered[i]
            result.append(dict(original, start=round(offset + min(fs)*stride/16000, 3),
                               end=round(offset + min(len(audio), max(fs)*stride+receptive)/16000, 3),
                               alignment_score=round(float(np.mean(scores[i])), 4)))
        return result


def validate_candidate(old, new, lower, upper):
    if len(old) != len(new):
        return 'Word count changed.'
    previous = lower
    for a, b in zip(old, new):
        if a['word'] != b['word']:
            return 'Wording changed.'
        if not np.isfinite(b['start']) or not np.isfinite(b['end']) or b['start'] < previous or b['end'] <= b['start'] or b['end'] > upper:
            return 'Out-of-order or out-of-bounds alignment.'
        previous = b['start']
        if b['alignment_score'] < .02:
            return 'Weak acoustic match.'
    if np.mean([w['alignment_score'] for w in new]) < .2:
        return 'Weak acoustic match.'
    return None


def context_indices(segments, center, duration_limit=32):
    """Include nearby transcript phrases, never using old neighbors as hard bounds."""
    ids = [center]
    for neighbor in (center-1, center+1):
        if 0 <= neighbor < len(segments) and segments[neighbor].get('words'):
            proposed = sorted(ids + [neighbor])
            words = [w for i in proposed for w in segments[i]['words']]
            if words[-1]['end'] - words[0]['start'] <= duration_limit:
                ids = proposed
    return ids


def reconcile(segments, proposals, reasons):
    """Reject conflicting changes together; never silently clamp times or drop words."""
    accepted = {i for i, p in proposals.items() if p is not None}
    while True:
        conflicts = set()
        previous, previous_i = None, None
        for i, segment in enumerate(segments):
            words = proposals[i] if i in accepted else segment.get('words', [])
            if not words:
                continue
            if previous is not None and words[0]['start'] < previous:
                conflicts.update(j for j in (previous_i, i) if j in accepted)
            previous, previous_i = words[-1]['start'], i
        if not conflicts:
            break
        for i in conflicts:
            reasons[i] = 'Neighboring phrase timings conflict; original retained for review.'
        accepted -= conflicts
    return accepted


def refine(source, data):
    if data.get('language', 'en') != 'en':
        return deepcopy(data), {'status': 'skipped', 'reason': 'English alignment only.'}
    decoded = subprocess.run([str(ffmpeg()), '-v', 'error', '-i', str(source),
                              '-f', 'f32le', '-ac', '1', '-ar', '16000', '-'], capture_output=True, check=True)
    audio = np.frombuffer(decoded.stdout, dtype='<f4').copy()
    return refine_audio(audio, data, Aligner())


def refine_audio(audio, data, aligner):
    """Two contexts must agree before accepting large shifts; scores aren't proof."""
    duration = len(audio) / 16000
    segments = data['segments']
    proposals, reasons, details = {}, {}, {}
    cache = {}

    def attempt(ids, padding):
        key = (tuple(ids), padding)
        if key not in cache:
            words = [w for j in ids for w in segments[j]['words']]
            start = max(0, words[0]['start'] - padding)
            end = min(duration, words[-1]['end'] + padding)
            try:
                if not .2 <= end-start <= 45:
                    raise ValueError('Context too long/short for bounded alignment.')
                candidate = aligner.align(audio[int(start*16000):int(end*16000)], words, start)
                # Check structure for the entire context; score each target separately.
                structural = [dict(w, alignment_score=1.) for w in candidate]
                reason = validate_candidate(words, structural, start, end)
                if reason:
                    raise ValueError(reason)
                cache[key] = (candidate, None)
            except ValueError as exc:
                cache[key] = (None, str(exc))
        return cache[key]

    for i, segment in enumerate(segments):
        # Progress for the Media Tools app; harmless in Terminal.
        print(f'VFFRACTION {i / max(1, len(segments)):.4f}', flush=True)
        old = segment.get('words', [])
        if not old:
            continue
        ids = context_indices(segments, i)
        offset = sum(len(segments[j]['words']) for j in ids if j < i)
        candidate = None
        reason = 'No reliable alignment.'
        attempts = []
        first = None
        # Larger context retry is reserved for weak/disagreeing/large-shift estimates.
        for padding in (1.2, 3.5):
            all_words, error = attempt(ids, padding)
            trial = all_words[offset:offset+len(old)] if all_words else None
            error = error or validate_candidate(old, trial, 0, duration)
            attempts.append({'padding_seconds': padding, 'reason': error, 'words': trial})
            if error:
                reason = error
                continue
            shift = max(abs(a['start']-b['start']) for a,b in zip(old,trial))
            if first is None and shift <= 1.5:
                candidate, reason = trial, None
                break
            if first is not None:
                disagreement = max(abs(a['start']-b['start']) for a,b in zip(first,trial))
                if disagreement <= .25:
                    candidate, reason = trial, None
                else:
                    reason = 'Alignment changes with context; review original timing.'
                break
            first = trial
            reason = 'Large timing correction needs agreement from another context.'
        proposals[i], reasons[i], details[i] = candidate, reason, attempts
        print(f'Timing pass {i+1}/{len(segments)}: ' + ('candidate aligned' if candidate else 'needs review'), flush=True)

    accepted = reconcile(segments, proposals, reasons)
    result = deepcopy(data)
    report = {'status': 'experimental', 'version': 2, 'accepted': len(accepted),
              'retained': len(proposals)-len(accepted), 'segments': []}
    for i in proposals:
        old = segments[i]['words']
        candidate = proposals[i]
        if i in accepted:
            words = deepcopy(candidate)
            for a, b in zip(old, words):
                b['original_start'], b['original_end'] = a['start'], a['end']
                if abs(a['start']-b['start']) > .35:
                    b['timing_note'] = 'Timing changed by more than 0.35 seconds; review.'
            result['segments'][i].update(words=words, start=words[0]['start'], end=words[-1]['end'])
        else:
            for word in result['segments'][i]['words']:
                word['timing_note'] = 'Original timing retained: ' + str(reasons[i])
        report['segments'].append({'segment': i+1, 'accepted': i in accepted,
                                  'reason': reasons[i], 'original_words': deepcopy(old),
                                  'candidate_words': candidate, 'attempts': details[i]})
    return result, report
