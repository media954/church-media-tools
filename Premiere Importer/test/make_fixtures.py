"""Writes the importer's test files with Media Tools' own exporters, so they have exactly the shape the
editor will pick: a Captions SRT, a SEND FOR SHORTS transcript (word-timed and cue-only) and a
grouped-timings.json, under earlier names and under the 1.13.0 purpose-first names. Run it again after changing the exporters:

    python "Premiere Importer/test/make_fixtures.py"
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'Lyric Tools'))
from caption_groups import group_transcript, grouped_srt  # noqa: E402
import transcript_export  # noqa: E402

SOURCE = ROOT / 'Media Downloader' / 'fixtures'
OUT = Path(__file__).resolve().parent / 'fixtures'
LEAD, WORDS = 0.5, 4


def srt_cues(text):
    cues = []
    for block in re.split(r'\n\s*\n', text.strip()):
        lines = block.strip().splitlines()
        start, end = (sum(float(x) * 60 ** (2 - i) for i, x in enumerate(t.strip().replace(',', '.').split(':')))
                      for t in lines[1].split('-->'))
        cues.append({'start': start, 'end': end, 'text': ' '.join(lines[2:])})
    return cues


def main():
    OUT.mkdir(exist_ok=True)
    whisper = json.loads((SOURCE / 'sermon-words.json').read_text(encoding='utf-8'))
    duration = max(w['end'] for s in whisper['segments'] for w in s['words']) + 2
    cues = [{'start': s['start'], 'end': s['end'], 'text': s['text'].strip(),
             'words': [{'word': w['word'].strip(), 'start': w['start'], 'end': w['end']} for w in s['words']]}
            for s in whisper['segments']]
    transcript = {'kind': 'whisper', 'provider': 'Whisper'}
    share = transcript_export.share_document('Sunday Sermon', cues, 'word', transcript, duration, lead=LEAD,
                                             language='en', words=WORDS)
    (OUT / 'Sunday Sermon - SEND FOR SHORTS.json').write_text(json.dumps(share, indent=2, ensure_ascii=False) + '\n',
                                                              encoding='utf-8', newline='\n')
    grouped = group_transcript(whisper, LEAD, duration, WORDS)
    (OUT / 'Sunday Sermon - Captions.srt').write_text(grouped_srt(grouped), encoding='utf-8', newline='\n')
    (OUT / 'grouped-timings.json').write_text(json.dumps({
        'lead_seconds': LEAD, 'duration_seconds': duration,
        'grouping': 'Local rules; wording, musical emphasis and timing not verified', 'cues': grouped,
    }, indent=2, ensure_ascii=False) + '\n', encoding='utf-8', newline='\n')
    subtitle = srt_cues((SOURCE / 'sentence-subtitles.en.srt').read_text(encoding='utf-8'))
    cue_share = transcript_export.share_document('Sunday Welcome', subtitle, 'cue',
                                                 {'kind': 'youtube-uploaded', 'provider': 'YouTube'}, 12,
                                                 lead=LEAD, language='en', words=WORDS)
    (OUT / 'Sunday Welcome - SEND FOR SHORTS.json').write_text(json.dumps(cue_share, indent=2, ensure_ascii=False) + '\n',
                                                               encoding='utf-8', newline='\n')
    # The same files under the names runs get from 1.13.0 (purpose first), so both namings are tested.
    word_names, cue_names = transcript_export.file_names('Sunday Sermon'), transcript_export.file_names('Sunday Welcome')
    for source, target in (('Sunday Sermon - SEND FOR SHORTS.json', word_names['premiere']),
                           ('Sunday Sermon - Captions.srt', word_names['srt']),
                           ('Sunday Welcome - SEND FOR SHORTS.json', cue_names['premiere'])):
        (OUT / target).write_bytes((OUT / source).read_bytes())
    print('Wrote', ', '.join(sorted(p.name for p in OUT.iterdir())))


if __name__ == '__main__':
    main()
