import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../src/counties.js';
import { stateCode, parseDate, txRow, TX_COUNTIES } from '../src/texas.js';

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

test('vendor (BIS) rolls: ag land, confidential owners and the mailing line', async () => {
  const { bisParcel } = await import('../src/texas.js');
  const a = { prop_id: 96308, file_as_name: 'YOUNGBLOOD LTD', legal_acreage: 28.467, land_val: 0, imprv_val: 0, market: 411350,
    situs_num: '100', situs_street: 'FM 113', situs_city: 'MILLSAP', addr_line1: 'PO BOX 367', addr_line2: '', addr_city: 'MILLSAP', addr_state: 'TX', Deed_Date: '07/31/2012' };
  const p = bisParcel(a);
  assert.equal(p.agFlag, true); // $0 land under a $411k market value: the value is ag market value
  assert.equal(p.land, 411350);
  assert.equal(p.mailAddress, 'PO BOX 367');
  assert.equal(p.situs, '100 FM 113');
  const row = txRow({ ...p, fips: '48367', geometry: square }, noTowns);
  assert.equal(row.current_use, 'Agriculture');
  assert.equal(row.deed_date, '2012-07-31');
  assert.equal(row.excluded, null);
  assert.equal(bisParcel({ ...a, land_val: 90000, imprv_val: 10000, market: 100000 }).agFlag, false);
  assert.equal(bisParcel({ ...a, addr_line1: 'C/O J SMITH', addr_line2: '12 MAIN ST' }).mailAddress, '12 MAIN ST');
  assert.equal(txRow({ ...bisParcel({ ...a, file_as_name: null }), fips: '48367', geometry: square }, noTowns).owner_name, null);
});

test('rolls without a property-type code read utility land from the owner name', () => {
  const base = { fips: '48367', id: 2, geometry: square, acres: 5, land: 50000, impr: 0 };
  assert.equal(txRow({ ...base, owner: 'ONCOR ELECTRIC DELIVERY CO LLC' }, noTowns).excluded, 'utility property');
  assert.equal(txRow({ ...base, owner: 'TRI-COUNTY ELECTRIC COOPERATIVE INC' }, noTowns).excluded, 'utility property');
  assert.equal(txRow({ ...base, owner: 'WEATHERFORD RANCH LLC' }, noTowns).excluded, null);
});

test('county copies of the roll (Ellis, Rockwall) map owner, values and deed date', async () => {
  const { rollParcel } = await import('../src/texas.js');
  const p = rollParcel({ pid: 156596, fileasname: 'PRA PRAIRIE RIDGE LP', legalacre: 34.6962, ownerland: 362228, ownerimpro: 0, ownermarke: 362228,
    owneraddr: '1 COWBOYS WAY', ownersuite: 'STE 100', ownercity: 'DALLAS', ownerstate: 'TX', deeddt: 1671148800000, streetnum: null, streetnam: 'FM 664' });
  assert.equal(p.mailAddress, '1 COWBOYS WAY STE 100');
  assert.equal(p.situs, 'FM 664');
  const row = txRow({ ...p, fips: '48139', geometry: square }, noTowns);
  assert.equal(row.deed_date, '2022-12-16');
  assert.equal(row.owner_name, 'PRA PRAIRIE RIDGE LP');
});

test('Hunt: withheld values stay blank and keep the parcel in search', () => {
  const p = TX_COUNTIES[48231].map({ prop_id: 30934, file_as_name: 'D R HORTON - TEXAS LTD', legal_acreage: 50.017, land_val: 0, imprv_val: 0, market: 0,
    addr_line1: '4306 MILLER RD', addr_city: 'ROWLETT', addr_state: 'TX', Deed_Date: '09/13/2021' });
  const row = txRow({ ...p, fips: '48231', geometry: square }, noTowns);
  assert.equal(row.excluded, null);
  assert.equal(row.land_value, null);
  assert.equal(row.impr_value, null);
  assert.equal(row.current_use, null);
  assert.ok(!JSON.parse(row.tags).includes('vacant-land'));
});

test('reservoir, wildlife and power-plant land leaves search', () => {
  const base = { fips: '48257', id: 3, geometry: square, acres: 900, land: 50000, impr: 0 };
  assert.equal(txRow({ ...base, owner: 'TARRANT CO WATER CONTROL' }, noTowns).excluded, 'public or tax-exempt owner');
  assert.equal(txRow({ ...base, owner: 'CEDAR CREEK LAKE' }, noTowns).excluded, 'public or tax-exempt owner');
  assert.equal(txRow({ ...base, owner: 'TEXAS PARKS & WILDLIFE DEPT' }, noTowns).excluded, 'public or tax-exempt owner');
  assert.equal(txRow({ ...base, owner: 'COMANCHE PEAK POWER COMPANY LLC' }, noTowns).excluded, 'utility property');
  assert.equal(txRow({ ...base, owner: 'ELLIS COUNTY HOLDINGS LLC' }, noTowns).excluded, null);
});
