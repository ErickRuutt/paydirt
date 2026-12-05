import test from 'node:test';
import assert from 'node:assert/strict';
import { _forTests, USE_TYPES } from '../src/compiler.js';

// A draft as the model returns it, with every nullable field present.
const P = (o) => ({ min: null, max: null, target: null, income: null, kinds: null, signal_points: null, ...o });
const draft = (o = {}) => ({ name: 'n', brief: 'b', use: null, use_text: null, requirements: [], preferences: [], questions: [], pending: [], unsupported: [], summary: 's', ...o });

test('a draft keeps the project type it names', () => {
  const { spec, errors } = _forTests.toSpec(_forTests.Draft.parse(draft({ use: 'commercial' })));
  assert.deepEqual(errors, []);
  assert.deepEqual(spec.uses, [{ use: 'commercial', role: 'primary' }]);
  assert.ok('sports_facility' in USE_TYPES);
});

test('a draft keeps the income level and the kinds of zone to rank', () => {
  const { spec, errors } = _forTests.toSpec(draft({ use: 'retail', preferences: [
    P({ field: 'hh200k_10mi', weight: 50, income: 150, why: 'w' }),
    P({ field: 'zone_kind', weight: 50, kinds: ['commercial', 'mixed'], why: 'w' }),
    P({ field: 'hh200k_10mi', weight: 1, income: 137, why: 'not a level the counts allow' }) ] }));
  assert.deepEqual(errors, []);
  assert.equal(spec.preferences[0].params.income, 150);
  assert.equal(spec.preferences[2].params.income, 200);
  const pts = spec.preferences[1].params.points;
  assert.deepEqual([pts.commercial, pts.mixed, pts.residential, pts.unknown], [100, 100, 0, 50]);
});
