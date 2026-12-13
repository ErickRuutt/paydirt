import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectUseInfo, USE_BY_KEY } from '../src/uses.js';
import { atlasVerdictForUse, atlasNoteForUse, zoningSqlFor } from '../src/zoningResolve.js';

test('standard, custom and legacy specs resolve to the right project use', () => {
  assert.equal(projectUseInfo({ uses: [{ use: 'multifamily', role: 'primary' }] }).key, 'multifamily');
  assert.deepEqual(projectUseInfo({ uses: [{ use: 'multifamily', role: 'primary' }] }).atlasKeys, ['residential']);

  const carWash = projectUseInfo({ uses: [{ use: 'custom', label: 'a car wash', role: 'primary' }] });
  assert.equal(carWash.key, 'custom:a_car_wash');
  assert.equal(carWash.phrase, 'a car wash');
  assert.deepEqual(carWash.atlasKeys, []);

  // Legacy project saved before use-agnostic zoning: default sports_facility alongside pending.other_use_zoning.
  const agri = projectUseInfo({
    uses: [{ use: 'sports_facility', role: 'primary' }],
    requirements: [{ field: 'acres', value: [5, 80] }],
    preferences: [],
    pending: [{ key: 'other_use_zoning', value: 'Zoning that allows an agritourism business' }],
  });
  assert.equal(agri.isCustom, true);
  assert.match(agri.phrase, /agritourism/);

  // Empty spec never defaults to sports_facility.
  assert.equal(projectUseInfo({ uses: [], requirements: [], preferences: [] }).key, null);
});

test('WA Zoning Atlas verdicts combine single, any-of, and both-of use mappings honestly', () => {
  // Single column: housing
  assert.equal(atlasVerdictForUse({ residential: 'P' }, USE_BY_KEY.multifamily).verdict, 'permitted');
  assert.equal(atlasVerdictForUse({ residential: 'LA' }, USE_BY_KEY.multifamily).verdict, 'conditional');
  assert.equal(atlasVerdictForUse({ residential: 'X' }, USE_BY_KEY.multifamily).verdict, 'prohibited');
  assert.equal(atlasVerdictForUse({ residential: 'U' }, USE_BY_KEY.multifamily).verdict, 'unknown');

  // Any-of: commercial (office OR retail)
  assert.equal(atlasVerdictForUse({ office: 'X', retail: 'P' }, USE_BY_KEY.commercial).verdict, 'permitted');
  assert.equal(atlasVerdictForUse({ office: 'C', retail: 'X' }, USE_BY_KEY.commercial).verdict, 'conditional');
  assert.equal(atlasVerdictForUse({ office: 'X', retail: 'X' }, USE_BY_KEY.commercial).verdict, 'prohibited');
  assert.equal(atlasVerdictForUse({ office: 'X', retail: 'U' }, USE_BY_KEY.commercial).verdict, 'unknown');

  // Both-of: mixed-use (residential AND retail)
  assert.equal(atlasVerdictForUse({ residential: 'P', retail: 'P' }, USE_BY_KEY.mixed).verdict, 'permitted');
  assert.equal(atlasVerdictForUse({ residential: 'P', retail: 'C' }, USE_BY_KEY.mixed).verdict, 'conditional');
  assert.equal(atlasVerdictForUse({ residential: 'P', retail: 'X' }, USE_BY_KEY.mixed).verdict, 'prohibited');
  assert.equal(atlasVerdictForUse({ residential: 'P', retail: 'U' }, USE_BY_KEY.mixed).verdict, 'unknown');

  // Uses the atlas does not cover stay unknown (never guessed).
  assert.equal(atlasVerdictForUse({ residential: 'P', retail: 'P' }, USE_BY_KEY.gas).verdict, 'unknown');
  assert.equal(atlasVerdictForUse({ residential: 'P', retail: 'P' }, USE_BY_KEY.sports_facility).verdict, 'unknown');
});

test('atlas notes name the column, place and code read date', () => {
  const note = atlasNoteForUse({ warehouse: 'P', light_industrial: 'C' }, USE_BY_KEY.industrial, { place: 'Kent', codeReadAt: '2024-09-01' });
  assert.match(note, /Warehouse and distribution: permitted/);
  assert.match(note, /Kent/);
  assert.match(note, /2024-09-01/);
});

test('zoning SQL resolution joins zone_atlas only for atlas-covered uses and keeps sports legacy isolated', () => {
  const housing = zoningSqlFor(USE_BY_KEY.multifamily);
  assert.match(housing.joinsSql, /LEFT JOIN zoning_rules zr/);
  assert.match(housing.joinsSql, /LEFT JOIN zone_atlas za/);
  assert.deepEqual(housing.joinParams, ['multifamily']);
  assert.doesNotMatch(housing.verdictExpr, /sports_verdict/);

  const hotel = zoningSqlFor(USE_BY_KEY.hotel);
  assert.match(hotel.joinsSql, /LEFT JOIN zoning_rules zr/);
  assert.doesNotMatch(hotel.joinsSql, /zone_atlas/);
  assert.deepEqual(hotel.joinParams, ['hotel']);
  assert.doesNotMatch(hotel.verdictExpr, /sports_verdict/);

  const sports = zoningSqlFor(USE_BY_KEY.sports_facility);
  assert.match(sports.verdictExpr, /sports_verdict/);
  assert.doesNotMatch(sports.joinsSql, /zone_atlas/);
});
