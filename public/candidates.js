/* global map, api, $, fmt, esc, config, renderProfile, setDrive, setSpend, maplibregl */
// Candidates tab: every 5+ acre King County parcel, scored from free county data.
// Loaded after app.js and reuses its helpers (api, fmt, esc, renderProfile, setDrive).
(() => {
  let cand = { type: 'FeatureCollection', features: [], total: 0 };
  let candSel = null;
  let projects = [], project = null, catalog = null, me = null;
  const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
  const VERDICT_LABEL = { permitted: 'Permitted', conditional: 'Conditional use', prohibited: 'Not allowed', unknown: 'Unknown' };
  const VERDICT_PILL = { permitted: 'pass', conditional: 'review', prohibited: 'fail', unknown: 'unknown' };
  const { chip: scoreChipRaw, mapExpr: scoreMapExpr, mapExprPlain, unread: scoreUnread } = window.paydirtScore; // one ramp: chips, dots, legend, bars
  // A project whose use has no zoning answers gets a marked, colorless score everywhere on this page.
  const unread = () => scoreUnread(project?.spec);
  const scoreChip = (s) => scoreChipRaw(s, { unread: unread() });
  const kindText = (p) => (p.zone_kind ? ` · ${catalog?.criteria?.zoneKinds?.[p.zone_kind] ?? p.zone_kind}` : '');
  const fmtPin = (pin) => (/^\d{10}$/.test(String(pin ?? '')) ? `${String(pin).slice(0, 6)}-${String(pin).slice(6)}` : String(pin ?? ''));
  const siteTitle = (p) => p.address || (p.address_near ? `Near ${p.address_near}` : `Parcel ${fmtPin(p.pin)}`);
  // A Google search pre-filled with the address (or the parcel number and county when there is none).
  const COUNTY_TEXT = { 53033: 'King County WA', 53009: 'Clallam County WA' };
  const webSearchUrl = (p) => {
    const town = (p.city || p.postal_city || '').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
    const q = p.address ? `"${p.address}" ${town}` : `"${p.pin}" OR "${fmtPin(p.pin)}" ${COUNTY_TEXT[p.county_fips] ?? ''} parcel${p.address_near ? ` ${p.address_near}` : ''}`;
    return `https://www.google.com/search?${new URLSearchParams({ q: q.replace(/\s+/g, ' ').trim() })}`;
  };
  // The facts a scanner needs, as at most three short labels: zoning, what's on the site, the owner.
  const SITE_PILL = [['closing-tenant', 'review', 'Closing tenant'], ['anchor-tenant', 'fail', 'Anchor tenant'], ['operating-business', 'fail', 'Business on site'],
    ['possible-empty-building', 'review', 'Empty building?'], ['vacant-land', 'pass', 'Vacant']];
  const useText = (c) => c?.projectUse?.phrase
    ?? cand.project?.use?.phrase
    ?? catalog?.criteria?.uses?.find((u) => u.key === project?.spec?.uses?.[0]?.use)?.phrase
    ?? project?.spec?.uses?.[0]?.label
    ?? (project?.spec?.pending ?? []).find((x) => x.key === 'other_use_zoning')?.value?.replace(/^zoning that allows /i, '')
    ?? 'your use';
  function rowFacts(p) {
    const v = p.zoning_verdict ?? 'unknown';
    const likely = p.zoning_verdict_basis === 'atlas' || p.zoning_verdict_basis === 'read';
    const out = [`<span class="pill ${VERDICT_PILL[v] ?? 'unknown'}"${likely ? ' title="Likely — confirm in the current zoning code"' : ''}>${esc(VERDICT_SHORT[v] ?? v)}${likely && v !== 'unknown' ? ' · likely' : ''}</span>`];
    const site = SITE_PILL.find(([t]) => p.tags?.includes(t));
    if (site) out.push(`<span class="pill ${site[1]}">${site[2]}</span>`);
    const sig = p.signals.find((s) => /inherit/.test(s)) ? 'Inherited' : p.years_held >= 20 ? `Held ${Math.floor(p.years_held)}y` : p.signals.find((s) => /no market sale/.test(s)) ? 'No sale on record' : null;
    if (sig) out.push(`<span class="pill">${sig}</span>`);
    if (p.status !== 'new') out.push(`<span class="pill ${p.status}">${esc(STATUS_TEXT[p.status] ?? p.status)}</span>`);
    return out.join('');
  }
  const TAG_TEXT = { 'vacant-land': 'Vacant land', 'operating-business': 'Business operating', 'anchor-tenant': 'Major anchor tenant', 'leased-to-business': 'Leased to a business',
    'company-owned': 'Company-owned', 'closing-tenant': 'Closing tenant', 'possible-empty-building': 'Possible empty building', 'tax-bill-to-business': 'Tax bill paid by a business' };
  const TAG_TONE = { 'vacant-land': 'pass', 'operating-business': 'fail', 'anchor-tenant': 'fail', 'leased-to-business': 'fail', 'closing-tenant': 'review', 'possible-empty-building': 'review' };
  const OWNER_TEXT = { individual: 'Individual', trust: 'Family trust or estate', llc: 'LLC', company: 'Company', government: 'Government' };
  const { STATUS_TEXT } = window.paydirtOutreach;
  const VERDICT_SHORT = { permitted: 'Permitted', conditional: 'Conditional', prohibited: 'Not allowed', unknown: 'Zoning unknown' };
  const titlePlace = (c) => (c.city ? titleCase(c.city) : c.countyName ?? 'The county');
  const where = (p) => p.city ? titleCase(p.city) : `Unincorporated${p.postal_city ? ' · ' + titleCase(p.postal_city) : ''}`;
  const titleCase = (s) => String(s ?? '').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

  // ---------- Tabs ----------
  function showTab(which) {
    const c = which === 'cand';
    $('tabCand').hidden = !c; $('tabSearch').hidden = c;
    $('tabBtnCand').setAttribute('aria-selected', String(c)); $('tabBtnSearch').setAttribute('aria-selected', String(!c));
    for (const id of ['cand-pt']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', c ? 'visible' : 'none');
    $('candLegend').hidden = !c;
  }
  $('tabBtnCand').onclick = () => showTab('cand');
  $('tabBtnSearch').onclick = () => showTab('search');

  // ---------- Map layers ----------
  map.on('load', () => {
    const before = map.getLayer('parcel-fill') ? 'parcel-fill' : undefined;
    map.addSource('cand', { type: 'geojson', data: cand, promoteId: 'pin' });
    map.addSource('cand-sel', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'cand-sel-fill', type: 'fill', source: 'cand-sel', paint: { 'fill-color': '#1F4D36', 'fill-opacity': 0.25 } }, before);
    map.addLayer({ id: 'cand-sel-line', type: 'line', source: 'cand-sel', paint: { 'line-color': '#D4AF4E', 'line-width': 3 } }, before);
    map.addLayer({
      id: 'cand-pt', type: 'circle', source: 'cand',
      paint: {
        'circle-color': scoreMapExpr('score'),
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, ['case', ['boolean', ['feature-state', 'sel'], false], 7, 3], 13, ['case', ['boolean', ['feature-state', 'sel'], false], 11, 7]],
        'circle-stroke-color': '#fff', 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 8, 0.5, 13, 1.5],
        'circle-opacity': 0.9,
      },
    });
    map.on('click', 'cand-pt', (e) => selectCandidate(e.features[0].properties.pin, false));
    map.on('mouseenter', 'cand-pt', () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', 'cand-pt', () => { map.getCanvas().style.cursor = ''; });
    const url = new URLSearchParams(location.search);
    loadProjects(url.get('project') ? Number(url.get('project')) : undefined).then(loadCandidates).then(() => {
      if (url.get('pin')) selectCandidate(url.get('pin'), true);
      const start = url.get('new');
      if (start === 'brief') $('bBrief').click();
      else if (start === 'interview') $('bInterview').click();
    }).catch(showErr);
  });

  // ---------- Data ----------
  let pending = null;
  // The project is the filter; the bar only adds the search text. Passed sites stay off the map
  // unless "Show passed sites" is on under Layers.
  const hidePassed = () => !$('lyPassed')?.checked;
  // "Search everywhere": look past the project's areas at all loaded land, like clearing the boundary on a map search.
  // The areas stay on the project; this is a view setting, remembered per project in this browser.
  const everyKey = () => `paydirt.everywhere.${project?.id}`;
  const everywhere = () => { try { return Boolean(project?.areas?.length) && localStorage.getItem(everyKey()) === '1'; } catch { return false; } };
  function paintScope() {
    const has = Boolean(project?.areas?.length), on = everywhere();
    $('county').textContent = has && !on ? [...new Set(project.areas.map((a) => a.county_name ?? a.place))].join(' · ') : 'Everywhere you’ve unlocked';
    $('everywhereBtn').hidden = !has;
    $('everywhereBtn').textContent = on ? 'Back to this project’s areas' : 'Search everywhere unlocked';
  }
  $('everywhereBtn').onclick = () => {
    try { if (everywhere()) localStorage.removeItem(everyKey()); else localStorage.setItem(everyKey(), '1'); } catch { /* storage blocked */ }
    paintScope(); loadCandidates();
  };
  async function loadCandidates() {
    const q = new URLSearchParams({ hidePassed: String(hidePassed()) });
    if (everywhere()) q.set('everywhere', 'true');
    const area = $('cArea').value.trim(); if (area) q.set('area', area);
    const key = q.toString() + '|' + project.id + '|' + project.spec_version;
    pending = key;
    $('cCount').textContent = '(loading…)';
    const r = await api(`/api/projects/${project.id}/candidates?` + q);
    if (pending !== key) return; // a newer request won
    cand = r;
    map.getSource('cand')?.setData(cand);
    if (map.getLayer('cand-pt')) map.setPaintProperty('cand-pt', 'circle-color', unread() ? mapExprPlain('score') : scoreMapExpr('score'));
    $('candLegend').innerHTML = unread() ? '<i class="ramp plain"></i>Rank: low → high (zoning not read)' : '<i class="ramp score"></i>Candidate score: low → high';
    renderCandList();
    // Results somewhere else (another county, e.g. after unlocking it): move the map to them.
    const pts = cand.features.map((f) => f.geometry.coordinates);
    if (pts.length && !pts.some((p) => map.getBounds().contains(p))) {
      const b = new maplibregl.LngLatBounds(); pts.forEach((p) => b.extend(p));
      map.fitBounds(b, { padding: 60, maxZoom: 13, duration: 600 });
    }
  }
  let t = null;
  if ($('lyPassed')) $('lyPassed').onchange = () => loadCandidates().catch(showErr);
  $('cArea').oninput = () => { clearTimeout(t); t = setTimeout(() => loadCandidates().catch(showErr), 300); };
  $('candForm').onsubmit = (e) => { e.preventDefault(); clearTimeout(t); loadCandidates().catch(showErr); };
  const showErr = (e) => { $('cCount').textContent = ''; $('cList').innerHTML = `<li class="msg err">${esc(e.message)}</li>`; };

  // ---------- Unlocking a place the project names but Paydirt doesn't cover ----------
  function renderCandList() {
    const shown = cand.features.slice(0, 150);
    const searching = Boolean($('cArea').value.trim());
    $('cCount').textContent = `· ${cand.total.toLocaleString()} ${searching ? 'found' : 'fit'}${cand.total > shown.length ? `, best ${shown.length} shown` : ''}`;
    $('cList').innerHTML = shown.map(({ properties: p }, i) => `
      <li data-pin="${esc(p.pin)}" class="row ${p.pin === candSel ? 'sel' : ''}">
        <span class="rank" aria-hidden="true">${String(i + 1).padStart(2, '0')}</span>
        ${scoreChip(p.score)}
        <div class="rowMain">
          <span class="t">${esc(siteTitle(p))}</span>
          <span class="m">${fmt.ac(p.acres)} · ${esc(p.zoning || 'No zone')}${esc(kindText(p))} · ${esc(where(p))}</span>
          <span class="facts">${rowFacts(p)}</span>
          ${p.hiddenFields?.length ? `<span class="hiddenWhy" title="${esc(p.hiddenBecause.join('; '))}">Hidden: ${esc(Criteria.hiddenNames(p.hiddenFields, catalog).join(', '))}</span>` : ''}
        </div>
        <button type="button" class="rowStar" data-star="${esc(p.pin)}" aria-pressed="${p.saved ? 'true' : 'false'}" title="${p.saved ? 'Saved to this project' : 'Save to this project'}" aria-label="${p.saved ? 'Unsave' : 'Save'} ${esc(siteTitle(p))}">${p.saved ? '★' : '☆'}</button>
      </li>`).join('') || `<li class="muted">${searching ? `Nothing found for “${esc($('cArea').value.trim())}”. <button type="button" class="linkBtn" data-area-dialog="${esc($('cArea').value.trim())}">Add it as a new area →</button>` : cand.uncovered?.length ? 'No sites: see above.' : 'No sites match this project.'}</li>`;
    if (unread() && shown.length) {
      $('cList').insertAdjacentHTML('afterbegin', `<li class="unreadNote"><b>* Zoning for ${esc(useText())} hasn’t been read.</b> Scores rank the other things you asked for. They don’t say the use is allowed: check each site’s zone.</li>`);
    }
    if (cand.uncovered?.length) {
      // An area of this project with no parcels loaded: one notice, one way in (the "where to search" dialog).
      $('cList').insertAdjacentHTML('afterbegin', cand.uncovered.map((a) => `<li class="uncovered"><b>${esc(a.note)}</b>
        <span class="btnRow"><button type="button" data-area-dialog="${esc(a.label)}">See what unlocking takes</button></span></li>`).join(''));
    }
    window.paydirtTaper.apply($('cList'));
  }
  $('cList').onclick = async (e) => {
    const more = e.target.closest('[data-area-dialog]');
    if (more) { openAreas(more.dataset.areaDialog); return; }
    const ask = e.target.closest('[data-request-area]');
    if (ask) {
      ask.disabled = true; ask.textContent = 'Requesting…';
      const useText = (project.spec.pending ?? []).find((x) => x.key === 'other_use_zoning')?.value ?? project.name;
      try {
        await api('/api/areas/requests', { method: 'POST', body: { kind: 'city', area: titleCase(ask.dataset.requestArea), useText, projectId: project.id, notes: `From project "${project.name}".` } });
        ask.textContent = `Requested ${titleCase(ask.dataset.requestArea)} ✓`;
      } catch (err) { ask.disabled = false; ask.textContent = err.message; }
      return;
    }
    const star = e.target.closest('[data-star]');
    if (star) { e.stopPropagation(); toggleSave(star.dataset.star); return; }
    const li = e.target.closest('li[data-pin]'); if (li) selectCandidate(li.dataset.pin, true);
  };

  // ---------- Saving (bookmarks) ----------
  async function toggleSave(pin) {
    const f = cand.features.find((x) => x.properties.pin === pin);
    const next = !(f?.properties.saved ?? (candSel === pin && $('saveDetail').getAttribute('aria-pressed') === 'true'));
    try {
      const r = await api(`/api/projects/${project.id}/saved/${encodeURIComponent(pin)}`, { method: 'PUT', body: { saved: next } });
      if (f) f.properties.saved = r.saved;
      renderCandList();
      if (candSel === pin) paintSaveButton(r.saved);
    } catch (e) { showErr(e); }
  }
  function paintSaveButton(saved) {
    const b = $('saveDetail'); b.hidden = false;
    b.setAttribute('aria-pressed', String(saved)); b.textContent = saved ? '★ Saved' : '☆ Save';
    b.title = saved ? 'Saved to this project. Click to remove.' : 'Save to this project';
  }
  $('saveDetail').onclick = () => { if (candSel) toggleSave(candSel); };

  // ---------- Projects ----------
  async function loadProjects(selectId) {
    const r = await api('/api/projects');
    projects = r.projects; catalog = r.catalog;
    if (!me) me = await api('/api/me').catch(() => null);
    const want = Number(selectId ?? store.get('paydirt.project'));
    project = projects.find((p) => p.id === want) ?? projects[0];
    if (!project) throw new Error('No projects yet.');
    paintProjectList();
    applyProject();
  }
  function paintProjectList() {
    $('cProject').innerHTML = projects.map((p) => `<option value="${p.id}" ${p.id === project.id ? 'selected' : ''}>${esc(p.name)}${p.shortlisted ? ` (${p.shortlisted} shortlisted)` : ''}</option>`).join('');
  }

  function applyProject() {
    store.set('paydirt.project', String(project.id));
    $('projTitle').textContent = project.name;
    for (const [n, h] of [['navMap', `map.html?project=${project.id}`], ['navSaved', `project.html?id=${project.id}`]]) { const a = document.getElementById(n); if (a) a.href = h; }
    renderBar();
    loadHistory();
  }

  async function loadHistory() {
    const id = project.id;
    try {
      const r = await api(`/api/projects/${id}`);
      if (project.id === id) adopt(r);
    } catch { /* Undo and History stay unavailable until the next save */ }
  }

  // ---------- Criteria bar ----------
  const Criteria = window.paydirtCriteria;
  // Take a project as the server returned it (after a save, a refused save, or a reload).
  function adopt(p) {
    project = { ...project, ...p };
    projects = projects.map((x) => (x.id === project.id ? project : x));
    renderBar();
  }
  const chipButton = (key) => $('critChips').querySelector(`[data-chip="${key}"]`) ?? $('critChips').querySelector('[data-add]');

  function renderBar() {
    Criteria.render($('critChips'), project, catalog, { onChip: openEditor, onAdd: openEditor });
    // The panel's sub-line names where this project searches.
    paintScope();
    $('critVer').textContent = `v${project.spec_version}`;
    const h = project.history ?? [];
    const mine = h[0] && me && h[0].changed_by === me.user_uid;
    $('critUndo').disabled = !(h.length > 1 && mine);
    $('critUndo').title = h.length < 2 ? 'Nothing to undo yet' : mine ? `Go back to version ${h[1].version}` : 'Last change was made by a teammate';
    $('critHist').disabled = !h.length;
  }

  function afterSave(p) {
    adopt(p);
    window.clearCandidate(); $('detail').hidden = true;
    loadCandidates().catch(showErr);
  }
  // Someone else saved first: show their version; the list follows it.
  const conflicted = (p) => afterSave(p);

  function openEditor(key, btn) {
    Criteria.edit({ project, catalog, key, hidePassed: hidePassed(), nowCount: () => ($('cArea').value.trim() ? null : cand.total), returnFocus: () => chipButton(key) ?? btn, onSaved: afterSave, onConflict: conflicted });
  }

  $('critUndo').onclick = async () => {
    const h = project.history ?? [];
    if (h.length < 2) return;
    $('critUndo').disabled = true;
    try { afterSave(await Criteria.restore(project, typeof h[1].spec === 'string' ? JSON.parse(h[1].spec) : h[1].spec)); }
    catch (e) {
      if (e.status === 409 && e.body?.project) { conflicted(e.body.project); $('critUndo').title = "Changed by a teammate — here's the current version"; }
      else { showErr(e); renderBar(); }
    }
  };
  $('critHist').onclick = () => Criteria.history({ project, me, catalog, returnFocus: () => $('critHist'), onSaved: afterSave, onConflict: conflicted });

  // The bar wraps onto more rows when the chips don't fit; keep the map and list below it.
  new ResizeObserver(() => {
    document.documentElement.style.setProperty('--mapbar', `${$('critBar').offsetHeight}px`);
    map.resize();
  }).observe($('critBar'));

  $('cProject').onchange = () => {
    project = projects.find((p) => p.id === Number($('cProject').value)) ?? project;
    window.clearCandidate(); $('detail').hidden = true;
    applyProject();
    loadCandidates().catch(showErr);
  };

  // ---------- Project menu (next to the name) ----------
  const menu = $('projMenu'), menuBtn = $('projMenuBtn');
  function showMenu(open, focusBack) {
    menu.hidden = !open; menuBtn.setAttribute('aria-expanded', String(open));
    if (open) menu.querySelector('button').focus(); else if (focusBack) menuBtn.focus();
  }
  menuBtn.onclick = () => showMenu(menu.hidden);
  document.addEventListener('click', (e) => { if (!menu.hidden && !e.target.closest('.critProj')) showMenu(false); });
  menu.addEventListener('keydown', (e) => {
    const items = [...menu.querySelectorAll('button')], i = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); showMenu(false, true); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus(); }
  });
  menu.onclick = (e) => {
    const b = e.target.closest('[data-proj]'); if (!b) return;
    showMenu(false);
    if (b.dataset.proj === 'rename') startRename();
    else window.paydirtBuilder.brief({ revise: true });
  };

  // Add an area from inside this project; a new Where or newly loaded parcels reload the project and its list.
  $('addAreaBtn').onclick = () => openAreas($('cArea').value.trim());
  const openAreas = (place = '') => window.paydirtAreas.open({ projectId: project.id, place, onChanged: () => window.paydirtProjects.reload(project.id).catch(showErr) });

  function startRename() {
    $('projTitle').hidden = true; menuBtn.hidden = true; $('projRename').hidden = false;
    $('projNameIn').value = project.name; $('projNameIn').select();
  }
  function endRename() {
    $('projRename').hidden = true; $('projTitle').hidden = false; menuBtn.hidden = false; menuBtn.focus();
  }
  $('projRenameCancel').onclick = endRename;
  $('projRename').onkeydown = (e) => { if (e.key === 'Escape') { e.preventDefault(); endRename(); } };
  $('projRename').onsubmit = async (e) => {
    e.preventDefault();
    const name = $('projNameIn').value.trim();
    if (!name || name === project.name) return endRename();
    const btn = $('projRename').querySelector('[type=submit]'); btn.disabled = true;
    const save = () => Criteria.request(`/api/projects/${project.id}`, { method: 'PUT', body: { name, baseVersion: project.spec_version } });
    try {
      let saved;
      // A teammate's criteria change since this page loaded doesn't conflict with a new name: take theirs and rename it.
      try { saved = await save(); } catch (err) { if (err.status === 409 && err.body?.project) { conflicted(err.body.project); saved = await save(); } else throw err; }
      adopt(saved);
      $('projTitle').textContent = project.name; paintProjectList();
      endRename();
    } catch (err) {
      const input = $('projNameIn'); input.setCustomValidity(err.message); input.reportValidity();
      input.addEventListener('input', () => input.setCustomValidity(''), { once: true });
    } finally { btn.disabled = false; }
  };

  // Let the builder (builder.js) reload projects and read the current one.
  window.paydirtProjects = { reload: async (id) => { await loadProjects(id); await loadCandidates(); }, current: () => project };

  // ---------- Detail ----------
  window.clearCandidate = () => {
    if (candSel) map.setFeatureState({ source: 'cand', id: candSel }, { sel: false });
    candSel = null;
    map.getSource('cand-sel')?.setData({ type: 'FeatureCollection', features: [] });
    renderCandList();
  };

  async function selectCandidate(pin, fly) {
    window.clearCandidate();
    // Leave any searched-parcel selection (app.js state).
    if (selectedId) { map.setFeatureState({ source: 'parcels', id: selectedId }, { selected: false }); selectedId = null; }
    $('saveDetail').hidden = true;
    candSel = pin; detailFor = pin;
    map.setFeatureState({ source: 'cand', id: pin }, { sel: true });
    renderCandList();
    setDrive(null);
    $('detail').hidden = false;
    $('detailBody').innerHTML = '<p class="muted">Loading…</p>';
    const c = await api(`/api/projects/${project.id}/candidates/${encodeURIComponent(pin)}`);
    if (detailFor !== pin) return;
    map.getSource('cand-sel').setData({ type: 'Feature', geometry: c.geometry, properties: {} });
    if (fly) {
      const b = new maplibregl.LngLatBounds(); eachCoord(c.geometry, (x) => b.extend(x));
      // Leave room for the detail panel, but never more padding than the map is wide.
      const w = map.getContainer().clientWidth, h = map.getContainer().clientHeight;
      const right = Math.min(400, w * 0.55), side = Math.min(60, w * 0.1), vert = Math.min(60, h * 0.15);
      map.fitBounds(b, { padding: { top: vert, bottom: vert, left: side, right }, maxZoom: 15 });
    }
    renderCandidate(c);
    api(`/api/candidates/${encodeURIComponent(pin)}/profile`).then((r) => { renderProfile(r, pin); if (detailFor === pin) renderAtlas(r.atlas); })
      .catch((e) => { const el = $('ownOut'); if (el) el.textContent = e.message; });
  }

  const ATLAS_TONE = { permitted: 'pass', conditional: 'review', prohibited: 'fail', unknown: '' };
  const ATLAS_WORD = { permitted: 'Permitted', conditional: 'Conditional', prohibited: 'Not permitted', unknown: 'Not on record' };
  function renderAtlas(a) {
    const el = $('cAtlas'); if (!el || !a) return;
    const read = a.codeReadAt ? `as the atlas read ${esc(a.place)}’s code on ${esc(a.codeReadAt)}` : `as the atlas read ${esc(a.place)}’s code`;
    const code = a.referenceUrl ? ` <a href="${esc(a.referenceUrl)}" target="_blank" rel="noopener">Check the code</a>.` : '';
    const credit = `<p class="muted small" style="margin:6px 0 0">Source: <a href="${esc(a.source)}" target="_blank" rel="noopener">${esc(a.credit)}</a>. Illustrative, not an official reading of the code.</p>`;
    if (!a.match) {
      el.innerHTML = `<div style="margin-top:8px"><span class="lbl">Washington zoning atlas</span><p style="margin:4px 0 0;font-size:13px">The atlas has this parcel in zone <b>${esc(a.zone)}</b>${a.zoneName ? ` (${esc(a.zoneName)})` : ''}, ${read}, but the county records ${a.parcelZone ? `<b>${esc(a.parcelZone)}</b>` : 'no zone'}. The city may have rezoned since, so the atlas’s use list isn’t shown.${code}</p>${credit}</div>`;
      return;
    }
    const uses = a.uses.map((u) => `<div class="bizRow"><span>${esc(u.label)}</span><span class="pill ${ATLAS_TONE[u.verdict] ?? ''}">${u.code === 'LA' ? 'Limited' : ATLAS_WORD[u.verdict]}</span></div>`).join('');
    const num = (v) => Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 });
    const std = a.standards.map((s) => `<dt>${esc(s.label)}</dt><dd>${num(s.value)}${s.unit ? ` ${esc(s.unit)}` : ''}</dd>`).join('');
    el.innerHTML = `<div style="margin-top:8px"><span class="lbl">Washington zoning atlas · Likely</span>
      <p style="margin:4px 0 6px;font-size:13px">Zone ${esc(a.zone)}${a.zoneName ? ` · ${esc(a.zoneName)}` : ''}${a.general ? ` · ${esc(a.general)}` : ''}, ${read}.${code}</p>
      <div class="biz" data-taper="6">${uses}</div>${std ? `<dl>${std}</dl>` : ''}${credit}</div>`;
    window.paydirtTaper?.apply(el);
  }

  // Cited web findings for a parcel (shared with the fit statement); running new research costs credits.
  const webList = (w) => w ? `<ul class="webFindings">${w.findings.map((f) => `<li><span class="lbl">${esc(f.category)}</span><div><p>${esc(f.text)}</p>${f.sources.length ? `<p class="srcs">${f.sources.map((x) => `<span class="src"><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title)}</a></span>`).join('')}</p>` : ''}</div></li>`).join('')}</ul>
      <p class="muted small">Researched ${new Date(w.createdAt).toLocaleDateString()}. Not verified by Paydirt.</p>` : '<span class="muted small">Not researched yet: listings, permits, land-use notices, news and businesses at this site, each with its source.</span>';
  async function paintWeb(c) {
    const pin = c.pin;
    try {
      const r = await api(`/api/candidates/${encodeURIComponent(pin)}/research`);
      if (detailFor !== pin) return;
      $('webOut').innerHTML = webList(r.latest);
      $('cResearchBtn').textContent = `${r.latest ? 'Research again' : 'Research this parcel'} · ${r.credits} credit${r.credits === 1 ? '' : 's'}`;
    } catch (e) { $('webOut').textContent = e.message; }
    $('cResearchBtn').onclick = async () => {
      const btn = $('cResearchBtn'); btn.disabled = true; btn.textContent = 'Searching the web… (up to a minute)';
      try {
        const r = await api(`/api/projects/${project.id}/research/${encodeURIComponent(pin)}`, { method: 'POST' });
        if (detailFor !== pin) return;
        $('webOut').innerHTML = webList({ findings: r.findings, createdAt: r.createdAt });
        $('cResearchMsg').className = 'msg'; $('cResearchMsg').textContent = `${r.balance.toLocaleString()} credits left.`;
        btn.textContent = 'Research again';
      } catch (err) { $('cResearchMsg').className = 'msg err'; $('cResearchMsg').textContent = err.message; btn.textContent = 'Try again'; }
      finally { btn.disabled = false; }
    };
  }

  function renderCandidate(c) {
    const landPerAc = c.land_value && c.acres ? c.land_value / c.acres : null;
    $('detailBody').innerHTML = `
      <h3>${esc(c.address || (c.address_near ? `Near ${c.address_near}` : 'No site address'))}</h3>
      <p class="muted">PIN ${esc(c.pin)} · ${fmt.ac(c.acres)} · ${esc(where(c))} ${scoreChip(c.score)}</p>
      ${c.hiddenBecause.length ? `<p class="warn" data-taper="2">Not in this project's results: ${c.hiddenBecause.map(esc).join('; ')}</p>` : ''}
      <section><h2>From the web <span class="lblish">Unverified</span></h2><div id="webOut" class="muted">Loading…</div>
        <div class="btnRow"><button type="button" id="cResearchBtn">Research this parcel</button><a class="btn paper" href="${esc(webSearchUrl(c))}" target="_blank" rel="noopener">Search Google ↗</a></div><p id="cResearchMsg" class="msg"></p></section>
      <section><h2>Why it scores ${c.score}${unread() ? '*' : ''}</h2>${unread() ? `<p class="muted small">* ${esc(window.paydirtScore.UNREAD_NOTE)}</p>` : ''}${Criteria.checklistHtml(project, c, catalog)}</section>
      <section><h2>On this site</h2>
        <div class="tagRow">${(c.tags ?? []).map((t) => `<span class="pill ${TAG_TONE[t] ?? ''}">${esc(TAG_TEXT[t] ?? t)}</span>`).join('') || '<span class="muted">No site tags.</span>'}</div>
        <dl><dt>Owner type</dt><dd>${esc(OWNER_TEXT[c.owner_type] ?? 'Unknown')}</dd><dt>Building value</dt><dd>${c.impr_value != null && c.acres ? `${fmt.usd(c.impr_value / c.acres)} per acre` : '—'}</dd></dl>
        ${c.businesses.length ? `<div class="biz" data-taper="7"><span class="lbl">Businesses here (${c.businesses.length}, from OpenStreetMap)</span>${c.businesses.map((b) => `<div class="bizRow"><span><b>${esc(b.label)}</b> <span class="muted">${esc(b.kind ?? '')}</span>${b.note ? `<br><span class="muted" style="font-size:12px">${esc(b.note)}</span>` : ''}</span><span class="pill ${b.status === 'closing' ? 'review' : b.status === 'anchor' ? 'fail' : ''}">${b.status === 'anchor' ? 'Anchor' : b.status === 'closing' ? 'Closing' : 'Open'}</span></div>`).join('')}</div>` : '<p class="muted" style="margin:0;font-size:13px">No businesses mapped on this parcel.</p>'}
      </section>
      ${(() => {
        const v = c.zoning_verdict ?? 'unknown', basis = c.zoning_verdict_basis ?? 'unknown';
        const likely = (basis === 'atlas' || basis === 'read') && v !== 'unknown';
        const src = c.zoning_verdict_source;
        const note = c.zoning_verdict_note || (c.zoning ? `Paydirt hasn't read ${titlePlace(c)}'s rules for ${useText(c)} yet.` : 'No zone on record for this site yet.');
        const srcLabel = basis === 'state-law' ? 'Texas Local Government Code ch. 231'
          : basis === 'atlas' ? `${titlePlace(c)} zoning code (via WA Zoning Atlas)`
          : basis === 'read' ? `${titlePlace(c)} zoning code`
          : c.city ? `${where(c)} use table` : c.county_fips === '53009' ? 'Clallam County Code' : 'King County Code Title 21A';
        const srcTail = basis === 'state-law' ? '. Texas counties can\u2019t zone, so land outside city limits has none.'
          : basis === 'atlas' ? '. Illustrative atlas reading; confirm in the current code before relying on it.'
          : basis === 'read' ? '. Read from the code by Paydirt; no person has checked it yet.'
          : '. Confirm with planning before relying on it.';
        return `<section><h2>Zoning for ${esc(useText(c))} <span class="pill ${VERDICT_PILL[v] ?? 'unknown'}">${esc(VERDICT_LABEL[v] ?? v)}${likely ? ' · Likely' : ''}</span></h2>
          <dl><dt>Zone</dt><dd>${basis === 'state-law' ? 'None (outside city limits)' : `${esc(c.zoning || '—')}${c.zone_name && c.zone_name !== c.zoning ? ` · ${esc(c.zone_name)}` : ''}`}</dd></dl>
          <p style="margin:0;font-size:13px" data-taper="3">${esc(note)}</p>
          ${src ? `<p class="muted" style="font-size:12px;margin:0">Source: <a href="${esc(src)}" target="_blank" rel="noopener">${esc(srcLabel)}</a>${srcTail}</p>` : ''}
          ${c.zoningRead ? `<div class="btnRow"><button type="button" id="cZoneReadBtn">Read ${esc(titlePlace(c))}'s zoning rules · ${c.zoningRead.credits} credits</button></div>
            <p class="muted" style="font-size:12px;margin:0">Paydirt reads the code for all ${c.zoningRead.zones} zones here for ${esc(useText(c))}, once. Every site in ${esc(titlePlace(c))} gets its answer, with the code section.</p><p id="cZoneReadMsg" class="msg"></p>` : ''}
          <div id="cAtlas"></div></section>`;
      })()}
      <section><h2>Owner signals</h2>
        <div data-taper="2">${c.signals.map((s) => `<span class="chip">${esc(s)}</span>`).join('') || '<span class="muted">None found.</span>'}</div>
        <dl><dt>Tax bill mailed to</dt><dd>${esc(c.mail_city_state || '—')}</dd>
        ${c.current_use ? `<dt>Tax program</dt><dd>${esc(c.current_use)} (leaving it can trigger back taxes)</dd>` : ''}</dl></section>
      <section><h2>Ownership history</h2><div id="ownOut" class="muted">Loading…</div></section>
      <section><h2>Who's nearby</h2><div id="reachOut" class="muted">Loading…</div></section>
      <section><h2>Land</h2><dl>
        <dt>Current use</dt><dd>${esc(c.present_use || '—')}</dd>
        <dt>Land value</dt><dd>${fmt.usd(c.land_value)}${landPerAc ? ` (${fmt.usd(landPerAc)}/ac)` : ''}</dd>
        <dt>Building value</dt><dd>${fmt.usd(c.impr_value)}</dd></dl>
        <p class="muted" style="font-size:12px;margin:0">County assessed values, not market prices.</p></section>
      <section><h2>Buildable check</h2>
        <p class="muted" style="font-size:12px;margin:0">Slope, wetlands, flood zone and zone code for this site. ${c.checkCredits ?? 1} credit; the result is kept.</p>
        <div id="cEnrichOut"></div>
        <button id="cEnrichBtn" type="button">${c.enrichment ? 'Check again' : 'Check slope, wetlands & flood'} · ${c.checkCredits ?? 1} credit</button><p id="cEnrichMsg" class="msg"></p></section>
      <section><h2>Outreach</h2><div id="cOutreach"></div></section>`;

    window.paydirtTaper.apply($('detailBody'));
    $('detailBarTitle').textContent = `${siteTitle(c)} · ${c.score}`;
    paintSaveButton(Boolean(c.saved));
    if (c.enrichment) showKeyFields(c.enrichment.fields, c.keyFields, c.enrichment.created_at);
    paintWeb(c);
    if ($('cZoneReadBtn')) $('cZoneReadBtn').onclick = async () => {
      const btn = $('cZoneReadBtn'), msg = $('cZoneReadMsg'); btn.disabled = true; btn.textContent = 'Reading the code… (a few minutes)';
      try {
        const r = await api(`/api/projects/${project.id}/zoning/${encodeURIComponent(c.pin)}`, { method: 'POST' });
        await loadCandidates();
        if (detailFor === c.pin) await selectCandidate(c.pin, false);
        if ($('cZoneReadMsg')) $('cZoneReadMsg').textContent = r.already ? 'Already read; nothing charged.' : `${r.zones} zones read, ${r.applied} sites updated. ${r.credits} credits used; ${r.balance.toLocaleString()} left.`;
      } catch (err) { msg.className = 'msg err'; msg.textContent = err.message; btn.disabled = false; btn.textContent = 'Try again'; }
    };
    $('cEnrichBtn').onclick = async () => {
      $('cEnrichBtn').disabled = true; $('cEnrichMsg').className = 'msg'; $('cEnrichMsg').textContent = 'Checking…';
      try {
        const r = await api(`/api/candidates/${encodeURIComponent(c.pin)}/enrich`, { method: 'POST', body: {} });
        $('cEnrichMsg').textContent = `Match: ${r.status}. ${r.credits} credit used; ${Number(r.balance).toLocaleString()} left.${r.samePin === false ? ` Warning: matched a different parcel (${esc(r.matchedParcel)}).` : ''}`;
        showKeyFields(r.fields, c.keyFields);
      } catch (e) { $('cEnrichMsg').className = 'msg err'; $('cEnrichMsg').textContent = e.message; }
      finally { $('cEnrichBtn').disabled = false; }
    };
    // Status, contact and the log. A status change shows on the site's row in the list straight away.
    paydirtOutreach.mount($('cOutreach'), { projectId: project.id, pin: c.pin, api, onChange: (o) => {
      const f = cand.features.find((x) => x.properties.pin === c.pin);
      if (f && f.properties.status !== o.status) { f.properties.status = o.status; renderCandList(); }
    } });
  }

  function showKeyFields(fields, keys, when) {
    const val = (k, f) => {
      const v = f && typeof f === 'object' && 'value' in f ? f.value : f;
      if (v == null) return '—';
      if (typeof v !== 'number') return String(v);
      return /frac/.test(k) ? fmt.pct(v) : v.toFixed(1);
    };
    const rows = Object.entries(keys).filter(([k]) => k in (fields ?? {}));
    $('cEnrichOut').innerHTML = rows.length
      ? `${when ? `<p class="muted" style="font-size:12px;margin:0">Checked ${esc(new Date(when).toLocaleDateString())}</p>` : ''}<dl>${rows.map(([k, l]) => `<dt>${esc(l)}</dt><dd>${esc(val(k, fields[k]))}</dd>`).join('')}</dl>`
      : '<p class="muted" style="font-size:12px">No slope or constraint fields came back for this point.</p>';
  }
})();
