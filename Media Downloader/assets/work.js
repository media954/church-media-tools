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
        source: r.source || '', readOnly: true, link: r.link || '', task: null});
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

  // Dated work after the rows shown, by day: [{due, label, count}], at most `days` days.
  function comingUp(rest, today, days, locale) {
    const out = [];
    for (const row of rest) {
      if (!row.due) continue;
      const last = out[out.length - 1];
      if (last && last.due === row.due) last.count++;
      else if (out.length < days) out.push({due: row.due, label: dueLabel(row.due, today, locale), count: 1});
    }
    return out;
  }

  root.VFWork = {dayNumber, localKey, dueKey, bucket, rows, queue, completed, dueLabel, fullDate, fitCount, comingUp};
})(typeof window !== 'undefined' ? window : globalThis);
