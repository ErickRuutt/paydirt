# Map screen design spec: filters on top, a quieter left side

Status: proposal, 2026-12-09. Nothing here is built. It follows docs/design.md (including the Dec 2026
"quieter marks" revision) and uses the tokens in docs/design-system.md.

## What Erick asked for

He shared a screenshot of another land tool's map screen and said:

- He likes its filter options and its clean look.
- Paydirt's left side is still busy with a lot of information, and he doesn't know how to fix that yet.

This spec takes the patterns that make that screen calm and applies them in Paydirt's own colors, type and
wording. It does not copy that product's look.

## What makes the reference screen calm

1. **One strip of chips says what is switched on.** You never open a panel to learn the current state.
2. **The control panel is temporary.** It opens from a button, sits over the map and closes with an X. It is
   not a permanent column.
3. **Every option is one row built the same way:** a name, one line of plain description, and a switch.
4. **An option's settings appear only after it is switched on,** directly under its row.
5. **Options are grouped under plain headings** with a count, and each group folds away.
6. **The far-left list is short:** names only, with no numbers, tags or descriptions.
7. **A Map / Table switch** gives dense information its own view instead of squeezing it into a sidebar.

## Where Paydirt's map screen stands today

The left side takes 568px before the map starts: a 168px navigation rail plus a 400px results panel.

Each result row can show up to nine things: a rank number, a score tile, the site name, a line with acres,
zone and place, up to four tags, a "Hidden:" note, and a save star. Above the rows sit a project picker, a
heading with a count, and up to two notices.

The top bar already holds the project name, the place search, "Where to search", the save state, Layers, and
a second row of criteria chips. So the chips pattern exists; what is missing is the grouped, searchable panel
behind them and a calm list.

I could not open the running app while writing this, so the description above comes from the page's code
(public/map.html, public/candidates.js, public/styles.css), not from a screenshot.

## The design

### 1. Top bar: two rows, always visible

**Row 1:** project name with its menu, a Map / Table switch, the place search, and the save state at the far
right.

**Row 2:** a **Filters** button, then one chip per active filter, then a **Layers** button and one chip per
active map layer.

- A chip reads as its setting in plain words: "2 to 10 acres", "Inside a city", "Vacant land".
- Clicking a chip opens the panel scrolled to that filter. Each chip has an × that removes it.
- "Where to search" becomes the first chip ("Kenmore, Bothell +2") instead of a separate button.
- When chips don't fit, the last one becomes "+3 more", which opens the panel.

### 2. Filters panel

Opens under the Filters button, over the map, 400px wide, and closes with an X, Esc or a click on the map.
It never pushes the map.

- **Header:** the title "Filters", a search box ("Search filters") and "Clear all".
- **Groups**, each folding, with a count of how many are on:
  - Size and place (acres, where to search, inside a city or not)
  - Zoning (kind of zone, what the zone allows)
  - Land and use (vacant land, current use, farm or forest land)
  - Owner (owner type, years held, out-of-state owner)
  - People nearby (household income, households within a drive)
- **Each row:** the filter's name, one line saying what it does, and a switch.
- **Switched on:** its settings open under the row (a range, a short list of choices, or Must / Nice to have).
- **Not available here:** a filter Paydirt has no data for in the project's area stays in the list, greyed,
  with the reason in its description line ("Not loaded for Wake County yet").

The existing rule holds: a filter appears only if a data table can filter on it.

### 3. Layers panel

Same frame and row design as Filters, opened from the Layers button. Groups: Base map (satellite, hillshade,
3D terrain), Boundaries (city limits, urban growth line), People ($200k+ households), Sites (show passed
sites). A layer's legend shows under its row while it is on, which lets the floating legend at the bottom of
the map shrink to the score scale alone.

### 4. Left navigation: a narrow rail

The 168px rail becomes a 56px rail of icons with the wordmark mark on top. Hovering or focusing an icon shows
its name; a button at the bottom widens the rail to show names and remembers the choice. Because the people
using Paydirt are around 50 and controls must stay visible, the first visit starts wide and the narrow rail
is a choice, not the default.

### 5. Results list: one job

The list answers one question: which site do I open next. Everything that explains why moves to the site
window, which already shows it.

**A row is two lines and at most five things:**

- Line 1: score tile, site name, save star.
- Line 2: acres, zone, place, in muted text.
- One optional word at the end of line 2, only when it changes what you'd do: a status you set ("Contacted")
  or a catch ("Not allowed").

**Removed from the row:** the rank number (position already says it), the other tags, and the "Hidden:" note
(it moves to the site window).

**Above the rows:** a single line, "148 sites fit · best 150 shown", and at most one notice, one line long,
with "Why?" opening the full text.

**The project picker leaves the panel.** The project name in the top bar already switches projects.

**Width:** 320px, down from 400. A handle on the panel's edge hides it, leaving the map full width with a
"Show list" button.

### 6. Table view

The Map / Table switch replaces the map and list with a full-width table of the same sites: score, name,
acres, zone, kind of zone, place, owner type, years held, status, latest outreach. Columns sort. This is
where dense comparison lives, so the sidebar doesn't have to carry it.

## What the left side costs, before and after

| | Today | Proposed, default | Proposed, list hidden and rail narrow |
|---|---|---|---|
| Navigation rail | 168px | 168px | 56px |
| Results panel | 400px | 320px | 0 |
| Total before the map | 568px | 488px | 56px |
| Things in one row | up to 9 | up to 5 | n/a |

## The open question: how much the list should carry

He said he doesn't know how to resolve the busy left side yet. Three ways to go, from least to most change:

1. **Quiet rows (recommended first step).** Sections 5 and 6 as written. The list stays, each row says less,
   and the table takes the dense view. It is the smallest change that can be judged on a real project.
2. **Cards on the map, no list.** The list goes away; clicking a marker shows a small card, and the table is
   the only list. Cleanest screen, but there is no ranked "best matches" to work down, which is how the
   product is used today.
3. **List on the right.** Results move to the right, where the site window opens, so the left holds only the
   rail. It matches the layout he picked earlier (rail, list, tabs, right side bar) less well, and the list
   and the site window would compete for the same space.

My recommendation is option 1, built and tried on a real project before deciding on 2 or 3.

## Build order

1. Quiet rows and the single-line notice (small, reversible, tests the main complaint).
2. Filters panel behind the existing chips.
3. Layers panel in the same frame.
4. Table view.
5. Narrow rail and the hide-list handle.

## How to tell it worked

- A row never wraps to a third line at 320px.
- With nothing open, the map screen shows no more than two notices in total.
- Every active filter and layer can be read from the top bar without opening a panel.
- Any filter can be found by typing part of its name.
- Nothing important appears only on hover.

## Not decided

- Whether the first visit starts with the wide rail (as written) or the narrow one.
- Which single word earns the end of a row when a site has both a status and a catch. As written, the catch
  wins.
- Whether Table view needs its own saved column choices.
