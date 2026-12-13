import test from 'node:test';
import assert from 'node:assert/strict';
import { readQuery, projectCounties, lookup } from '../src/lookup.js';
import { all, pool } from '../src/db.js';

test.after(() => pool.end());

test('typed text is read as an address, a house number or a parcel number', () => {
  assert.equal(readQuery('  700   Coyote Hill ').text, '700 Coyote Hill');
  assert.equal(readQuery('700 Coyote Hill').asPin, false); // street words: never matched against parcel numbers
  assert.equal(readQuery('1197-0100-0020').asPin, true);
  assert.equal(readQuery('1197-0100-0020').digits, '119701000020');
  assert.equal(readQuery('700').asPin, false); // a house number, not a parcel number
  assert.equal(readQuery('7').usable, false);
  assert.equal(readQuery('k').usable, false);
  assert.equal(readQuery('ke').usable, true);
});

test('a project searches the counties its areas are in, and nothing wider', () => {
  const p = { areas: [{ county_fips: '53033', place: 'Kenmore' }, { county_fips: '53033', place: 'Bothell' }, { county_fips: '53061', place: null }] };
  assert.deepEqual(projectCounties(p), ['53033', '53061']);
  assert.equal(projectCounties(p, true), null); // "all loaded areas" was chosen
  assert.equal(projectCounties({ areas: [] }), null); // a project with no areas looks everywhere
  assert.equal(projectCounties({ areas: [{ place: 'Somewhere' }] }), null);
});

test('lookup stays inside the project’s counties and says where else a match is', async () => {
  const [row] = await all(`SELECT pin, address, county_fips FROM candidates WHERE address ~ '^[1-9][0-9]+ [A-Z]+ [A-Z]+' AND county_fips IS NOT NULL ORDER BY pin LIMIT 1`);
  if (!row) return; // empty test database
  const [other] = await all('SELECT county_fips FROM candidates WHERE county_fips <> ? AND county_fips IS NOT NULL LIMIT 1', [row.county_fips]);
  const inside = await lookup({ areas: [{ county_fips: row.county_fips, place: null }] }, row.address);
  assert.equal(inside.parcels[0].address, row.address); // the exact address comes first
  assert.ok(inside.parcels.every((p) => p.county_fips === row.county_fips));
  if (!other) return;
  const outside = await lookup({ areas: [{ county_fips: other.county_fips, place: null }] }, row.address);
  assert.ok(outside.parcels.every((p) => p.county_fips === other.county_fips));
  if (!outside.parcels.length && !outside.towns.length && !outside.owners.length) assert.ok(outside.elsewhere.some((e) => e.county_fips === row.county_fips));
  // A parcel number is found with or without its punctuation.
  const byPin = await lookup({ areas: [{ county_fips: row.county_fips, place: null }] }, row.pin.replace(/\D/g, '').slice(-8));
  assert.ok(byPin.parcels.some((p) => p.pin === row.pin));
});

test('owner suggestions never offer a private individual', async () => {
  const [ind] = await all(`SELECT owner_name FROM candidates WHERE owner_type = 'individual' AND length(owner_name) > 8 LIMIT 1`);
  if (!ind) return;
  const r = await lookup({ areas: [] }, ind.owner_name);
  const types = r.owners.length ? await all('SELECT DISTINCT owner_type FROM candidates WHERE owner_name = ANY(?)', [r.owners.map((o) => o.name)]) : [];
  // Every suggested name belongs to at least one organization-owned parcel.
  for (const o of r.owners) assert.ok((await all(`SELECT 1 FROM candidates WHERE owner_name = ? AND owner_type IN ('company','llc','government') LIMIT 1`, [o.name])).length, `${o.name} ${JSON.stringify(types)}`);
});
