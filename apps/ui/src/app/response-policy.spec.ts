import {readFileSync} from 'node:fs';
import {join} from 'node:path';

/**
 * The UI's response policy (#252), asserted against the files that carry it.
 *
 * The headers are set by nginx, which no Jest test boots, so this spec reads the template and the
 * document instead. That is a weaker claim than a live response — it proves the directives are
 * present and that nothing in the file defeats them, not that a deployment served them — and it is
 * the only place either can regress without a browser in the loop.
 *
 * `index.html` is read for the same reason: the CSP refuses inline scripts, so an inline script
 * added to the document would break the production build while every other test stayed green.
 */
const root = join(__dirname, '..', '..');
const template = readFileSync(join(root, 'nginx.conf.template'), 'utf8');
const indexHtml = readFileSync(join(root, 'src', 'index.html'), 'utf8');

// Comments are stripped before the file is scanned: one of them contains the word "location",
// and a matcher that reads comments would find a block that is not there.
const directives = template.replace(/^\s*#.*$/gm, '');

/** The value of an `add_header <name> <value>` directive, quoted or a variable, or `undefined`. */
const header = (name: string): string | undefined => {
  const match = directives.match(new RegExp(`add_header\\s+${name}\\s+("[^"]*"|\\S+)`, 'i'));
  return match?.[1].replace(/^"|"$/g, '');
};

/** Every `location { ... }` body, brace-matched, so an `add_header` inside one is visible. */
const locationBlocks = (): string[] => {
  const blocks: string[] = [];
  const pattern = /location\s+[^{]+\{/g;
  let match = pattern.exec(directives);

  while (match !== null) {
    let depth = 1;
    let index = match.index + match[0].length;

    while (index < directives.length && depth > 0) {
      if (directives[index] === '{') {
        depth += 1;
      } else if (directives[index] === '}') {
        depth -= 1;
      }
      index += 1;
    }

    blocks.push(directives.slice(match.index, index));
    match = pattern.exec(directives);
  }

  return blocks;
};

describe('the UI response policy', () => {
  it('refuses a sniffed content type', () => {
    expect(header('X-Content-Type-Options')).toBe('nosniff');
  });

  it('refuses to be framed', () => {
    expect(header('X-Frame-Options')).toBe('DENY');
  });

  it('sends no referrer to a third party', () => {
    expect(header('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
  });

  it('sends HSTS only when the request arrived over TLS', () => {
    // A bare `max-age` here would pin `http://localhost:4200` to https for a year in a developer's
    // browser, which is why the value is a variable keyed on the forwarded scheme.
    expect(template).toMatch(/map\s+\$http_x_forwarded_proto\s+\$hsts_header/);
    expect(header('Strict-Transport-Security')).toBe('$hsts_header');
    expect(template).toMatch(/https\s+"max-age=31536000; includeSubDomains"/);
  });

  it('serves a content security policy that refuses inline script and foreign origins', () => {
    const csp = header('Content-Security-Policy') ?? '';

    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain("base-uri 'self'");
  });

  it('allows inline styles, because Angular injects component styles at runtime', () => {
    expect(header('Content-Security-Policy')).toMatch(/style-src 'self' 'unsafe-inline'/);
  });

  // nginx replaces the inherited header set as soon as a location declares one of its own, so an
  // `add_header` inside a location would silently drop every header above from that route.
  it('declares every header at server level, where a location cannot drop it', () => {
    for (const block of locationBlocks()) {
      expect(block).not.toMatch(/add_header/);
    }
  });

  /**
   * The production build inlines critical CSS by default, and the `beasties` post-processor that
   * does it appends an inline `<script>` to `index.html` — which `script-src 'self'` refuses, so
   * the inlined styles would keep their media queries unapplied. Turning the inlining off is what
   * lets the strict policy stand; the cost is one render-blocking stylesheet on the same origin.
   */
  it('builds without inline critical CSS, which would add a script the policy refuses', () => {
    const project = JSON.parse(readFileSync(join(root, 'project.json'), 'utf8'));
    const optimization = project.targets.build.configurations.production.optimization;

    expect(optimization.styles.inlineCritical).toBe(false);
  });

  it('carries no inline script or style, which the policy would refuse', () => {
    const inlineScripts = indexHtml.match(/<script(?![^>]*\bsrc=)[^>]*>/gi) ?? [];
    const inlineStyles = indexHtml.match(/<style[\s>]/gi) ?? [];

    expect(inlineScripts).toEqual([]);
    expect(inlineStyles).toEqual([]);
  });
});
