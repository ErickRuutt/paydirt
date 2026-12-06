import { all, one } from './db.js';
import { httpError } from './mireye.js';
import { countyOf } from './counties.js';
import { jurisdictionKey } from './zoneLayers.js';

// Developer Sentiment: how a town has treated development, by development type. Readings are shared by every
// organization and are not part of site ranking. Durations are worked out from stored dates, never stored.

// A year with only a handful of permits gives a median nobody should lean on, so the headline year is the
// latest one with at least this many; every year is still shown on the town page.
const MIN_PERMITS = 10;

const permitYears = (where, params) => all(`SELECT jurisdiction_id, report_year, count(*)::int AS permits,
    (percentile_cont(0.5) WITHIN GROUP (ORDER BY decision_date - complete_date))::int AS median_days,
    round(avg(decision_date - complete_date))::int AS mean_days, max(decision_date - complete_date)::int AS longest_days,
    count(*) FILTER (WHERE over_deadline)::int AS late
  FROM ds_permit_times ${where} GROUP BY 1, 2 ORDER BY 1, 2 DESC`, params);

export const headlineYear = (years) => years.find((y) => y.permits >= MIN_PERMITS) ?? years[0] ?? null;

// The day a town was read is a calendar day, stored at midnight UTC. Sent as that day's text so a browser
// west of UTC doesn't show the day before.
const READ_ON = "to_char(ds_read_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS ds_read_at";
export const asOfDay = (day) => (day ? `${day}T12:00:00` : null); // noon with no zone: the same day wherever it is read

// Dates go out as text (YYYY-MM-DD) so a server in another time zone can't shift them a day.
// Only the newest reading of each development type.
const LATEST = `SELECT DISTINCT ON (jurisdiction_id, use, subtype) jurisdiction_id, use, subtype, as_of::text AS as_of, council, neighbors, outcomes, score, case_count, evidence_count, summary FROM ds_assessments`;
const LATEST_ORDER = 'ORDER BY jurisdiction_id, use, subtype, as_of DESC';

export async function listTowns() {
  const [towns, readings, years] = await Promise.all([
    all(`SELECT id, kind, name, county_fips, ds_status, ${READ_ON} FROM jurisdictions ORDER BY name`),
    all(`${LATEST} ${LATEST_ORDER}`),
    permitYears('', []),
  ]);
  return towns.map((t) => ({ ...t,
    readings: readings.filter((r) => r.jurisdiction_id === t.id),
    permits: headlineYear(years.filter((y) => y.jurisdiction_id === t.id)) }));
}

export async function getTown(id) {
  const town = await one(`SELECT id, kind, name, county_fips, ds_status, ${READ_ON} FROM jurisdictions WHERE id = ?`, [id]);
  if (!town) throw httpError(404, 'Paydirt has not read that town.');
  const [readings, evidence, cases, events, officials, votes, casts, years, sources, documents] = await Promise.all([
    all(`${LATEST} WHERE jurisdiction_id = ? ${LATEST_ORDER}`, [id]),
    all(`SELECT e.case_id, e.use, e.subtype, e.voice, e.stance, e.summary, e.locator, d.title AS doc_title, d.url AS doc_url, d.doc_date::text AS doc_date
      FROM ds_evidence e JOIN ds_documents d ON d.id = e.document_id WHERE e.jurisdiction_id = ? ORDER BY d.doc_date NULLS LAST, e.id`, [id]),
    all('SELECT id, name, address, file_number, use, subtype, size_note, outcome, delay_cause, summary FROM ds_cases WHERE jurisdiction_id = ? ORDER BY id', [id]),
    all(`SELECT ev.case_id, ev.event_date::text AS event_date, ev.date_precision, ev.kind, ev.note, d.title AS doc_title, d.url AS doc_url
      FROM ds_case_events ev JOIN ds_cases c ON c.id = ev.case_id LEFT JOIN ds_documents d ON d.id = ev.document_id
      WHERE c.jurisdiction_id = ? ORDER BY ev.event_date, ev.id`, [id]),
    all('SELECT id, name, serving FROM ds_officials WHERE jurisdiction_id = ? ORDER BY serving DESC, name', [id]),
    all(`SELECT v.id, v.case_id, v.vote_date::text AS vote_date, v.motion, v.favors_case, v.passed, c.name AS case_name, d.title AS doc_title, d.url AS doc_url
      FROM ds_votes v JOIN ds_documents d ON d.id = v.document_id LEFT JOIN ds_cases c ON c.id = v.case_id
      WHERE d.jurisdiction_id = ? ORDER BY v.vote_date, v.id`, [id]),
    all(`SELECT vc.vote_id, vc.official_id, vc.vote_cast FROM ds_vote_casts vc JOIN ds_officials o ON o.id = vc.official_id WHERE o.jurisdiction_id = ?`, [id]),
    permitYears('WHERE jurisdiction_id = ?', [id]),
    all('SELECT id, kind, name, url, access, note FROM ds_sources WHERE jurisdiction_id = ? ORDER BY id', [id]),
    all('SELECT source_id, title, doc_date::text AS doc_date, url, read_level FROM ds_documents WHERE jurisdiction_id = ? ORDER BY doc_date DESC NULLS LAST, id', [id]),
  ]);
  const stands = caseStands(cases, evidence, votes);
  return { town, readings, evidence, officials, votes, casts, sources, documents, stands, standsSummary: standsSummary(stands),
    cases: cases.map((c) => ({ ...c, events: events.filter((e) => e.case_id === c.id) })),
    permits: { years, headline: headlineYear(years) } };
}

// ---------- Who stood where ----------
// For each past project: where city staff, the council and neighbors stood, and how it ended. Read from the
// evidence and votes already collected; nothing is inferred for a party with no record.

// One party's position from what it said: support / oppose / concern / split / neutral, or null for no record.
export function standOf(stances) {
  const has = (s) => stances.includes(s);
  if (!stances.length) return null;
  const against = has('oppose') || has('concern');
  if (has('support') && against) return 'split';
  if (has('support')) return 'support';
  if (has('oppose')) return 'oppose';
  if (has('concern')) return 'concern';
  return 'neutral';
}

// A project went ahead, was stopped, or is not settled yet.
const ENDED = { approved: 'ahead', built: 'ahead', denied: 'stopped', withdrawn: 'stopped' };

export function caseStands(cases, evidence, votes) {
  return cases.map((c) => {
    const said = (voice) => evidence.filter((e) => e.case_id === c.id && e.voice === voice).map((e) => e.stance);
    // The council's last vote that helped or hurt the project outranks what members said.
    const vote = votes.filter((v) => v.case_id === c.id && v.favors_case != null).at(-1);
    const council = vote ? (vote.passed === vote.favors_case ? 'support' : 'oppose') : standOf(said('council'));
    return { case_id: c.id, name: c.name, outcome: c.outcome, ended: ENDED[c.outcome] ?? null,
      staff: standOf(said('staff')), council, councilFrom: vote ? 'vote' : council ? 'said' : null, neighbors: standOf(said('neighbor')) };
  });
}

// Plain counts across a town's cases. A party counts only where it clearly supported or opposed.
export function standsSummary(stands) {
  const clear = (s) => s === 'support' || s === 'oppose';
  const both = stands.filter((r) => clear(r.staff) && clear(r.council));
  const objected = stands.filter((r) => ['oppose', 'concern'].includes(r.neighbors) && r.ended); // split neighbors are not counted as objecting
  return { withStaff: { cases: both.length, agreed: both.filter((r) => r.staff === r.council).length },
    neighborsObjected: { cases: objected.length, wentAhead: objected.filter((r) => r.ended === 'ahead').length } };
}

// ---------- Inside a project and a site report ----------
// Which reading applies is chosen by the project's development type and the town a site sits in; nothing is linked by hand.

// The wizard's project types (public/start.js USES), as they read in a sentence.
const USE_NAMES = { multifamily: 'multifamily housing', homes: 'single-family homes', hotel: 'a hotel', retail: 'a retail center', commercial: 'commercial space',
  mixed: 'a mixed-use building', industrial: 'a warehouse', storage: 'self-storage', gas: 'a gas station', garage: 'a parking garage', sports_facility: 'a sports facility', farm: 'a farm' };
const SUB_NAMES = { market_rate: 'market-rate', income_restricted: 'income-restricted', supportive: 'supportive', senior: 'senior' };
const titleCase = (s) => String(s ?? '').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

// A project's development type. Projects made before the type was saved carry the default (sports) plus a note
// naming the real use, so that note wins; a use typed in by hand has no key and matches no reading.
export function projectUse(spec) {
  const noted = (spec.pending ?? []).find((x) => x.key === 'other_use_zoning')?.value?.replace(/^zoning that allows /i, '');
  const saved = spec.uses?.[0]?.use ?? null;
  if (noted && (!saved || saved === 'sports_facility')) {
    const key = Object.keys(USE_NAMES).find((k) => USE_NAMES[k] === noted) ?? null;
    return { key, label: noted };
  }
  return { key: saved, label: USE_NAMES[saved] ?? String(saved ?? 'your use').replace(/_/g, ' ') };
}

export const townName = (fips, city) => (city ? titleCase(city) : `Unincorporated ${countyOf(fips)?.name ?? 'county'}`);

async function readingsFor(ids) {
  if (!ids.length) return new Map();
  const [towns, readings, years] = await Promise.all([
    all(`SELECT id, name, ds_status, ${READ_ON} FROM jurisdictions WHERE id = ANY(?)`, [ids]),
    all(`${LATEST} WHERE jurisdiction_id = ANY(?) ${LATEST_ORDER}`, [ids]),
    permitYears('WHERE jurisdiction_id = ANY(?)', [ids]),
  ]);
  return new Map(towns.map((t) => [t.id, { ...t, readings: readings.filter((r) => r.jurisdiction_id === t.id), permits: headlineYear(years.filter((y) => y.jurisdiction_id === t.id)) }]));
}

// The towns a project's saved sites sit in, each with the readings for the project's type.
export async function projectSentiment(project) {
  const use = projectUse(project.spec);
  const places = await all(`SELECT c.county_fips, c.city, count(*)::int AS sites FROM project_properties pp JOIN candidates c ON c.property_uid = pp.property_uid
    WHERE pp.project_id = ? AND pp.saved GROUP BY 1, 2 ORDER BY 3 DESC, 2`, [project.id]);
  const read = await readingsFor(places.map((p) => jurisdictionKey(p.county_fips, p.city)));
  return { use, towns: places.map((p) => {
    const id = jurisdictionKey(p.county_fips, p.city), t = read.get(id);
    return { id, name: t?.name ?? townName(p.county_fips, p.city), sites: p.sites, read: t?.ds_status === 'ready', readAt: t?.ds_read_at ?? null,
      readings: (t?.readings ?? []).filter((r) => r.use === use.key), otherTypes: (t?.readings ?? []).filter((r) => r.use !== use.key).length, permits: t?.permits ?? null };
  }) };
}

const VERDICT = { supportive: 'favorable', mixed: 'neutral', opposed: 'unfavorable', no_evidence: 'unknown' };
const kind = (r, use) => `${r.subtype ? `${SUB_NAMES[r.subtype] ?? r.subtype.replace(/_/g, ' ')} ` : ''}${use.label.replace(/^an? /, '')}`;
const sameAddress = (a, b) => { const n = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9 ]/g, '').replace(/\s+/g, ' ').trim(); return Boolean(n(a)) && n(a) === n(b); };

// One finding ("council" or "neighbors") from the readings that match the project's type. Readings that disagree
// across kinds of the same type (market-rate vs supportive housing) are listed kind by kind, never averaged.
export function appetiteFinding(key, label, who, town, use, readings, extra = {}) {
  const base = { key, label, sources: [{ label: `Developer Sentiment: ${town.name}`, url: `sentiment.html?town=${encodeURIComponent(town.id)}`, asOf: asOfDay(town.readAt) }] };
  const plain = use.label.replace(/^an? /, '');
  // Kinds with no evidence don't vote: one opposed kind among three unread ones is "opposed for that kind", not "mixed".
  const known = readings.filter((r) => r[who] !== 'no_evidence');
  if (!known.length) return { ...base, verdict: 'unknown', basis: 'unknown', finding: `No evidence found in ${town.name} for ${plain}.`, check: extra.check };
  const values = [...new Set(known.map((r) => r[who]))];
  const cases = known.reduce((n, r) => n + r.case_count, 0);
  const sub = (r) => SUB_NAMES[r.subtype] ?? String(r.subtype ?? '').replace(/_/g, ' ');
  const each = known.map((r) => `${values.length === 1 ? kind(r, use) : sub(r)}: ${r[who]}`).join('; ');
  // Evidence for only some kinds can't speak for the project's own kind, so it never earns a favorable or unfavorable mark.
  const partial = known.length < readings.length;
  const lead = `${town.name} ${who} on`;
  const rest = partial ? ' No evidence for the other kinds.' : '';
  return { ...base, verdict: values.length === 1 && !partial ? VERDICT[values[0]] : 'neutral', basis: 'likely',
    finding: `${values.length === 1 ? `${lead} ${each}.` : `${lead} ${plain}, by kind: ${each}.`} Judged from ${cases} past ${cases === 1 ? 'case' : 'cases'}.${rest}`,
    detail: [extra.onSite, ...(extra.summaries ? known.map((r) => r.summary) : [])].filter(Boolean).join(' ') || undefined, check: extra.check };
}

// The two "Will they let you?" findings of a site report. They describe the town, not the parcel, and never move a score.
export async function sentimentFindings(project, c) {
  const use = projectUse(project.spec), id = jurisdictionKey(c.county_fips ?? '53033', c.city);
  const t = (await readingsFor([id])).get(id);
  const town = { id, name: t?.name ?? townName(c.county_fips ?? '53033', c.city), readAt: t?.ds_read_at ?? null };
  const none = (key, label, finding, check) => ({ key, label, verdict: 'unknown', basis: 'unknown', finding, sources: t ? [{ label: `Developer Sentiment: ${town.name}`, url: `sentiment.html?town=${encodeURIComponent(id)}`, asOf: asOfDay(town.readAt) }] : [], check });
  const LABELS = [['government', 'Local government appetite', 'council'], ['community', 'Community appetite', 'neighbors']];
  if (t?.ds_status !== 'ready') return LABELS.map(([k, l, who]) => none(k, l, `Paydirt has not read ${town.name}'s record yet.`, who === 'council' ? `Read ${town.name}'s council minutes for votes on similar projects, or ask Paydirt to with the Feedback button.` : null));
  const readings = t.readings.filter((r) => r.use === use.key);
  if (!readings.length) {
    const has = [...new Set(t.readings.map((r) => (USE_NAMES[r.use] ?? r.use).replace(/^an? /, '')))].join(' and ');
    return LABELS.map(([k, l, who]) => none(k, l, `${town.name} has been read, but not for ${use.label}.${has ? ` It has readings for ${has}.` : ''}`, who === 'council' ? `Open ${town.name}'s Developer Sentiment page to see how it treated other kinds of development.` : null));
  }
  const here = (await all('SELECT name, address, outcome FROM ds_cases WHERE jurisdiction_id = ? AND address IS NOT NULL', [id])).filter((x) => sameAddress(x.address, c.address));
  const onSite = here.length ? `On this site: ${here.map((x) => `${x.name} (${x.outcome.replace(/_/g, ' ')})`).join(', ')}.` : null;
  return LABELS.map(([k, l, who]) => appetiteFinding(k, l, who, town, use, readings, { onSite: who === 'council' ? onSite : null, summaries: who === 'council', check: who === 'council' ? `Open ${town.name}'s Developer Sentiment page and read the cases behind this before relying on it.` : null }));
}
