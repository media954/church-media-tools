// The app's time clock: a local log of clock-in, break, resume and clock-out times on this Mac. Nothing here talks
// to Jibble or any other service: the hours are only shown, for entering in Jibble by hand.
// The rules (state, totals, day and week splits, reminders) are pure and take the time as an argument, so
// Media Downloader/test/timeclock.test.html runs them on a pretend clock. Storage is a separate store object:
// serverStore() keeps the log in the app's own timeclock.json (timeclock.py); tests pass their own.
// Drawing lives in clockview.js.
(root => {
  const NEXT = {in: 'working', break: 'break', resume: 'working', out: 'off'};
  // Which events each state allows: off the clock, working or on a break.
  const ALLOWED = {off: ['in'], working: ['break', 'out'], break: ['resume', 'out']};
  const NAME = {in: 'Clock in', break: 'Start break', resume: 'Resume', out: 'Clock out'};
  const DAY = 86400000;
  // A click may land this far before the last entry (the clock nudged back) and still count, at that entry's time.
  // Further back, the Mac's clock is wrong: nothing is saved until it is checked.
  const SKEW = 2 * 60000;
  // A saved entry this far ahead of the clock is dated in the future (the Mac's date was wrong): timeclock.py's
  // AHEAD_MS. The clock then offers to remove the entries after now.
  const FUTURE = 5 * 60000;
  // A request to the app that hasn't answered by then is treated as a lost answer (the log is read again).
  const TIMEOUT = 15000;
  // A reminder whose time passed this long ago (the Mac asleep, the app closed) is skipped, not shown late.
  const STALE = 2 * 3600000;
  const SNOOZE = 10 * 60000;

  const mode = events => events.length ? NEXT[events[events.length - 1].type] : 'off';
  const allowed = (events, type) => ALLOWED[mode(events)].includes(type);

  // A stored log that follows the rules from the start (anything else is read as empty).
  function clean(saved) {
    const events = Array.isArray(saved?.events) ? saved.events : [];
    const revision = Number.isInteger(saved?.revision) && saved.revision >= 0 ? saved.revision : 0;
    let state = 'off', last = -Infinity;
    for (const e of events) {
      if (!e || !ALLOWED[state].includes(e.type) || !Number.isInteger(e.at) || e.at < last) return {revision, events: []};
      state = NEXT[e.type];
      last = e.at;
    }
    return {revision, events: events.map(e => ({type: e.type, at: e.at}))};
  }

  /* Shifts from the events: {start, end, breaks: [{start, end}]}; an open shift or break ends at null. Work
     segments run from in or resume to break or out, break segments from break to resume or out, so a break is
     taken out exactly once and clocking out during a break ends that break at the same moment. */
  function shifts(events) {
    const out = [];
    let shift = null;
    for (const e of events) {
      if (e.type === 'in') out.push(shift = {start: e.at, end: null, breaks: [], work: [{start: e.at, end: null}]});
      else if (!shift) continue;
      else if (e.type === 'break') { shift.work[shift.work.length - 1].end = e.at; shift.breaks.push({start: e.at, end: null}); }
      else if (e.type === 'resume') { shift.breaks[shift.breaks.length - 1].end = e.at; shift.work.push({start: e.at, end: null}); }
      else if (e.type === 'out') {
        const open = [...shift.work, ...shift.breaks].find(s => s.end === null);
        if (open) open.end = e.at;
        shift.end = e.at;
        shift = null;
      }
    }
    return out;
  }

  // Milliseconds of these segments inside [from, to). Real instants, so a 23- or 25-hour day counts what it holds.
  const within = (segments, now, from, to) => segments.reduce((sum, s) =>
    sum + Math.max(0, Math.min(s.end ?? now, to) - Math.max(s.start, from)), 0);
  const total = (segments, now) => segments.reduce((sum, s) => sum + Math.max(0, (s.end ?? now) - s.start), 0);

  /* The Mac's calendar: local midnight starting the day that holds t (add days on), from the calendar date and
     never t + 24 h, so a daylight-saving day has 23 or 25 hours; t's weekday; and a local wall time on t's day
     (minutes after midnight, also by the calendar date). Tests pass another zone. */
  const LOCAL = {
    dayStart: (t, add = 0) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + add).getTime(); },
    weekday: t => new Date(t).getDay(),
    at: (t, minutes) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, minutes).getTime(); },
  };
  const dayStart = LOCAL.dayStart;
  // The week holding t, starting on Calendar's day (VFWork.WEEK_START: 0 = Sunday).
  function weekRange(t, weekStart, calendar = LOCAL) {
    const offset = (calendar.weekday(t) - weekStart + 7) % 7;
    return [calendar.dayStart(t, -offset), calendar.dayStart(t, 7 - offset)];
  }
  const pad = n => String(n).padStart(2, '0');
  // The local date holding t, as 2026-12-15 (the key a reminder or cue is remembered under).
  function dateKey(t, calendar = LOCAL) {
    if (calendar.key) return calendar.key(t);
    const d = new Date(calendar.dayStart(t));
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  /* Everything the clock shows at time now. A clock that went backwards never makes time negative: an open segment
     runs to at least the last event. */
  function summarize(saved, now, options = {}) {
    const events = clean(saved).events;
    const last = events.length ? events[events.length - 1].at : -Infinity;
    const at = Math.max(now, last);
    const weekStart = options.weekStart ?? root.VFWork?.WEEK_START ?? 0;
    const all = shifts(events);
    const calendar = options.calendar || LOCAL;
    const [today0, today1] = [calendar.dayStart(at), calendar.dayStart(at, 1)];
    const [week0, week1] = weekRange(at, weekStart, calendar);
    const sum = (key, from, to) => all.reduce((s, x) => s + within(x[key], at, from, to), 0);
    const current = all.length && all[all.length - 1].end === null ? all[all.length - 1] : null;
    const openBreak = current?.breaks.find(b => b.end === null) || null;
    return {
      mode: mode(events),
      now: at,
      day: today0,
      today: {worked: sum('work', today0, today1), breaks: sum('breaks', today0, today1)},
      week: {worked: sum('work', week0, week1), breaks: sum('breaks', week0, week1)},
      // The shift under way: when it started, its time worked so far (breaks excluded) and the break running now.
      session: current ? {start: current.start, worked: total(current.work, at), breakStart: openBreak?.start ?? null,
                          onBreak: openBreak ? at - openBreak.start : 0, sinceToday: current.start >= today0} : null,
      // Today's shifts (any that touch today), with the part of each inside today.
      entries: all.filter(x => x.start < today1 && (x.end ?? at) > today0).map(x => ({
        start: x.start, end: x.end, worked: within(x.work, at, today0, today1), breaks: within(x.breaks, at, today0, today1)})),
    };
  }

  // 01:24:08 (hours keep counting past 99).
  function clock(ms) {
    const s = Math.floor(Math.max(0, ms) / 1000);
    return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
  }
  // 1h 45m (whole minutes, rounded down, so it never runs ahead of the live clock).
  function hours(ms) {
    const m = Math.floor(Math.max(0, ms) / 60000);
    return `${Math.floor(m / 60)}h ${pad(m % 60)}m`;
  }

  /* ---- Reminders (Settings › Time clock reminders): optional, in the app only, never a punch ----
     {days: [0–6], start: {on, at: 'HH:MM'}, end: {on, at}, seen: {start, end, cue: date}, snooze: {kind, date, until}}.
     Nothing is assumed: no days, no times until the person picks them. */
  const NO_REMINDERS = () => ({days: [], start: {on: false, at: ''}, end: {on: false, at: ''}, seen: {}, snooze: null});
  const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/, DATE = /^\d{4}-\d{2}-\d{2}$/;
  function cleanReminders(doc) {
    const out = NO_REMINDERS();
    if (!doc || typeof doc !== 'object') return out;
    if (Array.isArray(doc.days)) out.days = [...new Set(doc.days.filter(d => Number.isInteger(d) && d >= 0 && d <= 6))].sort((a, b) => a - b);
    for (const kind of ['start', 'end']) {
      const part = doc[kind];
      if (part && typeof part === 'object') out[kind] = {on: part.on === true, at: HHMM.test(part.at) ? part.at : ''};
    }
    if (doc.seen && typeof doc.seen === 'object') {
      for (const key of ['start', 'end', 'cue']) if (DATE.test(doc.seen[key] || '')) out.seen[key] = doc.seen[key];
    }
    const s = doc.snooze;
    if (s && ['start', 'end'].includes(s.kind) && DATE.test(s.date || '') && Number.isInteger(s.until) && s.until > 0) {
      out.snooze = {kind: s.kind, date: s.date, until: s.until};
    }
    return out;
  }
  const minutes = hhmm => +hhmm.slice(0, 2) * 60 + +hhmm.slice(3);
  // A reminder that is on and complete (a day and a time chosen).
  const active = (doc, kind) => doc[kind].on && !!doc[kind].at && doc.days.length > 0;

  /* The reminder due at now, if any: {kind, date, at}. Start only while off the clock with no shift yet today; end
     only while working or on a break. Once per day each (seen), again once after a snooze, never when stale. */
  function reminderDue(doc, view, now, calendar = LOCAL) {
    doc = cleanReminders(doc);
    for (const kind of ['start', 'end']) {
      if (!active(doc, kind) || !doc.days.includes(calendar.weekday(now))) continue;
      if (kind === 'start' ? view.mode !== 'off' || view.entries.length > 0 : view.mode === 'off') continue;
      const date = dateKey(now, calendar), at = calendar.at(now, minutes(doc[kind].at));
      const snoozed = doc.snooze?.kind === kind && doc.snooze.date === date ? doc.snooze.until : 0;
      const when = snoozed || at;
      if (now < when || now - when > STALE) continue;
      if (doc.seen[kind] === date && !snoozed) continue;
      return {kind, date, at, snoozed};
    }
    return null;
  }
  // When a reminder could next come due (so an idle clock knows when to look again), or Infinity.
  function nextReminder(doc, now, calendar = LOCAL) {
    doc = cleanReminders(doc);
    let next = Infinity;
    for (let add = 0; add < 8; add++) {
      const day = calendar.dayStart(now, add) + 3600000;   // an hour into that day: its weekday and date, whatever DST does
      if (!doc.days.includes(calendar.weekday(day))) continue;
      for (const kind of ['start', 'end']) {
        if (!active(doc, kind)) continue;
        const at = calendar.at(day, minutes(doc[kind].at));
        if (at > now) next = Math.min(next, at);
      }
      if (next < Infinity) break;
    }
    if (doc.snooze && doc.snooze.until > now) next = Math.min(next, doc.snooze.until);
    return next;
  }

  /* The app's store: timeclock.json through the local server. Only {type, at} pairs are sent, to 127.0.0.1. A
     request that hangs is given up after TIMEOUT, so the clock never stays "saving". A change not yet known to be
     saved is also kept in pageStore (unsaved.get/set), so a reload, crash or relaunch can offer it again. */
  const UNSAVED_KEY = 'vf.timeclock.unsaved';
  // Small notes that outlive a relaunch. A cookie, not localStorage: the server's port is new each launch, and
  // localStorage belongs to one port. The app's web view is the only one that holds it.
  const pageStore = {
    getItem(key) {
      const found = root.document.cookie.split('; ').find(c => c.startsWith(key + '='));
      return found ? decodeURIComponent(found.slice(key.length + 1)) : null;
    },
    setItem(key, value) { root.document.cookie = `${key}=${encodeURIComponent(value)}; path=/; max-age=604800; samesite=strict`; },
    removeItem(key) { root.document.cookie = `${key}=; path=/; max-age=0; samesite=strict`; },
  };
  function serverStore(api, {timeout = TIMEOUT, storage} = {}) {
    const call = body => {
      const stop = new AbortController();
      const timer = setTimeout(() => stop.abort(), timeout);
      return api('/timeclock', body, stop.signal)
        .catch(e => { throw stop.signal.aborted ? new Error('The app didn’t answer in time.') : e; })
        .finally(() => clearTimeout(timer));
    };
    const place = () => storage === undefined ? pageStore : storage;
    return {
      load: () => call({}),
      save: change => call(change),
      unsaved: {
        get() { try { return JSON.parse(place()?.getItem(UNSAVED_KEY) || 'null'); } catch { return null; } },
        set(change) {
          try { if (change) place()?.setItem(UNSAVED_KEY, JSON.stringify(change)); else place()?.removeItem(UNSAVED_KEY); } catch {}
        },
      },
    };
  }

  // The change was saved after all: the log holds exactly this event, at exactly this time, after that revision.
  // A newer revision alone proves nothing (another window may have moved the clock on).
  const landed = (log, change) => log.revision > change.revision &&
    log.events.some(e => e.type === change.add.type && e.at === change.add.at);
  const lastAt = log => log.events.length ? log.events[log.events.length - 1].at : 0;
  // A change kept from before a reload: {revision, add: {type, at}} with a known type and a whole-number time.
  const keptChange = c => c && Number.isInteger(c.revision) && c.add && NAME[c.add.type] && Number.isInteger(c.add.at) ? c : null;

  /* The clock itself: the last saved log, one change at a time. act() takes the moment of the click, saves it and
     only then shows the new state; while a save is out, further clicks do nothing. A failed save keeps the last
     saved state and holds the change (with its original time) until it is retried or discarded: no other change
     can replace it meanwhile. When the answer was lost, the log is read again and decides. A change not yet known
     to be saved is remembered by the store (store.unsaved, when it has one) and offered again after a reload. */
  function create({store, now = () => Date.now(), weekStart, calendar} = {}) {
    let saved = {revision: 0, events: []}, loaded = false, pending = false, failed = null, error = '', uncertain = false;
    let saving = null;
    let reminders = NO_REMINDERS();
    // Reminder saves go out one at a time, in order. Until the newest has been saved, the page's own copy wins over
    // any reply (a punch's reply carries the reminders as last saved, which may be older).
    let reminderRound = 0, reminderDirty = false, reminderQueue = Promise.resolve();
    const listeners = new Set();
    const emit = (what) => { for (const fn of listeners) fn(what); };
    const keep = reply => {
      if (!reminderDirty && reply && typeof reply === 'object' && 'reminders' in reply) reminders = cleanReminders(reply.reminders);
    };
    const remember = change => { try { store.unsaved?.set(change); } catch {} };
    const recall = () => { try { return keptChange(store.unsaved?.get()); } catch { return null; } };
    // A change from before a reload or crash: gone if it was saved after all, else offered again (never sent on its
    // own) while it still fits the log.
    function restore() {
      const kept = !failed && !pending ? recall() : null;
      if (!kept) return;
      if (landed(saved, kept) || !allowed(saved.events, kept.add.type) || kept.add.at < lastAt(saved)) { remember(null); return; }
      failed = {revision: saved.revision, add: {type: kept.add.type, at: kept.add.at}};
      uncertain = false;
      error = 'Not saved.';
    }
    async function load() {
      try {
        const reply = await store.load();
        saved = clean(reply);
        keep(reply);
        loaded = true;
        if (!failed) error = '';
        restore();
      } catch (e) {
        error = 'Time clock couldn’t be read. ' + (e?.message || '');
      }
      emit({type: 'load'});
      return loaded;
    }
    async function send(change) {
      pending = true;
      saving = change.add;
      remember(change);
      emit({type: 'pending'});
      try {
        const reply = await store.save(change);
        saved = clean(reply);
        keep(reply);
        failed = null; error = ''; uncertain = false;
        remember(null);
        emit({type: 'saved', event: change.add});
        return true;
      } catch (e) {
        const message = String(e?.message || e);
        let fresh = null;
        try { const reply = await store.load(); fresh = clean(reply); keep(reply); } catch {}
        if (fresh && landed(fresh, change)) {
          // Saved after all (only the answer was lost): one success, exactly as if it had come back.
          saved = fresh; failed = null; error = ''; uncertain = false;
          remember(null);
          emit({type: 'saved', event: change.add, confirmed: 'reread'});
          return true;
        }
        if (fresh && fresh.revision !== change.revision) {
          // Another window moved the clock on and this change was refused: show that, and say so.
          saved = fresh; failed = null; uncertain = false;
          remember(null);
          error = `Not saved: the time clock changed in another window. Check it before you ${NAME[change.add.type].toLowerCase()}.`;
          emit({type: 'failed', message, conflict: true});
          return false;
        }
        // Not saved (the log is unchanged), or the log couldn't be read: keep the change for retry or discard.
        failed = change;
        uncertain = !fresh;
        error = uncertain ? 'Couldn’t confirm it was saved.' : 'Not saved.';
        emit({type: 'failed', message});
        return false;
      } finally {
        pending = false;
        saving = null;
        emit({type: 'idle'});
      }
    }
    function act(type) {
      if (pending || !loaded) return Promise.resolve(false);
      // An unsaved change comes first: the same action saves it at its own time; nothing else replaces it.
      if (failed) return failed.add.type === type ? send(failed) : Promise.resolve(false);
      if (!allowed(saved.events, type)) return Promise.resolve(false);
      const last = saved.events.length ? saved.events[saved.events.length - 1].at : 0, t = Math.round(now());
      if (t < last - SKEW) {
        error = 'This Mac’s clock is earlier than your last entry. Check the date and time in System Settings.';
        emit({type: 'failed', message: error, behind: true});
        return Promise.resolve(false);
      }
      return send({revision: saved.revision, add: {type, at: Math.max(t, last)}});
    }
    const retry = () => (pending || !failed) ? Promise.resolve(false) : send(failed);
    // Drop an unsaved change on purpose (the person chose Discard), or clear a message.
    function discard() {
      if (pending) return false;
      if (failed) remember(null);
      failed = null; error = ''; uncertain = false;
      emit({type: 'discard'});
      return true;
    }
    // The last saved entry is later than this Mac's clock (its date was wrong when it was saved).
    const future = (at = now()) => loaded && lastAt(saved) > at + FUTURE;
    // Remove only the entries later than this Mac's clock (timeclock.py decides which, by its own clock).
    async function dropFuture() {
      if (pending || !loaded || !future()) return false;
      pending = true;
      emit({type: 'pending'});
      try {
        const reply = await store.save({revision: saved.revision, drop_future: true});
        saved = clean(reply);
        keep(reply);
        error = failed ? error : '';
        emit({type: 'repaired'});
        return true;
      } catch (e) {
        try { const reply = await store.load(); saved = clean(reply); keep(reply); } catch {}
        error = 'Couldn’t remove them. ' + String(e?.message || e);
        emit({type: 'failed', message: error});
        return false;
      } finally {
        pending = false;
        emit({type: 'idle'});
      }
    }
    function saveReminders(doc) {
      const next = cleanReminders(doc), mine = ++reminderRound;
      reminders = next;   // the page uses them at once; a failed save only means they may not survive a relaunch
      reminderDirty = true;
      emit({type: 'reminders'});
      const run = reminderQueue.then(async () => {
        try {
          const reply = await store.save({reminders: next});
          if (mine === reminderRound) { reminderDirty = false; keep(reply); }
          return true;
        } catch { return false; }
      });
      reminderQueue = run;
      return run;
    }
    return {
      load, act, retry, discard, dropFuture, saveReminders,
      subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); },
      get pending() { return pending; },
      get loaded() { return loaded; },
      get error() { return error; },
      get canRetry() { return !!failed; },
      get uncertain() { return uncertain; },
      get unsaved() { return failed ? {...failed.add} : null; },
      // The punch being saved now ({type, at}), or null.
      get saving() { return saving ? {...saving} : null; },
      get future() { return future(); },
      get reminders() { return cleanReminders(reminders); },
      get events() { return saved.events.slice(); },
      view: (at = now()) => summarize(saved, at, {weekStart, calendar}),
      due: (at = now()) => reminderDue(reminders, summarize(saved, at, {weekStart, calendar}), at, calendar),
      nextReminder: (at = now()) => nextReminder(reminders, at, calendar),
      dateKey: (at = now()) => dateKey(at, calendar),
      now,
    };
  }

  root.VFTimeclock = {mode, allowed, clean, shifts, summarize, weekRange, dayStart, dateKey, LOCAL, clock, hours, serverStore, pageStore,
                      create, cleanReminders, reminderDue, nextReminder, NO_REMINDERS, NAME, DAY, SKEW, STALE, SNOOZE, FUTURE,
                      TIMEOUT};
})(typeof window !== 'undefined' ? window : globalThis);
