# Caption looks in Premiere

This page is for the **Captions SRT**. (For styled graphics with your own words per caption, use the Import Styled
Captions panel instead: [premiere-styled-captions.md](premiere-styled-captions.md).) The SRT groups up to 4 words per
caption. Premiere decides **how they look**. The Captions SRT holds only the words and their times, so the font, colours and box are set once in Premiere, saved as a **Track Style**, and applied to each new SRT.

The steps follow Adobe's guide, [Create styles for captions](https://helpx.adobe.com/premiere/desktop/add-text-images/insert-captions/create-styles-for-captions.html) (updated January 2026). Menu names can differ slightly between Premiere versions.

## First time: make the style

1. In Media Tools, make the captions. On the finished screen, open **Other files** and click **Show SRT file**.
2. In Premiere, import the `02 - CAPTIONS SRT - <title>.srt` file (`<title> - Captions.srt` in runs made before 1.13.0) (**File › Import**) and drag it onto the timeline above the video. Premiere makes a caption track from it.
3. Select the captions on that track in the Timeline.
4. In the **Properties** panel set:
   - the font family and its style (weight), for example **Arial** and **Bold**;
   - the size;
   - the text **Fill** colour, for example white;
   - alignment, for example the horizontal centre.
5. For a box behind the words, turn on **Background** where your version shows it, choose black, and set its opacity and size (padding). Leave it off for a clean look.
6. In the **Track style** menu, click **+** and choose **Create style**. Name it, for example *VF Box*, and choose **Save to Local styles** so other projects can use it. (*Save to Project* keeps it in this project only.)
7. Make other looks the same way, for example *VF Clean* with the background off.

## Every time after that

1. Make the captions, then **Other files › Show SRT file**.
2. Import the SRT and drag it onto the timeline.
3. Select its captions and choose your style from the **Track style** menu.

## Changing where captions break

Since 1.14.0 the words per caption are chosen in Premiere, in the **Import Styled Captions** panel, from the
`01 - PREMIERE CAPTIONS` file; Media Tools no longer has that setting. The SRT always groups up to 4 words.

Subtitles that YouTube times only by whole sentences can't be split exactly. The Captions page says so when you choose
them, and **Generate word timings for this excerpt** switches to transcribing on the Mac, which times every word.

## Checked so far

- The steps above match Adobe's guide. They have **not yet been tried in Premiere** for this project: import a four-word SRT, save *VF Box*, apply it to a second sequence, then save and apply a second style with the background off.
- Grouping, the retired words setting and rebuilding are covered by `Media Downloader/test_caption_limits.py`.
