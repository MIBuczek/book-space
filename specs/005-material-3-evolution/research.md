# Research: what Material 3 offers and what this platform uses

Phase 1 source study. Every pattern below is from the official Material 3 guidance, and each row
records why the pattern is or is not relevant to an operational booking product. The decision
record is `gap-audit.md`; this file is the evidence.

## State layers (hover / pressed / focused / dragged)

https://m3.material.io/styles/state/overview

M3 overlays a translucent "state layer" (of the container's `on-` colour) over a component for
each interaction state, instead of swapping the background only. Two properties make this
relevant rather than a cosmetic trick:

- a state change reads as feedback **without relabelling the component** — a tinted row still
  carries its border, its label and its role;
- the overlay is composited on top of the *existing* container colour, so it never introduces a
  colour pair the system has not already measured.

This platform already nudges containers on hover (buttons swap to their `-hover` shades, fields
recolour their borders). What it lacks is the same feedback on the navigation surfaces — the
sidebar links and the secondary nav tabs. Additive hover fills there are the one place the M3
state layer earns its keep with essentially zero risk to the contrast audit.

## Shape (corner radii)

https://m3.material.io/styles/shape/overview

M3's shape scale is 4/8/12/16/28/full, and its guidance is that larger surfaces (cards, dialogs,
sheets) take larger corners while dense interactive components stay tight. The current `--bs-radius-*`
set (4/8/16/pill) already has the right *idea* but the middle of the range is missing: cards and
dialogs share the 8px corner with small controls, and 16px jumps straight to the hero panel (which
nothing uses — the token was orphaned). Mapping to 4 (fields/controls), 8 (buttons), 12
(cards/dialogs/alerts), pill is the M3 shape language without the decorative full-pill button M3
also offers.

## Motion

https://m3.material.io/styles/motion/overview

M3's motion guidance is durations between 100 and 400ms with an "emphasized"/"standard" easing,
used only where it communicates a relationship (state change, entering/exiting). The two things
that matter for this product: feedback-stuff (hover, press, border) is worth a few tokens of
animation, and nothing decorative is. Because the whole UI is zoneless/standalone and the style
guide is the design authority, the correct implementation is a small duration/easing token set
plus one global `prefers-reduced-motion` override — and a spec that proves every transition reads
a token, which is the only way "reduced-motion aware" stays true.

## Components consulted

- Buttons (filled, tonal, outlined, text) — https://m3.material.io/components/buttons/overview
- Navigation and tabs — https://m3.material.io/components/navigation-bar/overview,
  https://m3.material.io/components/tabs/overview
- Text fields — https://m3.material.io/components/text-fields/overview
- Dialogs — https://m3.material.io/components/dialogs/overview
- Data tables — https://m3.material.io/components/data-tables/overview

## Not adopted, and why

| Pattern | Reason |
| --- | --- |
| Dynamic colour (wallpaper-derived) | No product need; the brand palette is the identity and the audit is measured against it. |
| FABs, bottom bars, cards with media, full-bleed hero | New UI the product does not have; adding them is a feature, not an evolution. |
| Floating text-field labels | Deferred: labels above the fields keep row density and avoid changing every binding. |
| Light top app bar | Deferred: the midnight banner is the brand. |
| Router/page-transition choreography | Decorative motion with real layout cost; task-walk findings do not justify it. |
| Flattened ripple on buttons | The existing hover shade swap reads more clearly on a dense toolbar and is already an audited pair. |
| Sticky table headers (M3 guideline) | The scroll container is the wrapper, the *page* scrolls — a `top: 0` sticky header would sit under the shell's chrome. |

## Task-walk evidence

- Public booking request (anonymous → calendar → request form → submit): density and section
  labelling are adequate; the weakest point is feedback granularity during field entry — the caret
  at the focus colour and a border transition address it directly.
- Staff/admin bookings review (filters → table → expand/approve → conflicts): scanability is
  strong (card sections, column headers, paging); the weakest point is the flat navigation — the
  tab bar's active state had no hover affordance. The tab/sidebar state layers address it.

Both findings point at the shared primitives and the shell, not at any single screen — which is
why the pilot and the rollout are system-level (see `plan.md`).