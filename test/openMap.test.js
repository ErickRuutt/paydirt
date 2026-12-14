import { test } from 'node:test';
import assert from 'node:assert/strict';
import { all, one, run } from '../src/db.js';
import { loadedCounties, countiesIn, readBbox, openProject, saveAsProject } from '../src/openMap.js';
import { listProjects, projectCandidates } from '../src/projects.js';
import { lookup } from '../src/lookup.js';

const user = async () => {
  const u = await one('SELECT user_uid, org_uid FROM users ORDER BY created_at LIMIT 1');
  return { uid: `usr_openmaptest_${Date.now()}`, orgUid: u.org_uid };
};
const drop = (id) => run('DELETE FROM projects WHERE id = ?', [id]);

test('readBbox takes a west,south,east,north box and refuses anything else', () => {
  assert.deepEqual(readBbox('-123,47,-121,48'), [-123, 47, -121, 48]);
  assert.equal(readBbox('-121,47,-123,48'), null);
  assert.equal(readBbox('nope'), null);
  assert.equal(readBbox(undefined), null);
});

test('every loaded county has a centre inside its outline and bounds', async () => {
  const cs = await loadedCounties();
  assert.ok(cs.length > 0);
  for (const c of cs) {
    assert.ok(c.center[0] >= c.bounds[0] && c.center[0] <= c.bounds[2] && c.center[1] >= c.bounds[1] && c.center[1] <= c.bounds[3], c.name);
    assert.equal(c.outline.length, 17);
    assert.deepEqual(c.outline[0], c.outline[16]);
    // The outline contains the parcels, so it reaches at least as far as their bounds.
    assert.ok(Math.min(...c.outline.map((p) => p[0])) <= c.bounds[0] + 1e-4 && Math.max(...c.outline.map((p) => p[1])) >= c.bounds[3] - 1e-4, c.name);
  }
  const king = cs.find((c) => c.fips === '53033');
  if (king) assert.deepEqual(await countiesIn([king.center[0] - 0.01, king.center[1] - 0.01, king.center[0] + 0.01, king.center[1] + 0.01]).then((f) => f.includes('53033')), true);
});

test('the open map has one working project per person, kept out of the project list', async () => {
  const u = await user();
  const a = await openProject(u), b = await openProject(u);
  try {
    assert.equal(a.id, b.id);
    assert.equal(a.open_map, true);
    assert.ok(!(await listProjects(u.orgUid)).some((p) => p.id === a.id));
  } finally { await drop(a.id); }
});

test('the list is the land in view, largest first, and search looks in the counties given', async () => {
  const u = await user();
  const p = await openProject(u);
  try {
    const c = (await loadedCounties())[0];
    const [w, s, e, n] = c.bounds;
    const box = [w, s, (w + e) / 2, (s + n) / 2];
    const fc = await projectCandidates(p, { bbox: box.join(','), order: 'acres', limit: '50' });
    assert.ok(fc.features.length > 0);
    for (const f of fc.features) {
      const [lng, lat] = f.geometry.coordinates;
      assert.ok(lng >= box[0] && lng <= box[2] && lat >= box[1] && lat <= box[3]);
    }
    const acres = fc.features.map((f) => Number(f.properties.acres));
    assert.deepEqual(acres, [...acres].sort((x, y) => y - x));
    const other = (await loadedCounties()).find((x) => x.fips !== c.fips);
    if (other) {
      const row = await one("SELECT address FROM candidates WHERE county_fips = ? AND length(address) > 10 ORDER BY pin LIMIT 1", [other.fips]);
      const r = await lookup(p, row.address, { counties: [c.fips] });
      assert.ok(!r.parcels.some((x) => x.county_fips === other.fips));
    }
  } finally { await drop(p.id); }
});

test('saving the open map as a project names it, gives it the counties, and starts a fresh one next time', async () => {
  const u = await user();
  const p = await openProject(u);
  let next;
  try {
    await assert.rejects(saveAsProject(p, { name: ' ' }, u), /name/);
    const fips = (await loadedCounties())[0].fips;
    const saved = await saveAsProject(p, { name: 'Open map test project', counties: [fips, '99999'] }, u);
    assert.equal(saved.open_map, false);
    assert.equal(saved.name, 'Open map test project');
    assert.deepEqual(saved.areas.map((a) => [a.county_fips, a.place]), [[fips, null]]);
    assert.ok((await listProjects(u.orgUid)).some((x) => x.id === p.id));
    await assert.rejects(saveAsProject(saved, { name: 'Again' }, u), /already a project/);
    next = await openProject(u);
    assert.notEqual(next.id, p.id);
  } finally { await drop(p.id); if (next) await drop(next.id); }
});
