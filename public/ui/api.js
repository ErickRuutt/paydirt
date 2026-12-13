// Core API client, shared constants, formatting helpers, score ramp and CSV export.

export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export async function api(path, opts = {}) {
  const token = await window.paydirtAuth.token();
  const res = await fetch(path, {
    ...opts,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, ...(opts.headers ?? {}) },
    body: opts.body != null ? (typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body)) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error ?? `Request failed (${res.status})`), { status: res.status, body: json });
  return json;
}

export const STATUSES = ['new', 'shortlist', 'contacted', 'talking', 'offer', 'rejected'];
export const STATUS_TEXT = { new: 'Saved', shortlist: 'Shortlist', contacted: 'Contacted', talking: 'In talks', offer: 'Offer made', rejected: 'Passed' };

export const VERDICT_LABEL = { permitted: 'Permitted', conditional: 'Conditional', prohibited: 'Not allowed', unknown: 'Unknown' };
export const VERDICT_TONE = { permitted: 'pass', conditional: 'review', prohibited: 'fail', unknown: 'unknown' };

export const TAG_LABELS = {
  'vacant-land': 'Vacant land',
  'operating-business': 'Operating business',
  'anchor-tenant': 'Major anchor tenant',
  'leased-to-business': 'Leased to a business',
  'company-owned': 'Company-owned',
  'closing-tenant': 'Closing tenant',
  'possible-empty-building': 'Possible empty building',
  'tax-bill-to-business': 'Tax bill to a business',
};
export const TAG_TONE = {
  'vacant-land': 'pass', 'operating-business': 'fail', 'anchor-tenant': 'fail',
  'leased-to-business': 'fail', 'closing-tenant': 'review', 'possible-empty-building': 'review',
};
export const OWNER_TEXT = { individual: 'Individual', trust: 'Trust or estate', llc: 'LLC', company: 'Company', government: 'Government' };

export const OUTREACH_KINDS = [
  ['call', 'Call'], ['email', 'Email'], ['letter', 'Letter'], ['meeting', 'Meeting'], ['note', 'Note'],
];

export const STATE_LOOKUPS = {
  WA: [
    ['WA Secretary of State business search', 'https://ccfs.sos.wa.gov/#/BusinessSearch'],
    ['WA Dept. of Revenue business lookup', 'https://secure.dor.wa.gov/gteunauth/_/'],
  ],
  TX: [['TX Comptroller taxable entity search', 'https://comptroller.texas.gov/taxes/franchise/account-status/search']],
  NC: [['NC Secretary of State business search', 'https://www.sosnc.gov/online_services/search/by_title/search_Business_Registration']],
  CO: [['CO Secretary of State business search', 'https://www.sos.state.co.us/biz/BusinessEntityCriteriaExt.do']],
};

export const USES = [
  { key: 'multifamily', label: 'Multifamily housing', phrase: 'multifamily housing', atlas: true, kinds: ['residential', 'mixed'] },
  { key: 'homes', label: 'Single-family homes or a subdivision', phrase: 'single-family homes', atlas: true, kinds: ['residential'] },
  { key: 'hotel', label: 'Hotel or lodging', phrase: 'a hotel', atlas: false, kinds: ['commercial', 'mixed'] },
  { key: 'retail', label: 'Retail, a plaza or a shopping center', phrase: 'a retail center', atlas: true, kinds: ['commercial', 'mixed'] },
  { key: 'commercial', label: 'Office or commercial space', phrase: 'commercial space', atlas: true, kinds: ['commercial', 'mixed'] },
  { key: 'mixed', label: 'Mixed-use (housing over shops)', phrase: 'a mixed-use building', atlas: true, kinds: ['mixed', 'commercial'] },
  { key: 'industrial', label: 'Industrial or warehouse', phrase: 'a warehouse', atlas: true, kinds: ['industrial'] },
  { key: 'storage', label: 'Self-storage', phrase: 'self-storage', atlas: false, kinds: ['commercial', 'industrial'] },
  { key: 'gas', label: 'Gas station or convenience store', phrase: 'a gas station', atlas: false, kinds: ['commercial'] },
  { key: 'garage', label: 'Parking garage or lot', phrase: 'a parking garage', atlas: false, kinds: ['commercial', 'mixed'] },
  { key: 'sports_facility', label: 'Sports facility', phrase: 'a sports facility', atlas: false, kinds: ['commercial', 'rural'] },
  { key: 'farm', label: 'Farm or agricultural use', phrase: 'a farm', atlas: true, kinds: ['rural', 'resource'] },
];

export const titleCase = (s) => String(s ?? '').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
export const fmtPin = (pin) => (/^\d{10}$/.test(String(pin ?? '')) ? `${String(pin).slice(0, 6)}-${String(pin).slice(6)}` : String(pin ?? ''));
export const where = (p) => (p.city ? titleCase(p.city) : `Unincorporated${p.postal_city ? ` · ${titleCase(p.postal_city)}` : ''}`);
export const siteTitle = (p) => (p.address ? titleCase(p.address) : p.address_near ? `Near ${titleCase(p.address_near)}` : `Parcel ${fmtPin(p.pin)}`);
export const ac = (x) => (x == null ? '—' : `${Number(x).toFixed(1)} ac`);
export const usd = (x) => (x == null ? '—' : `$${Math.round(Number(x)).toLocaleString('en-US')}`);
export const pct = (x) => (x == null ? '—' : `${Math.round(Number(x) * 100)}%`);
export const fmtDate = (d) => {
  if (!d) return '—';
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return String(d);
  return x.toLocaleDateString(undefined, x.getFullYear() === new Date().getFullYear()
    ? { month: 'short', day: 'numeric' }
    : { month: 'short', day: 'numeric', year: 'numeric' });
};

export function webSearchUrl(p) {
  const town = titleCase(p.city || p.postal_city || '');
  const q = p.address ? `"${p.address}" ${town}` : `"${p.pin}" OR "${fmtPin(p.pin)}" parcel${p.address_near ? ` ${p.address_near}` : ''}`;
  return `https://www.google.com/search?${new URLSearchParams({ q: q.replace(/\s+/g, ' ').trim() })}`;
}

// Score ramp (red -> amber -> green) shared by list badges, map points, table cells, and legend.
export const SCORE_STOPS = [[0, '#B04127'], [30, '#D46A2E'], [50, '#D9A72A'], [68, '#7CA548'], [82, '#358854'], [100, '#1B5E3A']];
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const toHex = (rgb) => '#' + rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

export function scoreColor(score) {
  const s = Math.max(0, Math.min(100, Number(score) || 0));
  for (let i = 1; i < SCORE_STOPS.length; i++) {
    const [s1, c1] = SCORE_STOPS[i - 1], [s2, c2] = SCORE_STOPS[i];
    if (s <= s2) {
      const t = (s - s1) / (s2 - s1), a = hex(c1), b = hex(c2);
      return toHex(a.map((v, k) => v + (b[k] - v) * t));
    }
  }
  return SCORE_STOPS.at(-1)[1];
}
export function scoreInk(score) {
  const [r, g, b] = hex(scoreColor(score)).map((v) => v / 255);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) > 0.46 ? '#1F1711' : '#FFFFFF';
}
export const scoreMapExpr = () => ['interpolate', ['linear'], ['get', 'score'], ...SCORE_STOPS.flat()];
export const scoreMapExprPlain = () => ['interpolate', ['linear'], ['get', 'score'], 0, '#D8CEBC', 100, '#3C2D20'];
export const scoreGradientCss = () => `linear-gradient(90deg, ${SCORE_STOPS.map(([s, c]) => `${c} ${s}%`).join(', ')})`;

export const UNREAD_NOTE = 'Zoning is not part of this score. This score ranks the other criteria you set; it does not say your use is allowed.';
export function isScoreUnread(spec) {
  if (!spec) return false;
  return ![...(spec.requirements ?? []), ...(spec.preferences ?? [])].some((x) => x.field === 'zoning' || x.field === 'zoning.sports_facility');
}
export function scoreBadge(score, { size = '', unread = false } = {}) {
  if (score == null) return `<span class="score-tile ${size} unread">–</span>`;
  if (unread) return `<span class="score-tile ${size} unread" title="${esc(UNREAD_NOTE)}">${Math.round(score)}*</span>`;
  return `<span class="score-tile ${size}" style="background:${scoreColor(score)};color:${scoreInk(score)}">${Math.round(score)}</span>`;
}

export function isDarkTheme() {
  const t = document.documentElement.dataset.theme;
  return t ? t === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
}
export const basemapStyleUrl = () => new URL(isDarkTheme() ? '../map-style-dark.json' : '../map-style-light.json', import.meta.url).href;

// Toast feedback
let toastTimer;
export function toast(msg, { err = false, ms = 2600 } = {}) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.className = err ? 'toast err' : 'toast';
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}

// Export any array of objects as a clean Excel-friendly CSV file.
export function downloadCsv(filename, columns, rows) {
  const cell = (v) => {
    const s = v == null ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [columns.map((c) => cell(c.label)).join(','), ...rows.map((r) => columns.map((c) => cell(c.get(r))).join(','))].join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
