# Caption placement evidence, December 9

Baseline: Media Tools 1.18.2, Import Styled Captions 2.1.2, commit a04a0d63565fc5d40544539e6b63efeae67e6eab. The installed Mac UXP package was com.mediatools.styledcaptions_2.1.2. Reports were recovered from that plugin's local storage. No private caption wording, sequence names or filesystem paths are needed to reproduce.

| UTC | Timing source | First cue frames | Attempt | Result |
| --- | --- | --- | --- | --- |
| 16:37:50.275 | Word | 0–83 | Gold, 21 cues | text-missing, zero verified |
| 16:38:02.152 | Cue, original timing | 0–35 | Gold, 21 cues | text-missing, zero verified |
| 16:38:33.080 | Word | 0–83 | Gold, 21 cues | text-missing, zero verified |

All three selected default fill, four words, timeline start, 1080 × 1350 at 59.940 fps. Sequence, preflight, track and template checks passed. Caption 1 was inserted and V3 gained the graphic. The scan exposed 20 controls belonging to Opacity, Motion and Vector Motion. It failed to find editable text and the incomplete graphic was removed. The file format and grouping changes did not alter the failing stage. These runs cover the Gold graphics route.

## Independent retry reproduction

Loaded the exact 2.1.2 host.jsx into a Node VM. Supplied a project root containing one imported item named probe.srt, an empty fake sequence, and a createCaptionTrack call counter. Called MT.captionTrack with the matching filename. It returned ok:true, already:true and made **zero** createCaptionTrack calls. This reproduces a distinct CEP retry issue. The three UXP failures above did not take this branch.

## Host evidence already in the repository

The Windows 26.2.2 run used the CEP host function directly and created a subtitle track from a 12-cue SRT. It did not exercise the panel's file picker, native graphic conversion or Mac 27. See [the host test history](../premiere-styled-captions.md). Earlier saved failure reports are in [issue 3](https://github.com/media954/church-media-tools/issues/3).