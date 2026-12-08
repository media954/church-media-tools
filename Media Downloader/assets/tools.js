// Captions and Updates pages. Loaded after interface.js, which provides window.vf.
(() => {
  const vf = window.vf;
  const $ = id => document.getElementById(id);
  const show = vf.show;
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

  // ui = {message, metrics, meter, details, log}
  // Uses the shared tracker: a lost status check shows "Reconnecting" and keeps the job, its
  // progress and its Cancel button; only the server saying the job ended stops it.
  async function follow(id, ui) {
    ui.meter.reset();
    show(ui.metrics, true);
    show(ui.details, true);
    const s = await vf.track(id, ui.owner, s => {
      $(ui.message).textContent = s.state === 'running' ? (s.stage || 'Working…') : s.message;
      ui.meter.update(s);
      $(ui.log).textContent = s.log || '';
    }, ms => { $(ui.message).textContent = vf.reconnecting(ms); }, 500);
    show(ui.metrics, false);
    if (s.state === 'error') throw new Error(s.message);
    return s.state === 'cancelled' ? null : s;
  }

  // ---------- Captions ----------
  const lyricUI = {owner: 'lyrics', message: 'lyricMessage', metrics: 'lyricMetrics', meter: new vf.Meter('lyric'),
    details: 'lyricDetails', log: 'lyricLog'};
  let lyricState = null, lyricSource = '', lyricJob = null, lyricFile = null, lyricFolder = null, lastOutcome = null;

  function lyricControls(disabled) {
    for (const id of ['chooseRecording', 'lyricMode', 'lyricLead', 'leadDown', 'leadUp']) $(id).disabled = disabled;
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
    let delay = null, repeat = null;
    const stop = () => { clearTimeout(delay); clearInterval(repeat); delay = repeat = null; };
    const nudge = () => {
      const next = Math.round((readLead() + step) * 10) / 10;
      renderLead(Math.min(5, Math.max(0, next)));
      if (button.disabled) stop();
    };
    button.addEventListener('pointerdown', event => {
      if (button.disabled || event.button !== 0) return;
      nudge();
      delay = setTimeout(() => { repeat = setInterval(nudge, 70); }, 380);
    });
    for (const type of ['pointerup', 'pointerleave', 'pointercancel']) button.addEventListener(type, stop);
    // Keyboard (Space / Enter) still steps once per press.
    button.addEventListener('click', event => { if (event.detail === 0) nudge(); });
  }
  $('lyricLead').addEventListener('change', () => renderLead());
  $('lyricLead').addEventListener('keydown', event => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    renderLead(Math.min(5, Math.max(0, Math.round((readLead() + (event.key === 'ArrowUp' ? .1 : -.1)) * 10) / 10)));
  });
  renderLead();

  function renderLyricButton() {
    const state = lyricState?.state;
    const label = {ready: 'Make captions', 'needs-setup': 'Set up captions',
      'needs-update': 'Update captions setup', 'needs-repair': 'Repair captions setup'}[state] || 'Make captions';
    $('lyricStart').textContent = label;
    $('lyricStart').disabled = !!lyricJob || !state || state === 'unsupported' ||
      (state === 'ready' && !lyricSource);
  }

  function setSource(path) {
    if (!path || lyricJob) return;
    lyricSource = path;
    $('lyricSource').value = path.split('/').filter(Boolean).pop() || path;
    $('lyricSource').title = path;
    lastOutcome = null;
    show('lyricFinder', false);
    show('lyricFolder', false);
    if (lyricState?.state === 'ready') {
      $('lyricHeadline').textContent = 'Ready to make captions';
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
      button.onclick = () => {
        setSource(item.file);
        $('lyricRecentOptions').open = false;
        $('lyricSource').focus();
      };
      return button;
    });
    if (!items.length) {
      const empty = document.createElement('p');
      empty.className = 'muted recent-empty';
      empty.textContent = 'Downloaded songs appear here.';
      items.push(empty);
    }
    $('lyricRecent').replaceChildren(...items);
    vf.pagers.lyrics.render();
  }

  async function refreshLyrics() {
    if (lyricJob) return;
    try {
      lyricState = await vf.api('/lyrics/status');
      renderRecent(lyricState.recent);
      $('lyricSetupNote').textContent = lyricState.details || '';
      if (lastOutcome) {
        $('lyricHeadline').textContent = lastOutcome.headline;
        $('lyricMessage').textContent = lastOutcome.message;
      } else if (lyricState.state === 'ready') {
        $('lyricHeadline').textContent = lyricSource ? 'Ready to make captions' : 'Choose a recording to begin';
        $('lyricMessage').textContent = '';
      } else {
        $('lyricHeadline').textContent = {unsupported: 'Not available on this Mac', 'needs-repair': 'The captions setup needs a repair',
          'needs-update': 'The captions setup needs an update'}[lyricState.state] || 'One-time setup needed';
        $('lyricMessage').textContent = lyricState.message +
          (lyricState.state === 'unsupported' ? '' : ' Keep the app open until it finishes.');
      }
    } catch (error) {
      $('lyricHeadline').textContent = 'Could not check the captions setup';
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
        $('lyricMessage').textContent = 'Choose a time between 0 and 5 seconds.';
        return;
      }
      $('lyricLead').removeAttribute('aria-invalid');
      request = {source: lyricSource, mode: $('lyricMode').value, lead};
    }
    let response;
    try {
      response = await vf.api(setup ? '/lyrics/setup' : '/lyrics', request);
    } catch (error) {
      $('lyricMessage').textContent = error.message;
      return;
    }
    await runLyrics(response.job, setup);
  };

  // Follows a lyrics or setup job to the end; also used to pick one up again after a reload.
  async function runLyrics(id, setup) {
    show('lyricFinder', false);
    show('lyricFolder', false);
    $('lyricLog').textContent = '';
    $('lyricHeadline').textContent = setup ? 'Setting up captions' : 'Making captions';
    $('lyricMessage').textContent = 'Starting…';
    lyricControls(true);
    setActive(true);
    try {
      lyricJob = id;
      renderLyricButton();
      show('lyricCancel', true);
      const result = await follow(lyricJob, lyricUI);
      if (!result) {
        $('lyricHeadline').textContent = 'Cancelled';
      } else if (setup) {
        $('lyricHeadline').textContent = 'Captions are set up';
        $('lyricMessage').textContent = lyricSource ? 'You can make captions now.' : 'Choose a recording to begin.';
      } else {
        lyricFile = result.file;
        $('lyricHeadline').textContent = `Ready: ${result.result?.screens ?? ''} caption screens`;
        $('lyricMessage').textContent = 'Import “IMPORT - Grouped Lyrics.srt” into After Effects. Review wording and timing first.';
        lyricFolder = result.result?.folder || null;
        show('lyricFinder', !!lyricFile);
        show('lyricFolder', !!lyricFolder);
      }
    } catch (error) {
      $('lyricHeadline').textContent = setup ? 'Setup stopped' : 'Captions stopped';
      $('lyricMessage').textContent = error.message;
      show('lyricDetails', true);
    } finally {
      lyricJob = null;
      show('lyricCancel', false);
      lyricControls(false);
      setActive(false);
      // Refresh the setup state and recent list, but keep this run's outcome on screen.
      // It stays visible when you switch tabs and come back, until you choose another recording.
      lastOutcome = {headline: $('lyricHeadline').textContent, message: $('lyricMessage').textContent};
      await refreshLyrics();
    }
  }

  $('lyricCancel').onclick = async () => {
    if (!lyricJob) return;
    $('lyricCancel').disabled = true;
    try { await vf.api('/cancel', {job: lyricJob}); }
    catch (error) { $('lyricMessage').textContent = error.message; }
    finally { $('lyricCancel').disabled = false; }
  };
  $('lyricFinder').onclick = () => vf.reveal(lyricFile).catch(error => { $('lyricMessage').textContent = error.message; });
  $('lyricFolder').onclick = () => vf.api('/open-folder', {folder: lyricFolder}).catch(error => { $('lyricMessage').textContent = error.message; });

  // A finished download can go straight into captions.
  vf.onDownloaded = file => {
    show('toLyrics', MEDIA.test(file));
    $('toLyrics').onclick = () => { vf.tab('lyrics'); setSource(file); };
  };

  // ---------- Updates ----------
  const updateUI = {owner: 'updates', message: 'updateMessage', metrics: 'updateMetrics', meter: new vf.Meter('update'),
    details: 'updateDetails', log: 'updateLog'};
  let updateJob = null, readyJob = null, checking = false;
  const build = initial.build || {};

  function versionText() {
    if (!build.bundled) return 'Development version';
    const date = build.built ? new Date(build.built).toLocaleDateString() : '';
    return build.commit ? `Version ${build.commit}${date ? ' · built ' + date : ''}` : 'Version unknown';
  }
  $('versionLine').textContent = versionText();
  let lastChecked = 0;
  function showChecked() {
    $('updateCurrent').textContent = lastChecked
      ? 'Last checked ' + new Date(lastChecked).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}) + '.'
      : '';
  }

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
          'Updating takes a minute or two and you can keep working meanwhile. When it’s ready the app restarts on its own, after any download or captions job finishes.';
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
      lastChecked = Date.now();
      showChecked();
      $('updateCheck').disabled = false;
    }
  }

  $('updateCheck').onclick = checkUpdates;
  $('updateNow').onclick = async () => {
    if (updateJob) return;
    let id;
    try {
      id = (await vf.api('/update', {})).job;
    } catch (error) {
      $('updateMessage').textContent = error.message;
      return;
    }
    await runUpdate(id);
  };

  // Follows an update to the end; also used to pick one up again after a reload.
  async function runUpdate(id) {
    show('updateNow', false);
    $('updateCheck').disabled = true;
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
      updateJob = null;
      show('updateCancel', false);
      $('updateCheck').disabled = !!readyJob;
      setActive(false);
    }
  }
  $('updateCancel').onclick = async () => {
    if (!updateJob) return;
    try { await vf.api('/cancel', {job: updateJob}); }
    catch (error) { $('updateMessage').textContent = error.message; }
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
  vf.onTab = name => {
    if (name === 'lyrics') refreshLyrics();
    // Settings checks GitHub on the first visit, then only when asked or after 15 minutes.
    if (name === 'updates' && Date.now() - lastChecked > 15 * 60 * 1000) checkUpdates();
  };
  // A lyrics, setup or update job was running when the page reloaded: follow it again.
  vf.onActive = active => {
    if (active.kind === 'update') { vf.tab('updates'); lastChecked = Date.now(); runUpdate(active.job); }
    else if (active.kind === 'lyrics' || active.kind === 'lyrics-setup') {
      vf.tab('lyrics');
      if (active.request?.source) setSource(active.request.source);
      runLyrics(active.job, active.kind === 'lyrics-setup');
    }
  };
})();
