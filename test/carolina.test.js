import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countyOf, fipsForCounty } from '../src/counties.js';
import { wakeRow, cityStateZip, wakeCountyZoneName } from '../src/carolina.js';

// About 5 acres near Holly Springs.
const square = { rings: [[[-78.85, 35.6], [-78.8475, 35.6], [-78.8475, 35.602], [-78.85, 35.602], [-78.85, 35.6]]] };
const town = { cities: [{ name: 'Holly Springs', rings: square.rings, box: [-78.86, 35.59, -78.84, 35.61], center: [-78.849, 35.601] }], cdps: [] };
const noTowns = { cities: [], cdps: [] };
const base = { PIN_NUM: '0695320153', OWNER: 'GURRAM, ANANDA', ADDR1: '108 UTLEY BLUFFS DR', ADDR2: 'HOLLY SPRINGS NC 27540-4452', ADDR3: null,
  DEED_DATE: 1734307200000, DEED_ACRES: 5, CALC_AREA: 5.1, BLDG_VAL: 0, LAND_VAL: 430225, BILLING_CLASS_DECODE: 'Individual', LAND_CLASS_DECODE: 'Vacant',
  EXEMPTDESC: null, SITE_ADDRESS: '7716 BILL LOVE RD', CITY_DECODE: null, ZIPNUM: '27592' };

test('Wake County is a script-loaded North Carolina county', () => {
  const c = countyOf('37183');
  assert.equal(c.state, 'NC');
  assert.equal(c.loadedByScript, true);
  assert.equal(fipsForCounty('Wake County, NC'), '37183');
  assert.equal(fipsForCounty('Wake County, North Carolina'), '37183');
});

test('mailing city line splits into city and state', () => {
  assert.deepEqual(cityStateZip('HOLLY SPRINGS NC 27540-4452'), { city: 'HOLLY SPRINGS', state: 'NC' });
  assert.deepEqual(cityStateZip('NEW YORK, NY 10001'), { city: 'NEW YORK', state: 'NY' });
  assert.equal(cityStateZip('108 UTLEY BLUFFS DR'), null);
});

test('a vacant Wake parcel maps owner, mail, deed, values and zone', () => {
  const r = wakeRow(base, square, town, { code: 'R-30', name: 'Residential', place: 'Wake County' });
  assert.equal(r.pin, '37183-0695320153');
  assert.equal(r.city, 'HOLLY SPRINGS');
  assert.equal(r.mail_address, '108 UTLEY BLUFFS DR');
  assert.equal(r.mail_city_state, 'HOLLY SPRINGS NC');
  assert.equal(r.out_of_state, false);
  assert.equal(r.absentee, false);
  assert.equal(r.deed_date, '2024-12-16');
  assert.equal(r.land_value, 430225);
  assert.equal(r.zoning, 'R-30');
  assert.equal(r.zone_name, 'Residential');
  assert.equal(r.zoning_place, 'Wake County');
  assert.equal(r.excluded, null);
  assert.ok(JSON.parse(r.tags).includes('vacant-land'));
  assert.equal(r.present_use, 'Vacant');
});

test('the mailing street keeps every line before the city line', () => {
  const r = wakeRow({ ...base, ADDR1: 'ATTN: LAND DEPT', ADDR2: 'PO BOX 12', ADDR3: 'DALLAS TX 75201' }, square, noTowns);
  assert.equal(r.mail_address, 'ATTN: LAND DEPT, PO BOX 12');
  assert.equal(r.mail_city_state, 'DALLAS TX');
  assert.equal(r.out_of_state, true);
});

test('HOA, exempt and state-assessed land leave search; farm land is flagged', () => {
  assert.equal(wakeRow({ ...base, LAND_CLASS_DECODE: 'HOA', BILLING_CLASS_DECODE: 'HOME ASSOC' }, square, noTowns).excluded, 'homeowners association common area');
  assert.equal(wakeRow({ ...base, OWNER: 'PULTE HOME COMPANY LLC', BILLING_CLASS_DECODE: 'HOME ASSOC', LAND_CLASS_DECODE: 'Vacant' }, square, noTowns).excluded, 'homeowners association common area');
  assert.equal(wakeRow({ ...base, LAND_CLASS_DECODE: 'EXEMPT', EXEMPTDESC: 'RALEIGH' }, square, noTowns).excluded, 'public or tax-exempt owner');
  assert.equal(wakeRow({ ...base, LAND_CLASS_DECODE: 'Commercial', EXEMPTDESC: 'RELIGIOUS' }, square, noTowns).excluded, 'public or tax-exempt owner');
  assert.equal(wakeRow({ ...base, LAND_CLASS_DECODE: 'State Assessed' }, square, noTowns).excluded, 'utility property');
  assert.equal(wakeRow({ ...base, EXEMPTDESC: 'None' }, square, noTowns).excluded, null);
  assert.equal(wakeRow({ ...base, EXEMPTDESC: 'BUILDERS INVENTORY', BILLING_CLASS_DECODE: 'Business' }, square, noTowns).excluded, null);
  assert.equal(wakeRow({ ...base, LAND_CLASS_DECODE: 'Water/Sewer System' }, square, noTowns).excluded, 'utility property');
  const farm = wakeRow({ ...base, LAND_CLASS_DECODE: 'Agriculture' }, square, noTowns);
  assert.equal(farm.excluded, null);
  assert.equal(farm.current_use, 'Agriculture');
  assert.ok(JSON.parse(farm.signals).some((s) => s.includes('present-use value')));
  assert.equal(wakeRow({ ...base, LAND_CLASS_DECODE: 'Forestry' }, square, noTowns).current_use, 'Forest');
});

test('a parcel with no zoning map says so', () => {
  const r = wakeRow(base, square, noTowns);
  assert.equal(r.zoning, null);
  assert.equal(r.sports_verdict, 'unknown');
  assert.match(r.sports_note, /No zoning map/);
});

test('unincorporated Wake zone codes are named only where the meaning is plain', () => {
  assert.equal(wakeCountyZoneName('R-40W'), 'Residential (water supply watershed)');
  assert.equal(wakeCountyZoneName('CU-GB'), 'General Business, conditional use');
  assert.equal(wakeCountyZoneName('I-2'), 'Heavy Industrial');
  assert.equal(wakeCountyZoneName('HD'), null);
  assert.equal(wakeCountyZoneName('PD'), null);
});

test('a town’s zone outside its limits is not read as the county’s code', async () => {
  const { zonedByAnotherPlace } = await import('../src/zoningReader.js');
  assert.equal(zonedByAnotherPlace('37183', null, 'Raleigh'), true); // Raleigh zones this land, outside its limits
  assert.equal(zonedByAnotherPlace('37183', null, 'Wake County'), false);
  assert.equal(zonedByAnotherPlace('37183', 'RALEIGH', 'Raleigh'), false);
  assert.equal(zonedByAnotherPlace('53033', null, null), false);
});
