import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

/**
 * The motion guard (003 #304).
 *
 * Issue #304 allows motion only as purposeful, reduced-motion-aware state feedback: a hover or a
 * press may ease, a decoration may not. The second half — "reduced-motion-aware" — is the part a
 * rendered spec cannot see: jsdom does not evaluate `@media (prefers-reduced-motion: reduce)`,
 * yet it is the whole contract, because a transition the kill-switch cannot reach is motion a
 * user asked to remove. This is therefore a stylesheet guard, the same shape as
 * `responsive.spec.ts`: the sources are read as text because the thing under test is the text.
 *
 * Two invariants hold the contract:
 *
 *  1. Every `transition`/`animation` in the app reads a `--bs-motion-*` token. The kill-switch
 *     in `styles.scss` zeroes transition/animation *durations*, so a declaration that hard-codes
 *     a duration (`transition: background-color 200ms`) is invisible to it and survives reduced
 *     motion. The token indirection is what makes the single override total.
 *  2. The kill-switch itself exists. A future pass that "simplifies" the media block away leaves
 *     the kit animating for a user who asked it not to.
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

/** Every `transition`/`animation` declaration, whole (a value may span lines). */
const motionDeclarations = (): string[] => [
  ...allStyles.matchAll(/(?:transition|animation)\s*:\s*[\s\S]*?;/g),
].map((match) => match[0]);

describe('motion', () => {
  it('routes every transition and animation through a motion token', () => {
    const withoutToken = motionDeclarations().filter(
      (declaration) => !declaration.includes('var(--bs-motion-')
    );
    expect(withoutToken).toEqual([]);
  });

  it('keeps the reduced-motion kill-switch in the global stylesheet', () => {
    expect(STYLES).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*transition-duration:\s*0\.01ms\s*!important/);
  });
});