# Feature Specification: Material 3-Informed UI Evolution

**Branch**: `feat/304-material-3-evolution`

**Created**: 2026-12-26

**Status**: Implemented on this branch (Phases 2–3 applied)

**Input**: User description — "Plan a selective Material 3-inspired UI evolution" (issue #304).

## Goal

Evaluate Material 3 as a design reference and apply a staged, evidence-based visual evolution
for Book Space. This is **not** a request to install Angular Material, and it is **not** a
wholesale replacement of the current UI: the existing token/component system is the
implementation source of truth, and every accessibility, responsive, localisation and coverage
guardrail is a hard constraint that nothing in this feature may weaken.

## Official references

- Material Design 3 — https://m3.material.io/ (foundations: colour, type, shape, elevation,
  state layers, motion; components: button, navigation, tabs, dialogs, tables)
- M3 state layers — https://m3.material.io/styles/state/overview
- M3 motion system — https://m3.material.io/styles/motion/overview
- Official M3 Figma design kit — https://www.figma.com/community/file/1035203688168086460
- Start building with Material 3 Expressive — https://m3.material.io/blog/building-with-m3-expressive
- M3 user-interface research overview — https://m3.material.io/blog/testing-material-3

Prefer the official sources above over third-party dashboard templates, most of which are M2 or a
generic Material theme. Treat "Expressive" as optional inspiration: this is an operational booking
product, and playful hierarchy or decorative motion is out of scope.

## Repository baseline

The Angular UI already has a coherent design system, documented in `docs/ui-style-guide.md` and
enforced by guardrail specs:

- `apps/ui/src/styles/_tokens.scss` — semantic colour, type, spacing, radius and elevation tokens.
- `apps/ui/src/app/shared/ui/` — buttons, fields, checkbox, alert, badge, table, pagination,
  icons, native-`<dialog>` modal.
- `docs/ui-style-guide.md` — the visual language and the measured contrast audit.
- `specs/001-booking-platform-rewrite/ui-conventions.md` — interaction and accessibility
  conventions (NFR-006).

Guardrails that stay as targets, not targets to relax: the WCAG contrast audit
(`contrast.spec.ts`), axe (`a11y.spec.ts`), the focus ring, the three breakpoints
(`responsive.spec.ts`), the no-hardcoded-copy guard, zoneless/signal conventions and the 100 %
UI coverage gate.

## Phases

### Phase 1 — Reference and gap audit (no production change)

Produced `research.md` (M3 references with the patterns this platform can use) and
`gap-audit.md` (the keep/adapt/defer matrix over the foundations and the shared kit), and walked
two core tasks — the public booking request and the staff/admin bookings review — at desktop and
narrow widths. Deliverable: this spec directory. No production files were changed.

### Phase 2 — Design decisions and pilot

The pilot slice, chosen from Phase 1 evidence and implemented on this branch:

- **Shared primitives** — buttons, fields, alert, modal, cards: shape re-pointed to the M3
  4/8/12 radius map; field caret and border feedback; the button press response.
- **Shell** — secondary-tab and sidebar-link state layers (M3 hover overlays).
- **Motion** — `--bs-motion-*` tokens, a global `prefers-reduced-motion` kill-switch and
  `motion.spec.ts` which holds the "every transition routes through a motion token" invariant.

Planned scope and visual acceptance criteria are in `plan.md`.

### Phase 3 — Decide and roll out incrementally

The pilot compares favourably against the baseline (same hierarchy, no measured pair changes, no
new structure) — go. Rollout is already the shared-system shape: changes live in the primitives
and the shell, so every feature screen (the bookings review, the public booking request, the
clients/facilities/users tabs) inherits them; no screen was restyled independently. Obsolete
tokens were removed (`--bs-radius-lg` was re-pointed from an unused 16px to the adopted 12px
surface corner; nothing else became orphaned). The go/no-go record and the sequence are in
`plan.md`.

## Out of scope

- Replacing all screens in one pass.
- Installing Angular Material or porting its component library.
- Changing API/domain behaviour, navigation capabilities, brand identity, copy strategy or
  accessibility thresholds.
- Dynamic wallpaper-derived colour or decorative motion "because M3 supports it".