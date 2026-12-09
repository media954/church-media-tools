# Import Styled Captions 2.5.7 logs

Sent from the panel's Send to GitHub button, 2026-12-09T22:42:36.496Z, premierepro 27.0.0 (build 88).

## Last import

```text
Import Styled Captions 2.5.7 · premierepro 27.0.0 (build 88)
When: 2026-12-09T22:41:47.144Z
What: Add captions
Result: Failed at length on caption 47 of 72 (frames 873–888). Added and verified: 46.
Error: A nullptr was dereferenced. (while making the length change) Then the graphic couldn’t be found again on V2 (it isn’t there).
Cleanup: no graphic of this caption is on V2 any more, so nothing was removed. After it, all 46 captions checked before it are still as they were
Settings: White single-word, Style default text, 1 words, word timing, start at the transcribed audio
Timeline: 1080×1350, 59.940 fps; video tracks: V1 1, V2 0, V3 0
Target: V2 (empty track)
Steps:
  ok sequence
  ok preflight
  ok track
  ok track
  ok template (caption 1)
  ok insert (caption 1)
  ok track (V2 gained the graphic (frames 0–81, start 0 ticks (asked 0), name another (7 characters)); other tracks unchanged)
  ok text (caption 1)
  ok length (caption 1)
  ok name (caption 1)
  ok readback (times and name checked; the words are in the caption’s template copy, not read back from Premiere)
  ok readback (caption 1)
  ok name (caption 29 on try 2: Premiere said yes to the name change, but it didn’t take (frames 517–537, name another (7 characters)).)
  ok length (caption 46 on try 2: Premiere said yes to the length change, but it didn’t take (frames 848–929, name another (7 characters)).)
  FAIL length (caption 47)
Timings (ms, last 40 captions):
  c8 insert 3, seen 2, text 0, length 3, name 2 = 10 ok
  c9 insert 3, seen 3, text 0, length 2, name 6 = 14 ok
  c10 insert 2, seen 5, text 0, length 11, name 13 = 31 ok
  c11 insert 2, seen 5, text 0, length 2, name 3 = 12 ok
  c12 insert 3, seen 1, text 0, length 5, name 4 = 13 ok
  c13 insert 2, seen 2, text 0, length 4, name 4 = 12 ok
  c14 insert 3, seen 10, text 0, length 6, name 6 = 25 ok
  c15 insert 2, seen 1, text 0, length 7, name 8 = 18 ok
  c16 insert 2, seen 1, text 0, length 13, name 5 = 21 ok
  c17 insert 3, seen 2, text 0, length 7, name 4 = 16 ok
  c18 insert 3, seen 1, text 0, length 14, name 4 = 22 ok
  c19 insert 4, seen 8, text 0, length 9, name 4 = 25 ok
  c20 insert 3, seen 3, text 0, length 5, name 5 = 16 ok
  c21 insert 1, seen 1, text 0, length 8, name 4 = 14 ok
  c22 insert 2, seen 2, text 0, length 1, name 3 = 8 ok
  c23 insert 8, seen 4, text 0, length 6, name 5 = 23 ok
  c24 insert 2, seen 1, text 0, length 2, name 7 = 12 ok
  c25 insert 2, seen 1, text 0, length 14, name 4 = 21 ok
  c26 insert 2, seen 2, text 0, length 7, name 6 = 17 ok
  c27 insert 3, seen 1, text 0, length 2, name 3 = 9 ok
  c28 insert 6, seen 6, text 0, length 10, name 3 = 25 ok
  c29 insert 2, seen 2, text 0, length 2, name 1975 = 1981 ok
  c30 insert 2, seen 3, text 0, length 2, name 16 = 23 ok
  c31 insert 2, seen 2, text 0, length 6, name 5 = 15 ok
  c32 insert 3, seen 6, text 0, length 3, name 3 = 15 ok
  c33 insert 2, seen 6, text 0, length 5, name 6 = 19 ok
  c34 insert 3, seen 6, text 0, length 2, name 4 = 15 ok
  c35 insert 2, seen 1, text 0, length 2, name 16 = 21 ok
  c36 insert 2, seen 2, text 0, length 2, name 14 = 20 ok
  c37 insert 3, seen 1, text 0, length 3, name 8 = 15 ok
  c38 insert 2, seen 2, text 0, length 12, name 8 = 24 ok
  c39 insert 2, seen 7, text 0, length 8, name 4 = 21 ok
  c40 insert 2, seen 2, text 0, length 2, name 17 = 23 ok
  c41 insert 2, seen 2, text 0, length 13, name 6 = 23 ok
  c42 insert 2, seen 8, text 0, length 3, name 5 = 18 ok
  c43 insert 2, seen 2, text 0, length 14, name 6 = 24 ok
  c44 insert 2, seen 2, text 0, length 3, name 21 = 28 ok
  c45 insert 2, seen 3, text 0, length 2, name 11 = 18 ok
  c46 insert 3, seen 8, text 0, length 1981, name 8 = 2000 ok
  c47 insert 3, seen 3, text 0 = 1954 FAIL length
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
Import Styled Captions 2.5.7 · premierepro 27.0.0 (build 88)
When: 2026-12-09T22:41:40.576Z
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
