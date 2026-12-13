/* Helpers for the home and project pages (the map page has its own in app.js). */
window.pd = (() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  async function api(path, opts = {}) {
    const token = await window.paydirtAuth.token(); // waits until someone is signed in
    const res = await fetch(path, { ...opts, headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: opts.body ? JSON.stringify(opts.body) : undefined });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`);
    return json;
  }
  const titleCase = (s) => String(s ?? '').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  const where = (p) => (p.city ? titleCase(p.city) : `Unincorporated${p.postal_city ? ' · ' + titleCase(p.postal_city) : ''}`);
  const fmtPin = (pin) => (/^\d{10}$/.test(String(pin ?? '')) ? `${String(pin).slice(0, 6)}-${String(pin).slice(6)}` : String(pin ?? ''));
  const siteTitle = (p) => p.address || (p.address_near ? `Near ${p.address_near}` : `Parcel ${fmtPin(p.pin)}`);
  // A Google search pre-filled with the address (or the parcel number and county when there is none).
  const COUNTY_TEXT = { 53033: 'King County WA', 53009: 'Clallam County WA' };
  const webSearchUrl = (p) => {
    const town = (p.city || p.postal_city || '').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
    const q = p.address ? `"${p.address}" ${town}` : `"${p.pin}" OR "${fmtPin(p.pin)}" ${COUNTY_TEXT[p.county_fips] ?? ''} parcel${p.address_near ? ` ${p.address_near}` : ''}`;
    return `https://www.google.com/search?${new URLSearchParams({ q: q.replace(/\s+/g, ' ').trim() })}`;
  };
  const ac = (x) => (x == null ? '—' : `${Number(x).toFixed(1)} ac`);
  // Short dates: "Nov 21" this year, "Nov 21, 2025" otherwise.
  const date = (d) => { if (!d) return '—'; const x = new Date(d); return x.toLocaleDateString(undefined, x.getFullYear() === new Date().getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' }); };
  const VERDICT = { permitted: ['pass', 'Permitted'], conditional: ['review', 'Conditional'], prohibited: ['fail', 'Not allowed'], unknown: ['unknown', 'Zoning unknown'] };
  const SITE = [['closing-tenant', 'review', 'Closing tenant'], ['anchor-tenant', 'fail', 'Anchor tenant'], ['operating-business', 'fail', 'Business on site'],
    ['possible-empty-building', 'review', 'Empty building?'], ['vacant-land', 'pass', 'Vacant']];
  function labels(p) {
    const out = [];
    if (p.zoning_verdict) {
      const v = VERDICT[p.zoning_verdict] ?? VERDICT.unknown;
      const likely = (p.zoning_verdict_basis === 'atlas' || p.zoning_verdict_basis === 'read') && p.zoning_verdict !== 'unknown';
      out.push(`<span class="pill ${v[0]}">${v[1]}${likely ? ' · likely' : ''}</span>`);
    }
    const site = SITE.find(([t]) => (p.tags ?? []).includes(t));
    if (site) out.push(`<span class="pill ${site[1]}">${site[2]}</span>`);
    return out.join('');
  }
  const { STATUSES, STATUS_TEXT } = window.paydirtOutreach; // one list, shared with the map
  return { $, esc, api, where, siteTitle, webSearchUrl, ac, date, labels, STATUSES, STATUS_TEXT };
})();
