// Saved / Deal Pipeline view: Kanban Board OR Deal Table toggle, status filtering,
// Compare Fit CTA, Biggest Landholders (assemblage) and Towns Developer Sentiment.

import { api, esc, siteTitle, where, ac, fmtDate, scoreBadge, isScoreUnread, STATUSES, STATUS_TEXT, VERDICT_LABEL, VERDICT_TONE, OWNER_TEXT, toast } from './api.js';
import { state, emit, navigate } from './state.js';

let layout = 'board'; // 'board' | 'table'
let filterStatus = 'all';

export async function renderSavedView(root) {
  const pid = state.project?.id;
  if (!pid) { root.innerHTML = '<div class="empty-box"><b>No project selected</b></div>'; return; }
  root.innerHTML = '<div class="view-inner"><p class="muted">Loading saved pipeline…</p></div>';

  try {
    const [savedRes, holdersRes, sentRes] = await Promise.all([
      api(`/api/projects/${pid}/saved`),
      api(`/api/projects/${pid}/landholders`).catch(() => ({ holders: [] })),
      api(`/api/projects/${pid}/sentiment`).catch(() => ({ towns: [], use: {} })),
    ]);

    const rows = savedRes.saved ?? [];
    const unread = isScoreUnread(savedRes.project?.spec);
    const activeCount = rows.filter((r) => r.status !== 'rejected').length;

    const paint = () => {
      const visible = filterStatus === 'all' ? rows : rows.filter((r) => r.status === filterStatus);

      const boardHtml = `<div class="kanban">
        ${STATUSES.map((st) => {
          const cards = rows.filter((r) => r.status === st);
          return `<div class="kanban-col">
            <div class="kanban-col-head"><span>${esc(STATUS_TEXT[st])}</span><span class="faint num">${cards.length}</span></div>
            ${cards.length ? cards.map((p) => {
              const v = p.zoning_verdict ?? 'unknown';
              return `<div class="kanban-card" data-open-pin="${esc(p.pin)}">
                <div style="display:flex;align-items:center;gap:8px">
                  ${scoreBadge(p.score, { size: 'sm', unread })}
                  <div style="min-width:0;flex:1">
                    <div style="font-weight:600;font-size:13.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(siteTitle(p))}</div>
                    <div class="muted small">${ac(p.acres)} · ${esc(p.zoning || 'No zone')} · ${esc(where(p))}</div>
                  </div>
                </div>
                <div class="btn-row" style="justify-content:space-between">
                  <span class="pill ${VERDICT_TONE[v] ?? 'unknown'}">${esc(VERDICT_LABEL[v] ?? v)}</span>
                  <span class="faint small">${p.last_kind ? `${esc(p.last_kind)} · ${esc(p.last_on)}` : fmtDate(p.saved_at)}</span>
                </div>
                ${p.contact_name ? `<div class="small muted">Contact: <b>${esc(p.contact_name)}</b></div>` : ''}
                <div class="btn-row" style="margin-top:2px">
                  <button type="button" class="link-btn small" data-fit-pin="${esc(p.pin)}">Fit dossier</button>
                  <span class="faint">·</span>
                  <button type="button" class="link-btn small" data-map-pin="${esc(p.pin)}">Map</button>
                </div>
              </div>`;
            }).join('') : '<div class="faint small" style="padding:12px 4px;text-align:center">None</div>'}
          </div>`;
        }).join('')}
      </div>`;

      const tableHtml = visible.length ? `<div class="table-card"><div class="table-scroll"><table class="data-grid">
        <thead><tr><th>Score</th><th>Site</th><th>Zoning</th><th>Status</th><th>Latest outreach</th><th>Saved</th><th></th></tr></thead>
        <tbody>${visible.map((p) => {
          const v = p.zoning_verdict ?? 'unknown';
          return `<tr class="clickable" data-open-pin="${esc(p.pin)}">
            <td>${scoreBadge(p.score, { size: 'sm', unread })}</td>
            <td><div style="font-weight:600">${esc(siteTitle(p))}</div><div class="muted small">${ac(p.acres)} · ${esc(p.zoning || 'No zone')} · ${esc(where(p))}</div>
              ${p.hiddenByCriteria ? '<span class="pill fail" style="margin-top:3px">Outside current filters</span>' : ''}</td>
            <td><span class="pill ${VERDICT_TONE[v] ?? 'unknown'}">${esc(VERDICT_LABEL[v] ?? v)}</span></td>
            <td><select data-row-status="${esc(p.pin)}" style="height:28px;border-radius:6px;border:1px solid var(--line-strong);background:var(--raised);padding:0 6px;font-size:12.5px">
              ${STATUSES.map((s) => `<option value="${s}" ${p.status === s ? 'selected' : ''}>${STATUS_TEXT[s]}</option>`).join('')}
            </select></td>
            <td class="small">${p.contact_name ? `<b>${esc(p.contact_name)}</b><br>` : ''}${p.last_kind ? `${esc(p.last_kind)} · ${esc(p.last_on)} — ${esc(String(p.last_body ?? '').slice(0, 60))}` : '<span class="faint">No log yet</span>'}</td>
            <td class="small muted" style="white-space:nowrap">${fmtDate(p.saved_at)}</td>
            <td style="white-space:nowrap">
              <button type="button" class="link-btn small" data-fit-pin="${esc(p.pin)}">Fit</button> ·
              <button type="button" class="link-btn small" data-map-pin="${esc(p.pin)}">Map</button> ·
              <button type="button" class="link-btn small" style="color:var(--ink-3)" data-unsave-pin="${esc(p.pin)}">Remove</button>
            </td>
          </tr>`;
        }).join('')}</tbody>
      </table></div></div>` : '<div class="empty-box"><b>No saved sites in this stage</b></div>';

      const holders = holdersRes.holders ?? [];
      const towns = sentRes.towns ?? [];
      const TONE = { supportive: 'pass', favorable: 'pass', mixed: 'review', opposed: 'fail', unfavorable: 'fail' };

      root.innerHTML = `<div class="view-inner">
        <div class="view-head">
          <div>
            <h1>${esc(savedRes.project.name)} · Pipeline</h1>
            <p class="small">${rows.length} saved ${rows.length === 1 ? 'site' : 'sites'} (${activeCount} active). Click any card to open its full dossier, outreach log, and owner roll-up.</p>
          </div>
          <div class="btn-row">
            <div class="seg">
              <button type="button" data-lay="board" aria-selected="${layout === 'board'}">Board</button>
              <button type="button" data-lay="table" aria-selected="${layout === 'table'}">Table</button>
            </div>
            ${activeCount >= 2 ? '<button type="button" class="btn" id="compareSavedBtn">Compare fit side-by-side</button>' : ''}
          </div>
        </div>

        ${layout === 'table' && rows.length ? `<div class="btn-row">
          ${[['all', 'All'], ...STATUSES.map((s) => [s, STATUS_TEXT[s]])].map(([k, lbl]) => {
            const n = k === 'all' ? rows.length : rows.filter((r) => r.status === k).length;
            return `<button type="button" class="chip-btn${filterStatus === k ? ' active' : ''}" data-sf="${k}">${esc(lbl)} <span class="muted">${n}</span></button>`;
          }).join('')}
        </div>` : ''}

        ${!rows.length ? `<div class="empty-box">
          <b>No sites saved to this project yet</b>
          <p class="muted">Explore the map or table and star (☆) promising parcels to track them through outreach and due diligence.</p>
          <button type="button" class="btn" id="goMapBtn">Open map</button>
        </div>` : (layout === 'board' ? boardHtml : tableHtml)}

        ${holders.length ? `<section style="display:flex;flex-direction:column;gap:10px;margin-top:12px">
          <div class="view-head"><div><h2 style="margin:0;font-size:18px">Biggest landholders in your search areas</h2><p class="small muted" style="margin:2px 0 0">Private owners holding 2+ parcels of 1+ acre — potential assemblage targets.</p></div></div>
          <div class="table-card"><div class="table-scroll"><table class="data-grid">
            <thead><tr><th>Owner</th><th>Parcels</th><th>Total acres</th><th>Where</th><th></th></tr></thead>
            <tbody>${holders.map((h) => `<tr>
              <td><b>${esc(h.name)}</b> <span class="faint small">${esc(OWNER_TEXT[h.type] ?? '')}</span></td>
              <td class="num">${h.parcels}</td>
              <td class="num">${Math.round(h.acres).toLocaleString()} ac</td>
              <td class="small muted">${esc(h.towns.join(', '))}</td>
              <td><button type="button" class="btn secondary sm" data-open-pin="${esc(h.pin)}">Inspect</button></td>
            </tr>`).join('')}</tbody>
          </table></div></div>
        </section>` : ''}

        ${towns.length ? `<section style="display:flex;flex-direction:column;gap:10px;margin-top:12px">
          <div class="view-head"><div><h2 style="margin:0;font-size:18px">Towns in this project · Developer Sentiment</h2><p class="small muted" style="margin:2px 0 0">How each town has treated ${esc(sentRes.use?.label ?? 'this type')}, from public records.</p></div></div>
          <div class="table-card"><div class="table-scroll"><table class="data-grid">
            <thead><tr><th>Town</th><th>Saved</th><th>Reading</th><th>Median permit</th><th></th></tr></thead>
            <tbody>${towns.map((t) => `<tr>
              <td><b>${esc(t.name)}</b></td>
              <td class="num">${t.sites}</td>
              <td>${!t.read ? '<span class="muted small">Not read yet</span>' : !t.readings.length ? `<span class="muted small">Read, no ${esc(sentRes.use?.label ?? '')} cases</span>`
                : t.readings.map((r) => `<span class="pill ${TONE[r.council] ?? 'review'}">Council ${esc(r.council)}</span> <span class="pill ${TONE[r.neighbors] ?? 'review'}">Neighbors ${esc(r.neighbors)}</span>`).join(' ')}</td>
              <td class="num small">${t.permits ? `${t.permits.median_days} days (${t.permits.report_year})` : '—'}</td>
              <td>${t.read ? `<button type="button" class="link-btn small" data-open-town="${esc(t.id)}">Open record →</button>` : ''}</td>
            </tr>`).join('')}</tbody>
          </table></div></div>
        </section>` : ''}
      </div>`;

      root.querySelectorAll('[data-lay]').forEach((b) => { b.onclick = () => { layout = b.dataset.lay; paint(); }; });
      root.querySelectorAll('[data-sf]').forEach((b) => { b.onclick = () => { filterStatus = b.dataset.sf; paint(); }; });
      root.querySelector('#goMapBtn')?.addEventListener('click', () => navigate('map', { projectId: pid }));
      root.querySelector('#compareSavedBtn')?.addEventListener('click', () => navigate('compare', { projectId: pid }));
      root.querySelectorAll('[data-open-town]').forEach((b) => { b.onclick = () => navigate('sentiment', { townId: b.dataset.openTown }); });

      root.querySelectorAll('[data-open-pin]').forEach((el) => {
        el.onclick = (e) => {
          if (e.target.closest('select, button[data-fit-pin], button[data-map-pin], button[data-unsave-pin]')) return;
          emit('parcel:select', { pin: el.dataset.openPin, fly: false });
        };
      });
      root.querySelectorAll('[data-fit-pin]').forEach((b) => { b.onclick = () => navigate('fit', { projectId: pid, pin: b.dataset.fitPin }); });
      root.querySelectorAll('[data-map-pin]').forEach((b) => { b.onclick = () => navigate('map', { projectId: pid, pin: b.dataset.mapPin }); });
      root.querySelectorAll('[data-unsave-pin]').forEach((b) => {
        b.onclick = async () => {
          await api(`/api/projects/${pid}/saved/${encodeURIComponent(b.dataset.unsavePin)}`, { method: 'PUT', body: { saved: false } });
          toast('Removed from saved');
          emit('parcel:mutated', { pin: b.dataset.unsavePin, saved: false });
          renderSavedView(root);
        };
      });
      root.querySelectorAll('[data-row-status]').forEach((sel) => {
        sel.onchange = async () => {
          await api(`/api/projects/${pid}/reviews/${encodeURIComponent(sel.dataset.rowStatus)}`, { method: 'PATCH', body: { status: sel.value } });
          const r = rows.find((x) => x.pin === sel.dataset.rowStatus);
          if (r) r.status = sel.value;
          toast(`Status set to ${STATUS_TEXT[sel.value]}`);
          paint();
        };
      });
    };

    paint();
  } catch (err) {
    root.innerHTML = `<div class="view-inner"><p class="msg err">${esc(err.message)}</p></div>`;
  }
}
