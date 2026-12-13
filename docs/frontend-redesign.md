# Paydirt Frontend Rebuild — Personas, Competitive Analysis & Design Rationale

Date: 2026-12-11  
Scope: Ground-up frontend rebuild into a unified, map-first CRE & land acquisition workstation (**Paydirt 2.0**), leveraging the existing Neon Postgres + Express backend (with minor additive API improvements).

---

## 1. The Goal & Why Rebuild from the Ground Up

Paydirt is not a listing portal and not a generic GIS viewer. Per `docs/icp.md`, `docs/product-notes.md`, and `docs/fit-statement.md`:

- **Paydirt is the buyer harness**: one calm workspace taking a land buyer or acquisition team from *what they are building* → *ranked off-market & on-market sites* → *evidence-backed fit statement* → *owner outreach*.
- **The moat is data compilation + epistemic honesty**: every claim carries a source, a date, and an explicit confidence level (**Known**, **Likely**, or **Not checked**). Missing data is never hidden or faked as a pass; it becomes a concrete due-diligence step.

### What was holding the v1 frontend back
1. **Multi-page fragmentation**: Seven separate HTML pages (`index.html`, `map.html`, `project.html`, `fit.html`, `areas.html`, `sentiment.html`, `changelog.html`) tore down the WebGL map on every navigation, duplicated site detail panels (`property.js` vs `candidates.js`), and broke spatial flow.
2. **Cramped map canvas**: On `map.html`, a permanent 168px nav rail + 400px results sidebar consumed **568px** before the map began, while each list row crammed up to 9 elements (rank, score, address, meta, 4 pills, hidden warning, star).
3. **No dense comparison mode for search results**: Land buyers live in spreadsheets when comparing 40+ parcels by acreage, $/acre, owner, and zoning—forcing all that density into a narrow sidebar made the map noisy while still being awkward to scan.
4. **Inconsistent visual language**: Multiple override passes (`styles.css` at ~960 lines) mixed brutalist 0px survey-sheet rules with later rounded-corner revisions and inline styles.

---

## 2. User Personas

### Primary Persona — Greg, 52 · Principal / VP of Acquisitions (Developer or Operator-Buyer)
- **Context**: Acquires 2–80 acre parcels for multifamily, industrial/warehouse, retail, commercial, or specialty facilities (sports complexes, farms, self-storage). Works on a 27" desktop monitor or 15" MacBook Pro at a desk, often on the phone with a broker or partner while clicking through parcels.
- **Tech temperament**: Sharp domain expert; **zero patience for software**. Refuses to learn hidden hover gestures, cryptic abbreviations, or 6-step configuration wizards. Expects plain land-broker English, big legible numbers, and immediate proof.
- **Core questions on every site**:
  1. *Where is it and what's actually on it?* (Satellite view, parcel boundary, vacant vs operating business, building value/acre)
  2. *Can I build my project here?* (Exact zone code, Known vs Likely verdict for *my* development type, height/density/FAR standards, code link)
  3. *Will the town let me?* (Developer Sentiment: council votes, neighbor opposition, actual permit timelines)
  4. *Who owns it and will they talk?* (Years held, inherited/trust/out-of-state signals, what *else* that owner holds nearby for assemblage, state LLC lookup, my outreach log)
  5. *Does it pencil?* (Assessed land value/acre, household income within 10 mi & 20/30 min drive)

### Secondary Persona — Dana, 44 · Commercial Land Broker
- **Context**: Sources off-market land for 4–8 active buyer mandates simultaneously. Needs to switch projects in one click, export a filtered list to Excel/CSV for a client call, and print/PDF a clean **Fit Dossier** or **Side-by-Side Comparison** for an investment committee.
- **Core pain**: Juggling 5 tabs (County GIS + Regrid + CoStar/Crexi + Excel + HubSpot/Pipedrive) and manually pasting parcel notes between them.

---

## 3. What Tools They Use Today & What We Synthesized

| Tool in Their Daily Stack | Pattern They Already Trust | How Paydirt 2.0 Adapts It | What We Deliberately Reject |
|---|---|---|---|
| **Regrid / LandID (MapRight)** | Full-bleed map canvas; instant parcel boundary selection; crisp satellite/layer toggles directly accessible without leaving the map. | Map is the primary canvas (`100%` viewport behind floating controls); collapsible 320px quiet parcel dock leaves full-bleed map one click away. | Cluttered GIS toolbars, 40-button map chrome, ugly default red pins. |
| **CoStar / Crexi / LandVision** | **Map ↔ Table** toggle over the exact same filtered dataset; active filter chip strip on top; grouped slide-over filter drawer; CSV export. | Instant **Map · Table · Pipeline** segmented switcher inside every project; searchable, grouped **Filters** & **Layers** floating drawers; 1-click **Export CSV**. | Paywalled mystery data, slow full-page reloads, cramped ad-heavy cards. |
| **Dealpath / Attio / Pipedrive** | Clean deal pipeline stages (`Saved → Shortlist → Contacted → In Talks → Offer Made → Passed`) with last-touch dates and quick activity logging. | **Saved / Pipeline** view offers both a **Kanban Deal Board** and a **Deal Table**, plus the **Unified Site Dossier** with inline contact & call/email/meeting log. | Heavy enterprise CRM setup, required custom fields, salesy gamification. |
| **Investment Committee (IC) Memos** | Calm, editorial, source-cited executive summary with verdict up front, deal-breakers highlighted, and printable layout. | **Fit Dossier** uses restrained editorial typography (`Newsreader` display headline/verdict + `Inter` body + `IBM Plex Mono` APNs/metrics), explicit `Known / Likely / Unchecked` badges, and a dedicated `@media print` stylesheet. | "AI-generated" hype prose, hidden confidence levels, unprintable web layouts. |

---

## 4. Key Architectural & UI Decisions (and Why)

### Decision 1: Unified Single-Workspace SPA (Zero Build Step, Native ES Modules)
- **Why**: Switching between Map, Table, Saved Pipeline, Fit Dossier, Areas, and Developer Sentiment now takes **<10ms** without destroying the MapLibre WebGL context or re-initializing Clerk.
- **How**: Clean native ES modules under `public/ui/` (`api.js`, `state.js`, `mapView.js`, `filters.js`, `tableView.js`, `dossier.js`, `savedView.js`, `fitView.js`, `newProject.js`, `areasView.js`, `sentimentView.js`, `modals.js`, `main.js`). Zero bundler, zero framework bloat, 100% compatible with Express, Vercel, and `scripts/check.js`.
- **Deep-link compatibility**: All legacy URLs (`map.html?project=1&pin=...`, `project.html?id=1`, `fit.html?project=1&pin=...`, `areas.html`, `sentiment.html?town=...`, `changelog.html`) seamlessly redirect into the unified workspace with exact route/query state intact.

### Decision 2: Reclaiming the Canvas (568px → 64px/320px Floating Architecture)
- **Navigation rail**: Starts at a calm **200px** labeled rail on first visit (respecting the 50+ persona rule: nothing important hidden behind mystery icons) with a 1-click collapse toggle to a **60px** icon rail (persisted in `localStorage`).
- **Top Workspace Bar (2 clean rows on Map/Table)**:
  - **Row 1**: Project Switcher dropdown (with quick `+ New project` and `⋯` Rename / Revise / Archive), **Map · Table · Pipeline** segmented switcher, instant Search (`/`), and Version/Undo/History pill.
  - **Row 2**: **Filters** button + active filter chips (each readable in plain English with `×` to remove) + **Layers** button + active layer chips.
- **Floating Quiet Parcel Dock (320px)**: Sits cleanly inside the map with a collapse handle (`Hide list` / `Show 148 sites`). Each row is strictly **2 lines and max 5 items**: Score badge, Site title, Save star on line 1; Acres · Zone · Place + at most one action/catch tag on line 2. Hover highlights the parcel on the map; click opens the Unified Site Dossier.

### Decision 3: Grouped, Searchable Slide-Over Filters & Layers Drawers
- Directly fulfills `docs/plans/2026-12-09-map-screen-design-spec.md`:
  - Opens over the map (400px wide), closes on `Esc`, `×`, or backdrop click — never reflows the map.
  - Instant **"Search filters…"** box filters all criteria by name or description.
  - Grouped under plain headings with active counts: **Size & Place**, **Zoning**, **Land & Use**, **Owner & Signals**, **People Nearby**.
  - Every filter row shares one consistent anatomy: **Name**, **1-line plain description**, and a **Toggle switch**; turning it on expands its controls (Must / Nice importance + exact values) directly beneath with a live **"Show N sites"** preview button.

### Decision 4: One Unified Site Dossier (Replacing Two Divergent Panels)
- Previously, clicking a parcel on the Map opened `candidates.js`'s right sidebar while clicking a parcel on Home/Saved opened `property.js`'s modal—with different fields, missing buttons, and duplicated code.
- Now, **every parcel click anywhere in Paydirt** (Map, Table, Pipeline, Landholders, Search) opens the same structured **Site Dossier Drawer** with sticky header (Score, Title, APN/Acres/Place, Save star, Open Fit Dossier, Map focus) and clean tabbed/anchored sections:
  - **Overview & Score**: Must/Nice checklist with visual score bars, site tags & OSM businesses, assessed land/building values.
  - **Zoning**: Per-use verdict badge (`Known` vs `Likely`), zone code & name, municipal code source, 1-click **"Read zoning rules"** AI button for any use, and the full **WA Zoning Atlas** 11-use matrix + development standards (height, FAR, lot coverage, density, min lot size) when available.
  - **Owner & Assemblage**: Owner name/type, seller signals, sales/deed history, 1-click copy + State business registry links for LLCs/companies, and **Owner's Other Landholdings** roll-up across loaded counties (click any sibling parcel to inspect it).
  - **Market & Checks**: 20/30-min drive isochrones (drawn live on map) + 5/10/15-mi Census demographics, Mireye buildable check (slope/wetlands/flood), and cited Claude web research.
  - **Outreach**: Contact card (Owner vs Agent, click-to-call/email) + dated Call/Email/Letter/Meeting/Note log with auto-status progression.

### Decision 5: Rapid-Fire Keyboard Ergonomics (Zero-Friction Parcel Triage)
- Designed for desktop power-triage without ever requiring memorization (subtle shortcut hints on controls):
  - `J` / `↓` and `K` / `↑`: Step to next/previous parcel on the map and fly to its boundary
  - `S`: Save / unsave selected parcel
  - `/`: Focus parcel/address/town search
  - `Esc`: Close open drawer or modal

### Decision 6: Visual & Typographic System ("Warm Cartographic Precision")
- **Palette**: Kept Paydirt's authentic Pacific Northwest earth palette—warm paper/limestone ground (`#F6F2EA`), crisp elevated cards (`#FFFFFF`), dark espresso rail (`#1C1510`), deep Pacific Fir (`#1B4D38`) for primary actions and positive fit, Burnished Ore Gold (`#B58B24`) for saved/value/attention, and Survey Terracotta (`#B04127`) reserved strictly for catches and deal-breakers. Full dark mode (`#14100D` ground, `#1E1813` surface) with matching dark MapLibre basemap.
- **Typography**:
  - `Inter` (14–16px comfortable body size, ordinary-case labels, zero cramped 11px all-caps mono labels) for effortless readability for a 50+ desktop user.
  - `Newsreader` (optical editorial serif) used selectively on **Fit Dossier** titles and executive argument copy so reports read like an authoritative land brief.
  - `IBM Plex Mono` strictly for APNs, coordinates, and tabular numeric columns (`font-variant-numeric: tabular-nums`).
- **Elevation**: Subtle hairline borders (`1px`) and quiet surface contrast (`--bg` vs `--surface` vs `--raised`) with gentle floating elevation *only* on map overlays (dock, drawers, legend) so they separate crisply from satellite imagery.

---

## 5. Additive Backend Improvements (Zero Breaking Changes)

1. **`src/projects.js` (`LIST_COLS`)**: Added `c.owner_name`, `c.impr_value`, `c.zone_name`, and `c.current_use` to `projectCandidates` so the full-width **Table View** and **CSV Export** display owner name, building value/acre, zone description, and tax-program flags with zero extra round trips.
2. **`src/projects.js` (`listProjects`)**: Included each project's resolved `use` info (`projectUseInfo(spec)`) and `areas` summary so the Project Switcher and Home view immediately show *"Multifamily housing · Kenmore, Bothell"* without extra queries.
3. **`src/server.js` (`DELETE /api/projects/:id`)**: Added soft-archive (`UPDATE projects SET archived = true`) scoped to `req.user.orgUid` so users can cleanly archive old/test projects while pressure-testing.
