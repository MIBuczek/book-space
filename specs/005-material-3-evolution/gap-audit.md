# Gap audit: Material 3 vs the Book Space design system

The matrix compares the M3 reference against the current state of `apps/ui`, and records the
verdict with the reason. **Keep** = already satisfies the product's needs; leave alone. **Adapt**
= adopt an M3 pattern through the existing token/component system. **Defer** = recognisably M3 but
conflicts with identity, density, accessibility or responsiveness on this platform. **Out of
scope** = would be new UI (not evolution) or a second system.

Verdicts here drive `plan.md`; the guide in `docs/ui-style-guide.md` is the record of what the
adaptations changed.

## Foundations

| M3 reference | Current tokens | Verdict | Rationale |
| --- | --- | --- | --- |
| Colour roles (primary/secondary/tertiary/error, container and on-`*` pairs) | `--bs-color-primary`/`-hover`, `-accent`, `-danger`, `-on-*`, semantic `info/success/warning/danger` | keep | The palette already separates container, foreground and hover into measured semantic names, and one palette is the brand (issue outlaws a second system). No role is missing for what the product renders. |
| State layers (8 % hover / 12 % pressed overlays over the container) | hover and active colour swaps per variant | adapt | M3's feedback-without-relabelling is implemented as hover/active overlays on the surfaces that already carry measured pairs: sidebar links and admin tabs get a `--bs-color-surface-muted` hover, the field border/caret answer focus, the button press dips. No new composite colour is painted, so the contrast audit is untouched. |
| Type scale (display/headline/title/body/label + line heights) | `--bs-font-size-12..40`, weights, line heights | keep | The 7-step scale already covers every surface the product renders (a dense table/forms product, not a marketing site). Re-labelling to M3 roles would churn every consumer for no measurable gain. |
| Shape (corner radii 4/8/12/16/28/full) | `--bs-radius-sm/md/lg/pill` | adapt | The 4/8/12 steps map M3's extra-small/small/medium. Fields/controls stay 4px, buttons move to 8px, cards/dialogs/alerts move to 12px. The 20px button pill and 28px dialog corner read decorative on a dense operational toolbar — not adopted, documented in the token comment. |
| Elevation (5 tonal levels) | `--bs-elevation-1/2/3` | keep | Three levels cover exactly the surfaces shipped: card (1), raised (2), dialog and snackbar (3). The missing levels add no step a component here needs. Shadows are already stripped in print. |
| Motion (durations 100–400ms, emphasis/standard easing) | (new) `--bs-motion-duration-fast`, `-standard`, `--bs-motion-easing-standard` | adapt | Only purposeful state feedback is added — hovers, the field border, the button press — and it is fully removable: every transition reads a `--bs-motion-*` token and the single `prefers-reduced-motion` block in `styles.scss` zeroes them (`motion.spec.ts`). |
| Dynamic colour (wallpaper-derived tonal palettes) | — | out of scope | No product need, and it fights the midnight/brand palette which is the identity. |
| Spacing (4px base grid) | `--bs-space-1..12` | keep | Already the same 4px base M3 uses. |

## Shared controls

| M3 component | Current component | Verdict | Rationale |
| --- | --- | --- | --- |
| Filled button / tonal button / outlined text button | `book-space-button` (primary/secondary/tertiary/accent/danger) | adapt | Shape to `--bs-radius-md`, add an eased press (`translateY(1px)`) and hover/release transitions. The five variants already map to M3's emphasis levels; a flattened ripple is not adopted (the existing colour-swap hover is clearer on a dense toolbar and the muted-surface hover pair is already measured). |
| Outlined text field (+ floating label) | `book-space-input`/`select` (.bs-field) | adapt | Outline fields are already the boundary pattern (border-strong, focus recolour + global ring). Added: a primary `caret-color` and a fast border transition. Floating labels are deferred — the label sits above the field to keep the 4px-space row density and avoid the resize cost on every screen. |
| Checkbox | `book-space-checkbox` | keep | A native checkbox with `accent-color: var(--bs-color-primary)` is M3's checked state; the wrapping label and the error association already exceed the component sheet. |
| Alert / badge | `book-space-alert` / `book-space-badge` | adapt (shape) / keep | Alert moves to the 12px surface corner; its tone-led role (`alert` vs `status`) already matches M3's error/banner semantics and NFR-006's "no colour alone". Badge is a labelled pill — M3 has no direct equivalent; keep. |
| Elevated card | `.bs-card` | adapt | 12px corner to match M3's large-surface corner. Border + elevation-1 stay; the card is the one surface, and nesting is already forbidden. |
| Dialog | `book-space-modal` (native `<dialog>`) | adapt | 12px corner; M3's 28px large corner is deferred. `showModal()` already supplies focus trapping, inert background and Esc; the backdrop is the scrim. |
| Navigation rail / tabs | `.bs-sidebar`, `.bs-admin__tabs` | adapt | The admin tab bar is M3's secondary-navigation-tabs pattern (underline indicator + state layer): the hover now tints the tab, `aria-current` stays the state carrier, and the bar's scroll behaviour is unchanged. The sidebar is M3's navigation-drawer pattern; its links gain a hover state layer. The midnight banner is a top-app-bar decision — see below. |
| Data table | `book-space-table` | keep | Caption + `scope="col"` headers, a horizontal-scroll wrapper (min-width floor) and row hover already match the data-table sheet for a dense operational grid; sticky headers were considered and deferred (the page, not the wrapper, is the scroll container, so a `top: 0` sticky header would overhang the shell's own chrome). |
| Top app bar (light surface) | `book-space-banner` (midnight) | defer | M3's default top app bar is a light surface; replacing the midnight bar would de-brand the shell (issue: keep brand identity). The bar's controls and breakpoint behaviour are untouched. |

## Application shell

| M3 adaptive pattern | Current behaviour | Verdict | Rationale |
| --- | --- | --- | --- |
| Expanded/navigation-drawer navigation | sidebar drawer below 960px, static column from 960px | keep | Same adaptive shape; drawer state lives in `NavComponent` and closes on `NavigationEnd`. Capabilities, routes and `aria-current` are unchanged. |
| Route resets / motion choreography | — | out of scope | Angular's router transitions are decorative motion with a real layout cost; nothing in the task walks suggests they would improve finding a facility or a booking. |
| Reduced-motion support | (new) `prefers-reduced-motion` kill-switch | adapt | The audit only adds motion that the kill-switch can reach; `motion.spec.ts` is the regression guard. |

## Feature screens

Only two surfaces were walked to choose the pilot: the **public booking request** and the
**staff/admin bookings review**. Both are recommendations for *where to look*, not for
independently restyled screens. Findings: hierarchy is adequate (card sections + field groups),
density is the product's need, and the weakest states are interactive feedback — which is why the
pilot is the shared primitives + shell, not a screen. Because the changes are in the shared
system, both walked surfaces, and the four admin tabs behind them, inherit them with no per-screen
edits.

## Keep list (explicitly retained)

- The full colour palette and every measured contrast pair.
- The type scale, line heights and the self-hosted Inter stand-in.
- The three breakpoints, the print stylesheet and the focus ring.
- The midnight banner (brand identity), the tabs' underline + `aria-current`, the modal's
  native-`<dialog>` semantics.
- Every component's structure, signals/zoneless conventions and translation-catalogue binding.