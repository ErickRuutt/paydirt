// Load (or reload) one county's candidates from its free public source, the same way an unlock does, but from
// a machine instead of a Vercel function: for counties too large for a request, or whose source is a download.
//   npm run load:county -- 48121 1               # Denton County, TX, parcels of 1+ acres
//   DCAD_ZIP=/path/DCAD2026_CURRENT.ZIP npm run load:county -- 48113 1
// Runs against whatever DATABASE_URL the env files give (.env.local, the dev branch, wins over .env).
import { loadCounty } from '../src/unlock.js';
import { countyOf } from '../src/counties.js';
import { pool } from '../src/db.js';

const [fips, min = '1'] = process.argv.slice(2);
const c = countyOf(fips);
if (!c || !(c.load || c.scriptLoad)) { console.error(`No loader for county ${fips}.`); process.exit(1); }
const host = (process.env.DATABASE_URL ?? '').match(/@([^/]+)/)?.[1]?.split('.')[0] ?? '?';
console.log(`Loading ${c.name}, ${c.state} (${fips}), ${min}+ acres, into ${host}…`);
const t = Date.now();
const n = await loadCounty(String(fips), Number(min));
console.log(`Loaded ${n} parcels in ${Math.round((Date.now() - t) / 1000)}s.`);
await pool.end?.();
