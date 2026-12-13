// Editorial, print-ready Investment Committee Fit Dossier & Side-by-Side Finalist Comparison Matrix.

import { api, esc, siteTitle, where, ac, fmtDate, webSearchUrl, UNREAD_NOTE, toast } from './api.js';
import { state, emit, navigate } from './state.js';

const MARK = { favorable: ['pass', 'Favorable'], neutral: ['review', 'Neutral'], unfavorable: ['fail', 'Unfavorable'], unknown: ['unknown', 'Unknown'] };
const BASIS = { known: 'Known', likely: 'Likely', unknown: 'Not checked' };
const OVERALL_CLS = { strong: 'pass', conditions: 'review', no: 'fail', evidence: 'unknown' };

export async function renderFitView(root, { projectId, pin, compare = false }) {
  const pid = projectId || state.project?.id;
  if (!pid) { root.innerHTML = '<div class="empty-box"><b>Select a project first</b></div>'; return; }
  root.innerHTML = `<div class="view-inner narrow"><p class="muted">${compare ? 'Comparing saved sites…' : 'Building site fit dossier…'}</p></div>`;

  try {
    if (compare || !pin) {
      const r = await api(`/api/projects/${pid}/fit`);
      paintCompare(root, pid, r);
    } else {
      const s = await api(`/api/projects/${pid}/fit/${encodeURIComponent(pin)}`);
      paintStatement(root, pid, s);
    }
  } catch (err) {
    root.innerHTML = `<div class="view-inner narrow"><p class="msg err">${esc(err.message)}</p></div>`;
  }
}

function paintStatement(root, pid, s) {
  const srcLink = (x) => `<span style="margin-right:10px">${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.label)} ↗</a>` : esc(x.label)}${x.asOf ? ` · ${esc(fmtDate(x.asOf))}` : ''}</span>`;

  const renderWeb = () => {
    const w = s.web;
    return `<section class="fit-sec" id="fitWebSec">
      <div class="fit-sec-head"><h2 style="margin:0">From the web</h2><span class="pill review">Unverified · Cited</span></div>
      ${w ? `<div style="display:flex;flex-direction:column;gap:10px">${w.findings.map((f) => `<div style="font-size:14px">
        <span class="pill" style="margin-right:6px">${esc(f.category)}</span>${esc(f.text)}
        ${f.sources?.length ? `<div class="small muted" style="margin-top:2px">${f.sources.map((x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title)} ↗</a>`).join(' · ')}</div>` : ''}
      </div>`).join('')}</div><p class="faint small" style="margin:0">Researched ${fmtDate(w.createdAt)}. Found on the public web and not verified by Paydirt.</p>`
      : '<p class="muted small" style="margin:0">Not researched yet. Searches the public web for listings, permits, land-use notices and news.</p>'}
      <div class="btn-row no-print" style="margin-top:6px">
        <button type="button" class="btn secondary sm" id="fitResearchBtn">${w ? 'Research again' : 'Research this parcel'} · ${s.researchCredits} cr</button>
        <a class="btn ghost sm" href="${esc(webSearchUrl(s.site))}" target="_blank" rel="noopener">Search Google ↗</a>
      </div>
    </section>`;
  };

  root.innerHTML = `<div class="view-inner narrow">
    <div class="btn-row no-print" style="justify-content:space-between">
      <div class="btn-row">
        <button type="button" class="btn ghost sm" id="fitBackBtn">← Back to pipeline</button>
        <button type="button" class="btn ghost sm" id="fitMapBtn">Open on map</button>
        <button type="button" class="btn ghost sm" id="fitCompareBtn">Compare saved sites</button>
      </div>
      <button type="button" class="btn secondary sm" id="fitPrintBtn">Print / Save PDF</button>
    </div>

    <article class="fit-doc">
      <header class="fit-banner">
        <div>
          <div class="small muted" style="font-weight:600">Site Fit Dossier · ${esc(s.project.name)} · For ${esc(s.use)}</div>
          <h1>${esc(siteTitle(s.site))}</h1>
          <div class="muted">${ac(s.site.acres)} · Zone ${esc(s.site.zoning || 'None')} · ${esc(where(s.site))} · <span class="mono small">${esc(s.site.pin)}</span></div>
        </div>
        <div class="verdict-box ${OVERALL_CLS[s.overall.key] ?? 'unknown'}">
          <span class="small" style="font-weight:600;opacity:.85">Overall verdict</span>
          <b>${esc(s.overall.label)}</b>
          ${s.site.score != null ? `<span class="small" ${s.site.scoreUnread ? `title="${esc(UNREAD_NOTE)}"` : ''}>${s.site.scoreUnread ? 'Rank score' : 'Fit score'} ${s.site.score}${s.site.scoreUnread ? '*' : ''} / 100</span>` : ''}
        </div>
      </header>

      <p class="fit-argument">${esc(s.argument)}</p>

      ${s.dealBreakers.length ? `<div class="callout bad"><b>Deal-breakers</b><ul>${s.dealBreakers.map((b) => `<li><b>${esc(b.label)}:</b> ${esc(b.text)}</li>`).join('')}</ul></div>` : ''}
      ${s.conditions.length ? `<div class="callout warn"><b>Conditions to clear</b><ul>${s.conditions.map((b) => `<li><b>${esc(b.label)}:</b> ${esc(b.text)}</li>`).join('')}</ul></div>` : ''}

      ${s.sections.map((sec, i) => `<section class="fit-sec">
        <div class="fit-sec-head"><span class="fit-sec-num">${i + 1}</span><h2>${esc(sec.title)}</h2></div>
        ${sec.findings.map((f) => `<div class="fit-finding">
          <span class="fit-dot ${MARK[f.verdict]?.[0] ?? 'unknown'}" title="${MARK[f.verdict]?.[1] ?? ''}"></span>
          <div><div style="font-weight:600;font-size:13.5px">${esc(f.label)}</div><span class="pill ${f.basis === 'known' ? 'pass' : f.basis === 'likely' ? 'review' : 'unknown'}" style="margin-top:3px;font-size:11px">${BASIS[f.basis] ?? f.basis}</span></div>
          <div>
            <p style="margin:0">${esc(f.finding)}</p>
            ${f.detail ? `<p class="muted small" style="margin:4px 0 0">${esc(f.detail)}</p>` : ''}
            ${f.sources?.length ? `<div class="faint small" style="margin-top:5px">${f.sources.map(srcLink).join('')}</div>` : ''}
          </div>
        </div>`).join('')}
      </section>`).join('')}

      ${renderWeb()}

      <section class="fit-sec">
        <div class="fit-sec-head"><h2>Due diligence checklist</h2><span class="small muted">${s.diligence.length} items to verify</span></div>
        <ol style="margin:0;padding-left:20px;display:flex;flex-direction:column;gap:6px">
          ${s.diligence.map((d) => `<li><b>${esc(d.label)}:</b> ${esc(d.text)}</li>`).join('')}
        </ol>
      </section>

      <footer class="faint small" style="border-top:1px solid var(--line);padding-top:14px">
        Criteria v${s.project.version} · ${s.coverage.known} of ${s.coverage.total} core dimensions known · Generated ${esc(new Date(s.generatedAt).toLocaleString())}
      </footer>
    </article>
  </div>`;

  root.querySelector('#fitBackBtn').onclick = () => navigate('saved', { projectId: pid });
  root.querySelector('#fitMapBtn').onclick = () => navigate('map', { projectId: pid, pin: s.site.pin });
  root.querySelector('#fitCompareBtn').onclick = () => navigate('compare', { projectId: pid });
  root.querySelector('#fitPrintBtn').onclick = () => window.print();

  root.querySelector('#fitResearchBtn')?.addEventListener('click', async (e) => {
    const btn = e.target; btn.disabled = true; btn.textContent = 'Searching web…';
    try {
      const r = await api(`/api/projects/${pid}/research/${encodeURIComponent(s.site.pin)}`, { method: 'POST' });
      s.web = { findings: r.findings, createdAt: r.createdAt };
      paintStatement(root, pid, s);
      toast('Web research updated');
    } catch (err) { btn.disabled = false; btn.textContent = 'Try again'; toast(err.message, { err: true }); }
  });
}

function paintCompare(root, pid, r) {
  const list = r.statements ?? [];
  if (!list.length) {
    root.innerHTML = `<div class="view-inner"><div class="empty-box"><b>No saved sites to compare</b><p class="muted">Save at least two active sites from the map to compare them side by side.</p><button type="button" class="btn" id="cmpMap">Open map</button></div></div>`;
    root.querySelector('#cmpMap').onclick = () => navigate('map', { projectId: pid });
    return;
  }
  const sections = list[0].sections;
  const cell = (s, key) => {
    const f = s.sections.flatMap((x) => x.findings).find((x) => x.key === key);
    if (!f) return '<td></td>';
    const short = f.finding.length > 96 ? `${f.finding.slice(0, 94)}…` : f.finding;
    return `<td title="${esc(f.finding)}"><span class="fit-dot ${MARK[f.verdict]?.[0] ?? 'unknown'}" style="display:inline-block;margin:0 6px 0 0;vertical-align:middle"></span><span class="small">${esc(short)}</span></td>`;
  };

  root.innerHTML = `<div class="view-inner">
    <div class="view-head">
      <div>
        <h1>Compare ${list.length} finalists · ${esc(r.project.name)}</h1>
        <p class="small">Side-by-side findings for every active saved site. Click any column header to open its full printable dossier.</p>
      </div>
      <div class="btn-row no-print">
        <button type="button" class="btn ghost sm" id="cmpBack">← Back to pipeline</button>
        <button type="button" class="btn secondary sm" id="cmpPrint">Print matrix</button>
      </div>
    </div>

    <div class="table-card"><div class="table-scroll"><table class="data-grid">
      <thead><tr>
        <th style="min-width:150px">Dimension</th>
        ${list.map((s) => `<th style="min-width:210px">
          <button type="button" class="link-btn" data-open-fit="${esc(s.site.pin)}">${esc(siteTitle(s.site))}</button>
          <div class="muted small" style="font-weight:400">${ac(s.site.acres)} · ${esc(where(s.site))}</div>
          <div style="margin-top:4px"><span class="pill ${OVERALL_CLS[s.overall.key] ?? 'unknown'}">${esc(s.overall.label)}${s.site.score != null ? ` · ${s.site.score}` : ''}</span></div>
        </th>`).join('')}
      </tr></thead>
      <tbody>
        ${sections.map((sec, i) => `<tr><th colspan="${list.length + 1}" style="background:var(--paper);font-size:13px">${i + 1}. ${esc(sec.title)}</th></tr>
          ${sec.findings.map((f) => `<tr><td style="font-weight:600;font-size:12.5px;color:var(--ink-2)">${esc(f.label)}</td>${list.map((s) => cell(s, f.key)).join('')}</tr>`).join('')}`).join('')}
        <tr><td style="font-weight:600;font-size:12.5px">Core items known</td>${list.map((s) => `<td class="num small">${s.coverage.known} of ${s.coverage.total}</td>`).join('')}</tr>
      </tbody>
    </table></div></div>
  </div>`;

  root.querySelector('#cmpBack').onclick = () => navigate('saved', { projectId: pid });
  root.querySelector('#cmpPrint').onclick = () => window.print();
  root.querySelectorAll('[data-open-fit]').forEach((b) => { b.onclick = () => navigate('fit', { projectId: pid, pin: b.dataset.openFit }); });
}
