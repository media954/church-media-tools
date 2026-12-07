// Prepare lyrics and Updates pages. Loaded after interface.js, which provides window.vf.
(() => {
  const vf = window.vf;
  const $ = id => document.getElementById(id);
  const show = vf.show;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const MEDIA = /\.(mp4|mov|mkv|mp3|m4a|wav|aac|flac|ogg|opus|webm)$/i;
  const initial = JSON.parse($('initialState').textContent);

  // ---------- Shared job runner for these two pages ----------
  let activeJobs = 0;
  function setActive(on) {
    activeJobs = Math.max(0, activeJobs + (on ? 1 : -1));
    // App.swift asks before quitting while this is true.
    vf.toolsActive = activeJobs > 0;
    window.downloadActive = vf.toolsActive || vf.downloadLocked === true;
  }

  // ui = {message, metrics, progress, percent, elapsed, details, log}
  async function follow(id, ui) {
    show(ui.metrics, true);
    show(ui.details, true);
    let misses = 0;
    while (true) {
      let s;
      try {
        s = await vf.api('/job?id=' + id);
      } catch (error) {
        // A missed poll doesn't mean the job failed; it keeps running on the server.
        if (++misses > 10) throw new Error('Lost contact with the app’s background service. ' + error.message);
        await sleep(1000);
        continue;
      }
      misses = 0;
      if (!s.state) throw new Error('This job is no longer known to the app. Check again.');
      $(ui.message).textContent = s.state === 'running' ? (s.stage || 'Working…') : s.message;
      if (s.percent == null) $(ui.progress).removeAttribute('value');
      else $(ui.progress).value = s.percent;
      $(ui.percent).textContent = s.percent == null ? '' : Math.floor(s.percent) + '%';
      $(ui.elapsed).textContent = 'Elapsed ' + vf.time(Date.now() / 1000 - s.started, false);
      $(ui.log).textContent = s.log || '';
      if (s.state === 'running') { await sleep(500); continue; }
      show(ui.metrics, false);
      if (s.state === 'error') throw new Error(s.message);
      return s.state === 'cancelled' ? null : s;
    }
  }

  // ---------- Prepare lyrics ----------
  const lyricUI = {message: 'lyricMessage', metrics: 'lyricMetrics', progress: 'lyricProgress',
    percent: 'lyricPercent', elapsed: 'lyricElapsed', details: 'lyricDetails', log: 'lyricLog'};
  let lyricState = null, lyricSource = '', lyricJob = null, lyricFile = null;

  function lyricControls(disabled) {
    for (const id of ['chooseRecording', 'lyricMode', 'lyricLead']) $(id).disabled = disabled;
    for (const button of $('lyricRecent').querySelectorAll('button')) button.disabled = disabled;
  }

  function renderLyricButton() {
    const state = lyricState?.state;
    const label = {ready: 'Prepare lyrics', 'needs-setup': 'Set up lyrics',
      'needs-update': 'Update lyrics setup'}[state] || 'Prepare lyrics';
    $('lyricStart').textContent = label;
    $('lyricStart').disabled = !!lyricJob || !state || state === 'unsupported' ||
      (state === 'ready' && !lyricSource);
  }

  function setSource(path) {
    if (!path || lyricJob) return;
    lyricSource = path;
    $('lyricSource').value = path.split('/').filter(Boolean).pop() || path;
    $('lyricSource').title = path;
    show('lyricFinder', false);
    if (lyricState?.state === 'ready') {
      $('lyricHeadline').textContent = 'Ready to prepare lyrics';
      $('lyricMessage').textContent = '';
    }
    renderLyricButton();
  }
  window.fileChosen = setSource;

  function renderRecent(recent) {
    const items = (recent || []).map(item => {
      const button = document.createElement('button');
      button.className = 'recent';
      button.title = item.file;
      const label = document.createElement('span');
      const title = document.createElement('strong');
      title.textContent = item.title;
      const name = document.createElement('small');
      name.textContent = item.file.split('/').pop();
      label.append(title, name);
      button.append(label);
      button.onclick = () => setSource(item.file);
      return button;
    });
    if (!items.length) {
      const empty = document.createElement('p');
      empty.className = 'muted recent-empty';
      empty.textContent = 'Downloaded songs appear here.';
      items.push(empty);
    }
    $('lyricRecent').replaceChildren(...items);
  }

  async function refreshLyrics() {
    if (lyricJob) return;
    try {
      lyricState = await vf.api('/lyrics/status');
      renderRecent(lyricState.recent);
      if (lyricState.state === 'ready') {
        $('lyricHeadline').textContent = lyricSource ? 'Ready to prepare lyrics' : 'Choose a recording to begin';
        $('lyricMessage').textContent = '';
      } else {
        $('lyricHeadline').textContent = lyricState.state === 'unsupported' ? 'Not available on this Mac' : 'One-time setup needed';
        $('lyricMessage').textContent = lyricState.message +
          (lyricState.state === 'unsupported' ? '' : ' Keep the app open until it finishes.');
      }
    } catch (error) {
      $('lyricHeadline').textContent = 'Could not check the lyrics setup';
      $('lyricMessage').textContent = error.message;
    }
    renderLyricButton();
  }

  $('chooseRecording').onclick = () => {
    if (window.webkit?.messageHandlers?.chooseFile) window.webkit.messageHandlers.chooseFile.postMessage({});
    else {
      const path = prompt('Recording (full path):', lyricSource);
      if (path) setSource(path.trim());
    }
  };

  $('lyricStart').onclick = async () => {
    if (lyricJob || !lyricState) return;
    const setup = lyricState.state !== 'ready';
    let request = {};
    if (!setup) {
      const lead = Number($('lyricLead').value);
      if (!Number.isFinite(lead) || lead < 0 || lead > 5) {
        $('lyricLead').setAttribute('aria-invalid', 'true');
        $('lyricMessage').textContent = 'Choose a lead between 0 and 5 seconds.';
        return;
      }
      $('lyricLead').removeAttribute('aria-invalid');
      request = {source: lyricSource, mode: $('lyricMode').value, lead};
    }
    show('lyricFinder', false);
    $('lyricLog').textContent = '';
    $('lyricHeadline').textContent = setup ? 'Setting up lyrics' : 'Preparing lyrics';
    $('lyricMessage').textContent = 'Starting…';
    lyricControls(true);
    setActive(true);
    try {
      const response = await vf.api(setup ? '/lyrics/setup' : '/lyrics', request);
      lyricJob = response.job;
      renderLyricButton();
      show('lyricCancel', true);
      const result = await follow(lyricJob, lyricUI);
      if (!result) {
        $('lyricHeadline').textContent = 'Cancelled';
      } else if (setup) {
        $('lyricHeadline').textContent = 'Lyrics are set up';
        $('lyricMessage').textContent = lyricSource ? 'You can prepare lyrics now.' : 'Choose a recording to begin.';
      } else {
        lyricFile = result.file;
        $('lyricHeadline').textContent = `Ready: ${result.result?.screens ?? ''} lyric screens`;
        $('lyricMessage').textContent = 'Import “IMPORT - Grouped Lyrics.srt” into After Effects. Review wording and timing first.';
        show('lyricFinder', !!lyricFile);
      }
    } catch (error) {
      $('lyricHeadline').textContent = setup ? 'Setup stopped' : 'Lyrics stopped';
      $('lyricMessage').textContent = error.message;
      show('lyricDetails', true);
    } finally {
      lyricJob = null;
      show('lyricCancel', false);
      lyricControls(false);
      setActive(false);
      // Refresh the setup state and recent list, but keep this run's outcome on screen.
      const message = $('lyricMessage').textContent, headline = $('lyricHeadline').textContent;
      await refreshLyrics();
      $('lyricHeadline').textContent = headline;
      $('lyricMessage').textContent = message;
    }
  };

  $('lyricCancel').onclick = async () => {
    if (!lyricJob) return;
    $('lyricCancel').disabled = true;
    try { await vf.api('/cancel', {job: lyricJob}); }
    catch (error) { $('lyricMessage').textContent = error.message; }
    finally { $('lyricCancel').disabled = false; }
  };
  $('lyricFinder').onclick = () => vf.reveal(lyricFile).catch(error => { $('lyricMessage').textContent = error.message; });
  $('aeScripts').onclick = () => vf.api('/lyrics/scripts', {}).catch(error => { $('lyricMessage').textContent = error.message; });

  // A finished download can go straight into lyric preparation.
  vf.onDownloaded = file => {
    show('toLyrics', MEDIA.test(file));
    $('toLyrics').onclick = () => { vf.tab('lyrics'); setSource(file); };
  };

  // ---------- Updates ----------
  const updateUI = {message: 'updateMessage', metrics: 'updateMetrics', progress: 'updateProgress',
    percent: 'updatePercent', elapsed: 'updateElapsed', details: 'updateDetails', log: 'updateLog'};
  let updateJob = null, readyJob = null, checking = false;
  const build = initial.build || {};

  function versionText() {
    if (!build.bundled) return 'Development version';
    const date = build.built ? new Date(build.built).toLocaleDateString() : '';
    return build.commit ? `Version ${build.commit}${date ? ' · built ' + date : ''}` : 'Version unknown';
  }
  $('versionLine').textContent = versionText();
  $('updateCurrent').textContent = 'You have: ' + versionText() + '.';

  async function checkUpdates() {
    if (checking || updateJob || readyJob) return;
    checking = true;
    $('updateCheck').disabled = true;
    show('updateNow', false);
    $('updateHeadline').textContent = 'Checking GitHub…';
    $('updateDetail').textContent = '';
    $('updateMessage').textContent = '';
    try {
      const r = await vf.api('/update/check', {});
      const latest = r.latest;
      const when = new Date(latest.date).toLocaleString();
      if (r.last_error) {
        $('updateMessage').textContent = r.last_error;
        show('updateDetails', true);
      }
      if (!r.can_update) {
        $('updateHeadline').textContent = 'Updates are off in this copy';
        $('updateDetail').textContent = `${r.reason} Newest on GitHub: ${latest.short} · ${latest.message} (${when}).`;
      } else if (r.available) {
        $('updateHeadline').textContent = 'An update is available';
        $('updateDetail').textContent = `${latest.message} (version ${latest.short}, ${when}). You have ${r.current}. ` +
          'Updating takes a minute or two; you can keep using the app until you restart.';
        show('updateNow', true);
      } else {
        $('updateHeadline').textContent = 'Media Tools is up to date';
        $('updateDetail').textContent = `Version ${latest.short} · ${latest.message} (${when}).`;
      }
    } catch (error) {
      $('updateHeadline').textContent = 'Could not check for updates';
      $('updateDetail').textContent = error.message;
    } finally {
      checking = false;
      $('updateCheck').disabled = false;
    }
  }

  $('updateCheck').onclick = checkUpdates;
  $('updateNow').onclick = async () => {
    if (updateJob) return;
    show('updateNow', false);
    $('updateCheck').disabled = true;
    $('updateLog').textContent = '';
    $('updateMessage').textContent = 'Starting…';
    setActive(true);
    try {
      updateJob = (await vf.api('/update', {})).job;
      show('updateCancel', true);
      const result = await follow(updateJob, updateUI);
      if (!result) {
        $('updateMessage').textContent = 'Update cancelled. Nothing was changed.';
        show('updateNow', true);
      } else {
        readyJob = updateJob;
        $('updateHeadline').textContent = 'Update ready';
        $('updateMessage').textContent = 'Restart to finish: the app closes, swaps in the new version and reopens.';
        show('updateRestart', true);
      }
    } catch (error) {
      $('updateHeadline').textContent = 'Update failed';
      $('updateMessage').textContent = error.message + ' Your current app was not changed.';
      show('updateDetails', true);
      show('updateNow', true);
    } finally {
      updateJob = null;
      show('updateCancel', false);
      $('updateCheck').disabled = !!readyJob;
      setActive(false);
    }
  };
  $('updateCancel').onclick = async () => {
    if (!updateJob) return;
    try { await vf.api('/cancel', {job: updateJob}); }
    catch (error) { $('updateMessage').textContent = error.message; }
  };
  $('updateRestart').onclick = async () => {
    if (!readyJob) return;
    if (window.downloadActive === true) {
      $('updateMessage').textContent = 'Finish or cancel the current download or lyrics job, then restart.';
      return;
    }
    $('updateRestart').disabled = true;
    try {
      await vf.api('/update/restart', {job: readyJob});
      if (window.webkit?.messageHandlers?.quitForUpdate) window.webkit.messageHandlers.quitForUpdate.postMessage({});
      else $('updateMessage').textContent = 'Quit and reopen the app to finish.';
    } catch (error) {
      $('updateMessage').textContent = error.message;
    } finally {
      // Still here after a while: the quit was declined, so the swap stood down. Allow another try.
      setTimeout(() => { $('updateRestart').disabled = false; }, 20000);
    }
  };

  // ---------- Navigation ----------
  $('lyricsNav').onclick = () => vf.tab('lyrics');
  $('updatesNav').onclick = () => vf.tab('updates');
  vf.onTab = name => {
    if (name === 'lyrics') refreshLyrics();
    if (name === 'updates') checkUpdates();
  };
})();
