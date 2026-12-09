# Import Styled Captions 2.5.0 logs

Sent from the panel's Send to GitHub button, 2026-12-09T18:44:55.795Z, premierepro 27.0.0 (build 88).

## Last import

```text
Import Styled Captions 2.5.0 · premierepro 27.0.0 (build 88)
When: 2026-12-09T18:44:08.737Z
What: Add captions
Result: Failed at track on caption 10 of 21 (frames 560–627). Added and verified: 9.
Error: The graphic didn’t land on V3 as expected (it has 10 clips, not 11; Premiere handed back 1 item). Video tracks after 1.5 s: V1 1, V2 1, V3 10. Handed back: video clip.
Cleanup: couldn’t take the graphic out: It is still on the timeline.
Settings: Gold with black box, Style default text, 4 words, word timing, start at timeline start
Timeline: 1080×1350, 59.940 fps; video tracks: V1 1, V2 1, V3 10
Target: V3 (earlier import)
Steps:
  ok sequence
  ok preflight
  ok track
  ok template (caption 10)
  ok insert (caption 10)
  FAIL track (caption 10)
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
