import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zoneKind } from '../src/zoneKind.js';
import { normalizeSpec, compileSpec, failedChecks } from '../src/spec.js';
import { specToChips, applyChipEdit } from '../src/chips.js';

const king = (zoning, city = null) => zoneKind({ county_fips: '53033', city, zoning });

test('unincorporated King County zones get their kind from Title 21A', () => {
  assert.equal(king('RA-5'), 'rural');
  assert.equal(king('RA-10-SO'), 'rural');
  assert.equal(king('A-35'), 'resource');
  assert.equal(king('F'), 'resource');
  assert.equal(king('M'), 'resource');
  assert.equal(king('R-4'), 'residential');
  assert.equal(king('UR'), 'residential');
  assert.equal(king('CB'), 'commercial');
  assert.equal(king('RB-P'), 'commercial');
  assert.equal(king('I'), 'industrial');
});

test('a bare code is never guessed: city zones and unnamed zones have no kind', () => {
  assert.equal(king('R4', 'KENMORE'), null); // a city's own code, not Title 21A
  assert.equal(king('RB', 'KENMORE'), null);
  assert.equal(zoneKind({ county_fips: '53053', city: null, zoning: 'R5', zone_name: null }), null);
  assert.equal(king('MIT'), null); // not in the Title 21A list
  assert.equal(king(''), null);
});

test('a published zone name gives the kind', () => {
  const named = (zone_name) => zoneKind({ county_fips: '53053', zoning: 'X', zone_name });
  assert.equal(named('Rural 10'), 'rural');
  assert.equal(named('Rural Residential'), 'rural');
  assert.equal(named('Agricultural Resource Land'), 'resource');
  assert.equal(named('Designated Forest Land'), 'resource');
  assert.equal(named('Suburban Residential'), 'residential');
  assert.equal(named('Mixed Use District'), 'mixed');
  assert.equal(named('Employment Center'), null); // not clear from the name, so left unknown
});

const spec = (extra) => normalizeSpec({ uses: [{ use: 'commercial', role: 'primary' }], requirements: [], preferences: [], ...extra }).spec;

test('filtering on zone kind never hides a site whose kind is not on record', () => {
  const s = spec({ requirements: [{ field: 'zone_kind', value: ['commercial', 'mixed'] }] });
  assert.match(compileSpec(s).where[0], /c\.zone_kind IS NULL OR c\.zone_kind = ANY/);
  assert.deepEqual(failedChecks(s, { zone_kind: null }), []);
  assert.deepEqual(failedChecks(s, { zone_kind: 'commercial' }), []);
  assert.deepEqual(failedChecks(s, { zone_kind: 'rural' }).map((f) => f.reason), ['Kind of zone: rural']);
});

test('ranking on zone kind: picked kinds score full, others zero, unknown in the middle', () => {
  const s = spec({ preferences: [{ field: 'zone_kind', weight: 100, params: { points: { commercial: 100, mixed: 100 } } }] });
  assert.deepEqual(s.preferences[0].params.points, { residential: 0, commercial: 100, mixed: 100, industrial: 0, rural: 0, resource: 0, unknown: 50 });
  const k = compileSpec(s);
  assert.match(k.scoreSelect, /CASE c\.zone_kind WHEN 'residential'/);
  assert.deepEqual(k.scoreParams, [0, 100, 100, 0, 0, 0, 50]);
});

test('the Kind of zone chip reads and writes the spec', () => {
  const s = spec({});
  assert.equal(specToChips(s).some((c) => c.key === 'zonekind'), false); // not a standard chip
  const next = applyChipEdit(s, 'zonekind', { must: null, nice: { importance: 'lot', params: { zone_kind: { points: { industrial: 100 } } } } });
  const chip = specToChips(next).find((c) => c.key === 'zonekind');
  assert.equal(chip.nice.params.zone_kind.points.industrial, 100);
  assert.equal(chip.must, null);
});
