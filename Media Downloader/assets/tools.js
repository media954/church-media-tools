// Captions and Updates pages. Loaded after interface.js, which provides window.vf.
(() => {
  const vf = window.vf;
  const $ = id => document.getElementById(id);
  const show = vf.show;
  const MEDIA = vf.MEDIA_FILE;
  const initial = JSON.parse($('initialState').textContent);

  // ---------- Shared job runner for these two pages ----------
  let activeJobs = 0;
  function setActive(on) {
    activeJobs = Math.max(0, activeJobs + (on ? 1 : -1));
    // App.swift asks before quitting while this is true.
    vf.toolsActive = activeJobs > 0;
    window.downloadActive = vf.toolsActive || vf.downloadLocked === true;
    document.body.classList.toggle('tools-running', vf.toolsActive);   // the Captions tab's icon pulses
  }

  // ui = {message, metrics, meter, details, log}
  // Uses the shared tracker: a lost status check shows "Reconnecting" and keeps the job, its
  // progress and its Cancel button; only the server saying the job ended stops it.
  async function follow(id, ui) {
    ui.meter.reset();
    show(ui.metrics, true);
    show(ui.details, true);
    let s;
    try {
      // The status line is announced: it changes with the stage, not with every poll.
      s = await vf.track(id, ui.owner, s => {
        vf.say(ui.message, s.state === 'running' ? (s.stage || 'Working…') : s.message);
        ui.meter.update(s);
        $(ui.log).textContent = s.log || '';
      }, ms => { vf.say(ui.message, vf.reconnecting(ms)); }, 500);
    } finally {
      show(ui.metrics, false);   // also when the job was lost
    }
    if (s.state === 'error') throw new Error(s.message);
    return s.state === 'cancelled' ? null : s;
  }

  // ---------- Captions ----------
  const lyricUI = {owner: 'lyrics', message: 'lyricMessage', metrics: 'lyricMetrics', meter: new vf.Meter('lyric'),
    details: 'lyricDetails', log: 'lyricLog'};
  let lyricState = null, lyricSource = '', sourceInfo = null, lyricJob = null, lastOutcome = null, lastResult = null;
  let tracks = [], tracksFor = '', tracksState = '', currentTab = 'download', pickedTrack = '';
  const fileName = vf.fileName;
  const languageName = code => {
    if (!code) return '';
    try { return new Intl.DisplayNames([navigator.language || 'en'], {type: 'language'}).of(code.replace(/-orig$/, '')) || code; }
    catch { return code; }
  };
  const KIND_LABEL = {'youtube-uploaded': 'Uploaded', 'youtube-auto': 'Auto-generated', subtitles: 'Subtitles'};

  function lyricControls(disabled) {
    for (const id of ['chooseRecording', 'lyricLead', 'leadDown', 'leadUp', 'useLatest', 'wordTimings']) $(id).disabled = disabled;
    $('transcriptFrom').disabled = disabled || !lyricSource;
    for (const button of $('lyricRecent').querySelectorAll('button')) button.disabled = disabled;
    if (!disabled) renderLead();
  }

  // Show early by: 0–5 seconds in tenths. The − and + buttons step it; holding one keeps stepping.
  function readLead() {
    const value = Number($('lyricLead').value);
    return Number.isFinite(value) ? Math.round(Math.min(5, Math.max(0, value)) * 10) / 10 : 0;
  }
  function renderLead(value = readLead()) {
    $('lyricLead').value = value.toFixed(1);
    $('lyricLead').removeAttribute('aria-invalid');
    if (lyricJob) return;
    $('leadDown').disabled = value <= 0;
    $('leadUp').disabled = value >= 5;
  }
  for (const [id, step] of [['leadDown', -0.1], ['leadUp', 0.1]]) {
    const button = $(id);
    // pressed: this press already stepped on pointerdown, so its click doesn't step again.
    let delay = null, repeat = null, pressed = false;
    const stop = () => { clearTimeout(delay); clearInterval(repeat); delay = repeat = null; };
    const nudge = () => {
      const next = Math.round((readLead() + step) * 10) / 10;
      renderLead(Math.min(5, Math.max(0, next)));
      if (button.disabled) {   // the end of the range: keyboard focus goes to the other button
        stop();
        vf.passFocus(button, step < 0 ? 'leadUp' : 'leadDown');
      }
    };
    button.addEventListener('pointerdown', event => {
      if (button.disabled || event.button !== 0) return;
      pressed = true;
      nudge();
      delay = setTimeout(() => { repeat = setInterval(nudge, 70); }, 380);
    });
    button.addEventListener('pointerup', stop);
    for (const type of ['pointerleave', 'pointercancel']) button.addEventListener(type, () => { stop(); pressed = false; });
    // Any other activation steps once: Space or Enter, VoiceOver, Voice Control, a click with no pointer press.
    button.addEventListener('click', () => {
      if (!pressed && !button.disabled) nudge();
      pressed = false;
    });
  }
  $('lyricLead').addEventListener('change', () => renderLead());
  $('lyricLead').addEventListener('keydown', event => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    renderLead(Math.min(5, Math.max(0, Math.round((readLead() + (event.key === 'ArrowUp' ? .1 : -.1)) * 10) / 10)));
  });
  renderLead();

  // ----- Whole-sentence subtitles: say what that means in Premiere, and offer word timings -----
  // How many words each caption shows is chosen in the Premiere panel at import (1.14.0); the run keeps
  // every word time the source has, so nothing here tunes that. Subtitles timed only by whole sentences
  // can't be regrouped exactly, so the page says so and offers Whisper's word timings instead.
  function cueTimedChoice() {
    const select = $('transcriptFrom');
    if (!lyricSource || select.value === 'whisper' || !select.value) return false;
    if (select.value === 'saved') return sourceInfo?.saved?.kind !== 'youtube-auto';
    return select.selectedOptions[0]?.dataset.source !== 'auto';
  }
  function renderWordHint() {
    const canTranscribe = lyricState?.state !== 'unsupported';
    show('wordHint', cueTimedChoice() && canTranscribe);
  }
  $('wordTimings').onclick = () => {
    pickedTrack = 'whisper';
    $('transcriptFrom').value = 'whisper';
    $('transcriptFrom').dispatchEvent(new Event('change'));
    vf.go('lyricStart');
  };

  // ----- Where the transcript comes from: YouTube's own subtitles (quick, no setup) or Whisper -----
  const usesWhisper = () => $('transcriptFrom').value === 'whisper';

  function renderTranscriptChoice() {
    const select = $('transcriptFrom');
    const options = [];
    const add = (value, label, extra = {}) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      Object.assign(option, extra);
      options.push(option);
    };
    const saved = sourceInfo?.saved;
    if (saved) {
      add('saved', ['Saved subtitles', languageName(saved.language), KIND_LABEL[saved.kind]].filter(Boolean).join(' · '));
    }
    if (sourceInfo?.youtube) {
      if (tracksState === 'loading') add('', 'Looking for YouTube subtitles…', {disabled: true});
      for (const track of tracks) {
        const option = ['YouTube', track.name || languageName(track.language), track.source === 'uploaded' ? 'Uploaded' : 'Auto-generated'].join(' · ');
        add(track.value, option);
        options.at(-1).dataset.name = track.name || '';
        options.at(-1).dataset.source = track.source;
      }
    }
    add('whisper', 'Transcribe on this Mac (Whisper)');
    select.replaceChildren(...options);
    // Keep the editor's choice; otherwise saved subtitles, then an uploaded track, then automatic, then Whisper.
    const usable = options.filter(o => !o.disabled).map(o => o.value);
    const preferred = [pickedTrack,
      saved ? 'saved' : null,
      tracks.find(t => t.source === 'uploaded')?.value,
      tracks[0]?.value, 'whisper'].find(v => v && usable.includes(v));
    select.value = preferred;
    select.disabled = !!lyricJob || !lyricSource;
    renderTranscriptNote();
    renderLyricButton();
    renderHeadline();
  }

  function renderTranscriptNote() {
    const select = $('transcriptFrom');
    let note = '';
    if (!lyricSource) note = '';
    else if (select.value === 'saved') {
      note = sourceInfo.saved.kind === 'youtube-auto'
        ? 'Uses the subtitles saved with this download. Quick, no setup. YouTube’s automatic subtitles include word timings.'
        : 'Uses the subtitles saved with this download. Quick, no setup. Timed by whole captions.';
    } else if (select.value === 'whisper') {
      note = lyricState?.state === 'ready' ? 'Transcribes the whole recording on this Mac. Slower, with word timings.'
        : lyricState?.state === 'unsupported' ? 'Transcribing needs an Apple silicon Mac. Use YouTube subtitles instead.'
        : 'Transcribing on this Mac needs a one-time setup first.';
      if (sourceInfo?.youtube && tracksState === 'failed') note = 'Couldn’t check YouTube for subtitles. ' + note;
      else if (sourceInfo?.youtube && tracksState === 'done' && !tracks.length) note = 'YouTube has no subtitles for this video. ' + note;
    } else {
      const source = select.selectedOptions[0]?.dataset.source;
      note = 'Downloads YouTube’s subtitles. Quick, no setup. ' + (source === 'auto'
        ? 'Automatic subtitles include word timings.' : 'Uploaded subtitles are timed by whole captions.');
    }
    $('transcriptNote').textContent = note;
    renderWordHint();
  }
  $('transcriptFrom').addEventListener('change', () => {
    pickedTrack = $('transcriptFrom').value;
    renderTranscriptNote();
    renderLyricButton();
    renderHeadline();
  });

  async function lookupTracks() {
    if (!sourceInfo?.youtube || tracksFor === lyricSource) return;
    const asked = lyricSource;
    tracksFor = asked;
    tracks = [];
    tracksState = 'loading';
    renderTranscriptChoice();
    try {
      const answer = await vf.api('/lyrics/tracks', {file: asked});
      if (asked !== lyricSource) return;
      tracks = answer.tracks || [];
      tracksState = 'done';
    } catch {
      if (asked !== lyricSource) return;
      tracksState = 'failed';
      tracksFor = '';   // try again next time this recording is chosen
    }
    renderTranscriptChoice();
  }

  function renderLyricButton() {
    const state = lyricState?.state;
    const whisper = usesWhisper();
    const label = !whisper ? 'Make captions' : ({ready: 'Make captions', 'needs-setup': 'Set up transcribing',
      'needs-update': 'Update transcribing setup', 'needs-repair': 'Repair transcribing setup'}[state] || 'Make captions');
    $('lyricStart').textContent = label;
    $('lyricStart').disabled = !!lyricJob || (whisper
      ? (!state || state === 'unsupported' || (state === 'ready' && !lyricSource))
      : !lyricSource || !$('transcriptFrom').value);
  }

  function describeSource(info) {
    const parts = [info.kind === 'audio' ? 'Audio' : 'Video'];
    if (info.youtube) parts.push('from YouTube');
    else if (info.site) parts.push('from ' + info.site);
    if (info.section) parts.push(`excerpt ${vf.time(info.section.start, false)}–${vf.time(info.section.end, false)}`);
    if (info.saved) parts.push('subtitles saved');
    return parts.join(' · ');
  }

  function sourceProblem(text) {
    $('sourceNote').textContent = text;
    $('sourceNote').classList.toggle('problem', !!text);
    renderLatest();
  }

  // Every way in (Choose file, a drop, Recent, Use latest, a finished download) comes through here,
  // and the server checks the file the same way each time. A problem keeps the current choice.
  let sourceTicket = 0;
  async function chooseSource(path, resuming = false) {
    if (!path) return;
    if (lyricJob && !resuming) { sourceProblem('Wait for the current captions to finish, then choose another recording.'); return; }
    // Two quick picks: only the last one counts, whichever reply arrives last.
    const ticket = ++sourceTicket;
    let info;
    try {
      info = await vf.api('/lyrics/source', {file: path});
    } catch (error) {
      if (ticket === sourceTicket) sourceProblem(error.message);
      return;
    }
    if (ticket !== sourceTicket) return;
    if (lyricJob && !resuming) { sourceProblem('Wait for the current captions to finish, then choose another recording.'); return; }
    lyricSource = info.file;
    sourceInfo = info;
    tracks = [];
    tracksState = '';
    tracksFor = '';
    pickedTrack = '';
    $('lyricSource').value = info.name;
    $('lyricSource').title = info.file;
    $('sourceNote').classList.remove('problem');
    $('sourceNote').textContent = describeSource(info);
    if (resuming) { renderTranscriptChoice(); return; }
    lastOutcome = null;
    lastResult = null;
    showResult(null);
    renderTranscriptChoice();
    renderLatest();
    lookupTracks();
  }
  window.fileChosen = chooseSource;
  // From a finished download: to the Captions page, with the recording chosen and focus on it.
  vf.useForCaptions = path => { vf.go('lyricSource'); chooseSource(path); };

  function renderLatest() {
    const latest = lyricState?.latest;
    const offer = !!latest && latest.file !== lyricSource;
    show('useLatest', offer);
    if (offer) {
      $('useLatest').textContent = 'Use latest download · ' + (latest.name || fileName(latest.file));
      $('useLatest').title = latest.file;
      $('useLatest').disabled = !!lyricJob;
    }
    if (!offer) vf.passFocus($('useLatest'), 'transcriptFrom', 'chooseRecording');
  }
  $('useLatest').onclick = () => { if (lyricState?.latest) chooseSource(lyricState.latest.file); };

  // ----- Dropping a file -----
  // The Mac app reads the dropped file's location and calls these (App.swift); a drop anywhere on
  // the Captions page picks the recording, and the picker is outlined while a file is held over it.
  const dropZone = $('lyricDrop');
  window.fileDragOver = () => {
    const ready = currentTab === 'lyrics';
    dropZone.classList.toggle('drop-ready', ready);
    return ready;
  };
  window.fileDragEnd = () => dropZone.classList.remove('drop-ready');
  window.filesDropped = paths => {
    dropZone.classList.remove('drop-ready');
    if (currentTab !== 'lyrics') return false;
    const list = Array.isArray(paths) ? paths.filter(p => typeof p === 'string' && p) : [];
    if (!list.length) return false;
    if (list.length > 1) { sourceProblem('Drop one recording at a time.'); return false; }
    chooseSource(list[0]);
    return true;
  };
  // In a browser (the Windows preview) a dropped file's location isn't available: say how to choose it.
  const holdsFiles = event => [...(event.dataTransfer?.types || [])].includes('Files');
  for (const type of ['dragenter', 'dragover']) {
    document.addEventListener(type, event => {
      if (!holdsFiles(event)) return;
      event.preventDefault();
      window.fileDragOver();
    });
  }
  document.addEventListener('dragleave', event => { if (!event.relatedTarget) window.fileDragEnd(); });
  document.addEventListener('drop', event => {
    if (!holdsFiles(event)) return;
    event.preventDefault();
    window.fileDragEnd();
    if (currentTab !== 'lyrics') return;
    if (event.dataTransfer.files.length > 1) sourceProblem('Drop one recording at a time.');
    else sourceProblem('Dropping a file works in the Mac app. Here, use Choose file….');
  });

  function renderRecent(recent) {
    const items = (recent || []).map(item => {
      const button = document.createElement('button');
      button.className = 'recent';
      button.title = item.file;
      const label = document.createElement('span');
      const title = document.createElement('strong');
      title.textContent = item.title;
      const name = document.createElement('small');
      name.textContent = fileName(item.file);
      label.append(title, name);
      button.append(label);
      button.onclick = () => {
        chooseSource(item.file);
        $('lyricRecentOptions').open = false;
        vf.go('lyricSource');
      };
      return button;
    });
    if (!items.length) {
      const empty = document.createElement('p');
      empty.className = 'muted recent-empty';
      empty.textContent = 'Downloaded recordings appear here.';
      items.push(empty);
    }
    $('lyricRecent').replaceChildren(...items);
    vf.pagers.lyrics.render();
  }

  // Only the newest status reply counts: an older one arriving late is dropped.
  let lyricsTicket = 0;
  async function refreshLyrics() {
    if (lyricJob) return;
    const ticket = ++lyricsTicket;
    try {
      const state = await vf.api('/lyrics/status');
      if (ticket !== lyricsTicket) return;
      lyricState = state;
      renderRecent(lyricState.recent);
      renderLatest();
      renderHeadline();
    } catch (error) {
      if (ticket !== lyricsTicket) return;
      $('lyricHeadline').textContent = 'Could not check the captions setup';
      $('lyricMessage').textContent = error.message;
    }
    renderTranscriptNote();
    renderLyricButton();
  }

  // The headline under the form: this run's outcome, or what happens next with the current choice.
  function renderHeadline() {
    if (lyricJob || !lyricState) return;
    const ready = lyricState.state === 'ready';
    $('lyricSetupNote').textContent = usesWhisper() ? (lyricState.details || '') : '';
    if (lastOutcome) {
      $('lyricHeadline').textContent = lastOutcome.headline;
      $('lyricMessage').textContent = lastOutcome.message;
    } else if (!lyricSource) {
      $('lyricHeadline').textContent = 'Choose a recording to begin';
      $('lyricMessage').textContent = ready ? '' :
        'YouTube’s own subtitles work right away. Transcribing on this Mac needs a one-time setup first.';
    } else if (!usesWhisper() || ready) {
      $('lyricHeadline').textContent = 'Ready to make captions';
      $('lyricMessage').textContent = '';
    } else {
      $('lyricHeadline').textContent = {unsupported: 'Transcribing isn’t available on this Mac',
        'needs-repair': 'The transcribing setup needs a repair',
        'needs-update': 'The transcribing setup needs an update'}[lyricState.state] || 'One-time setup needed';
      $('lyricMessage').textContent = lyricState.message +
        (lyricState.state === 'unsupported' ? '' : ' Keep the app open until it finishes.');
    }
  }

  $('chooseRecording').onclick = () => {
    if (window.webkit?.messageHandlers?.chooseFile) window.webkit.messageHandlers.chooseFile.postMessage({});
    else {
      const path = prompt('Recording (full path):', lyricSource);
      if (path) chooseSource(path.trim());
    }
  };

  let starting = false;
  $('lyricStart').onclick = async () => {
    if (lyricJob || !lyricState || starting) return;
    const whisper = usesWhisper();
    const setup = whisper && lyricState.state !== 'ready';
    let request = {}, path = '/lyrics';
    if (!setup) {
      const lead = Number($('lyricLead').value);
      if (!Number.isFinite(lead) || lead < 0 || lead > 5) {
        $('lyricLead').setAttribute('aria-invalid', 'true');
        $('lyricMessage').textContent = 'Choose a time between 0 and 5 seconds.';
        return;
      }
      $('lyricLead').removeAttribute('aria-invalid');
      request = {source: lyricSource, lead};
      if (!whisper) {
        path = '/lyrics/captions';
        const option = $('transcriptFrom').selectedOptions[0];
        request.track = option.value;
        if (option.dataset.name) request.track_name = option.dataset.name;
        else if (option.value === 'saved' && sourceInfo?.saved?.language) request.track_name = languageName(sourceInfo.saved.language);
      }
    }
    let response;
    starting = true;
    try {
      response = await vf.api(setup ? '/lyrics/setup' : path, request);
    } catch (error) {
      $('lyricMessage').textContent = error.message;
      return;
    } finally {
      starting = false;
    }
    await runLyrics(response.job, setup);
  };

  // What a run's timing is, said plainly wherever its files are listed.
  const timingName = precision => precision === 'word' ? 'word timings' : 'whole-caption timing (no per-word times)';

  /* The finished run: one main action, the file to choose in Premiere, named, with one sentence on what
     to do with it. The rest sit under Other files. Only files the run has get a button, and each file
     appears once. A run without a Premiere file (made by an older version) offers its SEND FOR SHORTS
     file, which the panel reads too; a run with neither offers its SRT.
     main: {path, button, how} for the main button; other: [[button id, path]]. */
  function resultPlan(result) {
    const files = result?.files || {};
    const how = 'In Premiere, open Window › Extensions › Import Styled Captions (the CEP panel) and choose this file; '
      + 'Add puts one styled, editable text graphic per caption on a new video track.';
    let main = null;
    if (files.premiere) main = {path: files.premiere, button: 'Show Premiere caption file', how};
    else if (files.share) main = {path: files.share, button: 'Show caption file for Premiere', how};
    else if (files.srt) main = {path: files.srt, button: 'Show SRT file',
      how: 'Import it into Premiere (File › Import) or another editor.'};
    const other = [['showSrt', files.srt], ['showShorts', files.share], ['openOutput', result?.folder || result?.recording_folder]]
      .filter(([, path]) => path && path !== main?.path);
    return {main, other};
  }
  vf.resultPlan = resultPlan;   // for checking older and partial runs from the preview
  let resultTargets = {};
  function showResult(result) {
    const {main, other} = resultPlan(result);
    resultTargets = Object.fromEntries(other);
    if (main) resultTargets.lyricShow = main.path;
    show('lyricResult', !!(main || other.length));
    show('lyricShow', !!main);
    $('lyricStart').classList.toggle('primary', !main);   // one obvious next step
    show('resultProblem', false);
    for (const id of ['lyricShow', 'showSrt', 'showShorts', 'openOutput']) $(id).disabled = false;
    if (main) {
      $('lyricShow').textContent = main.button;
      $('resultName').textContent = fileName(main.path);
      $('resultName').title = main.path;
      $('resultHow').textContent = main.how;
    } else {
      $('resultName').textContent = '';
      $('resultName').title = '';
      $('resultHow').textContent = 'This run lists no caption file. Open its folder to see what it holds.';
    }
    for (const id of ['showSrt', 'showShorts', 'openOutput']) show(id, id in resultTargets);
    show('otherFiles', other.length > 0);
    $('otherFiles').open = false;
  }
  // A file that has been moved or deleted since: said next to the files, and its button stops.
  function resultProblem(id, error) {
    $('resultProblem').textContent = error.message;
    show('resultProblem', true);
    if (/moved or deleted/i.test(error.message)) $(id).disabled = true;
  }

  // Follows a captions, transcription or setup job to the end; also used to pick one up again after a reload.
  // A run the Premiere panel started (Transcribe timeline audio) is its own: the recording chosen here and the files
  // of the last run made here stay, and are back on screen when it ends.
  async function runLyrics(id, setup, rebuilt = false, premiere = false) {
    const kept = premiere && lastResult ? {result: lastResult, outcome: lastOutcome} : null;
    let failed = false;
    lastResult = null;
    showResult(null);
    $('lyricLog').textContent = '';
    $('lyricHeadline').textContent = premiere ? 'Making captions for Premiere' : setup ? 'Setting up transcribing'
      : rebuilt ? 'Rebuilding captions' : 'Making captions';
    $('lyricMessage').textContent = 'Starting…';
    lyricControls(true);
    setActive(true);
    try {
      lyricJob = id;
      renderLyricButton();
      renderLatest();
      show('lyricCancel', true);
      show('lyricMetrics', true);
      // Make captions is disabled now: keyboard focus goes to the progress it started.
      vf.passFocus($('lyricStart'), 'lyricProgress', 'lyricHeadline');
      const result = await follow(lyricJob, lyricUI);
      if (!result) {
        $('lyricHeadline').textContent = 'Cancelled';
        $('lyricMessage').textContent = 'Nothing was added. Earlier caption runs are unchanged.';
      } else if (setup) {
        $('lyricHeadline').textContent = 'Transcribing is set up';
        $('lyricMessage').textContent = lyricSource ? 'You can make captions now.' : 'Choose a recording to begin.';
      } else if (premiere) {
        $('lyricHeadline').textContent = 'Premiere captions ready';
        $('lyricMessage').textContent = 'Made from the timeline audio; the Premiere panel loads them by itself.' +
          (lyricSource ? ' The recording chosen here is unchanged.' : '');
      } else {
        lastResult = result.result || {};
        const run = fileName(lastResult.folder || '');
        $('lyricHeadline').textContent = 'Captions ready';
        $('lyricMessage').textContent = `Saved in ${run}, with ${timingName(lastResult.precision)}.` +
          (lastResult.precision === 'word' ? '' : ' Each caption keeps a whole subtitle; generate word timings for shorter ones.') +
          ' Review the wording first.';
        showResult(lastResult);
      }
    } catch (error) {
      failed = true;
      $('lyricHeadline').textContent = setup ? 'Setup stopped' : premiere ? 'Premiere captions stopped' : 'Captions stopped';
      $('lyricMessage').textContent = error.message + (setup || premiere ? '' : ' The recording is unchanged.');
      show('lyricDetails', true);
    } finally {
      // Focus on the progress or Cancel, about to go: it moves on once the outcome is on screen (below).
      const footer = $('lyricStart').closest('.job-footer');
      const hadFocus = footer.contains(document.activeElement) || vf.focusLost();
      lyricJob = null;
      show('lyricCancel', false);
      if (sourceInfo) {
        sourceProblem('');
        $('sourceNote').textContent = describeSource(sourceInfo);
      }
      lyricControls(false);
      setActive(false);
      // Refresh the setup state and recent list, but keep this run's outcome on screen.
      // It stays visible when you switch tabs and come back, until you choose another recording.
      lastOutcome = {headline: $('lyricHeadline').textContent, message: $('lyricMessage').textContent};
      if (kept) {
        lastResult = kept.result;
        if (!failed) lastOutcome = kept.outcome;
      }
      await refreshLyrics();
      if (lastResult && !(kept && failed)) showResult(lastResult);
      if (hadFocus) vf.passFocus(null, 'lyricShow', 'lyricStart', 'lyricHeadline');
    }
  }

  $('lyricCancel').onclick = async () => {
    if (!lyricJob || vf.isWorking($('lyricCancel'))) return;
    vf.working($('lyricCancel'), true);   // keeps focus until the run has stopped
    try { await vf.api('/cancel', {job: lyricJob}); }
    catch (error) { $('lyricMessage').textContent = error.message; }
    finally { vf.working($('lyricCancel'), false); }
  };
  // Show selects the exact file in Finder; Open output folder opens this run's folder.
  for (const id of ['lyricShow', 'showSrt', 'showShorts']) {
    $(id).onclick = () => { if (resultTargets[id]) vf.reveal(resultTargets[id]).catch(error => resultProblem(id, error)); };
  }
  $('openOutput').onclick = () => {
    if (resultTargets.openOutput) vf.api('/open-folder', {folder: resultTargets.openOutput}).catch(error => resultProblem('openOutput', error));
  };

  // A finished download can go straight into captions; it waits there for you to start.
  vf.onDownloaded = file => {
    show('toLyrics', MEDIA.test(file));
    $('toLyrics').onclick = () => vf.useForCaptions(file);
  };

  // ---------- Updates ----------
  const updateUI = {owner: 'updates', message: 'updateMessage', metrics: 'updateMetrics', meter: new vf.Meter('update'),
    details: 'updateDetails', log: 'updateLog'};
  // updateKnown: the last check that worked found an update, so a failed check still offers Update now.
  let updateJob = null, readyJob = null, updateFailure = '', updateKnown = false;
  const build = initial.build || {};

  function versionText() {
    if (!build.bundled) return 'Development version';
    const date = build.built ? new Date(build.built).toLocaleDateString() : '';
    const name = build.version ? `Version ${build.version}` : build.commit ? `Build ${build.commit}` : 'Version unknown';
    return name + (date ? ' · built ' + date : '');
  }
  $('versionLine').textContent = versionText();
  let lastChecked = 0;
  function showChecked() {
    $('updateCurrent').textContent = lastChecked
      ? 'Last checked ' + new Date(lastChecked).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}) + '.'
      : '';
  }

  // "Version 1.8.1"; a build from before numbered versions is named by its commit instead.
  function named(build) {
    const text = typeof build === 'string' ? build : (build.version || build.label || build.short);
    return /^\d+\.\d+\.\d+$/.test(text || '') ? `Version ${text}` : /^[0-9a-f]{7}$/.test(text || '') ? `build ${text}` : text;
  }

  // What a release did, in its own words: the commit title without the version in front ("1.27.0: Hue sliders").
  function summary(build) {
    const text = String(build.message || '').replace(/^\d+\.\d+\.\d+:\s*/, '').trim();
    return text ? text.replace(/[.!]?$/, '.') : '';
  }
  // The Settings gear carries a dot while an update is waiting, so it shows from any page.
  function markUpdate(waiting, latest) {
    const gear = $('updatesNav');
    gear.classList.toggle('has-update', !!waiting);
    gear.title = waiting ? `Settings: ${named(latest)} is ready to install` : 'Settings';
    gear.setAttribute('aria-label', waiting ? 'Settings, update available' : 'Settings');
  }

  /* Checking is quiet and shared: the check at opening, the stale check when the window comes back, a retry
     after a failure and Check for updates all use the one check on its way (updateCheck), so GitHub is asked
     once. A check only reports: it never downloads, installs, restarts or moves focus. The gear's dot says an
     update is waiting from any page. Timings can be shortened by the tests (window.vfUpdateTiming). */
  const UPDATE_TIMING = Object.assign({
    stale: 6 * 3600 * 1000,                       // a window back after this long checks again
    settings: 15 * 60 * 1000,                     // opening Settings checks again after this long
    retry: [60e3, 5 * 60e3, 15 * 60e3, 60 * 60e3] // after a failed check: 1, 5, 15, then every 60 minutes
  }, window.vfUpdateTiming || {});
  let updateCheck = null, joinedByHand = false, lastSuccess = 0, failures = 0, autoTimer = 0, autoDue = Infinity;

  // Asks again at `due` (or when the window is next active, if it's hidden then).
  function scheduleCheck(delay) {
    clearTimeout(autoTimer);
    autoDue = Date.now() + delay;
    autoTimer = setTimeout(autoCheck, delay);
  }
  function autoCheck() {
    if (document.hidden || updateCheck) return;
    if (Date.now() >= autoDue) checkUpdates({quiet: true});
  }
  // Back to the window (focus, shown again, online again): only checks when one is due, never on every focus.
  const whenActive = () => { if (!document.hidden) autoCheck(); };
  addEventListener('focus', whenActive);
  document.addEventListener('visibilitychange', whenActive);
  addEventListener('online', () => { if (failures) { autoDue = 0; whenActive(); } });

  function checkUpdates({quiet = false} = {}) {
    if (updateCheck) { if (!quiet) joinedByHand = true; return updateCheck; }
    if (updateJob || readyJob) return Promise.resolve();
    joinedByHand = !quiet;
    updateCheck = runCheck().finally(() => { updateCheck = null; joinedByHand = false; });
    return updateCheck;
  }

  async function runCheck() {
    // Not disabled: a check pressed by hand keeps keyboard focus on its button (a second press joins it).
    vf.working($('updateCheck'), true);
    // An update already found stays on offer while GitHub is asked again.
    show('updateNow', updateKnown);
    const before = [$('updateHeadline').textContent, $('updateDetail').textContent];
    $('updateHeadline').textContent = 'Checking GitHub…';
    $('updateDetail').textContent = '';
    // The server clears a failed install's report once a successful check has delivered it, so keep saying
    // it here (a failed check included) until a new attempt starts.
    $('updateMessage').textContent = updateFailure;
    // An update started (or picked up after a reload) while this check was out owns the page: the late
    // answer only notes what GitHub said.
    const busy = () => updateJob || readyJob;
    try {
      const r = await vf.api('/update/check', {});
      if (r.last_error) updateFailure = r.last_error;
      updateKnown = !!(r.can_update && r.available);
      lastSuccess = Date.now();
      failures = 0;
      scheduleCheck(UPDATE_TIMING.stale);
      markUpdate(updateKnown, r.latest);
      if (busy()) return;
      const latest = r.latest;
      const when = new Date(latest.date).toLocaleString();
      show('updateNow', updateKnown);
      if (updateFailure) {
        $('updateMessage').textContent = updateFailure;
        show('updateDetails', true);
      }
      if (!r.can_update) {
        $('updateHeadline').textContent = 'Updates are off in this copy';
        $('updateDetail').textContent = `${r.reason} Newest on GitHub: ${named(latest)} · ${latest.message} (${when}).`;
      } else if (r.available) {
        $('updateHeadline').textContent = `${named(latest)} is ready`;
        $('updateDetail').textContent = `${summary(latest)} You have ${named(r.current)}. It takes a minute or two, then the app restarts when no job is running.`;
      } else {
        $('updateHeadline').textContent = 'Media Tools is up to date';
        $('updateDetail').textContent = `${named(latest)}: ${summary(latest)}`;
      }
    } catch (error) {
      // Offline or GitHub busy: try again after 1, 5, 15, then every 60 minutes, or sooner when back online.
      scheduleCheck(UPDATE_TIMING.retry[Math.min(failures, UPDATE_TIMING.retry.length - 1)]);
      failures++;
      if (busy()) return;
      if (!joinedByHand && lastSuccess) {
        // A quiet retry that failed keeps what the last good check said.
        [$('updateHeadline').textContent, $('updateDetail').textContent] = before;
      } else {
        $('updateHeadline').textContent = 'Could not check for updates';
        $('updateDetail').textContent = error.message;
      }
      show('updateNow', updateKnown);
      if (updateFailure) {
        $('updateMessage').textContent = updateFailure;
        show('updateDetails', true);
      }
    } finally {
      lastChecked = Date.now();
      showChecked();
      vf.working($('updateCheck'), false);
      if (!busy()) $('updateCheck').disabled = false;
    }
  }

  $('updateCheck').onclick = () => checkUpdates();
  $('updateNow').onclick = async () => {
    if (updateJob || $('updateNow').disabled) return;
    let id;
    if (vf.isWorking($('updateNow'))) return;
    vf.working($('updateNow'), true);
    try {
      id = (await vf.api('/update', {})).job;
    } catch (error) {
      $('updateMessage').textContent = error.message;
      return;
    } finally {
      vf.working($('updateNow'), false);
    }
    updateFailure = '';
    await runUpdate(id);
  };

  // Follows an update to the end; also used to pick one up again after a reload.
  async function runUpdate(id) {
    // Update now goes away and Check for updates waits: keyboard focus on either goes to the update's progress.
    const from = [$('updateNow'), $('updateCheck')].find(button => button === document.activeElement);
    show('updateNow', false);
    $('updateCheck').disabled = true;
    show('updateMetrics', true);
    show('updateCancel', true);
    vf.passFocus(from, 'updateProgress', 'updateHeadline');
    $('updateLog').textContent = '';
    $('updateMessage').textContent = 'Starting…';
    $('updateHeadline').textContent = 'Updating Media Tools';
    setActive(true);
    try {
      updateJob = id;
      show('updateCancel', true);
      const result = await follow(updateJob, updateUI);
      if (!result) {
        $('updateMessage').textContent = 'Update cancelled. Nothing was changed.';
        show('updateNow', true);
      } else {
        readyJob = updateJob;
        $('updateHeadline').textContent = 'Update ready';
        $('updateMessage').textContent = 'Update ready. Restarting…';
        // After this run's own clean-up (below), so the app counts as idle again.
        setTimeout(restartWhenIdle, 0);
      }
    } catch (error) {
      $('updateHeadline').textContent = 'Update failed';
      $('updateMessage').textContent = error.message + ' Your current app was not changed.';
      show('updateDetails', true);
      show('updateNow', true);
    } finally {
      // Focus on Cancel, or on the progress just hidden: it moves on once the outcome is on screen.
      const hadFocus = document.activeElement === $('updateCancel') || vf.focusLost();
      updateJob = null;
      show('updateCancel', false);
      $('updateCheck').disabled = !!readyJob;
      setActive(false);
      if (hadFocus) vf.passFocus(null, 'updateNow', 'updateRestart', 'updateCheck', 'updateHeadline');
    }
  }
  $('updateCancel').onclick = async () => {
    if (!updateJob || vf.isWorking($('updateCancel'))) return;
    vf.working($('updateCancel'), true);
    try { await vf.api('/cancel', {job: updateJob}); }
    catch (error) { $('updateMessage').textContent = error.message; }
    finally { vf.working($('updateCancel'), false); }
  };
  // A finished update restarts the app by itself: the swap script waits for the app to quit, puts the
  // new version in place and opens it once. While a download or captions job runs it waits and says
  // so; the server checks again at the hand-off and starts the swap only once per update.
  let restarting = false;
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function restartWhenIdle() {
    if (!readyJob || restarting) return;
    restarting = true;
    show('updateRestart', false);
    $('updateHeadline').textContent = 'Update ready';
    vf.passFocus($('updateRestart'), 'updateHeadline');
    try {
      for (;;) {
        let waiting = window.downloadActive === true ? 'the current job' : null;
        if (!waiting) {
          const answer = await vf.api('/update/restart', {job: readyJob});
          if (answer.ok) break;
          waiting = answer.waiting;
        }
        $('updateMessage').textContent = `Update ready. Media Tools will restart when ${waiting} finishes.`;
        await pause(2000);
      }
      $('updateMessage').textContent = 'Update ready. Restarting…';
      const quit = window.webkit?.messageHandlers?.quitForUpdate;
      if (!quit) {
        $('updateMessage').textContent = 'Update ready. Quit and reopen the app to finish.';
        return;
      }
      quit.postMessage({});
      await pause(20000);
      // Still open: the app didn't quit, so the swap stood down and nothing was changed.
      throw new Error('Media Tools didn’t close, so the new version wasn’t put in place.');
    } catch (error) {
      $('updateHeadline').textContent = 'Update ready, but the restart didn’t finish';
      $('updateMessage').textContent = error.message + ' This version still works.';
      show('updateRestart', true);
    } finally {
      restarting = false;
    }
  }
  $('updateRestart').onclick = restartWhenIdle;

  // ---------- Navigation ----------
  $('lyricsNav').onclick = () => vf.tab('lyrics');
  $('updatesNav').onclick = () => vf.tab('updates');
  // Look for an app update quietly as soon as the page and its server are up (opening the app by hand and
  // Open at Login both come here), then again when due (above); Settings and the gear's dot show the result.
  const firstCheck = () => setTimeout(() => { if (!lastChecked) checkUpdates({quiet: true}); }, 0);
  if (document.readyState === 'complete') firstCheck();
  else addEventListener('load', firstCheck, {once: true});
  vf.onTab = name => {
    currentTab = name;
    window.fileDragEnd();
    if (name === 'lyrics') refreshLyrics();
    // Settings checks GitHub again only when asked or after 15 minutes (it joins a check already on its way).
    if (name === 'updates' && Date.now() - lastChecked > UPDATE_TIMING.settings) checkUpdates({quiet: true});
  };
  // A lyrics, setup or update job was running when the page reloaded: follow it again.
  // At page load the job's page opens; a job picked up later (below) is followed without moving the
  // editor: off the Captions page, the background job bar shows it.
  function resume(active, {open = true} = {}) {
    if (active.kind === 'update') { if (open) vf.tab('updates'); lastChecked = Date.now(); runUpdate(active.job); }
    else if (active.kind === 'lyrics' || active.kind === 'lyrics-setup') {
      // A Premiere run's audio is the panel's export, never the recording chosen on this page.
      const premiere = active.request?.mode === 'premiere';
      if (premiere) followedPremiere = active.job;
      if (open) vf.tab('lyrics');
      if (active.request?.source && !premiere) chooseSource(active.request.source, true);
      runLyrics(active.job, active.kind === 'lyrics-setup', false, premiere);
    }
  }
  vf.onActive = active => resume(active);
  /* Transcribe timeline audio in the Premiere panel starts a captions job here by itself while the app is open
     (server.py, handoff_watcher). Follow it like one started on the Captions page, without leaving the page the
     editor is on; when it's done, the panel loads the captions on its own. */
  let followedPremiere = null;
  setInterval(async () => {
    if (lyricJob || document.hidden) return;
    let active;
    try { active = await vf.api('/active'); } catch { return; }
    if (active?.job && active.kind === 'lyrics' && active.request?.mode === 'premiere' && active.job !== followedPremiere) {
      followedPremiere = active.job;
      resume(active, {open: false});
    }
  }, 3000);
})();
