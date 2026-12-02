// Store each site's general zone kind (src/zoneKind.js), where the zone's meaning is on record.
// Usage: npm run zones:kinds -- [county_fips …]   (default: every county)
import { pool } from '../src/db.js';
import { fillZoneKinds } from '../src/zoneLayers.js';

const list = process.argv.slice(2);
for (const fips of list.length ? list : [null]) {
  const r = await fillZoneKinds(fips);
  console.log(`${fips ?? 'All counties'}: ${r.known.toLocaleString()} of ${r.total.toLocaleString()} sites have a zone kind on record.`);
}
await pool.end();
