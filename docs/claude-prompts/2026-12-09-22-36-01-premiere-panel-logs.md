# Import Styled Captions 2.5.6 logs

Sent from the panel's Send to GitHub button, 2026-12-09T22:36:01.149Z, premierepro 27.0.0 (build 88).

## Last import

```text
Import Styled Captions 2.5.6 · premierepro 27.0.0 (build 88)
When: 2026-12-09T22:35:44.479Z
What: Add captions
Result: Failed at readback on caption 22 of 72 (frames 394–421). Added and verified: 21.
Error: Asked for frames 394–421, got 394–475.
Cleanup: the half-made graphic was taken out again. After it, all 21 captions checked before it are still as they were
Settings: White single-word, Style default text, 1 words, word timing, start at the transcribed audio
Timeline: 1080×1350, 59.940 fps; video tracks: V1 1, V2 1, V3 17
Target: V3 (earlier import)
Steps:
  ok sequence
  ok preflight
  ok track
  ok track
  ok track
  ok template (caption 18)
  ok insert (caption 18)
  ok insert (caption 18)
  ok insert (caption 18: nothing showed in 10 s, so it was inserted again; that one showed)
  ok track (V3 gained the graphic (frames 299–380, start 1267112246400 ticks (asked 1267112246400), name another (7 characters)); other tracks unchanged)
  ok text (caption 18)
  ok length (caption 18)
  ok name (caption 18)
  ok readback (times and name checked; the words are in the caption’s template copy, not read back from Premiere)
  ok readback (caption 18)
  FAIL readback (caption 22)
Timings (ms, last 5 captions):
  c18 insert 2, seen 11110, text 3, length 6, name 4 = 11125 ok
  c19 insert 2, seen 1, text 0, length 5, name 5 = 13 ok
  c20 insert 2, seen 1, text 0, length 1, name 2 = 6 ok
  c21 insert 3, seen 2, text 0, length 3, name 9 = 17 ok
  c22 insert 3, seen 1, text 0, length 3 = 16 FAIL readback
```

## Test graphics

```text
Insert test graphics, 2026-12-09T18:44:50.336Z
premierepro 27.0.0 (build 88); plugin 2.5.0
Templates: Premiere-authored MOGRTs (authorApp ppro), a copy per caption with its words written in, inserted with insertMogrtFromPath (UXP plugin)
Timeline: 1080×1350 (the templates’ own size ✓), 59.940 fps
Video tracks: V1 1, V2 1, V3 10
Test track: V4 (new)
Text colour: Style default (#E8B84A)

Gold with black box: prepared template found ✓
Gold with black box: FAILED at insert ✗ Invalid parameter.
Cleanup: nothing to take out

White single-word: prepared template found ✓
White single-word: FAILED at insert ✗ Invalid parameter.
Cleanup: nothing to take out

Other clips moved: no ✓

Next, by hand: check both look like the designs, drag the glow onto the white one if it has none, edit one caption’s text, save, close and reopen the project, and check they are still editable. Then delete them.
```

## Last timeline transcription

```text
Import Styled Captions 2.5.6 · premierepro 27.0.0 (build 88)
When: 2026-12-09T22:35:33.923Z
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
