# Paydirt: Intent, Context & Tone (ICP)

The guiding light for product, data and design decisions. Distilled from `docs/fit-statement.md`, `docs/product-notes.md`, `docs/design-attempts/2026-12-04-new-project-three-attempts.html`, `docs/design.md` and `docs/brand/paydirt-brand.html`.

Weigh every feature, screen and changelog entry against this before shipping.

## Who it is for

A land buyer or developer — around 50 — who knows land deeply and has **no patience for software**, alongside the CRE brokers and acquisition teams who serve them.

- They think in what they are building, where, how many acres, whether they can build it there, who owns it, and whether it pencils.
- They do not want to learn a complex tool before seeing real parcels.
- They are spending real money on decisions, so they expect the source and date behind every claim.

## Intent

- **Paydirt is the buyer harness**, from brief to ranked shortlist to fit statement to outreach.
- **Any development project type, not one niche.** Housing, retail, commercial, mixed-use, industrial, sports, farming, or something typed in by hand — every project is a first-class citizen.
- **Data once, lenses many.** Public facts, zoning rules, atlas lookups, and paid checks live in one shared data layer; each project is an instant lens over that layer.
- **Accuracy before speed.** A wrong answer can't be rescued by being fast.
- **Known, likely, and unknown are kept strictly separate.**
  - An inference or atlas lookup is **Likely**, dated, and cites what to verify — never presented as a settled fact.
  - Missing data is **Unknown** and becomes a concrete due-diligence step — never a silent pass and never guessed.
  - Deal-breakers come first.

## Context (UX rules)

- **Only ask for things Paydirt's data can filter or rank on today.** Wishes outside today's data are kept visibly under *"Not checked yet"* so the buyer knows Paydirt heard them and didn't fake it.
- **Fewest fields that let someone move forward.** One sentence starts a project; ranking and deeper filters live on the map where they are used.
- **Show real land as early as possible.**
- **One focused task per window**, plain lettering (ordinary case, no jargon), controls always visible, bad news paired with what to do next.
- **Color carries meaning only:** brown is structure, green is fit/primary action, gold is value/attention, red is a real catch or obstacle.

## Tone

**Talk like a good land broker.** Grounded, calm, local-deep, plain words.

- **Do:** Lead with the number, name the source and date, state what it means in plain English. (*"15.8 acres, RA-5. Conditional use permit required. Source: King County Code 21A.08.050."*)
- **Don't:** AI hype (*"Unlock hidden gems"*), fake certainty (*"This owner is ready to sell"*), vague errors (*"Oops! Something went wrong"*), or software jargon.
- **Every push** earns a plain-English `what` and `why` in `public/changelog.json` that a land buyer would immediately understand.
