import {readFileSync} from 'node:fs';
import {join} from 'node:path';

/**
 * The UI's delivery policy (#252, #256), asserted against the files that carry it.
 *
 * The headers and the cache rules are set by nginx, which no Jest test boots, so this spec reads
 * the template, the policy snippet and the document instead. That is a weaker claim than a live
 * response — it proves the directives are present and that nothing in the files defeats them, not
 * that a deployment served them — and it is the only place either can regress without a browser in
 * the loop. The API's own compression is asserted live instead, in
 * `apps/server/src/app/security/response-policy.integration.spec.ts`.
 *
 * `index.html` is read for the same reason: the CSP refuses inline scripts, so an inline script
 * added to the document would break the production build while every other test stayed green.
 */
const root = join(__dirname, '..', '..');
const template = readFileSync(join(root, 'nginx.conf.template'), 'utf8');
const policy = readFileSync(join(root, 'security-headers.conf'), 'utf8');
const indexHtml = readFileSync(join(root, 'src', 'index.html'), 'utf8');

// Comments are stripped before the files are scanned: one of them contains the word "location",
// and a matcher that reads comments would find a block that is not there.
const directives = template.replace(/^\s*#.*$/gm, '');
const policyDirectives = policy.replace(/^\s*#.*$/gm, '');

/** The value of an `add_header <name> <value>` directive, quoted or a variable, or `undefined`. */
const header = (name: string): string | undefined => {
  const match = policyDirectives.match(new RegExp(`add_header\\s+${name}\\s+("[^"]*"|\\S+)`, 'i'));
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

/** The single location block matching `pattern`, so an assertion names the block it means. */
const blockFor = (pattern: RegExp): string => {
  const matches = locationBlocks().filter((block) => pattern.test(block));

  expect(matches).toHaveLength(1);
  return matches[0];
};

const POLICY_INCLUDE = /include\s+\/etc\/nginx\/snippets\/security-headers\.conf;/;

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

  it('applies the policy at server level, so a block that adds nothing still sends it', () => {
    expect(directives).toMatch(POLICY_INCLUDE);
  });

  // nginx replaces the inherited header set as soon as a location declares one of its own, so a
  // location that sets a cache header would silently drop every policy header from that route. The
  // cache blocks below are exactly that case: they re-include the same snippet.
  it('re-includes the policy in every location that adds a header of its own', () => {
    const adding = locationBlocks().filter((block) => /add_header/.test(block));

    expect(adding.length).toBeGreaterThan(0);

    for (const block of adding) {
      expect(block).toMatch(POLICY_INCLUDE);
    }
  });
});

describe('the UI delivery policy', () => {
  it('compresses the bundle, which nginx leaves uncompressed by default', () => {
    // nginx's default `gzip_types` is `text/html` alone, so without this the browser downloads
    // 351 kB of JavaScript and CSS where ~105 kB would do.
    expect(directives).toMatch(/^\s*gzip\s+on;/m);
    expect(directives).toMatch(/^\s*gzip_vary\s+on;/m);
    expect(directives).toMatch(/^\s*gzip_min_length\s+1024;/m);

    const types = directives.match(/^\s*gzip_types\s+([^;]+);/m)?.[1] ?? '';

    expect(types).toContain('text/css');
    expect(types).toContain('application/javascript');
    expect(types).toContain('application/json');
    expect(types).toContain('image/svg+xml');
  });

  it('caches content-addressed assets for a year, and stops a missing one falling back to the SPA', () => {
    const assets = blockFor(/\.\(\?:js\|css/);

    expect(assets).toMatch(/add_header\s+Cache-Control\s+"public, max-age=31536000, immutable"/);
    // Without `=404` a missing chunk is answered with `index.html` and a 200, which the browser
    // then tries to parse as JavaScript.
    expect(assets).toMatch(/try_files\s+\$uri\s+=404;/);
  });

  it('never caches the shell, which names the current hashed bundle', () => {
    const shell = blockFor(/location\s+\/\s*\{/);

    expect(shell).toMatch(/add_header\s+Cache-Control\s+"no-cache"/);
    expect(shell).toMatch(/try_files\s+\$uri\s+\$uri\/\s+\/index\.html;/);
  });
});

describe('the document', () => {
  it('names the application, rather than the workspace project', () => {
    // `<title>ui</title>` was the Nx project name: the tab said "ui" until something changed it,
    // and nothing did.
    const title = indexHtml.match(/<title>([^<]*)<\/title>/)?.[1]?.trim() ?? '';

    expect(title).not.toBe('');
    expect(title).not.toBe('ui');
  });

  it('declares Polish, the default language, before the store can override it', () => {
    expect(indexHtml).toMatch(/<html\s+lang="pl"/);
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
