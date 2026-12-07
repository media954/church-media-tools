"""Small, local A/B timing preview; no remote requests or automatic playback."""
import html
import json
from pathlib import Path


def write_review(folder, source, raw, aligned, report):
    rows = []
    for i, (a, b) in enumerate(zip(raw.get('segments', []), aligned.get('segments', []))):
        aw, bw = a.get('words', []), b.get('words', [])
        if not aw or not bw:
            continue
        sizes = b.get('group_word_counts') or [len(bw)]
        cursor = 0
        for size in sizes:
            original, trial = aw[cursor:cursor+size], bw[cursor:cursor+size]
            cursor += size
            notes = list(dict.fromkeys(w['timing_note'] for w in trial if w.get('timing_note')))
            rows.append({'text': ' '.join(w['word'].strip() for w in trial),
                         'old': original[0]['start'], 'new': trial[0]['start'],
                         'end': max(original[-1]['end'], trial[-1]['end']),
                         'note': ' '.join(notes) or 'Passed automatic checks; not audio-verified.'})
    payload = json.dumps(rows, ensure_ascii=False).replace('<', '\\u003c')
    page = '''<!doctype html><html lang="en"><meta charset="utf-8"><title>Timing trial comparison</title>
<style>body{font:17px/1.6 system-ui;max-width:900px;margin:35px auto;padding:0 24px;background:#15202b;color:#f0f4f8}audio{width:100%}header{position:sticky;top:0;background:#15202b;padding:12px 0}#lyric{min-height:60px;font-size:26px;font-weight:700}button,select{font:inherit;padding:7px;margin:4px;border-radius:6px}td,th{padding:10px;text-align:left;border-bottom:1px solid #456}small{color:#bccbd8}</style>
<h1>Compare lyric timing</h1><p>This trial is not verified against singing. Accepted changes passed automatic checks; that does not prove they are better. No reading lead is applied in this comparison.</p>
<header><audio id="audio" controls src="SOURCE"></audio><label>Preview <select id="mode"><option value="new">Timing trial</option><option value="old">Original Whisper</option></select></label><div id="lyric"></div></header>
<p>Choose a row to replay from just before its start. Compare both modes. The exported SRT uses your chosen reading lead and holds each phrase until the next.</p><table><thead><tr><th>Phrase</th><th>Original</th><th>Trial</th><th>Review notes</th></tr></thead><tbody id="rows"></tbody></table>
<script>const data=PAYLOAD,a=document.getElementById('audio'),mode=document.getElementById('mode');for(const r of data){const tr=document.createElement('tr'),td=document.createElement('td');td.textContent=r.text;tr.append(td);for(const key of ['old','new']){const cell=document.createElement('td'),button=document.createElement('button');button.textContent=r[key].toFixed(2)+'s';button.onclick=()=>{mode.value=key;a.currentTime=Math.max(0,r[key]-.6);a.play().catch(()=>{})};cell.append(button);tr.append(cell)}const note=document.createElement('td');note.textContent=r.note;tr.append(note);document.getElementById('rows').append(tr)}function update(){const key=mode.value;let line='';for(const r of data){if(a.currentTime>=r[key])line=r.text;else break}document.getElementById('lyric').textContent=line}a.ontimeupdate=update;mode.onchange=update;</script></html>'''
    page = page.replace('SOURCE', html.escape(Path(source).resolve().as_uri(), quote=True)).replace('PAYLOAD', payload)
    (folder / 'REVIEW - Timing Comparison.html').write_text(page, encoding='utf-8')
