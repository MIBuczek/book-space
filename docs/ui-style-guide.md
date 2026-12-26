# UI style guide

The visual language of the booking platform: the tokens, the type scale, the components, the
contrast audit and the rules that keep them from drifting. It describes what `apps/ui` renders
today, so it is a reference for a change, not an aspiration.

The sources of truth are code, not this page:

| Concern | Source |
| ------- | ------ |
| Colour, type, spacing, radius, elevation | `apps/ui/src/styles/_tokens.scss` |
| The field, the card, the focus ring | `apps/ui/src/styles.scss` |
| A component's own chrome | the component's `styles` block |
| Interaction and accessibility conventions | `specs/001-booking-platform-rewrite/ui-conventions.md` (NFR-006) |

Three specs enforce what this page claims, so a change that contradicts it fails CI rather than
this document quietly becoming wrong:

- `apps/ui/src/app/contrast.spec.ts` measures every pair in the audit below from the token file,
  checks the guide's own numbers against that measurement, and fails on a colour token nothing
  uses.
- `apps/ui/src/app/a11y.spec.ts` runs axe over the rendered kit, with and without a dialog open.
- `apps/ui/src/app/no-hardcoded-copy.spec.ts` keeps user-facing text in the catalogue.

`apps/ui/src/app/motion.spec.ts` is the fourth: every `transition`/`animation` reads a
`--bs-motion-*` token so the `prefers-reduced-motion` block can reach it (003 #304).

## Material 3-informed evolution

Issue #304 asks for a *selective* M3-inspired evolution, evaluated against the product's own
guardrails, not an adoption of Angular Material or a second design system. The decision and the
keep/adapt/defer matrix are `specs/005-material-3-evolution/`. In short: M3's **state layers**
(hover/press feedback without relabelling), **shape** (the 4/8/12 radius steps) and **motion**
(purposeful, fully removable) are adapted; the **midnight banner** stays (brand identity), the
**colour audit** is untouched (every measured pair already meets AA), and **dynamic colour**,
FABs and card-with-media are out of scope.

## Colour

Every colour is a CSS custom property, and a component reads the semantic name rather than a hex.
The palette follows the ServiceNow/Horizon public brand values — the brand green `#62D84E`, the
midnight `#032D42`, the emerald `#0F7B5F` — over a neutral ramp.

### Brand and neutral ramp

| Token | Value | Role |
| ----- | ----- | ---- |
| `--bs-color-brand` | `#62D84E` | The brand accent. A background and a link colour **on midnight only** — 1.71:1 on white. |
| `--bs-color-midnight` | `#032D42` | The banner, the active sidebar item, the accent button's text. |
| `--bs-color-emerald` | `#0F7B5F` | The palette's source value for the primary colour. |
| `--bs-color-white` | `#FFFFFF` | The page surface. |
| `--bs-color-gray-50` | `#F5F5F5` | The zebra row. |
| `--bs-color-gray-100` | `#F0F0F0` | The muted surface: table header, hover, disabled field. |
| `--bs-color-gray-200` | `#E0E0E0` | The card border. |
| `--bs-color-gray-300` | `#D9D9D9` | The hairline: table rules and section dividers. **Not** a control boundary. |
| `--bs-color-gray-500` | `#8C8C8C` | `--bs-color-border-strong`: anything that bounds a control. |
| `--bs-color-gray-700` | `#5C5C5C` | Secondary text. |
| `--bs-color-gray-900` | `#1B1B1B` | Body text. |

The fourth brand value, the sage `#81B5A1`, is deliberately absent: it measured 2.32:1 on white
and nothing used it, so the token was removed rather than left for someone to reach for.

### Semantic aliases

| Token | Resolves to | Use |
| ----- | ----------- | --- |
| `--bs-color-surface` | white | The page and card background. |
| `--bs-color-surface-muted` | gray-100 | Table header, hover background, disabled field. |
| `--bs-color-text` | gray-900 | Body text. |
| `--bs-color-text-muted` | gray-700 | Hints, secondary labels, captions. |
| `--bs-color-border` | gray-300 | Separators between regions. Never a control boundary. |
| `--bs-color-border-strong` | gray-500 | The boundary of a control or a group of controls. |
| `--bs-color-primary` | emerald | Primary button, link, active tab. |
| `--bs-color-primary-hover` | `#0B5E48` | Primary button hover. |
| `--bs-color-on-primary` | white | Text on primary. |
| `--bs-color-accent` | brand | The accent button's background. |
| `--bs-color-accent-hover` | `#4FBF3C` | Accent button hover. |
| `--bs-color-on-accent` | midnight | Text on accent. |
| `--bs-color-danger` | `#A4262C` | Destructive action, error text, invalid field. |
| `--bs-color-danger-hover` | `#8A1E24` | Danger button hover. |
| `--bs-color-on-danger` | white | Text on danger. |
| `--bs-color-focus` | emerald | The `:focus-visible` ring on a light surface. |
| `--bs-color-focus-inverse` | brand | The ring on midnight. |
| `--bs-color-info` / `-bg` | `#0B6BCB` / `#E8F1FB` | Info alert and badge. |
| `--bs-color-success` / `-bg` | `#0B6A0B` / `#EAF6EA` | Success alert and badge. |
| `--bs-color-warning` / `-bg` | `#8A6D00` / `#FFF7E0` | Warning alert and badge. |
| `--bs-color-danger-bg` | `#FBEAEA` | Danger alert and badge background. |
| `--bs-color-scrim` | black 50% | The modal backdrop. |

### Contrast audit

Measured from the tokens with the WCAG 2.1 relative-luminance formula; AA asks 4.5:1 for text
below 24px (or 19px bold) and 3:1 for large text, UI boundaries and focus indicators. `contrast.spec.ts`
recomputes every row and fails if a number here stops matching the palette.

| Pair | Foreground | Background | Ratio | Minimum | Result |
| ---- | ---------- | ---------- | ----- | ------- | ------ |
| Body text | `--bs-color-text` | `--bs-color-surface` | 17.22:1 | 4.5:1 | Pass |
| Text on a muted surface | `--bs-color-text` | `--bs-color-surface-muted` | 15.11:1 | 4.5:1 | Pass |
| Text on a zebra table row | `--bs-color-text` | `--bs-color-gray-50` | 15.80:1 | 4.5:1 | Pass |
| Secondary text | `--bs-color-text-muted` | `--bs-color-surface` | 6.69:1 | 4.5:1 | Pass |
| Table header label | `--bs-color-text-muted` | `--bs-color-surface-muted` | 5.87:1 | 4.5:1 | Pass |
| Primary button label | `--bs-color-on-primary` | `--bs-color-primary` | 5.23:1 | 4.5:1 | Pass |
| Primary button label, hover | `--bs-color-on-primary` | `--bs-color-primary-hover` | 7.75:1 | 4.5:1 | Pass |
| Secondary and tertiary button label | `--bs-color-primary` | `--bs-color-surface` | 5.23:1 | 4.5:1 | Pass |
| Secondary button label, hover | `--bs-color-primary` | `--bs-color-surface-muted` | 4.59:1 | 4.5:1 | Pass |
| Accent button label | `--bs-color-on-accent` | `--bs-color-accent` | 7.85:1 | 4.5:1 | Pass |
| Accent button label, hover | `--bs-color-on-accent` | `--bs-color-accent-hover` | 6.07:1 | 4.5:1 | Pass |
| Danger button label | `--bs-color-on-danger` | `--bs-color-danger` | 7.26:1 | 4.5:1 | Pass |
| Danger button label, hover | `--bs-color-on-danger` | `--bs-color-danger-hover` | 9.16:1 | 4.5:1 | Pass |
| Info alert and badge | `--bs-color-info` | `--bs-color-info-bg` | 4.63:1 | 4.5:1 | Pass |
| Success alert and badge | `--bs-color-success` | `--bs-color-success-bg` | 6.12:1 | 4.5:1 | Pass |
| Warning alert and badge | `--bs-color-warning` | `--bs-color-warning-bg` | 4.60:1 | 4.5:1 | Pass |
| Danger alert and badge | `--bs-color-danger` | `--bs-color-danger-bg` | 6.24:1 | 4.5:1 | Pass |
| Banner label | `--bs-color-surface` | `--bs-color-midnight` | 14.40:1 | 4.5:1 | Pass |
| Banner sign-in link | `--bs-color-brand` | `--bs-color-midnight` | 7.85:1 | 4.5:1 | Pass |
| Focus ring on the page | `--bs-color-focus` | `--bs-color-surface` | 5.23:1 | 3.0:1 | Pass |
| Focus ring on the banner | `--bs-color-focus-inverse` | `--bs-color-midnight` | 7.85:1 | 3.0:1 | Pass |
| Control border | `--bs-color-border-strong` | `--bs-color-surface` | 3.36:1 | 3.0:1 | Pass |

Two margins are thin by design and should not be tightened further: the secondary button label on
a hovered muted surface (4.59:1) and the warning alert (4.60:1). Darkening `--bs-color-surface-muted`
or `--bs-color-warning-bg` would take one of them below AA.

`--bs-color-border` measures 1.41:1 on white. That is not a failure: it is a separator between
regions, and WCAG 1.4.11 asks for 3:1 only where the boundary is what identifies a control. Use
`--bs-color-border-strong` for anything a user has to find and click.

## Type scale

`--bs-font-family` is `ServiceNow Sans` with the self-hosted `Inter Variable` as the open stand-in
(ServiceNow Sans is proprietary). Polish needs the latin-ext subset, which is why both files are
copied and preloaded.

| Token | Size | Use |
| ----- | ---- | --- |
| `--bs-font-size-12` | 0.75rem / 12px | Table captions, timestamps, badges. |
| `--bs-font-size-14` | 0.875rem / 14px | Hints, field errors, secondary text. |
| `--bs-font-size-16` | 1rem / 16px | Body text, controls. The base. |
| `--bs-font-size-20` | 1.25rem / 20px | Card and section headings. |
| `--bs-font-size-24` | 1.5rem / 24px | Page headings, dialog titles. |
| `--bs-font-size-32` | 2rem / 32px | The hero heading. |
| `--bs-font-size-40` | 2.5rem / 40px | Reserved for a landing statement. |

| Token | Value | Use |
| ----- | ----- | --- |
| `--bs-font-weight-regular` | 400 | Body text. |
| `--bs-font-weight-medium` | 500 | Field labels. |
| `--bs-font-weight-semibold` | 600 | Table headers, the active tab. |
| `--bs-font-weight-bold` | 700 | Headings, the brand. |

Line height is `--bs-line-height-tight` (1.2) for headings, `-normal` (1.4) for body text and
`-relaxed` (1.5) for long prose.

## Spacing, radius and elevation

Spacing is a 4px scale: `--bs-space-1` 4px, `-2` 8px, `-3` 12px, `-4` 16px, `-6` 24px, `-8` 32px,
`-12` 48px. A component's padding and gap come from this scale; a literal px value is a smell
except where the design has a fixed dimension (the 3rem calendar hour row, the 80rem content cap).

Radius is an M3-informed scale (003 #304): `--bs-radius-sm` 4px (fields, small controls, badges),
`-md` 8px (interactive buttons), `-lg` 12px (cards, dialogs, alerts), `-pill` 999px (status pills).
The 4/8/12 steps map M3's extra-small/small/medium corners; the full 20px button pill is
deliberately not adopted — it reads decorative on a dense operational toolbar.

Elevation is three steps — `--bs-elevation-1` (card), `-2` (raised), `-3` (dialog). Nothing prints
with a shadow: the print block strips it.

Motion is the kit's state feedback and nothing decorative. `--bs-motion-duration-fast` (120ms) is
the hover/border change, `--bs-motion-duration-standard` (200ms) the press, both eased with
`--bs-motion-easing-standard`. Every `transition`/`animation` reads a `--bs-motion-*` token so the
single `prefers-reduced-motion` block in `styles.scss` can zero them all — `motion.spec.ts` holds
that promise. The mapping decision is `specs/005-material-3-evolution/`.

## Components

| Component | Selector | Rules |
| --------- | -------- | ----- |
| Button | `book-space-button` | Five variants: `primary` (the page's main action), `secondary` (the alternative), `tertiary` (a low-emphasis action), `accent` (brand highlight, midnight text), `danger`. One primary per region. `iconOnly` needs `label`, because a glyph has no accessible name. `type` defaults to `button` so a button in a form does not submit by accident. 8px radius and the M3 press response (`translateY(1px)`) ease in through the motion tokens (003 #304). |
| Field | `.bs-field` + `book-space-input` / `book-space-select` | A label is required; `hint` and `error` are optional. The error is tied to the control with `aria-invalid` and `aria-describedby`, and rendered in a `role="alert"` node. The boundary is `--bs-color-border-strong`. |
| Card / panel | `.bs-card` | The one surface: white, `--bs-color-gray-200` border, `--bs-radius-lg` 12px radius, elevation 1, 16/24 padding (16 on a phone). Do not nest a card in a card. |
| Alert | `book-space-alert` | Tone decides the role: `warning` and `danger` are `role="alert"`, the rest `status`. The icon is decorative (`aria-hidden`). |
| Badge | `book-space-badge` | A short status word, tone via `data-tone`. Not a button; never the only carrier of meaning — pair it with text. |
| Modal | `book-space-modal` | Built on `<dialog>`: `showModal()` gives focus trapping, `Esc`, an inert background and a `::backdrop`. The title names the dialog (`aria-labelledby`). A confirmation that demands an answer is `role="alertdialog"`. Actions go in `.bs-modal__actions`. |
| Table | `book-space-table` | A `<caption>` and `scope="col"` headers. Scrolls horizontally inside its wrapper below the `min-width` floor (#214) rather than squeezing cells. |
| Pagination | `book-space-pagination` | Icon buttons carry `label`s; the current page is announced, not only coloured. |
| Tabs | `.bs-admin__tabs` | An underline bar. The current tab is `aria-current="page"` and an underline, never colour alone. The bar scrolls sideways when it does not fit. |
| Banner | `book-space-banner` | Midnight. Below 960px the signed-in address is hidden, below 640px the brand and the language label too; the menu, language and sign-out controls always stay. |
| Icon | `book-space-icon` | Lucide, 24×24, 2px round stroke. Decorative by default (`aria-hidden`); pass `label` only when the icon is the whole control. |

## Focus and keyboard

`:focus-visible` — never `:focus` — draws a 2px ring with a 2px offset, in `--bs-color-focus` on
a light surface and `--bs-color-focus-inverse` on midnight. The ring is global (`styles.scss`) so a
new control gets it without asking; a component that draws its own must keep the offset *inward*
when it sits in a scroll container, or the ring is clipped.

Every interactive control is reachable by Tab in DOM order, and every custom control is a real
`<button>`, `<a>`, `<input>`, `<select>` or `<dialog>` rather than a styled `<div>` — the role,
the keyboard behaviour and the focus order come free, and the accessibility rules reject the
alternative.

## Do and don't

- **Do** read a token. **Don't** write a hex in a component: `contrast.spec.ts` measures the
  tokens, and a hex in a template is a colour nobody measured.
- **Do** use `--bs-color-border-strong` around a control. **Don't** use `--bs-color-border` for
  it: 1.41:1 is invisible to a low-vision user looking for the field.
- **Do** keep the semantic name (`--bs-color-text-muted`). **Don't** reach for a ramp step
  (`--bs-color-gray-700`) in a component: the alias is what a theme changes.
- **Do** carry state in more than colour — an underline, a weight, `aria-current`, an icon.
  **Don't** signal "selected" with a background alone (NFR-006).
- **Do** put user-facing text in `assets/i18n/*.json`. **Don't** type it into a template; the
  copy guard fails the build.
- **Do** give a dialog a title and a button a name. **Don't** rely on the icon to name a control.
- **Do** keep one primary button per region. **Don't** stack two primaries side by side — the
  user cannot tell which is the action.
- **Do** check a new colour pair with `contrast.spec.ts` before shipping it. **Don't** assume a
  brand value carries text: the brand green is 1.71:1 on white.
