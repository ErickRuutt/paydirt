// Households near each site, by income. Counted from Census block groups whose centre is within 10 miles
// (straight line) of the parcel's centre, across county lines. Safe to re-run.
import { all, pool } from './db.js';

export const INCOMES = [50, 75, 100, 125, 150, 200]; // thousands of dollars; the levels the Census brackets allow
const MILES = 10, R = 3958.8, RAD = Math.PI / 180;

export async function fillDemand(fips = null) {
  const groups = (await all('SELECT lat, lng, households, hh_200k_plus, hh_with_kids, hh_income FROM block_groups WHERE acs_year IS NOT NULL AND lat IS NOT NULL'))
    .map((g) => ({ ...g, inc: g.hh_income ? JSON.parse(g.hh_income) : null, cos: Math.cos(g.lat * RAD) }));
  if (!groups.length) return { sites: 0, filled: 0 };
  const sites = await all(`SELECT pin, lat, lng FROM candidates WHERE lat IS NOT NULL AND lng IS NOT NULL ${fips ? 'AND county_fips = ?' : ''}`, fips ? [fips] : []);
  const dLat = MILES / 69, out = [];
  for (const s of sites) {
    const cos = Math.cos(s.lat * RAD), inc = Object.fromEntries(INCOMES.map((k) => [k, 0]));
    let hh = 0, rich = 0, kids = 0, n = 0, bracketed = true;
    for (const g of groups) {
      if (Math.abs(g.lat - s.lat) > dLat) continue;
      const a = Math.sin((g.lat - s.lat) * RAD / 2) ** 2 + cos * g.cos * Math.sin((g.lng - s.lng) * RAD / 2) ** 2;
      if (2 * R * Math.asin(Math.sqrt(a)) > MILES) continue;
      n++; hh += g.households ?? 0; rich += g.hh_200k_plus ?? 0; kids += g.hh_with_kids ?? 0;
      if (g.inc) for (const k of INCOMES) inc[k] += g.inc[k] ?? 0; else bracketed = false;
    }
    // No block group within reach means no Census data here, not zero households.
    out.push([s.pin, n ? rich : null, n && hh ? rich / hh : null, n && hh ? kids / hh : null, n && bracketed ? JSON.stringify(inc) : null]);
  }
  for (let i = 0; i < out.length; i += 2000) {
    const b = out.slice(i, i + 2000);
    await pool.query(`UPDATE candidates c SET hh200k_10mi = v.rich, share200k_10mi = v.share, kids_share_10mi = v.kids, hh_income_10mi = v.inc
      FROM unnest($1::text[], $2::int[], $3::float8[], $4::float8[], $5::text[]) AS v(pin, rich, share, kids, inc) WHERE c.pin = v.pin`,
    [b.map((r) => r[0]), b.map((r) => r[1]), b.map((r) => r[2]), b.map((r) => r[3]), b.map((r) => r[4])]);
  }
  return { sites: out.length, filled: out.filter((r) => r[4]).length };
}
