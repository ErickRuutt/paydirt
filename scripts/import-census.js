// Import Census block groups: shapes (TIGERweb, no key) and ACS 5-year households by income (Census API, needs
// CENSUS_API_KEY). Whole regions, so a site's 10-mile reach can cross county lines.
// Usage: npm run import:census -- [county code …]   (three digits, e.g. 033 053; default: every county Paydirt names in the state)
//        CENSUS_STATE=48 npm run import:census       (Texas: Dallas–Fort Worth and the counties around it)
//        CENSUS_STATE=37 npm run import:census       (North Carolina: Wake and the Triangle around it)
//        CENSUS_STATE=08 npm run import:census       (Colorado: Boulder and the counties around it)
import { connect, insertMany, setMeta } from './lib/pg-script.js';
import { allCounties } from '../src/counties.js';
import { INCOMES } from '../src/demand.js';

const STATE = String(process.env.CENSUS_STATE ?? '53');
// Texas: the 11-county DFW area plus its neighbors, so reach near the edges counts the people across the line.
const DFW = ['113', '439', '085', '121', '139', '251', '257', '367', '397', '497', '231', '181', '097', '221', '143', '213', '349', '217', '035', '147', '379', '467'];
const ACS_YEAR = Number(process.env.ACS_YEAR ?? 2024);
// North Carolina: Wake and the Triangle counties around it (Durham, Orange, Chatham, Harnett, Johnston, Nash, Franklin, Granville).
const TRIANGLE = ['183', '063', '135', '037', '085', '101', '127', '069', '077'];
// Colorado: Boulder and the counties around it (Larimer, Weld, Broomfield, Adams, Jefferson, Gilpin, Grand, Denver).
const FRONT_RANGE = ['013', '069', '123', '014', '001', '059', '047', '049', '031'];
const REGIONS = { 48: DFW, 37: TRIANGLE, '08': FRONT_RANGE };
const codes = process.argv.slice(2).length ? process.argv.slice(2) : REGIONS[STATE] ?? allCounties().filter((c) => c.fips.startsWith(STATE)).map((c) => c.fips.slice(2));
const key = process.env.CENSUS_API_KEY;
if (!key) console.log('No CENSUS_API_KEY in .env, so only shapes are imported. Get a free key at https://api.census.gov/data/key_signup.html and rerun.');

// B19001: households by income. _001 is all households; _011 starts at $50k and _017 is $200k and over.
const BRACKETS = { 50: [11, 12, 13, 14, 15, 16, 17], 75: [13, 14, 15, 16, 17], 100: [14, 15, 16, 17], 125: [15, 16, 17], 150: [16, 17], 200: [17] };
const b19001 = (n) => `B19001_${String(n).padStart(3, '0')}E`;
const VARS = ['B01003_001E', 'B19001_001E', 'B19013_001E', 'B11005_002E', ...BRACKETS[50].map(b19001)];

// Both Census services drop connections now and then: try each request six times.
async function get(url, opts = {}) {
  for (let attempt = 1; ; attempt++) {
    try { return await fetch(url, { ...opts, signal: AbortSignal.timeout(120_000) }); }
    catch (e) { if (attempt >= 6) throw e; await new Promise((r) => setTimeout(r, 5000 * attempt)); }
  }
}
// The database connection is opened per county, only for the writes: Neon drops a connection left idle
// while the slow Census requests run.
async function withDb(fn) {
  const client = await connect();
  client.on('error', () => {});
  try { return await fn(client); } finally { await client.end().catch(() => {}); }
}

let shapesN = 0, matched = 0;
for (const COUNTY of codes) {
  // 1. Shapes, simplified (~30 m) to keep the map layer light.
  const tigerUrl = `https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/tigerWMS_ACS${ACS_YEAR}/MapServer/10/query?` + new URLSearchParams({
    where: `STATE='${STATE}' AND COUNTY='${COUNTY}'`, outFields: 'GEOID,INTPTLAT,INTPTLON,AREALAND',
    outSR: '4326', maxAllowableOffset: '0.0003', geometryPrecision: '5', f: 'geojson',
  });
  const geo = await (await get(tigerUrl)).json();
  if (!geo.features?.length) { console.log(`${COUNTY}: TIGERweb returned no block groups, skipped.`); continue; }
  const shapes = geo.features.filter((f) => Number(f.properties.AREALAND) > 0) // skip water-only block groups
    .map((f) => [f.properties.GEOID, Number(f.properties.INTPTLAT), Number(f.properties.INTPTLON), JSON.stringify(f.geometry)]);

  // 2. ACS 5-year estimates for the county's block groups.
  let data = null;
  if (key) {
    const acsUrl = `https://api.census.gov/data/${ACS_YEAR}/acs/acs5?` + new URLSearchParams({ get: VARS.join(','), for: 'block group:*', in: `state:${STATE} county:${COUNTY} tract:*`, key });
    const res = await get(acsUrl, { redirect: 'manual' });
    if (!res.ok) throw new Error(`Census API ${res.status} for county ${COUNTY}: ${(await res.text()).slice(0, 300) || res.headers.get('location')}`);
    const [head, ...rows] = await res.json();
    const idx = Object.fromEntries(head.map((h, i) => [h, i]));
    // Census uses large negative sentinels (e.g. -666666666) for "not available".
    const val = (r, k) => { const n = Number(r[idx[k]]); return Number.isFinite(n) && n >= 0 ? n : null; };
    data = rows.map((r) => {
      const inc = Object.fromEntries(INCOMES.map((k) => [k, BRACKETS[k].reduce((a, n) => a + (val(r, b19001(n)) ?? 0), 0)]));
      return [r[idx.state] + r[idx.county] + r[idx.tract] + r[idx['block group']], val(r, 'B01003_001E'), val(r, 'B19001_001E'), val(r, b19001(17)), val(r, 'B19013_001E'), val(r, 'B11005_002E'), JSON.stringify(inc)];
    });
  }

  // 3. Write both.
  const n = await withDb(async (client) => {
    await insertMany(client, 'block_groups', ['geoid', 'lat', 'lng', 'geometry_json'], shapes,
      { onConflict: 'ON CONFLICT (geoid) DO UPDATE SET lat = excluded.lat, lng = excluded.lng, geometry_json = excluded.geometry_json' });
    if (!data) return 0;
    const u = await client.query(`UPDATE block_groups b SET acs_year = $1, population = v.pop, households = v.hh, hh_200k_plus = v.rich, median_income = v.med, hh_with_kids = v.kids, hh_income = v.inc
      FROM unnest($2::text[], $3::int[], $4::int[], $5::int[], $6::int[], $7::int[], $8::text[]) AS v(geoid, pop, hh, rich, med, kids, inc) WHERE b.geoid = v.geoid`,
    [ACS_YEAR, ...[0, 1, 2, 3, 4, 5, 6].map((i) => data.map((d) => d[i]))]);
    return u.rowCount;
  });
  shapesN += shapes.length; matched += n;
  console.log(`${COUNTY}: ${shapes.length} block groups, ${n} with ACS ${ACS_YEAR} data.`);
}
if (key) await withDb(async (client) => {
  const { rows } = await client.query('SELECT count(*)::int AS n, string_agg(DISTINCT left(geoid, 2), \',\') AS states FROM block_groups WHERE acs_year IS NOT NULL');
  const names = { 53: 'Washington', 48: 'Texas (Dallas–Fort Worth)', 37: 'North Carolina (the Triangle)', '08': 'Colorado (Boulder and the northern Front Range)' };
  await setMeta(client, 'acs', rows[0].n, `ACS ${ACS_YEAR} 5-year, block groups, ${rows[0].states.split(',').map((s) => names[s] ?? s).join(' and ')}`);
});
console.log(`Done: ${shapesN} shapes, ${matched} with demographics.`);
