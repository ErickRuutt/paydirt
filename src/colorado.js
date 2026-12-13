// Colorado counties, starting with Boulder, from the county's own map services.
//
// What Boulder gives: the assessor's account type says what the land is (vacant, agricultural, exempt,
// state assessed), values come per account, and every recorded deed is in a sales table.
// A parcel can carry several accounts (the land, a mobile home on it, a mineral right under it), so accounts
// are folded into one row per parcel.
// Zoning: the county's map covers unincorporated land. Inside a town it only names the town ("XBO" = Boulder),
// because each town keeps its own map; those aren't loaded.
//
// Sources (all free, checked Dec 13, 2026):
//   Parcels – Boulder County Assessor parcel property view (owner, mailing address, acres, account type).
//   Mail    – Boulder County parcel owner layer (the mailing address split into street, city and state).
//   Values  – Boulder County Assessor parcel value view (actual land and building value per account).
//   Deeds   – Boulder County Assessor sales table (every recorded deed per account).
//   Zoning  – Boulder County Land Use Code zoning districts.
import { fetchAll, arcgis, centroid } from './counties.js';
import { townsFor, townOf, inside } from './towns.js';
import { ownerType } from './tenants.js';
import { parseDate, trueAcres } from './texas.js';

const BOCO = 'https://maps.bouldercounty.org/arcgis/rest/services';
const PARCELS = `${BOCO}/CamaView/ParcelPropertyView/MapServer/0`;
const VALUES = `${BOCO}/CamaView/ParcelValueView/MapServer/0`;
const SALES = `${BOCO}/CamaView/PropSearch_SALES/MapServer/1`;
const OWNERS = `${BOCO}/PARCELS/PARCELS_OWNER/MapServer/0`;
const ZONING = `${BOCO}/PLANNING/LUC_ZoningDistricts/MapServer/0`;

const num = (v) => { if (v == null || v === '') return null; const n = Number(String(v).replace(/[$,\s]/g, '')); return Number.isFinite(n) ? n : null; };
const clean = (v) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s || null; };

// Account types that are not the land itself: a right under it or a building on someone else's land.
const NOT_LAND = new Set(['MINERALS', 'IMP ONLY', 'MANUFACTURED HOME', 'POSSESSORY INT']);
// Account types that take a parcel out of search, and why.
const EXCLUDED_TYPE = { EXEMPT: 'public or tax-exempt owner', 'STATE ASSESSED': 'utility property' };
const FARM_TYPE = new Set(['AGRICULTURAL', 'AG_MIXED', 'AG WITH NON-INTEGRAL RES']);
// The roll's abbreviations, spelled out. Any other type is shown as written, in ordinary case.
const TYPE_TEXT = { 'NATURAL RESRC': 'Natural resource land', 'RESIDENT LAND': 'Residential land', AG_MIXED: 'Agricultural, mixed use',
  'AG WITH NON-INTEGRAL RES': 'Agricultural with a residence', 'MINOR STRUCT/VL': 'Vacant land with a minor structure', 'AFFORDABLE RES': 'Affordable residential' };

// "1125 MAPLE CT  BROOMFIELD, CO 80020-1049 " → { street: '1125 MAPLE CT', city: 'BROOMFIELD', state: 'CO' }.
// The roll puts two spaces between the street and the city; without them only the state is certain.
export function mailParts(line) {
  const raw = String(line ?? '').trim().toUpperCase();
  const full = raw.match(/^(.*\S)\s{2,}([^,]+?),\s*([A-Z]{2})\s+\d{5}(-\d{4})?$/);
  if (full) return { street: clean(full[1]), city: clean(full[2]), state: full[3] };
  const tail = raw.match(/,\s*([A-Z]{2})\s+\d{5}(-\d{4})?$/);
  return tail ? { street: null, city: null, state: tail[1] } : null;
}

// The county zone at a point. Inside a town the county map names the town and has no zone of its own.
export function boulderZone(shapes, lng, lat) {
  const hit = lng != null ? shapes.find((s) => inside(lng, lat, s)) : null;
  if (!hit) return null;
  return /^X/.test(hit.code) ? { town: hit.name } : { code: hit.code, name: hit.name, place: 'Boulder County' };
}

// One candidates row from a Boulder parcel. `accounts` are every account on the parcel, each
// { AccountNo, AccountType, land, impr, deed, mail } with values, last deed and mailing address already joined.
// Shapes are WGS84 rings. zone comes from boulderZone().
export function boulderRow(a, accounts, geometry, towns, zone = null) {
  const [lng, lat] = centroid(geometry) ?? [null, null];
  const town = townOf(towns, lng, lat);
  const rollCity = clean(a.city)?.toUpperCase();
  const postal = town.postal ?? (rollCity && rollCity !== 'UNINCORPORATED' ? rollCity : null);
  // The land accounts carry the parcel; a parcel with none is a mineral right or a building on leased land.
  const land = accounts.filter((x) => !NOT_LAND.has(x.AccountType));
  const main = [...land].sort((x, y) => (y.land ?? 0) - (x.land ?? 0))[0] ?? null;
  const type = main?.AccountType ?? null;
  const sum = (k) => { const v = accounts.map((x) => x[k]).filter((n) => n != null); return v.length ? v.reduce((s, n) => s + n, 0) : null; };
  const landVal = sum('land'), impr = sum('impr');
  const acres = trueAcres(num(a.EstLandAcres), geometry);
  const imprPerAcre = impr != null && acres ? impr / acres : null;
  const deed = land.map((x) => x.deed).filter(Boolean).sort((x, y) => y - x)[0] ?? null;
  const yearsHeld = deed ? Math.round(((Date.now() - deed.getTime()) / 3.15576e10) * 10) / 10 : null;
  const owner = clean(a.OwnerName);
  const mail = main?.mail ?? accounts.find((x) => x.mail)?.mail ?? mailParts(a.MailingAddress);
  const outOfState = mail ? mail.state !== 'CO' : null;
  const absentee = mail?.city && postal ? mail.city !== postal : null;
  const onFarm = FARM_TYPE.has(type);

  const signals = [];
  if (yearsHeld == null) signals.push('no deed date on record');
  else if (yearsHeld >= 20) signals.push(`held ${Math.floor(yearsHeld)}+ years since the last recorded deed`);
  else if (yearsHeld < 3) signals.push('bought within 3 years');
  if (outOfState) signals.push('owner mails from out of state');
  else if (absentee) signals.push('owner mails from another city');
  if (imprPerAcre != null && imprPerAcre < 10000) signals.push('mostly land value (little or no building)');
  if (onFarm) signals.push('classed as agricultural land (taxed on what it can grow; taxes rise if the use changes)');

  const tags = [];
  if (type === 'VACANT LAND' || (impr ?? 0) === 0) tags.push('vacant-land');

  let excluded = EXCLUDED_TYPE[type] ?? null;
  if (!excluded && !main) excluded = 'mineral or building-only account';
  else if (!excluded && !landVal && !impr) excluded = 'no assessed value (public land, roads or water)';

  const street = [a.str_num, a.str_pfx, a.str, a.str_sfx, a.str_unit].map(clean).filter(Boolean).join(' ') || null;
  return {
    pin: `08013-${String(a.ParcelNo).trim()}`, address: num(a.str_num) ? street : null, city: town.city, postal_city: postal, zip: null, acres,
    zoning: zone?.code ?? null, zone_name: zone?.name ?? null, sports_verdict: 'unknown',
    sports_note: zone?.code ? `${zone.place}’s zoning has not been read for this use yet.` : zone?.town ? `${zone.town}’s zoning map isn’t loaded yet.` : 'No zoning map covers this parcel yet.',
    zoning_source: null, zoning_basis: null, zoning_place: zone?.place ?? null,
    present_use: type ? TYPE_TEXT[type] ?? type.charAt(0) + type.slice(1).toLowerCase() : null, land_value: landVal, impr_value: impr,
    mail_address: mail?.street ?? null, mail_city_state: mail?.city ? `${mail.city} ${mail.state}` : null,
    absentee, out_of_state: outOfState, lat, lng,
    geometry_json: geometry ? JSON.stringify({ type: 'Polygon', coordinates: geometry.rings }) : null,
    years_held: yearsHeld, years_since_transfer: yearsHeld, signals: JSON.stringify(signals), excluded,
    tags: JSON.stringify(tags), businesses: '[]', owner_type: owner ? ownerType(owner) : null, current_use: onFarm ? 'Agriculture' : null,
    owner_name: owner, deed_date: deed ? deed.toISOString().slice(0, 10) : null,
  };
}

// Run a per-account query in batches, a few at a time, so one slow request doesn't stall the load.
async function byAccount(ids, run, size = 60, lanes = 3) {
  const batches = [];
  for (let i = 0; i < ids.length; i += size) batches.push(ids.slice(i, i + size));
  const out = [];
  let next = 0;
  await Promise.all(Array.from({ length: lanes }, async () => {
    while (next < batches.length) {
      const b = batches[next++];
      out.push(...(await run(`AccountNo IN (${b.map((id) => `'${String(id).replace(/'/g, "''")}'`).join(',')})`)));
    }
  }));
  return out;
}

const FIELDS = 'OBJECTID,AccountNo,ParcelNo,AccountType,EstLandAcres,OwnerName,MailingAddress,city,str_num,str_pfx,str,str_sfx,str_unit';

async function zoneShapes() {
  const feats = await fetchAll(ZONING, { where: '1=1', outFields: 'OBJECTID,ZONECLASS,ZONEDESC' });
  return feats.filter((f) => f.geometry?.rings?.length).map((f) => {
    const rings = f.geometry.rings;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const r of rings) for (const [x, y] of r) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    return { code: clean(f.attributes.ZONECLASS), name: clean(f.attributes.ZONEDESC), rings, box: [minX, minY, maxX, maxY] };
  }).filter((s) => s.code);
}

export const CO_COUNTIES = {
  '08013': { name: 'Boulder County', layer: PARCELS, where: (min) => `EstLandAcres >= ${Number(min)}`,
    source: { label: 'Boulder County Assessor parcels, via Boulder County GIS', url: 'https://bouldercounty.gov/property-and-land/assessor/' } },
};

export async function loadColorado(fips, minAcres) {
  const c = CO_COUNTIES[fips];
  const [feats, towns, zones] = await Promise.all([fetchAll(c.layer, { where: c.where(minAcres), outFields: FIELDS }), townsFor('08'), zoneShapes()]);
  const ids = [...new Set(feats.map((f) => clean(f.attributes.AccountNo)).filter(Boolean))];
  const [values, deeds, owners] = await Promise.all([
    byAccount(ids, async (where) => (await arcgis(VALUES, { where, outFields: 'AccountNo,BldgActualValue,ExtraFeatureActualValue,LandActualValue', returnGeometry: 'false' })).features),
    byAccount(ids, async (where) => (await arcgis(SALES, { where, groupByFieldsForStatistics: 'AccountNo',
      outStatistics: JSON.stringify([{ statisticType: 'max', onStatisticField: 'SaleDate', outStatisticFieldName: 'last' }]) })).features),
    byAccount(ids, async (where) => (await arcgis(OWNERS, { where, outFields: 'AccountNo,MailAddr1,MailAddr2,MailCity,MailState', returnGeometry: 'false' })).features),
  ]);
  const valueOf = new Map(values.map((f) => [f.attributes.AccountNo, f.attributes]));
  const deedOf = new Map(deeds.map((f) => [f.attributes.AccountNo, parseDate(f.attributes.last)]));
  const mailOf = new Map();
  for (const { attributes: o } of owners) { // an account with several owners repeats: keep the first with a state
    const state = clean(o.MailState)?.toUpperCase();
    if (!state || mailOf.has(o.AccountNo)) continue;
    mailOf.set(o.AccountNo, { street: [o.MailAddr1, o.MailAddr2].map(clean).filter(Boolean).join(', ').toUpperCase() || null, city: clean(o.MailCity)?.toUpperCase() ?? null, state });
  }

  // One row per parcel: gather its accounts, and keep the shape and owner of the first land account seen.
  const parcels = new Map();
  for (const f of feats) {
    const id = clean(f.attributes.ParcelNo), acct = clean(f.attributes.AccountNo);
    if (!id || !acct || !f.geometry?.rings?.length) continue;
    const v = valueOf.get(acct);
    const account = { AccountNo: acct, AccountType: clean(f.attributes.AccountType)?.toUpperCase() ?? null,
      land: num(v?.LandActualValue), impr: v ? (num(v.BldgActualValue) ?? 0) + (num(v.ExtraFeatureActualValue) ?? 0) : null, deed: deedOf.get(acct) ?? null, mail: mailOf.get(acct) ?? null };
    const p = parcels.get(id) ?? { accounts: [], seen: new Set(), lead: null };
    if (p.seen.has(acct)) continue; // a parcel in several pieces repeats its account
    p.seen.add(acct); p.accounts.push(account);
    if (!p.lead || (NOT_LAND.has(p.leadType) && !NOT_LAND.has(account.AccountType))) { p.lead = f; p.leadType = account.AccountType; }
    parcels.set(id, p);
  }
  const rows = [];
  for (const p of parcels.values()) {
    const [lng, lat] = centroid(p.lead.geometry) ?? [null, null];
    rows.push(boulderRow(p.lead.attributes, p.accounts, p.lead.geometry, towns, boulderZone(zones, lng, lat)));
  }
  return { rows: rows.filter((r) => r.acres >= minAcres), source: `co_${fips}`, sourceLabel: `${c.source.label}, ${minAcres}+ acres` };
}
