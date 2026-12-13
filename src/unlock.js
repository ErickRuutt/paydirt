import { all, one, pool } from './db.js';
import { newId } from './ids.js';
import { httpError } from './mireye.js';
import { countyOf, countParcels } from './counties.js';
import { fillAddresses } from './addresses.js';
import { fillZones, fillZoneKinds } from './zoneLayers.js';
import { fillDemand } from './demand.js';
import { fillOwners } from './owners.js';
import { closeRequestsFor } from './areas.js';
import { ladder, recordDatasets } from './datasets.js';
import { addArea } from './projectAreas.js';
import { insertMany, setMeta } from '../scripts/lib/pg-script.js';
import { syncProperties } from '../scripts/lib/properties.js';

// Unlocking a county: name a place ("Sequim"), Paydirt finds its county, counts the parcels of the size you
// want (free), prices them in credits, and on confirm deducts the credits and loads the parcels.
//
// Price: parcels × our data cost per parcel × markup, never under a minimum. 1 credit = $1.
// The per-parcel cost is what a nationwide paid parcel source charges (~$0.02 each), so the price stays
// right when a county has no free source and we have to buy the data.
export const PRICING = {
  perParcelUsd: Number(process.env.UNLOCK_PER_PARCEL_USD ?? 0.02),
  markup: Number(process.env.UNLOCK_MARKUP ?? 2),
  minCredits: Number(process.env.UNLOCK_MIN_CREDITS ?? 20),
};
export const priceFor = (parcels) => Math.max(PRICING.minCredits, Math.ceil(parcels * PRICING.perParcelUsd * PRICING.markup));
export const SIZES = [1, 5, 10, 20, 40];

const UA = 'Paydirt/1.0 (land research tool)';

// Fetch JSON from an outside service. A service that is down or blocks us often answers with an HTML error
// page; turn that into a plain message instead of a JSON parse error.
async function getJson(url, service, headers = {}) {
  let res;
  try { res = await fetch(url, { headers: { 'user-agent': UA, ...headers }, signal: AbortSignal.timeout(15_000) }); }
  catch { throw httpError(502, `${service} didn't answer. Try again in a minute.`); }
  const body = await res.text();
  try { if (res.ok) return JSON.parse(body); } catch { /* not JSON: fall through */ }
  throw httpError(502, `${service} is having trouble right now. Try again in a minute.`);
}

// Point → county. Census TIGERweb first (the same service the town boundaries use), FCC area API as a backup.
async function countyAt(lat, lon) {
  try {
    const url = `https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/1/query?${new URLSearchParams({
      geometry: `${lon},${lat}`, geometryType: 'esriGeometryPoint', inSR: '4326', spatialRel: 'esriSpatialRelIntersects',
      outFields: 'GEOID,NAME', returnGeometry: 'false', f: 'json' })}`;
    const a = (await getJson(url, 'The Census map service')).features?.[0]?.attributes;
    if (a?.GEOID) return { fips: a.GEOID, county: a.NAME };
  } catch { /* try the FCC */ }
  const r = (await getJson(`https://geo.fcc.gov/api/census/area?lat=${lat}&lon=${lon}&format=json`, 'The county lookup service')).results?.[0];
  return r ? { fips: r.county_fips, county: r.county_name, state: r.state_code } : null;
}

// Place text → county, via OpenStreetMap (place) and the Census (county FIPS).
export async function resolvePlace(text) {
  const q = String(text ?? '').trim();
  if (!q) throw httpError(400, 'Name a town, city or county.');
  if (q.length > 120) throw httpError(400, 'Keep the place name under 120 characters.');
  const url = `https://nominatim.openstreetmap.org/search?${new URLSearchParams({ q, countrycodes: 'us', format: 'jsonv2', addressdetails: '1', limit: '1' })}`;
  const hit = (await getJson(url, 'The place search (OpenStreetMap)'))[0];
  if (!hit) throw httpError(404, `Couldn't find "${q}" in the US. Try adding the state, e.g. "${q}, WA".`);
  const c = await countyAt(hit.lat, hit.lon);
  if (!c) throw httpError(404, `Couldn't tell which county "${q}" is in.`);
  const state = c.state ?? hit.address?.['ISO3166-2-lvl4']?.replace(/^US-/, '') ?? null;
  return { place: hit.name || q, label: hit.display_name, fips: c.fips, county: c.county, state };
}

// The smallest parcel size loaded for a county, as one of SIZES (5 when only 5+ acre parcels are loaded),
// or null when nothing is loaded. A project asking for smaller parcels than this needs a smaller unlock.
export async function loadedFrom(fips) {
  const m = (await one('SELECT min(acres) AS m FROM candidates WHERE county_fips = ?', [fips]))?.m;
  if (m == null) return null;
  return [...SIZES].reverse().find((x) => x <= Number(m) + 0.01) ?? SIZES[0];
}
// The unlock size that covers a project's smallest wanted acreage (2 acres → 1+).
export const sizeFor = (acres) => [...SIZES].reverse().find((x) => x <= Number(acres)) ?? SIZES[0];

export async function creditBalance(orgUid) {
  return (await one('SELECT COALESCE(sum(delta), 0)::int AS n FROM credit_ledger WHERE org_uid = ?', [orgUid ?? null])).n;
}

export async function quote(orgUid, { place, minAcres = 10 }) {
  // Any acreage rounds down to an unlock size (2 → 1+), so a project's own size can be sent as is.
  minAcres = SIZES.includes(Number(minAcres)) ? Number(minAcres) : Number(minAcres) > 0 ? sizeFor(minAcres) : 10;
  const p = await resolvePlace(place);
  const c = countyOf(p.fips);
  const loaded = (await one("SELECT count(*)::int AS n FROM candidates WHERE county_fips = ? AND acres >= ? AND excluded IS DISTINCT FROM 'no assessed value (public land, roads or water)'", [p.fips, minAcres])).n;
  const owned = await one(`SELECT unlock_uid, min_acres, created_at FROM county_unlocks WHERE org_uid = ? AND county_fips = ? AND status = 'done'
    AND min_acres <= ? ORDER BY created_at DESC LIMIT 1`, [orgUid ?? null, p.fips, minAcres]);
  // A county loaded by script (King, the Texas counties) is unlocked only once the script has run, and only down
  // to the size it loaded; Paydirt can't load it smaller on its own.
  const from = await loadedFrom(p.fips);
  const scriptCovers = Boolean(c?.loadedByScript && from != null && from <= minAcres);
  const unlocked = Boolean(owned || scriptCovers);
  // One of three stages, so the screen never has to work it out: in_plan, ready or on_request. (`state` is the US state.)
  const supported = Boolean(c && (c.load || scriptCovers));
  const base = { ...p, minAcres, sizes: SIZES, balance: await creditBalance(orgUid), loaded, unlocked, loadedFrom: from,
    stage: unlocked && loaded ? 'in_plan' : supported ? 'ready' : 'on_request', ...(c ? await ladder(p.fips, unlocked) : { layers: [], covered: 0, of: 0 }) };
  if (!supported) {
    return { ...base, supported: false, parcels: null, credits: null,
      why: c?.loadedByScript && from == null
        ? `${p.county}, ${p.state} has a parcel source, but it hasn't been loaded yet. Request it and we'll load it.`
        : c?.loadedByScript
        ? `${p.county}, ${p.state} is loaded for parcels of ${from}+ acres. Paydirt can't load smaller ones on its own yet. Request them and we'll add them.`
        : `Paydirt can't load ${p.county}, ${p.state} on its own yet: its parcel source hasn't been connected. Request it and we'll add it.` };
  }
  const parcels = await countParcels(p.fips, minAcres);
  return { ...base, supported: true, parcels, credits: priceFor(parcels), includes: c.includes ?? null }; // our costs and markup never leave the server
}

// Charge, load, and refund if loading fails. The advisory lock makes two unlocks by one org run one at a time,
// so a balance can't be spent twice.
export async function unlockCounty(user, { place, minAcres, projectId }) {
  const orgUid = user?.orgUid;
  if (!orgUid) throw httpError(403, 'Join an organization before unlocking areas.');
  const q = await quote(orgUid, { place, minAcres });
  if (!q.supported) throw httpError(400, q.why);
  // Unlocking from a project puts the place in that project's search in the same step.
  const toProject = async () => { if (Number(projectId)) await addArea({ id: Number(projectId) }, { fips: q.fips, countyName: `${q.county}, ${q.state}`, place: q.place }, user); };
  if (q.unlocked) { await closeRequestsFor(orgUid, q.fips); await toProject(); return { ...q, status: 'done', already: true }; }
  const uid = newId('unl');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`credits:${orgUid}`]);
    const bal = (await client.query('SELECT COALESCE(sum(delta), 0)::int AS n FROM credit_ledger WHERE org_uid = $1', [orgUid])).rows[0].n;
    if (bal < q.credits) throw httpError(402, `Unlocking costs ${q.credits} credits; you have ${bal}.`);
    await client.query(`INSERT INTO county_unlocks (unlock_uid, org_uid, county_fips, county_name, place, min_acres, parcels, credits, created_by, project_id)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`, [uid, orgUid, q.fips, `${q.county}, ${q.state}`, q.place, q.minAcres, q.parcels, q.credits, user?.uid ?? null, Number(projectId) || null]);
    await client.query(`INSERT INTO credit_ledger (entry_uid, org_uid, delta, reason, ref, note, created_by) VALUES ($1, $2, $3, 'county_unlock', $4, $5, $6)`,
      [newId('crd'), orgUid, -q.credits, uid, `${q.county}, ${q.state}: ${q.parcels} parcels of ${q.minAcres}+ acres`, user?.uid ?? null]);
    await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }

  try {
    const n = q.loaded >= q.parcels * 0.95 ? q.loaded : await loadCounty(q.fips, q.minAcres); // already loaded for someone else
    await one("UPDATE county_unlocks SET status = 'done', loaded = ?, finished_at = now() WHERE unlock_uid = ? RETURNING unlock_uid", [n, uid]);
    await closeRequestsFor(orgUid, q.fips);
    await toProject();
    return { ...q, status: 'done', stage: 'in_plan', unlocked: true, loaded: n, balance: await creditBalance(orgUid), ...(await ladder(q.fips, true)) };
  } catch (e) {
    await one("UPDATE county_unlocks SET status = 'failed', error = ?, finished_at = now() WHERE unlock_uid = ? RETURNING unlock_uid", [String(e.message).slice(0, 500), uid]);
    await one(`INSERT INTO credit_ledger (entry_uid, org_uid, delta, reason, ref, note) VALUES (?, ?, ?, 'refund', ?, ?) RETURNING entry_uid`,
      [newId('crd'), orgUid, q.credits, uid, `Loading ${q.county} failed; credits returned.`]);
    throw httpError(502, `Loading ${q.county} failed, so your ${q.credits} credits were returned. (${e.message})`);
  }
}

const COLS = ['pin', 'address', 'city', 'postal_city', 'zip', 'acres', 'zoning', 'sports_verdict', 'sports_note', 'zoning_source', 'present_use',
  'land_value', 'impr_value', 'mail_address', 'mail_city_state', 'absentee', 'out_of_state', 'lat', 'lng', 'geometry_json',
  'years_held', 'years_since_transfer', 'signals', 'excluded', 'tags', 'businesses', 'owner_type', 'current_use', 'county_fips',
  'zone_name', 'zoning_basis', 'owner_name', 'deed_date', 'zoning_place'];

// Replace a county's rows in one transaction, so a failed load leaves the old rows in place.
export async function loadCounty(fips, minAcres) {
  const c = countyOf(fips);
  const { rows, source, sourceLabel } = await (c.load ?? c.scriptLoad)(minAcres);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // For a large county the planner picks nested loops for the property-ID steps, which ran for many minutes
    // until the connection dropped (Parker, 59,000 parcels). Hash joins finish in seconds. This load's
    // transaction only.
    await client.query('SET LOCAL enable_nestloop = off');
    await client.query('DELETE FROM candidates WHERE county_fips = $1 AND acres >= $2', [fips, minAcres]);
    await insertMany(client, 'candidates', COLS, rows.map((r) => COLS.map((k) => (k === 'county_fips' ? fips : r[k] ?? null))), { onConflict: 'ON CONFLICT (pin) DO NOTHING' });
    await syncProperties(client, { source, countyFips: fips, sourceIds: rows.map((r) => r.pin) });
    await client.query('UPDATE candidates c SET property_uid = p.property_uid FROM properties p WHERE p.source = $1 AND p.source_id = c.pin AND c.county_fips = $2', [source, fips]);
    await setMeta(client, `candidates_${fips}`, rows.length, sourceLabel);
    await client.query('COMMIT');
    await recordDatasets(fips, { rows: rows.length, minAcres });
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
  // Addresses are a nice-to-have: a failure here never undoes the unlock.
  await fillAddresses(fips).catch((e) => console.error(`Addresses for ${fips}: ${e.message}`));
  await fillZones(fips).catch((e) => console.error(`Zones for ${fips}: ${e.message}`));
  await fillZoneKinds(fips).catch((e) => console.error(`Zone kinds for ${fips}: ${e.message}`));
  await fillDemand(fips).catch((e) => console.error(`Nearby households for ${fips}: ${e.message}`));
  await fillOwners(fips).catch((e) => console.error(`Owners for ${fips}: ${e.message}`));
  return rows.length;
}

export async function listUnlocks(orgUid, projectId = null) {
  return all(`SELECT unlock_uid, county_name, place, min_acres, parcels, credits, status, loaded, error, created_at, project_id FROM county_unlocks
    WHERE org_uid = ? ${projectId ? 'AND project_id = ?' : ''} ORDER BY created_at DESC LIMIT 50`, projectId ? [orgUid ?? null, Number(projectId)] : [orgUid ?? null]);
}

export async function grantCredits(orgUid, amount, note, by = null) {
  amount = Math.trunc(Number(amount));
  if (!orgUid || !amount) throw new Error('An org and a whole number of credits are required.');
  await one(`INSERT INTO credit_ledger (entry_uid, org_uid, delta, reason, note, created_by) VALUES (?, ?, ?, 'grant', ?, ?) RETURNING entry_uid`,
    [newId('crd'), orgUid, amount, note ?? null, by]);
  return creditBalance(orgUid);
}
