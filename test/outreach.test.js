// Runs against the database in .env.local (the Neon dev branch), never production.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { one, run, pool } from '../src/db.js';
import { createProject } from '../src/projects.js';
import { getOutreach, setContact, logOutreach, removeOutreach } from '../src/outreach.js';

const org = await one('SELECT org_uid FROM projects WHERE id = 1');
const user = { uid: null, orgUid: org.org_uid };
const spec = { requirements: [{ field: 'acres', value: [5, 80] }], preferences: [] };
const { pin } = await one('SELECT pin FROM candidates WHERE excluded IS NULL AND property_uid IS NOT NULL ORDER BY pin LIMIT 1');
const made = [];
after(async () => {
  for (const id of made) { await run('DELETE FROM project_spec_history WHERE project_id = ?', [id]); await run('DELETE FROM projects WHERE id = ?', [id]); }
  await pool.end();
});

test('a site nobody has touched has an empty log, and reading it saves nothing', async () => {
  const p = await createProject({ name: 'test: outreach empty', spec }, user); made.push(p.id);
  assert.deepEqual(await getOutreach(p, pin), { status: 'new', contact: { role: null, name: '', phone: '', email: '' }, entries: [] });
  assert.equal((await one('SELECT count(*)::int AS n FROM project_properties WHERE project_id = ?', [p.id])).n, 0);
});

test('the contact is kept on the site and a bad role or email is refused', async () => {
  const p = await createProject({ name: 'test: outreach contact', spec }, user); made.push(p.id);
  await setContact(p, pin, { role: 'agent', name: ' Pat Doe ', phone: '206-555-0100', email: 'pat@example.com' }, user);
  assert.deepEqual((await getOutreach(p, pin)).contact, { role: 'agent', name: 'Pat Doe', phone: '206-555-0100', email: 'pat@example.com' });
  await assert.rejects(setContact(p, pin, { role: 'neighbor' }, user), (e) => e.status === 400);
  await assert.rejects(setContact(p, pin, { role: 'owner', email: 'not an email' }, user), (e) => e.status === 400);
});

test('entries come back newest first; a note leaves the status alone and a call moves it to contacted', async () => {
  const p = await createProject({ name: 'test: outreach log', spec }, user); made.push(p.id);
  assert.equal((await logOutreach(p, pin, { kind: 'note', on: '2026-12-01', body: 'Drove past.' }, user)).status, 'new');
  const call = await logOutreach(p, pin, { kind: 'call', on: '2026-12-03', body: 'Left a voicemail.' }, user);
  assert.equal(call.status, 'contacted');
  const o = await getOutreach(p, pin);
  assert.equal(o.status, 'contacted');
  assert.deepEqual(o.entries.map((e) => [e.kind, e.on, e.body]), [['call', '2026-12-03', 'Left a voicemail.'], ['note', '2026-12-01', 'Drove past.']]);
  assert.equal((await one('SELECT saved FROM project_properties WHERE project_id = ?', [p.id])).saved, true, 'contacting a site saves it');
  await assert.rejects(logOutreach(p, pin, { kind: 'fax', body: 'x' }, user), (e) => e.status === 400);
  await assert.rejects(logOutreach(p, pin, { kind: 'call', body: '  ' }, user), (e) => e.status === 400);
  await assert.rejects(logOutreach(p, pin, { kind: 'call', on: 'yesterday', body: 'x' }, user), (e) => e.status === 400);
});

test("an entry can be removed, but not through another project", async () => {
  const p = await createProject({ name: 'test: outreach remove', spec }, user); made.push(p.id);
  const other = await createProject({ name: 'test: outreach other', spec }, user); made.push(other.id);
  const { entry } = await logOutreach(p, pin, { kind: 'email', body: 'Sent an intro.' }, user);
  await assert.rejects(removeOutreach(other, pin, entry.id), (e) => e.status === 404);
  await removeOutreach(p, pin, entry.id);
  assert.equal((await getOutreach(p, pin)).entries.length, 0);
});
