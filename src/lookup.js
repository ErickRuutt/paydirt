import { all } from './db.js';
import { countyOf } from './counties.js';

// The search box: find one specific thing (a town, an address, a parcel number, a company owner) inside the
// counties a project covers. It is a lookup, not the site list: nothing here is scored or filtered by the
// project's criteria, and results are ordered by how closely they match what was typed.

// The counties a project's search may look in: every county one of its areas is in. null = everything loaded
// (a project with no areas, one whose areas name no county, or the person chose "all loaded areas").
export function projectCounties(project, everywhere = false) {
  if (everywhere) return null;
  const fips = [...new Set((project?.areas ?? []).map((a) => a.county_fips).filter(Boolean))];
  return fips.length ? fips : null;
}

const PIN_DIGITS = "regexp_replace(c.pin, '\\D', '', 'g')";
// Owner suggestions are organizations only; a private person's name is not offered as a search result.
const OWNER_TYPES = ['company', 'llc', 'government'];
const like = (s) => String(s).replace(/[\\%_]/g, '\\$&');
const countyLabel = (fips) => { const c = countyOf(fips); return c ? `${c.name}, ${c.state}` : null; };

// What the typed text can be: text with letters is an address, town or owner; digits and punctuation alone are a
// parcel number once there are four digits, and a house number before that.
export function readQuery(raw) {
  const text = String(raw ?? '').trim().replace(/\s+/g, ' ').slice(0, 80);
  const digits = text.replace(/\D/g, '');
  const hasLetters = /[a-z]/i.test(text);
  return { text, digits, hasLetters, asPin: !hasLetters && digits.length >= 4, usable: hasLetters ? text.length >= 2 : digits.length >= 2 };
}

export async function lookup(project, raw, { everywhere = false } = {}) {
  const q = readQuery(raw);
  const fips = projectCounties(project, everywhere);
  const scopeLabel = fips ? fips.map((f) => countyOf(f)?.name ?? f).join(', ') : 'all loaded counties';
  const empty = { query: q.text, scope: scopeLabel, towns: [], parcels: [], owners: [], elsewhere: [] };
  if (!q.usable) return empty;
  const inScope = fips ? 'c.county_fips = ANY(?) AND ' : '';
  const scopeP = fips ? [fips] : [];
  const any = `%${like(q.text)}%`, starts = `${like(q.text)}%`;
  const PARCEL_COLS = 'c.pin, c.address, c.address_near, c.city, c.postal_city, c.acres, c.county_fips, c.excluded';

  const parcelsBy = async (scopeSql, scopeParams, limit, fuzzy = false) => {
    if (q.asPin) {
      return all(`SELECT ${PARCEL_COLS} FROM candidates c WHERE ${scopeSql}${PIN_DIGITS} LIKE ?
        ORDER BY (${PIN_DIGITS} LIKE ?) DESC, length(c.pin), c.pin LIMIT ${limit}`, [...scopeParams, `%${q.digits}%`, `%${q.digits}`]);
    }
    const rows = await all(`SELECT ${PARCEL_COLS} FROM candidates c WHERE ${scopeSql}c.address ILIKE ?
      ORDER BY CASE WHEN upper(c.address) = upper(?) THEN 0 WHEN c.address ILIKE ? THEN 1 ELSE 2 END, length(c.address), c.address LIMIT ${limit}`,
    [...scopeParams, any, q.text, starts]);
    if (rows.length || !fuzzy || !q.hasLetters || q.text.length < 6) return rows;
    // Nothing contains the text as typed ("coyote hil rd", "Road" for "Rd"): take the closest addresses instead.
    return all(`SELECT ${PARCEL_COLS} FROM candidates c WHERE ${scopeSql}? <% c.address
      ORDER BY word_similarity(?, c.address) DESC, length(c.address) LIMIT ${limit}`, [...scopeParams, q.text, q.text]);
  };

  let parcels = await parcelsBy(inScope, scopeP, 6);

  let towns = [], owners = [];
  if (q.hasLetters) {
    const inProject = (t) => (project?.areas ?? []).some((a) => a.county_fips === t.county_fips && (!a.place || String(t.city).toLowerCase().includes(a.place.toLowerCase())));
    towns = (await all(`SELECT c.city, c.county_fips, count(*)::int AS sites, min(c.lng) AS w, min(c.lat) AS s, max(c.lng) AS e, max(c.lat) AS n
      FROM candidates c WHERE ${inScope}c.city ILIKE ? AND c.excluded IS NULL AND c.lat IS NOT NULL GROUP BY c.city, c.county_fips
      ORDER BY (c.city ILIKE ?) DESC, count(*) DESC LIMIT 4`, [...scopeP, any, starts]))
      .map((t) => ({ name: t.city, county_fips: t.county_fips, county: countyLabel(t.county_fips), sites: t.sites, bounds: [Number(t.w), Number(t.s), Number(t.e), Number(t.n)], inProject: inProject(t) }));
    if (q.text.length >= 3) {
      owners = (await all(`SELECT c.owner_name AS name, count(*)::int AS parcels, round(sum(c.acres)::numeric, 1)::float AS acres
        FROM candidates c WHERE ${inScope}c.owner_name ILIKE ? AND c.owner_type = ANY(?) AND c.excluded IS NULL GROUP BY c.owner_name
        ORDER BY (c.owner_name ILIKE ?) DESC, count(*) DESC, c.owner_name LIMIT 4`, [...scopeP, any, OWNER_TYPES, starts]));
    }
  }

  // Close-but-not-exact addresses are a last resort: only when nothing at all matched the text as typed.
  if (!parcels.length && !towns.length && !owners.length) parcels = await parcelsBy(inScope, scopeP, 6, true);

  // Nothing in the project's counties: say where else Paydirt holds a match, so adding that county is a choice.
  let elsewhere = [];
  if (fips && !parcels.length && !towns.length && !owners.length) {
    const out = await parcelsBy('NOT (c.county_fips = ANY(?)) AND ', [fips], 60, true);
    const by = new Map();
    for (const r of out) by.set(r.county_fips, (by.get(r.county_fips) ?? 0) + 1);
    elsewhere = [...by].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([f, n]) => ({ county_fips: f, county: countyLabel(f) ?? f, matches: n }));
  }
  return { ...empty, towns, parcels: parcels.map((p) => ({ ...p, county: countyLabel(p.county_fips) })), owners, elsewhere };
}
