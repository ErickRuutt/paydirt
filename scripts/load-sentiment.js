// Load one town's Developer Sentiment records from db/seeds/developer-sentiment/<name>.json (and <name>-permits.json
// if present). Replaces everything stored for that town, in one transaction.
// Usage: npm run sentiment:load -- kenmore
import { existsSync, readFileSync } from 'node:fs';
import { connect } from './lib/pg-script.js';

const name = process.argv[2];
if (!name) { console.error('Usage: npm run sentiment:load -- <town file name, e.g. kenmore>'); process.exit(1); }
const dir = new URL('../db/seeds/developer-sentiment/', import.meta.url);
const seed = JSON.parse(readFileSync(new URL(`${name}.json`, dir), 'utf8'));
const permitsFile = new URL(`${name}-permits.json`, dir);
const permits = existsSync(permitsFile) ? JSON.parse(readFileSync(permitsFile, 'utf8')) : [];

const j = seed.jurisdiction;
const client = await connect();
const ids = { source: {}, doc: {}, case: {}, official: {} };
const ref = (kind, key) => {
  if (key == null) return null;
  if (!(key in ids[kind])) throw new Error(`Unknown ${kind} "${key}" in ${name}.json`);
  return ids[kind][key];
};
const insert = async (sql, params) => (await client.query(`${sql} RETURNING id`, params)).rows[0].id;

try {
  await client.query('BEGIN');
  await client.query(`INSERT INTO jurisdictions (id, kind, name, county_fips, ds_status, ds_read_at) VALUES ($1,$2,$3,$4,'ready',$5)
    ON CONFLICT (id) DO UPDATE SET kind = excluded.kind, name = excluded.name, county_fips = excluded.county_fips, ds_status = 'ready', ds_read_at = excluded.ds_read_at`,
  [j.id, j.kind, j.name, j.county_fips, j.read_at]);
  // Children first. ds_vote_casts and ds_case_events go with their parents.
  for (const t of ['ds_assessments', 'ds_permit_times', 'ds_evidence']) await client.query(`DELETE FROM ${t} WHERE jurisdiction_id = $1`, [j.id]);
  await client.query('DELETE FROM ds_votes WHERE document_id IN (SELECT id FROM ds_documents WHERE jurisdiction_id = $1)', [j.id]);
  for (const t of ['ds_officials', 'ds_cases', 'ds_documents', 'ds_sources']) await client.query(`DELETE FROM ${t} WHERE jurisdiction_id = $1`, [j.id]);

  for (const s of seed.sources) {
    ids.source[s.key] = await insert('INSERT INTO ds_sources (jurisdiction_id, kind, name, url, access, last_checked, note) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [j.id, s.kind, s.name, s.url, s.access, s.access === 'untried' ? null : j.read_at, s.note]);
  }
  for (const d of seed.documents) {
    ids.doc[d.key] = await insert('INSERT INTO ds_documents (source_id, jurisdiction_id, title, doc_date, url, body, read_level) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [ref('source', d.source), j.id, d.title, d.doc_date, d.url, d.body, d.read_level]);
  }
  for (const c of seed.cases) {
    ids.case[c.key] = await insert('INSERT INTO ds_cases (jurisdiction_id, name, address, file_number, use, subtype, size_note, outcome, delay_cause, summary) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
      [j.id, c.name, c.address, c.file_number, c.use, c.subtype, c.size_note, c.outcome, c.delay_cause, c.summary]);
  }
  for (const e of seed.case_events) {
    await client.query('INSERT INTO ds_case_events (case_id, event_date, date_precision, kind, note, document_id) VALUES ($1,$2,$3,$4,$5,$6)',
      [ref('case', e.case), e.date, e.precision, e.kind, e.note, ref('doc', e.doc)]);
  }
  for (const o of seed.officials) {
    ids.official[o.name] = await insert('INSERT INTO ds_officials (jurisdiction_id, name, serving, seated_from, seated_to) VALUES ($1,$2,$3,$4,$5)',
      [j.id, o.name, o.serving, o.seated_from ?? null, o.seated_to ?? null]);
  }
  for (const v of seed.votes) {
    const id = await insert('INSERT INTO ds_votes (document_id, case_id, vote_date, motion, favors_case, passed) VALUES ($1,$2,$3,$4,$5,$6)',
      [ref('doc', v.doc), ref('case', v.case), v.date, v.motion, v.favors_case, v.passed]);
    for (const [cast, names] of [['yes', v.yes], ['no', v.no], ['abstain', v.abstain ?? []]]) {
      for (const n of names) await client.query('INSERT INTO ds_vote_casts (vote_id, official_id, vote_cast) VALUES ($1,$2,$3)', [id, ref('official', n), cast]);
    }
  }
  for (const e of seed.evidence) {
    await client.query('INSERT INTO ds_evidence (jurisdiction_id, document_id, case_id, use, subtype, voice, stance, summary, locator) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
      [j.id, ref('doc', e.doc), ref('case', e.case), e.use, e.subtype ?? null, e.voice, e.stance, e.summary, e.locator]);
  }
  for (const p of permits) {
    await client.query('INSERT INTO ds_permit_times (jurisdiction_id, report_year, permit_id, permit_type, complete_date, decision_date, paused_days, over_deadline, document_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
      [j.id, p.report_year, p.permit_id, p.permit_type, p.complete_date, p.decision_date, p.paused_days, p.over_deadline, ref('doc', p.doc)]);
  }
  // Counts come from what was just loaded, so an assessment can't claim more evidence than exists.
  for (const a of seed.assessments) {
    const match = (r) => r.use === a.use && (r.subtype ?? '') === a.subtype;
    await client.query(`INSERT INTO ds_assessments (jurisdiction_id, use, subtype, as_of, council, neighbors, outcomes, score, case_count, evidence_count, summary, method_version)
      VALUES ($1,$2,$3,$4,$5,$6,$7,NULL,$8,$9,$10,0)`,
    [j.id, a.use, a.subtype, j.read_at, a.council, a.neighbors, a.outcomes, seed.cases.filter(match).length, seed.evidence.filter(match).length, a.summary]);
  }
  await client.query('COMMIT');
  console.log(`${j.name}: ${seed.sources.length} sources, ${seed.documents.length} documents, ${seed.cases.length} cases, ${seed.case_events.length} milestones, ${seed.officials.length} officials, ${seed.votes.length} votes, ${seed.evidence.length} evidence, ${permits.length} permits, ${seed.assessments.length} assessments.`);
} catch (e) {
  await client.query('ROLLBACK');
  console.error(`Nothing was loaded: ${e.message}`);
  process.exitCode = 1;
} finally {
  await client.end();
}
