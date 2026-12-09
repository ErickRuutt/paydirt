// Texas counties: Dallas–Fort Worth and the ring of counties around it, from each appraisal district's (CAD's) own parcel data.
//
// What Texas gives that Washington doesn't: the owner's name and mailing address are public, and every CAD uses
// the state's property-type codes (C1 vacant lot, D1 farm or ranch land on ag valuation, F1 commercial, X exempt).
// What it doesn't give: sale prices. Texas is a non-disclosure state, so "sales history" is the last deed date only.
// Zoning: Texas counties have no general zoning power, so land outside city limits has no use zoning at all.
//
// Sources (all free, checked Dec 7, 2026):
//   Tarrant – Fort Worth's copy of the TAD roll (tax year 2026, loaded Sept 2026). A Fort Worth *test* server.
//   Denton  – Denton County GIS, Denton CAD parcels (2027 preliminary year).
//   Collin  – the City of Allen's copy of the Collin CAD parcels (certified values, deed dates).
//   Dallas  – shapes from the City of Dallas copy of DCAD parcels (2019 shapes), joined to DCAD's 2026 roll file
//             (owner, values, deed date, zoning). The roll is a 207 MB download, so Dallas loads only from a script.
// The ring around them (added Dec 8, 2026) gives owner, mailing address, values and deed date, but no state
// property-type code, ag value or exemptions:
//   Parker, Kaufman, Hunt, Hood – each CAD's own layer, hosted by its software vendor (BIS Consultants).
//   Ellis, Rockwall – the county's copy of the CAD roll. Grayson – the CAD's own layer.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fetchAll, centroid, acresOf } from './counties.js';
import { townsFor, townOf } from './towns.js';
import { ownerType, isHoa, CORPORATE_MAIL } from './tenants.js';

export const TX_LAYERS = {
  tarrant: 'https://testmapitwest.fortworthtexas.gov/ags/rest/services/FWGISData/CAD_Parcels_View/MapServer/0',
  denton: 'https://gis.dentoncounty.gov/arcgis/rest/services/Parcels_FC/MapServer/0',
  collin: 'https://gismaps.cityofallen.org/arcgis/rest/services/ReferenceData/Collin_County_Appraisal_District_Parcels/FeatureServer/1',
  dallas: 'https://services2.arcgis.com/rwnOSbfKSwyTBcwN/ArcGIS/rest/services/DallasTaxParcels/FeatureServer/0',
  parker: 'https://services.arcgis.com/79g1H99xInKSRRK3/arcgis/rest/services/ParkerCADWebService/FeatureServer/0',
  kaufman: 'https://services9.arcgis.com/26s7bQ5Q51Gt4J2Q/arcgis/rest/services/KaufmanCADWebService/FeatureServer/0',
  hunt: 'https://services3.arcgis.com/GIIiqmeq0npieHV9/arcgis/rest/services/HuntCADWebService/FeatureServer/0',
  hood: 'https://services.arcgis.com/n4964dyKb7h58xBo/arcgis/rest/services/HoodCADWebService/FeatureServer/0',
  ellis: 'https://services7.arcgis.com/URKkSE6MsjA926qB/ArcGIS/rest/services/Ellis_County_Parcel_Ownership/FeatureServer/0',
  rockwall: 'https://services9.arcgis.com/9RjmpzvuPPeYSNdf/arcgis/rest/services/CAD_Data_to_Address_Lookup/FeatureServer/0',
  grayson: 'https://services1.arcgis.com/EVxyUkKpll765a5X/arcgis/rest/services/Grayson_Appraisal_Parcel_Map_WFL1/FeatureServer/13',
};
const SQFT_PER_ACRE = 43560;

// Texas counties have no general zoning power (only narrow areas around some lakes, airports and bases), so
// land outside city limits isn't zoned. Chapter 231 lists where a county may zone.
const NO_ZONING_SOURCE = 'https://statutes.capitol.texas.gov/Docs/LG/htm/LG.231.htm';
const NO_ZONING_NOTE = 'Outside city limits, Texas counties have no general zoning, so no zoning rule limits the use here. '
  + 'Deed restrictions, subdivision rules, floodplain rules and, near an airport or base, airport zoning can still apply. Check them before relying on this.';

// State property-type codes (Texas Comptroller), first letter and digit, in plain words.
const STATE_USE = { A: 'Single-family residence', B: 'Multifamily residence', C1: 'Vacant lot or tract', C2: 'Vacant commercial lot', C3: 'Vacant rural lot',
  C: 'Vacant lot', D1: 'Farm or ranch land (ag valuation)', D2: 'Farm or ranch buildings', D: 'Farm or ranch land', E: 'Rural land, not on ag valuation',
  F1: 'Commercial', F2: 'Industrial', F: 'Commercial or industrial', G: 'Oil, gas or minerals', J: 'Utility', L: 'Business personal property',
  M: 'Mobile home', O: 'Residential inventory (builder lots)', S: 'Dealer inventory', X: 'Exempt (public, religious or charitable)' };
// "D1,E1" → "D1"; "F10" → "F1"; "C2C" → "C2"; "EX4" or "XV" → "X".
export function stateCode(raw) {
  const s = String(raw ?? '').trim().toUpperCase().split(/[,\s]/)[0];
  if (!s) return null;
  if (/^(EX|X)/.test(s)) return 'X';
  const m = s.match(/^([A-Z])(\d)?/);
  if (!m) return null;
  const two = m[2] ? `${m[1]}${m[2]}` : m[1];
  return STATE_USE[two] ? two : STATE_USE[m[1]] ? m[1] : null;
}
const useText = (code, raw) => STATE_USE[code] ?? (raw ? String(raw).trim() : null);

const PUBLIC_OWNER = /\b(CITY OF|TOWN OF|VILLAGE OF|COUNTY OF|STATE OF TEXAS|UNITED STATES|USA|INDEPENDENT SCHOOL|ISD|SCHOOL DIST(RICT)?|COLLEGE DIST(RICT)?|COMMUNITY COLLEGE|RIVER AUTHORITY|TRANSIT AUTHORITY|HOUSING AUTHORITY|MUNICIPAL UTILITY|WATER DIST(RICT)?|FRESH WATER|DRAINAGE DIST|TEXAS DEPARTMENT|TXDOT|DEPT OF|DEPARTMENT OF|DFW AIRPORT|WATER CONTROL|PARKS (&|AND) WILDLIFE|RESERVOIR|CEDAR CREEK LAKE|DALLAS COUNTY|TARRANT COUNTY|COLLIN COUNTY|DENTON COUNTY)\b/i;

// Counties whose roll has no state property-type code: utility land is read from the owner's name instead.
const UTILITY_OWNER = /\b(ONCOR|ATMOS ENERGY|TXU|ELECTRIC COOP(ERATIVE)?|ELECTRIC DELIVERY|POWER COOP|POWER COMPANY|LUMINANT|VISTRA|TRANSMISSION|PIPELINE|GAS PIPE ?LINE|WATER SUPPLY CORP(ORATION)?|SPECIAL UTILITY|RAILROAD|RAILWAY|BNSF|UNION PACIFIC|SOUTHWESTERN BELL|AT&T)\b/i;

// Dates come as 20140804, epoch milliseconds, "2009-01-06", "8-28-2025" or "08/18/2025". Placeholders (1900, 1970-01-01) mean unknown.
export function parseDate(v) {
  if (v == null || v === '') return null;
  let d;
  if (typeof v === 'number' && v >= 19000101 && v <= 21001231) d = new Date(Date.UTC(Math.floor(v / 1e4), Math.floor(v / 100) % 100 - 1, v % 100)); // 20140804
  else if (typeof v === 'number') d = new Date(v); // epoch milliseconds
  else {
    const s = String(v).trim();
    let m;
    if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    else if ((m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/))) d = new Date(Date.UTC(+m[3], +m[1] - 1, +m[2]));
    else return null;
  }
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getUTCFullYear();
  if (y < 1902 || y > new Date().getUTCFullYear() + 1) return null;
  if (d.toISOString().startsWith('1970-01-01')) return null;
  return d;
}

const num = (v) => { const n = Number(String(v ?? '').replace(/[$,\s]/g, '')); return Number.isFinite(n) ? n : null; };
const clean = (v) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s || null; };
const STATE_ABBR = { TEXAS: 'TX', CALIFORNIA: 'CA', OKLAHOMA: 'OK', FLORIDA: 'FL', ILLINOIS: 'IL', 'NEW YORK': 'NY', COLORADO: 'CO', ARIZONA: 'AZ', GEORGIA: 'GA', LOUISIANA: 'LA', ARKANSAS: 'AR', 'NEW MEXICO': 'NM' };
const stateAbbr = (s) => { const t = clean(s)?.toUpperCase(); if (!t) return null; return t.length === 2 ? t : STATE_ABBR[t] ?? t; };

// The appraisal roll's acreage, unless it's more than double the parcel's own shape. Collin gives every lot in some
// subdivisions the whole tract's acreage (47 acres on a 0.1-acre lot), and Tarrant has impossible figures (615,000
// acres on a 14-acre parcel). A shape bigger than the roll's figure is left alone: condos and shared tracts do that.
export function trueAcres(listed, geometry) {
  // ArcGIS shapes (a fresh load) have rings; stored shapes are GeoJSON.
  const rings = geometry?.rings ?? (geometry?.type === 'Polygon' ? geometry.coordinates : geometry?.type === 'MultiPolygon' ? geometry.coordinates.flat() : null);
  const shape = rings ? acresOf(rings) : null;
  if (listed == null) return shape != null ? Math.round(shape * 1000) / 1000 : null;
  return shape != null && listed > 2 * shape && listed - shape > 1 ? Math.round(shape * 1000) / 1000 : listed;
}

// One candidates row from a Texas parcel. Shapes are WGS84 rings.
export function txRow(p, towns) {
  const [lng, lat] = centroid(p.geometry) ?? [null, null];
  const town = townOf(towns, lng, lat);
  const postal = town.postal ?? clean(p.situsCity)?.toUpperCase().replace(/\s*\(.*\)$/, '') ?? null;
  const code = stateCode(p.stateCode);
  const withheld = p.valuesWithheld === true;
  const land = withheld ? null : num(p.land), impr = withheld ? null : num(p.impr), ag = num(p.agValue), acres = trueAcres(num(p.acres), p.geometry);
  const imprPerAcre = impr != null && acres ? impr / acres : null;
  const deed = parseDate(p.deedDate);
  const yearsHeld = deed ? Math.round(((Date.now() - deed.getTime()) / 3.15576e10) * 10) / 10 : null;
  const owner = clean(p.owner);
  const mailState = stateAbbr(p.mailState), mailCity = clean(p.mailCity)?.toUpperCase() ?? null;
  const outOfState = mailState ? mailState !== 'TX' : null;
  const absentee = mailCity && postal ? mailCity !== postal : null;
  const onAg = (ag != null && ag > 0) || code === 'D1' || p.agFlag === true;

  const signals = [];
  if (yearsHeld == null) signals.push('no deed date on record');
  else if (yearsHeld >= 20) signals.push(`held ${Math.floor(yearsHeld)}+ years since the last recorded deed`);
  else if (yearsHeld < 3) signals.push('bought within 3 years');
  // Dallas and Houston are headquarters towns from Washington's point of view, not from inside Texas: here a
  // business address is read from the owner's name instead.
  if (outOfState && CORPORATE_MAIL.some((re) => re.test(`${mailCity ?? ''} ${mailState ?? ''}`))) signals.push('tax bill goes to a business');
  else if (outOfState) signals.push('owner mails from out of state');
  else if (absentee) signals.push('owner mails from another city');
  if (imprPerAcre != null && imprPerAcre < 10000) signals.push('mostly land value (little or no building)');
  if (onAg) signals.push('on agricultural valuation (a rollback tax is due if the use changes)');

  const tags = [];
  if (/^C/.test(code ?? '') || (!p.valuesWithheld && (imprPerAcre ?? 0) < 5000)) tags.push('vacant-land');

  let excluded = null;
  if (code === 'X' || /\bEX-X/i.test(p.exemptions ?? '') || (owner && (PUBLIC_OWNER.test(owner) || ownerType(owner) === 'government'))) excluded = 'public or tax-exempt owner';
  else if (owner && isHoa(owner)) excluded = 'homeowners association common area';
  else if (code === 'J' || (!code && owner && UTILITY_OWNER.test(owner))) excluded = 'utility property';
  else if (!p.valuesWithheld && !land && !impr && !num(p.market)) excluded = 'no assessed value (public land, roads or water)';

  // Outside city limits there is no zoning; inside, the city's zoning hasn't been read (the CAD's zoning name, if any, is kept).
  const unincorporated = !town.city;
  const zoneName = clean(p.zoning);
  return {
    pin: `${p.fips}-${String(p.id).trim()}`, address: clean(p.situs), city: town.city, postal_city: postal, zip: clean(p.zip)?.slice(0, 5) ?? null, acres,
    zoning: unincorporated ? 'NONE' : zoneName, zone_name: unincorporated ? 'No zoning (outside city limits)' : zoneName,
    sports_verdict: unincorporated ? 'permitted' : 'unknown',
    sports_note: unincorporated ? NO_ZONING_NOTE : `${town.city ? titleCase(town.city) : 'This city'}’s zoning has not been read for this use yet.`,
    zoning_source: unincorporated ? NO_ZONING_SOURCE : null, zoning_basis: unincorporated ? 'state-law' : null,
    present_use: useText(code, p.stateCode), land_value: land ?? (num(p.market) != null && impr != null ? num(p.market) - impr : null), impr_value: impr,
    mail_address: clean(p.mailAddress), mail_city_state: mailCity ? `${mailCity} ${mailState ?? ''}`.trim() : null,
    absentee, out_of_state: outOfState, lat, lng,
    geometry_json: p.geometry ? JSON.stringify({ type: 'Polygon', coordinates: p.geometry.rings }) : null,
    years_held: yearsHeld, years_since_transfer: yearsHeld, signals: JSON.stringify(signals), excluded,
    tags: JSON.stringify(tags), businesses: '[]', owner_type: owner ? ownerType(owner) : null, current_use: onAg ? 'Agriculture' : null,
    owner_name: owner, deed_date: deed ? deed.toISOString().slice(0, 10) : null,
  };
}
const titleCase = (s) => String(s ?? '').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

// Every source pages 2,000 at a time and reprojects to WGS84 on the server (fetchAll).
async function loadFromLayer({ fips, county, layer, where, outFields, map, orderBy }, minAcres) {
  const [feats, towns] = await Promise.all([fetchAll(layer, { where: where(minAcres), outFields, ...(orderBy ? { orderByFields: orderBy } : {}) }), townsFor('48')]);
  const rows = [], seen = new Set();
  for (const f of feats) {
    if (!f.geometry?.rings?.length) continue;
    const p = map(f.attributes, f.geometry);
    if (!p.id || seen.has(String(p.id))) continue; // a parcel split across shapes repeats its id: keep the first
    seen.add(String(p.id));
    rows.push(txRow({ ...p, fips, geometry: f.geometry }, towns));
  }
  return { rows, county };
}

const street = (...parts) => parts.map(clean).filter(Boolean).join(' ');

// BIS Consultants' CAD layers (Parker, Kaufman, Hunt, Hood). A confidential owner comes through with no name. The
// land value leaves out ag market value, so land at $0 under a market value above the buildings is ag land: its
// land value is the market value less the buildings.
const BIS_FIELDS = 'ObjectID_1,prop_id,file_as_name,legal_acreage,situs_num,situs_street_prefx,situs_street,situs_street_sufix,situs_city,situs_zip,land_val,imprv_val,market,addr_line1,addr_line2,addr_city,addr_state,Deed_Date';
export function bisParcel(a) {
  const land = num(a.land_val), impr = num(a.imprv_val), market = num(a.market);
  const agLand = !land && market != null && market - (impr ?? 0) > 0;
  return { id: a.prop_id, situs: street(a.situs_num, a.situs_street_prefx, a.situs_street, a.situs_street_sufix), situsCity: a.situs_city, zip: a.situs_zip,
    acres: a.legal_acreage, land: agLand ? market - (impr ?? 0) : land, impr, market, deedDate: a.Deed_Date, owner: a.file_as_name,
    mailAddress: clean(a.addr_line2) ?? clean(a.addr_line1), mailCity: a.addr_city, mailState: a.addr_state, agFlag: agLand };
}
const bis = (name, layer, label, url) => ({ name, layer, where: (min) => `legal_acreage >= ${Number(min)}`, outFields: BIS_FIELDS, orderBy: 'ObjectID_1',
  map: bisParcel, includes: NO_CODES, source: { label, url } });
// Hunt's public layer withholds values (every parcel shows $0), so its values are left blank, not zero.
const noValues = (p) => ({ ...p, land: null, impr: null, market: null, agFlag: false, valuesWithheld: true });

// The county copies of the CAD roll in Ellis and Rockwall share one layout.
const ROLL_FIELDS = 'FID,pid,fileasname,legalacre,streetnum,streetpre,streetnam,streetsuf,streetcity,streetzip,ownerland,ownerimpro,ownermarke,owneraddr,ownersuite,ownercity,ownerstate,deeddt';
export const rollParcel = (a) => ({ id: a.pid, situs: street(a.streetnum, a.streetpre, a.streetnam, a.streetsuf), situsCity: a.streetcity, zip: a.streetzip,
  acres: a.legalacre, land: a.ownerland, impr: a.ownerimpro, market: a.ownermarke, deedDate: a.deeddt, owner: a.fileasname,
  mailAddress: street(a.owneraddr, a.ownersuite) || null, mailCity: a.ownercity, mailState: a.ownerstate });
const NO_CODES = 'owner name and mailing address, appraised values and last deed date (this roll has no state property-type code)';

export const TX_COUNTIES = {
  48439: {
    name: 'Tarrant County', layer: TX_LAYERS.tarrant, where: (min) => `LAND_ACRE >= ${Number(min)}`,
    outFields: 'OBJECTID,ACCOUNT,TAXPIN,CITYNAME,TAX_YEAR,SITUS_ADDR,Situs_ZipCode,LAND_ACRE,AG_ACRE,STATE_USE_CODE,EXEMPTION_CODE,LAND_VAL,IMPR_VAL,AG_VAL,MARKET_VALUE,DEED_DATE,OWNER_NAME,OWNER_ADDRESS,OWNER_CITY_ST,OWNER_ZIP_CODE',
    map: (a) => { const [mc, ms] = String(a.OWNER_CITY_ST ?? '').split(','); return { id: a.ACCOUNT ?? a.TAXPIN, situs: a.SITUS_ADDR, situsCity: a.CITYNAME, zip: a.Situs_ZipCode,
      acres: a.LAND_ACRE, land: a.LAND_VAL, impr: a.IMPR_VAL, agValue: a.AG_VAL, market: a.MARKET_VALUE, stateCode: a.STATE_USE_CODE, exemptions: a.EXEMPTION_CODE,
      deedDate: a.DEED_DATE, owner: a.OWNER_NAME, mailAddress: a.OWNER_ADDRESS, mailCity: mc, mailState: ms, agFlag: num(a.AG_ACRE) > 0 }; },
    source: { label: 'Tarrant Appraisal District roll, via City of Fort Worth GIS', url: 'https://www.tad.org/' },
  },
  48121: {
    name: 'Denton County', layer: TX_LAYERS.denton, where: (min) => `legalAcreage >= ${Number(min)}`,
    outFields: 'OBJECTID,pid,name,stateCodes,legalAcreage,cad_zoning,exemptions,situs_full_address,situsCity,situsZip,addrDeliveryLine,addrCity,addrState,improvementValue,ownerMarketValue,ownerAgValue,landHSValue,landNHSValue,deedDt',
    map: (a) => ({ id: a.pid, situs: String(a.situs_full_address ?? '').split(',')[0], situsCity: a.situsCity, zip: a.situsZip, acres: a.legalAcreage,
      land: (num(a.landHSValue) ?? 0) + (num(a.landNHSValue) ?? 0), impr: a.improvementValue, agValue: a.ownerAgValue, market: a.ownerMarketValue,
      stateCode: a.stateCodes, exemptions: a.exemptions, deedDate: a.deedDt, owner: a.name, mailAddress: a.addrDeliveryLine, mailCity: a.addrCity,
      mailState: a.addrState, zoning: a.cad_zoning }),
    source: { label: 'Denton Central Appraisal District, via Denton County GIS', url: 'https://www.dentoncad.com/' },
  },
  48085: {
    name: 'Collin County', layer: TX_LAYERS.collin, where: (min) => `GIS_DBO_AD_Entity_legal_acreage >= ${Number(min)}`,
    outFields: ['OBJECTID', 'GIS_DBO_Parcel_PROP_ID', 'GIS_DBO_AD_Entity_file_as_name', 'GIS_DBO_AD_Entity_confidential_', 'GIS_DBO_AD_Entity_addr_line1',
      'GIS_DBO_AD_Entity_addr_line2', 'GIS_DBO_AD_Entity_addr_city', 'GIS_DBO_AD_Entity_addr_state', 'GIS_DBO_AD_Entity_situs_display', 'GIS_DBO_AD_Entity_situs_city',
      'GIS_DBO_AD_Entity_situs_zip', 'GIS_DBO_AD_Entity_exemptions', 'GIS_DBO_AD_Entity_deed_dt', 'GIS_DBO_AD_Entity_legal_acreage', 'GIS_DBO_AD_Entity_state_cd',
      'GIS_DBO_AD_Entity_zoning', 'GIS_DBO_AD_Entity_cert_land_hst', 'GIS_DBO_AD_Entity_cert_land_non', 'GIS_DBO_AD_Entity_cert_imprv_hs',
      'GIS_DBO_AD_Entity_cert_imprv_no', 'GIS_DBO_AD_Entity_cert_ag_use_v', 'GIS_DBO_AD_Entity_cert_market'].join(','),
    map: (a) => { const k = (n) => a[`GIS_DBO_AD_Entity_${n}`]; const confidential = String(k('confidential_') ?? '').toUpperCase() === 'T';
      return { id: a.GIS_DBO_Parcel_PROP_ID, situs: String(k('situs_display') ?? '').split(/\r?\n/)[0], situsCity: k('situs_city'), zip: k('situs_zip'),
        acres: k('legal_acreage'), land: (num(k('cert_land_hst')) ?? 0) + (num(k('cert_land_non')) ?? 0), impr: (num(k('cert_imprv_hs')) ?? 0) + (num(k('cert_imprv_no')) ?? 0),
        agValue: k('cert_ag_use_v'), market: k('cert_market'), stateCode: k('state_cd'), exemptions: k('exemptions'), deedDate: k('deed_dt'),
        // An owner who asked for confidentiality (judges, peace officers and others) stays unnamed.
        owner: confidential ? null : k('file_as_name'), mailAddress: confidential ? null : (k('addr_line2') || k('addr_line1')),
        mailCity: confidential ? null : k('addr_city'), mailState: confidential ? null : k('addr_state'), zoning: k('zoning') }; },
    source: { label: 'Collin Central Appraisal District, via City of Allen GIS', url: 'https://collincad.org/' },
  },
  48113: {
    name: 'Dallas County', layer: TX_LAYERS.dallas, where: (min) => `AREA_FEET >= ${Math.floor(Number(min) * SQFT_PER_ACRE * 0.98)}`,
    source: { label: 'Dallas Central Appraisal District 2026 roll, with City of Dallas parcel shapes', url: 'https://www.dallascad.org/DataProducts.aspx' },
  },
  48367: bis('Parker County', TX_LAYERS.parker, 'Parker County Appraisal District, via BIS Consultants', 'https://comptroller.texas.gov/taxes/property-tax/county-directory/parker.php'),
  48257: bis('Kaufman County', TX_LAYERS.kaufman, 'Kaufman Central Appraisal District, via BIS Consultants', 'https://kaufman-cad.org/'),
  48231: { ...bis('Hunt County', TX_LAYERS.hunt, 'Hunt County Appraisal District, via BIS Consultants', 'https://comptroller.texas.gov/taxes/property-tax/county-directory/hunt.php'),
    map: (a) => noValues(bisParcel(a)), includes: 'owner name and mailing address and last deed date (Hunt’s public layer withholds appraised values, and has no state property-type code)' },
  48221: bis('Hood County', TX_LAYERS.hood, 'Hood County Appraisal District, via BIS Consultants', 'https://comptroller.texas.gov/taxes/property-tax/county-directory/hood.php'),
  48139: {
    name: 'Ellis County', layer: TX_LAYERS.ellis, where: (min) => `legalacre >= ${Number(min)}`, outFields: ROLL_FIELDS, orderBy: 'FID', map: rollParcel, includes: NO_CODES,
    source: { label: 'Ellis County Appraisal District roll, via Ellis County GIS', url: 'https://elliscountytx.gov/1090/Parcel-Data' },
  },
  48397: {
    name: 'Rockwall County', layer: TX_LAYERS.rockwall, where: (min) => `legalacre >= ${Number(min)}`, outFields: ROLL_FIELDS, orderBy: 'FID', map: rollParcel, includes: NO_CODES,
    source: { label: 'Rockwall Central Appraisal District roll, via Rockwall County GIS', url: 'https://comptroller.texas.gov/taxes/property-tax/county-directory/rockwall.php' },
  },
  48181: {
    name: 'Grayson County', layer: TX_LAYERS.grayson, where: (min) => `LegalAcreage >= ${Number(min)}`, orderBy: 'ObjectID_1', includes: NO_CODES,
    outFields: 'ObjectID_1,PropertyId,OwnerName,IsConfidential,IsWebSuppressed,LegalAcreage,SitusNumber,SitusStreetPrefix,SitusStreet,SitusStreetSufix,SitusCity,SitusZip,LandValue,ImprovementValue,MarketValue,AddressLine1,AddressLine2,AddressCity,AddressState,DeedDate',
    map: (a) => { const hidden = Number(a.IsConfidential) === 1 || Number(a.IsWebSuppressed) === 1;
      return { id: a.PropertyId, situs: street(a.SitusNumber, a.SitusStreetPrefix, a.SitusStreet, a.SitusStreetSufix), situsCity: a.SitusCity, zip: a.SitusZip,
        acres: a.LegalAcreage, land: a.LandValue, impr: a.ImprovementValue, market: a.MarketValue, deedDate: a.DeedDate,
        // An owner who asked for confidentiality stays unnamed.
        owner: hidden ? null : a.OwnerName, mailAddress: hidden ? null : clean(a.AddressLine2) ?? clean(a.AddressLine1),
        mailCity: hidden ? null : a.AddressCity, mailState: hidden ? null : a.AddressState }; },
    source: { label: 'Grayson Central Appraisal District', url: 'https://graysonappraisal.org/maps-and-viewer-downloads' },
  },
};

export async function loadTexas(fips, minAcres) {
  const c = TX_COUNTIES[fips];
  if (String(fips) === '48113') return loadDallas(minAcres);
  const { rows } = await loadFromLayer({ fips, county: c.name, layer: c.layer, where: c.where, outFields: c.outFields, map: c.map, orderBy: c.orderBy }, minAcres);
  return { rows: rows.filter((r) => r.acres >= minAcres), source: `tx_cad_${fips}`, sourceLabel: `${c.source.label}, ${minAcres}+ acres` };
}

// ---------- Dallas: shapes from the city's copy, everything else from DCAD's own 2026 roll ----------
// DCAD_ZIP points at DCAD2026_CURRENT.ZIP (https://www.dallascad.org/DataProducts.aspx). Read straight out of the zip.
function csvRows(zip, file, onRow) {
  return new Promise((resolve, reject) => {
    const p = spawn('unzip', ['-p', zip, file]);
    let head = null, err = '';
    p.stderr.on('data', (d) => { err += d; });
    const rl = createInterface({ input: p.stdout, crlfDelay: Infinity });
    rl.on('line', (line) => {
      const cells = [];
      let cur = '', q = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
        else if (ch === '"') q = true;
        else if (ch === ',') { cells.push(cur); cur = ''; }
        else cur += ch;
      }
      cells.push(cur);
      if (!head) { head = cells; return; }
      onRow(Object.fromEntries(head.map((h, i) => [h, cells[i]])));
    });
    rl.on('close', () => (p.exitCode && p.exitCode !== 0 ? reject(new Error(err || `unzip failed on ${file}`)) : resolve()));
    p.on('error', reject);
  });
}

async function loadDallas(minAcres) {
  const zip = process.env.DCAD_ZIP;
  if (!zip) throw new Error('Dallas County loads from the DCAD roll file. Set DCAD_ZIP to DCAD2026_CURRENT.ZIP and run scripts/load-county.js.');
  const c = TX_COUNTIES[48113];
  const [feats, towns] = await Promise.all([
    fetchAll(c.layer, { where: c.where(minAcres), outFields: 'OBJECTID,ACCT,GIS_ACCT,AREA_FEET,ST_NUM,ST_NAME,CITY' }), townsFor('48')]);
  const shapes = new Map();
  for (const f of feats) {
    const acct = String(f.attributes.ACCT ?? f.attributes.GIS_ACCT ?? '').trim();
    if (!acct || !f.geometry?.rings?.length || shapes.has(acct)) continue;
    const acres = acresOf(f.geometry.rings);
    if (acres >= minAcres) shapes.set(acct, { geometry: f.geometry, acres });
  }
  const info = new Map(), appr = new Map(), land = new Map();
  await csvRows(zip, 'ACCOUNT_INFO.CSV', (r) => { if (shapes.has(r.ACCOUNT_NUM)) info.set(r.ACCOUNT_NUM, r); });
  await csvRows(zip, 'ACCOUNT_APPRL_YEAR.CSV', (r) => { if (shapes.has(r.ACCOUNT_NUM)) appr.set(r.ACCOUNT_NUM, r); });
  await csvRows(zip, 'LAND.CSV', (r) => {
    if (!shapes.has(r.ACCOUNT_NUM)) return;
    const cur = land.get(r.ACCOUNT_NUM) ?? { zoning: null, size: -1, ag: false };
    const size = num(r.AREA_SIZE) ?? 0;
    if (size > cur.size && clean(r.ZONING)) { cur.zoning = clean(r.ZONING); cur.size = size; }
    if (r.AG_USE_IND === 'Y') cur.ag = true;
    land.set(r.ACCOUNT_NUM, cur);
  });
  const rows = [];
  for (const [acct, s] of shapes) {
    const i = info.get(acct), a = appr.get(acct), l = land.get(acct);
    if (!i || !a) continue; // a 2019 shape whose account no longer exists (split, merged or renumbered)
    const situs = [clean(i.STREET_NUM), clean(i.FULL_STREET_NAME)].filter(Boolean).join(' ');
    rows.push(txRow({ fips: '48113', id: acct, geometry: s.geometry, acres: Math.round(s.acres * 1000) / 1000, situs, situsCity: i.PROPERTY_CITY, zip: i.PROPERTY_ZIPCODE,
      land: a.LAND_VAL, impr: a.IMPR_VAL, agValue: a.AG_USE_VAL, market: a.TOT_VAL, stateCode: a.SPTD_CODE, exemptions: null, deedDate: i.DEED_TXFR_DATE,
      owner: [clean(i.OWNER_NAME1), clean(i.OWNER_NAME2)].filter(Boolean).join(' ').replace(/\s*&$/, ''), mailAddress: clean(i.OWNER_ADDRESS_LINE2) ?? clean(i.OWNER_ADDRESS_LINE1),
      mailCity: i.OWNER_CITY, mailState: i.OWNER_STATE, zoning: l?.zoning ?? null, agFlag: l?.ag === true }, towns));
  }
  return { rows, source: 'tx_cad_48113', sourceLabel: `${c.source.label}, ${minAcres}+ acres` };
}
