import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countyOf, fipsForCounty, allCounties } from '../src/counties.js';
import { boulderRow, boulderZone, mailParts } from '../src/colorado.js';

// About 5 acres near Niwot.
const square = { rings: [[[-105.17, 40.1], [-105.1675, 40.1], [-105.1675, 40.102], [-105.17, 40.102], [-105.17, 40.1]]] };
const noTowns = { cities: [], cdps: [] };
const base = { AccountNo: 'R0057837', ParcelNo: '131500000009', AccountType: 'VACANT LAND', EstLandAcres: 5.1, OwnerName: 'MABIE RANCH LLC',
  MailingAddress: '3184 20 MILE RD  CEDAR SPRINGS, MI 49319 ', city: 'UNINCORPORATED', str_num: '700', str_pfx: null, str: 'COYOTE HILL', str_sfx: 'RD', str_unit: null };
const acct = (over = {}) => ({ AccountNo: 'R0057837', AccountType: 'VACANT LAND', land: 250000, impr: 0, deed: new Date(Date.UTC(2017, 8, 28)), mail: null, ...over });

test('Boulder County is a script-loaded Colorado county', () => {
  const c = countyOf('08013');
  assert.equal(c.state, 'CO');
  assert.equal(c.loadedByScript, true);
  assert.equal(fipsForCounty('Boulder County, CO'), '08013');
  assert.equal(fipsForCounty('Boulder County, Colorado'), '08013');
  assert.ok(allCounties().some((x) => x.fips === '08013' && x.state === 'CO'));
});

test('the roll’s one-line mailing address splits on its double space', () => {
  assert.deepEqual(mailParts('1125 MAPLE CT  BROOMFIELD, CO 80020-1049 '), { street: '1125 MAPLE CT', city: 'BROOMFIELD', state: 'CO' });
  assert.deepEqual(mailParts('PO BOX 25287 DENVER, CO 80225'), { street: null, city: null, state: 'CO' });
  assert.equal(mailParts('NO ADDRESS'), null);
});

test('a vacant Boulder parcel maps owner, mail, deed, values and county zone', () => {
  const r = boulderRow(base, [acct()], square, noTowns, { code: 'A', name: 'Agricultural', place: 'Boulder County' });
  assert.equal(r.pin, '08013-131500000009');
  assert.equal(r.address, '700 COYOTE HILL RD');
  assert.equal(r.mail_address, '3184 20 MILE RD');
  assert.equal(r.mail_city_state, 'CEDAR SPRINGS MI');
  assert.equal(r.out_of_state, true);
  assert.equal(r.deed_date, '2017-09-28');
  assert.equal(r.land_value, 250000);
  assert.equal(r.zoning, 'A');
  assert.equal(r.zone_name, 'Agricultural');
  assert.equal(r.zoning_place, 'Boulder County');
  assert.equal(r.excluded, null);
  assert.equal(r.owner_type, 'llc');
  assert.ok(JSON.parse(r.tags).includes('vacant-land'));
  assert.equal(r.present_use, 'Vacant land');
});

test('the split owner address wins over the one-line address', () => {
  const r = boulderRow(base, [acct({ mail: { street: 'PO BOX 12', city: 'NIWOT', state: 'CO' } })], square, noTowns);
  assert.equal(r.mail_city_state, 'NIWOT CO');
  assert.equal(r.out_of_state, false);
});

test('accounts fold into one parcel: values add up, the land account sets the type and deed', () => {
  const r = boulderRow(base, [acct({ AccountType: 'RESIDENTIAL', land: 300000, impr: 500000 }),
    acct({ AccountNo: 'M1', AccountType: 'MANUFACTURED HOME', land: 0, impr: 40000, deed: new Date(Date.UTC(2024, 0, 1)) })], square, noTowns);
  assert.equal(r.present_use, 'Residential');
  assert.equal(r.land_value, 300000);
  assert.equal(r.impr_value, 540000);
  assert.equal(r.deed_date, '2017-09-28');
});

test('exempt, state-assessed and mineral-only parcels leave search; farm land is flagged', () => {
  assert.equal(boulderRow(base, [acct({ AccountType: 'EXEMPT' })], square, noTowns).excluded, 'public or tax-exempt owner');
  assert.equal(boulderRow(base, [acct({ AccountType: 'STATE ASSESSED' })], square, noTowns).excluded, 'utility property');
  assert.equal(boulderRow(base, [acct({ AccountType: 'MINERALS' })], square, noTowns).excluded, 'mineral or building-only account');
  assert.equal(boulderRow(base, [acct({ land: 0, impr: 0 })], square, noTowns).excluded, 'no assessed value (public land, roads or water)');
  const farm = boulderRow(base, [acct({ AccountType: 'AGRICULTURAL', land: 600 })], square, noTowns);
  assert.equal(farm.excluded, null);
  assert.equal(farm.current_use, 'Agriculture');
  assert.ok(JSON.parse(farm.signals).some((s) => s.includes('agricultural land')));
  assert.equal(boulderRow(base, [acct({ AccountType: 'NATURAL RESRC' })], square, noTowns).present_use, 'Natural resource land');
});

test('inside a town the county map only names the town, and the row says its map isn’t loaded', () => {
  const box = [-105.2, 40.0, -105.1, 40.2];
  const rings = [[[-105.2, 40.0], [-105.1, 40.0], [-105.1, 40.2], [-105.2, 40.2], [-105.2, 40.0]]];
  assert.deepEqual(boulderZone([{ code: 'XLG', name: 'Longmont', rings, box }], -105.168, 40.101), { town: 'Longmont' });
  assert.deepEqual(boulderZone([{ code: 'RR', name: 'Rural Residential', rings, box }], -105.168, 40.101), { code: 'RR', name: 'Rural Residential', place: 'Boulder County' });
  assert.equal(boulderZone([], -105.168, 40.101), null);
  const r = boulderRow(base, [acct()], square, noTowns, { town: 'Longmont' });
  assert.equal(r.zoning, null);
  assert.equal(r.zoning_place, null);
  assert.match(r.sports_note, /Longmont’s zoning map isn’t loaded yet/);
  assert.match(boulderRow(base, [acct()], square, noTowns).sports_note, /No zoning map/);
});
