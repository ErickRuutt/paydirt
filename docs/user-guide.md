# Paydirt user guide

A working draft. Each section is written from using the live site, and says when it was last checked.
Sections not yet walked are listed at the end, so nothing here is guessed.

Last checked: Nov 28, 2026. Source walkthrough: `docs/walkthroughs/2026-11-28-commercial-space-kenmore.md`.

## What Paydirt does

Paydirt finds land for a project you describe. You say what you're building, where, and how much land you
need. It lists the parcels that match, ranks them, and for any one of them shows who owns it, what's on
it, how it is zoned and what is still unknown.

It works from public records: county parcel and assessor data, recorded sales, Census household counts
and, for towns that have been read, council minutes and permit reports. It does not hold asking prices or
listings.

## The menu

| Item | What it is |
| --- | --- |
| Projects | Your projects, and the steps to start a new one. |
| Map | The sites that match the current project, as a ranked list and a map. |
| Saved | The sites you've saved to the current project, with status and notes. |
| Areas | What land is loaded, and how to unlock or request more. |
| Sentiment | Developer Sentiment: how a town has treated development. |

Feedback and "What's new" (the change log) sit at the bottom of the menu.

## Start a project

The Projects page opens on a new project. There are five steps. A count under each step shows how many
loaded sites still match, so you can see what each answer costs you.

1. **What you're building.** Pick a type: multifamily, single-family, hotel, retail, office or commercial,
   mixed-use, industrial, self-storage, gas station, parking, sports facility, farm, or "Something else".
   Paydirt has zoning answers for sports facilities only. For other types it tells you so here, and shows
   each site's zone so you can check it yourself.
2. **Where.** Tick one or more counties, or type one town and press Add. A town shows as "Loaded" when its
   county's parcels are in Paydirt. Pick nothing to search everywhere that is loaded.
3. **How much land.** Type a minimum and maximum in acres, or click a bar in the chart to use that range.
   Leave either side empty for no limit.
4. **Deal-breakers.** These hide sites. There are two: vacant land only, and whether the land must be
   inside a city or in unincorporated county. A hint tells you which of your answers is cutting the most.
5. **Ranking.** Pick up to three things that should push a site up the list: vacant or lightly built land,
   closest to your ideal size, lower assessed land value, more households nearby at an income you choose,
   and owners who may be open to selling. These never hide a site.

The last step shows a summary and a name you can edit. "Create project and see sites" takes you to the
map.

**Good to know**

- In King County, Paydirt holds parcels of 5 acres and up. A size range below that returns no sites. That
  means the smaller parcels aren't loaded, not that there are none.
- You can skip the steps with "Skip the steps and set filters on the map", or paste a written brief and
  let Paydirt fill the steps in.

## Read the results

The Map page has a ranked list on the left and the map on the right.

- **Each row** shows the rank, a score from 0 to 100, the address or parcel number, acres, zone code and
  town, and up to two labels such as Vacant, Inherited, Held 38y or Empty building?.
- **The score** is how well the site meets the things you asked to rank by. It is green when high, yellow
  in the middle and red when low. It says nothing about zoning unless zoning has been read for your type.
- **The bar above the list** shows every filter in force. Click one to change it. Items marked "Not
  checked yet" are things you asked about that Paydirt can't answer yet.
- **The star** on a row saves the site to the project.

**Good to know**

- For any type other than a sports facility, check the zone code yourself. A high score does not mean
  your use is allowed there.

## Look at one site

Click a row to open the site panel.

- **Why it scores what it does.** Each criterion is marked Must or Nice, and met, partly met or not met.
- **On this site.** What the assessor records: vacant or built, owner type, building value.
- **Zoning.** The zone code, and whether Paydirt has read the town's rules for your type.
- **Owner signals and ownership history.** Where the tax bill is mailed, the last transfer, the last
  market sale, and every recorded transfer. Sales records start in 2003 and cover King County.
- **Who's nearby.** Households, households earning $200k or more, households with children and average
  income, within 20 and 30 minutes' drive and within 5, 10 and 15 miles.
- **Land.** Current use and assessed land and building value. These are county assessed values, not
  market prices.

Two buttons spend a credit each:

- **Research this parcel** searches the web for listings, permits, notices and news about the site, with
  a link to every source. Results are marked unverified.
- **Check slope, wetlands & flood** runs a buildable check. The result is kept.

## Save and track sites

The Saved page lists the sites you've saved to the project.

- **Status** moves a site through Saved, Shortlist, Contacted and Passed. Passed sites drop out of
  comparisons.
- **Notes** is a free box for a site visit or an owner call.
- **Fit** opens the site report. **Map** shows the site on the map. **Remove** takes it off the list; its
  notes are kept if you save it again.
- **Compare fit** puts every saved site side by side, finding by finding.

## The site report

The report (called a fit statement) is Paydirt's case for or against one site, for one project. It opens
with a verdict and a paragraph built only from what was found.

It has four sections:

1. **What is this land?** Parcel, jurisdiction, what's on the site, ownership.
2. **Can you build it here?** Zoning and the approval path.
3. **Will they let you?** The council's and neighbors' record on your type of project, from Developer
   Sentiment.
4. **Does it pencil?** Households nearby and assessed land cost.

Each finding carries a mark (favorable, neutral, unfavorable or unknown), says whether it is known, likely
or not checked, and links to its source with a date. Anything not checked becomes a line under **Due
diligence** that tells you where to look.

The verdict is one of: Strong fit, Fits with conditions, Doesn't fit, or Not enough evidence. "Not enough
evidence" means zoning for your type hasn't been read, so Paydirt won't argue for the site.

## Developer Sentiment

Developer Sentiment is what public records show about how a town has treated development. It is kept by
type of development, and for housing by kind (market-rate, income-restricted, supportive, senior), because
a town can welcome one and vote down another. It is a judgment from a handful of past cases, so it never
changes a site's score, rank or verdict.

**Where it appears**

- **Sentiment in the menu** lists the towns read, one row per town and type: council, neighbors,
  outcomes, number of cases and median permit time. Kenmore is the first town.
- **A town's page** shows each reading with the evidence behind it, how each council member voted, past
  projects with their dated milestones, permit times by year, and every source. A notice at the top names
  sources that were not read.
- **A project's Saved page** has "Towns in this project": the towns your saved sites sit in, with the
  reading for your project's type.
- **A site report** fills "Will they let you?" from the town's reading.

**How to read it**

- **Council, Neighbors, Outcomes** are each supportive (or favorable), mixed, opposed (or unfavorable), or
  "No evidence".
- **"Read, but not for …"** means the town has been read but has no past cases of your type.
- **"Not read yet"** means Paydirt hasn't read that town. Ask for it with the Feedback button.
- **The score** column is blank for now.
- **Median permit** is the time from a complete application to a decision, from the town's yearly report
  to the state.

## What Paydirt doesn't know yet

- **Whether your use is allowed**, for any type other than a sports facility.
- **Price.** There are no asking prices or comparable sales, only assessed values.
- **Development cost.** Nothing on utilities, site work, impact fees or frontage. The buildable check
  covers slope, wetlands and flood.
- **Title.** Easements, covenants, liens and legal access are not checked.
- **Parcels under 5 acres** in King County.
- **Most towns' approval record.** Only Kenmore has been read.

## Not yet written

These parts of the tool have not been walked for this guide:

- Pasting a brief to fill in the steps
- The map's filter bar, "Where to search", layers, history and undo
- The Areas page: unlocking a county with credits and requesting an area
- Credits: what they cost and how to get more
- Research this parcel, and the buildable check
- Editing a project after it's created
