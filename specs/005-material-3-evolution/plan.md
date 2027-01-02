# Implementation Plan: Material 3-Informed UI Evolution

**Branch**: `feat/304-material-3-evolution` | **Date**: 2026-12-26 | **Spec**: [spec.md](./spec.md) |
**Gap audit**: [gap-audit.md](./gap-audit.md)

## Phase 2 — Pilot slice

Selected from the Phase 1 walk, the smallest slice that visibly demonstrates the M3 direction
through the existing system:

1. **Shape** — re-point the radius tokens to the M3 4/8/12 steps and move consumers: fields and
   small controls stay `sm` (4px), buttons move to `md` (8px), cards/dialogs/alerts move to `lg`
   (12px). The unused `--bs-radius-lg` 16px becomes the adopted 12px surface corner.
2. **State feedback** — primary-colour caret and a fast border transition on fields; an eased
   `translateY(1px)` press on buttons; hover state layers on the sidebar links and the admin
   secondary tabs.
3. **Motion tokens + kill-switch** — `--bs-motion-duration-fast` / `-standard` /
   `--bs-motion-easing-standard` in `_tokens.scss`; the global `prefers-reduced-motion` override
   in `styles.scss`; `motion.spec.ts` asserting every transition reads a motion token.

### Visual acceptance criteria

- A button reads softer (8px corner) and visibly responds to press; the response disappears under
  reduced motion while the state change remains.
- A focused field shows its insertion point in the focus colour and eases the border change.
- Hovering a sidebar link or an admin tab tints the row without relabelling it; the tab bar's
  underlined active state is unchanged.
- Cards, alerts, dialogs and the modal share the same 12px large-surface corner.
- No measured contrast pair moves; every existing screen keeps its hierarchy at 360, 640, 960 and
  1280.

## Phase 3 — Rollout and go/no-go

### Go/no-go (recorded post-pilot)

**Go.** The pilot changed only tokens and shared styles: zero component/markup changes, zero
catalogue changes, zero measured-pair changes, and the full guardrail suite (contrast, axe,
responsive, no-hardcoded-copy, motion, 100 % UI coverage) is green. Nothing was relaxed to make
the pilot fit.

### Rollout sequence (as applied on this branch)

1. **Tokens** (radii + motion) — landed first; the shared scale is the single source.
2. **Shared primitives** — button, field, alert, modal, card consumers of the new scale.
3. **Shell** — sidebar and admin-tabs state layers.
4. **Feature surfaces** — inherited, not edited: the bookings review, the public booking request,
   the clients/facilities/users tabs and the contact page all render the existing shared
   primitives. No screen carries its own copy of a radius or a transition (the same rule that
   keeps `.bs-field` one decision in `styles.scss`).
5. **Obsolete tokens** — `--bs-radius-lg` (previously an unreferenced 16px) is now the referenced
   12px surface corner; no other token became orphaned by the move.

### Rules that carried through

- A hex still does not appear in a component; a measured pair still comes from the token file.
- The contrast audit table in `docs/ui-style-guide.md` is unchanged (no measured pair moved).
- The three breakpoints and the print block are untouched.
- The modal is still a native `<dialog>`; the tabs still carry `aria-current="page"`; the trend
  stays zero-abstraction (no Angular Material, no second token set).

### Remaining, deliberately not done on this branch

- Dark theme / dark Horizon variant (a value change, not a component change — new decision).
- Floating text-field labels (density-affecting; revisit only if a screen needs it and the walk
  shows the cost is worth it).
- Router/page transitions (decorative; add only behind explicit evidence and the same motion
  kill-switch).