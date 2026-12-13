// Who holds what: every parcel gets an owner key, so one owner's land can be added up across towns and counties.
// Companies match on their cleaned-up name ("D.R. Horton - Texas, Ltd." = "D R HORTON TEXAS LTD"). People match on
// name and mailing address, so two John Smiths in different towns stay two owners. Confidential and blank owners get
// no key: Texas hides some owners (peace officers, judges), and lumping them together would invent a landholder.
import { all, one, pool } from './db.js';
import { ownerType, isHoa } from './tenants.js';
import { countyOf } from './counties.js';

const HIDDEN = /^(CONFIDENTIAL|UNKNOWN|OWNER UNKNOWN|NOT AVAILABLE|NONE|N\/A)\b/;
const TRAILING = /\s+(ET AL|ETAL|ET UX|ETUX|ET VIR|AND|&)$/;

// Uppercase, punctuation out, and runs of single letters joined ("U S A" → "USA", "L L C" → "LLC").
export function cleanName(name) {
  let s = String(name ?? '').toUpperCase().replace(/[’'.,]/g, '').replace(/&/g, ' & ').replace(/[^A-Z0-9&]+/g, ' ').trim();
  s = s.replace(/\b([A-Z])((?:\s[A-Z])+)\b/g, (m) => m.replace(/\s/g, ''));
  let prev;
  do { prev = s; s = s.replace(TRAILING, '').replace(/^THE\s+|\s+THE$/, '').trim(); } while (s !== prev);
  return s.replace(/\s+/g, ' ');
}

const cleanAddress = (a) => String(a ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();

export function ownerKey(name, mailAddress) {
  const n = cleanName(name);
  if (!n || HIDDEN.test(n)) return null;
  const type = ownerType(name);
  if (type !== 'individual') return n;
  const addr = cleanAddress(mailAddress);
  return addr ? `${n} | ${addr}` : null; // a person with no address can't be told apart from namesakes
}

// Name every owner and give each parcel its key. King County has no owner name in its parcel data, so the
// buyer on the last recorded sale stands in (the same owner the parcel panel shows). Safe to re-run.
export async function fillOwners(fips) {
  if (fips === '53033') {
    await pool.query(`UPDATE candidates c SET owner_name = s.buyer FROM (
        SELECT DISTINCT ON (pin) pin, buyer FROM sales WHERE buyer IS NOT NULL ORDER BY pin, doc_date DESC) s
      WHERE c.pin = s.pin AND c.county_fips = $1 AND c.owner_name IS DISTINCT FROM s.buyer`, [fips]);
  }
  const rows = await all('SELECT pin, owner_name, mail_address FROM candidates WHERE county_fips = ? AND owner_name IS NOT NULL', [fips]);
  const out = rows.map((r) => [r.pin, ownerKey(r.owner_name, r.mail_address), ownerType(r.owner_name)]);
  for (let i = 0; i < out.length; i += 5000) {
    const b = out.slice(i, i + 5000);
    await pool.query(`UPDATE candidates c SET owner_key = v.k, owner_type = v.t FROM unnest($1::text[], $2::text[], $3::text[]) AS v(pin, k, t)
      WHERE c.pin = v.pin AND (c.owner_key IS DISTINCT FROM v.k OR c.owner_type IS DISTINCT FROM v.t)`,
    [b.map((r) => r[0]), b.map((r) => r[1]), b.map((r) => r[2])]);
  }
  // Texas, North Carolina and Colorado: a public owner's land isn't for sale. The loader catches most (by name in
  // Texas, by land class in Wake, by account type in Boulder); owner types catch the rest (water boards, transit agencies, "U S A").
  if (fips.startsWith('48') || fips.startsWith('37') || fips.startsWith('08')) {
    await pool.query(`UPDATE candidates SET excluded = 'public or tax-exempt owner' WHERE county_fips = $1 AND excluded IS NULL AND owner_type = 'government'`, [fips]);
    const hoa = rows.filter((r) => isHoa(r.owner_name)).map((r) => r.pin);
    if (hoa.length) await pool.query(`UPDATE candidates SET excluded = 'homeowners association common area' WHERE pin = ANY($1) AND excluded IS NULL`, [hoa]);
  }
  return { parcels: rows.length, keyed: out.filter((r) => r[1]).length };
}

// Counties this organization can open: loaded by script (free to everyone) or unlocked by the organization.
// Holdings never list parcels in a county the viewer hasn't unlocked.
export async function openCounties(orgUid) {
  const loaded = (await all('SELECT DISTINCT county_fips FROM candidates WHERE owner_key IS NOT NULL')).map((r) => r.county_fips);
  const unlocked = new Set((await all("SELECT DISTINCT county_fips FROM county_unlocks WHERE org_uid = ? AND status = 'done'", [orgUid ?? null])).map((r) => r.county_fips));
  return loaded.filter((f) => countyOf(f)?.loadedByScript || unlocked.has(f));
}

const label = (fips) => countyOf(fips)?.name ?? fips;
const town = (r) => (r.city || r.postal_city || '').replace(/\b\w+/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase());

// Everything one owner holds that Paydirt has loaded (parcels of 1+ acre in loaded counties).
export async function holdingsOf(key, { counties, exceptPin = null, limit = 25 } = {}) {
  if (!key || !counties?.length) return null;
  const sum = await one(`SELECT count(*)::int AS parcels, round(sum(acres)::numeric, 1)::float AS acres, min(owner_name) AS name, min(owner_type) AS type
    FROM candidates WHERE owner_key = ? AND excluded IS NULL AND county_fips = ANY(?)`, [key, counties]);
  if (!sum?.parcels) return null;
  const places = await all(`SELECT county_fips, coalesce(nullif(city, ''), postal_city) AS city, count(*)::int AS parcels, round(sum(acres)::numeric, 1)::float AS acres
    FROM candidates WHERE owner_key = ? AND excluded IS NULL AND county_fips = ANY(?) GROUP BY 1, 2 ORDER BY 4 DESC LIMIT 12`, [key, counties]);
  const parcels = await all(`SELECT pin, acres, address, city, postal_city, county_fips, deed_date, land_value FROM candidates
    WHERE owner_key = ? AND excluded IS NULL AND county_fips = ANY(?) AND pin IS DISTINCT FROM ? ORDER BY acres DESC LIMIT ?`, [key, counties, exceptPin, limit]);
  return {
    key, name: sum.name, type: sum.type, parcels: sum.parcels, acres: sum.acres,
    places: places.map((p) => ({ county: label(p.county_fips), town: town(p) || null, parcels: p.parcels, acres: p.acres })),
    list: parcels.map((p) => ({ pin: p.pin, acres: p.acres, address: p.address, town: town(p) || null, county: label(p.county_fips),
      deedDate: p.deed_date ? new Date(p.deed_date).toISOString().slice(0, 10) : null, landValue: p.land_value })),
  };
}

// The private owners holding the most land within a filter (a project's search areas), largest first.
export async function biggestHolders(scope, { counties, limit = 15 } = {}) {
  if (!counties?.length) return [];
  const rows = await all(`SELECT c.owner_key AS key, min(c.owner_name) AS name, min(c.owner_type) AS type, count(*)::int AS parcels,
      round(sum(c.acres)::numeric, 1)::float AS acres, array_agg(DISTINCT coalesce(nullif(c.city, ''), c.postal_city)) AS towns,
      array_agg(DISTINCT c.county_fips) AS counties, (array_agg(c.pin ORDER BY c.acres DESC))[1] AS pin
    FROM candidates c WHERE c.owner_key IS NOT NULL AND c.excluded IS NULL AND c.owner_type IS DISTINCT FROM 'government' AND c.county_fips = ANY(?) ${scope ? `AND ${scope.sql}` : ''}
    GROUP BY 1 HAVING count(*) >= 2 ORDER BY 5 DESC LIMIT ?`, [counties, ...(scope?.params ?? []), limit]);
  // Land outside any town is named by its county instead.
  return rows.map(({ counties, ...r }) => {
    const towns = r.towns.filter(Boolean).map((t) => town({ city: t }));
    return { ...r, towns: (towns.length ? towns : counties.map(label)).slice(0, 4) };
  });
}
