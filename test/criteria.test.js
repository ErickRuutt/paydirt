import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSpec, compileSpec, failedRequirements, failedChecks, INCOME_LEVELS, INCOME_TARGETS } from '../src/spec.js';
import { specToChips, applyChipEdit } from '../src/chips.js';

// Field House's stored spec (production, Nov 21 2026).
const FIELD_HOUSE = {
  version: 1,
  uses: [{ use: 'sports_facility', role: 'primary' }],
  areas: ['WA:King'],
  requirements: [
    { field: 'zoning.sports_facility', value: ['permitted', 'conditional', 'unknown'], why: '' },
    { field: 'acres', value: [5, 80], why: '' },
  ],
  preferences: [
    { field: 'zoning.sports_facility', weight: 18, params: { points: { permitted: 100, conditional: 67, unknown: 33, prohibited: 0 } }, why: '' },
    { field: 'acres', weight: 12, params: { min: 13, max: 40, nearRange: 50, outOfRange: 17 }, why: '' },
    { field: 'vacancy', weight: 10, params: { vacant: 100, lightlyBuilt: 48 }, why: '' },
    { field: 'owner_signals', weight: 35, params: { points: { held_30y: 35, held_20y: 25 } }, why: '' },
    { field: 'hh200k_10mi', weight: 25, params: { target: 60000 }, why: '' },
    { field: 'business_on_site', weight: 10, params: { anchor: 0, operating: 15, closing: 65, emptyBuilding: 70, none: 100, cap: 40 }, why: '' },
  ],
};
const spec = () => normalizeSpec(structuredClone(FIELD_HOUSE)).spec;
const chip = (s, key) => specToChips(s).find((c) => c.key === key);

test('Field House reads as chips: Size has both a must range and a nice target', () => {
  const size = chip(spec(), 'size');
  assert.deepEqual(size.must.acres, [5, 80]);
  assert.equal(size.nice.params.acres.min, 13);
  assert.equal(size.nice.params.acres.max, 40);
});

test('importance labels come from the nearest of 10 / 25 / 50', () => {
  const s = spec();
  assert.equal(chip(s, 'zoning').nice.importance, 'some'); // 18
  assert.equal(chip(s, 'size').nice.importance, 'little'); // 12
  assert.equal(chip(s, 'sell').nice.importance, 'some'); // 35
  assert.equal(chip(s, 'families').nice.importance, 'some'); // 25
  assert.equal(chip(s, 'site').nice.importance, 'some'); // vacancy 10 + business 10 = 20
});

test('all five standard chips are present, unset ones included', () => {
  const keys = specToChips(spec()).filter((c) => c.standard).map((c) => c.key);
  assert.deepEqual(keys, ['size', 'where', 'zoning', 'site', 'sell']);
  assert.equal(chip(spec(), 'where').must, null);
});

test('editing only the Size range keeps its stored weight', () => {
  const next = applyChipEdit(spec(), 'size', { must: { acres: [10, 60] }, nice: { importance: 'little', params: { acres: { min: 15, max: 30 } } } });
  const pref = next.preferences.find((p) => p.field === 'acres');
  assert.equal(pref.weight, 12);
  assert.equal(pref.params.min, 15);
  assert.deepEqual(next.requirements.find((r) => r.field === 'acres').value, [10, 60]);
});

test('changing importance rewrites the weight; multi-field chips keep their ratio', () => {
  let next = applyChipEdit(spec(), 'size', { must: { acres: [5, 80] }, nice: { importance: 'lot', params: {} } });
  assert.equal(next.preferences.find((p) => p.field === 'acres').weight, 50);
  next = applyChipEdit(spec(), 'site', { must: null, nice: { importance: 'lot', params: {} } });
  const w = Object.fromEntries(next.preferences.filter((p) => ['vacancy', 'business_on_site'].includes(p.field)).map((p) => [p.field, p.weight]));
  assert.deepEqual(w, { vacancy: 25, business_on_site: 25 });
});

test('untouched chips round-trip unchanged', () => {
  const next = applyChipEdit(spec(), 'size', { must: { acres: [5, 80] }, nice: { importance: 'little', params: {} } });
  assert.deepEqual(next.preferences.filter((p) => p.field !== 'acres'), spec().preferences.filter((p) => p.field !== 'acres'));
});

test('"Doesn\'t matter" clears a chip', () => {
  const next = applyChipEdit(spec(), 'size', { must: null, nice: null });
  assert.equal(chip(next, 'size').must, null);
  assert.equal(chip(next, 'size').nice, null);
});

test('a spec with only Must criteria saves, and every match scores 100', () => {
  const { spec: s, errors } = normalizeSpec({ requirements: [{ field: 'acres', value: [5, 80] }], preferences: [] });
  assert.deepEqual(errors, []);
  assert.match(compileSpec(s).scoreExpr, /100/);
  // The wrapper always contains 100, so pin the whole expression: a constant full score, no sub-scores.
  assert.equal(compileSpec(s).scoreExpr, 'GREATEST(0, LEAST(100, ROUND(100)))::int');
  assert.deepEqual(compileSpec(s).subscores, []);
  const weighted = normalizeSpec({ requirements: [{ field: 'acres', value: [5, 80] }], preferences: [{ field: 'acres', weight: 25 }] }).spec;
  assert.notEqual(compileSpec(weighted).scoreExpr, compileSpec(s).scoreExpr);
});

test('legacy zoning.sports_facility specs normalize to generic zoning while preserving scoring', () => {
  const k = compileSpec(spec());
  assert.deepEqual(k.subscores.map((x) => [x.field, x.weight]), [
    ['zoning', 18], ['acres', 12], ['vacancy', 10], ['owner_signals', 35], ['hh200k_10mi', 25], ['business_on_site', 10],
  ]);
  assert.equal(k.scoreExpr, 'GREATEST(0, LEAST(100, ROUND(LEAST(s0 * 0.16363636363636364 + s1 * 0.10909090909090909 + s2 * 0.09090909090909091'
    + ' + s3 * 0.3181818181818182 + s4 * 0.22727272727272727 + s5 * 0.09090909090909091,'
    + ' CASE WHEN tags LIKE \'%"operating-business"%\' AND tags NOT LIKE \'%"closing-tenant"%\' THEN 40 ELSE 100 END))))::int');
  assert.deepEqual(k.scoreParams, [100, 67, 0, 33, 13, 40, 7.8, 13, 50, 17, 100, 48, 35, 25, 25, 30, 20, 15, -25, 15, 10, 15, 60000, 65, 0, 15, 70, 100]);
});

test('re-saving any chip with its current values leaves the spec exactly as it was', () => {
  const s = spec();
  for (const c of specToChips(s)) {
    const edit = { must: c.must, nice: c.nice ? { importance: c.nice.importance, params: c.nice.params } : null };
    const next = applyChipEdit(s, c.key, edit);
    assert.deepEqual(next.requirements, s.requirements, `requirements after re-saving ${c.key}`);
    assert.deepEqual(next.preferences, s.preferences, `preferences after re-saving ${c.key}`);
    assert.deepEqual(next, s, `spec after re-saving ${c.key}`);
  }
});

test('a new field on a chip is added after the existing ones, which keep their places', () => {
  const next = applyChipEdit(spec(), 'site', { must: { vacant: true }, nice: { importance: 'some', params: {} } });
  assert.deepEqual(next.requirements.map((r) => r.field), ['zoning', 'acres', 'vacant']);
  assert.deepEqual(next.preferences.map((p) => p.field), spec().preferences.map((p) => p.field));
});

test('a new project with no use does not default to sports_facility or King County', () => {
  const { spec: s, errors } = normalizeSpec({ requirements: [{ field: 'acres', value: [2, 10] }], preferences: [] });
  assert.deepEqual(errors, []);
  assert.deepEqual(s.uses, []);
  assert.deepEqual(s.areas, []);
});

test('pending criteria keep known keys and reject unknown ones', () => {
  const ok = normalizeSpec({ ...FIELD_HOUSE, pending: [{ key: 'drive_time', value: 'Within 30 min of Redmond' }] });
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.spec.pending, [{ key: 'drive_time', value: 'Within 30 min of Redmond' }]);
  const bad = normalizeSpec({ ...FIELD_HOUSE, pending: [{ key: 'teleport', value: 'x' }] });
  assert.ok(bad.errors.length > 0);
});

// Search reaches sites the criteria hide; each comes back with the reason it is hidden.
const row = (over = {}) => ({ acres: 26.3, sports_verdict: 'permitted', city: null, postal_city: 'REDMOND', present_use: 'Vacant(Single-family)',
  years_held: 25, signals: '[]', out_of_state: false, absentee: false, tags: '[]', hh200k_10mi: 50000, land_value: 1000000, ...over });

test('a site outside 5–80 acres is hidden by size', () => {
  const fails = failedChecks(spec(), row({ acres: 3.2 }));
  assert.deepEqual(fails.map((f) => f.field), ['acres']);
  assert.match(fails[0].reason, /acres/i);
  assert.deepEqual(failedRequirements(spec(), row({ acres: 3.2 })), [fails[0].reason]);
  assert.deepEqual(failedChecks(spec(), row()), []);
});

test('a Must "likely to sell" chip hides sites without the chosen signs', () => {
  const s = { ...spec(), requirements: [...spec().requirements, { field: 'owner_signals', value: ['held_20y'], why: '' }] };
  const fails = failedChecks(s, row({ years_held: 3 }));
  assert.deepEqual(fails.map((f) => f.field), ['owner_signals']);
  assert.match(fails[0].reason, /likely to sell/i);
  assert.deepEqual(failedChecks(s, row({ years_held: 25 })), []);
});

test('owner signals in JS mirror the SQL conditions', () => {
  const must = (keys) => ({ ...spec(), requirements: [{ field: 'owner_signals', value: keys, why: '' }] });
  const passes = (keys, r) => failedChecks(must(keys), row(r)).length === 0;
  assert.equal(passes(['held_20y'], { years_held: 30 }), false); // 30+ is the other bucket
  assert.equal(passes(['held_30y'], { years_held: 30 }), true);
  assert.equal(passes(['held_30y'], { years_held: null }), false);
  assert.equal(passes(['recently_inherited'], { signals: '["Recently inherited (2024)"]' }), true);
  assert.equal(passes(['inherited'], { signals: '["Recently inherited (2024)"]' }), false);
  assert.equal(passes(['inherited'], { signals: ['Inherited in 1998'] }), true);
  assert.equal(passes(['absentee'], { absentee: true, out_of_state: true }), false);
  assert.equal(passes(['absentee'], { absentee: true, out_of_state: null }), true);
  assert.equal(passes(['out_of_state', 'no_market_sale'], { signals: '["No market sale on record"]' }), true);
});

// ---------- Nearby households: the income level is a setting, not fixed at $200k ----------
const hh = (params) => {
  const s = normalizeSpec({ requirements: [], preferences: [{ field: 'hh200k_10mi', weight: 100, ...(params ? { params } : {}) }] }).spec;
  return { pref: s.preferences[0], sql: compileSpec(s) };
};

test('nearby households rank at the chosen income level, with that level\'s own target', () => {
  const { pref, sql } = hh({ income: 100 });
  assert.equal(pref.params.income, 100);
  assert.equal(pref.params.target, INCOME_TARGETS[100]);
  assert.match(sql.scoreSelect, /hh_income_10mi::jsonb->>'100'/);
  assert.doesNotMatch(sql.scoreSelect, /hh200k_10mi/);
  assert.equal(sql.subscores[0].label, '$100k+ households within 10 mi');
});

test('a spec saved before income levels existed still ranks by $200k+ with its own target', () => {
  const { pref, sql } = hh({ target: 45000 });
  assert.deepEqual(pref.params, { target: 45000, income: 200 });
  assert.match(sql.scoreSelect, /hh_income_10mi::jsonb->>'200'\)::float, c\.hh200k_10mi/); // falls back to the old column
});

test('an income level Paydirt holds no counts for falls back to $200k', () => {
  assert.equal(hh({ income: 90 }).pref.params.income, 200);
});

test('every income level has a target, and lower incomes need more households for a full score', () => {
  const t = INCOME_LEVELS.map((k) => INCOME_TARGETS[k]);
  assert.ok(t.every((v) => v > 0));
  assert.deepEqual(t, [...t].sort((a, b) => b - a));
});
