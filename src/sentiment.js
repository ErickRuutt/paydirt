import { all, one } from './db.js';
import { httpError } from './mireye.js';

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

// Dates go out as text (YYYY-MM-DD) so a server in another time zone can't shift them a day.
// Only the newest reading of each development type.
const LATEST = `SELECT DISTINCT ON (jurisdiction_id, use, subtype) jurisdiction_id, use, subtype, as_of::text AS as_of, council, neighbors, outcomes, score, case_count, evidence_count, summary FROM ds_assessments`;
const LATEST_ORDER = 'ORDER BY jurisdiction_id, use, subtype, as_of DESC';

export async function listTowns() {
  const [towns, readings, years] = await Promise.all([
    all('SELECT id, kind, name, county_fips, ds_status, ds_read_at FROM jurisdictions ORDER BY name'),
    all(`${LATEST} ${LATEST_ORDER}`),
    permitYears('', []),
  ]);
  return towns.map((t) => ({ ...t,
    readings: readings.filter((r) => r.jurisdiction_id === t.id),
    permits: headlineYear(years.filter((y) => y.jurisdiction_id === t.id)) }));
}

export async function getTown(id) {
  const town = await one('SELECT id, kind, name, county_fips, ds_status, ds_read_at FROM jurisdictions WHERE id = ?', [id]);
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
  return { town, readings, evidence, officials, votes, casts, sources, documents,
    cases: cases.map((c) => ({ ...c, events: events.filter((e) => e.case_id === c.id) })),
    permits: { years, headline: headlineYear(years) } };
}
