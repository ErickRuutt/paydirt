-- Paydirt schema. Applied by `npm run db:migrate` over the direct (unpooled) connection.
-- Idempotent: safe to re-run.

CREATE TABLE IF NOT EXISTS api_calls (
  id SERIAL PRIMARY KEY,
  endpoint TEXT NOT NULL,
  request_json TEXT NOT NULL,
  status INTEGER,
  charged_usd DOUBLE PRECISION DEFAULT 0,
  result_count INTEGER,
  error TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS parcels (
  parcelnumb TEXT PRIMARY KEY,
  county TEXT,
  jurisdiction TEXT,
  address TEXT,
  acres DOUBLE PRECISION,
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  owner TEXT,
  mail_address TEXT,
  zoning TEXT,
  zoning_type TEXT,
  zoning_description TEXT,
  zoning_code_link TEXT,
  use_desc TEXT,
  land_value DOUBLE PRECISION,
  parcel_value DOUBLE PRECISION,
  sale_price DOUBLE PRECISION,
  sale_date TEXT,
  last_transfer_date TEXT,
  slope_p50 DOUBLE PRECISION,
  slope_p90 DOUBLE PRECISION,
  slope_frac_over_5 DOUBLE PRECISION,
  slope_valid_frac DOUBLE PRECISION,
  elev_high DOUBLE PRECISION,
  elev_low DOUBLE PRECISION,
  flood_fraction DOUBLE PRECISION,
  wetland_fraction DOUBLE PRECISION,
  developable_acres DOUBLE PRECISION,
  boundary_geojson TEXT,
  raw_json TEXT,
  status TEXT DEFAULT 'new',
  notes TEXT DEFAULT '',
  first_seen TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS enrichments (
  id SERIAL PRIMARY KEY,
  parcelnumb TEXT NOT NULL,
  presets TEXT NOT NULL,
  match_status TEXT,
  raw_json TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS enrichments_parcel ON enrichments (parcelnumb);

CREATE TABLE IF NOT EXISTS dataset_meta (
  name TEXT PRIMARY KEY,
  imported_at TEXT,
  rows INTEGER,
  source TEXT
);

CREATE TABLE IF NOT EXISTS block_groups (
  geoid TEXT PRIMARY KEY,
  acs_year INTEGER,
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  population INTEGER,
  households INTEGER,
  hh_200k_plus INTEGER,
  median_income INTEGER,
  hh_with_kids INTEGER,
  geometry_json TEXT
);

CREATE TABLE IF NOT EXISTS zoning_rules (
  jurisdiction TEXT NOT NULL,
  zone TEXT NOT NULL,
  use TEXT NOT NULL,
  verdict TEXT NOT NULL CHECK (verdict IN ('permitted','conditional','prohibited','unknown')),
  source_url TEXT,
  notes TEXT,
  updated_at TIMESTAMPTZ DEFAULT now(),
  PRIMARY KEY (jurisdiction, zone, use)
);

CREATE TABLE IF NOT EXISTS isochrones (
  key TEXT PRIMARY KEY,
  profile TEXT NOT NULL,
  geojson TEXT NOT NULL,
  fetched_at TIMESTAMPTZ DEFAULT now()
);

-- King County sales history, trimmed to parcels of 5+ acres (the land Paydirt searches).
CREATE TABLE IF NOT EXISTS sales (
  pin TEXT NOT NULL,
  doc_date TEXT,
  price DOUBLE PRECISION,
  instrument INTEGER,
  reason INTEGER,
  warning TEXT,
  seller TEXT,
  buyer TEXT,
  excise_nbr TEXT,
  recording_nbr TEXT
);
CREATE INDEX IF NOT EXISTS sales_pin_date ON sales (pin, doc_date);

-- Every King County parcel of 5+ acres, scored for fit, owner likelihood to sell and market.
-- Rebuilt by `npm run import:candidates` from free county data; no paid API calls.
CREATE TABLE IF NOT EXISTS candidates (
  pin TEXT PRIMARY KEY,
  address TEXT,
  city TEXT,               -- NULL = unincorporated King County
  postal_city TEXT,
  zip TEXT,
  acres DOUBLE PRECISION,
  zoning TEXT,
  sports_verdict TEXT,     -- permitted / conditional / prohibited / unknown
  sports_note TEXT,
  present_use TEXT,
  prop_type TEXT,
  land_value DOUBLE PRECISION,
  impr_value DOUBLE PRECISION,
  tax_status TEXT,         -- T taxable, X exempt, O operating
  current_use TEXT,        -- open space / farm / timber tax program, if any
  mail_address TEXT,
  mail_city_state TEXT,
  absentee BOOLEAN,
  out_of_state BOOLEAN,
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  geometry_json TEXT,
  years_held DOUBLE PRECISION,       -- since last market sale
  years_since_transfer DOUBLE PRECISION,
  signals TEXT,                      -- JSON array
  hh200k_10mi INTEGER,
  share200k_10mi DOUBLE PRECISION,
  kids_share_10mi DOUBLE PRECISION,
  fit_score INTEGER,
  owner_score INTEGER,
  market_score INTEGER,
  score INTEGER,
  excluded TEXT,                     -- reason it's hidden by default, or NULL
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Review state for candidates, kept apart so rebuilding candidates never wipes it.
CREATE TABLE IF NOT EXISTS candidate_reviews (
  pin TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'new',
  notes TEXT DEFAULT '',
  updated_by TEXT,
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Added Nov 21, 2026: where each zoning verdict came from (county or city code URL).
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS zoning_source TEXT;

-- Added Nov 21, 2026: search profiles. Scores are computed from a profile at read time, so the
-- candidates table holds facts only.
CREATE TABLE IF NOT EXISTS profiles (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  config TEXT NOT NULL,          -- JSON, see src/profiles.js DEFAULT_PROFILE
  created_by TEXT,
  updated_at TIMESTAMPTZ DEFAULT now()
);
DROP INDEX IF EXISTS candidates_score;
ALTER TABLE candidates DROP COLUMN IF EXISTS fit_score, DROP COLUMN IF EXISTS owner_score,
  DROP COLUMN IF EXISTS market_score, DROP COLUMN IF EXISTS score;

-- Added Nov 21, 2026: projects (docs/projects-spec.md). A project is one buyer's search: brief,
-- versioned criteria spec, and its own shortlist and notes. Replaces search profiles.
CREATE TABLE IF NOT EXISTS projects (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  brief TEXT DEFAULT '',
  spec TEXT NOT NULL,              -- JSON criteria spec (src/spec.js)
  spec_version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  archived BOOLEAN DEFAULT false
);
CREATE TABLE IF NOT EXISTS project_spec_history (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  spec TEXT NOT NULL,
  change_note TEXT DEFAULT '',
  source TEXT DEFAULT 'form',      -- form / markdown / interview / mcp / migration
  changed_by TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS project_reviews (
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  pin TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  notes TEXT DEFAULT '',
  updated_by TEXT,
  updated_at TIMESTAMPTZ DEFAULT now(),
  PRIMARY KEY (project_id, pin)
);
CREATE TABLE IF NOT EXISTS project_members (
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'editor',   -- owner / editor / viewer
  added_at TIMESTAMPTZ DEFAULT now(),
  PRIMARY KEY (project_id, user_id)
);

-- Search profiles and global reviews were replaced by projects (Nov 21, 2026).
DROP TABLE IF EXISTS profiles;
DROP TABLE IF EXISTS candidate_reviews;

-- Added Nov 21, 2026: what's operating on a parcel and who owns it (shared facts every project can filter on).
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS tags TEXT;          -- JSON array, see TAG_LABELS in src/spec.js
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS businesses TEXT;    -- JSON [{label, kind, status, note}] from OpenStreetMap
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS owner_type TEXT;    -- individual / trust / llc / company / government
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS mail_attn TEXT;     -- attention line on the tax bill

-- Added Nov 21, 2026: platform identity (docs/projects-spec.md). Two layers of property IDs:
--   properties.property_uid  — the parcel itself, assigned once when it enters the master data; never changes.
--   project_properties.pp_uid — that property inside one organization's project (saved flag, status, notes).
-- Counts across organizations may only ever be reported as totals, never as who saved what.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE IF NOT EXISTS orgs (
  org_uid TEXT PRIMARY KEY,                 -- org_…
  name TEXT NOT NULL,
  clerk_org_id TEXT UNIQUE,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS users (
  user_uid TEXT PRIMARY KEY,                -- usr_…
  clerk_user_id TEXT UNIQUE NOT NULL,
  org_uid TEXT REFERENCES orgs(org_uid),
  created_at TIMESTAMPTZ DEFAULT now(),
  last_seen_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS properties (
  property_uid TEXT PRIMARY KEY,            -- prop_…
  source TEXT NOT NULL,                     -- e.g. kc_assessor
  source_id TEXT NOT NULL,                  -- e.g. King County parcel number
  county_fips TEXT,
  first_seen_at TIMESTAMPTZ DEFAULT now(),
  last_seen_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (source, source_id)
);
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS property_uid TEXT;
CREATE INDEX IF NOT EXISTS candidates_property_uid ON candidates (property_uid);
ALTER TABLE projects ADD COLUMN IF NOT EXISTS project_uid TEXT UNIQUE;    -- prj_…
ALTER TABLE projects ADD COLUMN IF NOT EXISTS org_uid TEXT REFERENCES orgs(org_uid);
CREATE TABLE IF NOT EXISTS project_properties (
  pp_uid TEXT PRIMARY KEY,                  -- pp_…
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  property_uid TEXT NOT NULL REFERENCES properties(property_uid),
  org_uid TEXT REFERENCES orgs(org_uid),
  saved BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'new',       -- new / shortlist / contacted / rejected
  notes TEXT DEFAULT '',
  added_by TEXT REFERENCES users(user_uid),
  saved_at TIMESTAMPTZ,
  updated_by TEXT REFERENCES users(user_uid),
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (project_id, property_uid)
);
CREATE INDEX IF NOT EXISTS project_properties_org_saved ON project_properties (org_uid) WHERE saved;
CREATE TABLE IF NOT EXISTS events (
  event_uid TEXT PRIMARY KEY,               -- evt_…
  type TEXT NOT NULL,                       -- property.saved / property.unsaved / property.status_changed / property.viewed
  property_uid TEXT,
  pp_uid TEXT,
  project_id INTEGER,
  org_uid TEXT,
  user_uid TEXT,
  data TEXT,                                -- JSON details
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS events_property ON events (property_uid, type);

-- Added Nov 21, 2026: in-app feedback. Kept here first so nothing is lost; also sent to Notion
-- (NOTION_TOKEN + NOTION_FEEDBACK_DB) for review. notion_error holds why a send failed.
CREATE TABLE IF NOT EXISTS feedback (
  feedback_uid TEXT PRIMARY KEY,
  user_uid TEXT REFERENCES users(user_uid),
  org_uid TEXT,
  name TEXT,
  email TEXT,
  kind TEXT NOT NULL DEFAULT 'idea',
  message TEXT NOT NULL,
  page TEXT,
  notion_page_id TEXT,
  notion_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS feedback_created ON feedback (created_at DESC);

-- Added Nov 21, 2026: one row per project version, so two saves can never write the same version.
CREATE UNIQUE INDEX IF NOT EXISTS project_spec_history_version ON project_spec_history (project_id, version);

-- Added Nov 22, 2026: requests to unlock more areas (a county, a city, or a city's zoning). Also copied to
-- the Notion feedback table; status here is what the app shows the person who asked.
CREATE TABLE IF NOT EXISTS area_requests (
  request_uid TEXT PRIMARY KEY,             -- area_…
  org_uid TEXT,
  user_uid TEXT REFERENCES users(user_uid),
  requested_by_name TEXT,
  kind TEXT NOT NULL DEFAULT 'city',        -- county / city / zoning
  area TEXT NOT NULL,
  use_text TEXT,
  notes TEXT,
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'requested', -- requested / in_progress / unlocked / declined
  feedback_uid TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS area_requests_org ON area_requests (org_uid, created_at DESC);

-- Added Nov 23, 2026: more than one county. Existing rows are King County.
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS county_fips TEXT;
UPDATE candidates SET county_fips = '53033' WHERE county_fips IS NULL;
CREATE INDEX IF NOT EXISTS candidates_county ON candidates (county_fips);

-- Added Nov 23, 2026: credits. One row per change to an organization's balance (balance = sum of delta).
-- Grants are added by hand while testing (npm run credits:grant); card purchases come later.
CREATE TABLE IF NOT EXISTS credit_ledger (
  entry_uid TEXT PRIMARY KEY,               -- crd_…
  org_uid TEXT NOT NULL,
  delta INTEGER NOT NULL,                   -- + grant or refund, − spend
  reason TEXT NOT NULL,                     -- grant / county_unlock / refund
  ref TEXT,                                 -- e.g. the unlock_uid
  note TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS credit_ledger_org ON credit_ledger (org_uid, created_at DESC);

-- Added Nov 23, 2026: a county's parcels bought by an organization (the quote they accepted, and how loading went).
CREATE TABLE IF NOT EXISTS county_unlocks (
  unlock_uid TEXT PRIMARY KEY,              -- unl_…
  org_uid TEXT NOT NULL,
  county_fips TEXT NOT NULL,
  county_name TEXT NOT NULL,
  place TEXT,                               -- what the person typed, e.g. Sequim
  min_acres DOUBLE PRECISION NOT NULL,
  parcels INTEGER NOT NULL,                 -- count at quote time
  credits INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'loading',   -- loading / done / failed
  loaded INTEGER,
  error TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS county_unlocks_org ON county_unlocks (org_uid, created_at DESC);

-- Added Nov 23, 2026: where a parcel's address came from (county address points fill gaps in the parcel layer),
-- and the closest road for parcels with no address at all (shown as "Near …", never as the address).
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS address_source TEXT;
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS address_near TEXT;

-- Added Nov 23, 2026: web research on a parcel (findings with the pages they came from). Shared across
-- organizations like every other parcel fact; the organization that ran it paid the credit.
CREATE TABLE IF NOT EXISTS parcel_research (
  research_uid TEXT PRIMARY KEY,            -- rsc_…
  pin TEXT NOT NULL,
  property_uid TEXT,
  org_uid TEXT,
  findings TEXT NOT NULL,                   -- JSON [{category, text, sources: [{url, title}]}]
  searches INTEGER,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS parcel_research_pin ON parcel_research (pin, created_at DESC);

-- Added Nov 23, 2026: unlocks started from inside a project remember it (requests already do).
ALTER TABLE county_unlocks ADD COLUMN IF NOT EXISTS project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL;

-- Added Nov 23, 2026: the county a request is for, so it can show "Ready to unlock" once Paydirt can load that
-- county and close itself when the county is unlocked.
ALTER TABLE area_requests ADD COLUMN IF NOT EXISTS county_fips TEXT;

-- Added Nov 23, 2026: a project's search areas. One row per place the project searches: a county, optionally
-- narrowed to a town in it (place NULL = the whole county). Replaces town names typed into the Where criterion,
-- so "Auburn" always means Auburn in one county. county_fips is NULL only for a name Paydirt couldn't place.
CREATE TABLE IF NOT EXISTS project_areas (
  area_uid TEXT PRIMARY KEY,                -- par_…
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  county_fips TEXT,
  county_name TEXT,                         -- "Clallam County, WA"
  place TEXT,                               -- town inside the county, or NULL for all of it
  added_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS project_areas_one ON project_areas (project_id, COALESCE(county_fips, ''), lower(COALESCE(place, '')));

-- Added Nov 23, 2026: what Paydirt holds for each county, one row per layer of facts (parcels, owners, sales,
-- zoning, environment). Says where it came from, what it cost us, the terms we hold it under and how fresh it is.
-- The unlock screen reads this to show what an unlock does and doesn't include.
CREATE TABLE IF NOT EXISTS datasets (
  county_fips TEXT NOT NULL,
  layer TEXT NOT NULL,                      -- parcels / owners / sales / zoning / environment
  status TEXT NOT NULL DEFAULT 'loaded',    -- loaded / partial
  rows INTEGER,
  min_acres DOUBLE PRECISION,
  source_label TEXT,
  source_url TEXT,
  licence TEXT,                             -- e.g. public record
  cost_usd DOUBLE PRECISION DEFAULT 0,      -- what we paid for it (0 = free public source)
  note TEXT,
  as_of TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (county_fips, layer)
);

-- Added Nov 24, 2026: zone codes joined from public zoning maps, and use rules read from the code by Paydirt.
-- zoning_basis: 'read' = read from the code by Paydirt and not yet checked by a person; 'confirmed' = a person checked it.
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS zone_name TEXT;
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS zoning_basis TEXT;
-- zoning_rules.jurisdiction for these rows is "<county_fips>:<CITY>" ("<county_fips>:" = unincorporated).
ALTER TABLE zoning_rules ADD COLUMN IF NOT EXISTS zone_name TEXT;
ALTER TABLE zoning_rules ADD COLUMN IF NOT EXISTS basis TEXT NOT NULL DEFAULT 'confirmed';
ALTER TABLE zoning_rules ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ;
ALTER TABLE zoning_rules ADD COLUMN IF NOT EXISTS read_by TEXT;

-- Households at or above each income level (JSON: {"50":n,"75":n,"100":n,"125":n,"150":n,"200":n}, thousands of dollars).
ALTER TABLE block_groups ADD COLUMN IF NOT EXISTS hh_income TEXT;
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS hh_income_10mi TEXT;

-- Added Nov 28, 2026: Developer Sentiment. How a city or county has treated development, by project type, built
-- from public records. Shared by every organization. Three layers: collected (ds_sources, ds_documents),
-- extracted (ds_cases, ds_case_events, ds_officials, ds_votes, ds_evidence, ds_permit_times) and concluded
-- (ds_assessments, recomputed from the layers below it). Never part of site ranking.
-- jurisdictions.id is the zoning key: "<county_fips>:<CITY>" ("<county_fips>:" = unincorporated).
CREATE TABLE IF NOT EXISTS jurisdictions (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,                       -- city / county
  name TEXT NOT NULL,
  county_fips TEXT NOT NULL,
  ds_status TEXT NOT NULL DEFAULT 'not_started',  -- not_started / reading / ready / stale
  ds_read_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS ds_sources (
  id SERIAL PRIMARY KEY,
  jurisdiction_id TEXT NOT NULL REFERENCES jurisdictions(id),
  kind TEXT NOT NULL,                       -- minutes / permit_report / project_pages / permit_portal / examiner / news / video / third_party
  name TEXT NOT NULL,
  url TEXT,
  access TEXT NOT NULL,                     -- open / by_hand / blocked / untried
  last_checked TIMESTAMPTZ,
  note TEXT
);
CREATE TABLE IF NOT EXISTS ds_documents (
  id SERIAL PRIMARY KEY,
  source_id INTEGER NOT NULL REFERENCES ds_sources(id),
  jurisdiction_id TEXT NOT NULL REFERENCES jurisdictions(id),
  title TEXT NOT NULL,
  doc_date DATE,
  url TEXT NOT NULL,
  body TEXT,                                -- council / planning_commission / examiner / staff / press
  read_level TEXT NOT NULL,                 -- full / summary / unread
  text_hash TEXT,                           -- to notice when a posted document changes
  UNIQUE (jurisdiction_id, url)
);
CREATE TABLE IF NOT EXISTS ds_cases (
  id SERIAL PRIMARY KEY,
  jurisdiction_id TEXT NOT NULL REFERENCES jurisdictions(id),
  name TEXT NOT NULL,
  address TEXT,
  parcel_id TEXT,
  file_number TEXT,                         -- the city's own number
  use TEXT NOT NULL,                        -- a project type key from the intake (multifamily, mixed, hotel...)
  subtype TEXT,                             -- market_rate / income_restricted / supportive / senior
  size_note TEXT,
  outcome TEXT NOT NULL,                    -- proposed / under_review / approved / denied / withdrawn / built
  delay_cause TEXT,                         -- site_cost / financing / opposition / redesign / city_review / appeal
  summary TEXT
);
CREATE TABLE IF NOT EXISTS ds_case_events (
  id SERIAL PRIMARY KEY,
  case_id INTEGER NOT NULL REFERENCES ds_cases(id) ON DELETE CASCADE,
  event_date DATE NOT NULL,
  date_precision TEXT NOT NULL DEFAULT 'day',  -- day / month / year (month and year use the first day)
  kind TEXT NOT NULL,                       -- concept / pre_application / complete_application / hearing / vote / decision / permit / appeal / built / other
  note TEXT,
  document_id INTEGER REFERENCES ds_documents(id)
);
CREATE TABLE IF NOT EXISTS ds_officials (
  id SERIAL PRIMARY KEY,
  jurisdiction_id TEXT NOT NULL REFERENCES jurisdictions(id),
  name TEXT NOT NULL,
  serving BOOLEAN NOT NULL,                 -- on the body as of the jurisdiction's ds_read_at
  seated_from DATE,
  seated_to DATE,
  UNIQUE (jurisdiction_id, name)
);
CREATE TABLE IF NOT EXISTS ds_votes (
  id SERIAL PRIMARY KEY,
  document_id INTEGER NOT NULL REFERENCES ds_documents(id),
  case_id INTEGER REFERENCES ds_cases(id),
  vote_date DATE NOT NULL,
  motion TEXT NOT NULL,
  favors_case BOOLEAN,                      -- does a Yes help the project? NULL = neither
  passed BOOLEAN NOT NULL
);
CREATE TABLE IF NOT EXISTS ds_vote_casts (
  vote_id INTEGER NOT NULL REFERENCES ds_votes(id) ON DELETE CASCADE,
  official_id INTEGER NOT NULL REFERENCES ds_officials(id),
  vote_cast TEXT NOT NULL,                  -- yes / no / abstain / absent
  PRIMARY KEY (vote_id, official_id)
);
-- No resident names or addresses here: voice says who, summary is our own sentence.
CREATE TABLE IF NOT EXISTS ds_evidence (
  id SERIAL PRIMARY KEY,
  jurisdiction_id TEXT NOT NULL REFERENCES jurisdictions(id),
  document_id INTEGER NOT NULL REFERENCES ds_documents(id),
  case_id INTEGER REFERENCES ds_cases(id),
  use TEXT,                                 -- NULL = about development in general
  subtype TEXT,
  voice TEXT NOT NULL,                      -- council / staff / neighbor / applicant / press
  stance TEXT NOT NULL,                     -- support / concern / oppose / neutral
  summary TEXT NOT NULL,
  locator TEXT                              -- page or video timestamp
);
-- One permit from a city's annual report to the state. Durations are computed from the two dates, never stored.
CREATE TABLE IF NOT EXISTS ds_permit_times (
  jurisdiction_id TEXT NOT NULL REFERENCES jurisdictions(id),
  report_year INTEGER NOT NULL,
  permit_id TEXT NOT NULL,
  permit_type TEXT NOT NULL,
  complete_date DATE NOT NULL,
  decision_date DATE NOT NULL,
  paused_days INTEGER,
  over_deadline BOOLEAN,
  document_id INTEGER REFERENCES ds_documents(id),
  PRIMARY KEY (jurisdiction_id, report_year, permit_id)
);
CREATE TABLE IF NOT EXISTS ds_assessments (
  jurisdiction_id TEXT NOT NULL REFERENCES jurisdictions(id),
  use TEXT NOT NULL,
  subtype TEXT NOT NULL DEFAULT '',
  as_of DATE NOT NULL,
  council TEXT NOT NULL,                    -- supportive / mixed / opposed / no_evidence
  neighbors TEXT NOT NULL,                  -- supportive / mixed / opposed / no_evidence
  outcomes TEXT NOT NULL,                   -- favorable / mixed / unfavorable / no_evidence
  score INTEGER,                            -- 0 to 100; NULL = not scored
  case_count INTEGER NOT NULL,
  evidence_count INTEGER NOT NULL,
  summary TEXT,
  method_version INTEGER NOT NULL,          -- 0 = written by hand
  PRIMARY KEY (jurisdiction_id, use, subtype, as_of)
);

-- The general kind of the zone (residential, commercial, mixed, industrial, rural, resource), only where the
-- zone's meaning is on record (src/zoneKind.js). NULL = not on record.
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS zone_kind TEXT;

-- Added Dec 4, 2026: outreach on a site inside a project. Who you are dealing with is kept on the
-- project's copy of the property; each call, email, letter, meeting or note is one dated row.
ALTER TABLE project_properties ADD COLUMN IF NOT EXISTS contact_role TEXT;   -- owner / agent
ALTER TABLE project_properties ADD COLUMN IF NOT EXISTS contact_name TEXT;
ALTER TABLE project_properties ADD COLUMN IF NOT EXISTS contact_phone TEXT;
ALTER TABLE project_properties ADD COLUMN IF NOT EXISTS contact_email TEXT;
-- project_properties.status is now: new / shortlist / contacted / talking / offer / rejected
CREATE TABLE IF NOT EXISTS outreach (
  outreach_uid TEXT PRIMARY KEY,            -- out_…
  pp_uid TEXT NOT NULL REFERENCES project_properties(pp_uid) ON DELETE CASCADE,
  org_uid TEXT REFERENCES orgs(org_uid),
  kind TEXT NOT NULL,                       -- call / email / letter / meeting / note
  happened_on DATE NOT NULL DEFAULT CURRENT_DATE,
  body TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES users(user_uid),
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS outreach_pp ON outreach (pp_uid, happened_on DESC, created_at DESC);
-- The old notes box becomes the first log entry. Runs once per note: the note is cleared as it is copied.
WITH moved AS (
  INSERT INTO outreach (outreach_uid, pp_uid, org_uid, kind, happened_on, body, created_by, created_at)
  SELECT 'out_' || substr(md5(pp.pp_uid || pp.notes), 1, 20), pp.pp_uid, pp.org_uid, 'note', pp.updated_at::date, pp.notes, pp.updated_by, pp.updated_at
  FROM project_properties pp WHERE COALESCE(pp.notes, '') <> ''
  ON CONFLICT (outreach_uid) DO NOTHING RETURNING pp_uid)
UPDATE project_properties SET notes = '' WHERE pp_uid IN (SELECT pp_uid FROM moved);

-- Texas appraisal districts publish the owner's name and the date of the last deed (no sale prices: Texas is a
-- non-disclosure state). Washington owners come from the King sales table instead, so these stay empty there.
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS owner_name TEXT;
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS deed_date DATE;

-- One key per owner, so an owner's land can be added up across towns and counties (src/owners.js). Companies key on
-- their cleaned-up name; people on name and mailing address. Confidential and blank owners have none.
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS owner_key TEXT;
CREATE INDEX IF NOT EXISTS candidates_owner_key ON candidates (owner_key) WHERE owner_key IS NOT NULL;

-- Added Dec 9, 2026: zones from the Washington State Zoning Atlas (WA Department of Commerce), one row per
-- jurisdiction and zone: what the zone allows for 11 uses and its development standards (src/zoneAtlas.js).
-- The atlas is "illustrative", read from each code around late 2024, so its answers are shown as Likely and
-- only where its zone matches the parcel's own zone code. jurisdiction is "<county_fips>:<CITY>" ("<county_fips>:" = unincorporated).
CREATE TABLE IF NOT EXISTS zone_atlas (
  jurisdiction TEXT NOT NULL,
  zone TEXT NOT NULL,
  place TEXT NOT NULL,                      -- the atlas's name for the jurisdiction
  zone_name TEXT,
  general TEXT,                             -- atlas general class code (COM, IND, LIR, MR, MXU, RUR, NRL, ...)
  specific TEXT,                            -- atlas specific class code (MHR3-4, MXU4, COMRET, ...)
  uses JSONB NOT NULL,                      -- {"residential": "P", "retail": "X", ...}: P / C / LA / X / U
  standards JSONB NOT NULL,                 -- {"max_height_ft": 35, "max_far": 2, ...}; absent = not on record
  reference_url TEXT,
  code_read_at DATE,                        -- when the atlas read the jurisdiction's code
  normalized_at DATE,
  source TEXT NOT NULL DEFAULT 'waza',
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (jurisdiction, zone)
);
-- The atlas zone each parcel's centre point falls in (NULL = not checked or outside the atlas).
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS atlas_jurisdiction TEXT;
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS atlas_zone TEXT;
CREATE INDEX IF NOT EXISTS zoning_rules_lookup ON zoning_rules (jurisdiction, use, upper(zone));
-- Whose zoning map a parcel's zone came from, when that isn't simply its city or county: a North Carolina town
-- zones land outside its limits, so the city a parcel sits in doesn't say whose rules apply.
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS zoning_place TEXT;
-- Search lookup (src/lookup.js): fuzzy text indexes so an address, owner or parcel-number fragment is found without
-- reading every parcel. The parcel-number index is over its digits only, so dashes and spaces don't matter.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS candidates_address_trgm ON candidates USING gin (address gin_trgm_ops);
CREATE INDEX IF NOT EXISTS candidates_owner_trgm ON candidates USING gin (owner_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS candidates_city_trgm ON candidates USING gin (city gin_trgm_ops);
CREATE INDEX IF NOT EXISTS candidates_pin_digits_trgm ON candidates USING gin ((regexp_replace(pin, '\D', '', 'g')) gin_trgm_ops);

-- The open map (src/openMap.js): each person has one unnamed working project behind it, so filters, saved
-- sites and parcel windows work before a project exists. Saving it as a project clears the flag.
ALTER TABLE projects ADD COLUMN IF NOT EXISTS open_map BOOLEAN NOT NULL DEFAULT false;
