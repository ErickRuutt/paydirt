// Full-width sortable CRE spreadsheet Table View over the exact same filtered/scored parcels,
// with 1-click CSV export for Excel workflows.

import { esc, siteTitle, where, ac, usd, scoreBadge, isScoreUnread, VERDICT_LABEL, VERDICT_TONE, STATUS_TEXT, OWNER_TEXT, downloadCsv, toast } from './api.js';
import { state, emit } from './state.js';

let sortCol = 'score';
let sortDir = -1; // -1 desc, 1 asc

const COLS = [
  { key: 'score', label: 'Score', val: (p) => p.score ?? -1 },
  { key: 'site', label: 'Site', val: (p) => siteTitle(p).toLowerCase() },
  { key: 'acres', label: 'Acres', val: (p) => p.acres ?? -1 },
  { key: 'zoning', label: 'Zone', val: (p) => (p.zoning ?? '').toLowerCase() },
  { key: 'verdict', label: 'Zoning fit', val: (p) => ({ permitted: 3, conditional: 2, unknown: 1, prohibited: 0 }[p.zoning_verdict ?? 'unknown'] ?? 0) },
  { key: 'landPerAc', label: 'Assessed $/ac', val: (p) => (p.land_value != null && p.acres ? p.land_value / p.acres : Infinity) },
  { key: 'owner', label: 'Owner', val: (p) => (p.owner_name || OWNER_TEXT[p.owner_type] || '').toLowerCase() },
  { key: 'years_held', label: 'Held', val: (p) => p.years_held ?? -1 },
  { key: 'status', label: 'Status', val: (p) => p.status ?? 'new' },
];

export function renderTableView(root) {
  const feats = state.candidates.features ?? [];
  const total = state.candidates.total ?? feats.length;
  const unread = isScoreUnread(state.project?.spec);
  const col = COLS.find((c) => c.key === sortCol) ?? COLS[0];

  const rows = feats.map((f) => f.properties).sort((a, b) => {
    const va = col.val(a), vb = col.val(b);
    if (va === vb) return 0;
    return (va < vb ? -1 : 1) * sortDir;
  });

  root.innerHTML = `<div class="view-inner">
    <div class="view-head">
      <div>
        <h1>${total.toLocaleString()} matching ${total === 1 ? 'site' : 'sites'}</h1>
        <p class="small">Sorted by ${esc(col.label.toLowerCase())}. Click any row to open its full site dossier, or export to CSV for Excel.</p>
      </div>
      <div class="btn-row">
        <button type="button" class="btn secondary" id="csvExportBtn" ${rows.length ? '' : 'disabled'}>Export CSV (${rows.length})</button>
      </div>
    </div>

    ${rows.length ? `<div class="table-card"><div class="table-scroll"><table class="data-grid">
      <thead><tr>
        <th style="width:36px"></th>
        ${COLS.map((c) => `<th class="sortable" data-sort="${c.key}">${esc(c.label)}${sortCol === c.key ? (sortDir === -1 ? ' ↓' : ' ↑') : ''}</th>`).join('')}
      </tr></thead>
      <tbody>${rows.slice(0, 500).map((p) => {
        const v = p.zoning_verdict ?? 'unknown';
        const likely = (p.zoning_verdict_basis === 'atlas' || p.zoning_verdict_basis === 'read') && v !== 'unknown';
        const lpa = p.land_value != null && p.acres ? p.land_value / p.acres : null;
        return `<tr class="clickable" data-pin="${esc(p.pin)}">
          <td><button type="button" class="p-row-star${p.saved ? ' saved' : ''}" data-star="${esc(p.pin)}" title="${p.saved ? 'Unsave' : 'Save'}">${p.saved ? '★' : '☆'}</button></td>
          <td>${scoreBadge(p.score, { size: 'sm', unread })}</td>
          <td><div style="font-weight:600">${esc(siteTitle(p))}</div><div class="muted small">${esc(where(p))}</div></td>
          <td class="num">${p.acres != null ? Number(p.acres).toFixed(1) : '—'}</td>
          <td><b>${esc(p.zoning || '—')}</b>${p.zone_kind ? `<div class="faint small">${esc(p.zone_kind)}</div>` : ''}</td>
          <td><span class="pill ${VERDICT_TONE[v] ?? 'unknown'}">${esc(VERDICT_LABEL[v] ?? v)}${likely ? ' · likely' : ''}</span></td>
          <td class="num">${lpa != null ? usd(lpa) : '—'}</td>
          <td><div style="max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(p.owner_name || OWNER_TEXT[p.owner_type] || '—')}</div>
            ${p.out_of_state ? '<div class="faint small">Out of state</div>' : p.absentee ? '<div class="faint small">Absentee</div>' : ''}</td>
          <td class="num">${p.years_held != null ? `${Math.floor(p.years_held)}y` : '—'}</td>
          <td>${p.status !== 'new' ? `<span class="pill">${esc(STATUS_TEXT[p.status] ?? p.status)}</span>` : '<span class="faint">—</span>'}</td>
        </tr>`;
      }).join('')}</tbody>
    </table></div></div>`
    : `<div class="empty-box"><b>No sites match your current filters</b><p class="muted">Loosen a filter in the top bar or add another search area.</p></div>`}
  </div>`;

  root.querySelectorAll('[data-sort]').forEach((th) => {
    th.onclick = () => {
      if (sortCol === th.dataset.sort) sortDir *= -1;
      else { sortCol = th.dataset.sort; sortDir = ['site', 'zoning', 'owner', 'landPerAc'].includes(sortCol) ? 1 : -1; }
      renderTableView(root);
    };
  });
  root.querySelectorAll('tbody tr[data-pin]').forEach((tr) => {
    tr.onclick = (e) => {
      const star = e.target.closest('[data-star]');
      if (star) { e.stopPropagation(); emit('parcel:toggleSave', { pin: star.dataset.star }); return; }
      emit('parcel:select', { pin: tr.dataset.pin, fly: false });
    };
  });
  root.querySelector('#csvExportBtn')?.addEventListener('click', () => {
    const slug = (state.project?.name || 'paydirt').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    downloadCsv(`${slug}-sites.csv`, [
      { label: 'PIN', get: (p) => p.pin },
      { label: 'Score', get: (p) => p.score },
      { label: 'Address', get: (p) => siteTitle(p) },
      { label: 'Place', get: (p) => where(p) },
      { label: 'Acres', get: (p) => p.acres },
      { label: 'Zone', get: (p) => p.zoning },
      { label: 'Zone Kind', get: (p) => p.zone_kind },
      { label: 'Zoning Verdict', get: (p) => p.zoning_verdict },
      { label: 'Verdict Basis', get: (p) => p.zoning_verdict_basis },
      { label: 'Assessed Land Value', get: (p) => p.land_value },
      { label: 'Assessed $/Acre', get: (p) => (p.land_value && p.acres ? Math.round(p.land_value / p.acres) : '') },
      { label: 'Building Value', get: (p) => p.impr_value },
      { label: 'Owner', get: (p) => p.owner_name || OWNER_TEXT[p.owner_type] || '' },
      { label: 'Years Held', get: (p) => p.years_held },
      { label: 'Status', get: (p) => STATUS_TEXT[p.status] ?? p.status },
    ], rows);
    toast(`Exported ${rows.length} sites to CSV`);
  });
}
