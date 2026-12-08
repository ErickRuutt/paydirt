# Unlocking Dallas–Fort Worth: cost and data quality

Researched Dec 7, 2026. The question: what would it cost to unlock the Dallas–Fort Worth area for parcels of
1 acre and up, with the same data Paydirt has for Washington (parcels, owners, sales history, Census, zoning,
hazards), and which of that data is good and which is weak?

## Short answer

- **The four core counties have about 183,000 parcels of 1+ acres.** At Paydirt's price (parcels × $0.02 ×
  2 markup) that is **about 7,300 credits**. The seven outer counties add a rough 140,000 to 230,000 parcels
  (5,600 to 9,200 credits). That range is an estimate, not a count.
- **Paydirt can't unlock Texas today.** Only Washington counties are loadable. Texas needs a new adapter
  first, but one adapter could cover all 254 Texas counties (see "Parcels" below).
- **The data is better than King County's in one way and worse in another.** Texas publishes owner names,
  which King County withholds. But Texas is a non-disclosure state: **sale prices aren't public**, so
  "sales history" shrinks to the last deed date.

## Parcel counts and price

Counted on Dec 7, 2026, from live county map services (free counts, no data downloaded).

| County | All parcels | 1+ acres | Credits | Source counted | Caveat |
|---|---:|---:|---:|---|---|
| Dallas | 480,238 | 29,393 | 1,176 | City of Dallas copy of DCAD parcels | Acres from the drawn shape, not the deed |
| Tarrant | 753,446 | 61,957 | 2,479 | Fort Worth GIS (TAD data) | A Fort Worth *test* server; may lag |
| Collin | 452,718 | 47,064 | 1,883 | City of Allen copy of CCAD parcels | Metadata last updated 2023; says it refreshes weekly |
| Denton | 386,556 | 44,690 | 1,788 | Denton County GIS (Denton CAD) | Legal acreage; the "effective size" field gives only 13,779 |
| **Core 4** | **2,072,958** | **183,104** | **~7,325** | | |
| Ellis, Johnson, Kaufman, Parker, Rockwall, Wise, Hunt | not counted | ~140k–230k (estimate) | ~5,600–9,200 | | No queryable service found |
| **All 11 metro counties** | | **~320k–410k** | **~12,900–16,500** | | |

The outer-county range assumes 25–40% of their parcels are 1+ acres, against 6–12% in the core counties. That's
a guess: exact counts need the state's per-county files, and the state's file host refused automated
downloads when I tried (see "What I couldn't do").

**The acreage field matters.** Denton's two acreage fields give 44,690 and 13,779 parcels for the same rule. Each
county's adapter has to pick one measure (legal acreage, or the drawn shape's area) and use it everywhere.

**What it would cost us.** The price formula assumes we pay about $0.02 a parcel for data. For DFW the parcel
data is free from public sources, so the real cost is storage and loading time, not data. The price is still
fair if Paydirt wants one price for every area.

**Storage.** Paydirt holds about 72,000 parcels today (King, Pierce, Kitsap). The core 4 would more than triple
that, and all 11 counties would make it five or six times bigger. `docs/product-notes.md` already says to move
to PostGIS and vector tiles before adding many counties. DFW is probably where that becomes necessary.

## Layer by layer: what's good and what's weak

What "good" means here: an official source, fields actually filled in, refreshed at least yearly, queryable in
bulk, one schema across counties, and free to reuse. "Weak" is the opposite: copies kept by a third party, empty
fields, guessed values, or data that has to be bought one record at a time.

| Layer | Washington today | DFW | Grade |
|---|---|---|---|
| Parcels and values | County GIS + assessor | Appraisal district (CAD) rolls, and a statewide copy in one schema | **Good** |
| Owners | King withholds names; Pierce gives mailing city only | Owner name and mailing address are public | **Better than WA** |
| Sales history | King: full prices and history | Last deed date only; **no prices** | **Weak** |
| Census (income, households) | ACS block groups | Same ACS, same code | **Same** |
| Zoning | Read by hand, city by city | Unincorporated land has no zoning; cities publish their own | **Mixed** |
| Flood, wetlands, slope | Mireye per site | Same national sources per site | **Same** |

### Parcels and values: good

- Every Texas county has an appraisal district (CAD) that publishes parcel shapes with the appraisal roll:
  account, legal description, land value, improvement value, market value, and state land-use code.
- **The best source is TxGIO's StratMap Land Parcels.** The Texas Geographic Information Office collects every
  CAD's parcels each year and converts them to one schema: owner, mailing address, situs address, legal and GIS
  acreage, values, land use, and a date acquired. The 2026 release came out Sept 25, 2026. Writing one adapter
  for it would cover all 254 counties, the way one statewide layer covers Washington.
- Its catch: the state's map service only draws the parcels and won't answer queries. The data comes as
  one download per county (Dallas 236 MB, Tarrant 313 MB, Collin 197 MB, Denton 157 MB, outer counties
  24–52 MB each). Loading means downloading the file and reading the shapefile, not paging through a service.
- The per-county CAD services I counted from are mostly copies kept by cities (Dallas, Allen, a Fort Worth test
  server). They're fine for quick counts, too fragile to build on.
- **Watch the agricultural valuation.** Much Texas land over 1 acre is taxed on its agricultural value (1-d-1
  open space), so its taxable value is a small fraction of market value. Paydirt shouldn't read a low taxable
  value as cheap land. The ag flag is also a signal: converting that land triggers a rollback tax.
- Every source says the shapes aren't survey grade, the same as in Washington.

### Owners: better than Washington

- The CAD rolls and TxGIO include owner names and mailing addresses. King County strips names from its bulk
  files, and Pierce gives only the mailing city.
- Some owners are flagged confidential (for example, peace officers and judges can have their records
  withheld). Collin's data has a confidential field. Paydirt should respect it.
- This makes the "who is behind this LLC" step easier: Texas Secretary of State filings plus the owner name.

### Sales history: weak, and it's the law, not the data

- **Texas is a non-disclosure state.** Sale prices aren't recorded in public records. Appraisal districts get
  some prices from voluntary sources and keep them confidential (Tax Code § 22.27; the Attorney General's
  open-records rulings back the withholding).
- **What is public: the deed.** The CAD rolls carry the last deed date, volume and page (TxGIO's date
  acquired; Tarrant's DEED_DATE; Collin's deed date). That supports Paydirt's "years held" and "long-time
  owner" signals, the ones that matter most for finding quiet sellers.
- A full chain of transfers needs the county clerk's deed index, searched one property at a time (Dallas
  County's index runs from 1969 on third-party portals). It's possible for a shortlist, not for 183,000
  parcels.
- **Prices exist only privately.** The MLS (North Texas's NTREIS), through a broker or partnership, or paid
  data vendors, whose Texas "sale prices" are often estimates or mortgage-based guesses. Label any vendor price
  as an estimate.
- **Net:** ownership length works as well as in King County. Price signals (sold below assessed value, price per
  acre comps) don't exist without a paid or broker source.

### Census: same as Washington

- The ACS block-group data Paydirt already pulls (households earning $200k+, growth) is national. The same code
  works for Texas with no changes. Good quality, the same margins of error as in Washington.

### Zoning: mixed, and different from Washington

- **Texas counties generally have no zoning power.** That includes unincorporated land and a city's ETJ
  (extraterritorial jurisdiction), with narrow exceptions near certain lakes, military bases and airports.
  Counties regulate subdivisions, not uses. Unincorporated parcels get a clear verdict: no use zoning, subject to
  subdivision rules and deed restrictions.
- **Inside cities, each city zones.** DFW has well over 100 incorporated cities. The big ones (Dallas, Fort
  Worth, Plano, Frisco, McKinney, Arlington) publish zoning maps online. Smaller towns vary, the same reading
  problem as in Washington but bigger.
- Denton CAD's data has a zoning field, but it was empty in every record I sampled. Don't count on CAD zoning.
- **Deed restrictions matter more in Texas** because zoning is absent on so much land. They're in the clerk's
  records, so they're a shortlist-stage check.
- Not confirmed in this research: how the 2023 ETJ law changed things. My understanding is that landowners can
  now petition to leave a city's ETJ, which matters for fringe parcels. Check before relying on it.

### Flood, wetlands, slope: same as Washington

- FEMA flood maps, the National Wetlands Inventory and USGS elevation are national. Mireye's per-site check
  should work the same in Texas. Not tested here.
- North Texas floodplains (the Trinity River and its forks) are large. This check will rule out more sites than
  it does around Seattle.

## What it costs us, as the developer

Prices checked Dec 7, 2026. Counts are the core 4 counties (183,104 parcels of 1+ acres) and all 11 (roughly
320,000–410,000).

### Mireye: the only cost that can get large

Mireye's published prices ([pricing](https://docs.mireye.ai/pricing.md)): Enrich is $0.025 a parcel at list,
$0.0225 on Build ($50/month), $0.01875 on Growth ($200/month), $0.01625 on Scale ($500/month). Search is $0.25 a
query. Fetch is free up to 500 / 10,000 / 50,000 / 100,000 lookups a month by plan, then $0.0065–$0.01 each.
Paydirt's ledger so far: 2 searches ($0.40) and 2 site checks ($0.04).

| Approach | Core 4 | All 11 | Notes |
|---|---:|---:|---|
| Enrich every parcel up front, list price | ~$4,580 | ~$8,000–10,250 | One-time; slope and wetlands rarely change |
| Same, on the Scale plan | ~$2,980 | ~$5,200–6,660 | Plus $500/month while on the plan (the plan fee becomes balance) |
| Enrich only sites people open or shortlist (today's design) | ~$12–75 a month | same | 500–3,000 checks a month; each result cached, so the second viewer is free |
| Free Fetch at each parcel's center point | $0 to ~$1,000 | $0 to ~$2,700 | Point only, not parcel-wide; fits the free allowance over a few months |
| Load FEMA flood, NWI wetlands and USGS slope ourselves | $0 data | $0 data | Parcel-wide, but more build work and storage |

- **Search isn't needed for DFW.** The parcels come free from TxGIO, so Mireye's $0.25 Search, which Paydirt
  used to find parcels in King County, has no job here.
- **What the money buys.** Free Fetch answers at one point (is the parcel's center in a flood zone). Enrich's
  constraints preset answers for the whole parcel (share in wetlands or floodplain, developable acres). The
  whole-parcel answer is the one worth paying for, but only on a shortlist.
- **Mireye's Enrich also has a zoning preset** (zoning code and description per parcel). If it covers DFW
  cities, it could fill part of the zoning gap at $0.025 a parcel. Not tested; one test call would show it.
- **Recommendation:** don't enrich everything up front. Screen with free federal layers (or free Fetch), pay
  for Enrich only when someone opens or shortlists a site, and charge the user more than the call costs.

### Everything else is small

| Item | One-time | Monthly | Notes |
|---|---:|---:|---|
| Parcel data (TxGIO / appraisal districts) | $0 | $0 | Public. Regrid sells Texas county files (older list prices $100–$350 a county) if a paid source is ever needed |
| Census income and households | $0 | $0 | Same national data as Washington |
| Database storage (Neon) | — | under $1 | About 1.8 KB a parcel today, so ~0.33 GB for the core 4 and ~0.6–0.75 GB for all 11, at $0.35/GB-month |
| Database compute (Neon) | — | a few dollars | $0.106 per compute-hour on Launch; loading a county is minutes |
| Hosting (Vercel) | — | $20 | Needed once Paydirt has paying users anyway: Hobby is for non-commercial use only. Not caused by DFW |
| Drive times (Mapbox) | — | $0 so far | 103 calls, all inside the free tier |
| Reading city zoning with Claude | ~$5–50 | — | Claude calls have cost ~$0.10–0.36 each; most of the cost is checking time, not the API |
| Sale prices (optional) | — | ~$20–2,000 | MLS (NTREIS) only through a licensed broker or an approved vendor; fees reported in that range but not confirmed |

**Total to get DFW in, with today's on-demand design:** about $0 in data, under $25 a month in hosting, and
roughly $12–75 a month in Mireye site checks, plus the build time for the Texas adapter. Pre-enriching every
parcel with Mireye is the one choice that costs thousands.

## What it would take to unlock DFW

1. A Texas adapter that reads TxGIO's per-county shapefile, with one acreage rule and the ag-value flag. The
   adapter also has to map land-use codes to Paydirt's site types.
2. Permission or an arrangement with TxGIO for automated downloads, since their file host refused scripted
   ones. Or load the files by hand once a year; it's an annual release anyway.
3. The PostGIS / vector-tile move, if all 11 counties are loaded.
4. Zoning: start with the unincorporated verdict (free and clear), then the five or six largest cities' zoning
   maps.
5. Decide whether to pay for prices (MLS through a broker, or a vendor) or ship DFW with "years held" only.

## Built, Dec 7, 2026: the free way

The four core counties now load from free sources, with no Mireye bulk spend. Parcels of 1+ acres:

| County | Parcels | Owner named | Deed date | Source |
|---|---|---|---|---|
| Tarrant | 60,620 | 100% | 89% | TAD roll on Fort Worth's GIS (a *test* server, so it could move) |
| Collin | 47,054 | 99.6% | 94% | Collin CAD parcels on the City of Allen's GIS |
| Denton | 43,596 | 100% | 89% | Denton CAD parcels on Denton County GIS |
| Dallas | 22,790 | 99.9% | 92% | DCAD 2026 roll file joined to the City of Dallas's 2019 shapes |

- Dallas is short: 2019 shapes don't match about 14% of 2026 accounts (splits, merges, renumbering), so those parcels have no shape and are left out. Newer Dallas shapes would fix it. DCAD sells none, so the next free option is to check whether the city republishes.
- Zoning: about 4 in 10 parcels are outside city limits, which means no zoning for any use. Dallas County's roll also carries the city zone name (for example "SINGLE FAMILY 1 ACS"). Other city zoning isn't read yet.
- Census: ACS 2024 block groups for the 11 DFW counties and 11 neighbors.
- Loading runs from `scripts/load-county.js` on a laptop (`npm run load:county -- 48121 1`). Dallas also needs `DCAD_ZIP` pointing at DCAD2026_CURRENT.ZIP. The counties are script-loaded, so they're free to every account and no one spends credits.
- Storage: Denton is about 33 MB of rows. The four together should add about 300 MB with indexes, bringing production to about 450–500 MB, inside Neon's free 1 GB.

## What I couldn't do

- **Exact counts for the 7 outer counties.** The state's file host refused automated downloads, and I didn't
  try to work around that.
- I didn't measure how complete the fields are (owner, date acquired, land use) in TxGIO's files, for the same
  reason. That's the most important quality check left. It needs the files downloaded by hand from
  data.geographic.texas.gov.
- I didn't test a Mireye site check on a Texas parcel.

## Sources

- [TxGIO StratMap Land Parcels FAQ](https://www.geographic.texas.gov/stratmap/land-parcels.html) and the
  [statewide map service](https://feature.geographic.texas.gov/arcgis/rest/services/Parcels/stratmap_land_parcels_48_most_recent/MapServer)
- [Dallas CAD GIS data products](https://dallascad.org/GISDataProducts.aspx);
  [City of Dallas tax parcels service](https://services2.arcgis.com/rwnOSbfKSwyTBcwN/ArcGIS/rest/services/DallasTaxParcels/FeatureServer/layers)
- [Tarrant Appraisal District data downloads](https://www6.tad.org/resources/data-downloads);
  [Fort Worth CAD parcels service](https://testmapitwest.fortworthtexas.gov/ags/rest/services/FWGISData/CAD_Parcels_View/MapServer/layers)
- [Collin CAD GIS downloads](https://collincad.org/category/gis-downloads/);
  [City of Allen CCAD parcels service](https://gismaps.cityofallen.org/arcgis/rest/services/ReferenceData/Collin_County_Appraisal_District_Parcels/FeatureServer/1)
- [Denton CAD data extracts](https://dentoncad.com/?p=2815);
  [Denton County parcels service](https://gis.dentoncounty.gov/arcgis/rest/services/Parcels_FC/FeatureServer/0/iteminfo?f=pjson)
- [Kaufman CAD digital mapping](https://kaufman-cad.org/digital-mapping-information/)
- [Redfin on non-disclosure states](https://www.redfin.com/blog/non-disclosure-states/);
  [Texas AG open-records ruling on appraisal district sales data](https://www2.texasattorneygeneral.gov/opinions/openrecords/51paxton/orl/2017/pdf/or201728136.pdf)
- [Texas Local Government Code ch. 242](https://statutes.capitol.texas.gov/Docs/LG/pdf/LG.242.pdf);
  [Dallas County planning and zoning](https://www.dallascounty.org/departments/plandev/zoning.php);
  [Hays County planning](https://hayscountytx.gov/county-planning)
- [Tarrant County deed history cards](https://www.tarrantcountytx.gov/en/tax/property-tax/deed-history-card.html);
  [TexasFile Dallas County Clerk index](https://www.texasfile.com/texas-deed-records-directory/dallas-county-clerk/)
