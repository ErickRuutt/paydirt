# Paydirt user guide

A working draft. Each section is written from using the live site, and says when it was last checked.
Sections not yet walked are listed at the end, so nothing here is guessed.

Last checked: Nov 28, 2026 (Start a project: Dec 4, 2026, on a local copy). Source walkthrough: `docs/walkthroughs/2026-11-28-commercial-space-kenmore.md`.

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

The Projects page has your projects in a list beside the menu. "New project" is at the top of that list.
A thin bar along the bottom of the page shows how much land is loaded and your credits.

"New project" opens a window in front of the page. It asks "What are you building?" and shows one
sentence with three blanks:

> I'm building **what** in **any town or county**, on **any number of** acres.

Click a blank to fill it in, then press Done.

- **What.** Pick a type of project, or "Something else" and say what it is. This is the only blank you
  must fill.
- **Where.** Add one town or county, or several. Paydirt says whether each is loaded. Leave it empty to
  search everywhere that is loaded.
- **Acres.** A smallest size, a largest size, or both.

Once you have picked what you're building, an "Add" line appears under the sentence. Each item adds a
few words to the sentence, and you can remove it again:

- **City or county land.** Inside a city only, or unincorporated county land only.
- **Vacant land only.** Hides anything the assessor lists with a use or a building.
- **Household income nearby.** Ranks sites higher when more households within 10 miles earn at least the
  income you pick. It never hides a site.
- **Zoning that allows it.** Offered for sports facilities only, the one type with zoning answers.

**In your own words.** Click "say it in your own words", type a description and press "Fill it in".
Paydirt reads it (about 30 seconds) and fills in the sentence. Check the blanks and change any that are
wrong. Things you asked for that no data supports yet, such as drive time or land that is listed for
sale, are shown on a line that starts "Not checked yet". They are kept on the project but do not filter
anything.

The bottom of the window shows how many loaded sites match and names the largest one, with its acres,
zone and town. Press "Create project" to go to the map. How sites are ranked, and any other
deal-breakers, are set on the map.

Paydirt has zoning answers for sports facilities only. For other types, each site shows its zone so you
can check it yourself.

**Good to know**

- In King County, Paydirt holds parcels of 5 acres and up. A size range below that returns no sites. That
  means the smaller parcels aren't loaded, not that there are none.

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

### Who owns it

The Owner section names the owner on record. In King County this comes from the last recorded transfer;
other counties show the owner type only.

When the owner is an LLC or a company, a "Who is behind it?" box appears. Press "Copy name", then open
one of the two state lookups and search for it:

- **Secretary of State business search** lists the company's governors and its registered agent.
- **Department of Revenue business lookup** lists its governing persons and business licenses.

Paydirt does not fetch the filing for you, because the state's search is closed to automated lookups.
Record who you find as the site's contact in the Outreach section.

## Save and track sites

The Saved page lists the sites you've saved to the project.

- **Status** moves a site through Saved, Shortlist, Contacted, In talks, Offer made and Passed. Passed
  sites drop out of comparisons.
- **Latest** shows who you are dealing with and the newest entry in the site's outreach log. "Open log"
  opens the site with the full log.
- **Fit** opens the site report. **Map** shows the site on the map. **Remove** takes it off the list; its
  contact and log are kept if you save it again.
- **Compare fit** puts every saved site side by side, finding by finding.

### Outreach

Every site has an Outreach section, in the site window and in the map's site panel.

- **Who you're dealing with.** Record the owner or a listing agent, with a name, phone number and email.
  Paydirt does not know whether a site is listed, so you choose which it is.
- **The log.** Each time something happens, pick what it was (call, email, letter, meeting or note), the
  date, and a line or two of detail, then press "Add to log". The newest entry is at the top. "Remove"
  asks once more before it deletes an entry.
- **Status follows the log.** Logging a call, email, letter or meeting on a site that is still Saved or
  Shortlist moves it to Contacted. A note does not change the status.

Notes written before December 2026 are in the log as each site's first entry.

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

**Who stood where**

A town's page has a table with one row per past project. It shows where city staff, the council and
neighbors each stood, and how the project ended.

- **Supported, Opposed, Raised concerns, Split, Neutral** come from the public record. "Split" means the
  group said things on both sides.
- **"by vote"** beside the council's position means it comes from a recorded vote on the project. A vote
  outranks what members said.
- **"No record"** means Paydirt found nothing from that group. It does not mean they agreed.
- **The line above the table** counts how often the council went with staff where both took a clear
  position, and how many projects went ahead after neighbors objected. These are plain counts. With only
  a few projects, read the rows before the counts.
- Click a project's name to open what was said about it.

## Where Paydirt has land

Paydirt holds parcels county by county. What each one carries depends on what that county publishes.

| Where | Parcels held | Zoning | Good to know |
|---|---|---|---|
| King and Pierce counties, Washington | 5 acres and up | Zone code, and what the zone allows where it has been read | King has sale prices and full sales history |
| Kitsap County, Washington | 1 acre and up | Not loaded | |
| Dallas–Fort Worth, Texas (11 counties) | 1 acre and up | The zone the appraisal district lists, where it lists one. Land outside city limits has no zoning | Texas doesn't make sale prices public. Some counties have no values or no farm marking |
| Wake County, North Carolina | 1 acre and up | Zone code from the county's or the town's map | Last deed date only. What each zone allows hasn't been read |
| Boulder County, Colorado | 1 acre and up | Zone code and name on unincorporated land only | Last deed date only. Town zoning maps aren't loaded |

- **Land left out of search.** In every county, public, tax-exempt, utility and homeowners association land is
  set aside so it doesn't crowd the results.
- **Farm land values.** North Carolina and Colorado tax farm land on what it can grow, so its listed land value
  is far below what it would sell for. Don't rank farm parcels by land value there.
- **Outside Washington, the Owner section** shows the owner on record and the date of the last deed, with a
  link to that state's business search when the owner is a company.

## What Paydirt doesn't know yet

- **Whether your use is allowed**, for any type other than a sports facility.
- **Town zoning in Boulder County**, and zoning in Kitsap County.
- **Price.** There are no asking prices or comparable sales, only assessed values.
- **Development cost.** Nothing on utilities, site work, impact fees or frontage. The buildable check
  covers slope, wetlands and flood.
- **Title.** Easements, covenants, liens and legal access are not checked.
- **Parcels under 5 acres** in King County.
- **Most towns' approval record.** Only Kenmore has been read.

## Not yet written

These parts of the tool have not been walked for this guide:

- The map's filter bar, "Where to search", layers, history and undo
- The Areas page: unlocking a county with credits and requesting an area
- Credits: what they cost and how to get more
- Research this parcel, and the buildable check
- Editing a project after it's created
