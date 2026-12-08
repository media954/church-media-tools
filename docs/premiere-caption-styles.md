# Caption looks in Premiere

Media Tools decides **where captions break** (Words per caption). Premiere decides **how they look**. The Captions SRT holds only the words and their times, so the font, colours and box are set once in Premiere, saved as a **Track Style**, and applied to each new SRT.

The steps follow Adobe's guide, [Create styles for captions](https://helpx.adobe.com/premiere/desktop/add-text-images/insert-captions/create-styles-for-captions.html) (updated January 2026). Menu names can differ slightly between Premiere versions.

## First time: make the style

1. In Media Tools, choose **Words per caption** (4 is the default) and make the captions. Use **Reveal Captions SRT** on the finished screen.
2. In Premiere, import the `<title> - Captions.srt` file (**File › Import**) and drag it onto the timeline above the video. Premiere makes a caption track from it.
3. Select the captions on that track in the Timeline.
4. In the **Properties** panel set:
   - the font family and its style (weight), for example **Arial** and **Bold**;
   - the size;
   - the text **Fill** colour, for example white;
   - alignment, for example the horizontal centre.
5. For a box behind the words, turn on **Background** where your version shows it, choose black, and set its opacity and size (padding). Leave it off for a clean look.
6. In the **Track style** menu, click **+** and choose **Create style**. Name it, for example *VF Box*, and choose **Save to Local styles** so other projects can use it. (*Save to Project* keeps it in this project only.)
7. Make other looks the same way, for example *VF Clean* with the background off.

In Media Tools, type the style name in **Premiere style**. It is only a reminder: the finished screen says which style to apply. Media Tools can't apply it.

## Every time after that

1. Make the captions, then **Reveal Captions SRT**.
2. Import the SRT and drag it onto the timeline.
3. Select its captions and choose your style from the **Track style** menu.

## Changing where captions break

Change **Words per caption**. If the recording already has captions, use **Rebuild SRT from Run NNN**. It makes a new run from the saved timings in a second, without transcribing again, and leaves the earlier runs as they are. Import the new SRT and apply the same style.

Subtitles that YouTube times only by whole sentences can't be split exactly. The preview marks those captions, and **Generate word timings for this excerpt** switches to transcribing on the Mac, which times every word.

## Checked so far

- The steps above match Adobe's guide. They have **not yet been tried in Premiere** for this project: import a four-word SRT, save *VF Box*, apply it to a second sequence, then save and apply a second style with the background off.
- Words per caption, the preview and rebuilding are covered by `Media Downloader/test_caption_limits.py`.
