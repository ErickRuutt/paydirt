// Centralized reactive state store and hash router for Paydirt 2.0.
// Hash format: #<view>?project=1&pin=...&town=...
// Views: map | table | saved | fit | compare | areas | sentiment | changelog

export const state = {
  view: 'map',
  projectId: null,
  open: false,          // the open map: no project chosen (see ui/main.js enterOpenMap)
  openProjectId: null,  // the working project behind the open map
  openCounties: [],     // every county Paydirt holds: { fips, name, state, sites, center, bounds, outline }
  pin: null,
  townId: null,
  org: null,
  credits: null,
  projects: [],
  project: null,       // full project with spec, chips, areas, history
  catalog: null,       // requirements, preferences, signals, tags, criteria
  candidates: { type: 'FeatureCollection', features: [], total: 0, uncovered: [], subscores: [] },
  ownerFilter: '', // one owner's land, picked from the search box
  everywhere: false,
  showPassed: false,
  selectedPin: null,
  hoveredPin: null,
  layers: {
    satellite: false,
    hillshade: true,
    terrain3d: false,
    affluence: false,
    cityLimits: false,
    uga: false,
  },
  openDrawer: null,    // null | 'filters' | 'layers' | 'dossier'
  dockCollapsed: false,
};

const listeners = new Set();
export const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export function emit(event, payload) {
  for (const fn of listeners) fn(event, payload);
}

export function parseRoute() {
  const raw = location.hash.replace(/^#/, '');
  const [viewPart, queryPart] = raw.split('?');
  const q = new URLSearchParams(queryPart ?? '');
  // Also accept initial URL search params (e.g. from legacy redirect links)
  const sq = new URLSearchParams(location.search);
  const get = (k) => q.get(k) ?? sq.get(k);
  const valid = ['map', 'table', 'saved', 'fit', 'compare', 'areas', 'sentiment', 'changelog'];
  const open = viewPart === 'open';
  const view = valid.includes(viewPart) ? viewPart : 'map';
  const pid = Number(get('project') || get('id')) || null;
  const pin = get('pin') || null;
  const townId = get('town') || null;
  const openNew = viewPart === 'new' || sq.get('new') != null;
  return { view, open, projectId: open ? null : pid, pin, townId, openNew };
}

export function navigate(view, params = {}, { replace = false } = {}) {
  const q = new URLSearchParams();
  const pid = params.projectId !== undefined ? params.projectId : state.projectId;
  // The open map has its own address (#open); its working project is never named in a link.
  const open = view === 'map' && (params.open ?? (state.open && pid === state.openProjectId));
  if (!open && ['map', 'table', 'saved', 'fit', 'compare'].includes(view) && pid) q.set('project', String(pid));
  if (params.pin) q.set('pin', params.pin);
  if (params.townId) q.set('town', params.townId);
  const hash = `#${open ? 'open' : view}${q.toString() ? `?${q.toString()}` : ''}`;
  if (replace) history.replaceState(null, '', hash);
  else if (location.hash !== hash) location.hash = hash;
  else emit('route');
}
