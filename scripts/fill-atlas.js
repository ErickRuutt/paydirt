// Load the Washington State Zoning Atlas for Washington counties (src/zoneAtlas.js). Safe to re-run.
// Usage: npm run zones:atlas -- [county_fips …]   (default: King and Clallam)
import { pool } from '../src/db.js';
import { fillAtlas } from '../src/zoneAtlas.js';

const host = (process.env.DATABASE_URL ?? '').match(/@([^.]+)/)?.[1] ?? '?';
console.log(`Database endpoint: ${host}`);
const fipsList = process.argv.slice(2).length ? process.argv.slice(2) : ['53033', '53009'];
for (const fips of fipsList) {
  const r = await fillAtlas(fips);
  console.log(`${fips}: ${r.zones} atlas zones from ${r.shapes} shapes; ${r.inAtlas} of ${r.parcels} parcels inside the atlas — `
    + `${r.matched} match their own zone code, ${r.differs} differ, ${r.filled} had no zone (or only a city name) and took the atlas's.`);
}
await pool.end();
