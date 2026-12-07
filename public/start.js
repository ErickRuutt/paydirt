/* Projects page: start a project. The whole form is one sentence with blanks:
     I'm building [what] in [where], on [how many] acres.
   Click a blank to fill it in. A short "Add" line appends a clause (city or county land, vacant land only,
   household income). "Say it in your own words" fills the same blanks from a description.
   The bottom of the window shows how many loaded sites match and names the largest one. */
(() => {
  const { $, esc, api } = pd;
  const box = $('startBox'); if (!box) return;
  // What can rank sites, and the reason saved with each. Ranking is changed on the map, not here.
  const RANKS = [
    ['vacancy', 'Less to demolish and fewer people to displace.'],
    ['zoning.sports_facility', 'A building permit beats a hearing.'],
    ['zone_kind', 'Residential, business, industrial, rural: the kinds this type of project usually goes in.'],
    ['acres', 'Sites in the size range you set rank above near misses.'],
    ['land_value_per_acre', 'A rough guide to price; it is not an asking price.'],
    ['hh200k_10mi', 'For projects that depend on nearby households with money to spend.'],
    ['owner_signals', 'Long-held, inherited or absentee-owned land. Off-market outreach.'],
  ];
  // What people build. Nothing is picked for you; "sports" is the one use with zoning answers so far.
  const USES = [
    ['multifamily', 'Multifamily housing', 'multifamily housing'],
    ['homes', 'Single-family homes or a subdivision', 'single-family homes'],
    ['hotel', 'Hotel or lodging', 'a hotel'],
    ['retail', 'Retail, a plaza or a shopping center', 'a retail center'],
    ['commercial', 'Office or commercial space', 'commercial space'],
    ['mixed', 'Mixed-use (housing over shops)', 'a mixed-use building'],
    ['industrial', 'Industrial or warehouse', 'a warehouse'],
    ['storage', 'Self-storage', 'self-storage'],
    ['gas', 'Gas station or convenience store', 'a gas station'],
    ['garage', 'Parking garage or lot', 'a parking garage'],
    ['sports', 'Sports facility', 'a sports facility'],
    ['farm', 'Farm or agricultural use', 'a farm'],
    ['other', 'Something else…', ''],
  ];
  const USE_NOTE = {
    sports: 'Paydirt has zoning answers for this use in King County and its larger cities, and can read other places’ codes on request.',
    rest: 'Paydirt will find and rank the land. Zoning answers for this use are not read yet; each site shows its zone so you can check.',
  };
  // Kinds of zone (the same keys as src/zoneKind.js), and the kinds each project type usually goes in.
  const KINDS = ['residential', 'commercial', 'mixed', 'industrial', 'rural', 'resource'];
  const KIND_NAME = { residential: 'Residential', commercial: 'Business or commercial', mixed: 'Mixed use', industrial: 'Industrial', rural: 'Rural', resource: 'Farm, forest or mining' };
  const USE_KINDS = { multifamily: ['residential', 'mixed'], homes: ['residential'], hotel: ['commercial', 'mixed'], retail: ['commercial', 'mixed'], commercial: ['commercial', 'mixed'],
    mixed: ['mixed', 'commercial'], industrial: ['industrial'], storage: ['commercial', 'industrial'], gas: ['commercial'], garage: ['commercial', 'mixed'], farm: ['rural', 'resource'] };
  const INCOMES = [50, 75, 100, 125, 150, 200]; // thousands of dollars: the levels the Census counts allow
  const st = { open: null, extraPending: [], unsupported: [], kinds: new Set(), income: 100, use: '', useText: '', brief: '', places: [], min: '', max: '',
    vacant: false, zoning: 'any', juris: 'any', rank: new Set(['vacancy']), extraReqs: [], extraPrefs: [], name: '' };
  let seq = 0;

  const say = (t, err) => { $('sumMsg').className = err ? 'msg err' : 'msg'; $('sumMsg').textContent = t ?? ''; };
  const n = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
  const useLabel = () => (st.use === 'other' ? st.useText.trim() : USES.find((u) => u[0] === st.use)?.[2]) || '';
  const useNote = () => (!st.use ? '' : st.use === 'sports' ? USE_NOTE.sports : USE_NOTE.rest);
  const areas = () => st.places.filter((p) => p.fips).map((p) => ({ county_fips: p.fips, place: p.whole ? null : p.place }));
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const list = (v) => (Array.isArray(v) ? v : [v]);
  const defaultName = () => `${cap(useLabel().replace(/^(a|an) /, ''))}${st.places.length ? ` · ${st.places.slice(0, 2).map((p) => p.place ?? p.asked).join(', ')}` : ''}`;

  // The sentence as one spec, in the same shape the map's filters save.
  function spec({ withAreas = false } = {}) {
    const req = [...st.extraReqs], pref = [...st.extraPrefs];
    if (n(st.min) != null || n(st.max) != null) req.push({ field: 'acres', value: [n(st.min), n(st.max)], why: 'Size you chose when setting up the project.' });
    if (st.vacant) req.push({ field: 'vacant', value: true, why: 'Vacant land only.' });
    if (st.use === 'sports' && st.zoning !== 'any') req.push({ field: 'zoning.sports_facility', value: st.zoning === 'outright' ? ['permitted'] : ['permitted', 'conditional', 'unknown'], why: st.zoning === 'outright' ? 'Zoning must allow it outright.' : 'Zoning must allow it, or not be ruled out yet.' });
    if (st.juris !== 'any') req.push({ field: 'jurisdiction', value: [st.juris], why: st.juris === 'city' ? 'Inside a city only.' : 'Unincorporated county land only.' });
    if (withAreas && st.places.length) req.push({ field: 'area', value: st.places.map((p) => p.asked), why: 'Places you chose when setting up the project.' });
    const picks = [...st.rank].filter((f) => (f !== 'zoning.sports_facility' || st.use === 'sports') && (f !== 'zone_kind' || (st.use !== 'sports' && st.kinds.size)));
    const kindPoints = () => ({ points: Object.fromEntries([...KINDS.map((k) => [k, st.kinds.has(k) ? 100 : 0]), ['unknown', 50]]) });
    for (const f of picks) pref.push({ field: f, weight: Math.round(100 / picks.length), ...(f === 'acres' && n(st.min) != null ? { params: { min: n(st.min), max: n(st.max) ?? 1000 } } : {}), ...(f === 'hh200k_10mi' ? { params: { income: st.income } } : {}), ...(f === 'zone_kind' ? { params: kindPoints() } : {}), why: RANKS.find((r) => r[0] === f)[1] });
    const pending = [...(st.use && st.use !== 'sports' && useLabel() ? [{ key: 'other_use_zoning', value: `zoning that allows ${useLabel()}` }] : []), ...st.extraPending];
    // The type is saved so Developer Sentiment can pick the reading for it; a typed-in use has no key.
    const uses = st.use && st.use !== 'other' ? { uses: [{ use: st.use === 'sports' ? 'sports_facility' : st.use, role: 'primary' }] } : {};
    return { ...uses, requirements: req, preferences: pref, pending };
  }

  // ---------- The sentence ----------
  // Deal-breakers a description can set that the sentence has no blank for: shown as a clause you can remove.
  const EXTRA_TEXT = {
    hh200k_10mi: (v) => `with at least ${Number(v).toLocaleString()} households earning $200k or more within 10 miles`,
    land_value_per_acre: (v) => `assessed at $${Number(v).toLocaleString()} an acre or less`,
    owner_signals: (v) => `where the owner shows one of: ${list(v).join(', ').replaceAll('_', ' ')}`,
    zone_kind: (v) => `in ${list(v).map((k) => KIND_NAME[k] ?? k).join(' or ').toLowerCase()} zones only`,
    tags_exclude: (v) => `not tagged ${list(v).join(', ').replaceAll('-', ' ')}`,
    tags_include: (v) => `tagged ${list(v).join(', ').replaceAll('-', ' ')}`,
  };
  const acresText = () => (n(st.min) != null && n(st.max) != null ? `${n(st.min)} to ${n(st.max)}` : n(st.min) != null ? `${n(st.min)} or more` : n(st.max) != null ? `up to ${n(st.max)}` : '');
  const whereText = () => st.places.map((p) => `${p.place ?? p.asked}${p.error ? ' (not found)' : ''}`).join(' or ');
  // Clauses after the three blanks. Each is in the sentence only once it has been added.
  const CLAUSES = {
    juris: { add: 'city or county land', on: () => st.juris !== 'any', text: () => (st.juris === 'city' ? 'inside a city' : 'on unincorporated county land'), start: () => { st.juris = 'city'; }, drop: () => { st.juris = 'any'; } },
    vacant: { add: 'vacant land only', on: () => st.vacant, text: () => 'vacant land only', start: () => { st.vacant = true; }, drop: () => { st.vacant = false; } },
    zoning: { add: 'zoning that allows it', only: () => st.use === 'sports', on: () => st.zoning !== 'any', text: () => (st.zoning === 'outright' ? 'where zoning allows it outright' : 'where zoning does not rule it out'), start: () => { st.zoning = 'allowed'; }, drop: () => { st.zoning = 'any'; } },
    income: { add: 'household income nearby', on: () => st.rank.has('hh200k_10mi'), text: () => `favoring households earning $${st.income}k or more nearby`, start: () => { st.rank.add('hh200k_10mi'); }, drop: () => { st.rank.delete('hh200k_10mi'); } },
  };
  const clauseKeys = () => Object.keys(CLAUSES).filter((k) => !CLAUSES[k].only || CLAUSES[k].only());
  const blank = (key, text, hint) => `<button type="button" class="sField${text ? '' : ' empty'}${st.open === key ? ' on' : ''}" data-edit="${key}" aria-expanded="${st.open === key}">${esc(text || hint)}</button>`;
  function sentence() {
    const parts = [`I’m building ${blank('use', useLabel(), 'what')} in ${blank('where', whereText(), 'any town or county')}`, `on ${blank('acres', acresText(), 'any number of')} acres`];
    for (const k of clauseKeys()) if (CLAUSES[k].on()) parts.push(blank(k, CLAUSES[k].text()));
    st.extraReqs.forEach((r, i) => parts.push(blank(`x${i}`, (EXTRA_TEXT[r.field] ?? (() => r.field))(r.value))));
    return `${parts.join(', ')}.`;
  }

  function placeRow(p, i) {
    let state = '<span class="muted">Checking…</span>';
    if (p.error) state = `<span class="msg err">${esc(p.error)}</span>`;
    else if (p.stage === 'in_plan') state = `<span class="pill pass">Loaded</span> <span class="muted">${esc(p.county)}, ${esc(p.state)}</span>`;
    else if (p.stage === 'ready') state = `<span class="pill review">${p.loadedFrom != null ? `Only ${p.loadedFrom}+ acres loaded` : 'Not loaded'}</span> <span class="muted">${esc(p.county)}, ${esc(p.state)}: ${Number(p.parcels).toLocaleString()} parcels of ${p.minAcres}+ acres, ${Number(p.credits).toLocaleString()} credits to unlock. You have ${Number(p.balance).toLocaleString()}. Once the project exists, its list will offer the unlock.</span>`;
    else if (p.stage === 'on_request') state = `<span class="pill">On request</span> <span class="muted">${p.why ? esc(p.why) : `${esc(p.county)}, ${esc(p.state)} can’t be loaded automatically yet.`} Keep it and request it once the project exists.</span>`;
    return `<li><b>${esc(p.place ?? p.asked)}</b> ${state} <button type="button" class="linkBtn" data-drop="${i}">Remove</button></li>`;
  }

  // The control for the blank that is open. One at a time, under the sentence.
  const sel = (name, cur, label, items) => `<select name="${name}" aria-label="${esc(label)}">${items.map(([v, t]) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
  const EDITORS = {
    use: () => `<label>What are you building? <select id="useSel" name="use"><option value="">Choose one…</option>${USES.map(([k, t]) => `<option value="${k}" ${st.use === k ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
      <label id="useTextRow" ${st.use === 'other' ? '' : 'hidden'}>What is it? <input id="useText" type="text" maxlength="120" value="${esc(st.useText)}" placeholder="a car wash"></label>
      <p id="useNote" class="muted">${esc(useNote())}</p>`,
    where: () => `<form id="placeForm" class="wizPlace"><input id="placeIn" type="text" maxlength="120" placeholder="Kenmore, or Pierce County" aria-label="Town or county"><button type="submit" class="secondary" id="placeAdd">Add</button></form>
      <ul id="placeList" class="wizPlaces">${st.places.map(placeRow).join('')}</ul>
      <p class="muted">Add one place or several. Leave it empty to search everywhere that is loaded.</p>`,
    acres: () => `<div class="fPair"><label>At least <input id="minAc" type="number" min="1" step="1" value="${esc(st.min)}" placeholder="Any"></label><label>At most <input id="maxAc" type="number" min="1" step="1" value="${esc(st.max)}" placeholder="Any"></label></div>
      <p class="muted">Acres. Leave either side empty for no limit.</p>`,
    juris: () => `${sel('juris', st.juris, 'City or county land', [['city', 'Inside a city only'], ['unincorporated', 'Unincorporated county land only']])}
      <p class="muted">A city has its own zoning, permits and council. County land often has fewer services.</p>`,
    vacant: () => '<p class="muted">Hides anything the assessor lists with a use or a building.</p>',
    zoning: () => `${sel('zoning', st.zoning, 'Zoning', [['allowed', 'Hide sites where it is not allowed'], ['outright', 'Only where it is allowed outright']])}
      <p class="muted">“Allowed outright” is strict: it also hides every place whose code has not been read.</p>`,
    income: () => `<label for="incomeIn" id="incomeOut">${incomeText()}</label>
      <input id="incomeIn" type="range" min="0" max="${INCOMES.length - 1}" step="1" value="${INCOMES.indexOf(st.income)}" aria-valuetext="$${st.income},000">
      <div class="wizTicks" aria-hidden="true">${INCOMES.map((k) => `<span>$${k}k</span>`).join('')}</div>
      <p class="muted">This ranks sites higher. It never hides one.</p>`,
  };
  const incomeText = () => `Households earning $${st.income.toLocaleString()},000 or more within 10 miles`;
  const isExtra = (key) => /^x\d+$/.test(key ?? '');
  function editor(key) {
    const removable = key in CLAUSES || isExtra(key);
    const body = isExtra(key) ? '<p class="muted">This came from your description.</p>' : EDITORS[key]();
    return `${body}<div class="sEditFoot">${removable ? `<button type="button" class="linkBtn" data-rm="${key}">Remove</button>` : ''}<button type="button" class="secondary" data-done>Done</button></div>`;
  }

  function paintSentence() { $('sent').innerHTML = sentence(); }
  function paint({ focus } = {}) {
    paintSentence();
    $('sEdit').hidden = !st.open;
    $('sEdit').innerHTML = st.open ? editor(st.open) : '';
    const more = st.use ? clauseKeys().filter((k) => !CLAUSES[k].on()) : [];
    $('sAdd').hidden = !more.length;
    $('sAdd').innerHTML = more.length ? `Add: ${more.map((k) => `<button type="button" class="linkBtn" data-add="${k}">${esc(CLAUSES[k].add)}</button>`).join(' · ')}` : '';
    const heard = [...st.extraPending.map((x) => x.value), ...st.unsupported];
    $('heard').hidden = !heard.length;
    $('heard').textContent = heard.length ? `Not checked yet: ${heard.join('; ')}.` : '';
    if (focus === 'editor') $('sEdit').querySelector('input, select')?.focus({ preventScroll: true });
    else if (focus) $('sent').querySelector(`[data-edit="${focus}"]`)?.focus({ preventScroll: true });
    count();
  }

  box.addEventListener('click', (e) => {
    const ed = e.target.closest('[data-edit]');
    if (ed) { st.open = st.open === ed.dataset.edit ? null : ed.dataset.edit; say(''); paint({ focus: st.open ? 'editor' : ed.dataset.edit }); return; }
    if (e.target.closest('[data-done]')) { const was = st.open; st.open = null; paint({ focus: was }); return; }
    const add = e.target.closest('[data-add]');
    if (add) { CLAUSES[add.dataset.add].start(); st.open = add.dataset.add; paint({ focus: 'editor' }); return; }
    const rm = e.target.closest('[data-rm]');
    if (rm) { const k = rm.dataset.rm; if (isExtra(k)) st.extraReqs.splice(Number(k.slice(1)), 1); else CLAUSES[k].drop(); st.open = null; paint(); return; }
    const drop = e.target.closest('[data-drop]');
    if (drop) { st.places.splice(Number(drop.dataset.drop), 1); paint(); }
  });
  box.addEventListener('change', (e) => {
    const t = e.target;
    if (t.name === 'use') {
      st.use = t.value;
      // Start from the kinds of zone this type usually goes in, ranked by default (it never hides a site).
      st.kinds = new Set(USE_KINDS[st.use] ?? []);
      if (st.kinds.size) st.rank.add('zone_kind'); else st.rank.delete('zone_kind');
      if (st.use !== 'sports') st.zoning = 'any';
      say(''); paint();
      if (st.use === 'other') $('useText').focus();
    } else if (t.name === 'juris') { st.juris = t.value; paintSentence(); count(); }
    else if (t.name === 'zoning') { st.zoning = t.value; paintSentence(); count(); }
  });
  box.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'incomeIn') { st.income = INCOMES[Number(t.value)]; $('incomeOut').textContent = incomeText(); t.setAttribute('aria-valuetext', `$${st.income},000`); paintSentence(); }
    else if (t.id === 'useText') { st.useText = t.value; paintSentence(); clearTimeout(paint.t); paint.t = setTimeout(count, 350); }
    else if (t.id === 'minAc' || t.id === 'maxAc') {
      const minChanged = st.min !== $('minAc').value;
      st.min = $('minAc').value; st.max = $('maxAc').value; paintSentence(); clearTimeout(paint.t);
      paint.t = setTimeout(() => { count(); if (minChanged) st.places.filter((p) => !p.error || p.fips).forEach(checkPlace); }, 350);
    }
    else if (t.id === 'startText') st.brief = t.value;
  });
  box.addEventListener('submit', (e) => { if (e.target.id === 'placeForm') { e.preventDefault(); addPlace($('placeIn').value); } });
  // Enter in a field that is not a form finishes the blank, the way Done does.
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('#sEdit input:not(#placeIn)')) { e.preventDefault(); const was = st.open; st.open = null; paint({ focus: was }); } });

  async function addPlace(text) {
    const asked = String(text ?? '').trim(); if (!asked) return;
    if (st.places.some((p) => p.asked.toLowerCase() === asked.toLowerCase())) return;
    const p = { asked }; st.places.push(p);
    paint({ focus: st.open === 'where' ? 'editor' : undefined });
    await checkPlace(p);
  }
  // Is the place loaded for the size in the sentence? Checked again when the size changes.
  async function checkPlace(p) {
    try {
      const q = await api(`/api/areas/quote?${new URLSearchParams({ place: p.asked, minAcres: n(st.min) ?? '10' })}`);
      // Land already loaded is searchable today, whoever unlocked it, but only when it reaches down to this size.
      const covered = q.stage === 'in_plan' || (q.parcels && q.loaded >= q.parcels * 0.95);
      Object.assign(p, { place: q.place, fips: q.fips, county: q.county, state: q.state, stage: covered ? 'in_plan' : q.stage,
        parcels: q.parcels, credits: q.credits, balance: q.balance, minAcres: q.minAcres, loadedFrom: q.loadedFrom, why: q.why ?? null, error: null,
        whole: /county$/i.test(q.place ?? '') || q.place === q.county });
    } catch (err) { p.error = err.message; }
    if (!st.places.includes(p)) return;
    // Refresh what shows the place without touching a box the person may be typing in.
    paintSentence(); if ($('placeList')) $('placeList').innerHTML = st.places.map(placeRow).join(''); count();
  }

  // ---------- In your own words ----------
  $('sayOpen').onclick = () => { $('sayLine').hidden = true; $('sayPane').hidden = false; $('startText').focus(); };
  $('startGo').onclick = fromBrief;
  // A description: Paydirt drafts the answers and loads them into the sentence. Nothing is saved until Create.
  async function fromBrief() {
    st.brief = $('startText').value; // the browser may have restored the box after a reload
    const text = st.brief.trim();
    if (text.length < 20) { say('Say a little more: what it is, how much land, where.', true); return; }
    $('startGo').disabled = true; say('Reading… this takes about 30 seconds.');
    try {
      const d = await api('/api/drafts/from-text', { method: 'POST', body: { text } });
      const reqs = d.spec.requirements, prefs = d.spec.preferences;
      const req = Object.fromEntries(reqs.map((r) => [r.field, r.value]));
      const OWN = ['acres', 'vacant', 'zoning.sports_facility', 'jurisdiction', 'area'];
      st.extraReqs = reqs.filter((r) => !OWN.includes(r.field));
      st.extraPrefs = [];
      st.rank = new Set(prefs.map((p) => p.field).filter((f) => RANKS.some((r) => r[0] === f)));
      const inc = prefs.find((p) => p.field === 'hh200k_10mi')?.params?.income;
      if (INCOMES.includes(inc)) st.income = inc;
      const other = (d.spec.pending ?? []).find((x) => x.key === 'other_use_zoning');
      st.use = d.use === 'sports_facility' ? 'sports' : USES.some((u) => u[0] === d.use) ? d.use : (d.useText || other) ? 'other' : '';
      st.useText = st.use === 'other' ? (d.useText || other.value.replace(/^zoning that allows /i, '')) : '';
      const pts = prefs.find((p) => p.field === 'zone_kind')?.params?.points ?? {};
      const kinds = KINDS.filter((k) => pts[k] > 0);
      st.kinds = new Set(kinds.length ? kinds : USE_KINDS[st.use] ?? []);
      st.min = req.acres?.[0] ?? ''; st.max = req.acres?.[1] ?? '';
      st.vacant = req.vacant === true;
      st.zoning = !req['zoning.sports_facility'] ? 'any' : req['zoning.sports_facility'].length === 1 ? 'outright' : 'allowed';
      st.juris = req.jurisdiction?.length === 1 ? req.jurisdiction[0] : 'any';
      st.name = d.name; st.open = null;
      st.extraPending = (d.spec.pending ?? []).filter((x) => x.key !== 'other_use_zoning');
      st.unsupported = d.unsupported ?? [];
      st.places = [];
      for (const a of req.area ?? []) addPlace(a);
      $('sayPane').hidden = true; $('sayLine').hidden = false;
      paint(); say('');
    } catch (err) { say(`Paydirt couldn't read that. ${err.message}`, true); }
    $('startGo').disabled = false;
  }

  // ---------- The running count, and one real site ----------
  const titleCase = (s) => String(s ?? '').toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
  async function count() {
    const mine = ++seq;
    $('sumCreate').disabled = !useLabel();
    if (!useLabel()) { $('sumCount').textContent = ''; $('sumSub').textContent = 'Pick what you’re building to see sites.'; $('sumTop').textContent = ''; $('sumLoosen').textContent = ''; return; }
    $('sumSub').textContent = $('sumCount').textContent ? $('sumSub').textContent : 'Counting sites…';
    try {
      const a = await api('/api/drafts/advice', { method: 'POST', body: { spec: spec(), areas: areas(), largest: true } });
      if (mine !== seq) return;
      const waiting = st.places.filter((p) => p.stage && p.stage !== 'in_plan').length;
      const notLoaded = waiting ? ` ${waiting} of your places ${waiting === 1 ? 'is' : 'are'} not loaded, so ${waiting === 1 ? 'it adds' : 'they add'} nothing yet.` : '';
      $('sumCount').textContent = a.count.toLocaleString();
      $('sumSub').textContent = `${a.count === 1 ? 'site matches' : 'sites match'}${st.places.length ? '' : ', across everything loaded'}.${notLoaded}`;
      const s = a.largest;
      $('sumTop').innerHTML = s ? `${a.count > 1 ? 'The largest: ' : ''}<b>${esc(s.address ? titleCase(s.address) : `Parcel ${s.pin}`)}</b> · ${Number(s.acres).toFixed(1)} acres${s.zoning ? ` · zone ${esc(s.zoning)}` : ''} · ${esc(titleCase(s.city || s.postal_city || 'unincorporated'))}` : '';
      $('sumLoosen').textContent = a.loosen && a.count < 5 ? `“${a.loosen.label}” is cutting the most: without it, ${a.loosen.count.toLocaleString()} sites would match.` : '';
    } catch (err) { if (mine === seq) { $('sumCount').textContent = '–'; $('sumSub').textContent = `couldn't count sites: ${err.message}`; $('sumTop').textContent = ''; } }
  }

  function invalid() {
    if (!st.use) return ['Choose what you’re building.', 'use'];
    if (st.use === 'other' && st.useText.trim().length < 3) return ['Say what you’re building, in a few words.', 'use'];
    if (st.places.some((p) => !p.stage && !p.error)) return ['Still checking a place: one moment.'];
    if (st.places.some((p) => p.error)) return ['Remove the place Paydirt couldn’t find, or try another spelling.', 'where'];
    if (n(st.min) != null && n(st.max) != null && n(st.min) > n(st.max)) return ['The smallest size is larger than the largest.', 'acres'];
    return null;
  }
  $('sumCreate').onclick = async () => {
    const bad = invalid();
    if (bad) { if (bad[1]) st.open = bad[1]; paint({ focus: bad[1] ? 'editor' : undefined }); return say(bad[0], true); }
    $('sumCreate').disabled = true; say('Creating…');
    try {
      const name = st.name.trim() || defaultName();
      const p = await api('/api/projects', { method: 'POST', body: { name, brief: st.brief.trim() || `Building ${useLabel()}.`, spec: spec({ withAreas: true }), source: st.brief.trim() ? 'markdown' : 'form' } });
      location.href = `map.html?project=${p.id}`;
    } catch (err) { say(err.message, true); $('sumCreate').disabled = false; }
  };

  paint();
})();
