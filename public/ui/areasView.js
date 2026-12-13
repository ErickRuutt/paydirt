// Areas & Coverage view (#areas) + in-project "Where to search" modal dialog.

import { api, esc, fmtDate, titleCase, toast } from './api.js';
import { state, emit } from './state.js';

export async function renderAreasView(root) {
  root.innerHTML = '<div class="view-inner"><p class="muted">Loading coverage…</p></div>';
  try {
    const data = await api('/api/areas');
    const paint = () => {
      root.innerHTML = `<div class="view-inner">
        <div class="view-head">
          <div>
            <h1>Areas &amp; coverage</h1>
            <p class="small">Counties loaded in Paydirt today, plus self-serve county quotes, unlocks, and coverage requests.</p>
          </div>
          <span class="pill">${data.balance.toLocaleString()} credits</span>
        </div>

        <section class="d-card">
          <h3>Check or unlock a county</h3>
          <form id="arQuoteForm" class="btn-row">
            <input id="arPlace" class="search-input" style="padding-left:12px;max-width:280px" required placeholder="Town, city or county (e.g. Sequim)">
            <select id="arSize" style="height:36px;border-radius:8px;border:1px solid var(--line-strong);background:var(--raised);padding:0 10px">
              ${data.sizes.map((x) => `<option value="${x}" ${x === 10 ? 'selected' : ''}>${x}+ acres</option>`).join('')}
            </select>
            <button type="submit" class="btn" id="arQuoteBtn">Check county</button>
          </form>
          <div id="arQuoteOut"></div>
        </section>

        <section style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px">
          ${data.counties.map((c) => `<div class="d-card">
            <h3><span>${esc(c.name)}</span><span class="pill pass">Loaded</span></h3>
            <div style="font-size:24px;font-weight:700" class="num">${c.sites.toLocaleString()} <span class="small muted" style="font-weight:500">parcels (${c.minAcres}+ ac)</span></div>
          </div>`).join('')}
        </section>

        <section class="d-card">
          <h3><span>Covered towns &amp; counties</span><span class="small muted">${data.places.length} places</span></h3>
          <div class="table-scroll" style="max-height:360px"><table class="data-grid">
            <thead><tr><th>Place</th><th>Sites</th><th>Zones mapped</th><th></th></tr></thead>
            <tbody>${data.places.slice(0, 120).map((p) => {
              const pct = p.sites ? Math.round((p.zoned / p.sites) * 100) : 0;
              const name = p.city ? titleCase(p.city) : p.place;
              return `<tr>
                <td><b>${esc(name)}</b></td>
                <td class="num">${p.sites.toLocaleString()}</td>
                <td class="num"><span class="meter"><i style="width:${pct}%"></i></span>${pct}%</td>
                <td>${pct < 90 ? `<button type="button" class="link-btn small" data-req-zone="${esc(name)}">Request zoning</button>` : ''}</td>
              </tr>`;
            }).join('')}</tbody>
          </table></div>
        </section>

        <section class="d-card">
          <h3>Request an area or city zoning</h3>
          <form id="arReqForm" style="display:flex;flex-direction:column;gap:10px">
            <div class="check-grid">
              ${Object.entries(data.kinds).map(([k, l], i) => `<label class="check-pill"><input type="radio" name="kind" value="${k}" ${i === 0 ? 'checked' : ''}> ${esc(l)}</label>`).join('')}
            </div>
            <div class="field-row">
              <label class="field">Area<input id="arReqArea" required placeholder="e.g. Snohomish County, Seattle"></label>
              <label class="field">For what type of project<input id="arReqUse" placeholder="e.g. housing, warehouse, retail"></label>
            </div>
            <label class="field">Notes<textarea id="arReqNotes" rows="2" placeholder="Neighborhoods, parcel sizes, timing…"></textarea></label>
            <div class="btn-row"><button type="submit" class="btn secondary">Submit request</button></div>
          </form>
        </section>

        ${data.requests.length ? `<section class="d-card">
          <h3>Your requests (${data.requests.length})</h3>
          <div class="table-scroll"><table class="data-grid">
            <thead><tr><th>Area</th><th>Kind</th><th>For</th><th>Status</th><th>Date</th></tr></thead>
            <tbody>${data.requests.map((r) => `<tr>
              <td><b>${esc(r.area)}</b></td>
              <td class="small">${esc(data.kinds[r.kind] ?? r.kind)}</td>
              <td class="small">${esc(r.use_text || '—')}</td>
              <td><span class="pill ${r.status === 'unlocked' ? 'pass' : r.status === 'declined' ? 'fail' : 'review'}">${esc(data.statuses[r.status] ?? r.status)}</span></td>
              <td class="small muted">${fmtDate(r.created_at)}</td>
            </tr>`).join('')}</tbody>
          </table></div>
        </section>` : ''}
      </div>`;

      let lastQ = null;
      root.querySelector('#arQuoteForm').onsubmit = async (e) => {
        e.preventDefault();
        const out = root.querySelector('#arQuoteOut');
        out.innerHTML = '<p class="muted small">Looking up county &amp; parcel count…</p>';
        try {
          const q = await api(`/api/areas/quote?${new URLSearchParams({ place: root.querySelector('#arPlace').value, minAcres: root.querySelector('#arSize').value })}`);
          lastQ = q;
          if (!q.supported) {
            out.innerHTML = `<div class="callout warn small"><b>${esc(q.place)} (${esc(q.county)}, ${esc(q.state)})</b><span>${esc(q.why)}</span></div>`;
          } else if (q.unlocked) {
            out.innerHTML = `<div class="callout ok small"><b>${esc(q.county)}, ${esc(q.state)} is already unlocked.</b><span>${q.loaded.toLocaleString()} parcels ready to search.</span></div>`;
          } else {
            const ok = q.balance >= q.credits;
            out.innerHTML = `<div class="callout ${ok ? 'ok' : 'warn'} small">
              <b>${esc(q.county)}, ${esc(q.state)} — ${q.parcels.toLocaleString()} parcels (${q.minAcres}+ ac)</b>
              <span>Cost: ${q.credits.toLocaleString()} credits (you have ${q.balance.toLocaleString()}).</span>
              ${ok ? `<div class="btn-row"><button type="button" class="btn sm" id="arUnlockNow">Unlock for ${q.credits} credits</button></div>` : ''}
            </div>`;
            out.querySelector('#arUnlockNow')?.addEventListener('click', async (ev) => {
              ev.target.disabled = true; ev.target.textContent = 'Loading county parcels…';
              try {
                await api('/api/areas/unlock', { method: 'POST', body: { place: lastQ.place, minAcres: lastQ.minAcres } });
                toast(`${lastQ.county} unlocked`);
                renderAreasView(root);
              } catch (err) { toast(err.message, { err: true }); ev.target.disabled = false; ev.target.textContent = 'Try again'; }
            });
          }
        } catch (err) { out.innerHTML = `<p class="msg err">${esc(err.message)}</p>`; }
      };

      root.querySelectorAll('[data-req-zone]').forEach((b) => {
        b.onclick = () => {
          root.querySelector('#arReqArea').value = b.dataset.reqZone;
          root.querySelector('input[name="kind"][value="zoning"]').checked = true;
          root.querySelector('#arReqArea').scrollIntoView({ behavior: 'smooth', block: 'center' });
        };
      });

      root.querySelector('#arReqForm').onsubmit = async (e) => {
        e.preventDefault();
        try {
          await api('/api/areas/requests', {
            method: 'POST',
            body: {
              kind: root.querySelector('input[name="kind"]:checked').value,
              area: root.querySelector('#arReqArea').value,
              useText: root.querySelector('#arReqUse').value,
              notes: root.querySelector('#arReqNotes').value,
            },
          });
          toast('Request submitted');
          renderAreasView(root);
        } catch (err) { toast(err.message, { err: true }); }
      };
    };
    paint();
  } catch (err) {
    root.innerHTML = `<div class="view-inner"><p class="msg err">${esc(err.message)}</p></div>`;
  }
}

// In-project "Where to search" dialog
export async function openProjectAreasModal() {
  if (!state.project) return;
  const dlg = document.getElementById('appModal');
  dlg.className = 'modal';

  async function paint() {
    const a = await api(`/api/projects/${state.project.id}/areas`);
    dlg.innerHTML = `<div class="modal-shell">
      <div class="modal-head"><h2>Where this project searches</h2><button type="button" class="btn ghost sm" id="paClose">✕</button></div>
      <div class="modal-body">
        ${a.areas.length ? `<div style="display:flex;flex-direction:column;gap:6px">${a.areas.map((x) => `<div class="d-card" style="padding:10px 12px;flex-direction:row;align-items:center;justify-content:space-between">
          <div><b>${esc(x.label)}</b> <span class="small muted">${x.place ? esc(x.county_name ?? '') : 'Whole county'}${x.state === 'loaded' ? ` · ${x.sites.toLocaleString()} sites` : ''}</span></div>
          <button type="button" class="link-btn small" style="color:var(--rust)" data-rm-area="${esc(x.area_uid)}">Remove</button>
        </div>`).join('')}</div>`
        : '<p class="small muted" style="margin:0">Searching everywhere that is loaded. Add a town or county below to focus this project.</p>'}

        <form id="paAddForm" class="btn-row">
          <input id="paPlace" class="search-input" style="padding-left:12px;flex:1" required placeholder="Add a town or county (e.g. Kenmore, Denton County, Wake County)">
          <label class="check-pill"><input type="checkbox" id="paWhole"> Whole county</label>
          <button type="submit" class="btn">Add</button>
        </form>
        <p id="paMsg" class="msg"></p>
      </div>
      <div class="modal-foot"><span class="small muted">${a.balance.toLocaleString()} credits available</span><button type="button" class="btn secondary sm" id="paDone">Done</button></div>
    </div>`;

    dlg.querySelector('#paClose').onclick = () => dlg.close();
    dlg.querySelector('#paDone').onclick = () => dlg.close();
    dlg.querySelectorAll('[data-rm-area]').forEach((b) => {
      b.onclick = async () => {
        await api(`/api/projects/${state.project.id}/areas/${encodeURIComponent(b.dataset.rmArea)}`, { method: 'DELETE' });
        emit('project:reload');
        paint();
      };
    });
    dlg.querySelector('#paAddForm').onsubmit = async (e) => {
      e.preventDefault();
      const msg = dlg.querySelector('#paMsg');
      msg.className = 'msg'; msg.textContent = 'Adding…';
      try {
        await api(`/api/projects/${state.project.id}/areas`, {
          method: 'POST',
          body: { place: dlg.querySelector('#paPlace').value.trim(), wholeCounty: dlg.querySelector('#paWhole').checked },
        });
        emit('project:reload');
        paint();
        toast('Search area added');
      } catch (err) { msg.className = 'msg err'; msg.textContent = err.message; }
    };
  }

  dlg.innerHTML = '<div class="modal-shell"><div class="modal-body"><p class="muted">Loading…</p></div></div>';
  if (!dlg.open) dlg.showModal();
  await paint();
}
