/** Money and washes over a report's period, for its chart: on the screen and in the PDF. */
export type TrendUnit = 'hour' | 'day' | 'month';

export interface TrendPoint {
  /** "09" for an hour, "2026-12-23" for a day, "2026-12" for a month (India time). */
  key: string;
  revenue: number;
  washes: number;
}

export interface TrendBar extends TrendPoint {
  /** Under the bar: "9 am", "23", "Dec". */
  short: string;
  /** In words: "9 am to 10 am", "Wed 23 Dec", "Dec 2026". */
  long: string;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** The hours always shown for one day: the shop's own, 8 AM to 7 PM. */
const OPEN = 8;
const LAST = 18;

const pad = (n: number) => String(n).padStart(2, '0');

export function hourName(h: number): string {
  const x = ((h % 24) + 24) % 24;
  return `${x % 12 === 0 ? 12 : x % 12} ${x < 12 ? 'am' : 'pm'}`;
}

/** The unit for a period, as the server picks it (jobRepo.getTrend). */
export function trendUnit(from: string, to: string): TrendUnit {
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
  return days <= 1 ? 'hour' : days <= 31 ? 'day' : 'month';
}

/** Every bar of the period in order, with empty ones where no money came in. */
export function trendBars(
  unit: TrendUnit,
  points: readonly TrendPoint[],
  from: string,
  to: string,
): TrendBar[] {
  const by = new Map(points.map((p) => [p.key, p]));
  const at = (key: string, short: string, long: string): TrendBar => ({
    key,
    revenue: by.get(key)?.revenue ?? 0,
    washes: by.get(key)?.washes ?? 0,
    short,
    long,
  });
  if (unit === 'hour') {
    const hours = points.map((p) => Number(p.key));
    const first = Math.min(OPEN, ...hours);
    const last = Math.max(LAST, ...hours);
    return Array.from({ length: last - first + 1 }, (_, i) => {
      const h = first + i;
      return at(pad(h), hourName(h), `${hourName(h)} to ${hourName(h + 1)}`);
    });
  }
  const bars: TrendBar[] = [];
  if (unit === 'day') {
    for (let t = Date.parse(from); t <= Date.parse(to); t += 86_400_000) {
      const d = new Date(t);
      const n = d.getUTCDate();
      bars.push(
        at(
          d.toISOString().slice(0, 10),
          String(n),
          `${DAYS[d.getUTCDay()]} ${n} ${MONTHS[d.getUTCMonth()]}`,
        ),
      );
    }
    return bars;
  }
  let year = Number(from.slice(0, 4));
  let month = Number(from.slice(5, 7));
  for (let key = from.slice(0, 7); key <= to.slice(0, 7); key = `${year}-${pad(month)}`) {
    bars.push(at(key, MONTHS[month - 1]!, `${MONTHS[month - 1]} ${year}`));
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return bars;
}

/** The bar with the most money, or null when nothing came in. */
export function bestBar(bars: readonly TrendBar[]): TrendBar | null {
  const best = bars.reduce<TrendBar | null>((a, b) => (!a || b.revenue > a.revenue ? b : a), null);
  return best && best.revenue > 0 ? best : null;
}
