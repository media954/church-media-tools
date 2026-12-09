# Mac review of Import Styled Captions 2.2.0

Reviewed the source at 13b1435 and the [Mac check request](2026-12-09-mac-checks-request.md). Local inventory verified macOS 27.2.1 (26B131), Premiere Pro 27.0.0 (app bundle build 27.0.0.88), and the installed UXP panel at 2.1.2. The following results are from source probes using in-memory mocks. All live 2.2.0 host checks in the request remain **not run**, including both file dialogs, actual SRT disk bytes, existing Subtitle track overwrite and Undo, placement/timecode checks, style and conversion, save/reopen, and the Media Tools end-to-end handoff. No test touched a Premiere project.

## 1. Fix the upgrade path first

**Fail in source probe.** With fresh preferences 2.2.0 selects SRT file to import. On the Mac's existing 2.1.2 preferences, `output` is already `graphics`. The 2.2.0 `savedLook` and `outputOf` functions keep that value because Graphics remains a valid option. The installed panel saved that value on all three failed attempts. An editor upgrading from 2.1.2 can see Add captions to timeline again, hit the same TextLayer error, and never encounter the new SRT action.

1. In `Premiere Importer/plugin/main.js`, migrate the legacy output preference when loading the look. Use a preference schema or first-run migration marker so 2.1.2 settings start on the safe route for the current backend. Retain a deliberate output selection made after migration.
2. Preserve the preset, grouping, fill preference and placement fields. Show the output route and its action label immediately on startup.
3. Seed a test with the actual legacy preference shape: preset gold, maxWords 4, cueMode keep, placement start, colour style, output graphics. Expect SRT in UXP and Captions track for any legacy CEP configuration that needs migration. Add cases for a fresh profile and an explicit post-migration selection. Update the defaults claim in the guide once the migration passes.

## 2. Resolve the CEP path and retry issues

**Pass in source probe.** The second sequence ID check prevented placement when the sequence changed from A to B between the two reads. The mock saw zero createCaptionTrack calls. The check is in the right location. Include project identity as well if available, and cover an actual switch with the panel open and duplicate sequence names.

**Fail in path comparator probe.** In `host.jsx`, `MT.samePath` treats `/Volumes/CaseSensitive/A.srt` and `/Volumes/CaseSensitive/a.srt` as the same file. A path through a symlink or alias can also fail to match its equivalent path. Prefer a supported canonical identity or exact normalized path on Mac. Add a case-insensitive fallback only where the filesystem comparison is known to permit it. Avoid claiming a match from a lowercased string on a case-sensitive volume. Test a symlinked Desktop, external volume and differing case.

**Needs a clearer retry state.** A matching project item produced `already:true` even with no placement call. Change the message to “SRT already in the project. Timeline placement could not be verified.” In `main.js`, present an explicit placement confirmation tied to the current import and timeline. Clear it when the file, target, output or timing settings change, and after consuming it. A changed selection can leave the old id armed in memory today and returning to it can force placement with an ordinary Add. Keep a distinct retry message after a known caption-track refusal. Put the Windows-observed overwrite behavior next to the confirmation and verify its Mac behavior on a spare timeline.

## 3. Check SRT bytes at the boundary

**Pass for source generation only.** Running the real `toSrt` with two adjacent cues, including accented text, produced CRLF lines. Encoding a BOM-prefixed copy as UTF-8 yields the expected prefix `ef bb bf 31 0d 0a`. Actual UXP and CEP writes still need the Mac host check. Use the synthetic fixture with visible non-ASCII characters. Compare bytes on disk and verify import, cancellation, exact first/last cue times, and a playhead offset applied once. If a host writes unexpected bytes, isolate that writer before changing cue timing.

## 4. Correct the release claims

The detailed guide attributes the normal Windows picker and Add-button run to 2.1.2, and attributes the 2.2.0 run to a direct host-function call. The 1.19.0 changelog bullet under 2.2.0 does not identify that split. Label the tests with their actual versions. The guide's introductory CEP graphics claim also says it fills the shipped Premiere-made templates, while its actual Windows host evidence records that their text could not be set. The UXP introductory paragraph says clips come out with template text, while the documented behavior and local 2.1.2 reports show the failed graphic is removed. Update those introductions to match the observed paths. Describe the CEP subtitle track and the UXP SRT export as separate workflows, with style and conversion still separate steps.

## Next sequence of work

1. Fix the legacy preference migration and automate its regression case.
2. Make CEP path matching and confirmation precise. Test the wrong-target guard and recoverable failures again.
3. Rebuild the versioned CCX and CEP ZIP. Test through the picker and primary button in Premiere and identify the tested package version. Record host-specific behavior against the checklist in the request.
4. Verify manual conversion on the spare sequence by changing wording, appearance and duration of one resulting graphic, then saving and reopening. Mark native graphic output verified only when that exact result has been observed.
