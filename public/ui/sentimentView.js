// Developer Sentiment directory & deep Town Record view (#sentiment / #sentiment?town=...).

import { api, esc } from './api.js';
import { navigate } from './state.js';

const TONE = { supportive: 'pass', favorable: 'pass', mixed: 'review', opposed: 'fail', unfavorable: 'fail' };
const OUTCOME = { approved: 'pass', built: 'pass', denied: 'fail', withdrawn: 'fail', under_review: 'review', proposed: 'review' };
const STANCE = { support: 'pass', oppose: 'fail', concern: 'review' };
const cap = (s) => String(s ?? '').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const pill = (v) => (v === 'no_evidence' ? '<span class="faint small">No evidence</span>' : `<span class="pill ${TONE[v] ?? 'review'}">${esc(cap(v))}</span>`);

export async function renderSentimentView(root, townId = null) {
  root.innerHTML = '<div class="view-inner"><p class="muted">Loading Developer Sentiment…</p></div>';
  try {
    if (townId) return paintTown(root, await api(`/api/sentiment/${encodeURIComponent(townId)}`));
    const { towns } = await api('/api/sentiment');
    paintList(root, towns);
  } catch (err) {
    root.innerHTML = `<div class="view-inner"><p class="msg err">${esc(err.message)}</p><button type="button" class="btn secondary sm" id="sentAll">All towns</button></div>`;
    root.querySelector('#sentAll')?.addEventListener('click', () => navigate('sentiment'));
  }
}

function paintList(root, towns) {
  const rows = towns.flatMap((t) => t.readings.map((r) => ({ t, r })));
  root.innerHTML = `<div class="view-inner">
    <div class="view-head">
      <div>
        <h1>Developer Sentiment</h1>
        <p class="small">How towns have treated real development projects in council votes, public hearings, and state permit timelines. Kept separate from site scoring.</p>
      </div>
    </div>

    ${rows.length ? `<div class="table-card"><div class="table-scroll"><table class="data-grid">
      <thead><tr><th>Town</th><th>Development type</th><th>Council</th><th>Neighbors</th><th>Outcomes</th><th>Cases</th><th>Median permit</th><th>Read</th></tr></thead>
      <tbody>${rows.map(({ t, r }) => `<tr class="clickable" data-town="${esc(t.id)}">
        <td><b>${esc(t.name)}</b></td>
        <td>${esc(cap(r.use))}${r.subtype ? `, ${esc(cap(r.subtype).toLowerCase())}` : ''}</td>
        <td>${pill(r.council)}</td>
        <td>${pill(r.neighbors)}</td>
        <td>${pill(r.outcomes)}</td>
        <td class="num">${r.case_count}</td>
        <td class="num small">${t.permits ? `${t.permits.median_days} days (${t.permits.report_year})` : '—'}</td>
        <td class="small muted">${esc(t.ds_read_at ?? '—')}</td>
      </tr>`).join('')}</tbody>
    </table></div></div>`
    : '<div class="empty-box"><b>No towns read yet</b><p class="muted">Use Feedback to request a town’s public record.</p></div>'}
  </div>`;

  root.querySelectorAll('[data-town]').forEach((tr) => {
    tr.onclick = () => navigate('sentiment', { townId: tr.dataset.town });
  });
}

function paintTown(root, d) {
  const t = d.town;
  const unread = d.sources.filter((s) => s.access === 'untried' || s.access === 'blocked');
  const STAND = { support: ['pass', 'Supported'], oppose: ['fail', 'Opposed'], concern: ['review', 'Concerns'], split: ['review', 'Split'], neutral: ['', 'Neutral'] };
  const standPill = (s, note) => (STAND[s] ? `<span class="pill ${STAND[s][0]}">${STAND[s][1]}</span>${note ? ` <span class="faint small">${note}</span>` : ''}` : '<span class="faint small">No record</span>');
  const castOf = new Map(d.casts.map((c) => [`${c.vote_id}|${c.official_id}`, c.vote_cast]));
  const helped = (v, c) => (v.favors_case == null || !['yes', 'no'].includes(c) ? '' : (c === 'yes') === v.favors_case ? 'pass' : 'fail');

  root.innerHTML = `<div class="view-inner">
    <div class="btn-row"><button type="button" class="btn ghost sm" id="sentBack">← All towns</button></div>
    <div class="view-head">
      <div>
        <h1>${esc(t.name)} · Developer Sentiment</h1>
        <p class="small">Public record read ${esc(t.ds_read_at ?? '')}. Every claim links to its source document.</p>
      </div>
    </div>

    ${unread.length ? `<div class="callout warn small"><b>Not everything was read:</b> ${unread.map((s) => `${esc(s.name)} (${s.access})`).join('; ')}.</div>` : ''}

    <section style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px">
      ${d.readings.map((r) => `<article class="d-card">
        <h3><span>${esc(cap(r.use))}${r.subtype ? ` · ${esc(cap(r.subtype).toLowerCase())}` : ''}</span><span class="faint small">${r.case_count} ${r.case_count === 1 ? 'case' : 'cases'}</span></h3>
        <div class="btn-row">
          <span class="small muted">Council:</span> ${pill(r.council)}
          <span class="small muted">Neighbors:</span> ${pill(r.neighbors)}
          <span class="small muted">Outcomes:</span> ${pill(r.outcomes)}
        </div>
        <p class="small" style="margin:0">${esc(r.summary ?? '')}</p>
      </article>`).join('')}
    </section>

    ${d.stands?.length ? `<section class="d-card">
      <h3>Who stood where (${d.stands.length} past projects)</h3>
      <div class="table-scroll"><table class="data-grid">
        <thead><tr><th>Project</th><th>City staff</th><th>Council</th><th>Neighbors</th><th>Outcome</th></tr></thead>
        <tbody>${d.stands.map((r) => `<tr>
          <td><b>${esc(r.name)}</b></td>
          <td>${standPill(r.staff)}</td>
          <td>${standPill(r.council, r.councilFrom === 'vote' ? 'by vote' : '')}</td>
          <td>${standPill(r.neighbors)}</td>
          <td><span class="pill ${OUTCOME[r.outcome] ?? 'review'}">${esc(cap(r.outcome))}</span></td>
        </tr>`).join('')}</tbody>
      </table></div>
    </section>` : ''}

    ${d.votes?.length ? `<section class="d-card">
      <h3>Council voting record (${d.votes.length} votes)</h3>
      <div class="table-scroll"><table class="data-grid">
        <thead><tr><th>Council member</th>${d.votes.map((v, i) => `<th title="${esc(v.motion)}">#${i + 1} · ${esc(v.vote_date)}</th>`).join('')}</tr></thead>
        <tbody>${d.officials.map((o) => `<tr>
          <td><b>${esc(o.name)}</b>${o.serving ? '' : ' <span class="faint small">(former)</span>'}</td>
          ${d.votes.map((v) => {
            const c = castOf.get(`${v.id}|${o.id}`);
            const tone = helped(v, c);
            return `<td>${c ? (tone ? `<span class="pill ${tone}">${esc(cap(c))}</span>` : esc(cap(c))) : '<span class="faint">–</span>'}</td>`;
          }).join('')}
        </tr>`).join('')}</tbody>
      </table></div>
    </section>` : ''}

    ${d.permits?.years?.length ? `<section class="d-card">
      <h3>Permit turnaround times</h3>
      <div class="table-scroll"><table class="data-grid">
        <thead><tr><th>Year</th><th>Permits</th><th>Median</th><th>Average</th><th>Longest</th><th>Over deadline</th></tr></thead>
        <tbody>${d.permits.years.map((y) => `<tr>
          <td><b>${y.report_year}</b></td><td class="num">${y.permits}</td>
          <td class="num">${y.median_days} days</td><td class="num">${y.mean_days} days</td>
          <td class="num">${y.longest_days} days</td><td class="num">${y.late} of ${y.permits}</td>
        </tr>`).join('')}</tbody>
      </table></div>
    </section>` : ''}

    ${d.cases?.length ? `<section class="d-card">
      <h3>Past project timelines (${d.cases.length})</h3>
      ${d.cases.map((c) => `<details style="border-top:1px solid var(--line);padding-top:8px">
        <summary style="cursor:pointer;font-weight:600">${esc(c.name)} <span class="pill ${OUTCOME[c.outcome] ?? 'review'}" style="margin-left:6px">${esc(cap(c.outcome))}</span></summary>
        <p class="small" style="margin:6px 0">${esc(c.summary ?? '')}</p>
        ${c.events?.length ? `<ul class="small muted" style="margin:4px 0;padding-left:18px">${c.events.map((e) => `<li><b>${esc(e.event_date)}</b> — ${esc(e.note ?? cap(e.kind))}</li>`).join('')}</ul>` : ''}
        ${(() => {
          const ev = d.evidence.filter((e) => e.case_id === c.id);
          return ev.length ? `<div style="display:flex;flex-direction:column;gap:4px;margin-top:6px">${ev.map((e) => `<div class="small"><span class="pill ${STANCE[e.stance] ?? ''}">${esc(cap(e.voice))} · ${esc(e.stance)}</span> ${esc(e.summary)}</div>`).join('')}</div>` : '';
        })()}
      </details>`).join('')}
    </section>` : ''}
  </div>`;

  root.querySelector('#sentBack').onclick = () => navigate('sentiment');
}
