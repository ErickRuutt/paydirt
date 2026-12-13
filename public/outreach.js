/* Outreach on one site in a project: its status, who you are dealing with, and a dated log.
   paydirtOutreach.mount(el, { projectId, pin, api, onChange }) draws it into el. Used by the site window
   (property.js) and the map's site panel (candidates.js), so it brings its own helpers. */
window.paydirtOutreach = (() => {
  // Stored status values stay as they are; 'new' reads as Saved and 'rejected' as Passed.
  const STATUSES = ['new', 'shortlist', 'contacted', 'talking', 'offer', 'rejected'];
  const STATUS_TEXT = { new: 'Saved', shortlist: 'Shortlist', contacted: 'Contacted', talking: 'In talks', offer: 'Offer made', rejected: 'Passed' };
  const KINDS = [['call', 'Call'], ['email', 'Email'], ['letter', 'Letter'], ['meeting', 'Meeting'], ['note', 'Note']];
  const KIND_TEXT = Object.fromEntries(KINDS);
  const ROLE_TEXT = { owner: 'Owner', agent: 'Listing agent' };
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // A log date is a calendar day, so it is shown as written, without shifting by time zone.
  const day = (iso) => { const [y, m, d] = String(iso).split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); };
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  // One line for a table: long entries are cut short; the full text is in the log.
  const lastLine = (kind, on, body) => (kind ? `${day(on)} · ${KIND_TEXT[kind] ?? kind}: ${body.length > 120 ? `${body.slice(0, 117).trimEnd()}…` : body}` : '');

  function mount(el, { projectId, pin, api, onChange = () => {} }) {
    const base = `/api/projects/${projectId}/outreach/${encodeURIComponent(pin)}`;
    let o = null, editing = false;
    const q = (s) => el.querySelector(s);
    const say = (t, err) => { const m = q('.orMsg'); if (m) { m.className = `msg orMsg${err ? ' err' : ''}`; m.textContent = t ?? ''; } };

    function contactHtml() {
      const c = o.contact, has = c.role || c.name || c.phone || c.email;
      if (editing) return `<form class="orContact orForm">
          <fieldset class="orRole"><legend>Who are you dealing with?</legend>
            ${Object.entries(ROLE_TEXT).map(([k, t]) => `<label><input type="radio" name="role" value="${k}" ${c.role === k ? 'checked' : ''}> ${t}</label>`).join('')}</fieldset>
          <label>Name <input name="name" type="text" maxlength="200" value="${esc(c.name)}" autocomplete="off"></label>
          <div class="orPair"><label>Phone <input name="phone" type="tel" maxlength="60" value="${esc(c.phone)}" autocomplete="off"></label>
            <label>Email <input name="email" type="email" maxlength="200" value="${esc(c.email)}" autocomplete="off"></label></div>
          <div class="orActions"><button type="button" class="linkBtn" data-cancel>Cancel</button><button type="submit" class="secondary">Save contact</button></div>
        </form>`;
      if (!has) return '<p class="orContact"><button type="button" class="linkBtn" data-edit>Add who you’re dealing with</button></p>';
      const bits = [c.phone && `<a href="tel:${esc(c.phone.replace(/[^\d+]/g, ''))}">${esc(c.phone)}</a>`, c.email && `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>`].filter(Boolean);
      return `<div class="orContact"><p><b>${esc(c.name || 'No name yet')}</b>${c.role ? ` <span class="muted">· ${ROLE_TEXT[c.role]}</span>` : ''}</p>
        ${bits.length ? `<p>${bits.join(' · ')}</p>` : ''}<button type="button" class="linkBtn" data-edit>Change</button></div>`;
    }

    function paint() {
      el.innerHTML = `
        <label>Status <select class="orStatus">${STATUSES.map((s) => `<option value="${s}" ${o.status === s ? 'selected' : ''}>${STATUS_TEXT[s]}</option>`).join('')}</select></label>
        ${contactHtml()}
        <form class="orAdd orForm">
          <div class="orPair"><label>What happened <select name="kind">${KINDS.map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
            <label>When <input name="on" type="date" value="${today()}" max="${today()}"></label></div>
          <label>Details <textarea name="body" rows="2" maxlength="4000" placeholder="Left a voicemail. Call back Thursday."></textarea></label>
          <div class="orActions"><button type="submit">Add to log</button></div>
        </form>
        <p class="msg orMsg" role="status"></p>
        ${o.entries.length ? `<ol class="orLog">${o.entries.map((e) => `<li><p class="orWhen"><b>${esc(KIND_TEXT[e.kind] ?? e.kind)}</b> <span class="muted">· ${esc(day(e.on))}</span>
            <button type="button" class="linkBtn" data-rm="${esc(e.id)}">Remove</button></p><p class="orBody">${esc(e.body)}</p></li>`).join('')}</ol>`
          : '<p class="muted">Nothing logged yet.</p>'}`;
    }

    el.onchange = async (e) => {
      if (!e.target.matches('.orStatus')) return;
      try { await api(`/api/projects/${projectId}/reviews/${encodeURIComponent(pin)}`, { method: 'PATCH', body: { status: e.target.value } }); o.status = e.target.value; say('Status saved.'); onChange(o); }
      catch (err) { say(err.message, true); }
    };
    el.onclick = async (e) => {
      if (e.target.closest('[data-edit]')) { editing = true; paint(); q('.orContact input[name=name]').focus(); return; }
      if (e.target.closest('[data-cancel]')) { editing = false; paint(); return; }
      const rm = e.target.closest('[data-rm]');
      if (rm) {
        if (rm.dataset.sure !== '1') { rm.dataset.sure = '1'; rm.textContent = 'Remove for good?'; return; } // a second click confirms
        try { await api(`${base}/${encodeURIComponent(rm.dataset.rm)}`, { method: 'DELETE' }); o.entries = o.entries.filter((x) => x.id !== rm.dataset.rm); paint(); say('Entry removed.'); onChange(o); }
        catch (err) { say(err.message, true); }
      }
    };
    el.onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target), btn = e.target.querySelector('[type=submit]');
      btn.disabled = true;
      try {
        if (e.target.matches('.orContact')) {
          o.contact = (await api(`${base}/contact`, { method: 'PUT', body: { role: f.get('role'), name: f.get('name'), phone: f.get('phone'), email: f.get('email') } })).contact;
          editing = false; paint(); say('Contact saved.');
        } else {
          const r = await api(base, { method: 'POST', body: { kind: f.get('kind'), on: f.get('on'), body: f.get('body') } });
          const moved = r.status !== o.status;
          o.status = r.status; o.entries = [r.entry, ...o.entries].sort((a, b) => b.on.localeCompare(a.on));
          paint(); say(moved ? `Added. Status moved to ${STATUS_TEXT[r.status]}.` : 'Added to the log.');
        }
        onChange(o);
      } catch (err) { say(err.message, true); btn.disabled = false; }
    };

    el.classList.add('outreach');
    el.innerHTML = '<p class="muted">Loading…</p>';
    api(base).then((r) => { o = r; paint(); }).catch((err) => { el.innerHTML = `<p class="msg err">${esc(err.message)}</p>`; });
  }

  // The owner on record, and for a company the way to find the people behind it. Paydirt does not fetch the
  // filing: the state's search is closed to automated lookups, so the person goes there with the name copied.
  const OWNER_KIND = { individual: 'Individual', trust: 'Family trust or estate', llc: 'LLC', company: 'Company', government: 'Government' };
  const LOOKUPS = { WA: [['Secretary of State business search', 'https://ccfs.sos.wa.gov/#/BusinessSearch'], ['Department of Revenue business lookup', 'https://secure.dor.wa.gov/gteunauth/_/']],
    TX: [['Comptroller taxable entity search', 'https://comptroller.texas.gov/taxes/franchise/account-status/search']],
    NC: [['Secretary of State business search', 'https://www.sosnc.gov/online_services/search/by_title/search_Business_Registration']],
    CO: [['Secretary of State business search', 'https://www.sos.state.co.us/biz/BusinessEntityCriteriaExt.do']] };
  function ownerHtml(owner) {
    if (!owner?.name) return '';
    const company = owner.type === 'llc' || owner.type === 'company';
    return `<dl><dt>Owner on record</dt><dd>${esc(owner.name)}${OWNER_KIND[owner.type] ? ` <span class="muted">· ${OWNER_KIND[owner.type]}</span>` : ''}</dd></dl>
      ${company ? `<div class="whoBehind"><p><b>Who is behind it?</b> The state’s filing lists the company’s governors and registered agent. Copy the name, search for it, and record who you find as this site’s contact.</p>
        <p class="whoActs"><button type="button" class="secondary" data-copy="${esc(owner.name)}">Copy name</button>
          ${(LOOKUPS[owner.state] ?? LOOKUPS.WA).map(([t, u]) => `<a href="${u}" target="_blank" rel="noopener">${t} ↗</a>`).join('')}</p></div>` : ''}`;
  }
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-copy]'); if (!b) return;
    try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied'; } catch { b.textContent = 'Select the name above to copy it'; }
    setTimeout(() => { b.textContent = 'Copy name'; }, 2500);
  });

  return { mount, STATUSES, STATUS_TEXT, lastLine, ownerHtml };
})();
