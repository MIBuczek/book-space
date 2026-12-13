import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

/**
 * The palette's contrast audit (NFR-006, #220).
 *
 * WCAG AA asks 4.5:1 for text below 24px (or 19px bold) and 3:1 for large text, a UI boundary
 * and a focus indicator. jsdom cannot answer either question — it does not paint, so axe reports
 * `color-contrast` as *incomplete* rather than passing it, and `a11y.spec.ts` has to disable the
 * rule. The measurement therefore happens here, against the token file, which is where the
 * colours actually live.
 *
 * The spec does four things, and the fourth is what keeps the first three honest:
 *
 *  1. resolves every `var()` alias so a pair is measured on the colour a browser would paint;
 *  2. computes the WCAG relative-luminance ratio for each declared pair and asserts its floor;
 *  3. re-reads `docs/ui-style-guide.md` and fails when a row's number, label or token stops
 *     matching the palette — a published audit that drifts is worse than none;
 *  4. fails on a colour token no rule uses, which is how the retired sage survived until #220.
 *
 * It also bans `outline: none`, because the focus ring is a global rule and the way it gets lost
 * is a component switching it off.
 */
const UI_SRC = join(__dirname, '..');
const TOKENS = readFileSync(join(UI_SRC, 'styles/_tokens.scss'), 'utf8');
const GUIDE = readFileSync(join(__dirname, '../../../../docs/ui-style-guide.md'), 'utf8');

const declarations = new Map(
  [...TOKENS.matchAll(/--(bs-[\w-]+):\s*([^;]+);/g)].map((match) => [match[1], match[2].trim()])
);

/** Follow `var(--bs-x)` to the hex a browser would paint. */
const resolve = (name: string, depth = 0): string => {
  const value = declarations.get(name);
  if (value === undefined) {
    throw new Error(`No such token: --${name}`);
  }
  const alias = /^var\(--(bs-[\w-]+)\)$/.exec(value);
  return alias && depth < 5 ? resolve(alias[1], depth + 1) : value;
};

const channels = (hex: string): [number, number, number] => {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) {
    throw new Error(`Not a six-digit hex: ${hex}`);
  }
  return [0, 2, 4].map((offset) => parseInt(match[1].slice(offset, offset + 2), 16)) as [
    number,
    number,
    number,
  ];
};

/** WCAG 2.1 relative luminance. */
const luminance = (hex: string): number => {
  const [r, g, b] = channels(hex).map((value) => {
    const channel = value / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const ratio = (foreground: string, background: string): number => {
  const [high, low] = [luminance(resolve(foreground)), luminance(resolve(background))].sort(
    (a, b) => b - a
  );
  return (high + 0.05) / (low + 0.05);
};

interface IPair {
  label: string;
  foreground: string;
  background: string;
  minimum: number;
}

/**
 * Every foreground/background pair the UI actually renders. A pair is here because a component
 * paints it — not because it would be nice if it passed — so a new component with a new colour
 * combination adds a row here and to the guide.
 */
const PAIRS: IPair[] = [
  { label: 'Body text', foreground: 'bs-color-text', background: 'bs-color-surface', minimum: 4.5 },
  {
    label: 'Text on a muted surface',
    foreground: 'bs-color-text',
    background: 'bs-color-surface-muted',
    minimum: 4.5,
  },
  {
    label: 'Text on a zebra table row',
    foreground: 'bs-color-text',
    background: 'bs-color-gray-50',
    minimum: 4.5,
  },
  {
    label: 'Secondary text',
    foreground: 'bs-color-text-muted',
    background: 'bs-color-surface',
    minimum: 4.5,
  },
  {
    label: 'Table header label',
    foreground: 'bs-color-text-muted',
    background: 'bs-color-surface-muted',
    minimum: 4.5,
  },
  {
    label: 'Primary button label',
    foreground: 'bs-color-on-primary',
    background: 'bs-color-primary',
    minimum: 4.5,
  },
  {
    label: 'Primary button label, hover',
    foreground: 'bs-color-on-primary',
    background: 'bs-color-primary-hover',
    minimum: 4.5,
  },
  {
    label: 'Secondary and tertiary button label',
    foreground: 'bs-color-primary',
    background: 'bs-color-surface',
    minimum: 4.5,
  },
  {
    label: 'Secondary button label, hover',
    foreground: 'bs-color-primary',
    background: 'bs-color-surface-muted',
    minimum: 4.5,
  },
  {
    label: 'Accent button label',
    foreground: 'bs-color-on-accent',
    background: 'bs-color-accent',
    minimum: 4.5,
  },
  {
    label: 'Accent button label, hover',
    foreground: 'bs-color-on-accent',
    background: 'bs-color-accent-hover',
    minimum: 4.5,
  },
  {
    label: 'Danger button label',
    foreground: 'bs-color-on-danger',
    background: 'bs-color-danger',
    minimum: 4.5,
  },
  {
    label: 'Danger button label, hover',
    foreground: 'bs-color-on-danger',
    background: 'bs-color-danger-hover',
    minimum: 4.5,
  },
  { label: 'Info alert and badge', foreground: 'bs-color-info', background: 'bs-color-info-bg', minimum: 4.5 },
  {
    label: 'Success alert and badge',
    foreground: 'bs-color-success',
    background: 'bs-color-success-bg',
    minimum: 4.5,
  },
  {
    label: 'Warning alert and badge',
    foreground: 'bs-color-warning',
    background: 'bs-color-warning-bg',
    minimum: 4.5,
  },
  {
    label: 'Danger alert and badge',
    foreground: 'bs-color-danger',
    background: 'bs-color-danger-bg',
    minimum: 4.5,
  },
  {
    label: 'Banner label',
    foreground: 'bs-color-surface',
    background: 'bs-color-midnight',
    minimum: 4.5,
  },
  {
    label: 'Banner sign-in link',
    foreground: 'bs-color-brand',
    background: 'bs-color-midnight',
    minimum: 4.5,
  },
  { label: 'Focus ring on the page', foreground: 'bs-color-focus', background: 'bs-color-surface', minimum: 3 },
  {
    label: 'Focus ring on the banner',
    foreground: 'bs-color-focus-inverse',
    background: 'bs-color-midnight',
    minimum: 3,
  },
  {
    label: 'Control border',
    foreground: 'bs-color-border-strong',
    background: 'bs-color-surface',
    minimum: 3,
  },
];

/** The audit table in the guide, as rows of `| Pair | fg | bg | ratio | min | result |`. */
const guideRows = (): { cells: string[] }[] => {
  const section = GUIDE.slice(GUIDE.indexOf('### Contrast audit'));
  return [...section.matchAll(/^\|(.+)\|$/gm)]
    .map((match) => ({ cells: match[1].split('|').map((cell) => cell.trim()) }))
    .filter((row) => row.cells.length === 6 && row.cells[3].endsWith(':1') && row.cells[3] !== 'Ratio');
};

describe('the palette', () => {
  it.each(PAIRS)('meets its floor: $label', ({ foreground, background, minimum }) => {
    expect(ratio(foreground, background)).toBeGreaterThanOrEqual(minimum);
  });

  it('uses every colour token it declares', () => {
    // The token file counts as a consumer too: an alias (`--bs-color-surface: var(--bs-color-white)`)
    // is a use, and stripping the declarations would report every base value as unused.
    const sources = [
      TOKENS,
      readFileSync(join(UI_SRC, 'styles.scss'), 'utf8'),
      ...componentSources(join(UI_SRC, 'app')),
    ].join('\n');

    const unused = [...declarations.keys()]
      .filter((name) => name.startsWith('bs-color-'))
      .filter((name) => !sources.includes(`var(--${name})`));

    // A token nobody reads is a colour nobody measured, and the next reader reaches for it
    // because it is there. The sage #81B5A1 sat in the palette at 2.32:1 until #220.
    expect(unused).toEqual([]);
  });

  it('keeps the focus ring', () => {
    const sources = [readFileSync(join(UI_SRC, 'styles.scss'), 'utf8'), ...componentSources(join(UI_SRC, 'app'))];

    const removals = sources
      .flatMap((source) => [...source.matchAll(/outline:\s*(none|0)\b/g)])
      .map((match) => match[0]);

    expect(removals).toEqual([]);
  });
});

describe('the published audit', () => {
  it('lists every measured pair, and only those', () => {
    expect(guideRows().map((row) => row.cells[0]).sort()).toEqual(
      PAIRS.map((pair) => pair.label).sort()
    );
  });

  it('states the ratio the palette measures', () => {
    const stated = guideRows().map((row) => {
      const pair = PAIRS.find((candidate) => candidate.label === row.cells[0]);
      if (pair === undefined) {
        throw new Error(`The guide lists a pair this spec does not measure: ${row.cells[0]}`);
      }
      return {
        label: row.cells[0],
        stated: row.cells[3],
        measured: `${ratio(pair.foreground, pair.background).toFixed(2)}:1`,
        tokens: `${unquote(row.cells[1])} on ${unquote(row.cells[2])}`,
        expected: `--${pair.foreground} on --${pair.background}`,
        result: row.cells[5],
      };
    });

    for (const row of stated) {
      expect(row.stated).toBe(row.measured);
      expect(row.tokens).toBe(row.expected);
      expect(row.result).toBe('Pass');
    }
  });
});

/** A guide cell holds the token in a code span; the measurement wants the name. */
const unquote = (cell: string): string => cell.replace(/`/g, '');

/** Every `.ts` under `app/`, because a component's styles live in its own decorator. */
function componentSources(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      return componentSources(path);
    }
    return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [readFileSync(path, 'utf8')] : [];
  });
}
