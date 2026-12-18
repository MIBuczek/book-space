import {DEFAULT_BUCKETS, MetricsRegistry} from './metrics.registry';

/**
 * The registry renders the format a scraper parses, so the assertions are on the exact body.
 *
 * A hand-built expectation rather than a snapshot: the format is the contract, and a snapshot
 * would accept a change to it as long as someone re-recorded the file.
 */
describe('MetricsRegistry', () => {
  let registry: MetricsRegistry;

  beforeEach(() => {
    registry = new MetricsRegistry();
  });

  it('renders nothing until something is recorded', () => {
    expect(registry.render()).toBe('');
  });

  it('renders a counter with its type line', () => {
    registry.counter('http_requests_total');

    expect(registry.render()).toBe('# TYPE http_requests_total counter\nhttp_requests_total 1\n');
  });

  it('adds to the same series and separates different label sets', () => {
    registry.counter('http_requests_total', {method: 'GET', route: '/bookings', status: 200});
    registry.counter('http_requests_total', {method: 'GET', route: '/bookings', status: 200}, 4);
    registry.counter('http_requests_total', {method: 'POST', route: '/bookings', status: 500});

    expect(registry.render()).toBe(
      [
        '# TYPE http_requests_total counter',
        'http_requests_total{method="GET",route="/bookings",status="200"} 5',
        'http_requests_total{method="POST",route="/bookings",status="500"} 1',
        '',
      ].join('\n')
    );
  });

  it('treats the same labels in a different order as one series', () => {
    registry.counter('c', {a: '1', b: '2'});
    registry.counter('c', {b: '2', a: '1'});

    expect(registry.render()).toBe('# TYPE c counter\nc{a="1",b="2"} 2\n');
  });

  it('escapes quotes, backslashes and newlines in a label value', () => {
    registry.counter('c', {term: 'a"b\\c\nd'});

    expect(registry.render()).toBe('# TYPE c counter\nc{term="a\\"b\\\\c\\nd"} 1\n');
  });

  it('sets a gauge rather than adding to it', () => {
    registry.gauge('db_up', 1);
    registry.gauge('db_up', 0);

    expect(registry.render()).toBe('# TYPE db_up gauge\ndb_up 0\n');
  });

  it('renders a histogram with cumulative buckets, a sum and a count', () => {
    registry.observe('http_request_duration_seconds', 0.007);
    registry.observe('http_request_duration_seconds', 0.3);

    const body = registry.render();
    const bucket = (bound: string) =>
      Number(
        new RegExp(`_bucket\\{le="${bound.replace(/[+.]/g, '\\$&')}"\\} (\\d+)`).exec(body)?.[1]
      );

    // Cumulative: 0.007 is inside the first four bounds, 0.3 inside every bound up to 0.5.
    expect(bucket('0.005')).toBe(0);
    expect(bucket('0.01')).toBe(1);
    expect(bucket('0.05')).toBe(1);
    expect(bucket('0.5')).toBe(2);
    expect(bucket('+Inf')).toBe(2);
    expect(body).toContain('http_request_duration_seconds_sum 0.307');
    expect(body).toContain('http_request_duration_seconds_count 2');
    expect(body.startsWith('# TYPE http_request_duration_seconds histogram\n')).toBe(true);
  });

  it('puts `le` after the other labels', () => {
    registry.observe('d', 0.001, {route: '/bookings'});

    expect(registry.render()).toContain('d_bucket{route="/bookings",le="0.005"} 1');
  });

  it('renders every bucket bound, so a parser sees a complete histogram', () => {
    registry.observe('d', 1);

    const body = registry.render();
    for (const bound of DEFAULT_BUCKETS) {
      expect(body).toContain(`d_bucket{le="${bound}"}`);
    }
  });

  it('sorts metric names and series so two scrapes of the same state match', () => {
    registry.counter('z_total', {b: '2'});
    registry.counter('a_total', {b: '2'});
    registry.counter('a_total', {a: '1'});

    expect(registry.render()).toBe(
      [
        '# TYPE a_total counter',
        'a_total{a="1"} 1',
        'a_total{b="2"} 1',
        '# TYPE z_total counter',
        'z_total{b="2"} 1',
        '',
      ].join('\n')
    );
  });

  // A sort comparator only runs when there is more than one element to compare, so a category
  // with a single metric never executes its comparator — which is how two of them went uncovered
  // while every line was reported covered.
  it('sorts gauge and histogram names and series as well as counters', () => {
    registry.gauge('z_gauge', 1, {b: '2'});
    registry.gauge('a_gauge', 1, {b: '2'});
    registry.gauge('a_gauge', 2, {a: '1'});
    registry.observe('z_hist', 1, {b: '2'});
    registry.observe('a_hist', 1, {b: '2'});
    registry.observe('a_hist', 1, {a: '1'});

    const body = registry.render();

    expect(body).toContain(
      ['# TYPE a_gauge gauge', 'a_gauge{a="1"} 2', 'a_gauge{b="2"} 1', '# TYPE z_gauge gauge', 'z_gauge{b="2"} 1'].join(
        '\n'
      )
    );
    expect(body.indexOf('# TYPE a_hist histogram')).toBeLessThan(
      body.indexOf('# TYPE z_hist histogram')
    );
    expect(body.indexOf('a_hist_bucket{a="1"')).toBeLessThan(body.indexOf('a_hist_bucket{b="2"'));
  });

  it('drops every series on reset, so a suite cannot inherit the previous one', () => {
    registry.counter('c');
    registry.gauge('g', 1);
    registry.observe('h', 1);

    registry.reset();

    expect(registry.render()).toBe('');
  });
});
