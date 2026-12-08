// The general kind of a zone: residential, business, industrial, rural… It is NOT an answer to "is my use
// allowed here" (that comes from reading the code, src/zoningReader.js). It lets a buyer rank or filter on the
// broad kind of land while their use is still unread.
//
// A kind is only given where the zone's meaning is on record:
//   - unincorporated King County: the zone list in K.C.C. Title 21A (21A.04), the same code src/zoning-kc.js reads;
//   - anywhere the county's zoning map publishes the zone's name (candidates.zone_name).
// A bare code is never guessed: "R5" is Rural 5 in Pierce County and Residential 5 in Auburn. No name, no kind.

export const ZONE_KINDS = {
  residential: 'Residential',
  commercial: 'Business or commercial',
  mixed: 'Mixed use',
  industrial: 'Industrial',
  rural: 'Rural',
  resource: 'Farm, forest or mining',
};
export const ZONE_KIND_KEYS = Object.keys(ZONE_KINDS);

// Unincorporated King County zones (K.C.C. 21A.04). Suffixes such as -SO and -P are overlays on the same zone.
const KING_UNINC = [
  [/^(A-\d+|F|M)\b/, 'resource'], // agricultural, forest, mineral
  [/^RA-/, 'rural'], // rural area
  [/^(UR|R-\d+)\b/, 'residential'], // urban reserve, urban residential
  [/^(NB|CB|RB|O)\b/, 'commercial'], // neighborhood, community and regional business; office
  [/^I\b/, 'industrial'],
];

// From a published zone name. Order matters: "Rural Residential" is rural land, "Agricultural Resource" is farm land.
const BY_NAME = [
  [/mixed[- ]use/i, 'mixed'],
  [/forest|agricultur|farm|mineral|mining|timber/i, 'resource'],
  [/rural/i, 'rural'],
  [/industrial|manufactur|warehouse/i, 'industrial'],
  [/commercial|business|retail|office/i, 'commercial'],
  [/residential|dwelling|housing|single[- ]family|multi[- ]?family|duplex|townhouse|apartment/i, 'residential'],
];

export function zoneKind({ county_fips, city, zoning, zone_name } = {}) {
  const code = String(zoning ?? '').trim().toUpperCase();
  if (String(county_fips) === '53033' && !city && code) {
    for (const [re, kind] of KING_UNINC) if (re.test(code)) return kind;
    return null;
  }
  const name = String(zone_name ?? '').trim();
  if (!name) return null;
  for (const [re, kind] of BY_NAME) if (re.test(name)) return kind;
  return null;
}
