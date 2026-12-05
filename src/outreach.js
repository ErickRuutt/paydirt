import { all, one, run } from './db.js';
import { newId } from './ids.js';
import { logEvent } from './identity.js';
import { projectProperty, reviewParcel } from './projects.js';

// Outreach on one site inside a project: who you are dealing with, and a dated log of what happened.
// The contact lives on the project's copy of the property; each log entry is one row in `outreach`.
export const OUTREACH_KINDS = ['call', 'email', 'letter', 'meeting', 'note'];
export const CONTACT_ROLES = ['owner', 'agent'];
const bad = (msg) => Object.assign(new Error(msg), { status: 400 });
const text = (v, max) => String(v ?? '').trim().slice(0, max);
const contactOf = (pp) => ({ role: pp.contact_role ?? null, name: pp.contact_name ?? '', phone: pp.contact_phone ?? '', email: pp.contact_email ?? '' });
const ENTRY_COLS = "outreach_uid AS id, kind, to_char(happened_on, 'YYYY-MM-DD') AS on, body, created_at";

// Reading never creates the project's copy of the property: a site nobody has touched has an empty log.
export async function getOutreach(project, pin) {
  const pp = await one(`SELECT pp.* FROM project_properties pp JOIN candidates c ON c.property_uid = pp.property_uid WHERE pp.project_id = ? AND c.pin = ?`, [project.id, pin]);
  if (!pp) return { status: 'new', contact: contactOf({}), entries: [] };
  return { status: pp.status, contact: contactOf(pp),
    entries: await all(`SELECT ${ENTRY_COLS} FROM outreach WHERE pp_uid = ? ORDER BY happened_on DESC, created_at DESC`, [pp.pp_uid]) };
}

export async function setContact(project, pin, body, user) {
  const role = body?.role || null;
  if (role && !CONTACT_ROLES.includes(role)) throw bad(`Contact must be one of: ${CONTACT_ROLES.join(', ')}.`);
  const email = text(body?.email, 200);
  if (email && !/^\S+@\S+\.\S+$/.test(email)) throw bad('That email address does not look right.');
  const pp = await projectProperty(project, pin, user);
  const c = { role, name: text(body?.name, 200), phone: text(body?.phone, 60), email };
  await run('UPDATE project_properties SET contact_role = ?, contact_name = ?, contact_phone = ?, contact_email = ?, updated_by = ?, updated_at = now() WHERE pp_uid = ?',
    [c.role, c.name, c.phone, c.email, user?.uid ?? null, pp.pp_uid]);
  return c;
}

// Add a log entry. Reaching out to someone on a site that is only saved or shortlisted moves it to Contacted.
export async function logOutreach(project, pin, body, user) {
  const kind = body?.kind;
  if (!OUTREACH_KINDS.includes(kind)) throw bad(`Kind must be one of: ${OUTREACH_KINDS.join(', ')}.`);
  const note = text(body?.body, 4000);
  if (!note) throw bad('Say what happened.');
  const on = body?.on ? String(body.on) : new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(on) || Number.isNaN(Date.parse(on))) throw bad('The date must look like 2026-12-04.');
  const pp = await projectProperty(project, pin, user);
  const id = newId('out');
  await run('INSERT INTO outreach (outreach_uid, pp_uid, org_uid, kind, happened_on, body, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [id, pp.pp_uid, project.org_uid, kind, on, note, user?.uid ?? null]);
  await logEvent('outreach.logged', { propertyUid: pp.property_uid, ppUid: pp.pp_uid, projectId: project.id, user, data: { kind } });
  let status = pp.status;
  if (kind !== 'note' && (status === 'new' || status === 'shortlist')) { status = 'contacted'; await reviewParcel(project, pin, { status }, user); }
  return { entry: await one(`SELECT ${ENTRY_COLS} FROM outreach WHERE outreach_uid = ?`, [id]), status };
}

export async function removeOutreach(project, pin, id) {
  const r = await run(`DELETE FROM outreach o USING project_properties pp, candidates c
    WHERE o.outreach_uid = ? AND o.pp_uid = pp.pp_uid AND pp.project_id = ? AND c.property_uid = pp.property_uid AND c.pin = ?`, [id, project.id, pin]);
  if (!r.rowCount) throw Object.assign(new Error('That entry is not on this site.'), { status: 404 });
}
