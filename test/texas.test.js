import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../src/counties.js';
import { stateCode, parseDate, txRow } from '../src/texas.js';

const square = { rings: [[[-97.2, 33.2], [-97.19, 33.2], [-97.19, 33.21], [-97.2, 33.21], [-97.2, 33.2]]] };
const noTowns = { cities: [], cdps: [] };
const town = { cities: [{ name: 'Denton', rings: square.rings, box: [-97.21, 33.19, -97.18, 33.22], center: [-97.195, 33.205] }], cdps: [] };

test('Texas property-type codes read the first code, and exempt codes read as exempt', () => {
  assert.equal(stateCode('D1,E1'), 'D1');
  assert.equal(stateCode('F10'), 'F1');
  assert.equal(stateCode('C2C'), 'C2');
  assert.equal(stateCode('EX-XV'), 'X');
  assert.equal(stateCode(''), null);
});

test('deed dates parse in every source format, and placeholders mean unknown', () => {
  assert.equal(parseDate(20140804).toISOString().slice(0, 10), '2014-08-04');
  assert.equal(parseDate('8-28-2025').toISOString().slice(0, 10), '2025-08-28');
  assert.equal(parseDate('08/18/2025').toISOString().slice(0, 10), '2025-08-18');
  assert.equal(parseDate('2009-01-06').toISOString().slice(0, 10), '2009-01-06');
  assert.equal(parseDate('12-31-1900'), null);
  assert.equal(parseDate('1970-01-01'), null);
  assert.equal(parseDate(19700101), null);
});

test('land outside city limits has no zoning; inside a city it is unread', () => {
  const p = { fips: '48121', id: 7, geometry: square, acres: 3, land: 90000, impr: 0, stateCode: 'D1', owner: 'SMITH, JO', mailCity: 'Chicago', mailState: 'IL', deedDate: '2001-05-01' };
  const out = txRow(p, noTowns);
  assert.equal(out.pin, '48121-7');
  assert.equal(out.zoning, 'NONE');
  assert.equal(out.zoning_basis, 'state-law');
  assert.equal(out.sports_verdict, 'permitted');
  assert.equal(out.out_of_state, true);
  assert.equal(out.current_use, 'Agriculture');
  assert.equal(out.deed_date, '2001-05-01');
  assert.ok(out.years_held > 20);
  const inCity = txRow(p, town);
  assert.equal(inCity.city, 'DENTON');
  assert.equal(inCity.zoning_basis, null);
  assert.equal(inCity.sports_verdict, 'unknown');
});

test('public owners and exempt parcels are excluded', () => {
  const base = { fips: '48439', id: 1, geometry: square, acres: 2, land: 50000, impr: 0, stateCode: 'C1' };
  assert.equal(txRow({ ...base, owner: 'FRISCO, CITY OF' }, noTowns).excluded, 'public or tax-exempt owner');
  assert.equal(txRow({ ...base, owner: 'PONDER ISD' }, noTowns).excluded, 'public or tax-exempt owner');
  assert.equal(txRow({ ...base, owner: 'LONE STAR LAND LLC' }, noTowns).excluded, null);
});

test('acreage: the shape wins when the roll more than doubles it', async () => {
  const { trueAcres } = await import('../src/texas.js');
  const shape = trueAcres(null, square); // the test square, about 255 acres
  assert.ok(shape > 200 && shape < 300);
  assert.equal(trueAcres(615589.92, square), shape); // impossible figure
  assert.equal(trueAcres(300, square), 300); // close enough: keep the roll
  assert.equal(trueAcres(100, square), 100); // shape bigger: keep the roll
  assert.equal(trueAcres(615589.92, { type: 'Polygon', coordinates: square.rings }), shape); // stored GeoJSON
});
