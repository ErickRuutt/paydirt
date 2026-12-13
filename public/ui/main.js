// Paydirt 2.0 Application Entrypoint & Workspace Orchestrator.

import { api, esc, isDarkTheme, toast } from './api.js';
import { state, subscribe, emit, parseRoute, navigate } from './state.js';
import { initMap, resizeMap, renderCandidatesOnMap, syncMapLayers, setSelectedPin, renderDock, stepParcel } from './mapView.js';
import { renderChipStrip, openFiltersDrawer, openLayersDrawer } from './filters.js';
import { openDossier } from './dossier.js';
import { renderTableView } from './tableView.js';
import { renderSavedView } from './savedView.js';
import { renderFitView } from './fitView.js';
import { openNewProjectModal } from './newProject.js';
import { renderAreasView, openProjectAreasModal } from './areasView.js';
import { renderSentimentView } from './sentimentView.js';
import { renderChangelogView, openFeedbackModal, openRenameModal, openReviseBriefModal, openHistoryModal } from './modals.js';

let candSeq = 0;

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
  document.getElementById('feedbackNavBtn').onclick = () => openFeedbackModal();
  document.querySelectorAll('[data-nav]').forEach((b) => {
    b.onclick = () => navigate(b.dataset.nav);
  });
}

function renderRailProjects() {
  const box = document.getElementById('railProjects');
  if (!state.projects.length) {
    box.innerHTML = '<div class="small" style="padding:8px 10px;color:var(--rail-muted)">No projects yet.</div>';
    return;
  }
  box.innerHTML = state.projects.map((p) => {
    const active = ['map', 'table', 'saved', 'fit', 'compare'].includes(state.view) && p.id === state.projectId;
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
      navigate(nextView, { projectId: pid });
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
  }
  paintTopbar();
  renderRailProjects();
  if (reloadCandidates) await loadCandidates({ fitBounds: changed });
}

async function loadCandidates({ fitBounds = false } = {}) {
  if (!state.project) return;
  const seq = ++candSeq;
  const q = new URLSearchParams();
  if (state.searchText) q.set('area', state.searchText);
  if (state.everywhere) q.set('everywhere', 'true');
  if (!state.showPassed) q.set('hidePassed', 'true');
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

  document.getElementById('topProjName').textContent = p.name;
  const useTag = document.getElementById('topProjUse');
  const useMeta = state.projects.find((x) => x.id === p.id)?.use;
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

  if (['map', 'table', 'saved'].includes(r.view)) {
    if (!state.projects.length) {
      document.getElementById('projectBar').hidden = true;
      mapVp.hidden = true;
      pageVp.hidden = false;
      pageVp.innerHTML = `<div class="view-inner narrow"><div class="empty-box" style="margin-top:40px">
        <b>Welcome to Paydirt</b>
        <p class="muted">Tell Paydirt what you’re building to rank parcels across every loaded county.</p>
        <button type="button" class="btn lg" id="welcomeNewBtn">Start your first project</button>
      </div></div>`;
      pageVp.querySelector('#welcomeNewBtn').onclick = () => openNewProjectModal();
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

  // Search box
  const sIn = document.getElementById('globalSearch');
  const sClear = document.getElementById('searchClear');
  const sKbd = document.getElementById('searchKbd');
  let searchTimer;
  sIn.oninput = () => {
    state.searchText = sIn.value.trim();
    sClear.hidden = !state.searchText;
    sKbd.hidden = Boolean(state.searchText);
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => loadCandidates({ fitBounds: Boolean(state.searchText) }), 280);
  };
  sClear.onclick = () => {
    sIn.value = '';
    state.searchText = '';
    sClear.hidden = true;
    sKbd.hidden = false;
    loadCandidates({ fitBounds: false });
  };

  // Filter / Areas / Layers / Undo / History triggers
  document.getElementById('openFiltersBtn').onclick = () => openFiltersDrawer();
  document.getElementById('openAreasBtn').onclick = () => openProjectAreasModal();
  document.getElementById('openLayersBtn').onclick = () => openLayersDrawer();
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
    else if (ev === 'areas:dialog') openProjectAreasModal();
    else if (ev === 'search:clear') {
      document.getElementById('globalSearch').value = '';
      state.searchText = '';
      document.getElementById('searchClear').hidden = true;
      document.getElementById('searchKbd').hidden = false;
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
      navigate('map', { projectId: payload.id });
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
