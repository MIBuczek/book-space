import {Injectable} from '@nestjs/common';

/**
 * A process-local metrics registry rendered in the Prometheus text format (#261).
 *
 * The service has one replica and no collector yet, so the requirement is not "send metrics
 * somewhere" but "make the numbers available at all". This keeps them in memory and renders them
 * on demand, which needs no dependency, no agent and no infrastructure — a `curl` answers "is it
 * slow, is it erroring" today, and a scraper can be pointed at the endpoint when there is one.
 *
 * Three deliberate limits:
 *
 *  - **Counters, gauges and histograms only.** No summaries, no exemplars, and no `# HELP` line: a
 *    description registry would double the call-site surface for text nobody queries. The metric
 *    names are the documentation.
 *  - **One bucket set for every histogram.** HTTP latency, mail latency and the database ping are
 *    all sub-second to ten-second operations, so the default bounds fit each; a per-metric bucket
 *    set would be an option nobody has needed yet.
 *  - **In memory, so a restart starts at zero.** That is what `rate()` over a counter expects; a
 *    persisted total would break the first scrape after a slot swap.
 *
 * Cardinality is the caller's responsibility: a label must come from a bounded set (a route
 * pattern, a status code, a command name), never from a URL, an id or a search term. This is why
 * the HTTP interceptor labels with the route pattern rather than the request URL.
 */

/** The label set on a series. Values are stringified when rendered. */
export type TLabels = Record<string, string | number>;

/**
 * Histogram bounds in seconds.
 *
 * Chosen for the three things measured: an HTTP request (a few milliseconds to a few seconds), a
 * mail send (hundreds of milliseconds to the provider's 10 s timeout) and the database ping (a
 * millisecond, or a timeout).
 */
export const DEFAULT_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

interface IHistogram {
  /** Cumulative count per bound, in `DEFAULT_BUCKETS` order. */
  buckets: number[];
  count: number;
  sum: number;
}

/**
 * Escapes a label value the way the text format requires.
 *
 * A route pattern or a status code never needs this, but a caller-supplied label eventually will,
 * and a raw quote or newline produces an exposition the parser rejects — the whole scrape fails,
 * not one series.
 */
const escapeLabelValue = (value: string): string =>
  value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');

/**
 * The canonical form of a label set: sorted by name, escaped, and rendered inside braces.
 *
 * Sorted because a map key must not depend on the order a caller wrote the labels in — otherwise
 * `{a,b}` and `{b,a}` would be two series — and it makes the exposition stable between scrapes.
 */
const seriesKey = (labels: TLabels): string => {
  const names = Object.keys(labels).sort();
  if (names.length === 0) {
    return '';
  }
  return `{${names.map((name) => `${name}="${escapeLabelValue(String(labels[name]))}"`).join(',')}}`;
};

/** Appends the `le` label to a series key, which is where the format requires it. */
const withBucket = (key: string, bound: number | string): string => {
  const inner = key === '' ? '' : key.slice(1, -1);
  const separator = inner === '' ? '' : ',';
  return `{${inner}${separator}le="${bound}"}`;
};

@Injectable()
export class MetricsRegistry {
  private readonly counters = new Map<string, Map<string, number>>();
  private readonly gauges = new Map<string, Map<string, number>>();
  private readonly histograms = new Map<string, Map<string, IHistogram>>();

  /** Adds `by` to a counter series, creating it at zero on first use. */
  counter(name: string, labels: TLabels = {}, by = 1): void {
    const series = this.counters.get(name) ?? new Map<string, number>();
    const key = seriesKey(labels);
    series.set(key, (series.get(key) ?? 0) + by);
    this.counters.set(name, series);
  }

  /** Sets a gauge series to an absolute value. */
  gauge(name: string, value: number, labels: TLabels = {}): void {
    const series = this.gauges.get(name) ?? new Map<string, number>();
    series.set(seriesKey(labels), value);
    this.gauges.set(name, series);
  }

  /** Records one observation in a histogram series. */
  observe(name: string, value: number, labels: TLabels = {}): void {
    const series = this.histograms.get(name) ?? new Map<string, IHistogram>();
    const key = seriesKey(labels);
    const histogram = series.get(key) ?? {buckets: DEFAULT_BUCKETS.map(() => 0), count: 0, sum: 0};

    DEFAULT_BUCKETS.forEach((bound, index) => {
      if (value <= bound) {
        histogram.buckets[index] += 1;
      }
    });
    histogram.count += 1;
    histogram.sum += value;
    series.set(key, histogram);
    this.histograms.set(name, series);
  }

  /**
   * The exposition: one `# TYPE` line per metric, then its series.
   *
   * Names and series are sorted so the body is stable — a diff between two scrapes then shows the
   * values that changed rather than the order a `Map` happened to iterate in.
   */
  render(): string {
    const lines: string[] = [];

    for (const [name, series] of [...this.counters].sort(([a], [b]) => a.localeCompare(b))) {
      lines.push(`# TYPE ${name} counter`);
      for (const [key, value] of [...series].sort(([a], [b]) => a.localeCompare(b))) {
        lines.push(`${name}${key} ${value}`);
      }
    }

    for (const [name, series] of [...this.gauges].sort(([a], [b]) => a.localeCompare(b))) {
      lines.push(`# TYPE ${name} gauge`);
      for (const [key, value] of [...series].sort(([a], [b]) => a.localeCompare(b))) {
        lines.push(`${name}${key} ${value}`);
      }
    }

    for (const [name, series] of [...this.histograms].sort(([a], [b]) => a.localeCompare(b))) {
      lines.push(`# TYPE ${name} histogram`);
      for (const [key, histogram] of [...series].sort(([a], [b]) => a.localeCompare(b))) {
        DEFAULT_BUCKETS.forEach((bound, index) => {
          lines.push(`${name}_bucket${withBucket(key, bound)} ${histogram.buckets[index]}`);
        });
        lines.push(`${name}_bucket${withBucket(key, '+Inf')} ${histogram.count}`);
        lines.push(`${name}_sum${key} ${histogram.sum}`);
        lines.push(`${name}_count${key} ${histogram.count}`);
      }
    }

    // A trailing newline is what the format expects; an empty registry renders nothing at all.
    return lines.length === 0 ? '' : `${lines.join('\n')}\n`;
  }

  /** Drops every series. Used by the test harness so a suite's metrics cannot leak into the next. */
  reset(): void {
    this.counters.clear();
    this.gauges.clear();
    this.histograms.clear();
  }
}
