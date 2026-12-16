// Settings › Jibble connection. Shows where the time clock's hours live, as the app reports it through
// GET /timeclock/provider (jibble_provider.py), a read with no body, so it never counts as a change. This version always answers "Local only": nothing connects to
// Jibble, and the page never stores or sees a Jibble secret. The row's own HTML already says Local only, so a
// failed or missing answer leaves that true statement in place rather than guessing.
(root => {
  'use strict';
  const LOCAL = {
    label: 'Local only',
    detail: 'Hours stay on this Mac and are never sent to Jibble. Enter them in Jibble yourself.',
    note: 'Connecting to Jibble isn’t available in this version.',
  };
  // What each sync state says once a real connection exists (only reached in tests for now).
  const SYNC = {
    loading: 'Checking Jibble…',
    stale: 'Showing Jibble as last read. Refreshing…',
    saving: 'Saving to Jibble…',
    confirmed: 'Saved in Jibble.',
    offline: 'Can’t reach Jibble. Nothing was recorded on this Mac instead.',
    auth_expired: 'Sign in to Jibble again before clocking in from this Mac.',
    forbidden: 'This Jibble account isn’t allowed to do that.',
    missing_fields: 'Jibble needs more details before clocking in from this Mac.',
    rate_limited: 'Jibble asked to slow down. Try again shortly.',
    uncertain: 'Not sure the last punch reached Jibble. It’s checked before anything is sent again.',
    error: 'Jibble had a problem. Try again shortly.',
  };
  const CONNECTED = ['verified', 'writes_on'];

  /* {label, detail, note} for a status reply. Anything that isn't a well-formed Jibble status reads as Local only,
     and Connected needs a verified account with a name: never a pretend connected state. */
  function describe(status) {
    if (!status || status.provider !== 'jibble' || status.connection === 'local_only') {
      return {...LOCAL, note: status?.jibble?.reason || LOCAL.note};
    }
    const name = status.person?.name, org = status.organization?.name;
    if (CONNECTED.includes(status.connection) && name) {
      const label = status.connection === 'writes_on' ? 'Connected' : 'Connected, read only';
      return {label, detail: `${name}${org ? ' · ' + org : ''}`, note: SYNC[status.sync] || ''};
    }
    if (status.connection === 'signed_in' && name) {
      return {label: 'Check this account', detail: `${name}${org ? ' · ' + org : ''}`,
              note: 'Confirm this is your Jibble account before anything is read or sent.'};
    }
    return {...LOCAL};
  }

  function render(view) {
    const $ = id => document.getElementById(id);
    if (!$('jibbleStatus')) return;
    $('jibbleStatus').textContent = view.label;
    $('jibbleDetail').textContent = view.detail;
    $('jibbleNote').textContent = view.note;
    $('jibbleNote').classList.toggle('hidden', !view.note);
    // The row is one line; at the narrowest window the detail may be cut short, so the whole text is a tooltip.
    $('jibbleSection').title = [view.label, view.detail, view.note].filter(Boolean).join('. ').replace(/\.\./g, '.');
  }

  async function load(call = root.api) {
    if (typeof call !== 'function' || !document.getElementById('jibbleStatus')) return null;
    try {
      const status = await call('/timeclock/provider');
      render(describe(status));
      return status;
    } catch {
      render(describe(null));
      return null;
    }
  }

  root.VFProvider = {describe, render, load, LOCAL, SYNC};
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => load());
  else load();
})(window);
