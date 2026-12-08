// Name every parcel's owner and key it for owner roll-ups. node scripts/fill-owners.js [fips ...] (default: every loaded county).
import { all, pool } from '../src/db.js';
import { fillOwners } from '../src/owners.js';

console.log(`Database: ${new URL(process.env.DATABASE_URL).host}`);
const fips = process.argv.slice(2).length ? process.argv.slice(2) : (await all('SELECT DISTINCT county_fips FROM candidates WHERE county_fips IS NOT NULL ORDER BY 1')).map((r) => r.county_fips);
for (const f of fips) {
  const t = Date.now();
  const r = await fillOwners(f);
  console.log(`${f}: ${r.keyed.toLocaleString()} of ${r.parcels.toLocaleString()} named parcels keyed (${Math.round((Date.now() - t) / 1000)}s).`);
}
await pool.end();
