# Screenshots

The images in this directory are captured from a running instance of the application, not drawn by
hand and not mocked. Each one is a real screen answering real requests: an ephemeral MongoDB, the
built NestJS bundle and the production Angular bundle.

| File | Route | Role | What it shows |
| --- | --- | --- | --- |
| `01-public-calendar.png` | `/` | anonymous | A week of accepted bookings with the personal fields redacted |
| `02-public-calendar-mobile.png` | `/` | anonymous | The same calendar at 390 px, in list view |
| `03-booking-request.png` | `/booking-request` | anonymous | A filled request: facility, size, party, slot and the RODO consent |
| `04-sign-in.png` | `/sign-in` | — | The sign-in form |
| `05-admin-bookings.png` | `/admin/bookings` | administrator | The bookings list with every per-row action |
| `06-admin-clients.png` | `/admin/clients` | administrator | The client register with search, status and paging |
| `07-admin-facilities.png` | `/admin/facilities` | administrator | One facility's details, its staff and the employee message form |
| `08-admin-users.png` | `/admin/users` | administrator | The user register with role, city and status |
| `09-staff-calendar-modal.png` | `/` | administrator | Booking details with the staff-only contact fields |
| `10-employee-tabs.png` | `/admin/bookings` | employee | The same list with two tabs and no approve action |

## The banner

`../hero.png` is the README's banner and `../social-preview.png` is the same artwork at LinkedIn's
1200×630 (and GitHub's social-preview size). Neither is a separate capture: `hero.html` in this
directory places three of the screenshots above — `05`, `10` and `02` — inside CSS device frames and
draws the copy, and the PNGs are that page rendered in a headless Chromium at 1600×840 and a device
pixel ratio of 2, then downscaled. Open the file in a browser to see it; nothing is installed for it.

Two things in it are claims, so re-check them when they move:

- **`2,477 tests passing`** is the sum of every project CI runs: server 1,321, ui 791, and the
  libraries and tools 365. Recount with
  `nx run-many -t test --configuration=ci --skip-nx-cache --output-style=stream | grep 'Tests:'`
  — the tally is from the 2026-12-25 `main`, and a stale count in a banner is worse than no count.
- **`99.9%` / `100%`** are `coverage/apps/server/coverage-summary.json` statements (99.95) and the
  UI's per-file threshold. The UI figure is a floor, not a measurement.

## Data

The data is synthetic: bookings named for clubs and schools, clients with `@example.com`
addresses, and accounts `admin@example.com`, `office@example.com` and `employee@example.com`. The
facilities and their staff come from the reference seed
(`apps/server/src/app/buildings/seed/`), whose contact details and staff names are synthetic too
(`@example.com` inboxes, `600 000 00x` numbers, generic Polish names, #314) — so the facility shot
shows the whole page, employee list included, rather than cropping above it.

## Reproducing

The stack the end-to-end suite uses is the one to capture from:

```bash
docker compose up --build        # or: nx serve server + nx serve ui, with a seeded database
```

Then browse each route in the table above, at a 1600×1000 viewport (1920×1080 for the staff
screens, 390×844 for the phone), with the language set to Polish and the cookie notice acknowledged.
The screenshots are taken at a device pixel ratio of 2 and downscaled, so they stay sharp on a
high-density display.

Re-capture a screenshot when the screen it shows changes materially — a screenshot that no longer
matches the product is worse than no screenshot.
