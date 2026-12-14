import { all, one, run } from './db.js';
import { countyOf } from './counties.js';
import { createProject, getProject } from './projects.js';
import { addArea } from './projectAreas.js';

// The open map: the map with no project chosen. It shows where Paydirt holds land (one dot per county, and an
// outline of the land held there), and lists the land in view. Behind it each person has one unnamed working
// project (projects.open_map), so filters and parcel windows work exactly as they do in a project; saving it as
// a project gives it a name and the counties in view, and the next visit starts a fresh one.

const DIRS = 16;
const DIR = Array.from({ length: DIRS }, (_, k) => [Math.cos((2 * Math.PI * k) / DIRS), Math.sin((2 * Math.PI * k) / DIRS)]);
let cache = null;

// Every county with parcels: where it is, how much it holds, and an outline of the land held. The outline is the
// 16-sided shape that just contains every parcel point: close to the county's shape, not its legal boundary.
export async function loadedCounties() {
  if (cache && Date.now() - cache.at < 10 * 60_000) return cache.rows;
  const reach = DIR.map(([x, y], k) => `max(c.lng * ${x.toFixed(6)} + c.lat * ${y.toFixed(6)}) AS d${k}`).join(', ');
  const rows = await all(`SELECT c.county_fips, count(*)::int AS parcels, count(*) FILTER (WHERE c.excluded IS NULL)::int AS sites,
      avg(c.lng) AS lng, avg(c.lat) AS lat, min(c.lng) AS w, min(c.lat) AS s, max(c.lng) AS e, max(c.lat) AS n, ${reach}
    FROM candidates c WHERE c.lat IS NOT NULL AND c.lng IS NOT NULL AND c.county_fips IS NOT NULL GROUP BY c.county_fips`);
  const out = rows.map((r) => {
    const c = countyOf(r.county_fips);
    // Each side k is the line x·a + y·b = d; neighbours meet at a corner.
    const ring = DIR.map(([a1, b1], k) => {
      const [a2, b2] = DIR[(k + 1) % DIRS], d1 = Number(r[`d${k}`]), d2 = Number(r[`d${(k + 1) % DIRS}`]);
      const det = a1 * b2 - a2 * b1;
      return [(d1 * b2 - d2 * b1) / det, (a1 * d2 - a2 * d1) / det].map((v) => Math.round(v * 1e5) / 1e5);
    });
    return { fips: r.county_fips, name: c?.name ?? r.county_fips, state: c?.state ?? null, parcels: r.parcels, sites: r.sites,
      center: [Number(r.lng), Number(r.lat)], bounds: [Number(r.w), Number(r.s), Number(r.e), Number(r.n)], outline: [...ring, ring[0]] };
  }).sort((a, b) => b.sites - a.sites);
  cache = { at: Date.now(), rows: out };
  return out;
}

// Counties whose land overlaps a [west, south, east, north] box.
export async function countiesIn(bbox) {
  const [w, s, e, n] = bbox;
  return (await loadedCounties()).filter((c) => c.bounds[0] <= e && c.bounds[2] >= w && c.bounds[1] <= n && c.bounds[3] >= s).map((c) => c.fips);
}

// "w,s,e,n" from a query string, or null.
export function readBbox(text) {
  const b = String(text ?? '').split(',').map(Number);
  return b.length === 4 && b.every(Number.isFinite) && b[0] < b[2] && b[1] < b[3] ? b : null;
}

// The person's working project behind the open map, made on first use.
export async function openProject(user) {
  let p = await one('SELECT id FROM projects WHERE open_map AND NOT archived AND org_uid = ? AND created_by = ? ORDER BY id DESC LIMIT 1', [user.orgUid, user.uid]);
  if (!p) {
    p = await createProject({ name: 'Open map', spec: {} }, user);
    await run('UPDATE projects SET open_map = true WHERE id = ?', [p.id]);
  }
  return getProject(p.id, user.orgUid);
}

// Turn the open map's working project into a named project that searches the given counties.
export async function saveAsProject(project, { name, counties } = {}, user) {
  if (!project?.open_map) throw Object.assign(new Error('This is already a project.'), { status: 400 });
  const title = String(name ?? '').trim().slice(0, 120);
  if (!title) throw Object.assign(new Error('Give the project a name.'), { status: 400 });
  const held = new Set((await loadedCounties()).map((c) => c.fips));
  const fips = [...new Set((Array.isArray(counties) ? counties : []).map(String))].filter((f) => held.has(f)).slice(0, 30);
  await run('UPDATE projects SET open_map = false, name = ?, updated_at = now() WHERE id = ?', [title, project.id]);
  for (const f of fips) { const c = countyOf(f); await addArea(project, { fips: f, countyName: c ? `${c.name}, ${c.state}` : f, place: null }, user); }
  return getProject(project.id, user.orgUid);
}
