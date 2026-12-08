// Correct Texas acreage already loaded: where the roll's acreage is more than double the parcel's shape, use the shape
// (src/texas.js trueAcres; new loads do this themselves). A parcel that turns out under 1 acre is excluded, not
// deleted, so anything saved on it stays. node scripts/fix-tx-acres.js [fips ...] (default: the four Texas counties).
import { all, pool } from '../src/db.js';
import { trueAcres } from '../src/texas.js';
import '../src/counties.js';

console.log(`Database: ${new URL(process.env.DATABASE_URL).host}`);
const list = process.argv.slice(2).length ? process.argv.slice(2) : ['48085', '48113', '48121', '48439'];
for (const f of list) {
  const rows = await all('SELECT pin, acres, geometry_json FROM candidates WHERE county_fips = ? AND geometry_json IS NOT NULL', [f]);
  const fixes = [];
  for (const r of rows) {
    const a = trueAcres(r.acres, JSON.parse(r.geometry_json));
    if (a != null && a !== r.acres) fixes.push([r.pin, a]);
  }
  for (let i = 0; i < fixes.length; i += 5000) {
    const b = fixes.slice(i, i + 5000);
    await pool.query('UPDATE candidates c SET acres = v.a FROM unnest($1::text[], $2::float8[]) AS v(pin, a) WHERE c.pin = v.pin', [b.map((x) => x[0]), b.map((x) => x[1])]);
  }
  const small = await pool.query(`UPDATE candidates SET excluded = 'under 1 acre (the appraisal roll overstated it)' WHERE county_fips = $1 AND acres < 1 AND excluded IS NULL AND pin = ANY($2)`, [f, fixes.map((x) => x[0])]);
  console.log(`${f}: ${fixes.length.toLocaleString()} of ${rows.length.toLocaleString()} acreages corrected, ${small.rowCount.toLocaleString()} now under 1 acre and excluded.`);
}
await pool.end();
