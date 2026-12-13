/**
 * The icon set: **Lucide** (https://lucide.dev), **ISC licence** — © Lucide contributors.
 *
 * Paths are copied from `lucide-static@0.562.0` and drawn on Lucide's own 24×24 viewBox with a
 * 2px round stroke, so an icon added here looks like the ones already here. ISC permits use and
 * redistribution provided the copyright notice travels with the copy: this header and the icon
 * section of `specs/001-booking-platform-rewrite/ui-conventions.md` are that notice. ServiceNow's
 * icon set is proprietary, which is why the design reference is not the source.
 *
 * Lucide draws a circle as `<circle>`. It is written here as two arc commands instead, so every
 * shape is one `d` string and the renderer stays a single `<path>` — no `innerHTML` binding,
 * which Angular's sanitiser would have to be trusted with for SVG. The geometry is identical.
 */
export const ICONS = {
  'circle-info':
    'M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0M12 16v-4M12 8h.01',
  'circle-check':
    'M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0m9 0 2 2 4-4',
  'triangle-alert':
    'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3M12 9v4M12 17h.01',
  'circle-x':
    'M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0m13-3-6 6m0-6 6 6',
  'chevron-left': 'm15 18-6-6 6-6',
  'chevron-right': 'm9 18 6-6-6-6',
  'log-out': 'm16 17 5-5-5-5M21 12H9M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4',
  plus: 'M5 12h14M12 5v14',
  'trash-2':
    'M10 11v6M14 11v6M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2',
  pencil:
    'M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497zm-6.174-1.812 4 4',
  search: 'm21 21-4.34-4.34M3 11a8 8 0 1 0 16 0a8 8 0 1 0-16 0',
  x: 'M18 6 6 18m0-12 12 12',
} as const;

/** The names a caller may ask for; an unknown name is a compile error, not an empty icon. */
export type IconName = keyof typeof ICONS;
