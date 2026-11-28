// Runs against the database in .env.local (the Neon dev branch), never production.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { headlineYear, getTown, projectUse, appetiteFinding, sentimentFindings } from '../src/sentiment.js';

after(() => pool.end());

test('the headline permit year skips a year with too few permits to mean anything', () => {
  const y = (report_year, permits) => ({ report_year, permits });
  assert.equal(headlineYear([y(2025, 4), y(2024, 42)]).report_year, 2024);
  assert.equal(headlineYear([y(2025, 30), y(2024, 42)]).report_year, 2025);
  assert.equal(headlineYear([y(2025, 4), y(2024, 6)]).report_year, 2025, 'with no full year, the latest is shown with its count');
  assert.equal(headlineYear([]), null);
});

test('a town Paydirt has not read is a 404, not an empty page', async () => {
  await assert.rejects(getTown('00000:NOWHERE'), (e) => e.status === 404);
});

const town = { id: '53033:KENMORE', name: 'Kenmore', readAt: null };
const reading = (subtype, council, neighbors, case_count = 1) => ({ use: 'multifamily', subtype, council, neighbors, case_count, summary: `${subtype} summary.` });

test('a project made before its type was saved is matched by the use its note names', () => {
  const old = { uses: [{ use: 'sports_facility' }], pending: [{ key: 'other_use_zoning', value: 'zoning that allows multifamily housing' }] };
  assert.deepEqual(projectUse(old), { key: 'multifamily', label: 'multifamily housing' });
  assert.equal(projectUse({ uses: [{ use: 'mixed' }], pending: [{ key: 'other_use_zoning', value: 'zoning that allows a mixed-use building' }] }).key, 'mixed');
  assert.equal(projectUse({ uses: [{ use: 'sports_facility' }], pending: [] }).key, 'sports_facility');
  assert.equal(projectUse({ uses: [{ use: 'sports_facility' }], pending: [{ key: 'other_use_zoning', value: 'zoning that allows a car wash' }] }).key, null, 'a typed-in use matches no reading');
});

test('readings that disagree across kinds of housing are listed kind by kind, never averaged', () => {
  const use = { key: 'multifamily', label: 'multifamily housing' };
  const f = (who, readings) => appetiteFinding('k', 'Label', who, town, use, readings);
  const split = f('council', [reading('market_rate', 'supportive', 'no_evidence', 2), reading('supportive', 'opposed', 'opposed')]);
  assert.equal(split.verdict, 'neutral');
  assert.match(split.finding, /by kind: market-rate: supportive; supportive: opposed\. Judged from 3 past cases\.$/);
  const one = f('council', [reading('supportive', 'opposed', 'opposed')]);
  assert.equal(one.verdict, 'unfavorable');
  assert.equal(one.basis, 'likely', 'a judgment from a few cases is never marked as known');
  // One opposed kind among kinds with no evidence can't speak for the whole type: no red mark, and it says the rest are unknown.
  const partial = f('neighbors', [reading('market_rate', 'supportive', 'no_evidence', 2), reading('supportive', 'opposed', 'opposed')]);
  assert.equal(partial.verdict, 'neutral');
  assert.match(partial.finding, /supportive multifamily housing: opposed\. Judged from 1 past case\. No evidence for the other kinds\.$/);
  assert.equal(f('neighbors', [reading('market_rate', 'supportive', 'no_evidence')]).verdict, 'unknown', 'no evidence is unknown, not neutral');
});

test('a site in a town Paydirt has not read gets two unknown findings, not a guess', async () => {
  const f = await sentimentFindings({ spec: { uses: [{ use: 'multifamily' }], pending: [] } }, { county_fips: '00000', city: 'NOWHERE', address: '1 MAIN ST' });
  assert.deepEqual(f.map((x) => [x.key, x.verdict, x.basis]), [['government', 'unknown', 'unknown'], ['community', 'unknown', 'unknown']]);
  assert.match(f[0].finding, /has not read Nowhere/);
});
