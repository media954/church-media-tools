# Import Styled Captions 2.5.9 logs

Sent from the panel's Send to GitHub button, 2026-12-09T22:52:05.050Z, premierepro 27.0.0 (build 88).

## Last import

```text
Import Styled Captions 2.5.9 · premierepro 27.0.0 (build 88)
When: 2026-12-09T22:51:40.649Z
What: Add captions
Result: Failed at track on caption 53 of 72 (frames 1001–1008). Added and verified: 52.
Error: Premiere handed back 1 item, but no new graphic showed up at frame 1001 on V3 within 10 s, nor after inserting it again (V3 has 52 clips, it had 52). Other tracks: unchanged. Video tracks now: V1 1, V2 1, V3 52. Handed back: video clip.
Cleanup: no graphic of this caption is on V3, so nothing was removed
Settings: White single-word, Style default text, 1 words, word timing, start at playhead
Timeline: 1080×1350, 59.940 fps; video tracks: V1 1, V2 1, V3 0
Target: V3 (empty track)
Steps:
  ok sequence
  ok preflight
  ok track
  ok track
  ok template (caption 1)
  ok insert (caption 1)
  ok track (V3 gained the graphic (frames 0–81, start 0 ticks (asked 0), name another (7 characters)); other tracks unchanged)
  ok text (caption 1)
  ok length (caption 1)
  ok name (caption 1)
  ok readback (times and name checked; the words are in the caption’s template copy, not read back from Premiere)
  ok readback (caption 1)
  FAIL insert (caption 53: nothing showed in 10 s, so it was inserted again; that one didn’t show either)
  FAIL track (caption 53)
Timings (ms, last 40 captions):
  c13 insert 2, seen 1, text 0, length 4, name 3 = 10 ok
  c14 insert 5, seen 1, text 0, length 8, name 6 = 20 ok
  c15 insert 4, seen 1, text 0, length 9, name 5 = 19 ok
  c16 insert 3, seen 1, text 0, length 8, name 3 = 15 ok
  c17 insert 2, seen 2, text 0, length 10, name 4 = 18 ok
  c18 insert 2, seen 2, text 0, length 10, name 4 = 18 ok
  c19 insert 3, seen 1, text 0, length 6, name 3 = 13 ok
  c20 insert 4, seen 2, text 0, length 7, name 4 = 17 ok
  c21 insert 2, seen 5, text 0, length 2, name 5 = 14 ok
  c22 insert 3, seen 1, text 0, length 2, name 4 = 10 ok
  c23 insert 7, seen 1, text 0, length 8, name 6 = 22 ok
  c24 insert 3, seen 5, text 0, length 3, name 3 = 14 ok
  c25 insert 2, seen 1, text 0, length 9, name 3 = 15 ok
  c26 insert 3, seen 6, text 0, length 2, name 4 = 15 ok
  c27 insert 3, seen 6, text 0, length 5, name 5 = 19 ok
  c28 insert 2, seen 6, text 0, length 5, name 6 = 19 ok
  c29 insert 3, seen 7, text 0, length 2, name 7 = 19 ok
  c30 insert 2, seen 1, text 0, length 10, name 4 = 17 ok
  c31 insert 2, seen 2, text 0, length 6, name 4 = 14 ok
  c32 insert 2, seen 2, text 0, length 6, name 5 = 15 ok
  c33 insert 2, seen 8, text 0, length 2, name 8 = 20 ok
  c34 insert 3, seen 8, text 0, length 3, name 7 = 21 ok
  c35 insert 2, seen 2, text 0, length 12, name 6 = 22 ok
  c36 insert 3, seen 9, text 0, length 19, name 4 = 35 ok
  c37 insert 3, seen 6, text 0, length 7, name 6 = 22 ok
  c38 insert 3, seen 1, text 0, length 3, name 17 = 24 ok
  c39 insert 3, seen 2, text 0, length 8, name 7 = 20 ok
  c40 insert 3, seen 2, text 0, length 16, name 7 = 28 ok
  c41 insert 3, seen 2, text 0, length 7, name 5 = 17 ok
  c42 insert 2, seen 3, text 0, length 13, name 6 = 24 ok
  c43 insert 3, seen 2, text 0, length 8, name 6 = 19 ok
  c44 insert 3, seen 9, text 0, length 3, name 6 = 21 ok
  c45 insert 2, seen 8, text 0, length 8, name 5 = 23 ok
  c46 insert 2, seen 3, text 0, length 15, name 6 = 26 ok
  c47 insert 2, seen 9, text 0, length 8, name 7 = 26 ok
  c48 insert 3, seen 2, text 0, length 3, name 24 = 32 ok
  c49 insert 3, seen 10, text 0, length 4, name 5 = 22 ok
  c50 insert 3, seen 9, text 0, length 8, name 8 = 28 ok
  c51 insert 3, seen 2, text 0, length 9, name 8 = 22 ok
  c52 insert 3, seen 10, text 0, length 8, name 6 = 27 ok
```

## Test graphics

```text
Insert test graphics, 2026-12-09T22:36:36.775Z
premierepro 27.0.0 (build 88); plugin 2.5.6
Templates: Premiere-authored MOGRTs (authorApp ppro), a copy per caption with its words written in, inserted with insertMogrtFromPath (UXP plugin)
Timeline: 1080×1350 (the templates’ own size ✓), 59.940 fps
Video tracks: V1 1, V2 1, V3 21
Every video track above your clips is in use, and this plugin can’t add tracks. Add an empty video track (Sequence › Add Tracks…), then try again.
```

## Last timeline transcription

```text
Import Styled Captions 2.5.9 · premierepro 27.0.0 (build 88)
When: 2026-12-09T22:49:25.024Z
What: Load the last transcription
Timeline: 59.940 fps, starts at frame 0, 1446 frames long
Audio sent: 2026-12-09T21:45:40.508Z, range from selection, starting at frame 0
Media Downloader:
  1.5 s  done
  done with version 1, updated 1796852748.681921
Captions file: .json, 8932 characters
Read: 9 cues, 72 words, word timing, 0.000–23.340 s
Placement: where the audio is, frame 0
Result: Done. The captions are loaded; nothing is on the timeline until Add.
```

## Update checks

```text
22:49:22 check (on opening), premiere, panel 2.5.9
22:49:22 GitHub answered 200
22:49:22 latest is 2.5.9; this panel is 2.5.9
22:49:22 no update offered
```
