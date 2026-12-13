import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zonesMatch, cityOnlyZone, atlasVerdict, atlasKind, atlasJurisdiction, shapeIndex, zoneRow } from '../src/zoneAtlas.js';

// Cases from the 2026-12-09 spot check of 50 random 5+ acre parcels in King and Clallam counties.
test('a parcel zone matches the atlas zone despite case, spaces, hyphens and overlay suffixes', () => {
  assert.equal(zonesMatch('RA-5', 'RA-5'), true);
  assert.equal(zonesMatch('ra 5', 'RA-5'), true);
  assert.equal(zonesMatch('R4-8', 'R4-8'), true);
  assert.equal(zonesMatch('RA-10-SO', 'RA-10'), true); // -SO is an overlay on RA-10
  assert.equal(zonesMatch('RA-10-P-SO', 'RA-10'), true);
  assert.equal(zonesMatch('R 9600', 'R 9,600'), true);
  assert.equal(zonesMatch('C/LI', 'CLI'), true);
  assert.equal(zonesMatch('US R1', 'US (R-1)'), true);
});

test("Clallam's city-name-only zones count as no zone on record", () => {
  assert.equal(cityOnlyZone('53009', 'PTANGELES'), true);
  assert.equal(cityOnlyZone('53009', 'Sequim'), true);
  assert.equal(cityOnlyZone('53009', 'R5'), false);
  assert.equal(cityOnlyZone('53033', 'SEQUIM'), false);
});

test('a different zone code is not a match, so the atlas answer is held back', () => {
  assert.equal(zonesMatch('SR-4', 'R-5'), false); // Bellevue renamed its zones after the atlas read its code
  assert.equal(zonesMatch('NR', 'NR3'), false); // the atlas is more specific than the county record
  assert.equal(zonesMatch('R-4', 'R'), false); // a number is part of the zone, not an overlay
  assert.equal(zonesMatch(null, 'R-5'), false);
  assert.equal(zonesMatch('R-5', ''), false);
});

test('atlas use codes become verdicts', () => {
  assert.equal(atlasVerdict('P').verdict, 'permitted');
  assert.equal(atlasVerdict('C').verdict, 'conditional');
  assert.equal(atlasVerdict('LA').verdict, 'conditional');
  assert.equal(atlasVerdict('LA').label, 'Limited or accessory only');
  assert.equal(atlasVerdict('X').verdict, 'prohibited');
  assert.equal(atlasVerdict('U').verdict, 'unknown');
  assert.equal(atlasVerdict(null).verdict, 'unknown');
});

test('atlas general classes become Paydirt kinds of zone; parks and public land get none', () => {
  assert.equal(atlasKind('LIR'), 'residential');
  assert.equal(atlasKind('MR'), 'residential');
  assert.equal(atlasKind('MXU'), 'mixed');
  assert.equal(atlasKind('NRL'), 'resource');
  assert.equal(atlasKind('RUR'), 'rural');
  assert.equal(atlasKind('OS'), null);
  assert.equal(atlasKind('PUB'), null);
  assert.equal(atlasKind(undefined), null);
});

test('atlas jurisdictions use Paydirt keys', () => {
  assert.equal(atlasJurisdiction('53033', 'Unincorporated King County'), '53033:');
  assert.equal(atlasJurisdiction('53009', 'Port Angeles'), '53009:PORT ANGELES');
});

test('a parcel centre finds the zone shape it sits in', () => {
  const sq = (x, y, id) => ({ id, rings: [[[x, y], [x + 0.02, y], [x + 0.02, y + 0.02], [x, y + 0.02], [x, y]]], box: [x, y, x + 0.02, y + 0.02] });
  const find = shapeIndex([sq(-122.1, 47.5, 'a'), sq(-122.08, 47.5, 'b')]);
  assert.equal(find(-122.09, 47.51).id, 'a');
  assert.equal(find(-122.07, 47.51).id, 'b');
  assert.equal(find(-121, 47), null);
});

test('a stored zone keeps only the standards the atlas has', () => {
  const r = zoneRow('53009', { Jurisdiction: 'Sequim', ZoneID: ' R4-8 ', ZoneName: 'RESIDENTIAL', WAZAZoneGeneral: 'LIR', UseResidential: 'P', UseRetail: 'X',
    DimMaxHeight: 25, DenMinLotSizeSqFt: 5400, DimMaxFar: null }, '2024-09-01');
  assert.equal(r.jurisdiction, '53009:SEQUIM');
  assert.equal(r.zone, 'R4-8');
  assert.deepEqual(r.standards, { max_height_ft: 25, min_lot_sqft: 5400 });
  assert.equal(r.uses.residential, 'P');
  assert.equal(r.uses.office, 'U');
  assert.equal(r.code_read_at, '2024-09-01');
});
