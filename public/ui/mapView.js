// Full-bleed MapLibre GL JS controller + floating quiet 2-line parcel dock.
// Stays mounted across Table/Pipeline switches so WebGL state and camera never reset.

import { api, esc, siteTitle, where, ac, scoreBadge, scoreMapExpr, scoreMapExprPlain, scoreGradientCss, isScoreUnread, STATUS_TEXT, VERDICT_LABEL, basemapStyleUrl, toast, titleCase } from './api.js';
import { state, emit } from './state.js';

let map = null;
let mapReady = null;
let bgLoaded = false;
let overlaysLoaded = false;
let hoveredId = null;
let selectedId = null;

export function initMap() {
  if (map) return mapReady;
  map = new maplibregl.Map({
    container: 'map',
    style: basemapStyleUrl(),
    center: [-122.05, 47.6],
    zoom: 9,
    maxPitch: 72,
    attributionControl: { compact: true },
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-right');

  mapReady = new Promise((resolve) => {
    map.on('load', () => {
      const firstSymbol = map.getStyle().layers.find((l) => l.type === 'symbol')?.id;

      // Satellite & Elevation DEM
      map.addSource('satellite', {
        type: 'raster', tileSize: 256, maxzoom: 19,
        tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
        attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
      });
      map.addSource('dem', {
        type: 'raster-dem', encoding: 'terrarium', tileSize: 256, maxzoom: 15,
        tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
        attribution: 'Elevation: AWS Terrain Tiles (USGS 3DEP)',
      });
      map.addLayer({ id: 'satellite', type: 'raster', source: 'satellite', layout: { visibility: 'none' } }, firstSymbol);
      map.addLayer({ id: 'hillshade', type: 'hillshade', source: 'dem', paint: { 'hillshade-exaggeration': 0.32, 'hillshade-shadow-color': '#3B2416' } }, firstSymbol);

      // Census $200k+ block groups
      map.addSource('blockgroups', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({
        id: 'bg-fill', type: 'fill', source: 'blockgroups', layout: { visibility: 'none' },
        paint: {
          'fill-color': ['case', ['==', ['get', 'share200k'], null], 'rgba(0,0,0,0)',
            ['interpolate', ['linear'], ['get', 'share200k'], 0, '#F1E4BF', 0.25, '#B8902A', 0.5, '#5C3D20']],
          'fill-opacity': 0.52,
        },
      }, firstSymbol);
      map.addLayer({
        id: 'bg-line', type: 'line', source: 'blockgroups', layout: { visibility: 'none' },
        paint: { 'line-color': '#8A6A4A', 'line-width': 0.4, 'line-opacity': 0.5 },
      }, firstSymbol);

      // Mapbox drive-time isochrones
      map.addSource('drive', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      const driveColor = ['case', ['<=', ['get', 'contour'], 20], '#1B4D38', '#B58B24'];
      map.addLayer({ id: 'drive-fill', type: 'fill', source: 'drive', paint: { 'fill-color': driveColor, 'fill-opacity': 0.12 } });
      map.addLayer({ id: 'drive-line', type: 'line', source: 'drive', paint: { 'line-color': driveColor, 'line-width': 2, 'line-dasharray': [2, 1.5] } });

      // Selected parcel polygon boundary
      map.addSource('cand-sel', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({ id: 'cand-sel-fill', type: 'fill', source: 'cand-sel', paint: { 'fill-color': '#D9B24C', 'fill-opacity': 0.2 } });
      map.addLayer({ id: 'cand-sel-line', type: 'line', source: 'cand-sel', paint: { 'line-color': '#D9B24C', 'line-width': 3 } });

      // Candidate parcel points
      map.addSource('cand', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, promoteId: 'pin' });
      map.addLayer({
        id: 'cand-pt', type: 'circle', source: 'cand',
        paint: {
          'circle-color': scoreMapExpr(),
          // A zoom rule has to be the outermost expression, so the selected and hovered sizes sit inside each stop.
          'circle-radius': ['interpolate', ['linear'], ['zoom'],
            8, ['case', ['boolean', ['feature-state', 'sel'], false], 10, ['boolean', ['feature-state', 'hover'], false], 8.5, 4.5],
            13, ['case', ['boolean', ['feature-state', 'sel'], false], 10, ['boolean', ['feature-state', 'hover'], false], 8.5, 7.5]],
          'circle-stroke-color': ['case', ['boolean', ['feature-state', 'sel'], false], '#D9B24C', '#FFFFFF'],
          'circle-stroke-width': ['case', ['boolean', ['feature-state', 'sel'], false], 3, 1.4],
          'circle-opacity': ['case', ['boolean', ['feature-state', 'sel'], false], 1, 0.9],
        },
      });

      map.on('mousemove', 'cand-pt', (e) => {
        map.getCanvas().style.cursor = 'pointer';
        const pin = e.features?.[0]?.id;
        if (pin && pin !== hoveredId) setHoverPin(pin);
      });
      map.on('mouseleave', 'cand-pt', () => {
        map.getCanvas().style.cursor = '';
        setHoverPin(null);
      });
      map.on('click', 'cand-pt', (e) => {
        const pin = e.features?.[0]?.id;
        if (pin) emit('parcel:select', { pin, fly: false });
      });

      resolve();
    });
  });

  bindDockEvents();
  document.getElementById('legendScoreRamp').style.background = scoreGradientCss();
  return mapReady;
}

export function resizeMap() {
  if (map) map.resize();
}

export function setHoverPin(pin) {
  if (hoveredId && map?.getSource('cand')) map.setFeatureState({ source: 'cand', id: hoveredId }, { hover: false });
  hoveredId = pin;
  if (pin && map?.getSource('cand')) map.setFeatureState({ source: 'cand', id: pin }, { hover: true });
}

export function setSelectedPin(pin) {
  if (selectedId && map?.getSource('cand')) map.setFeatureState({ source: 'cand', id: selectedId }, { sel: false });
  selectedId = pin;
  if (pin && map?.getSource('cand')) map.setFeatureState({ source: 'cand', id: pin }, { sel: true });
  // Highlight in dock list
  document.querySelectorAll('.p-row.selected').forEach((el) => el.classList.remove('selected'));
  if (pin) {
    const row = document.querySelector(`.p-row[data-pin="${CSS.escape(pin)}"]`);
    if (row) {
      row.classList.add('selected');
      row.scrollIntoView({ block: 'nearest' });
    }
  } else {
    clearParcelShape();
    setDriveIsochrones(null);
  }
}

export function showParcelShape(geometry, { fly = true } = {}) {
  if (!map || !geometry) return;
  map.getSource('cand-sel')?.setData({ type: 'Feature', geometry, properties: {} });
  if (fly) {
    const b = new maplibregl.LngLatBounds();
    const walk = (c) => (typeof c[0] === 'number' ? b.extend(c) : c.forEach(walk));
    walk(geometry.coordinates);
    if (!b.isEmpty()) {
      const padLeft = state.dockCollapsed ? 40 : 360;
      const padRight = state.openDrawer === 'dossier' ? 500 : 40;
      map.fitBounds(b, { padding: { top: 64, bottom: 64, left: Math.min(padLeft, window.innerWidth * 0.35), right: Math.min(padRight, window.innerWidth * 0.4) }, maxZoom: 16, duration: 450 });
    }
  }
}

// Move the map to a [west, south, east, north] box (a town picked from the search box).
export async function flyToBounds(b) {
  await initMap();
  if (!b || b.some((x) => !Number.isFinite(x))) return;
  map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: { top: 60, bottom: 60, left: state.dockCollapsed ? 40 : 350, right: 40 }, maxZoom: 13, duration: 500 });
}

export function clearParcelShape() {
  map?.getSource('cand-sel')?.setData({ type: 'FeatureCollection', features: [] });
}

export function setDriveIsochrones(geojson) {
  map?.getSource('drive')?.setData(geojson ?? { type: 'FeatureCollection', features: [] });
  const leg = document.getElementById('legendDrive');
  if (leg) leg.hidden = !geojson?.features?.length;
}

export async function renderCandidatesOnMap({ fitBounds = false } = {}) {
  await initMap();
  const fc = state.candidates;
  const unread = isScoreUnread(state.project?.spec);
  map.getSource('cand')?.setData(fc);
  map.setPaintProperty('cand-pt', 'circle-color', unread ? scoreMapExprPlain() : scoreMapExpr());

  const ramp = document.getElementById('legendScoreRamp');
  if (ramp) ramp.style.background = unread ? 'linear-gradient(90deg,#D8CEBC,#3C2D20)' : scoreGradientCss();

  if (fitBounds && fc.features.length) {
    const b = new maplibregl.LngLatBounds();
    for (const f of fc.features.slice(0, 600)) b.extend(f.geometry.coordinates);
    if (!b.isEmpty()) {
      map.fitBounds(b, { padding: { top: 50, bottom: 50, left: state.dockCollapsed ? 40 : 350, right: 40 }, maxZoom: 13, duration: 400 });
    }
  }
  renderDock();
  if (state.selectedPin) setSelectedPin(state.selectedPin);
}

// Apply map layer toggles from state.layers
export async function syncMapLayers() {
  await initMap();
  const L = state.layers;
  map.setLayoutProperty('satellite', 'visibility', L.satellite ? 'visible' : 'none');
  map.setLayoutProperty('hillshade', 'visibility', L.hillshade ? 'visible' : 'none');
  if (L.terrain3d) { map.setTerrain({ source: 'dem', exaggeration: 1.4 }); if (map.getPitch() < 30) map.easeTo({ pitch: 55 }); }
  else { map.setTerrain(null); if (map.getPitch() > 0) map.easeTo({ pitch: 0 }); }

  if (L.affluence && !bgLoaded) {
    try {
      const geo = await api('/api/block-groups');
      map.getSource('blockgroups')?.setData(geo);
      bgLoaded = true;
    } catch { toast('Could not load income overlay.', { err: true }); L.affluence = false; }
  }
  for (const id of ['bg-fill', 'bg-line']) map.setLayoutProperty(id, 'visibility', L.affluence ? 'visible' : 'none');
  document.getElementById('legendAff').hidden = !L.affluence;

  if ((L.cityLimits || L.uga) && !overlaysLoaded) {
    overlaysLoaded = true;
    const before = 'cand-sel-fill';
    map.addSource('cities', { type: 'geojson', data: 'data/city-limits.geojson' });
    map.addSource('uga', { type: 'geojson', data: 'data/urban-growth-area.geojson' });
    map.addLayer({ id: 'city-fill', type: 'fill', source: 'cities', layout: { visibility: 'none' }, paint: { 'fill-color': '#5C3D20', 'fill-opacity': 0.18 } }, before);
    map.addLayer({ id: 'city-line', type: 'line', source: 'cities', layout: { visibility: 'none' }, paint: { 'line-color': '#5C3D20', 'line-width': 1.8 } }, before);
    map.addLayer({ id: 'uga-rural', type: 'fill', source: 'uga', filter: ['==', ['get', 'side'], 'r'], layout: { visibility: 'none' }, paint: { 'fill-color': '#4C9A6E', 'fill-opacity': 0.12 } }, before);
    map.addLayer({ id: 'uga-line', type: 'line', source: 'uga', filter: ['==', ['get', 'side'], 'u'], layout: { visibility: 'none' }, paint: { 'line-color': '#B04127', 'line-width': 2, 'line-dasharray': [3, 2] } }, before);
  }
  for (const id of ['city-fill', 'city-line']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', L.cityLimits ? 'visible' : 'none');
  for (const id of ['uga-rural', 'uga-line']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', L.uga ? 'visible' : 'none');
  document.getElementById('legendCity').hidden = !L.cityLimits;
  document.getElementById('legendUga').hidden = !L.uga;
}

// Quiet 2-line parcel dock: score + title + star on line 1; acres · zone · place + max 1 status/catch on line 2.
export function renderDock() {
  const fc = state.candidates;
  const total = fc.total ?? fc.features.length;
  const shown = fc.features.slice(0, 200);
  const unread = isScoreUnread(state.project?.spec);

  const summary = document.getElementById('dockSummary');
  summary.textContent = total === 0
    ? 'No sites match'
    : total > shown.length
      ? `${total.toLocaleString()} sites · top ${shown.length}`
      : `${total.toLocaleString()} ${total === 1 ? 'site' : 'sites'} match`;
  document.getElementById('dockRestoreLabel').textContent = `Show ${total.toLocaleString()} sites`;

  const noticeEl = document.getElementById('dockNotice');
  if (fc.uncovered?.length) {
    noticeEl.hidden = false;
    noticeEl.innerHTML = `<span>${esc(fc.uncovered[0].note)}</span><button type="button" class="link-btn" id="dockUnlockBtn">Areas</button>`;
    noticeEl.querySelector('#dockUnlockBtn').onclick = () => emit('areas:dialog');
  } else if (state.ownerFilter) {
    noticeEl.hidden = false;
    noticeEl.innerHTML = `<span>Land owned by ${esc(titleCase(state.ownerFilter))}${state.everywhere || !state.project?.areas?.some((a) => a.county_fips) ? '' : ' in this project’s counties'}</span><button type="button" class="link-btn" id="dockClearSearch">Clear</button>`;
    noticeEl.querySelector('#dockClearSearch').onclick = () => emit('search:clear');
  } else {
    noticeEl.hidden = true;
  }

  const list = document.getElementById('dockList');
  if (!shown.length) {
    list.innerHTML = `<li style="padding:20px 12px;text-align:center" class="muted small">
      No parcels fit your current filters.${state.project?.areas?.length && !state.everywhere ? '<br><button type="button" class="link-btn" id="dockEverywhere" style="margin-top:8px">Search all loaded counties</button>' : ''}
    </li>`;
    list.querySelector('#dockEverywhere')?.addEventListener('click', () => emit('search:everywhere'));
    return;
  }

  list.innerHTML = shown.map((f) => {
    const p = f.properties;
    const isSel = p.pin === state.selectedPin;
    // At most one trailing word: catch wins over status, status wins over likely verdict.
    let flag = '';
    if (p.hiddenBecause?.length) flag = '<span class="p-row-flag fail">Outside filter</span>';
    else if (p.zoning_verdict === 'prohibited') flag = '<span class="p-row-flag fail">Not allowed</span>';
    else if (p.status && p.status !== 'new') flag = `<span class="p-row-flag gold">${esc(STATUS_TEXT[p.status] ?? p.status)}</span>`;
    else if (p.zoning_verdict === 'permitted') flag = `<span class="p-row-flag pass">${p.zoning_verdict_basis === 'atlas' || p.zoning_verdict_basis === 'read' ? 'Likely OK' : 'Permitted'}</span>`;
    else if (p.zoning_verdict === 'conditional') flag = '<span class="p-row-flag">Conditional</span>';

    const meta = [ac(p.acres), p.zoning || null, where(p)].filter(Boolean).join(' · ');
    return `<li class="p-row${isSel ? ' selected' : ''}" data-pin="${esc(p.pin)}">
      <div class="p-row-score">${scoreBadge(p.score, { unread })}</div>
      <div class="p-row-title">${esc(siteTitle(p))}</div>
      <button type="button" class="p-row-star${p.saved ? ' saved' : ''}" data-star="${esc(p.pin)}" title="${p.saved ? 'Remove from saved' : 'Save site (S)'}" aria-pressed="${Boolean(p.saved)}">${p.saved ? '★' : '☆'}</button>
      <div class="p-row-meta"><span class="p-row-meta-text">${esc(meta)}</span>${flag}</div>
    </li>`;
  }).join('');
}

function bindDockEvents() {
  const dock = document.getElementById('parcelDock');
  const restore = document.getElementById('dockRestoreBtn');
  document.getElementById('dockCollapseBtn').onclick = () => {
    state.dockCollapsed = true;
    dock.classList.add('collapsed');
    restore.hidden = false;
  };
  restore.onclick = () => {
    state.dockCollapsed = false;
    dock.classList.remove('collapsed');
    restore.hidden = true;
  };

  const list = document.getElementById('dockList');
  list.addEventListener('mouseover', (e) => {
    const row = e.target.closest('.p-row');
    if (row) setHoverPin(row.dataset.pin);
  });
  list.addEventListener('mouseleave', () => setHoverPin(null));
  list.addEventListener('click', (e) => {
    const star = e.target.closest('[data-star]');
    if (star) { e.stopPropagation(); emit('parcel:toggleSave', { pin: star.dataset.star }); return; }
    const row = e.target.closest('.p-row');
    if (row) emit('parcel:select', { pin: row.dataset.pin, fly: true });
  });
}

// Step to next/previous parcel with J/K or Up/Down arrows
export function stepParcel(delta) {
  const feats = state.candidates.features.slice(0, 200);
  if (!feats.length) return;
  const idx = feats.findIndex((f) => f.properties.pin === state.selectedPin);
  const nextIdx = idx < 0 ? 0 : Math.max(0, Math.min(feats.length - 1, idx + delta));
  emit('parcel:select', { pin: feats[nextIdx].properties.pin, fly: true });
}
