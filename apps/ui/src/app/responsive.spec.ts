import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

/**
 * The layout's two contracts that no rendered assertion can reach (#219).
 *
 * jsdom does not evaluate a media query, so a spec that mounts a component cannot prove the
 * banner drops its address at 639px or that the report prints with its shading — it would assert
 * markup and call the breakpoint tested. What it *can* prove is the source of those rules, which
 * is where the defects actually live: a fourth breakpoint invented for one screen, and a print
 * block that stopped hiding the chrome.
 *
 * This is a stylesheet guard, the same shape as `no-hardcoded-copy.spec.ts` — the file is read as
 * text because the thing under test is the text.
 */
const UI_SRC = join(__dirname, '..');
const STYLES = readFileSync(join(UI_SRC, 'styles.scss'), 'utf8');

/** Every `.ts` under `app/`, because a component's styles live in its own decorator. */
const componentSources = (dir: string): string[] =>
  readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      return componentSources(path);
    }
    return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [readFileSync(path, 'utf8')] : [];
  });

const allStyles = [STYLES, ...componentSources(join(UI_SRC, 'app'))].join('\n');

/** A "below X" query is the same breakpoint as X, so `max-width: 639px` normalises to 640. */
const BELOW = new Map([
  ['639', '640'],
  ['959', '960'],
]);

/** The breakpoint each `@media` condition names, deduplicated. */
const mediaWidths = (): string[] => [
  ...new Set(
    [...allStyles.matchAll(/@media[^{]*?(\d+)px/g)].map(
      (match) => BELOW.get(match[1]) ?? match[1]
    )
  ),
];

describe('layout breakpoints', () => {
  it('uses the three documented widths and no others', () => {
    expect(mediaWidths().sort()).toEqual(['1280', '640', '960']);
  });

  it('keeps the Angular root host from widening the document to its content', () => {
    const app = readFileSync(join(UI_SRC, 'app/app.component.ts'), 'utf8');

    expect(app).toMatch(/:host\s*\{[^}]*display:\s*block;[^}]*min-width:\s*0;/);
    expect(app).toMatch(/\.bs-app\s*\{[^}]*min-width:\s*0;/);
  });

  it('declares the convention where the rules live, so the next reader finds it', () => {
    expect(STYLES).toContain('Breakpoints (#219) are 640, 960 and 1280 and nothing else');
  });
});

describe('the printable report', () => {
  const printBlock = (): string => {
    const start = STYLES.indexOf('@media print');
    expect(start).toBeGreaterThan(-1);
    // The block runs to the end of the file: it is the last rule in the stylesheet, and reading
    // it that way means a rule appended after it is caught by the assertions below.
    return STYLES.slice(start);
  };

  it('hides the chrome and re-shows the report', () => {
    const block = printBlock();
    expect(block).toMatch(/body \* \{\s*visibility: hidden;/);
    expect(block).toMatch(/\.bs-printable,\s*\.bs-printable \* \{\s*visibility: visible;/);
  });

  it('prints the report as a document, not as a card', () => {
    const block = printBlock();
    expect(block).toContain('box-shadow: none');
    // Without this the browser drops the table's header band and the status shading.
    expect(block).toContain('print-color-adjust: exact');
  });
});
