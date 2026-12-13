// Grouped, searchable floating Filters drawer, Layers drawer, and Topbar active chip strip.
// Matches docs/plans/2026-12-09-map-screen-design-spec.md & docs/frontend-redesign.md.

import { api, esc, TAG_LABELS, VERDICT_LABEL, toast } from './api.js';
import { state, emit } from './state.js';

const IMPORTANCE = [['little', 'A little'], ['some', 'Some'], ['lot', 'A lot']];
const INCOMES = [50, 75, 100, 125, 150, 200];

// Grouped filter definitions — every filter maps cleanly to existing spec fields!
const FILTER_GROUPS = [
  {
    id: 'size-place', title: 'Size & place',
    items: [
      { key: 'size', name: 'Parcel size (acres)', desc: 'Require a min/max acreage, or rank a target range higher.' },
      { key: 'juris', name: 'City or unincorporated', desc: 'Limit search to inside city limits or unincorporated county land.' },
    ],
  },
  {
    id: 'zoning', title: 'Zoning',
    items: [
      { key: 'zoning', name: 'Zoning allows your use', desc: 'Filter or rank by permitted, conditional, or unread zoning rules & WA atlas.' },
      { key: 'zonekind', name: 'Kind of zone', desc: 'Broad zone class (residential, commercial, mixed, industrial, rural, resource).' },
    ],
  },
  {
    id: 'land', title: 'Land & what’s on site',
    items: [
      { key: 'vacant', name: 'Vacant land only', desc: 'Hide parcels with buildings or rank vacant / lightly built sites higher.' },
      { key: 'business', name: 'Exclude operating businesses', desc: 'Penalize or hide sites with active businesses or anchor tenants.' },
      { key: 'price', name: 'Assessed land value per acre', desc: 'Cap or rank by county assessed land value per acre.' },
    ],
  },
  {
    id: 'owner', title: 'Owner & off-market signals',
    items: [
      { key: 'sell', name: 'Likely to sell', desc: 'Long holds (20–30+ yrs), inherited land, trusts, out-of-state or absentee owners.' },
    ],
  },
  {
    id: 'people', title: 'People nearby',
    items: [
      { key: 'families', name: 'Household income within 10 mi', desc: 'Filter or rank by households earning $50k+ to $200k+ nearby.' },
    ],
  },
];

// Helpers to read active criteria from a spec
const findReq = (spec, f) => (spec?.requirements ?? []).find((r) => r.field === f || (f === 'zoning' && r.field === 'zoning.sports_facility'));
const findPref = (spec, f) => (spec?.preferences ?? []).find((p) => p.field === f || (f === 'zoning' && p.field === 'zoning.sports_facility'));

export function renderChipStrip() {
  const p = state.project;
  const spec = p?.spec ?? { requirements: [], preferences: [] };

  // Areas button label
  const areaNames = (p?.areas ?? []).map((a) => a.place ? a.place : (a.county_name ?? a.county_fips));
  const areaBtn = document.getElementById('areasBtnLabel');
  if (areaBtn) {
    areaBtn.textContent = !areaNames.length
      ? 'All loaded areas'
      : areaNames.length <= 2 ? areaNames.join(', ') : `${areaNames.slice(0, 2).join(', ')} +${areaNames.length - 2}`;
  }

  // Active filter chips
  const chips = [];
  const acresR = findReq(spec, 'acres'), acresP = findPref(spec, 'acres');
  if (acresR || acresP) {
    const v = acresR?.value;
    const lbl = v ? `${v[0] ?? '0'}–${v[1] ?? '∞'} ac` : `Best ${acresP.params?.min ?? 13}–${acresP.params?.max ?? 40} ac`;
    chips.push({ key: 'size', kind: acresR ? 'must' : 'nice', label: lbl, field: 'acres' });
  }
  const jurR = findReq(spec, 'jurisdiction');
  if (jurR?.value?.length === 1) {
    chips.push({ key: 'juris', kind: 'must', label: jurR.value[0] === 'city' ? 'Inside a city' : 'Unincorporated', field: 'jurisdiction' });
  }
  const zR = findReq(spec, 'zoning'), zP = findPref(spec, 'zoning');
  if (zR || zP) {
    const lbl = zR
      ? `Zoning: ${zR.value.length === 1 && zR.value[0] === 'permitted' ? 'Permitted only' : zR.value.map((v) => VERDICT_LABEL[v] ?? v).join(', ')}`
      : 'Zoning ranked';
    chips.push({ key: 'zoning', kind: zR ? 'must' : 'nice', label: lbl, field: 'zoning' });
  }
  const zkR = findReq(spec, 'zone_kind'), zkP = findPref(spec, 'zone_kind');
  if (zkR || zkP) {
    const kinds = zkR ? zkR.value : Object.entries(zkP.params?.points ?? {}).filter(([k, v]) => k !== 'unknown' && v > 0).map(([k]) => k);
    if (kinds.length) chips.push({ key: 'zonekind', kind: zkR ? 'must' : 'nice', label: `Zone: ${kinds.slice(0, 2).join(', ')}${kinds.length > 2 ? ` +${kinds.length - 2}` : ''}`, field: 'zone_kind' });
  }
  const vacR = findReq(spec, 'vacant'), vacP = findPref(spec, 'vacancy');
  if (vacR || vacP) {
    chips.push({ key: 'vacant', kind: vacR ? 'must' : 'nice', label: vacR ? 'Vacant only' : 'Prefer vacant', field: 'vacant' });
  }
  const tagExR = findReq(spec, 'tags_exclude'), bizP = findPref(spec, 'business_on_site');
  if (tagExR || bizP) {
    chips.push({ key: 'business', kind: tagExR ? 'must' : 'nice', label: tagExR ? 'No active business' : 'Penalize operating biz', field: 'business_on_site' });
  }
  const sellR = findReq(spec, 'owner_signals'), sellP = findPref(spec, 'owner_signals');
  if (sellR || sellP) {
    chips.push({ key: 'sell', kind: sellR ? 'must' : 'nice', label: sellR ? `Seller signals (${sellR.value.length})` : 'Likely to sell', field: 'owner_signals' });
  }
  const hhR = findReq(spec, 'hh200k_10mi'), hhP = findPref(spec, 'hh200k_10mi');
  if (hhR || hhP) {
    const inc = hhP?.params?.income ?? 200;
    chips.push({ key: 'families', kind: hhR ? 'must' : 'nice', label: hhR ? `${Number(hhR.value).toLocaleString()}+ $200k+ HH` : `$${inc}k+ households`, field: 'hh200k_10mi' });
  }
  const prR = findReq(spec, 'land_value_per_acre'), prP = findPref(spec, 'land_value_per_acre');
  if (prR || prP) {
    chips.push({ key: 'price', kind: prR ? 'must' : 'nice', label: prR ? `≤ $${Number(prR.value).toLocaleString()}/ac` : 'Lower $/ac', field: 'land_value_per_acre' });
  }

  const badge = document.getElementById('filterCount');
  badge.hidden = chips.length === 0;
  badge.textContent = String(chips.length);

  const box = document.getElementById('activeFilterChips');
  box.innerHTML = chips.map((c) => `
    <span class="active-chip ${c.kind}">
      <button type="button" class="active-chip-label" data-open-filter="${c.key}">${esc(c.label)}</button>
      <button type="button" class="active-chip-x" data-clear-filter="${c.key}" title="Remove filter">×</button>
    </span>`).join('');

  box.querySelectorAll('[data-open-filter]').forEach((b) => {
    b.onclick = () => openFiltersDrawer(b.dataset.openFilter);
  });
  box.querySelectorAll('[data-clear-filter]').forEach((b) => {
    b.onclick = () => clearSingleFilter(b.dataset.clearFilter);
  });

  // Active layer chips
  const layerChips = [];
  if (state.layers.satellite) layerChips.push(['satellite', 'Satellite']);
  if (state.layers.terrain3d) layerChips.push(['terrain3d', '3D terrain']);
  if (state.layers.affluence) layerChips.push(['affluence', '$200k+ households']);
  if (state.layers.cityLimits) layerChips.push(['cityLimits', 'City limits']);
  if (state.layers.uga) layerChips.push(['uga', 'Urban growth line']);
  if (state.showPassed) layerChips.push(['showPassed', 'Showing passed']);

  const lbox = document.getElementById('activeLayerChips');
  lbox.innerHTML = layerChips.map(([k, lbl]) => `
    <span class="active-chip layer">
      <button type="button" class="active-chip-label" data-open-layers>${esc(lbl)}</button>
      <button type="button" class="active-chip-x" data-clear-layer="${k}" title="Turn off layer">×</button>
    </span>`).join('');
  lbox.querySelectorAll('[data-open-layers]').forEach((b) => { b.onclick = () => openLayersDrawer(); });
  lbox.querySelectorAll('[data-clear-layer]').forEach((b) => {
    b.onclick = () => {
      const k = b.dataset.clearLayer;
      if (k === 'showPassed') { state.showPassed = false; emit('candidates:reload'); }
      else { state.layers[k] = false; emit('layers:changed'); }
      renderChipStrip();
    };
  });
}

// Clear a single filter cleanly and save the project
async function clearSingleFilter(key) {
  if (!state.project) return;
  const draft = structuredClone(state.project.spec);
  const drop = (fields) => {
    draft.requirements = draft.requirements.filter((r) => !fields.includes(r.field));
    draft.preferences = draft.preferences.filter((p) => !fields.includes(p.field));
  };
  const map = {
    size: ['acres'], juris: ['jurisdiction'], zoning: ['zoning', 'zoning.sports_facility'],
    zonekind: ['zone_kind'], vacant: ['vacant', 'vacancy'], business: ['tags_exclude', 'business_on_site'],
    sell: ['owner_signals'], families: ['hh200k_10mi'], price: ['land_value_per_acre'],
  };
  drop(map[key] ?? []);
  await saveSpec(draft, `Cleared ${key} filter`);
}

async function saveSpec(nextSpec, changeNote) {
  try {
    const saved = await api(`/api/projects/${state.project.id}`, {
      method: 'PUT',
      body: { spec: nextSpec, baseVersion: state.project.spec_version, changeNote, source: 'chip' },
    });
    state.project = saved;
    emit('project:updated');
    toast('Filters updated');
  } catch (err) {
    if (err.status === 409 && err.body?.project) {
      state.project = err.body.project;
      emit('project:updated');
      toast('Project was updated elsewhere — reloaded latest version.', { err: true });
    } else {
      toast(err.message, { err: true });
    }
  }
}

// ============================== Grouped Searchable Filters Drawer ==============================
export function openFiltersDrawer(focusKey = null) {
  if (!state.project) return;
  emit('drawer:open', 'filters');
  const drawer = document.getElementById('filtersDrawer');
  let draft = structuredClone(state.project.spec);
  let search = '';
  let previewSeq = 0;

  const isOn = (k) => {
    switch (k) {
      case 'size': return Boolean(findReq(draft, 'acres') || findPref(draft, 'acres'));
      case 'juris': return Boolean(findReq(draft, 'jurisdiction'));
      case 'zoning': return Boolean(findReq(draft, 'zoning') || findPref(draft, 'zoning'));
      case 'zonekind': return Boolean(findReq(draft, 'zone_kind') || findPref(draft, 'zone_kind'));
      case 'vacant': return Boolean(findReq(draft, 'vacant') || findPref(draft, 'vacancy'));
      case 'business': return Boolean(findReq(draft, 'tags_exclude') || findPref(draft, 'business_on_site'));
      case 'sell': return Boolean(findReq(draft, 'owner_signals') || findPref(draft, 'owner_signals'));
      case 'families': return Boolean(findReq(draft, 'hh200k_10mi') || findPref(draft, 'hh200k_10mi'));
      case 'price': return Boolean(findReq(draft, 'land_value_per_acre') || findPref(draft, 'land_value_per_acre'));
    }
    return false;
  };

  function toggleFilter(k, on) {
    const drop = (fields) => {
      draft.requirements = draft.requirements.filter((r) => !fields.includes(r.field));
      draft.preferences = draft.preferences.filter((p) => !fields.includes(p.field));
    };
    if (!on) {
      const m = { size: ['acres'], juris: ['jurisdiction'], zoning: ['zoning', 'zoning.sports_facility'], zonekind: ['zone_kind'], vacant: ['vacant', 'vacancy'], business: ['tags_exclude', 'business_on_site'], sell: ['owner_signals'], families: ['hh200k_10mi'], price: ['land_value_per_acre'] };
      drop(m[k] ?? []);
    } else {
      switch (k) {
        case 'size': draft.requirements.push({ field: 'acres', value: [5, 80], why: '' }); break;
        case 'juris': draft.requirements.push({ field: 'jurisdiction', value: ['city'], why: '' }); break;
        case 'zoning':
          draft.requirements.push({ field: 'zoning', value: ['permitted', 'conditional', 'unknown'], why: '' });
          draft.preferences.push({ field: 'zoning', weight: 25, params: {}, why: '' });
          break;
        case 'zonekind': draft.preferences.push({ field: 'zone_kind', weight: 25, params: { points: { residential: 0, commercial: 100, mixed: 100, industrial: 0, rural: 0, resource: 0, unknown: 50 } }, why: '' }); break;
        case 'vacant': draft.preferences.push({ field: 'vacancy', weight: 20, params: {}, why: '' }); break;
        case 'business': draft.preferences.push({ field: 'business_on_site', weight: 15, params: { cap: 40 }, why: '' }); break;
        case 'sell': draft.preferences.push({ field: 'owner_signals', weight: 25, params: {}, why: '' }); break;
        case 'families': draft.preferences.push({ field: 'hh200k_10mi', weight: 25, params: { income: 150 }, why: '' }); break;
        case 'price': draft.requirements.push({ field: 'land_value_per_acre', value: 300000, why: '' }); break;
      }
    }
    paint();
    refreshPreview();
  }

  function controlsHtml(k) {
    const signals = state.catalog?.signals ?? {};
    const zoneKinds = state.catalog?.criteria?.zoneKinds ?? {};
    switch (k) {
      case 'size': {
        const r = findReq(draft, 'acres'), p = findPref(draft, 'acres');
        return `<div class="field-row">
          <label class="field">Min acres<input type="number" step="0.5" min="0" data-act="size-min" value="${r?.value?.[0] ?? ''}" placeholder="Any"></label>
          <label class="field">Max acres<input type="number" step="0.5" min="0" data-act="size-max" value="${r?.value?.[1] ?? ''}" placeholder="Any"></label>
        </div>
        <label class="check-pill"><input type="checkbox" data-act="size-nice" ${p ? 'checked' : ''}> Also rank a target range higher</label>`;
      }
      case 'juris': {
        const r = findReq(draft, 'jurisdiction');
        const cur = r?.value?.[0] ?? 'city';
        return `<div class="check-grid">
          <label class="check-pill"><input type="radio" name="fJuris" value="city" ${cur === 'city' ? 'checked' : ''}> Inside a city only</label>
          <label class="check-pill"><input type="radio" name="fJuris" value="unincorporated" ${cur === 'unincorporated' ? 'checked' : ''}> Unincorporated county only</label>
        </div>`;
      }
      case 'zoning': {
        const r = findReq(draft, 'zoning'), p = findPref(draft, 'zoning');
        const vals = r?.value ?? ['permitted', 'conditional', 'unknown'];
        return `<div class="check-grid">
          ${[['permitted', 'Permitted'], ['conditional', 'Conditional'], ['unknown', 'Not read yet']].map(([v, l]) =>
            `<label class="check-pill"><input type="checkbox" data-act="zoning-v" value="${v}" ${vals.includes(v) ? 'checked' : ''}> ${l}</label>`).join('')}
        </div>
        <label class="check-pill"><input type="checkbox" data-act="zoning-rank" ${p ? 'checked' : ''}> Rank permitted above conditional &amp; unknown</label>`;
      }
      case 'zonekind': {
        const r = findReq(draft, 'zone_kind'), p = findPref(draft, 'zone_kind');
        const active = r ? r.value : Object.entries(p?.params?.points ?? {}).filter(([kk, vv]) => kk !== 'unknown' && vv > 0).map(([kk]) => kk);
        return `<div class="check-grid">
          ${Object.entries(zoneKinds).map(([kk, ll]) =>
            `<label class="check-pill"><input type="checkbox" data-act="zk-v" value="${kk}" ${active.includes(kk) ? 'checked' : ''}> ${esc(ll)}</label>`).join('')}
        </div>
        <label class="check-pill"><input type="checkbox" data-act="zk-must" ${r ? 'checked' : ''}> Hide other kinds (Must filter)</label>`;
      }
      case 'vacant': {
        const r = findReq(draft, 'vacant');
        return `<div class="check-grid">
          <label class="check-pill"><input type="radio" name="fVac" value="nice" ${!r ? 'checked' : ''}> Prefer vacant (rank higher)</label>
          <label class="check-pill"><input type="radio" name="fVac" value="must" ${r ? 'checked' : ''}> Vacant land only (hide built)</label>
        </div>`;
      }
      case 'business': {
        const r = findReq(draft, 'tags_exclude');
        return `<div class="check-grid">
          <label class="check-pill"><input type="radio" name="fBiz" value="nice" ${!r ? 'checked' : ''}> Penalize active businesses (cap score)</label>
          <label class="check-pill"><input type="radio" name="fBiz" value="must" ${r ? 'checked' : ''}> Hide operating businesses completely</label>
        </div>`;
      }
      case 'sell': {
        const r = findReq(draft, 'owner_signals');
        const sel = r?.value ?? [];
        return `<label class="check-pill"><input type="checkbox" data-act="sell-must" ${r ? 'checked' : ''}> Require at least one checked signal (hide others)</label>
        ${r ? `<div class="check-grid">${Object.entries(signals).map(([sk, sl]) =>
          `<label class="check-pill"><input type="checkbox" data-act="sell-sig" value="${sk}" ${sel.includes(sk) ? 'checked' : ''}> ${esc(sl)}</label>`).join('')}</div>` : '<span class="muted small">Ranking by long holds, inherited land, trusts &amp; absentee owners.</span>'}`;
      }
      case 'families': {
        const p = findPref(draft, 'hh200k_10mi');
        const inc = p?.params?.income ?? 200;
        return `<label class="field">Household income threshold (within 10 mi)
          <select data-act="hh-inc">${INCOMES.map((v) => `<option value="${v}" ${v === inc ? 'selected' : ''}>$${v}k+ households</option>`).join('')}</select>
        </label>`;
      }
      case 'price': {
        const r = findReq(draft, 'land_value_per_acre');
        return `<label class="field">Max assessed land value per acre ($)
          <input type="number" step="10000" min="0" data-act="price-max" value="${r?.value ?? 300000}">
        </label>`;
      }
    }
    return '';
  }

  function paint() {
    const q = search.trim().toLowerCase();
    const groupsHtml = FILTER_GROUPS.map((g) => {
      const items = g.items.filter((it) => !q || it.name.toLowerCase().includes(q) || it.desc.toLowerCase().includes(q));
      if (!items.length) return '';
      const activeN = items.filter((it) => isOn(it.key)).length;
      return `<details class="flt-group" open>
        <summary><span>${esc(g.title)}</span><span class="small muted">${activeN ? `${activeN} on` : ''}</span></summary>
        ${items.map((it) => {
          const on = isOn(it.key);
          return `<div class="flt-row" data-fkey="${it.key}">
            <div class="flt-row-head">
              <div><div class="flt-row-name">${esc(it.name)}</div><div class="flt-row-desc">${esc(it.desc)}</div></div>
              <label class="switch" aria-label="Toggle ${esc(it.name)}">
                <input type="checkbox" data-toggle="${it.key}" ${on ? 'checked' : ''}>
                <span class="switch-track"></span>
              </label>
            </div>
            ${on ? `<div class="flt-controls">${controlsHtml(it.key)}</div>` : ''}
          </div>`;
        }).join('')}
      </details>`;
    }).join('');

    drawer.innerHTML = `
      <div class="drawer-head">
        <h2>Filters</h2>
        <div class="btn-row">
          <button type="button" class="btn ghost sm" id="fltClearAll">Clear all</button>
          <button type="button" class="btn ghost sm" id="fltClose" title="Close (Esc)">✕</button>
        </div>
      </div>
      <div style="padding:10px 16px;border-bottom:1px solid var(--line);background:var(--sheet)">
        <input type="search" id="fltSearch" class="search-input" style="padding-left:12px" placeholder="Search filters…" value="${esc(search)}">
      </div>
      <div class="drawer-body" id="fltBody">${groupsHtml || '<p class="muted small">No filters match that search.</p>'}</div>
      <div class="drawer-foot">
        <span class="small muted" id="fltPreview">Checking matches…</span>
        <button type="button" class="btn" id="fltApply">Apply filters</button>
      </div>`;

    drawer.querySelector('#fltClose').onclick = () => emit('drawer:close');
    drawer.querySelector('#fltClearAll').onclick = () => { draft.requirements = []; draft.preferences = []; paint(); refreshPreview(); };
    const sIn = drawer.querySelector('#fltSearch');
    sIn.oninput = (e) => { search = e.target.value; paint(); drawer.querySelector('#fltSearch').focus(); };
    drawer.querySelector('#fltApply').onclick = async () => {
      emit('drawer:close');
      await saveSpec(draft, 'Updated filters');
    };

    const body = drawer.querySelector('#fltBody');
    body.onchange = (e) => {
      const t = e.target;
      if (t.dataset.toggle) return toggleFilter(t.dataset.toggle, t.checked);

      // Value handlers
      if (t.dataset.act === 'size-min' || t.dataset.act === 'size-max') {
        const lo = body.querySelector('[data-act="size-min"]').value;
        const hi = body.querySelector('[data-act="size-max"]').value;
        draft.requirements = draft.requirements.filter((r) => r.field !== 'acres');
        if (lo !== '' || hi !== '') draft.requirements.push({ field: 'acres', value: [lo === '' ? null : Number(lo), hi === '' ? null : Number(hi)], why: '' });
      } else if (t.dataset.act === 'size-nice') {
        draft.preferences = draft.preferences.filter((p) => p.field !== 'acres');
        if (t.checked) {
          const r = findReq(draft, 'acres');
          draft.preferences.push({ field: 'acres', weight: 15, params: { min: r?.value?.[0] ?? 10, max: r?.value?.[1] ?? 40 }, why: '' });
        }
      } else if (t.name === 'fJuris') {
        draft.requirements = draft.requirements.filter((r) => r.field !== 'jurisdiction');
        draft.requirements.push({ field: 'jurisdiction', value: [t.value], why: '' });
      } else if (t.dataset.act === 'zoning-v') {
        const vals = [...body.querySelectorAll('[data-act="zoning-v"]:checked')].map((x) => x.value);
        draft.requirements = draft.requirements.filter((r) => r.field !== 'zoning' && r.field !== 'zoning.sports_facility');
        if (vals.length) draft.requirements.push({ field: 'zoning', value: vals, why: '' });
      } else if (t.dataset.act === 'zoning-rank') {
        draft.preferences = draft.preferences.filter((p) => p.field !== 'zoning' && p.field !== 'zoning.sports_facility');
        if (t.checked) draft.preferences.push({ field: 'zoning', weight: 25, params: {}, why: '' });
      } else if (t.dataset.act === 'zk-v' || t.dataset.act === 'zk-must') {
        const vals = [...body.querySelectorAll('[data-act="zk-v"]:checked')].map((x) => x.value);
        const must = body.querySelector('[data-act="zk-must"]').checked;
        draft.requirements = draft.requirements.filter((r) => r.field !== 'zone_kind');
        draft.preferences = draft.preferences.filter((p) => p.field !== 'zone_kind');
        if (vals.length) {
          if (must) draft.requirements.push({ field: 'zone_kind', value: vals, why: '' });
          const allK = Object.keys(state.catalog?.criteria?.zoneKinds ?? {});
          draft.preferences.push({ field: 'zone_kind', weight: 20, params: { points: Object.fromEntries([...allK.map((kk) => [kk, vals.includes(kk) ? 100 : 0]), ['unknown', 50]]) }, why: '' });
        }
      } else if (t.name === 'fVac') {
        draft.requirements = draft.requirements.filter((r) => r.field !== 'vacant');
        draft.preferences = draft.preferences.filter((p) => p.field !== 'vacancy');
        if (t.value === 'must') draft.requirements.push({ field: 'vacant', value: true, why: '' });
        else draft.preferences.push({ field: 'vacancy', weight: 20, params: {}, why: '' });
      } else if (t.name === 'fBiz') {
        draft.requirements = draft.requirements.filter((r) => r.field !== 'tags_exclude');
        draft.preferences = draft.preferences.filter((p) => p.field !== 'business_on_site');
        if (t.value === 'must') draft.requirements.push({ field: 'tags_exclude', value: ['operating-business', 'anchor-tenant'], why: '' });
        else draft.preferences.push({ field: 'business_on_site', weight: 15, params: { cap: 40 }, why: '' });
      } else if (t.dataset.act === 'sell-must' || t.dataset.act === 'sell-sig') {
        const must = body.querySelector('[data-act="sell-must"]').checked;
        draft.requirements = draft.requirements.filter((r) => r.field !== 'owner_signals');
        if (must) {
          const sigs = [...body.querySelectorAll('[data-act="sell-sig"]:checked')].map((x) => x.value);
          draft.requirements.push({ field: 'owner_signals', value: sigs.length ? sigs : ['held_20y', 'held_30y', 'inherited'], why: '' });
        }
        paint();
      } else if (t.dataset.act === 'hh-inc') {
        draft.preferences = draft.preferences.filter((p) => p.field !== 'hh200k_10mi');
        draft.preferences.push({ field: 'hh200k_10mi', weight: 25, params: { income: Number(t.value) }, why: '' });
      } else if (t.dataset.act === 'price-max') {
        draft.requirements = draft.requirements.filter((r) => r.field !== 'land_value_per_acre');
        if (t.value) draft.requirements.push({ field: 'land_value_per_acre', value: Number(t.value), why: '' });
      }
      refreshPreview();
    };
  }

  async function refreshPreview() {
    const seq = ++previewSeq;
    const el = drawer.querySelector('#fltPreview');
    const btn = drawer.querySelector('#fltApply');
    if (el) el.textContent = 'Counting…';
    try {
      const r = await api(`/api/projects/${state.project.id}/preview`, { method: 'POST', body: { spec: draft, hidePassed: !state.showPassed } });
      if (seq !== previewSeq) return;
      if (el) el.textContent = `${r.count.toLocaleString()} ${r.count === 1 ? 'site' : 'sites'} fit`;
      if (btn) btn.textContent = `Show ${r.count.toLocaleString()} sites`;
    } catch {
      if (seq === previewSeq && el) el.textContent = '';
    }
  }

  paint();
  refreshPreview();
  if (focusKey) {
    const row = drawer.querySelector(`[data-fkey="${focusKey}"]`);
    row?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

// ============================== Floating Layers Drawer ==============================
const LAYER_GROUPS = [
  {
    title: 'Base map & terrain',
    items: [
      { key: 'satellite', name: 'Satellite imagery', desc: 'Esri World Imagery aerial view.' },
      { key: 'hillshade', name: 'Terrain hillshade', desc: 'Subtle elevation shading to read slopes at a glance.' },
      { key: 'terrain3d', name: '3D terrain', desc: 'Tilt the map to inspect hills, valleys and grades.' },
    ],
  },
  {
    title: 'Boundaries & people',
    items: [
      { key: 'affluence', name: '$200k+ households', desc: 'Shade Census block groups by share of $200k+ households.' },
      { key: 'cityLimits', name: 'City limits (King County)', desc: 'Highlight incorporated cities vs unincorporated county.' },
      { key: 'uga', name: 'Urban growth line (King County)', desc: 'Mark the rural/urban growth boundary.' },
    ],
  },
  {
    title: 'Sites',
    items: [
      { key: 'showPassed', name: 'Show passed sites', desc: 'Include parcels you marked as Passed on the map and list.' },
    ],
  },
];

export function openLayersDrawer() {
  emit('drawer:open', 'layers');
  const drawer = document.getElementById('layersDrawer');
  const isOn = (k) => (k === 'showPassed' ? state.showPassed : Boolean(state.layers[k]));

  drawer.innerHTML = `
    <div class="drawer-head">
      <h2>Map layers</h2>
      <button type="button" class="btn ghost sm" id="lyrClose" title="Close (Esc)">✕</button>
    </div>
    <div class="drawer-body">
      ${LAYER_GROUPS.map((g) => `<details class="flt-group" open>
        <summary><span>${esc(g.title)}</span></summary>
        ${g.items.map((it) => `<div class="flt-row">
          <div class="flt-row-head">
            <div><div class="flt-row-name">${esc(it.name)}</div><div class="flt-row-desc">${esc(it.desc)}</div></div>
            <label class="switch" aria-label="Toggle ${esc(it.name)}">
              <input type="checkbox" data-layer="${it.key}" ${isOn(it.key) ? 'checked' : ''}>
              <span class="switch-track"></span>
            </label>
          </div>
        </div>`).join('')}
      </details>`).join('')}
    </div>`;

  drawer.querySelector('#lyrClose').onclick = () => emit('drawer:close');
  drawer.onchange = (e) => {
    const k = e.target.dataset.layer;
    if (!k) return;
    if (k === 'showPassed') {
      state.showPassed = e.target.checked;
      emit('candidates:reload');
    } else {
      state.layers[k] = e.target.checked;
      emit('layers:changed');
    }
    renderChipStrip();
  };
}
