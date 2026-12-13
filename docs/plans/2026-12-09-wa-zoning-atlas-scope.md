# Scope: load the Washington State Zoning Atlas

Status: steps 1–5 built for King and Clallam on 2026-12-09 (`src/zoneAtlas.js`, `npm run zones:atlas`), loaded on the dev branch only. Steps 6–8 (criteria, datasets rows, refresh) are not built.

Dev-branch load results:
- King: 20,754 of 21,025 parcels inside the atlas. 19,096 match their own zone code; 1,658 differ, mostly Seattle, Kent, Redmond and Shoreline middle-housing zones and Bellevue's renamed zones since 2024.
- Clallam: 6,847 of 6,914 parcels inside the atlas. 6,635 match; 173 had only a city name as their zone and took the atlas's; 39 differ.

Original status: scope only. Found through West Kite's public source catalog ([data-tools-research.md](../data-tools-research.md) §2).

## What it is

The Washington State Zoning Atlas (WAZA) is published by the WA Department of Commerce, built with MAKERS, UW, WWU and BHC Consultants. It normalizes zoning for all 39 counties and 281 cities ([item](https://www.arcgis.com/home/item.html?id=743c0f2e1c1b4a438452c4d40ff53d74)). It is a free public ArcGIS feature service ([service](https://services6.arcgis.com/tboeqGwETr5ppr5Q/arcgis/rest/services/WAZA_Prototype_Layers/FeatureServer)) with three layers:

| Layer | What | Size |
|---|---|---|
| 0 Zones | One polygon per zone area, with the zone's code, name, allowed uses and development standards | 470,130 polygons statewide; King 56,900; Clallam 2,975 |
| 1 Overlays | Overlay districts | not checked |
| 2 Jurisdictions | Each city or county: code URL, code publisher, the date the code was read (`WAZACODEADOPTIONDATE`), HB 1110 tier, GMA status | 320 jurisdictions |

Fields per zone (layer 0):
- **Identity:** `Jurisdiction`, `COUNTYFP`, `ZoneID` (local code), `ZoneName`, `ReferenceURL` (the code chapter).
- **Normalized class:** `WAZAZoneGeneral` (Commercial, Industrial, Natural Resource Lands, Rural, Mixed Use, Low-Intensity Residential, Multi-unit Residential, Open Space, Public, Tribal, Military, Undesignated, Unknown) and `WAZAZoneSpecific` (e.g. middle housing 2 / 3–4 / 5–6 units, mixed-use low/mid/high rise, retail commercial, office, heavy industrial, agriculture, forest, mining).
- **Allowed uses**, each Permitted / Conditional / Limited-accessory / Not permitted / Unknown, for 11 uses: residential, retail and dining, office, light industrial/manufacturing, heavy industrial, green energy/utility battery, data center, distribution center, forestry, agriculture, mining.
- **Standards:** base and bonus max height and stories, min height, base/bonus/min FAR, max building and impervious lot coverage, min lot size, base/bonus/min density, units and ADUs per lot, affordable-housing and TDR bonus flags, parking minimums (residential, retail, restaurant, office).

## What it would give Paydirt

| Today | With WAZA |
|---|---|
| Zone codes only where a zoning map is wired in (King via assessor, Clallam, Pierce, Gig Harbor, Tacoma) | A zone code, name and class on every WA parcel Paydirt can load, including the statewide basic counties that have "zoning: NO" today (`src/counties.js`) |
| `zone_kind` only where the zone's name is on record (`src/zoneKind.js`) | `zone_kind` for every WA parcel, mapped from `WAZAZoneGeneral` instead of guessed from names |
| Use verdicts only for sports facilities, read per city by Claude or by hand (`zoning_rules`) | A first "likely" answer for 11 uses on every parcel, before anyone reads a code |
| No development standards | Height, FAR, coverage, min lot size and density, the inputs a housing or yield fit needs |

In fit-statement terms this is Q2 ("Can you build it here?") at "likely" confidence across the state. It moves zoning from "not checked yet" to "likely, from the state atlas, verify in the code" for most uses other than sports.

## Terms

From the item's license text ([item](https://www.arcgis.com/home/item.html?id=743c0f2e1c1b4a438452c4d40ff53d74)):
- "Illustrative purposes only", not an official citation of any code; "as is", no warranty; users must verify independently.
- No commercial use of *lists of individuals* (RCW 42.56.070(8)). Zones name no people, so this doesn't reach zoning records (West Kite reads it the same way).
- Credit the Department of Commerce and its partners.

So Paydirt can show it with a credit line, as a likely answer that sends the user to the code. That matches how `basis = 'read'` works today. **Open:** confirm with Commerce that commercial display in a paid product is fine. The terms don't forbid it, but they don't say it either.

## How current it is (the main risk)

- Codes were read around **2024-09-01** for almost every King and Clallam jurisdiction (King unincorporated 2024-11-05, Federal Way 2024-11-19, Yarrow Point 2024-12-09). Commerce refreshes the layer; West Kite rechecks it every 90 days.
- That predates the **HB 1110 middle-housing rezones** cities had to adopt by mid-2025. Residential zones in larger cities are the most likely to be stale.
- **Spot check** (2026-12-09, 25 random 5+ acre parcels per county, parcel centre point → WAZA zone, compared with the county's own zone code):
  - **Clallam: 25 of 25 matched.**
  - **King: 22 of 25 matched.** The 3 misses:
    - Bellevue: assessor `SR-4`, WAZA `R-5`. Bellevue renamed its residential zones after WAZA's read, so the assessor is newer here.
    - Unincorporated King: assessor `RA-10-SO`, WAZA `RA-10`. Same zone; the `-SO` overlay suffix is dropped.
    - Seattle: assessor `NR`, WAZA `NR3`. WAZA is more specific.
  - The script is in the session scratchpad, not the repo; it should become a test fixture if built.

**Rule this implies:** the county or city zone code stays the zone of record. WAZA fills gaps, and its uses and standards attach only when its zone matches the parcel's code (after normalizing overlay suffixes). When they disagree, show the WAZA answer as "the atlas has an older code for this parcel" and treat uses as unknown.

## Fit with Paydirt's use catalog

WAZA has no sports/recreation column, so **Field House's sports verdicts still need the existing reader** (`src/zoningReader.js`). It covers other uses:

| Paydirt use | WAZA column(s) | Fit |
|---|---|---|
| Housing development | `UseResidential` + density, units per lot, height, min lot size | Good |
| Agritourism | `UseAgriculture` (+ `UseRetail` for a farm stand or tasting room) | Partial: agritourism events and lodging aren't covered |
| Gas station | `UseRetail` | Weak: fuel stations are often separate in codes. Show as "retail allowed; fuel not checked" |
| Warehouse / distribution | `UseWarehouse` | Good |
| Data center, utility solar/battery | `UseDataCenter`, `UseGreenEnergy` | Good |
| Office, light/heavy industrial | `UseOffice`, `UseManufacturing`, `UseHeavyIndustrial` | Good |
| Sports facility | none | Not covered |

Verdict mapping: P → permitted, C → conditional, LA → conditional with note "limited or accessory only", X → prohibited, U/blank → unknown.

## Proposed build

1. **Fetch per county, not per parcel.** Point queries against the 470k-polygon layer timed out in testing. Page through layer 0 with `where=COUNTYFP='033'` (service max 2,000 records per page; King ≈ 29 pages), then join to `candidates` by parcel centre point. This is the same pattern as `fillZones` in `src/zoneLayers.js`. Load layer 2 once for adoption dates and code URLs.
2. **Store zones once, not polygons.** New table `zone_atlas` keyed `(jurisdiction_key, zone_id)`, using Paydirt's existing `"<county_fips>:<CITY>"` jurisdiction key. It holds name, general/specific class, the 11 uses, standards, `reference_url`, `code_read_at` (adoption date), `normalized_at` and `fetched_at`. Polygons are only used during the join.
3. **Stamp parcels.**
   - Where `candidates.zoning` is null, set `zoning`, `zone_name` and `zoning_source = 'waza'`.
   - Where it's set, record whether the codes match (`atlas_match`).
   - Fill `zone_kind` from `WAZAZoneGeneral` where it's null today.
4. **Use verdicts for non-sports uses.** Either a `zoning_rules` row per use with `basis = 'atlas'`, or read them from `zone_atlas` when scoring. Recommend the second: no duplication, and `zoning_rules` stays for read and confirmed verdicts. Order of precedence: confirmed > read > atlas.
5. **Show it.** Site report and fit statement:
   - "Likely permitted (WA Zoning Atlas, code as read 2024-09-01) — check [code chapter]", with the Commerce credit line.
   - On a mismatch: "the atlas has an older code for this parcel."
   - Standards go in a small table on the site report.
6. **Wire into criteria.**
   - `src/spec.js` / `src/compiler.js`: add atlas uses and standards as filterable facts (e.g. "residential permitted", "max density ≥ 8 du/ac").
   - Update the compiler prompt line that says only sports verdicts exist.
7. **Datasets and changelog.**
   - Add a `datasets` row per county with layer `zoning`, the WAZA source and its licence note, then update the unlock-screen notes in `src/counties.js`.
   - Add a `public/changelog.json` entry before any push.
8. **Refresh.** Recheck quarterly: compare `WAZASpatialNormalizationDate` and jurisdiction adoption dates, and re-fetch only changed jurisdictions.
9. **Tests** (run only via `npm test`, which uses the dev branch):
   - verdict mapping
   - code normalization (`RA-10-SO` ≡ `RA-10`)
   - precedence rules
   - a fixture of the spot-check parcels

Rough size: 2–3 days for steps 1–5 on King and Clallam, then about a day to extend to every WA county Paydirt can load and to wire up criteria (step 6).

## Not in scope

- Reading sports-facility rules (existing reader).
- Other states. The same model applies if their atlases are usable: Texas DFW 2024 and Colorado Denver-area 2025 atlases exist through the National Zoning Atlas (zoningatlas.org). Their fields and terms are **unverified**.
- Overlays (layer 1). Worth a look later; critical-area and shoreline overlays matter for fit.

## Open questions

1. OK to show WAZA in the paid product with a credit line, or ask Commerce first?
2. Where parcel and atlas codes disagree, is "zone of record = county code, atlas uses withheld" the right call, or show both?
3. Should "likely permitted" from the atlas move a site's score, or only show as evidence until read? Today unread zoning marks scores as unread (`scoreUnread`).
4. Which use comes after sports: housing (best atlas fit) or gas station (weakest)?
