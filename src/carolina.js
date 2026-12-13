// North Carolina counties, starting with Wake (Raleigh), from the county's own parcel layer.
//
// What Wake gives that Texas doesn't: the roll says what the land is. Its land class marks vacant, farm, forest,
// HOA, exempt and state-assessed (utility and railroad) land, and the billing class and exemption name the
// homeowners associations and public owners, so nothing has to be guessed from an owner's name.
// Zoning: North Carolina counties do zone, and each town also zones its extraterritorial jurisdiction (ETJ)
// outside its limits. The parcel layer names the planning jurisdiction whose zoning applies, so a parcel's zone is
// read from that jurisdiction's map, not from the town it sits in.
//
// Sources (all free, checked Dec 9, 2026):
//   Parcels – Wake County GIS parcel layer (owner, mailing address, values, land class, deed date), refreshed daily.
//   Zoning  – Wake County GIS zoning service: the county's map plus one per town, Raleigh included.
import { fetchAll, centroid } from './counties.js';
import { townsFor, townOf, inside } from './towns.js';
import { ownerType } from './tenants.js';
import { parseDate, trueAcres } from './texas.js';

const WAKE_PARCELS = 'https://maps.wakegov.com/arcgis/rest/services/Property/Parcels/MapServer/0';
const WAKE_ZONING = 'https://maps.wake.gov/arcgis/rest/services/Planning/Zoning/MapServer';

const num = (v) => { if (v == null || v === '') return null; const n = Number(String(v).replace(/[$,\s]/g, '')); return Number.isFinite(n) ? n : null; };
const clean = (v) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s || null; };

// The planning jurisdiction codes on Wake's parcels, and each one's zoning map (layer id, code field, name field,
// and the ID field where it isn't OBJECTID).
// A layer with no name field gives a bare code, so its zones get no kind (src/zoneKind.js never guesses).
// Durham (DU) and Clayton (CL) reach a few parcels across the county line; their maps aren't in this service.
export const WAKE_JURISDICTIONS = {
  WC: { place: 'Wake County', layer: 17, code: 'CLASS', oid: 'OBJECTID_1' },
  RA: { place: 'Raleigh', layer: 23, code: 'ZONING', name: 'ZONE_TYPE_DECODE' },
  CA: { place: 'Cary', layer: 16, code: 'CLASS', name: 'NAME' },
  AP: { place: 'Apex', layer: 14, code: 'CLASS' },
  AN: { place: 'Angier', layer: 15, code: 'CLASS' },
  FV: { place: 'Fuquay-Varina', layer: 18, code: 'CLASS', oid: 'OBJECTID_1' },
  GA: { place: 'Garner', layer: 19, code: 'CLASS' },
  HS: { place: 'Holly Springs', layer: 20, code: 'CLASS' },
  KN: { place: 'Knightdale', layer: 21, code: 'CLASS', name: 'DISTNAME' },
  MO: { place: 'Morrisville', layer: 22, code: 'CLASS' },
  RO: { place: 'Rolesville', layer: 24, code: 'CLASS', oid: 'OBJECTID_1' },
  WF: { place: 'Wake Forest', layer: 25, code: 'ZONECLASS', name: 'ZONEDEFINE' },
  WE: { place: 'Wendell', layer: 26, code: 'CLASS', oid: 'OBJECTID_1' },
  ZB: { place: 'Zebulon', layer: 27, code: 'CLASS' },
};

// Unincorporated Wake County zones whose meaning is plain from the Unified Development Ordinance's district names.
// "CU-" is the conditional-use version of the same zone. Codes not listed here (AD, HC, HD, PD, RA) stay unnamed.
export function wakeCountyZoneName(code) {
  const base = String(code ?? '').toUpperCase().replace(/^CU-/, '');
  const name = /^R-\d+W?$/.test(base) ? `Residential${base.endsWith('W') ? ' (water supply watershed)' : ''}`
    : { RMH: 'Residential Manufactured Home', GB: 'General Business', 'O&I': 'Office and Institutional', 'I-1': 'Light Industrial', 'I-2': 'Heavy Industrial' }[base] ?? null;
  return name && base !== String(code).toUpperCase() ? `${name}, conditional use` : name;
}

// Wake's land classes that take a parcel out of search, and why.
const EXCLUDED_CLASS = { HOA: 'homeowners association common area', EXEMPT: 'public or tax-exempt owner', 'STATE ASSESSED': 'utility property',
  'WATER/SEWER SYSTEM': 'utility property' };
// Exemptions that are tax deferrals on private land, not a public or tax-exempt owner.
const PRIVATE_EXEMPTION = new Set(['NONE', 'BUILDERS INVENTORY']);

// "HOLLY SPRINGS NC 27540-4452" → { city: 'HOLLY SPRINGS', state: 'NC' }.
export function cityStateZip(line) {
  const m = clean(line)?.toUpperCase().match(/^(.*?)[ ,]+([A-Z]{2})\s+\d{5}(-\d{4})?$/);
  return m ? { city: m[1].trim(), state: m[2] } : null;
}

// One candidates row from a Wake parcel. Shapes are WGS84 rings. zone = { code, name } from the jurisdiction's map.
export function wakeRow(a, geometry, towns, zone = null) {
  const [lng, lat] = centroid(geometry) ?? [null, null];
  const town = townOf(towns, lng, lat);
  const postal = town.postal ?? clean(a.CITY_DECODE)?.toUpperCase() ?? null;
  const land = num(a.LAND_VAL), impr = num(a.BLDG_VAL), acres = trueAcres(num(a.DEED_ACRES) || num(a.CALC_AREA), geometry);
  const imprPerAcre = impr != null && acres ? impr / acres : null;
  const deed = parseDate(a.DEED_DATE);
  const yearsHeld = deed ? Math.round(((Date.now() - deed.getTime()) / 3.15576e10) * 10) / 10 : null;
  const owner = clean(a.OWNER);
  // The last address line with a city, state and ZIP is the city line; the lines before it are the street.
  const lines = [a.ADDR1, a.ADDR2, a.ADDR3].map(clean).filter(Boolean);
  const at = lines.findLastIndex((l) => cityStateZip(l));
  const mail = at >= 0 ? cityStateZip(lines[at]) : null;
  const mailAddress = at > 0 ? lines.slice(0, at).join(', ') : null;
  const outOfState = mail ? mail.state !== 'NC' : null;
  const absentee = mail && postal ? mail.city !== postal : null;
  const landClass = clean(a.LAND_CLASS_DECODE)?.toUpperCase() ?? null;
  const billing = clean(a.BILLING_CLASS_DECODE)?.toUpperCase() ?? null;
  const exemption = clean(a.EXEMPTDESC);
  const onFarm = landClass === 'AGRICULTURE' || landClass === 'FORESTRY' || landClass === 'HORTICULTURE';

  const signals = [];
  if (yearsHeld == null) signals.push('no deed date on record');
  else if (yearsHeld >= 20) signals.push(`held ${Math.floor(yearsHeld)}+ years since the last recorded deed`);
  else if (yearsHeld < 3) signals.push('bought within 3 years');
  if (outOfState) signals.push('owner mails from out of state');
  else if (absentee) signals.push('owner mails from another city');
  if (imprPerAcre != null && imprPerAcre < 10000) signals.push('mostly land value (little or no building)');
  if (onFarm) signals.push(`classed as ${landClass.toLowerCase()} land (present-use value: deferred taxes come due if the use changes)`);

  const tags = [];
  if (landClass === 'VACANT' || (impr ?? 0) === 0) tags.push('vacant-land');

  let excluded = EXCLUDED_CLASS[landClass] ?? null;
  if (!excluded && billing === 'HOME ASSOC') excluded = 'homeowners association common area';
  else if (!excluded && (billing === 'EXEMPT' || billing === 'PUBLIC' || (exemption && !PRIVATE_EXEMPTION.has(exemption.toUpperCase())))) excluded = 'public or tax-exempt owner';
  else if (!excluded && !land && !impr) excluded = 'no assessed value (public land, roads or water)';

  return {
    pin: `37183-${String(a.PIN_NUM).trim()}`, address: clean(a.SITE_ADDRESS), city: town.city, postal_city: postal, zip: clean(a.ZIPNUM)?.slice(0, 5) ?? null, acres,
    zoning: zone?.code ?? null, zone_name: zone?.name ?? null, sports_verdict: 'unknown',
    sports_note: zone ? `${zone.place}’s zoning has not been read for this use yet.` : 'No zoning map covers this parcel yet.',
    zoning_source: null, zoning_basis: null, zoning_place: zone?.place ?? null,
    present_use: clean(a.LAND_CLASS_DECODE), land_value: land, impr_value: impr,
    mail_address: mailAddress, mail_city_state: mail ? `${mail.city} ${mail.state}` : null,
    absentee, out_of_state: outOfState, lat, lng,
    geometry_json: geometry ? JSON.stringify({ type: 'Polygon', coordinates: geometry.rings }) : null,
    years_held: yearsHeld, years_since_transfer: yearsHeld, signals: JSON.stringify(signals), excluded,
    tags: JSON.stringify(tags), businesses: '[]', owner_type: owner ? ownerType(owner) : null, current_use: onFarm ? (landClass === 'FORESTRY' ? 'Forest' : 'Agriculture') : null,
    owner_name: owner, deed_date: deed ? deed.toISOString().slice(0, 10) : null,
  };
}

const FIELDS = 'OBJECTID,PIN_NUM,OWNER,ADDR1,ADDR2,ADDR3,DEED_DATE,DEED_ACRES,CALC_AREA,BLDG_VAL,LAND_VAL,BILLING_CLASS_DECODE,LAND_CLASS_DECODE,EXEMPTDESC,SITE_ADDRESS,CITY_DECODE,PLANNING_JURISDICTION,ZIPNUM';

// Each jurisdiction's zone shapes, fetched once per load.
async function zoneMaps() {
  const out = {};
  await Promise.all(Object.entries(WAKE_JURISDICTIONS).map(async ([key, j]) => {
    const oid = j.oid ?? 'OBJECTID';
    const feats = await fetchAll(`${WAKE_ZONING}/${j.layer}`, { where: '1=1', orderByFields: oid, outFields: [oid, j.code, j.name].filter(Boolean).join(',') });
    out[key] = feats.filter((f) => f.geometry?.rings?.length).map((f) => {
      const rings = f.geometry.rings;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const r of rings) for (const [x, y] of r) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
      const code = clean(f.attributes[j.code]);
      const name = clean(j.name ? f.attributes[j.name] : null) ?? (key === 'WC' ? wakeCountyZoneName(code) : null);
      return { code, name, rings, box: [minX, minY, maxX, maxY] };
    }).filter((s) => s.code);
  }));
  return out;
}

export const NC_COUNTIES = {
  37183: { name: 'Wake County', layer: WAKE_PARCELS, where: (min) => `DEED_ACRES >= ${Number(min)} OR CALC_AREA >= ${Number(min)}`,
    source: { label: 'Wake County Tax Administration parcels, via Wake County GIS', url: 'https://www.wake.gov/departments-government/geographic-information-services-gis/maps-apps-data' } },
};

export async function loadCarolina(fips, minAcres) {
  const c = NC_COUNTIES[fips];
  const [feats, towns, zones] = await Promise.all([
    fetchAll(c.layer, { where: c.where(minAcres), outFields: FIELDS }), townsFor('37'), zoneMaps()]);
  const rows = [], seen = new Set();
  for (const f of feats) {
    const id = clean(f.attributes.PIN_NUM);
    if (!id || !f.geometry?.rings?.length || seen.has(id)) continue; // a parcel in several pieces repeats its PIN: keep the first
    seen.add(id);
    const [lng, lat] = centroid(f.geometry) ?? [null, null];
    const key = clean(f.attributes.PLANNING_JURISDICTION)?.toUpperCase();
    const hit = lng != null ? zones[key]?.find((s) => inside(lng, lat, s)) : null;
    const zone = hit ? { code: hit.code, name: hit.name, place: WAKE_JURISDICTIONS[key].place } : null;
    rows.push(wakeRow(f.attributes, f.geometry, towns, zone));
  }
  return { rows: rows.filter((r) => r.acres >= minAcres), source: `nc_${fips}`, sourceLabel: `${c.source.label}, ${minAcres}+ acres` };
}
