import { all, one, pool } from './db.js';
import { fetchAll } from './counties.js';
import { inside } from './towns.js';

// The Washington State Zoning Atlas (WAZA), from the WA Department of Commerce: every zone in the state, sorted
// into general classes, with what it allows for 11 uses and its development standards. Free and public.
// Its terms: "illustrative purposes only", "as is", not an official citation of any code; credit Commerce and its
// partners. It read most codes around late 2024, so its answers are shown as Likely, dated, and only where its
// zone matches the parcel's own zone code (a city that has rezoned since reads differently).
export const WAZA = 'https://services6.arcgis.com/tboeqGwETr5ppr5Q/arcgis/rest/services/WAZA_Prototype_Layers/FeatureServer';
export const WAZA_ITEM = 'https://www.arcgis.com/home/item.html?id=743c0f2e1c1b4a438452c4d40ff53d74';
export const WAZA_CREDIT = 'Washington State Zoning Atlas, WA Department of Commerce with MAKERS, University of Washington, Western Washington University and BHC Consultants';

export const ATLAS_USES = [
  { key: 'residential', field: 'UseResidential', label: 'Housing' },
  { key: 'retail', field: 'UseRetail', label: 'Retail and dining' },
  { key: 'office', field: 'UseOffice', label: 'Office' },
  { key: 'light_industrial', field: 'UseManufacturing', label: 'Light industrial and manufacturing' },
  { key: 'heavy_industrial', field: 'UseHeavyIndustrial', label: 'Heavy industrial' },
  { key: 'warehouse', field: 'UseWarehouse', label: 'Warehouse and distribution' },
  { key: 'data_center', field: 'UseDataCenter', label: 'Data center' },
  { key: 'green_energy', field: 'UseGreenEnergy', label: 'Utility solar and batteries' },
  { key: 'agriculture', field: 'UseAgriculture', label: 'Farming' },
  { key: 'forestry', field: 'UseForestry', label: 'Forestry' },
  { key: 'mining', field: 'UseMining', label: 'Mining' },
];

export const ATLAS_STANDARDS = [
  { key: 'max_height_ft', field: 'DimMaxHeight', label: 'Max height', unit: 'ft' },
  { key: 'max_stories', field: 'DimMaxStories', label: 'Max stories' },
  { key: 'max_far', field: 'DimMaxFar', label: 'Max floor area ratio' },
  { key: 'max_lot_cover_pct', field: 'DimMaxLotCoverBuildings', label: 'Max building coverage', unit: '%' },
  { key: 'max_impervious_pct', field: 'DimMaxLotCoverBuildingsAndImpSu', label: 'Max impervious coverage', unit: '%' },
  { key: 'min_lot_sqft', field: 'DenMinLotSizeSqFt', label: 'Min lot size', unit: 'sq ft' },
  { key: 'max_density', field: 'DenMaxDensity', label: 'Max density', unit: 'homes/acre' },
  { key: 'max_units_per_lot', field: 'DenMaxPrimaryUnitsPerLot', label: 'Max homes per lot' },
  { key: 'adus', field: 'DenNumAdusAllowed', label: 'ADUs allowed' },
];

// The atlas's own codes for each answer. "Limited/accessory" means only as a small or secondary part of something else.
export const ATLAS_VERDICT = {
  P: { verdict: 'permitted', label: 'Permitted' },
  C: { verdict: 'conditional', label: 'Conditional' },
  LA: { verdict: 'conditional', label: 'Limited or accessory only' },
  X: { verdict: 'prohibited', label: 'Not permitted' },
  U: { verdict: 'unknown', label: 'Not on record' },
};
export const atlasVerdict = (code) => ATLAS_VERDICT[String(code ?? '').toUpperCase()] ?? ATLAS_VERDICT.U;

// Atlas general classes, in Paydirt's kinds of zone (src/zoneKind.js). Parks, public, tribal, military and
// undesignated land has no kind.
const GENERAL_KIND = { COM: 'commercial', IND: 'industrial', NRL: 'resource', RUR: 'rural', MXU: 'mixed', LIR: 'residential', MR: 'residential' };
export const GENERAL_LABEL = { COM: 'Commercial', IND: 'Industrial', NRL: 'Farm, forest or mining', OS: 'Parks and open space', PUB: 'Public and semi-public',
  TRB: 'Tribal land', UND: 'Undesignated', LIR: 'Low-intensity residential', UNK: 'Unknown', RUR: 'Rural', MXU: 'Mixed use', MR: 'Multi-unit residential', MIL: 'Military' };
export const atlasKind = (general) => GENERAL_KIND[String(general ?? '').toUpperCase()] ?? null;

// Paydirt's jurisdiction key from the atlas's name for a place: "Unincorporated King County" is the county itself.
export const atlasJurisdiction = (fips, place) => `${fips}:${/^unincorporated\b/i.test(String(place ?? '').trim()) ? '' : String(place ?? '').trim().toUpperCase()}`;

// Does the parcel's own zone code name the same zone as the atlas? Case, spacing and hyphens don't matter, and an
// overlay suffix on the parcel's code is the same base zone ("RA-10-SO" is RA-10 with an overlay). A different code
// ("SR-4" against the atlas's "R-5", or "NR" against "NR3") is not a match: the city has rezoned or renamed since.
// Commas, slashes and brackets are spelling too ("R 9600" is "R 9,600", "C/LI" is "CLI", "US R1" is "US (R-1)").
const flat = (s) => String(s ?? '').toUpperCase().replace(/[\s\-,/()]/g, '');
export function zonesMatch(parcelZone, atlasZone) {
  const p = String(parcelZone ?? '').toUpperCase().replace(/\s+/g, '').trim(), a = String(atlasZone ?? '').toUpperCase().replace(/\s+/g, '').trim();
  if (!p || !a) return false;
  if (flat(p) === flat(a)) return true;
  return p.startsWith(`${a}-`) && /^[A-Z]+(-[A-Z]+)*$/.test(p.slice(a.length + 1));
}

// Inside city limits Clallam County's parcel layer gives only the city's name as the zone ("PTANGELES"), so the
// atlas's zone for those parcels is the first real zone on record.
const CITY_ONLY = { 53009: /^(SEQUIM|PTANGELES|PORT ANGELES|FORKS)$/ };
export const cityOnlyZone = (fips, zoning) => Boolean(CITY_ONLY[fips]?.test(String(zoning ?? '').trim().toUpperCase()));

// A grid over the zone shapes, so each parcel is checked against the few shapes near it, not all of them.
const CELL = 0.01; // degrees, about 0.7 by 1.1 km at this latitude
export function shapeIndex(shapes) {
  const grid = new Map();
  for (const s of shapes) {
    for (let i = Math.floor(s.box[0] / CELL); i <= Math.floor(s.box[2] / CELL); i++) {
      for (let j = Math.floor(s.box[1] / CELL); j <= Math.floor(s.box[3] / CELL); j++) {
        const k = `${i}:${j}`; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(s);
      }
    }
  }
  return (x, y) => (grid.get(`${Math.floor(x / CELL)}:${Math.floor(y / CELL)}`) ?? []).find((s) => inside(x, y, s)) ?? null;
}

function shapeOf(f) {
  const rings = f.geometry?.rings ?? [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const r of rings) for (const [x, y] of r) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  return { a: f.attributes, rings, box: [minX, minY, maxX, maxY] };
}

const isoDate = (v) => (v == null || v === '' ? null : typeof v === 'number' ? new Date(v).toISOString().slice(0, 10) : String(v).slice(0, 10));
const ZONE_FIELDS = ['OBJECTID', 'Jurisdiction', 'ZoneID', 'ZoneName', 'WAZAZoneGeneral', 'WAZAZoneSpecific', 'ReferenceURL', 'WAZASpatialNormalizationDate',
  ...ATLAS_USES.map((u) => u.field), ...ATLAS_STANDARDS.map((s) => s.field)];

// One atlas zone as stored: uses as the atlas's codes, standards only where the atlas has a value.
export function zoneRow(fips, a, readAt) {
  const standards = {};
  for (const s of ATLAS_STANDARDS) if (a[s.field] != null && a[s.field] !== '') standards[s.key] = Number(a[s.field]);
  return {
    jurisdiction: atlasJurisdiction(fips, a.Jurisdiction), zone: String(a.ZoneID).trim(), place: String(a.Jurisdiction ?? '').trim(),
    zone_name: a.ZoneName?.trim() || null, general: a.WAZAZoneGeneral || null, specific: a.WAZAZoneSpecific || null,
    uses: Object.fromEntries(ATLAS_USES.map((u) => [u.key, a[u.field] || 'U'])), standards,
    reference_url: a.ReferenceURL || null, code_read_at: readAt ?? null, normalized_at: isoDate(a.WAZASpatialNormalizationDate),
  };
}

async function jurisdictionDates(countyfp) {
  const u = `${WAZA}/2/query?${new URLSearchParams({ f: 'json', where: `COUNTYFP='${countyfp}'`, outFields: 'Jurisdiction,WAZACODEADOPTIONDATE', returnGeometry: 'false' })}`;
  const j = await (await fetch(u, { signal: AbortSignal.timeout(90_000) })).json();
  if (j.error) throw new Error(j.error.message ?? 'atlas jurisdictions query failed');
  return new Map(j.features.map((f) => [String(f.attributes.Jurisdiction).trim(), isoDate(f.attributes.WAZACODEADOPTIONDATE)]));
}

// Load the atlas for one Washington county: store its zones, then stamp each parcel with the atlas zone its centre
// point falls in. Parcels with no zone on record take the atlas's zone; parcels with no kind of zone take the
// atlas's where its zone matches theirs. Parcels' own zone codes and verdicts are never overwritten. Safe to re-run.
export async function fillAtlas(fips) {
  fips = String(fips);
  if (!fips.startsWith('53')) throw new Error('The zoning atlas covers Washington counties only.');
  const countyfp = fips.slice(2);
  const dates = await jurisdictionDates(countyfp);
  const feats = await fetchAll(`${WAZA}/0`, { where: `COUNTYFP='${countyfp}' AND ZoneID IS NOT NULL`, outFields: ZONE_FIELDS.join(',') });
  const shapes = feats.map(shapeOf).filter((s) => s.rings.length && String(s.a.ZoneID ?? '').trim());

  const zones = new Map();
  for (const s of shapes) {
    const r = zoneRow(fips, s.a, dates.get(String(s.a.Jurisdiction ?? '').trim()));
    s.key = [r.jurisdiction, r.zone];
    if (!zones.has(s.key.join('|'))) zones.set(s.key.join('|'), r);
  }
  const rows = [...zones.values()];
  if (rows.length) {
    await pool.query(`INSERT INTO zone_atlas (jurisdiction, zone, place, zone_name, general, specific, uses, standards, reference_url, code_read_at, normalized_at, fetched_at)
      SELECT j, z, p, n, g, s, u::jsonb, st::jsonb, ref, cr::date, nd::date, now()
      FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[], $10::text[], $11::text[])
        AS v(j, z, p, n, g, s, u, st, ref, cr, nd)
      ON CONFLICT (jurisdiction, zone) DO UPDATE SET place = excluded.place, zone_name = excluded.zone_name, general = excluded.general, specific = excluded.specific,
        uses = excluded.uses, standards = excluded.standards, reference_url = excluded.reference_url, code_read_at = excluded.code_read_at,
        normalized_at = excluded.normalized_at, fetched_at = now()`,
    [rows.map((r) => r.jurisdiction), rows.map((r) => r.zone), rows.map((r) => r.place), rows.map((r) => r.zone_name), rows.map((r) => r.general),
      rows.map((r) => r.specific), rows.map((r) => JSON.stringify(r.uses)), rows.map((r) => JSON.stringify(r.standards)), rows.map((r) => r.reference_url),
      rows.map((r) => r.code_read_at), rows.map((r) => r.normalized_at)]);
  }

  const find = shapeIndex(shapes);
  const parcels = await all('SELECT pin, lat, lng, zoning, zone_kind FROM candidates WHERE county_fips = ? AND lat IS NOT NULL AND lng IS NOT NULL', [fips]);
  const pins = [], juris = [], codes = [], fillZone = [], fillName = [], fillKind = [];
  let matched = 0, differs = 0, filled = 0;
  for (const p of parcels) {
    const s = find(p.lng, p.lat);
    if (!s) continue;
    const z = zones.get(s.key.join('|')), match = zonesMatch(p.zoning, z.zone), none = !p.zoning || cityOnlyZone(fips, p.zoning);
    if (match) matched++; else if (none) filled++; else differs++;
    pins.push(p.pin); juris.push(z.jurisdiction); codes.push(z.zone);
    fillZone.push(none ? z.zone : null); fillName.push(none ? z.zone_name : null);
    fillKind.push(!p.zone_kind && (match || none) ? atlasKind(z.general) : null);
  }
  if (pins.length) {
    await pool.query(`UPDATE candidates c SET atlas_jurisdiction = v.j, atlas_zone = v.z,
        zoning = COALESCE(v.fz, c.zoning), zone_name = CASE WHEN v.fz IS NOT NULL THEN v.fn ELSE c.zone_name END,
        zone_kind = COALESCE(c.zone_kind, v.fk), updated_at = now()
      FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[]) AS v(pin, j, z, fz, fn, fk)
      WHERE c.pin = v.pin AND c.county_fips = $7`, [pins, juris, codes, fillZone, fillName, fillKind, fips]);
  }
  return { fips, zones: rows.length, shapes: shapes.length, parcels: parcels.length, inAtlas: pins.length, matched, differs, filled };
}

// What the atlas says about one parcel, for the site report. NULL when the parcel isn't in the atlas.
export async function atlasFor(pin) {
  const r = await one(`SELECT c.zoning, a.* FROM candidates c JOIN zone_atlas a ON a.jurisdiction = c.atlas_jurisdiction AND a.zone = c.atlas_zone
    WHERE c.pin = ?`, [pin]);
  if (!r) return null;
  const match = zonesMatch(r.zoning, r.zone);
  return {
    zone: r.zone, zoneName: r.zone_name, place: r.place, general: GENERAL_LABEL[r.general] ?? null,
    parcelZone: r.zoning, match,
    // Uses are only given where the atlas's zone is the parcel's zone: otherwise they describe a zone that may no longer apply.
    uses: match ? ATLAS_USES.map((u) => { const v = atlasVerdict(r.uses?.[u.key]); return { key: u.key, label: u.label, code: r.uses?.[u.key] ?? 'U', verdict: v.verdict, verdictLabel: v.label }; }) : [],
    standards: match ? ATLAS_STANDARDS.filter((s) => r.standards?.[s.key] != null).map((s) => ({ key: s.key, label: s.label, value: r.standards[s.key], unit: s.unit ?? null })) : [],
    referenceUrl: r.reference_url, codeReadAt: r.code_read_at ? new Date(r.code_read_at).toISOString().slice(0, 10) : null,
    source: WAZA_ITEM, credit: WAZA_CREDIT,
  };
}
