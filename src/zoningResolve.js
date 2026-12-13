// Per-project zoning verdict resolution over `candidates c`.
// Precedence (highest confidence first; never guesses):
//   1. state-law  — Texas land outside city limits (no county zoning power) -> permitted (known)
//   2. zoning_rules — confirmed > AI-read verdict for (jurisdiction, zone, project use)
//      (for sports_facility, also reads legacy King County columns on candidates)
//   3. zone_atlas — WA State Zoning Atlas verdict for the project's use, ONLY when the parcel's
//      own zone code matches the atlas's zone code (zonesMatch) -> likely, dated
//   4. unknown    — not read yet

import { ATLAS_USES, atlasVerdict } from './zoneAtlas.js';

const ATLAS_LABELS = Object.fromEntries(ATLAS_USES.map((u) => [u.key, u.label]));

// SQL equivalent of zonesMatch(c.zoning, za.zone) in src/zoneAtlas.js.
// Always compares live c.zoning against za.zone so a later county zone update never reads a stale match flag.
export const ATLAS_MATCH_SQL = `(
  c.zoning IS NOT NULL AND za.zone IS NOT NULL
  AND (
    regexp_replace(upper(c.zoning), '[\\s\\-,/()]', '', 'g') = regexp_replace(upper(za.zone), '[\\s\\-,/()]', '', 'g')
    OR (
      upper(regexp_replace(c.zoning, '\\s+', '', 'g')) LIKE upper(regexp_replace(za.zone, '\\s+', '', 'g')) || '-%'
      AND substr(upper(regexp_replace(c.zoning, '\\s+', '', 'g')), length(regexp_replace(za.zone, '\\s+', '', 'g')) + 2) ~ '^[A-Z]+(-[A-Z]+)*$'
    )
  )
)`;

function atlasCodeExpr(key) {
  const safe = String(key).replace(/[^a-z_]/g, '');
  return `upper(COALESCE(za.uses->>'${safe}', 'U'))`;
}

// SQL expression mapping za.uses (JSONB) -> 'permitted' | 'conditional' | 'prohibited' | 'unknown' for a use.
export function atlasVerdictSql(useInfo) {
  const keys = useInfo?.atlasKeys ?? [];
  if (!keys.length) return "'unknown'";
  if (keys.length === 1) {
    const e = atlasCodeExpr(keys[0]);
    return `(CASE ${e} WHEN 'P' THEN 'permitted' WHEN 'C' THEN 'conditional' WHEN 'LA' THEN 'conditional' WHEN 'X' THEN 'prohibited' ELSE 'unknown' END)`;
  }
  const exprs = keys.map(atlasCodeExpr);
  if (useInfo.atlasMode === 'both') {
    return `(CASE
      WHEN ${exprs.map((e) => `${e} = 'X'`).join(' OR ')} THEN 'prohibited'
      WHEN ${exprs.map((e) => `${e} = 'P'`).join(' AND ')} THEN 'permitted'
      WHEN ${exprs.map((e) => `${e} IN ('P', 'C', 'LA')`).join(' AND ')} THEN 'conditional'
      ELSE 'unknown'
    END)`;
  }
  return `(CASE
    WHEN ${exprs.map((e) => `${e} = 'P'`).join(' OR ')} THEN 'permitted'
    WHEN ${exprs.map((e) => `${e} IN ('C', 'LA')`).join(' OR ')} THEN 'conditional'
    WHEN ${exprs.map((e) => `${e} = 'X'`).join(' AND ')} THEN 'prohibited'
    ELSE 'unknown'
  END)`;
}

// JS mirror of atlasVerdictSql — used by fit statements, notes and unit tests.
export function atlasVerdictForUse(usesObj, useInfo) {
  const keys = useInfo?.atlasKeys ?? [];
  if (!usesObj || !keys.length) return { verdict: 'unknown', codes: [] };
  const entries = keys.map((k) => {
    const code = String(usesObj[k] ?? 'U').toUpperCase();
    const v = atlasVerdict(code);
    return { key: k, label: ATLAS_LABELS[k] ?? k, code, verdict: v.verdict, verdictLabel: v.label };
  });
  if (entries.length === 1) return { verdict: entries[0].verdict, codes: entries };
  if (useInfo.atlasMode === 'both') {
    if (entries.some((e) => e.code === 'X')) return { verdict: 'prohibited', codes: entries };
    if (entries.every((e) => e.code === 'P')) return { verdict: 'permitted', codes: entries };
    if (entries.every((e) => ['P', 'C', 'LA'].includes(e.code))) return { verdict: 'conditional', codes: entries };
    return { verdict: 'unknown', codes: entries };
  }
  if (entries.some((e) => e.code === 'P')) return { verdict: 'permitted', codes: entries };
  if (entries.some((e) => ['C', 'LA'].includes(e.code))) return { verdict: 'conditional', codes: entries };
  if (entries.every((e) => e.code === 'X')) return { verdict: 'prohibited', codes: entries };
  return { verdict: 'unknown', codes: entries };
}

// Plain-language explanation for an atlas-backed verdict, naming the exact atlas column(s) and date.
export function atlasNoteForUse(usesObj, useInfo, { place, codeReadAt } = {}) {
  const { verdict, codes } = atlasVerdictForUse(usesObj, useInfo);
  if (verdict === 'unknown') return null;
  const bits = codes.filter((c) => c.verdict !== 'unknown').map((c) => `${c.label}: ${c.label === c.verdictLabel ? c.verdictLabel : c.verdictLabel.toLowerCase()}`);
  const read = codeReadAt ? `read ${String(codeReadAt).slice(0, 10)}` : 'illustrative';
  const where = place ? ` for ${place}` : '';
  return `${bits.join('; ')} (Washington State Zoning Atlas${where}, ${read}). Confirm in the current code.`;
}

// Builds the FROM joins and zero-placeholder SQL expressions for one project's use.
// joinParams goes directly after scoreParams and before whereParams in queries.
export function zoningSqlFor(useInfo) {
  const useKey = useInfo?.key ?? null;
  const legacySports = useKey === 'sports_facility';
  const hasAtlas = Boolean(useInfo?.atlasKeys?.length);

  const joins = [];
  const joinParams = [];
  if (useKey) {
    joins.push(`LEFT JOIN zoning_rules zr ON zr.jurisdiction = c.county_fips || ':' || COALESCE(c.city, '') AND upper(zr.zone) = upper(c.zoning) AND zr.use = ?`);
    joinParams.push(useKey);
  }
  if (hasAtlas) {
    joins.push('LEFT JOIN zone_atlas za ON za.jurisdiction = c.atlas_jurisdiction AND za.zone = c.atlas_zone');
  }

  const atlasV = hasAtlas ? atlasVerdictSql(useInfo) : "'unknown'";
  const verdictExpr = `(CASE
    WHEN c.zoning_basis = 'state-law' THEN 'permitted'
    ${useKey ? "WHEN zr.verdict IS NOT NULL AND zr.verdict <> 'unknown' THEN zr.verdict" : ''}
    ${legacySports ? "WHEN c.sports_verdict IS NOT NULL AND c.sports_verdict <> 'unknown' THEN c.sports_verdict" : ''}
    ${hasAtlas ? `WHEN ${ATLAS_MATCH_SQL} AND ${atlasV} <> 'unknown' THEN ${atlasV}` : ''}
    ELSE 'unknown'
  END)`;

  const basisExpr = `(CASE
    WHEN c.zoning_basis = 'state-law' THEN 'state-law'
    ${useKey ? "WHEN zr.verdict IS NOT NULL AND zr.verdict <> 'unknown' THEN COALESCE(zr.basis, 'confirmed')" : ''}
    ${legacySports ? "WHEN c.sports_verdict IS NOT NULL AND c.sports_verdict <> 'unknown' THEN COALESCE(c.zoning_basis, 'confirmed')" : ''}
    ${hasAtlas ? `WHEN ${ATLAS_MATCH_SQL} AND ${atlasV} <> 'unknown' THEN 'atlas'` : ''}
    ELSE 'unknown'
  END)`;

  const noteExpr = `(CASE
    WHEN c.zoning_basis = 'state-law' THEN c.sports_note
    ${useKey ? "WHEN zr.verdict IS NOT NULL AND zr.verdict <> 'unknown' THEN zr.notes" : ''}
    ${legacySports ? "WHEN c.sports_verdict IS NOT NULL AND c.sports_verdict <> 'unknown' THEN c.sports_note" : ''}
    ELSE NULL
  END)`;

  const sourceExpr = `(CASE
    WHEN c.zoning_basis = 'state-law' THEN c.zoning_source
    ${useKey ? "WHEN zr.verdict IS NOT NULL AND zr.verdict <> 'unknown' THEN zr.source_url" : ''}
    ${legacySports ? "WHEN c.sports_verdict IS NOT NULL AND c.sports_verdict <> 'unknown' THEN c.zoning_source" : ''}
    ${hasAtlas ? `WHEN ${ATLAS_MATCH_SQL} AND ${atlasV} <> 'unknown' THEN za.reference_url` : ''}
    ELSE NULL
  END)`;

  const detailSelect = [
    `${verdictExpr} AS zoning_verdict`,
    `${basisExpr} AS zoning_verdict_basis`,
    `${noteExpr} AS zoning_verdict_note`,
    `${sourceExpr} AS zoning_verdict_source`,
    ...(hasAtlas ? ['za.uses AS _atlas_uses', 'za.place AS _atlas_place', 'za.code_read_at AS _atlas_read_at', 'za.zone AS _atlas_zone', `${ATLAS_MATCH_SQL} AS _atlas_match`] : []),
  ].join(', ');

  return {
    joinsSql: joins.join(' '),
    joinParams,
    verdictExpr,
    basisExpr,
    listSelect: `${verdictExpr} AS zoning_verdict, ${basisExpr} AS zoning_verdict_basis`,
    detailSelect,
  };
}

// Fill in the plain-language atlas note on a candidate detail row when its verdict came from zone_atlas.
export function hydrateZoningDetail(row, useInfo) {
  if (!row) return row;
  const out = { ...row };
  if (out.zoning_verdict_basis === 'atlas' && out._atlas_uses) {
    out.zoning_verdict_note = atlasNoteForUse(out._atlas_uses, useInfo, {
      place: out._atlas_place,
      codeReadAt: out._atlas_read_at ? new Date(out._atlas_read_at).toISOString().slice(0, 10) : null,
    });
  }
  out.zoning_atlas_meta = out._atlas_zone ? {
    zone: out._atlas_zone,
    place: out._atlas_place ?? null,
    match: Boolean(out._atlas_match),
    codeReadAt: out._atlas_read_at ? new Date(out._atlas_read_at).toISOString().slice(0, 10) : null,
  } : null;
  delete out._atlas_uses;
  delete out._atlas_place;
  delete out._atlas_read_at;
  delete out._atlas_zone;
  delete out._atlas_match;
  return out;
}
