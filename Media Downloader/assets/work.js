// Home's "My work": which tasks come first and how much of the list fits. No page or network code here, so the
// same rules run in the app and in Media Downloader/test/home.test.html.
(root => {
  const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

  // A calendar date as a day count. Date-only values are never turned into a UTC instant, so a task due
  // "2026-12-18" is the 18th wherever the Mac is.
  function dayNumber(key) {
    const m = DAY.exec(key || '');
    if (!m) return null;
    const y = +m[1], mo = +m[2], d = +m[3];
    const t = Date.UTC(y, mo - 1, d);
    const back = new Date(t);
    if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
    return t / 86400000;
  }
  const pad = n => String(n).padStart(2, '0');
  // Today on this Mac's clock, as YYYY-MM-DD.
  const localKey = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  // A remote instant (with its offset) lands on the local day it falls on here.
  function dueKey(item) {
    if (item.due && dayNumber(item.due) !== null) return item.due;
    if (item.dueAt) {
      const at = new Date(item.dueAt);
      if (!isNaN(at)) return localKey(at);
    }
    return '';
  }
  // A local Date at noon on that day, for showing it (noon keeps daylight-saving changes away from midnight).
  function dayDate(key) {
    const m = DAY.exec(key);
    return m ? new Date(+m[1], +m[2] - 1, +m[3], 12) : null;
  }

  // overdue, today, upcoming or none.
  function bucket(item, today) {
    const due = dayNumber(dueKey(item)), now = dayNumber(today);
    if (due === null) return 'none';
    return due < now ? 'overdue' : due === now ? 'today' : 'upcoming';
  }
  const RANK = {overdue: 0, today: 1, upcoming: 2, none: 3};

  /* Local tasks and remote work as one list of rows: {key, title, project, due, done, source, readOnly, task}.
     Local tasks keep their own object (task) so a row always edits the task it shows, whatever the sort. */
  function rows(tasks, remote) {
    const out = (tasks || []).map(t => ({key: 'local:' + t.id, id: t.id, title: t.title, project: t.project || '',
      due: dueKey(t), done: !!t.done, source: '', readOnly: false, task: t}));
    const seen = new Set(out.map(r => r.key));
    for (const r of remote || []) {
      if (!r || seen.has(r.key)) continue;
      seen.add(r.key);
      out.push({key: r.key, id: r.key, title: r.title, project: r.project || '', due: dueKey(r), done: !!r.done,
        channel: r.channel || '', source: r.source || '', readOnly: true, link: r.link || '', task: null,
        // Shown only when the source supplies it. Acknowledged never means done.
        acknowledged: typeof r.acknowledged === 'boolean' ? r.acknowledged : null,
        // First-seen order from Chaser.swift (0 = already open on the first read). Never shown.
        seq: Number.isFinite(r.seq) ? r.seq : null});
    }
    return out;
  }

  // Open work in order: overdue (oldest first), today, upcoming (soonest first), then undated. Equal dates keep
  // the order they came in, so a refresh never reshuffles them.
  function queue(list, today) {
    return list.map((row, i) => ({row, i, b: bucket(row, today), d: dayNumber(row.due)}))
      .filter(x => !x.row.done)
      .sort((a, b) => RANK[a.b] - RANK[b.b] || (a.d ?? 0) - (b.d ?? 0) || a.i - b.i)
      .map(x => Object.assign(x.row, {bucket: x.b}));
  }
  const completed = list => list.filter(r => r.done);

  /* Home's "To acknowledge": open Chaser assignments whose acknowledgment is known to be missing (false, never
     null: an absent field is not "new"). Newest first by first-seen number; equal numbers (the backlog found on
     the first read, or tasks that arrived in the same refresh) keep the queue's due order, so neither a refresh
     nor a new API order can promote an older task. */
  function toAcknowledge(list, today) {
    const waiting = (list || []).filter(r => r && r.source === 'Chaser' && r.acknowledged === false && !r.done);
    return queue(waiting, today).map((row, i) => ({row, i, s: Number.isFinite(row.seq) ? row.seq : 0}))
      .sort((a, b) => b.s - a.s || a.i - b.i).map(x => x.row);
  }
  // What My tasks shows for Home's "View all": every open assignment still waiting, whatever its date.
  const ACK_FILTER = {ack: 'no', status: 'open', due: 'any', day: ''};

  /* When to read Chaser again. Healthy: every 5 minutes in the foreground, or on coming back to the app once the
     last good read is over 2 minutes old. After failures: wait 5, 10, then 20 minutes (the most) between tries,
     whatever brought the app back. Times are in milliseconds. */
  const MINUTE = 60000;
  const chaserWait = fails => (fails > 0 ? Math.min(20, 5 * 2 ** (fails - 1)) : 5) * MINUTE;
  function chaserRefreshDue({now, lastTry = 0, lastGood = 0, fails = 0, returning = false}) {
    if (fails > 0) return now - lastTry >= chaserWait(fails);
    if (returning && now - lastGood >= 2 * MINUTE && now - lastTry >= 2 * MINUTE) return true;
    return now - lastTry >= chaserWait(0);
  }

  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  // "3 days overdue", "Today", "Tomorrow", "Friday", "Dec 28" (with the year when it isn't this year).
  function dueLabel(due, today, locale) {
    const d = dayNumber(due), now = dayNumber(today);
    if (d === null) return '';
    if (d < now) return plural(now - d, 'day', 'days') + ' overdue';
    if (d === now) return 'Today';
    if (d === now + 1) return 'Tomorrow';
    const date = dayDate(due);
    if (d - now < 7) return date.toLocaleDateString(locale, {weekday: 'long'});
    const sameYear = due.slice(0, 4) === today.slice(0, 4);
    return date.toLocaleDateString(locale, sameYear ? {month: 'short', day: 'numeric'} : {month: 'short', day: 'numeric', year: 'numeric'});
  }
  const fullDate = (due, locale) => {
    const date = dayDate(due);
    return date ? date.toLocaleDateString(locale, {weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'}) : '';
  };

  /* How many rows fit: entries are [{head, row}] heights in pixels in list order (head is the group heading
     above that row, 0 when none). The heading always comes with its first row, a row is never cut, and when
     rows are left over the footer (View all) gets its room. At least one row shows. */
  function fitCount(entries, space, footer) {
    let used = 0;
    for (let n = 0; n < entries.length; n++) {
      const need = used + entries[n].head + entries[n].row;
      const last = n === entries.length - 1;
      if (need + (last ? 0 : footer) > space) return Math.max(1, n);
      used = need;
    }
    return entries.length;
  }

  /* Upcoming: the next `days` dates after today that have open work (all of them when days is omitted), from
     the whole queue (never just what didn't fit): [{due, label, count, first, rows}]. rows are that day's open
     tasks in the order they came in; label is short: "Tue 15" within two weeks, else "Feb 12". */
  function upcoming(queueRows, today, days, locale) {
    const now = dayNumber(today), out = [];
    for (const row of queueRows) {
      const d = dayNumber(row.due);
      if (d === null || d <= now || row.done) continue;
      const hit = out.find(x => x.due === row.due);
      if (hit) { hit.rows.push(row); continue; }
      out.push({due: row.due, d, rows: [row]});
    }
    out.sort((a, b) => a.d - b.d);
    return out.slice(0, days ?? out.length).map(({due, d, rows}) => {
      const date = dayDate(due);
      const label = d - now < 14
        ? date.toLocaleDateString(locale, {weekday: 'short'}) + ' ' + date.getDate()
        : date.toLocaleDateString(locale, due.slice(0, 4) === today.slice(0, 4) ? {month: 'short', day: 'numeric'} : {month: 'short', day: 'numeric', year: 'numeric'});
      return {due, label, count: rows.length, first: rows[0].title, rows};
    });
  }

  // ---- Calendar arithmetic: date keys only, so daylight saving and time zones never move a day ----
  const keyOf = n => { const d = new Date(n * 86400000); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
  const addDays = (key, n) => keyOf(dayNumber(key) + n);
  // The same day n months on, clamped to that month's last day (Jan 31 + 1 month = Feb 28 or 29).
  function addMonths(key, n) {
    const m = DAY.exec(key);
    const index = +m[1] * 12 + (+m[2] - 1) + n, y = Math.floor(index / 12), mo = index - y * 12;
    const last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
    return `${y}-${pad(mo + 1)}-${pad(Math.min(+m[3], last))}`;
  }
  // 0 = Sunday, as in the church's Google Calendar. Used for Month, Week, the mini month and keyboard moves.
  const WEEK_START = 0;
  const weekday = key => (dayNumber(key) + 4) % 7;   // 1970-01-01 was a Thursday
  const weekStart = (key, start = WEEK_START) => addDays(key, -((weekday(key) - start + 7) % 7));
  const weekDays = (key, start) => Array.from({length: 7}, (_, i) => addDays(weekStart(key, start), i));
  // Complete weeks covering the month that holds key: 4, 5 or 6 rows of 7 keys, adjacent days included.
  function monthWeeks(key, start = WEEK_START) {
    const first = key.slice(0, 8) + '01', next = addMonths(first, 1);
    const out = [];
    for (let d = weekStart(first, start); d < next; d = addDays(d, 7)) out.push(weekDays(d, start));
    return out;
  }
  const sameMonth = (a, b) => a.slice(0, 7) === b.slice(0, 7);

  /* Everything dated, as calendar items: [{id, day, time, title, kind, row|service}]. Open tasks keep their own
     due day (overdue never moves to today); services carry their local time. All-day first, then by time, then
     by id, so equal titles stay separate and the order never shuffles. */
  function calendarItems(openRows, services) {
    const out = [];
    for (const r of openRows || []) if (r.due && !r.done) out.push({id: r.key, day: r.due, time: '', title: r.title, kind: 'task', row: r});
    (services || []).forEach((s, i) => {
      const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(s.when || '');
      if (m) out.push({id: 'service:' + i, day: m[1], time: m[2], title: s.title, kind: 'service', service: s});
    });
    return out.sort((a, b) => a.day.localeCompare(b.day) || (a.time ? 1 : 0) - (b.time ? 1 : 0)
      || a.time.localeCompare(b.time) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }
  const byDay = items => items.reduce((map, item) => ((map[item.day] ||= []).push(item), map), {});

  // How a month cell shows n items when `room` titles fit: never a dot alone, "+N more" counts exactly the hidden.
  function cellFit(n, room) {
    if (n <= room) return {show: n, more: 0};
    if (room <= 1) return {show: 0, more: n};
    return {show: room - 1, more: n - room + 1};
  }

  // ---- My tasks: one filter model for the list, its counts and Home's View all ----
  // day: one date (YYYY-MM-DD); '' for any. Home's Upcoming used to set it and now opens UPCOMING_FILTER.
  const FILTER = {ack: 'any', status: 'open', due: 'any', source: 'any', project: '', starred: false, text: '', day: ''};
  function inDue(row, due, today) {
    if (due === 'any') return true;
    const b = bucket(row, today);
    if (due === 'attention') return b === 'overdue' || b === 'today';
    if (due === 'week') return b !== 'none' && dayNumber(row.due) >= dayNumber(weekStart(today))
      && dayNumber(row.due) < dayNumber(weekStart(today)) + 7;
    return b === due;   // overdue, today, upcoming, none
  }
  function filterRows(list, f, today, stars) {
    const text = (f.text || '').trim().toLowerCase();
    return list.filter(r => (f.status === 'all' || (f.status === 'done') === !!r.done)
      && (!f.ack || f.ack === 'any' || (r.source === 'Chaser' && r.acknowledged === (f.ack === 'yes')))
      && inDue(r, f.due, today)
      && (!f.day || r.due === f.day)
      && (f.source === 'any' || (f.source === 'local' ? !r.readOnly : r.source === f.source))
      && (!f.project || r.project === f.project)
      && (!f.starred || (stars || []).includes(r.key))
      && (!text || (r.title + ' ' + r.project + ' ' + r.source + ' ' + (r.channel || '')).toLowerCase().includes(text)));
  }
  const isDefault = f => Object.keys(FILTER).every(k => f[k] === FILTER[k]);
  /* What Home's Upcoming opens: every open task due after today, weeks or months out included, earliest first
     (queue order). A whole filter, so a day, search, acknowledgment or other choice left from before never
     narrows it. Today, overdue, completed and undated work stay out. */
  const UPCOMING_FILTER = {...FILTER, due: 'upcoming'};

  root.VFWork = {dayNumber, localKey, dueKey, bucket, rows, queue, completed, toAcknowledge, ACK_FILTER, UPCOMING_FILTER,
    chaserWait, chaserRefreshDue, dueLabel, fullDate, fitCount, upcoming,
    addDays, addMonths, weekday, weekStart, weekDays, monthWeeks, sameMonth, calendarItems, byDay, cellFit,
    FILTER, filterRows, isDefault, WEEK_START};
})(typeof window !== 'undefined' ? window : globalThis);
