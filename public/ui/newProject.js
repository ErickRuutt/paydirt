// "The Sentence" New Project Modal + "In your own words" AI brief + "Build by interview" AI chat.
// Follows docs/icp.md & docs/design-attempts/2026-12-04-new-project-three-attempts.html.

import { api, esc, USES, titleCase, toast } from './api.js';
import { emit } from './state.js';

const INCOMES = [50, 75, 100, 125, 150, 200];
const KINDS = ['residential', 'commercial', 'mixed', 'industrial', 'rural', 'resource'];

export function openNewProjectModal({ mode = 'sentence' } = {}) {
  const dlg = document.getElementById('appModal');
  dlg.className = 'modal';

  if (mode === 'interview') return openInterviewModal(dlg);

  const st = {
    open: 'use',
    use: '', useText: '',
    places: [], min: '', max: '',
    juris: 'any', vacant: false, zoning: 'any', income: null,
    brief: '', name: '',
    extraReqs: [], extraPending: [], unsupported: [],
  };
  let seq = 0;

  const n = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
  const useObj = () => USES.find((u) => u.key === st.use);
  const usePhrase = () => (st.use === 'other' ? st.useText.trim() : useObj()?.phrase) || '';
  const acresText = () => (n(st.min) != null && n(st.max) != null ? `${n(st.min)} to ${n(st.max)}` : n(st.min) != null ? `${n(st.min)}+` : n(st.max) != null ? `up to ${n(st.max)}` : '');
  const whereText = () => st.places.map((p) => p.place ?? p.asked).join(', ');
  const areasPayload = () => st.places.filter((p) => p.fips).map((p) => ({ county_fips: p.fips, place: p.whole ? null : p.place }));

  function buildSpec({ withAreas = false } = {}) {
    const req = [...st.extraReqs];
    const pref = [];
    if (n(st.min) != null || n(st.max) != null) req.push({ field: 'acres', value: [n(st.min), n(st.max)], why: 'Target acreage.' });
    if (st.vacant) req.push({ field: 'vacant', value: true, why: 'Vacant land only.' });
    if (st.juris !== 'any') req.push({ field: 'jurisdiction', value: [st.juris], why: st.juris === 'city' ? 'Inside a city.' : 'Unincorporated county.' });
    if (st.zoning !== 'any') req.push({ field: 'zoning', value: st.zoning === 'outright' ? ['permitted'] : ['permitted', 'conditional', 'unknown'], why: 'Zoning alignment.' });
    if (withAreas && st.places.length) req.push({ field: 'area', value: st.places.map((p) => p.asked), why: 'Search areas.' });

    pref.push({ field: 'zoning', weight: 30, params: {}, why: 'Permitted zoning ranks above conditional and unread.' });
    pref.push({ field: 'vacancy', weight: 20, params: {}, why: 'Vacant land avoids demolition.' });
    const kinds = useObj()?.kinds ?? [];
    if (kinds.length) {
      pref.push({ field: 'zone_kind', weight: 20, params: { points: Object.fromEntries([...KINDS.map((k) => [k, kinds.includes(k) ? 100 : 0]), ['unknown', 50]]) }, why: 'Typical zone class.' });
    }
    if (st.income) pref.push({ field: 'hh200k_10mi', weight: 30, params: { income: st.income }, why: `Households earning $${st.income}k+ nearby.` });

    const uses = st.use === 'other' && st.useText.trim()
      ? [{ use: 'custom', label: st.useText.trim(), role: 'primary' }]
      : st.use && st.use !== 'other' ? [{ use: st.use, role: 'primary' }] : [];
    return { uses, requirements: req, preferences: pref, pending: st.extraPending };
  }

  function paint() {
    const blank = (key, val, hint) => `<button type="button" class="s-blank${val ? '' : ' empty'}${st.open === key ? ' open' : ''}" data-blank="${key}">${esc(val || hint)}</button>`;
    const clauses = [
      `I’m building ${blank('use', usePhrase(), 'what')} in ${blank('where', whereText(), 'any town or county')}`,
      `on ${blank('acres', acresText(), 'any number of')} acres`,
    ];
    if (st.juris !== 'any') clauses.push(blank('juris', st.juris === 'city' ? 'inside a city' : 'on unincorporated land'));
    if (st.vacant) clauses.push(blank('vacant', 'vacant land only'));
    if (st.zoning !== 'any') clauses.push(blank('zoning', st.zoning === 'outright' ? 'where zoning allows it outright' : 'where zoning doesn’t rule it out'));
    if (st.income) clauses.push(blank('income', `near $${st.income}k+ households`));

    const addables = [];
    if (st.use) {
      if (st.juris === 'any') addables.push(['juris', 'city or county land']);
      if (!st.vacant) addables.push(['vacant', 'vacant land only']);
      if (st.zoning === 'any') addables.push(['zoning', 'zoning that allows it']);
      if (!st.income) addables.push(['income', 'household income nearby']);
    }

    let editorHtml = '';
    if (st.open === 'use') {
      editorHtml = `<label class="field">What are you building?
        <select id="npUseSel"><option value="">Choose a project type…</option>
          ${USES.map((u) => `<option value="${u.key}" ${st.use === u.key ? 'selected' : ''}>${esc(u.label)}</option>`).join('')}
          <option value="other" ${st.use === 'other' ? 'selected' : ''}>Something else…</option>
        </select></label>
        ${st.use === 'other' ? `<label class="field">Describe what you’re building<input id="npUseText" value="${esc(st.useText)}" placeholder="e.g. a car wash, agritourism lodge"></label>` : ''}
        <p class="small muted" style="margin:0">${st.use ? (useObj()?.atlas ? 'WA Zoning Atlas and loaded municipal rules will align and rank parcels automatically.' : 'Loaded municipal rules (and unzoned Texas counties) apply automatically; unread towns can be read from any site.') : 'Pick a type to see matching land immediately.'}</p>`;
    } else if (st.open === 'where') {
      editorHtml = `<form id="npPlaceForm" class="btn-row"><input id="npPlaceIn" class="search-input" style="padding-left:12px;flex:1" placeholder="e.g. Kenmore, Denton County, Wake County"><button type="submit" class="btn secondary">Add</button></form>
        ${st.places.length ? `<div style="display:flex;flex-direction:column;gap:6px">${st.places.map((p, i) => `<div style="display:flex;align-items:center;justify-content:space-between;font-size:13px">
          <span><b>${esc(p.place ?? p.asked)}</b> ${p.error ? `<span class="msg err">${esc(p.error)}</span>` : p.stage === 'in_plan' ? `<span class="pill pass">Loaded</span> <span class="muted">${esc(p.county)}, ${esc(p.state)}</span>` : p.stage ? `<span class="pill review">${p.stage === 'ready' ? 'Ready to unlock' : 'On request'}</span> <span class="muted">${esc(p.county)}, ${esc(p.state)}</span>` : '<span class="muted">Checking…</span>'}</span>
          <button type="button" class="link-btn small" data-drop-place="${i}">Remove</button>
        </div>`).join('')}</div>` : '<p class="small muted" style="margin:0">Leave empty to search every loaded county (WA, TX, NC).</p>'}`;
    } else if (st.open === 'acres') {
      editorHtml = `<div class="field-row">
        <label class="field">Min acres<input id="npMin" type="number" min="0.5" step="0.5" value="${esc(st.min)}" placeholder="Any"></label>
        <label class="field">Max acres<input id="npMax" type="number" min="0.5" step="0.5" value="${esc(st.max)}" placeholder="Any"></label>
      </div>`;
    } else if (st.open === 'juris') {
      editorHtml = `<div class="check-grid">
        <label class="check-pill"><input type="radio" name="npJuris" value="city" ${st.juris === 'city' ? 'checked' : ''}> Inside a city only</label>
        <label class="check-pill"><input type="radio" name="npJuris" value="unincorporated" ${st.juris === 'unincorporated' ? 'checked' : ''}> Unincorporated county only</label>
      </div><button type="button" class="link-btn small" data-rm-clause="juris">Remove clause</button>`;
    } else if (st.open === 'vacant') {
      editorHtml = `<p class="small muted" style="margin:0">Hides sites where the assessor records an existing building or non-vacant use.</p><button type="button" class="link-btn small" data-rm-clause="vacant">Remove clause</button>`;
    } else if (st.open === 'zoning') {
      editorHtml = `<div class="check-grid">
        <label class="check-pill"><input type="radio" name="npZone" value="allowed" ${st.zoning === 'allowed' ? 'checked' : ''}> Hide where not allowed (keep unread)</label>
        <label class="check-pill"><input type="radio" name="npZone" value="outright" ${st.zoning === 'outright' ? 'checked' : ''}> Permitted outright only</label>
      </div><button type="button" class="link-btn small" data-rm-clause="zoning">Remove clause</button>`;
    } else if (st.open === 'income') {
      editorHtml = `<label class="field">Favor households within 10 miles earning at least
        <select id="npInc">${INCOMES.map((v) => `<option value="${v}" ${v === st.income ? 'selected' : ''}>$${v}k+</option>`).join('')}</select>
      </label><button type="button" class="link-btn small" data-rm-clause="income">Remove clause</button>`;
    }

    const heard = [...st.extraPending.map((x) => x.value), ...st.unsupported];

    dlg.innerHTML = `<div class="modal-shell">
      <div class="modal-head">
        <h2>What are you building?</h2>
        <button type="button" class="btn ghost sm" id="npClose">✕</button>
      </div>
      <div class="modal-body">
        <p class="sentence">${clauses.join(', ')}.</p>
        ${editorHtml ? `<div class="s-editor">${editorHtml}<div style="display:flex;justify-content:flex-end"><button type="button" class="btn secondary sm" id="npDoneEdit">Done</button></div></div>` : ''}
        ${addables.length ? `<div class="small muted">Add: ${addables.map(([k, lbl]) => `<button type="button" class="link-btn small" data-add-clause="${k}">${esc(lbl)}</button>`).join(' · ')}</div>` : ''}
        ${heard.length ? `<div class="small muted">Not checked yet: ${esc(heard.join('; '))}.</div>` : ''}

        <details id="npBriefDetails" style="border-top:1px solid var(--line);padding-top:12px">
          <summary class="small" style="cursor:pointer;font-weight:600;color:var(--fir)">Or paste a brief in your own words (AI fills this in)…</summary>
          <div style="margin-top:10px;display:flex;flex-direction:column;gap:8px">
            <textarea id="npBriefText" rows="3" style="width:100%;padding:8px 10px;border-radius:6px;border:1px solid var(--line-strong);background:var(--raised)" placeholder="e.g. 5 to 20 acres for a warehouse near Kent or Auburn, ideally vacant and held long-term.">${esc(st.brief)}</textarea>
            <div class="btn-row">
              <button type="button" class="btn secondary sm" id="npDraftBtn">Fill from brief</button>
              <button type="button" class="btn ghost sm" id="npSwitchInterview">Build by interview instead →</button>
              <span id="npDraftMsg" class="small muted"></span>
            </div>
          </div>
        </details>
      </div>
      <div class="modal-foot">
        <div style="min-width:0">
          <div style="font-weight:700;font-size:15px" id="npCountLine">${usePhrase() ? 'Counting matching sites…' : 'Pick what you’re building'}</div>
          <div class="small muted" id="npLargestLine" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap"></div>
        </div>
        <button type="button" class="btn lg" id="npCreateBtn" ${usePhrase() ? '' : 'disabled'}>Create project</button>
      </div>
    </div>`;

    dlg.querySelector('#npClose').onclick = () => dlg.close();
    dlg.querySelectorAll('[data-blank]').forEach((b) => { b.onclick = () => { st.open = st.open === b.dataset.blank ? null : b.dataset.blank; paint(); }; });
    dlg.querySelector('#npDoneEdit')?.addEventListener('click', () => { st.open = null; paint(); });
    dlg.querySelectorAll('[data-add-clause]').forEach((b) => {
      b.onclick = () => {
        const k = b.dataset.addClause;
        if (k === 'juris') st.juris = 'city';
        else if (k === 'vacant') st.vacant = true;
        else if (k === 'zoning') st.zoning = 'allowed';
        else if (k === 'income') st.income = 100;
        st.open = k;
        paint();
      };
    });
    dlg.querySelectorAll('[data-rm-clause]').forEach((b) => {
      b.onclick = () => {
        const k = b.dataset.rmClause;
        if (k === 'juris') st.juris = 'any';
        else if (k === 'vacant') st.vacant = false;
        else if (k === 'zoning') st.zoning = 'any';
        else if (k === 'income') st.income = null;
        st.open = null;
        paint();
      };
    });

    dlg.querySelector('#npUseSel')?.addEventListener('change', (e) => { st.use = e.target.value; if (st.use !== 'other') st.open = 'where'; paint(); });
    dlg.querySelector('#npUseText')?.addEventListener('input', (e) => { st.useText = e.target.value; refreshCount(); dlg.querySelector('#npCreateBtn').disabled = !usePhrase(); });
    dlg.querySelector('#npMin')?.addEventListener('input', (e) => { st.min = e.target.value; refreshCount(); });
    dlg.querySelector('#npMax')?.addEventListener('input', (e) => { st.max = e.target.value; refreshCount(); });
    dlg.querySelectorAll('input[name="npJuris"]').forEach((r) => { r.onchange = () => { st.juris = r.value; paint(); }; });
    dlg.querySelectorAll('input[name="npZone"]').forEach((r) => { r.onchange = () => { st.zoning = r.value; paint(); }; });
    dlg.querySelector('#npInc')?.addEventListener('change', (e) => { st.income = Number(e.target.value); paint(); });
    dlg.querySelectorAll('[data-drop-place]').forEach((b) => { b.onclick = () => { st.places.splice(Number(b.dataset.dropPlace), 1); paint(); }; });

    dlg.querySelector('#npPlaceForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const inp = dlg.querySelector('#npPlaceIn');
      const asked = inp.value.trim();
      if (!asked) return;
      const p = { asked };
      st.places.push(p);
      paint();
      try {
        const q = await api(`/api/areas/quote?${new URLSearchParams({ place: asked, minAcres: n(st.min) ?? '5' })}`);
        const covered = q.stage === 'in_plan' || (q.parcels && q.loaded >= q.parcels * 0.95);
        Object.assign(p, { place: q.place, fips: q.fips, county: q.county, state: q.state, stage: covered ? 'in_plan' : q.stage, whole: /county$/i.test(q.place ?? '') || q.place === q.county });
      } catch (err) { p.error = err.message; }
      paint();
    });

    dlg.querySelector('#npSwitchInterview')?.addEventListener('click', () => openInterviewModal(dlg));
    dlg.querySelector('#npDraftBtn')?.addEventListener('click', async () => {
      st.brief = dlg.querySelector('#npBriefText').value.trim();
      if (st.brief.length < 15) return toast('Write a sentence or two first.', { err: true });
      const msg = dlg.querySelector('#npDraftMsg');
      msg.textContent = 'Reading brief… (~20s)';
      try {
        const d = await api('/api/drafts/from-text', { method: 'POST', body: { text: st.brief } });
        const reqMap = Object.fromEntries(d.spec.requirements.map((r) => [r.field, r.value]));
        st.use = USES.some((u) => u.key === d.use) ? d.use : (d.useText ? 'other' : '');
        st.useText = d.useText ?? '';
        st.min = reqMap.acres?.[0] ?? ''; st.max = reqMap.acres?.[1] ?? '';
        st.vacant = reqMap.vacant === true;
        st.juris = reqMap.jurisdiction?.length === 1 ? reqMap.jurisdiction[0] : 'any';
        const zr = reqMap.zoning ?? reqMap['zoning.sports_facility'];
        st.zoning = !zr ? 'any' : zr.length === 1 ? 'outright' : 'allowed';
        st.name = d.name ?? '';
        st.extraPending = d.spec.pending ?? [];
        st.unsupported = d.unsupported ?? [];
        st.places = [];
        for (const a of reqMap.area ?? []) {
          const p = { asked: a };
          st.places.push(p);
          api(`/api/areas/quote?${new URLSearchParams({ place: a, minAcres: n(st.min) ?? '5' })}`).then((q) => {
            Object.assign(p, { place: q.place, fips: q.fips, county: q.county, state: q.state, stage: q.stage, whole: /county$/i.test(q.place ?? '') || q.place === q.county });
            paint();
          }).catch((e) => { p.error = e.message; paint(); });
        }
        st.open = null;
        paint();
        toast('Brief loaded into the sentence');
      } catch (err) { msg.textContent = err.message; }
    });

    dlg.querySelector('#npCreateBtn').onclick = async () => {
      const btn = dlg.querySelector('#npCreateBtn');
      btn.disabled = true; btn.textContent = 'Creating…';
      try {
        const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
        const autoName = `${cap(usePhrase().replace(/^(a|an) /, ''))}${st.places.length ? ` · ${st.places.slice(0, 2).map((p) => p.place ?? p.asked).join(', ')}` : ''}`;
        const created = await api('/api/projects', {
          method: 'POST',
          body: { name: st.name || autoName, brief: st.brief || `Building ${usePhrase()}.`, spec: buildSpec({ withAreas: true }), source: st.brief ? 'markdown' : 'form' },
        });
        dlg.close();
        toast(`Created “${created.name}”`);
        emit('project:created', created);
      } catch (err) {
        btn.disabled = false; btn.textContent = 'Create project';
        toast(err.message, { err: true });
      }
    };

    refreshCount();
  }

  async function refreshCount() {
    const mine = ++seq;
    const cEl = dlg.querySelector('#npCountLine'), lEl = dlg.querySelector('#npLargestLine');
    if (!usePhrase() || !cEl) return;
    try {
      const a = await api('/api/drafts/advice', { method: 'POST', body: { spec: buildSpec(), areas: areasPayload(), largest: true } });
      if (mine !== seq) return;
      cEl.textContent = `${a.count.toLocaleString()} ${a.count === 1 ? 'site matches' : 'sites match'}`;
      if (lEl) {
        const s = a.largest;
        lEl.textContent = s ? `Largest: ${s.address ? titleCase(s.address) : `Parcel ${s.pin}`} · ${Number(s.acres).toFixed(1)} ac · ${s.zoning || 'No zone'} · ${titleCase(s.city || s.postal_city || 'unincorporated')}` : '';
      }
    } catch { /* ignore transient preview error */ }
  }

  paint();
  if (!dlg.open) dlg.showModal();
}

// Guided AI Interview Modal
function openInterviewModal(dlg) {
  let chat = [];
  let draft = null;

  function paint() {
    const visible = chat.filter((m, i) => !(i === 0 && m.content === 'Hi, I want to set up a land search.'));
    dlg.innerHTML = `<div class="modal-shell">
      <div class="modal-head"><h2>Build project by interview</h2><button type="button" class="btn ghost sm" id="ivClose">✕</button></div>
      <div class="modal-body" id="ivBody">
        <p class="small muted" style="margin:0">Answer one question at a time. Say “that’s all” whenever you want to finish.</p>
        <div style="display:flex;flex-direction:column;gap:8px;max-height:320px;overflow-y:auto" id="ivLog">
          ${visible.map((m) => `<div style="padding:10px 12px;border-radius:8px;max-width:85%;align-self:${m.role === 'user' ? 'flex-end' : 'flex-start'};background:${m.role === 'user' ? 'var(--fir)' : 'var(--fill)'};color:${m.role === 'user' ? 'var(--on-fir)' : 'var(--ink)'};font-size:13.5px">${esc(m.content)}</div>`).join('')}
        </div>
        ${!draft ? `<form id="ivForm" class="btn-row"><input id="ivIn" class="search-input" style="padding-left:12px;flex:1" placeholder="Type your answer…" autocomplete="off"><button type="submit" class="btn" id="ivSend">Send</button></form>`
        : `<div class="callout ok"><b>Draft ready: ${esc(draft.name)}</b><p class="small" style="margin:0">${esc(draft.summary)}</p></div>`}
        <p id="ivMsg" class="msg"></p>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn ghost sm" id="ivBack">← Back to sentence builder</button>
        ${draft ? '<button type="button" class="btn" id="ivCreate">Create project</button>' : '<span></span>'}
      </div>
    </div>`;

    dlg.querySelector('#ivClose').onclick = () => dlg.close();
    dlg.querySelector('#ivBack').onclick = () => openNewProjectModal({ mode: 'sentence' });
    const log = dlg.querySelector('#ivLog');
    if (log) log.scrollTop = log.scrollHeight;

    dlg.querySelector('#ivForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const t = dlg.querySelector('#ivIn').value.trim();
      if (!t) return;
      ask(t);
    });
    dlg.querySelector('#ivCreate')?.addEventListener('click', async () => {
      const created = await api('/api/projects', { method: 'POST', body: { name: draft.name, brief: draft.brief, spec: draft.spec, source: 'interview' } });
      dlg.close();
      toast(`Created “${created.name}”`);
      emit('project:created', created);
    });
  }

  async function ask(text) {
    if (text) chat.push({ role: 'user', content: text });
    paint();
    const msg = dlg.querySelector('#ivMsg');
    if (msg) msg.textContent = 'Thinking…';
    try {
      const r = await api('/api/drafts/interview', { method: 'POST', body: { messages: chat.length ? chat : [{ role: 'user', content: 'Hi, I want to set up a land search.' }] } });
      if (!chat.length) chat.push({ role: 'user', content: 'Hi, I want to set up a land search.' });
      chat.push({ role: 'assistant', content: r.reply });
      if (r.done && r.draft) draft = r.draft;
      paint();
    } catch (err) {
      if (text) chat.pop();
      paint();
      const m2 = dlg.querySelector('#ivMsg');
      if (m2) { m2.className = 'msg err'; m2.textContent = err.message; }
    }
  }

  if (!dlg.open) dlg.showModal();
  ask(null);
}
