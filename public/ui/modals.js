// Secondary views & modals: Changelog, Feedback, Project Rename / Revise / Archive, and Criteria Version History.

import { api, esc, fmtDate, toast } from './api.js';
import { state, emit } from './state.js';

export async function renderChangelogView(root) {
  root.innerHTML = '<div class="view-inner narrow"><p class="muted">Loading changelog…</p></div>';
  try {
    const entries = await fetch('changelog.json').then((r) => r.json());
    root.innerHTML = `<div class="view-inner narrow">
      <div class="view-head">
        <div>
          <h1>What changed, and why</h1>
          <p class="small">Every release to Paydirt is documented in plain words a land buyer can follow.</p>
        </div>
      </div>
      ${entries.map((e) => `<article class="d-card" style="padding:20px">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px">
          <h2 style="margin:0;font-size:18px">${esc(e.title)}</h2>
          <div class="btn-row">
            <span class="pill ${e.status === 'live' ? 'pass' : 'review'}">${e.status === 'live' ? 'Live' : 'Pending'}</span>
            <span class="small muted mono">${esc(e.date)}</span>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:12px;margin-top:4px">
          ${(e.changes ?? []).map((c) => `<div style="border-top:1px solid var(--line);padding-top:10px">
            <div style="font-weight:500">${esc(c.what)}</div>
            <div class="small muted" style="margin-top:4px"><b>Why:</b> ${esc(c.why)}</div>
          </div>`).join('')}
        </div>
      </article>`).join('')}
    </div>`;
  } catch (err) {
    root.innerHTML = `<div class="view-inner narrow"><p class="msg err">${esc(err.message)}</p></div>`;
  }
}

export function openFeedbackModal() {
  const dlg = document.getElementById('appModal');
  dlg.className = 'modal';
  const KINDS = [['idea', 'Idea'], ['problem', 'Problem'], ['question', 'Question'], ['data', 'Data issue']];
  dlg.innerHTML = `<form class="modal-shell" id="fbForm">
    <div class="modal-head"><h2>Send feedback</h2><button type="button" class="btn ghost sm" id="fbClose">✕</button></div>
    <div class="modal-body">
      <p class="small muted" style="margin:0">What’s working, what’s confusing, or what data is missing. Saved to Paydirt and sent straight to the build log.</p>
      <div class="check-grid">${KINDS.map(([v, l], i) => `<label class="check-pill"><input type="radio" name="kind" value="${v}" ${i === 0 ? 'checked' : ''}> ${l}</label>`).join('')}</div>
      <label class="field">Your note<textarea name="message" rows="5" required placeholder="Tell us what you saw…"></textarea></label>
      <p id="fbMsg" class="msg"></p>
    </div>
    <div class="modal-foot"><span class="faint small">Includes current view (${esc(state.view)})</span><button type="submit" class="btn" id="fbSend">Send feedback</button></div>
  </form>`;
  dlg.querySelector('#fbClose').onclick = () => dlg.close();
  dlg.querySelector('#fbForm').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const btn = dlg.querySelector('#fbSend'); btn.disabled = true; btn.textContent = 'Sending…';
    try {
      await api('/api/feedback', { method: 'POST', body: { kind: fd.get('kind'), message: fd.get('message'), page: location.hash || '#map' } });
      dlg.close();
      toast('Feedback logged — thank you');
    } catch (err) {
      btn.disabled = false; btn.textContent = 'Send feedback';
      dlg.querySelector('#fbMsg').className = 'msg err';
      dlg.querySelector('#fbMsg').textContent = err.message;
    }
  };
  dlg.showModal();
}

// The open map's filters become a project: its criteria are the filters, its areas the counties in view.
export function openSaveAsProjectModal(counties = []) {
  if (!state.project?.open_map) return;
  const dlg = document.getElementById('appModal');
  const use = state.project.use?.key ? state.project.use.label : '';
  const where = counties.length && counties.length <= 8 ? counties.map((c) => c.name.replace(/ County$/, '')).join(', ') : 'Every county Paydirt holds';
  dlg.className = 'modal';
  dlg.innerHTML = `<form class="modal-shell" id="sapForm">
    <div class="modal-head"><h2>Save as project</h2><button type="button" class="btn ghost sm" id="sapClose">✕</button></div>
    <div class="modal-body">
      <label class="field">Project name<input name="name" required maxlength="120" value="${esc(use)}" placeholder="What is this search for?"></label>
      <p class="small muted">Keeps the filters you have set as this project’s criteria, and any sites you starred.</p>
      <p class="small"><b>Where it searches:</b> ${esc(where)}${counties.length && counties.length <= 8 ? ' (the counties in view)' : ''}. You can change this later.</p>
    </div>
    <div class="modal-foot"><span></span><button type="submit" class="btn">Save project</button></div>
  </form>`;
  dlg.querySelector('#sapClose').onclick = () => dlg.close();
  dlg.querySelector('#sapForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const p = await api('/api/open/save', { method: 'POST', body: { name: new FormData(e.target).get('name'), counties: counties.length <= 8 ? counties.map((c) => c.fips) : [] } });
      dlg.close();
      toast('Saved as a project');
      emit('open:saved', { id: p.id });
    } catch (err) { toast(err.message, { err: true }); }
  };
  dlg.showModal();
  dlg.querySelector('input[name="name"]').select();
}

export function openRenameModal() {
  if (!state.project) return;
  const dlg = document.getElementById('appModal');
  dlg.className = 'modal';
  dlg.innerHTML = `<form class="modal-shell" id="rnForm">
    <div class="modal-head"><h2>Rename project</h2><button type="button" class="btn ghost sm" id="rnClose">✕</button></div>
    <div class="modal-body">
      <label class="field">Project name<input name="name" required maxlength="120" value="${esc(state.project.name)}"></label>
      <label class="field">Brief<textarea name="brief" rows="3">${esc(state.project.brief ?? '')}</textarea></label>
    </div>
    <div class="modal-foot"><span></span><button type="submit" class="btn">Save changes</button></div>
  </form>`;
  dlg.querySelector('#rnClose').onclick = () => dlg.close();
  dlg.querySelector('#rnForm').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      state.project = await api(`/api/projects/${state.project.id}`, {
        method: 'PUT', body: { name: fd.get('name'), brief: fd.get('brief'), baseVersion: state.project.spec_version },
      });
      dlg.close();
      emit('project:updated');
      toast('Project updated');
    } catch (err) { toast(err.message, { err: true }); }
  };
  dlg.showModal();
}

export function openReviseBriefModal() {
  if (!state.project) return;
  const dlg = document.getElementById('appModal');
  dlg.className = 'modal';
  dlg.innerHTML = `<form class="modal-shell" id="rvForm">
    <div class="modal-head"><h2>Revise “${esc(state.project.name)}” from a brief</h2><button type="button" class="btn ghost sm" id="rvClose">✕</button></div>
    <div class="modal-body">
      <p class="small muted" style="margin:0">Paste updated requirements or notes. Paydirt drafts a new criteria version for your approval.</p>
      <label class="field">Updated brief<textarea name="text" rows="5" required placeholder="e.g. Narrow size to 8–25 acres, prioritize vacant sites near $150k+ households…"></textarea></label>
      <div id="rvPreview"></div>
      <p id="rvMsg" class="msg"></p>
    </div>
    <div class="modal-foot"><button type="button" class="btn ghost sm" id="rvCancel">Cancel</button><button type="submit" class="btn" id="rvGo">Draft revision</button></div>
  </form>`;
  dlg.querySelector('#rvClose').onclick = () => dlg.close();
  dlg.querySelector('#rvCancel').onclick = () => dlg.close();
  dlg.querySelector('#rvForm').onsubmit = async (e) => {
    e.preventDefault();
    const btn = dlg.querySelector('#rvGo'), msg = dlg.querySelector('#rvMsg');
    btn.disabled = true; msg.textContent = 'Drafting updated criteria… (~20s)';
    try {
      const d = await api('/api/drafts/from-text', { method: 'POST', body: { text: dlg.querySelector('textarea').value, projectId: state.project.id } });
      msg.textContent = '';
      dlg.querySelector('#rvPreview').innerHTML = `<div class="callout ok small">
        <b>Draft summary</b><span>${esc(d.summary)}</span>
        <div class="btn-row" style="margin-top:6px"><button type="button" class="btn sm" id="rvApply">Apply as v${state.project.spec_version + 1}</button></div>
      </div>`;
      dlg.querySelector('#rvApply').onclick = async () => {
        state.project = await api(`/api/projects/${state.project.id}`, {
          method: 'PUT', body: { spec: d.spec, brief: d.brief, baseVersion: state.project.spec_version, changeNote: 'Revised from brief', source: 'markdown' },
        });
        dlg.close();
        emit('project:updated');
        toast(`Saved v${state.project.spec_version}`);
      };
    } catch (err) { msg.className = 'msg err'; msg.textContent = err.message; }
    finally { btn.disabled = false; }
  };
  dlg.showModal();
}

export function openHistoryModal() {
  if (!state.project) return;
  const dlg = document.getElementById('appModal');
  dlg.className = 'modal';
  const hist = state.project.history ?? [];
  dlg.innerHTML = `<div class="modal-shell">
    <div class="modal-head"><h2>Criteria history · ${esc(state.project.name)}</h2><button type="button" class="btn ghost sm" id="hiClose">✕</button></div>
    <div class="modal-body">
      ${hist.length ? hist.map((h, i) => `<div class="d-card" style="padding:12px">
        <div style="display:flex;align-items:center;justify-content:space-between">
          <span><b>v${h.version}</b> ${i === 0 ? '<span class="pill pass">Current</span>' : ''} <span class="small muted">· ${esc(h.source)} · ${fmtDate(h.created_at)}</span></span>
          ${i > 0 ? `<button type="button" class="btn secondary sm" data-restore="${h.version}">Restore v${h.version}</button>` : ''}
        </div>
        <div class="small muted">${esc(h.change_note || 'Criteria updated')}</div>
      </div>`).join('') : '<p class="muted small">No version history yet.</p>'}
    </div>
  </div>`;
  dlg.querySelector('#hiClose').onclick = () => dlg.close();
  dlg.querySelectorAll('[data-restore]').forEach((b) => {
    b.onclick = async () => {
      const target = hist.find((x) => x.version === Number(b.dataset.restore));
      if (!target) return;
      state.project = await api(`/api/projects/${state.project.id}`, {
        method: 'PUT', body: { spec: target.spec, baseVersion: state.project.spec_version, changeNote: `Restored v${target.version}`, source: 'undo' },
      });
      dlg.close();
      emit('project:updated');
      toast(`Restored v${target.version}`);
    };
  });
  dlg.showModal();
}
