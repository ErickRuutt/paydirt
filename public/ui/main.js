// Paydirt 2.0 Application Entrypoint & Workspace Orchestrator.

import { api, esc, isDarkTheme, toast } from './api.js';
import { state, subscribe, emit, parseRoute, navigate } from './state.js';
import { initMap, resizeMap, renderCandidatesOnMap, syncMapLayers, setSelectedPin, renderDock, stepParcel, setOpenMap, mapView, countiesInView, OPEN_LIST_ZOOM } from './mapView.js';
import { renderChipStrip, openFiltersDrawer, openLayersDrawer } from './filters.js';
import { openDossier } from './dossier.js';
import { initSearch, clearSearch } from './search.js';
import { renderTableView } from './tableView.js';
import { renderSavedView } from './savedView.js';
import { renderFitView } from './fitView.js';
import { openNewProjectModal } from './newProject.js';
import { renderAreasView, openProjectAreasModal } from './areasView.js';
import { renderSentimentView } from './sentimentView.js';
import { renderChangelogView, openFeedbackModal, openRenameModal, openReviseBriefModal, openHistoryModal, openSaveAsProjectModal } from './modals.js';

let candSeq = 0;
let moveTimer = null;

// ---------- Shell & Theme Controls ----------
function initTheme() {
  const btns = [...document.querySelectorAll('[data-theme-set]')];
  const apply = (mode) => {
    if (mode === 'light' || mode === 'dark') document.documentElement.dataset.theme = mode;
    else delete document.documentElement.dataset.theme;
    for (const b of btns) b.setAttribute('aria-pressed', String(b.dataset.themeSet === (mode || 'system')));
    try { if (mode === 'light' || mode === 'dark') localStorage.setItem('paydirt.theme', mode); else localStorage.removeItem('paydirt.theme'); } catch { /* ignore */ }
  };
  let saved = null;
  try { saved = localStorage.getItem('paydirt.theme'); } catch { /* ignore */ }
  apply(saved);
  for (const b of btns) {
    b.onclick = () => {
      const was = isDarkTheme();
      apply(b.dataset.themeSet);
      if (isDarkTheme() !== was) location.reload();
    };
  }
}

function initRail() {
  const app = document.getElementById('app');
  try { if (localStorage.getItem('paydirt.rail') === 'compact') app.classList.add('rail-compact'); } catch { /* ignore */ }
  document.getElementById('railToggle').onclick = () => {
    const compact = app.classList.toggle('rail-compact');
    try { localStorage.setItem('paydirt.rail', compact ? 'compact' : 'wide'); } catch { /* ignore */ }
    setTimeout(resizeMap, 200);
  };

  document.getElementById('newProjBtn').onclick = () => openNewProjectModal();
  document.getElementById('openMapBtn').onclick = () => navigate('map', { open: true });
  document.getElementById('feedbackNavBtn').onclick = () => openFeedbackModal();
  document.querySelectorAll('[data-nav]').forEach((b) => {
    b.onclick = () => navigate(b.dataset.nav);
  });
}

function renderRailProjects() {
  const box = document.getElementById('railProjects');
  document.getElementById('openMapBtn').setAttribute('aria-current', state.open && state.view === 'map' ? 'page' : 'false');
  if (!state.projects.length) {
    box.innerHTML = '<div class="small" style="padding:8px 10px;color:var(--rail-muted)">No projects yet.</div>';
    return;
  }
  box.innerHTML = state.projects.map((p) => {
    const active = !state.open && ['map', 'table', 'saved', 'fit', 'compare'].includes(state.view) && p.id === state.projectId;
    const sub = [p.use?.label, p.saved ? `${p.saved} saved` : null].filter(Boolean).join(' · ');
    return `<button type="button" class="rail-proj${active ? ' active' : ''}" data-pick-proj="${p.id}" title="${esc(p.name)}">
      <span class="rail-proj-dot"></span>
      <span class="rail-proj-text">
        <span class="rail-proj-name">${esc(p.name)}</span>
        <span class="rail-proj-meta">${esc(sub || 'Active project')}</span>
      </span>
    </button>`;
  }).join('');

  box.querySelectorAll('[data-pick-proj]').forEach((b) => {
    b.onclick = () => {
      const pid = Number(b.dataset.pickProj);
      const nextView = ['map', 'table', 'saved'].includes(state.view) ? state.view : 'map';
      navigate(nextView, { projectId: pid, open: false });
    };
  });
}

// ---------- Drawers ----------
function closeDrawers() {
  state.openDrawer = null;
  document.getElementById('drawerScrim').hidden = true;
  document.getElementById('filtersDrawer').hidden = true;
  document.getElementById('layersDrawer').hidden = true;
  document.getElementById('dossierDrawer').hidden = true;
  if (state.selectedPin) {
    state.selectedPin = null;
    setSelectedPin(null);
    if (state.open && state.view === 'map' && state.project) loadCandidates(); // the open map's list catches up with the view
  }
}

function openDrawer(which) {
  state.openDrawer = which;
  document.getElementById('filtersDrawer').hidden = which !== 'filters';
  document.getElementById('layersDrawer').hidden = which !== 'layers';
  document.getElementById('dossierDrawer').hidden = which !== 'dossier';
  // Scrim only for left drawers; right Site Dossier leaves the map clickable!
  document.getElementById('drawerScrim').hidden = which === 'dossier' || !which;
}

// ---------- Data Loading ----------
async function loadWorkspaceMeta() {
  const [home, projData] = await Promise.all([api('/api/home'), api('/api/projects')]);
  state.org = home.org;
  state.credits = home.credits;
  state.projects = projData.projects ?? [];
  state.catalog = projData.catalog ?? null;
  document.getElementById('railOrg').textContent = [home.org?.name, home.credits != null ? `${home.credits} cr` : ''].filter(Boolean).join(' · ');
  renderRailProjects();
}

async function selectProject(projectId, { reloadCandidates = true } = {}) {
  const targetId = projectId || state.projectId || state.projects[0]?.id;
  if (!targetId) {
    state.projectId = null;
    state.project = null;
    return;
  }
  const changed = state.project?.id !== targetId;
  state.projectId = targetId;
  try { localStorage.setItem('paydirt.project', String(targetId)); } catch { /* ignore */ }

  if (changed || !state.project) {
    state.project = await api(`/api/projects/${targetId}`);
    state.everywhere = false;
    state.ownerFilter = '';
    clearSearch(); // a lookup belongs to the project it was typed in
  }
  paintTopbar();
  renderRailProjects();
  if (reloadCandidates) await loadCandidates({ fitBounds: changed });
}

async function loadCandidates({ fitBounds = false } = {}) {
  if (!state.project) return;
  const seq = ++candSeq;
  const q = new URLSearchParams();
  if (state.ownerFilter) q.set('owner', state.ownerFilter);
  if (state.everywhere) q.set('everywhere', 'true');
  if (!state.showPassed) q.set('hidePassed', 'true');
  if (state.open) {
    // The open map lists the land in view. Far out there is no list, only the counties Paydirt holds.
    const v = mapView();
    if (!v || v.zoom < OPEN_LIST_ZOOM) {
      state.candidates = { type: 'FeatureCollection', features: [], total: 0, uncovered: [], subscores: [], overview: true };
      renderCandidatesOnMap();
      return;
    }
    q.set('bbox', v.bbox.map((x) => x.toFixed(5)).join(','));
    q.set('limit', '300');
    if (!state.project.use?.key) q.set('order', 'acres'); // nothing to rank by yet: largest first
  }
  try {
    const fc = await api(`/api/projects/${state.project.id}/candidates?${q.toString()}`);
    if (seq !== candSeq) return;
    state.candidates = fc;
    document.getElementById('tabCountTable').textContent = fc.total ? String(fc.total) : '';
    renderCandidatesOnMap({ fitBounds });
    if (state.view === 'table') renderTableView(document.getElementById('pageViewport'));
  } catch (err) {
    if (seq === candSeq) toast(err.message, { err: true });
  }
}

function paintTopbar() {
  const p = state.project;
  const isProjView = ['map', 'table', 'saved'].includes(state.view);
  document.getElementById('projectBar').hidden = !isProjView || !p;
  if (!p) return;

  document.getElementById('topProjName').textContent = state.open ? 'Open map' : p.name;
  document.getElementById('projectBar').classList.toggle('open-mode', state.open);
  paintOpenControls();
  const useTag = document.getElementById('topProjUse');
  const useMeta = state.open ? null : state.projects.find((x) => x.id === p.id)?.use;
  if (useMeta?.label && useMeta.label !== 'your use') {
    useTag.hidden = false;
    useTag.textContent = useMeta.label;
  } else {
    useTag.hidden = true;
  }

  document.getElementById('verLabel').textContent = `v${p.spec_version}`;
  document.getElementById('undoBtn').disabled = !(p.history?.length > 1);
  const savedCount = state.projects.find((x) => x.id === p.id)?.saved ?? 0;
  document.getElementById('tabCountSaved').textContent = savedCount ? String(savedCount) : '';

  document.querySelectorAll('[data-mode]').forEach((b) => {
    b.setAttribute('aria-selected', String(b.dataset.mode === state.view));
  });
  document.getElementById('chipStrip').hidden = state.view === 'saved';
  document.getElementById('searchWrap').hidden = state.view === 'saved';
  renderChipStrip();
}

// The open map's own controls: what you are building (switches scoring on) and Save as project.
function paintOpenControls() {
  const sel = document.getElementById('openUseSelect'), save = document.getElementById('saveAsProjectBtn');
  sel.hidden = save.hidden = !state.open;
  if (!state.open) return;
  const spec = state.project.spec;
  const uses = state.catalog?.criteria?.uses ?? [];
  const cur = spec.uses?.[0]?.use ?? '';
  sel.innerHTML = `<option value="">What are you building?</option>${uses.map((u) => `<option value="${esc(u.key)}"${u.key === cur ? ' selected' : ''}>${esc(u.label)}</option>`).join('')}`;
  sel.classList.toggle('active', Boolean(cur));
  // Something to save once the looking has narrowed: a use, a filter, or a saved site.
  save.disabled = !(spec.uses?.length || spec.requirements?.length || spec.preferences?.length);
  save.title = save.disabled ? 'Pick what you are building or set a filter first' : 'Keep these filters as a project';
}

// Picking a use gives the list something to score against: zoning for that use, vacancy and the kind of zone,
// the same starting weights a new project gets. Clearing it takes those back out.
async function setOpenUse(key) {
  const spec = structuredClone(state.project.spec);
  const use = (state.catalog?.criteria?.uses ?? []).find((u) => u.key === key);
  const starter = ['zoning', 'vacancy', 'zone_kind'];
  spec.uses = use ? [{ use: use.key, role: 'primary' }] : [];
  spec.preferences = (spec.preferences ?? []).filter((x) => !starter.includes(x.field) || (use && x.field !== 'zone_kind'));
  if (use) {
    const has = (f) => spec.preferences.some((x) => x.field === f);
    if (!has('zoning')) spec.preferences.push({ field: 'zoning', weight: 30, params: {}, why: 'Permitted zoning ranks above conditional and unread.' });
    if (!has('vacancy')) spec.preferences.push({ field: 'vacancy', weight: 20, params: {}, why: 'Vacant land avoids demolition.' });
    const kinds = use.kinds ?? [], all = state.catalog?.criteria?.zoneKinds ?? {};
    const names = (Array.isArray(all) ? all.map((k) => (typeof k === 'string' ? k : k.key)) : Object.keys(all)).filter((k) => k !== 'unknown');
    if (kinds.length && names.length) spec.preferences.push({ field: 'zone_kind', weight: 20, params: { points: Object.fromEntries([...names.map((k) => [k, kinds.includes(k) ? 100 : 0]), ['unknown', 50]]) }, why: 'Typical zone class.' });
  }
  try {
    state.project = await api(`/api/projects/${state.project.id}`, { method: 'PUT', body: { spec, baseVersion: state.project.spec_version, changeNote: use ? `Building: ${use.label}` : 'Use cleared', source: 'chip' } });
    emit('project:updated');
  } catch (err) { toast(err.message, { err: true }); paintOpenControls(); }
}

async function enterOpenMap(r) {
  const entering = !state.open || !state.project?.open_map;
  const mapVp = document.getElementById('mapViewport'), pageVp = document.getElementById('pageViewport');
  if (entering) {
    const o = await api('/api/open');
    state.open = true;
    state.openProjectId = o.project.id;
    state.openCounties = o.counties;
    state.project = o.project;
    state.projectId = o.project.id;
    state.everywhere = false;
    state.ownerFilter = '';
    clearSearch();
    closeDrawers();
  }
  mapVp.hidden = false;
  pageVp.hidden = true;
  resizeMap();
  paintTopbar();
  renderRailProjects();
  if (entering) await setOpenMap(true, { overview: !r.pin });
  await loadCandidates();
  if (r.pin) {
    state.selectedPin = r.pin;
    setSelectedPin(r.pin);
    openDossier(r.pin, { fly: true });
  }
}
function leaveOpenMap() {
  if (!state.open) return;
  state.open = false;
  state.project = null; // the working project is not one to show as a project
  state.projectId = null;
  setOpenMap(false);
}

// ---------- Routing ----------
async function handleRoute() {
  const r = parseRoute();
  state.view = r.view;
  state.townId = r.townId;

  // Highlight non-project nav items
  document.querySelectorAll('[data-nav]').forEach((b) => {
    b.setAttribute('aria-current', b.dataset.nav === r.view ? 'page' : 'false');
  });

  if (r.openNew) openNewProjectModal();

  const mapVp = document.getElementById('mapViewport');
  const pageVp = document.getElementById('pageViewport');

  if (r.open) return enterOpenMap(r);

  if (['map', 'table', 'saved'].includes(r.view)) {
    leaveOpenMap();
    if (!state.projects.length) {
      document.getElementById('projectBar').hidden = true;
      mapVp.hidden = true;
      pageVp.hidden = false;
      pageVp.innerHTML = `<div class="view-inner narrow"><div class="empty-box" style="margin-top:40px">
        <b>Welcome to Paydirt</b>
        <p class="muted">Tell Paydirt what you’re building to rank parcels across every loaded county.</p>
        <button type="button" class="btn lg" id="welcomeNewBtn">Start your first project</button>
        <p><button type="button" class="link-btn" id="welcomeOpenBtn">Or look around the open map first</button></p>
      </div></div>`;
      pageVp.querySelector('#welcomeNewBtn').onclick = () => openNewProjectModal();
      pageVp.querySelector('#welcomeOpenBtn').onclick = () => navigate('map', { open: true });
      return;
    }

    let pid = r.projectId || state.projectId;
    if (!pid) {
      try { pid = Number(localStorage.getItem('paydirt.project')) || null; } catch { /* ignore */ }
    }
    if (!state.projects.some((x) => x.id === pid)) pid = state.projects[0].id;

    await selectProject(pid, { reloadCandidates: r.view !== 'saved' || !state.candidates.features.length });

    if (r.view === 'map') {
      mapVp.hidden = false;
      pageVp.hidden = true;
      resizeMap();
      if (r.pin) {
        state.selectedPin = r.pin;
        setSelectedPin(r.pin);
        openDossier(r.pin, { fly: true });
      }
    } else if (r.view === 'table') {
      mapVp.hidden = true;
      pageVp.hidden = false;
      renderTableView(pageVp);
    } else if (r.view === 'saved') {
      mapVp.hidden = true;
      pageVp.hidden = false;
      renderSavedView(pageVp);
    }
    return;
  }

  // Non-project or document views
  closeDrawers();
  document.getElementById('projectBar').hidden = true;
  mapVp.hidden = true;
  pageVp.hidden = false;
  renderRailProjects();

  if (r.view === 'fit') return renderFitView(pageVp, { projectId: r.projectId, pin: r.pin, compare: false });
  if (r.view === 'compare') return renderFitView(pageVp, { projectId: r.projectId, compare: true });
  if (r.view === 'areas') return renderAreasView(pageVp);
  if (r.view === 'sentiment') return renderSentimentView(pageVp, r.townId);
  if (r.view === 'changelog') return renderChangelogView(pageVp);
}

// ---------- Topbar, Events & Keyboard Shortcuts ----------
function bindTopbar() {
  document.querySelectorAll('[data-mode]').forEach((b) => {
    b.onclick = () => navigate(b.dataset.mode, { projectId: state.projectId });
  });

  // Project dropdown menu
  const menuBtn = document.getElementById('projMenuBtn');
  const menu = document.getElementById('projMenu');
  menuBtn.onclick = (e) => {
    e.stopPropagation();
    const open = menu.hidden;
    menu.hidden = !open;
    menuBtn.setAttribute('aria-expanded', String(open));
  };
  document.addEventListener('click', () => { menu.hidden = true; menuBtn.setAttribute('aria-expanded', 'false'); });
  menu.onclick = async (e) => {
    const b = e.target.closest('[data-proj-act]');
    if (!b) return;
    menu.hidden = true;
    const act = b.dataset.projAct;
    if (act === 'rename') openRenameModal();
    else if (act === 'areas') openProjectAreasModal();
    else if (act === 'revise') openReviseBriefModal();
    else if (act === 'interview') openNewProjectModal({ mode: 'interview' });
    else if (act === 'history') openHistoryModal();
    else if (act === 'archive') {
      if (!confirm(`Archive “${state.project.name}”? Its data stays in the database, but it will leave your active list.`)) return;
      await api(`/api/projects/${state.project.id}`, { method: 'DELETE' });
      toast('Project archived');
      await loadWorkspaceMeta();
      state.project = null;
      state.projectId = state.projects[0]?.id ?? null;
      navigate('map', { projectId: state.projectId });
    }
  };

  // Search box: a lookup with suggestions (ui/search.js). Typing never changes the site list.
  initSearch();

  // Filter / Areas / Layers / Undo / History triggers
  document.getElementById('openFiltersBtn').onclick = () => openFiltersDrawer();
  document.getElementById('openAreasBtn').onclick = () => openProjectAreasModal();
  document.getElementById('openLayersBtn').onclick = () => openLayersDrawer();
  document.getElementById('openUseSelect').onchange = (e) => setOpenUse(e.target.value);
  document.getElementById('saveAsProjectBtn').onclick = () => openSaveAsProjectModal(countiesInView());
  document.getElementById('histBtn').onclick = () => openHistoryModal();
  document.getElementById('undoBtn').onclick = async () => {
    const prev = state.project?.history?.[1];
    if (!prev) return;
    state.project = await api(`/api/projects/${state.project.id}`, {
      method: 'PUT', body: { spec: prev.spec, baseVersion: state.project.spec_version, changeNote: `Undo to v${prev.version}`, source: 'undo' },
    });
    emit('project:updated');
    toast(`Reverted to v${prev.version}`);
  };
  document.getElementById('drawerScrim').onclick = closeDrawers;
  // The drawers are positioned against the stage, which includes the top bar: tell them how tall the bar is now.
  const bar = document.getElementById('projectBar');
  const setBarHeight = () => bar.parentElement.style.setProperty('--topbar-h', `${bar.hidden ? 0 : bar.offsetHeight}px`);
  new ResizeObserver(setBarHeight).observe(bar);
  new MutationObserver(setBarHeight).observe(bar, { attributes: true, attributeFilter: ['hidden'] });
  setBarHeight();
}

function bindEvents() {
  subscribe(async (ev, payload) => {
    if (ev === 'drawer:open') openDrawer(payload);
    else if (ev === 'drawer:close') closeDrawers();
    else if (ev === 'layers:changed') syncMapLayers();
    else if (ev === 'map:moved') {
      // The open map's list follows the map.
      // It holds still while a parcel is open, so opening one (which moves the map) doesn't reshuffle the list.
      if (!state.open || state.view !== 'map' || state.selectedPin) return;
      clearTimeout(moveTimer);
      moveTimer = setTimeout(() => loadCandidates(), 220);
    } else if (ev === 'open:saved') {
      // The open map's working project became a real one.
      await loadWorkspaceMeta();
      state.open = false;
      state.project = null;
      setOpenMap(false);
      navigate('map', { projectId: payload.id, open: false });
    }
    else if (ev === 'areas:dialog') openProjectAreasModal();
    else if (ev === 'search:clear') {
      clearSearch();
      state.ownerFilter = '';
      loadCandidates();
    } else if (ev === 'search:owner') {
      // One owner's land, picked from the search suggestions, across the project's counties.
      state.ownerFilter = payload;
      if (state.view !== 'map' && state.view !== 'table') navigate('map', { projectId: state.projectId });
      loadCandidates({ fitBounds: true });
    } else if (ev === 'areas:changed') {
      state.project = await api(`/api/projects/${state.project.id}`);
      paintTopbar();
      loadCandidates();
    } else if (ev === 'search:everywhere') {
      state.everywhere = true;
      loadCandidates({ fitBounds: true });
      toast('Searching all loaded counties');
    } else if (ev === 'candidates:reload') {
      await loadCandidates();
    } else if (ev === 'project:reload') {
      state.project = await api(`/api/projects/${state.project.id}`);
      paintTopbar();
      await loadCandidates({ fitBounds: true });
    } else if (ev === 'project:updated') {
      await loadWorkspaceMeta();
      paintTopbar();
      await loadCandidates();
    } else if (ev === 'project:created') {
      await loadWorkspaceMeta();
      state.project = null;
      navigate('map', { projectId: payload.id, open: false });
    } else if (ev === 'parcel:select') {
      state.selectedPin = payload.pin;
      setSelectedPin(payload.pin);
      openDossier(payload.pin, { fly: payload.fly });
    } else if (ev === 'parcel:toggleSave') {
      const feat = state.candidates.features.find((f) => f.properties.pin === payload.pin);
      const next = !(feat?.properties.saved);
      try {
        await api(`/api/projects/${state.project.id}/saved/${encodeURIComponent(payload.pin)}`, { method: 'PUT', body: { saved: next } });
        if (feat) feat.properties.saved = next;
        renderDock();
        if (state.view === 'table') renderTableView(document.getElementById('pageViewport'));
        loadWorkspaceMeta().then(paintTopbar);
        toast(next ? 'Saved to project' : 'Removed from saved');
      } catch (err) { toast(err.message, { err: true }); }
    } else if (ev === 'parcel:mutated') {
      const feat = state.candidates.features.find((f) => f.properties.pin === payload.pin);
      if (feat) {
        if (payload.saved !== undefined) feat.properties.saved = payload.saved;
        if (payload.status !== undefined) feat.properties.status = payload.status;
      }
      renderDock();
      if (state.view === 'table') renderTableView(document.getElementById('pageViewport'));
      loadWorkspaceMeta().then(paintTopbar);
    } else if (ev === 'route') {
      handleRoute();
    }
  });

  // Desktop keyboard shortcuts (ignored while typing in an input/textarea/select)
  document.addEventListener('keydown', (e) => {
    const typing = e.target.matches('input, textarea, select, [contenteditable]');
    if (e.key === 'Escape') {
      if (state.openDrawer) closeDrawers();
      return;
    }
    if (typing || document.getElementById('appModal').open) return;
    if (e.key === '/' && ['map', 'table'].includes(state.view)) {
      e.preventDefault();
      document.getElementById('globalSearch').focus();
    } else if ((e.key === 'j' || e.key === 'ArrowDown') && state.view === 'map') {
      e.preventDefault();
      stepParcel(1);
    } else if ((e.key === 'k' || e.key === 'ArrowUp') && state.view === 'map') {
      e.preventDefault();
      stepParcel(-1);
    } else if (e.key === 's' && state.selectedPin) {
      e.preventDefault();
      emit('parcel:toggleSave', { pin: state.selectedPin });
    }
  });
}

// ---------- Boot ----------
initTheme();
initRail();
bindTopbar();
bindEvents();

window.addEventListener('hashchange', handleRoute);

(async () => {
  await window.paydirtAuth.ready;
  await initMap();
  await loadWorkspaceMeta();
  await handleRoute();
})();
