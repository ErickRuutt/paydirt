import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanName, ownerKey } from '../src/owners.js';
import { ownerType } from '../src/tenants.js';

test('one company, however the roll spells it', () => {
  assert.equal(ownerKey('D R HORTON - TEXAS LTD'), 'DR HORTON TEXAS LTD');
  assert.equal(ownerKey('D.R. Horton-Texas, Ltd.'), 'DR HORTON TEXAS LTD');
  assert.equal(cleanName('EVANTAGE DEVELOPERS LLC &'), 'EVANTAGE DEVELOPERS LLC');
  assert.equal(cleanName('SMITH JOHN ET AL'), 'SMITH JOHN');
});

test('people need a mailing address; confidential owners get no key', () => {
  assert.equal(ownerKey('RALPH & ELIZABETH SCHULTE', '1104 Mount Gilead Rd'), 'RALPH & ELIZABETH SCHULTE | 1104 MOUNT GILEAD RD');
  assert.equal(ownerKey('RALPH & ELIZABETH SCHULTE', null), null);
  assert.equal(ownerKey('CONFIDENTIAL OWNER', '1 Main St'), null);
  assert.equal(ownerKey('', '1 Main St'), null);
});

test('owner types: public bodies, partnerships, and company markers over place words', () => {
  for (const n of ['U S A', 'WATER BOARD', 'DALLAS AREA RAPID TRANSIT', 'MANSFIELD ISD', 'TULALIP TRIBES OF WASHINGTON', 'CITY OF KRUM']) assert.equal(ownerType(n), 'government', n);
  for (const n of ['COUNTY ROAD 174 LLC', 'SL6 DESIGN DISTRICT LP']) assert.notEqual(ownerType(n), 'government', n);
  assert.equal(ownerType('TALLEY RANCH MANAGEMENT LTD'), 'company');
  assert.equal(ownerType('VICTORIA SENIOR HOMES LLC'), 'llc');
  assert.equal(ownerType('CHRISTINA & CURTIS HILGENDORF'), 'individual');
});

test('"The" is dropped, institutions are not people, spaced ISDs and named districts are public', () => {
  assert.equal(ownerKey('UNIVERSITY OF DALLAS THE'), ownerKey('UNIVERSITY OF DALLAS'));
  assert.equal(ownerType('UNIVERSITY OF DALLAS'), 'company');
  for (const n of ['GARLAND I S D', 'CARROLLTON FARMERS BRANCH']) assert.equal(ownerType(n), 'government', n);
});

test('homeowners associations are recognized however they write it', async () => {
  const { isHoa } = await import('../src/tenants.js');
  for (const n of ['MIRA VISTA HOA INC', "VENTANA HOMEOWNER'S ASSOCIATION", 'TIMARRON OWNERS ASSN INC', 'VIRIDIAN RESIDENTIAL ASSOCIATION INC', 'SENDERA RANCH MASTER ASSOCIATION INC']) assert.ok(isHoa(n), n);
  for (const n of ['RR TOWN CENTER ASSOCIATES LLC', 'SILVER SPUR RANCH LLC', 'TEXAS CONFERENCE ASSN OF SDA']) assert.ok(!isHoa(n), n);
});
