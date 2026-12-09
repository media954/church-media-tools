# Import Styled Captions 2.5.9 logs

Sent from the panel's Send to GitHub button, 2026-12-09T22:50:14.689Z, premierepro 27.0.0 (build 88).

## Last import

```text
Import Styled Captions 2.5.9 · premierepro 27.0.0 (build 88)
When: 2026-12-09T22:49:59.789Z
What: Add captions
Result: Failed at track. Added and verified: 0.
Error: Every video track above your clips is in use, and this plugin can’t add tracks.
Settings: White single-word, Style default text, 1 words, word timing, start at playhead
Timeline: 1080×1350, 59.940 fps; video tracks: V1 1, V2 0, V3 1
Target: V4 (new track)
Steps:
  ok sequence
  ok preflight
  ok track
  ok track
  FAIL track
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
