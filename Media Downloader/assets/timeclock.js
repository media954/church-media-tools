// Home's time clock: a local log of clock-in, break, resume and clock-out times on this Mac. Labelled for Jibble,
// but nothing here talks to Jibble or any other service: the hours are only shown, for entering in Jibble by hand.
// The rules (state, totals, day and week splits) are pure and take the time as an argument, so
// Media Downloader/test/timeclock.test.html runs them on a pretend clock. Storage is a separate store object:
// serverStore() keeps the log in the app's own timeclock.json (timeclock.py); tests pass their own.
// Drawing lives in clockview.js.
(root => {
  const NEXT = {in: 'working', break: 'break', resume: 'working', out: 'off'};
  // Which events each state allows: off the clock, working or on a break.
  const ALLOWED = {off: ['in'], working: ['break', 'out'], break: ['resume', 'out']};
  const DAY = 86400000;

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
     never t + 24 h, so a daylight-saving day has 23 or 25 hours; and t's weekday. Tests pass another zone. */
  const LOCAL = {
    dayStart: (t, add = 0) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + add).getTime(); },
    weekday: t => new Date(t).getDay(),
  };
  const dayStart = LOCAL.dayStart;
  // The week holding t, starting on Calendar's day (VFWork.WEEK_START: 0 = Sunday).
  function weekRange(t, weekStart, calendar = LOCAL) {
    const offset = (calendar.weekday(t) - weekStart + 7) % 7;
    return [calendar.dayStart(t, -offset), calendar.dayStart(t, 7 - offset)];
  }

  /* Everything Home shows at time now. A clock that went backwards never makes time negative: an open segment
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
      today: {worked: sum('work', today0, today1), breaks: sum('breaks', today0, today1)},
      week: {worked: sum('work', week0, week1), breaks: sum('breaks', week0, week1)},
      // The shift under way: when it started, its time worked so far (breaks excluded) and the break running now.
      session: current ? {start: current.start, worked: total(current.work, at), breakStart: openBreak?.start ?? null,
                          onBreak: openBreak ? at - openBreak.start : 0} : null,
      // Today's shifts (any that touch today), with the part of each inside today.
      entries: all.filter(x => x.start < today1 && (x.end ?? at) > today0).map(x => ({
        start: x.start, end: x.end, worked: within(x.work, at, today0, today1), breaks: within(x.breaks, at, today0, today1)})),
    };
  }

  const pad = n => String(n).padStart(2, '0');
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

  // The app's store: timeclock.json through the local server. Only {type, at} pairs are sent, to 127.0.0.1.
  const serverStore = api => ({
    load: () => api('/timeclock', {}),
    save: change => api('/timeclock', change),
  });

  /* The clock itself: the last saved log, one change at a time. act() takes the moment of the click, saves it and
     only then shows the new state; while a save is out, further clicks do nothing. A failed save keeps the last
     saved state and remembers the change for retry() (with its original time). */
  function create({store, now = () => Date.now(), weekStart, calendar} = {}) {
    let saved = {revision: 0, events: []}, loaded = false, pending = false, failed = null, error = '';
    const listeners = new Set();
    const emit = (what) => { for (const fn of listeners) fn(what); };
    async function load() {
      try {
        saved = clean(await store.load());
        loaded = true;
        error = '';
      } catch (e) {
        error = 'Time clock couldn’t be read. ' + (e?.message || '');
      }
      emit({type: 'load'});
      return loaded;
    }
    async function send(change) {
      pending = true;
      emit({type: 'pending'});
      try {
        const reply = clean(await store.save(change));
        saved = reply;
        failed = null;
        error = '';
        emit({type: 'saved', event: change.add});
        return true;
      } catch (e) {
        failed = change;
        error = 'Not saved.';
        // Another window may have moved the clock on: if the saved log changed, show it and drop this change.
        try {
          const fresh = clean(await store.load());
          if (fresh.revision !== saved.revision) { saved = fresh; failed = null; error = ''; }
        } catch {}
        emit({type: 'failed', message: String(e?.message || e)});
        return false;
      } finally {
        pending = false;
        emit({type: 'idle'});
      }
    }
    function act(type) {
      if (pending || !loaded || !allowed(saved.events, type)) return Promise.resolve(false);
      const last = saved.events.length ? saved.events[saved.events.length - 1].at : 0;
      return send({revision: saved.revision, add: {type, at: Math.max(Math.round(now()), last)}});
    }
    const retry = () => (pending || !failed) ? Promise.resolve(false) : send(failed);
    return {
      load, act, retry,
      subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); },
      get pending() { return pending; },
      get loaded() { return loaded; },
      get error() { return error; },
      get canRetry() { return !!failed; },
      get events() { return saved.events.slice(); },
      view: (at = now()) => summarize(saved, at, {weekStart, calendar}),
      now,
    };
  }

  root.VFTimeclock = {mode, allowed, clean, shifts, summarize, weekRange, dayStart, LOCAL, clock, hours, serverStore, create, DAY};
})(typeof window !== 'undefined' ? window : globalThis);
