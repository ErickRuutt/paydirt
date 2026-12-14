// Unified Site Dossier Drawer — one authoritative parcel view used across Map, Table, Pipeline & Landholders.
// Tabs: Overview | Zoning | Owner | Market & Checks | Outreach

import {
  api, esc, siteTitle, where, fmtPin, ac, usd, pct, fmtDate, webSearchUrl,
  scoreBadge, isScoreUnread, UNREAD_NOTE, VERDICT_LABEL, VERDICT_TONE,
  TAG_LABELS, TAG_TONE, OWNER_TEXT, STATUSES, STATUS_TEXT, OUTREACH_KINDS, STATE_LOOKUPS, toast,
} from './api.js';
import { state, emit, navigate } from './state.js';
import { showParcelShape, setDriveIsochrones } from './mapView.js';

let activePin = null;
let activeTab = 'overview';
let currentData = null;
let profileData = null;
let outreachData = null;
let researchData = null;

export async function openDossier(pin, { fly = false, tab = null } = {}) {
  if (!state.project || !pin) return;
  activePin = pin;
  if (tab) activeTab = tab;
  currentData = null;
  profileData = null;
  outreachData = null;
  researchData = null;

  emit('drawer:open', 'dossier');
  const drawer = document.getElementById('dossierDrawer');
  drawer.innerHTML = `<div class="drawer-head"><h2>Loading parcel…</h2><button type="button" class="btn ghost sm" id="dosClose">✕</button></div><div class="drawer-body"><p class="muted">Loading site facts…</p></div>`;
  drawer.querySelector('#dosClose').onclick = () => emit('drawer:close');

  try {
    const c = await api(`/api/projects/${state.project.id}/candidates/${encodeURIComponent(pin)}`);
    if (activePin !== pin) return;
    currentData = c;
    if (c.geometry) showParcelShape(c.geometry, { fly });
    paint();

    // Load secondary panels in parallel without blocking the primary view
    const [prof, out, res] = await Promise.all([
      api(`/api/candidates/${encodeURIComponent(pin)}/profile`).catch((e) => ({ error: e.message })),
      api(`/api/projects/${state.project.id}/outreach/${encodeURIComponent(pin)}`).catch(() => ({ status: c.status, contact: {}, entries: [] })),
      api(`/api/candidates/${encodeURIComponent(pin)}/research`).catch(() => ({ latest: null, credits: 1 })),
    ]);
    if (activePin !== pin) return;
    profileData = prof;
    outreachData = out;
    researchData = res;
    if (prof?.isochrones) setDriveIsochrones(prof.isochrones);
    paintTabBody();
  } catch (err) {
    if (activePin === pin) {
      drawer.innerHTML = `<div class="drawer-head"><h2>Parcel unavailable</h2><button type="button" class="btn ghost sm" id="dosClose">✕</button></div>
        <div class="drawer-body"><p class="msg err">${esc(err.message)}</p></div>`;
      drawer.querySelector('#dosClose').onclick = () => emit('drawer:close');
    }
  }
}

function paint() {
  const c = currentData;
  if (!c) return;
  const drawer = document.getElementById('dossierDrawer');
  const unread = isScoreUnread(state.project?.spec);

  drawer.innerHTML = `
    <div class="dossier-head">
      <div class="dossier-top">
        ${state.open && !state.project?.use?.key ? '' : scoreBadge(c.score, { size: 'lg', unread })}
        <div class="dossier-title-wrap">
          <h2 class="dossier-title">${esc(siteTitle(c))}</h2>
          <div class="dossier-sub"><span class="mono">${esc(fmtPin(c.pin))}</span> · ${ac(c.acres)} · ${esc(where(c))}</div>
        </div>
        <button type="button" class="btn ghost sm" id="dosClose" title="Close (Esc)">✕</button>
      </div>
      <div class="btn-row">
        <button type="button" class="btn sm ${c.saved ? '' : 'secondary'}" id="dosSaveBtn">${c.saved ? '★ Saved' : '☆ Save'}</button>
        <select id="dosStatusSel" aria-label="Deal status" style="height:30px;padding:0 8px;border-radius:6px;border:1px solid var(--line-strong);background:var(--raised);font-size:12.5px">
          ${STATUSES.map((s) => `<option value="${s}" ${c.status === s ? 'selected' : ''}>${STATUS_TEXT[s]}</option>`).join('')}
        </select>
        <button type="button" class="btn secondary sm" id="dosFitBtn">Fit dossier ↗</button>
        ${state.view !== 'map' ? '<button type="button" class="btn ghost sm" id="dosMapBtn">Show on map</button>' : ''}
      </div>
      ${c.hiddenBecause?.length ? `<div class="callout bad small" style="padding:8px 10px"><b>Outside project filters:</b> ${esc(c.hiddenBecause.join('; '))}</div>` : ''}
    </div>

    <div class="dossier-tabs" role="tablist">
      ${[
        ['overview', 'Overview'],
        ['zoning', 'Zoning'],
        ['owner', 'Owner'],
        ['market', 'Market & checks'],
        ['outreach', 'Outreach'],
      ].map(([k, lbl]) => `<button type="button" class="dossier-tab" role="tab" data-dtab="${k}" aria-selected="${activeTab === k}">${lbl}</button>`).join('')}
    </div>

    <div class="drawer-body" id="dossierBody"></div>`;

  drawer.querySelector('#dosClose').onclick = () => emit('drawer:close');
  drawer.querySelector('#dosFitBtn').onclick = () => {
    emit('drawer:close');
    navigate('fit', { projectId: state.project.id, pin: c.pin });
  };
  drawer.querySelector('#dosMapBtn')?.addEventListener('click', () => {
    navigate('map', { projectId: state.project.id, pin: c.pin });
  });
  drawer.querySelector('#dosSaveBtn').onclick = async () => {
    const next = !c.saved;
    try {
      await api(`/api/projects/${state.project.id}/saved/${encodeURIComponent(c.pin)}`, { method: 'PUT', body: { saved: next } });
      c.saved = next;
      emit('parcel:mutated', { pin: c.pin, saved: next });
      paint();
      paintTabBody();
      toast(next ? 'Saved to project' : 'Removed from saved');
    } catch (e) { toast(e.message, { err: true }); }
  };
  drawer.querySelector('#dosStatusSel').onchange = async (e) => {
    const st = e.target.value;
    try {
      await api(`/api/projects/${state.project.id}/reviews/${encodeURIComponent(c.pin)}`, { method: 'PATCH', body: { status: st } });
      c.status = st;
      if (['shortlist', 'contacted', 'talking', 'offer'].includes(st)) c.saved = true;
      emit('parcel:mutated', { pin: c.pin, status: st, saved: c.saved });
      paint();
      paintTabBody();
      toast(`Marked as ${STATUS_TEXT[st]}`);
    } catch (err) { toast(err.message, { err: true }); }
  };
  drawer.querySelectorAll('[data-dtab]').forEach((b) => {
    b.onclick = () => {
      activeTab = b.dataset.dtab;
      drawer.querySelectorAll('[data-dtab]').forEach((x) => x.setAttribute('aria-selected', String(x.dataset.dtab === activeTab)));
      paintTabBody();
    };
  });

  paintTabBody();
}

function paintTabBody() {
  const c = currentData;
  const body = document.getElementById('dossierBody');
  if (!c || !body) return;

  if (activeTab === 'overview') return paintOverview(body, c);
  if (activeTab === 'zoning') return paintZoning(body, c);
  if (activeTab === 'owner') return paintOwner(body, c);
  if (activeTab === 'market') return paintMarket(body, c);
  if (activeTab === 'outreach') return paintOutreach(body, c);
}

// ---------- Tab 1: Overview & Score ----------
function paintOverview(body, c) {
  const unread = isScoreUnread(state.project?.spec);
  const v = c.zoning_verdict ?? 'unknown';
  const basis = c.zoning_verdict_basis ?? 'unknown';
  const likely = (basis === 'atlas' || basis === 'read') && v !== 'unknown';
  const landPerAc = c.land_value != null && c.acres ? c.land_value / c.acres : null;
  const imprPerAc = c.impr_value != null && c.acres ? c.impr_value / c.acres : null;

  body.innerHTML = `
    <div class="d-card">
      <h3><span>At a glance</span><span class="pill ${VERDICT_TONE[v] ?? 'unknown'}">${esc(VERDICT_LABEL[v] ?? v)}${likely ? ' · Likely' : ''}</span></h3>
      <dl class="kv-grid">
        <div class="kv-item"><dt>Size</dt><dd class="num">${ac(c.acres)}</dd></div>
        <div class="kv-item"><dt>Zone</dt><dd>${basis === 'state-law' ? 'No zoning (TX county)' : esc(c.zoning || '—')}</dd></div>
        <div class="kv-item"><dt>Assessed land</dt><dd class="num">${usd(c.land_value)}${landPerAc ? ` <span class="faint small">(${usd(landPerAc)}/ac)</span>` : ''}</dd></div>
        <div class="kv-item"><dt>Buildings</dt><dd class="num">${usd(c.impr_value)}${imprPerAc ? ` <span class="faint small">(${usd(imprPerAc)}/ac)</span>` : ''}</dd></div>
        <div class="kv-item"><dt>Present use</dt><dd>${esc(c.present_use || '—')}</dd></div>
        <div class="kv-item"><dt>Owner type</dt><dd>${esc(OWNER_TEXT[c.owner_type] ?? 'Unknown')}</dd></div>
      </dl>
      <p class="faint small" style="margin:0">County assessed values are a tax baseline, not an asking price.</p>
    </div>

    ${state.open && !state.project?.use?.key ? `<div class="d-card"><h3><span>Not scored yet</span></h3><p class="small muted" style="margin:0">Pick what you are building, above the map, and Paydirt scores this site for it.</p></div>` : `<div class="d-card">
      <h3><span>Why it scores ${c.score}${unread ? '*' : ''}</span><span class="small muted">for ${esc(c.projectUse?.phrase ?? 'this project')}</span></h3>
      ${unread ? `<p class="small muted" style="margin:0">* ${esc(UNREAD_NOTE)}</p>` : ''}
      ${c.subscores?.length ? `<div class="score-bars">${c.subscores.map((s) => `
        <div class="sbar-row">
          <span>${esc(s.label)} <span class="faint">(${Math.round(s.share * 100)}%)</span></span>
          <span class="sbar-track"><span class="sbar-fill" style="width:${Math.max(0, Math.min(100, s.value ?? 0))}%"></span></span>
          <span class="sbar-val">${s.value ?? 0}</span>
        </div>`).join('')}</div>` : '<p class="small muted" style="margin:0">All criteria are pass/fail filters; matching sites score 100.</p>'}
    </div>`}

    <div class="d-card">
      <h3>On this site</h3>
      <div class="btn-row">${(c.tags ?? []).map((t) => `<span class="pill ${TAG_TONE[t] ?? ''}">${esc(TAG_LABELS[t] ?? t)}</span>`).join('') || '<span class="muted small">No site tags recorded.</span>'}</div>
      ${c.businesses?.length ? `<div class="atlas-grid">${c.businesses.map((b) => `<div class="atlas-row">
        <span><b>${esc(b.label)}</b> <span class="muted small">${esc(b.kind ?? '')}</span></span>
        <span class="pill ${b.status === 'closing' ? 'review' : b.status === 'anchor' ? 'fail' : ''}">${b.status === 'anchor' ? 'Anchor' : b.status === 'closing' ? 'Closing' : 'Open'}</span>
      </div>`).join('')}</div>` : ''}
      ${c.current_use ? `<div class="callout warn small" style="padding:8px 10px"><b>Tax program:</b> ${esc(c.current_use)} — changing use may trigger rollback taxes.</div>` : ''}
    </div>`;
}

// ---------- Tab 2: Zoning & WA Zoning Atlas ----------
function paintZoning(body, c) {
  const v = c.zoning_verdict ?? 'unknown';
  const basis = c.zoning_verdict_basis ?? 'unknown';
  const likely = (basis === 'atlas' || basis === 'read') && v !== 'unknown';
  // zoning_place names whose map zoned the parcel when that isn't its own city or county (a town zoning outside its limits).
  const place = c.zoning_place ?? (c.city ? c.city.toLowerCase().replace(/\b\w/g, (x) => x.toUpperCase()) : (c.countyName ?? 'the county'));
  const note = c.zoning_verdict_note || (c.zoning ? `Paydirt hasn't read ${place}'s rules for ${c.projectUse?.phrase ?? 'your use'} yet.` : 'No zone code on record for this site yet.');
  const a = profileData?.atlas;

  const atlasHtml = !profileData
    ? '<p class="small muted">Checking WA Zoning Atlas…</p>'
    : !a ? ''
    : !a.match
      ? `<div class="d-card">
          <h3><span>Washington State Zoning Atlas</span><span class="pill review">Code changed</span></h3>
          <p class="small" style="margin:0">The atlas records zone <b>${esc(a.zone)}</b>${a.codeReadAt ? ` (read ${esc(a.codeReadAt)})` : ''}, while the county now records <b>${esc(a.parcelZone || 'none')}</b>. The city may have rezoned since 2024, so the atlas’s use list is withheld.${a.referenceUrl ? ` <a href="${esc(a.referenceUrl)}" target="_blank" rel="noopener">Check code ↗</a>` : ''}</p>
        </div>`
      : `<div class="d-card">
          <h3><span>WA Zoning Atlas · 11 uses</span><span class="pill review">Likely · ${esc(a.codeReadAt ?? '2024')}</span></h3>
          <p class="small muted" style="margin:0">Zone ${esc(a.zone)}${a.zoneName ? ` · ${esc(a.zoneName)}` : ''}${a.general ? ` · ${esc(a.general)}` : ''}.${a.referenceUrl ? ` <a href="${esc(a.referenceUrl)}" target="_blank" rel="noopener">Open code chapter ↗</a>` : ''}</p>
          <div class="atlas-grid">${a.uses.map((u) => `<div class="atlas-row">
            <span>${esc(u.label)}</span>
            <span class="pill ${VERDICT_TONE[u.verdict] ?? ''}">${u.code === 'LA' ? 'Limited' : esc(u.verdictLabel)}</span>
          </div>`).join('')}</div>
          ${a.standards?.length ? `<h3 style="margin-top:6px">Development standards</h3><dl class="kv-grid">${a.standards.map((s) =>
            `<div class="kv-item"><dt>${esc(s.label)}</dt><dd class="num">${Number(s.value).toLocaleString('en-US', { maximumFractionDigits: 2 })}${s.unit ? ` ${esc(s.unit)}` : ''}</dd></div>`).join('')}</dl>` : ''}
          <p class="faint small" style="margin:0">Source: <a href="${esc(a.source)}" target="_blank" rel="noopener">${esc(a.credit)}</a>. Illustrative — confirm in current municipal code.</p>
        </div>`;

  body.innerHTML = `
    <div class="d-card">
      <h3><span>Zoning for ${esc(c.projectUse?.phrase ?? 'your use')}</span><span class="pill ${VERDICT_TONE[v] ?? 'unknown'}">${esc(VERDICT_LABEL[v] ?? v)}${likely ? ' · Likely' : ''}</span></h3>
      <dl class="kv-grid">
        <div class="kv-item"><dt>Zone code</dt><dd>${basis === 'state-law' ? 'None (outside city limits)' : esc(c.zoning || '—')}</dd></div>
        <div class="kv-item"><dt>Zone name</dt><dd>${esc(c.zone_name || '—')}</dd></div>
        <div class="kv-item"><dt>Confidence</dt><dd>${basis === 'confirmed' || basis === 'state-law' ? 'Known' : basis === 'atlas' || basis === 'read' ? 'Likely — verify in code' : 'Not checked yet'}</dd></div>
        <div class="kv-item"><dt>Jurisdiction</dt><dd>${esc(place)}</dd></div>
      </dl>
      <p class="small" style="margin:0">${esc(note)}</p>
      ${c.zoning_verdict_source ? `<p class="small muted" style="margin:0">Source: <a href="${esc(c.zoning_verdict_source)}" target="_blank" rel="noopener">${esc(place)} zoning code ↗</a></p>` : ''}
      ${c.zoningRead ? `<div class="btn-row" style="margin-top:4px"><button type="button" class="btn sm" id="dosReadZoneBtn">Read ${esc(place)}’s code for ${esc(c.projectUse?.phrase ?? 'this use')} · ${c.zoningRead.credits} cr</button></div>
        <p class="faint small" style="margin:0">Reads all ${c.zoningRead.zones} zones in ${esc(place)} once and shares the verdicts across every parcel there.</p><p id="dosReadZoneMsg" class="msg"></p>` : ''}
    </div>
    ${atlasHtml}`;

  const btn = body.querySelector('#dosReadZoneBtn');
  if (btn) {
    btn.onclick = async () => {
      btn.disabled = true; btn.textContent = 'Reading municipal code… (1–2 min)';
      const msg = body.querySelector('#dosReadZoneMsg');
      try {
        await api(`/api/projects/${state.project.id}/zoning/${encodeURIComponent(c.pin)}`, { method: 'POST' });
        toast(`Zoning rules read for ${place}`);
        emit('candidates:reload');
        openDossier(c.pin, { tab: 'zoning' });
      } catch (err) {
        btn.disabled = false; btn.textContent = 'Try reading again';
        if (msg) { msg.className = 'msg err'; msg.textContent = err.message; }
      }
    };
  }
}

// ---------- Tab 3: Owner, Sales History & Assemblage Holdings ----------
function paintOwner(body, c) {
  const o = profileData?.ownership;
  const h = profileData?.holdings;
  const owner = o?.owner;
  const isCompany = owner?.type === 'llc' || owner?.type === 'company' || c.owner_type === 'llc' || c.owner_type === 'company';
  const lookups = STATE_LOOKUPS[owner?.state ?? (String(c.county_fips ?? '').startsWith('48') ? 'TX' : String(c.county_fips ?? '').startsWith('37') ? 'NC' : String(c.county_fips ?? '').startsWith('08') ? 'CO' : 'WA')] ?? STATE_LOOKUPS.WA;

  body.innerHTML = `
    <div class="d-card">
      <h3><span>Owner on record</span><span class="pill">${esc(OWNER_TEXT[owner?.type ?? c.owner_type] ?? 'Unknown')}</span></h3>
      <div style="font-size:15px;font-weight:700">${esc(owner?.name ?? c.owner_name ?? 'Name withheld in county bulk roll')}</div>
      <div class="btn-row">${(c.signals ?? []).map((s) => `<span class="pill">${esc(s)}</span>`).join('') || '<span class="muted small">No seller signals detected.</span>'}</div>
      <dl class="kv-grid">
        <div class="kv-item"><dt>Tax bill mailing</dt><dd>${esc([c.mail_address, c.mail_city_state].filter(Boolean).join(', ') || '—')}</dd></div>
        <div class="kv-item"><dt>Years held</dt><dd class="num">${c.years_held != null ? `${Math.floor(c.years_held)} yrs` : '—'}</dd></div>
      </dl>
      ${isCompany && (owner?.name || c.owner_name) ? `<div class="callout ok small" style="padding:10px 12px">
        <b>Who is behind this entity?</b>
        <div class="btn-row" style="margin-top:4px">
          <button type="button" class="btn secondary sm" id="copyOwnerBtn">Copy entity name</button>
          ${lookups.map(([lbl, url]) => `<a class="btn ghost sm" href="${url}" target="_blank" rel="noopener">${esc(lbl)} ↗</a>`).join('')}
        </div>
      </div>` : ''}
    </div>

    ${!profileData ? '<div class="d-card"><p class="muted small" style="margin:0">Loading ownership history &amp; holdings…</p></div>' : `
      <div class="d-card">
        <h3>Transfer &amp; deed history</h3>
        ${o?.deedOnly ? `<dl class="kv-grid">
            <div class="kv-item"><dt>Last recorded deed</dt><dd>${o.lastTransfer ? `${esc(o.lastTransfer.date)} (${o.yearsSinceTransfer} yrs ago)` : 'None on record'}</dd></div>
            <div class="kv-item"><dt>Sale price</dt><dd class="muted">${o.state === 'TX' ? 'Non-disclosure state (TX)' : 'Not loaded'}</dd></div>
          </dl>`
        : o?.records ? `<dl class="kv-grid">
            <div class="kv-item"><dt>Last transfer</dt><dd>${o.lastTransfer ? `${esc(o.lastTransfer.date?.slice(0, 10))} · ${esc(o.lastTransfer.kind)}` : '—'}</dd></div>
            <div class="kv-item"><dt>Last market sale</dt><dd>${o.lastMarketSale ? `${esc(o.lastMarketSale.date?.slice(0, 10))} · ${usd(o.lastMarketSale.price)}` : 'None since 2003'}</dd></div>
          </dl>` : '<p class="muted small" style="margin:0">No recorded sales history loaded for this parcel.</p>'}
      </div>

      ${h && h.parcels > 1 ? `<div class="d-card">
        <h3><span>Owner’s other land (assemblage)</span><span class="pill pass">${h.parcels} parcels · ${Math.round(h.acres).toLocaleString()} ac</span></h3>
        <div class="atlas-grid">${h.list.slice(0, 10).map((x) => `<div class="atlas-row">
          <span><button type="button" class="link-btn" data-jump-pin="${esc(x.pin)}">${esc(x.address || `Parcel ${fmtPin(x.pin)}`)}</button>
            <span class="muted small"> · ${esc(x.town || x.county)}</span></span>
          <span class="num small" style="font-weight:600">${ac(x.acres)}</span>
        </div>`).join('')}</div>
      </div>` : ''}
    `}`;

  body.querySelector('#copyOwnerBtn')?.addEventListener('click', () => {
    navigator.clipboard?.writeText(owner?.name ?? c.owner_name ?? '');
    toast('Copied entity name');
  });
  body.querySelectorAll('[data-jump-pin]').forEach((b) => {
    b.onclick = () => emit('parcel:select', { pin: b.dataset.jumpPin, fly: true });
  });
}

// ---------- Tab 4: Market, Drive-Time, Buildable Check & Web Research ----------
function paintMarket(body, c) {
  const drive = profileData?.drive;
  const reach = profileData?.reach;
  const w = researchData?.latest;
  const enr = c.enrichment;

  const demoTable = (obj, unit) => obj ? `<table class="data-grid" style="font-size:12.5px">
    <thead><tr><th>${unit}</th><th>Households</th><th>$200k+</th><th>With kids</th><th>~Income</th></tr></thead>
    <tbody>${Object.entries(obj).map(([k, v]) => `<tr>
      <td><b>${esc(k)} ${unit === 'Drive' ? 'min' : 'mi'}</b></td>
      <td>${Number(v.households ?? 0).toLocaleString()}</td>
      <td>${Number(v.hh200k ?? 0).toLocaleString()} (${pct(v.share200k)})</td>
      <td>${pct(v.shareWithKids)}</td>
      <td>${usd(v.medianIncomeApprox)}</td>
    </tr>`).join('')}</tbody></table>` : '';

  body.innerHTML = `
    <div class="d-card">
      <h3>Who’s nearby</h3>
      ${!profileData ? '<p class="muted small" style="margin:0">Loading Census &amp; drive-time reach…</p>' : `
        ${drive ? demoTable(drive, 'Drive') : ''}
        ${reach ? demoTable(reach, 'Radius') : '<p class="muted small" style="margin:0">Census demographics not loaded for this area yet.</p>'}
      `}
    </div>

    <div class="d-card">
      <h3><span>Buildable check (slope, flood, wetlands)</span>${enr ? `<span class="small muted">${fmtDate(enr.created_at)}</span>` : ''}</h3>
      ${enr ? `<dl class="kv-grid">${Object.entries(c.keyFields ?? {}).map(([k, lbl]) => {
        const val = enr.fields?.[k];
        if (val == null) return '';
        return `<div class="kv-item"><dt>${esc(lbl)}</dt><dd>${esc(typeof val === 'number' ? Number(val).toLocaleString('en-US', { maximumFractionDigits: 2 }) : val)}</dd></div>`;
      }).join('')}</dl>` : '<p class="muted small" style="margin:0">Checks parcel slope, FEMA flood zone, wetlands and developable acres via Mireye. Result is cached for everyone.</p>'}
      <div class="btn-row"><button type="button" class="btn secondary sm" id="dosEnrichBtn">${enr ? 'Re-run buildable check' : 'Check slope, wetlands & flood'} · ${c.checkCredits ?? 1} cr</button></div>
      <p id="dosEnrichMsg" class="msg"></p>
    </div>

    <div class="d-card">
      <h3><span>Web research</span><span class="pill review">Unverified · Cited</span></h3>
      ${w ? `<div style="display:flex;flex-direction:column;gap:8px">${w.findings.map((f) => `<div style="font-size:13px">
        <span class="pill" style="margin-right:6px">${esc(f.category)}</span>${esc(f.text)}
        ${f.sources?.length ? `<div class="small muted" style="margin-top:2px">${f.sources.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)} ↗</a>`).join(' · ')}</div>` : ''}
      </div>`).join('')}</div><p class="faint small" style="margin:0">Researched ${fmtDate(w.createdAt)}.</p>`
      : '<p class="muted small" style="margin:0">Searches the public web for listings, permits, SEPA notices, businesses and news for this address/APN.</p>'}
      <div class="btn-row">
        <button type="button" class="btn secondary sm" id="dosResearchBtn">${w ? 'Research again' : 'Research this parcel'} · ${researchData?.credits ?? 1} cr</button>
        <a class="btn ghost sm" href="${esc(webSearchUrl(c))}" target="_blank" rel="noopener">Google ↗</a>
      </div>
      <p id="dosResearchMsg" class="msg"></p>
    </div>`;

  body.querySelector('#dosEnrichBtn').onclick = async (e) => {
    const btn = e.target; btn.disabled = true; btn.textContent = 'Running check…';
    try {
      const r = await api(`/api/candidates/${encodeURIComponent(c.pin)}/enrich`, { method: 'POST' });
      c.enrichment = { fields: r.fields, created_at: new Date().toISOString() };
      paintTabBody();
      toast('Buildable check saved');
    } catch (err) {
      btn.disabled = false; btn.textContent = 'Try again';
      body.querySelector('#dosEnrichMsg').className = 'msg err';
      body.querySelector('#dosEnrichMsg').textContent = err.message;
    }
  };
  body.querySelector('#dosResearchBtn').onclick = async (e) => {
    const btn = e.target; btn.disabled = true; btn.textContent = 'Searching web… (up to 60s)';
    try {
      const r = await api(`/api/projects/${state.project.id}/research/${encodeURIComponent(c.pin)}`, { method: 'POST' });
      researchData = { latest: { findings: r.findings, createdAt: r.createdAt }, credits: researchData?.credits ?? 1 };
      paintTabBody();
      toast('Web research saved');
    } catch (err) {
      btn.disabled = false; btn.textContent = 'Try again';
      body.querySelector('#dosResearchMsg').className = 'msg err';
      body.querySelector('#dosResearchMsg').textContent = err.message;
    }
  };
}

// ---------- Tab 5: Outreach CRM (Contact + Dated Log) ----------
function paintOutreach(body, c) {
  if (!outreachData) { body.innerHTML = '<p class="muted small">Loading outreach…</p>'; return; }
  const ct = outreachData.contact ?? {};
  const entries = outreachData.entries ?? [];
  const today = new Date().toISOString().slice(0, 10);

  body.innerHTML = `
    <div class="d-card">
      <h3>Contact</h3>
      <form id="dosContactForm" style="display:flex;flex-direction:column;gap:8px">
        <div class="field-row">
          <label class="field">Role<select name="role">
            <option value="" ${!ct.role ? 'selected' : ''}>Choose…</option>
            <option value="owner" ${ct.role === 'owner' ? 'selected' : ''}>Owner</option>
            <option value="agent" ${ct.role === 'agent' ? 'selected' : ''}>Listing agent / broker</option>
          </select></label>
          <label class="field">Name<input name="name" value="${esc(ct.name ?? '')}" placeholder="Full name"></label>
        </div>
        <div class="field-row">
          <label class="field">Phone<input name="phone" value="${esc(ct.phone ?? '')}" placeholder="(206) 555-0100"></label>
          <label class="field">Email<input name="email" type="email" value="${esc(ct.email ?? '')}" placeholder="name@example.com"></label>
        </div>
        <div class="btn-row"><button type="submit" class="btn secondary sm">Save contact</button></div>
      </form>
    </div>

    <div class="d-card">
      <h3>Log activity</h3>
      <form id="dosLogForm" style="display:flex;flex-direction:column;gap:8px">
        <div class="field-row">
          <label class="field">Type<select name="kind">${OUTREACH_KINDS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
          <label class="field">Date<input name="on" type="date" value="${today}"></label>
        </div>
        <label class="field">Details<textarea name="body" rows="2" required placeholder="Left voicemail with owner; asked about 15-acre portion…"></textarea></label>
        <div class="btn-row"><button type="submit" class="btn sm">Add to log</button><span class="faint small">Logging a call, email, letter or meeting moves status to Contacted.</span></div>
      </form>
    </div>

    <div style="display:flex;flex-direction:column;gap:8px">
      ${entries.length ? entries.map((e) => `<div class="outreach-entry">
        <div class="outreach-entry-head">
          <span><b>${esc(e.kind[0].toUpperCase() + e.kind.slice(1))}</b> · ${esc(e.on)}</span>
          <button type="button" class="link-btn small" style="color:var(--ink-3)" data-del-out="${esc(e.id)}">Remove</button>
        </div>
        <div style="font-size:13.5px;white-space:pre-wrap">${esc(e.body)}</div>
      </div>`).join('') : '<p class="muted small" style="text-align:center">No outreach logged yet.</p>'}
    </div>`;

  body.querySelector('#dosContactForm').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const r = await api(`/api/projects/${state.project.id}/outreach/${encodeURIComponent(c.pin)}/contact`, {
        method: 'PUT', body: Object.fromEntries(fd),
      });
      outreachData.contact = r.contact;
      toast('Contact saved');
      emit('parcel:mutated', { pin: c.pin });
    } catch (err) { toast(err.message, { err: true }); }
  };

  body.querySelector('#dosLogForm').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const r = await api(`/api/projects/${state.project.id}/outreach/${encodeURIComponent(c.pin)}`, {
        method: 'POST', body: Object.fromEntries(fd),
      });
      outreachData.entries = [r.entry, ...(outreachData.entries ?? [])];
      if (r.status) { c.status = r.status; c.saved = true; }
      emit('parcel:mutated', { pin: c.pin, status: c.status, saved: c.saved });
      paint();
      toast('Added to outreach log');
    } catch (err) { toast(err.message, { err: true }); }
  };

  body.querySelectorAll('[data-del-out]').forEach((b) => {
    b.onclick = async () => {
      if (!confirm('Delete this outreach entry?')) return;
      try {
        await api(`/api/projects/${state.project.id}/outreach/${encodeURIComponent(c.pin)}/${encodeURIComponent(b.dataset.delOut)}`, { method: 'DELETE' });
        outreachData.entries = outreachData.entries.filter((x) => x.id !== b.dataset.delOut);
        paintTabBody();
        toast('Entry removed');
      } catch (err) { toast(err.message, { err: true }); }
    };
  });
}
