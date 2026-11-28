// Count the households near every site at each income level, from the Census block groups already imported.
// Usage: npm run demand:fill -- [county_fips …]   (default: every county)
import { pool } from '../src/db.js';
import { fillDemand } from '../src/demand.js';

const list = process.argv.slice(2);
for (const fips of list.length ? list : [null]) {
  const r = await fillDemand(fips);
  console.log(`${fips ?? 'All counties'}: ${r.filled.toLocaleString()} of ${r.sites.toLocaleString()} sites have nearby-household counts by income.`);
}
await pool.end();
