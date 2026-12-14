// The search box: a lookup, not the site list. Suggestions come from /lookup (towns, addresses, parcel numbers and
// company owners in the project's counties); picking one goes to that thing. Typing never changes the list.

import { api, esc, titleCase, fmtPin, toast } from './api.js';
import { state, emit } from './state.js';
import { openDossier } from './dossier.js';
import { flyToBounds, flyToCounty, countiesInView } from './mapView.js';

let seq = 0, timer, items = [], active = -1, last = null;

const els = () => ({
  wrap: document.getElementById('searchWrap'), input: document.getElementById('globalSearch'),
  clear: document.getElementById('searchClear'), kbd: document.getElementById('searchKbd'), pop: document.getElementById('searchPop'),
});

function close() {
  const { pop, input } = els();
  pop.hidden = true; active = -1;
  input.setAttribute('aria-expanded', 'false');
}

function setActive(i) {
  const { pop, input } = els();
  active = items.length ? (i + items.length) % items.length : -1;
  pop.querySelectorAll('[data-i]').forEach((el) => el.classList.toggle('active', Number(el.dataset.i) === active));
  const el = pop.querySelector(`[data-i="${active}"]`);
  el?.scrollIntoView({ block: 'nearest' });
  input.setAttribute('aria-activedescendant', el?.id ?? '');
}

async function addArea(place, wholeCounty, label) {
  try {
    await api(`/api/projects/${state.project.id}/areas`, { method: 'POST', body: { place, wholeCounty } });
    toast(`${label} added to this project`);
    emit('areas:changed');
  } catch (e) { toast(e.message, { err: true }); }
}

function pick(it) {
  if (!it) return;
  const { input } = els();
  if (it.kind === 'parcel') {
    close(); input.blur();
    openDossier(it.pin, { fly: true });
  } else if (it.kind === 'town') {
    close(); input.blur();
    flyToBounds(it.bounds);
  } else if (it.kind === 'owner') {
    close(); input.blur();
    emit('search:owner', it.name);
  }
}

function render(r) {
  const { pop, input } = els();
  last = r; items = [];
  const row = (it, title, sub, extra = '') => {
    const i = items.push(it) - 1;
    return `<div class="search-item" role="option" id="searchOpt${i}" data-i="${i}"><div class="search-item-text"><div class="search-item-title">${title}</div>${sub ? `<div class="search-item-sub">${sub}</div>` : ''}</div>${extra}</div>`;
  };
  const group = (label, rows) => (rows.length ? `<div class="search-group">${label}</div>${rows.join('')}` : '');
  const multiCounty = new Set([...r.parcels, ...r.towns].map((x) => x.county_fips)).size > 1;
  const place = (p) => [p.city ? titleCase(p.city) : p.postal_city ? `Unincorporated · ${titleCase(p.postal_city)}` : 'Unincorporated', multiCounty ? p.county : null].filter(Boolean).join(' · ');

  const towns = r.towns.map((t) => row({ kind: 'town', ...t }, esc(titleCase(t.name)), esc(`${t.county ?? ''} · ${t.sites.toLocaleString()} sites`),
    state.open ? '' : t.inProject ? '<span class="search-item-note">In this project</span>' : `<button type="button" class="link-btn small" data-add-town="${esc(t.name)}" data-county="${esc(t.county ?? '')}">Add to project</button>`));
  const parcels = r.parcels.map((p) => row({ kind: 'parcel', pin: p.pin },
    esc(p.address ? titleCase(p.address) : p.address_near ? `Near ${titleCase(p.address_near)}` : `Parcel ${fmtPin(p.pin)}`),
    esc(`${fmtPin(p.pin)} · ${p.acres == null ? '' : `${Number(p.acres).toFixed(1)} ac · `}${place(p)}`),
    p.excluded ? '<span class="search-item-note">Not in search</span>' : ''));
  const owners = r.owners.map((o) => row({ kind: 'owner', name: o.name }, esc(titleCase(o.name)), esc(`${o.parcels} parcel${o.parcels === 1 ? '' : 's'} · ${Number(o.acres ?? 0).toLocaleString()} ac`)));

  let html = group('Towns', towns) + group('Addresses and parcels', parcels) + group('Owners', owners);
  if (!items.length) {
    html = `<div class="search-empty">No match for “${esc(r.query)}” in ${esc(r.scope)}.</div>`
      + r.elsewhere.map((e) => `<div class="search-else"><span>${e.matches} match${e.matches === 1 ? '' : 'es'} in ${esc(e.county)}</span>${state.open ? `<button type="button" class="link-btn small" data-go-county="${esc(e.county_fips)}">Go to ${esc(e.county.replace(/,.*$/, ''))}</button>` : `<button type="button" class="link-btn small" data-add-county="${esc(e.county)}">Add ${esc(e.county.replace(/,.*$/, ''))} to this project</button>`}</div>`).join('');
  }
  pop.innerHTML = html;
  pop.hidden = false;
  input.setAttribute('aria-expanded', 'true');
  setActive(items.length ? 0 : -1);
}

async function run() {
  const { wrap, input } = els();
  const text = input.value.trim();
  if (!state.project || text.length < 2) { close(); return; }
  const mine = ++seq;
  wrap.classList.add('busy');
  try {
    const q = new URLSearchParams({ q: text });
    if (state.everywhere) q.set('everywhere', 'true');
    // The open map looks in the counties in view (all of them from far out).
    if (state.open) { const cs = countiesInView(); if (cs.length && cs.length < state.openCounties.length) q.set('counties', cs.map((c) => c.fips).join(',')); }
    const r = await api(`/api/projects/${state.project.id}/lookup?${q}`);
    if (mine === seq && document.activeElement === input) render(r);
  } catch (e) {
    if (mine === seq) { els().pop.innerHTML = `<div class="search-empty">${esc(e.message)}</div>`; els().pop.hidden = false; }
  } finally {
    if (mine === seq) wrap.classList.remove('busy');
  }
}

export function clearSearch() {
  const { input, clear, kbd } = els();
  input.value = ''; clear.hidden = true; kbd.hidden = false; seq++;
  close();
}

export function initSearch() {
  const { wrap, input, clear, kbd, pop } = els();
  input.setAttribute('role', 'combobox'); input.setAttribute('aria-controls', 'searchPop'); input.setAttribute('aria-autocomplete', 'list'); input.setAttribute('autocomplete', 'off');
  input.oninput = () => {
    const has = Boolean(input.value.trim());
    clear.hidden = !has; kbd.hidden = has;
    clearTimeout(timer);
    timer = setTimeout(run, 160);
  };
  input.onfocus = () => { if (input.value.trim().length >= 2) (last && last.query === input.value.trim() ? render(last) : run()); };
  input.onkeydown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (pop.hidden) run(); else setActive(active + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(active - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); if (!pop.hidden) pick(items[active]); else run(); }
    else if (e.key === 'Escape') { e.stopPropagation(); if (pop.hidden) input.blur(); else close(); }
  };
  clear.onclick = () => { clearSearch(); input.focus(); };
  // mousedown, so the click lands before the input loses focus.
  pop.onmousedown = (e) => {
    e.preventDefault();
    const town = e.target.closest('[data-add-town]'), county = e.target.closest('[data-add-county]');
    if (town) { close(); addArea(`${titleCase(town.dataset.addTown)}, ${town.dataset.county}`, false, titleCase(town.dataset.addTown)); return; }
    const go = e.target.closest('[data-go-county]');
    if (go) { close(); input.blur(); flyToCounty(go.dataset.goCounty); return; }
    if (county) { close(); addArea(county.dataset.addCounty, true, county.dataset.addCounty.replace(/,.*$/, '')); return; }
    const el = e.target.closest('[data-i]');
    if (el) pick(items[Number(el.dataset.i)]);
  };
  document.addEventListener('mousedown', (e) => { if (!wrap.contains(e.target)) close(); });
}
